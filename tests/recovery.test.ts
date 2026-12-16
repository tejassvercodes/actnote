import {afterEach,expect,it,vi} from 'vitest'
import {generateMission} from '../src/services/groqService'
vi.mock('../src/config/aiConfig',()=>({getAIMode:()=> 'proxy',getInstallId:()=>crypto.randomUUID(),getProxyUrl:()=> 'https://example.test'}))
afterEach(()=>vi.unstubAllGlobals())
const ctx={targetDate:'2026-12-17',calendar:['0: Thursday'],existing:[],pending:[],capacity:null,isToday:false,nowLabel:'Wed'}
it('recovers a structurally incomplete response without accepting a fallback as AI',async()=>{
 const send=vi.fn().mockResolvedValueOnce(Response.json({result:{tasks:[]}})).mockResolvedValueOnce(Response.json({result:{tasks:[{text:'Call Alex'}],inventory:[{kind:'task'}],letGo:[]}}))
 vi.stubGlobal('fetch',send)
 const result=await generateMission('Call Alex',ctx)
 expect(result.usedAI).toBe(true)
 expect(send).toHaveBeenCalledTimes(2)
})
it('never retries a valid response based on priority',async()=>{
 const send=vi.fn().mockResolvedValueOnce(Response.json({result:{tasks:[{text:'Call Alex',stakes:'low'}],inventory:[{kind:'task'}],letGo:[]}}))
 vi.stubGlobal('fetch',send)
 await generateMission('Call Alex',ctx)
 expect(send).toHaveBeenCalledTimes(1)
})

it('uses the same exam preparation evidence online as offline',async()=>{
 const send=vi.fn().mockResolvedValueOnce(Response.json({result:{tasks:[{text:'Study calculus',stakes:'medium'}],inventory:[{kind:'task'}],letGo:[]}}))
 vi.stubGlobal('fetch',send)
 const result=await generateMission('Quiz on Friday, study calculus',ctx)
 expect(result.tasks[0].firm).toBe(true)
})
it('keeps routine organising low when no cost is reported',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({result:{tasks:[{text:'Organize stationery',stakes:'medium'}],inventory:[{kind:'task'}],letGo:[]}})))
 const result=await generateMission('Organize stationery',ctx)
 expect(result.tasks[0].priority).toBe('low')
})
