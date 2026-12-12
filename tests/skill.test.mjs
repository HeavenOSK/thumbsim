import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile, realpath, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { evidence, samples } from '../skills/thumbsim/scripts/evidence.mjs'
import { fingerprint } from '../cli/record.mjs'

const exec = promisify(execFile)
async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'thumbsim-codex-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('skill installation is repeatable and refuses an unrelated skill', async (t) => {
  const dir = await workspace(t)
  const install = () =>
    exec(process.execPath, [resolve('scripts/install-skill.mjs')], {
      cwd: dir,
      env: { ...process.env, HOME: dir },
    })
  await install()
  await install()
  const link = join(dir, '.agents/skills/thumbsim')
  assert.equal(await realpath(link), await realpath('skills/thumbsim'))
  const help = async (lang) =>
    (await exec(join(link, 'scripts/thumbsim'), ['--lang', lang, '--help'], { cwd: dir })).stdout
  assert.match(await help('en'), /record only, no input/)
  assert.match(await help('ja'), /録画のみ、入力なし/)
  await rm(link)
  await symlink(dir, link)
  await assert.rejects(install())
  assert.equal(await realpath(link), await realpath(dir))
})

test('select actual contact and the last displayed sample of each step including still-image holds', () => {
  const recording = { contactMs: 612, releaseMs: 785, durationMs: 1234 }
  const steps = [
    { action: 'tap', recording },
    { action: 'tap', afterScreen: 'result.png' },
    { action: 'drag' },
  ]
  assert.deepEqual(samples({ steps }, 20), [
    { before: 0, target: 13, end: 24 },
    { before: 25, target: 41, end: 76 },
    { before: 77, target: 101, end: 124 },
  ])
  assert.equal(samples({ steps: [{ recording: { ...recording, releaseMs: 620 } }] }, 20)[0].target, null)
})

test('timeline sheets carry times across pages and exclude the artificial final hold', async (t) => {
  const dir = await workspace(t)
  const steps = [{ action: 'drag' }, { action: 'tap' }]
  const input = join(dir, 'scenario.json')
  await writeFile(input, JSON.stringify({ steps }))
  await writeFile(
    join(dir, 'report.json'),
    JSON.stringify({ steps: steps.map(() => ({ margin: 1 })), matrix: [] }),
  )
  await exec('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=blue:size=90x120:rate=20:duration=4.4',
    join(dir, 'recording.mp4'),
  ])
  await evidence(input, dir, 20)
  const data = JSON.parse(await readFile(join(dir, 'evidence.json')))
  assert.deepEqual(data.timeline.sheets, [
    { file: 'timeline-001.jpg', firstMs: 0, count: 16 },
    { file: 'timeline-002.jpg', firstMs: 4000, count: 1 },
  ])
  for (const { file } of data.timeline.sheets) {
    assert.equal((await readFile(join(dir, file))).readUInt16BE(0), 0xffd8)
  }
})

test('fingerprint compares a distinctive fixed crop, ignoring unrelated updates', async (t) => {
  const dir = await workspace(t)
  const picture = async (x, y) => {
    const { stdout } = await exec(
      'ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=white:size=100x200',
        '-vf',
        `drawbox=x=${x}:y=20:w=24:h=30:color=black:t=fill,drawbox=x=${y}:y=120:w=16:h=16:color=red:t=fill`,
        '-frames:v',
        '1',
        '-c:v',
        'png',
        '-f',
        'image2pipe',
        'pipe:1',
      ],
      { encoding: 'buffer', cwd: dir },
    )
    return stdout
  }
  const crop = 'crop=100:70:0:0:exact=1'
  const first = await picture(10, 10)
  assert.deepEqual(fingerprint(first, crop), fingerprint(await picture(10, 50), crop))
  assert.notDeepEqual(fingerprint(first, crop), fingerprint(await picture(45, 10), crop))
  assert.throws(() => fingerprint(first, 'crop=64:36:0:160:exact=1'))
})

test(
  'offline skill renders from another working directory and keeps actual results separate from a blocked POV',
  { timeout: 60000 },
  async (t) => {
    const dir = await workspace(t)
    const { stdout: png } = await exec(
      'ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=blue:size=80x160',
        '-frames:v',
        '1',
        '-c:v',
        'png',
        '-f',
        'image2pipe',
        'pipe:1',
      ],
      { encoding: 'buffer' },
    )
    const project = {
      scenario: {
        version: 1,
        title: 'Test',
        steps: [
          {
            action: 'tap',
            screen: 'start.png',
            x: 0.9,
            y: 0.79,
            label: 'Favorite',
            recording: {
              durationMs: 850,
              contactMs: 301,
              releaseMs: 480,
              frames: [
                { ms: 0, screen: 'start.png' },
                { ms: 650, screen: 'end.png' },
              ],
            },
          },
        ],
      },
      images: {
        'start.png': 'data:image/png;base64,' + png.toString('base64'),
        'end.png': 'data:image/png;base64,' + png.toString('base64'),
      },
    }
    await writeFile(join(dir, 'project.json'), JSON.stringify(project))
    const render = () =>
      exec(
        resolve('skills/thumbsim/scripts/thumbsim'),
        ['render', 'project.json', '--out', 'result', '--side', 'left', '--span', '170', '--lang', 'ja'],
        { cwd: dir },
      )
    await render()
    const file = (name) => readFile(join(dir, 'result', name))
    const data = JSON.parse(await file('evidence.json'))
    assert.deepEqual(data.timeline, {
      columns: 4,
      intervalMs: 250,
      sheets: [{ file: 'timeline-001.jpg', firstMs: 0, count: 4 }],
    })
    assert.equal((await file('timeline-001.jpg')).readUInt16BE(0), 0xffd8)
    const { travel, notes } = JSON.parse(await file('report.json'))
    assert.match(notes, /握りを固定/)
    assert.equal(data.steps[0].label, 'Favorite')
    assert.equal(travel.plannedMm, 0)
    assert.equal(travel.firstUnreachableStep, 1)
    assert.equal(data.conditions, 30)
    assert.equal(data.steps[0].blockedByStep, 1)
    assert.equal(data.steps[0].targetMs, 350)
    assert.deepEqual(await file(data.steps[0].original), png)
    for (const key of ['before', 'target', 'end'])
      assert.equal((await file(data.steps[0][key])).readUInt16BE(0), 0xffd8)
    await assert.rejects(render(), /EEXIST/)
  },
)
