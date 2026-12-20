export type AchievementCategory = 'stroke' | 'rally' | 'match' | 'career' | 'modes';

export interface AchievementDef {
  id: string;
  titleZh: string;
  descZh: string;
  category: AchievementCategory;
  target: number;
  iconKey: string;
}

export interface AchievementEntry {
  progress: number;
  unlockedAtIso?: string;
}

export type AchievementProgressMap = Record<string, AchievementEntry>;

export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory | 'all', string> = {
  all: '全部',
  stroke: '擊球',
  rally: '回合',
  match: '比賽',
  career: '生涯',
  modes: '模式',
};

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  // Match & Win milestones (4)
  { id: 'first_match', titleZh: '初試啼聲', descZh: '完成第 1 場正式比賽', category: 'match', target: 1, iconKey: 'shuttle' },
  { id: 'first_win', titleZh: '首場勝利', descZh: '贏得第 1 場正式比賽', category: 'match', target: 1, iconKey: 'medal' },
  { id: 'wins_10', titleZh: '球場常勝軍', descZh: '累計獲得 10 場勝利', category: 'match', target: 10, iconKey: 'trophy' },
  { id: 'wins_25', titleZh: '羽球老將', descZh: '累計獲得 25 場勝利', category: 'match', target: 25, iconKey: 'crown' },

  // Stroke mastery (6)
  { id: 'first_jump_smash', titleZh: '騰空重砲', descZh: '完成第 1 次跳殺擊球', category: 'stroke', target: 1, iconKey: 'wing' },
  { id: 'smash_5_in_match', titleZh: '重殺連發', descZh: '單場打出 5 次殺球致勝', category: 'stroke', target: 5, iconKey: 'lightning' },
  { id: 'speed_300', titleZh: '突破三百', descZh: '殺球時速達到 300 km/h', category: 'stroke', target: 300, iconKey: 'speed' },
  { id: 'speed_340', titleZh: '音爆扣殺', descZh: '殺球時速達到 340 km/h', category: 'stroke', target: 340, iconKey: 'flame' },
  { id: 'net_artist', titleZh: '網前藝術家', descZh: '累計 20 次網前致勝球', category: 'stroke', target: 20, iconKey: 'net' },
  { id: 'drop_master', titleZh: '四方吊球', descZh: '累計 25 次吊球／放網得分', category: 'stroke', target: 25, iconKey: 'target' },

  // Rally & Defense (5)
  { id: 'rally_10', titleZh: '耐力考驗', descZh: '打出 10 拍以上的來回回合', category: 'rally', target: 10, iconKey: 'pulse' },
  { id: 'rally_20', titleZh: '馬拉松對決', descZh: '打出 20 拍以上的來回回合', category: 'rally', target: 20, iconKey: 'hourglass' },
  { id: 'rally_30', titleZh: '極限拉鋸', descZh: '打出 30 拍以上的來回回合', category: 'rally', target: 30, iconKey: 'infinity' },
  { id: 'diving_first', titleZh: '魚躍救險', descZh: '完成第 1 次魚躍救球', category: 'rally', target: 1, iconKey: 'shield' },
  { id: 'diving_10', titleZh: '鋼鐵防守', descZh: '累計完成 10 次魚躍救球', category: 'rally', target: 10, iconKey: 'fortress' },

  // Clutch & Skill (7)
  { id: 'clean_set', titleZh: '零失誤完勝', descZh: '單局 0 失誤贏下一局', category: 'match', target: 1, iconKey: 'sparkle' },
  { id: 'comeback_win', titleZh: '絕地逆轉', descZh: '落後 5 分以上並反超贏下比賽', category: 'match', target: 1, iconKey: 'arrowUp' },
  { id: 'deuce_nerves', titleZh: '強心臟', descZh: '在延長加分（Deuce）贏下一局', category: 'match', target: 1, iconKey: 'heart' },
  { id: 'hawkeye_success', titleZh: '鷹眼之王', descZh: '成功挑戰鷹眼並改判得分', category: 'match', target: 1, iconKey: 'eye' },
  { id: 'beat_club', titleZh: '進階突破', descZh: '擊敗球館進階難度對手', category: 'match', target: 1, iconKey: 'star' },
  { id: 'beat_pro', titleZh: '職業水準', descZh: '擊敗職業聯賽難度對手', category: 'match', target: 1, iconKey: 'diamond' },
  { id: 'all_rivals', titleZh: '六大門派', descZh: '擊敗全部 6 位原創球風對手', category: 'career', target: 6, iconKey: 'compass' },

  // Career & Tournaments (3)
  { id: 'career_created', titleZh: '開啟生涯', descZh: '建立專屬生涯選手檔案', category: 'career', target: 1, iconKey: 'badge' },
  { id: 'tourney_champ', titleZh: '錦標賽冠軍', descZh: '奪得第 1 座錦標賽冠軍', category: 'career', target: 1, iconKey: 'cup' },
  { id: 'tourney_3', titleZh: '三冠王', descZh: '累計奪得 3 座錦標賽冠軍', category: 'career', target: 3, iconKey: 'tripleCrown' },

  // Modes & Collection (5)
  { id: 'doubles_win', titleZh: '黃金拍檔', descZh: '贏得第 1 場雙打 2v2 比賽', category: 'modes', target: 1, iconKey: 'duo' },
  { id: 'online_win', titleZh: '聯機首勝', descZh: '贏得第 1 場聯機對戰', category: 'modes', target: 1, iconKey: 'globe' },
  { id: 'feeder_150', titleZh: '發球機達人', descZh: '發球機訓練單次達 150 分', category: 'modes', target: 150, iconKey: 'machine' },
  { id: 'footwork_fast', titleZh: '凌波微步', descZh: '8 點步法計時於 18 秒內完成', category: 'modes', target: 1, iconKey: 'stopwatch' },
  { id: 'cosmetic_collector', titleZh: '裝備收藏家', descZh: '擁有 10 件以上原創外觀裝備', category: 'career', target: 10, iconKey: 'shirt' },
];

