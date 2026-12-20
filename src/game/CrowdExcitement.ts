/**
 * How exciting a finished point was, 0..1. Drives both the crowd audio (cheer
 * loudness / layering) and the stands animation (how many fans stand up).
 */
export interface PointExcitementInput {
  rallyHits: number;
  isSmashWinner: boolean;
  hadDivingSave: boolean;
  isGamePoint: boolean;
  isMatchPoint: boolean;
  matchWon: boolean;
}

export function computePointExcitement(p: PointExcitementInput): number {
  const rally = Math.max(0, Math.min(1, (p.rallyHits - 2) / 14));
  let e = 0.18 + rally * 0.45;
  if (p.isSmashWinner) e += 0.22;
  if (p.hadDivingSave) e += 0.18;
  if (p.isGamePoint) e += 0.1;
  if (p.isMatchPoint) e += 0.12;
  if (p.matchWon) e = Math.max(e, 0.95);
  return Math.max(0, Math.min(1, e));
}

/** Rally tension for the stands lean-in (0 for short exchanges, 1 at 14+ shots). */
export function rallyTension(rallyHits: number): number {
  const n = Math.max(0, Math.min(1, (rallyHits - 4) / 10));
  return n * n * (3 - 2 * n);
}
