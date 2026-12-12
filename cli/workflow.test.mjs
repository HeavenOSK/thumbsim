import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { assets, validate } from './scenario.mjs'

const exec = promisify(execFile)
const tap = { screen: 'home.png', label: '選択', action: 'tap', x: 0.45, y: 0.9 }
const scenario = { version: 1, title: 'テスト', steps: [tap] }

test('CLI language follows the flag, environment and system locale in that order', async () => {
  const run = (args, env = {}) =>
    exec(process.execPath, [join(import.meta.dirname, 'thumbsim.mjs'), ...args], {
      env: { ...process.env, THUMBSIM_LANG: '', LC_ALL: '', LC_MESSAGES: '', LANG: 'ja_JP.UTF-8', ...env },
    })
  assert.match((await run(['--help'])).stdout, /録画オプション/)
  assert.match((await run(['--help'], { LANG: 'fr_FR.UTF-8' })).stdout, /Recording options/)
  assert.match((await run(['--help'], { THUMBSIM_LANG: 'en' })).stdout, /Recording options/)
  assert.match((await run(['--lang=ja', '--help'], { THUMBSIM_LANG: 'en' })).stdout, /録画オプション/)
  await assert.rejects(run(['render', '--lang', 'en', '--demo', '--fps', '0']), /integer from 1 to 60/)
  await assert.rejects(run(['plan', './img', '--lang', 'ja']), /操作の目的/)
  for (const args of [['--lang', 'es'], ['--lang'], ['--lang=en', '--lang', 'ja']])
    await assert.rejects(run(args), /--lang.*ja.*en/)
})

test('invalid paths, coordinates and incomplete drags are rejected', async () => {
  for (const change of [
    { x: -1 },
    { action: 'drag', endX: 0.5 },
    { y: '1' },
    { x: NaN },
    { action: 'script' },
  ]) {
    assert.throws(() => validate({ ...scenario, steps: [{ ...tap, ...change }] }))
  }
  await assert.rejects(assets(import.meta.dirname, { steps: [{ screen: '../file.png' }] }))
})

test('evaluate with a synthetic page, mock model and real MP4 round trip', { timeout: 40_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'thumbsim-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const bin = join(dir, 'bin')
  const dist = join(dir, 'dist')
  const screens = join(dir, 'screens')
  for (const folder of [bin, dist, screens]) await mkdir(folder)
  await cp(import.meta.dirname, join(dir, 'cli'), { recursive: true })
  await symlink(join(dirname(import.meta.dirname), 'node_modules'), join(dir, 'node_modules'), 'dir')

  // A closed PATH prevents any fallback to a real Codex executable.
  await symlink(process.execPath, join(bin, 'node'))
  for (const name of ['ffprobe', 'ffmpeg']) {
    const { stdout } = await exec('which', [name])
    await symlink(stdout.trim(), join(bin, name))
  }
  await writeFile(
    join(bin, 'codex'),
    `#!/usr/bin/env node
    const {readFileSync,writeFileSync} = require('node:fs')
    const args = process.argv
    const generating = args.includes('--output-schema')
    if (!args.includes('read-only') || !args.includes('--ephemeral') || !args.includes('mock')) process.exit(2)
    const inputs = args.filter((_,i) => args[i-1] === '-i')
    const prompt = readFileSync(0,'utf8')
    if (!inputs.length || !prompt || !inputs.every(f=>readFileSync(f).length>0)) process.exit(3)
    if (generating && (!prompt.includes('選択') || inputs.length!==1)) process.exit(4)
    const expected = process.env.THUMBSIM_LANG === 'ja' ? '日本語' : 'English'
    if (!prompt.includes(expected)) process.exit(6)
    if (!generating && !inputs.every(f=>f.endsWith('.jpg'))) process.exit(5)
    writeFileSync(args[args.indexOf('-o')+1], generating ? JSON.stringify(${JSON.stringify(scenario)}) : 'mock review')
  `,
    { mode: 0o700 },
  )
  await writeFile(join(screens, 'home.png'), 'fixture')
  await writeFile(
    join(dist, 'index.html'),
    `<!doctype html><meta charset="utf-8"><body><script>
    window.thumbsim={
      load(s,images,setup) {
        if (!images[s.steps[0].screen].startsWith('data:image/png;base64,')) throw Error('missing image')
        this.setup={...setup,lang:new URLSearchParams(location.search).get('lang')}
      },
      duration(){return 400},
      seek(ms){document.body.style.backgroundColor=ms<200?'red':'blue'},
      report(){return {
        setup:{device:'mini',span:170,grip:75,...this.setup},
        steps:[{index:1,label:'選択',status:'outside',margin:-9.5}],
        matrix:[{complete:false,steps:['outside']},{complete:true,steps:['easy']}]
      }}
    }
  </script></body>`,
  )
  const command = [
    'cli/thumbsim.mjs',
    'evaluate',
    'screens',
    '--task',
    '選択',
    '--fps',
    '5',
    '--side',
    'left',
  ]
  const options = {
    cwd: dir,
    env: { ...process.env, PATH: bin, THUMBSIM_MODEL: 'mock', THUMBSIM_LANG: 'ja' },
  }
  await exec(process.execPath, command, options)
  const read = (file) => readFile(join(dir, 'run', file), 'utf8')
  assert.deepEqual(JSON.parse(await read('scenario.json')), scenario)
  assert.equal(JSON.parse(await read('report.json')).setup.side, 'left')
  assert.equal(JSON.parse(await read('report.json')).setup.lang, 'ja')
  assert.match(await read('review.md'), /選択 .*範囲外.*-9\.5 mm.*1 \/ 2[^]*mock review/)
  await assert.rejects(exec(process.execPath, command, options), /既存の出力/)
  await exec(process.execPath, [...command, '--lang', 'en', '--out', 'english'], options)
  const english = (name) => readFile(join(dir, 'english', name), 'utf8')
  assert.deepEqual(JSON.parse(await english('scenario.json')), scenario)
  assert.equal(JSON.parse(await english('report.json')).setup.lang, 'en')
  assert.match(await english('review.md'), /選択 .*Outside reach.*-9\.5 mm.*1 \/ 2[^]*mock review/)
})
