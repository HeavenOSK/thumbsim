// Ship the built app as a double-clickable local HTML alongside the CLI build.
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
const dist = resolve(import.meta.dirname, '../dist')
const get = (file) => readFile(resolve(dist, file), 'utf8')
const page = await get('index.html')
const script = page.match(/<script [^>]*src="\/(assets\/[^"]+\.js)"[^>]*><\/script>/)
const style = page.match(/<link [^>]*href="\/(assets\/[^"]+\.css)"[^>]*>/)
if (!script || !style) throw Error('Expected a single script and stylesheet')
const code = (await get(script[1])).replace(/<\/script/gi, '<\\/script')
const css = await get(style[1])
const license = await readFile(resolve(dist, '../LICENSE'), 'utf8')
await writeFile(resolve(dist, 'LICENSE'), license)
const notices = license + '\n' + (await get('licenses.md'))
const html =
  page
    .replace(script[0], () => '<script type="module">' + code + '</script>')
    .replace(style[0], () => '<style>' + css + '</style>') +
  '\n<!--\n' +
  notices.replaceAll('--', '- -') +
  '\n-->\n'
await writeFile(resolve(dist, 'Thumbsim.html'), html)
