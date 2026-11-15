import { Capacitor } from '@capacitor/core'
import { SpeechRecognition } from '@capacitor-community/speech-recognition'

export interface VoiceListeners {
  onStart: () => void
  /** `isFinal` text should be appended to the note; interim text is a live preview. */
  onResult: (transcript: string, isFinal: boolean) => void
  onError: (message: string) => void
  onEnd: () => void
}

/**
 * Speech-to-text. Uses Android's native recognizer inside the app and the Web
 * Speech API in a browser.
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
      this.finishNative()
    }
  }

  // ── Native (Android) ──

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
        this.fail('Microphone permission is off. Allow it in Android Settings › Apps › NightNote, or type instead.')
        return
      }

      this.nativeHandles.push(
        await SpeechRecognition.addListener('partialResults', (data: { matches: string[] }) => {
          const text = data?.matches?.[0]
          if (text) {
            this.nativeLatest = text
            l.onResult(text, false)
          }
        }),
      )
      this.nativeHandles.push(
        await SpeechRecognition.addListener('listeningState', (data: { status: 'started' | 'stopped' }) => {
          if (data.status !== 'stopped') return
          const heardSomething = this.commitNative()
          // Android ends a session after a pause. Keep listening while the user
          // is still talking; stop once a whole session passes in silence.
          if (this.wanted && heardSomething) this.listenNative().catch(() => this.finishNative())
          else this.finishNative()
        }),
      )

      await this.listenNative()
      l.onStart()
    } catch (e) {
      console.warn('Native speech recognition failed', e)
      this.fail('Couldn’t start voice capture. Tap the mic to try again or type instead.')
    }
  }

  private listenNative() {
    this.nativeLatest = ''
    return SpeechRecognition.start({ language: navigator.language || 'en-US', maxResults: 1, partialResults: true, popup: false })
  }

  private commitNative(): boolean {
    const text = this.nativeLatest.trim()
    this.nativeLatest = ''
    if (text) this.listeners?.onResult(text, true)
    return Boolean(text)
  }

  private finishNative() {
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
    rec.lang = navigator.language || 'en-US'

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
