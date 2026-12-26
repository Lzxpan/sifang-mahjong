import { strict as check } from 'node:assert'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocket } from 'ws'

const origin='https://appassets.androidplatform.net'
const id=crypto.randomUUID()
async function until(ok,ms=7500) {
  const end=Date.now()+ms
  while(!ok()){ if(Date.now()>end)throw Error('Timeout: '+ok); await wait(15) }
}
async function api(path,session='',data={},expected=200){
  const r=await fetch(host+'/mobile/'+path,{method:'POST',headers:{origin,'content-type':'application/json',...(session?{authorization:'Bearer '+session}:{})},body:JSON.stringify(data)})
  const j=await r.json()
  check.equal(r.status,expected,j.error||path)
  return j
}
async function login(n='A') {
  const w=await api('test-login','',{fixture:id+n})
  check.equal(w.balance,5000)
  return w.session
}
async function balance(key,amount,held=0){
  const w=await api('status',key)
  check.deepEqual([w.balance,w.held,w.available],[amount,held,amount-held])
}
function connect(path,hello,key='') {
  const socket=new WebSocket(host.replace('http:','ws:')+'/'+path,{origin:key?origin:'https://lzxpan.github.io'})
  const c={socket,send:x=>socket.send(JSON.stringify(x)),chats:[],errors:[]}
  socket.onopen=()=>c.send({...hello,...(key?{appSession:key}:{}),visitor:crypto.randomUUID()})
  socket.onmessage=e=>{
    const msg=JSON.parse(e.data)
    if(msg.token)c.token=msg.token
    if(msg.state||msg.type==='state') c.s=msg.state||msg
    if(msg.chat && !Array.isArray(msg.chat) || msg.type==='chat') c.chats.push(msg.chat||msg.message)
    if(msg.error||msg.type==='error') c.errors.push(msg.error||msg.message)
  }
  return c
}
async function reward(key,before){
  const {ticket}=await api('ticket',key)
  const fake=await fetch(host+'/mobile/ssv?custom_data='+ticket+'&reward_amount=1000')
  check.equal(fake.status,400)
  await balance(key,before)
  for(let i=0;i<2;i++)await api('test-ad',key,{ticket})
  await balance(key,before+1000)
}

import {bot} from '../src/game.ts'
const host='http://127.0.0.1:18762'
const user=await login()
const second=await login('B')
const open=(path,key='',token)=>connect(path,{op:'hello',char:0,rules:true,token},key)
const quit=c=>{c.send({op:'leave'});c.socket.close()}
const other=open('new')
await until(()=>other.s)
const test=open('new',user)
await until(()=>test.s)
await balance(user,5000,400)
quit(test);await wait(150);await balance(user,5000)
let credit=5000
for(const quick of [true,false]){
  const keys=quick?[user,second,'','']:['',user,'',second]
  const first=open(quick?'quick':'new',keys[0])
  await until(()=>first.s)
  const code=first.s.code
  const clients=[first]
  for(let i=1;i<4;i++){
    const c=open(quick?'quick':'join/'+code,keys[i])
    await until(()=>c.s)
    clients.push(c)
  }
  await until(()=>clients.every(c=>c.s.roster.every(p=>p.status==='玩家')))
  check.equal(new Set(clients.map(c=>c.s.seat)).size,4)
  check.ok(clients.every(c=>c.s.code===code))
  if(!quick){
    // 同一帳號由一、二號換到二、四號，上一桌的封鎖仍跟隨帳號。解除後再驗收全桌聊天。
    await until(()=>clients[1].s.blocked?.includes(3))
    clients[1].send({op:'moderate',action:'unblock',seat:3})
    await until(()=>!clients[1].s.blocked?.includes(3))
    await balance(user,credit,400)
    first.send({op:'start'})
  }
  await until(()=>clients.every(c=>c.s.game))
  await balance(user,credit-=100,300)
  const deadline=first.s.deadline
  for(const [i,c] of clients.entries()){
    c.send({op:'chat',text:i===3?'祝大家好運😊':'同桌'+i,rules:true})
    await until(()=>clients.every(c=>c.chats.length===i+1))
  }
  for(const c of clients){
    check.equal(new Set(c.chats.map(l=>l.id)).size,4)
    check.deepEqual(c.chats.map(m=>m.seat),[0,1,2,3])
    check.ok(c.chats.every(m=>!m.hand && !m.token))
  }
  check.equal(other.chats.length,0)
  const target=clients[1]
  target.send({op:'chat',text:'白。痴',rules:true})
  await until(()=>target.errors.some(x=>x.includes('敏感字')))
  first.send({op:'moderate',action:'report',id:first.chats[1].id,seat:1})
  await until(()=>first.errors.some(x=>x.includes('已受理')))
  first.send({op:'moderate',action:'block',seat:1})
  await until(()=>first.s.blocked?.includes(1))
  await wait(1030)
  target.send({op:'chat',text:'😊'.repeat(200),rules:true})
  await until(()=>clients[2].chats.length===5)
  check.equal(first.chats.length,4)
  check.equal(first.s.deadline,deadline)
  target.socket.close()
  await until(()=>first.s.roster[1].status==='離線')
  clients[1]=open('resume/'+code,keys[1],target.token)
  await until(()=>clients[1].s?.game && first.s.roster[1].status==='玩家')
  check.equal(clients[1].s.seat,1)
  check.equal(clients[1].chats.length,0)
  await balance(user,credit,300)
  console.log(quick?'quick':'friends',code,'2 App + 2 web same characters. Chat, isolation, filter, report, block, timer and reconnect OK',credit)
  if(!quick){
    let previous=0
    for(let n=0;n<4000;n++){
      await until(()=>clients.every(c=>c.s.game.version===first.s.game.version))
      const v=first.s.game
      if(v.round!==previous){
        if(previous)credit-=100
        await balance(user,credit,400-v.round*100)
        previous=v.round
      }
      for(const c of clients){
        const g=c.s.game
        for(let j=0;j<4;j++)if(j!==g.you)check.deepEqual(g.players[j].hand,[])
        if(g.actions.length)c.send({op:'play',version:g.version,id:crypto.randomUUID(),move:bot(g)})
      }
      if(v.result){
        for(const c of clients)check.deepEqual(c.s.game.result,v.result)
        console.log('settled, round',v.round,'streak',v.streak,'version',v.version,'balance',credit)
        if(v.done)break
      }
      await until(()=>first.s.game.version!==v.version,15000)
    }
    check.equal(first.s.game.round,4)
    check.ok(first.s.game.done)
  }
  clients.forEach(quit)
  await wait(200)
  await balance(user,credit)
}
quit(other)
await reward(user,credit)
console.log('Completed one circle, unused holds released, duplicate rewards rejected')
