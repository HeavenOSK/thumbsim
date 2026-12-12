import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { boundary, devices, type Setup } from './reach'
import { createHand } from './hand'
import { type Frame, type View } from './scenario'

function rect(w: number, h: number, r: number) {
  const a = w / 2,
    b = h / 2,
    shape = new T.Shape()
  shape.moveTo(-a + r, -b)
  shape.lineTo(a - r, -b)
  shape.absarc(a - r, -b + r, r, -Math.PI / 2, 0, false)
  shape.lineTo(a, b - r)
  shape.absarc(a - r, b - r, r, 0, Math.PI / 2, false)
  shape.lineTo(-a + r, b)
  shape.absarc(-a + r, b - r, r, Math.PI / 2, Math.PI, false)
  shape.lineTo(-a, -b + r)
  shape.absarc(-a + r, -b + r, r, Math.PI, Math.PI * 1.5, false)
  return shape
}
function phone(setup: Setup, map: T.Texture) {
  const group = new T.Group(),
    d = devices[setup.device]
  const { width: w, height: h, depth: z, screenW, screenH } = d
  function slab(
    width: number,
    height: number,
    depth: number,
    r: number,
    bevel: number,
    color: string,
    metal = 0.3,
  ) {
    const geo = new T.ExtrudeGeometry(rect(width - 2 * bevel, height - 2 * bevel, r - bevel), {
      depth: depth - bevel * 2,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 5,
      curveSegments: 12,
    })
    geo.translate(0, 0, bevel - depth)
    const body = new T.Mesh(geo, new T.MeshStandardMaterial({ color, metalness: metal, roughness: 0.3 }))
    group.add(body)
    return body
  }
  slab(w, h, z - 0.5, 10.9, 0.97, '#777987', 0.48).position.z = -0.3
  slab(w - 0.62, h - 0.62, 0.67, 10.75, 0.28, '#09090d').position.z = -0.03
  slab(w - 0.9, h - 0.9, 0.8, 10.55, 0.28, '#303442', 0.1).position.z = -z + 0.7
  for (const [side, y, len] of [
    [1, 0.1, 17],
    [-1, 0.13, 11],
    [-1, 0.025, 11],
    [-1, 0.25, 7],
  ]) {
    const b = slab(2.3, len, 1.1, 1, 0.24, '#525562')
    b.rotation.y = (side * Math.PI) / 2
    b.position.set((w / 2 + 0.65) * side, h * y, -z / 2)
  }
  const camera = slab(30, 30, 2.5, 7, 0.65, '#252835')
  camera.position.set(w / 2 - 19, h / 2 - 19, -z + 0.7)
  for (const a of [-1, 1]) {
    const lens = slab(13, 13, 1.8, 6.49, 0.36, '#0d1020')
    lens.position.set(camera.position.x + 6 * a, camera.position.y + 6 * a, -z - 1.5)
    const glass = slab(8, 8, 0.5, 3.99, 0.12, '#1f2341')
    glass.position.copy(lens.position)
    glass.position.z -= 1.81
  }
  const face = new T.ShapeGeometry(rect(screenW, screenH, 8.25), 20)
  const pos = face.attributes.position,
    uv = face.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / screenW + 0.5, pos.getY(i) / screenH + 0.5)
  const display = new T.Mesh(face, new T.MeshBasicMaterial({ map, toneMapped: false }))
  group.add(display)
  return { group, display }
}
function dispose(group: T.Object3D) {
  group.traverse((item) => {
    if (item instanceof T.Mesh) {
      item.geometry.dispose()
      for (const m of [item.material].flat()) m.dispose()
    }
  })
}

function backdrop(w: number, h: number, points: boolean) {
  const cv = document.createElement('canvas')
  cv.width = w * 2
  cv.height = h * 2
  const g = cv.getContext('2d')!
  g.scale(2, 2)
  const shade = g.createRadialGradient(w * 0.42, h * 0.3, h * 0.03, w * 0.5, h * 0.45, Math.max(w, h) * 0.8)
  shade.addColorStop(0, '#fafbff')
  shade.addColorStop(1, '#e5e9f1')
  g.fillStyle = shade
  g.fillRect(0, 0, w, h)
  if (points) {
    g.fillStyle = 'rgba(111,127,156,.22)'
    for (let x = (w / 2) % 22; x < w; x += 22)
      for (let y = (h / 2) % 22; y < h; y += 22) {
        g.beginPath()
        g.arc(x, y, 0.75, 0, Math.PI * 2)
        g.fill()
      }
  }
  const t = new T.CanvasTexture(cv)
  t.colorSpace = T.SRGBColorSpace
  return t
}
function paintReach(g: CanvasRenderingContext2D, setup: Setup) {
  const { width: w, height: h } = g.canvas
  for (const [easy, color] of [
    [false, '#f29f10'],
    [true, '#0aa987'],
  ] as const) {
    const edge = setup.side === 'right' ? w : 0
    g.beginPath()
    g.moveTo(edge, 0)
    for (let j = 0; j <= 200; j++) g.lineTo(w * boundary(setup, j / 200, easy), (h * j) / 200)
    g.lineTo(edge, h)
    g.fillStyle = color + '49'
    g.fill()
    g.lineWidth = 6
    g.strokeStyle = color
    g.stroke()
  }
}

