import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { installLive } from '../cli/live.mjs'

async function fixture(t) {
  let opens = 0,
    closes = 0,
    cancels = 0,
    fail = false
  const taps = []
  const driver = {
    async listDevices() {
      return [{ udid: 'dev', name: 'Phone' }]
    },
    async openDevice(udid) {
      assert.equal(udid, 'dev')
      opens++
      return {
        async read() {
          return { width: 801, height: 1600, at: performance.now(), bytes: Buffer.from('test') }
        },
        async tap(pixel) {
          taps.push(pixel)
          if (fail) throw Error('uncertain')
          return { at: performance.now() }
        },
        async close() {
          closes++
        },
      }
    },
    async startFilm(id) {
      assert.equal(id, 'dev')
      return {
        start: performance.now(),
        finish: async () => ({ end: performance.now(), frames: [] }),
        cancel: async () => {
          cancels++
        },
      }
    },
  }
  const server = createServer()
  installLive(
    { httpServer: server, middlewares: { use: (path, handler) => server.on('request', handler) } },
    driver,
  )
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port
  const send = (path, data = {}, origin = url, language = 'en') =>
    fetch(url + '/' + path, {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { origin, 'Accept-Language': language, 'x-thumbsim': '1', 'content-type': 'application/json' },
    })
  return {
    send,
    taps,
    fail: () => {
      fail = true
    },
    counts: () => [opens, closes, cancels],
  }
}
test('only the local origin and active session can read and dispatch to the selected screen', async (t) => {
  const { send, taps, counts } = await fixture(t)
  assert.equal((await send('connect', { udid: 'dev' }, 'http://another-host')).status, 403)
  assert.deepEqual(counts(), [0, 0, 0])
  const { session } = await (await send('connect', { udid: 'dev' })).json()
  assert.equal((await send('connect', { udid: 'dev' })).status, 409)
  assert.equal((await send('frame', { session: 'stale' })).status, 410)
  const shot = await send('frame', { session })
  assert.equal(shot.headers.get('X-Frame-Id'), '1')
  const tap = { session, frame: 1, label: '開始', point: { x: 0.5, y: 0.8 } }
  assert.equal((await send('tap', tap)).status, 400)
  assert.equal((await send('start', { session, box: [33, 40, 800, 1501] })).status, 400)
  assert.ok((await send('start', { session, box: [33, 40, 701, 1501] })).ok)
  assert.equal((await send('tap', { ...tap, point: { x: -1, y: 0 } })).status, 400)
  assert.equal((await send('tap', { ...tap, frame: 0 })).status, 400)
  const event = await (await send('tap', tap)).json()
  assert.ok(event.ackMs >= event.ms)
  assert.equal((await send('tap', tap)).status, 400)
  assert.deepEqual(taps, [{ x: 383, y: 1240 }])
  const recording = await (await send('finish', { session })).json()
  assert.deepEqual(recording.taps, [event])
  assert.ok(recording.endMs >= event.ackMs)
  assert.ok((await send('disconnect', { session })).ok)
  assert.deepEqual(counts(), [1, 1, 0])
})

test('a tap of uncertain delivery consumes the frame and disconnect discards incomplete footage', async (t) => {
  const { send, taps, counts, fail } = await fixture(t)
  const { session } = await (await send('connect', { udid: 'dev' })).json()
  await send('frame', { session })
  await send('start', { session, box: [33, 40, 701, 1501] })
  fail()
  const tap = { session, frame: 1, label: '開始', point: { x: 0.5, y: 0.8 } }
  assert.equal((await send('tap', tap)).status, 400)
  assert.equal((await send('tap', tap)).status, 400)
  assert.equal(taps.length, 1)
  await send('disconnect', { session })
  assert.deepEqual(counts(), [1, 1, 1])
})

test('live errors honor the requesting page language across calls', async (t) => {
  const { send } = await fixture(t)
  const ja = await send('connect', {}, undefined, 'ja-JP,en;q=0.5')
  assert.equal(ja.headers.get('content-language'), 'ja')
  assert.match((await ja.json()).error, /端末/)
  const en = await send('connect', {}, undefined, 'ja;q=0.3,en-US;q=0.9')
  assert.equal(en.headers.get('content-language'), 'en')
  assert.match((await en.json()).error, /Select a device/)
})
