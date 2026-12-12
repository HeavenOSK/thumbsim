import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

test(
  'a click on the phone records a timed replay, misses and unreachable taps never dispatch',
  { timeout: 45000 },
  async (t) => {
    const app = await preview({
      configFile: false,
      envDir: false,
      logLevel: 'error',
      preview: { host: '127.0.0.1', port: 0, open: false, cors: false },
    })
    t.after(() => app.close())
    const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] }).catch((e) => {
      if (!e.message.includes("Executable doesn't exist")) throw e
      return chromium.launch({ channel: 'chrome' })
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ locale: 'ja-JP', viewport: { width: 1180, height: 820 } })
    page.setDefaultTimeout(12000)
    const [before, after] = await page.evaluate(() =>
      ['#a7f', '#cee'].map((color) => {
        const c = document.createElement('canvas')
        c.width = 403
        c.height = 874
        const g = c.getContext('2d')
        g.fillStyle = color
        g.fillRect(0, 0, 403, 874)
        return c.toDataURL()
      }),
    )
    const taps = []
    const languages = new Set()
    let frameId = 0
    await page.route('**/api/simulator/*', async (route) => {
      const req = route.request(),
        path = req.url().split('/').pop()
      const values = req.postDataJSON()
      languages.add(req.headers()['accept-language'])
      if (path === 'frame') {
        await route.fulfill({
          body: Buffer.from((taps.length ? after : before).split(',')[1], 'base64'),
          contentType: 'image/png',
          headers: { 'X-Frame-Id': String(++frameId) },
        })
        return
      }
      if (path === 'tap') taps.push({ ms: 1000, ackMs: 1390, ...values.point, label: values.label })
      const data = {
        devices: { devices: [{ udid: 'dev', name: 'Demo phone' }] },
        connect: { session: 'local' },
        start: { start: 0 },
        tap: taps[0],
        disconnect: {},
        finish: {
          taps,
          endMs: 2200,
          frames: [
            { url: before, ms: 0 },
            { url: after, ms: 1400 },
          ],
        },
      }
      await route.fulfill({ json: data[path] })
    })
    await page.goto('http://127.0.0.1:' + app.httpServer.address().port)
    const button = (name) => page.getByRole('button', { name, exact: true })
    await button('左手').click()
    await button('XS').click()
    await page.locator('.live-open').click()
    await button('Demo phone').click()
    await button('接続して収録').click()
    const ready = page.getByText('画面上の操作位置をタップ')
    await ready.waitFor()
    const c = page.locator('.live-feed canvas')
    await c.click({ position: { x: 50, y: 200 } })
    await c.click({ position: { x: 510, y: 164 } })
    await page.getByText(/この握りでは届きません/).waitFor()
    await ready.waitFor()
    assert.equal(taps.length, 0)
    await page.locator('.live-controls input').fill('中央の再生ボタン')
    await c.click({ position: { x: 418, y: 558 } })
    await page.locator('.live-log .row').waitFor()
    assert.equal(taps.length, 1)
    assert.ok(Math.abs(taps[0].x - 0.5) < 0.08 && Math.abs(taps[0].y - 0.8) < 0.08)
    await button('終了して再生へ').click()
    await page.locator('.live-shell').waitFor({ state: 'hidden' })
    await page.locator('.step').filter({ hasText: '中央の再生ボタン' }).waitFor()
    await page.locator('[title="書き出し"]').click()
    const dl = page.waitForEvent('download')
    await page.locator('.option').filter({ hasText: 'プロジェクト' }).click()
    const stream = await (await dl).createReadStream()
    let text = ''
    stream.setEncoding('utf8')
    for await (const chunk of stream) text += chunk
    const saved = JSON.parse(text)
    assert.equal(saved.scenario.steps[0].recording.releaseMs, 1090)
    assert.deepEqual(Object.values(saved.images), [before, after])
    assert.deepEqual([...languages], ['ja'])
    languages.clear()

    await page.goto('http://127.0.0.1:' + app.httpServer.address().port + '/?lang=en')
    await page.setViewportSize({ width: 360, height: 800 })
    await page.locator('.live-open').click()
    const live = page.getByRole('dialog', { name: 'Live iOS' })
    await live.getByRole('button', { name: 'Demo phone' }).click()
    assert.equal(await live.getByLabel('Scenario name').inputValue(), 'Actions on Demo phone')
    assert.ok(await live.locator('.live-modal').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await button('Connect and record').click()
    await live.getByText('Tap a target on the screen').waitFor()
    await live.getByPlaceholder('Tap 1').waitFor()
    await button('Discard recording').click()
    assert.deepEqual([...languages], ['en'])
  },
)
