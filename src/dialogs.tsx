import { type ReactNode, useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  Download,
  FileJson,
  FolderOpen,
  ImagePlus,
  MousePointer2,
  MoveRight,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import { assessPath, devices, spans, type Setup, type Status } from './reach'
import { matrix, pathOf, type Scenario, type Step } from './scenario'
import { sample, save, type Project, readImage } from './workbench'

export const names = { easy: '余裕あり', stretch: '境界付近', outside: '範囲外' }
export const sizes = ['XS', 'S', 'M', 'L', 'XL']
export const marginText = (v: number) => (v < 0 ? '−' : '+') + Math.abs(v).toFixed(1) + ' mm'

export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={dialog}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === dialog.current && e.clientX >= 0) {
          const r = dialog.current.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
            onClose()
        }
      }}
    >
      <div className="dialog-title">
        <h2>{title}</h2>
        <button className="icon" aria-label="閉じる" onClick={onClose}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function Badge({ status }: { status: Status }) {
  return <span className={'badge ' + status}>{names[status]}</span>
}
export function Legend() {
  return (
    <div className="legend">
      {(['easy', 'stretch', 'outside'] as const).map((s) => (
        <span key={s} className={s}>
          <i />
          {names[s]}
        </span>
      ))}
    </div>
  )
}

export function Compare({
  s,
  setup,
  index,
  change,
  close,
}: {
  s: Scenario
  setup: Setup
  index: number
  change: (v: Setup) => void
  close: () => void
}) {
  const rows = matrix(s, setup.grip)
  const [filter, set] = useState(-1)
  const data = rows.map(
    (row) =>
      ({
        ...row,
        status:
          filter < 0
            ? row.steps.includes('outside')
              ? 'outside'
              : row.steps.includes('stretch')
                ? 'stretch'
                : 'easy'
            : row.steps[filter],
      }) as const,
  )
  return (
    <Modal title="30条件の比較" onClose={close} wide>
      <div className="dialog-content">
        <div className="select-line">
          <select aria-label="比較する操作" value={filter} onChange={(e) => set(+e.target.value)}>
            <option value={-1}>シナリオ全体</option>
            {s.steps.map((v, i) => (
              <option key={i} value={i}>
                {i + 1}. {v.label}
              </option>
            ))}
          </select>
          <ChevronDown />
        </div>
        <p className="summary">
          <strong>{data.filter((d) => d.status !== 'outside').length} / 30</strong> 条件で
          {filter === -1 ? '全操作が' : '操作が'}最大到達域に収まります。
        </p>
        <div className="matrix">
          <div className="matrix-row head">
            <span>端末・持ち手</span>
            {sizes.map((n, i) => (
              <span key={n}>
                {n}
                <small>{spans[i]} mm</small>
              </span>
            ))}
          </div>
          {data
            .filter((d) => d.span === spans[0])
            .map((d, i) => (
              <div className="matrix-row" key={i}>
                <span>
                  {devices[d.device].name.replace('iPhone ', '')}・{d.side === 'right' ? '右' : '左'}
                </span>
                {data.slice(i * 5, (i + 1) * 5).map((c) => (
                  <button
                    key={c.span}
                    title={names[c.status] + '・選択して3Dで確認'}
                    aria-label={devices[c.device].name + ' ' + c.side + ' ' + c.span + ' ' + names[c.status]}
                    onClick={() => {
                      change({ device: c.device, span: c.span, grip: c.grip, side: c.side })
                      close()
                    }}
                    className={
                      c.status +
                      (c.span === setup.span && c.side === setup.side && c.device === setup.device
                        ? ' chosen'
                        : '')
                    }
                  >
                    <i />
                  </button>
                ))}
              </div>
            ))}
        </div>
        <Legend />
        <p className="help">
          握り位置を底から {setup.grip} mm
          に固定した推定です。マスを選ぶとその条件を3Dで確認できます。条件数は利用者の割合を示すものではありません。
        </p>
        <button className="text-btn" onClick={() => set(index)}>
          現在の操作を比較
        </button>
      </div>
    </Modal>
  )
}

