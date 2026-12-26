import * as points from "./wallet";
import { record } from "./history";
import { mobile } from "./mobile";
import type { Line } from "../src/wire";
import { randomInt, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { WebSocket, WebSocketServer } from "ws";
import {
  bot,
  finished,
  legal,
  play,
  seats,
  start,
  view,
  type Game,
} from "../src/game";
import type { RequestMsg, ResponseMsg, RoomView } from "../src/wire";
interface Seat {
  account?: string;
  identity: string;
  hold?: string;
  historyId?: string;
  recent?: number[];
  agreed?: boolean;
  char: number;
  token: string;
  until: number;
  lastId?: string;
}
interface Room {
  code: string;
  quick: boolean;
  host: number;
  members: (Seat | null)[];
  game?: Game;
  deadline: number;
  auto: number;
  expires: number;
}
const appSockets=new WeakSet<WebSocket>();
const tables = new Map<string, Table>();
const roomDir = process.env.ROOM_DIR;
const production = process.env.NODE_ENV === "production";
const site = "https://lzxpan.github.io";
const keepSeat = 120_000;

function snapshot(r: Room, remove = false) {
  if (!roomDir) return;
  const file = roomDir + "/" + r.code + ".json";
  try {
    if (remove) return rmSync(file, { force: true });
    writeFileSync(file + ".tmp", JSON.stringify({ at: Date.now(), data: r }), {
      mode: 0o600,
    });
    renameSync(file + ".tmp", file);
  } catch {
    console.error("Could not update room snapshot");
  }
}
const send = (ws: WebSocket, msg: ResponseMsg) => {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
};
const fail = (ws: WebSocket, error: string) => {
  send(ws, { error });
  ws.close(4000, "invalid session");
};
class Table {
  private chat: Line[]=[];
  private timer?: NodeJS.Timeout;
  private sockets = new Map<number, WebSocket>();
  constructor(readonly data: Room) {
    tables.set(data.code, this);
  }
  restore(at: number) {
    const r = this.data;
    // After a restart even previously connected seats must authenticate again.
    for (const m of r.members) if (m) {
      m.identity ??= m.account ?? points.digest('web/'+points.uid());
      if (!m.until) m.until = Math.min(Date.now(), at) + keepSeat;
    }
    this.alarm();
  }
  private sync() {
    const r = this.data;
    if (tables.get(r.code)!==this) return;
    snapshot(r);
    const due = [
      r.expires,
      r.deadline,
      r.auto,
      ...r.members.map((m) => m?.until || 0),
    ].filter((n) => n > 0);
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => this.alarm(),
      Math.max(1, Math.min(...due) - Date.now()),
    );
    const roster: RoomView["roster"] = r.members.map((m, i) => ({
      char: m?.char ?? r.game?.players[i].char ?? -1,
      status: m ? (m.until ? "離線" : "玩家") : r.game ? "電腦" : "空位",
    }));
    for (const [seat, ws] of this.sockets) {
      const self=r.members[seat]!;
      const blocked=seats.filter(i=>r.members[i] && points.blocked(self.identity,r.members[i]!.identity));
      send(ws, {
        state: {
          code: r.code,
          quick: r.quick,
          seat,
          host: r.host,
          ...(blocked.length?{blocked}:{}),
          roster,
          deadline: r.deadline,
          game: r.game ? view(r.game, seat) : undefined,
        },
      });
    }
  }
  private launch() {
    const r = this.data,
      used = r.members.map((m) => m?.char);
    const chars = r.members.map((m) => {
      if (m) return m.char;
      let c = randomInt(30);
      while (used.includes(c)) c = (c + 1) % 30;
      used.push(c);
      return c;
    });
    const first=start(chars, undefined, undefined, randomInt(4));
    if (!this.charge(first.round)) return;
    r.game=first;
    this.dealt();
    this.schedule();
  }
  // 以座位原本的預留編號對照扣點。牌局結束釋放預留後，仍用同一編號供本人查詢。
  private trace(i:number,phase:string|null,detail:string){
    const r=this.data,m=r.members[i],g=r.game;
    if(!m || !g) return;
    m.historyId ??= m.hold ?? points.uid();
    const label='第 '+g.round+' 莊'+(g.streak?'，連莊 '+g.streak+' 次':'');
    record(m.identity,m.historyId,phase===null?null:g.round+'/'+g.streak+'/'+phase,
      r.quick?'快速配對':'好友桌',label+'，'+detail);
  }
  private dealt(){
    for(const [i,s] of this.sockets)if(s.readyState===WebSocket.OPEN)
      this.trace(i,'start','開局'+(this.data.game!.dealer===i?'，擔任莊家':''));
  }
  private settled(){
    const g=this.data.game!,result=g.result;
    if(!result)return;
    for(const i of seats){
      const m=this.data.members[i];
      if(!m || m.until)continue;
      const what=result.win===-1?'流局':result.win===i?(result.from===i?'自摸':'胡牌'):result.from===i?'放銃':'未胡牌';
      this.trace(i,'end',what+'，本局得分 '+result.delta[i]+'，累計 '+g.players[i].score);
    }
  }
  // 換莊時只計入連線中的真人。回桌以同一筆預留和莊次核對是否已收費。
  private charge(round:number) {
    try {
      points.atomic(()=>{
        for(const [i,socket] of this.sockets) {
          const m=this.data.members[i];
          if(m?.account && m.hold && !m.until && socket.readyState===WebSocket.OPEN)
            points.deal(m.account,m.hold,round);
        }
      })
      return true;
    }catch(e){
      for (const socket of this.sockets.values()) send(socket,{error:points.reason(e)});
      this.clear();
      return false;
    }
  }
  private schedule(reset = true) {
    const r = this.data,
      g = r.game!;
    if (reset)
      r.deadline =
        g.stage === "end"
          ? finished(g)
            ? 0
            : 10000
          : g.stage === "turn"
            ? 20000
            : 6000;
    if (reset && r.deadline) r.deadline += Date.now();
    const cpu = seats.some(
      (i) =>
        (!r.members[i] || r.members[i]?.until) && legal(g, i, false).length,
    );
    r.auto = cpu ? Date.now() + 650 : 0;
    r.expires = Date.now() + (finished(g) ? 300000 : 1800000);
    for (const m of r.members) if(m?.account && m.hold) {
      if(finished(g)) {points.release(m.account,m.hold); m.hold=undefined}
      else points.refreshHold(m.account,m.hold);
    }
  }
  join(ws: WebSocket, kind: string, msg: Extract<RequestMsg, { op: "hello" }>) {
    const r = this.data,
      now = Date.now();
    const account=appSockets.has(ws)||msg.appSession!==undefined ? points.identify(msg.appSession):undefined;
    const visitor=typeof msg.visitor==='string' && /^[a-f0-9-]{36}$/.test(msg.visitor)?msg.visitor:points.uid();
    let i: number;
    if (kind === "resume") {
      i = r.members.findIndex(
        (m) => m && m.token === msg.token && (!m.until || m.until > now),
      );
      if (i < 0) return fail(ws, "座位保留時間已結束");
      const m=r.members[i]!;
      if(m.account!==account) return fail(ws,"請使用原帳號回桌");
      if(account && m.hold && r.game && r.game.stage!=="end")
        points.atomic(()=>points.deal(account,m.hold!,r.game!.round));
      this.sockets.get(i)?.close(4001, "reconnected");
      r.members[i]!.until = 0;
      if(r.game) this.trace(i,null,'重新連線');
    } else {
      if (r.game || r.quick !== (kind === "quick"))
        return fail(ws, "牌局已開始或房間不可加入");
      i = r.members.indexOf(null);
      if (i < 0) return fail(ws, "房間已滿");
      if(account && r.members.some(m=>m?.account===account)) return fail(ws,"同一帳號不能重複入桌");
      const hold=account?points.uid():undefined;
      if(account && hold) points.atomic(()=>points.reserve(account,hold));
      r.members[i] = { char: msg.char, token: randomUUID(), until: 0, hold, account,
        identity:account??points.digest('web/'+visitor), agreed:msg.rules===true };
    }
    this.sockets.set(i, ws);
    ws.once("close", () => {
      if (this.sockets.get(i) !== ws) return;
      this.sockets.delete(i);
      r.members[i]!.until = Date.now() + keepSeat;
      if(r.game && !finished(r.game)) this.trace(i,null,'連線中斷');
      if (r.game) this.schedule(false);
      this.sync();
    });
    send(ws, { token: r.members[i]!.token });
    if (!r.game && r.quick && r.members.every(Boolean)) this.launch();
    else if (r.game) this.schedule(false);
    this.sync();
    return (m: RequestMsg) => {
      if (this.sockets.get(i) === ws) this.message(i, ws, m);
    };
  }
  private message(i: number, ws: WebSocket, m: RequestMsg) {
    const r = this.data,
      member = r.members[i]!;
    if(m.op==='chat'){
      const text=typeof m.text==='string'?m.text.trim():'';
      if(!member.agreed && m.rules!==true || points.muted(member.identity)) return send(ws,{error:"請先同意聊天規範，或確認發言是否受限。"});
      member.agreed=true;
      if(!/[^\s\p{C}\p{M}]/u.test(text) || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(text) || Array.from(text).length>200)
        return send(ws,{error:"請輸入 1 至 200 字的有效訊息。"});
      const now=Date.now();
      member.recent=(member.recent??[]).filter(t=>now-t<1000);
      if(member.recent.length>=2) return send(ws,{error:"每秒最多傳送兩則訊息。"});
      member.recent.push(now);
      if(points.sensitive(text))return send(ws,{error:"訊息含敏感字，請修改後再送出。"});
      const chat={id:randomUUID(),seat:i,char:member.char,text};
      this.chat.push(chat);
      if(this.chat.length>100)this.chat.shift();
      for(const [pos,socket] of this.sockets){
        if(!points.blocked(r.members[pos]!.identity,member.identity)) send(socket,{chat});
      }
      return;
    }
    if(m.op==='moderate'){
      const target=Number.isInteger(m.seat)?r.members[m.seat]:null;
      const message=this.chat.find(c=>c.id===m.id && c.seat===m.seat);
      if(!target || (m.id!==undefined && !message)) return send(ws,{error:"該玩家或訊息已離開牌桌。"});
      points.moderate(member.identity,target.identity,m.action,message?'chat':'player',message?.text??'');
      if(m.action==='report')return send(ws,{error:"已受理檢舉。"});
      this.sync();
      return;
    }
    if (m.op === "leave") {
      this.sockets.delete(i);
      ws.close(1000, "left");
      this.remove(i);
      return;
    }
    if (m.op === "start" && r.host === i && !r.game && !r.quick) this.launch();
    else if (
      m.op === "play" &&
      r.game &&
      typeof m.id === "string" &&
      m.id.length <= 64 &&
      m.id !== member.lastId &&
      Date.now() <= r.deadline
    ) {
      const version = r.game.version;
      if (m.version !== version || !play(r.game, i, m.move, m.version))
        return send(ws, { error: "牌局已更新，請重新選牌" });
      member.lastId = m.id;
      this.trace(i,null,'本人操作「'+m.move.kind+'」');
      this.settled();
      this.schedule(version !== r.game.version);
    } else return;
    this.sync();
  }
  private remove(i: number) {
    const r = this.data;
    const member=r.members[i];
    if(member && r.game && !finished(r.game))this.trace(i,null,member.until?'斷線後座位到期':'主動離桌');
    if(member?.account && member.hold)points.release(member.account,member.hold);
    this.chat=this.chat.filter(c=>c.seat!==i);
    r.members[i] = null;
    if (r.members.every((m) => !m)) {
      this.clear();
      return;
    }
    if (i === r.host) r.host = r.members.findIndex(Boolean);
    if (r.game) this.schedule(false);
    this.sync();
  }
  private clear() {
    clearTimeout(this.timer);
    for(const m of this.data.members) if(m?.account && m.hold)points.release(m.account,m.hold);
    tables.delete(this.data.code);
    snapshot(this.data, true);
    for (const ws of this.sockets.values()) ws.close(4000, "room ended");
    this.sockets.clear();
  }
  private alarm() {
    const now = Date.now(),
      r = this.data;
    if (r.expires <= now) return this.clear();
    for (const i of seats) {
      const until = r.members[i]?.until;
      if (until && until <= now) this.remove(i);
      if (!tables.has(r.code)) return;
    }
    const g = r.game,
      timeout = r.deadline > 0 && now >= r.deadline;
    if (!g && timeout) this.launch();
    if (g && (timeout || (r.auto && now >= r.auto))) {
      const prev = g.version;
      if (g.stage === "end" && timeout && !finished(g)) {
        const next = start(
          g.players.map((p) => p.char),
          g,
        );
        if(!this.charge(next.round))return;
        r.game=next;
        this.dealt();
      } else
        for (const i of seats) {
          if (g.version !== prev) break;
          const m = r.members[i];
          if ((timeout || !m || m.until) && legal(g, i, false).length) {
            const v = view(g, i);
            const move =
              !m || m.until
                ? bot(v)
                : g.stage === "turn"
                  ? (v.actions.find(
                      (a) => a.kind === "打" && a.tile === g.drawn,
                    ) ?? v.actions.find((a) => a.kind === "打")!)
                  : { kind: "過" as const };
            if(play(g, i, move)){
              if(m && !m.until)this.trace(i,null,'逾時代打「'+move.kind+'」');
              this.settled();
            }
          }
        }
      this.schedule(r.game!.version !== prev);
    }
    this.sync();
  }
}

