import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { parseArgs, promisify } from 'node:util'
import { t } from './i18n.mjs'
import { assets, validate } from './scenario.mjs'
import { cuaSession, locate, readWindow } from './live-device.mjs'
export { targetFor } from './live-device.mjs'

const run = promisify(execFile)

function tuple(text, n) {
  const parts = text?.split(',')
  if (parts?.length !== n || parts.some((s) => !s.trim() || !Number.isFinite(Number(s))))
    throw Error(t('座標の指定が不正です', 'Invalid coordinates.'))
  return parts.map(Number)
}

export function coordinates(viewport, tap, width, height) {
  const [left, top, w, h] = tuple(viewport, 4)
  const [x, y] = tuple(tap, 2)
  if (
    ![left, top, w, h].every(Number.isInteger) ||
    left < 0 ||
    top < 0 ||
    w < 2 ||
    h < 2 ||
    left + w > width ||
    top + h > height ||
    x < 0 ||
    x > 1 ||
    y < 0 ||
    y > 1
  )
    throw Error(t('表示領域またはタップ位置が範囲外です', 'The viewport or tap position is out of bounds.'))
  return {
    point: { x, y },
    pixel: { x: left + Math.round(x * (w - 1)), y: top + Math.round(y * (h - 1)) },
    crop: `crop=${w}:${h}:${left}:${top}:exact=1`,
  }
}

async function cropScreen(input, output, crop) {
  await run('ffmpeg', ['-nostdin', '-v', 'error', '-n', '-i', input, '-vf', crop, '-frames:v', '1', output])
}

async function save(file, data) {
  const temp = file + '.' + randomUUID()
  const body = typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n'
  await writeFile(temp, body, { mode: 0o600, flag: 'wx' })
  await rename(temp, file)
}

async function load(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}

// Keep user labels as data, even when they contain HTML or replacement tokens.
export function embedProject(html, project) {
  const data = JSON.stringify(project).replaceAll('<', '\\u003c')
  return html.replace(
    '</head>',
    () => '<script type="application/json" id="thumbsim-project">' + data + '</script></head>',
  )
}

