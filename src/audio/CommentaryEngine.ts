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

/** Exact English broadcast lines matching public/audio/comm_*_1..8.mp3 (Kokoro-82M bm_george). */
export const COMMENTARY_LINES: Record<CommentaryEvent, readonly string[]> = {
  smash_winner: [
    'What a smash!',
    'Smashed straight down, no chance!',
    "Huge smash, and that's a winner!",
    'Boom! Unreturnable!',
    "Pure power, right into the floor!",
    "That was hammered!",
    "Too fast to even react to!",
    "A brutal finish!",
  ],
  net_winner: [
    'Lovely touch at the net.',
    'Delicate! It just trickles over.',
    'Beautiful net play!',
    'Far too good at the net.',
    "Soft hands at the net!",
    "Tumbling over the tape. Perfect.",
    "Wonderful feel on that one.",
    "Nothing to be done about that.",
  ],
  long_rally: [
    'What a rally!',
    'Incredible rally, that had everything!',
    'A marathon point, finally over!',
    'Superb exchange! The crowd loves it!',
    "They just would not give up!",
    "Breathless stuff, that!",
    "What a battle that was!",
    "Point of the match, surely!",
  ],
  opponent_error: [
    "That's an unforced error.",
    'A gift of a point there.',
    'Straight into the net.',
    "That's a costly mistake.",
    "A free point, thank you very much.",
    "Just a lapse in concentration.",
    "Unforced, and they know it.",
    "That one will sting.",
  ],
  player_error: [
    "Oh, that's a shame.",
    'Into the net. Unlucky.',
    'A mistake at the worst time.',
    'So close, but no.',
    "Oh dear, that got away.",
    "Not quite there this time.",
    "Just a little too much on it.",
    "That's one to forget.",
  ],
  out: [
    "That's out!",
    'Just long!',
    'Wide! The shuttle lands out.',
    'Out, by a whisker!',
    "Long! Just beyond the line.",
    "Out, and wisely left!",
    "Drifting wide. Out it goes.",
    "Over the baseline.",
  ],
  net_clip: [
    'Off the net cord!',
    'It clips the tape and falls over!',
    'Lucky net cord!',
    'A kind bounce off the net!',
    "Kissed the tape and dropped!",
    "The net cord helps out!",
    "A touch of luck there!",
    "Clipped the top of the net!",
  ],
  diving_save: [
    'What a dive!',
    'Incredible retrieve!',
    'Full stretch! What a save!',
    'Spectacular diving save!',
    "Throws everything at it!",
    "Down on the floor to keep it alive!",
    "Unbelievable athleticism!",
    "Never say never! What a dive!",
  ],
  game_point: [
    "The pressure is on now.",
    "One more, and the game is theirs.",
    "Big point coming up.",
    "Can they close out this game?",
    "Nerves will be jangling now.",
    "This could be it for the game.",
    "Everything on the next rally.",
    "A chance to wrap up the game.",
  ],
  match_point: [
    "One more for the match.",
    "The finishing line is in sight.",
    "Can they close it out?",
    "This could be the moment.",
    "So close to victory now.",
    "Huge point coming up.",
    "Everything rides on this.",
    "Hold your nerve now.",
  ],
  tied: [
    "Nothing to separate them!",
    "It's neck and neck!",
    "Right back on level terms!",
    "It's anyone's game!",
    "They're locked together!",
    "Back on even terms!",
    "What a contest this is!",
    "Still nothing in it!",
  ],
  streak: [
    "They're on a roll now!",
    'Another one! Point after point!',
    'The momentum is building!',
    'Unstoppable right now!',
    "Running away with it now!",
    "Point after point after point!",
    "Can anyone stop this run?",
    "On fire right now!",
  ],
  match_over: [
    "And that's the match!",
    'Game over. What a performance!',
    "That's it! The match is won!",
    "What a match, and it's all over!",
    "And that's victory!",
    "It's all over! What a finish!",
    "The final point, and the match is done!",
    "Brilliant! The match is theirs!",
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

  private readonly lineBags = new Map<CommentaryEvent, number[]>();

  public pickLineIndex(event: CommentaryEvent): number {
    const list = COMMENTARY_LINES[event];
    if (list.length <= 1) return 0;
    // shuffle bag: every line is heard once before any line repeats (and never twice in a row)
    const prev = this.lastLineIdx.get(event) ?? -1;
    let bag = this.lineBags.get(event);
    if (!bag || bag.length === 0) {
      bag = list.map((_, i) => i);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (bag[bag.length - 1] === prev && bag.length > 1) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      this.lineBags.set(event, bag);
    }
    const idx = bag.pop()!;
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
