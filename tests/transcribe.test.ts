// POST /v1/transcribe (server/transcribe.ts): limits, the phantom filter and rate limits,
// with Groq replaced by a stand-in so nothing leaves the machine.

import { describe, expect, it, vi } from 'vitest'
import { checkClip, cleanTranscript, handleTranscribe, isPhantom, transcriptFrom, type TranscribeEnv } from '../server/transcribe'

const INSTALL = '123e4567-e89b-42d3-a456-426614174000'

function makeEnv(over: Partial<TranscribeEnv> = {}): TranscribeEnv {
  return { GROQ_API_KEY: 'test-key', WHISPER_ENDPOINT: 'https://groq.test/audio/transcriptions', WHISPER_MODEL: 'whisper-large-v3-turbo', AI_TIMEOUT_MS: '30000', VOICE_MAX_BYTES: '5000000', VOICE_MAX_MS: '120000', ...over }
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function clip(bytes = 20_000, type = 'audio/webm;codecs=opus') {
  return new Blob([new Uint8Array(bytes)], { type })
}

function request({ audio = clip() as Blob | null, durationMs = '12000' as string | null, installId = INSTALL, headers = {} as Record<string, string> } = {}) {
  const form = new FormData()
  if (audio) form.append('audio', audio, 'clip.webm')
  if (durationMs !== null) form.append('durationMs', durationMs)
  return new Request('https://server.test/v1/transcribe', { method: 'POST', body: form, headers: { 'X-Install-Id': installId, ...headers } })
}

function groq(body: unknown, status = 200) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body), { status }))
}

const limiter = (success: boolean) => ({ limit: vi.fn(async () => ({ success })) })

async function call(req: Request, env = makeEnv(), send = groq({ text: 'Buy milk', segments: [{ text: ' Buy milk', no_speech_prob: 0.01 }] })) {
  const res = await handleTranscribe(req, env, json, send as unknown as typeof fetch)
  return { res, body: (await res.json()) as any, send }
}

describe('phantom filter', () => {
  it('treats the usual silence hallucinations as nothing', () => {
    for (const t of ['Thank you.', 'Thanks for watching!', 'thank you for watching', ' you ', '', '...', 'Bye.', 'Subtitles by the Amara.org community']) {
      expect(cleanTranscript(t)).toBe('')
    }
  })

  it('keeps real English actions including capitals and names', () => {
    expect(cleanTranscript('CALL PRIYA')).toBe('CALL PRIYA')
    expect(cleanTranscript('Rahul, Priya, gym.')).toBe('Rahul, Priya, gym.')
  })

  it('drops sound captions Whisper writes for noise', () => {
    for (const t of ['BELL RINGS', '[Music]', '(bell rings)', '*cough*', '♪ ♪', '[BLANK_AUDIO]']) expect(cleanTranscript(t)).toBe('')
    expect(cleanTranscript('Pay the EMI [Music] by Friday')).toBe('Pay the EMI by Friday')
    expect(cleanTranscript('EMI')).toBe('EMI')
    expect(cleanTranscript('Call HDFC about the EMI')).toBe('Call HDFC about the EMI')
  })

  it('keeps real speech, including a real "thank you" inside it', () => {
    expect(cleanTranscript('Call Rahul and say thank you for the gift.')).toBe('Call Rahul and say thank you for the gift.')
    expect(isPhantom('Kal subah gym jaana hai')).toBe(false)
  })

  it('cuts a tacked-on "Thanks for watching" from the end of real speech', () => {
    expect(cleanTranscript('Mummy ke liye dawai leni hai. Thanks for watching!')).toBe('Mummy ke liye dawai leni hai.')
    expect(cleanTranscript('Pay the bills. Please subscribe to my channel.')).toBe('Pay the bills.')
  })

  it('drops segments Whisper itself marks as not speech, when they are phantoms', () => {
    const body = { text: 'Pay rent. Thank you.', segments: [{ text: ' Pay rent.', no_speech_prob: 0.02 }, { text: ' Thank you.', no_speech_prob: 0.95 }] }
    expect(transcriptFrom(body)).toBe('Pay rent.')
    expect(transcriptFrom({ text: 'plain text' })).toBe('plain text')
  })
})

describe('clip limits', () => {
  const env = makeEnv()
  it('accepts a normal clip', () => {
    expect(checkClip(clip(), '12000', env)).toEqual({ ok: true, durationMs: 12000 })
  })
  it('refuses a missing or empty clip', () => {
    expect(checkClip(null, '12000', env)).toMatchObject({ ok: false, code: 'NO_AUDIO' })
    expect(checkClip(clip(0), '12000', env)).toMatchObject({ ok: false, code: 'NO_AUDIO' })
  })
  it('refuses more than 5 MB', () => {
    expect(checkClip(clip(5_000_001), '60000', env)).toMatchObject({ ok: false, status: 413, code: 'TOO_LARGE' })
  })
  it('refuses more than two minutes, with a little grace for timer drift', () => {
    expect(checkClip(clip(), '124000', env)).toMatchObject({ ok: true })
    expect(checkClip(clip(), '126000', env)).toMatchObject({ ok: false, status: 413, code: 'TOO_LONG' })
  })
  it('refuses clips under a second and a missing length', () => {
    expect(checkClip(clip(), '500', env)).toMatchObject({ ok: false, code: 'TOO_SHORT' })
    expect(checkClip(clip(), null, env)).toMatchObject({ ok: false, code: 'NO_DURATION' })
  })
  it('refuses things that are not audio', () => {
    expect(checkClip(clip(100, 'text/plain'), '12000', env)).toMatchObject({ ok: false, status: 415 })
  })
})

