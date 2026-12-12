import { t } from './i18n.ts'
import type { Images, Scenario, Step } from './scenario.ts'
import type { Point } from './reach.ts'

type Sample = { ms: number; url: string }
type Tap = Point & { ms: number; ackMs?: number; label: string }

function timestamp(ms: number) {
  const value = Math.round(ms)
  if (!Number.isSafeInteger(value) || value < 0)
    throw Error(t('録画時刻が不正です。', 'Invalid recording timestamp.'))
  return value
}

// Frames and taps use one monotonic clock. Keep the last sample at each
// rounded millisecond so a seek cannot land on an earlier duplicate.
function samples(frames: Sample[], end: number) {
  const ordered: Sample[] = []
  for (const frame of frames) {
    const ms = timestamp(frame.ms)
    if (ms > end) break
    const previous = ordered.at(-1)
    if (previous && previous.ms > ms)
      throw Error(t('録画フレームの時刻が逆転しています。', 'The recording frames are out of order.'))
    if (previous?.ms === ms) previous.url = frame.url
    else ordered.push({ ms, url: frame.url })
  }
  return ordered
}

export function buildTrace(
  title: string,
  frames: Sample[],
  taps: Tap[],
  endMs: number,
): { scenario: Scenario; images: Images } {
  if (!title.trim() || !taps.length || taps.length > 100)
    throw Error(t('タイトルと1〜100件のタップが必要です。', 'Provide a title and 1–100 taps.'))
  const end = timestamp(endMs)
  const sequence = samples(frames, end)
  const contacts = taps.map((tap) => timestamp(tap.ms))
  if (!sequence.length || sequence[0].ms > contacts[0])
    throw Error(t('最初のタップ前の画面がありません。', 'Missing screen before the first tap.'))
  if (contacts[contacts.length - 1] > end)
    throw Error(t('録画の終了時刻がタップより前です。', 'The recording ends before the last tap.'))
  const starts = contacts.map((ms, i) => {
    if (i > 0 && ms - contacts[i - 1] < 820)
      throw Error(t('タップの間隔は820ミリ秒以上空けてください。', 'Leave at least 820 ms between taps.'))
    return i === 0 ? Math.max(sequence[0].ms, ms - 700) : ms - 400
  })

  const images: Images = {}
  const names = new Map<string, string>()
  function asset(url: string) {
    const found = names.get(url)
    if (found) return found
    const mime = /^data:image\/(jpeg|png);base64,.+/i.exec(url)?.[1].toLowerCase()
    if (!mime)
      throw Error(
        t('録画フレームはJPEGまたはPNGで指定してください。', 'Use JPEG or PNG for recorded frames.'),
      )
    const name = 'frame-' + String(names.size + 1).padStart(5, '0') + '.' + (mime === 'jpeg' ? 'jpg' : 'png')
    images[name] = url
    names.set(url, name)
    return name
  }

  let cursor = 0
  const steps = taps.map(({ x, y, label }, i): Step => {
    if (!label.trim() || ![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
      throw Error(
        t(
          `操作 ${i + 1} のラベルまたは座標が不正です。`,
          `Invalid label or coordinates for action ${i + 1}.`,
        ),
      )
    const start = starts[i]
    const contactMs = contacts[i] - start
    // Cua acknowledges dispatch, not completion of the target app's UI.
    // Preserve this input interval, including driver delays, in the replay.
    const ack = taps[i].ackMs
    const releaseMs = Math.max(contactMs + 120, ack === undefined ? 0 : timestamp(ack) - start)
    // A boundary sample belongs to the next tap. Seed its frame 0 with
    // the last known screen even if no new sample arrived during a pause.
    const next = starts[i + 1]
    if (next !== undefined && start + releaseMs > next)
      throw Error(t('操作時刻が重なっています。', 'Action times overlap.'))
    while (cursor + 1 < sequence.length && sequence[cursor + 1].ms <= start) cursor++
    const screen = asset(sequence[cursor].url)
    const local = [{ ms: 0, screen }]
    while (cursor + 1 < sequence.length && (next === undefined || sequence[cursor + 1].ms < next)) {
      const sample = sequence[++cursor]
      local.push({ ms: sample.ms - start, screen: asset(sample.url) })
    }
    const durationMs = Math.max((next ?? end) - start, releaseMs)
    return {
      action: 'tap',
      label,
      x,
      y,
      screen,
      recording: { durationMs, contactMs, releaseMs, frames: local },
    }
  })
  return { scenario: { version: 1, title, steps }, images }
}
