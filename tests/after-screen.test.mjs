import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assets, validate } from '../cli/scenario.mjs'

test('CLI loads the observed image only from the selected directory', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'thumbsim-states-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const input = (afterScreen) => ({
    version: 1,
    title: 'Drift の再生画面',
    steps: [{ screen: 'idle.png', afterScreen, label: '再生', action: 'tap', x: 0.5, y: 0.8 }],
  })
  for (const after of [null, ' ', 42, []]) assert.throws(() => validate(input(after)))
  const scenario = input('playing.jpg')
  assert.deepEqual(validate(scenario), scenario)
  await writeFile(join(dir, 'idle.png'), 'idle')
  await assert.rejects(assets(dir, scenario), /playing.jpg/)
  await writeFile(join(dir, 'playing.jpg'), 'active')
  await writeFile(join(dir, 'unused.png'), 'unused')
  await assert.rejects(assets(dir, input('../playing.jpg')))
  const images = await assets(dir, scenario)
  assert.deepEqual(Object.keys(images), ['idle.png', 'playing.jpg'])
  assert.match(images['playing.jpg'], /^data:image\/jpeg;base64,/)
})
