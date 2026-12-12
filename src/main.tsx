import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ArrowDownToLine,
  Box,
  ChartNoAxesColumn,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Eye,
  Fingerprint,
  Focus,
  FolderOpen,
  Hand,
  Layers,
  Minus,
  MonitorSmartphone,
  Pause,
  PencilLine,
  Play,
  Plus,
  RotateCcw as RotateIcon,
  Settings2,
  SkipBack,
  SkipForward,
  Smartphone,
  Square,
  Sparkles,
  Video,
  X,
} from 'lucide-react'
import { type Setup, devices, spans } from './reach'
import { type View, initial, locate, report, timeline, evaluate } from './scenario'
import { capture, Workbench, isCapture, save, loadFiles, type Project } from './workbench'
import { Live } from './live'
import { record, canRecord } from './record'
import {
  About,
  Editor,
  ExportDialog,
  Compare,
  ImportDialog,
  Badge,
  Legend,
  sizes,
  marginText,
} from './dialogs'
import './style.css'
import { CodexDialog } from './codex'

const views = [
  ['orbit', '自由視点', Box],
  ['pov', '本人視点', Eye],
  ['back', '背面', Smartphone],
] as const
const seconds = (ms: number) =>
  Math.floor(ms / 60000) +
  ':' +
  String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
  '.' +
  (Math.floor(ms / 100) % 10)
const digits = (n: number) => String(n).padStart(2, '0')
type Dialog = 'live' | 'edit' | 'import' | 'export' | 'compare' | 'about' | 'codex' | null

