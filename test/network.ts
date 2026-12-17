import { globalAgent } from "node:https";
import { WebSocket } from "ws";
import assert from "node:assert/strict";
import type { RoomView } from "../src/wire";
import { bot, seats } from "../src/game";
const host = process.env.WS_URL || "ws://127.0.0.1:8787";
const delay = (n: number) => new Promise((r) => setTimeout(r, n));
async function until(check: () => unknown, ms = 12000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw Error(String(check));
    await delay(18);
  }
}
function client(path: string, char: number, key = "") {
  const ws = new WebSocket(host + "/" + path, {
    origin: "https://lzxpan.github.io",
    agent: host.startsWith("wss:") ? globalAgent : undefined,
  });
  const c = {
    ws,
    key,
    state: null as RoomView | null,
    error: "",
    send: (x: unknown) => ws.send(JSON.stringify(x)),
  };
  ws.onopen = () => c.send({ op: "hello", char, token: key });
  ws.onerror = (e) => console.error("socket error", path, e.message);
  ws.onmessage = (e) => {
    const data = JSON.parse(String(e.data));
    if (data.token) c.key = data.token;
    if (data.error) {
      c.error = data.error;
    }
    if (data.state) c.state = data.state;
  };
  return c;
}
const a = client("new", 9);
await until(() => a.state);
const code = a.state!.code;
const clients = [a, ...[0, 12, 15].map((x) => client("join/" + code, x))];
await until(() =>
  clients.every((c) => c.state?.roster.every((s) => s.status === "玩家")),
);
assert.equal(new Set(clients.map((c) => c.state!.seat)).size, 4);
const extra = client("join/" + code, 5);
await until(() => extra.error);
assert.equal(extra.error, "房間已滿");
const invalid = client("resume/" + code, 5, crypto.randomUUID());
await until(() => invalid.error);
assert.equal(invalid.error, "座位保留時間已結束");
assert.equal(invalid.state, null);
a.send({ op: "start" });
await until(() => clients.every((c) => c.state?.game));
const seat = clients[2].state!.seat;
clients[2].ws.close(1000, "reload");
await until(() => a.state?.roster[seat].status === "離線");
clients[2] = client("resume/" + code, 12, clients[2].key);
await until(() => clients[2].state?.game);
assert.equal(clients[2].state?.seat, seat);
console.log("四人就座、斷線重連成功");
for (let n = 0; n < 180; n++) {
  await until(() =>
    clients.every((c) => c.state?.game?.version === a.state?.game?.version),
  );
  const v = a.state!.game!;
  if (v.result) {
    console.log("同桌結算", v.version, v.result.delta);
    break;
  }
  for (const c of clients) {
    const g = c.state!.game!;
    for (const i of seats)
      if (i !== g.you) assert.deepEqual(g.players[i].hand, []);
    if (g.actions.length) {
      const packet = {
        op: "play",
        version: g.version,
        id: crypto.randomUUID(),
        move: bot(g),
      };
      c.send(packet);
      c.send(packet);
    }
  }
  await until(() => a.state!.game!.version !== v.version);
  assert.equal(a.state!.game!.version, v.version + 1);
}
assert.ok(a.state!.game!.result);
for (const c of clients)
  assert.deepEqual(c.state!.game!.result, a.state!.game!.result);

clients.forEach((c) => c.send({ op: "leave" }));
const match = seats.map((i) => client("quick", i));
await until(() => match.every((c) => c.state?.game));
assert.equal(new Set(match.map((c) => c.state?.code)).size, 1);
assert.equal(new Set(match.map((c) => c.state!.seat)).size, 4);
assert.ok(
  match.every(
    (c) => c.state!.quick && c.state!.roster.every((s) => s.status === "玩家"),
  ),
);
console.log("快速配對四人同桌成功");
match.forEach((c) => c.send({ op: "leave" }));
const friend = client("new", 1);
await until(() => friend.state);
const guest = client("join/" + friend.state!.code, 2);
await until(() => guest.state);
friend.send({ op: "start" });
await until(() => guest.state?.game);
assert.equal(guest.state!.roster.filter((s) => s.status === "電腦").length, 2);
friend.send({ op: "leave" });
await until(() => guest.state?.host === guest.state?.seat);
assert.equal(guest.state!.roster.filter((s) => s.status === "電腦").length, 3);
guest.send({ op: "leave" });
console.log("雙人好友房補位及房主離席成功");
const solo = client("quick", 9);
await until(() => solo.state?.game, 30000);
assert.equal(solo.state?.roster.filter((s) => s.status === "電腦").length, 3);
console.log("快速配對與逾時電腦補位成功");
solo.send({ op: "leave" });
