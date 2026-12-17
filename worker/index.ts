import { DurableObject } from "cloudflare:workers";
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
interface Env {
  TABLES: DurableObjectNamespace<Table>;
  SITE: string;
}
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
interface SocketInfo {
  seat: number;
  code: string;
  kind: string;
  token?: string;
  since: number;
}
const id = () => crypto.randomUUID();
const random = (n: number) =>
  Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296) * n);
const getTable = (env: Env, name: string) =>
  env.TABLES.get(env.TABLES.idFromName(name));
const info = (ws: WebSocket) => ws.deserializeAttachment() as SocketInfo;
const send = (ws: WebSocket, msg: ResponseMsg) => {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
};
const fail = (ws: WebSocket, error: string) => {
  send(ws, { error });
  ws.close(4000, "invalid session");
};
export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url);
    if (url.pathname === "/health") return Response.json({ ok: true });
    const origin = req.headers.get("Origin");
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    if (!local && origin !== env.SITE)
      return new Response("Forbidden", { status: 403 });
    if (req.headers.get("Upgrade") !== "websocket")
      return new Response("WebSocket required", { status: 426 });
    const match = url.pathname.match(
      /^\/(new|quick|join|resume)(?:\/(\d{6}))?$/,
    );
    if (!match) return new Response("Unknown room", { status: 404 });
    const kind = match[1];
    const code =
      kind === "new"
        ? String(100000 + random(800000))
        : kind === "quick"
          ? await getTable(env, "queue").allocate()
          : match[2];
    if (!code) return new Response("Missing room", { status: 400 });
    return getTable(env, code).fetch("https://room/" + kind + "/" + code, {
      headers: req.headers,
    });
  },
} satisfies ExportedHandler<Env>;
export class Table extends DurableObject<Env> {
  private data: Room | undefined;
  private pending: { code: string; end: number; count: number } | undefined;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.data = await ctx.storage.get<Room>("room");
      this.pending = await ctx.storage.get("pool");
    });
  }
  allocate() {
    if (
      !this.pending ||
      this.pending.end <= Date.now() ||
      this.pending.count === 4
    ) {
      this.pending = {
        code: String(900000 + random(100000)),
        end: Date.now() + 19500,
        count: 0,
      };
    }
    this.pending.count++;
    void this.ctx.storage.put("pool", this.pending);
    return this.pending.code;
  }
  async fetch(req: Request) {
    const [, kind, code] = new URL(req.url).pathname.split("/");
    const pair = new WebSocketPair();
    const ws = pair[1];
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment({ kind, code, seat: -1, since: Date.now() });
    if (!this.data) void this.ctx.storage.setAlarm(Date.now() + 15000);
    if (this.ctx.getWebSockets().length > 12) fail(ws, "房間忙碌，請稍後再試");
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  private sync() {
    const r = this.data!;
    void this.ctx.storage.put("room", r);
    const due = [
      r.expires,
      r.deadline,
      r.auto,
      ...r.members.map((m) => m?.until || 0),
    ].filter((n) => n > 0);
    void this.ctx.storage.setAlarm(Math.min(...due));
    const roster: RoomView["roster"] = r.members.map((m, i) => ({
      char: m?.char ?? r.game?.players[i].char ?? -1,
      status: m ? (m.until ? "離線" : "玩家") : r.game ? "電腦" : "空位",
    }));
    for (const ws of this.ctx.getWebSockets()) {
      const { seat, token } = info(ws);
      if (seat === -1 || !token || r.members[seat]?.token !== token) continue;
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
    const r = this.data!,
      used = r.members.map((m) => m?.char);
    const chars = r.members.map((m) => {
      if (m) return m.char;
      let c = random(30);
      while (used.includes(c)) c = (c + 1) % 30;
      used.push(c);
      return c;
    });
    r.game = start(chars, undefined, undefined, random(4));
    this.schedule();
  }
  private schedule(reset = true) {
    const r = this.data!,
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
  private join(ws: WebSocket, msg: Extract<RequestMsg, { op: "hello" }>) {
    const a = info(ws),
      now = Date.now();
    if (
      a.seat !== -1 ||
      !Number.isInteger(msg.char) ||
      msg.char < 0 ||
      msg.char >= 30
    )
      return fail(ws, "無效的角色");
    if (!this.data && (a.kind === "new" || a.kind === "quick")) {
      this.data = {
        code: a.code,
        quick: a.kind === "quick",
        host: 0,
        members: [null, null, null, null],
        auto: 0,
        deadline: a.kind === "quick" ? now + 20000 : 0,
        expires: now + 900000,
      };
    } else if (a.kind === "new") return fail(ws, "房號已使用，請重新開桌");
    const r = this.data;
    if (!r) return fail(ws, "房間不存在或已結束");
    let i = r.members.findIndex(
      (m) => m && m.token === msg.token && (!m.until || m.until > now),
    );
    if (i < 0) {
      if (a.kind === "resume") return fail(ws, "座位保留時間已結束");
      if (r.game || r.quick !== (a.kind === "quick"))
        return fail(ws, "牌局已開始或房間不可加入");
      i = r.members.indexOf(null);
      if (i < 0) return fail(ws, "房間已滿");
      r.members[i] = { char: msg.char, token: id(), until: 0 };
    } else {
      for (const old of this.ctx.getWebSockets())
        if (info(old).seat === i) {
          old.serializeAttachment({ ...info(old), seat: -1 });
          old.close(4001, "reconnected");
        }
      r.members[i]!.until = 0;
    }
    const token = r.members[i]!.token;
    ws.serializeAttachment({ ...a, seat: i, token });
    send(ws, { token });
    if (!r.game && r.quick && r.members.every(Boolean)) this.launch();
    else if (r.game) this.schedule(false);
    this.sync();
  }
  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > 1024)
      return fail(ws, "訊息格式錯誤");
    let m: RequestMsg;
    try {
      m = JSON.parse(raw);
    } catch {
      return fail(ws, "格式錯誤");
    }
    if (m?.op === "hello") return this.join(ws, m);
    const { seat: i, token } = info(ws),
      r = this.data,
      member = r?.members[i];
    if (!r || !member || token !== member.token || !m)
      return fail(ws, "座位已失效");
    if (m.op === "leave") {
      ws.serializeAttachment({ ...info(ws), seat: -1 });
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
    const r = this.data!;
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
    this.data = undefined;
    void this.ctx.storage.delete("room");
    void this.ctx.storage.deleteAlarm();
    for (const ws of this.ctx.getWebSockets())
      if (ws.readyState === 1) ws.close(4000, "room ended");
  }
  webSocketClose(ws: WebSocket) {
    if (ws.readyState === 2) ws.close(1000, "closed");
    const { seat, token } = info(ws),
      r = this.data,
      m = r?.members[seat];
    if (!r || !m || token !== m.token) return;
    m.until = Date.now() + 120000;
    if (r.game) this.schedule(false);
    this.sync();
  }
  webSocketError(ws: WebSocket) {
    this.webSocketClose(ws);
  }
  async alarm() {
    const now = Date.now(),
      r = this.data;
    for (const ws of this.ctx.getWebSockets())
      if (info(ws).seat < 0 && info(ws).since + 10000 < now)
        ws.close(4000, "timeout");
    if (!r || r.expires <= now) return this.clear();
    for (const i of seats) {
      const until = r.members[i]?.until;
      if (until && until <= now) this.remove(i);
      if (!this.data) return;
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
