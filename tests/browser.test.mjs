import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const offline = pathToFileURL(resolve(import.meta.dirname, '../dist/Thumbsim.html')).href
const getBrowser = () =>
  chromium.launch({ args: ['--enable-unsafe-swiftshader'] }).catch((e) => {
    if (!e.message.includes("Executable doesn't exist")) throw e
    return chromium.launch({ channel: 'chrome' })
  })
test('offline editor, playback, matrix, saved project and WebGL video', { timeout: 60000 }, async (t) => {
  const b = await getBrowser()
  t.after(() => b.close())
  const p = await b.newPage({ locale: 'ja-JP', viewport: { width: 1180, height: 768 } })
  p.setDefaultTimeout(9000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('network ' + r.url())
  })
  await p.goto(offline)
  const click = (sel) => p.locator(sel).click()
  const button = (name) => p.getByRole('button', { name, exact: true })
  await p.locator('aside').waitFor()
  assert.equal(await p.locator('.step').count(), 5)
  await button('本人視点').click()
  await p.locator('.visibility').waitFor()
  assert.match(await p.locator('.visibility').textContent(), /約 [1-9]\d?%/)
  await button('左手').click()
  await button('XS').click()
  await p.locator('.device select').selectOption('max')
  await click('.layer')
  await click('.compare')
  assert.equal(await p.locator('.matrix button').count(), 30)
  await p.locator('.matrix button').nth(7).click()
  assert.equal(await p.locator('.device select').inputValue(), 'mini')
  await p.locator('.step').nth(2).click()
  await click('.play')
  await p.waitForFunction(() => parseFloat(document.querySelector('.track input').value) > 3400)
  await click('.play')
  const download = async (label) => {
    await click('[title="書き出し"]')
    const downloading = p.waitForEvent('download')
    await p
      .locator('.option')
      .filter({ hasText: new RegExp('^' + label) })
      .click()
    return JSON.parse(await readFile(await (await downloading).path(), 'utf8'))
  }
  const project = await download('プロジェクト')
  const open = async (files) => {
    await click('[title="読み込む"]')
    await p.locator('input[type=file]').setInputFiles(files)
  }
  const picture = {
    name: 'local.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(project.images['player.png'].split(',')[1], 'base64'),
  }
  await open([picture])
  await button('ドラッグ').click()
  const box = await p.locator('.edit-phone img').boundingBox()
  await p.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.68)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.6, { steps: 5 })
  await p.mouse.up()
  await button('適用する').click()
  await p.locator('dialog').waitFor({ state: 'detached' })
  const custom = await download('シナリオ')
  const step = custom.steps[0]
  assert.equal(step.action, 'drag')
  assert.ok(Math.abs(step.endX - 0.15) < 0.012 && Math.abs(step.x - 0.7) < 0.012)
  const report = await download('計測レポート')
  assert.equal(report.matrix.length, 30)
  assert.equal(report.steps.length, 1)
  await click('header .primary')
  await button('中止').click()
  await p.locator('.recorder').waitFor({ state: 'hidden' })
  const movie = p.waitForEvent('download', { timeout: 15000 })
  await click('header .primary')
  const capture = await movie
  assert.match(capture.suggestedFilename(), /\.(webm|mp4)$/)
  assert.ok((await readFile(await capture.path())).length > 3000)
  const json = (obj) => ({
    name: 'project.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(obj)),
  })
  await open([picture, json(custom)])
  await p.locator('dialog').waitFor({ state: 'detached' })
  await open([json(project)])
  await p.locator('.step').nth(4).waitFor()
  await click('[title="シナリオを編集"]')
  await p.getByLabel('操作後の画像').selectOption('playing.png')
  await button('適用する').click()
  const observed = await download('プロジェクト')
  assert.equal(observed.scenario.steps[0].afterScreen, 'playing.png')
  await open([json(observed)])
  await p.locator('dialog').waitFor({ state: 'detached' })
  assert.equal((await download('計測レポート')).steps[0].afterScreen, 'playing.png')
  await p.setViewportSize({ width: 375, height: 800 })
  await button('背面').click()
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
})

