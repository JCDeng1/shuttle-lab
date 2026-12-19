import { ArenaThemeId } from '../scene/ArenaScene';
import { AthleteStats, STAT_CAP } from './AthleteProfile';

export type DominantHand = 'right' | 'left';
export type CareerTierId = 'community' | 'regional' | 'national' | 'tour_finals';

export interface PlayerAppearance {
  jerseyHex: string;
  racketHex: string;
  shoeHex: string;
  headbandHex: string;
}

export const DEFAULT_APPEARANCE: PlayerAppearance = {
  jerseyHex: '#f8fafc',
  racketHex: '#0f172a',
  shoeHex: '#2563eb',
  headbandHex: '#2563eb',
};

export interface CareerTierSpec {
  id: CareerTierId;
  nameZh: string;
  subtitle: string;
  drawSize: 8 | 16;
  pointsPerSet: 11 | 15 | 21;
  bestOf: 1 | 3;
  arenaTheme: ArenaThemeId;
  championPoints: number;
  runnerUpPoints: number;
  semiPoints: number;
  quarterPoints: number;
  round16Points: number;
}

export const CAREER_TIERS: CareerTierSpec[] = [
  {
    id: 'community',
    nameZh: '社區聯賽',
    subtitle: '8 人單淘汰 · 11 分一局',
    drawSize: 8,
    pointsPerSet: 11,
    bestOf: 1,
    arenaTheme: 'shuttle_lab_arena',
    championPoints: 120,
    runnerUpPoints: 75,
    semiPoints: 45,
    quarterPoints: 20,
    round16Points: 10,
  },
  {
    id: 'regional',
    nameZh: '區域賽',
    subtitle: '8 人單淘汰 · 15 分一局',
    drawSize: 8,
    pointsPerSet: 15,
    bestOf: 1,
    arenaTheme: 'azure_sky_dome',
    championPoints: 320,
    runnerUpPoints: 200,
    semiPoints: 120,
    quarterPoints: 55,
    round16Points: 25,
  },
  {
    id: 'national',
    nameZh: '全國賽',
    subtitle: '16 人單淘汰 · 15 分三戰兩勝',
    drawSize: 16,
    pointsPerSet: 15,
    bestOf: 3,
    arenaTheme: 'amber_classic_hall',
    championPoints: 680,
    runnerUpPoints: 420,
    semiPoints: 260,
    quarterPoints: 140,
    round16Points: 60,
  },
  {
    id: 'tour_finals',
    nameZh: '巡迴總決賽',
    subtitle: '8 人菁英淘汰 · 21 分三戰兩勝',
    drawSize: 8,
    pointsPerSet: 21,
    bestOf: 3,
    arenaTheme: 'shuttle_lab_arena',
    championPoints: 1200,
    runnerUpPoints: 760,
    semiPoints: 480,
    quarterPoints: 260,
    round16Points: 120,
  },
];

export interface CareerProgress {
  created: boolean;
  dominantHand: DominantHand;
  unlockedTierIndex: number; // 0..3
  titlesWon: Partial<Record<CareerTierId, number>>;
  rankingPoints: number;
  level: number;
  skillPoints: number;
  careerGuideSeen?: boolean;
}

export function createDefaultCareerProgress(): CareerProgress {
  return {
    created: false,
    dominantHand: 'right',
    unlockedTierIndex: 0,
    titlesWon: {},
    rankingPoints: 0,
    level: 1,
    skillPoints: 0,
    careerGuideSeen: false,
  };
}

export function getCareerTier(id: CareerTierId): CareerTierSpec {
  return CAREER_TIERS.find((t) => t.id === id) ?? CAREER_TIERS[0];
}

export const MAX_PLAYER_LEVEL = 30;

export function xpRequiredForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return 80 + (lv - 1) * 45;
}

export function applyExperienceGain(
  career: CareerProgress,
  totalXpAfter: number
): { newLevel: number; levelsGained: number; skillPointsGained: number } {
  let targetLevel = 1;
  let cumulative = 0;
  while (targetLevel < MAX_PLAYER_LEVEL) {
    const req = xpRequiredForLevel(targetLevel);
    if (totalXpAfter < cumulative + req) break;
    cumulative += req;
    targetLevel++;
  }
  const levelsGained = Math.max(0, targetLevel - (career.level || 1));
  const skillPointsGained = levelsGained * 2;
  if (levelsGained > 0) {
    career.level = targetLevel;
    career.skillPoints = (career.skillPoints ?? 0) + skillPointsGained;
  }
  return { newLevel: career.level, levelsGained, skillPointsGained };
}

export type AllocatableStatKey = 'power' | 'footwork' | 'control' | 'stamina' | 'netPlay';

export function allocateCareerStat(
  stats: AthleteStats,
  career: CareerProgress,
  key: AllocatableStatKey
): boolean {
  if ((career.skillPoints ?? 0) <= 0) return false;
  const current = key === 'netPlay' ? (stats.netPlay ?? 74) : stats[key];
  if (current >= STAT_CAP) return false;
  const next = Math.min(STAT_CAP, current + 1);
  if (key === 'netPlay') stats.netPlay = next;
  else stats[key] = next;
  career.skillPoints -= 1;
  return true;
}
