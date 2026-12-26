import { useEffect,useRef,useState,type ReactNode } from 'react'
import rating15 from './tw-rating-15.jpg?inline'
import { createPortal } from 'react-dom'
import { connectHost, native, request, inApp, testing, demo, fixture, account, restorePrefs, rememberPrefs, type Wallet } from './account'
import './wallet.css'
import { clearPending, getHistory, syncHistory, type LogRow } from './personal'

const name='四方好局'
const brand=import.meta.env.BASE_URL+'icon-512.png'
function amount(n:number){return n.toLocaleString('en-US')+' 點'}
function errorText(e:unknown){return e instanceof Error?e.message:'操作失敗，請稍後再試。'}

// 只有玩家主動查詢才開啟對話框；不在棋盤、牌桌或網路同步流程載入歷程。
export function HistoryButton(){
  const [open,show]=useState(false)
  return <>
    <button className="personal-link" type="button" onClick={()=>show(true)}>個人遊戲歷程</button>
    {open&&createPortal(<HistoryReader close={()=>show(false)}/>,document.body)}
  </>
}

function HistoryReader({close}:{close:()=>void}){
  const reader=useRef<HTMLDialogElement>(null)
  const [rows,setRows]=useState<LogRow[]>([]),[next,more]=useState<number|null>(null)
  const [day,date]=useState(''),[points,cost]=useState(false),[loading,busy]=useState(false)
  const [message,status]=useState('')
  async function read(value:string,ledger:boolean,before?:number){
    busy(true)
    if(!before){setRows([]);more(null)}
    date(value);cost(ledger);status('正在查詢…')
    try{
      const data=await getHistory(value,ledger,before)
      setRows(old=>before?[...old,...data.rows]:data.rows)
      more(data.next)
      status((!data.rows.length&&!before?'查無這段時間的紀錄。':'')+(data.pending?'還有電腦對戰紀錄等候傳送，請稍後再查。':''))
    }catch(e){status(e instanceof TypeError?'無法連線，請確認網路後再查詢。':errorText(e))}
    finally{busy(false)}
  }
  useEffect(()=>{
    const dialog=reader.current!
    const back=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){
        e.preventDefault()
        e.stopImmediatePropagation()
        dialog.close()
      }
    }
    dialog.showModal()
    document.addEventListener('keydown',back,true)
    void read('',false)
    return ()=>document.removeEventListener('keydown',back,true)
  },[])
  return <dialog className="personal-history" ref={reader} aria-label="個人遊戲歷程" onClose={close}>
    <header><strong>個人遊戲歷程</strong><button type="button" onClick={()=>reader.current?.close()}>關閉歷程</button></header>
    <section>
      <p>最近 37 天，依台灣時間顯示。{inApp?'對局編號可用來核對扣點。':'僅限這個瀏覽器的訪客紀錄。清除網站資料後將無法再查詢。'}</p>
      <div><label>日期 <input type="date" value={day} disabled={loading} onChange={e=>void read(e.target.value,points)}/></label>
      {day&&<button disabled={loading} onClick={()=>void read('',points)}>全部日期</button>}
      <button disabled={loading} aria-pressed={!points} onClick={()=>void read(day,false)}>對局歷程</button>
      {inApp&&<button disabled={loading} aria-pressed={points} onClick={()=>void read(day,true)}>點數紀錄</button>}</div>
      <ol>{rows.map((row,i)=><li key={i}>
        <small>{new Date(row.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})}　{row.mode}</small>
        <div>{row.detail}</div>{row.ref&&<small>對局 {row.ref}</small>}
      </li>)}</ol>
      <p role="status">{message}</p>
      {next&&<button disabled={loading} onClick={()=>void read(day,points,next)}>載入更早的紀錄</button>}
    </section>
  </dialog>
}

