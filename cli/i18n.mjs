import { AsyncLocalStorage } from 'node:async_hooks'
import { parseArgs } from 'node:util'

// Scope translations to one CLI invocation or HTTP request, including its
// asynchronous work. The preview server can serve both languages at once.
const context = new AsyncLocalStorage()
const base = (locale) =>
  locale
    ?.trim()
    .toLowerCase()
    .split(/[-_.@]/)[0]
const supported = (lang) => lang === 'ja' || lang === 'en'

export function language() {
  const requested = context.getStore()
  if (requested) return requested
  const { THUMBSIM_LANG, LC_ALL, LC_MESSAGES, LANG } = process.env
  const locale =
    THUMBSIM_LANG || LC_ALL || LC_MESSAGES || LANG || Intl.DateTimeFormat().resolvedOptions().locale
  return base(locale) === 'ja' ? 'ja' : 'en'
}

export const t = (ja, en) => (language() === 'ja' ? ja : en)

function preferredLanguage(header) {
  let best,
    weight = 0
  for (const item of (header ?? '').split(',')) {
    const [tag, q = '1'] = item.trim().split(/\s*;\s*q=/i)
    const lang = base(tag)
    if (supported(lang) && Number(q) > weight && Number(q) <= 1) {
      best = lang
      weight = Number(q)
    }
  }
  return best ?? language()
}

export function localized(handler) {
  return (req, res) => {
    const lang = preferredLanguage(req.headers['accept-language'])
    res.setHeader('Content-Language', lang)
    return context.run(lang, handler, req, res)
  }
}

// Strip just the global option. Leave all other values and '--' untouched
// for each command's strict parser, including tasks containing '--lang'.
export async function runCLI(args, main) {
  const { tokens } = parseArgs({ args, options: { lang: { type: 'string' } }, strict: false, tokens: true })
  const flags = tokens.filter((token) => token.kind === 'option' && token.name === 'lang')
  if (!flags.length) return main(args)
  const [flag] = flags
  if (flags.length > 1 || !supported(flag.value))
    throw Error(t('--lang は ja または en を1回指定してください', 'Use --lang once with ja or en.'))
  const rest = [...args]
  rest.splice(flag.index, flag.inlineValue ? 1 : 2)
  process.env.THUMBSIM_LANG = flag.value
  return main(rest)
}