// Bind a seat only after a valid hello. A failed upgrade never consumes a queue slot.
function enter(ws: WebSocket, path: string, msg: RequestMsg) {
  if (
    msg.op !== "hello" ||
    !Number.isInteger(msg.char) ||
    msg.char < 0 ||
    msg.char >= 30
  )
    return fail(ws, "無效的角色");
  const [, kind, code] = path.split("/");
  if (kind === "resume" || kind === "join") {
    const table = tables.get(code);
    if (!table) return fail(ws, "房間不存在或已結束");
    return table.join(ws, kind, msg);
  }
  const quick = kind === "quick",
    now = Date.now();
  if (quick) {
    for (const table of tables.values()) {
      const r = table.data;
      if (r.quick && !r.game && r.deadline > now && r.members.includes(null))
        return table.join(ws, kind, msg);
    }
  }
  if (tables.size >= 128) return fail(ws, "目前牌桌全滿，請稍後再試");
  let number: string;
  do {
    number = String(
      quick ? randomInt(900000, 1000000) : randomInt(100000, 900000),
    );
  } while (tables.has(number));
  return new Table({
    code: number,
    quick,
    host: 0,
    members: [null, null, null, null],
    auto: 0,
    deadline: quick ? now + 20000 : 0,
    expires: now + 900000,
  }).join(ws, kind, msg);
}

