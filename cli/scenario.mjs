import { readdir, readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { t } from './i18n.mjs'

const types = { '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp' }
const mime = (name) => types[extname(name).toLowerCase()]

export async function screenshots(folder) {
  const files = await readdir(folder, { withFileTypes: true })
  return files
    .filter((f) => f.isFile() && !f.name.startsWith('.') && mime(f.name))
    .map((f) => f.name)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

// Only resolve files selected from the immediate directory, even for model-supplied JSON.
export async function assets(folder, scenario) {
  const names = new Set(await screenshots(folder))
  const selected = new Set()
  for (const { screen, afterScreen, recording } of scenario.steps) {
    selected.add(screen)
    if (afterScreen) selected.add(afterScreen)
    for (const frame of recording?.frames ?? []) selected.add(frame.screen)
  }
  const entries = []
  for (const name of selected) {
    if (!names.has(name)) throw Error(t(`スクショが見つかりません: ${name}`, `Screenshot not found: ${name}`))
    const bytes = await readFile(join(folder, name))
    entries.push([name, `data:image/${mime(name)};base64,${bytes.toString('base64')}`])
  }
  return Object.fromEntries(entries)
}

const object = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const number = { type: 'number', minimum: 0, maximum: 1 }

export function schema(names) {
  return object({
    version: { type: 'integer', enum: [1] },
    title: { type: 'string' },
    steps: {
      type: 'array',
      items: object({
        screen: { type: 'string', enum: names },
        label: { type: 'string' },
        action: { type: 'string', enum: ['tap', 'drag'] },
        x: number,
        y: number,
        endX: number,
        endY: number,
      }),
    },
  })
}

function parseRecording(step, i) {
  const r = step.recording
  if (r === undefined) return
  const error = Error(
    t(
      `操作 ${i + 1} の録画時刻または画像を確認してください。`,
      `Check the recording timestamps and images for step ${i + 1}.`,
    ),
  )
  if (!r || step.action !== 'tap' || step.afterScreen !== undefined) throw error
  const { durationMs, contactMs, releaseMs, frames } = r
  if (
    ![durationMs, contactMs, releaseMs].every(Number.isSafeInteger) ||
    !(0 <= contactMs && contactMs < releaseMs && releaseMs <= durationMs) ||
    !Array.isArray(frames) ||
    frames[0]?.ms !== 0 ||
    frames[0].screen !== step.screen
  )
    throw error
  const checked = frames.map((item, index) => {
    if (
      !Number.isSafeInteger(item?.ms) ||
      item.ms > durationMs ||
      (index > 0 && item.ms <= frames[index - 1].ms) ||
      typeof item.screen !== 'string' ||
      !item.screen.trim()
    )
      throw error
    return { ms: item.ms, screen: item.screen }
  })
  return { durationMs, contactMs, releaseMs, frames: checked }
}

export function validate(input) {
  if (
    input?.version !== 1 ||
    typeof input.title !== 'string' ||
    !input.title.trim() ||
    !Array.isArray(input.steps) ||
    !input.steps.length ||
    input.steps.length > 100
  ) {
    throw Error(
      t(
        'version 1 のシナリオに title と 1〜100 件の steps を指定してください',
        'Provide a version 1 scenario with a title and 1–100 steps.',
      ),
    )
  }
  const steps = input.steps.map((step, i) => {
    const { screen, afterScreen, label, action, x, y, endX, endY } = step ?? {}
    const coords = action === 'drag' ? [x, y, endX, endY] : [x, y]
    if (
      typeof label !== 'string' ||
      !label.trim() ||
      typeof screen !== 'string' ||
      !screen.trim() ||
      (afterScreen !== undefined && (typeof afterScreen !== 'string' || !afterScreen.trim())) ||
      !['tap', 'drag'].includes(action) ||
      coords.some((n) => !Number.isFinite(n) || n < 0 || n > 1)
    ) {
      throw Error(
        t(
          `操作 ${i + 1} の種類・画面・ラベル・座標を確認してください`,
          `Check the action, screen, label, and coordinates for step ${i + 1}.`,
        ),
      )
    }
    const recording = parseRecording(step, i)
    return {
      screen,
      ...(afterScreen && { afterScreen }),
      ...(recording && { recording }),
      label,
      action,
      x,
      y,
      ...(action === 'drag' && { endX, endY }),
    }
  })
  return { version: 1, title: input.title, steps }
}

// Add the local measurements only after the independent, image-only review.
export function summary({ setup, steps, matrix }) {
  const names = {
    easy: t('余裕あり', 'Within reach'),
    stretch: t('境界付近', 'Near the boundary'),
    outside: t('範囲外', 'Outside reach'),
  }
  const hand = setup.side === 'left' ? t('左手', 'left hand') : t('右手', 'right hand')
  const complete = matrix.filter((row) => row.complete).length
  const rows = steps.map(({ index, label, status, margin }, i) => {
    const text = label.replace(/[\r\n|<>\[\]\\]/g, ' ')
    const outside = matrix.filter((row) => row.steps[i] === 'outside').length
    return `| ${index}. ${text} | ${names[status]} | ${margin.toFixed(1)} mm | ${outside} / ${matrix.length} |`
  })
  return (
    [
      t('## 固定した握りでの到達予測', '## Estimated reach with a fixed grip'),
      '',
      t(
        `録画条件は ${setup.device}、${hand}、指先間 ${setup.span} mm、握り高さ ${setup.grip} mm。`,
        `Recorded with the ${setup.device} phone, ${hand}, ${setup.span} mm span, and ${setup.grip} mm grip height.`,
      ),
      t(
        `全操作の座標が最大到達域に収まるのは ${matrix.length} 条件中 ${complete} 条件です。`,
        `All targets were within reach in ${complete} of ${matrix.length} test conditions.`,
      ),
      '',
      t(
        '| 操作 | 録画条件での判定 | 最小余裕 | 範囲外の条件数 |',
        '| Action | Recorded setup | Minimum margin | Conditions outside reach |',
      ),
      '| --- | --- | ---: | ---: |',
      ...rows,
      '',
      t(
        '各操作を独立に判定したモデル上の推定です。負の値は範囲外、0 以上 16 mm 未満は仮の境界帯です。',
        'The model evaluates each action independently. Negative margins are outside reach. Margins from 0 to just under 16 mm form a provisional boundary band.',
      ),
      '',
      t('## 静止画からの観察', '## Observations from sampled frames'),
      '',
    ].join('\n') + '\n'
  )
}