export async function simulator(args) {
  const { positionals, values: v } = parseArgs({
    args,
    allowPositionals: true,
    options: Object.fromEntries(
      ['out', 'title', 'tap', 'label', 'viewport', 'wait'].map((k) => [k, { type: 'string' }]),
    ),
  })
  if (positionals.length !== 1 || !v.out)
    throw Error(
      t(
        'simulator <UDID> --out <新規の記録フォルダ> を指定してください',
        'Specify simulator <UDID> --out <new recording directory>.',
      ),
    )
  const wait = Number(v.wait ?? 700)
  const tapping = v.tap !== undefined
  if (
    !Number.isInteger(wait) ||
    wait < 0 ||
    wait > 15000 ||
    (tapping && !v.label?.trim()) ||
    (!tapping && (v.label || v.wait || v.viewport))
  )
    throw Error(
      t(
        '操作は --tap x,y --label 操作名 で指定します。--wait は 0〜15000 ミリ秒です',
        'Use --tap x,y --label <action> to send a tap. Set --wait to 0–15000 ms.',
      ),
    )
  const out = resolve(v.out)
  const meta = join(out, 'simulator.json')
  const screenshot = join(out, 'window.png')
  const fresh = !existsSync(meta)
  if (fresh && tapping)
    throw Error(
      t('最初に --tap なしでウィンドウを確認してください', 'Inspect the window without --tap first.'),
    )
  if (fresh) {
    await mkdir(resolve(out, '..'), { recursive: true })
    await mkdir(out, { mode: 0o700 })
  }
  const temp = join(out, '.busy')
  await mkdir(temp, { mode: 0o700 }).catch(() => {
    throw Error(
      t(
        '記録中です。操作結果を確認してください',
        'A recording is in progress. Check the result of the action.',
      ),
    )
  })
  const cua = cuaSession()
  try {
    const state = await load(meta)
    const target = await locate(cua, positionals[0])
    const { pid, window_id } = target
    if (state && Object.entries(target).some(([key, value]) => state.geometry?.[key] !== value))
      throw Error(
        t(
          '対象ウィンドウが変わりました。別の --out で再確認してください',
          'The target window changed. Inspect it again with a different --out directory.',
        ),
      )
    // WindowServer can briefly return the thumbnail shown during a Space
    // transition. AX reports the unscaled window size. Retry reads only.
    const snapshot = async (file, expected) => {
      for (let attempt = 0; attempt < 9; attempt++) {
        if (attempt) await pause(380)
        const probe = join(temp, 'probe-' + attempt + '.png')
        const frame = await readWindow(cua, target, probe, expected)
        if (!frame) continue
        await rename(probe, file)
        return frame
      }
      throw Error(
        t(
          '画面寸法を確認できません。ウィンドウを元のサイズに戻して画面を確認してください',
          'Could not verify the display dimensions. Restore the original window size and check the screen.',
        ),
      )
    }
    const before = join(temp, 'before.png')
    const { geometry, capture } = await snapshot(before, state?.geometry)
    const current = state ?? { geometry, title: v.title?.trim() || target.name, steps: [] }
    if (!tapping) {
      await rename(before, screenshot)
      await save(meta, current)
      console.log(screenshot, geometry.width, geometry.height)
      return
    }
    const viewport = v.viewport ?? current.viewport
    if (!viewport || (current.viewport && viewport !== current.viewport))
      throw Error(
        t(
          '初回タップ時に表示領域 --viewport 左,上,幅,高さ を指定し、以降は同じ値を使います',
          'Specify --viewport left,top,width,height on the first tap and reuse the same values.',
        ),
      )
    const { point, pixel, crop } = coordinates(viewport, v.tap, geometry.width, geometry.height)
    const index = current.steps.length + 1
    const screen = index + '-before.png',
      afterScreen = index + '-after.png'
    const step = { label: v.label, screen, afterScreen, action: 'tap', ...point }
    const scenario = validate({ version: 1, title: current.title, steps: [...current.steps, step] })
    await cropScreen(before, join(temp, screen), crop)
    const result = await cua('run_steps', {
      pid,
      window_id,
      steps: [
        {
          click: {
            ...pixel,
            capture_id: capture,
            delivery_mode: 'background',
          },
        },
      ],
      observe: { include_screenshot: false, max_elements: 1 },
    }).catch((error) => {
      throw Error(
        t(
          'タップの送信状況が不明です。再実行せず、--tap なしで表示を確認してください。',
          'Tap delivery is uncertain. Do not retry. Inspect the screen without --tap. ',
        ) + error.message,
      )
    })
    if (result.executed !== 1 || result.failed_step != null || result.steps?.some((s) => s.ok === false))
      throw Error(
        t(
          'タップを確認できません。再実行せず、--tap なしで表示を確認してください',
          'Could not confirm the tap. Do not retry. Inspect the screen without --tap.',
        ),
      )
    await pause(wait)
    const after = join(temp, 'after.png')
    await snapshot(after, geometry).catch((e) => {
      throw Error(
        t(
          'タップ送信済みです。再実行せず画面を確認してください。',
          'The tap was sent. Check the screen without retrying. ',
        ) + e.message,
      )
    })
    await cropScreen(after, join(temp, afterScreen), crop)
    for (const name of [screen, afterScreen]) await rename(join(temp, name), join(out, name))
    await rename(after, screenshot)
    const project = { scenario, images: await assets(out, scenario), options: { view: 'pov' } }
    await save(meta, {
      ...current,
      viewport,
      steps: scenario.steps,
      waitMs: [...(current.waitMs ?? []), wait],
    })
    await save(join(out, 'scenario.json'), scenario)
    await save(join(out, 'project.json'), project)
    const html = await readFile(resolve(import.meta.dirname, '../dist/Thumbsim.html'), 'utf8').catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (html) await save(join(out, 'replay.html'), embedProject(html, project))
    console.log(
      join(out, afterScreen),
      t(
        'を確認してください。タップ結果の成否は未判定です。',
        '— Check this image to confirm the result of the tap.',
      ),
    )
  } finally {
    await cua('end_session').catch(() => {})
    await rm(temp, { recursive: true, force: true })
    if (fresh) await rmdir(out).catch(() => {})
  }
}