export type AchievementEvent =
  | { type: 'jump_smash' }
  | { type: 'smash_speed'; speedKmh: number }
  | { type: 'smash_winner_match'; count: number }
  | { type: 'net_winner' }
  | { type: 'drop_winner' }
  | { type: 'rally_hits'; hits: number }
  | { type: 'diving_save' }
  | { type: 'hawkeye_success' }
  | { type: 'set_won'; unforcedErrors: number; wasDeuce: boolean }
  | {
      type: 'match_finished';
      won: boolean;
      difficulty: 'amateur' | 'club' | 'pro';
      discipline: 'singles' | 'doubles';
      online: boolean;
      maxDeficit: number;
      uniqueRivalsBeaten: number;
      totalWins: number;
    }
  | { type: 'career_created' }
  | { type: 'tournament_titles'; totalTitles: number }
  | { type: 'feeder_score'; score: number }
  | { type: 'footwork_time'; seconds: number }
  | { type: 'cosmetics_owned'; count: number };

const ACH_BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

export function sanitizeAchievementMap(raw: unknown): AchievementProgressMap {
  const out: AchievementProgressMap = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const def = ACH_BY_ID.get(k);
    if (!def || !v || typeof v !== 'object') continue;
    const entry = v as { progress?: unknown; unlockedAtIso?: unknown };
    const prog = typeof entry.progress === 'number' && Number.isFinite(entry.progress)
      ? Math.max(0, Math.min(def.target, Math.floor(entry.progress)))
      : 0;
    const unlockedAtIso = typeof entry.unlockedAtIso === 'string' && entry.unlockedAtIso.length > 0
      ? entry.unlockedAtIso
      : undefined;
    out[k] = unlockedAtIso ? { progress: def.target, unlockedAtIso } : { progress: prog };
  }
  return out;
}

