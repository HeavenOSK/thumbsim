// The Computer Use tool owns the UI. This module never sends input or
// requests a desktop capture. It only records one named iOS framebuffer.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { t } from '../../../cli/i18n.mjs'
import { startFilm } from '../../../cli/device-film.mjs'
import { buildTrace } from '../../../src/trace.ts'
import { recordingOptions } from '../../../cli/record.mjs'

const save = (path, data) => writeFile(path, JSON.stringify(data), { flag: 'wx', mode: 0o600 })
const load = async (path) => JSON.parse(await readFile(path, 'utf8'))

export async function capture(udid, dir, seconds = 30) {
  if (!Number.isInteger(seconds) || seconds < 2 || seconds > 30)
    throw Error(
      t('収録時間は2〜30秒の整数で指定してください。', 'Specify a whole number of seconds from 2 to 30'),
    )
  await mkdir(join(dir, '..'), { recursive: true })
  await mkdir(dir, { mode: 0o700 })
  const film = await startFilm(udid)
  try {
    // Computer Use timestamps use the host's epoch clock. Keep the actual
    // elapsed duration monotonic even when extracting frames takes time.
    const startAt = Math.round(Date.now() - (performance.now() - film.start))
    console.log(JSON.stringify({ startAt, stopAt: startAt + seconds * 1000 }))
    await pause(seconds * 1000)
    const { frames, end } = await film.finish()
    await save(join(dir, 'capture.json'), { startAt, durationMs: Math.round(end - film.start), frames })
  } catch (error) {
    await film.cancel()
    throw error
  }
}

// Times bracket dispatch through the tool, not the physical touch interval.
// Leave the original capture untouched if a timestamp needs correcting.
export function synchronize({ startAt, durationMs, frames }, { title, taps, tailMs = 1500, setup }) {
  if (
    !Number.isSafeInteger(startAt) ||
    !Number.isSafeInteger(durationMs) ||
    durationMs <= 0 ||
    !Array.isArray(frames) ||
    !frames.length
  )
    throw Error(
      t(
        'capture.json の開始時刻、収録時間、フレームを確認してください。',
        'Check the start time, duration, and frames in capture.json',
      ),
    )
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    !Array.isArray(taps) ||
    !taps.length ||
    taps.length > 12 ||
    !Number.isInteger(tailMs) ||
    tailMs < 0 ||
    tailMs > 30000
  )
    throw Error(
      t(
        'タイトル、1〜12件のタップ、省略可能な tailMs（0〜30000）を確認してください。',
        'Provide a title, 1–12 taps, and an optional tailMs from 0 to 30000',
      ),
    )
  const events = taps.map(({ at, ackAt, x, y, label }, i) => {
    if (
      !Number.isSafeInteger(at) ||
      !Number.isSafeInteger(ackAt) ||
      at < startAt ||
      ackAt < at ||
      ackAt > startAt + durationMs
    )
      throw Error(
        t(
          `タップ ${i + 1} の時刻が不正です。再送せず、時計と収録区間を確認してください。`,
          `Tap ${i + 1} has invalid timestamps. Check the host clock and recording interval. Do not resend the tap.`,
        ),
      )
    if (
      typeof label !== 'string' ||
      !label.trim() ||
      label.length > 120 ||
      ![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
    )
      throw Error(
        t(
          `タップ ${i + 1} のラベルと画面内の座標を確認してください。`,
          `Check the label and screen coordinates for tap ${i + 1}`,
        ),
      )
    return { ms: at - startAt, ackMs: ackAt - startAt, x, y, label }
  })
  const last = events.at(-1)
  const stopMs = Math.min(durationMs, Math.max(last.ms + 120, last.ackMs + tailMs))
  return { ...buildTrace(title, frames, events, stopMs), options: recordingOptions(setup) }
}

export async function sync(dir) {
  const capture = await load(join(dir, 'capture.json'))
  const inputs = await load(join(dir, 'taps.json'))
  const project = synchronize(capture, inputs)
  const out = join(dir, 'take')
  await mkdir(out, { mode: 0o700 })
  const path = join(out, 'project.json')
  await save(path, project)
  return path
}
