import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { useWorkshopPresence } from "./workshop";
import {
  X,
  UsersRound,
  Monitor,
  Settings,
  Music2,
  UserRound,
  Layers,
  Volume2,
  Copy,
  Check,
  Play,
  ChevronRight,
  BookOpen,
  ChartNoAxesColumn,
  AudioLines,
  Download,
} from "lucide-react";
import {
  asset,
  cast,
  themes,
  defaults,
  portrait,
  quote,
  say,
  scene,
  updateAudio,
  unlock,
  clickSound,
  type Prefs,
} from "./media";
import { Tile, skinVars } from "./Tile";
import { WalletPanel,AccountGate,HistoryButton } from './WalletPanel'
import { inApp,inviteUrl,rememberPrefs } from './account'
import { TableChat } from './TableChat'
import { usePlay } from "./play";
import { ShortcutHelp, useShortcut } from "./shortcut";
import Board, { useTimer } from "./Board";
import { tai, tileName, total } from "./rules";
import rating15 from "./tw-rating-15.jpg?inline";
import "./style.css";

type Page =
  | ""
  | "電腦對戰"
  | "好友開桌"
  | "加到桌面"
  | "角色"
  | "牌桌"
  | "音樂"
  | "設定"
  | "遊戲規則"
  | "個人戰績"
  | "離開牌桌";
