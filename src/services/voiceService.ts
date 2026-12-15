import { Capacitor } from '@capacitor/core'
import { SpeechRecognition } from '@capacitor-community/speech-recognition'

export interface VoiceListeners {
  onStart: () => void
  /** `isFinal` text should be appended to the note; interim text is a live preview. */
  onResult: (transcript: string, isFinal: boolean) => void
  onError: (message: string) => void
  onEnd: () => void
}

/** How long to wait after a phrase ends for its final words to arrive. */
const FINAL_WORDS_GRACE_MS = 700
/** How often to check that the recognizer is still running. */
const WATCH_EVERY_MS = 500
/** Stop on our own after this much complete silence. */
const SILENCE_STOP_MS = 45_000

/**
 * The recognizer language. English speakers in India are recognised far better
 * as en-IN (accent, names, Hindi words in Hinglish) than as en-GB or en-US, which
 * phones there are often set to, so India's time zone switches English to en-IN.
 */
export function speechLanguage(): string {
  const lang = navigator.language || 'en-US'
  let zone = ''
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  } catch {
    /* no time zone info */
  }
  if (lang.toLowerCase().startsWith('en') && /^Asia\/(Kolkata|Calcutta)$/.test(zone)) return 'en-IN'
  return lang
}

/**
 * Speech-to-text. Uses Android's native recognizer inside the app and the Web
 * Speech API in a browser. Keeps listening across pauses until the user stops it.
 */
export class VoiceSession {
  private listeners: VoiceListeners | null = null
  private wanted = false
  private webRecognition: any = null
  private nativeLatest = ''
  private nativeHandles: { remove: () => Promise<void> }[] = []

