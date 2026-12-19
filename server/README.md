# Shuttle Lab Relay Server（Cloudflare Workers + Durable Objects）

本資料夾是 Shuttle Lab 第 13 輪「房間碼好友對戰」的 WebSocket 中繼伺服器。

> **重要提醒**：本輪**僅在本機測試**，**尚未部署至 Cloudflare，也未建立任何雲端資源**。以下提供使用者之後自行部署時的完整步驟與指令。

## 架構說明
- **入口 Worker（`src/index.ts`）**：
  - `GET /health`：健康檢查（回傳 `{ ok: true, service: "shuttle-lab-relay" }`）。
  - `POST /api/rooms`：產生不含易混淆字元（排除 `0/O/1/I/L`）的 5 碼大寫房間碼。
  - `GET /ws/:roomCode`：驗證房間碼後，透過 `env.ROOMS.idFromName(roomCode)` 轉發至該房間專屬的 Durable Object。
- **房間 Durable Object（`src/room.ts` — `BadmintonRoom`）**：
  - 採用 **WebSocket Hibernation API** 與 SQLite 持久化儲存（`new_sqlite_classes`）。
  - 每個房間最多 **2 名玩家**（房主 `host`、挑戰者 `guest`）＋ 最多 **6 名觀戰者**（`spectator`）。
  - **事件同步**：玩家只在擊球時傳送擊球事件（時間、擊球點、初速向量、球種、確定性亂數種子），雙方以同一套 RK4 物理引擎獨立計算軌跡；比分由房主權威判定並廣播。
  - **斷線保護**：比賽中意外斷線會保留座位並啟動 **10 秒重連寬限期**（`setAlarm`）；10 秒內持 `reconnectToken` 重連可收到 `state_snapshot` 恢復比分，逾時則自動判對方勝。
  - **基本防作弊（`src/protocol.ts`）**：訊息長度上限（4096 bytes）、有限數值檢查、球速 `[1, 125] m/s` 與場地／己方半場邊界檢查、滑動視窗速率限制（`shot_event` 最小間隔 `220ms`、`pos` 上限 `35/s`、嚴重洗頻 `>150/s` 直接斷線）、房主專屬比分權限。

## 本機開發與測試

### 1. 啟動本機中繼伺服器（預設 `http://localhost:8787` / `ws://localhost:8787`）
```powershell
cd server
npm install
npm run typecheck
npm run dev
```

### 2. 執行本機 11 分制雙無頭用戶端 E2E 測試
回到專案根目錄執行（會自動啟動本機 `wrangler dev --port 8799`、驗證防作弊、時鐘同步、中場斷線重連與軌跡誤差 `< 5cm`，結束後自動關閉）：
```powershell
npm run test:online
```

### 3. 前端本機連線方式
前端的聯機伺服器位址儲存於設定檔 `settings.onlineServerUrl`，**預設值為 `ws://localhost:8787`**。
也可以在遊戲內右上角 **「⚙ 設定」→「🌐 聯機伺服器位址」** 隨時修改或點擊「重設本機」。

---

## 未來部署至 Cloudflare 的步驟（留給使用者自行決定）

> 以下指令皆**不會**由自動化流程執行，請在你準備好正式上線時再手動操作：

1. **登入 Cloudflare 帳號**
   ```powershell
   cd server
   npx wrangler login
   ```
2. **確認 `wrangler.toml` 設定**
   - `compatibility_date` 與 `[observability]` 已設定完成。
   - `[[durable_objects.bindings]]` 與 `[[migrations]]`（`new_sqlite_classes = ["BadmintonRoom"]`）已就緒。
3. **部署 Worker 與 Durable Object**
   ```powershell
   npx wrangler deploy
   ```
   部署完成後終端機會顯示你的正式網址，例如：
   `https://shuttle-lab-relay.<你的子網域>.workers.dev`
4. **驗證健康檢查**
   在瀏覽器或 PowerShell 開啟：
   `https://shuttle-lab-relay.<你的子網域>.workers.dev/health`
   應回傳 `{"ok":true,"service":"shuttle-lab-relay"}`。
5. **將前端伺服器位址改為正式 `wss://` 網址**
   - 開啟遊戲 → **「⚙ 設定」→「🌐 聯機伺服器位址」**
   - 輸入 `wss://shuttle-lab-relay.<你的子網域>.workers.dev` → 點 **「套用位址」**
   - 若要讓所有新玩家預設連到正式伺服器，再修改 `src/network/OnlineProtocol.ts` 與 `src/storage/SaveManager.ts` 中的 `DEFAULT_ONLINE_SERVER_URL` / `onlineServerUrl` 預設值。
6. **（選用）檢視即時日誌**
   ```powershell
   npx wrangler tail
   ```
