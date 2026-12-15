// Runs the Android Gradle wrapper the same way on Windows, macOS and Linux:
//   node scripts/gradle.cjs assembleDebug
// (npm scripts can't call `gradlew` directly: Windows shells don't look in the
// current folder, and macOS/Linux need ./gradlew.)

const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const { findJavaHome } = require('./java.cjs')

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
const javaHome = findJavaHome()
if (!javaHome) console.warn('! No JDK found. Install JDK 21 or set JAVA_HOME, or the build will fail.')

// Run it by its bare name from inside android/, so spaces in the project path
// (like "nightnote 1") can't break the Windows command line.
// The explicit ".\" matters: some Windows setups don't run programs from the current folder.
const command = windows ? '.\\gradlew.bat' : './gradlew'
const result = spawnSync(command, [...tasks, '--console=plain'], { cwd: androidDir, stdio: 'inherit', shell: windows, env: javaHome ? { ...process.env, JAVA_HOME: javaHome } : process.env })
process.exit(result.status ?? 1)