export function Editor({
  project,
  setup,
  index,
  close,
  apply,
  review,
}: {
  project: Project
  setup: Setup
  index: number
  close: () => void
  apply: (p: Project, i: number) => void
  review?: { back: () => void; append: boolean; max: number }
}) {
  const [s, setS] = useState<Scenario>(project.scenario)
  const [i, setI] = useState(index)
  const [images, setImages] = useState(project.images)
  const [editing, setEditing] = useState<'start' | 'end'>('start')
  const [error, setError] = useState('')
  const timed = s.steps.some((v) => !!v.recording)
  const step = s.steps[i]
  const result = assessPath(setup, pathOf(step))
  const patch = (v: Partial<Step>) =>
    setS((prev) => ({ ...prev, steps: prev.steps.map((r, j) => (j === i ? { ...r, ...v } : r)) }))
  const select = (n: number) => {
    setI(n)
    setEditing('start')
  }
  const move = (by: number) => {
    const steps = [...s.steps]
    steps.splice(i + by, 0, ...steps.splice(i, 1))
    setS({ ...s, steps })
    select(i + by)
  }
  const ref = useRef<{ x: number; y: number } | null>(null)
  const at = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const norm = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 1000) / 1000
    return { x: norm((e.clientX - r.left) / r.width), y: norm((e.clientY - r.top) / r.height) }
  }
  function mark(e: React.PointerEvent<HTMLDivElement>) {
    const pos = at(e)
    e.currentTarget.setPointerCapture(e.pointerId)
    ref.current = pos
    if (editing === 'end' && step.action === 'drag') patch({ endX: pos.x, endY: pos.y })
    else patch(pos)
  }
  async function add(file: File) {
    const [name, url] = await readImage(file)
    if (!/^data:image\/(png|jpeg|webp);base64,/.test(url)) {
      setError('PNG、JPEG、WebP を選択してください。')
      return
    }
    const unique = Object.hasOwn(images, name) ? Date.now() + '-' + name : name
    setImages({ ...images, [unique]: url })
    patch({ screen: unique })
  }
  function commit() {
    if (!s.title.trim() || s.steps.some((x) => !x.label.trim())) {
      setError('タイトルとすべての操作名を入力してください。')
      return
    }
    apply({ ...project, scenario: s, images }, i)
  }
  return (
    <Modal
      title={review ? '生成された操作を確認（' + s.steps.length + '件）' : 'シナリオを編集'}
      onClose={close}
      wide
    >
      <div className="edit-body">
        <div className="edit-phone">
          <div
            onPointerDown={timed ? undefined : mark}
            onPointerMove={(e) => {
              if (!ref.current || step.action !== 'drag') return
              const p = at(e)
              if (Math.hypot(p.x - ref.current.x, p.y - ref.current.y) > 0.012)
                patch({ endX: p.x, endY: p.y })
            }}
            onPointerUp={() => {
              ref.current = null
            }}
            onPointerCancel={() => {
              ref.current = null
            }}
          >
            <img src={images[step.screen]} draggable={false} alt="操作位置を指定するスクリーンショット" />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none">
              {step.action === 'drag' && (
                <line
                  x1={step.x * 100}
                  y1={step.y * 100}
                  x2={step.endX! * 100}
                  y2={step.endY! * 100}
                  stroke="#7b4dff"
                  strokeWidth="3"
                  strokeDasharray="5 4"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            {pathOf(step).map((p, j) => (
              <b key={j} style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }}>
                {step.action === 'tap' ? '' : j + 1}
              </b>
            ))}
          </div>
        </div>
        <div className="edit-fields">
          {review?.append ? (
            <p className="help">現在の操作の末尾に追加します。各操作を選ぶと位置を確認・修正できます。</p>
          ) : (
            <label>
              シナリオ名
              <input value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} />
            </label>
          )}
          <div className="step-picker">
            <select aria-label="編集するステップ" value={i} onChange={(e) => select(+e.target.value)}>
              {s.steps.map((t, j) => (
                <option key={j} value={j}>
                  {j + 1}. {t.label}
                </option>
              ))}
            </select>
            <button className="icon" disabled={timed || !i} title="上に移動" onClick={() => move(-1)}>
              <ArrowUp />
            </button>
            <button
              className="icon"
              disabled={timed || i === s.steps.length - 1}
              title="下に移動"
              onClick={() => move(1)}
            >
              <ArrowDown />
            </button>
            <button
              className="icon"
              disabled={timed || s.steps.length < 2}
              title="操作を削除"
              onClick={() => {
                setS({ ...s, steps: s.steps.filter((_, j) => j !== i) })
                select(Math.min(i, s.steps.length - 2))
              }}
            >
              <Trash2 />
            </button>
          </div>
          <label>
            操作名
            <input value={step.label} onChange={(e) => patch({ label: e.target.value })} />
          </label>
          {timed ? (
            <p className="help">収録した映像と操作の同期を保つため、シナリオ名と操作名を編集できます。</p>
          ) : (
            <>
              <div className="step-picker">
                <select
                  aria-label="画像"
                  value={step.screen}
                  onChange={(e) => patch({ screen: e.target.value })}
                >
                  {Object.keys(images).map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                <label className="upload" title="別の画像を追加">
                  <ImagePlus />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) void add(f)
                    }}
                  />
                </label>
              </div>
              {Object.keys(images).length > 1 && (
                <label>
                  操作後の画像
                  <select
                    value={step.afterScreen ?? ''}
                    onChange={(e) => patch({ afterScreen: e.target.value || undefined })}
                  >
                    <option value="">切り替えない</option>
                    {Object.keys(images).map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
              )}
              <div className="segments">
                <button
                  className={step.action === 'tap' ? 'selected' : ''}
                  onClick={() => {
                    patch({ action: 'tap', endX: undefined, endY: undefined })
                    setEditing('start')
                  }}
                >
                  <MousePointer2 />
                  タップ
                </button>
                <button
                  className={step.action === 'drag' ? 'selected' : ''}
                  onClick={() => patch({ action: 'drag', endX: step.endX ?? 0.8, endY: step.endY ?? step.y })}
                >
                  <MoveRight />
                  ドラッグ
                </button>
              </div>
              <p className="help">
                {step.action === 'drag'
                  ? '画像をなぞるか、始点・終点を選んで指定します。'
                  : '画像をクリックしてタップ位置を指定します。'}
              </p>
            </>
          )}
          <div className="coord">
            {pathOf(step).map((p, j) => (
              <button
                key={j}
                className={editing === (j === 0 ? 'start' : 'end') ? 'attn' : ''}
                onClick={() => setEditing(j ? 'end' : 'start')}
              >
                {j ? '終点' : step.action === 'tap' ? '位置' : '始点'}　{(p.x * 100).toFixed(1)}%,{' '}
                {(p.y * 100).toFixed(1)}%
              </button>
            ))}
          </div>
          <div className="row">
            <Badge status={result.status} />
            <span className="mm">{marginText(result.margin)}</span>
          </div>
          {error && <div className="error">{error}</div>}
        </div>
      </div>
      <div className="dialog-foot">
        <button
          className="minor"
          disabled={timed || s.steps.length >= (review?.max ?? 100)}
          onClick={() => {
            const steps = [...s.steps]
            steps.splice(i + 1, 0, {
              label: 'タップ ' + (i + 2),
              action: 'tap',
              x: 0.5,
              y: 0.5,
              screen: step.afterScreen ?? step.screen,
            })
            setS({ ...s, steps })
            select(i + 1)
          }}
        >
          ＋ 操作を追加
        </button>
        {review && (
          <button className="text-btn" onClick={review.back}>
            戻る
          </button>
        )}
        <button className="primary" onClick={commit}>
          {review ? (review.append ? '末尾に追加' : 'シナリオを追加') : '適用する'}
        </button>
      </div>
    </Modal>
  )
}
export function ImportDialog({
  close,
  load,
  replace,
}: {
  close: () => void
  load: (files: File[]) => void
  replace: (p: Project) => void
}) {
  return (
    <Modal title="シナリオを読み込む" onClose={close}>
      <div className="dialog-content">
        <label
          className="drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            load(Array.from(e.dataTransfer.files))
          }}
        >
          <FolderOpen />
          <strong>ファイルを選択、またはドロップ</strong>
          <span>PNG / JPEG / WebP / JSON</span>
          <input
            type="file"
            hidden
            multiple
            accept=".json,.png,.jpg,.jpeg,.webp"
            onChange={(e) => load(Array.from(e.target.files ?? []))}
          />
        </label>
        <p className="help">
          スクショだけを選ぶと、ファイル名順に操作を作成します。CLIで生成したシナリオは、JSON
          と対象画像を一緒に選択してください。現在の作業を置き換えます。
        </p>
        <button className="minor" onClick={() => replace(sample())}>
          <RotateCcw />
          デモに戻す
        </button>
      </div>
    </Modal>
  )
}
export function ExportDialog({
  close,
  project,
  result,
}: {
  close: () => void
  project: Project
  result: unknown
}) {
  return (
    <Modal title="書き出し" onClose={close}>
      <div className="dialog-content">
        {(
          [
            ['プロジェクト', '画像・全シナリオ・手と端末の設定', 'project.json', project],
            ['シナリオ', '選択中の操作手順のみ', 'scenario.json', project.scenario],
            ['計測レポート', '各操作の余裕と30条件の判定', 'report.json', result],
          ] as const
        ).map(([title, sub, name, data]) => (
          <button
            key={name}
            className="option"
            onClick={() => {
              save(name, data)
              close()
            }}
          >
            <FileJson />
            <span>
              {title}
              <small>{sub}</small>
            </span>
            <Download />
          </button>
        ))}
        <p className="help">
          動画は上部の「録画」から保存できます。スクショやシナリオはブラウザの再読み込みで消えます。
        </p>
      </div>
    </Modal>
  )
}
export function About({ close }: { close: () => void }) {
  return (
    <Modal title="判定の見方" onClose={close}>
      <div className="dialog-content about">
        <p>
          握りを固定したときの親指の最大到達域を推定し、操作の中心点から境界までの距離を mm
          で表示します。ドラッグは経路の中で最も遠い位置を使います。
        </p>
        <div>
          <Badge status="easy" /> 境界の内側に 16 mm 以上
        </div>
        <div>
          <Badge status="stretch" /> 境界の内側に 16 mm 未満
        </div>
        <div>
          <Badge status="outside" /> 境界の外側。指は届く位置で停止
        </div>
        <p>
          16 mm
          は仮の目安です。手のサイズは机で親指と人差し指を広げた指先間の距離、握り位置は底から背面の人差し指までの高さです。人差し指の深さは
          56 mm に固定。左手は左右反転です。
        </p>
        <p>
          本人視点の「親指の遮蔽」は、この瞬間に3Dの親指で隠れる画面面積の概算です。実際の視線は測っていません。
        </p>
        <p>
          各操作は独立して試します。次のスクショへの切り替えはシナリオの進行を示します。3Dの手は説明用で、筋力や安定性、実際の成功率は測定しません。
        </p>
        <a href="https://www.netlab.tkk.fi/~oulasvir/pubs/paper2117.pdf" target="_blank" rel="noreferrer">
          モデルの出典 · CHI 2014 <ArrowUpRight />
        </a>
      </div>
    </Modal>
  )
}
