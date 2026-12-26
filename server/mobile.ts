import type {IncomingMessage, ServerResponse} from 'node:http'
import {createPublicKey,timingSafeEqual,verify} from 'node:crypto'
import * as w from './wallet'

// 僅接受本遊戲的公開廣告單元編號或完整識別碼，兩種寫法都要驗簽。
export const fullUnit='ca-app-pub-5238757056245848/'+w.rewardUnit
const nonces=new Map<string,number>()
function nonce(){
  for(const [n,until] of nonces) if(until<Date.now()) nonces.delete(n)
  w.requireValid(nonces.size<4096,'請稍後再試。')
  const n=w.uid()
  nonces.set(n,Date.now()+5*60_000)
  return n
}

const verifiedKeys = new Map<string,{expires:number,keys:any[]}>()
async function keys(url:string) {
  const cache=verifiedKeys.get(url)
  if(cache && cache.expires>Date.now()) return cache.keys
  const response=await fetch(url,{signal:AbortSignal.timeout(7000)})
  if(!response.ok) throw Error('verification unavailable')
  const result=await response.json() as {keys:any[]}
  verifiedKeys.set(url,{keys:result.keys,expires:Date.now()+3600_000})
  return result.keys
}

// 使用 Google 公開金鑰檢查簽章、對象、期限及一次性驗證碼。只以 sub 識別帳號。
async function google(token:string) {
  const [head,data,sig,extra]=token.split('.')
  const decode=(s:string)=>JSON.parse(Buffer.from(s,'base64url').toString())
  const header=decode(head)
  w.requireValid(header.alg==='RS256' && sig && extra===undefined,'無效的登入。')
  const key=(await keys('https://www.googleapis.com/oauth2/v3/certs')).find(k=>k.kid===header.kid)
  w.requireValid(key && verify('RSA-SHA256',Buffer.from(head+'.'+data),createPublicKey({key,format:'jwk'}),Buffer.from(sig,'base64url')),'登入驗證失敗。')
  const p=decode(data)
  w.requireValid(['accounts.google.com','https://accounts.google.com'].includes(p.iss) && p.aud===w.googleClient &&
    typeof p.sub==='string' && p.sub.length>0 && p.exp*1000>Date.now() && p.iat*1000<=Date.now()+60000 &&
    (nonces.get(p.nonce)??0)>Date.now() && nonces.delete(p.nonce),'登入已失效，請重新登入。')
  return p.sub as string
}

// 2026-12-26 Steve Peng。審查人員以專用碼登入固定的示範帳號，不能指定其他玩家。
// 只接受本遊戲的隨機碼。主機未設定雜湊值或核對失敗時拒絕，成功後沿用一般點數規則。
function verifyDemo(code:unknown) {
  const expected=process.env.GAME_DEMO_HASH || ''
  const value=typeof code==='string'?code.trim().toLowerCase():''
  w.requireValid(/^[a-f0-9]{64}$/.test(expected) && /^[a-f0-9]{32}$/.test(value) &&
    timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(w.digest('code/'+value),'hex')),'示範存取碼無效，請重新輸入。')
}

// 依 Google 的 URI.getQuery() 範例處理中文「點數」。不更動欄位順序、分隔符或領獎編號。
async function reward(query:string) {
  const m=/^(.+)&signature=([^&]+)&key_id=(\d+)$/.exec(query)
  w.requireValid(m,'缺少廣告驗證。')
  const key=(await keys('https://www.gstatic.com/admob/reward/verifier-keys.json')).find(k=>String(k.keyId)===m[3])
  w.requireValid(key,'查無廣告驗證金鑰。')
  const signature=Buffer.from(decodeURIComponent(m[2]),'base64url')
  const utf8=m[1].replace(/(^|&)reward_item=%E9%BB%9E%E6%95%B8(?=&|$)/i,'$1reward_item=點數')
  const valid=(data:string)=>verify('sha256',Buffer.from(data),key.pem,signature)
  const rawOK=valid(m[1])
  w.requireValid(rawOK || (utf8!==m[1] && valid(utf8)),'廣告驗證失敗。')
  const p=new URLSearchParams(m[1])
  const tx=p.get('transaction_id')
  const ticket=p.get('custom_data')
  const unit=p.get('ad_unit')
  const unitOK=unit===w.rewardUnit || unit===fullUnit, amountOK=p.get('reward_amount')==='1000'
  // 2026-12-26 Steve Peng。後台驗證網址未帶玩家領獎編號。驗簽後只回應，不異動點數。
  if(!ticket){
    console.info('AdMob URL check',{unitOK,amountOK,transaction:!!tx,rawOK,full:unit===fullUnit})
    return
  }
  w.requireValid(unitOK && amountOK && tx && tx.length<=128,'獎勵資料有誤。')
  w.grant(ticket,tx)
}