function setAtLeast(
  map: AchievementProgressMap,
  id: string,
  value: number,
  nowIso: string,
  unlocked: AchievementDef[]
): void {
  const def = ACH_BY_ID.get(id);
  if (!def) return;
  const prev = map[id] ?? { progress: 0 };
  if (prev.unlockedAtIso) return;
  const nextVal = Math.min(def.target, Math.max(prev.progress, Math.floor(value)));
  if (nextVal >= def.target) {
    map[id] = { progress: def.target, unlockedAtIso: nowIso };
    unlocked.push(def);
  } else {
    map[id] = { progress: nextVal };
  }
}

function incrementBy(
  map: AchievementProgressMap,
  id: string,
  delta: number,
  nowIso: string,
  unlocked: AchievementDef[]
): void {
  const prev = map[id]?.progress ?? 0;
  setAtLeast(map, id, prev + delta, nowIso, unlocked);
}

/**
 * Pure, idempotent achievement evaluator. Never emits duplicate unlocks.
 */
export function applyAchievementEvent(
  prevMap: AchievementProgressMap | undefined,
  event: AchievementEvent,
  nowIso: string = new Date().toISOString()
): { map: AchievementProgressMap; newlyUnlocked: AchievementDef[] } {
  const map: AchievementProgressMap = { ...(prevMap ?? {}) };
  const newlyUnlocked: AchievementDef[] = [];

  switch (event.type) {
    case 'jump_smash':
      setAtLeast(map, 'first_jump_smash', 1, nowIso, newlyUnlocked);
      break;
    case 'smash_speed':
      setAtLeast(map, 'speed_300', event.speedKmh, nowIso, newlyUnlocked);
      setAtLeast(map, 'speed_340', event.speedKmh, nowIso, newlyUnlocked);
      break;
    case 'smash_winner_match':
      setAtLeast(map, 'smash_5_in_match', event.count, nowIso, newlyUnlocked);
      break;
    case 'net_winner':
      incrementBy(map, 'net_artist', 1, nowIso, newlyUnlocked);
      break;
    case 'drop_winner':
      incrementBy(map, 'drop_master', 1, nowIso, newlyUnlocked);
      break;
    case 'rally_hits':
      setAtLeast(map, 'rally_10', event.hits, nowIso, newlyUnlocked);
      setAtLeast(map, 'rally_20', event.hits, nowIso, newlyUnlocked);
      setAtLeast(map, 'rally_30', event.hits, nowIso, newlyUnlocked);
      break;
    case 'diving_save':
      setAtLeast(map, 'diving_first', 1, nowIso, newlyUnlocked);
      incrementBy(map, 'diving_10', 1, nowIso, newlyUnlocked);
      break;
    case 'hawkeye_success':
      setAtLeast(map, 'hawkeye_success', 1, nowIso, newlyUnlocked);
      break;
    case 'set_won':
      if (event.unforcedErrors === 0) setAtLeast(map, 'clean_set', 1, nowIso, newlyUnlocked);
      if (event.wasDeuce) setAtLeast(map, 'deuce_nerves', 1, nowIso, newlyUnlocked);
      break;
    case 'match_finished':
      setAtLeast(map, 'first_match', 1, nowIso, newlyUnlocked);
      if (event.won) {
        setAtLeast(map, 'first_win', 1, nowIso, newlyUnlocked);
        setAtLeast(map, 'wins_10', event.totalWins, nowIso, newlyUnlocked);
        setAtLeast(map, 'wins_25', event.totalWins, nowIso, newlyUnlocked);
        if (event.difficulty === 'club') setAtLeast(map, 'beat_club', 1, nowIso, newlyUnlocked);
        if (event.difficulty === 'pro') {
          setAtLeast(map, 'beat_club', 1, nowIso, newlyUnlocked);
          setAtLeast(map, 'beat_pro', 1, nowIso, newlyUnlocked);
        }
        if (event.discipline === 'doubles') setAtLeast(map, 'doubles_win', 1, nowIso, newlyUnlocked);
        if (event.online) setAtLeast(map, 'online_win', 1, nowIso, newlyUnlocked);
        if (event.maxDeficit >= 5) setAtLeast(map, 'comeback_win', 1, nowIso, newlyUnlocked);
        setAtLeast(map, 'all_rivals', event.uniqueRivalsBeaten, nowIso, newlyUnlocked);
      }
      break;
    case 'career_created':
      setAtLeast(map, 'career_created', 1, nowIso, newlyUnlocked);
      break;
    case 'tournament_titles':
      setAtLeast(map, 'tourney_champ', event.totalTitles, nowIso, newlyUnlocked);
      setAtLeast(map, 'tourney_3', event.totalTitles, nowIso, newlyUnlocked);
      break;
    case 'feeder_score':
      setAtLeast(map, 'feeder_150', event.score, nowIso, newlyUnlocked);
      break;
    case 'footwork_time':
      if (event.seconds > 0 && event.seconds <= 18) {
        setAtLeast(map, 'footwork_fast', 1, nowIso, newlyUnlocked);
      }
      break;
    case 'cosmetics_owned':
      setAtLeast(map, 'cosmetic_collector', event.count, nowIso, newlyUnlocked);
      break;
  }

  return { map, newlyUnlocked };
}

