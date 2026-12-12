import assert from 'node:assert/strict'
import test from 'node:test'
import { buildTrace } from '../src/trace.ts'
import { frame, initial, parseScenario, timeline } from '../src/scenario.ts'

const jpg = (letter: string) => 'data:image/jpeg;base64,' + letter
const png = 'data:image/png;base64,ABC='
const tap = (ms: number) => ({ ms, x: 0.5, y: 0.8, label: '再生' })

test('trim only the lead-in, preserve tap spacing and source timestamps, and deduplicate images', () => {
  const frames = [
    { ms: 0, url: jpg('unrelated') },
    { ms: 299.2, url: jpg('idle') },
    { ms: 999.3, url: jpg('before') },
    { ms: 999.8, url: jpg('displaced') },
    { ms: 1000.1, url: png },
    { ms: 1052.5, url: jpg('playing') },
    { ms: 1420, url: png },
    { ms: 1990, url: jpg('idle') },
    { ms: 2799.7, url: jpg('final') },
    { ms: 2801, url: jpg('late') },
  ]
  const original = structuredClone(frames)
  const { scenario, images } = buildTrace('テスト', frames, [tap(1000.2), tap(1820.1)], 2800.3)
  assert.deepEqual(frames, original)
  assert.deepEqual(parseScenario(scenario, images), scenario)
  assert.deepEqual(timeline(scenario), { starts: [0, 1120], duration: 2500 })
  assert.deepEqual(
    scenario.steps.map((s) => [s.recording?.contactMs, s.recording?.releaseMs]),
    [
      [700, 820],
      [400, 520],
    ],
  )
  assert.deepEqual(
    scenario.steps.map((s) => s.recording?.frames.map((f) => f.ms)),
    [
      [0, 699, 700, 753],
      [0, 570, 1380],
    ],
  )
  assert.deepEqual(Object.values(images), [jpg('idle'), jpg('before'), png, jpg('playing'), jpg('final')])
  assert.match(scenario.steps[0].screen, /\.jpg$/)
  assert.match(scenario.steps[1].screen, /\.png$/)
  const at = (ms: number) => frame(scenario, ms, initial)
  const url = (ms: number) => images[at(ms).screen]
  assert.equal(url(699.9), jpg('before'))
  assert.equal(at(699.9).down, false)
  assert.equal(url(700), png)
  assert.equal(at(700).down, true)
  assert.equal(at(820).down, false)
  assert.equal(url(1119), jpg('playing'))
  assert.equal(url(1120), png)
  assert.equal(at(1520).down, true)
  assert.equal(url(2500), jpg('final'))
})

test('a long pause can span several taps without producing new frames', () => {
  const { scenario, images } = buildTrace(
    '静止',
    [
      { ms: 200, url: jpg('first') },
      { ms: 620, url: png },
      { ms: 28900, url: jpg('last') },
    ],
    [tap(400), tap(1400), tap(28000)],
    30000,
  )
  assert.deepEqual(timeline(scenario), { starts: [0, 800, 27400], duration: 29800 })
  assert.equal(scenario.steps[1].recording?.frames.length, 1)
  assert.equal(scenario.steps[1].screen, scenario.steps[2].screen)
  assert.equal(images[frame(scenario, 28699, initial).screen], png)
  assert.equal(images[frame(scenario, 28700, initial).screen], jpg('last'))
  assert.deepEqual(parseScenario(scenario, images), scenario)
})

test('keep the contact interval if recording stops immediately, reject invalid events', () => {
  const frames = [{ ms: 100, url: png }]
  const { scenario, images } = buildTrace('タップ', frames, [tap(500)], 501)
  assert.equal(timeline(scenario).duration, 520)
  assert.deepEqual(parseScenario(scenario, images), scenario)
  for (const taps of [
    [],
    [tap(0)],
    [tap(1500)],
    [tap(200), tap(1019)],
    [{ ...tap(100), x: 2 }],
    [tap(NaN)],
  ]) {
    assert.throws(() => buildTrace('タップ', frames, taps, 1300))
  }
  assert.throws(() => buildTrace('タップ', [], [tap(500)], 700))
  assert.throws(() => buildTrace('タップ', [{ ms: 0, url: 'file:///fixture.jpg' }], [tap(500)], 700))
})

test('the 3D thumb stays down until input dispatch returns', () => {
  const p = buildTrace(
    'tap',
    [{ ms: 0, url: 'data:image/jpeg;base64,YQ==' }],
    [{ label: 'tap', x: 0.5, y: 0.5, ms: 1040, ackMs: 1470 }],
    2000,
  )
  const r = p.scenario.steps[0].recording!
  assert.equal(r.contactMs, 700)
  assert.equal(r.releaseMs - r.contactMs, 430)
})