// 只在玩家開啟時載入安裝包內的條款。Android 返回鍵先關閉條款，不離開帳號頁。
function TermsButton({busy}:{busy:boolean}){
  const reader=useRef<HTMLDialogElement>(null)
  const [open,setOpen]=useState(false)
  useEffect(()=>{
    if(!open)return
    const dialog=reader.current!
    const back=(e:KeyboardEvent)=>{
      if(e.key!=='Escape')return
      e.preventDefault()
      e.stopImmediatePropagation()
      dialog.close()
    }
    dialog.showModal()
    document.addEventListener('keydown',back,true)
    return ()=>document.removeEventListener('keydown',back,true)
  },[open])
  return <>
    <button type="button" disabled={busy} onClick={()=>setOpen(true)}>遊戲服務條款</button>
    {open&&<dialog className="terms-reader" ref={reader} aria-label="遊戲服務條款" onClose={()=>setOpen(false)}>
      <header><strong>{name}</strong><button type="button" onClick={()=>reader.current?.close()}>關閉條款</button></header>
      <iframe title="遊戲服務條款及未成年人使用說明" sandbox="" src={import.meta.env.BASE_URL+'terms.html#app'}/>
    </dialog>}
  </>
}

// 示範存取碼只送往所屬遊戲的主機，驗證成功後清空，不寫入玩家設定。
export function AccountGate({children}:{children:ReactNode}){
  useEffect(()=>{
    void syncHistory()
    const resume=()=>{void syncHistory()}
    window.addEventListener('online',resume)
    return ()=>window.removeEventListener('online',resume)
  },[])
  const [ready,setReady]=useState(false),[signed,sign]=useState(false)
  const [useCode,setUseCode]=useState(false),[code,setCode]=useState('')
  const [busy,work]=useState(false),[error,notice]=useState('')
  function initialize(){connectHost().then(()=>{setReady(true);notice('')}).catch(e=>notice(errorText(e)))}
  useEffect(()=>{
    if(!inApp)return
    initialize()
    const out=()=>{sign(false);notice('請重新登入。')}
    window.addEventListener('account-out',out)
    return ()=>window.removeEventListener('account-out',out)
  },[])
  async function login(){
    if(!ready){initialize();return}
    work(true);notice('')
    try{
      const info=useCode?await request('demo-login',{code}):testing?await request('test-login',{fixture}):await request('login',{
        token:(await native('login',{nonce:(await request('nonce')).nonce})).token})
      setCode('');setUseCode(false)
      await restorePrefs()
      if(sessionStorage.getItem('owner')!==info.account){
        for(const key of ['mist-banqi.room.v1','sifang-seat','mist-entered'])sessionStorage.removeItem(key)
        sessionStorage.setItem('owner',info.account)
      }
      // 電腦桌不存局面。程式曾被關閉時，先結清這台裝置上次未退桌的預留額度。
      const slot='sifang-local-'+info.account
      const previous=localStorage.getItem(slot)
      if(previous){
        await request('solo',{id:previous,close:true})
        localStorage.removeItem(slot)
        rememberPrefs()
      }
      sign(true)
      void syncHistory()
    }catch(e){notice(errorText(e))}finally{work(false)}
  }
  if(!inApp || signed)return children
  return <section className="game-account gate" style={{backgroundImage:'linear-gradient(90deg,#061726ef,#0a1a26d9), url('+brand+')'}}>
    <div className="wallet-card"><div className="entry-login">
    <div className="entry-brand"><img src={brand} alt=""/><h1>{name}</h1></div>
    {useCode?<form autoComplete="off" onSubmit={e=>{e.preventDefault();if(!busy)void login()}}>
      <p>示範帳號由審查人員共用，請勿輸入個人資料。</p>
      <input className="demo-code" type="password" aria-label="示範存取碼" placeholder="示範存取碼" required
        autoComplete="off" disabled={busy} value={code} onChange={e=>setCode(e.target.value)}/>
      <button disabled={busy||!code.trim()} type="submit">{busy?'登入中…':'確認登入'}</button>
      <button type="button" disabled={busy} onClick={()=>{setCode('');notice('');setUseCode(false)}}>返回</button>
    </form>:<>
    <p>首次登入贈送 5,000 點。隔天起，每天另補足 500 點免費點數。</p>
    <button className="google-entry" disabled={busy||!ready&&!error} onClick={login}>{busy?'登入中…':!ready?(error?'重新連線':'準備中…'):testing?'進入本機測試局':'使用 Google 帳戶登入'}</button>
    {!testing&&ready&&<button disabled={busy} onClick={()=>{notice('');setUseCode(true)}}>示範登入</button>}</>}
    <p role="status">{error|| (useCode?'':testing?'測試版 · 點數和正式帳戶分開':'使用 Google 帳號識別玩家，點數分遊戲保存。')}</p>
    </div><div className="entry-safety">
    <div className="entry-rating" aria-label="台灣遊戲分級與警語">
      <img src={rating15} width="48" height="48" alt="輔導十五歲級"/>
      <div><strong>台灣輔導十五歲級 · 未滿十五歲不得使用</strong><br/>牌類及益智娛樂（麻將）</div>
    </div>
    <div className="entry-notice">
      <p>請留意遊戲時間，避免沉迷。不得利用本遊戲賭博或從事違法行為。</p>
      <p>未滿十八歲的玩家須先由法定代理人閱讀、了解並同意全部條款。條款變更時也須重新取得同意。</p>
      <p>需要 Android 8.0 以上、可用的 Android System WebView 和網路連線。</p>
    </div>
    <div className="entry-links"><TermsButton busy={busy}/>
      <button disabled={busy} onClick={()=>void native('policy').catch(e=>notice(errorText(e)))}>隱私權政策</button>
    </div></div></div>
  </section>
}

