import { boundedBody } from './body'
// POST /v1/transcribe: a push-to-talk clip in, the words out.
//
// The app records a short clip (webm/opus) and sends it here as multipart form data:
//   audio        the clip
//   durationMs   how long the user held the mic, as the phone measured it
// The server checks the clip, hands it to Groq's Whisper with the key the app never
// sees, drops the phrases Whisper is known to invent on silence, and returns { text }.
//
// Privacy: the audio and the words are never logged or stored. Only the status,
// the clip length and how long it took are.

export interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface TranscribeEnv {
  GROQ_API_KEY: string
  WHISPER_ENDPOINT: string
  WHISPER_MODEL: string
  WHISPER_FALLBACK_MODEL?: string
  AI_TIMEOUT_MS: string
  VOICE_MAX_BYTES: string
  VOICE_MAX_MS: string
  VOICE_LIMITER?: RateLimit
  IP_LIMITER?: RateLimit
}

/** Clips shorter than this are almost always a mis-tap, and Whisper invents words for them. */
export const MIN_CLIP_MS = 1000
/** The phone's own timer and the recorder can disagree by a moment. */
const DURATION_GRACE_MS = 5_000

const INSTALL_ID = /^[0-9a-f-]{36}$/i

/**
 * What Whisper is known to say when it hears silence, breathing or a tap on the
 * mic. Compared with punctuation and case stripped.
 */
const PHANTOMS = new Set(['', 'you', 'thank you', 'thanks', 'thank you very much', 'thanks for watching', 'thank you for watching', 'thank you so much for watching', 'thanks for watching and see you next time', 'please subscribe', 'subscribe', 'like and subscribe', 'bye', 'bye bye', 'okay', 'ok', 'so', 'hmm', 'um', 'uh', 'music', 'applause', 'silence', 'subtitles by the amaraorg community', 'subtitles by amaraorg'])

/** Sentences Whisper tacks on to the end of real speech that no one says into a planner. */
const TRAILING_PHANTOM = /(?:^|\s+)(?:(?:thanks|thank you)(?: so much)? for watching|(?:please )?(?:like and )?subscribe(?: to (?:my|the|our) channel)?|subtitles by the amara\.org community)[.!]*\s*$/i

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function isPhantom(text: string): boolean {
  return PHANTOMS.has(normalise(text))
}

/** The words to give back: phantom output becomes empty, a tacked-on "Thanks for watching" is cut. */
export function cleanTranscript(text: string): string {
  // Sound captions: "[Music]", "(bell rings)", "*cough*", "BELL RINGS".
  let out = text
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪[^♪]*♪?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (/^(?:bell rings|door slams|phone rings|background noise|birds chirping)[.!]?$/i.test(out)) return ''
  for (let i = 0; i < 3 && TRAILING_PHANTOM.test(out); i++) out = out.replace(TRAILING_PHANTOM, '').replace(/[,\s]+$/, '')
  return isPhantom(out) ? '' : out
}

interface Segment {
  text?: string
  no_speech_prob?: number
}

/**
 * Joins Whisper's segments, leaving out the ones it is itself sure were not speech.
 * Falls back to the plain text when there are no segments.
 */
export function transcriptFrom(body: { text?: unknown; segments?: unknown }): string {
  const segments = Array.isArray(body?.segments) ? (body.segments as Segment[]) : null
  if (segments?.length) {
    return segments
      .filter((s) => typeof s?.text === 'string' && !(Number(s.no_speech_prob) > 0.8 && isPhantom(s.text!)))
      .map((s) => s.text!.trim())
      .filter(Boolean)
      .join(' ')
  }
  return typeof body?.text === 'string' ? body.text : ''
}

export type ClipCheck = { ok: true; durationMs: number } | { ok: false; status: number; code: string; message: string }

/** Is this a clip the server should send on: audio, not empty, not too big, not too long? */
export function checkClip(file: unknown, durationField: unknown, env: Pick<TranscribeEnv, 'VOICE_MAX_BYTES' | 'VOICE_MAX_MS'>): ClipCheck {
  const maxBytes = Number(env.VOICE_MAX_BYTES) || 5_000_000
  const maxMs = Number(env.VOICE_MAX_MS) || 120_000
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, status: 400, code: 'NO_AUDIO', message: 'No recording was sent.' }
  if (file.type && !/^(audio|video)\/(webm|ogg|mp4|mpeg|m4a|wav|x-wav|aac)\b/i.test(file.type)) return { ok: false, status: 415, code: 'BAD_AUDIO', message: 'That recording format isn’t supported.' }
  if (file.size > maxBytes) return { ok: false, status: 413, code: 'TOO_LARGE', message: 'That recording is too large.' }
  const durationMs = Number(durationField)
  if (!Number.isFinite(durationMs) || durationMs <= 0) return { ok: false, status: 400, code: 'NO_DURATION', message: 'The recording length is missing.' }
  if (durationMs > maxMs + DURATION_GRACE_MS) return { ok: false, status: 413, code: 'TOO_LONG', message: 'Recordings can be up to two minutes.' }
  if (durationMs < MIN_CLIP_MS) return { ok: false, status: 400, code: 'TOO_SHORT', message: 'That was too short to hear.' }
  return { ok: true, durationMs }
}