export function countUnlockedAchievements(map: AchievementProgressMap | undefined): number {
  if (!map) return 0;
  let count = 0;
  for (const a of ACHIEVEMENTS) {
    if (map[a.id]?.unlockedAtIso) count++;
  }
  return count;
}

/** Safely backfills safe historical stats when migrating older v3/v4 saves. */
export function backfillLegacyAchievements(
  existing: AchievementProgressMap | undefined,
  legacy: {
    wins: number;
    losses: number;
    rivalWins?: Record<string, number>;
    careerCreated?: boolean;
    titlesWon?: Record<string, number>;
    ownedCosmeticsCount?: number;
    feederBestScore?: number;
    footworkBestTimeSec?: number | null;
  },
  nowIso: string = new Date().toISOString()
): AchievementProgressMap {
  const map = sanitizeAchievementMap(existing);
  const noop: AchievementDef[] = [];
  if (legacy.wins + legacy.losses > 0) setAtLeast(map, 'first_match', 1, nowIso, noop);
  if (legacy.wins > 0) {
    setAtLeast(map, 'first_win', 1, nowIso, noop);
    setAtLeast(map, 'wins_10', legacy.wins, nowIso, noop);
    setAtLeast(map, 'wins_25', legacy.wins, nowIso, noop);
  }
  const uniqueRivals = Object.values(legacy.rivalWins ?? {}).filter((n) => n > 0).length;
  if (uniqueRivals > 0) setAtLeast(map, 'all_rivals', uniqueRivals, nowIso, noop);
  if (legacy.careerCreated) setAtLeast(map, 'career_created', 1, nowIso, noop);
  const totalTitles = Object.values(legacy.titlesWon ?? {}).reduce((a, b) => a + (b || 0), 0);
  if (totalTitles > 0) {
    setAtLeast(map, 'tourney_champ', totalTitles, nowIso, noop);
    setAtLeast(map, 'tourney_3', totalTitles, nowIso, noop);
  }
  if ((legacy.ownedCosmeticsCount ?? 0) > 0) {
    setAtLeast(map, 'cosmetic_collector', legacy.ownedCosmeticsCount ?? 0, nowIso, noop);
  }
  if ((legacy.feederBestScore ?? 0) > 0) {
    setAtLeast(map, 'feeder_150', legacy.feederBestScore ?? 0, nowIso, noop);
  }
  if (legacy.footworkBestTimeSec && legacy.footworkBestTimeSec <= 18) {
    setAtLeast(map, 'footwork_fast', 1, nowIso, noop);
  }
  return map;
}

