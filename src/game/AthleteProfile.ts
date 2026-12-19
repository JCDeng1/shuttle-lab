import * as THREE from 'three';

export const STAT_MIN = 50;
export const STAT_CAP = 95;

export interface AthleteStats {
  /** Overhead smash & clear power (50..95) */
  power: number;
  /** Shot landing precision / tighter dispersion (50..95) */
  control: number;
  /** Court movement speed & acceleration (50..95) */
  footwork: number;
  /** Backhand ceiling & depth stability (50..95) */
  backhand: number;
  /** Stamina reserve & recovery speed (50..95) */
  stamina: number;
  /** Tight net-play & drop precision (50..95, optional for legacy saves) */
  netPlay?: number;
}

export interface DerivedPhysicsCaps {
  maxSpeed: number;
  accel: number;
  reachRadius: number;
  backhandPowerCap: number;
  dispersionBase: number;
  staminaDrainScale: number;
  /** Modest net/drop dispersion multiplier (0.88..1.14, 1.0 at netPlay=74) */
  netPrecisionFactor: number;
  /** Modest power multiplier (0.96..1.05, 1.0 at power=78) */
  powerScale: number;
}

export const DEFAULT_PLAYER_STATS: AthleteStats = {
  power: 78,
  control: 76,
  footwork: 78,
  backhand: 72,
  stamina: 80,
  netPlay: 74,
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

  const fwNorm = THREE.MathUtils.clamp((Math.min(STAT_CAP, stats.footwork) - STAT_MIN) / 50, 0, 1);
  const pwNorm = THREE.MathUtils.clamp((Math.min(STAT_CAP, stats.power) - STAT_MIN) / 50, 0, 1);
  const ctNorm = THREE.MathUtils.clamp((Math.min(STAT_CAP, stats.control) - STAT_MIN) / 50, 0, 1);
  const bhNorm = THREE.MathUtils.clamp((Math.min(STAT_CAP, stats.backhand) - STAT_MIN) / 50, 0, 1);
  const stNorm = THREE.MathUtils.clamp((Math.min(STAT_CAP, stats.stamina) - STAT_MIN) / 50, 0, 1);
  const npVal = THREE.MathUtils.clamp(stats.netPlay ?? DEFAULT_PLAYER_STATS.netPlay!, STAT_MIN, STAT_CAP);
  const npDelta = (npVal - 74) / 24; // -1..+0.875
  const pwRaw = Math.min(STAT_CAP, Math.max(STAT_MIN, stats.power));
  const pwDelta = pwRaw > 84 ? (pwRaw - 84) / 11 : pwRaw < 72 ? (pwRaw - 72) / 22 : 0;

  return {
    maxSpeed: Math.min(6.10, (4.65 + fwNorm * 1.45) * fatiguePenalty), // hard-capped 4.65..6.10 m/s
    accel: 18 + fwNorm * 10,
    reachRadius: 1.42 + fwNorm * 0.22,
    backhandPowerCap: 0.72 + bhNorm * 0.22, // Backhand physically capped below forehand!
    dispersionBase: 0.32 - ctNorm * 0.20 + (1 - pwNorm * 0.15) * 0.02,
    staminaDrainScale: 1.15 - stNorm * 0.35,
    netPrecisionFactor: THREE.MathUtils.clamp(1.0 - npDelta * 0.12, 0.88, 1.14),
    powerScale: THREE.MathUtils.clamp(1.0 + pwDelta * 0.04, 0.96, 1.04),
  };
}

export type AIPlaystyleId =
  | 'power_attack'
  | 'speed_blitz'
  | 'control_rally'
  | 'counter_defense'
  | 'net_craft'
  | 'all_round';

export interface FictionalRegion {
  code: string;
  name: string;
  colors: [string, string, string];
}

export const PLAYER_REGION: FictionalRegion = {
  code: 'SLB',
  name: '翠羽邦',
  colors: ['#10b981', '#facc15', '#0f172a'],
};

export interface RadarStats {
  power: number;
  speed: number;
  control: number;
  stamina: number;
  net: number;
}

export function getRadarStats(stats: AthleteStats, netBias = 0.45): RadarStats {
  const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  return {
    power: clamp100(stats.power),
    speed: clamp100(stats.footwork),
    control: clamp100(stats.control),
    stamina: clamp100(stats.stamina),
    net: clamp100(stats.netPlay ?? (stats.control * 0.55 + stats.backhand * 0.25 + netBias * 22)),
  };
}

export interface RivalProfile {
  id: string;
  name: string;
  archetype: AIPlaystyleId;
  styleLabel: string;
  description: string;
  region: FictionalRegion;
  recentForm: Array<'W' | 'L'>;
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
    region: { code: 'EGD', name: '翡翠港', colors: ['#059669', '#ecfdf5', '#134e4a'] },
    recentForm: ['W', 'W', 'L', 'W', 'W'],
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
    region: { code: 'NRD', name: '北嵐郡', colors: ['#2563eb', '#38bdf8', '#f8fafc'] },
    recentForm: ['W', 'L', 'W', 'W', 'L'],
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
    region: { code: 'SKR', name: '晴櫻灣', colors: ['#ec4899', '#fdf2f8', '#7c3aed'] },
    recentForm: ['W', 'W', 'W', 'L', 'W'],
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
    region: { code: 'GLD', name: '金穗城', colors: ['#f59e0b', '#fef3c7', '#1e293b'] },
    recentForm: ['L', 'W', 'W', 'L', 'W'],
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
    region: { code: 'VLT', name: '迅雷谷', colors: ['#ef4444', '#facc15', '#111827'] },
    recentForm: ['W', 'W', 'L', 'L', 'W'],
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
    region: { code: 'IRN', name: '鐵壁領', colors: ['#475569', '#94a3b8', '#0ea5e9'] },
    recentForm: ['L', 'L', 'W', 'W', 'W'],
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