export function createStage(canvas: HTMLCanvasElement, capture: boolean) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true })
  const camera = new T.PerspectiveCamera(31, 1, 5, 3000)
  const ray = new T.Raycaster()
  let display: T.Mesh | undefined
  const scene = new T.Scene()
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  const root = new T.Group()
  scene.add(root)
  const ambient = new T.HemisphereLight(0xfff8f6, 0xe6e3fa, 1.52)
  scene.add(ambient)
  function lamp(x: number, y: number, z: number, color: number, intensity: number) {
    const light = new T.DirectionalLight(color, intensity)
    light.position.set(x, y, z)
    scene.add(light)
  }
  lamp(-150, 230, 160, 0xfffaf4, 2.05)
  lamp(100, 70, -180, 0xe2ebff, 2.4)
  lamp(140, -10, 120, 0xe4e5ff, 0.45)
  const tex = document.createElement('canvas')
  tex.width = 900
  tex.height = 1950
  const g = tex.getContext('2d')!
  const map = new T.CanvasTexture(tex)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8)
  let occlusion: number | undefined
  let onOcclusion: (value: number | undefined) => void = () => {}
  const draw = () => {
    renderer.render(scene, camera)
    occlusion = view === 'pov' && hand ? hand.occlusion(camera.position) : undefined
    onOcclusion(occlusion)
  }
  let setup: Setup,
    hand: ReturnType<typeof createHand>,
    view: View = capture ? 'pov' : 'orbit'
  type Source = HTMLImageElement | HTMLCanvasElement
  let cur: Frame | undefined,
    source: Source | undefined,
    markerHidden = false,
    heat = false,
    clean = capture
  let zoom = 1,
    dist = 0,
    silent = false
  function orientation() {
    if (!setup || !dist) return
    silent = true
    const dir = setup.side === 'right' ? 1 : -1
    const front = view === 'pov'
    root.rotation.set(front ? -0.07 : 0, 0, front ? 0.035 * dir : 0.145 * dir)
    const target = controls.target
    target.set((front ? 2 : 6) * dir, front ? 0 : -4, 0)
    camera.position.set(
      ...((front ? [0, 0.15, 1] : view === 'back' ? [0.24 * dir, 0.11, -1] : [0.3 * dir, 0.24, 1]) as [
        number,
        number,
        number,
      ]),
    )
    camera.position
      .normalize()
      .multiplyScalar(dist / zoom)
      .add(target)
    controls.enableRotate = !front
    controls.minDistance = dist * 0.43
    controls.maxDistance = dist * 1.85
    controls.update()
    draw()
    silent = false
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    // Keep the physical scale consistent across phone sizes.
    dist =
      Math.max(view === 'pov' ? 192 : 219, ((view === 'pov' ? 120 : 168) * h) / w) /
      2 /
      Math.tan((camera.fov * Math.PI) / 360)
    camera.updateProjectionMatrix()
    if (scene.background instanceof T.Texture) scene.background.dispose()
    scene.background = backdrop(w, h, !clean)
    orientation()
  }
  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  controls.addEventListener('change', () => {
    if (!silent) {
      zoom = dist / controls.getDistance()
      draw()
    }
  })
  function screenPoint(clientX: number, clientY: number) {
    if (!display || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const x = (clientX - rect.left) / rect.width
    const y = (clientY - rect.top) / rect.height
    if (x < 0 || x > 1 || y < 0 || y > 1) return null
    // Hit just the front-facing rounded glass. The simulated thumb can cover
    // a control without blocking the operator's pointer.
    display.updateWorldMatrix(true, false)
    ray.setFromCamera(new T.Vector2(2 * x - 1, 1 - 2 * y), camera)
    const uv = ray.intersectObject(display, false)[0]?.uv
    return uv ? { x: T.MathUtils.clamp(uv.x, 0, 1), y: T.MathUtils.clamp(1 - uv.y, 0, 1) } : null
  }
  let shadow: ReturnType<typeof hand.pose>
  function update(f: Frame, img: Source, showArea: boolean, force = false, hideMarker = false) {
    // A live canvas can change pixels in place, even at a constant hand pose.
    if (
      !force &&
      f === cur &&
      img === source &&
      img instanceof HTMLImageElement &&
      showArea === heat &&
      hideMarker === markerHidden
    )
      return
    if (
      !cur ||
      f.amount !== cur.amount ||
      f.actual.x !== cur.actual.x ||
      f.actual.y !== cur.actual.y ||
      f.status !== cur.status
    )
      shadow = hand.pose(f)
    cur = f
    source = img
    markerHidden = hideMarker
    heat = showArea
    {
      const { width: w, height: h } = tex
      g.fillStyle = '#fff'
      g.fillRect(0, 0, w, h)
      g.drawImage(img, 0, 0, w, h)
      if (heat && !clean) paintReach(g, setup)
      if (!clean && !markerHidden && !f.afterScreenShown) {
        const color = { outside: '#e55841', stretch: '#e99600', easy: '#6a55ec' }[f.status]
        if (f.step.action === 'drag' || f.status === 'outside') {
          g.beginPath()
          g.setLineDash([13, 12])
          g.lineWidth = 6
          g.strokeStyle = color
          if (f.step.action === 'drag') {
            g.moveTo(f.step.x * w, f.step.y * h)
            g.lineTo(f.step.endX! * w, f.step.endY! * h)
          }
          if (f.status === 'outside') {
            g.moveTo(f.actual.x * w, f.actual.y * h)
            g.lineTo(f.target.x * w, f.target.y * h)
          }
          g.stroke()
          g.setLineDash([])
        }
        const x = f.target.x * w,
          y = f.target.y * h,
          r = f.down ? 72 : 57
        g.beginPath()
        g.arc(x, y, r, 0, Math.PI * 2)
        g.fillStyle = color + '25'
        g.fill()
        g.strokeStyle = 'white'
        g.lineWidth = 13
        g.stroke()
        g.strokeStyle = color
        g.lineWidth = 7
        g.stroke()
      }
      const flip = setup.side === 'left' ? -1 : 1
      const { screenW, screenH, height } = devices[setup.device]
      g.save()
      g.globalAlpha = 0.21
      g.filter = 'blur(' + Math.round(16 + shadow.tip.z * 1.7) + 'px)'
      g.lineCap = 'round'
      g.lineWidth = (((17 * setup.span) / 190) * w) / screenW
      g.strokeStyle = '#32202a'
      g.beginPath()
      const sx = (p: T.Vector3) => w * (0.5 + (flip * p.x + 3) / screenW)
      const sy = (p: T.Vector3) => h * (0.5 - (p.y + setup.grip - height / 2 - 4) / screenH)
      g.moveTo(sx(shadow.tip), sy(shadow.tip))
      g.lineTo(sx(shadow.ip), sy(shadow.ip))
      g.lineTo(flip === 1 ? w + 50 : -50, sy(shadow.ip) + 120)
      g.stroke()
      g.restore()
      map.needsUpdate = true
    }
    draw()
  }
  return {
    screenPoint,
    onOcclusion(cb: typeof onOcclusion) {
      onOcclusion = cb
      cb(occlusion)
    },
    coverage: () => occlusion,
    setup(s: Setup, viewName: View) {
      dispose(root)
      root.clear()
      const changed = setup?.side !== s.side || view !== viewName
      setup = s
      view = viewName
      hand = createHand(s)
      const device = phone(s, map)
      display = device.display
      root.add(device.group, hand.group)
      if (changed || !dist) {
        zoom = 1
        resize()
      }
      cur = undefined
    },
    setView(next: View) {
      view = next
      zoom = 1
      resize()
    },
    zoom(factor: number) {
      if (!factor) {
        zoom = 1
        orientation()
        return
      }
      const v = camera.position.clone().sub(controls.target)
      camera.position.copy(v.multiplyScalar(1 / factor)).add(controls.target)
      controls.update()
      draw()
    },
    clean(on: boolean) {
      clean = on
      controls.enabled = !on
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      if (scene.background instanceof T.Texture) scene.background.dispose()
      scene.background = backdrop(w, h, !clean)
      if (cur && source) update(cur, source, heat, true, markerHidden)
    },
    update,
    destroy() {
      display = undefined
      ro.disconnect()
      controls.dispose()
      dispose(root)
      map.dispose()
      if (scene.background instanceof T.Texture) scene.background.dispose()
      renderer.dispose()
    },
  }
}
