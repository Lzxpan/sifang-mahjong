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
  private timer?: NodeJS.Timeout;
  private sockets = new Map<number, WebSocket>();
  constructor(readonly data: Room) {
    tables.set(data.code, this);
  }
  restore(at: number) {
    const r = this.data;
    // After a restart even previously connected seats must authenticate again.
    for (const m of r.members)
      if (m && !m.until) m.until = Math.min(Date.now(), at) + keepSeat;
    this.alarm();
  }
  private sync() {
    const r = this.data;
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
      send(ws, {
        state: {
          code: r.code,
          quick: r.quick,
          seat,
          host: r.host,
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
    r.game = start(chars, undefined, undefined, randomInt(4));
    this.schedule();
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
  }
  join(ws: WebSocket, kind: string, msg: Extract<RequestMsg, { op: "hello" }>) {
    const r = this.data,
      now = Date.now();
    let i: number;
    if (kind === "resume") {
      i = r.members.findIndex(
        (m) => m && m.token === msg.token && (!m.until || m.until > now),
      );
      if (i < 0) return fail(ws, "座位保留時間已結束");
      this.sockets.get(i)?.close(4001, "reconnected");
      r.members[i]!.until = 0;
    } else {
      if (r.game || r.quick !== (kind === "quick"))
        return fail(ws, "牌局已開始或房間不可加入");
      i = r.members.indexOf(null);
      if (i < 0) return fail(ws, "房間已滿");
      r.members[i] = { char: msg.char, token: randomUUID(), until: 0 };
    }
    this.sockets.set(i, ws);
    ws.once("close", () => {
      if (this.sockets.get(i) !== ws) return;
      this.sockets.delete(i);
      r.members[i]!.until = Date.now() + keepSeat;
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
      this.schedule(version !== r.game.version);
    } else return;
    this.sync();
  }
  private remove(i: number) {
    const r = this.data;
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
        r.game = start(
          g.players.map((p) => p.char),
          g,
        );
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
            play(g, i, move);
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
  if (req.url?.split("?")[0] !== "/health") return res.writeHead(404).end();
  res
    .writeHead(200, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": site,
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
    (production && origin !== site) ||
    !/^\/(new|quick|(join|resume)\/\d{6})$/.test(path) ||
    wss.clients.size >= 512
  )
    return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  wss.handleUpgrade(req, socket, head, (ws) => {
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
      if (handle) handle(msg);
      else {
        clearTimeout(timeout);
        handle = enter(ws, path, msg);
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
server.listen(port, "0.0.0.0", () =>
  console.log("Sifang listening on port", port),
);
