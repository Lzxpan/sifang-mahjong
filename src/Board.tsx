import { lazy, Suspense, useEffect, useState, type CSSProperties } from "react";
import { DoorOpen, Settings, Volume2, VolumeX } from "lucide-react";
import {
  without,
  type View,
  type Move,
  seats,
  visible,
  distance,
} from "./game";
import { waits, tileName, nums, winds, total } from "./rules";
import { type Prefs, cast, portrait, scene, themes } from "./media";
import { skinVars, Tile } from "./Tile";
import type { RoomView } from "./wire";
const Fx = lazy(() => import("./ResultFx"));
const plus = (n: number) => (n > 0 ? "+" + n : String(n));
export function useTimer(deadline: number) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!deadline) return;
    tick(Date.now());
    const t = setInterval(() => tick(Date.now()), 250);
    return () => clearInterval(t);
  }, [deadline]);
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0;
}
type Props = {
  chat: import('react').ReactNode;
  g: View;
  p: Prefs;
  room?: RoomView;
  act: (m: Move) => void;
  next: () => void;
  leave: () => void;
  settings: () => void;
  mute: () => void;
  caption: string;
};
export default function Board({
  chat,
  g,
  p,
  room,
  act,
  next,
  leave,
  settings,
  mute,
  caption,
}: Props) {
  const [pick, select] = useState(-1);
  const [peek, inspect] = useState(-1);
  useEffect(() => {
    select(-1);
  }, [g.version]);
  const sec = useTimer(room?.deadline || 0);
  const me = g.players[g.you],
    turn = g.stage === "turn",
    can = turn && g.actions.length > 0;
  const hand = me.hand,
    chosen = can ? hand[pick] : undefined;
  const selected =
    chosen !== undefined &&
    g.actions.some((a) => a.kind === "打" && a.tile === chosen);
  const hints = selected
    ? waits(without(hand, chosen!), me.sets)
    : hand.length % 3 === 1
      ? waits(hand, me.sets)
      : [];
  const seen = visible(g);
  const actions = g.actions.filter(
    (m) => m.kind !== "打" && (m.kind !== "聽" || m.tile === chosen),
  );
  const r = g.result;
  const desk = themes[p.desk];
  const name = (i: number) => cast[g.players[i].char][0];
  const wind = (i: number) => winds[distance(i, g.dealer)];
  const seat = (i: number) => (g.you + i) % 4;
  const submit = (m: Move) => {
    select(-1);
    act(m);
  };
  function discard(i: number) {
    if (!can || !g.actions.some((a) => a.kind === "打" && a.tile === hand[i]))
      return;
    if (i === pick) submit({ kind: "打", tile: hand[i] });
    else select(i);
  }
  return (
    <div
      className={"board theme" + p.desk + (p.big ? " large" : "")}
      style={
        {
          ...skinVars(p.skin),
          backgroundImage: "url(" + scene(p.desk) + ")",
          "--accent": desk[5],
        } as CSSProperties
      }
    >
      <div className="controls">
        {chat}
        <button aria-label="音效" onClick={mute}>
          {p.muted ? <VolumeX /> : <Volume2 />}
        </button>
        <button aria-label="設定" onClick={settings}>
          <Settings />
        </button>
        <button aria-label="離開牌桌" onClick={leave}>
          <DoorOpen />
        </button>
      </div>
      {seats.map((pos) => {
        const i = seat(pos),
          player = g.players[i],
          role = room?.roster[i]?.status ?? (pos ? "電腦" : "玩家");
        const river = player.river;
        const len = Math.max(6, Math.ceil(river.length / 3));
        const tileWidth =
          pos % 2
            ? Math.min(2.83, 17 / len)
            : Math.min(river.length > 12 ? 1.86 : 2.72, 24 / len);
        return (
          <div
            key={i}
            className={"player pos" + pos + (i === g.turn ? " active" : "")}
          >
            <button
              className="badge"
              onClick={() => inspect(i)}
              aria-label={name(i) + " 牌局資訊"}
            >
              <img src={portrait(player.char)} alt="" />
              <span>
                <b>{name(i)}</b>
                <em>{wind(i)}</em>
              </span>
              <small>
                {role}　{plus(player.score)} {player.ready ? "・聽" : ""}
                {player.flowers.length ? " ✿" + player.flowers.length : ""}
              </small>
            </button>
            {pos > 0 && (
              <div className="rack">
                {Array.from({ length: player.count }, (_, n) => (
                  <Tile key={n} t={-1} skin={p.skin} />
                ))}
              </div>
            )}
            <div
              className="open"
              style={
                pos === 0
                  ? { maxWidth: player.sets.length * 13.7 + "cqw" }
                  : undefined
              }
            >
              {player.sets.map((set, k) => (
                <span key={k}>
                  {set.tiles.map((t, j) => (
                    <Tile t={t} key={j} skin={p.skin} />
                  ))}
                </span>
              ))}
            </div>
            <div
              className="river"
              style={
                { "--cols": len, "--size": tileWidth + "cqw" } as CSSProperties
              }
            >
              {river.map((t, j) => (
                <span
                  key={j}
                  className={
                    j === river.length - 1 &&
                    g.last?.who === i &&
                    ["打", "聽"].includes(g.last.kind)
                      ? "fresh"
                      : ""
                  }
                >
                  <Tile t={t} />
                </span>
              ))}
            </div>
          </div>
        );
      })}
      <div className="dial">
        <b>東{nums[g.round - 1]}局</b>
        <span>餘 {g.remaining}</span>
        {seats.map((pos) => (
          <em
            key={pos}
            className={"wind w" + pos + (seat(pos) === g.turn ? " lit" : "")}
          >
            {wind(seat(pos))}
          </em>
        ))}
      </div>
      <div className="status">
        {g.streak > 0 ? "連莊 " + g.streak + "　" : ""}
        {r
          ? "本局結束"
          : can
            ? "請出牌"
            : g.stage === "rob"
              ? "搶槓"
              : g.actions.length
                ? "請回應"
                : wind(g.turn) + "家" + (turn ? "思考中" : " 出牌")}
        {!!sec && !r && "　" + sec + " 秒"}
      </div>
      <div className="hand" style={{ width: 80 - me.sets.length * 13.7 + "%" }}>
        {hand.map((t, i) => (
          <button
            key={i}
            aria-label={tileName(t)}
            disabled={!can || (me.ready > 0 && i !== hand.length - 1)}
            className={
              (pick === i ? "selected " : "") +
              (g.drawn >= 0 && i === hand.length - 1 ? "drawn" : "")
            }
            onClick={() => discard(i)}
          >
            <Tile t={t} />
          </button>
        ))}
      </div>
      <div className="actions">
        {actions.map((m, i) => (
          <button
            className={"lacquer " + (m.kind === "過" ? "" : "gold")}
            key={i}
            onClick={() => submit(m)}
          >
            {m.kind}
            {m.kind === "吃" ? (
              <span>
                {[0, 1, 2].map((d) => (
                  <Tile key={d} t={m.tile! + d} />
                ))}
              </span>
            ) : m.kind.endsWith("槓") && m.tile != null ? (
              tileName(m.tile)
            ) : (
              ""
            )}
          </button>
        ))}
        {selected && (
          <button
            className="lacquer gold"
            onClick={() => submit({ kind: "打", tile: chosen })}
          >
            打{tileName(chosen!)}
          </button>
        )}
      </div>
      {hints.length > 0 && !r && (
        <div className="waits">
          聽{" "}
          {hints.map((t) => (
            <span key={t}>
              <Tile t={t} />×{4 - seen[t]}
            </span>
          ))}
        </div>
      )}
      {!r && caption && (
        <div className="caption" role="status">
          {caption}
        </div>
      )}
      {can && pick < 0 && !actions.length && !hints.length && (
        <div className="tip">
          {me.ready ? "已聽牌，請打出摸入的牌" : "點選手牌，再點一次出牌"}
        </div>
      )}
      {peek >= 0 && (
        <div className="shade" onClick={() => inspect(-1)}>
          <article
            className="panel detail"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>
              {wind(peek)}家・{name(peek)}
            </h2>
            <p>
              積分 {g.players[peek].score}　手牌 {g.players[peek].count} 張
            </p>
            <p>
              花牌　{g.players[peek].flowers.map(tileName).join("、") || "無"}
            </p>
            {g.players[peek].sets.map((s, i) => (
              <p key={i}>
                {s.type}　{s.tiles.map(tileName).join(" ")}
              </p>
            ))}
            <div className="history">
              {g.players[peek].river.map((t, i) => (
                <Tile key={i} t={t} />
              ))}
            </div>
            <button className="lacquer" onClick={() => inspect(-1)}>
              回到牌桌
            </button>
          </article>
        </div>
      )}
      {r && (
        <div className="shade end">
          <article className="panel settle">
            <h2>
              {r.win < 0
                ? "流局"
                : name(r.win) + (r.from === r.win ? "・自摸" : "・胡牌")}
            </h2>
            <p>
              {caption ||
                "東" +
                  nums[g.round - 1] +
                  "局　" +
                  (g.done
                    ? "全場結算"
                    : r.win < 0 || r.win === g.dealer
                      ? "莊家連莊"
                      : "輪莊")}
            </p>
            {r.win >= 0 && (
              <>
                <div className="winning">
                  {[
                    ...(r.lines.七搶一 || r.lines.八仙過海
                      ? []
                      : g.players[r.win].sets.flatMap((m) => m.tiles)),
                    ...r.hand,
                  ].map((t, i) => (
                    <Tile key={i} t={t} />
                  ))}
                </div>
                <p>
                  {Object.entries(r.lines)
                    .map(([k, v]) => k + " " + v + " 台")
                    .join("　")}
                  　｜　共 {total(r.lines)} 台
                </p>
                <small>
                  底 30・每台 10　
                  {r.from !== r.win ? name(r.from) + " 放槍" : "三家支付"}　
                  {[r.win, r.from].includes(g.dealer) || r.win === r.from
                    ? "莊家另計 " + r.dealerTai + " 台"
                    : ""}
                </small>
              </>
            )}
            <div className="totals">
              {seats.map((i) => (
                <div key={i} className={g.you === i ? "mine" : ""}>
                  {wind(i)}・{name(i)}
                  <b>{plus(r.delta[i])}</b>總分 {g.players[i].score}
                </div>
              ))}
            </div>
            {g.done ? (
              <button className="lacquer gold" onClick={leave}>
                返回大廳
              </button>
            ) : room ? (
              <p>{sec} 秒後自動開局</p>
            ) : (
              <button className="lacquer gold" onClick={next}>
                下一局
              </button>
            )}
          </article>
          {r.win >= 0 && (
            <Suspense fallback={null}>
              <Fx color={desk[5]} />
            </Suspense>
          )}
        </div>
      )}
    </div>
  );
}
