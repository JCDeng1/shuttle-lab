SHUTTLE LAB — 音檔放置與真人解說錄音說明
======================================

遊戲會在背景非阻塞載入 manifest.json 內列出的音檔（總容量上限 1.5 MB = 1,572,864 bytes）。
若某個槽位沒有檔或載入失敗，遊戲會自動退回備援（擊球／落地／球鞋用短合成音，解說退回 speechSynthesis + 字幕），不會報錯或延遲開始。

建議音檔格式：MP3 (.mp3) 或 OGG Vorbis (.ogg)，44.1 / 48kHz 單聲道（環境音與觀眾聲可用立體聲）。

────────────────────────────────────────
一、已接入的基礎音效槽位（manifest.json）
────────────────────────────────────────
- hit_smash    : smash_1.mp3 .. smash_4.mp3（使用者球館錄製，-17 dB，約 0.60s）
- hit_clear    : clear_1.mp3 .. clear_4.mp3（使用者球館錄製，-23 dB，約 0.48s）
- hit_drive    : drive_1.mp3 .. drive_4.mp3（使用者球館錄製，-28 dB，約 0.26s）
- hit_drop     : drop_1.mp3  .. drop_4.mp3 （使用者球館錄製，-38 dB，約 0.22s；放網亦沿用並再輕聲）
- swing_whoosh : swing_1.mp3 .. swing_4.mp3（CC0 揮拍風切聲）
- floor        : floor_1.mp3 .. floor_3.mp3（Shuttle Lab 合成短悶落地聲）
- footstep     : shoe_1.mp3  .. shoe_4.mp3 （Shuttle Lab 合成球鞋摩擦聲）
- crowd_cheer  : crowd_cheer_1.mp3 .. crowd_cheer_7.mp3（CC0 觀眾歡呼）
- crowd_ohh    : crowd_ohh_1.mp3   .. crowd_ohh_6.mp3  （CC0 觀眾惋惜）

────────────────────────────────────────
二、可選真人解說錄音槽位（有錄音優先播錄音、預設不顯示字幕；無錄音退回 speechSynthesis）
────────────────────────────────────────
建議規格：MP3 / OGG 48kHz mono，每句約 1.0–1.8 秒（比賽結束可 1.2–2.2 秒），去頭尾靜音、峰值約 -1 dBFS。
每個槽位可放多個檔案（如 _1.mp3, _2.mp3, _3.mp3），登記進 manifest.json 的 "slots" 即可隨機輪替且連續兩次不重複。

1. comm_smash_win（殺球得分）
   檔名：comm_smash_win_1.mp3, comm_smash_win_2.mp3, comm_smash_win_3.mp3
   建議台詞：「漂亮的殺球！」「好重的下壓！」「這拍殺得真脆！」「球速太快了！」

2. comm_net_win（網前得分）
   檔名：comm_net_win_1.mp3, comm_net_win_2.mp3, comm_net_win_3.mp3
   建議台詞：「這球太細了！」「網前手感真好！」「輕輕一搓得分！」「貼網過得漂亮！」

3. comm_long_rally（長回合 ≥10 拍得分）
   檔名：comm_long_rally_1.mp3, comm_long_rally_2.mp3, comm_long_rally_3.mp3
   建議台詞：「好長的一分！」「拉鋸真精彩！」「來回超過十拍！」「雙方都好穩！」

4. comm_opp_error（對手失誤）
   檔名：comm_opp_error_1.mp3, comm_opp_error_2.mp3, comm_opp_error_3.mp3
   建議台詞：「對手失誤了」「逼出對方失誤！」「耐心守出機會！」「穩穩收下這分！」

5. comm_my_error（自己失誤）
   檔名：comm_my_error_1.mp3, comm_my_error_2.mp3, comm_my_error_3.mp3
   建議台詞：「這球可惜了」「調整一下呼吸」「下一分再來！」「節奏放穩一點」

6. comm_out（出界）
   檔名：comm_out_1.mp3, comm_out_2.mp3, comm_out_3.mp3
   建議台詞：「可惜，出界了」「飛出一點點！」「差之毫釐啊！」「這球打長了」

7. comm_net_cord（擦網）
   檔名：comm_net_cord_1.mp3, comm_net_cord_2.mp3, comm_net_cord_3.mp3
   建議台詞：「擦網好運氣！」「翻網得分！」「好險，擦到網帶」「網帶幫忙了！」

8. comm_dive_save（魚躍救球成功）
   檔名：comm_dive_save_1.mp3, comm_dive_save_2.mp3, comm_dive_save_3.mp3
   建議台詞：「救起來了！」「好拼的救球！」「硬是撲起來了！」「飛身救險成功！」

9. comm_game_point（局點）
   檔名：comm_game_point_1.mp3, comm_game_point_2.mp3, comm_game_point_3.mp3
   建議台詞：「局點！」「關鍵的局點！」「就差這一分！」「咬住這個局點！」

10. comm_match_point（賽點）
    檔名：comm_match_point_1.mp3, comm_match_point_2.mp3, comm_match_point_3.mp3
    建議台詞：「賽點來了！」「關鍵的賽點！」「只差最後一分！」「勝負就看這球！」

11. comm_tie（追平）
    檔名：comm_tie_1.mp3, comm_tie_2.mp3, comm_tie_3.mp3
    建議台詞：「追平了！」「回到原點！」「比分緊咬不放！」「打成平手！」

12. comm_streak（連得 3 分以上）
    檔名：comm_streak_1.mp3, comm_streak_2.mp3, comm_streak_3.mp3
    建議台詞：「連拿好幾分！」「氣勢打出來了！」「手感正在發燙！」「連續得分！」

13. comm_match_end（比賽結束）
    檔名：comm_match_end_1.mp3, comm_match_end_2.mp3, comm_match_end_3.mp3
    建議台詞：「比賽結束！」「精彩的對決！」「拿下最終勝利！」「全場響起掌聲！」

────────────────────────────────────────
三、其他可選槽位
────────────────────────────────────────
- hit_net        : hit_net_1.mp3（獨立網前輕觸音，無檔時沿用 drop）
- crowd_ambience : crowd_ambience.mp3（場館背景環境音循環，4–12s）
- ui_click       : ui_click.mp3（介面點擊，0.05–0.10s）
- umpire_point / umpire_gamepoint / umpire_match（裁判報分語音）
- shout_player / shout_opponent（得分吶喊，無檔時靜音不播合成音）
- match_bgm      : match_bgm.mp3（背景音樂循環，30–90s，建議 ≤600KB）
