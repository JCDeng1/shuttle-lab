export type CommentaryEvent =
  | 'match_over'
  | 'match_point'
  | 'game_point'
  | 'diving_save'
  | 'long_rally'
  | 'streak'
  | 'tied'
  | 'net_clip'
  | 'out'
  | 'smash_winner'
  | 'net_winner'
  | 'opponent_error'
  | 'player_error';

export const COMMENTARY_SLOTS: Record<CommentaryEvent, string> = {
  match_over: 'comm_match_end',
  match_point: 'comm_match_point',
  game_point: 'comm_game_point',
  diving_save: 'comm_dive_save',
  long_rally: 'comm_long_rally',
  streak: 'comm_streak',
  tied: 'comm_tie',
  net_clip: 'comm_net_cord',
  out: 'comm_out',
  smash_winner: 'comm_smash_win',
  net_winner: 'comm_net_win',
  opponent_error: 'comm_opp_error',
  player_error: 'comm_my_error',
};

/** 100% original Traditional Chinese short commentary lines (3–8 chars each). */
export const COMMENTARY_LINES: Record<CommentaryEvent, readonly string[]> = {
  match_over: [
    '比賽結束！',
    '精彩的對決！',
    '拿下最終勝利！',
    '全場響起掌聲！',
    '今天手感真好！',
  ],
  match_point: [
    '賽點來了！',
    '關鍵的賽點！',
    '只差最後一分！',
    '頂住賽點壓力！',
    '勝負就看這球！',
  ],
  game_point: [
    '局點！',
    '關鍵的局點！',
    '就差這一分！',
    '先拿下這局嗎？',
    '咬住這個局點！',
  ],
  diving_save: [
    '救起來了！',
    '好拼的救球！',
    '硬是撲起來了！',
    '這球居然救到！',
    '飛身救險成功！',
  ],
  long_rally: [
    '好長的一分！',
    '拉鋸真精彩！',
    '來回超過十拍！',
    '體力大考驗！',
    '雙方都好穩！',
  ],
  streak: [
    '連拿好幾分！',
    '氣勢打出來了！',
    '這波節奏真順！',
    '手感正在發燙！',
    '連續得分！',
  ],
  tied: [
    '追平了！',
    '戰況又膠著了！',
    '回到原點！',
    '比分緊咬不放！',
    '打成平手！',
  ],
  net_clip: [
    '擦網好運氣！',
    '球貼網翻過去！',
    '好險，擦到網帶',
    '翻網得分！',
    '網帶幫忙了！',
  ],
  out: [
    '可惜，出界了',
    '飛出一點點！',
    '差之毫釐啊！',
    '落點偏出了',
    '這球打長了',
  ],
  smash_winner: [
    '漂亮的殺球！',
    '好重的下壓！',
    '直接釘在場內！',
    '這拍殺得真脆！',
    '球速太快了！',
  ],
  net_winner: [
    '這球太細了！',
    '網前手感真好！',
    '輕輕一搓得分！',
    '貼網過得漂亮！',
    '細膩的網前球！',
  ],
  opponent_error: [
    '對手失誤了',
    '逼出對方失誤！',
    '耐心守出機會！',
    '對手打丟這球',
    '穩穩收下這分！',
  ],
  player_error: [
    '這球可惜了',
    '調整一下呼吸',
    '下一分再來！',
    '節奏放穩一點',
    '沒關係，繼續！',
  ],
};

export interface CommentaryPointContext {
  winner: 'player' | 'ai';
  reason: 'winner' | 'out' | 'net' | 'serve_fault';
  lastShotType?: string;
  rallyHits: number;
  playerScore: number;
  aiScore: number;
  streakCount: number;
  hadDivingSave: boolean;
  hadNetClip: boolean;
  isGamePoint: boolean;
  isMatchPoint: boolean;
  isMatchOver: boolean;
}

/**
 * Selects the best Chinese voice index using priority:
 * zh-TW -> zh-HK -> any zh* -> -1 (subtitle only).
 */
export function selectChineseVoiceIndex(voices: ReadonlyArray<{ lang: string }>): number {
  let hkIdx = -1;
  let anyZhIdx = -1;
  for (let i = 0; i < voices.length; i++) {
    const lang = (voices[i].lang || '').toLowerCase().replace('_', '-');
    if (lang === 'zh-tw' || lang.startsWith('zh-tw-')) return i;
    if (hkIdx === -1 && (lang === 'zh-hk' || lang.startsWith('zh-hk-'))) hkIdx = i;
    if (anyZhIdx === -1 && /^zh(-|$)/.test(lang)) anyZhIdx = i;
  }
  if (hkIdx !== -1) return hkIdx;
  return anyZhIdx;
}