function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const wb = useRef<Workbench>(null)
  const [occlusion, setOcclusion] = useState<number>()
  const [project, setProject] = useState<Project | null>(null)
  const [setup, setSetup] = useState<Setup>(initial)
  const [view, setView] = useState<View>('orbit')
  const [ms, time] = useState(0),
    [rate, speed] = useState(1),
    [heat, setHeat] = useState(false)
  const [playing, play] = useState(false),
    [busy, setBusy] = useState(false)
  const [dialog, show] = useState<Dialog>(null),
    [notice, notify] = useState('')
  const [fatal, setFatal] = useState('')
  const [recording, setRecording] = useState<AbortController>()
  const [editIndex, edit] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const s = project?.scenario
  const { duration, starts } = s ? timeline(s) : { duration: 0, starts: [] }
  const index = s ? locate(s, ms).index : 0
  const rows = s ? evaluate(s, setup) : []
  const active = rows[index]
  const current = devices[setup.device]
  const seek = (n: number) => {
    wb.current?.seek(n)
    time(wb.current?.ms ?? 0)
  }
  const jump = (i: number) => {
    play(false)
    seek(starts[i] ?? 0)
  }
  const toggle = () => {
    if (ms >= duration) seek(0)
    play(!playing)
  }
  const open = (which: Dialog, i = index) => {
    play(false)
    edit(i)
    show(which)
  }
  const close = () => show(null)
  const message = (e: unknown) => notify(e instanceof Error ? e.message : String(e))
  useEffect(() => {
    try {
      const instance = new Workbench(canvas.current!)
      wb.current = instance
      instance.stage.onOcclusion(setOcclusion)
      const embedded = document.querySelector('script#thumbsim-project[type="application/json"]')?.textContent
      const start = embedded
        ? loadFiles([new File([embedded], 'project.json')]).then((p) => instance.load(p, p.options))
        : instance.load(instance.project)
      start
        .then(() => {
          setSetup(instance.setup)
          setView(instance.view)
          setProject(instance.project)
        })
        .catch((e) => setFatal(e.message))
      return () => instance.stage.destroy()
    } catch {
      setFatal('3D表示を開始できません。WebGL 2 が有効なブラウザで開いてください。')
    }
  }, [])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => notify(''), 5500)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    const el = list.current,
      child = el?.children[index] as HTMLElement | undefined
    if (el && child) {
      const offset = child.offsetTop - el.scrollTop
      if (offset < 0 || offset + child.offsetHeight > el.clientHeight)
        el.scrollTop = child.offsetTop - el.clientHeight / 3
    }
  }, [index])
  useEffect(() => {
    if (!playing) return
    const start = performance.now(),
      from = wb.current!.ms
    let id = 0
    function tick(now: number) {
      const target = Math.min(duration, from + Math.max(0, now - start) * rate)
      seek(target)
      if (target >= duration) play(false)
      else id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, rate, duration])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        dialog ||
        recording ||
        !s ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        /INPUT|SELECT|TEXTAREA/.test((e.target as Element).tagName)
      )
        return
      if (e.code === 'Space') {
        e.preventDefault()
        toggle()
      }
      if (e.key === 'ArrowRight') jump(Math.min(s.steps.length - 1, index + 1))
      if (e.key === 'ArrowLeft') jump(Math.max(0, index - 1))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function change(v: Partial<Setup>) {
    const sim = wb.current!
    sim.setup = { ...setup, ...v }
    sim.stage.setup(sim.setup, view)
    sim.seek(sim.ms)
    setSetup(sim.setup)
  }
  function camera(v: View) {
    const sim = wb.current!
    sim.view = v
    sim.stage.setView(v)
    setView(v)
  }
  async function replace(p: Project, i = 0, nextEdit = false) {
    play(false)
    setBusy(true)
    try {
      await wb.current!.load(p, p.options)
      setSetup(wb.current!.setup)
      setView(wb.current!.view)
      setProject({ scenario: p.scenario, images: p.images, otherScenarios: p.otherScenarios })
      seek(timeline(p.scenario).starts[i] ?? 0)
      edit(i)
      show(nextEdit ? 'edit' : null)
    } catch (e) {
      close()
      message(e)
    } finally {
      setBusy(false)
    }
  }
  async function load(files: File[]) {
    play(false)
    try {
      await replace(await loadFiles(files), 0, !files.some((f) => /\.json$/i.test(f.name)))
    } catch (e) {
      close()
      message(e)
    }
  }
  async function startRecording() {
    if (!canvas.current || !wb.current) return
    if (!canRecord()) {
      notify('この端末で録画できません。Chrome または CLI をお試しください。')
      return
    }
    play(false)
    const abort = new AbortController()
    const sim = wb.current,
      prev = sim.ms
    setRecording(abort)
    try {
      sim.stage.clean(true)
      const clip = await record(canvas.current, duration, seek, abort.signal)
      save('thumbsim-' + setup.device + '-' + view + '.' + clip.ext, clip.blob)
      notify('録画を保存しました。')
    } catch (e) {
      if (!abort.signal.aborted) message(e)
    } finally {
      sim.stage.clean(false)
      seek(prev)
      setRecording(undefined)
    }
  }
  function overlay() {
    const sim = wb.current!
    sim.heat = !heat
    sim.seek(sim.ms)
    setHeat(sim.heat)
  }
  const zoom = (f: number) => wb.current?.stage.zoom(f)
  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!dialog && !recording && project) void load(Array.from(e.dataTransfer.files))
      }}
    >
      <header inert={dialog === 'live'}>
        <div className="brand">
          <span className="mark">
            <Fingerprint size={23} strokeWidth={2.1} />
          </span>
          Thumbsim
        </div>
        <div className="divider" />
        <button className="project" disabled={!s} onClick={() => open('edit')} title="シナリオを編集">
          <span>{s?.title}</span>
          <PencilLine />
        </button>
        <div className="spacer" />
        {location.protocol !== 'file:' && (
          <button className="minor live-open" title="iOS ライブ" disabled={!s} onClick={() => open('live')}>
            <MonitorSmartphone />
            <span>iOS ライブ</span>
          </button>
        )}
        <button className="minor" title="読み込む" onClick={() => open('import')}>
          <FolderOpen />
          <span>読み込む</span>
        </button>
        <button className="minor" title="書き出し" onClick={() => open('export')}>
          <ArrowDownToLine />
          <span>書き出し</span>
        </button>
        <button className="primary" onClick={startRecording}>
          <Video />
          録画
        </button>
      </header>
      <main inert={dialog === 'live'}>
        <section className="stage">
          <canvas ref={canvas} aria-label="3D端末と手。ドラッグで回転、スクロールで拡大縮小" />
          {s && (
            <>
              <div className="scene-tools">
                <div className="views">
                  {views.map(([v, name, Icon]) => (
                    <button
                      key={v}
                      onClick={() => camera(v)}
                      aria-pressed={view === v}
                      className={view === v ? 'active' : ''}
                    >
                      <Icon />
                      {name}
                    </button>
                  ))}
                </div>
                <button className={'layer ' + (heat ? 'active' : '')} onClick={overlay} aria-pressed={heat}>
                  <Layers />
                  到達域
                  <span className="switch" />
                </button>
              </div>
              {heat && (
                <div className="key">
                  <Legend />
                </div>
              )}
              <div className="zoom">
                <button className="icon" title="拡大" onClick={() => zoom(1.15)}>
                  <Plus />
                </button>
                <button className="icon" title="縮小" onClick={() => zoom(1 / 1.15)}>
                  <Minus />
                </button>
                <button className="icon" title="視点をリセット" onClick={() => zoom(0)}>
                  <Focus />
                </button>
              </div>
              <div className="readout">
                <div className="row">
                  <span className="step-num">STEP {digits(index + 1)}</span>
                  <Badge status={active.status} />
                </div>
                <strong title={active.label}>{active.label}</strong>
                <div className="margin">
                  <span>到達余裕</span>
                  <b>{marginText(active.margin)}</b>
                  <button title="判定の見方" onClick={() => open('about')}>
                    <CircleHelp />
                  </button>
                </div>
                {view === 'pov' && occlusion !== undefined && (
                  <div className="margin visibility">
                    <span>親指の遮蔽</span>
                    <b>約 {occlusion}%</b>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
        {s && (
          <section className="transport">
            <div className="transport-buttons">
              <button
                title="前の操作"
                className="icon"
                disabled={index === 0 && ms === 0}
                onClick={() => jump(Math.max(0, index - 1))}
              >
                <SkipBack />
              </button>
              <button title={playing ? '一時停止' : '再生'} className="play" onClick={toggle}>
                {playing ? <Pause /> : <Play />}
              </button>
              <button
                title="次の操作"
                className="icon"
                disabled={index === s.steps.length - 1}
                onClick={() => jump(index + 1)}
              >
                <SkipForward />
              </button>
            </div>
            <div className="time">
              <b>{seconds(ms)}</b> <span>/</span> {seconds(duration)}
            </div>
            <div className="track">
              <div className="rail">
                <div style={{ width: (ms / duration) * 100 + '%' }} />
                {starts.slice(1).map((a) => (
                  <span key={a} style={{ left: (a / duration) * 100 + '%' }} />
                ))}
              </div>
              <input
                type="range"
                min={0}
                max={duration}
                step="any"
                value={ms}
                aria-label="再生位置"
                onChange={(e) => {
                  play(false)
                  seek(+e.target.value)
                }}
              />
            </div>
            <div className="rate">
              <select aria-label="再生速度" value={rate} onChange={(e) => speed(+e.target.value)}>
                {[0.25, 0.5, 1, 1.5, 2].map((v) => (
                  <option key={v} value={v}>
                    {v}×
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
          </section>
        )}
      </main>
      {s && project && (
        <aside inert={dialog === 'live'}>
          <section className="setup">
            <div className="row section-head">
              <h2>
                <Settings2 />
                シミュレーション設定
              </h2>
              <button className="icon subtle" title="設定を初期化" onClick={() => change(initial)}>
                <RotateIcon />
              </button>
            </div>
            <label className="field">端末</label>
            <div className="device">
              <Smartphone />
              <span className="device-name">{current.name}</span>
              <span className="dimension">
                {current.width} × {current.height} mm
              </span>
              <ChevronDown />
              <select
                aria-label="端末"
                value={setup.device}
                onChange={(e) => change({ device: e.target.value as Setup['device'] })}
              >
                {Object.entries(devices).map(([id, d]) => (
                  <option key={id} value={id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="row field">持ち手</div>
            <div className="segments">
              {(['left', 'right'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => change({ side: v })}
                  aria-pressed={setup.side === v}
                  className={setup.side === v ? 'selected' : ''}
                >
                  <Hand style={{ transform: v === 'left' ? 'scaleX(-1)' : '' }} />
                  {v === 'left' ? '左手' : '右手'}
                </button>
              ))}
            </div>
            <div className="row field">
              <span>
                手のサイズ
                <button title="手のサイズについて" onClick={() => open('about')}>
                  <CircleHelp />
                </button>
              </span>
              <span className="value">{setup.span} mm</span>
            </div>
            <div className="segments hand-sizes">
              {spans.map((v, i) => (
                <button
                  key={v}
                  onClick={() => change({ span: v })}
                  aria-pressed={setup.span === v}
                  className={setup.span === v ? 'selected' : ''}
                >
                  {sizes[i]}
                </button>
              ))}
            </div>
            <label className="row field" htmlFor="grip">
              握り位置<span className="value">{setup.grip} mm</span>
            </label>
            <input
              type="range"
              id="grip"
              min="50"
              max="105"
              value={setup.grip}
              onChange={(e) => change({ grip: +e.target.value })}
              style={{
                background:
                  'linear-gradient(to right,var(--accent) ' +
                  ((setup.grip - 50) / 55) * 100 +
                  '%, var(--track) 0)',
              }}
            />
            <div className="row extremes">
              <span>低い</span>
              <span>高い</span>
            </div>
          </section>
          <div className="section-head steps-head row">
            <h2>
              <Activity />
              操作シナリオ<span className="count">{s.steps.length}</span>
            </h2>
            <div className="scenario-actions">
              <button className="codex-add" onClick={() => open('codex')}>
                <Sparkles />
                Codex で追加
              </button>
              <button className="edit" onClick={() => open('edit')}>
                <PencilLine />
                編集
              </button>
            </div>
          </div>
          {!!project.otherScenarios?.length && (
            <div className="scenario-switch select-line">
              <select
                aria-label="シナリオを切り替え"
                value="current"
                onChange={(e) => {
                  const others = [...project.otherScenarios!]
                  const [scenario] = others.splice(+e.target.value, 1, s)
                  void replace({ ...project, scenario, otherScenarios: others })
                }}
              >
                <option value="current">{s.title}</option>
                {project.otherScenarios.map((item, i) => (
                  <option value={i} key={i}>
                    {item.title}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
          )}
          <div className="steps" ref={list}>
            {rows.map((r, i) => (
              <button
                key={i}
                className={'step ' + (i === index ? 'current' : '')}
                onClick={() => jump(i)}
                onDoubleClick={() => open('edit', i)}
              >
                <span className="order">{digits(i + 1)}</span>
                <span className="step-name" title={r.label}>
                  {r.label}
                </span>
                <Badge status={r.status} />
              </button>
            ))}
          </div>
          <div className="bottom">
            <button className="compare" onClick={() => open('compare')}>
              <ChartNoAxesColumn />
              30条件を比較する
              <ChevronRight />
            </button>
          </div>
        </aside>
      )}
      {dialog === 'live' && <Live setup={setup} close={close} apply={(p) => void replace(p)} />}
      {dialog === 'codex' && project && (
        <CodexDialog project={project} setup={setup} close={close} apply={(p, i) => void replace(p, i)} />
      )}
      {dialog === 'edit' && project && (
        <Editor project={project} setup={setup} index={editIndex} close={close} apply={replace} />
      )}
      {dialog === 'import' && <ImportDialog load={load} replace={replace} close={close} />}
      {dialog === 'export' && s && project && (
        <ExportDialog
          project={{ ...project, options: { ...setup, view } }}
          result={report(s, setup)}
          close={close}
        />
      )}
      {dialog === 'compare' && s && (
        <Compare s={s} index={index} setup={setup} change={change} close={close} />
      )}
      {dialog === 'about' && <About close={close} />}
      {notice && (
        <div className="notice" role="status">
          {notice}
          <button onClick={() => notify('')}>
            <X />
          </button>
        </div>
      )}
      {(!s || busy || fatal) && <div className="cover">{fatal || '読み込み中…'}</div>}
      {recording && (
        <div className="cover recorder">
          <div>
            <span />
            録画中　{seconds(ms)} / {seconds(duration)}
            <button className="minor" onClick={() => recording.abort()}>
              <Square />
              中止
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const root = document.getElementById('root')!
if (isCapture) {
  const el = document.createElement('canvas')
  root.append(el)
  capture(el).catch((e) => {
    console.error(e)
    root.textContent = e.message
  })
} else createRoot(root).render(<App />)
