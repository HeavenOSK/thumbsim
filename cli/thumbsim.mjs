#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { resolve, dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { assets, summary, validate } from './scenario.mjs'
import { plan, review } from './astra.mjs'

const help = `Thumbsim
  thumbsim simulator <UDID> --out trace
  thumbsim simulator <UDID> --out trace --viewport 左,上,幅,高さ --tap 0.5,0.8 --label "開始" --wait 1200
  thumbsim plan ./screens --task "写真を投稿" --out scenario.json
  thumbsim render project.json --out run
  thumbsim render scenario.json --screens ./screens --out run
  thumbsim render --demo --out run
  thumbsim review run/recording.mp4 --out review.md
  thumbsim evaluate ./screens --task "写真を投稿" --out run

render と evaluate の録画オプション
  --fps 20    1〜60
  --device mini|standard|max    --side left|right
  --span 190  --grip 75         --view pov|orbit|back
  --demo では --fps のみ指定可

render はローカルで完結。先に npm run build が必要です。
plan と evaluate は対象フォルダの全対応画像とタスクを、
review と evaluate は動画から抽出した静止画を Codex に送信します。
モデルは THUMBSIM_MODEL で指定できます（既定 gpt-6.3-astra）。`

async function save(path, value) {
  const body = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, body + '\n', { flag: 'wx', mode: 0o600 })
  console.log(path)
}

function numeric(value, name, min, max) {
  const n = Number(value)
  if (!Number.isInteger(n) || n < min || n > max)
    throw Error(`--${name} は ${min}〜${max} の整数を指定してください`)
  return n
}

async function main([command, ...args]) {
  if (!command || command === '--help' || command === '-h' || args.includes('--help'))
    return console.log(help)
  if (command === 'simulator') {
    const { simulator } = await import('./simulator.mjs')
    return simulator(args)
  }
  const capture = ['fps', 'view', 'device', 'side', 'grip', 'span']
  const modes = new Map([
    ['plan', ['task']],
    ['review', []],
    ['evaluate', ['task', ...capture]],
    ['render', ['screens', 'demo', ...capture]],
  ])
  if (!modes.has(command)) throw Error(help)
  const options = Object.fromEntries(
    ['out', ...modes.get(command)].map((k) => [k, { type: k === 'demo' ? 'boolean' : 'string' }]),
  )
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true })
  if (positionals.length !== (values.demo ? 0 : 1)) throw Error(help)
  const source = resolve(positionals[0] ?? '.')
  const out = resolve(values.out ?? ({ plan: 'scenario.json', review: 'review.md' }[command] || 'run'))
  const generate = command === 'evaluate' || command === 'plan'
  if (generate && !values.task?.trim()) throw Error('--task に操作の目的を指定してください')
  if (command === 'plan' || command === 'review') {
    if (existsSync(out)) throw Error(`出力先が既に存在します: ${out}`)
    return save(out, generate ? await plan(source, values.task) : await review(source))
  }

  const { fps = '20', demo, task, screens, out: _, ...setup } = values
  if (demo && (screens || Object.keys(setup).length)) throw Error('--demo は --out と --fps のみ指定できます')
  const rate = numeric(fps, 'fps', 1, 60)
  if (setup.grip != null) setup.grip = numeric(setup.grip, 'grip', 50, 105)
  if (setup.span != null) setup.span = numeric(setup.span, 'span', 161, 220)
  for (const [k, allowed] of Object.entries({
    view: ['pov', 'orbit', 'back'],
    device: ['mini', 'standard', 'max'],
    side: ['left', 'right'],
  })) {
    if (setup[k] != null && !allowed.includes(setup[k]))
      throw Error(`--${k} は ${allowed.join(' / ')} から選択してください`)
  }

  const root = resolve(import.meta.dirname, '..')
  if (!existsSync(join(root, 'dist', 'index.html'))) throw Error('先に npm run build を実行してください')
  const files = ['recording.mp4', 'report.json', ...(generate ? ['scenario.json', 'review.md'] : [])]
  if (files.some((name) => existsSync(join(out, name))))
    throw Error('既存の出力を保護するため別の --out を指定してください')
  const { render } = await import('./render.mjs')
  const input = generate || demo ? null : JSON.parse(await readFile(source, 'utf8'))
  const project = input?.scenario ? input : null
  const scenario = generate ? await plan(source, task) : demo ? null : validate(project?.scenario ?? input)
  if (project && !screens && (!project.images || typeof project.images !== 'object'))
    throw Error('画像を含むプロジェクトを選択してください。')
  const images = demo
    ? {}
    : project && !screens
      ? project.images
      : await assets(generate ? source : resolve(screens ?? dirname(source)), scenario)
  if (project) {
    for (const k of ['side', 'device', 'span', 'grip', 'view']) {
      if (project.options?.[k] !== undefined && setup[k] === undefined) setup[k] = project.options[k]
    }
    if (existsSync(join(out, 'replay.html')))
      throw Error('再生用HTMLが既にあります。別の --out を指定してください。')
  }
  await mkdir(out, { recursive: true })
  if (generate) await save(join(out, 'scenario.json'), scenario)
  const file = join(out, 'recording.mp4')
  const report = await render({ root, scenario, images, setup, file, fps: rate })
  console.log(file)
  await save(join(out, 'report.json'), report)
  if (project) {
    const { embedProject } = await import('./simulator.mjs')
    const html = await readFile(join(root, 'dist', 'Thumbsim.html'), 'utf8')
    await save(
      join(out, 'replay.html'),
      embedProject(html, { scenario, images, options: { ...report.setup, view: setup.view ?? 'pov' } }),
    )
  }
  if (generate) await save(join(out, 'review.md'), summary(report) + (await review(file)))
}

main(process.argv.slice(2)).catch((error) => {
  console.error('thumbsim:', error.message)
  process.exitCode = 1
})
