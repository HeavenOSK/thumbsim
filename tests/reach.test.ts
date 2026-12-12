import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assess, assessPath, boundary, devices, easyInset, spans, type Setup } from '../src/reach.ts'

const setup: Setup = { device: 'standard', span: 190, grip: 75, side: 'right' }
const models = Object.keys(devices) as Setup['device'][]
function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`)
}

test('case and screen dimensions are in millimetres, not display pixels', () => {
  close(devices.standard.screenW, (1179 * 25.4) / 460)
  close(devices.mini.screenH, (2340 * 25.4) / 476)
  close(devices.max.width, 77.6)
  const d = devices.standard
  const y = (d.height - setup.grip - (d.height - d.screenH) / 2) / d.screenH
  const reach = d.width - (d.width - d.screenW) / 2 - boundary(setup, y) * d.screenW
  close(reach, 190 - 56 * 0.743 - 64.655 - 0.013 * 15.996 ** 2)
})

test('moving the index finger 10 mm translates the envelope up 10 mm', () => {
  const dy = 10 / devices.standard.screenH
  close(boundary(setup, 0.5), boundary({ ...setup, grip: 85 }, 0.5 - dy))
})

test('larger devices and smaller finger spans reduce reach at the same target', () => {
  const target = { x: 0.14, y: 0.32 }
  const results = models.map((device) => assess({ ...setup, device }, target))
  assert.deepEqual(
    results.map((r) => r.status),
    ['stretch', 'stretch', 'outside'],
  )
  assert.ok(results[0].margin > results[1].margin)
  assert.ok(results[1].margin > 0 && results[2].margin < 0)
  assert.equal(assess({ ...setup, span: 170 }, target).status, 'outside')
  assert.equal(assess({ ...setup, span: 210 }, { x: 0.6, y: 0.6 }).status, 'easy')
})

test('boundaries, projections, and signed distance agree throughout all 30 conditions', () => {
  for (const device of models)
    for (const span of spans)
      for (const grip of [50, 75, 105]) {
        const right = { ...setup, device, span, grip }
        const left: Setup = { ...right, side: 'left' }
        const { screenW, screenH } = devices[device]
        for (let i = 0; i <= 20; i++) {
          const y = i / 20
          const outer = boundary(right, y)
          const inner = boundary(right, y, true)
          assert.ok(inner > outer)
          close(boundary(left, y), 1 - outer)
          close(boundary(left, y, true), 1 - inner)
          if (outer >= 0 && outer <= 1) close(assess(right, { x: outer, y }).margin, 0)
          if (inner >= 0 && inner <= 1) close(assess(right, { x: inner, y }).margin, easyInset)

          for (const x of [0, 0.3, 0.75, 1]) {
            const hit = assess(right, { x, y })
            const other = assess(left, { x: 1 - x, y })
            assert.equal(hit.status, x < outer ? 'outside' : x < inner ? 'stretch' : 'easy')
            close(other.margin, hit.margin)
            close(other.actual.x, 1 - hit.actual.x)
            close(other.actual.y, hit.actual.y)
            if (hit.status !== 'outside') {
              assert.deepEqual(hit.actual, { x, y })
              continue
            }
            const p = hit.actual
            assert.ok(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)
            close(boundary(right, p.y), p.x)
            close(Math.hypot((p.x - x) * screenW, (p.y - y) * screenH), -hit.margin)
          }
        }
      }
})

test('out-of-reach tap projection is closer than a horizontal clamp', () => {
  const target = { x: 0.14, y: 0.32 }
  const config: Setup = { ...setup, device: 'max' }
  const result = assess(config, target)
  const horizontalDistance = (boundary(config, target.y) - target.x) * devices.max.screenW
  assert.ok(result.actual.y > target.y)
  assert.ok(result.margin < 0 && -result.margin < horizontalDistance)
})

test('drag checks each waypoint and retains the least reachable one', () => {
  const start = { x: 0.7, y: 0.7 }
  const middle = { x: 0, y: 0.1 }
  const end = { x: 0.4, y: 0.6 }
  assert.equal(assessPath(setup, [start, end]).status, 'easy')
  const result = assessPath(setup, [start, middle, end])
  assert.equal(result.status, 'outside')
  assert.deepEqual(result.target, middle)
  assert.deepEqual(result.actual, assess(setup, middle).actual)
  assert.throws(() => assessPath(setup, []), RangeError)
})
