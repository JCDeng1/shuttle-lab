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

/** Exact English broadcast lines matching public/audio/comm_*_1..4.mp3 (Kokoro-82M bm_george). */
export const COMMENTARY_LINES: Record<CommentaryEvent, readonly string[]> = {
  smash_winner: [
    'What a smash!',
    'Smashed straight down, no chance!',
    "Huge smash, and that's a winner!",
    'Boom! Unreturnable!',
  ],
  net_winner: [
    'Lovely touch at the net.',
    'Delicate! It just trickles over.',
    'Beautiful net play!',
    'Far too good at the net.',
  ],
  long_rally: [
    'What a rally!',
    'Incredible rally, that had everything!',
    'A marathon point, finally over!',
    'Superb exchange! The crowd loves it!',
  ],
  opponent_error: [
    "That's an unforced error.",
    'A gift of a point there.',
    'Straight into the net.',
    "That's a costly mistake.",
  ],
  player_error: [
    "Oh, that's a shame.",
    'Into the net. Unlucky.',
    'A mistake at the worst time.',
    'So close, but no.',
  ],
  out: [
    "That's out!",
    'Just long!',
    'Wide! The shuttle lands out.',
    'Out, by a whisker!',
  ],
  net_clip: [
    'Off the net cord!',
    'It clips the tape and falls over!',
    'Lucky net cord!',
    'A kind bounce off the net!',
  ],
  diving_save: [
    'What a dive!',
    'Incredible retrieve!',
    'Full stretch! What a save!',
    'Spectacular diving save!',
  ],
  game_point: [
    'Game point!',
    "And that's game point.",
    'Game point. The pressure is on.',
    'One point from the game!',
  ],
  match_point: [
    'Match point!',
    "It's match point!",
    'Match point. Can they close it out?',
    'One point from victory!',
  ],
  tied: [
    'All square!',
    'Level again!',
    'Scores are tied!',
    'Nothing between them!',
  ],
  streak: [
    "They're on a roll now!",
    'Another one! Point after point!',
    'The momentum is building!',
    'Unstoppable right now!',
  ],
  match_over: [
    "And that's the match!",
    'Game over. What a performance!',
    "That's it! The match is won!",
    "What a match, and it's all over!",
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
 * Selects the best English voice index for speechSynthesis fallback:
 * en-GB -> any en* -> -1 (subtitle only).
 */
export function selectEnglishVoiceIndex(voices: ReadonlyArray<{ lang: string }>): number {
  let anyEnIdx = -1;
  for (let i = 0; i < voices.length; i++) {
    const lang = (voices[i].lang || '').toLowerCase().replace('_', '-');
    if (lang === 'en-gb' || lang.startsWith('en-gb-')) return i;
    if (anyEnIdx === -1 && /^en(-|$)/.test(lang)) anyEnIdx = i;
  }
  return anyEnIdx;
}

export class CommentaryEngine {
  public enabled = true;
  public volume = 0.85;
  public masterVolume = 0.85;
  public muted = false;
  /** Default false: recorded commentary plays clean without subtitles unless user enables them in Settings. */
  public subtitlesEnabled = false;
  public onSubtitle?: (text: string) => void;
  /** Returns played variant index (0..N-1) if a recording played, or -1 if unavailable. */
  public playRecordedSlot?: (slot: string, volume: number, preferredIdx?: number) => number;
  public stopRecordedSlot?: () => void;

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

  public setSubtitlesEnabled(v: boolean): void {
    this.subtitlesEnabled = v;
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

  public pickLineIndex(event: CommentaryEvent): number {
    const list = COMMENTARY_LINES[event];
    if (list.length <= 1) return 0;
    const prev = this.lastLineIdx.get(event) ?? -1;
    let idx = Math.floor(Math.random() * list.length);
    if (idx === prev) {
      idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    }
    this.lastLineIdx.set(event, idx);
    return idx;
  }

  public pickLine(event: CommentaryEvent): string {
    const list = COMMENTARY_LINES[event];
    return list[this.pickLineIndex(event)] ?? '';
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

  private minorStreak = 0;

  /**
   * Real broadcasts do not talk after every point. Big moments always get a line; routine points
   * (errors, outs, plain winners) only sometimes, and never twice in a row.
   */
  public shouldSpeak(event: CommentaryEvent, rand: number = Math.random()): boolean {
    const big =
      event === 'match_over' ||
      event === 'match_point' ||
      event === 'game_point' ||
      event === 'diving_save' ||
      event === 'long_rally' ||
      event === 'streak' ||
      event === 'smash_winner';
    if (big) {
      this.minorStreak = 0;
      return true;
    }
    if (this.minorStreak > 0) {
      this.minorStreak = 0;
      return false;
    }
    const speak = rand < 0.45;
    if (speak) this.minorStreak = 1;
    return speak;
  }

  /** Schedules at most one commentary call after the umpire announces the score (~420ms gap). */
  public scheduleCommentary(event: CommentaryEvent, delayMs = 420): void {
    this.cancel();
    if (!this.enabled) return;

    this.timerId = setTimeout(() => {
      this.timerId = null;
      if (!this.enabled) return;
      const lines = COMMENTARY_LINES[event];
      const idx = this.pickLineIndex(event);
      const line = lines[idx] ?? '';
      const slot = COMMENTARY_SLOTS[event];
      const canPlayAudio = !this.muted && this.volume > 0.01 && this.masterVolume > 0.01;
      const playedIdx = canPlayAudio && this.playRecordedSlot
        ? this.playRecordedSlot(slot, this.volume, idx)
        : -1;

      if (playedIdx >= 0) {
        if (this.subtitlesEnabled) {
          this.onSubtitle?.(lines[playedIdx % lines.length] ?? line);
        }
        return;
      }

      // Recording unavailable -> fall back to en-GB speechSynthesis; show subtitle if enabled or no English voice
      const spoke = this.speakLine(line);
      if (this.subtitlesEnabled || !spoke) {
        this.onSubtitle?.(line);
      }
    }, delayMs);
  }

  private speakLine(line: string): boolean {
    if (this.muted || this.volume <= 0.01 || this.masterVolume <= 0.01) return false;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    if (typeof SpeechSynthesisUtterance === 'undefined') return false;
    try {
      const synth = window.speechSynthesis;
      const voices = synth.getVoices();
      const voiceIdx = selectEnglishVoiceIndex(voices);
      if (voiceIdx < 0) return false;

      const voice = voices[voiceIdx];
      const utt = new SpeechSynthesisUtterance(line);
      utt.voice = voice;
      utt.lang = voice.lang;
      utt.rate = 1.02;
      utt.volume = Math.max(0, Math.min(1, this.volume * this.masterVolume));
      synth.cancel();
      synth.speak(utt);
      return true;
    } catch {
      return false;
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
