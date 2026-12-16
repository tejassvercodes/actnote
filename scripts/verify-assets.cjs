// Fail the Android build if Capacitor packaged stale web assets or a direct AI credential.
// Compare bytes in the APK/AAB itself, with no extraction or payload logging.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const yauzl = require('yauzl')

const kind = process.argv[2]
if (!['apk', 'aab'].includes(kind)) throw Error('Expected apk or aab')
const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist')
const bundle = kind === 'aab'
const file = path.join(root, 'android/app/build/outputs', bundle ? 'bundle/release/app-release.aab' : 'apk/debug/app-debug.apk')
const prefix = (bundle ? 'base/' : '') + 'assets/public/'
const expected = new Set(['index.html', 'privacy-policy.html'])
for (const name of fs.readdirSync(path.join(dist, 'assets'))) expected.add('assets/' + name)
if (![...expected].some(name => name.endsWith('.js'))) throw Error('No application JavaScript found')
const blocked = /gsk_[a-zA-Z0-9]{15,}|BEGIN (RSA )?PRIVATE KEY|api\.groq\.com\/openai|VITE_GROQ_API_KEY/
const hash = createHash('sha256')
fs.createReadStream(file).on('data', chunk => hash.update(chunk)).on('end', () => console.log(kind, 'SHA-256', hash.digest('hex')))
yauzl.open(file, {lazyEntries:true}, (error, zip) => {
  if (error) throw error
  zip.on('entry', entry => {
    const name = entry.fileName
    const relative = name.startsWith(prefix) ? name.slice(prefix.length) : ''
    if (!expected.has(relative) && !/\.(js|html|json|dex|xml|txt)$/.test(name)) return zip.readEntry()
    if (relative.startsWith('assets/') && !expected.has(relative)) throw Error('Unexpected web asset')
    zip.openReadStream(entry,(err, stream) => {
      if (err) throw err
      const chunks = []
      stream.on('data', part => chunks.push(part))
      stream.on('end', () => {
        const bytes = Buffer.concat(chunks)
        if (blocked.test(bytes.toString('latin1'))) throw Error('Credential or direct endpoint indicator in packaged app')
        if (expected.delete(relative) && !fs.readFileSync(path.join(dist,relative)).equals(bytes)) {
          throw Error('Packaged web assets differ from dist')
        }
        zip.readEntry()
      })
    })
  })
  zip.on('end', () => {
    if (expected.size) throw Error('Missing current web assets')
    console.log('Packaged web assets match dist. Credential pattern scan passed.')
  })
  zip.readEntry()
})