  static isSupported(): boolean {
    if (Capacitor.isNativePlatform()) return true
    const w = window as any
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition)
  }

  async start(listeners: VoiceListeners): Promise<void> {
    await this.stop()
    this.listeners = listeners
    this.wanted = true
    if (Capacitor.isNativePlatform()) await this.startNative()
    else this.startWeb()
  }

  async stop(): Promise<void> {
    const wasWanted = this.wanted
    this.wanted = false
    if (this.webRecognition) {
      try {
        this.webRecognition.stop()
      } catch {
        /* already stopped */
      }
      this.webRecognition = null
    }
    if (Capacitor.isNativePlatform() && wasWanted) {
      try {
        await SpeechRecognition.stop()
      } catch {
        /* not running */
      }
      // The last words of the phrase arrive just after stopping.
      await new Promise((r) => setTimeout(r, FINAL_WORDS_GRACE_MS))
      this.finishNative()
    }
  }

  // ── Native (Android) ──
  //
  // Android's recognizer handles one phrase per session and ends it after a short
  // pause. Two traps in how the plugin reports that:
  //   1. "stopped" arrives when speech ends, BEFORE the final words of the phrase.
  //      Restarting right then cancels the recognizer and cuts those words off.
  //   2. A session that ends in silence or with an error tells the app nothing at all.
  // So each session is watched until the plugin says it is no longer listening, the
  // final words are given a moment to arrive, and only then does the next session
  // start. Listening continues until the user taps stop, or after a long silence.

  private session = 0
  private sessionEnding = false
  private lastSpeechAt = 0
  private watcher: ReturnType<typeof setInterval> | null = null

  private async startNative() {
    const l = this.listeners!
    try {
      const { available } = await SpeechRecognition.available()
      if (!available) {
        this.fail('Speech recognition isn’t available on this device. Type your thoughts instead.')
        return
      }
      let perm = await SpeechRecognition.checkPermissions()
      if (perm.speechRecognition !== 'granted') perm = await SpeechRecognition.requestPermissions()
      if (perm.speechRecognition !== 'granted') {
        this.fail('Microphone permission is off. Allow it in Android Settings › Apps › ActNote, or type instead.')
        return
      }

      this.nativeHandles.push(
        // Within one session each result is the whole phrase so far, ending with the final words.
        await SpeechRecognition.addListener('partialResults', (data: { matches: string[] }) => {
          const text = data?.matches?.[0]
          if (!text || !this.listeners) return
          this.nativeLatest = text
          this.lastSpeechAt = Date.now()
          l.onResult(text, false)
          // The final words of an ending phrase have arrived: no need to wait out the grace period.
          if (this.sessionEnding && this.endTimer) this.finishSession(this.session)
        }),
      )
      this.nativeHandles.push(
        await SpeechRecognition.addListener('listeningState', (data: { status: 'started' | 'stopped' }) => {
          if (data.status === 'started') this.lastSpeechAt = Date.now()
          else this.endSession(this.session, FINAL_WORDS_GRACE_MS)
        }),
      )

      this.lastSpeechAt = Date.now()
      await this.listenNative()
      l.onStart()
      this.watcher = setInterval(() => this.watchNative(), WATCH_EVERY_MS)
    } catch (e) {
      console.warn('Native speech recognition failed', e)
      this.fail('Couldn’t start voice capture. Tap the mic to try again or type instead.')
    }
  }

  private async listenNative(attempt = 0): Promise<void> {
    this.session += 1
    this.sessionEnding = false
    this.nativeLatest = ''
    try {
      await SpeechRecognition.start({ language: speechLanguage(), maxResults: 1, partialResults: true, popup: false })
    } catch (e) {
      // "Recognizer busy" right after the previous phrase: give it a moment.
      if (attempt < 3 && this.wanted) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)))
        return this.listenNative(attempt + 1)
      }
      throw e
    }
  }

  /** Notices sessions that ended without telling us (silence, errors) and stops after a long quiet spell. */
  private async watchNative() {
    if (!this.wanted) return
    if (Date.now() - this.lastSpeechAt > SILENCE_STOP_MS) {
      this.stop()
      return
    }
    if (this.sessionEnding) return
    try {
      const { listening } = await SpeechRecognition.isListening()
      if (!listening) this.endSession(this.session, FINAL_WORDS_GRACE_MS)
    } catch {
      /* ask again next tick */
    }
  }

  private endTimer: ReturnType<typeof setTimeout> | null = null

  /** Ends one phrase: waits for its final words (or the grace period), keeps them, and starts listening again. */
  private endSession(session: number, graceMs: number) {
    if (session !== this.session || this.sessionEnding) return
    this.sessionEnding = true
    this.endTimer = setTimeout(() => this.finishSession(session), graceMs)
  }

  private finishSession(session: number) {
    if (this.endTimer) clearTimeout(this.endTimer)
    this.endTimer = null
    if (session !== this.session) return
    this.commitNative()
    if (!this.wanted) return
    this.listenNative().catch(() => {
      this.listeners?.onError('Voice capture stopped. Tap the mic to carry on.')
      this.finishNative()
    })
  }

  private commitNative(): boolean {
    const text = this.nativeLatest.trim()
    this.nativeLatest = ''
    if (text) this.listeners?.onResult(text, true)
    return Boolean(text)
  }

  private finishNative() {
    if (this.watcher) clearInterval(this.watcher)
    if (this.endTimer) clearTimeout(this.endTimer)
    this.watcher = null
    this.endTimer = null
    this.session += 1
    this.commitNative()
    this.nativeHandles.forEach((h) => h.remove().catch(() => {}))
    this.nativeHandles = []
    const l = this.listeners
    this.listeners = null
    this.wanted = false
    l?.onEnd()
  }

  // ── Web ──

  private startWeb() {
    const l = this.listeners!
    const w = window as any
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
    if (!Ctor) {
      this.fail('Voice input isn’t supported in this browser. Type your thoughts instead.')
      return
    }
    const rec = new Ctor()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = speechLanguage()

    rec.onstart = () => l.onStart()
    rec.onresult = (event: any) => {
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const text = event.results[i][0].transcript
        if (event.results[i].isFinal) l.onResult(text.trim(), true)
        else interim += text
      }
      l.onResult(interim, false)
    }
    rec.onerror = (event: any) => {
      if (event.error === 'aborted' || event.error === 'no-speech') return
      const messages: Record<string, string> = {
        'not-allowed': 'Microphone access is blocked. Allow it in your browser settings, or type instead.',
        'service-not-allowed': 'Microphone access is blocked. Allow it in your browser settings, or type instead.',
        'audio-capture': 'No microphone was found.',
        network: 'Voice capture needs an internet connection.',
      }
      l.onError(messages[event.error] ?? 'Voice capture was interrupted. Tap the mic to try again.')
    }
    rec.onend = () => {
      if (this.webRecognition === rec) this.webRecognition = null
      this.wanted = false
      l.onEnd()
    }

    this.webRecognition = rec
    try {
      rec.start()
    } catch {
      this.fail('Couldn’t start voice capture. Tap the mic to try again.')
    }
  }

  private fail(message: string) {
    const l = this.listeners
    this.listeners = null
    this.wanted = false
    this.webRecognition = null
    this.nativeHandles.forEach((h) => h.remove().catch(() => {}))
    this.nativeHandles = []
    l?.onError(message)
    l?.onEnd()
  }
}
