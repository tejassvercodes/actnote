import { report, safeCode } from './diagnostics'
// Push-to-talk voice capture: record a short clip in the WebView, send it to the
// AI server (POST /v1/transcribe), which asks Groq's Whisper for the words.
//
// No live words appear while speaking; the whole clip is written down once the
// user taps stop. The clip is never saved on the phone or on the server.

import { env } from '../config/env'
import { getAIMode, getInstallId, getProxyUrl } from '../config/aiConfig'

/** The longest clip. The server refuses anything much longer. */
export const MAX_CLIP_MS = env.voice.maxMs
/** When to warn that the clip is about to stop on its own. */
export const WARN_CLIP_MS = env.voice.warnMs
/** Shorter than this is a mis-tap; it is dropped without sending anything. */
export const MIN_CLIP_MS = env.voice.minMs

/** Speech at this rate is clear for Whisper and keeps a 2-minute clip under half a megabyte. */
const BITS_PER_SECOND = env.voice.bitsPerSecond

export class WhisperError extends Error {
  constructor(
    message: string,
    /** PERMISSION: the user said no to the mic. Others mean "use the on-device recognizer instead". */
    readonly code: string,
    readonly status = 0,
  ) {
    super(message)
    report('voice', code, status)
  }
}

function pickMimeType(): string {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
  return types.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(t)) ?? ''
}

export function canRecord(): boolean {
  return typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)
}

/**
 * Why Whisper can't be used right now, or null if it can. Checked before every
 * recording, so the app switches to the on-device recognizer without wasting a clip.
 */
export function whisperUnavailable(): WhisperError | null {
  if (!canRecord()) return new WhisperError('Recording isn’t supported here.', 'UNSUPPORTED')
  if (getAIMode() !== 'proxy') return new WhisperError('AI is off.', 'NO_AI')
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return new WhisperError('You’re offline.', 'OFFLINE')
  return null
}

export interface Clip {
  blob: Blob
  durationMs: number
}

/** One push-to-talk recording. start() → stop() gives the clip; cancel() throws it away. */
export class ClipRecorder {
  private stream: MediaStream | null = null
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private startedAt = 0
  private failed = false
  private cancelled = false

  get recording(): boolean {
    return this.recorder?.state === 'recording'
  }

  async start(): Promise<void> {
    report('voice', 'START')
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (this.cancelled) { this.release(); return }
    } catch (e: any) {
      const denied = e?.name === 'NotAllowedError' || e?.name === 'SecurityError'
      throw new WhisperError(denied ? 'Microphone permission is off. Allow it in Android Settings › Apps › ActNote, or type instead.' : 'Couldn’t open the microphone.', denied ? 'PERMISSION' : e?.name === 'NotReadableError' ? 'BUSY_MIC' : e?.name === 'OverconstrainedError' ? 'CONSTRAINT' : 'UNSUPPORTED')
    }
    const mimeType = pickMimeType()
    try {
      this.recorder = new MediaRecorder(this.stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: BITS_PER_SECOND })
      this.recorder.ondataavailable = (e) => {
        if (!this.cancelled && e.data.size) this.chunks.push(e.data)
      }
      this.recorder.onerror = () => {
        this.failed = true
        this.stream?.getTracks().forEach(t => t.stop())
      }
      this.recorder.start()
      this.startedAt = performance.now()
      report('voice', 'RECORDING')
    } catch {
      this.release()
      throw new WhisperError('Could not start recording.', 'UNSUPPORTED')
    }
  }

  elapsedMs(): number {
    return this.startedAt ? performance.now() - this.startedAt : 0
  }

  /** Stops and returns the clip, or null when it was too short to be anything. */
  async stop(): Promise<Clip | null> {
    const rec = this.recorder
    if (!rec) return null
    const durationMs = Math.round(this.elapsedMs())
    try {
      if (rec.state !== 'inactive') {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new WhisperError('Recorder took too long.', 'STOP')), env.recorderStopMs)
          rec.onstop = () => { clearTimeout(timer); resolve() }
          try { rec.stop() } catch { clearTimeout(timer); reject(new WhisperError('Recorder stopped.', 'STOP')) }
        })
      }
      if (this.failed) throw new WhisperError('Recording interrupted.', 'STOP')
      if (durationMs < MIN_CLIP_MS) { report('voice', 'SHORT'); return null }
      const type = (rec.mimeType || this.chunks[0]?.type || 'audio/webm').split(';')[0]
      const blob = new Blob(this.chunks, { type })
      if (!blob.size) throw new WhisperError('Empty recording.', 'EMPTY_CLIP')
      if (type.includes('webm')) {
        const head = new Uint8Array(await blob.slice(0,4).arrayBuffer())
        if (![26,69,223,163].every((b,i) => head[i] === b)) throw new WhisperError('Incomplete recording.', 'BAD_HEADER')
      }
      return { blob, durationMs: Math.min(durationMs, MAX_CLIP_MS) }
    } finally {
      this.release()
    }
  }

  cancel() {
    this.cancelled = true
    try {
      if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop()
    } catch {
      /* already stopped */
    }
    this.release()
  }

  private release() {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.recorder = null
    this.chunks = []
    this.startedAt = 0
  }
}

/** Sends a clip to the AI server and returns the words (empty when nothing was said). */
export async function transcribe(clip: Clip): Promise<string> {
  const unavailable = whisperUnavailable()
  if (unavailable && unavailable.code !== 'UNSUPPORTED') throw unavailable

  const form = new FormData()
  const ext = /mp4/.test(clip.blob.type) ? 'm4a' : /ogg/.test(clip.blob.type) ? 'ogg' : 'webm'
  form.append('audio', clip.blob, `clip.${ext}`)
  form.append('durationMs', String(clip.durationMs))

  report('voice', 'UPLOAD', 0, clip.blob.size)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), env.voiceTimeoutMs)
  let status = 0
  try {
    const res = await fetch(`${getProxyUrl()}/v1/transcribe`, { method: 'POST', headers: { 'X-Install-Id': getInstallId() }, body: form, signal: controller.signal })
    status = res.status
    const body = await res.json().catch(() => null)
    if (controller.signal.aborted) throw new WhisperError('Timed out.', 'TIMEOUT', status)
    if (!res.ok) throw new WhisperError('Voice service unavailable.', safeCode(body?.error?.code ?? `HTTP_${status}`), status)
    if (typeof body?.text !== 'string') throw new WhisperError('Invalid response.', 'BAD_RESPONSE', status)
    const text = body.text.trim()
    report('voice', text ? 'OK' : 'EMPTY', status, clip.blob.size)
    return text
  } catch (e) {
    if (e instanceof WhisperError) throw e
    throw new WhisperError('Could not connect.', controller.signal.aborted ? 'TIMEOUT' : 'NETWORK', status)
  } finally {
    clearTimeout(timer)
  }
}
