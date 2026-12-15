// Run with node docs/priority-fixtures.mjs. Frozen facts, not a language parser.
import assert from 'node:assert/strict'
const people = [
  ['A','study learning','deadlines goals','hardest',2],
  ['B','work family','people deadlines','quick',4],
  ['C','health study','health goals','quick',2],
  ['D','business money','deadlines','due',6],
  ['E','family health','people health','hardest',2],
  ['F','creative work','goals','quick',4],
  ['G','money home','deadlines people','due',2],
  ['H','learning study work','goals deadlines','hardest',6],
]
// id, area, minutes, stakes points, deadline offset, flags
const dumps = [
  [['A','study',60,4,0],['R','money',10,4,1],['T','home',15,0]],
  [['D','health',30,2,null,'f'],['M','family',10,2,null,'w'],['G','health',30,2],['B','creative',15,0,null,'o']],
  [],
  [['P','business',90,4,0],['S','study',90,2],['W','work',90,2],['L','learning',60,2],['C','creative',60,2],['Y','health',15,2]],
  [['V','work',10,2,null,'p'],['F','family',15,2,null,'w'],['E','health',30,2,null,'s']],
  [['K','home',10,0],['N','study',15,0],['J','creative',15,0,null,'o']],
]
function run([,areas,hurt,style,hours],dump) {
  const list = dump.map(([id,area,min,b,d=Infinity,flags=''],i)=>{
    const has = x=>flags.includes(x)
    const rank=areas.split(' ').indexOf(area), fixed=has('f'), opt=has('o'), due=d??Infinity
    const u=fixed?0:due<=0?3:due===1?2:due<=3?1:0
    const hit={deadlines:u>=2,people:has('w'),goals:rank>=0,health:area==='health'}
    const h=Math.max(0,...hurt.split(' ').map((x,j)=>hit[x]?1-j/2:0))
    const score=opt?0:b+u+Number(has('w'))+2*has('s')+Number(has('p'))+([2,1,1][rank]??0)+h
    return {id,min,due,i,fixed,opt,score,eligible:!opt&&(b>=2||u>=2||has('s')||has('w'))}
  })
  const base=(a,b)=>b.score-a.score||a.due-b.due||a.i-b.i
  const display=(a,b)=>(style==='quick'?a.min-b.min:style==='due'?a.due-b.due:0)||base(a,b)
  list.sort(base)
  const high=list.filter(x=>x.eligible&&x.score>=4).slice(0,1)
  const second=list.find(x=>x!==high[0]&&x.eligible&&!x.fixed&&x.score>=7)
  if(second) high.push(second)
  let left=60*hours-list.filter(x=>x.fixed||high.includes(x)).reduce((n,x)=>n+x.min,0)
  const med=list.filter(x=>{
    if(high.includes(x)||x.opt) return false
    if(x.fixed) return true
    if(x.score<2||x.min>left) return false
    left-=x.min
    return true
  })
  const low=list.filter(x=>!high.includes(x)&&!med.includes(x))
  const pool=[high,med,low].map(xs=>xs.filter(x=>!x.opt)).find(xs=>xs.length)??[]
  const urgent=pool.filter(x=>x.due<=0&&!x.fixed)
  const options=urgent.length?urgent:pool
  const one=options.filter(x=>x.score>=options[0].score-1).sort(display)[0]
  const group=xs=>xs.sort((a,b)=>a===one?-1:b===one?1:display(a,b)).map(x=>x.id).join('')||'-'
  assert.equal(new Set([...high,...med,...low]).size,list.length)
  assert.ok(high.length<=2&&list.every(x=>(!x.fixed||!low.includes(x))&&(!x.opt||low.includes(x))))
  return [group(high),group(med),group(low),one?.id??'-'].join('/')
}
for(const p of people) console.log('| '+[p[0],...dumps.map(d=>run(p,d))].join(' | ')+' |')
