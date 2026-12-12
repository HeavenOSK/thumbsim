import { t, type Language } from './i18n.ts'
import { assess, assessPath, devices, spans, type Setup, type Point } from './reach.ts'

// Frame times and finger contact share the same step-relative clock.
export type Recording = {
  durationMs: number
  contactMs: number
  releaseMs: number
  frames: { ms: number; screen: string }[]
}
export type Step = Point & {
  screen: string
  afterScreen?: string
  recording?: Recording
  label: string
  action: 'tap' | 'drag'
  endX?: number
  endY?: number
}
export type Scenario = { version: 1; title: string; steps: Step[] }
export type Images = Record<string, string>
export type View = 'pov' | 'orbit' | 'back'
export const initial: Setup = { device: 'standard', side: 'right', span: 190, grip: 75 }
export function createDemo(lang: Language): Scenario {
  const text = (ja: string, en: string) => (lang === 'ja' ? ja : en)
  return {
    version: 1,
    title: text('音楽プレーヤー', 'Music player'),
    steps: [
      { label: text('曲を再生する', 'Play track'), screen: 'player.png', action: 'tap', x: 0.5, y: 0.799 },
      {
        label: text('お気に入りに追加', 'Add to favorites'),
        screen: 'playing.png',
        action: 'tap',
        x: 0.882,
        y: 0.604,
      },
      {
        label: text('再生位置を戻す', 'Seek backward'),
        screen: 'favorite.png',
        action: 'drag',
        x: 0.65,
        y: 0.686,
        endX: 0.13,
        endY: 0.686,
      },
      {
        label: text('次の曲に進む', 'Skip to next track'),
        screen: 'seek.png',
        action: 'tap',
        x: 0.745,
        y: 0.799,
      },
      {
        label: text('プレーヤーを閉じる', 'Close player'),
        screen: 'next.png',
        action: 'tap',
        x: 0.1,
        y: 0.104,
      },
    ],
  }
}
export const demo = createDemo('ja')

function point(v: unknown) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1
}
function parseRecording(step: Step, i: number, images: Images): Recording | undefined {
  const r = step.recording
  if (r === undefined) return
  const error = new Error(
    t(
      `操作 ${i + 1} の録画時刻または画像を確認してください。`,
      `Check recording times and images for action ${i + 1}.`,
    ),
  )
  if (!r || step.action !== 'tap' || step.afterScreen !== undefined) throw error
  const { durationMs, contactMs, releaseMs, frames } = r
  if (
    ![durationMs, contactMs, releaseMs].every(Number.isSafeInteger) ||
    !(0 <= contactMs && contactMs < releaseMs && releaseMs <= durationMs) ||
    !Array.isArray(frames) ||
    frames[0]?.ms !== 0 ||
    frames[0].screen !== step.screen
  )
    throw error
  const checked = frames.map((item, index) => {
    if (
      !Number.isSafeInteger(item?.ms) ||
      item.ms > durationMs ||
      (index > 0 && item.ms <= frames[index - 1].ms) ||
      typeof item.screen !== 'string' ||
      !item.screen.trim() ||
      !Object.hasOwn(images, item.screen)
    )
      throw error
    return { ms: item.ms, screen: item.screen }
  })
  return { durationMs, contactMs, releaseMs, frames: checked }
}
export function parseScenario(input: unknown, images: Images): Scenario {
  const raw = input as Scenario
  if (
    !raw ||
    raw.version !== 1 ||
    typeof raw.title !== 'string' ||
    !raw.title.trim() ||
    !Array.isArray(raw.steps) ||
    raw.steps.length < 1 ||
    raw.steps.length > 100
  )
    throw new Error(
      t(
        'version: 1、title、steps（1〜100件）が必要です。',
        'A scenario needs version 1, a title, and 1–100 steps.',
      ),
    )
  const steps = raw.steps.map((s, i): Step => {
    const names = s?.afterScreen === undefined ? [s?.screen] : [s.screen, s.afterScreen]
    for (const name of names) {
      if (typeof name !== 'string' || !name.trim() || !Object.hasOwn(images, name))
        throw new Error(
          t(`操作 ${i + 1} の画像が見つかりません。`, `Missing image for action ${i + 1}. `) + (name ?? ''),
        )
    }
    if (
      typeof s.label !== 'string' ||
      !s.label.trim() ||
      !['tap', 'drag'].includes(s.action) ||
      !point(s.x) ||
      !point(s.y) ||
      (s.action === 'drag' && (!point(s.endX) || !point(s.endY)))
    )
      throw new Error(
        t(
          `操作 ${i + 1} の内容または座標（0〜1）を確認してください。`,
          `Check the details and coordinates (0–1) for action ${i + 1}.`,
        ),
      )
    const recording = parseRecording(s, i, images)
    return {
      label: s.label,
      screen: s.screen,
      ...(s.afterScreen && { afterScreen: s.afterScreen }),
      ...(recording && { recording }),
      action: s.action,
      x: s.x,
      y: s.y,
      ...(s.action === 'drag' ? { endX: s.endX, endY: s.endY } : {}),
    }
  })
  return { version: 1, title: raw.title, steps }
}
export const pathOf = (step: Step) =>
  step.action === 'tap'
    ? [{ x: step.x, y: step.y }]
    : [
        { x: step.x, y: step.y },
        { x: step.endX!, y: step.endY! },
      ]
