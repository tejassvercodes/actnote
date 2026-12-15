// Runs after `npm run release`: confirms the Play Store bundle exists and is signed
// with your upload key, and prints what to upload.
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const { keytoolPath } = require('./java.cjs')

const root = path.join(__dirname, '..')
const aab = path.join(root, 'android', 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab')
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

if (!fs.existsSync(aab)) {
  console.error('✖ No release bundle at android/app/build/outputs/bundle/release/app-release.aab')
  process.exit(1)
}

const cert = spawnSync(keytoolPath(), ['-printcert', '-jarfile', aab], { encoding: 'utf8' })
const out = `${cert.stdout || ''}${cert.stderr || ''}`
const sha = /SHA256:\s*([0-9A-F:]+)/i.exec(out)?.[1]
if (!sha || /not a signed jar/i.test(out)) {
  console.error('✖ The bundle is NOT signed. Run `npm run android:keygen` once, then `npm run release` again.')
  process.exit(1)
}
const owner = /Owner:\s*(.+)/.exec(out)?.[1]?.trim()
const parts = version.split('.').map(Number)
const sizeMb = (fs.statSync(aab).size / 1024 / 1024).toFixed(1)

console.log('\n✓ Release bundle ready for Google Play')
console.log(`  File:         ${path.relative(root, aab)} (${sizeMb} MB)`)
console.log(`  Version:      ${version} (versionCode ${parts[0] * 10000 + parts[1] * 100 + parts[2]})`)
console.log(`  Signed by:    ${owner}`)
console.log(`  Upload key SHA-256: ${sha}`)
console.log('\n  Next time: raise "version" in package.json first (e.g. 1.0.1), or Play will reject the upload.\n')
