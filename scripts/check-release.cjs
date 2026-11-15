// Stops a Play Store build from shipping with an AI key inside it.
// Anything compiled into the app can be pulled out of the APK, so a release
// must get its AI through VITE_AI_PROXY_URL (or ship with no key at all).
const fs = require('fs')
const path = require('path')

const assets = path.join(__dirname, '..', 'dist', 'assets')
const leaked = fs.existsSync(assets) ? fs.readdirSync(assets).filter((f) => f.endsWith('.js') && /gsk_[A-Za-z0-9]{20,}/.test(fs.readFileSync(path.join(assets, f), 'utf8'))) : []

if (leaked.length) {
  console.error('\n✖ Release build stopped: a Groq API key is compiled into the app (' + leaked.join(', ') + ').')
  console.error('  Remove VITE_GROQ_API_KEY from .env.local / .env.production and use VITE_AI_PROXY_URL instead.')
  console.error('  See PLAY_STORE.md, step 2. (Test builds with `npm run android:apk` are not affected.)\n')
  process.exit(1)
}
console.log('✓ No API key in the release bundle')
