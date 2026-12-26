import { account, base, inApp, session, visitor } from './account'

const game='mahjong'
function server(){
  if(inApp)return base
  if(location.protocol==='file:' || (window as Window & {localFiles?:unknown}).localFiles)return ''
  return (import.meta.env.VITE_WS_URL as string|undefined)?.replace(/^ws/,'http') ||
    (['127.0.0.1','localhost'].includes(location.hostname)?'http://127.0.0.1:8787':'https://cbc6r6ef.basicdeploy.com')
}

export type LogRow={at:number,ref:string,mode:string,detail:string}
type Page={rows:LogRow[],next:number|null}
function scope(){return game+'-pending-history-'+(inApp?account:'web')}

// 僅傳給這款遊戲的主機。查詢不經過餘額更新流程，也不把訪客識別碼放在網址。
async function post(route:string,body:object){
  const origin=server()
  if(!origin)throw Error('請在連線版開啟個人遊戲歷程。')
  const auth=inApp?'Bearer '+session:'Visitor '+visitor()
  const response=await fetch(origin+'/mobile/'+route,{method:'POST',credentials:'omit',cache:'no-store',
    redirect:'error',headers:{'Content-Type':'application/json',Authorization:auth},
    body:JSON.stringify(body),signal:AbortSignal.timeout(10000)})
  const result=await response.json()
  if(!response.ok)throw Error(result.error||'請重新開啟遊戲後再試。')
  return result
}

type Pending={id:string,phase:string,round?:number,streak?:number,variant?:string,outcome?:string,moves?:number,delta?:number}
let syncing:Promise<void>|undefined
function pending(key:string):Pending[]{
  try{
    const rows=JSON.parse(localStorage.getItem(key)||'[]')
    return Array.isArray(rows)?rows:[]
  }catch{return []}
}

// 本機結算先暫存到該帳號，待連線後重送。相同對局、莊次及階段由主機去重，重送不走扣點路徑。
export function syncHistory(){
  if(syncing)return syncing
  if(!server() || (inApp && (!account || !session)))return
  const key=scope()
  syncing=(async()=>{
    while(key===scope()){
      const row=pending(key)[0]
      if(!row)return
      try{
        if(!(await post('history-solo',row)).saved)return
        const rows=pending(key)
        if(JSON.stringify(rows[0])===JSON.stringify(row)){
          rows.shift()
          if(rows.length)localStorage.setItem(key,JSON.stringify(rows))
          else localStorage.removeItem(key)
        }
      }catch{return}
    }
  })().finally(()=>{syncing=undefined})
  return syncing
}
export function reportSolo(row:Pending){
  if(!row.id || !server())return
  try{
    const key=scope()
    const rows=pending(key)
    rows.push(row)
    localStorage.setItem(key,JSON.stringify(rows))
    void syncHistory()
  }catch{void post('history-solo',row).catch(()=>{})}
}
export function clearPending(){
  try{localStorage.removeItem(scope())}catch{}
}
export async function getHistory(date:string,points:boolean,before?:number){
  await syncHistory()
  const data:Page=await post('history',{date,points,before})
  return {...data,pending:pending(scope()).length}
}
