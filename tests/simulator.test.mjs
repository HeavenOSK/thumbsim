import assert from 'node:assert/strict'
import test from 'node:test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { coordinates, embedProject, targetFor } from '../cli/simulator.mjs'

const device = { udid: 'abc', name: 'Test phone', state: 'Booted' }
const win = { app_name: 'Device Hub', title: device.name, pid: 310, window_id: 19 }
const exec = promisify(execFile)

test('requires one booted device and one exact, unminimized simulator window', () => {
  assert.equal(targetFor([device], [win], 'abc').window_id, 19)
  for (const [devices, windows] of [
    [[], [win]],
    [[device, { ...device, udid: 'xyz' }], [win]],
    [[device], [win, win]],
    [[device], [{ ...win, title: 'Test phone 2' }]],
    [[device], [{ ...win, app_name: 'Editor' }]],
    [[device], [{ ...win, minimized: true }]],
  ])
    assert.throws(() => targetFor(devices, windows, 'abc'))
})

test('phone viewport excludes window chrome and the last pixel stays inside', () => {
  const convert = (area, tap) => coordinates(area, tap, 800, 1600)
  assert.deepEqual(convert('20,40,641,1451', '0.5,0.8').pixel, { x: 340, y: 1200 })
  assert.deepEqual(convert('20,40,641,1451', '1,1').pixel, { x: 660, y: 1490 })
  for (const tap of ['1,-0.01', '2,0', '0,', '0.2', 'NaN,4']) assert.throws(() => convert('0,0,50,80', tap))
  for (const area of ['0,0,1000,1000', '20,50,2,1551', '-1,0,2,2', '0,3,3.4,4'])
    assert.throws(() => convert(area, '0,0'))
})

test('embedded project labels are inert in the standalone replay', () => {
  const project = { title: '</script><script>abc</script>$&' }
  const html = embedProject('<head></head>', project)
  assert.equal(html.match(/<script/g).length, 1)
  assert.deepEqual(JSON.parse(html.match(/id="thumbsim-project">(.*?)<\/script>/)[1]), project)
})

test('inspect, capture one tap and reject stale geometry without retrying input', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'thumbsim-cua-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const bin = join(dir, 'bin'),
    out = join(dir, 'trace')
  await mkdir(bin)
  const png = join(dir, 'frame.png')
  await exec('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=white:s=100x200', '-frames:v', '1', png])
  const fake = async (name, source) =>
    writeFile(join(bin, name), '#!' + process.execPath + '\n' + source, { mode: 0o700 })
  await fake(
    'xcrun',
    'console.log(JSON.stringify(' + JSON.stringify({ devices: { runtime: [device] } }) + '))',
  )
  await fake(
    'cua-driver',
    `
  const fs = require('node:fs')
  const [, , op, args] = process.argv
  const a=JSON.parse(args)
  const w=${JSON.stringify(win)}
  const send=v=>console.log(JSON.stringify(v))
  switch(op){
   case 'list_windows':send({windows:a.app===w.app_name?[w]:[]});break
   case 'get_window_state':
    fs.copyFileSync(process.env.PNG,a.screenshot_out_file)
    send({...a,window_title:w.title,capture_id:'seen',screenshot_frame_valid:true,
         screenshot_width:100,screenshot_height:200,screenshot_scale:2,elements:[{role:'AXWindow',frame:{w:50,h:100}}]});break
   case 'run_steps':
    fs.appendFileSync(process.env.LOG,JSON.stringify(a)+'\\n')
    send({executed:1,failed_step:null});break
   case 'end_session':send({});break
   default:process.exit(2)
  }`,
  )
  const log = join(dir, 'events')
  const cmd = (...args) =>
    exec(process.execPath, [resolve('cli/thumbsim.mjs'), 'simulator', 'abc', '--out', out, ...args], {
      env: { ...process.env, THUMBSIM_LANG: 'ja', PATH: bin + ':' + process.env.PATH, PNG: png, LOG: log },
    })
  const tap = ['--tap', '0.5,0.8', '--viewport', '10,20,81,161', '--label', '開始', '--wait', '0']
  await assert.rejects(cmd(...tap), /--tap なし/)
  await cmd()
  await cmd(...tap)
  const read = async (name) => JSON.parse(await readFile(join(out, name), 'utf8'))
  const p = await read('project.json')
  assert.equal(p.scenario.steps[0].afterScreen, '1-after.png')
  assert.deepEqual(Object.keys(p.images).sort(), ['1-after.png', '1-before.png'])
  const state = await read('simulator.json')
  state.geometry.window_id = 99
  await writeFile(join(out, 'simulator.json'), JSON.stringify(state))
  await assert.rejects(cmd(...tap), /対象ウィンドウ/)
  const action = JSON.parse(await readFile(log, 'utf8'))
  assert.equal(action.window_id, win.window_id)
  assert.deepEqual(action.steps, [
    { click: { x: 50, y: 148, capture_id: 'seen', delivery_mode: 'background' } },
  ])
})