type Json = (status: number, body: unknown) => Response

/**
 * Handles one transcription request. `send` posts to Groq (fetch in production, a
 * stand-in in tests); `json` builds the response with the caller's CORS headers.
 */
export async function handleTranscribe(request: Request, env: TranscribeEnv, json: Json, send: typeof fetch = fetch): Promise<Response> {
  const started = Date.now()
  let clipMs = 0
  const log = (status: number) => console.log(JSON.stringify({ task: 'transcribe', status, clipMs, ms: Date.now() - started }))
  const fail = (status: number, code: string, message: string) => {
    log(status)
    return json(status, { error: { code, message } })
  }

  const installId = request.headers.get('X-Install-Id') ?? ''
  if (!INSTALL_ID.test(installId)) return fail(400, 'NO_INSTALL_ID', 'Missing app install ID.')
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const [byInstall, byIp] = await Promise.all([env.VOICE_LIMITER?.limit({ key: installId }), env.IP_LIMITER?.limit({ key: ip })])
  if (byInstall?.success === false || byIp?.success === false) return fail(429, byIp?.success === false ? 'IP_LIMIT' : 'RATE_LIMIT', 'Too many recordings in a minute. Try again shortly.')

  // Refuse an oversized upload before reading it.
  const maxBytes = Number(env.VOICE_MAX_BYTES) || 5_000_000
  if (Number(request.headers.get('Content-Length')) > maxBytes + 64_000) return fail(413, 'TOO_LARGE', 'That recording is too large.')

  let form: FormData
  try {
    const bounded = await boundedBody(request,maxBytes + 64_000)
    if (!bounded) return fail(413,'TOO_LARGE','That recording is too large.')
    form = await bounded.formData()
  } catch {
    return fail(400, 'BAD_FORM', 'Send the recording as form data.')
  }
  const file = form.get('audio')
  const check = checkClip(file, form.get('durationMs'), env)
  if (!check.ok) return fail(check.status, check.code, check.message)
  clipMs = check.durationMs

  if (!env.GROQ_API_KEY) return fail(500, 'NOT_CONFIGURED', 'The AI server has no Groq key yet.')

  const audio = file as Blob
  const name = `clip.${/mp4|m4a|aac/i.test(audio.type) ? 'm4a' : /ogg/i.test(audio.type) ? 'ogg' : /wav/i.test(audio.type) ? 'wav' : 'webm'}`
  // Groq's speech service has brief hiccups: try the main model, then a second one, before giving up.
  const models = [...new Set([env.WHISPER_MODEL, env.WHISPER_FALLBACK_MODEL || 'whisper-large-v3'].filter(Boolean))]
  const deadline = started + (Number(env.AI_TIMEOUT_MS) || 30_000)
  let body: any
  let res: Response | undefined
  let upstream = 0
  for (const model of models) {
    const upload = new FormData()
    upload.append('file', audio, name)
    upload.append('model', model)
    upload.append('language', 'en')
    upload.append('temperature', '0')
    upload.append('response_format', 'verbose_json')
    const left = deadline - Date.now()
    if (model !== models[0] && left < 2_000) break
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), left)
    try {
      res = await send(env.WHISPER_ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` }, body: upload, signal: controller.signal })
      upstream = res.status
      if (res.ok) body = await res.json().catch(() => null)
      // Timed out while reading the answer: the same as no answer.
      if (controller.signal.aborted) {
        upstream = 504
        res = undefined
      }
    } catch (e: any) {
      upstream = controller.signal.aborted ? 504 : 599
      res = undefined
    } finally {
      clearTimeout(timer)
    }
    if (res?.ok && body) break
    // The clip itself or the key is the problem: another model will not help.
    if (res && [400, 401, 403, 413, 415, 422].includes(res.status)) break
    console.log(JSON.stringify({ task: 'transcribe', retry: model, upstream }))
  }

  if (!res) return fail(504, upstream === 504 ? 'UPSTREAM_TIMEOUT' : 'NETWORK', upstream === 504 ? 'Transcription took too long.' : 'Couldn’t reach the transcription service.')
  if (!res.ok) {
    console.log(JSON.stringify({ task: 'transcribe', upstream }))
    if (res.status === 400 || res.status === 415 || res.status === 422) return fail(502, 'UPSTREAM_AUDIO', 'Audio request rejected.')
    if (res.status === 429) return fail(503, 'BUSY', 'Transcription is busy right now. Try again shortly.')
    if (res.status === 401 || res.status === 403) return fail(500, 'NOT_CONFIGURED', 'The AI server’s Groq key isn’t working.')
    return fail(502, 'UPSTREAM', 'The transcription service had a problem.')
  }
  if (typeof body?.text !== 'string' && !Array.isArray(body?.segments)) return fail(502, 'BAD_RESPONSE', 'The transcription service had a problem.')

  const text = cleanTranscript(transcriptFrom(body))
  log(200)
  return json(200, { text })
}
