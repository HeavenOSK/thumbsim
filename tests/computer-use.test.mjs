import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { sync, synchronize } from '../skills/thumbsim/scripts/computer-use.mjs'

const startAt = 1740000000000
const capture = {
  startAt,
  durationMs: 20000,
  frames: [0, 2800, 3100, 4100, 5120, 7600].map((ms) => ({ ms, url: 'data:image/png;base64,' + ms })),
}
const first = { label: 'Play', x: 0.5, y: 0.8, at: startAt + 3000, ackAt: startAt + 3260 }
const second = { ...first, label: 'Favorite', x: 0.88, at: startAt + 5000, ackAt: startAt + 5180 }
const log = { title: 'Drift', taps: [first, second] }

test('align Computer Use wall-clock dispatch with the device clock; retain results and trim idle tails', () => {
  const p = synchronize(capture, log)
  const [a, b] = p.scenario.steps.map((step) => step.recording)
  assert.equal(a.contactMs, 700)
  assert.equal(a.releaseMs, 960)
  assert.equal(a.durationMs + b.contactMs - a.contactMs, 2000)
  assert.equal(b.releaseMs - b.contactMs, 180)
  assert.equal(b.durationMs - b.releaseMs, 1500)
  assert.equal(Object.values(p.images).at(-1), 'data:image/png;base64,5120')
  const clipped = synchronize(capture, { ...log, tailMs: 30000 })
  assert.equal(clipped.scenario.steps[1].recording.durationMs, 20000 - 4600)
})

test('sync uses the requested hand without changing unspecified grip or screen dimensions', () => {
  const { options } = synchronize(capture, { ...log, setup: { side: 'left' } })
  assert.deepEqual(options, { device: 'standard', side: 'left', span: 190, grip: 75, view: 'pov' })
  assert.throws(() => synchronize(capture, { ...log, setup: { span: -1 } }))
})

test('invalid timing or coordinates never produce a guessed tap', () => {
  for (const patch of [
    { at: startAt - 1 },
    { ackAt: undefined },
    { ackAt: startAt + 20001 },
    { at: first.ackAt + 1 },
    { at: first.at + 1, ackAt: first.ackAt + 1 },
    { x: -0.1 },
    { y: undefined },
    { label: '' },
  ]) {
    assert.throws(() => synchronize(capture, { ...log, taps: [first, { ...second, ...patch }] }))
  }
  assert.throws(() => synchronize(capture, { ...log, taps: [] }))
  assert.throws(() => synchronize(capture, { ...log, tailMs: -1 }))
  assert.throws(() => synchronize(capture, { ...log, taps: [{ ...first, ackAt: first.at - 1 }] }))
  assert.throws(() => synchronize(capture, { ...log, taps: [{ ...first, at: startAt - 1 }] }))
})

test('sync is offline, never overwrites an existing take, and allows fixing a log before rendering', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'thumbsim-cu-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  await writeFile(join(dir, 'capture.json'), JSON.stringify(capture))
  await writeFile(join(dir, 'taps.json'), '{}')
  await assert.rejects(sync(dir))
  await writeFile(join(dir, 'taps.json'), JSON.stringify(log))
  const path = await sync(dir)
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), synchronize(capture, log))
  await assert.rejects(sync(dir), { code: 'EEXIST' })
})
