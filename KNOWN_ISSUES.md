# Shuttle Lab — 已知問題與待實機驗證項目（Known Issues）

更新日期：2026-12-20（第 14 輪完成後記錄）

## 1. 聯機與部署
- **中繼伺服器尚未部署**：`server/`（Cloudflare Workers + Durable Objects）僅於本機 `wrangler dev` 驗證通過，尚未部署至正式環境，也未建立任何雲端資源。部署步驟請參考 [server/README.md](server/README.md)。
- **未經真實網際網路（WAN）實測**：`npm run test:online` 已驗證本機雙無頭用戶端 11 分制對戰、40–110ms 模擬延遲、斷線重連與 `0.000 cm` 軌跡誤差，但尚未在真實跨裝置（手機 4G/5G ↔ 平板／電腦 Wi-Fi）與 150–200ms 實網抖動環境下長時間測試。
- **觀戰模式無獨立轉播介面**：伺服器與大廳已支援觀戰席位（最多 6 人）與封包接收，但尚未提供獨立的觀戰者專屬轉播鏡頭與比分側邊欄。

## 2. 硬體與瀏覽器差異
- **iOS Safari 不支援 `navigator.vibrate`**：震動回饋（擊球與得分短震動）在支援 Vibration API 的 Android 瀏覽器有效；iOS Safari 受系統限制會靜默略過（鏡頭震動效果仍會正常運作）。
- **中階手機實機 60fps 尚未量測**：已實作自動畫質調控器（`AutoQualityGovernor`，依 FPS 自動切換低／中／高）與手動三檔畫質切換，但尚未在實體中階 Android／iPhone 上進行長時間發熱與掉幀分析。
- **手機剪貼簿與原生分享面板**：存檔 JSON 匯出／匯入與房間邀請的 `navigator.share`／`navigator.clipboard` 僅在桌機／無頭環境驗證，建議於實體手機確認授權提示與貼上體驗。
- **音訊實機聽感**：92 個 CC0／合成音檔與混音壓縮器已通過自動節點洩漏測試，但真實喇叭／耳機下的音量平衡仍建議由玩家依個人偏好於設定選單微調。

## 3. 效能與建置
- **單一 JS Bundle 偏大（約 910 kB gzip 前 / 242 kB gzip 後）**：Vite 建置時會提示超過 500 kB，主因是 Three.js 與所有遊戲模組打包在同一檔案，尚未拆分 vendor／動態載入 chunk。

## 4. 介面細項
- **窄直式 `390x844` 部分文字換行**：`#player-status` 副標題在極窄寬度偶爾會換成兩行（不遮擋主要數值或操作按鈕）。
- **第 15 輪雙打模式規劃**：目前 `v7-mobile` 已準備進入雙打模式開發（`FEEDBACK-v15.md`）。
