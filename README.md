# 四方好局

以世界歷史人物為主題的繁體中文台灣四人十六張麻將。可選 30 位歷史人物、10 個場景、10 套牌和 10 首合成器樂曲。單機在瀏覽器執行，網路模式使用 Cloudflare Workers 與 SQLite Durable Objects。全程只有遊戲分數。

## 遊玩

點兩次同一張手牌即可出牌，也可以選牌後按出牌按鈕。點人物可查看花牌、副露與牌河。選牌後可報聽時會出現「聽」，報聽後只能摸打。電腦對戰沒有時限。手機直向時會將牌桌轉為橫向，建議橫拿裝置。

- **快速配對**等待最多 20 秒，空位由電腦補齊。
- **好友開桌**建立房間後分享邀請連結或六位房號，房主開始時自動補位。
- **電腦對戰**點選頭像可指定三位對手，難度可選初級、中級、高級。音樂、角色語音與牌聲可分別調整。
- **設定**可查詢規則、39 項台數及裝置上的個人戰績。線上出牌限時 20 秒，吃碰槓胡 6 秒。網路中斷後由電腦暫代，同分頁保留座位 120 秒。主動離開會立即釋出座位。

## 開發與驗證

使用 Node.js 24 和 npm。先執行 `npm ci`，在兩個終端機分別啟動 `npm run server` 及 `npm run dev`。開啟 http://127.0.0.1:3000/ 。本機 Worker 的預設連接埠為 8787。測試手機或其他主機時，以 `VITE_WS_URL` 指向該瀏覽器能存取的 WebSocket 服務。

| 命令 | 用途 |
| --- | --- |
| `npm test` | 牌型、計台、時序與隱私測試 |
| `npm run simulate` | 固定亂數序列模擬 10,000 局，逐步檢查牌數與分數 |
| `npm run test:network` | 本機 Worker 的四人對局、重連、去重與配對測試 |
| `python test/browser.py` | 需 Playwright Python、Chromium 及本機前後端，驗證換裝、手機版與四人連線 |
| `npm run build` | TypeScript 檢查並建置 dist，含離線快取 |
| `npm run offline` | 產生自含素材的 offline/Sifang-Mahjong.html 單機版 |

## 網站與連線服務

在 GitHub 儲存庫的 **Settings → Pages → Source** 選擇 **GitHub Actions**。Cloudflare 帳戶須先啟用 workers.dev，使用免費 Workers 方案即可開始。在 **Settings → Secrets and variables → Actions** 設定下列儲存庫密鑰，然後到 Actions 執行 **Publish Sifang Mahjong**。

- `CLOUDFLARE_ACCOUNT_ID` 使用 Cloudflare 帳戶 ID。
- `CLOUDFLARE_API_TOKEN` 使用具備該帳戶 Workers 部署權限的 API Token。請勿將 Token 寫入原始碼或前端環境變數。

推送到 main 或手動執行工作流程會先跑測試。每次成功建置後，均可在 Actions 的執行頁面下載 Sifang-Mahjong-offline 成品，解壓縮後用瀏覽器開啟 HTML。具備密鑰時，流程會部署 Worker，檢查健康端點並將公開的 wss 網址寫入 dist/server.json。缺少密鑰時只發布單機功能。網站目標網址為 https://lzxpan.github.io/sifang-mahjong/ 。首次載入請保持網路連線直到離線快取完成。變更擁有者或路徑時，同步更新 wrangler.jsonc 的 SITE、建置 BASE_PATH 和 Worker 名稱。

Worker 驗證瀏覽器來源與座位權杖，牌牆與對手暗牌留在伺服器。每桌各自保存可恢復的牌局，伺服器處理計時、電腦決策及計分。瀏覽器只保存個人偏好、戰績及該分頁的回桌資訊。免費方案有每日額度，未做大規模壓力測試。

## 素材

人物為原創靜態歷史想像插畫，遊戲台詞為創作。語音採用 [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) 的國語聲線混合與語速設定，搭配 Misaki 及 ONNX Runtime 預製。背景音樂由 scripts/music.py 的原創樂句及數位合成產生，樂器標示描述配器風格。牌面由 SVG 繪製，中文字型採用 Noto Serif CJK TC 的字元子集，授權見 public/FONT-LICENSE.txt。執行遊戲不需下載模型或呼叫語音 API。

台數參考 [台灣十六張玩法與台數](https://letsmj.com/rules) 及 [台灣麻將台數表](https://www.gametower.com.tw/Games/Freeplay/MJ/Star31/Data/i_ingame-count.aspx)。各地桌規有差異，本遊戲採固定規則，依遊戲內說明及 src/rules.ts 為準。
