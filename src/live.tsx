import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowRight, CircleDot, MonitorSmartphone, RefreshCw, Square, X } from 'lucide-react'
import { createStage } from './scene'
import { assess, devices, type Point, type Setup } from './reach'
import { frame, recordedMotion, type Scenario } from './scenario'
import { buildTrace } from './trace'
import type { Project } from './workbench'
import { marginText } from './dialogs'
import { language, t } from './i18n'
import './live.css'

type Device = { udid: string; name: string }
type Tap = Point & { ms: number; label: string }
type Box = [number, number, number, number]
type Capture = { taps: Tap[]; frames: { ms: number; url: string }[]; endMs: number }
type WindowShot = { image: ImageBitmap; id: number }
type Binding = { session: string; device: Device; shot: WindowShot }
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const reason = (e: unknown) =>
  e instanceof Error && !(e instanceof TypeError) && !(e instanceof SyntaxError)
    ? e.message
    : t('接続を確認してください。', 'Check your connection to the local server.')
const tapLabel = (number: number) => t(`タップ ${number}`, `Tap ${number}`)
const setupLabel = ({ device, side, span }: Setup) =>
  [
    devices[device].name,
    side === 'right' ? t('右手', 'Right hand') : t('左手', 'Left hand'),
    `${span} mm`,
  ].join(t(' ・ ', ' · '))

async function request(path: string, data: object) {
  const res = await fetch('/api/simulator/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Thumbsim': '1', 'Accept-Language': language() },
    body: JSON.stringify(data),
    keepalive: path === 'disconnect',
  })
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => null))?.error ||
        t(
          'ライブ接続に失敗しました。ローカルサーバーを確認してください。',
          'Could not connect to Live iOS. Check the local server.',
        ),
    )
  return res
}
async function call<T>(path: string, data: object): Promise<T> {
  return (await request(path, data)).json()
}
async function read(session: string): Promise<WindowShot> {
  const r = await request('frame', { session })
  return { image: await createImageBitmap(await r.blob()), id: Number(r.headers.get('X-Frame-Id')) }
}
async function disconnect(session: string) {
  try {
    await request('disconnect', { session })
  } catch {
    /* the local bridge also expires abandoned sessions */
  }
}

// The compact Device Hub window has a narrow bezel. Show the proposed
// physical screen rectangle before enabling any actual input.
function initialBox(image: ImageBitmap): Box {
  const w = image.width,
    h = image.height
  const width = Math.min(Math.round(w * 0.845), Math.round((h * 0.845) / 2.17))
  const height = Math.round(width * 2.17)
  return [Math.round((w - width) / 2), Math.round((h - height) / 2), width, height]
}
function Calibration({ image, box, change }: { image: ImageBitmap; box: Box; change: (v: Box) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const first = useRef<Point | null>(null)
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const [x, y, w, h] = box
    ctx.fillStyle = 'rgba(20,16,46,.62)'
    ctx.beginPath()
    ctx.rect(0, 0, image.width, image.height)
    ctx.rect(x, y, w, h)
    ctx.fill('evenodd')
    ctx.lineWidth = Math.max(2, image.height / 320)
    ctx.strokeStyle = '#8668ff'
    ctx.strokeRect(x, y, w, h)
  }, [image, box])
  function at(e: PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * image.width),
      y: Math.round(Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * image.height),
    }
  }
  return (
    <canvas
      ref={ref}
      width={image.width}
      height={image.height}
      aria-label={t('収録する端末の表示領域', 'Device display area to record')}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        first.current = at(e)
      }}
      onPointerMove={(e) => {
        const a = first.current
        if (!a) return
        const b = at(e),
          w = Math.abs(b.x - a.x),
          h = Math.abs(b.y - a.y)
        if (w > 32 && h > 32) change([Math.min(a.x, b.x), Math.min(a.y, b.y), w, h])
      }}
      onLostPointerCapture={() => {
        first.current = null
      }}
    />
  )
}

type Props = { setup: Setup; close: () => void; apply: (p: Project) => void }

