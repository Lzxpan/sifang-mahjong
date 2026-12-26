import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'

process.env.GAME_DATA=':memory:'
process.env.NODE_ENV='production'
const w=await import('../server/wallet')
const { record, history, expireHistory }=await import('../server/history')
const { mobile }=await import('../server/mobile')
const day=86400000

test('三十日仍可查詢，保留期滿才清除，日期採台灣時間，翻頁不漏同時發生的紀錄',t=>{
  let now=Date.parse('2026-12-26T15:59:59.999Z')
  t.mock.method(Date,'now',()=>now)
  const owner=w.digest('test-history')
  for(let i=0;i<105;i++)assert.ok(record(owner,'private','move/'+i,'對局','第 '+i+' 手'))
  record(owner,'private','move/104','對局','重複')
  const one=history(owner,false,{date:'2026-12-26'})
  assert.equal(one.rows.length,50)
  assert.ok(one.next)
  now++
  record(owner,'next','start','對局','開局')
  const two=history(owner,false,{before:one.next})
  const three=history(owner,false,{before:two.next})
  assert.equal(new Set([...one.rows,...two.rows,...three.rows].map(x=>x.detail)).size,105)
  assert.equal(three.next,null)
  assert.equal(history(owner,false,{date:'2026-12-27'}).rows.length,1)
  assert.throws(()=>history(owner,false,{date:'2026-02-30'}))
  assert.throws(()=>history(owner,false,{before:-1}))
  now+=30*day
  expireHistory()
  assert.equal(history(owner,false,{date:'2026-12-26'}).rows.length,50)
  now+=7*day
  expireHistory()
  assert.equal(history(owner,false,{}).rows.length,1)
  now++
  expireHistory()
  assert.equal(history(owner,false,{}).rows.length,0)
  now-=day
  assert.equal(history(owner,false,{}).rows.length,0)
})

test('網頁與手機分開查詢，無權限拒絕，查詢不補點，電腦局重送不重扣',async t=>{
  const server=createServer((req,res)=>{void mobile(req,res)})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close()})
  const addr=server.address()
  assert.ok(addr && typeof addr!=='string')
  const base='http://127.0.0.1:'+addr.port+'/mobile/'
  const pages='https://lzxpan.github.io'
  async function post(auth:string,data:object={},path='history',expected=200,origin=pages){
    const res=await fetch(base+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Authorization:auth},body:JSON.stringify(data)})
    assert.equal(res.status,expected,path)
    assert.equal(res.headers.get('cache-control'),'no-store')
    return await res.json() as {rows:{ref:string,detail:string}[],balance:number}
  }
  const v=randomUUID(),web='Visitor '+v, web2='Visitor '+randomUUID()
  const login=w.login('first'), other=w.login('second')
  const app='Bearer '+login.session,app2='Bearer '+other.session
  const user=w.identify(login.session)
  const id=randomUUID(), data={id,phase:'end',round:1,streak:0,outcome:'胡牌',delta:40}
  await post('',{user},'history',401)
  await post('Visitor '+user,{},'history',400)
  await post(web,{},'history',400,'https://example.invalid')
  await post(web,{},'history',400,w.appOrigin)
  await post(web,{points:true},'history',400)
  await post(web,{...data,phase:'online'},'history-solo',400)
  await post(web,{...data,outcome:'<script>'},'history-solo',400)
  await post(web,{...data,user},'history-solo')
  await post(web,data,'history-solo')
  assert.equal((await post(web2,{visitor:v})).rows.length,0)
  assert.equal((await post(web,{user})).rows.length,1)
  assert.equal((await post(app,{},'history',200,w.appOrigin)).rows.length,0)
  await post(app,data,'history-solo',400,w.appOrigin)
  for(let n=0;n<2;n++)assert.equal((await post(app,{id,round:1},'solo',200,w.appOrigin)).balance,4900)
  for(let n=0;n<2;n++)await post(app,data,'history-solo',200,w.appOrigin)
  const play=(await post(app)).rows,ledger=(await post(app,{points:true})).rows
  assert.equal(play.length,2)
  assert.deepEqual(ledger.map(e=>e.detail.split('　')[0]),['第 1 莊','預留 400 點','首次贈點'])
  assert.match(ledger[1].detail,/　0 點，總額 5000 點/)
  assert.equal(play[0].ref,ledger[0].ref)
  assert.notEqual(play[0].ref,(await post(web)).rows[0].ref)
  assert.match(ledger[0].detail,/-100/)
  assert.equal((await post(app2,{user,visitor:v})).rows.length,0)
  const raw=JSON.stringify([play,ledger])
  for(const value of [login.session,user,v,id,'solo/','web/'])assert.ok(!raw.includes(value))
  assert.equal(w.wallet(user).balance,4900)
  const tomorrow=Date.now()+day
  t.mock.method(Date,'now',()=>tomorrow)
  await post(app)
  assert.equal((await post(app,{points:true})).rows.length,3)
  w.logout(login.session)
  await post(app,{},'history',401)
})