const invite = new URLSearchParams(location.search).get("room") ?? "";
const initialCode = /^\d{6}$/.test(invite) ? invite : "";
function read<T>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) || "{}") };
  } catch {
    return fallback;
  }
}
function App() {
  const [page, open] = useState<Page>(initialCode ? "好友開桌" : "");
  const shortcut = useShortcut(() => open("加到桌面"));
  const [code, setCode] = useState(initialCode);
  const [p, setPrefs] = useState(() => read("sifang-prefs", defaults));
  const [caption, subtitle] = useState(""),
    [tip, notify] = useState("");
  const [stats, save] = useState(() =>
    read("sifang-results", { played: 0, won: 0, self: 0, high: 0 }),
  );
  const [opponent, editSeat] = useState(-1);
  const lineup = [p.char, ...p.opponents];
  const [part, setPart] = useState(0);
  const [preview, choose] = useState(p.char);
  const {
    game: g,
    room,
    lines,sendChat,moderate,actStart,
    local,
    online,
    leave,
    act,
    next,
    notice,
    setNotice,
    connecting,
  } = usePlay();
  useWorkshopPresence(!inApp && !window.localFiles && !!g && g.stage !== "end");
  const chat=room ? <TableChat key={room.code} room={room} lines={lines} send={sendChat} moderate={moderate}/> : null
  const sec = useTimer(!g && room ? room.deadline : 0);
  const played = useRef("");
  const patch = (values: Partial<Prefs>) =>
    setPrefs((old) => ({ ...old, ...values }));
  useEffect(() => {
    try {
      localStorage.setItem("sifang-prefs", JSON.stringify(p));
    } catch {}
    updateAudio(p);
  }, [p]);
  useEffect(() => {
    try {
      localStorage.setItem("sifang-results", JSON.stringify(stats));
    } catch {}
  }, [stats]);
  useEffect(()=>rememberPrefs(),[p,stats]);
  useEffect(() => {
    if (!tip) return;
    const t = setTimeout(() => notify(""), 2600);
    return () => clearTimeout(t);
  }, [tip]);
  useEffect(() => {
    if (!caption) return;
    const t = setTimeout(() => subtitle(""), 2200);
    return () => clearTimeout(t);
  }, [caption]);
  const back = () => {
    if (opponent >= 0) {
      editSeat(-1);
      open("電腦對戰");
    } else open(page === "遊戲規則" || page === "個人戰績" ? "設定" : "");
  };
  const exit = () => {
    leave();
    open("");
    subtitle("");
    if (location.search) history.replaceState({}, "", location.pathname);
  };
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if(page || g)e.preventDefault();
        if (page) back();
        else if (g) open("設定");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [page, g]);
  useEffect(() => {
    if (room && page === "好友開桌") open("");
  }, [room, page]);
  useEffect(() => {
    if (!g) {
      played.current = "";
      return;
    }
    const sig = g.round + "-" + g.streak + "-" + g.version;
    if (sig === played.current) return;
    played.current = sig;
    const r = g.result;
    function line(i: number, j: number) {
      say(i, j);
      subtitle(cast[i][0] + "　" + quote(i, j));
    }
    if (r) {
      const won = r.win === g.you,
        draw = r.win < 0;
      if (!draw) clickSound(true);
      line(
        draw ? p.char : g.players[r.win].char,
        draw ? 3 : r.from === r.win ? 2 : 1,
      );
      if (room) {
        const resultId = room.code + "-" + sig;
        try {
          if (sessionStorage.getItem("sifang-result-id") === resultId) return;
          sessionStorage.setItem("sifang-result-id", resultId);
        } catch {}
      }
      save((s) => ({
        ...s,
        played: s.played + 1,
        won: s.won + Number(won),
        self: s.self + Number(won && r.from === r.win),
        high: Math.max(s.high, won ? total(r.lines) : 0),
      }));
      return;
    }
    if (!g.last) {
      line(g.players[g.you].char, 0);
      return;
    }
    const { kind, who, tile } = g.last;
    const char = g.players[who].char;
    if (kind.endsWith("槓") || kind === "吃" || kind === "碰")
      line(char, kind === "吃" ? 5 : kind === "碰" ? 6 : 7);
    else {
      clickSound();
      subtitle(
        cast[char][0] +
          "　" +
          (kind === "聽" ? "聽牌・" : "") +
          tileName(tile!),
      );
    }
  }, [g]);
  function connect(path: string) {
    open("");
    void online(path, p.char);
  }
  function menu() {
    switch (page) {
      case "加到桌面":
        return <ShortcutHelp />;
      case "電腦對戰":
        return (
          <>
            <p>台灣 16 張・東風一圈・30 底 10 台</p>
            <div className="lineup">
              {p.opponents.map((c, i) => (
                <button
                  key={i}
                  onClick={() => {
                    choose(c);
                    editSeat(i);
                    open("角色");
                  }}
                  aria-label={"更換" + ["下家", "對家", "上家"][i]}
                >
                  <img src={portrait(c)} alt="" />
                  <span>{cast[c][0]}</span>
                </button>
              ))}
            </div>
            <div className="choices">
              {["初級", "中級", "高級"].map((level, i) => (
                <button
                  key={i}
                  className="lacquer"
                  onClick={() => {
                    open("");
                    local(lineup, i);
                  }}
                >
                  <strong>{level}</strong>
                  <small>{["輕鬆練習", "攻守平衡", "重視防守"][i]}</small>
                  <ChevronRight />
                </button>
              ))}
            </div>
            <small>點選頭像更換對手，選擇難度即可開局。</small>
          </>
        );
      case "好友開桌":
        return (
          <>
            <p>邀請朋友同桌，空位由電腦補齊。</p>
            <button
              className="lacquer gold wide"
              onClick={() => connect("new")}
            >
              建立好友房
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                connect("join/" + code);
              }}
            >
              <input
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="輸入六位房號"
                aria-label="房號"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              />
              <button disabled={code.length !== 6} className="lacquer">
                加入房間
              </button>
            </form>
          </>
        );
      case "角色":
        return (
          <div className="collection">
            <section>
              <img src={portrait(preview)} alt={cast[preview][0]} />
              <h3>{cast[preview][0]}</h3>
              <small>{themes[Math.floor(preview / 3)][0]}</small>
              <p>{cast[preview][1]}</p>
              <button
                className="plain"
                onClick={() => {
                  patch({ muted: false });
                  updateAudio({ ...p, muted: false });
                  say(preview, 0);
                  notify(cast[preview][2]);
                }}
              >
                <Volume2 /> 試聽
              </button>
              <button
                className="lacquer gold"
                onClick={() => {
                  const slot = opponent + 1;
                  const duplicate = lineup.indexOf(preview);
                  if (duplicate >= 0) lineup[duplicate] = lineup[slot];
                  lineup[slot] = preview;
                  patch({ char: lineup[0], opponents: lineup.slice(1) });
                  back();
                }}
              >
                {lineup[opponent + 1] === preview ? "使用中" : "選用角色"}
              </button>
            </section>
            <div className="grid faces">
              {cast.map(([name], i) => (
                <button
                  key={i}
                  className={preview === i ? "on" : ""}
                  disabled={opponent >= 0 && i === p.char}
                  onClick={() => choose(i)}
                >
                  <img loading="lazy" alt="" src={portrait(i)} />
                  <span>{name}</span>
                  {i === lineup[opponent + 1] && <Check />}
                </button>
              ))}
            </div>
          </div>
        );
      case "牌桌":
        return (
          <>
            <nav>
              {["牌桌風格", "麻將牌組"].map((s, i) => (
                <button
                  key={s}
                  className={part === i ? "on" : ""}
                  onClick={() => setPart(i)}
                >
                  {s}
                </button>
              ))}
            </nav>
            <div className="grid desks">
              {themes.map((th, i) => (
                <button
                  key={i}
                  style={skinVars(i)}
                  className={(part ? p.skin : p.desk) === i ? "on" : ""}
                  onClick={() => patch(part ? { skin: i } : { desk: i })}
                >
                  {part ? (
                    <div className="samples">
                      {[-1, 2, 13, 24, 31].map((t) => (
                        <Tile key={t} t={t} skin={i} />
                      ))}
                    </div>
                  ) : (
                    <img alt="" src={scene(i)} />
                  )}
                  {th[part]}
                  {(part ? p.skin : p.desk) === i && <Check />}
                </button>
              ))}
            </div>
          </>
        );
      case "音樂":
        return (
          <>
            <p>選擇配樂即可試聽，對局時循環播放。</p>
            <div className="tracks">
              {themes.map((th, i) => (
                <button
                  className={p.track === i ? "on" : ""}
                  key={i}
                  onClick={() =>
                    patch({ track: i, music: p.music || 0.32, muted: false })
                  }
                >
                  {p.track === i ? <AudioLines /> : <Play />}
                  <span>
                    {th[2]}
                    <small>{th[3]}</small>
                  </span>
                </button>
              ))}
            </div>
          </>
        );
      case "設定":
        return (
          <>
            <div className="sliders">
              {(["music", "effect", "voice"] as const).map((k, i) => (
                <label key={k}>
                  {["音樂", "音效", "語音"][i]}
                  <input
                    type="range"
                    value={p[k]}
                    min={0}
                    max={1}
                    step=".01"
                    onChange={(e) =>
                      patch({ [k]: +e.target.value, muted: false })
                    }
                  />
                  {Math.round(p[k] * 100)}%
                </label>
              ))}
            </div>
            <div className="switches">
              <label>
                <input
                  type="checkbox"
                  checked={p.muted}
                  onChange={() => patch({ muted: !p.muted })}
                />
                靜音
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={p.big}
                  onChange={() => patch({ big: !p.big })}
                />
                大字模式
              </label>
            </div>
            <nav>
              <button onClick={() => open("遊戲規則")}>
                <BookOpen />
                遊戲規則
              </button>
              <button onClick={() => open("個人戰績")}>
                <ChartNoAxesColumn />
                個人戰績
              </button>
            </nav>
            {g && (
              <nav>
                <button onClick={() => open("音樂")}>切換音樂</button>
                <button onClick={() => open("牌桌")}>更換牌桌</button>
              </nav>
            )}
          </>
        );
      case "個人戰績":
        return (
          <>
            <div className="totals">
              {["對局", "勝率", "自摸", "最高台數"].map((s, i) => (
                <div key={s}>
                  {s}
                  <b>
                    {
                      [
                        stats.played,
                        ((stats.won * 100) / (stats.played || 1)).toFixed(1) +
                          "%",
                        stats.self,
                        stats.high,
                      ][i]
                    }
                  </b>
                </div>
              ))}
            </div>
            <p>統計這台裝置已結算的牌局。</p>
            {!g && !inApp && !window.localFiles && <HistoryButton/>}
          </>
        );
      case "遊戲規則":
        return (
          <div className="rules">
            <h3>台灣四人十六張</h3>
            <p>
              全牌 144 張，莊家 17 張先打，閒家 16
              張。摸到花自動從尾補牌。五組面子加一對眼可胡，零台也能胡。留 16
              張海底，每槓多留一張。
            </p>
            <p>
              點牌選取，再點一次出牌。只能吃上家，胡優先於槓、碰、吃。多家喊胡依出牌順序截胡。過胡後，自己再打出一張才解除過水。加槓可被搶胡。
            </p>
            <p>
              宣告聽牌後只能摸打，可暗槓但不得改變聽張。第 1
              張打聽為天聽，閒家前 8
              張內且無吃碰槓打聽為地聽。聽牌旁的數字是扣除自己及明牌後的剩餘上限。
            </p>
            <p>
              東風一圈，莊家胡牌或流局連莊。底 30 分，每台 10
              分，放槍者付或自摸三家各付。涉及莊家時，該筆加 1 台及每次連莊 2
              台。全場只計遊戲積分。
            </p>
            <p>
              正花依東南西北對春夏秋冬及梅蘭竹菊。整套花不另計正花。七搶一由持有第八花者付，八仙過海視為自摸。門清自摸合計
              3 台。平胡須無字無花、全順、非獨聽且非自摸。相同牌型取最高台。
            </p>
            <p>
              線上出牌 20 秒、回應 6
              秒，逾時自動出牌或過。斷線由電腦暫代，座位保留 120 秒。
            </p>
            <div>
              {Object.entries(tai).map(([k, v]) => (
                <span key={k}>
                  {k}　{v} 台
                </span>
              ))}
            </div>
            <small>歷史人物肖像與國語合成台詞為遊戲創作。</small>
          </div>
        );
      case "離開牌桌":
        return (
          <>
            <p>
              {room ? "離開後，電腦將接手你的座位。" : "本場進度將會結束。"}
            </p>
            <nav>
              <button onClick={back}>繼續對局</button>
              <button onClick={exit}>確認離開</button>
            </nav>
          </>
        );
    }
  }
  const lobby = !g && !room && !page && !connecting && !notice;
  return (
    <main
      onPointerDown={unlock}
      onKeyDown={unlock}
      className={p.big ? "big" : ""}
    >
      <WalletPanel lobby={lobby}/>
      {g ? (
        <Board
          chat={chat}
          g={g}
          p={p}
          room={room}
          act={act}
          next={next}
          leave={() => {
            if (g.done) {
              say(p.char, 4);
              exit();
            } else open("離開牌桌");
          }}
          settings={() => open("設定")}
          mute={() => patch({ muted: !p.muted })}
          caption={caption}
        />
      ) : (
        <div
          className="lobby"
          style={{ backgroundImage: "url(" + asset("art/lobby.webp") + ")" }}
        >
          <h1 className="sr">四方好局</h1>
          {!inApp && lobby && (
            <aside className="tw-rating" aria-label="遊戲分級與警語">
              <img src={rating15} alt="輔導十五歲級" />
              <div>
                <strong>輔導十五歲級　｜　牌類及益智娛樂</strong>
                <p>請留意遊戲時間，避免沉迷。<br />不得利用本遊戲賭博或從事違法行為。</p>
              </div>
            </aside>
          )}
          {!inApp && shortcut.visible && (
            <button className="shortcut" onClick={shortcut.install}>
              <Download aria-hidden="true" />
              加到桌面
            </button>
          )}
          <button
            aria-label="設定"
            className="gear"
            onClick={() => open("設定")}
          >
            <Settings />
          </button>
          <div className="menu">
            <button
              aria-label="快速配對"
              className="lacquer gold"
              onClick={() => connect("quick")}
            >
              <i>
                <Tile t={31} />
              </i>
              快速配對
            </button>
            <button className="lacquer" onClick={() => open("好友開桌")}>
              <UsersRound />
              好友開桌
            </button>
            <button
              aria-label="電腦對戰"
              className="lacquer"
              onClick={() => open("電腦對戰")}
            >
              <Monitor />
              電腦對戰
            </button>
            <div className="divider" />
            <div className="library">
              <button
                onClick={() => {
                  choose(p.char);
                  open("角色");
                }}
              >
                <UserRound />
                角色
              </button>
              <button onClick={() => open("牌桌")}>
                <Layers />
                牌桌
              </button>
              <button onClick={() => open("音樂")}>
                <Music2 />
                音樂
              </button>
            </div>
          </div>
        </div>
      )}
      {room && !g && (
        <div className="shade">
          <article className="panel waiting">
            {chat}
            <h2>{room.quick ? "快速配對" : "好友房　" + room.code}</h2>
            <div className="totals">
              {room.roster.map((s, i) => (
                <div key={i}>
                  {s.char >= 0 ? (
                    <img src={portrait(s.char)} alt="" />
                  ) : (
                    <UsersRound />
                  )}
                  <b>{s.char >= 0 ? cast[s.char][0] : "等待入座"}</b>
                  {i === room.seat ? "你" : s.status}
                </div>
              ))}
            </div>
            {room.quick ? (
              <p>{sec} 秒後由電腦補位</p>
            ) : (
              <>
                <button
                  className="plain"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        inviteUrl() +
                          "?room=" +
                          room.code,
                      );
                      notify("邀請連結已複製");
                    } catch {
                      notify("請分享房號 " + room.code);
                    }
                  }}
                >
                  <Copy />
                  複製邀請連結
                </button>
                {room.host === room.seat ? (
                  <button className="lacquer gold" onClick={() => actStart()}>
                    開始・空位補電腦
                  </button>
                ) : (
                  <p>等待房主開始</p>
                )}
              </>
            )}
            <div>
              <button className="plain" onClick={exit}>
                離開
              </button>
            </div>
          </article>
        </div>
      )}
      {page && (
        <div
          className="shade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) back();
          }}
        >
          <article
            role="dialog"
            aria-label={page}
            className={
              "panel " +
              (["角色", "牌桌", "音樂", "遊戲規則"].includes(page)
                ? "wide-panel"
                : "")
            }
          >
            <header>
              <h2>{page}</h2>
              <button aria-label="關閉" onClick={back}>
                <X />
              </button>
            </header>
            {menu()}
          </article>
        </div>
      )}
      {connecting && (
        <div className="shade">
          <article className="panel">
            <h2>{connecting}</h2>
            <button className="plain" onClick={exit}>
              取消
            </button>
          </article>
        </div>
      )}
      {notice && (
        <div className="shade">
          <article className="panel">
            <p>{notice}</p>
            <button className="lacquer" onClick={() => setNotice("")}>
              知道了
            </button>
          </article>
        </div>
      )}
      {tip && (
        <div role="status" className="toast">
          {tip}
        </div>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<AccountGate><App /></AccountGate>);
if (!inApp && import.meta.env.PROD && "serviceWorker" in navigator)
  void navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js");
