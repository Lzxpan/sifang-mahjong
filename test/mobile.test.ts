import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto'
import {createServer} from 'node:http'
import {once} from 'node:events'
process.env.NODE_ENV='production'
process.env.GAME_DATA=':memory:'
const w=await import('../server/wallet')
const {mobile,fullUnit}=await import('../server/mobile')

test('休眠時只重試匿名查詢，點數操作送出後未收到回覆也不重送',async t=>{
  const bridge={onmessage:(_event:MessageEvent<string>)=>{},postMessage(message:string){
    bridge.onmessage(new MessageEvent('message',{data:JSON.stringify({id:JSON.parse(message).id,base:'https://game.invalid'})}))
  }}
  const original=Object.getOwnPropertyDescriptor(globalThis,'window')
  Object.defineProperty(globalThis,'window',{configurable:true,value:{GameHost:bridge}})
  t.after(()=>{if(original)Object.defineProperty(globalThis,'window',original);else Reflect.deleteProperty(globalThis,'window')})
  const client=await import('../src/account')
  await client.connectHost()
  const calls:string[]=[]
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    const path=new URL(url).pathname
    calls.push(path)
    if(path==='/mobile/ready'){
      assert.equal(init.body,undefined)
      assert.equal(init.headers,undefined)
      assert.equal(init.credentials,'omit')
      if(calls.length===1)return new Response('<html>Waking up</html>')
      return new Response(null,{status:204})
    }
    if(path==='/mobile/nonce')return Response.json({nonce:'ok'})
    throw Error('回覆遺失')
  })
  assert.equal((await client.request('nonce')).nonce,'ok')
  await assert.rejects(client.request('solo',{id:'one'}),/無法連上點數服務/)
  assert.deepEqual(calls,['/mobile/ready','/mobile/ready','/mobile/nonce','/mobile/solo'])
})