test('POV video frames show a changed screen only when the gesture is reachable', async (t) => {
  const browser = await getBrowser()
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 450, height: 600 } })
  await p.goto(offline + '?capture=1')
  await p.waitForFunction(() => !!window.thumbsim)
  const result = await p.evaluate(async () => {
    const api = window.thumbsim
    const display = document.querySelector('canvas')
    const buffer = document.createElement('canvas')
    const ctx = buffer.getContext('2d')
    function image(color) {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, buffer.width, buffer.height)
      return buffer.toDataURL()
    }
    const images = { 'before.png': image('red'), 'after.png': image('blue') }
    const tap = {
      screen: 'before.png',
      afterScreen: 'after.png',
      label: '開始',
      action: 'tap',
      x: 0.5,
      y: 0.8,
    }
    const steps = [tap, { ...tap, x: 0, y: 0 }]
    await api.load({ version: 1, title: '表示', steps }, images)
    // Sample above the thumb to check the texture on the actual WebGL phone.
    const pixel = (ms) => {
      api.seek(ms)
      ctx.drawImage(display, 0, 0, buffer.width, buffer.height)
      const [r, , b] = ctx.getImageData(buffer.width / 2, buffer.height / 3, 1, 1).data
      return r - b
    }
    return [pixel(0), pixel(2000), pixel(api.duration()), pixel(0)]
  })
  assert.ok(result[0] > 150 && result[1] < -150 && result[2] > 150 && result[3] > 150, String(result))
})

test(
  'switching languages keeps the current work, localizes demo controls, and saves the preference',
  { timeout: 60000 },
  async (t) => {
    const b = await getBrowser()
    t.after(() => b.close())
    const p = await b.newPage({ locale: 'en-GB', viewport: { width: 1180, height: 800 } })
    p.setDefaultTimeout(10000)
    const errors = []
    p.on('pageerror', (error) => errors.push(error.message))
    const picker = p.locator('.language-picker select')
    const button = (name) => p.getByRole('button', { name, exact: true })
    const lang = () => p.locator('html').getAttribute('lang')
    const title = () => p.locator('.project span').textContent()
    const ready = () => p.locator('.step.current').waitFor()
    await p.goto(offline)
    await ready()
    assert.equal(await lang(), 'en')
    assert.equal(await title(), 'Music player')
    assert.equal(await p.getByLabel('Language', { exact: true }).inputValue(), 'en')
    assert.deepEqual(await picker.locator('option').allTextContents(), ['日本語', 'English'])
    await button('First person').click()
    await button('Left hand').click()
    await p.locator('.step').nth(2).click()
    const time = await p.getByLabel('Playback position').inputValue()
    assert.equal(await p.locator('.step.current .step-name').innerText(), 'Seek backward')
    await picker.selectOption('ja')
    assert.equal(await lang(), 'ja')
    assert.match(await p.title(), /片手操作/)
    assert.equal(await title(), '音楽プレーヤー')
    assert.equal(await p.getByLabel('再生位置').inputValue(), time)
    assert.equal(await p.locator('.step.current .step-name').innerText(), '再生位置を戻す')
    assert.equal(await button('本人視点').getAttribute('aria-pressed'), 'true')
    assert.equal(await button('左手').getAttribute('aria-pressed'), 'true')
    await p.reload()
    await ready()
    assert.equal(await picker.inputValue(), 'ja')
    await p.locator('.edit').click()
    await p.getByLabel('シナリオ名').fill('私のプロジェクト')
    await p.getByLabel('操作名', { exact: true }).fill('Tap here · 次へ')
    await button('適用する').click()
    await p.locator('dialog').waitFor({ state: 'detached' })
    await picker.selectOption('en')
    assert.equal(await title(), '私のプロジェクト')
    assert.equal(await p.locator('.step.current .step-name').innerText(), 'Tap here · 次へ')
    await button('Export').click()
    const download = p.waitForEvent('download')
    await p.locator('.option').last().click()
    const data = JSON.parse(await readFile(await (await download).path(), 'utf8'))
    assert.equal(data.title, '私のプロジェクト')
    assert.equal(data.steps[0].label, 'Tap here · 次へ')
    assert.match(data.notes, /Fixed-grip/)
    for (const width of [320, 390, 801]) {
      await p.setViewportSize({ width, height: 800 })
      await button('Compare 30 setups').click()
      assert.equal(await p.locator('.matrix button').count(), 30)
      assert.ok(
        await p.evaluate(() =>
          ['html', 'header', '.scene-tools', 'dialog'].every((selector) => {
            const el = document.querySelector(selector)
            return el.scrollWidth <= el.clientWidth + 1
          }),
        ),
      )
      await button('Close').click()
    }
    await p.goto(offline + '?lang=ja')
    await ready()
    assert.equal(await lang(), 'ja')
    await p.goto(offline + '?lang=de')
    await ready()
    assert.equal(await lang(), 'en')
    await p.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Storage disabled', 'SecurityError')
        },
      })
    })
    await p.goto(offline)
    await ready()
    assert.equal(await lang(), 'en')
    await picker.selectOption('ja')
    assert.equal(await lang(), 'ja')
    assert.equal(await title(), '音楽プレーヤー')
    assert.deepEqual(errors, [])
  },
)
