import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { listDevices, openDevice } from '../cli/live-device.mjs'

process.env.THUMBSIM_LANG = 'ja'

// Use an isolated PATH. No test may fall through to a real Mac application.
async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'thumbsim-live-test-'))
  const previous = process.env.PATH
  t.after(async () => {
    process.env.PATH = previous
    await rm(dir, { recursive: true, force: true })
  })
  const fake = (name, source) =>
    writeFile(join(dir, name), '#!' + process.execPath + '\n' + source, { mode: 0o700 })
  const devices = [
    { udid: 'target', name: 'Demo', state: 'Booted' },
    { udid: 'other', name: 'Hidden', state: 'Booted' },
    { udid: 'd1', name: 'Duplicate', state: 'Booted' },
    { udid: 'd2', name: 'Duplicate', state: 'Booted' },
    { udid: 'gone', name: 'Off', state: 'Shutdown' },
  ]
  await fake(
    'xcrun',
    `
    if (process.argv.slice(2).join(' ')!=='simctl list devices booted -j')process.exit(1)
    console.log(JSON.stringify({devices:{runtime:${JSON.stringify(devices)}}}))
  `,
  )
  await fake(
    'cua-driver',
    `
    const fs=require('node:fs')
    const [, , op, args]=process.argv
    const a=JSON.parse(args)
    fs.appendFileSync(__dirname+'/events',JSON.stringify({op,...a})+'\\n')
    const send=(x)=>console.log(JSON.stringify(x))
    const mode=fs.readFileSync(__dirname+'/mode','utf8')
    const win={pid:4242,window_id:21,title:'Demo',app_name:'Device Hub'}
    switch(op){
      case 'start_session':send({});break
      case 'list_windows':
        send({windows:a.app==='Device Hub' ? [win,
          {...win,title:'Hidden',minimized:true,window_id:2},
          {...win,title:'Duplicate',window_id:3},
          {...win,title:'Off',window_id:4}] : []})
        break
      case 'get_window_state': {
        if(a.screenshot_out_file || a.max_image_dimension!==0)process.exit(2)
        const header=Buffer.alloc(24)
        header.set([137,80,78,71,13,10,26,10])
        header.writeUInt32BE(100,16)
        header.writeUInt32BE(200,20)
        send({...win,
          window_title:mode==='swap'?'Other':win.title,
          capture_id:mode, screenshot_frame_valid:true, screenshot_scale:2,
          screenshot_width:mode==='resize'?120:100,screenshot_height:200,
          screenshot_png_b64:mode==='corrupt'?'bad':header.toString('base64'),
          elements:[{role:'AXMenuBar'}, {role:'AXMenuBarItem'}, {role:'AXMenuBarItem'},
            {role:'AXWindow',frame:{w:mode==='resize'?60:50,h:mode==='thumbnail'?140:100}}].slice(0,a.max_elements)})
        break
      }
      case 'run_steps':
        if(mode==='uncertain')process.exit(3)
        send({executed:1,ok:mode!=='rejected',failed_step:mode==='rejected'?0:null})
        break
      case 'end_session':send({});break
      default:process.exit(4)
    }`,
  )
  process.env.PATH = dir
  const mode = (s) => writeFile(join(dir, 'mode'), s)
  await mode('ready')
  return {
    mode,
    events: async () =>
      (await readFile(join(dir, 'events'), 'utf8'))
        .trim()
        .split('\n')
        .map((s) => JSON.parse(s)),
  }
}

test('lists only unique open device windows and cleans up failed opens', async (t) => {
  const { events } = await setup(t)
  assert.deepEqual(await listDevices(), [{ name: 'Demo', udid: 'target' }])
  await assert.rejects(openDevice('d1'), /ウィンドウ/)
  const ends = (await events()).filter((e) => e.op === 'end_session')
  assert.equal(ends.length, 2)
  assert.notEqual(ends[0].session, ends[1].session)
})

test('native frame and one background tap share a monotonic clock and a single-use capture', async (t) => {
  const { mode, events } = await setup(t)
  const dev = await openDevice('target')
  const point = { x: 99, y: 199 }
  const start = performance.now()
  await assert.rejects(dev.tap(point), /画面を取得/)
  const first = await dev.read()
  assert.equal(first.width, 100)
  assert.equal(first.height, 200)
  assert.equal(Buffer.isBuffer(first.bytes), true)
  await mode('latest')
  const second = await dev.read()
  for (const bad of [
    { x: 100, y: 199 },
    { x: 1.5, y: 0 },
    { x: 0, y: -1 },
  ]) {
    await assert.rejects(dev.tap(bad), /範囲外/)
  }
  const { at } = await dev.tap(point)
  assert.ok(start <= first.at && first.at < second.at && second.at < at && at <= performance.now())
  await assert.rejects(dev.tap(point), /画面を取得/)
  await Promise.all([dev.close(), dev.close()])
  await assert.rejects(dev.read(), /終了/)
  const log = await events()
  assert.equal(log.filter((e) => e.op === 'end_session').length, 1)
  assert.equal(new Set(log.map((m) => m.session)).size, 1)
  assert.equal(log.find((m) => m.op === 'start_session').cursor_motion.glide_duration_ms, 1)
  const actions = log.filter((e) => e.op === 'run_steps')
  assert.equal(actions.length, 1)
  assert.equal(actions[0].pid, 4242)
  assert.equal(actions[0].window_id, 21)
  assert.deepEqual(actions[0].steps, [
    { click: { ...point, capture_id: 'latest', post_action_wait: 'none', delivery_mode: 'background' } },
  ])
})

test('rejects switched, scaled or corrupt frames and never repeats an uncertain click', async (t) => {
  const { mode, events } = await setup(t)
  const dev = await openDevice('target')
  const point = { x: 10, y: 20 }
  await dev.read()
  for (const [name, expected] of [
    ['resize', { code: 'FRAME_SIZE' }],
    ['thumbnail', { code: 'FRAME_SIZE' }],
    ['swap', /切り替わり/],
    ['corrupt', /画像/],
  ]) {
    await mode(name)
    await assert.rejects(dev.read(), expected)
    await assert.rejects(dev.tap(point), /画面を取得/)
  }
  for (const name of ['uncertain', 'rejected']) {
    await mode(name)
    await dev.read()
    await assert.rejects(dev.tap(point), /再実行せず/)
    await assert.rejects(dev.tap(point), /画面を取得/)
  }
  const read = dev.read()
  await assert.rejects(dev.tap(point), /操作中/)
  const closing = dev.close()
  await read
  await closing
  const log = await events()
  assert.equal(log.filter((e) => e.op === 'run_steps').length, 2)
  assert.equal(log.at(-1).op, 'end_session')
})
