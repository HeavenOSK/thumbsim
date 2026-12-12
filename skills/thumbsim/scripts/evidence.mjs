import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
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
  const selection = samples(source.scenario ?? source, fps)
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
      '-vf',
      `select='${filter}'`,
      '-fps_mode',
      'vfr',
      '-q:v',
      '2',
      'pov-%03d.jpg',
    ],
    { cwd: dir },
  )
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
