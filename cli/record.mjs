// A single short take on an inspected Simulator. The same tap clock and
// recorded project format are used by the interactive live session.
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { t } from './i18n.mjs'
import { initial } from '../src/scenario.ts'
import { assess } from '../src/reach.ts'
import { buildTrace } from '../src/trace.ts'
import { openDevice } from './live-device.mjs'
import { startFilm } from './device-film.mjs'
import { coordinates } from './simulator.mjs'

function rectangle(box, width, height) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isInteger) || box[2] < 32 || box[3] < 32)
    throw Error(
      t(
        '表示領域と照合箇所は PNG の左,上,幅,高さで指定してください',
        'Specify the viewport and anchor in PNG pixels as left,top,width,height.',
      ),
    )
  return coordinates(box.join(','), '0,0', width, height).crop
}

export function recordingOptions(setup) {
  const { device, side, grip, span } = { ...initial, ...setup }
  if (
    !['mini', 'standard', 'max'].includes(device) ||
    !['left', 'right'].includes(side) ||
    !Number.isInteger(grip) ||
    grip < 50 ||
    grip > 105 ||
    !Number.isInteger(span) ||
    span < 161 ||
    span > 220
  )
    throw Error(t('端末または握りの指定が不正です', 'Invalid device or grip settings.'))
  return { device, side, grip, span, view: 'pov' }
}

export function prepare({ title, viewport, anchor, steps, setup = {} }, { width, height }) {
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    !Array.isArray(steps) ||
    !steps.length ||
    steps.length > 12
  )
    throw Error(t('タイトルと1〜12件のタップを指定してください', 'Provide a title and 1–12 taps.'))
  rectangle(viewport, width, height)
  const crop = rectangle(anchor, width, height)
  const [l, top, w, h] = viewport
  const [x0, y0, a, b] = anchor
  if (w >= h || x0 < l || y0 < top || x0 + a > l + w || y0 + b > top + h)
    throw Error(t('縦画面の中に照合箇所を指定してください', 'Choose an anchor inside the portrait display.'))
  const options = recordingOptions(setup)
  let total = 0
  const actions = steps.map(({ label, x, y, waitMs = 1200, action = 'tap' }, i) => {
    if (
      action !== 'tap' ||
      typeof label !== 'string' ||
      !label.trim() ||
      label.length > 120 ||
      ![x, y].every(Number.isFinite) ||
      !Number.isInteger(waitMs) ||
      waitMs < 820 ||
      waitMs > 10000
    )
      throw Error(
        t(
          `操作 ${i + 1} のラベル、座標、待ち時間（820〜10000 ms）を確認してください`,
          `Check the label, coordinates, and wait time (820–10000 ms) for step ${i + 1}.`,
        ),
      )
    total += waitMs
    const { pixel, point } = coordinates(viewport.join(','), [x, y].join(','), width, height)
    const result = assess(options, point)
    if (result.status === 'outside')
      throw Error(
        t(
          `操作 ${i + 1} は指定した握りで範囲外（${result.margin.toFixed(1)} mm）です。タップしていません`,
          `Step ${i + 1} is outside reach for this grip (${result.margin.toFixed(1)} mm). No taps were sent.`,
        ),
      )
    return { label, point, pixel, waitMs }
  })
  if (total > 24000)
    throw Error(t('待ち時間の合計を24秒以内にしてください', 'Keep the total wait time within 24 seconds.'))
  return { title, options, crop, actions }
}

// The agent selects a distinctive region such as a persistent title. Reject
// blank references and changes to that region. This is not an app-state oracle.
export function fingerprint(bytes, crop) {
  const pixels = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'image2pipe',
      '-c:v',
      'png',
      '-i',
      'pipe:0',
      '-vf',
      crop + ',scale=96:48:flags=area',
      '-frames:v',
      '1',
      '-pix_fmt',
      'gray',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { input: bytes, timeout: 3000 },
  )
  if (pixels.length !== 96 * 48 || Math.max(...pixels) - Math.min(...pixels) < 35)
    throw Error(
      t('照合箇所に固定の見出しやアイコンを含めてください', 'Include a fixed heading or icon in the anchor.'),
    )
  return pixels
}

const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'))

export async function record(dir, driver = { openDevice, startFilm, fingerprint, pause }) {
  const { geometry, steps } = await readJSON(join(dir, 'simulator.json'))
  if (steps.length)
    throw Error(
      t(
        '単発タップの記録と連続収録は別のフォルダを使ってください',
        'Use separate folders for single taps and continuous recording.',
      ),
    )
  const { title, options, crop, actions } = prepare(await readJSON(join(dir, 'plan.json')), geometry)
  const reference = driver.fingerprint(await readFile(join(dir, 'window.png')), crop)
  const out = join(dir, 'take')
  // Exclusive, permanent claim. A timeout or failed render must not lead to
  // a repeat of a possibly delivered tap, even from another process.
  await mkdir(out, { mode: 0o700 })
  const device = await driver.openDevice(geometry.udid)
  const taps = []
  let film
  const check = async () => {
    const frame = await device.read()
    if (
      !isDeepStrictEqual(frame.geometry, geometry) ||
      !reference.equals(driver.fingerprint(frame.bytes, crop))
    )
      throw Error(t('対象ウィンドウか照合箇所が変わりました', 'The target window or anchor changed.'))
    return frame
  }
  try {
    await check()
    film = await driver.startFilm(geometry.udid)
    await driver.pause(600)
    for (const { label, point, pixel, waitMs } of actions) {
      const frame = await check()
      const now = performance.now()
      if (now - frame.at > 1500 || now - film.start + waitMs > 30000)
        throw Error(t('画面の取得または収録が制限時間を超えました', 'Screen capture or recording timed out.'))
      const { at } = await device.tap(pixel)
      taps.push({
        ...point,
        label,
        ms: Math.round(at - film.start),
        ackMs: Math.round(performance.now() - film.start),
      })
      await driver.pause(waitMs)
    }
    const { frames, end } = await film.finish()
    const project = { ...buildTrace(title, frames, taps, end - film.start), options }
    const file = join(out, 'project.json')
    await writeFile(file, JSON.stringify(project), { mode: 0o600, flag: 'wx' })
    return file
  } catch (error) {
    await film?.cancel()
    throw Error(
      t(
        `${error.message}。応答済み ${taps.length} 件。再送せず現在の画面を確認してください`,
        `${error.message} Acknowledged taps so far: ${taps.length}. Check the current screen without retrying.`,
      ),
    )
  } finally {
    await device.close()
  }
}
