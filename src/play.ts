import { useEffect, useRef, useState } from "react";
import {
  type Game,
  type Move,
  type View,
  bot,
  legal,
  play,
  seats,
  start,
  view,
} from "./game";
import type { RequestMsg, ResponseMsg, RoomView } from "./wire";
import { base, identity, inApp, solo, consent, accountProblem, account, request, rememberPrefs } from './account'
import type { Line } from './wire'
import { asset } from "./media";
import { reportSolo } from "./personal";
export function usePlay() {
  const [lines, setLines] = useState<Line[]>([])
  const localId=useRef('')
  const pending=useRef(false)
  const [room, setRoom] = useState<RoomView>();
  const [game, setGame] = useState<View>();
  const [notice, setNotice] = useState("");
  const [connecting, setConnecting] = useState("");
  const cpu = useRef<Game | null>(null),
    depth = useRef(1);
  const ws = useRef<WebSocket | null>(null),
    retry = useRef(0),
    clock = useRef(0);
  const attempt = useRef(0);
  const send = (data: RequestMsg) => {
    const json=JSON.stringify(data)
    if(new TextEncoder().encode(json).length>1024){setNotice('訊息太長，請縮短後再送出。');return false}
    if(ws.current?.readyState!==1)return false
    ws.current.send(json)
    return true
  };
  function leave() {
    attempt.current++;
    clearTimeout(retry.current);
    clearTimeout(clock.current);
    send({ op: "leave" });
    ws.current?.close(1000);
    ws.current = null;
    try {
      sessionStorage.removeItem("sifang-seat");
    } catch {}
    if(localId.current && cpu.current && !cpu.current.result)
      reportSolo({id:localId.current,phase:'leave',round:cpu.current.round,streak:cpu.current.streak})
    if(!inApp)localId.current=''
    if(inApp && localId.current){
      const id=localId.current
      localId.current=''
      const release=async()=>{
        await solo(id,1,true)
        const slot='sifang-local-'+account
        if(localStorage.getItem(slot)===id){localStorage.removeItem(slot);rememberPrefs()}
      }
      void release().catch(e=>accountProblem(e,()=>{void release().catch(accountProblemOnly)}))
    }
    setLines([])
    cpu.current = null;
    setGame(undefined);
    setRoom(undefined);
    setConnecting("");
  }
  function accountProblemOnly(e:unknown){accountProblem(e)}
  async function local(chars: number[], level: number, id = inApp ? crypto.randomUUID() : crypto.randomUUID?.() ?? '') {
    if(pending.current)return
    leave();
    if(inApp){
      pending.current=true
      try{
        localStorage.setItem('sifang-local-'+account,id)
        rememberPrefs()
        await solo(id)
        localId.current=id
      }
      catch(e){accountProblem(e,()=>{void local(chars,level,id)});return}
      finally{pending.current=false}
    }
    depth.current = level;
    cpu.current = start(chars);
    if(!inApp){
      localId.current=id
      reportSolo({id,round:1,streak:0,phase:'start'})
    }
    setGame(view(cpu.current, 0));
  }
  async function next() {
    if (!cpu.current || pending.current || cpu.current.stage!=='end') return;
    const g = cpu.current;
    const proposed=start(g.players.map(p=>p.char),g)
    if(inApp && proposed.round!==g.round){
      pending.current=true
      try{await solo(localId.current,proposed.round)}
      catch(e){accountProblem(e,next);return}
      finally{pending.current=false}
    }
    if(cpu.current!==g)return
    cpu.current=proposed
    if(!inApp || proposed.round===g.round)
      reportSolo({id:localId.current,round:proposed.round,streak:proposed.streak,phase:'start'})
    setGame(view(cpu.current, 0));
  }
  // 電腦桌可能因連莊超過半小時，開著遊戲時延續未使用的預留額。
  useEffect(()=>{
    if(!inApp)return
    const timer=setInterval(()=>{
      const id=localId.current
      if(id)void request('solo',{id,keep:true}).catch(()=>{})
    },300000)
    return ()=>clearInterval(timer)
  },[])
  // 只在本機牌局完成時回報本人的結算，胡牌、放銃與流局不變更點數。
  function showLocal(g:Game){
    const result=g.result
    if(result)reportSolo({id:localId.current,round:g.round,streak:g.streak,phase:'end',
      outcome:result.win===-1?'流局':result.win===0?(result.from===0?'自摸':'胡牌'):result.from===0?'放銃':'未胡牌',
      delta:result.delta[0]})
    setGame(view(g,0))
  }
  function act(move: Move) {
    if (!game) return;
    if (cpu.current) {
      if (play(cpu.current, 0, move, game.version))
        showLocal(cpu.current);
    } else
      send({
        op: "play",
        move,
        id: crypto.randomUUID(),
        version: game.version,
      });
  }
  useEffect(() => {
    const g = cpu.current;
    if (!g || !game || game.stage === "end" || game.actions.length) return;
    const i = seats.find((n) => n !== 0 && legal(g, n, false).length);
    if (i === undefined) return;
    const timer = setTimeout(
      () => {
        if (cpu.current !== g) return;
        play(g, i, bot(view(g, i), depth.current));
        showLocal(g);
      },
      game.stage === "turn" ? 780 : 430,
    );
    return () => clearTimeout(timer);
  }, [game]);
  async function online(
    path: string,
    char: number,
    token = "",
    since = Date.now(),
  ) {
    const n = ++attempt.current;
    setConnecting(
      token
        ? "正在重新連線…"
        : Date.now() - since > 1500
          ? "正在喚醒牌局伺服器…"
          : "正在連線…",
    );
    function retryLater() {
      if (Date.now() - since >= (token ? 117000 : 45000)) return false;
      retry.current = window.setTimeout(() => {
        if (n === attempt.current) void online(path, char, token, since);
      }, 1800);
      return true;
    }
    let url = base ? base.replace(/^http/,'ws') : import.meta.env.VITE_WS_URL as string | undefined;
    if (
      !url &&
      !window.localFiles &&
      ["localhost", "127.0.0.1"].includes(location.hostname)
    )
      url = "ws://127.0.0.1:8787";
    if (!url && !window.localFiles && location.protocol !== "file:") {
      try {
        url = (
          (await (
            await fetch(asset("server.json"), {
              cache: "no-store",
              signal: AbortSignal.timeout(5000),
            })
          ).json()) as { url: string }
        ).url;
      } catch {}
    }
    if (n !== attempt.current) return;
    if (!url || !/^wss?:\/\//.test(url)) {
      if (!window.localFiles && location.protocol !== "file:" && retryLater())
        return;
      leave();
      setNotice("目前尚未連上牌局伺服器，請先玩電腦對戰。");
      return;
    }
    // A sleeping BasicDeploy container can return an HTTP holding page before
    // the game process is ready for a WebSocket upgrade.
    if (url.endsWith(".basicdeploy.com")) {
      clock.current = window.setTimeout(() => {
        if (n === attempt.current && !token)
          setConnecting("正在喚醒牌局伺服器…");
      }, 2000);
      try {
        const res = await fetch(url.replace(/^wss:/, "https:") + "/health", {
          cache: "no-store",
          signal: AbortSignal.timeout(6500),
        });
        if (!res.ok || !(await res.json()).ok) throw Error();
      } catch {
        if (n !== attempt.current || retryLater()) return;
      }
      if (n !== attempt.current) return;
      clearTimeout(clock.current);
    }
    const socket = new WebSocket(url + "/" + path);
    ws.current = socket;
    let code = "",
      key = token,
      alive = false;
    if (token) code = path.split("/")[1];
    clearTimeout(clock.current);
    clock.current = window.setTimeout(() => {
      if (!alive) socket.close();
    }, 8500);
    socket.onopen = () => {
      if (n === attempt.current) send({ op: "hello", char, token, ...identity() });
    };
    socket.onmessage = (e) => {
      if (n !== attempt.current) return;
      const packet = JSON.parse(e.data) as ResponseMsg;
      if (packet.error) setNotice(packet.error);
      if (packet.chat) {
        const item=packet.chat
        setLines(prev=>prev.some(m=>m.id===item.id)?prev:[...prev,item].slice(-100))
      }
      if (packet.token) key = packet.token;
      if (packet.state) {
        clearTimeout(clock.current);
        alive = true;
        code = packet.state.code;
        setConnecting("");
        const next=packet.state
        setLines(prev=>prev.filter(m=>!next.blocked?.includes(m.seat) && next.roster[m.seat]?.status!=='空位'))
        setRoom(packet.state);
        setGame(packet.state.game);
        try {
          sessionStorage.setItem(
            "sifang-seat",
            JSON.stringify({ code, key, char }),
          );
        } catch {}
      }
    };
    socket.onclose = (e) => {
      if (n !== attempt.current) return;
      clearTimeout(clock.current);
      if (!alive && !key && e.code === 1006 && retryLater()) return;
      if (alive) since = Date.now();
      if (
        code &&
        key &&
        e.code !== 4000 &&
        e.code !== 4001 &&
        Date.now() - since < 117000
      ) {
        setConnecting("連線中斷，正在重新連線…");
        retry.current = window.setTimeout(
          () => online("resume/" + code, char, key, since),
          1800,
        );
      } else {
        ws.current = null;
        leave();
        setNotice((old) => old || "牌局連線已結束，請重新入桌。");
      }
    };
  }
  useEffect(() => {
    let saved;
    try {
      saved = sessionStorage.getItem("sifang-seat");
    } catch {}
    if (saved) {
      const { code, char, key } = JSON.parse(saved);
      void online("resume/" + code, char, key);
    }
    return () => {
      attempt.current++;
      ws.current?.close();
      clearTimeout(retry.current);
      clearTimeout(clock.current);
    };
  }, []);
  return {
    lines,
    sendChat:(text:string)=>consent() && send({op:'chat',text,rules:true}),
    moderate:(seat:number,action:'block'|'unblock'|'report',id?:string)=>send({op:'moderate',seat,action,id}),
    actStart: () => send({ op: "start" }),
    game,
    room,
    leave,
    local,
    online,
    act,
    next,
    notice,
    setNotice,
    connecting,
  };
}
