import { afterEach, expect, it, vi } from 'vitest'
import { ClipRecorder, transcribe } from '../src/services/whisperService'
vi.mock('../src/config/aiConfig',()=>({
  getAIMode:()=> 'proxy',getInstallId:()=>crypto.randomUUID(),getProxyUrl:()=> 'https://example.test'
}))
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks()})
const audio = {blob:new Blob([new Uint8Array([26,69,223,163])],{type:'audio/webm'}),durationMs:1100}
function setup(blob:Blob, ms=1200) {
  const stop=vi.fn()
  vi.stubGlobal('navigator',{onLine:true,mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop}]})}})
  vi.stubGlobal('MediaRecorder',class {
    static isTypeSupported(){return true}
    mimeType='audio/webm;codecs=opus'
    state='recording'
    onstop!:()=>void
    ondataavailable!:(e:{data:Blob})=>void
    start(){}
    stop(){queueMicrotask(()=>{this.ondataavailable({data:blob});this.onstop()})}
  })
  vi.spyOn(performance,'now').mockReturnValueOnce(100).mockReturnValue(100+ms)
  return stop
}
it('waits for final data and releases the mic',async()=>{
  const stop=setup(audio.blob)
  const rec=new ClipRecorder()
  await rec.start()
  const result=await rec.stop()
  expect(result?.blob.size).toBe(4)
  expect(result?.blob.type).toBe('audio/webm')
  expect(stop).toHaveBeenCalledOnce()
})
it('drops short clips without making a request',async()=>{
  const stop=setup(audio.blob,999)
  const rec=new ClipRecorder()
  await rec.start()
  expect(await rec.stop()).toBeNull()
  expect(stop).toHaveBeenCalledOnce()
})
it.each([['','EMPTY_CLIP'],['broken','BAD_HEADER']])('rejects invalid recording %s',async(data,code)=>{
  const stop=setup(new Blob([data]))
  const rec=new ClipRecorder()
  await rec.start()
  await expect(rec.stop()).rejects.toMatchObject({code})
  expect(stop).toHaveBeenCalledOnce()
})
it.each([[415,'BAD_AUDIO'],[429,'IP_LIMIT'],[502,'UPSTREAM_AUDIO']] as const)('preserves HTTP %d without reflecting content', async(status,code)=>{
  setup(audio.blob)
  const send=vi.fn(async()=>Response.json({error:{code,message:'private'}},{status}))
  vi.stubGlobal('fetch',send)
  await expect(transcribe(audio)).rejects.toMatchObject({code,status,message:'Voice service unavailable.'})
  expect(send).toHaveBeenCalledOnce()
})
it('does not confuse a broken 200 response with silence',async()=>{
  setup(audio.blob)
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({})))
  await expect(transcribe(audio)).rejects.toMatchObject({code:'BAD_RESPONSE',status:200})
})