const server = createServer((req, res) => {
  if(req.url?.startsWith('/mobile/')) {void mobile(req,res);return;}
  if (req.url?.split("?")[0] !== "/health") return res.writeHead(404).end();
  res
    .writeHead(200, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": req.headers.origin===points.appOrigin ? points.appOrigin : site,
      "Cache-Control": "no-store",
    })
    .end(JSON.stringify({ ok: true, game: "sifang-mahjong" }));
});
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 1024,
  perMessageDeflate: false,
});
const pendingPong = new WeakSet<WebSocket>();
setInterval(() => {
  for (const ws of wss.clients) {
    if (pendingPong.has(ws)) ws.terminate();
    else if (ws.readyState === WebSocket.OPEN) {
      pendingPong.add(ws);
      ws.ping();
    }
  }
}, 25000).unref();

server.on("upgrade", (req, socket, head) => {
  const path = req.url ?? "";
  const origin = req.headers.origin;
  if (
    (production && origin !== site && origin!==points.appOrigin) ||
    !/^\/(new|quick|(join|resume)\/\d{6})$/.test(path) ||
    wss.clients.size >= 512
  )
    return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  wss.handleUpgrade(req, socket, head, (ws) => {
    if(origin===points.appOrigin)appSockets.add(ws);
    let handle: ((m: RequestMsg) => void) | void;
    const timeout = setTimeout(() => ws.terminate(), 10000);
    ws.on("close", () => clearTimeout(timeout));
    ws.on("error", () => ws.terminate());
    ws.on("pong", () => pendingPong.delete(ws));
    let count = 0,
      since = Date.now();
    ws.on("message", (raw, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - since > 1000) {
        count = 0;
        since = Date.now();
      }
      if (++count > 80 || binary) return fail(ws, "訊息格式或頻率異常");
      let msg: RequestMsg;
      try {
        msg = JSON.parse(raw.toString());
        if (!msg || typeof msg.op !== "string") throw Error();
      } catch {
        return fail(ws, "訊息格式錯誤");
      }
      try{
        if (handle) handle(msg);
        else {
          clearTimeout(timeout);
          if(msg.op==="hello" && !path.startsWith("/resume/") && (appSockets.has(ws)||msg.appSession!==undefined))
            points.requireValid(points.wallet(points.identify(msg.appSession)).available>=400,"麻將至少需要 400 點才能入桌。");
          handle = enter(ws, path, msg);
        }
      }catch(e){
        if(handle)send(ws,{error:points.reason(e)});
        else fail(ws,points.reason(e));
      }
    });
  });
});

if (roomDir) {
  mkdirSync(roomDir, { recursive: true, mode: 0o700 });
  for (const file of readdirSync(roomDir)) {
    if (!/^\d{6}\.json$/.test(file)) continue;
    try {
      const { data, at } = JSON.parse(
        readFileSync(roomDir + "/" + file, "utf8"),
      );
      if (data.code + ".json" === file && Number.isFinite(at))
        new Table(data).restore(at);
    } catch {
      console.error("Invalid room snapshot");
    }
  }
}
const port = Number(process.env.PORT || 8787);
server.listen(port, points.sandbox?"127.0.0.1":"0.0.0.0", () =>
  console.log("Sifang listening on port", port),
);
