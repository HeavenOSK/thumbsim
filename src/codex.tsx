import { useEffect, useRef, useState } from 'react'
import { Check, ImagePlus, LoaderCircle, Sparkles, Terminal } from 'lucide-react'
import { Editor, Modal } from './dialogs'
import { parseScenario, type Images } from './scenario'
import { readImage, type Project } from './workbench'
import { decodeImages } from './player'
import { language, t } from './i18n'
import type { Setup } from './reach'
import './codex.css'

const offline =
  location.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
type Status = { available: boolean; model: string }
type Props = { project: Project; setup: Setup; close: () => void; apply: (p: Project, index: number) => void }

export function CodexDialog({ project, setup, close, apply }: Props) {
  const [status, connect] = useState<Status>()
  const [task, describe] = useState('')
  const [append, mode] = useState(false)
  const [images, setImages] = useState<Images>(project.images)
  const [selection, select] = useState(() =>
    Array.from(new Set(project.scenario.steps.map((s) => s.screen))).slice(0, 20),
  )
  const [draft, preview] = useState<Project>()
  const [error, warn] = useState('')
  const [pending, setPending] = useState(false)
  const [reading, setReading] = useState(false)
  const request = useRef<AbortController | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const screens = Array.from(
    new Set([...project.scenario.steps.map((s) => s.screen), ...Object.keys(images)]),
  )
  const count = project.scenario.steps.length
  useEffect(() => {
    if (offline) return
    const controller = new AbortController()
    fetch('/api/codex/status', {
      signal: controller.signal,
      cache: 'no-store',
      headers: { 'Accept-Language': language() },
    })
      .then(async (res) => {
        if (!res.ok) throw Error()
        const data = await res.json()
        if (typeof data?.available !== 'boolean') throw Error()
        connect(data)
      })
      .catch(() => {
        if (!controller.signal.aborted)
          warn(
            t(
              'ローカルサーバーに接続できません。Thumbsim を起動し直してください。',
              'Could not connect to the local server. Restart Thumbsim.',
            ),
          )
      })
    return () => {
      controller.abort()
      request.current?.abort()
    }
  }, [])

  async function upload(files: File[]) {
    if (!files.length || pending || reading) return
    warn('')
    setReading(true)
    try {
      if (files.length > 20)
        throw Error(t('一度に追加できる画像は20枚までです。', 'Add up to 20 images at a time.'))
      const added: Images = {}
      const names: string[] = []
      for (const file of files.sort((a, b) => a.name.localeCompare(b.name, language(), { numeric: true }))) {
        const [base, url] = await readImage(file)
        let name = base,
          n = 1
        while ((Object.hasOwn(images, name) && images[name] !== url) || Object.hasOwn(added, name))
          name = ++n + '-' + base
        names.push(name)
        added[name] = url
      }
      await decodeImages(added)
      // On first import, deselect the demo so it won't be sent with the new files.
      const existing = selection.filter((n) => !Object.hasOwn(project.images, n))
      const next = Array.from(new Set([...existing, ...names]))
      if (next.length > 20)
        throw Error(
          t(
            '画像は20枚まで選べます。先に不要な画像の選択を解除してください。',
            'Select up to 20 images. Deselect some images first.',
          ),
        )
      setImages({ ...images, ...added })
      select(next)
    } catch (e) {
      warn(e instanceof Error ? e.message : t('画像を読み込めません。', 'Could not load the images.'))
    } finally {
      setReading(false)
    }
  }

  async function generate() {
    if (request.current || !status?.available || !task.trim() || !selection.length || reading) return
    warn('')
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    try {
      const chosen = Object.fromEntries(selection.map((n) => [n, images[n]]))
      const res = await fetch('/api/codex/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Thumbsim': '1', 'Accept-Language': language() },
        body: JSON.stringify({ task: task.trim(), images: chosen }),
        signal: controller.signal,
      })
      const result = await res.json()
      if (!res.ok) throw Error(result.error || t('生成できませんでした。', 'Could not generate a scenario.'))
      const scenario = parseScenario(result, chosen)
      if (append && scenario.steps.length + count > 100)
        throw Error(
          t(
            '既存の手順と合わせて100件を超えます。新規シナリオとして生成してください。',
            'Appending these steps would exceed the 100-step limit. Generate a new scenario instead.',
          ),
        )
      if (!controller.signal.aborted) preview({ scenario, images: { ...project.images, ...chosen } })
    } catch (e) {
      if (!controller.signal.aborted)
        warn(
          e instanceof TypeError || e instanceof SyntaxError
            ? t('ローカルサーバーとの接続を確認してください。', 'Check your connection to the local server.')
            : String(e instanceof Error ? e.message : e),
        )
    } finally {
      request.current = null
      setPending(false)
    }
  }

  if (draft) {
    return (
      <Editor
        project={draft}
        setup={setup}
        index={0}
        close={close}
        review={{ back: () => preview(undefined), append, max: append ? 100 - count : 100 }}
        apply={(edited) => {
          const allImages = edited.images
          if (append)
            apply(
              {
                ...project,
                images: allImages,
                scenario: {
                  ...project.scenario,
                  steps: [...project.scenario.steps, ...edited.scenario.steps],
                },
              },
              count,
            )
          else
            apply(
              {
                scenario: edited.scenario,
                images: allImages,
                otherScenarios: [project.scenario, ...(project.otherScenarios ?? [])],
              },
              0,
            )
        }}
      />
    )
  }

  return (
    <Modal title={t('Codex でシナリオを追加', 'Add a scenario with Codex')} onClose={close} wide={!offline}>
      {offline ? (
        <div className="dialog-content">
          <p>
            {t(
              'Codex CLI との連携にはローカルサーバーが必要です。単体 HTML で編集中の内容は「書き出し」からプロジェクトとして保存してください。',
              'The Codex CLI requires the local server. Save your work in this standalone file by choosing Export → Project.',
            )}
          </p>
          <p className="help">
            {t('Thumbsim のフォルダで ', 'From the Thumbsim folder, run ')}
            <code>npm start</code>
            {t(
              ' を実行し、表示された URL でプロジェクトを開いてください。',
              ' and open the printed URL. Import your saved project there.',
            )}
          </p>
        </div>
      ) : (
        <>
          <div
            className="planner"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              void upload([...e.dataTransfer.files])
            }}
          >
            <div className="bridge-state">
              <Terminal />
              <span>Codex CLI</span>
              {status?.available ? (
                <>
                  <span className="connected">{t('利用可能', 'Available')}</span>
                  <code>{status.model}</code>
                </>
              ) : (
                <span>
                  {status
                    ? t('未検出', 'Not found')
                    : error
                      ? t('未接続', 'Disconnected')
                      : t('接続を確認中…', 'Checking connection…')}
                </span>
              )}
            </div>
            {status && !status.available && (
              <p className="error">
                {t(
                  'Codex CLI が見つかりません。ターミナルで codex --version を確認し、サーバーを再起動してください。',
                  'Codex CLI was not found. Run codex --version in a terminal, then restart the server.',
                )}
              </p>
            )}
            <fieldset disabled={pending || reading}>
              <label htmlFor="task">{t('どんな操作を試しますか？', 'What would you like to try?')}</label>
              <textarea
                id="task"
                rows={3}
                maxLength={2000}
                value={task}
                autoFocus
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing)
                    void generate()
                }}
                onChange={(e) => describe(e.target.value)}
                placeholder={t(
                  '例）曲を再生してお気に入りに追加し、再生位置を先頭近くまで戻す',
                  'Play a track, add it to favorites, then seek back near the beginning.',
                )}
              />
              <div className="row screen-label">
                <strong>
                  {t('送信する画面', 'Screens to send')} <small>{selection.length} / 20</small>
                </strong>
                <button
                  className="text-btn"
                  onClick={() => select(selection.length ? [] : screens.slice(0, 20))}
                >
                  {selection.length
                    ? t('選択を解除', 'Deselect all')
                    : screens.length > 20
                      ? t('先頭20枚を選択', 'Select first 20')
                      : t('すべて選択', 'Select all')}
                </button>
              </div>
              <div className="screens">
                <button className="pick" onClick={() => picker.current?.click()}>
                  <ImagePlus />
                  {t('画像を追加', 'Add images')}
                </button>
                <input
                  ref={picker}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  hidden
                  onChange={(e) => {
                    void upload(Array.from(e.target.files ?? []))
                    e.target.value = ''
                  }}
                />
                {screens.map((name) => {
                  const i = selection.indexOf(name)
                  return (
                    <button
                      key={name}
                      title={name}
                      className="shot"
                      aria-label={name}
                      aria-pressed={i !== -1}
                      disabled={i === -1 && selection.length >= 20}
                      onClick={() =>
                        select(i === -1 ? [...selection, name] : selection.filter((n) => n !== name))
                      }
                    >
                      <img src={images[name]} alt="" />
                      <span>{name}</span>
                      {i !== -1 && <b>{i + 1}</b>}
                    </button>
                  )
                })}
              </div>
              <div className="segments addmode">
                <button
                  aria-pressed={!append}
                  className={!append ? 'selected' : ''}
                  onClick={() => mode(false)}
                >
                  {!append && <Check />}
                  {t('新しいシナリオ', 'New scenario')}
                </button>
                <button
                  aria-pressed={append}
                  className={append ? 'selected' : ''}
                  disabled={count >= 100}
                  onClick={() => mode(true)}
                >
                  {append && <Check />}
                  {t('今の末尾に追加', 'Append to current')}
                </button>
              </div>
            </fieldset>
            <p className="help">
              {append
                ? t(
                    `生成した操作を現在の ${count} 件の後に追加します。`,
                    `The new steps will follow step ${count}. `,
                  )
                : t(
                    '現在のシナリオは残り、あとで切り替えられます。',
                    'You can switch back to the current scenario later. ',
                  )}
              {t(
                '選択した画像と入力文を Codex に送信します。追加前に操作位置を調整できます。',
                'Codex will receive the selected images and your prompt. You can adjust the targets before adding the steps.',
              )}
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="dialog-foot">
            {pending ? (
              <>
                <span className="waiting" role="status">
                  <LoaderCircle />
                  {t('操作手順を生成中…', 'Generating steps…')}
                </span>
                <button className="minor" onClick={() => request.current?.abort()}>
                  {t('生成を中止', 'Stop generation')}
                </button>
              </>
            ) : (
              <>
                <button className="minor" onClick={close}>
                  {t('キャンセル', 'Cancel')}
                </button>
                <button
                  className="primary"
                  disabled={!status?.available || !task.trim() || !selection.length || reading}
                  onClick={generate}
                >
                  <Sparkles />
                  {t('シナリオを生成', 'Generate scenario')}
                </button>
              </>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
