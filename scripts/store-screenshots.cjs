// Takes the Google Play phone screenshots (1080 × 2160 PNG) and the feature graphic
// (1024 × 500) from the running dev app,
// with realistic sample data, using headless Chrome or Edge.
//
//   npm run dev                  (in one terminal)
//   npm run store:screenshots    (in another)  → store/screenshots/*.png
//
// The "ready" shot makes one real AI call through your server.

const { spawn } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const APP = process.env.APP_URL || 'http://localhost:3000/'
const OUT = path.join(__dirname, '..', 'store', 'screenshots')
const PORT = 9444
const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
]

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const key = (offsetDays) => {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** Clock offset that makes the app think it is HH:MM on (today + dayShift). */
const clockAt = (h, m, dayShift = 0) => {
  const t = new Date()
  t.setDate(t.getDate() + dayShift)
  t.setHours(h, m, 0, 0)
  return t.getTime() - Date.now()
}

let n = 0
const id = () => `s${++n}-${Math.random().toString(36).slice(2, 7)}`
const task = (text, priority, minutes, done = false, extra = {}) => ({ id: id(), text, priority, minutes, done, source: 'ai', carried: 0, ...extra })

/** Five weeks of believable history: mostly good days, a couple of misses. */
function history() {
  const days = {}
  const pattern = [1, 1, 0.5, 1, 1, 0, 1, 1, 1, 0.5, 1, 1, 1, 0, 1, 1, 0.5, 1, 1, 1, 1, 0.5, 1, 1, 1, 1, 1, 0.5, 1, 0.5, 1, 0.5, 1, 1]
  pattern.forEach((rate, i) => {
    const offset = -(pattern.length - i)
    const names = ['Finish the lab report draft', 'Call the bank about the card', 'Gym', 'Read 20 pages', 'Reply to Arjun']
    const tasks = names.slice(0, 4).map((t, j) => task(t, j === 0 ? 'high' : j < 3 ? 'medium' : 'low', [60, 10, 45, 30][j], rate === 1 ? true : rate === 0.5 ? j < 2 : false))
    days[key(offset)] = { date: key(offset), tasks, plannedAt: Date.now(), openedAt: Date.now(), capturedAt: Date.now(), carryResolved: true, focusMinutes: 0, ...(rate === 1 ? { completedAt: Date.now() } : {}) }
  })
  return days
}

const base = (overrides) => ({ version: 2, parked: [], draft: '', freezes: 1, frozenDates: [], lastFreezeAwardStreak: 35, badges: {}, onboarded: true, ...overrides, settings: { captureOpensAt: '18:00', daytimeLock: true, reminderOn: true, reminderTime: '21:30', morningOn: true, morningTime: '07:30', middayNudge: true, inputMode: 'Voice', theme: 'dark', aiEnabled: true, ...(overrides.settings || {}) } })

/** Timestamp for HH:MM yesterday evening, as the app's own clock sees it. */
const lastNight = (h, m) => Date.now() + clockAt(h, m, -1)

const todayPlan = () => {
  const tasks = [
    task('Submit the internship form', 'high', 30, false, { when: 'by 5 PM', note: 'Keep the portal tab open while you fill it' }),
    task('Call mom', 'medium', 10, true, { when: 'morning' }),
    task('Outline the physics lab report', 'medium', 45, false, { when: 'due Fri' }),
    task('Go to the gym', 'medium', 60, false, { when: 'evening' }),
    task('Read a few pages of the new book', 'low', 20),
  ]
  return { date: key(0), tasks, headline: 'Form first, then gym', thought: 'tomorrow i HAVE to submit the internship form before 5, call mom in the morning, lab report outline, gym in the evening, maybe read a bit. stressed about results', quote: 'i HAVE to submit the internship form before 5', oneThingId: tasks[0].id, plannedAt: lastNight(22, 47), capturedAt: lastNight(22, 47), focusMinutes: 0, letGo: ['Results come out whether you worry tonight or not. The form tomorrow is the part you control.'], noteToSelf: 'You got this. Form first, coffee second.' }
}

const SHOTS = [
  {
    name: '01-sealed-message',
    clock: clockAt(7, 40),
    state: () => base({ days: { ...history(), [key(0)]: { ...todayPlan(), openedAt: undefined } } }),
  },
  {
    name: '02-opened-message',
    clock: clockAt(7, 41),
    state: () => base({ days: { ...history(), [key(0)]: { ...todayPlan(), openedAt: undefined } } }),
    act: `document.querySelector('[aria-label="Open last night’s message"]')?.click() ?? [...document.querySelectorAll('button')].find((b) => /seal/i.test(b.innerText))?.click(); await wait(1600)`,
  },
  {
    name: '03-night-dump',
    clock: clockAt(22, 10),
    state: () => base({ days: { ...history(), [key(0)]: { ...todayPlan(), openedAt: Date.now() - 3e7 } }, draft: 'submit the scholarship essay by friday, text Arjun about the trip, dentist thursday 4pm, gym. kinda anxious about the presentation' }),
    act: `[...document.querySelectorAll('nav button')].find((b) => b.innerText.includes('Night')).click(); await wait(800)`,
  },
  {
    name: '04-plan-ready',
    clock: clockAt(22, 12),
    state: () => base({ days: { ...history(), [key(0)]: { ...todayPlan(), openedAt: Date.now() - 3e7 } }, draft: 'submit the scholarship essay by friday, text Arjun about the trip, dentist thursday 4pm, gym in the evening. kinda anxious about the presentation' }),
    act: `[...document.querySelectorAll('nav button')].find((b) => b.innerText.includes('Night')).click(); await wait(800)
      ;[...document.querySelectorAll('button')].find((b) => b.innerText.includes('Generate')).click()
      for (let i = 0; i < 80 && !document.querySelector('[role=dialog]'); i++) await wait(500)
      await wait(800)`,
  },
  {
    name: '05-today',
    clock: clockAt(11, 5),
    state: () => base({ days: { ...history(), [key(0)]: { ...todayPlan(), openedAt: Date.now() - 1e7 } } }),
    act: `[...document.querySelectorAll('nav button')].find((b) => b.innerText.includes('Today')).click(); await wait(800)`,
  },
  {
    name: '06-progress',
    clock: clockAt(20, 30),
    state: () => base({ days: { ...history(), [key(0)]: { ...todayPlan(), openedAt: Date.now() - 1e7, tasks: todayPlan().tasks.map((t, i) => ({ ...t, done: i < 4 })) } }, coach: { text: 'You finish everything on days with 4 tasks or fewer. Keep tomorrow to your top 4.', week: key(0) } }),
    act: `[...document.querySelectorAll('nav button')].find((b) => b.innerText.includes('Progress')).click(); await wait(1200)`,
  },
]

async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((r, j) => {
    ws.addEventListener('open', r)
    ws.addEventListener('error', j)
  })
  let i = 0
  const pending = new Map()
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m)
      pending.delete(m.id)
    }
  })
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const my = ++i
      pending.set(my, resolve)
      ws.send(JSON.stringify({ id: my, method, params }))
    })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms)); ${expression} })()`, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'script error')
    return r.result?.result?.value
  }
  return { send, evaluate, close: () => ws.close() }
}

async function main() {
  const browser = BROWSERS.find((b) => fs.existsSync(b))
  if (!browser) throw new Error('Chrome or Edge not found')
  try {
    await fetch(APP)
  } catch {
    throw new Error(`The app isn't running at ${APP}. Start it with \`npm run dev\` first.`)
  }
  fs.mkdirSync(OUT, { recursive: true })
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'actnote-shots-'))
  const chrome = spawn(browser, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', 'about:blank'], { stdio: 'ignore' })
  try {
    let version
    for (let t = 0; t < 40 && !version; t++) {
      await wait(250)
      version = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.json()).catch(() => null)
    }
    const page = (await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json())).find((p) => p.type === 'page')
    const c = await cdp(page.webSocketDebuggerUrl)
    await c.send('Page.enable')
    // 360 × 720 CSS px at 3× = 1080 × 2160, which Google Play accepts (2:1).
    await c.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 720, deviceScaleFactor: 3, mobile: true })
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })

    for (const shot of SHOTS) {
      await c.send('Page.navigate', { url: APP })
      await wait(1500)
      await c.evaluate(`localStorage.clear(); localStorage.setItem('nightnote.v2', ${JSON.stringify(JSON.stringify(shot.state()))}); localStorage.setItem('nn.debugClockOffsetMs', '${shot.clock}'); return true`)
      await c.send('Page.reload')
      await wait(2200)
      await c.evaluate(`document.head.insertAdjacentHTML('beforeend', '<style>[class*=anim-],*{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}</style>'); await wait(300); return true`)
      if (shot.act) await c.evaluate(`${shot.act}; return true`)
      await wait(600)
      const { result } = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
      fs.writeFileSync(path.join(OUT, `${shot.name}.png`), Buffer.from(result.data, 'base64'))
      console.log('✓', shot.name)
    }
    await c.evaluate(`localStorage.clear(); return true`)

    // Feature graphic: 1024 × 500, built from store/feature-graphic.html and the screenshot above.
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 500, deviceScaleFactor: 1, mobile: false })
    await c.send('Page.navigate', { url: 'file:///' + path.join(__dirname, '..', 'store', 'feature-graphic.html').replace(/\\/g, '/') })
    await wait(1500)
    const fg = await c.send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(OUT, '..', 'feature-graphic.png'), Buffer.from(fg.result.data, 'base64'))
    console.log('✓ feature-graphic')
    c.close()
  } finally {
    chrome.kill()
  }
  console.log(`\nSaved to ${path.relative(process.cwd(), OUT)}`)
}

main().catch((e) => {
  console.error('✖', e.message)
  process.exit(1)
})
