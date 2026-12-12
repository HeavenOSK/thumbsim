import { execFileSync } from 'node:child_process'
import { access, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { lengthOf, timeline } from '../../../src/scenario.ts'

// Select the displayed MP4 frames, not equidistant samples of a movie
// containing idle time and a final hold. A boundary belongs to the next step.
export function samples(scenario, fps) {
  const { starts } = timeline(scenario)
  const index = (ms) => Math.ceil((ms * fps) / 1000)
  return scenario.steps.map((step, i) => {
    const start = starts[i]
    const recording = step.recording
    const end = start + lengthOf(step)
    const motion = lengthOf(step) - (step.afterScreen ? 1000 : 0)
    const touch = index(start + (recording?.contactMs ?? motion / 2))
    const last = index(end) - 1
    return {
      before: index(start),
      target: recording && (touch * 1000) / fps >= start + recording.releaseMs ? null : touch,
      end: last,
    }
  })
}

export async function evidence(input, dir, fps) {
  const source = JSON.parse(await readFile(input, 'utf8'))
  const report = JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'))
  const scenario = source.scenario ?? source
  const selection = samples(scenario, fps)
  // Sample across transitions as well as the tap instants. Skip only the
  // synthetic hold appended by the encoder after the scenario ends.
  const stride = Math.max(1, Math.round(fps / 4))
  const lastFrame = Math.ceil((timeline(scenario).duration * fps) / 1000)
  const count = Math.floor(lastFrame / stride) + 1
  const sheets = Array.from({ length: Math.ceil(count / 16) }, (_, i) => ({
    file: 'timeline-' + String(i + 1).padStart(3, '0') + '.jpg',
    firstMs: (16000 * i * stride) / fps,
    count: Math.min(16, count - i * 16),
  }))
  const indices = [...new Set(selection.flatMap((s) => Object.values(s)).filter((n) => n !== null))].sort(
    (a, b) => a - b,
  )
  const frames = new Map(indices.map((n, i) => [n, 'pov-' + String(i + 1).padStart(3, '0') + '.jpg']))
  const filter = indices.map((n) => 'eq(n,' + n + ')').join('+')
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-nostdin',
      '-n',
      '-i',
      'recording.mp4',
      '-filter_complex',
      `[0:v]split[points][flow];[points]select='${filter}'[p];` +
        `[flow]select='not(mod(n,${stride}))*lte(n,${lastFrame})',scale=270:360,tile=4x4:padding=2[t]`,
      '-map',
      '[p]',
      '-fps_mode',
      'vfr',
      '-q:v',
      '2',
      'pov-%03d.jpg',
      '-map',
      '[t]',
      '-fps_mode',
      'passthrough',
      '-q:v',
      '3',
      'timeline-%03d.jpg',
    ],
    { cwd: dir },
  )
  for (const { file } of sheets) await access(join(dir, file))
  const data = []
  for (const [i, step] of report.steps.entries()) {
    const { before, target, end } = selection[i]
    const last = step.recording?.frames.at(-1).screen ?? step.afterScreen
    const raw = source.images?.[last]
    const match = last && /^data:image\/(png|jpeg|webp);base64,(.+)$/i.exec(raw)
    let original
    if (match) {
      original = 'source-' + step.index + '.' + match[1]
      await writeFile(join(dir, original), Buffer.from(match[2], 'base64'), { flag: 'wx', mode: 0o600 })
    }
    data.push({
      step: step.index,
      label: step.label,
      status: step.status,
      marginMm: +step.margin.toFixed(1),
      outside: report.matrix.filter((row) => row.steps[i] === 'outside').length,
      blockedByStep: step.blockedByStep,
      before: frames.get(before),
      target: frames.get(target),
      targetMs: target === null ? undefined : (target * 1000) / fps,
      end: frames.get(end),
      original,
    })
  }
  await writeFile(
    join(dir, 'evidence.json'),
    JSON.stringify(
      {
        setup: report.setup,
        timeline: { columns: 4, intervalMs: (1000 * stride) / fps, sheets },
        conditions: report.matrix.length,
        complete: report.matrix.filter((row) => row.complete).length,
        steps: data,
      },
      null,
      2,
    ) + '\n',
    { flag: 'wx', mode: 0o600 },
  )
}
