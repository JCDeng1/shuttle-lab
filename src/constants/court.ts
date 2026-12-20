export const COURT = {
  /** Total length along Z (-6.70 to +6.70) */
  LENGTH: 13.4,
  HALF_LENGTH: 6.7,

  /** Doubles width along X (-3.05 to +3.05) */
  DOUBLES_WIDTH: 6.1,
  DOUBLES_HALF_WIDTH: 3.05,

  /** Singles width along X (-2.59 to +2.59) */
  SINGLES_WIDTH: 5.18,
  SINGLES_HALF_WIDTH: 2.59,

  /** Distance from net (z=0) to short service line */
  SHORT_SERVICE_LINE: 1.98,

  /** Distance from net (z=0) to doubles long service line */
  DOUBLES_LONG_SERVICE_LINE: 5.94,

  /** Official 40mm court line width */
  LINE_WIDTH: 0.04,

  /** Net heights in meters */
  NET_CENTER_HEIGHT: 1.524,
  NET_POST_HEIGHT: 1.55,
  NET_BOTTOM_HEIGHT: 0.76,
  NET_POST_X: 3.05,

  /** Maximum legal serve contact height */
  MAX_SERVE_HEIGHT: 1.15,

  /** Cork radius for line-clipping Hawk-Eye tolerance */
  SHUTTLE_CORK_RADIUS: 0.022,
} as const;

export function netHeightAt(x: number): number {
  const ratio = Math.min(1, Math.abs(x) / COURT.DOUBLES_HALF_WIDTH);
  return COURT.NET_CENTER_HEIGHT + (COURT.NET_POST_HEIGHT - COURT.NET_CENTER_HEIGHT) * ratio * ratio;
}

export function isInsideSinglesCourt(x: number, z: number, includeCorkRadius = true): boolean {
  const tol = includeCorkRadius ? COURT.SHUTTLE_CORK_RADIUS : 0;
  return (
    Math.abs(x) <= COURT.SINGLES_HALF_WIDTH + tol &&
    Math.abs(z) <= COURT.HALF_LENGTH + tol
  );
}

export type MatchDiscipline = 'singles' | 'doubles';

export function isInsideDoublesCourt(x: number, z: number, includeCorkRadius = true): boolean {
  const tol = includeCorkRadius ? COURT.SHUTTLE_CORK_RADIUS : 0;
  return (
    Math.abs(x) <= COURT.DOUBLES_HALF_WIDTH + tol &&
    Math.abs(z) <= COURT.HALF_LENGTH + tol
  );
}

/**
 * Doubles service court is SHORT and WIDE:
 * z between short service line (1.98m) and doubles long service line (5.94m),
 * x between center line (0) and doubles sideline (3.05m) on the expected diagonal side.
 */
export function isInsideDoublesServiceBox(
  x: number,
  z: number,
  targetSide: 'player' | 'ai',
  expectedCourt: 'right' | 'left',
  includeCorkRadius = true
): boolean {
  const tol = includeCorkRadius ? COURT.SHUTTLE_CORK_RADIUS : 0;
  const absZ = Math.abs(z);
  const zSignValid = targetSide === 'ai' ? z < 0 : z > 0;
  if (!zSignValid) return false;
  if (absZ < COURT.SHORT_SERVICE_LINE - tol || absZ > COURT.DOUBLES_LONG_SERVICE_LINE + tol) {
    return false;
  }
  if (Math.abs(x) > COURT.DOUBLES_HALF_WIDTH + tol) return false;

  if (targetSide === 'ai') {
    return expectedCourt === 'right' ? x <= tol : x >= -tol;
  }
  return expectedCourt === 'right' ? x >= -tol : x <= tol;
}

export function isInsideServiceBox(
  x: number,
  z: number,
  targetSide: 'player' | 'ai',
  expectedCourt: 'right' | 'left',
  includeCorkRadius = true
): boolean {
  const tol = includeCorkRadius ? COURT.SHUTTLE_CORK_RADIUS : 0;
  // Target side z check
  const absZ = Math.abs(z);
  const zSignValid = targetSide === 'ai' ? z < 0 : z > 0;
  if (!zSignValid) return false;
  if (absZ < COURT.SHORT_SERVICE_LINE - tol || absZ > COURT.HALF_LENGTH + tol) return false;

  // Singles service width: between center line (0) and singles sideline (2.59)
  // From the receiver's perspective facing the net:
  // On AI side (z < 0, facing +Z): AI's right service court is x < 0, AI's left service court is x > 0.
  // On Player side (z > 0, facing -Z): Player's right service court is x > 0, Player's left service court is x < 0.
  if (Math.abs(x) > COURT.SINGLES_HALF_WIDTH + tol) return false;

  if (targetSide === 'ai') {
    return expectedCourt === 'right' ? x <= tol : x >= -tol;
  } else {
    return expectedCourt === 'right' ? x >= -tol : x <= tol;
  }
}

export type ShotType =
  | 'CLEAR'
  | 'FLICK_CLEAR'
  | 'SMASH'
  | 'STICK_SMASH'
  | 'JUMP_SMASH'
  | 'NET_KILL'
  | 'DROP'
  | 'SLICE_DROP'
  | 'NET_SHOT'
  | 'NET_SPIN'
  | 'LIFT'
  | 'DRIVE'
  | 'NET_PUSH'
  | 'BLOCK_NET'
  | 'SERVE_LOW'
  | 'SERVE_HIGH'
  | 'SAVE';

export const SHOT_LABELS_ZH: Record<ShotType, string> = {
  CLEAR: '高遠球',
  FLICK_CLEAR: '偷後場',
  SMASH: '重殺',
  STICK_SMASH: '點殺',
  JUMP_SMASH: '跳殺',
  NET_KILL: '網前撲球',
  DROP: '吊球',
  SLICE_DROP: '劈吊',
  NET_SHOT: '放網',
  NET_SPIN: '搓球',
  LIFT: '挑球',
  DRIVE: '平抽球',
  NET_PUSH: '推球',
  BLOCK_NET: '擋網',
  SERVE_LOW: '發短球',
  SERVE_HIGH: '發高遠球',
  SAVE: '被動救球',
};
