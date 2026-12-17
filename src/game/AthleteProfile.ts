import * as THREE from 'three';

export interface AthleteStats {
  /** Overhead smash & clear power (50..100) */
  power: number;
  /** Shot landing precision / tighter dispersion (50..100) */
  control: number;
  /** Court movement speed & acceleration (50..100) */
  footwork: number;
  /** Backhand ceiling & depth stability (50..100) */
  backhand: number;
  /** Stamina reserve & recovery speed (50..100) */
  stamina: number;
}

export interface DerivedPhysicsCaps {
  maxSpeed: number;
  accel: number;
  reachRadius: number;
  backhandPowerCap: number;
  dispersionBase: number;
  staminaDrainScale: number;
}

export const DEFAULT_PLAYER_STATS: AthleteStats = {
  power: 78,
  control: 76,
  footwork: 78,
  backhand: 72,
  stamina: 80,
};

export function computeStaminaSpeedFactor(stamina: number): number {
  return stamina < 38 ? 0.66 + (Math.max(0, stamina) / 38) * 0.34 : 1.0;
}

/**
 * Shared physics cap formula used identically by BOTH Player and AI.
 * Guarantees AI can never outrun or overpower a player with equal stats.
 */
export function computeDerivedCaps(stats: AthleteStats, fatigue = 0): DerivedPhysicsCaps {
  const fatiguePenalty = fatigue > 60 ? 1 - ((fatigue - 60) / 40) * 0.14 : 1.0;

  const fwNorm = THREE.MathUtils.clamp((stats.footwork - 50) / 50, 0, 1);
  const pwNorm = THREE.MathUtils.clamp((stats.power - 50) / 50, 0, 1);
  const ctNorm = THREE.MathUtils.clamp((stats.control - 50) / 50, 0, 1);
  const bhNorm = THREE.MathUtils.clamp((stats.backhand - 50) / 50, 0, 1);
  const stNorm = THREE.MathUtils.clamp((stats.stamina - 50) / 50, 0, 1);

  return {
    maxSpeed: (4.65 + fwNorm * 1.45) * fatiguePenalty, // 4.65..6.10 m/s
    accel: 18 + fwNorm * 10,
    reachRadius: 1.42 + fwNorm * 0.22,
    backhandPowerCap: 0.72 + bhNorm * 0.22, // Backhand physically capped below forehand!
    dispersionBase: 0.32 - ctNorm * 0.20 + (1 - pwNorm * 0.15) * 0.02,
    staminaDrainScale: 1.15 - stNorm * 0.35,
  };
}

export interface RivalProfile {
  id: string;
  name: string;
  styleLabel: string;
  description: string;
  stats: AthleteStats;
  /** Tactical weights */
  smashBias: number;
  dropBias: number;
  netBias: number;
  clearBias: number;
}

export const RIVALS: RivalProfile[] = [
  {
    id: 'chen_yuxiang',
    name: '陳宇翔',
    styleLabel: '拉吊控制型',
    description: '擅長四角拉吊消耗體力，控球極穩、失誤極低',
    stats: { power: 76, control: 90, footwork: 82, backhand: 80, stamina: 90 },
    smashBias: 0.32,
    dropBias: 0.38,
    netBias: 0.42,
    clearBias: 0.55,
  },
  {
    id: 'marcus_holm',
    name: '馬庫斯・霍姆',
    styleLabel: '高點重殺型',
    description: '身高臂長的高點重砲手，擅長中後場強勢下壓與跳殺',
    stats: { power: 94, control: 78, footwork: 76, backhand: 72, stamina: 82 },
    smashBias: 0.76,
    dropBias: 0.26,
    netBias: 0.25,
    clearBias: 0.25,
  },
  {
    id: 'takahashi_rin',
    name: '高橋凜',
    styleLabel: '網前魔術型',
    description: '細膩網前搓放與平抽壓迫，懲罰任何不夠深的高球',
    stats: { power: 74, control: 92, footwork: 84, backhand: 86, stamina: 86 },
    smashBias: 0.36,
    dropBias: 0.46,
    netBias: 0.72,
    clearBias: 0.30,
  },
  {
    id: 'lin_kaiwen',
    name: '林凱文',
    styleLabel: '極速全能宿敵',
    description: '啟動步極快、攻防轉換犀利的全面宿敵',
    stats: { power: 86, control: 86, footwork: 92, backhand: 84, stamina: 84 },
    smashBias: 0.58,
    dropBias: 0.36,
    netBias: 0.52,
    clearBias: 0.34,
  },
];

const LEGACY_RIVAL_MAP: Record<string, string> = {
  lin: 'chen_yuxiang',
  axelsen: 'marcus_holm',
  momota: 'takahashi_rin',
  lcw: 'lin_kaiwen',
};

export function normalizeRivalId(id: string): string {
  const mapped = LEGACY_RIVAL_MAP[id] ?? id;
  return RIVALS.some((r) => r.id === mapped) ? mapped : RIVALS[0].id;
}
