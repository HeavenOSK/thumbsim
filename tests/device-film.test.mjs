import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { setTimeout as pause } from 'node:timers/promises'
import { startFilm } from '../cli/device-film.mjs'

process.env.THUMBSIM_LANG = 'ja'

const run = promisify(execFile)
const udid = '11111111-2222-3333-4444-555555555555'

async function fixture(t, mode) {
  const dir = await mkdtemp(join(tmpdir(), 'thumbsim-film-test-'))
  const previous = process.env.PATH
  t.after(async () => {
    process.env.PATH = previous
    await rm(dir, { recursive: true, force: true })
  })
  for (const name of ['ffmpeg', 'ffprobe']) {
    const { stdout } = await run('which', [name])
    await symlink(stdout.trim(), join(dir, name))
  }
  // The PATH seen by the recorder cannot reach a real simulator.
  await writeFile(
    join(dir, 'xcrun'),
    `#!${process.execPath}
    const fs=require('node:fs')
    const args=process.argv.slice(2),file=args.pop()
    fs.writeFileSync(__dirname+'/movie-path',file)
    if(args.join(' ')!=='simctl io ${udid} recordVideo --codec=h264 --mask=ignored')process.exit(2)
    if('${mode}'==='startup')process.exit(3)
    process.on('SIGINT',()=>{
      fs.appendFileSync(__dirname+'/stopped','x')
      if('${mode}'==='save')fs.copyFileSync(__dirname+'/source.mov',file)
      else fs.writeFileSync(file,'invalid movie')
      process.exit(0)
    })
    process.stderr.write('Recording sta')
    setTimeout(()=>process.stderr.write('rted\\n'),10)
    setInterval(()=>{},100)
  `,
    { mode: 0o700 },
  )
  process.env.PATH = dir
  return {
    dir,
    async clean() {
      const file = await readFile(join(dir, 'movie-path'), 'utf8')
      await assert.rejects(access(dirname(file)), { code: 'ENOENT' })
      if (mode !== 'startup') assert.equal(await readFile(join(dir, 'stopped'), 'utf8'), 'x')
    },
  }
}

test('only the selected simulator is recorded, sampled by time, and released', async (t) => {
  const { dir, clean } = await fixture(t, 'save')
  const input = (colour) => ['-f', 'lavfi', '-i', `color=${colour}:size=256x512:rate=30:duration=0.4`]
  await run('ffmpeg', [
    '-v',
    'error',
    ...input('red'),
    ...input('blue'),
    '-filter_complex',
    '[0:v][1:v]concat=n=2:v=1:a=0',
    '-c:v',
    'libx264',
    join(dir, 'source.mov'),
  ])
  const before = performance.now()
  const film = await startFilm(udid)
  assert.ok(film.start >= before)
  const [result, again] = await Promise.all([film.finish(), film.finish()])
  assert.equal(result, again)
  const { frames, end } = result
  assert.ok(end >= film.start && end <= performance.now())
  assert.equal(frames[0].ms, 0)
  assert.ok(frames.length >= 2 && frames.length <= 12)
  assert.ok(frames.some((f) => f.ms === 400))
  assert.notEqual(frames[0].url, frames.at(-1).url)
  for (const [i, f] of frames.entries()) {
    assert.match(f.url, /^data:image\/jpeg;base64,\/9j/)
    if (i) assert.ok(f.ms - frames[i - 1].ms >= 66)
  }
  const jpeg = join(dir, 'frame.jpg')
  await writeFile(jpeg, Buffer.from(frames[0].url.split(',')[1], 'base64'))
  const { stdout } = await run('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=width,height',
    '-of',
    'csv=p=0',
    jpeg,
  ])
  assert.equal(stdout.trim(), '420,840')
  await clean()
})

test('startup failures and malformed films leave no files behind', async (t) => {
  await t.test('startup', async (t) => {
    const { clean } = await fixture(t, 'startup')
    await assert.rejects(startFilm('booted'), /UDID/)
    await assert.rejects(startFilm(udid), /録画/)
    await clean()
  })
  await t.test('ffmpeg', async (t) => {
    const { clean } = await fixture(t, 'bad')
    const film = await startFilm(udid)
    await assert.rejects(film.finish())
    await clean()
  })
})

test('an abandoned recording stops automatically and cancellation is idempotent', async (t) => {
  const { clean } = await fixture(t, 'cancel')
  const timeout = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => timeout(fn, ms === 40000 ? 15 : ms, ...args))
  const film = await startFilm(udid)
  await pause(50)
  await assert.rejects(film.finish(), /制限時間/)
  await Promise.all([film.cancel(), film.cancel()])
  await clean()
})
