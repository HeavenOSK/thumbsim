import { t } from './i18n.ts'
import { cover } from './cover'
import { demo, type Images } from './scenario'
const art: HTMLCanvasElement[] = []
function player(id: number) {
  const page = document.createElement('canvas')
  page.width = 1170
  page.height = 2532
  const g = page.getContext('2d')!
  g.scale(3, 3)
  const dark = '#17171e',
    quiet = '#74747d',
    hot = '#f45064'
  const state = id === 4 ? 1 : 0,
    playing = id > 0,
    favorite = id === 2 || id === 3
  const text = (
    t: string,
    x: number,
    y: number,
    size: number,
    weight = 500,
    color = dark,
    align: CanvasTextAlign = 'left',
  ) => {
    g.fillStyle = color
    g.textAlign = align
    g.textBaseline = 'middle'
    g.font = weight + ' ' + size + 'px -apple-system, BlinkMacSystemFont, "Helvetica Neue",Arial,sans-serif'
    g.fillText(t, x, y)
  }
  const box = (x: number, y: number, w: number, h: number, r: number, c: string) => {
    g.fillStyle = c
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.fill()
  }
  function icon(d: string, x: number, y: number, scale = 1, fill = false, color = dark, width = 2) {
    g.save()
    g.translate(x, y)
    g.scale(scale, scale)
    g.lineJoin = 'round'
    g.lineCap = 'round'
    g.lineWidth = width
    const p = new Path2D(d)
    g.fillStyle = g.strokeStyle = color
    if (fill) g.fill(p)
    g.stroke(p)
    g.restore()
  }
  box(0, 0, 390, 844, 0, '#fcfbfa')
  text('9:41', 41, 27, 16, 650)
  box(140, 12, 110, 31, 18, '#09090c')
  for (let i = 0; i < 4; i++) box(281 + i * 4.3, 32 - i * 2.8, 3.1, 3 + i * 2.8, 1, dark)
  icon('M-8 -2Q0 -9 8 -2 M-5 1Q0 -3 5 1 M-1.6 4Q0 2.6 1.6 4', 313, 28, 1, false, dark, 2.6)
  box(330, 22, 23, 12, 3, dark)
  box(354, 25.5, 1.6, 5, 1, dark)
  icon('M-9 -4L0 5L9 -4', 39, 88, 1.1, false, dark, 2.5)
  text('Now Playing', 195, 88, 16, 650, dark, 'center')
  for (const i of [-1, 0, 1]) box(349 + i * 7, 86, 4, 4, 2, dark)
  const album = art[state] ?? (art[state] = cover(state))
  g.save()
  g.shadowColor = '#291d452b'
  g.shadowBlur = 42
  g.shadowOffsetY = 19
  box(27, 126, 336, 336, 17, '#ddd')
  g.restore()
  g.save()
  g.beginPath()
  g.roundRect(27, 126, 336, 336, 17)
  g.clip()
  g.drawImage(album, 27, 126, 336, 336)
  g.restore()
  text(state ? 'Open Water' : 'Golden Hour', 29, 502, 28, 700)
  text('Mira Lane', 30, 535, 18, 450, quiet)
  icon('M0 11 C-24 -4 -10 -17 0 -7 C10 -17 24 -4 0 11Z', 344, 510, 1.12, favorite, favorite ? hot : dark)
  const r = state ? 0.02 : id === 3 ? 0.13 : 0.65
  box(30, 577, 330, 4, 3, '#d9d8de')
  box(30, 577, r * 390 - 30, 4, 3, dark)
  box(r * 390 - 6, 573, 12, 12, 6, dark)
  text(state ? '0:00' : id === 3 ? '0:13' : '2:23', 30, 602, 13, 500, quiet)
  text('3:32', 360, 602, 13, 500, quiet, 'right')
  box(157, 636, 76, 76, 38, dark)
  if (playing) {
    box(185, 662, 7, 24, 2, '#fff')
    box(198, 662, 7, 24, 2, '#fff')
  } else icon('M-7 -13 L13 0L-7 13Z', 195, 674, 1, true, '#fff', 3)
  for (const dir of [-1, 1]) {
    const x = 195 + dir * 96
    icon('M-10 -10L5 0L-10 10Z', x, 674, dir, true, dark, 3)
    box(x + dir * 10 - 2, 662, 4, 24, 2, dark)
  }
  icon(
    'M-10 -6H-7C0 -6 0 6 7 6H11M-10 6Q-6 6 -3 3M3 -3Q6 -6 11 -6M8 -9L11 -6L8 -3M8 3L11 6L8 9',
    41,
    674,
    1,
    false,
    quiet,
  )
  icon('M-10 1V-2Q-10 -6 -6 -6H9L5 -10M10 -1V2Q10 6 6 6H-9L-5 10', 349, 674, 1, false, quiet)
  icon('M-8 4H-10V-7H10V4H8 M-5 7L0 1L5 7Z', 152, 766, 1, false, quiet, 1.7)
  text('iPhone', 173, 767, 15, 500, quiet)
  box(130, 829, 130, 5, 3, dark)
  return page.toDataURL('image/jpeg', 0.94)
}
let built: Images | undefined
export function demoImages(): Images {
  return (built ??= Object.fromEntries(demo.steps.map((s, i) => [s.screen, player(i)])))
}
export async function decodeImages(images: Images) {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(images).map(async ([k, url]) => {
        if (!/^data:image\/(png|jpeg|webp);base64,/i.test(url))
          throw new Error(t('PNG、JPEG、WebP を選択してください。', 'Choose a PNG, JPEG, or WebP image.'))
        const img = new Image()
        img.src = url
        try {
          await img.decode()
        } catch {
          throw new Error(t('画像を開けません。', 'Could not open image. ') + k)
        }
        return [k, img] as const
      }),
    ),
  )
}
