import { t } from './i18n.ts'
const formats = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4']

function supportedFormat() {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function'
  )
    return
  return formats.find((type) => MediaRecorder.isTypeSupported?.(type))
}

export function canRecord(): boolean {
  return !!supportedFormat()
}

const aborted = () => new DOMException(t('録画を中止しました。', 'Recording canceled.'), 'AbortError')

/** Drive the same camera and timeline as the preview, capturing only its canvas. */
export async function record(
  canvas: HTMLCanvasElement,
  durationMs: number,
  seek: (ms: number) => void,
  signal: AbortSignal,
): Promise<{ blob: Blob; ext: string }> {
  if (signal.aborted) throw aborted()
  const mimeType = supportedFormat()
  if (!mimeType)
    throw new Error(
      t(
        'このブラウザでは動画を録画できません。Chrome または CLI をお試しください。',
        'This browser cannot record video. Try Chrome or the CLI.',
      ),
    )
  if (!Number.isFinite(durationMs) || durationMs <= 0)
    throw new Error(t('録画する操作がありません。', 'There are no actions to record.'))

  let stream: MediaStream
  try {
    stream = canvas.captureStream(30)
  } catch (cause) {
    throw new Error(
      t(
        '録画を開始できません。画像をローカルファイルから読み込み直してください。',
        'Could not start recording. Import the images again from local files.',
      ),
      { cause },
    )
  }

  const stopTracks = () => stream.getTracks().forEach((track) => track.stop())
  let rec: MediaRecorder
  try {
    rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 })
    rec.start()
  } catch (cause) {
    stopTracks()
    throw new Error(
      t(
        '動画の録画を開始できません。画面を小さくして再度お試しください。',
        'Could not start recording. Try a smaller window.',
      ),
      { cause },
    )
  }

  const events = new AbortController()
  let frame = 0
  let timer = 0
  try {
    const chunks: Blob[] = []
    return await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(aborted()), { signal: events.signal })
      // Hidden tabs can suspend animation frames, leaving a gap in the recording.
      document.addEventListener(
        'visibilitychange',
        () => {
          if (document.hidden)
            reject(
              new Error(
                t(
                  '録画が中断されました。このタブを表示したまま録画してください。',
                  'Recording interrupted. Keep this tab visible while recording.',
                ),
              ),
            )
        },
        { signal: events.signal },
      )
      rec.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data)
      }
      rec.onerror = () =>
        reject(new Error(t('動画のエンコードに失敗しました。', 'Could not encode the video.')))
      let finished = false
      rec.onstop = () => {
        if (!finished || !chunks.length)
          return reject(new Error(t('録画が完了しませんでした。', 'Recording did not finish.')))
        const [type] = mimeType.split(';')
        resolve({ blob: new Blob(chunks, { type }), ext: type.split('/')[1] })
      }

      const start = performance.now()
      const draw = () => {
        const ms = Math.min(durationMs, performance.now() - start)
        try {
          seek(ms)
        } catch (error) {
          reject(error)
          return
        }
        if (ms < durationMs) frame = requestAnimationFrame(draw)
        else {
          // Let the canvas publish the final draw before flushing the encoder.
          finished = true
          timer = window.setTimeout(() => rec.stop(), 50)
        }
      }
      seek(0)
      frame = requestAnimationFrame(draw)
    })
  } finally {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    events.abort()
    if (rec.state !== 'inactive') rec.stop()
    stopTracks()
  }
}
