import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  frame,
  initial,
  parseScenario,
  recordedMotion,
  report,
  timeline,
  type Scenario,
  type Step,
} from '../src/scenario.ts'

const recording = {
  durationMs: 1213,
  contactMs: 510,
  releaseMs: 613,
  frames: [
    { ms: 0, screen: 'idle.png' },
    { ms: 396, screen: 'ready.png' },
    { ms: 510, screen: 'feedback.png' },
    { ms: 553, screen: 'playing.png' },
    { ms: 1010, screen: 'progress.png' },
    { ms: 1213, screen: 'final.png' },
  ],
}
const images = Object.fromEntries(recording.frames.map((f) => [f.screen, 'data']))
const tap: Step = { action: 'tap', screen: 'idle.png', x: 0.5, y: 0.8, label: '再生', recording }
const scenario: Scenario = { version: 1, title: 'Drift の再生画面', steps: [tap] }

test('recorded approach and retreat share exact contact boundaries with the live hand', () => {
  const motion = (ms: number) => recordedMotion(ms, 510, 613)
  assert.deepEqual(motion(189), { amount: 0, down: false })
  assert.equal(motion(350).amount, 0.5)
  assert.deepEqual(motion(510), { amount: 1, down: true })
  assert.deepEqual(motion(612.99), { amount: 1, down: true })
  assert.deepEqual(motion(613), { amount: 1, down: false })
  assert.equal(motion(743).amount, 0.5)
  assert.equal(motion(873).amount, 0)
  assert.deepEqual(recordedMotion(0, 0, 1), { amount: 1, down: true })
})

test('step-relative frame clock works with partial seeks, irregular samples and mixed recordings', () => {
  const mixed: Scenario = {
    ...scenario,
    steps: [{ ...tap, recording: undefined, afterScreen: 'ready.png' }, tap, tap],
  }
  assert.deepEqual(timeline(mixed), { starts: [0, 2600, 3813], duration: 5026 })
  for (const [ms, screen] of [
    [5026, 'final.png'],
    [3813, 'idle.png'],
    [3812.99, 'progress.png'],
    [3153, 'playing.png'],
    [3110, 'feedback.png'],
    [3109.99, 'ready.png'],
    [2600, 'idle.png'],
    [2599, 'ready.png'],
  ] as const) {
    assert.equal(frame(mixed, ms, initial).screen, screen)
  }
  for (const ms of [0, 340, 510, 600, 613, 742, 888]) {
    const f = frame(mixed, 2600 + ms, initial)
    assert.deepEqual({ amount: f.amount, down: f.down }, recordedMotion(ms, 510, 613))
  }
  assert.deepEqual(report(mixed, initial).steps[1].recording, recording)
})

test('an unreachable recorded tap freezes the last pre-contact frame across seeks and later actions', () => {
  const mixed: Scenario = {
    ...scenario,
    steps: [{ ...tap, x: 0.9, y: 0.79 }, tap, { ...tap, recording: undefined, afterScreen: 'progress.png' }],
  }
  const left = { ...initial, side: 'left' as const, span: 170 }
  assert.equal(frame(mixed, 4400, left).screen, 'ready.png')
  assert.equal(frame(mixed, 1724, left).amount, 0)
  assert.equal(frame(mixed, 511, left).down, false)
  assert.equal(frame(mixed, 511, left).screen, 'ready.png')
  assert.equal(frame(mixed, 200, left).screen, 'idle.png')
  assert.equal(frame(mixed, 1724, initial).screen, 'feedback.png')
  assert.equal(frame(mixed, 1724, initial).down, true)
  const rows = report(mixed, left).steps
  assert.deepEqual(
    rows.map((row) => row.blockedByStep),
    [1, 1, 1],
  )
  assert.equal(rows[2].afterScreenShown, false)
})

test('recordings must use a valid tap clock and known images', () => {
  const parse = (change: object) => parseScenario({ ...scenario, steps: [{ ...tap, ...change }] }, images)
  assert.deepEqual(parse({}), scenario)
  assert.throws(() => parse({ afterScreen: 'progress.png' }))
  assert.throws(() => parse({ action: 'drag', endX: 0.6, endY: 0.6 }))
  assert.throws(() => parse({ recording: null }))
  const first = recording.frames[0]
  for (const change of [
    { durationMs: 0 },
    { contactMs: -1 },
    { contactMs: 613 },
    { releaseMs: 1214 },
    { releaseMs: 512.5 },
    { frames: [] },
    { frames: [{ ...first, ms: 1 }] },
    { frames: [{ ...first, screen: 'ready.png' }] },
    { frames: [first, first] },
    { frames: [first, null] },
    { frames: [first, { ms: 1, screen: 'toString' }] },
    { frames: [first, { ms: 1, screen: 'other.png' }] },
    { frames: [first, { ...first, ms: 1214 }] },
  ])
    assert.throws(() => parse({ recording: { ...recording, ...change } }))
})