export function Live({ setup, close, apply }: Props) {
  const [available, setDevices] = useState<Device[]>()
  const [link, setLink] = useState<Binding>()
  const [problem, error] = useState('')
  const [busy, setBusy] = useState(false)
  const [box, setBox] = useState<Box>([0, 0, 0, 0])
  const [live, setLive] = useState(false)
  const [title, setTitle] = useState('')
  const session = useRef('')
  const mounted = useRef(true)
  async function list() {
    error('')
    setDevices(undefined)
    try {
      setDevices((await call<{ devices: Device[] }>('devices', {})).devices)
    } catch (e) {
      error(reason(e))
      setDevices([])
    }
  }
  useEffect(() => {
    mounted.current = true
    void list()
    const stop = () => {
      if (session.current) void disconnect(session.current)
      session.current = ''
    }
    window.addEventListener('pagehide', stop)
    return () => {
      mounted.current = false
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])
  useEffect(() => () => link?.shot.image.close(), [link])
  async function connect(device: Device) {
    setBusy(true)
    error('')
    try {
      const { session: id } = await call<{ session: string }>('connect', { udid: device.udid })
      session.current = id
      const shot = await read(id)
      if (!mounted.current) {
        shot.image.close()
        return void disconnect(id)
      }
      setTitle(t(`${device.name} の操作`, `Actions on ${device.name}`))
      setLink({ session: id, device, shot })
      setBox(initialBox(shot.image))
    } catch (e) {
      if (session.current) await disconnect(session.current)
      session.current = ''
      error(reason(e))
    } finally {
      setBusy(false)
    }
  }
  async function start() {
    if (!link || busy) return
    setBusy(true)
    error('')
    try {
      await request('start', { session: link.session, box })
      setLive(true)
    } catch (e) {
      error(reason(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div
      className="live-shell"
      role="dialog"
      aria-modal="true"
      aria-label={t('iOS ライブ', 'Live iOS')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !live && !busy) close()
      }}
    >
      {live && link ? (
        <Monitor {...{ link, box, setup, apply, close, title }} />
      ) : (
        <div className={'live-modal' + (link ? ' calibrated' : '')}>
          {link && (
            <section className="calibrate">
              <Calibration image={link.shot.image} box={box} change={setBox} />
            </section>
          )}
          <div className="live-controls">
            <div className="row">
              <h2>
                <MonitorSmartphone /> {t('iOS ライブ', 'Live iOS')}
              </h2>
              <button className="icon" autoFocus disabled={busy} title={t('閉じる', 'Close')} onClick={close}>
                <X />
              </button>
            </div>
            {link ? (
              <>
                <strong>{link.device.name}</strong>
                <p>
                  {t(
                    '紫の枠を端末の表示部分に合わせます。ずれている場合は左上から右下へドラッグしてください。',
                    'Match the purple outline to the display. To adjust it, drag from the top left to the bottom right of the screen.',
                  )}
                </p>
                <div className="live-box">
                  {[t('左', 'Left'), t('上', 'Top'), t('幅', 'Width'), t('高さ', 'Height')].map((name, i) => (
                    <label key={name}>
                      {name}
                      <input
                        value={box[i]}
                        type="number"
                        min="0"
                        onChange={(e) => {
                          const next: Box = [...box]
                          next[i] = +e.target.value
                          setBox(next)
                        }}
                      />
                    </label>
                  ))}
                </div>
                <label>
                  {t('シナリオ名', 'Scenario name')}
                  <input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
                </label>
                <p className="live-note">
                  {setupLabel(setup)}
                  <br />
                  {t(
                    '3D画面を押すと実際に操作します。端末の映像とタップを最大30秒間ローカルに記録します。',
                    'Taps on the 3D screen control the simulator. Thumbsim records the display and taps locally for up to 30 seconds.',
                  )}
                </p>
                <button className="primary" onClick={start} disabled={busy || !title.trim()}>
                  <CircleDot />
                  {busy ? t('準備中…', 'Preparing…') : t('接続して収録', 'Connect and record')}
                </button>
              </>
            ) : (
              <>
                <p>
                  {t(
                    'Device Hub で評価用のシミュレータを開き、コンパクト表示にして選択してください。',
                    'Open the simulator in Device Hub, switch to compact view, then select it here.',
                  )}
                </p>
                {available === undefined ? (
                  <p>{t('端末を確認中…', 'Looking for devices…')}</p>
                ) : !available.length ? (
                  <p>{t('接続できる端末がありません。', 'No devices available.')}</p>
                ) : (
                  available.map((d) => (
                    <button
                      className="live-source"
                      key={d.udid}
                      disabled={busy}
                      onClick={() => void connect(d)}
                    >
                      {d.name}
                      <ArrowRight />
                    </button>
                  ))
                )}
                <button className="minor" disabled={busy || !available} onClick={list}>
                  <RefreshCw />
                  {t('再読み込み', 'Refresh')}
                </button>
              </>
            )}
            {problem && (
              <p className="error" role="alert">
                {problem}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// One outstanding Cua read at most. A tap uses the last complete frame,
// never a request from an earlier session or an enqueued pointer gesture.
function Monitor({
  link,
  setup,
  box,
  close,
  apply,
  title,
}: Props & { link: Binding; box: Box; title: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const name = useRef<HTMLInputElement>(null)
  const [taps, setTaps] = useState<Tap[]>([])
  const [seconds, setSeconds] = useState(0)
  const [problem, error] = useState('')
  const [status, setStatus] = useState(t('接続中…', 'Connecting…'))
  const [mode, setMode] = useState<'starting' | 'ready' | 'tapping' | 'stopped' | 'saving' | 'failed'>(
    'starting',
  )
  const finish = useRef<() => void>(() => {})
  useEffect(() => {
    const { session } = link
    const canvas = ref.current!,
      stage = createStage(canvas, false)
    stage.setup(setup, 'pov')
    const screen = document.createElement('canvas')
    screen.width = 540
    screen.height = Math.round((540 * box[3]) / box[2])
    const ctx = screen.getContext('2d')!
    let disposed = false,
      stopping = false,
      failed = false,
      raf = 0,
      timer = 0,
      serial = 0,
      count = 0
    let sampling: Promise<void> | undefined, touching: Promise<void> | undefined
    let lastContact = -Infinity,
      lastAck = -Infinity
    const began = performance.now()
    let press: Point | undefined

    const pose = (p: Point) => {
      const scenario: Scenario = {
        version: 1,
        title,
        steps: [{ ...p, label: t('タップ', 'Tap'), action: 'tap', screen: 'live' }],
      }
      return frame(scenario, 0, setup)
    }
    let current = pose({ x: 0.5, y: 0.72 })
    let contact = Infinity,
      release = Infinity
    function paint() {
      if (disposed) return
      const now = performance.now()
      const motion = recordedMotion(now, contact, release)
      stage.update({ ...current, ...motion }, screen, false, true, true)
    }
    function animate() {
      if (disposed) return
      paint()
      const now = performance.now()
      if (now < contact || (Number.isFinite(release) && now < release + 260))
        raf = requestAnimationFrame(animate)
    }
    function show(shot: WindowShot) {
      serial = shot.id
      ctx.drawImage(shot.image, ...box, 0, 0, screen.width, screen.height)
      paint()
    }
    show(link.shot)
    function fail(e: unknown) {
      failed = true
      error(reason(e))
      setMode('stopped')
      setStatus(t('中断しました。操作は再送しません。', 'Stopped. Thumbsim will not resend the tap.'))
    }
    async function poll() {
      if (disposed || failed || stopping) return
      try {
        const shot = await read(session)
        try {
          if (!disposed) show(shot)
        } finally {
          shot.image.close()
        }
        if (!disposed && !touching && !stopping && !failed) {
          setMode('ready')
          setStatus(t('画面上の操作位置をタップ', 'Tap a target on the screen'))
        }
      } catch (e) {
        if (!disposed) fail(e)
      } finally {
        sampling = undefined
        if (!disposed && !failed && !stopping && !touching) timer = window.setTimeout(sample, 18)
      }
    }
    function sample() {
      sampling = poll()
    }
    sample()
    async function tap(point: Point) {
      clearTimeout(timer)
      setMode('tapping')
      const result = assess(setup, point)
      const blocked = result.status === 'outside'
      current = pose(point)
      contact = performance.now() + 320
      release = blocked ? contact + 120 : Infinity
      setStatus(
        blocked
          ? t('範囲外のため送信しません', 'Out of reach. Tap skipped.')
          : t('親指を移動中…', 'Moving the thumb…'),
      )
      animate()
      try {
        await Promise.all([wait(320), sampling])
        if (disposed || stopping || failed) return
        if (blocked) {
          error(
            t(
              'この握りでは届きません。端末への入力はありません。',
              'This target is out of reach with the current grip. No tap was sent.',
            ),
          )
          await wait(400)
          return
        }
        const label = name.current?.value.trim() || tapLabel(count + 1)
        lastContact = performance.now()
        setStatus(t('タップ送信中…', 'Sending tap…'))
        const event = await call<Tap>('tap', { session, point, label, frame: serial })
        if (disposed) return
        count++
        setTaps((previous) => [...previous, event])
        if (name.current) name.current.value = ''
        error('')
        setStatus(t('画面を確認中…', 'Checking the screen…'))
      } catch (e) {
        if (!disposed) fail(e)
      } finally {
        if (!disposed && !blocked) {
          lastAck = performance.now()
          release = Math.max(lastContact + 120, lastAck)
          cancelAnimationFrame(raf)
          animate()
        }
        touching = undefined
        if (!disposed && !failed && !stopping) sample()
      }
    }
    const down = (e: globalThis.PointerEvent) => {
      press = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : undefined
    }
    const up = (e: globalThis.PointerEvent) => {
      const a = press
      press = undefined
      if (
        !a ||
        stopping ||
        disposed ||
        failed ||
        touching ||
        serial === link.shot.id ||
        !e.isPrimary ||
        Math.hypot(e.clientX - a.x, e.clientY - a.y) > 6 ||
        performance.now() - lastAck < 220 ||
        performance.now() - lastContact < 570
      )
        return
      const p = stage.screenPoint(e.clientX, e.clientY)
      if (p) touching = tap(p)
    }
    const cancel = () => {
      press = undefined
    }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', cancel)
    canvas.addEventListener('pointerleave', cancel)
    const clock = window.setInterval(() => {
      const n = Math.floor((performance.now() - began) / 1000)
      setSeconds(n)
      if (n >= 30) finish.current()
    }, 200)
    finish.current = async () => {
      if (stopping || disposed) return
      stopping = true
      clearInterval(clock)
      clearTimeout(timer)
      setMode('saving')
      setStatus(t('映像とタップを同期中…', 'Syncing video and taps…'))
      try {
        await Promise.all([sampling, touching])
        if (disposed) return
        if (!count) {
          await disconnect(session)
          close()
          return
        }
        await wait(Math.max(0, lastAck + 620 - performance.now()))
        const result = await call<Capture>('finish', { session })
        if (disposed) return
        const project = buildTrace(title, result.frames, result.taps, result.endMs)
        apply({ ...project, options: { ...setup, view: 'pov' } })
      } catch (e) {
        if (!disposed) {
          error(reason(e))
          setMode('failed')
          setStatus(t('収録を完了できませんでした。', 'Could not finish recording.'))
        }
      }
    }
    return () => {
      disposed = true
      clearInterval(clock)
      clearTimeout(timer)
      cancelAnimationFrame(raf)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', cancel)
      canvas.removeEventListener('pointerleave', cancel)
      stage.destroy()
      if (sampling || touching) void Promise.allSettled([sampling, touching]).then(() => disconnect(session))
    }
  }, [])
  const disabled = mode === 'saving' || mode === 'tapping'
  return (
    <div className="live-monitor">
      <div className="live-feed">
        <canvas ref={ref} aria-label={t('ライブ操作用の3D端末', '3D phone for live input')} />
        <div className="live-indicator">
          <i /> {t('収録中', 'LIVE')} 00:{String(seconds).padStart(2, '0')} / 00:30
        </div>
      </div>
      <div className="live-controls">
        <div className="row">
          <h2>
            <MonitorSmartphone /> {link.device.name}
          </h2>
        </div>
        <div className="live-note">
          {setupLabel(setup)}
          <br />
          {t('握り位置', 'Grip height')} {setup.grip} mm
        </div>
        <p role="status">{status}</p>
        <label>
          {t('次の操作名（任意）', 'Next action name (optional)')}
          <input ref={name} maxLength={120} placeholder={tapLabel(taps.length + 1)} disabled={disabled} />
        </label>
        <div className="live-log">
          {taps.map((tap, i) => (
            <div className="row" key={i}>
              <span>{tap.label}</span>
              <b>{marginText(assess(setup, tap).margin)}</b>
            </div>
          ))}
        </div>
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        {mode !== 'failed' && (
          <button className="primary" disabled={disabled || !taps.length} onClick={() => finish.current()}>
            <Square />
            {t('終了して再生へ', 'Finish and replay')}
          </button>
        )}
        <button className="minor" disabled={disabled} onClick={close}>
          <X />
          {mode === 'failed' ? t('閉じる', 'Close') : t('収録を破棄', 'Discard recording')}
        </button>
      </div>
    </div>
  )
}
