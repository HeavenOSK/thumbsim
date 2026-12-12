import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { preview } from 'vite'

// Two one-pixel PNGs, so an upload order reversal is observable.
const black = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='
const white = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg=='
const images = { '選択 2.png': 'data:image/png;base64,' + black, '1.png': 'data:image/png;base64,' + white }
const input = { task: 'アルバムを選択して送る', images }

const stub = String.raw`#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args.includes('--version')) {
  console.log('codex-cli 0.177.3')
  process.exit(0)
}
const prompt = fs.readFileSync(0,'utf8')
const schema = JSON.parse(fs.readFileSync(args[args.indexOf('--output-schema')+1],'utf8'))
const names = schema.properties.steps.items.properties.screen.enum
const files = args.filter((_,i)=>args[i-1]==='-i')
const data = files.map(file=>fs.readFileSync(file).toString('base64'))
fs.appendFileSync(__dirname+'/calls',JSON.stringify({names,data,prompt,files})+'\n')
if (prompt.includes('cancel-test')) {
  fs.writeFileSync(__dirname+'/started',files[0])
  setTimeout(()=>process.exit(2),15000)
  return
}
if (prompt.includes('fail-test')) {
  console.error('stub-private-diagnostic')
  process.exit(1)
}
const steps = [
  { screen:names[0], label:'選択', action:'tap', x:.2, y:.8, endX:.2, endY:.8 },
  { screen:names[1], label:'送る', action:'drag', x:.7, y:.4, endX:.1, endY:.4 }
]
if (prompt.includes('out-of-bounds')) steps[0].x = 1.1
if (prompt.includes('unlisted-image')) steps[0].screen = 'unknown.png'
fs.writeFileSync(args[args.indexOf('-o')+1],JSON.stringify({version:1,title:'送信',steps}))
`

test(
  'the local Codex bridge accepts only valid same-origin plans and restores selected image names',
  { timeout: 20000 },
  async (t) => {
    const bin = await mkdtemp(join(tmpdir(), 'thumbsim-bridge-'))
    t.after(() => rm(bin, { recursive: true, force: true }))
    await symlink(process.execPath, join(bin, 'node'))
    await writeFile(join(bin, 'codex'), stub, { mode: 0o700 })
    await writeFile(join(bin, 'calls'), '')
    // This test has a private process. Never fall through to a real Codex CLI.
    const oldEnv = process.env
    process.env = { ...oldEnv, PATH: bin, THUMBSIM_MODEL: 'mock' }
    t.after(() => {
      process.env = oldEnv
    })
    const server = await preview({
      root: dirname(import.meta.dirname),
      envDir: false,
      logLevel: 'error',
      preview: { host: '127.0.0.1', port: 0, open: false },
    })
    t.after(() => server.close())
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    const status = await fetch(origin + '/api/codex/status')
    assert.equal(status.status, 200)
    const info = await status.json()
    assert.equal(info.available, true)
    assert.equal(info.model, 'mock')

    // Node fetch overrides the Host header. Use http.request to test it at the wire.
    const post = (body, extra = {}) =>
      new Promise((resolve, reject) => {
        const headers = { Origin: origin, 'X-Thumbsim': '1', 'Content-Type': 'application/json', ...extra }
        for (const key in headers) if (headers[key] == null) delete headers[key]
        const req = request(origin + '/api/codex/plan', { method: 'POST', headers, agent: false }, (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            text += chunk
          })
          res.on('end', () => resolve({ status: res.statusCode, text }))
          res.on('error', reject)
        })
        req.on('error', reject)
        req.end(JSON.stringify(body))
      })
    for (const headers of [
      { Origin: 'https://other.invalid' },
      { Origin: null },
      { Host: 'other.invalid' },
    ]) {
      assert.equal((await post(input, headers)).status, 403)
    }
    for (const headers of [{ 'X-Thumbsim': null }, { 'Content-Type': 'text/plain' }]) {
      const { status } = await post(input, headers)
      assert.ok(status >= 400 && status < 500)
    }
    for (const change of [
      { task: ' ' },
      { task: 'a'.repeat(2001) },
      { images: {} },
      { images: { '../file.png': images['1.png'] } },
      { images: { 'file.png': 'data:image/png;base64,YWJj' } },
      { images: { 'file.png': 'file:///invalid.png' } },
      { images: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [i + '.png', images['1.png']])) },
    ])
      assert.equal((await post({ ...input, ...change })).status, 400)

    const calls = () => readFile(join(bin, 'calls'), 'utf8')
    assert.equal(await calls(), '')
    const en = { 'Accept-Language': 'en' }
    const ja = { 'Accept-Language': 'ja' }
    assert.match((await post({ task: '' }, en)).text, /Describe the task/)
    assert.match((await post({ task: '' }, ja)).text, /操作の目的/)
    const invalidPlans = ['fail-test', 'out-of-bounds', 'unlisted-image']
    for (const task of invalidPlans) {
      const failed = await post({ ...input, task }, ja)
      assert.equal(failed.status, 502)
      assert.match(JSON.parse(failed.text).error, /[ぁ-ん]/)
      assert.doesNotMatch(failed.text, /stub-private-diagnostic/)
    }

    const pair = await Promise.all([post(input, en), post(input, en)])
    assert.deepEqual(pair.map((r) => r.status).sort(), [200, 409])
    const plan = JSON.parse(pair.find((r) => r.status === 200).text)
    assert.deepEqual(plan.steps, [
      { screen: '選択 2.png', label: '選択', action: 'tap', x: 0.2, y: 0.8 },
      { screen: '1.png', label: '送る', action: 'drag', x: 0.7, y: 0.4, endX: 0.1, endY: 0.4 },
    ])
    const runs = (await calls())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    assert.equal(runs.length, invalidPlans.length + 1)
    const { prompt, names, data } = runs.at(-1)
    assert.ok(prompt.includes(input.task))
    assert.match(prompt, /English/)
    assert.match(runs[0].prompt, /日本語/)
    assert.ok(!prompt.includes('選択 2.png'))
    assert.deepEqual(names, ['01.png', '02.png'])
    assert.deepEqual(data, [black, white])
    for (const file of runs.flatMap((run) => run.files)) {
      await assert.rejects(readFile(file), { code: 'ENOENT' })
    }

    const controller = new AbortController()
    const pending = fetch(origin + '/api/codex/plan', {
      method: 'POST',
      signal: controller.signal,
      headers: { origin, 'content-type': 'application/json', 'x-thumbsim': '1', ...en },
      body: JSON.stringify({ ...input, task: 'cancel-test' }),
    })
    const waitFor = async (condition) => {
      for (let i = 0; i < 100; i++) {
        const result = await condition()
        if (result) return result
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
      assert.fail('cancellation did not finish')
    }
    const file = await waitFor(() => readFile(join(bin, 'started'), 'utf8').catch(() => false))
    const blocked = await post(input, ja)
    assert.equal(blocked.status, 409)
    assert.match(blocked.text, /生成中/)
    controller.abort()
    await assert.rejects(pending, { name: 'AbortError' })
    await waitFor(() =>
      readFile(file).then(
        () => false,
        (e) => e.code === 'ENOENT',
      ),
    )
    assert.equal((await post(input)).status, 200)
  },
)
