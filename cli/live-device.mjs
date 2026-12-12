import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { t } from './i18n.mjs'

const run = promisify(execFile)

async function json(cmd, args) {
  const { stdout } = await run(cmd, args, { timeout: 15000, maxBuffer: 32 * 1024 * 1024 })
  return JSON.parse(stdout)
}

export function cuaSession() {
  const session = 'thumbsim-' + randomUUID()
  return (tool, params = {}) => json('cua-driver', [tool, JSON.stringify({ ...params, session })])
}

// simctl identifies booted devices. Pixels and background taps are scoped to
// the one matching Cua window, never to the desktop or the frontmost app.
const apps = ['Device Hub', 'Simulator']
function match(devices, windows, device) {
  const peers = devices.filter((d) => d.state === 'Booted' && d.name === device.name)
  const matches = windows.filter((w) => apps.includes(w.app_name) && w.title === device.name)
  if (peers.length !== 1 || matches.length !== 1) return
  const { pid, window_id, minimized } = matches[0]
  if (!minimized && pid && window_id) return { udid: device.udid, name: device.name, pid, window_id }
}

export function targetFor(devices, windows, udid) {
  const device = devices.find((d) => d.udid === udid && d.state === 'Booted')
  if (!device)
    throw Error(
      t('起動済みの iOS Simulator の UDID を指定してください', 'Specify the UDID of a booted iOS Simulator.'),
    )
  const target = match(devices, windows, device)
  if (!target)
    throw Error(
      t(
        'デバイス名と一致する Simulator ウィンドウを1つだけ開いてください',
        'Open a single Simulator window matching the device name.',
      ),
    )
  return target
}

async function inventory(cua) {
  const { devices } = await json('xcrun', ['simctl', 'list', 'devices', 'booted', '-j'])
  const windows = []
  for (const app of apps) {
    const result = await cua('list_windows', { app })
    windows.push(...result.windows)
  }
  return { devices: Object.values(devices).flat(), windows }
}

export async function locate(cua, udid) {
  const { devices, windows } = await inventory(cua)
  return targetFor(devices, windows, udid)
}

export async function listDevices() {
  const cua = cuaSession()
  try {
    const { devices, windows } = await inventory(cua)
    return devices
      .filter((d) => d.state === 'Booted' && match(devices, windows, d))
      .map(({ udid, name }) => ({ udid, name }))
  } finally {
    await cua('end_session').catch(() => {})
  }
}

// WindowServer may report a thumbnail during a Space transition. Check against
// the unscaled AX window before allowing these pixels to become a click target.
export async function readWindow(cua, target, path, expected) {
  const { pid, window_id } = target
  const start = performance.now()
  const r = await cua('get_window_state', {
    pid,
    window_id,
    tree_format: 'elements',
    // For a window on another Space, Cua can list menu items before
    // AXWindow. Keep the window geometry check even in that case.
    max_elements: 16,
    max_image_dimension: 0,
    screenshot_out_file: path,
  })
  const at = (start + performance.now()) / 2
  if (
    r.window_id !== window_id ||
    r.pid !== pid ||
    r.window_title !== target.name ||
    (r.app_name && !apps.includes(r.app_name))
  )
    throw Error(
      t(
        '対象のウィンドウが切り替わりました。現在の画面を確認してください',
        'The target window changed. Check the current screen.',
      ),
    )
  const { screenshot_width: width, screenshot_height: height } = r
  const frame = r.elements?.find((e) => e.role === 'AXWindow')?.frame
  if (
    !r.screenshot_frame_valid ||
    !r.capture_id ||
    !(width > 0 && height > 0) ||
    !frame ||
    !(r.screenshot_scale > 0) ||
    !(
      Math.abs(frame.w * r.screenshot_scale - width) <= 2 &&
      Math.abs(frame.h * r.screenshot_scale - height) <= 2
    ) ||
    (expected && (width !== expected.width || height !== expected.height))
  )
    return
  return { capture: r.capture_id, geometry: { ...target, width, height }, at, png: r.screenshot_png_b64 }
}

export async function openDevice(udid) {
  const cua = cuaSession()
  let active, closed, geometry, capture
  async function close() {
    if (!closed)
      closed = (async () => {
        await active?.catch(() => {})
        await cua('end_session').catch(() => {})
      })()
    await closed
  }
  let target
  try {
    // A second, animated macOS cursor would delay the Simulator input by
    // hundreds of ms after the 3D finger arrives. Scope timing to this session.
    await cua('start_session', {
      cursor_motion: { timing: 'fixed', glide_duration_ms: 1, dwell_after_click_ms: 0 },
    })
    target = await locate(cua, udid)
  } catch (error) {
    await close()
    throw error
  }
  async function exclusive(task) {
    if (closed) throw Error(t('Simulator への接続が終了しています', 'The Simulator connection is closed.'))
    if (active) throw Error(t('Simulator の操作中です', 'The Simulator is busy.'))
    active = task()
    try {
      return await active
    } finally {
      active = undefined
    }
  }
  return {
    read: () =>
      exclusive(async () => {
        capture = undefined
        const frame = await readWindow(cua, target, undefined, geometry)
        if (!frame)
          throw Object.assign(
            Error(
              t(
                'Simulator の画面寸法が変わりました。ウィンドウを確認してください',
                'The Simulator display size changed. Check the window.',
              ),
            ),
            {
              code: 'FRAME_SIZE',
            },
          )
        const bytes = Buffer.from(frame.png ?? '', 'base64')
        const { width, height } = frame.geometry
        if (
          bytes.length < 24 ||
          bytes.toString('ascii', 1, 4) !== 'PNG' ||
          bytes.readUInt32BE(16) !== width ||
          bytes.readUInt32BE(20) !== height
        )
          throw Error(t('Simulator の画像を確認できません', 'Could not verify the Simulator image.'))
        geometry = frame.geometry
        capture = frame.capture
        return { bytes, width, height, at: frame.at, geometry: { ...geometry } }
      }),
    tap: ({ x, y }) =>
      exclusive(async () => {
        if (!capture)
          throw Error(
            t('タップ前に最新の画面を取得してください', 'Get a fresh screen capture before tapping.'),
          )
        if (
          !Number.isInteger(x) ||
          !Number.isInteger(y) ||
          x < 0 ||
          y < 0 ||
          x >= geometry.width ||
          y >= geometry.height
        )
          throw Error(t('タップ位置が画面の範囲外です', 'The tap is outside the display.'))
        const { pid, window_id } = target
        const token = capture
        // The driver consumes a PNG capture atomically. Never re-send a tap on
        // failure, including a timeout where delivery cannot be determined.
        capture = undefined
        const at = performance.now()
        const result = await cua('run_steps', {
          pid,
          window_id,
          steps: [
            { click: { x, y, capture_id: token, delivery_mode: 'background', post_action_wait: 'none' } },
          ],
          observe: { include_screenshot: false, max_elements: 1 },
        }).catch(() => null)
        if (
          result?.executed !== 1 ||
          result.ok === false ||
          result.failed_step != null ||
          result.steps?.some((s) => s.ok === false)
        )
          throw Error(
            t(
              'タップ送信を確認できません。再実行せず現在の画面を確認してください',
              'Could not confirm tap delivery. Check the current screen without retrying.',
            ),
          )
        return { at }
      }),
    close,
  }
}
