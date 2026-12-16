// Cross-platform `gradlew assembleDebug` inside android/ (gradlew.bat on Windows, ./gradlew elsewhere).
// Usage: node scripts/android-build.mjs [--dry-run]
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const cwd = path.join(import.meta.dirname, '..', 'android')
const win = process.platform === 'win32'
const cmd = win ? 'gradlew.bat' : './gradlew'
const args = ['assembleDebug']

if (process.argv.includes('--dry-run')) {
  console.log(`[dry-run] (cd ${cwd}) ${cmd} ${args.join(' ')}`)
  process.exit(0)
}
const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: win })
if (r.error) {
  console.error(`gradle 실행 실패: ${r.error.message} (JDK 17 과 Android SDK 가 필요합니다)`)
  process.exit(1)
}
process.exit(r.status ?? 1)