export function evaluate(s: Scenario, setup: Setup) {
  let blockedByStep: number | undefined
  return s.steps.map((step, i) => {
    const path = pathOf(step)
    const result = assessPath(setup, path)
    if (step.recording && result.status === 'outside') blockedByStep ??= i + 1
    return {
      index: i + 1,
      label: step.label,
      screen: step.screen,
      ...(step.recording && { recording: step.recording }),
      ...(blockedByStep && { blockedByStep }),
      ...(step.afterScreen && {
        afterScreen: step.afterScreen,
        afterScreenShown: !blockedByStep && result.status !== 'outside',
      }),
      action: step.action,
      path,
      ...result,
    }
  })
}
export function matrix(s: Scenario, grip: number) {
  return Object.keys(devices).flatMap((device) =>
    (['left', 'right'] as const).flatMap((side) =>
      spans.map((span) => {
        const setup = { device: device as Setup['device'], side, span, grip }
        const results = evaluate(s, setup)
        return {
          ...setup,
          steps: results.map((x) => x.status),
          worstMargin: Math.min(...results.map((x) => x.margin)),
          complete: results.every((x) => x.status !== 'outside'),
        }
      }),
    ),
  )
}
// Straight-line distances between intended screen points. No home position,
// extra motion above the screen, or return after the last action is assumed.
function plannedTravel(results: ReturnType<typeof evaluate>, device: Setup['device']) {
  const { screenW, screenH } = devices[device]
  const distance = (a: Point, b: Point) => Math.hypot((b.x - a.x) * screenW, (b.y - a.y) * screenH)
  const steps = []
  let betweenMm = 0
  let dragMm = 0
  let previous: Point | undefined
  let longestHop: { fromStep: number; toStep: number; mm: number } | null = null
  let firstUnreachableStep: number | null = null
  const reachablePrefix = { stepCount: 0, plannedMm: 0 }

  for (const { index, path, status } of results) {
    const hop = previous ? distance(previous, path[0]) : 0
    if (previous && (!longestHop || hop > longestHop.mm)) {
      longestHop = { fromStep: index - 1, toStep: index, mm: hop }
    }
    let drag = 0
    for (let i = 1; i < path.length; i++) drag += distance(path[i - 1], path[i])
    previous = path[path.length - 1]
    betweenMm += hop
    dragMm += drag
    steps.push({ index, betweenMm: hop, dragMm: drag, plannedMm: hop + drag })

    // A partially reachable gesture is not a completed step.
    if (status === 'outside') firstUnreachableStep ??= index
    if (firstUnreachableStep === null) {
      reachablePrefix.stepCount = index
      reachablePrefix.plannedMm = betweenMm + dragMm
    }
  }
  return {
    plannedMm: betweenMm + dragMm,
    betweenMm,
    dragMm,
    steps,
    longestHop,
    reachablePrefix,
    firstUnreachableStep,
  }
}

