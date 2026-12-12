import { mkdir, realpath, symlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { t } from '../cli/i18n.mjs'

const source = await realpath(resolve(import.meta.dirname, '../skills/thumbsim'))
const parent = join(homedir(), '.agents', 'skills')
const dest = join(parent, 'thumbsim')
await mkdir(parent, { recursive: true })
try {
  await symlink(source, dest, 'dir')
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  if ((await realpath(dest).catch(() => undefined)) !== source) {
    console.error(
      t(
        '既存の Skill を保護するため登録を中止しました。',
        'The installation stopped to preserve an existing skill.',
      ),
      dest,
    )
    process.exit(1)
  }
}
console.log(dest, '→', source)
