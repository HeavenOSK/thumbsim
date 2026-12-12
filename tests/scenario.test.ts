import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PlaneGeometry, Vector3 } from 'three'
import { thumbMask } from '../src/visibility.ts'
import { demo, initial, frame, parseScenario, timeline, report } from '../src/scenario.ts'

test('perspective mask excludes the rear and magnifies an elevated object', () => {
  const measure = thumbMask(100, 200, 0)
  const eye = new Vector3(0, 0, 100)
  const plane = new PlaneGeometry(50, 100)
  plane.translate(0, 0, -5)
  assert.equal(measure(eye, plane), 0)
  plane.translate(0, 0, 5.001)
  assert.equal(measure(eye, plane), 25)
  plane.translate(0, 0, 50)
  assert.equal(measure(eye, plane), 100)
  plane.translate(25, 0, 0)
  assert.equal(measure(eye, plane), 50)
})
test('timeline drives tap and drag, including a failed target without teleporting', () => {
  const { duration, starts } = timeline(demo)
  assert.equal(duration, 8800)
  assert.equal(frame(demo, starts[2], initial).amount, 0)
  const mid = frame(demo, starts[2] + 1200, initial)
  assert.ok(mid.down && mid.target.x > 0.13 && mid.target.x < 0.65)
  const last = frame(demo, duration - 800, initial)
  assert.ok(last.down && last.status === 'outside' && last.actual.y > last.target.y)
  const r = report(demo, initial)
  assert.equal(r.matrix.length, 30)
  assert.deepEqual(
    r.matrix.find((x) => x.side === 'right' && x.span === 190 && x.device === 'standard')?.steps,
    r.steps.map((x) => x.status),
  )
})
test('invalid steps fail before replacing a loaded project', () => {
  const assets = Object.fromEntries(demo.steps.map((s) => [s.screen, '...']))
  assert.throws(() => parseScenario(demo, {}))
  assert.throws(() => parseScenario({ ...demo, steps: [{ ...demo.steps[0], x: -1 }] }, assets))
  assert.throws(() => parseScenario({ ...demo, steps: [{ ...demo.steps[0], action: 'drag' }] }, assets))
  assert.deepEqual(parseScenario(demo, assets), demo)
})

test('observed states survive parsing, switch on release, and remain visible while the hand rests', () => {
  const tap = { ...demo.steps[0], afterScreen: 'recording.png' }
  const drag = { ...demo.steps[2], afterScreen: 'result.png' }
  const scenario = { ...demo, steps: [tap, drag] }
  const images = { 'player.png': 'a', 'recording.png': 'b', 'favorite.png': 'c', 'result.png': 'd' }
  assert.deepEqual(parseScenario(scenario, images), scenario)
  for (const afterScreen of ['unknown.png', null, 0, '', 'toString']) {
    assert.throws(() => parseScenario({ ...demo, steps: [{ ...tap, afterScreen }] }, images))
  }
  const { starts, duration } = timeline(scenario)
  assert.deepEqual(starts, [0, 2600])
  assert.equal(duration, 6000)
  const at = (ms: number) => frame(scenario, ms, initial)
  assert.equal(at(1023).screen, tap.screen)
  assert.equal(at(1024).screen, tap.afterScreen)
  assert.equal(at(1024).down, false)
  assert.equal(at(1600).amount, 0)
  assert.equal(at(2599).screen, tap.afterScreen)
  assert.equal(at(starts[1]).screen, drag.screen)
  assert.equal(at(starts[1] + 1871).screen, drag.screen)
  assert.equal(at(starts[1] + 1872).screen, drag.afterScreen)
  assert.equal(at(duration).screen, drag.afterScreen)
  assert.equal(at(0).screen, tap.screen)
  const results = report(scenario, initial).steps
  assert.deepEqual(
    results.map((step) => step.afterScreen),
    [tap.afterScreen, drag.afterScreen],
  )
  assert.ok(results.every((step) => step.afterScreenShown))
})

test('an unreachable tap or drag start prevents the observed result from appearing', () => {
  const tap = { ...demo.steps[4], afterScreen: 'closed.png' }
  const drag = { ...tap, action: 'drag' as const, endX: 0.5, endY: 0.7 }
  const scenario = { ...demo, steps: [tap, drag] }
  const { starts, duration } = timeline(scenario)
  assert.equal(frame(scenario, starts[1] - 1, initial).screen, tap.screen)
  const end = frame(scenario, duration, initial)
  assert.equal(end.status, 'easy')
  assert.equal(end.screen, drag.screen)
  assert.ok(report(scenario, initial).steps.every((step) => step.afterScreenShown === false))
})
