import * as T from 'three'
import { thumbMask } from './visibility'
import { devices, indexDepth, type Setup } from './reach'
import { type Frame, mix } from './scenario'

type Ring = [number, number, number, number, number?]
const V = T.Vector3
const clay = (color: string, roughness = 0.72) =>
  new T.MeshStandardMaterial({ color, roughness, side: T.DoubleSide })

// A swept elliptical surface. Frames are parallel-transported along the
// centreline so the pad and nail keep their orientation as the thumb bends.
function loft(rings: Ring[], mat: T.Material, axis: T.Vector3, detail = 32, pleats = 0) {
  const slices = (rings.length - 1) * 5
  const geo = new T.BufferGeometry()
  const verts = new T.BufferAttribute(new Float32Array((slices + 1) * detail * 3), 3)
  geo.setAttribute('position', verts)
  const idx: number[] = []
  for (let j = 0; j < slices; j++)
    for (let i = 0; i < detail; i++) {
      const a = j * detail + i,
        b = j * detail + ((i + 1) % detail)
      idx.push(a, b, a + detail, b, b + detail, a + detail)
    }
  geo.setIndex(idx)
  const mesh = new T.Mesh(geo, mat)
  const c = new V(),
    d = new V(),
    u = new V(),
    v = new V(),
    p = new V()
  const path = new T.CatmullRomCurve3(
    rings.map(() => new V()),
    false,
    'catmullrom',
    0.45,
  )
  const width = new T.CatmullRomCurve3(
    rings.map(() => new V()),
    false,
    'catmullrom',
    0.42,
  )
  function update(rows: Ring[], reverse = false) {
    if (reverse) rows.reverse()
    rows.forEach(([x, y, z, r, s], i) => {
      path.points[i].set(x, y, z)
      width.points[i].set(r, s ?? r, 0)
    })
    v.copy(axis)
    for (let j = 0; j <= slices; j++) {
      const t = j / slices
      path.getPoint(t, c)
      path.getTangent(t, d)
      width.getPoint(t, p)
      u.crossVectors(v, d).normalize()
      v.crossVectors(d, u).normalize()
      for (let i = 0; i < detail; i++) {
        const a = (i * 2 * Math.PI) / detail,
          k = pleats ? 1 + 0.008 * Math.cos(pleats * a) : 1
        const rx = Math.max(0, p.x) * k * Math.cos(a),
          ry = Math.max(0, p.y) * k * Math.sin(a)
        verts.setXYZ(
          j * detail + i,
          c.x + u.x * rx + v.x * ry,
          c.y + u.y * rx + v.y * ry,
          c.z + u.z * rx + v.z * ry,
        )
      }
    }
    verts.needsUpdate = true
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
  }
  update(rings)
  return { mesh, update }
}

