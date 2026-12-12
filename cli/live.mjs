// Only a local page can open a single window session. Callers can name a
// booted Simulator by UDID, never a process, arbitrary window, command or file.
import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { local } from './bridge.mjs'
import { startFilm } from './device-film.mjs'
import { listDevices, openDevice } from './live-device.mjs'

const path = '/api/simulator'
function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}
async function body(req) {
  const chunks = []
  let n = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    if ((n += chunk.length) > 4096) throw Error('リクエストが大きすぎます。')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
function tapPoint({ box, point }, { width, height }) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isInteger))
    throw Error('画面範囲が不正です。')
  const [l, t, w, h] = box
  if (
    l < 0 ||
    t < 0 ||
    w < 32 ||
    h < 32 ||
    l + w > width ||
    t + h > height ||
    !point ||
    ![point.x, point.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
  )
    throw Error('画面外はタップできません。')
  return { x: l + Math.round(point.x * (w - 1)), y: t + Math.round(point.y * (h - 1)) }
}

export function installLive(server, driver = { listDevices, openDevice, startFilm }) {
  let current,
    busy = false,
    idle
  async function close() {
    clearTimeout(idle)
    const old = current
    current = undefined
    await Promise.all([old?.device.close(), old?.film?.cancel()])
  }
  server.httpServer?.once('close', () => void close().catch(() => {}))
  server.middlewares.use(path, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (!local(req) || !req.headers.origin || req.headers['x-thumbsim'] !== '1')
      return send(res, 403, { error: 'ローカルの Thumbsim から接続してください。' })
    if (req.method !== 'POST' || req.headers['content-type']?.split(';')[0] !== 'application/json')
      return send(res, 405, { error: 'JSON の POST が必要です。' })
    // A page can close while the last frame is being read. Let that read
    // finish before cleaning up instead of losing the disconnect request.
    if (req.url === '/disconnect') {
      for (let i = 0; busy && i < 120; i++) await pause(50)
    }
    if (busy) return send(res, 409, { error: '別の接続を処理しています。' })
    busy = true
    try {
      const input = await body(req)
      if (req.url === '/devices') return send(res, 200, { devices: await driver.listDevices() })
      if (req.url === '/connect') {
        if (current)
          return send(res, 409, { error: '別のライブ接続があります。終了してから接続してください。' })
        if (typeof input?.udid !== 'string' || !input.udid) throw Error('端末を選んでください。')
        const device = await driver.openDevice(input.udid)
        current = { device, udid: input.udid, id: randomUUID(), seq: 0, taps: [] }
        return send(res, 200, { session: current.id })
      }
      if (!current || input?.session !== current.id) return send(res, 410, { error: '接続が終了しました。' })
      const live = current
      if (req.url === '/disconnect') {
        await close()
        return send(res, 200, { ok: true })
      }
      if (req.url === '/frame') {
        let frame
        for (let i = 0; ; i++) {
          try {
            frame = await live.device.read()
            break
          } catch (e) {
            if (e.code !== 'FRAME_SIZE' || i >= 12 || res.destroyed) throw e
            await pause(360)
          }
        }
        const { width, height, bytes, at } = frame
        if (live.size && (width !== live.size.width || height !== live.size.height))
          throw Error('端末の表示サイズが変わりました。接続し直してください。')
        live.size = { width, height }
        live.last = at
        live.seq++
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'X-Frame-Ms': String(at),
          'X-Frame-Id': String(live.seq),
        })
        return res.end(bytes)
      }
      if (req.url === '/start') {
        if (!live.size || live.film || live.done) throw Error('接続と収録状態を確認してください。')
        tapPoint({ box: input.box, point: { x: 0.5, y: 0.5 } }, live.size)
        live.box = input.box
        live.film = await driver.startFilm(live.udid)
        return send(res, 200, { start: live.film.start })
      }
      if (req.url === '/finish') {
        if (!live.film) throw Error('収録が開始されていません。')
        const film = live.film
        live.film = undefined
        live.done = true
        const { frames, end } = await film.finish()
        return send(res, 200, { frames, endMs: Math.round(end - film.start), taps: live.taps })
      }
      if (req.url === '/tap') {
        if (!live.film || performance.now() - live.film.start > 30000) throw Error('収録は終了しました。')
        if (live.taps.length && performance.now() - live.film.start - live.taps.at(-1).ms < 820)
          throw Error('前のタップの直後です。画面の状態を確認してください。')
        if (typeof input.label !== 'string' || !input.label.trim() || input.label.length > 120)
          throw Error('操作名を入力してください。')
        if (!live.size || !live.last || input.frame !== live.seq || performance.now() - live.last > 1500)
          throw Error('直近の画面を確認できないため、タップしませんでした。')
        const pixel = tapPoint({ point: input.point, box: live.box }, live.size)
        live.last = undefined
        const { at } = await live.device.tap(pixel)
        const tap = {
          ms: Math.round(at - live.film.start),
          ackMs: Math.round(performance.now() - live.film.start),
          x: input.point.x,
          y: input.point.y,
          label: input.label,
        }
        live.taps.push(tap)
        return send(res, 200, tap)
      }
      return send(res, 404, { error: '未対応のリクエストです。' })
    } catch (e) {
      if (!res.headersSent)
        send(res, 400, {
          error: e.message?.includes('daemon is not running')
            ? 'cua-driver が停止しています。ターミナルで cua-driver serve を起動してください。'
            : e.code === 'ENOENT'
              ? 'xcrun、cua-driver、FFmpeg が必要です。'
              : e.message?.startsWith('Command failed')
                ? 'シミュレータとの通信に失敗しました。接続を確認してください。'
                : e.message,
        })
    } finally {
      busy = false
      clearTimeout(idle)
      if (current) {
        const expire = () => {
          if (busy) idle = setTimeout(expire, 1000)
          else void close().catch(() => {})
        }
        idle = setTimeout(expire, current.film ? 15000 : 120000)
        idle.unref()
      }
    }
  })
}
