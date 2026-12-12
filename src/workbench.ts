import { language, t } from './i18n'
import { createStage } from './scene'
import {
  frame,
  initial,
  parseScenario,
  demo,
  createDemo,
  report,
  timeline,
  type Scenario,
  type Images,
  type View,
} from './scenario'
import { decodeImages, demoImages } from './player'
import { devices, type Setup } from './reach'

export type Project = { scenario: Scenario; images: Images; options?: Options; otherScenarios?: Scenario[] }
const demos = { ja: demo, en: createDemo('en') }
export function sample(): Project {
  return { scenario: demos[language()], images: demoImages() }
}

// Only the untouched built-in scenarios have these identities. Imported,
// edited, and generated labels are project data, even when the text matches.
export function localizeDemo(project: Project): Project {
  const localize = (s: Scenario) => (s === demos.ja || s === demos.en ? demos[language()] : s)
  return {
    ...project,
    scenario: localize(project.scenario),
    otherScenarios: project.otherScenarios?.map(localize),
  }
}
// File order defines the operation sequence. Keep the original browser sort
// order regardless of the language used to display the controls.
const filenames = new Intl.Collator('ja', { numeric: true })
export const compareImages = (a: File, b: File) => filenames.compare(a.name, b.name)

export function readImage(file: File): Promise<[string, string]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve([file.name, String(reader.result)])
    reader.onerror = () => reject(new Error(t('ファイルを読み込めません。', 'Could not read the file.')))
    reader.readAsDataURL(file)
  })
}

export async function loadFiles(files: File[]): Promise<Project> {
  if (!files.length) throw Error(t('画像かプロジェクトを選んでください。', 'Choose an image or a project.'))
  const json = files.filter((f) => /\.json$/i.test(f.name))
  if (json.length > 1) throw Error(t('JSON は1つだけ指定してください。', 'Select only one JSON file.'))
  const pictures = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name)).sort(compareImages)
  if (pictures.length + json.length !== files.length)
    throw Error(t('PNG、JPEG、WebP、JSON を選んでください。', 'Choose PNG, JPEG, WebP, or JSON files.'))
  const images = Object.fromEntries(await Promise.all(pictures.map(readImage)))
  if (Object.keys(images).length !== pictures.length)
    throw Error(t('画像のファイル名が重複しています。', 'Give each image a unique filename.'))
  if (json.length) {
    let raw
    try {
      raw = JSON.parse(await json[0].text())
    } catch {
      throw Error(t('JSONを解析できません。', 'Could not parse the JSON file.'))
    }
    const source: Images = { ...raw?.images, ...images }
    const otherScenarios = raw?.otherScenarios
    if (otherScenarios !== undefined && !Array.isArray(otherScenarios))
      throw Error(t('シナリオ一覧を読み込めません。', 'Could not load the list of scenarios.'))
    return {
      scenario: parseScenario(raw?.scenario ?? raw, source),
      images: source,
      options: raw?.options,
      otherScenarios: otherScenarios?.map((s: unknown) => parseScenario(s, source)),
    }
  }
  const title = pictures[0].name.replace(/\.[^.]+$/, '')
  const scenario = parseScenario(
    {
      version: 1,
      title,
      steps: pictures.map((f, i) => ({
        screen: f.name,
        label: t('タップ ', 'Tap ') + (i + 1),
        action: 'tap',
        x: 0.5,
        y: 0.5,
      })),
    },
    images,
  )
  return { images, scenario }
}
export function save(file: string, data: unknown) {
  const blob =
    data instanceof Blob ? data : new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = file
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export const isCapture = new URLSearchParams(location.search).has('capture')
type Options = Setup & { view: View }
export class Workbench {
  project = sample()
  imgs: Record<string, HTMLImageElement> = {}
  stage: ReturnType<typeof createStage>
  view: View = isCapture ? 'pov' : 'orbit'
  setup = initial
  ms = 0
  heat = false
  constructor(canvas: HTMLCanvasElement) {
    this.stage = createStage(canvas, isCapture)
  }
  async load(p: Project, options?: Partial<Options>) {
    const imgs = await decodeImages(p.images)
    const { device, side, span, grip, view } = { ...this.setup, view: this.view, ...options }
    if (
      !Object.hasOwn(devices, device) ||
      !['left', 'right'].includes(side) ||
      !Number.isFinite(span) ||
      !Number.isFinite(grip) ||
      !(span >= 161 && span <= 220) ||
      !(grip >= 50 && grip <= 105) ||
      !['pov', 'orbit', 'back'].includes(view)
    )
      throw Error(t('設定値が範囲外です。', 'Check the device, hand, grip, and camera settings.'))
    this.imgs = imgs
    this.view = view
    this.setup = { device, side, span, grip }
    this.project = p
    this.stage.setup(this.setup, this.view)
    this.seek(0)
  }
  seek(ms: number) {
    this.ms = Math.min(timeline(this.project.scenario).duration, Math.max(0, ms))
    const f = frame(this.project.scenario, this.ms, this.setup)
    this.stage.update(f, this.imgs[f.screen], this.heat, false, !!f.step.recording && !this.heat)
  }
}
export async function capture(canvas: HTMLCanvasElement) {
  const wb = new Workbench(canvas)
  await wb.load(wb.project)
  Object.assign(window, {
    thumbsim: {
      async load(input: Scenario, images: Images, options: Partial<Options> = {}) {
        return wb.load({ scenario: parseScenario(input, images), images }, options)
      },
      seek: (ms: number) => {
        wb.seek(ms)
        return wb.stage.coverage()
      },
      duration: () => timeline(wb.project.scenario).duration,
      report: () => report(wb.project.scenario, wb.setup),
    },
  })
}
