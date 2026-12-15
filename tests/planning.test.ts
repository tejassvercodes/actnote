import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatJSON, modelOrder } from '../src/ai/groq'
import { buildMessages, parseInput, validPlan } from '../src/ai/prompts'
import worker from '../server/worker'
import { safeCode } from '../src/services/diagnostics'

vi.mock('../legal/privacy-policy.html', () => ({default:''}))
afterEach(()=>vi.unstubAllGlobals())
const ctx = {targetDate:'2026-12-16',calendar:['0: Wednesday'],existing:[],pending:[],capacity:null,isToday:false,nowLabel:'Tue'}
const input = {thought:'Call Ishaan at five then email Neha',ctx}
const data = {inventory:[{kind:'task'},{kind:'task'}],tasks:[{text:'Call Ishaan'},{text:'Email Neha'}],letGo:[]}
const chat = () => ({endpoint:'https://example.test',apiKey:'stub',messages:[],models:['one','two'],maxTokens:4000,timeoutMs:1000,cooling:new Map<string,number>(),validResult:validPlan})
const reply = (content: string, finish_reason='stop') => Response.json({choices:[{message:{content},finish_reason}]})
describe('English planning',()=>{
  it('keeps names and requests English',()=>{
    const messages=buildMessages('plan',input)
    expect(messages[1].content).toContain(input.thought)
    expect(messages[1].content).toContain('WRITE IN: English')
    expect(messages[0].content).toContain('Preserve names exactly')
    expect(parseInput('plan',{...input,thought:'x'.repeat(4001)})).toBeNull()
    expect(parseInput('plan',{...input,thought:'x'.repeat(4000)})).toBeTruthy()
    expect(safeCode('Private words')).toBe('UNKNOWN')
  })
  it('allows worry-only but rejects lost actions',()=>{
    expect(validPlan({...data,tasks:data.tasks.slice(1)})).toBe(false)
    expect(validPlan({inventory:[{kind:'worry'}],tasks:[],letGo:['Rest']})).toBe(true)
  })
  it.each(['bad-json','network','truncated','incomplete','busy'])('tries another model on %s and cools the first',async failure=>{
    const opts=chat()
    const send=vi.fn().mockImplementationOnce(async()=>{
      if(failure==='network')throw Error('private')
      if(failure==='busy')return new Response('',{status:429})
      return reply(failure==='bad-json'?'bad':JSON.stringify(failure==='incomplete'?{}:data),failure==='truncated'?'length':'stop')
    }).mockResolvedValueOnce(reply(JSON.stringify(data)))
    vi.stubGlobal('fetch',send)
    expect((await chatJSON(opts)).model).toBe('two')
    expect(modelOrder(opts.models,opts.cooling)).toEqual(['two','one'])
  })
  it('bounds all attempts and redacts provider errors', async()=>{
    vi.stubGlobal('fetch',vi.fn(async (_,init)=>new Promise((_,reject)=>init.signal.addEventListener('abort',reject))))
    await expect(chatJSON({...chat(),timeoutMs:20})).rejects.toMatchObject({code:'TIMEOUT'})
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error:{message:'private'}},{status:400})))
    await expect(chatJSON(chat())).rejects.toMatchObject({message:'AI service returned 400'})
  })
})
const env={ALLOWED_ORIGINS:'https://localhost',MAX_BODY_BYTES:'24000',AI_MODELS:'one',AI_TIMEOUT_MS:'30000',GROQ_API_KEY:'stub'} as any
const req=(body:unknown)=>new Request('https://example.test/v1/plan',{method:'POST',headers:{Origin:'https://localhost','X-Install-Id':crypto.randomUUID()},body:JSON.stringify(body)})
it('enforces UTF-8 size, combined dump length and origin',async()=>{
  const res=await worker.fetch(req({input, padding:'é'.repeat(13000)}),env)
  expect(res.status).toBe(413)
  expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost')
  expect((await worker.fetch(req({input:{...input,thought:'x'.repeat(4001)}}),env)).status).toBe(413)
})
it('identifies shared IP throttling before contacting Groq',async()=>{
  const res=await worker.fetch(req({input}),{...env,IP_LIMITER:{limit:async()=>({success:false})}})
  expect(res.status).toBe(429)
  expect(await res.json()).toMatchObject({error:{code:'IP_LIMIT'}})
})