/** Original crisp inline vector SVG icons — zero external images or copyrighted emblems. */
export function getAchievementIconSvg(iconKey: string): string {
  const inner: Record<string, string> = {
    shuttle: '<circle cx="12" cy="17" r="3" fill="currentColor"/><path d="M9.5 14.5L6 6c4-2 8-2 12 0l-3.5 8.5M12 14V5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>',
    medal: '<circle cx="12" cy="14" r="5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M9 4l2 5m4-5l-2 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    trophy: '<path d="M7 5h10v4a5 5 0 01-10 0V5zM7 7H4v2a3 3 0 003 3m10-5h3v2a3 3 0 01-3 3M12 14v4m-4 2h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
    crown: '<path d="M4 17L6 8l6 4 6-4 2 9H4z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/>',
    wing: '<path d="M4 15c5 0 11-3 15-9-2 7-5 12-13 13l-2-4z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/>',
    lightning: '<path d="M13 3L5 13h6l-1 8 9-11h-6l0-7z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/>',
    speed: '<path d="M4 16a8 8 0 1116 0M12 16l4-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>',
    flame: '<path d="M12 3c2 4 6 6 6 11a6 6 0 11-12 0c0-3 2-5 3-6 0 2 1 3 2 3-1-3 0-6 1-8z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/>',
    net: '<path d="M4 8h16M4 12h16M4 16h16M8 8v8m4-8v8m4-8v8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    target: '<circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.7" fill="none"/><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="1.7" fill="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
    pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
    hourglass: '<path d="M7 4h10M7 20h10M8 4c0 4 4 6 4 8s-4 4-4 8m8-16c0 4-4 6-4 8s4 4 4 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>',
    infinity: '<path d="M8 15a3 3 0 110-6c2 0 4 6 8 6a3 3 0 100-6c-2 0-4 6-8 6z" stroke="currentColor" stroke-width="1.8" fill="none"/>',
    shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/>',
    fortress: '<path d="M5 20V8l3-3 4 3 4-3 3 3v12H5zm5-6h4v6h-4v-6z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="none"/>',
    sparkle: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/>',
    arrowUp: '<path d="M12 19V5m0 0l-6 6m6-6l6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.5-7 10-7 10z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/>',
    eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" stroke="currentColor" stroke-width="1.8" fill="none"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/>',
    star: '<path d="M12 3l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6L3.3 9.4l6-.9L12 3z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="none"/>',
    diamond: '<path d="M6 4h12l3 5-9 11L3 9l3-5z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/>',
    compass: '<circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M15 9l-2 6-4 0 2-6 4 0z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" fill="none"/>',
    badge: '<rect x="6" y="4" width="12" height="16" rx="2" stroke="currentColor" stroke-width="1.8" fill="none"/><circle cx="12" cy="10" r="2.5" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M8.5 16h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    cup: '<path d="M7 4h10v6a5 5 0 01-10 0V4zM12 15v4m-3 1h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>',
    tripleCrown: '<path d="M3 16l2-8 4 3 3-6 3 6 4-3 2 8H3zm2 3h14" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" fill="none"/>',
    duo: '<circle cx="9" cy="9" r="3" stroke="currentColor" stroke-width="1.7" fill="none"/><circle cx="16" cy="9" r="2.5" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M4 19a5 5 0 0110 0m1 0a4 4 0 015-3.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none"/>',
    globe: '<circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M4 12h16M12 4c2.8 3 2.8 13 0 16M12 4c-2.8 3-2.8 13 0 16" stroke="currentColor" stroke-width="1.5" fill="none"/>',
    machine: '<rect x="5" y="10" width="14" height="9" rx="2" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M9 10V6l6-2v6M9 15h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    stopwatch: '<circle cx="12" cy="13" r="7" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M9 3h6m-3 0v3m0 7l3-2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    shirt: '<path d="M8 4l4 2 4-2 4 3-2 4-2-1v10H8V10l-2 1-2-4 4-3z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="none"/>',
  };
  const body = inner[iconKey] ?? inner.shuttle;
  return `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${body}</svg>`;
}
