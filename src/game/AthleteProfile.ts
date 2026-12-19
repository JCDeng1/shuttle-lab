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

export type AIPlaystyleId =
  | 'power_attack'
  | 'speed_blitz'
  | 'control_rally'
  | 'counter_defense'
  | 'net_craft'
  | 'all_round';

export interface RivalProfile {
  id: string;
  name: string;
  archetype: AIPlaystyleId;
  styleLabel: string;
  description: string;
  stats: AthleteStats;
  /** Tactical weights */
  smashBias: number;
  dropBias: number;
  netBias: number;
  clearBias: number;
  driveBias: number;
  /** Recovery base distance from net (meters) */
  baseDepth: number;
  /** How urgently AI sprints back to base between shots */
  recoveryUrgency: number;
  /** Multiplier on AI stamina drain (playstyle endurance cost) */
  staminaDrainFactor: number;
}

export const RIVALS: RivalProfile[] = [
  {
    id: 'chen_yuxiang',
    name: '陳宇翔',
    archetype: 'control_rally',
    styleLabel: '控制拉吊',
    description: '擅長四角拉吊消耗對手體力，控球穩健、失誤率低',
    stats: { power: 75, control: 90, footwork: 82, backhand: 82, stamina: 90 },
    smashBias: 0.28,
    dropBias: 0.46,
    netBias: 0.44,
    clearBias: 0.66,
    driveBias: 0.34,
    baseDepth: 3.45,
    recoveryUrgency: 5.2,
    staminaDrainFactor: 0.88,
  },
  {
    id: 'marcus_holm',
    name: '馬庫斯・霍姆',
    archetype: 'power_attack',
    styleLabel: '力量進攻',
    description: '高點重砲手，強勢下壓與跳殺頻率極高，但體力消耗較快',
    stats: { power: 94, control: 78, footwork: 76, backhand: 72, stamina: 80 },
    smashBias: 0.78,
    dropBias: 0.24,
    netBias: 0.22,
    clearBias: 0.24,
    driveBias: 0.28,
    baseDepth: 3.70,
    recoveryUrgency: 4.8,
    staminaDrainFactor: 1.12,
  },
  {
    id: 'takahashi_rin',
    name: '高橋凜',
    archetype: 'net_craft',
    styleLabel: '網前細膩',
    description: '搓球放網與推球變化豐富，積極搶佔網前逼迫挑高',
    stats: { power: 74, control: 92, footwork: 84, backhand: 86, stamina: 84 },
    smashBias: 0.32,
    dropBias: 0.56,
    netBias: 0.78,
    clearBias: 0.26,
    driveBias: 0.44,
    baseDepth: 3.00,
    recoveryUrgency: 5.5,
    staminaDrainFactor: 0.96,
  },
  {
    id: 'lin_kaiwen',
    name: '林凱文',
    archetype: 'all_round',
    styleLabel: '全能均衡',
    description: '攻守轉換流暢、各項能力均衡無明顯短板的全能對手',
    stats: { power: 84, control: 84, footwork: 88, backhand: 82, stamina: 84 },
    smashBias: 0.52,
    dropBias: 0.38,
    netBias: 0.48,
    clearBias: 0.38,
    driveBias: 0.50,
    baseDepth: 3.40,
    recoveryUrgency: 5.4,
    staminaDrainFactor: 1.00,
  },
  {
    id: 'zhou_mingze',
    name: '周明澤',
    archetype: 'speed_blitz',
    styleLabel: '速度突擊',
    description: '站位前壓、平抽搶網與突擊點殺極快，節奏兇猛',
    stats: { power: 82, control: 78, footwork: 92, backhand: 78, stamina: 80 },
    smashBias: 0.62,
    dropBias: 0.28,
    netBias: 0.45,
    clearBias: 0.20,
    driveBias: 0.72,
    baseDepth: 3.10,
    recoveryUrgency: 6.0,
    staminaDrainFactor: 1.15,
  },
  {
    id: 'sato_kenta',
    name: '佐藤健太',
    archetype: 'counter_defense',
    styleLabel: '防守反擊',
    description: '後場防守穩如銅牆、體能充沛，靠擋網挑球反擊對手失誤',
    stats: { power: 72, control: 86, footwork: 84, backhand: 88, stamina: 94 },
    smashBias: 0.22,
    dropBias: 0.34,
    netBias: 0.50,
    clearBias: 0.60,
    driveBias: 0.54,
    baseDepth: 3.85,
    recoveryUrgency: 5.4,
    staminaDrainFactor: 0.82,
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