export function WalletPanel({lobby}:{lobby:boolean}){
  const [info,update]=useState<Wallet>(), [visible,show]=useState(false),[message,notify]=useState('')
  const [busy,work]=useState(false),[retry,setRetry]=useState<{run:()=>void}>()
  const [confirmDelete,confirmRemoval]=useState(false)
  const [deleteCode,setDeleteCode]=useState('')
  async function run(task:()=>Promise<void>){
    work(true);notify('')
    try{await task()}catch(e){notify(errorText(e))}finally{work(false)}
  }
  useEffect(()=>{
    if(!inApp)return
    const change=(e:Event)=>update((e as CustomEvent).detail)
    const issue=(e:Event)=>{
      const d=(e as CustomEvent).detail
      notify(d.message);setRetry(d.retry?{run:d.retry}:undefined);show(true)
    }
    window.addEventListener('account-change',change)
    window.addEventListener('account-error',issue)
    return ()=>{window.removeEventListener('account-change',change);window.removeEventListener('account-error',issue)}
  },[])
  useEffect(()=>{
    if(!inApp || !lobby)return
    const refresh=()=>{void request('status').catch(()=>{})}
    refresh()
    window.addEventListener('focus',refresh)
    return ()=>window.removeEventListener('focus',refresh)
  },[lobby])
  // 長時間停在首頁時，依伺服器提供的換日時間重新查詢，不採用手機日期發點。
  useEffect(()=>{
    if(!lobby || !info?.nextDayInMs)return
    const timer=setTimeout(()=>{void request('status').catch(()=>{})},info.nextDayInMs)
    return ()=>clearTimeout(timer)
  },[lobby,info])
  if(!inApp)return null
  async function watch(){
    notify('正在載入獎勵廣告，請稍候。')
    const {ticket}=await request('ticket')
    const before=(await request('status')).saved
    const ad=await native('ad',{ticket})
    if(ad.state!=='earned'){notify('未完成獎勵條件，未加點。');return}
    notify('廣告已看完，正在確認 1,000 點是否入帳。')
    if(testing)await request('test-ad',{ticket})
    for(let i=0;i<6;i++){
      const after=await request('status')
      if(after.saved>=before+1000){notify('已領取 1,000 點');return}
      await new Promise(r=>setTimeout(r,1800))
    }
    notify('獎勵核對中，稍後請重新查看餘額。')
  }
  async function exit(remove=false){
    if(remove){
      if(testing)throw Error('本機測試帳號不使用 Google 刪除流程。')
      if(demo)await request('demo-delete',{code:deleteCode})
      else {
        const {token}=await native('login',{nonce:(await request('nonce')).nonce})
        await request('delete',{token})
      }
      clearPending()
      await restorePrefs(true)
      localStorage.removeItem('sifang-local-'+account)
    }else await request('logout')
    if(!demo)await native('logout')
    location.reload()
  }
  const close=()=>{show(false);notify('');confirmRemoval(false);setDeleteCode('');setRetry(undefined)}
  return createPortal(<>
    {lobby && !visible && <div className="lobby-wallet">
      <button className="coin-entry" disabled={busy} onClick={()=>{show(true);void run(async()=>{await request('status')})}}><b aria-hidden="true">點</b>{info?amount(info.available):'查看點數'}</button>
      <button className="coin-entry watch-reward" disabled={busy} onClick={()=>{show(true);void run(watch)}}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2" y="4" width="20" height="16" rx="4"/><path d="M10 8.5 16 12l-6 3.5Z" fill="currentColor" strokeLinejoin="round"/></svg>
        看完廣告領取 1,000 點
      </button>
    </div>}
    {visible && <div className="game-account" role="dialog" aria-label="我的點數"><div className="wallet-sheet">
      <header><strong>{name}　{info?amount(info.available):'我的點數'}</strong><button disabled={busy} onClick={close}>關閉</button></header>
      {confirmDelete?<><p>刪除後無法取回本遊戲帳號、剩餘點數及交易紀錄。另一款遊戲及 Google 帳號不受影響。</p>
        {demo&&<input className="demo-code" type="password" autoComplete="off" aria-label="再次輸入示範存取碼" placeholder="再次輸入示範存取碼"
          disabled={busy} value={deleteCode} onChange={e=>setDeleteCode(e.target.value)}/>}
        <button disabled={busy||demo&&!deleteCode.trim()} onClick={()=>void run(()=>exit(true))}>{demo?'永久刪除示範帳號':'以 Google 確認並永久刪除'}</button>
        <button disabled={busy} onClick={()=>{confirmRemoval(false);setDeleteCode('')}}>取消</button></>:<>
        {info && <p>免費點數 {amount(info.free)}　保留點數 {amount(info.saved)}<br/>
          首次登入隔天起，每天補到 500 點，先用免費點數。<br/>
          首次贈點和廣告獎勵都會保留，可累加。</p>}
        <p>{info?.held?'本桌另預留 '+amount(info.held)+'。':''}入桌預留 400 點，實際參與每莊扣 100 點，連莊不重扣。</p>
        {retry && <button disabled={busy} onClick={()=>{close();retry.run()}}>重試開局</button>}
        {lobby && <><button className="gold-action" disabled={busy} onClick={()=>void run(watch)}>完成獎勵廣告，領取 1,000 點</button>
        <footer><button disabled={busy} onClick={()=>void run(async()=>{await native('privacy')})}>廣告隱私</button>
        <button disabled={busy} onClick={()=>void run(async()=>{await native('policy')})}>隱私權政策</button>
        <TermsButton busy={busy}/>
        <HistoryButton/>
        <button disabled={busy} onClick={()=>void run(()=>exit())}>登出</button>
        {!testing&&<button disabled={busy} onClick={()=>confirmRemoval(true)}>刪除帳號</button>}</footer></>}
        {!lobby&&<p>需要補點時，請回到首頁按「看完廣告領取 1,000 點」。</p>}</>}
        <p role="status">{message||(busy?'處理中…':'')}</p>
      </div></div>}
    </>,document.body)
}