export class CommentaryEngine {
  public enabled = true;
  public volume = 0.85;
  public masterVolume = 0.85;
  public muted = false;
  public onSubtitle?: (text: string) => void;
  public playRecordedSlot?: (slot: string, volume: number) => boolean;
  public stopRecordedSlot?: () => void;
  /** Default false: recorded human voice plays cleanly without subtitle (like real broadcast). */
  public showSubtitleForRecording = false;

  private lastLineIdx = new Map<CommentaryEvent, number>();
  private timerId: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.cancel();
      });
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', () => this.cancel());
    }
  }

  public setEnabled(v: boolean): void {
    this.enabled = v;
    if (!v) this.cancel();
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
  }

  public setMasterVolume(v: number): void {
    this.masterVolume = Math.max(0, Math.min(1, v));
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (m) this.cancel();
  }

  public pickLine(event: CommentaryEvent): string {
    const list = COMMENTARY_LINES[event];
    if (list.length <= 1) return list[0] ?? '';
    const prev = this.lastLineIdx.get(event) ?? -1;
    let idx = Math.floor(Math.random() * list.length);
    if (idx === prev) {
      idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    }
    this.lastLineIdx.set(event, idx);
    return list[idx];
  }

  public pickEvent(ctx: CommentaryPointContext): CommentaryEvent {
    if (ctx.isMatchOver) return 'match_over';
    if (ctx.isMatchPoint) return 'match_point';
    if (ctx.isGamePoint) return 'game_point';
    if (ctx.hadDivingSave) return 'diving_save';
    if (ctx.rallyHits >= 10) return 'long_rally';
    if (ctx.streakCount >= 3) return 'streak';
    if (ctx.playerScore === ctx.aiScore && ctx.playerScore >= 2) return 'tied';
    if (ctx.hadNetClip) return 'net_clip';
    if (ctx.reason === 'out') return 'out';

    if (ctx.reason === 'winner') {
      const s = ctx.lastShotType ?? '';
      if (s === 'SMASH' || s === 'JUMP_SMASH' || s === 'STICK_SMASH' || s === 'NET_KILL') {
        return 'smash_winner';
      }
      if (s === 'NET_SHOT' || s === 'NET_SPIN' || s === 'BLOCK_NET' || s === 'DROP' || s === 'SLICE_DROP') {
        return 'net_winner';
      }
    }

    return ctx.winner === 'player' ? 'opponent_error' : 'player_error';
  }

  /** Schedules at most one commentary call after the umpire announces the score (~420ms gap). */
  public scheduleCommentary(event: CommentaryEvent, delayMs = 420): void {
    this.cancel();
    if (!this.enabled) return;

    this.timerId = setTimeout(() => {
      this.timerId = null;
      if (!this.enabled) return;
      const line = this.pickLine(event);
      const slot = COMMENTARY_SLOTS[event];
      const canPlayAudio = !this.muted && this.volume > 0.01 && this.masterVolume > 0.01;
      const playedRecording = canPlayAudio && Boolean(this.playRecordedSlot?.(slot, this.volume));
      if (playedRecording) {
        if (this.showSubtitleForRecording) {
          this.onSubtitle?.(line);
        }
        return;
      }
      this.onSubtitle?.(line);
      this.speakLine(line);
    }, delayMs);
  }

  private speakLine(line: string): void {
    if (this.muted || this.volume <= 0.01 || this.masterVolume <= 0.01) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (typeof SpeechSynthesisUtterance === 'undefined') return;
    try {
      const synth = window.speechSynthesis;
      const voices = synth.getVoices();
      const voiceIdx = selectChineseVoiceIndex(voices);
      if (voiceIdx < 0) return; // No Chinese voice -> subtitle only

      const voice = voices[voiceIdx];
      const utt = new SpeechSynthesisUtterance(line);
      utt.voice = voice;
      utt.lang = voice.lang;
      utt.rate = 1.08;
      utt.volume = Math.max(0, Math.min(1, this.volume * this.masterVolume));
      synth.cancel();
      synth.speak(utt);
    } catch {
      // Gracefully keep subtitle-only mode if browser blocks speechSynthesis
    }
  }

  public cancel(): void {
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.stopRecordedSlot?.();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore teardown errors
      }
    }
  }
}