// 只在回送位址使用臨時測試金鑰。測試簽章驗證、帳號綁定及重送，不連 Google 或正式廣告服務。
test('Google 登入與刪除對象、獎勵簽章、重送及開發入口隔離',async t=>{
  const real=globalThis.fetch
  const google=generateKeyPairSync('rsa',{modulusLength:2048})
  const ad=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
  const server=createServer((req,res)=>{void mobile(req,res)})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{globalThis.fetch=real;server.close()})
  globalThis.fetch=async url=>{
    if(String(url)==='https://www.googleapis.com/oauth2/v3/certs')
      return Response.json({keys:[{kid:'k',...google.publicKey.export({format:'jwk'})}]})
    if(String(url)==='https://www.gstatic.com/admob/reward/verifier-keys.json')
      return Response.json({keys:[{keyId:17,pem:ad.publicKey.export({type:'spki',format:'pem'})}]})
    throw Error('非預期對外請求')
  }
  const addr=server.address()
  assert.ok(addr && typeof addr!=='string')
  const url='http://127.0.0.1:'+addr.port+'/mobile/'
  const ready=await real(url+'ready',{headers:{Origin:w.appOrigin}})
  assert.equal(ready.status,204)
  assert.equal(ready.headers.get('access-control-allow-origin'),w.appOrigin)
  assert.equal(ready.headers.get('cache-control'),'no-store')
  assert.equal((await real(url+'ready',{headers:{Origin:'https://example.invalid'}})).status,400)
  const post=async(route:string,data={},session='',expected=200)=>{
    const res=await real(url+route,{method:'POST',headers:{Origin:w.appOrigin,'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session}:{})},body:JSON.stringify(data)})
    assert.equal(res.status,expected,route)
    return await res.json() as {nonce:string,session:string,ticket:string,balance:number,deleted:boolean}
  }
  const as64=(o:object)=>Buffer.from(JSON.stringify(o)).toString('base64url')
  const issue=async(sub:string,aud=w.googleClient)=>{
    const {nonce}=await post('nonce')
    const iat=Math.floor(Date.now()/1000)
    const msg=as64({alg:'RS256',kid:'k'})+'.'+as64({sub,aud,iat,exp:iat+600,nonce,iss:'https://accounts.google.com'})
    return msg+'.'+sign('RSA-SHA256',Buffer.from(msg),google.privateKey).toString('base64url')
  }
  await post('test-login',{fixture:'fake'},'',401)
  await post('login',{token:await issue('U','different')},'',400)
  const token=await issue('U')
  const {session,balance}=await post('login',{token})
  assert.equal(balance,5000)
  // 從舊版政策頁進入的 Google 查詢只允許閱讀，不發放點數也不能當作遊戲登入憑證。
  const page=await real(url+'history')
  assert.match(await page.text(),/<meta name="referrer" content="strict-origin-when-cross-origin">/)
  const readOnly=async(path:string,payload:object,auth='')=>real(url+path,{method:'POST',headers:{
    Origin:w.site,'Content-Type':'application/json',Authorization:auth},body:JSON.stringify(payload)})
  const credential=await issue('U')
  const view=await readOnly('history',{token:credential,points:true})
  assert.equal(view.status,200)
  const data=await view.json() as {access:string;rows:{detail:string}[]}
  assert.equal(data.rows.length,1)
  assert.match(data.rows[0].detail,/首次贈點/)
  assert.equal((await readOnly('history',{token:credential})).status,400)
  assert.equal((await readOnly('history',{},'Reader '+data.access)).status,200)
  assert.equal((await readOnly('status',{},'Bearer '+data.access)).status,401)
  assert.equal((await readOnly('history-solo',{},'Reader '+data.access)).status,401)
  const unused=await readOnly('history',{token:await issue('NoAccount'),points:true})
  assert.deepEqual((await unused.json() as {rows:unknown[]}).rows,[])
  // 兩種登入即使名稱相同也不可共用點數或互刪。未設定、錯碼、停用都應拒絕。
  const code=randomBytes(16).toString('hex')
  const previous=process.env.GAME_DEMO_HASH
  t.after(()=>{if(previous===undefined)delete process.env.GAME_DEMO_HASH;else process.env.GAME_DEMO_HASH=previous})
  delete process.env.GAME_DEMO_HASH
  await post('demo-login',{code},'',400)
  process.env.GAME_DEMO_HASH=w.digest('code/'+code)
  await post('demo-login',{code:randomBytes(16).toString('hex')},'',400)
  await post('demo-login',{code:[]},'',400)
  const demo=await post('demo-login',{code:code.toUpperCase()})
  assert.equal(demo.balance,5000)
  assert.notEqual(w.identify(demo.session),w.identify(session))
  assert.notEqual(w.identify(demo.session),w.identify(w.login('shared').session))
  const id=randomBytes(16).toString('hex')
  for(let n=0;n<2;n++)assert.equal((await post('solo',{id,round:1},demo.session)).balance,4900)
  await post('solo',{id,close:true},demo.session)
  assert.equal((await post('demo-login',{code})).balance,4900)
  await post('demo-delete',{code},session,400)
  await post('delete',{token:await issue('U')},demo.session,400)
  await post('demo-delete',{code:''},demo.session,400)
  assert.ok((await post('demo-delete',{code},demo.session)).deleted)
  await post('status',{},demo.session,401)
  assert.equal((await post('demo-login',{code})).balance,5000)
  delete process.env.GAME_DEMO_HASH
  await post('demo-login',{code},'',400)
  assert.equal((await post('status',{},session)).balance,5000)
  await post('login',{token},'',400)
  await post('delete',{token:await issue('Other')},session,400)
  const {ticket}=await post('ticket',{},session)
  await post('test-ad',{ticket},session,400)
  const query='ad_network=1&ad_unit='+w.rewardUnit+'&custom_data='+ticket+'&reward_amount=1000&reward_item=%E9%BB%9E%E6%95%B8&timestamp='+Date.now()+'&transaction_id=local-check'
  const callback=(q:string)=>url+'ssv?'+q+'&signature='+sign('sha256',Buffer.from(q),ad.privateKey).toString('base64url')+'&key_id=17'
  const correct=callback(query)
  assert.match(fullUnit,/^ca-app-pub-\d{16}\/\d{10}$/)
  assert.equal(fullUnit.split('/')[1],w.rewardUnit)
  assert.equal((await real(callback(query.replace(w.rewardUnit,'ca-app-pub-0000000000000000/'+w.rewardUnit)))).status,400)
  const probe=query.replace('&custom_data='+ticket,'').replace(w.rewardUnit,'preview').replace('1000&','1&')
  assert.equal((await real(callback(probe))).status,200)
  const chineseProbe=probe.replace('%E9%BB%9E%E6%95%B8','點數')
  assert.equal((await real(callback(chineseProbe))).status,200)
  assert.equal((await real(callback(chineseProbe).replace('點數','點券'))).status,400)
  assert.equal((await real(callback(probe).replace('preview','changed'))).status,400)
  assert.equal((await real(callback(query.replace('1000&','1&')))).status,400)
  assert.equal((await real(callback(query.replace(ticket,'invalid-ticket')))).status,400)
  assert.equal((await real(callback(query.replace(w.rewardUnit,'other')))).status,400)
  assert.equal((await real(correct.replace('1000&','1001&'))).status,400)
  assert.equal((await post('status',{},session)).balance,5000)
  assert.equal((await real(callback(query.replace(w.rewardUnit,fullUnit).replace('%E9%BB%9E%E6%95%B8','點數')))).status,200)
  for(let i=0;i<2;i++)assert.equal((await real(correct)).status,200)
  assert.equal((await post('status',{},session)).balance,6000)
  assert.ok((await post('delete',{token:await issue('U')},session)).deleted)
  await post('status',{},session,401)
})
