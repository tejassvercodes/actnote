// Runs before every Play Store build (`npm run release`) and stops it if anything
// would ship wrong: a key inside the app, a missing release setting, a dev-only
// value, or leftover dev code. Every problem is listed at once.
//
// Test builds (`npm run android:apk`) don't run this, so AI keeps working on your
// own phone with the key in .env.local.

const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const dist = path.join(root, 'dist')
const problems = []
const fail = (msg) => problems.push(msg)

const isLocal = (url) => /^https?:\/\/(localhost|127\.|10\.|192\.168\.|\[::1\])/i.test(url)
const isHttps = (url) => /^https:\/\/[^\s/]+\.[^\s/]+/i.test(url)

async function main() {
  const { loadEnv } = await import('vite')
  const env = loadEnv('production', root, 'VITE_')

  // ── Settings for the release ──
  if (env.VITE_GROQ_API_KEY?.trim()) {
    fail('VITE_GROQ_API_KEY is set. Anyone can pull a key out of a published app.\n    Remove it from .env.local / .env.production (test builds can keep using it via `npm run android:apk`).')
  }
  const aiUrl = env.VITE_AI_URL?.trim() || ''
  if (!aiUrl) fail('VITE_AI_URL is not set. Without your AI server the store app plans on-device only.\n    Put the Worker URL in .env.production (see .env.example).')
  else if (!isHttps(aiUrl) || isLocal(aiUrl)) fail(`VITE_AI_URL must be a public https address, not "${aiUrl}".`)

  const email = env.VITE_CONTACT_EMAIL?.trim() || ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('VITE_CONTACT_EMAIL is missing or not an email address. Google Play shows it to users; set it in .env.production.')

  const privacyUrl = env.VITE_PRIVACY_URL?.trim() || ''
  if (!isHttps(privacyUrl) || isLocal(privacyUrl)) fail('VITE_PRIVACY_URL must be the public https address of your privacy policy. Set it in .env.production.')

  // ── The live server and policy page must actually answer ──
  const reach = async (url) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
      return { ok: res.ok, status: res.status, body: await res.text() }
    } catch (e) {
      return { ok: false, status: 0, body: String(e?.cause?.code || e?.message || e) }
    }
  }
  if (aiUrl && isHttps(aiUrl) && !isLocal(aiUrl)) {
    const health = await reach(`${aiUrl.replace(/\/+$/, '')}/health`)
    let ok = false
    try {
      ok = health.ok && JSON.parse(health.body).ok === true
    } catch {}
    if (!ok) fail(`The AI server at ${aiUrl} is not ready (${health.status ? 'HTTP ' + health.status : health.body}).\n    Deploy it with \`npm run server:deploy\` and set its key with \`npm run server:key\`.`)
  }
  if (privacyUrl && isHttps(privacyUrl) && !isLocal(privacyUrl)) {
    const page = await reach(privacyUrl)
    if (!page.ok) fail(`The privacy policy at ${privacyUrl} does not load (${page.status ? 'HTTP ' + page.status : page.body}).`)
    else if (email && !page.body.includes(email)) fail(`The privacy policy at ${privacyUrl} doesn't show ${email}. Redeploy the server with \`npm run server:deploy\`.`)
  }

  // ── Signing ──
  const androidDir = path.join(root, 'android')
  const propsFile = path.join(androidDir, 'keystore.properties')
  if (!fs.existsSync(propsFile)) fail('No signing key yet. Run `npm run android:keygen` once (it asks you for a password), then back up the two files it creates.')
  else {
    const store = /^storeFile=(.+)$/m.exec(fs.readFileSync(propsFile, 'utf8'))?.[1]?.trim()
    if (!store || !fs.existsSync(path.join(androidDir, store))) fail(`android/keystore.properties points to "${store}", which doesn't exist. Restore your backed-up key file into android/.`)
  }

  // ── The committed .env must never hold a secret ──
  const committed = fs.existsSync(path.join(root, '.env')) ? fs.readFileSync(path.join(root, '.env'), 'utf8') : ''
  if (/gsk_[A-Za-z0-9]{10,}/.test(committed) || /^\s*VITE_GROQ_API_KEY\s*=\s*\S/m.test(committed)) {
    fail('.env contains an API key. .env is committed to git: move the key to .env.local and revoke it at console.groq.com.')
  }

  // ── Version ──
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  if (!/^\d+\.\d{1,2}\.\d{1,2}$/.test(version)) fail(`package.json version "${version}" must look like 1.2.3 (minor and patch below 100), because the Android versionCode is built from it.`)

  // ── What actually went into the build ──
  const assets = path.join(dist, 'assets')
  if (!fs.existsSync(assets)) fail('dist/ is missing. Run the web build first (`npm run release` does this).')
  else {
    const js = fs.readdirSync(assets).filter((f) => f.endsWith('.js'))
    for (const file of js) {
      const code = fs.readFileSync(path.join(assets, file), 'utf8')
      if (/gsk_[A-Za-z0-9]{20,}/.test(code)) fail(`A Groq API key is compiled into dist/assets/${file}.`)
      if (code.includes('nn.debugClockOffsetMs')) fail(`Dev-only test clock is still in dist/assets/${file}. It must sit behind import.meta.env.DEV.`)
    }
  }
  const policy = path.join(dist, 'privacy-policy.html')
  if (!fs.existsSync(policy)) fail('dist/privacy-policy.html was not generated.')
  else if (fs.readFileSync(policy, 'utf8').includes('{{CONTACT}}')) fail('The privacy policy still has the {{CONTACT}} placeholder.')

  if (problems.length) {
    console.error(`\n✖ Release build stopped. ${problems.length} thing${problems.length === 1 ? '' : 's'} to fix:\n`)
    problems.forEach((p, i) => console.error(`  ${i + 1}. ${p}\n`))
    process.exit(1)
  }
  console.log(`✓ Release checks passed (v${version}, AI via ${aiUrl})`)
}

main().catch((e) => {
  console.error('✖ Release check crashed:', e)
  process.exit(1)
})
