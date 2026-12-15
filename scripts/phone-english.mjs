// Synthetic test WAV only, base64 on stdin. No phone microphone or user data.
import { loadEnv } from 'vite'
const url=loadEnv('production', process.cwd(), 'VITE_').VITE_AI_URL
let wav=''
for await(const chunk of process.stdin) wav+=chunk
if(!wav.trim().startsWith('UklGR') || !url?.startsWith('https://')) throw Error('Check input and endpoint')
const pages=await (await fetch('http://127.0.0.1:9333/json/list')).json()
const page=pages.find(p=>new URL(p.url).origin==='https://localhost')
async function run(base,sample) {
  if(document.hidden) return {hidden:true}
  const headers={'X-Install-Id':localStorage.getItem('nn.installId')||crypto.randomUUID()}
  const ctx=new AudioContext()
  const out={}
  try {
    await ctx.resume()
    const source=ctx.createBufferSource()
    source.buffer=await ctx.decodeAudioData(Uint8Array.from(atob(sample),c=>c.charCodeAt(0)).buffer)
    const dest=ctx.createMediaStreamDestination()
    source.connect(dest)
    const rec=new MediaRecorder(dest.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:32000})
    const chunks=[]
    rec.ondataavailable=e=>chunks.push(e.data)
    const done=new Promise(resolve=>rec.onstop=resolve)
    source.onended=()=>rec.stop()
    rec.start()
    source.start()
    await done
    const form=new FormData()
    form.append('audio',new Blob(chunks,{type:'audio/webm'}),'clip.webm')
    form.append('durationMs',String(Math.round(source.buffer.duration*1000)))
    const voice=await fetch(base+'/v1/transcribe',{method:'POST',headers,body:form})
    out.voice=voice.status
    const {text}=await voice.json()
    if(!text)return out
    out.nameInTranscript=/Priya/i.test(text)
    const input={thought:text,ctx:{targetDate:'2026-12-16',isToday:false,nowLabel:'Tuesday 11 PM',calendar:['0: Wednesday, 16 Dec','1: Thursday, 17 Dec','2: Friday, 18 Dec'],existing:[],pending:[]}}
    const plan=await fetch(base+'/v1/plan',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({input})})
    out.plan=plan.status
    const {result}=await plan.json()
    if(result?.tasks){
      out.count=result.tasks.length
      out.name=result.tasks.some(t=>/Priya/i.test(t.text))
      out.time=result.tasks.some(t=>/5\s*PM/i.test(t.when))
      out.deadline=result.tasks.some(t=>t.dueDay==='Friday')
    }
    return out
  } finally {await ctx.close()}
}
const ws=new WebSocket(page.webSocketDebuggerUrl)
const timer=setTimeout(()=>{ws.close();console.error('Test timed out')},85000)
ws.onopen=()=>ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'('+run.toString()+')('+JSON.stringify(url)+','+JSON.stringify(wav.trim())+')',returnByValue:true,awaitPromise:true,userGesture:true}}))
ws.onmessage=({data})=>{
  const msg=JSON.parse(data)
  if(msg.id!==1)return
  clearTimeout(timer)
  console.log(JSON.stringify(msg.result?.result?.value??'Test unavailable'))
  ws.close()
}
