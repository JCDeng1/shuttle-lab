# SHUTTLE LAB — 3D 羽毛球

在瀏覽器裡玩的 3D 羽毛球遊戲，手機、平板、電腦都能玩。

## ▶ 立即試玩

**https://jcdeng1.github.io/shuttle-lab/**

## 玩法

- 先選球種（殺球、高遠、挑球、劈吊、搓網、平抽），拖動小地圖瞄準落點；球員會自動跑位、揮拍。
- 長按「殺球」跳殺。
- 模式：單打、雙打、生涯、錦標賽、訓練、成就、精彩重播、英文解說、鷹眼挑戰。
- 生涯可以自訂球員外觀（體型、髮型、膚色、髮色），比賽可選晚場或白天燈光。

## 聯機對戰

網頁版直接就能聯機：一人「建立房間」，把 5 碼房號給朋友「加入房間」即可。
中繼伺服器在 `server/`（Cloudflare Workers + Durable Objects），網址 `wss://shuttle-lab-relay.alex-2020-kellen.workers.dev`；修改 `server/` 推到 `main` 時，GitHub Actions 會自動重新部署（需要倉庫的 `CLOUDFLARE_API_TOKEN` secret）。

測試：

```bash
npm run test:online                                     # 本機 wrangler dev
E2E_SERVER_URL=https://shuttle-lab-relay.alex-2020-kellen.workers.dev npm run test:online   # 線上伺服器
```

在 `localhost` 開發時，遊戲會自動改連本機的 `ws://localhost:8787`。

## 開發

```bash
npm install
npm run dev      # 本機開發
npm test         # 自動測試
npm run build    # 輸出到 dist/
```

推送到 `main` 時，GitHub Actions 會自動測試並部署網頁到 GitHub Pages。

## 素材

所有程式、模型、介面與文字皆為原創；音效為 CC0 或作者自行錄製，來源見 `public/audio/CREDITS.txt`。遊戲中的球員、賽事與品牌皆為虛構。

其他說明：[KNOWN_ISSUES.md](KNOWN_ISSUES.md)・[PERF.md](PERF.md)
