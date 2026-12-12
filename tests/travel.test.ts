import assert from 'node:assert/strict'
import test from 'node:test'
import { devices } from '../src/reach.ts'
import { initial, report, type Scenario, type Step } from '../src/scenario.ts'

const tap = (x: number, y: number): Step => ({ action: 'tap', x, y, label: 'Play', screen: 'player.png' })
const drag = (x: number, y: number, endX: number, endY: number): Step => ({
  ...tap(x, y),
  action: 'drag',
  endX,
  endY,
  label: 'Seek',
})
const sequence = (...steps: Step[]): Scenario => ({ version: 1, title: 'Playlist', steps })

test('a tap has no assumed approach or return, a first drag includes its path', () => {
  const single = report(sequence(tap(0.25, 0.5)), initial).travel
  assert.equal(single.plannedMm, 0)
  assert.equal(single.longestHop, null)
  assert.deepEqual(single.reachablePrefix, { stepCount: 1, plannedMm: 0 })
  const stroke = report(sequence(drag(0.25, 0.5, 0.75, 0.5)), initial).travel
  assert.equal(stroke.plannedMm, devices.standard.screenW / 2)
  assert.equal(stroke.dragMm, stroke.plannedMm)
  assert.equal(stroke.betweenMm, 0)
  assert.equal(stroke.longestHop, null)
})

test('distances follow the screen axes, jump from the previous end, and include repeated targets', () => {
  const plan = sequence(tap(0.25, 0.5), drag(0.5, 0.5, 0.75, 0.625), tap(0.75, 0.75), tap(0.75, 0.75))
  for (const device of ['mini', 'standard', 'max'] as const) {
    const { screenW, screenH } = devices[device]
    const travel = report(plan, { ...initial, device }).travel
    const horizontal = screenW / 4
    const vertical = screenH / 8
    const diagonal = Math.hypot(horizontal, vertical)
    assert.deepEqual(travel.steps, [
      { index: 1, betweenMm: 0, dragMm: 0, plannedMm: 0 },
      { index: 2, betweenMm: horizontal, dragMm: diagonal, plannedMm: horizontal + diagonal },
      { index: 3, betweenMm: vertical, dragMm: 0, plannedMm: vertical },
      { index: 4, betweenMm: 0, dragMm: 0, plannedMm: 0 },
    ])
    assert.equal(travel.dragMm, diagonal)
    assert.equal(travel.betweenMm, horizontal + vertical)
    assert.equal(travel.plannedMm, horizontal + vertical + diagonal)
    assert.deepEqual(travel.longestHop, { fromStep: 2, toStep: 3, mm: vertical })
    assert.equal(travel.firstUnreachableStep, null)
    assert.deepEqual(travel.reachablePrefix, { stepCount: 4, plannedMm: travel.plannedMm })
  }
})

test('the first unreachable gesture cuts off the prefix without shortening the planned sequence', () => {
  const outside = drag(0.5, 0.75, 1, 1)
  const left = { ...initial, side: 'left' as const, span: 170 }
  const first = report(sequence(outside), left).travel
  assert.equal(first.firstUnreachableStep, 1)
  assert.deepEqual(first.reachablePrefix, { stepCount: 0, plannedMm: 0 })
  assert.ok(first.plannedMm > 0)
  const plan = sequence(tap(0.25, 0.5), tap(0.5, 0.5), outside, tap(0.5, 0.5))
  const travel = report(plan, left).travel
  assert.equal(travel.firstUnreachableStep, 3)
  assert.deepEqual(travel.reachablePrefix, { stepCount: 2, plannedMm: devices.standard.screenW / 4 })
  assert.ok(travel.plannedMm > travel.reachablePrefix.plannedMm + travel.dragMm)
  assert.equal(travel.plannedMm, report(plan, initial).travel.plannedMm)
  assert.deepEqual(travel.steps, report(plan, initial).travel.steps)
})
