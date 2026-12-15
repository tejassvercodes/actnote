// Push-to-talk voice capture: record a short clip in the WebView, send it to the
// AI server (POST /v1/transcribe), which asks Groq's Whisper for the words.
//
// No live words appear while speaking; the whole clip is written down once the
// user taps stop. The clip is never saved on the phone or on the server.

import { env } from '../config/env'
import { getAIMode, getInstallId, getProxyUrl } from '../config/aiConfig'

/** The longest clip. The server refuses anything much longer. */
export const MAX_CLIP_MS = 120_000
/** When to warn that the clip is about to stop on its own. */
export const WARN_CLIP_MS = 105_000
/** Shorter than this is a mis-tap; it is dropped without sending anything. */
export const MIN_CLIP_MS = 1_000

/** Speech at this rate is clear for Whisper and keeps a 2-minute clip under half a megabyte. */
const BITS_PER_SECOND = 32_000

export class WhisperError extends Error {
  constructor(
    message: string,
    /** PERMISSION: the user said no to the mic. Others mean "use the on-device recognizer instead". */
    readonly code: 'PERMISSION' | 'UNSUPPORTED' | 'OFFLINE' | 'NO_AI' | 'RATE_LIMIT' | 'SERVER' | 'NETWORK',
  ) {
    super(message)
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

  get recording(): boolean {
    return this.recorder?.state === 'recording'
  }

  async start(): Promise<void> {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
    } catch (e: any) {
      const denied = e?.name === 'NotAllowedError' || e?.name === 'SecurityError'
      throw new WhisperError(denied ? 'Microphone permission is off. Allow it in Android Settings › Apps › ActNote, or type instead.' : 'Couldn’t open the microphone.', denied ? 'PERMISSION' : 'UNSUPPORTED')
    }
    const mimeType = pickMimeType()
    try {
      this.recorder = new MediaRecorder(this.stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: BITS_PER_SECOND })
    } catch {
      this.release()
      throw new WhisperError('Recording isn’t supported here.', 'UNSUPPORTED')
    }
    this.chunks = []
    this.recorder.ondataavailable = (e) => e.data.size && this.chunks.push(e.data)
    this.recorder.start(1000)
    this.startedAt = performance.now()
  }

  elapsedMs(): number {
    return this.startedAt ? performance.now() - this.startedAt : 0
  }

  /** Stops and returns the clip, or null when it was too short to be anything. */
  async stop(): Promise<Clip | null> {
    const rec = this.recorder
    if (!rec) return null
    const durationMs = Math.round(this.elapsedMs())
    if (rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        rec.onstop = () => resolve()
        rec.stop()
      })
    }
    const blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' })
    this.release()
    if (durationMs < MIN_CLIP_MS || blob.size === 0) return null
    return { blob, durationMs: Math.min(durationMs, MAX_CLIP_MS) }
  }

  cancel() {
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

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), env.aiTimeoutMs)
  let res: Response
  try {
    res = await fetch(`${getProxyUrl()}/v1/transcribe`, { method: 'POST', headers: { 'X-Install-Id': getInstallId() }, body: form, signal: controller.signal })
  } catch (e: any) {
    throw new WhisperError(e?.name === 'AbortError' ? 'Writing it down took too long.' : 'No internet connection.', 'NETWORK')
  } finally {
    clearTimeout(timer)
  }
  const body: any = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status === 429) throw new WhisperError('You’ve recorded a lot in the last minute.', 'RATE_LIMIT')
    throw new WhisperError(body?.error?.message || `Server returned ${res.status}`, 'SERVER')
  }
  return typeof body?.text === 'string' ? body.text.trim() : ''
}