describe('POST /v1/transcribe', () => {
  it('sends the clip to Whisper with the key, model, English, no spelling prompt and temperature 0', async () => {
    const { res, body, send } = await call(request())
    expect(res.status).toBe(200)
    expect(body).toEqual({ text: 'Buy milk' })
    const [url, init] = send.mock.calls[0]
    expect(url).toBe('https://groq.test/audio/transcriptions')
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer test-key')
    const sent = init!.body as FormData
    expect(sent.get('model')).toBe('whisper-large-v3-turbo')
    expect(sent.get('language')).toBe('en')
    expect(sent.has('prompt')).toBe(false)
    expect(sent.get('temperature')).toBe('0')
    expect(sent.get('file')).toBeInstanceOf(Blob)
  })

  it('returns empty text for a phantom-only result', async () => {
    const { res, body } = await call(request(), makeEnv(), groq({ text: ' Thank you.', segments: [{ text: ' Thank you.', no_speech_prob: 0.4 }] }))
    expect(res.status).toBe(200)
    expect(body.text).toBe('')
  })

  it('needs an install ID', async () => {
    const { res, send } = await call(request({ installId: 'nope' }))
    expect(res.status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })

  it('rate-limits per phone and per network address before reading the clip', async () => {
    const voice = limiter(false)
    const { res, body, send } = await call(request(), makeEnv({ VOICE_LIMITER: voice, IP_LIMITER: limiter(true) }))
    expect(res.status).toBe(429)
    expect(body.error.code).toBe('RATE_LIMIT')
    expect(voice.limit).toHaveBeenCalledWith({ key: INSTALL })
    expect(send).not.toHaveBeenCalled()

    const byIp = await call(request({ headers: { 'CF-Connecting-IP': '203.0.113.9' } }), makeEnv({ VOICE_LIMITER: limiter(true), IP_LIMITER: limiter(false) }))
    expect(byIp.res.status).toBe(429)
    expect(byIp.body.error.code).toBe('IP_LIMIT')
  })

  it('refuses an upload that says it is too big without reading it', async () => {
    const { res, send } = await call(request({ headers: { 'Content-Length': '9000000' } }))
    expect(res.status).toBe(413)
    expect(send).not.toHaveBeenCalled()
  })

  it('refuses a too-long and a too-short clip without calling Groq', async () => {
    expect((await call(request({ durationMs: '200000' }))).res.status).toBe(413)
    const short = await call(request({ durationMs: '300' }))
    expect(short.res.status).toBe(400)
    expect(short.send).not.toHaveBeenCalled()
  })

  it('turns Groq errors into ones the app understands', async () => {
    expect((await call(request(), makeEnv(), groq({}, 429))).res.status).toBe(503)
    expect((await call(request(), makeEnv(), groq({}, 401))).body.error.code).toBe('NOT_CONFIGURED')
    expect((await call(request(), makeEnv(), groq({}, 500))).res.status).toBe(502)
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    expect((await call(request(), makeEnv(), down as any)).res.status).toBe(504)
  })

  it('never logs the audio or the words', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {})
    await call(request(), makeEnv(), groq({ text: 'Secret dentist appointment' }))
    const logged = spy.mock.calls.map((c) => c.join(' ')).join('\n')
    spy.mockRestore()
    expect(logged).not.toMatch(/dentist|Secret/)
    expect(JSON.parse(logged)).toMatchObject({ task: 'transcribe', status: 200, clipMs: 12000 })
  })
})

it('enforces exactly one second and accepts WebView types', () => {
  expect(checkClip(clip(), '999', makeEnv())).toMatchObject({code:'TOO_SHORT'})
  for (const type of ['video/webm','audio/webm;codecs=opus','audio/mp4'])
    expect(checkClip(clip(100,type),'1000',makeEnv()).ok).toBe(true)
})

it('distinguishes rejected audio, invalid success, and multipart errors', async () => {
  expect((await call(request(),makeEnv(),groq({},400))).body.error.code).toBe('UPSTREAM_AUDIO')
  expect((await call(request(),makeEnv(),groq({}))).body.error.code).toBe('BAD_RESPONSE')
  expect((await call(request({headers:{'Content-Type':'multipart/form-data'}}))).body.error.code).toBe('BAD_FORM')
})

it('times out while reading transcription, not just headers', async () => {
  const slow = vi.fn(async (_, init) => ({ok:true,json:()=>new Promise((_,reject)=>init.signal.addEventListener('abort',reject))}))
  const result=await call(request(),makeEnv({AI_TIMEOUT_MS:'5'}),slow as any)
  expect(result.body.error.code).toBe('UPSTREAM_TIMEOUT')
})

it('retries a second Whisper model when Groq has a hiccup', async () => {
  const send = vi.fn()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(Response.json({ text: 'Call Swathi tomorrow.' }))
  const result = await call(request(), makeEnv(), send as any)
  expect(result.res.status).toBe(200)
  expect(result.body.text).toBe('Call Swathi tomorrow.')
  expect(send).toHaveBeenCalledTimes(2)
})

it('does not retry a clip Groq rejected', async () => {
  const send = vi.fn().mockResolvedValue(new Response('', { status: 400 }))
  const result = await call(request(), makeEnv(), send as any)
  expect(result.body.error.code).toBe('UPSTREAM_AUDIO')
  expect(send).toHaveBeenCalledTimes(1)
})
