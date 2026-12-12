import { execFile, spawn } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { t } from './i18n.mjs'

const run = promisify(execFile)
const fps = 15
const maxSeconds = 40

async function extract(folder, movie, signal) {
  // simctl records variable frame rate. Sample the presentation timeline
  // before deduplication so an idle screen keeps its original duration.
  await run(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-i',
      movie,
      '-an',
      '-vf',
      `fps=${fps}:start_time=0:round=up,scale=420:-2:flags=lanczos`,
      '-frames:v',
      String(fps * maxSeconds),
      '-q:v',
      '3',
      '-threads',
      '2',
      join(folder, '%05d.jpg'),
    ],
    { timeout: 20000, killSignal: 'SIGKILL', signal },
  )
  const files = (await readdir(folder)).filter((name) => name.endsWith('.jpg')).sort()
  const frames = []
  let previous
  for (const [index, file] of files.entries()) {
    const data = await readFile(join(folder, file), { signal })
    if (previous?.equals(data)) continue
    frames.push({
      ms: Math.round((index * 1000) / fps),
      url: 'data:image/jpeg;base64,' + data.toString('base64'),
    })
    previous = data
  }
  if (!frames.length)
    throw Error(
      t('シミュレータの動画にフレームがありません。', 'The simulator recording contains no frames.'),
    )
  return frames
}

// Run only against an explicitly selected device. simctl records the
// framebuffer only. No host window, desktop or audio is recorded.
export async function startFilm(udid) {
  if (typeof udid !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(udid))
    throw Error(
      t(
        '録画する iOS Simulator の UDID を指定してください。',
        'Specify the UDID of the iOS Simulator to record.',
      ),
    )
  const folder = await mkdtemp(join(tmpdir(), 'thumbsim-film-'))
  const movie = join(folder, 'screen.mov')
  const child = spawn(
    'xcrun',
    ['simctl', 'io', udid, 'recordVideo', '--codec=h264', '--mask=ignored', movie],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  )
  const abort = new AbortController()
  let final,
    timer,
    exited = false
  const closed = new Promise((resolve) =>
    child.once('close', (code, signal) => {
      exited = true
      resolve({ code, signal })
    }),
  )
  const onExit = () => {
    if (!exited) child.kill('SIGINT')
    rmSync(folder, { recursive: true, force: true })
  }
  process.once('exit', onExit)
  async function stop(save) {
    clearTimeout(timer)
    const end = performance.now()
    // SIGINT flushes the last frames and finalizes the QuickTime container.
    if (!exited) child.kill('SIGINT')
    const force = setTimeout(() => {
      if (!exited) child.kill('SIGKILL')
    }, 6000)
    try {
      const { code, signal } = await closed
      if (!save) return
      abort.signal.throwIfAborted()
      if (code !== 0 && code !== 130 && signal !== 'SIGINT')
        throw Error(
          t('シミュレータの録画を完了できませんでした。', 'Could not finish recording the simulator.'),
        )
      const frames = await extract(folder, movie, abort.signal)
      return { frames, end }
    } finally {
      clearTimeout(force)
      process.off('exit', onExit)
      await rm(folder, { recursive: true, force: true })
    }
  }
  async function cancel() {
    abort.abort(
      Error(t('録画が中止されたか、制限時間を超えました。', 'Recording was canceled or timed out.')),
    )
    final ??= stop(false)
    await final.catch(() => {})
  }
  async function finish() {
    abort.signal.throwIfAborted()
    return (final ??= stop(true))
  }
  try {
    const start = await new Promise((resolve, reject) => {
      timer = setTimeout(
        () =>
          reject(Error(t('録画の開始がタイムアウトしました。', 'Timed out waiting for recording to start.'))),
        8000,
      )
      child.on('error', reject)
      closed.then(() =>
        reject(
          Error(t('シミュレータの録画が開始できませんでした。', 'Could not start recording the simulator.')),
        ),
      )
      let log = ''
      child.stderr.on('data', (data) => {
        log = (log + data).slice(-1024)
        if (log.includes('Recording started')) resolve(performance.now())
      })
    })
    clearTimeout(timer)
    timer = setTimeout(cancel, maxSeconds * 1000)
    closed.then(() => {
      if (!final) void cancel()
    })
    return { start, finish, cancel }
  } catch (error) {
    await cancel()
    throw error
  }
}
