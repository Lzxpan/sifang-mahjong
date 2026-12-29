# 四方好局

以世界歷史人物為主題的繁體中文台灣四人十六張麻將。可選 30 位歷史人物、10 個場景、10 套牌和 10 首合成器樂曲。單機在瀏覽器執行，網路模式使用 BasicDeploy 上獨立的 Node.js WebSocket 伺服器。全程只有遊戲分數。

## 遊玩

[開啟四方好局](https://lzxpan.github.io/sifang-mahjong/) 。免費主機閒置後會休眠，第一次開桌或配對可能需要多等幾秒，遊戲會自動重試。

點兩次同一張手牌即可出牌，也可以選牌後按出牌按鈕。點人物可查看花牌、副露與牌河。選牌後可報聽時會出現「聽」，報聽後只能摸打。電腦對戰沒有時限。手機直向時會將牌桌轉為橫向，建議橫拿裝置。

- **快速配對**等待最多 20 秒，空位由電腦補齊。
- **好友開桌**建立房間後分享邀請連結或六位房號，房主開始時自動補位。
- **電腦對戰**點選頭像可指定三位對手，難度可選初級、中級、高級。音樂、角色語音與牌聲可分別調整。
- **設定**可查詢規則、39 項台數及裝置上的個人戰績。線上出牌限時 20 秒，吃碰槓胡 6 秒。網路中斷後由電腦暫代，同分頁保留座位 120 秒。主動離開會立即釋出座位。

## 開發與驗證

使用 Node.js 24 和 npm。先執行 `npm ci`，在兩個終端機分別啟動 `npm run server` 及 `npm run dev`。開啟 http://127.0.0.1:3000/ 。本機伺服器的預設連接埠為 8787。測試手機或其他主機時，以 `VITE_WS_URL` 指向該瀏覽器能存取的 WebSocket 服務。

| 命令 | 用途 |
| --- | --- |
| `npm test` | 牌型、計台、時序與隱私測試 |
| `npm run simulate` | 固定亂數序列模擬 10,000 局，逐步檢查牌數與分數 |
| `npm run test:network` | 本機伺服器的四人對局、重連、去重與配對測試 |
| `python test/browser.py` | 需 Playwright Python、Chromium 及本機前後端，驗證換裝、手機版與四人連線 |
| `npm run build:server` | 建置包含相依套件的 server/build/sifang.cjs，適用於 Node.js 20 以上版本 |
| `npm run build` | TypeScript 檢查並建置 dist，含離線快取 |
| `npm run offline` | 產生自含素材的 offline/Sifang-Mahjong.html 單機版 |

## 網站與連線服務

遊戲網頁由 GitHub Pages 發布。推送到 main 或手動執行 **Publish Sifang Mahjong** 會先跑規則、模擬與本機多人測試，再發布網站。可從 Actions 下載 Sifang-Mahjong-offline 壓縮檔，解壓後開啟 HTML 即可單機遊玩。首次載入網頁請保持網路連線直到離線快取完成。

多人服務在獨立的 BasicDeploy 免費容器 `cbc6r6ef.basicdeploy.com` 執行。網站從 `public/server.json` 讀取公開的 WebSocket 網址。伺服器驗證網頁來源與座位權杖，各桌分開保存，牌牆與對手暗牌留在伺服器。瀏覽器只保存個人偏好、戰績及該分頁的回桌資訊。服務使用單一容器，未做大規模壓力測試。

### 更新多人伺服器

網頁發布與多人伺服器更新分開進行。只改網頁時不需重啟伺服器。若變更牌局規則、通訊協定或伺服器程式，請先在本機測試，並在沒有進行中牌局時更新。

1. 執行 `npm ci` 和 `npm run build:server`。先確認麻將專用容器內的資料庫備份可以還原，且沒有玩家連線或等待回桌。將 `server/build/sifang.cjs` 放在 `server/boot.sh` 指定的 `$base/next/sifang.cjs`，保留既有的 Node.js 24 和遊戲資料。將 `server/boot.sh` 以 LF 換行格式放在 `/workspace/.bd_boot.sh` 並賦予執行權限。啟動時由 `flock` 限制同一時間只執行一個服務。
2. 喚醒時 BasicDeploy 會執行該啟動檔，監聽 `0.0.0.0:8080`。程式將短期回桌資料放在容器私有目錄 `/workspace/rooms`，房間結束或過期時刪除。這些檔案含有座位權杖及暗牌，不可放入網站或儲存庫。
3. 確認 [健康檢查](https://cbc6r6ef.basicdeploy.com/health) 回傳 `{"ok":true,"game":"sifang-mahjong"}`。若更換網域，同步更新 `public/server.json` 和 `server/index.ts` 的前端來源設定。正式站的連線測試會進入公開配對，請在開放玩家連入前執行。

## 素材

人物為原創靜態歷史想像插畫，遊戲台詞為創作。語音採用 [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) 的國語聲線混合與語速設定，搭配 Misaki 及 ONNX Runtime 預製。背景音樂由 scripts/music.py 的原創樂句及數位合成產生，樂器標示描述配器風格。牌面由 SVG 繪製，中文字型採用 Noto Serif CJK TC 的字元子集，授權見 public/FONT-LICENSE.txt。執行遊戲不需下載模型或呼叫語音 API。

台數參考 [台灣十六張玩法與台數](https://letsmj.com/rules) 及 [台灣麻將台數表](https://www.gametower.com.tw/Games/Freeplay/MJ/Star31/Data/i_ingame-count.aspx)。各地桌規有差異，本遊戲採固定規則，依遊戲內說明及 src/rules.ts 為準。
