// Artwork for the built-in player. All coordinates are in print pixels.
export function cover(variant: number): HTMLCanvasElement {
  const sheet = document.createElement('canvas')
  sheet.width = sheet.height = 1024
  const c = sheet.getContext('2d')!
  const day = variant === 1
  let seed = 6167 + (day ? 91 : 0)
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  function wash(y: number, h: number, colors: string[]) {
    const g = c.createLinearGradient(0, y, 0, y + h)
    colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col))
    c.fillStyle = g
    c.fillRect(0, y, 1024, h)
  }
  const ink = day ? '#082b43' : '#161735'
  const light = day ? '#ffffdf' : '#fff8bb'
  const sun = day ? 464 : 565
  const center = day ? 282 : 343
  const radius = day ? 128 : 169
  const sea = 585
  wash(
    0,
    sea,
    day
      ? ['#035a9e', '#249dce', '#74dacd', '#c8f4dc', '#fff3bc']
      : ['#7460c4', '#cd80bd', '#ff7b7e', '#ff9046', '#ffcb78'],
  )
  const haze = c.createRadialGradient(sun, center, radius, sun, center, radius * 2.1)
  haze.addColorStop(0, day ? '#fffeda77' : '#ffbc5780')
  haze.addColorStop(1, '#fff8d200')
  c.fillStyle = haze
  c.fillRect(0, 0, 1024, sea)
  c.fillStyle = light
  c.beginPath()
  c.arc(sun, center, radius, 0, Math.PI * 2)
  c.fill()

  // Broken cloud banks printed in thin, overlapping horizontal bands.
  for (const [x, y, width] of [
    [45, 237, 260],
    [968, 302, 230],
    [123, 361, 356],
    [824, 426, 258],
  ]) {
    for (let i = 0; i < 58; i++) {
      const t = rand() * 2 - 1
      const h = rand() * (1 - t * t)
      c.fillStyle = day ? '#fffff83b' : '#ffdc9d3d'
      c.fillRect(x + width * (t - 0.33), y - h * 42 + 7 * t, width * (0.25 + rand() * 0.62), 1 + rand() * 6)
    }
  }
  // Each ridge is built from a different contour. Midpoint displacement
  // gives the skyline a rough edge without disturbing its large-scale shape.
  function ridge(color: string, points: number[], bottom: number) {
    function segment(x: number, y: number, u: number, v: number) {
      if (u - x < 4) return c.lineTo(u, v)
      const mx = (x + u) / 2
      const my = (y + v) / 2 + (rand() - 0.5) * Math.sqrt(u - x) * 1.65
      segment(x, y, mx, my)
      segment(mx, my, u, v)
    }
    c.fillStyle = color
    c.beginPath()
    c.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) {
      segment(points[i - 2], points[i - 1], points[i], points[i + 1])
    }
    c.lineTo(points[points.length - 2], bottom)
    c.lineTo(points[0], bottom)
    c.fill()
  }
  ridge(
    day ? '#71bdc5' : '#d87786',
    [0, 370, 155, 406, 300, 478, 345, 461, 480, 520, 542, 530, 705, 476, 828, 402, 918, 443, 1024, 350],
    sea,
  )
  ridge(
    day ? '#3c99b5' : '#a55b90',
    [0, 410, 170, 470, 308, 502, 380, 500, 562, 556, 634, 549, 825, 480, 1024, 425],
    sea,
  )
  ridge(day ? '#27799a' : '#72478a', [0, 440, 115, 464, 228, 517, 355, 538, 534, 585], sea)
  ridge(day ? '#205f82' : '#503d80', [618, 585, 737, 540, 790, 540, 893, 496, 1024, 460], sea)

  wash(
    sea,
    1024 - sea,
    day ? ['#aff2dc', '#3bb5c0', '#037da8', '#184784'] : ['#ffb373', '#ff8186', '#8658a7', '#343779'],
  )
  for (let i = 0; i < 2300; i++) {
    const d = rand() ** 1.5
    c.fillStyle = rand() < 0.58 ? ink + '35' : light + '57'
    c.fillRect(rand() * 1100 - 76, sea + 439 * d, (3 + rand() * 72) * (0.4 + d), 0.8 + d * rand() * 5)
  }
  for (let i = 0; i < 800; i++) {
    const d = rand() ** 2
    const sway = (rand() + rand() - 1) * (115 + 56 * d)
    c.fillStyle = light + (Math.abs(sway) < 58 && rand() > d ? 'ff' : '99')
    const w = 4 + rand() * (88 + d * 35)
    c.fillRect(sun + sway - w / 2, sea + 440 * d, w, 1 + rand() * (2 + d * 5))
  }
  for (const [x, y, size] of [
    [-65, 728, 10],
    [57, 685, 8],
    [16, 843, 13],
    [113, 782, 10],
    [-88, 640, 6],
  ]) {
    c.fillStyle = light
    c.beginPath()
    for (let i = 0; i < 8; i++) {
      const r = size * (i % 2 ? 0.16 : 1)
      c.lineTo(sun + x + r * Math.cos((i * Math.PI) / 4), y + r * Math.sin((i * Math.PI) / 4))
    }
    c.fill()
  }

  // Foreshortened headlands with dark, wind-sculpted trees.
  ridge(day ? '#174b6d' : '#3b3070', [0, 453, 82, 504, 224, 556, 306, 565, 444, 620], 620)
  ridge(day ? '#103e5d' : '#292856', [683, 664, 777, 622, 844, 626, 1024, 531], 664)
  function pine(x: number, y: number, h: number) {
    c.fillStyle = ink
    c.fillRect(x - h * 0.017, y - h, h * 0.034, h)
    for (let i = 0; i < 42; i++) {
      const t = i / 42
      const w = h * (0.08 + 0.23 * t) * (0.38 + rand() * 0.62)
      const b = y - h * (1 - t * 0.87)
      c.beginPath()
      c.moveTo(x, b - h * 0.08)
      const angle = 0.18 + rand() * 0.56
      const dx = w * (i % 2 ? -1 : 1)
      const pieces = h > 140 ? 6 : 1
      for (let j = 1; j <= pieces; j++) {
        const f = j / pieces
        c.lineTo(x + dx * f, b - h * 0.08 * (1 - f) + w * (angle * f - (j % 2 ? 0 : 0.1)))
      }
      c.lineTo(x, b + h * 0.06)
      c.fill()
    }
  }
  ridge(
    ink,
    [0, 598, 158, 766, 227, 777, 333, 880, 429, 928, 548, 1024, 616, 1024, 758, 907, 842, 882, 1024, 719],
    1024,
  )
  for (let i = 0; i < 180; i++) {
    const x = rand() * 440
    pine(x, 648 + x * 0.71 + rand() * 45, (1 - x / 470) * (37 + rand() * 94))
    pine(1024 - x, 777 + x * 0.63 + rand() * 25, (1 - x / 450) * (23 + rand() * 100))
  }
  pine(66, 741, 320)
  pine(150, 777, 222)
  pine(923, 907, 238)

  for (const [x, y, s] of [
    [191, 179, 1],
    [242, 152, 0.74],
    [271, 193, 0.54],
  ]) {
    c.fillStyle = ink
    c.beginPath()
    c.moveTo(x - 24 * s, y - 10 * s)
    c.quadraticCurveTo(x - 7 * s, y - 9 * s, x, y)
    c.quadraticCurveTo(x + 7 * s, y - 14 * s, x + 25 * s, y - 14 * s)
    c.quadraticCurveTo(x + 8 * s, y - 9 * s, x, y + 6 * s)
    c.quadraticCurveTo(x - 11 * s, y - 6 * s, x - 24 * s, y - 10 * s)
    c.fill()
  }

  const pixels = c.getImageData(0, 0, 1024, 1024)
  const rgb = pixels.data
  for (let i = 0; i < rgb.length; i += 4) {
    const noise = (rand() + rand() - 1) * 25
    rgb[i] += noise
    rgb[i + 1] += noise
    rgb[i + 2] += noise
  }
  c.putImageData(pixels, 0, 0)
  return sheet
}
