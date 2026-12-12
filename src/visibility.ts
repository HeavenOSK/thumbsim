import type { BufferGeometry, Vector3 } from 'three'

// Estimate what fraction of the display is behind the thumb. Project its
// surface from the POV camera onto z=0 in hand-local millimetres, rasterise
// the triangles into a small union mask and count unique covered samples.
// The camera looks at the display, not at a calibrated human gaze point.
export function thumbMask(width: number, height: number, gripOffset: number) {
  const w = 96,
    h = Math.round((w * height) / width)
  const pixels = new Uint8Array(w * h)
  let x = new Float32Array(0),
    y = new Float32Array(0)
  return (eye: Vector3, mesh: BufferGeometry) => {
    const pos = mesh.attributes.position,
      idx = mesh.index!
    if (x.length !== pos.count) {
      x = new Float32Array(pos.count)
      y = new Float32Array(pos.count)
    }
    pixels.fill(0)
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i)
      const f = eye.z / (eye.z - z)
      x[i] = (0.5 + (eye.x + (pos.getX(i) - eye.x) * f) / width) * w - 0.5
      y[i] = (0.5 + (eye.y + (pos.getY(i) - eye.y) * f + gripOffset) / height) * h - 0.5
    }
    let covered = 0
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i),
        b = idx.getX(i + 1),
        c = idx.getX(i + 2)
      if (pos.getZ(a) <= 0 && pos.getZ(b) <= 0 && pos.getZ(c) <= 0) continue
      const ax = x[a],
        ay = y[a],
        bx = x[b],
        by = y[b],
        cx = x[c],
        cy = y[c]
      const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx)))
      const right = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx)))
      const bottom = Math.max(0, Math.ceil(Math.min(ay, by, cy)))
      const top = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)))
      const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
      if (!d || left > right) continue
      for (let j = bottom; j <= top; j++)
        for (let k = left; k <= right; k++) {
          const at = j * w + k
          if (pixels[at]) continue
          const u = ((k - ax) * (cy - ay) - (j - ay) * (cx - ax)) / d
          const v = ((j - ay) * (bx - ax) - (k - ax) * (by - ay)) / d
          if (u >= 0 && v >= 0 && u + v <= 1) {
            pixels[at] = 1
            covered++
          }
        }
    }
    return Math.round((covered * 100) / (w * h))
  }
}
