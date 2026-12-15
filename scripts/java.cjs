// Finds a JDK for the Android build and keytool, so the npm scripts work from any
// terminal: JAVA_HOME if set, else a JDK 17+ under Program Files, else Android
// Studio's bundled one (jbr).
const fs = require('fs')
const path = require('path')

const exe = process.platform === 'win32' ? '.exe' : ''
const hasJava = (home) => home && fs.existsSync(path.join(home, 'bin', 'java' + exe))

function candidates() {
  const list = []
  if (process.env.JAVA_HOME) list.push(process.env.JAVA_HOME)
  if (process.platform === 'win32') {
    for (const base of ['C:/Program Files/Java', 'C:/Program Files/Eclipse Adoptium', 'C:/Program Files/Microsoft']) {
      if (!fs.existsSync(base)) continue
      const jdks = fs
        .readdirSync(base)
        .filter((d) => /^jdk-?(1[7-9]|2\d)/i.test(d))
        .sort()
        .reverse()
      list.push(...jdks.map((d) => path.join(base, d)))
    }
    for (const studio of ['C:/Program Files/Android/Android Studio', 'D:/Android studio', 'D:/Android Studio']) list.push(path.join(studio, 'jbr'))
  } else {
    list.push('/Applications/Android Studio.app/Contents/jbr/Contents/Home', '/opt/android-studio/jbr')
  }
  return list
}

/** The JDK folder to use, or null. */
function findJavaHome() {
  return candidates().find(hasJava) ?? null
}

function keytoolPath() {
  const home = findJavaHome()
  return home ? path.join(home, 'bin', 'keytool' + exe) : 'keytool'
}

module.exports = { findJavaHome, keytoolPath }
