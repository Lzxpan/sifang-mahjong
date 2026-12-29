// 2026-12-26 Steve Peng。App 由本機載入遊戲，網頁玩家維持原有免費流程。
type Reply = {id:number; base:string; token:string; state:string; debug:boolean; fixture?:string; error?:string}
type Bridge = {postMessage:(message:string)=>void; onmessage?:(event:MessageEvent<string>)=>void}
const host=typeof window==='undefined'?undefined:(window as Window & {GameHost?:Bridge}).GameHost
export const inApp=!!host
export let base=''
export let session=''
export let account=''
export let testing=false
export let demo=false
export let fixture=''
export let balance=0
const waiting=new Map<number,(reply:Reply)=>void>()
let serial=0
if(host)host.onmessage=event=>{
  const data=JSON.parse(event.data) as Reply
  waiting.get(data.id)?.(data)
}
export function native(op:string,value:Record<string,string>={}):Promise<Reply>{
  if(!host)return Promise.reject(Error('請從 App 操作。'))
  const id=++serial
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{waiting.delete(id);reject(Error('操作逾時，請重試。'))},op==='config'?5000:180000)
    waiting.set(id,r=>{
      clearTimeout(timer)
      waiting.delete(id)
      if(r.error)reject(Error(r.error))
      else resolve(r)
    })
    host.postMessage(JSON.stringify({id,op,...value}))
  })
}
export type Wallet={balance:number;available:number;held:number;free:number;saved:number;nextDayInMs:number;minimum:number}
type Packet=Wallet & {account:string;session:string;ticket:string;nonce:string;error?:string;demo?:boolean}
export async function connectHost(){
  const config=await native('config')
  base=config.base
  testing=config.debug
  fixture=config.fixture??''
}
// 2026-12-30 Steve Peng。休眠時平台攔下 POST 預檢。首次或閒置後只重試匿名 GET，收到遊戲主機的 204 才送出原操作。
let readyUntil=0
async function wakeHost(){
  for(let attempt=0;attempt<4;attempt++){
    if(attempt)await new Promise(resolve=>setTimeout(resolve,1200))
    const response=await fetch(base+'/mobile/ready',{credentials:'omit',cache:'no-store',
      signal:AbortSignal.timeout(4000)}).catch(()=>null)
    if(response?.status===204)return
  }
  throw Error('主機尚未就緒。')
}
export async function request(path:string,payload:object={}):Promise<Packet>{
  if(!base)throw Error('請重新開啟遊戲。')
  let result:Packet
  let status=0
  try{
    if(Date.now()>=readyUntil)await wakeHost()
    const response=await fetch(base+'/mobile/'+path,{method:'POST',cache:'no-store',credentials:'omit',
      headers:{'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session}:{})},
      body:JSON.stringify(payload),signal:AbortSignal.timeout(16000)})
    status=response.status
    result=await response.json()
    readyUntil=Date.now()+60000
  }catch{readyUntil=0;throw Error('無法連上點數服務，請確認網路後再試。')}
  if(status===401){session='';window.dispatchEvent(new Event('account-out'))}
  if(result.error||status!==200)throw Error(result.error||'服務暫時無法使用。')
  if(result.session){session=result.session;account=result.account;demo=result.demo===true}
  if(typeof result.available==='number'){
    balance=result.available
    window.dispatchEvent(new CustomEvent('account-change',{detail:result}))
  }
  return result
}
// 僅保存本機設定，不把登入權杖、聊天室或對戰憑證存入偏好。
const prefKeys=()=>['sifang-prefs','sifang-results','sifang-local-'+account,'chat-rules-v1']
export async function restorePrefs(remove=false){
  const {state}=await native('prefs',remove?{account,save:''}:{account})
  const data=state && !remove ? JSON.parse(state) : {}
  for(const key of prefKeys()){
    if(typeof data[key]==='string')localStorage.setItem(key,data[key])
    else localStorage.removeItem(key)
  }
}
export function rememberPrefs(){
  if(!inApp || !account)return
  const save=JSON.stringify(Object.fromEntries(prefKeys().map(k=>[k,localStorage.getItem(k)])))
  void native('prefs',{account,save}).catch(()=>accountProblem(Error('無法儲存裝置上的設定。')))
}
export function inviteUrl(){
  return inApp?'https://lzxpan.github.io/sifang-mahjong/':location.origin+location.pathname
}
export function visitor(){
  let v:string|null=null
  try{v=localStorage.getItem('chat-visitor')}catch{}
  if(!v){
    v=crypto.randomUUID()
    try{localStorage.setItem('chat-visitor',v)}catch{}
  }
  return v
}
export function consent(ask=true) {
  try{if(localStorage.getItem('chat-rules-v1')==='yes')return true}catch{}
  if(!ask || !confirm('同意聊天規範後才能公開自訂暱稱或發言。請勿辱罵、歧視、騷擾、傳送色情、詐騙或個人資料。違規內容可檢舉及封鎖，經查證會限制發言。是否同意？'))return false
  try{localStorage.setItem('chat-rules-v1','yes');rememberPrefs()}catch{}
  return true
}
export function identity(){
  return {visitor:visitor(),rules:consent(false),...(inApp?{appSession:session}:{})}
}
export function accountProblem(e:unknown, retry?:()=>void) {
  window.dispatchEvent(new CustomEvent('account-error',{detail:{message:e instanceof Error?e.message:'請確認連線後重試。',retry}}))
}
export async function solo(id:string,round=1,close=false){
  if(inApp)await request('solo',{id,round,close})
}
