export type Language = 'ja' | 'en'
const preference = 'thumbsim.lang'

export function isLanguage(value: unknown): value is Language {
  return value === 'ja' || value === 'en'
}

export function preferredLanguage(locales: readonly string[]): Language {
  for (const locale of locales) {
    const code = locale.toLowerCase().split(/[-_.]/)[0]
    if (isLanguage(code)) return code
  }
  return 'en'
}

function browserLanguage(): Language {
  const requested = new URLSearchParams(location.search).get('lang')
  if (isLanguage(requested)) return requested
  try {
    const saved = localStorage.getItem(preference)
    if (isLanguage(saved)) return saved
  } catch {
    // Standalone HTML may run with storage disabled.
  }
  return preferredLanguage(navigator.languages?.length ? navigator.languages : [navigator.language])
}

let current = typeof window === 'undefined' ? undefined : browserLanguage()

export function language(): Language {
  if (current) return current
  // CLI options are parsed after the shared validation modules are imported.
  const env = process.env
  return preferredLanguage([
    env.THUMBSIM_LANG ||
      env.LC_ALL ||
      env.LC_MESSAGES ||
      env.LANG ||
      Intl.DateTimeFormat().resolvedOptions().locale,
  ])
}

export function t(ja: string, en: string): string {
  return language() === 'ja' ? ja : en
}

export function selectLanguage(next: Language) {
  current = next
  try {
    localStorage.setItem(preference, next)
  } catch {
    // Switching still works for the lifetime of this document.
  }
  if (new URLSearchParams(location.search).has('lang')) {
    const url = new URL(location.href)
    url.searchParams.set('lang', next)
    try {
      history.replaceState(history.state, '', url)
    } catch {
      // Some browsers restrict URL changes on local files.
    }
  }
}
