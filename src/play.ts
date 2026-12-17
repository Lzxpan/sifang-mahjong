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
import { asset } from "./media";
export function usePlay() {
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
    if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(data));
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
    cpu.current = null;
    setGame(undefined);
    setRoom(undefined);
    setConnecting("");
  }
  function local(chars: number[], level: number) {
    leave();
    depth.current = level;
    cpu.current = start(chars);
    setGame(view(cpu.current, 0));
  }
  function next() {
    if (!cpu.current) return;
    const g = cpu.current;
    cpu.current = start(
      g.players.map((p) => p.char),
      g,
    );
    setGame(view(cpu.current, 0));
  }
  function act(move: Move) {
    if (!game) return;
    if (cpu.current) {
      if (play(cpu.current, 0, move, game.version))
        setGame(view(cpu.current, 0));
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
        setGame(view(g, 0));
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
    let url = import.meta.env.VITE_WS_URL as string | undefined;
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
      if (n === attempt.current) send({ op: "hello", char, token });
    };
    socket.onmessage = (e) => {
      if (n !== attempt.current) return;
      const packet = JSON.parse(e.data) as ResponseMsg;
      if (packet.error) setNotice(packet.error);
      if (packet.token) key = packet.token;
      if (packet.state) {
        clearTimeout(clock.current);
        alive = true;
        code = packet.state.code;
        setConnecting("");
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
