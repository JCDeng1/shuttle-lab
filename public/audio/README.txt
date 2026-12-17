SHUTTLE LAB — 音檔放置說明
========================

遊戲會在背景非阻塞載入 manifest.json 內列出的音檔（總容量上限 1.5 MB = 1,572,864 bytes）。
若某個槽位沒有檔或載入失敗，遊戲會自動使用內建程式合成音，不會報錯或延遲開始。

建議音檔格式：OGG Vorbis (.ogg) 或 MP3 (.mp3)，44.1kHz 單聲道（環境音可用立體聲），已做峰值正規化（-1 dBFS）。

請將檔案放入本資料夾（public/audio/），並於 manifest.json 的 "slots" 內填入檔名陣列：

1. "smash"（殺球 / 跳殺）
   - 檔名範例：smash_01.ogg, smash_02.ogg, smash_03.ogg
   - 長度：0.25–0.45 秒（清脆爆響）

2. "clear"（高遠球 / 挑球）
   - 檔名範例：clear_01.ogg, clear_02.ogg, clear_03.ogg
   - 長度：0.20–0.35 秒

3. "drop"（劈吊 / 搓網）
   - 檔名範例：drop_01.ogg, drop_02.ogg
   - 長度：0.15–0.25 秒（輕觸減速感）

4. "drive"（平抽）
   - 檔名範例：drive_01.ogg, drive_02.ogg
   - 長度：0.18–0.30 秒

5. "net"（掛網 / 擦網）
   - 檔名範例：net_cord_01.ogg
   - 長度：0.20–0.35 秒

6. "floor"（羽球落地觸地聲）
   - 檔名範例：floor_hit_01.ogg, floor_hit_02.ogg
   - 長度：0.12–0.22 秒

7. "footstep"（球鞋急停擦地聲）
   - 檔名範例：shoe_squeak_01.ogg, shoe_squeak_02.ogg
   - 長度：0.15–0.25 秒

8. "crowd_cheer"（我方得分歡呼）
   - 檔名範例：crowd_cheer_01.ogg
   - 長度：1.2–2.0 秒

9. "crowd_ohh"（對手得分驚呼 / 掌聲）
   - 檔名範例：crowd_ohh_01.ogg
   - 長度：1.0–1.5 秒

10. "crowd_ambience"（場館觀眾背景底噪循環）
    - 檔名範例：crowd_ambience.ogg
    - 長度：4.0–8.0 秒（可無縫循環）

11. "ui_click"（介面點擊）
    - 檔名範例：ui_click.ogg
    - 長度：0.05–0.10 秒
