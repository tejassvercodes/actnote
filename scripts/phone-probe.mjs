// Run after forwarding the debug WebView. Never send microphone input.
import { loadEnv } from 'vite'
const url = loadEnv('production', process.cwd(), 'VITE_').VITE_AI_URL
if (!url?.startsWith('https://')) throw Error('Missing AI endpoint')
const pages = await (await fetch('http://127.0.0.1:9333/json/list')).json()
const page = pages.find(p => new URL(p.url).origin === 'https://localhost')
if (!page) throw Error('Open the ActNote debug APK')
async function probe(url, mic) {
  const out = {visibility:document.visibilityState, online:navigator.onLine, secure:isSecureContext}
  const types = ['audio/webm;codecs=opus','audio/webm','audio/mp4']
  out.support = types.map(t => [t,window.MediaRecorder?.isTypeSupported(t)])
  try { out.permission = (await navigator.permissions.query({name:'microphone'})).state } catch { out.permission='unknown' }
  async function record(stream, timeslice) {
    const chunks = []
    const rec = new MediaRecorder(stream, {mimeType:out.support.find(x=>x[1])?.[0] || '',audioBitsPerSecond:32000})
    const done = new Promise((resolve,reject)=>{
      rec.ondataavailable = e => chunks.push(e.data)
      rec.onstop = resolve
      rec.onerror = () => reject(Error())
    })
    rec.start(timeslice)
    await new Promise(r=>setTimeout(r,2300))
    rec.stop()
    await done
    const blob = new Blob(chunks,{type:rec.mimeType})
    const header = new Uint8Array(await blob.slice(0,4).arrayBuffer())
    return {blob,stats:{mime:rec.mimeType,bytes:blob.size,chunks:chunks.map(c=>c.size),webm:[26,69,223,163].every((b,i)=>b===header[i])}}
  }
  if (mic && !document.hidden) {
    for(const audio of [{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},true]){
      let stream
      try {
        stream = await navigator.mediaDevices.getUserMedia({audio})
        out[audio===true?'basic':'preferred'] = (await record(stream,1000)).stats
      } catch(e) { out[audio===true?'basic':'preferred']=e.name }
      finally { stream?.getTracks().forEach(t=>t.stop()) }
    }
  }
  if (document.hidden) return out
  const ctx = new AudioContext()
  try {
    await ctx.resume()
    const dest=ctx.createMediaStreamDestination()
    const osc=ctx.createOscillator()
    osc.connect(dest)
    osc.start()
    for (const slice of [1000,undefined]) {
      const {blob,stats}=await record(dest.stream,slice)
      const form=new FormData()
      form.append('audio',blob,'clip.webm')
      form.append('durationMs','2300')
      out[slice?'sliced':'whole']=stats
      try {
        const res=await fetch(url+'/v1/transcribe',{method:'POST',body:form,headers:{'X-Install-Id':localStorage.getItem('nn.installId')||crypto.randomUUID()}})
        stats.http=res.status
        const body=await res.json()
        stats.code=['BAD_FORM','BAD_AUDIO','UPSTREAM','NO_AUDIO','BUSY','UPSTREAM_AUDIO','RATE_LIMIT','NO_INSTALL_ID'].includes(body.error?.code)?body.error.code:res.ok?'OK':'OTHER'
      } catch(e){stats.error=e.name}
    }
  } finally {await ctx.close()}
  return out
}
const socket = new WebSocket(page.webSocketDebuggerUrl)
const timer=setTimeout(()=>{socket.close();console.error('Probe timed out')},90000)
socket.onopen=()=>socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'('+probe.toString()+')('+JSON.stringify(url)+','+process.argv.includes('--mic')+')',returnByValue:true,awaitPromise:true,userGesture:true}}))
socket.onmessage=({data})=>{
  const msg=JSON.parse(data)
  if(msg.id!==1)return
  clearTimeout(timer)
  console.log(JSON.stringify(msg.result?.result?.value??'Probe unavailable'))
  socket.close()
}
