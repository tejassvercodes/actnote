// Creates ActNote's upload key for Google Play, once.
//   npm run android:keygen
//
// - Asks for a password with hidden typing (8+ characters). It is never shown or logged.
// - Writes android/actnote-upload.jks and android/keystore.properties. Both are
//   git-ignored; the build reads the second one to sign the release bundle.
// - Refuses to run if a key already exists, so it can never overwrite yours.
//
// Google Play App Signing holds the real app-signing key. This is only the upload
// key: if it is ever lost, Google can reset it, but it takes days, so back it up.

const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const readline = require('readline')
const { keytoolPath } = require('./java.cjs')

const androidDir = path.join(__dirname, '..', 'android')
const KEYSTORE = 'actnote-upload.jks'
const ALIAS = 'actnote'
const keystorePath = path.join(androidDir, KEYSTORE)
const propsPath = path.join(androidDir, 'keystore.properties')

/** Reads a password, showing one * per character. Backspace works; Ctrl+C cancels. */
function askHidden(question) {
  return new Promise((resolve) => {
    process.stdout.write(question)
    const stdin = process.stdin
    if (!stdin.isTTY) {
      // Not an interactive terminal: read one plain line.
      const rl = readline.createInterface({ input: stdin })
      rl.once('line', (line) => {
        rl.close()
        resolve(line)
      })
      return
    }
    let value = ''
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.removeListener('data', onData)
          process.stdout.write('\n')
          resolve(value)
          return
        }
        if (ch === '\u0003') {
          process.stdout.write('\nCancelled. No key was created.\n')
          process.exit(1)
        }
        if (ch === '\u0008' || ch === '\u007f') {
          if (value.length) {
            value = value.slice(0, -1)
            process.stdout.write('\b \b')
          }
          continue
        }
        if (ch >= ' ') {
          value += ch
          process.stdout.write('*')
        }
      }
    }
    stdin.on('data', onData)
  })
}

async function main() {
  if (fs.existsSync(keystorePath) || fs.existsSync(propsPath)) {
    console.log(`✓ An upload key already exists (android/${KEYSTORE}). Nothing changed.`)
    console.log('  Keep using it for every update. To start over on purpose, move both files somewhere safe first.')
    return
  }

  console.log('\nCreating the ActNote upload key.')
  console.log('Choose a password of 8+ characters (each character shows as *). Write it down somewhere safe:')
  console.log('you need it, and this exact key file, for every future update.\n')

  let password = ''
  for (;;) {
    password = await askHidden('Password: ')
    if (password.length < 8) {
      console.log('  At least 8 characters, please.')
      continue
    }
    if (/[\r\n=]/.test(password)) {
      console.log('  Please avoid "=" and line breaks.')
      continue
    }
    const again = await askHidden('Type it again: ')
    if (again === password) break
    console.log('  Those did not match. Try again.')
  }

  // The password reaches keytool through an environment variable, never the command line.
  const env = { ...process.env, ACTNOTE_KS_PASS: password }
  const result = spawnSync(
    keytoolPath(),
    ['-genkeypair', '-keystore', keystorePath, '-alias', ALIAS, '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-storetype', 'PKCS12', '-storepass:env', 'ACTNOTE_KS_PASS', '-keypass:env', 'ACTNOTE_KS_PASS', '-dname', 'CN=ActNote, O=ActNote, C=IN'],
    { env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' },
  )
  if (result.status !== 0) {
    console.error('✖ keytool failed:', (result.stderr || result.stdout || result.error?.message || '').trim())
    process.exit(1)
  }

  // Java properties format: backslashes and colons must be escaped.
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/:/g, '\\:')
  fs.writeFileSync(propsPath, `# ActNote release signing. Git-ignored: never share or commit this file.\nstoreFile=${KEYSTORE}\nkeyAlias=${ALIAS}\nstorePassword=${esc(password)}\nkeyPassword=${esc(password)}\n`, { mode: 0o600 })

  console.log(`\n✓ Upload key created: android/${KEYSTORE}`)
  console.log('✓ Build settings written: android/keystore.properties')
  console.log('\nBACK UP NOW: copy both files to two safe places (for example a USB drive and your')
  console.log('Google Drive), and store the password in your password manager.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
