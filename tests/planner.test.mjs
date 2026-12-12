import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// The local HTML has no external resources. Only the two in-process routes
// below service calls. No CLI command or third-party service is invoked.
test('review, switch, append and restore generated scenarios', { timeout: 40000 }, async (t) => {
  const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] }).catch((e) => {
    if (!e.message.includes("Executable doesn't exist")) throw e
    return chromium.launch({ channel: 'chrome' })
  })
  t.after(() => b.close())
  const p = await b.newPage({ locale: 'ja-JP', viewport: { width: 1200, height: 800 } })
  p.setDefaultTimeout(8000)
  const languages = new Set()
  const requests = [],
    errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    if (path === '/') return route.fulfill({ path: resolve(import.meta.dirname, '../dist/Thumbsim.html') })
    languages.add(path + '/' + req.headers()['accept-language'])
    if (path === '/api/codex/status') return route.fulfill({ json: { available: true, model: 'test' } })
    if (path !== '/api/codex/plan') return route.abort()
    const { task, images } = req.postDataJSON()
    requests.push({ task, names: Object.keys(images), header: req.headers()['x-thumbsim'] })
    if (task === 'エラー') return route.fulfill({ status: 502, json: { error: '操作不明' } })
    if (task === 'Try again') return route.fulfill({ status: 502, json: {} })
    const [screen] = Object.keys(images)
    return route.fulfill({
      json: {
        version: 1,
        title: '生成シナリオ',
        steps: [{ action: 'tap', screen, label: '追加分', x: 0.8, y: 0.5 }],
      },
    })
  })
  await p.goto('http://127.0.0.1:4141')
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  const generate = async (text) => {
    await p.locator('#task').fill(text)
    await click('シナリオを生成')
  }
  const saved = async () => {
    await p.locator('[title="書き出し"]').click()
    const d = p.waitForEvent('download')
    await p.locator('.option').first().click()
    return JSON.parse(await readFile(await (await d).path(), 'utf8'))
  }
  const demo = await saved()
  await click('Codex で追加')
  await click('選択を解除')
  await click('player.png')
  await generate('エラー')
  await p.getByText('操作不明').waitFor()
  assert.equal(await p.locator('.step').count(), 5)
  await generate('曲を再生する')
  await p.getByLabel('操作名', { exact: true }).fill('編集した操作')
  await click('シナリオを追加')
  await p.locator('.scenario-switch').waitFor()
  assert.equal(await p.locator('.step-name').first().innerText(), '編集した操作')
  assert.deepEqual(requests[1], { task: '曲を再生する', names: ['player.png'], header: '1' })
  const chooser = p.getByLabel('シナリオを切り替え')
  await chooser.selectOption({ label: '音楽プレーヤー' })
  await p.locator('.step').nth(4).waitFor()
  await click('Codex で追加')
  const file = {
    name: 'player.png',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(demo.images['next.png'].split(',')[1], 'base64'),
  }
  await p.locator('.screens input[type=file]').setInputFiles(file)
  await p.locator('.shot[title="2-player.png"]').waitFor()
  await click('今の末尾に追加')
  await generate('次の曲')
  await click('末尾に追加')
  await p.locator('.step').nth(5).waitFor()
  assert.deepEqual(requests[2].names, ['2-player.png'])
  assert.equal(await p.locator('.step.current .step-name').innerText(), '追加分')
  const combined = await saved()
  assert.deepEqual(combined.scenario.steps.slice(0, 5), demo.scenario.steps)
  assert.equal(combined.images['player.png'], demo.images['player.png'])
  assert.equal(combined.otherScenarios[0].steps[0].label, '編集した操作')
  await p.reload()
  await p.locator('[title="読み込む"]').click()
  await p.locator('input[type=file]').setInputFiles({
    name: 'project.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(combined)),
  })
  await chooser.selectOption({ label: '生成シナリオ' })
  await p.locator('.step-name', { hasText: '編集した操作' }).waitFor()
  await p.setViewportSize({ width: 360, height: 800 })
  await click('Codex で追加')
  assert.ok(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await click('キャンセル')
  assert.deepEqual([...languages], ['/api/codex/status/ja', '/api/codex/plan/ja'])
  languages.clear()
  await p.goto('http://127.0.0.1:4141/?lang=en')
  await p.locator('.codex-add').click()
  // Japanese filenames retain their original order in the English workbench.
  await p
    .locator('.screens input[type=file]')
    .setInputFiles(['一.png', '亜10.png', '亜2.png'].map((name) => ({ ...file, name })))
  await p.locator('.shot[title="亜2.png"]').waitFor()
  await p.getByLabel('What would you like to try?').fill('Try again')
  await click('Generate scenario')
  await p.getByRole('alert').filter({ hasText: 'Could not generate a scenario.' }).waitFor()
  assert.deepEqual(requests.at(-1).names, ['亜2.png', '亜10.png', '一.png'])
  assert.deepEqual([...languages], ['/api/codex/status/en', '/api/codex/plan/en'])
  assert.ok(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await click('Cancel')
  assert.deepEqual(errors, [])
})
