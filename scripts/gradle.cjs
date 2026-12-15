// Runs the Android Gradle wrapper the same way on Windows, macOS and Linux:
//   node scripts/gradle.cjs assembleDebug
// (npm scripts can't call `gradlew` directly: Windows shells don't look in the
// current folder, and macOS/Linux need ./gradlew.)

const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const tasks = process.argv.slice(2)
if (!tasks.length) {
  console.error('Usage: node scripts/gradle.cjs <task> [more tasks]')
  process.exit(1)
}

const androidDir = path.join(__dirname, '..', 'android')
const windows = process.platform === 'win32'
const wrapper = path.join(androidDir, windows ? 'gradlew.bat' : 'gradlew')

if (!fs.existsSync(wrapper)) {
  console.error(`✖ ${wrapper} is missing. Run \`npx cap add android\` first.`)
  process.exit(1)
}
if (!process.env.JAVA_HOME) {
  console.warn('! JAVA_HOME is not set. If the build fails with a Java error, point JAVA_HOME at JDK 21.')
}

// Run it by its bare name from inside android/, so spaces in the project path
// (like "nightnote 1") can't break the Windows command line.
// The explicit ".\" matters: some Windows setups don't run programs from the current folder.
const command = windows ? '.\\gradlew.bat' : './gradlew'
const result = spawnSync(command, [...tasks, '--console=plain'], { cwd: androidDir, stdio: 'inherit', shell: windows })
process.exit(result.status ?? 1)
