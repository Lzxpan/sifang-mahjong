import { useEffect,useRef,useState } from 'react'
import { createPortal } from 'react-dom'
import { MessageCircle, Send, X } from 'lucide-react'
import type { RoomView, Line } from './wire'
import { cast } from './media'
import './chat.css'

type Props={
  room:RoomView; lines:Line[]
  send:(text:string)=>boolean
  moderate:(seat:number,action:'block'|'unblock'|'report',id?:string)=>boolean
}

// 同桌真人共用一個聊天視窗。訊息只保留在這次入桌期間，送出的內容由伺服器回傳。
export function TableChat({room,lines,send,moderate}:Props){
  const [open,show]=useState(false)
  const [draft,edit]=useState('')
  const [last,read]=useState('')
  const [tools,toggle]=useState(false)
  const [warn,setWarn]=useState('')
  const log=useRef<HTMLDivElement>(null)
  const latest=lines.at(-1)
  const name=(seat:number,c:number)=>(seat+1)+' 號 · '+cast[c][0]
  const count=Array.from(draft.trim()).length
  useEffect(()=>{
    if(!open)return
    read(latest?.id??'')
    if(log.current)log.current.scrollTop=log.current.scrollHeight
    const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();show(false)}}
    window.addEventListener('keydown',close,true)
    return ()=>window.removeEventListener('keydown',close,true)
  },[open,latest])
  function submit(){
    if(!count || count>200)return
    if(send(draft.trim())){edit('');setWarn('')}
    else setWarn('請確認已連線並同意聊天規範。')
  }
  return <><button className="chat-toggle" aria-label="牌桌聊天" onClick={()=>show(!open)}>
    <MessageCircle/>{!open && latest && latest.id!==last && latest.seat!==room.seat && <i/>}
  </button>
  {open && createPortal(<section aria-label="同桌聊天" className="table-chat">
    <header><strong>同桌聊天</strong><button onClick={()=>toggle(!tools)}>{tools?'返回訊息':'玩家管理'}</button>
      <button aria-label="關閉聊天" onClick={()=>show(false)}><X size={18}/></button></header>
    {tools?<div className="tc-lines">{room.roster.map((s,i)=>{
      if(i===room.seat || !['玩家','離線'].includes(s.status))return null
      const blocked=room.blocked?.includes(i)
      return <div className="tc-player" key={i}><span>{name(i,s.char)}</span>
        <button onClick={()=>moderate(i,blocked?'unblock':'block')}>{blocked?'解除封鎖':'封鎖'}</button>
        <button onClick={()=>moderate(i,'report')}>檢舉玩家</button></div>
    })}</div>:<>
    <div className="tc-lines" role="log" aria-live="polite" ref={log}>
      {!lines.length&&<p>和同桌的牌友打聲招呼吧！</p>}
      {lines.map(line=><div key={line.id} className={line.seat===room.seat?'mine':''}>
        <small>{line.seat===room.seat?'你':name(line.seat,line.char)}</small>
        {line.seat!==room.seat&&<button aria-label="檢舉訊息" onClick={()=>moderate(line.seat,'report',line.id)}>檢舉</button>}
        <p dir="auto">{line.text}</p>
      </div>)}
    </div>
    <form onSubmit={e=>{e.preventDefault();submit()}}>
      <input aria-label="聊天訊息" placeholder="輸入訊息…" value={draft} maxLength={400}
        onChange={e=>{edit(e.target.value);setWarn('')}}
        onKeyDown={e=>{if(e.key==='Enter' && e.nativeEvent.isComposing)e.preventDefault()}}/>
      <button disabled={count===0||count>200} aria-label="送出訊息"><Send size={18}/></button>
    </form>
    <small role="status">{warn|| (count>200?'每則最多 200 字。':count+' / 200　只限同桌玩家')}</small>
    </>}
  </section>,document.body)}
  </>
}
