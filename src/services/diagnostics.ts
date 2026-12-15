// Only fixed vocabulary crosses the debug boundary. Never accept error messages.
declare const __PHONE_DEBUG__: boolean
export const phoneDebug = __PHONE_DEBUG__
const allowed = new Set(('START INVALID_KEY RECORDING STOP UPLOAD OK EMPTY SHORT EMPTY_CLIP BAD_HEADER PERMISSION CONSTRAINT BUSY_MIC UNSUPPORTED OFFLINE NO_AI RATE_LIMIT IP_LIMIT SERVER NETWORK TIMEOUT BAD_RESPONSE BAD_JSON NO_AUDIO BAD_AUDIO TOO_SHORT TOO_LARGE TOO_LONG NO_DURATION NO_INSTALL_ID BAD_FORM NOT_CONFIGURED UPSTREAM UPSTREAM_AUDIO UPSTREAM_TIMEOUT BUSY BAD_INPUT EMPTY_PLAN BAD_PLAN INCOMPLETE UNKNOWN').split(' '))
export function safeCode(value: unknown): string {
  return typeof value === 'string' && (allowed.has(value) || /^HTTP_[45]\d\d$/.test(value)) ? value : 'UNKNOWN'
}
export const lastCall = { voice: '—', plan: '—' }
export function report(kind: keyof typeof lastCall, code: string, status = 0, bytes = 0) {
  if (!phoneDebug) return
  const line = `ActNote ${kind} ${safeCode(code)} HTTP ${status} bytes ${bytes}`
  lastCall[kind] = line
  console.warn(line)
}
