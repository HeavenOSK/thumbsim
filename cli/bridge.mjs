import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { localized, t } from './i18n.mjs'
import { CodexError, modelName, planUploads } from './astra.mjs'

const exec = promisify(execFile)
const maxBody = 48 * 1024 * 1024

class InputError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

function response(res, status, payload) {
  if (res.destroyed) return
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(JSON.stringify(payload))
}

export function local(req) {
  const port = req.socket.localPort
  return (
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    ['localhost', '127.0.0.1', '[::1]'].some((host) => req.headers.host === host + ':' + port) &&
    (!req.headers.origin || req.headers.origin === 'http://' + req.headers.host)
  )
}

async function readInput(req) {
  const chunks = []
  let length = 0
  const tooLarge = new InputError(
    t(
      '画像の合計サイズが大きすぎます。枚数や解像度を減らしてください。',
      'The images are too large. Try fewer images or a lower resolution.',
    ),
    413,
  )
  if (Number(req.headers['content-length']) > maxBody) throw tooLarge
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > maxBody) throw tooLarge
    chunks.push(chunk)
  }
  let data
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new InputError(t('リクエストの形式が正しくありません。', 'Invalid request format.'))
  }
  if (typeof data?.task !== 'string' || !data.task.trim() || data.task.length > 2000)
    throw new InputError(
      t('操作の目的を1〜2000文字で入力してください。', 'Describe the task in 1–2000 characters.'),
    )
  if (!data.images || typeof data.images !== 'object' || Array.isArray(data.images))
    throw new InputError(t('スクショを選択してください。', 'Select screenshots.'))
  const images = Object.entries(data.images)
  if (!images.length || images.length > 20)
    throw new InputError(t('画像は1〜20枚選択してください。', 'Select 1–20 images.'))
  return {
    task: data.task.trim(),
    entries: images.map(([name, url]) => {
      if (!name.trim() || name.length > 255 || /[\\/\x00-\x1f]/.test(name) || name === '.' || name === '..')
        throw new InputError(
          t('画像名に無効な文字が含まれています。', 'The image filename contains invalid characters.'),
        )
      const prefix = typeof url === 'string' && /^data:image\/(png|jpeg|webp);base64,/i.exec(url)
      if (!prefix)
        throw new InputError(
          t('PNG、JPEG、WebP の画像を選択してください。', 'Choose PNG, JPEG, or WebP images.'),
        )
      const ext = prefix[1].toLowerCase()
      const base64 = url.slice(prefix[0].length)
      const bytes = Buffer.from(base64, 'base64')
      if (
        bytes.toString('base64') !== base64 ||
        !(
          (ext === 'png' && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') ||
          (ext === 'jpeg' && bytes.subarray(0, 3).toString('hex') === 'ffd8ff') ||
          (ext === 'webp' &&
            bytes.toString('ascii', 0, 4) === 'RIFF' &&
            bytes.toString('ascii', 8, 12) === 'WEBP')
        )
      )
        throw new InputError(t('画像のデータを確認してください。', 'Check the image data.'))
      return { name, ext, bytes }
    }),
  }
}

// Registered before Vite's SPA fallback, only on the local development and
// preview servers. No generic command, working directory or path parameters.
export function installBridge(server) {
  let active
  server.httpServer?.once('close', () => active?.abort())
  server.middlewares.use('/api/codex', localized(handle))
  async function handle(req, res) {
    const error = (status, message) => response(res, status, { error: message })
    if (!local(req))
      return error(
        403,
        t('ローカルの Thumbsim から開いてください。', 'Open this from the local Thumbsim app.'),
      )
    if (req.url === '/status' && req.method === 'GET') {
      const available = await exec('codex', ['--version'], { timeout: 5000 }).then(
        () => true,
        () => false,
      )
      return response(res, 200, { available, model: modelName() })
    }
    if (req.url !== '/plan') return error(404, t('未対応のリクエストです。', 'Unsupported request.'))
    if (req.method !== 'POST') return error(405, t('POST が必要です。', 'This request requires POST.'))
    if (!req.headers.origin || req.headers['x-thumbsim'] !== '1')
      return error(403, t('操作元を確認できません。', 'Could not verify the request origin.'))
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
      return error(415, t('JSON を送信してください。', 'Send JSON.'))
    if (active)
      return error(
        409,
        t(
          '別のシナリオを生成中です。完了後にもう一度試してください。',
          'Another scenario is being generated. Wait for it to finish and try again.',
        ),
      )
    const controller = new AbortController()
    active = controller
    res.once('close', () => {
      if (!res.writableEnded) controller.abort()
    })
    try {
      const { task, entries } = await readInput(req)
      const scenario = await planUploads(entries, task, controller.signal)
      response(res, 200, scenario)
    } catch (e) {
      if (e instanceof InputError) error(e.status, e.message)
      else if (e instanceof CodexError) error(502, e.message)
      else
        error(
          502,
          t(
            'Codex から操作手順を取得できませんでした。対象画像と操作の説明を確認してください。',
            'Could not get the steps from Codex. Check the screenshots and task description.',
          ),
        )
    } finally {
      active = undefined
    }
  }
}
