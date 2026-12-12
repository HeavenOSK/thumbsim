import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { prepare, record } from '../cli/record.mjs'

process.env.THUMBSIM_LANG = 'ja'

const geometry = { udid: 'fixture', name: 'Tests', pid: 9, window_id: 22, width: 500, height: 900 }
const step = { label: 'Play', x: 0.5, y: 0.8, waitMs: 1300 }
const plan = {
  title: 'Night Drive',
  viewport: [50, 20, 400, 840],
  anchor: [100, 150, 150, 55],
  steps: [step, { ...step, label: 'Pause' }],
}

test('preflight the whole plan including later taps, anchor, duration and reach', () => {
  for (const override of [
    { steps: [] },
    { setup: { span: 800 } },
    { anchor: [0, 0, 50, 50] },
    { viewport: [20, 30, 500, 890] },
    { steps: Array(5).fill({ ...step, waitMs: 5000 }) },
    ...[{ waitMs: 400 }, { x: '0.5' }, { y: -1 }, { label: '' }, { action: 'drag' }, { x: 0, y: 0 }].map(
      (change) => ({ steps: [step, { ...step, ...change }] }),
    ),
  ])
    assert.throws(() => prepare({ ...plan, ...override }, geometry))
})

async function fixture(t, fault) {
  const dir = await mkdtemp(join(tmpdir(), 'thumbsim-take-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'plan.json'), JSON.stringify(plan))
  await writeFile(join(dir, 'simulator.json'), JSON.stringify({ geometry, steps: [] }))
  const bytes = Buffer.from('title')
  await writeFile(join(dir, 'window.png'), bytes)
  let time = 5000,
    reads = 0
  t.mock.method(performance, 'now', () => time)
  const events = []
  const driver = {
    pause: async (ms) => {
      time += ms
    },
    fingerprint: (data) => data,
    async openDevice(id) {
      assert.equal(id, geometry.udid)
      return {
        async read() {
          reads++
          return {
            at: time - (fault === 'stale' ? 2000 : 0),
            geometry: fault === 'window' ? { ...geometry, window_id: 88 } : geometry,
            bytes: reads === 3 && fault === 'screen' ? Buffer.from('other') : bytes,
          }
        },
        async tap(pixel) {
          events.push('tap')
          assert.deepEqual(pixel, { x: 250, y: 691 })
          if (fault === 'dispatch') throw Error('uncertain')
          time += 250
          return { at: time - 250 }
        },
        async close() {
          events.push('close')
        },
      }
    },
    async startFilm(udid) {
      assert.equal(udid, geometry.udid)
      events.push('start')
      return {
        start: time,
        async finish() {
          events.push('finish')
          return {
            end: time,
            frames: [0, 1020, 2600].map((ms) => ({ ms, url: 'data:image/png;base64,' + ms })),
          }
        },
        async cancel() {
          events.push('cancel')
        },
      }
    },
  }
  return { run: () => record(dir, driver), events }
}

test('one take produces a timed project, preserving the dispatch interval and inter-tap delay', async (t) => {
  const { run, events } = await fixture(t)
  const result = JSON.parse(await readFile(await run(), 'utf8'))
  assert.deepEqual(events, ['start', 'tap', 'tap', 'finish', 'close'])
  const [first, second] = result.scenario.steps.map((s) => s.recording)
  assert.equal(first.contactMs, 600)
  assert.equal(first.releaseMs, 850)
  assert.equal(first.durationMs + second.contactMs - first.contactMs, 1550)
  assert.equal(second.frames.length, 2)
  await assert.rejects(run(), { code: 'EEXIST' })
  assert.equal(events.length, 5)
})

for (const [fault, expected] of Object.entries({
  window: ['close'],
  stale: ['start', 'cancel', 'close'],
  screen: ['start', 'tap', 'cancel', 'close'],
  dispatch: ['start', 'tap', 'cancel', 'close'],
}))
  test('stop before any subsequent input on ' + fault, async (t) => {
    const { run, events } = await fixture(t, fault)
    await assert.rejects(run(), /再送せず/)
    await assert.rejects(run(), { code: 'EEXIST' })
    assert.deepEqual(events, expected)
  })
