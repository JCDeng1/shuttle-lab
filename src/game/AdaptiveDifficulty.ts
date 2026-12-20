export interface AdaptiveDifficultyState {
  enabled: boolean;
  /** Rolling buffer of the player's last 3 Quick Match outcomes (true = player won) */
  recentMatchWins: boolean[];
  /** Additive reaction-delay offset in seconds (negative = harder, positive = easier) */
  reactionOffsetSec: number;
  /** Additive unforced-error offset (negative = harder, positive = easier) */
  errorOffset: number;
}

export const ADAPTIVE_REACTION_MIN = -0.07;
export const ADAPTIVE_REACTION_MAX = 0.34;
export const ADAPTIVE_ERROR_MIN = -0.012;
export const ADAPTIVE_ERROR_MAX = 0.22;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function createDefaultAdaptiveDifficulty(): AdaptiveDifficultyState {
  return {
    enabled: false,
    recentMatchWins: [],
    reactionOffsetSec: 0,
    errorOffset: 0,
  };
}

export function sanitizeAdaptiveDifficulty(raw: unknown): AdaptiveDifficultyState {
  const def = createDefaultAdaptiveDifficulty();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<AdaptiveDifficultyState>;
  const wins = Array.isArray(r.recentMatchWins)
    ? r.recentMatchWins.slice(-3).map((x) => Boolean(x))
    : [];
  const rx = typeof r.reactionOffsetSec === 'number' && Number.isFinite(r.reactionOffsetSec)
    ? clamp(r.reactionOffsetSec, ADAPTIVE_REACTION_MIN, ADAPTIVE_REACTION_MAX)
    : 0;
  const er = typeof r.errorOffset === 'number' && Number.isFinite(r.errorOffset)
    ? clamp(r.errorOffset, ADAPTIVE_ERROR_MIN, ADAPTIVE_ERROR_MAX)
    : 0;
  return {
    enabled: Boolean(r.enabled),
    recentMatchWins: wins,
    reactionOffsetSec: rx,
    errorOffset: er,
  };
}

/**
 * Gently tunes AI reaction delay and unforced-error offsets using the player's
 * rolling 3-match win rate so win rate converges smoothly into 40–60% without
 * ever breaking shared physical movement or power caps.
 */
export function recordAdaptiveMatchResult(
  prev: AdaptiveDifficultyState,
  playerWon: boolean
): AdaptiveDifficultyState {
  const recent = [...prev.recentMatchWins, playerWon].slice(-3);
  const wins = recent.filter(Boolean).length;
  const wr = wins / recent.length;

  let reactionOffsetSec = prev.reactionOffsetSec;
  let errorOffset = prev.errorOffset;

  if (wr > 0.6) {
    // Player is winning too often (>60%): make AI slightly sharper
    const streakBoost = recent.length === 3 && wins === 3 ? 1.35 : 1.0;
    reactionOffsetSec -= 0.035 * streakBoost;
    errorOffset -= 0.028 * streakBoost;
  } else if (wr < 0.4) {
    // Player is struggling (<40%): give slightly more breathing room
    const streakBoost = recent.length === 3 && wins === 0 ? 1.35 : 1.0;
    reactionOffsetSec += 0.045 * streakBoost;
    errorOffset += 0.036 * streakBoost;
  }

  return {
    enabled: prev.enabled,
    recentMatchWins: recent,
    reactionOffsetSec: clamp(reactionOffsetSec, ADAPTIVE_REACTION_MIN, ADAPTIVE_REACTION_MAX),
    errorOffset: clamp(errorOffset, ADAPTIVE_ERROR_MIN, ADAPTIVE_ERROR_MAX),
  };
}

export function formatAdaptiveStatusZh(state: AdaptiveDifficultyState | undefined): string {
  if (!state || !state.enabled) {
    return '關閉中（固定使用所選 AI 強度）';
  }
  const recent = state.recentMatchWins.slice(-3);
  if (recent.length === 0) {
    return '已開啟・依近 3 場自動微調 AI 反應與失誤（目標勝率 40–60%）';
  }
  const w = recent.filter(Boolean).length;
  const l = recent.length - w;
  const deltaTag =
    state.reactionOffsetSec < -0.015
      ? '強度微升'
      : state.reactionOffsetSec > 0.015
        ? '強度微降'
        : '維持均衡';
  return `已開啟・近 ${recent.length} 場 ${w}勝${l}敗（${deltaTag}）`;
}
