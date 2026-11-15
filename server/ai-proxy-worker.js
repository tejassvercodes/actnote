/**
 * NightNote AI proxy — a Cloudflare Worker that keeps your Groq API key off
 * users' phones. The app sends the same body it would send to Groq; this
 * Worker adds the key, forwards the request and returns the answer.
 *
 * Deploy (free tier is enough):
 *   npm install -g wrangler
 *   wrangler login
 *   wrangler deploy server/ai-proxy-worker.js --name nightnote-ai --compatibility-date 2025-01-01
 *   wrangler secret put GROQ_API_KEY --name nightnote-ai
 *
 * Then put the Worker URL in .env.production before building the app:
 *   VITE_AI_PROXY_URL=https://nightnote-ai.<your-subdomain>.workers.dev
 *
 * Recommended: in the Cloudflare dashboard add a Rate Limiting rule for this
 * Worker (for example 30 requests per minute per IP) so nobody can run up your
 * Groq usage.
 */

const ALLOWED_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
const MAX_BODY_BYTES = 24_000

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } })

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })
    if (request.method !== 'POST') return json(405, { error: { message: 'POST only' } })
    if (!env.GROQ_API_KEY) return json(500, { error: { message: 'Proxy is missing its GROQ_API_KEY secret' } })

    const raw = await request.text()
    if (raw.length > MAX_BODY_BYTES) return json(413, { error: { message: 'Request too large' } })

    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return json(400, { error: { message: 'Body must be JSON' } })
    }
    if (!Array.isArray(body.messages) || !ALLOWED_MODELS.includes(body.model)) {
      return json(400, { error: { message: 'Unsupported request' } })
    }

    // Only forward the fields NightNote uses, with a hard cap on output size.
    const upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: JSON.stringify({
        model: body.model,
        messages: body.messages,
        temperature: 0.3,
        max_tokens: 1200,
        response_format: { type: 'json_object' },
      }),
    })

    return new Response(upstream.body, { status: upstream.status, headers: { 'Content-Type': 'application/json', ...CORS } })
  },
}
