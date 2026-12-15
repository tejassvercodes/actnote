// Deploys the AI server (server/worker.ts) to Cloudflare.
//   npm run server:deploy
//
// The contact email on the hosted privacy page comes from VITE_CONTACT_EMAIL in
// .env.production, the same value the app uses, so the two can never differ.
// The Groq key is a Cloudflare secret, set once with `npm run server:key`.

const { spawnSync } = require('child_process')
const path = require('path')

async function main() {
  const root = path.join(__dirname, '..')
  const { loadEnv } = await import('vite')
  const env = loadEnv('production', root, 'VITE_')
  const email = env.VITE_CONTACT_EMAIL?.trim() || ''
  if (!email) console.warn('! VITE_CONTACT_EMAIL is not set in .env.production, so /privacy will not show an email yet.')

  const args = ['wrangler', 'deploy', '--config', 'server/wrangler.toml']
  if (email) args.push('--var', `CONTACT_EMAIL:${email}`)
  const result = spawnSync('npx', args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } })
  process.exit(result.status ?? 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
