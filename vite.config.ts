import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version: string }

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_')

  if (Object.entries(env).some(([name,value]) => value && (/KEY|TOKEN|SECRET|PASSWORD/i.test(name) || /gsk_[a-zA-Z0-9]+/.test(value)))) {
    throw new Error('Client configuration must never contain credentials. Use Worker secrets.')
  }
  return {
    envPrefix: ['VITE_AI_URL','VITE_AI_TIMEOUT_MS','VITE_VOICE_TIMEOUT_MS','VITE_RECORDER_STOP_MS','VITE_CONTACT_EMAIL','VITE_PRIVACY_URL'],
    // The version shown in Settings; android/app/build.gradle reads the same package.json.
    define: { __PHONE_DEBUG__: JSON.stringify(process.env.npm_lifecycle_event === 'android:apk' || mode === 'development'), __APP_VERSION__: JSON.stringify(pkg.version) },
    build: {
      sourcemap: false,
      minify: true,
    },
    plugins: [react(), tailwindcss(), privacyPolicy(env)],
    resolve: {
      alias: { '@': path.resolve(import.meta.dirname, './src') },
    },
    // Dev server used by the preview panel (.claude/launch.json).
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      watch: { ignored: ['**/android/**'] },
    },
    preview: { host: '0.0.0.0', port: 3000 },
  }
})

/**
 * Builds dist/privacy-policy.html from legal/privacy-policy.html, filling in the
 * contact email from VITE_CONTACT_EMAIL. The same template is served by the AI
 * server at /privacy, so the hosted page and the app never disagree.
 */
function privacyPolicy(env: Record<string, string>): Plugin {
  const template = path.resolve(import.meta.dirname, 'legal/privacy-policy.html')
  return {
    name: 'actnote-privacy-policy',
    generateBundle() {
      const email = env.VITE_CONTACT_EMAIL?.trim()
      const contact = email ? `<a href="mailto:${email}"><strong>${email}</strong></a>` : 'the email address on the ActNote Google Play page'
      const html = fs.readFileSync(template, 'utf8').split('{{CONTACT}}').join(contact)
      this.emitFile({ type: 'asset', fileName: 'privacy-policy.html', source: html })
    },
  }
}