function management() {
  const n=nonce()
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${w.title}｜帳號管理</title><style>body{max-width:35em;margin:10vh auto;padding:1.5rem;line-height:1.8;background:#112734;color:#fff}button{padding:12px;font-size:16px}</style>
  <h1>${w.title}｜刪除遊戲帳號</h1><p>登入後按下刪除並確認，將移除這款遊戲的伺服器帳號、剩餘點數、交易、檢舉及封鎖紀錄。此操作無法還原。另一款遊戲和 Google 帳號不受影響。裝置上的本機棋譜與設定可在 Android 清除應用程式資料。</p>
  <div id="signin"></div><button hidden id="erase">刪除此遊戲帳號及點數</button><p id="status" role="status"></p>
  <script>const button=document.getElementById('erase')
  function init(){google.accounts.id.initialize({client_id:'${w.googleClient}',nonce:'${n}',callback:({credential})=>{
  button.hidden=false;button.onclick=async()=>{if(!confirm('確定永久刪除「${w.title}」帳號及餘額？'))return;button.disabled=true;
  try{const r=await fetch('/mobile/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:credential})})
  const j=await r.json();document.getElementById('status').textContent=j.error||'已刪除遊戲帳號。'}
  catch{document.getElementById('status').textContent='請重新整理後確認結果。'} }
  }});google.accounts.id.renderButton(document.getElementById('signin'),{theme:'outline'})}</script>
  <script async src="https://accounts.google.com/gsi/client" onload="init()"></script></html>`
}

export async function mobile(req:IncomingMessage,res:ServerResponse){
  const url=req.url||'', route=url.split('?')[0].slice('/mobile/'.length)
  const origin=req.headers.origin
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Content-Type','application/json; charset=utf-8')
  try{
    if(origin){
      w.requireValid(origin===w.appOrigin || origin===w.site || (w.sandbox && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)),'不支援的來源。')
      res.setHeader('Access-Control-Allow-Origin',origin)
      res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization')
      res.setHeader('Access-Control-Allow-Methods','POST,GET,OPTIONS')
    }
    if(req.method==='OPTIONS') return res.writeHead(204).end()
    if(req.method==='GET' && route==='account') {
      res.setHeader('Content-Type','text/html; charset=utf-8')
      return res.end(management())
    }
    if(req.method==='GET' && route==='ssv') {
      await reward(url.slice(url.indexOf('?')+1))
      return res.end('{}')
    }
    w.requireValid(req.method==='POST' && req.headers['content-type']?.startsWith('application/json'),'請求格式錯誤。')
    let raw=''
    for await (const chunk of req){raw+=chunk;w.requireValid(raw.length<=12000,'資料過長。')}
    const body=JSON.parse(raw||'{}')
    const json=(value:unknown)=>res.end(JSON.stringify(value))
    if(route==='nonce') return json({nonce:nonce()})
    if(route==='login') return json(w.login(await google(body.token)))
    if(route==='demo-login' || route==='demo-delete') {
      verifyDemo(body.code)
      if(route==='demo-login') return json({...w.login('shared','demo'),demo:true})
      const active=w.identify(req.headers.authorization?.replace(/^Bearer /,''))
      w.requireValid(active===w.digest('demo/shared'),'請先登入示範帳號。')
      w.erase('shared','demo')
      return json({deleted:true})
    }
    if(route==='delete') {
      const subject=await google(body.token)
      if(origin===w.appOrigin || req.headers.authorization) {
        const active=w.identify(req.headers.authorization?.replace(/^Bearer /,''))
        w.requireValid(active===w.digest('google/'+subject),'請選擇目前登入的 Google 帳號。')
      }
      w.erase(subject)
      return json({deleted:true})
    }
    if(w.sandbox && route==='test-login' && /^[a-zA-Z0-9_-]{1,50}$/.test(body.fixture)) return json(w.login('test-'+body.fixture))
    const token=(req.headers.authorization||'').replace(/^Bearer /,'')
    const user=w.identify(token)
    switch(route) {
      case 'status': break
      case 'logout': w.logout(token);return json({})
      case 'daily': return json(w.refill(user))
      case 'ticket': return json({ticket:w.issueTicket(user)})
      case 'test-ad':
        w.requireValid(w.sandbox,'此服務不開放測試。')
        w.grant(body.ticket,'test-'+body.ticket)
        break
      case 'solo': {
        w.requireValid(typeof body.id==='string' && /^[a-f0-9-]{32,36}$/.test(body.id),'無效的對局。')
        const id='solo/'+body.id
        w.atomic(()=>{
          if(body.close) w.release(user,id)
          else if(body.keep)w.refreshHold(user,id)
          else {
            if(body.round===1) w.reserve(user,id)
            w.deal(user,id,body.round)
          }
        })
        break
      }
      default:return res.writeHead(404).end('{}')
    }
    return json(w.wallet(user))
  }catch(e){
    const error=w.reason(e)
    if(route==='ssv' && url.includes('signature=')) console.warn('AdMob SSV rejected',error)
    res.writeHead(error==='請重新登入。'?401:400).end(JSON.stringify({error}))
  }
}