export function report(s: Scenario, setup: Setup) {
  const steps = evaluate(s, setup)
  return {
    version: 1,
    title: s.title,
    setup,
    steps,
    travel: plannedTravel(steps, setup.device),
    matrix: matrix(s, setup.grip),
    notes: t(
      '握りを固定した推定値です（mm）。余裕が負なら範囲外です。16 mm は仮の目安です。各操作の到達は個別に判定します。画面上の予定距離は範囲外の位置も含み、連続して届く区間は最初の範囲外操作の直前までです。実測値ではありません。',
      'Fixed-grip model, mm. Negative margin = outside. 16 mm easy inset is heuristic. Each step is tested independently. Travel uses planned 2D screen paths, including unreachable targets. The reachable prefix stops before the first unreachable step. Not user study results.',
    ),
  }
}
// Hold the observed result for a second after the thumb returns to rest.
// Do not stretch the gesture itself or shift subsequent steps across setups.
const motionMs = (s: Step) => s.recording?.durationMs ?? (s.action === 'drag' ? 2400 : 1600)
export const lengthOf = (s: Step) => motionMs(s) + (s.afterScreen ? 1000 : 0)
export function timeline(s: Scenario) {
  let duration = 0
  const starts = s.steps.map((v) => {
    const start = duration
    duration += lengthOf(v)
    return start
  })
  return { duration, starts }
}
export function locate(s: Scenario, ms: number) {
  const { starts } = timeline(s)
  const index = Math.max(
    0,
    starts.findLastIndex((n) => ms >= n),
  )
  const elapsedMs = Math.max(0, ms - starts[index])
  return { index, elapsedMs, t: Math.min(1, elapsedMs / motionMs(s.steps[index])) }
}
export const mix = (a: number, b: number, r: number) => a + (b - a) * r
const ease = (x: number) => x * x * (3 - 2 * x)
export function recordedMotion(elapsedMs: number, contactMs: number, releaseMs: number) {
  const approach = 1 + (elapsedMs - contactMs) / 320
  const retreat = 1 - (elapsedMs - releaseMs) / 260
  return {
    amount: ease(Math.max(0, Math.min(1, approach, retreat))),
    down: elapsedMs >= contactMs && elapsedMs < releaseMs,
  }
}
function recordedScreen(r: Recording, ms: number) {
  // A direct seek must resolve to the same image as continuous playback.
  let lo = 0,
    hi = r.frames.length
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (r.frames[mid].ms <= ms) lo = mid
    else hi = mid
  }
  return r.frames[lo].screen
}
export function frame(s: Scenario, ms: number, setup: Setup) {
  const { index, t, elapsedMs } = locate(s, ms)
  const step = s.steps[index]
  const r = step.recording
  const drag = step.action === 'drag'
  const down = drag ? 0.23 : 0.36,
    up = drag ? 0.78 : 0.64
  const progress = r ? (elapsedMs - r.contactMs) / (r.releaseMs - r.contactMs) : (t - down) / (up - down)
  const f = ease(Math.max(0, Math.min(progress, 1)))
  const target = { x: mix(step.x, step.endX ?? step.x, f), y: mix(step.y, step.endY ?? step.y, f) }
  const a = assess(setup, target)
  // Later frames depend on earlier interactions. Recompute this barrier on
  // every seek so changes to hand size or side never leave stale state.
  const blocked = s.steps.find(
    (v, i) => i < index && v.recording && assess(setup, v).status === 'outside',
  )?.recording
  const motion = r
    ? recordedMotion(elapsedMs, r.contactMs, r.releaseMs)
    : {
        amount: ease(Math.min(1, t / down, (1 - t) / (1 - up))),
        down: t >= down && t < up,
      }
  // A drag may finish in reach even if the thumb could not reach its start.
  const afterScreenShown =
    !blocked && !!step.afterScreen && t >= up && assessPath(setup, pathOf(step)).status !== 'outside'
  let screen = afterScreenShown ? step.afterScreen! : step.screen
  if (blocked) screen = recordedScreen(blocked, blocked.contactMs - 1)
  else if (r)
    screen = recordedScreen(r, a.status === 'outside' ? Math.min(elapsedMs, r.contactMs - 1) : elapsedMs)
  return {
    target,
    ...a,
    amount: blocked ? 0 : motion.amount,
    down: !blocked && (!r || a.status !== 'outside') && motion.down,
    progress: f,
    index,
    step,
    t,
    screen,
    afterScreenShown,
  }
}
export type Frame = ReturnType<typeof frame>
