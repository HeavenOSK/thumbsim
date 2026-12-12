import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assets, validate } from '../cli/scenario.mjs'

test('CLI preserves relative timestamps and loads only frames in the selected directory', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'thumbsim-frames-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const start = { ms: 0, screen: 'start.jpg' }
  const recording = {
    durationMs: 990,
    contactMs: 340,
    releaseMs: 520,
    frames: [start, { ms: 76, screen: 'progress.jpg' }, { ms: 700, screen: 'end.png' }],
  }
  const tap = { screen: start.screen, action: 'tap', x: 0.5, y: 0.806, label: '再生', recording }
  const build = (change) => ({ version: 1, title: '再生', steps: [{ ...tap, ...change }] })
  const scenario = validate(build({}))
  assert.deepEqual(scenario, build({}))
  for (const { screen } of recording.frames) await writeFile(join(dir, screen), screen)
  await writeFile(join(dir, 'unrelated.jpg'), 'private')
  assert.deepEqual(Object.keys(await assets(dir, scenario)), ['start.jpg', 'progress.jpg', 'end.png'])
  for (const screen of ['missing.jpg', '../unrelated.jpg']) {
    await assert.rejects(
      assets(dir, validate(build({ recording: { ...recording, frames: [start, { ms: 1, screen }] } }))),
    )
  }
  assert.throws(() => validate(build({ action: 'drag', endX: 0.1, endY: 0.3 })))
  assert.throws(() => validate(build({ afterScreen: 'end.png' })))
  for (const change of [
    { contactMs: -1 },
    { contactMs: 520 },
    { releaseMs: 999 },
    { releaseMs: 519.1 },
    { frames: [] },
    { frames: [start, start] },
    { frames: [start, { ...start, ms: 1000 }] },
    { frames: [{ ms: 0, screen: 'other.png' }] },
  ]) {
    assert.throws(() => validate(build({ recording: { ...recording, ...change } })))
  }
})
