import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { build } from 'vite'

test('live screen pixels map back to device coordinates after view, size and hand changes', async (t) => {
  const bundle = await build({
    configFile: false,
    logLevel: 'error',
    build: { write: false, lib: { entry: 'src/scene.ts', name: 'Surface', formats: ['iife'] } },
  })
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] }).catch((error) => {
    if (!error.message.includes("Executable doesn't exist")) throw error
    return chromium.launch({ channel: 'chrome' })
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ deviceScaleFactor: 1.5 })
  await page.setContent('<canvas style="margin:35px 61px;width:340px;height:360px"></canvas>')
  await page.addScriptTag({ content: bundle[0].output[0].code })
  const { points, misses, marker } = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas')
    const stage = Surface.createStage(canvas, false)
    const setup = { side: 'right', span: 190, device: 'standard', grip: 75 }
    const image = document.createElement('canvas')
    image.width = 400
    image.height = 800
    const ctx = image.getContext('2d')
    const pixels = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const target = { x: 0.3, y: 0.25 }
    const frame = { target, actual: target, amount: 0, status: 'easy', step: { action: 'tap' } }
    const show = (hide = true) => stage.update(frame, image, false, false, hide)
    // Locate a known point from rendered pixels, without duplicating camera geometry.
    const sample = () => {
      const { width: w, height: h } = canvas
      pixels.canvas.width = w
      pixels.canvas.height = h
      pixels.drawImage(canvas, 0, 0)
      const data = pixels.getImageData(0, 0, w, h).data
      let x = 0,
        y = 0,
        n = 0
      for (let i = 0; i < w * h; i++) {
        if (data[i * 4] > 10 || data[i * 4 + 1] < 245 || data[i * 4 + 2] < 245) continue
        x += (i % w) + 0.5
        y += Math.floor(i / w) + 0.5
        n++
      }
      if (!n) return null
      const box = canvas.getBoundingClientRect()
      return stage.screenPoint(box.left + (x / n / w) * box.width, box.top + (y / n / h) * box.height)
    }
    const misses = [stage.screenPoint(300, 300)]
    stage.setup(setup, 'pov')
    ctx.fillStyle = 'cyan'
    ctx.fillRect(106, 186, 28, 28)
    show()
    const points = [sample()]
    stage.clean(true)
    stage.clean(false)
    points.push(sample())
    show(false)
    const marker = sample()
    ctx.clearRect(0, 0, 400, 800)
    show()
    misses.push(sample())
    ctx.fillRect(106, 186, 28, 28)
    show()
    points.push(sample())
    stage.setup({ ...setup, device: 'mini', side: 'left' }, 'orbit')
    stage.zoom(1.3)
    canvas.style.width = '240px'
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    show()
    points.push(sample())
    const rect = canvas.getBoundingClientRect()
    const center = [rect.left + rect.width / 2, rect.top + rect.height / 2]
    misses.push(stage.screenPoint(-1, 0), stage.screenPoint(rect.left + 1, rect.top + 1))
    stage.setView('back')
    misses.push(stage.screenPoint(...center))
    stage.destroy()
    misses.push(stage.screenPoint(...center))
    return { points, misses, marker }
  })
  for (const hit of points) {
    assert.ok(hit && Math.abs(hit.x - 0.3) < 0.008 && Math.abs(hit.y - 0.25) < 0.008, JSON.stringify(hit))
  }
  assert.equal(marker, null)
  for (const miss of misses) assert.equal(miss, null)
})
