import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { language, t } from './i18n.mjs'

async function encode(file, fps, frames) {
  const child = spawn(
    'ffmpeg',
    [
      '-nostdin',
      '-n',
      '-v',
      'error',
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-vcodec',
      'mjpeg',
      '-i',
      'pipe:0',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '18',
      '-movflags',
      '+faststart',
      file,
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  const done = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) =>
      code === 0 ? resolve() : reject(Error(t('MP4 の保存に失敗しました', 'Could not save the MP4.'))),
    )
  })
  await Promise.all([done, pipeline(frames, child.stdin)])
}

// Use the same seek and report functions as the browser. Render offline at
// fixed time steps so GPU throughput never changes the playback speed.
export async function render({ root, scenario, images, setup, file, fps }) {
  if (!existsSync(join(root, 'dist', 'index.html')))
    throw Error(t('先に npm run build を実行してください', 'Run npm run build first.'))
  const server = await preview({
    root,
    configFile: false,
    envDir: false,
    logLevel: 'error',
    preview: { host: '127.0.0.1', port: 0, open: false, cors: false },
  })
  let browser
  try {
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    browser = await chromium.launch().catch((error) => {
      if (!error.message.includes("Executable doesn't exist")) throw error
      return chromium.launch({ channel: 'chrome' })
    })
    const page = await browser.newPage({ viewport: { width: 900, height: 1200 }, serviceWorkers: 'block' })
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      return url.origin === origin || ['data:', 'blob:'].includes(url.protocol)
        ? route.continue()
        : route.abort()
    })
    await page.goto(origin + '/?capture=1&lang=' + language())
    await page.waitForFunction(() => !!window.thumbsim, null, { timeout: 15_000 })
    const duration = await page.evaluate(
      async ({ scenario, images, setup }) => {
        if (scenario) await window.thumbsim.load(scenario, images, setup)
        await document.fonts.ready
        return window.thumbsim.duration()
      },
      { scenario, images, setup },
    )
    if (!Number.isFinite(duration) || duration <= 0)
      throw Error(t('再生時間が不正です', 'Invalid playback duration.'))

    const occlusion = []
    async function* frames() {
      let last
      for (let i = 0; i < Math.ceil((duration * fps) / 1000) + 1; i++) {
        const ms = Math.min(duration, (1000 * i) / fps)
        const percent = await page.evaluate((t) => window.thumbsim.seek(t), ms)
        if (Number.isFinite(percent)) occlusion.push({ ms: Math.round(ms), percent })
        last = await page.screenshot({ type: 'jpeg', quality: 94 })
        yield last
      }
      for (let i = 1; i < Math.ceil(fps * 0.35); i++) yield last
    }
    await encode(file, fps, frames())
    const report = await page.evaluate(() => window.thumbsim.report())
    if (occlusion.length) report.povThumbOcclusion = occlusion
    return report
  } finally {
    try {
      await browser?.close()
    } finally {
      await server.close()
    }
  }
}
