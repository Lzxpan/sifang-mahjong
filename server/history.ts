import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { digest, dir, game, pointLog, requireValid, soloPaid } from './wallet'

// 2026-12-26 Steve Peng。對局另存到遊戲資料目錄，不寫點數帳本或房間快照。
// 以主機收件時間保留三十七日，讓第三十日提出的申請仍有七日可調閱。
const day = 86_400_000
const retention = 37 * day
const db = new DatabaseSync(dir === ':memory:' ? dir : join(dir,game+'-history.sqlite'))
// 2026-12-30 Steve Peng。啟動時先等候歷程復原，避免首次開啟 WAL 立即失敗。對局期間仍只等 50 毫秒。
db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, ref TEXT NOT NULL,
    phase TEXT, at INTEGER NOT NULL, mode TEXT NOT NULL, detail TEXT NOT NULL,
    UNIQUE(owner,ref,phase)
  );
  CREATE INDEX IF NOT EXISTS personal ON events(owner,id DESC);
  CREATE INDEX IF NOT EXISTS expiry ON events(at);
  PRAGMA busy_timeout=50;`)
const insert=db.prepare('INSERT OR IGNORE INTO events(owner,ref,phase,at,mode,detail) VALUES(?,?,?,?,?,?)')
const purge=db.prepare('DELETE FROM events WHERE id IN (SELECT id FROM events WHERE at<? ORDER BY at LIMIT 1000)')
export function expireHistory(){
  try { purge.run(Date.now()-retention) }
  catch { console.error('無法清理逾期遊戲歷程') }
}
expireHistory()
setInterval(expireHistory,60_000).unref()

const ownerOf=(user:string)=>digest('history/'+user)
const refOf=(user:string,match:string)=>digest('ref/'+user+'/'+match).slice(0,16)
// 僅記錄本人可見的事件。相同對局同一階段重送只留一筆，斷線等可重複事件使用 null。
export function record(user:string,match:string,phase:string|null,mode:string,detail:string){
  try {
    insert.run(ownerOf(user),refOf(user,match),phase,Date.now(),mode,detail)
    return true
  } catch {
    // 磁碟異常不可使已生效的落子、出牌或扣點被重送。
    console.error('無法寫入遊戲歷程')
    return false
  }
}

export function paidStart(user:string,id:string,round:number){
  record(user,id,'charge/'+round,'電腦對戰','第 '+round+' 莊，已扣 100 點')
}

// 電腦對戰結果由裝置回報，只接受列舉和數值，不能寫入連線勝負或增減點數。
export function recordSolo(user:string,app:boolean,b:Record<string,unknown>){
  const {id,phase}=b
  requireValid(typeof id==='string' && /^(?:[0-9a-f]{32}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.test(id),'對局編號有誤。')
  const match='solo/'+id
  const check=(v:unknown,min:number,max:number)=>{
    requireValid(typeof v==='number' && Number.isSafeInteger(v) && v>=min && v<=max,'對局資料有誤。')
    return v
  }
  const round=check(b.round,1,4),streak=check(b.streak,0,10000)
  const label='第 '+round+' 莊'+(streak?'，連莊 '+streak+' 次':'')
  requireValid(phase==='start'||phase==='end'||phase==='leave','對局狀態有誤。')
  let detail=label+(phase==='start'?'，開局':'，離桌')
  if(phase==='end'){
    requireValid(typeof b.outcome==='string' && ['流局','自摸','胡牌','放銃','未胡牌'].includes(b.outcome),'結算有誤。')
    detail=label+'，'+b.outcome+'，本局得分 '+check(b.delta,-10000000,10000000)
  }
  requireValid(!app || soloPaid(user,id,round),'查無這場電腦對戰。')
  requireValid(record(user,match,phase+'/'+round+'/'+streak,'電腦對戰 · 裝置回報',detail),'歷程暫時無法儲存。')
}

function payment(user:string,r:Record<string,unknown>){
  const [type,...parts]=String(r.event).split('/')
  const round=type==='round'?parts.pop():null
  const action:Record<string,string>={start:'正式開局',round:'第 '+round+' 莊',hold:'預留 400 點',release:'解除剩餘預留',welcome:'首次贈點',daily:'每日補點',reward:'廣告獎勵'}
  const play=['start','round','hold','release'].includes(type)
  return {id:r.id,at:r.at,ref:play?refOf(user,parts.join('/')):'',
    mode:play?(parts[0]==='solo'?'電腦對戰':'連線對戰'):'點數',
    detail:(action[type]??'點數異動')+'　'+(Number(r.delta)>0?'+':'')+r.delta+' 點，總額 '+r.after_balance+' 點'}
}

// 查詢人由驗證層決定。按台灣日期篩選，固定每頁五十筆，避免同一毫秒或翻頁時新增資料導致重複。
export function history(user:string,app:boolean,b:Record<string,unknown>){
  const now=Date.now(), cutoff=now-retention
  const before=b.before??Number.MAX_SAFE_INTEGER
  requireValid(typeof before==='number' && Number.isSafeInteger(before) && before>0,'頁碼有誤。')
  let from=cutoff, until=now+1
  if(b.date!==undefined && b.date!==''){
    requireValid(typeof b.date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date),'查詢日期有誤。')
    const start=Date.parse(b.date+'T00:00:00+08:00')
    requireValid(Number.isFinite(start) && new Date(start+28800000).toISOString().slice(0,10)===b.date,'查詢日期有誤。')
    from=Math.max(cutoff,start)
    until=Math.min(until,start+day)
  }
  requireValid(!b.points || app,'網頁版沒有點數紀錄。')
  const rows=b.points ? pointLog(user,from,until,before).map(r=>payment(user,r)) :
    db.prepare('SELECT id,at,ref,mode,detail FROM events WHERE owner=? AND at>=? AND at<? AND id<? ORDER BY id DESC LIMIT 51')
      .all(ownerOf(user),from,until,before)
  return {rows:rows.slice(0,50).map(({at,ref,mode,detail})=>({at,ref,mode,detail})),next:rows.length>50?rows[49].id:null}
}