export function createHand(setup: Setup) {
  const { width, height, screenW, screenH, depth } = devices[setup.device]
  const side = setup.side === 'right' ? 1 : -1
  const h = width / 2,
    baseY = setup.grip - height / 2
  const k = setup.span / 190
  const group = new T.Group()
  group.scale.x = side
  group.position.y = baseY
  const skin = clay('#e6a482'),
    nail = clay('#f6c3ad', 0.42),
    cuff = clay('#383c57', 0.98)
  const z = -depth
  const surface = (rings: Ring[], m = skin, n = 32, r = 0) => {
    const result = loft(rings, m, new V(0, 0, 1), n, r)
    group.add(result.mesh)
    return result
  }
  // Palm, hypothenar eminence and wrist morph into the forearm.
  surface(
    [
      [h - 21, 5, z - 17, 0, 0],
      [h - 20, 2, z - 16, 15 * k, 6 * k],
      [h - 18, -9 * k, z - 15, 26 * k, 12 * k],
      [h - 15, -29 * k, z - 15, 34 * k, 15 * k],
      [h - 11, -48 * k, z - 15.5, 36 * k, 16 * k],
      [h - 6, -64 * k, z - 16, 34 * k, 16 * k],
      [h + 3, -80 * k, z - 18, 28 * k, 15 * k],
      [h + 16 * k, -100 * k, z - 21, 27 * k, 18 * k],
      [h + 31 * k, -125 * k, z - 24, 25 * k, 16 * k],
      [h + 36 * k, -129 * k, z - 24, 0, 0],
    ],
    skin,
    52,
  )
  // The index fingertip is the reference for the reach model.
  const end = h - indexDepth
  surface([
    [h + 3, -17, z - 14, 0],
    [h - 1, -9, z - 12, 10 * k, 9 * k],
    [h - 12, -3, z - 9, 9.3 * k, 8.7 * k],
    [h - 25, -0.5, z - 8.7 * k, 8.8 * k, 8 * k],
    [end + 14, 0, z - 7.5 * k, 8.1 * k, 7.4 * k],
    [end + 6, 0, z - 7 * k, 7.3 * k, 6.9 * k],
    [end + 2, 0, z - 7 * k, 5.1 * k, 5 * k],
    [end, 0, z - 7 * k, 0],
  ])
  // Fingers curl around the far edge. The little finger lies behind it.
  for (let i = 0; i < 3; i++) {
    const f = [1, 0.93, 0.79][i] * k,
      y = -(18 + i * 17) * k
    const r = 8.55 * f
    const far = -h + (1 - k) * 22 + i * 1.35
    const rows: Ring[] = [
      [h + 4, y - 9, z - 20, 0],
      [h - 6, y - 5, z - 14, 10 * f, 9 * f],
      [h - 24, y - 3, z - 10, 10 * f, 9 * f],
      [far + 25, y - 1, z - r, 9.2 * f, r],
      [far + 10, y + 0.3, z - r, 8.7 * f, r],
    ]
    if (i < 2)
      rows.push(
        [far - 2, y + 1, z - r + 1, 8.6 * f, 8 * f],
        [far - 7 * f, y + 2, -7, 8.25 * f, 7.4 * f],
        [far - 7 * f, y + 2.6, -1, 7.6 * f, 6.9 * f],
        [far - 5 * f, y + 3, 3.1 * f, 5.8 * f, 5.1 * f],
        [far - 3 * f, y + 3.3, 5.8 * f, 3.5 * f, 3.2 * f],
        [far - 0.7 * f, y + 3.5, 7.2 * f, 0],
      )
    else
      rows.push(
        [far + 2, y + 1, z - r, 7 * f, 6.4 * f],
        [far - 2, y + 1, z - r, 4.7 * f],
        [far - 4, y + 1, z - r, 0],
      )
    surface(rows)
  }
  const wrist = (t: number, rx: number, ry: number): Ring => [
    h + 16 * k + t * 0.57,
    -100 * k - t,
    z - 21 - t * 0.12,
    rx * k,
    ry * k,
  ]
  surface(
    [
      wrist(-6, 23, 15),
      wrist(-6, 29, 21),
      wrist(-4, 32, 23),
      wrist(1, 32, 23),
      wrist(24, 33, 24),
      wrist(29, 33, 24),
      wrist(31, 32, 23),
      wrist(31, 30, 21),
    ],
    cuff,
    160,
    52,
  )
  surface(
    [
      wrist(24, 28, 21),
      wrist(29, 34, 24),
      wrist(33, 37, 28),
      wrist(43, 38, 30),
      wrist(54, 37, 29),
      wrist(74, 41, 33),
      wrist(195, 49, 46),
    ],
    clay('#353951'),
    72,
  )

  const thumb = surface(
    Array.from({ length: 12 }, (_, i): Ring => [h, i, 1, 8]),
    skin,
    40,
  )
  // Fit the nail to the fingertip instead of intersecting two closed solids.
  const plateGeo = new T.BufferGeometry()
  const count = 22
  const pos = new T.BufferAttribute(new Float32Array((count + 1) * (count + 1) * 3), 3)
  const triangles: number[] = []
  for (let j = 0; j < count; j++)
    for (let i = 0; i < count; i++) {
      const b = j * (count + 1) + i
      triangles.push(b, b + 1, b + count + 1, b + 1, b + count + 2, b + count + 1)
    }
  plateGeo.setAttribute('position', pos)
  plateGeo.setIndex(triangles)
  const plate = new T.Mesh(plateGeo, nail)
  group.add(plate)
  const palm = new V(),
    mcp = new V(),
    ip = new V(),
    tip = new V(),
    dir = new V(),
    point = new V()
  const row = (p: T.Vector3, r: number, b: number): Ring => [p.x, p.y, p.z, r * k, b * k]
  function pose(frame: Frame) {
    const a = frame.amount
    const tx = (frame.actual.x - 0.5) * screenW * side,
      ty = (0.5 - frame.actual.y) * screenH - baseY
    // Palm and device stay locked. The thumb is posed along a constrained
    // centreline to the measured target; illustrations do not drive scoring.
    const stretch = T.MathUtils.clamp((Math.hypot(tx - h, ty + 43 * k) - 28) / 48, 0, 1) * a
    tip.set(
      mix(h - 9 * k, tx, a),
      mix(-32 * k, ty, a),
      mix(20, 9.1 * k + (frame.status === 'outside' ? 3 : 0), a),
    )
    palm.set(h + 11 * k, -50 * k, -11)
    mcp.set(h + (18 - 23 * stretch) * k, mix(-46 * k, ty * 0.48 - 25 * k, a), 10 + 8 * stretch)
    dir.copy(tip).sub(mcp)
    const dist = dir.length()
    dir.normalize()
    ip.copy(mcp).lerp(tip, Math.max(0.36, 1 - (25 * k) / dist))
    ip.z += k * (5 - 2 * stretch)
    ip.y += 3 * k * (1 - stretch)
    dir.copy(tip).sub(ip).normalize()
    const along = (d: number, r: number, b: number) => row(point.copy(tip).addScaledVector(dir, d * k), r, b)
    thumb.update(
      [
        [h - 3, -72 * k, z - 15, 0],
        [h + 1, -64 * k, z - 12, 15 * k, 13 * k],
        row(palm, 16.4, 14.9),
        row(point.copy(palm).lerp(mcp, 0.48), 15.5, 14.4),
        row(mcp, 13.9, 13.4),
        row(point.copy(mcp).lerp(ip, 0.55), 11.4, 10.5),
        row(ip, 11, 10.3),
        along(-7, 10.4, 9.65),
        along(0.5, 9.65, 8.85),
        along(6.4, 7.45, 6.8),
        along(9.3, 4.25, 4),
        along(10.15, 0, 0),
      ],
      true,
    )
    const vertices = thumb.mesh.geometry.attributes.position
    const at = (j: number, i: number) => new V().fromBufferAttribute(vertices, j * 40 + (i % 40))
    for (let j = 0; j <= count; j++)
      for (let i = 0; i <= count; i++) {
        const x = (2 * i) / count - 1,
          y = (2 * j) / count - 1
        const r = 1 - Math.pow(Math.abs(x), 3) * 0.13
        const slice = 15.6 + 6.6 * y * r
        const ring = 10 + 4.72 * x * (1 - 0.17 * Math.pow(Math.abs(y), 4)) + 0.45
        const s = Math.floor(slice),
          n = Math.floor(ring)
        const edge = (v: number) => at(v, n).lerp(at(v, n + 1), ring - n)
        const q = edge(s).lerp(edge(s + 1), slice - s)
        const centre = at(s, 0).lerp(at(s, 20), 0.5)
        q.addScaledVector(q.clone().sub(centre).normalize(), 0.32 + 0.28 * (1 - x * x) * (1 - y * y))
        pos.setXYZ(j * (count + 1) + i, q.x, q.y, q.z)
      }
    pos.needsUpdate = true
    plateGeo.computeVertexNormals()
    plateGeo.computeBoundingSphere()
    return { ip, tip }
  }
  const mask = thumbMask(screenW, screenH, baseY)
  function occlusion(eye: T.Vector3) {
    return mask(group.worldToLocal(eye.clone()), thumb.mesh.geometry)
  }
  return { group, pose, occlusion }
}
