import { ShotType } from '../constants/court';

export type TrainingModeType = 'feeder' | 'footwork' | 'smash_challenge' | 'action_lab';
export type FeederPattern = 'clear' | 'smash' | 'net' | 'drive' | 'mixed';
export type FeederSpeed = 'slow' | 'normal' | 'fast';

export interface TrainingRecords {
  feederBestScore: number;
  footworkBestTimeSec: number | null;
  footworkBestScore: number;
  smashBestKmh: number;
}

export interface FootworkTarget {
  index: number;
  x: number;
  z: number;
  labelZh: string;
}

export interface FeederFeedSpec {
  shotType: ShotType;
  origin: [number, number, number];
  targetX: number;
  targetZ: number;
}

export interface TrainingHudState {
  mode: TrainingModeType;
  titleZh: string;
  primaryLabel: string;
  primaryValue: string;
  secondaryLabel: string;
  secondaryValue: string;
  bestLabel: string;
  bestValue: string;
  completed?: boolean;
  isNewBest?: boolean;
}

export const FEEDER_PATTERN_LABELS: Record<FeederPattern, string> = {
  clear: '高遠',
  smash: '殺球',
  net: '網前',
  drive: '平抽',
  mixed: '混合',
};

export const FEEDER_SPEED_LABELS: Record<FeederSpeed, string> = {
  slow: '慢速',
  normal: '中速',
  fast: '快速',
};

export function createDefaultTrainingRecords(): TrainingRecords {
  return {
    feederBestScore: 0,
    footworkBestTimeSec: null,
    footworkBestScore: 0,
    smashBestKmh: 0,
  };
}

export function getFeederIntervalSec(speed: FeederSpeed): number {
  if (speed === 'slow') return 2.1;
  if (speed === 'fast') return 0.95;
  return 1.45;
}

/**
 * Deterministic-friendly shuttle feeder generator targeting the player's half (z > 0.8).
 */
export function computeFeederFeed(
  pattern: FeederPattern,
  _speed: FeederSpeed,
  seqIdx: number
): FeederFeedSpec {
  const effective: Exclude<FeederPattern, 'mixed'> =
    pattern === 'mixed'
      ? (['clear', 'smash', 'net', 'drive'] as const)[seqIdx % 4]
      : pattern;
  const side = seqIdx % 2 === 0 ? -1 : 1;

  switch (effective) {
    case 'clear':
      return {
        shotType: 'CLEAR',
        origin: [side * 0.7, 2.05, -4.4],
        targetX: side * 1.45,
        targetZ: 4.95,
      };
    case 'smash':
      return {
        shotType: 'SMASH',
        origin: [side * 0.55, 2.45, -3.5],
        targetX: side * 1.15,
        targetZ: 3.45,
      };
    case 'net':
      return {
        shotType: 'NET_SHOT',
        origin: [side * 0.65, 1.32, -1.55],
        targetX: side * 1.25,
        targetZ: 1.22,
      };
    case 'drive':
      return {
        shotType: 'DRIVE',
        origin: [side * 0.8, 1.65, -3.4],
        targetX: side * 1.55,
        targetZ: 3.25,
      };
  }
}

const FOOTWORK_ZONES: ReadonlyArray<{ x: number; z: number; labelZh: string }> = [
  { x: 1.75, z: 1.45, labelZh: '前正手' },
  { x: -1.75, z: 1.45, labelZh: '前反手' },
  { x: 2.05, z: 3.25, labelZh: '中正手' },
  { x: -2.05, z: 3.25, labelZh: '中反手' },
  { x: 1.75, z: 5.25, labelZh: '後正手' },
  { x: -1.75, z: 5.25, labelZh: '後反手' },
];

/**
 * Generates an 8-point footwork sequence across 6 player-half zones with zero adjacent repeats.
 */
export function generateFootworkSequence(count = 8, seed = Date.now()): FootworkTarget[] {
  const out: FootworkTarget[] = [];
  let rng = seed >>> 0;
  let lastZoneIdx = -1;
  for (let i = 0; i < count; i++) {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    let zoneIdx = rng % FOOTWORK_ZONES.length;
    if (zoneIdx === lastZoneIdx) {
      zoneIdx = (zoneIdx + 1 + ((rng >>> 8) % (FOOTWORK_ZONES.length - 1))) % FOOTWORK_ZONES.length;
    }
    lastZoneIdx = zoneIdx;
    const z = FOOTWORK_ZONES[zoneIdx];
    out.push({
      index: i + 1,
      x: z.x,
      z: z.z,
      labelZh: z.labelZh,
    });
  }
  return out;
}

export function updateTrainingRecords(
  prev: TrainingRecords,
  update: {
    feederScore?: number;
    footworkTimeSec?: number;
    footworkScore?: number;
    smashKmh?: number;
  }
): { records: TrainingRecords; isNewBest: boolean } {
  const next: TrainingRecords = {
    feederBestScore: prev.feederBestScore ?? 0,
    footworkBestTimeSec: prev.footworkBestTimeSec ?? null,
    footworkBestScore: prev.footworkBestScore ?? 0,
    smashBestKmh: prev.smashBestKmh ?? 0,
  };
  let isNewBest = false;

  if (typeof update.feederScore === 'number' && update.feederScore > next.feederBestScore) {
    next.feederBestScore = Math.round(update.feederScore);
    isNewBest = true;
  }
  if (typeof update.footworkTimeSec === 'number' && update.footworkTimeSec > 0) {
    const t = Number(update.footworkTimeSec.toFixed(2));
    if (next.footworkBestTimeSec === null || t < next.footworkBestTimeSec) {
      next.footworkBestTimeSec = t;
      isNewBest = true;
    }
  }
  if (typeof update.footworkScore === 'number' && update.footworkScore > next.footworkBestScore) {
    next.footworkBestScore = Math.round(update.footworkScore);
    isNewBest = true;
  }
  if (typeof update.smashKmh === 'number' && update.smashKmh > next.smashBestKmh) {
    next.smashBestKmh = Math.round(update.smashKmh);
    isNewBest = true;
  }

  return { records: next, isNewBest };
}
