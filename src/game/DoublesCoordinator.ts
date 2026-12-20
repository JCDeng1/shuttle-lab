import { ShotType } from '../constants/court';

export type DoublesFormation = 'attack_front_back' | 'defense_side_by_side';
export type DoublesOwner = 'primary' | 'partner';

export interface DoublesOwnerResult {
  owner: DoublesOwner;
  midlineContested: boolean;
}

const ATTACK_SHOTS: ReadonlySet<ShotType> = new Set([
  'SMASH',
  'STICK_SMASH',
  'JUMP_SMASH',
  'DROP',
  'SLICE_DROP',
  'NET_SHOT',
  'NET_SPIN',
  'NET_KILL',
  'DRIVE',
  'NET_PUSH',
]);

const LIFT_DEFENSE_SHOTS: ReadonlySet<ShotType> = new Set([
  'LIFT',
  'CLEAR',
  'FLICK_CLEAR',
  'SAVE',
  'BLOCK_NET',
]);

/**
 * Determines team formation based on rally attack/defense phase:
 * - Attacking -> front/back (`attack_front_back`)
 * - Defending -> side-by-side (`defense_side_by_side`)
 */
export function determineFormation(
  team: 'player' | 'ai',
  lastHitterTeam: 'player' | 'ai',
  lastShotType: ShotType
): DoublesFormation {
  if (lastHitterTeam === team) {
    if (LIFT_DEFENSE_SHOTS.has(lastShotType)) return 'defense_side_by_side';
    return 'attack_front_back';
  }
  // Opponent hit the last shot
  if (ATTACK_SHOTS.has(lastShotType)) return 'defense_side_by_side';
  return 'attack_front_back';
}

/**
 * Computes a clean, non-overlapping home base position for the idle teammate
 * based on active formation and the acting player's current position.
 */
export function computePartnerHomeTarget(
  team: 'player' | 'ai',
  formation: DoublesFormation,
  teammatePos: { x: number; z: number }
): { x: number; z: number } {
  const zSign = team === 'player' ? 1 : -1;
  const teammateAbsZ = Math.abs(teammatePos.z);

  if (formation === 'attack_front_back') {
    // If teammate is near front/mid court, partner covers rear; otherwise partner covers net!
    const targetAbsZ = teammateAbsZ < 3.1 ? 4.65 : 1.85;
    const targetX = -Math.sign(teammatePos.x || 1) * 0.45;
    return { x: targetX, z: zSign * targetAbsZ };
  }

  // Defense side-by-side: mirror left/right half at mid-rear defense line
  const targetX = teammatePos.x >= 0 ? -1.48 : 1.48;
  return { x: targetX, z: zSign * 3.8 };
}

/**
 * Assigns exactly ONE owner ('primary' or 'partner') for an incoming shuttle using
 * responsibility-zone bias, distance to intercept, forehand midline preference,
 * and explicit `yieldToPartner` override so two teammates never swing at the same ball.
 */
export function assignDoublesShotOwner(params: {
  team: 'player' | 'ai';
  interceptX: number;
  interceptZ: number;
  primaryPos: { x: number; z: number };
  partnerPos: { x: number; z: number };
  formation: DoublesFormation;
  yieldToPartner?: boolean;
}): DoublesOwnerResult {
  const { team, interceptX, interceptZ, primaryPos, partnerPos, formation, yieldToPartner } = params;
  const midlineContested = Math.abs(interceptX) < 0.72;

  if (yieldToPartner) {
    return { owner: 'partner', midlineContested };
  }

  const distPrimary = Math.hypot(primaryPos.x - interceptX, primaryPos.z - interceptZ);
  const distPartner = Math.hypot(partnerPos.x - interceptX, partnerPos.z - interceptZ);
  let scorePrimary = distPrimary;
  let scorePartner = distPartner;

  if (formation === 'attack_front_back') {
    const absZ = Math.abs(interceptZ);
    const primaryFront = Math.abs(primaryPos.z) < Math.abs(partnerPos.z);
    if (absZ < 2.95) {
      if (primaryFront) scorePrimary -= 0.55;
      else scorePartner -= 0.55;
    } else {
      if (!primaryFront) scorePrimary -= 0.55;
      else scorePartner -= 0.55;
    }
  } else {
    // Side-by-side zone ownership split along center line x = 0
    const primaryRight = primaryPos.x >= partnerPos.x;
    if (interceptX >= 0) {
      if (primaryRight) scorePrimary -= 0.45;
      else scorePartner -= 0.45;
    } else {
      if (!primaryRight) scorePrimary -= 0.45;
      else scorePartner -= 0.45;
    }
  }

  // Slight forehand midline tie-break for right-handed team balance
  if (midlineContested) {
    const pSign = team === 'player' ? 1 : -1;
    if (primaryPos.x * pSign >= 0) scorePrimary -= 0.12;
    else scorePartner -= 0.12;
  }

  return {
    owner: scorePrimary <= scorePartner ? 'primary' : 'partner',
    midlineContested,
  };
}
