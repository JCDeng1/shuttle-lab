import { DEFAULT_ONLINE_SERVER_URL, resolveOnlineServerUrl } from '../network/OnlineProtocol';
import { MatchDiscipline } from '../constants/court';
import {
  AthleteStats,
  DEFAULT_PLAYER_STATS,
  STAT_CAP,
  STAT_MIN,
  normalizeRivalId,
} from '../game/AthleteProfile';
import { ControlScheme } from '../game/InputController';
import {
  CareerProgress,
  BODY_TYPES,
  DEFAULT_APPEARANCE,
  HAIR_STYLE_NAMES,
  PlayerAppearance,
  createDefaultCareerProgress,
} from '../game/CareerSystem';
import { DEFAULT_OWNED_COSMETICS } from '../game/CosmeticShop';
import { TournamentState } from '../game/TournamentSystem';
import { TrainingRecords, createDefaultTrainingRecords } from '../game/TrainingSystem';
import {
  AchievementProgressMap,
  backfillLegacyAchievements,
  sanitizeAchievementMap,
} from '../game/AchievementSystem';
import {
  AdaptiveDifficultyState,
  createDefaultAdaptiveDifficulty,
  sanitizeAdaptiveDifficulty,
} from '../game/AdaptiveDifficulty';
import { ArenaLightingMode, ArenaThemeId } from '../scene/ArenaScene';
import { CameraPreset } from '../scene/CameraRig';
import { GraphicsQualitySetting } from '../scene/QualityManager';

export interface SaveSettings {
  cameraPreset: CameraPreset;
  controlScheme: ControlScheme;
  assistFootwork: boolean;
  showLandingAid: boolean;
  touchPreview: boolean;
  joystickMove?: boolean;
  hapticsEnabled?: boolean;
  masterVolume?: number;
  sfxVolume?: number;
  crowdVolume?: number;
  umpireVolume?: number;
  shoutVolume?: number;
  bgmVolume?: number;
  synthBgmEnabled?: boolean;
  menuMusicEnabled?: boolean;
  commentaryEnabled?: boolean;
  commentaryVolume?: number;
  commentarySubtitles?: boolean;
  arenaTheme?: ArenaThemeId;
  lightingMode?: ArenaLightingMode;
  hitEffects?: boolean;
  matchPoints?: 7 | 11 | 15 | 21;
  matchBestOf?: 1 | 3;
  onlineServerUrl?: string;
  graphicsQuality?: GraphicsQualitySetting;
  buttonSize?: 'standard' | 'large';
  leftHandMirror?: boolean;
  matchDiscipline?: MatchDiscipline;
}

export const CURRENT_SAVE_VERSION = 4;

export interface CareerSaveData {
  version: 3 | 4;
  playerName: string;
  stats: AthleteStats;
  trainingPoints: number;
  fatigue: number; // 0..100 (>75 = injury risk warning)
  wins: number;
  losses: number;
  selectedRivalId: string;
  rivalWins: Record<string, number>;
  settings: SaveSettings;
  savedAtIso: string;
  tutorialCompleted?: boolean;
  defaultDifficulty?: 'amateur' | 'club' | 'pro';
  minimapHintSeen?: boolean;
  recentResults?: Array<'W' | 'L'>;
  xp?: number;
  coins?: number;
  career?: CareerProgress;
  appearance?: PlayerAppearance;
  ownedCosmetics?: string[];
  activeTournament?: TournamentState | null;
  trainingRecords?: TrainingRecords;
  achievements?: AchievementProgressMap;
  adaptiveDifficulty?: AdaptiveDifficultyState;
}

export function computeMatchRewards(
  won: boolean,
  difficulty: 'amateur' | 'club' | 'pro',
  targetPoints: number,
  bestOf: 1 | 3,
  playerWinners: number
): { xp: number; coins: number } {
  const diffMult = difficulty === 'pro' ? 1.5 : difficulty === 'club' ? 1.2 : 1.0;
  const formatScale = (targetPoints / 7) * (bestOf === 3 ? 1.6 : 1.0);
  const baseXp = won ? 45 : 22;
  const baseCoins = won ? 30 : 12;
  const winnerBonus = Math.min(25, playerWinners * 2);
  return {
    xp: Math.round((baseXp + winnerBonus) * diffMult * Math.min(2.4, Math.max(1, formatScale * 0.75))),
    coins: Math.round((baseCoins + Math.floor(winnerBonus * 0.8)) * diffMult * Math.min(2.2, Math.max(1, formatScale * 0.7))),
  };
}

interface WrappedSave {
  checksum: number;
  payload: CareerSaveData;
}

const SAVE_KEYS = [
  'shuttlelab_v3_save_0',
  'shuttlelab_v3_save_1',
  'shuttlelab_v3_save_2',
] as const;

export function createDefaultSave(): CareerSaveData {
  return {
    version: CURRENT_SAVE_VERSION,
    playerName: '羽球挑戰者',
    stats: { ...DEFAULT_PLAYER_STATS },
    trainingPoints: 6,
    fatigue: 0,
    wins: 0,
    losses: 0,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: {},
    settings: {
      cameraPreset: 'immersive',
      controlScheme: 'mouse_wasd',
      assistFootwork: true,
      showLandingAid: true,
      touchPreview: false,
      joystickMove: false,
      hapticsEnabled: true,
      masterVolume: 0.85,
      sfxVolume: 0.90,
      crowdVolume: 0.70,
      umpireVolume: 0.85,
      shoutVolume: 0.75,
      bgmVolume: 0.35,
      synthBgmEnabled: false,
      commentaryEnabled: true,
      commentaryVolume: 0.85,
      commentarySubtitles: false,
      arenaTheme: 'shuttle_lab_arena',
      lightingMode: 'evening',
      hitEffects: true,
      matchPoints: 21,
      matchBestOf: 3,
      onlineServerUrl: DEFAULT_ONLINE_SERVER_URL,
      graphicsQuality: 'auto',
      buttonSize: 'standard',
      leftHandMirror: false,
      matchDiscipline: 'singles',
    },
    savedAtIso: new Date().toISOString(),
    tutorialCompleted: false,
    defaultDifficulty: 'amateur',
    minimapHintSeen: false,
    recentResults: [],
    xp: 0,
    coins: 0,
    career: createDefaultCareerProgress(),
    appearance: { ...DEFAULT_APPEARANCE },
    ownedCosmetics: [...DEFAULT_OWNED_COSMETICS],
    activeTournament: null,
    trainingRecords: createDefaultTrainingRecords(),
    achievements: {},
    adaptiveDifficulty: createDefaultAdaptiveDifficulty(),
  };
}

/** FNV-1a UTF-8 safe checksum so special characters/emoji/quotes never corrupt saves */
function computeChecksum(jsonStr: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < jsonStr.length; i++) {
    hash ^= jsonStr.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function sanitizePlayerName(raw: string): string {
  const trimmed = raw.trim().slice(0, 18);
  return trimmed.length > 0 ? trimmed : '羽球挑戰者';
}

export function migrateSaveData(raw: unknown): CareerSaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<CareerSaveData>;
  if (candidate.version !== 3 && candidate.version !== 4) return null;

  const clampStat = (v: unknown, fallback: number) =>
    Math.max(STAT_MIN, Math.min(STAT_CAP, typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback));

  const newest: CareerSaveData = {
    ...(createDefaultSave()),
    ...candidate,
    version: CURRENT_SAVE_VERSION,
  };
  newest.playerName = sanitizePlayerName(typeof newest.playerName === 'string' ? newest.playerName : '');
  newest.selectedRivalId = normalizeRivalId(typeof newest.selectedRivalId === 'string' ? newest.selectedRivalId : 'chen_yuxiang');
  newest.stats = {
    power: clampStat(candidate.stats?.power, DEFAULT_PLAYER_STATS.power),
    control: clampStat(candidate.stats?.control, DEFAULT_PLAYER_STATS.control),
    footwork: clampStat(candidate.stats?.footwork, DEFAULT_PLAYER_STATS.footwork),
    backhand: clampStat(candidate.stats?.backhand, DEFAULT_PLAYER_STATS.backhand),
    stamina: clampStat(candidate.stats?.stamina, DEFAULT_PLAYER_STATS.stamina),
    netPlay: clampStat(candidate.stats?.netPlay, DEFAULT_PLAYER_STATS.netPlay ?? 74),
  };

  const migratedWins: Record<string, number> = {};
  for (const [k, v] of Object.entries(newest.rivalWins ?? {})) {
    const nk = normalizeRivalId(k);
    migratedWins[nk] = (migratedWins[nk] ?? 0) + (typeof v === 'number' ? v : 0);
  }
  newest.rivalWins = migratedWins;
  newest.settings = {
    cameraPreset: newest.settings?.cameraPreset ?? 'immersive',
    controlScheme: newest.settings?.controlScheme ?? 'mouse_wasd',
    assistFootwork: newest.settings?.assistFootwork ?? true,
    showLandingAid: newest.settings?.showLandingAid ?? true,
    touchPreview: newest.settings?.touchPreview ?? false,
    joystickMove: newest.settings?.joystickMove ?? false,
    hapticsEnabled: newest.settings?.hapticsEnabled ?? true,
    masterVolume: typeof newest.settings?.masterVolume === 'number' ? newest.settings.masterVolume : 0.85,
    sfxVolume: typeof newest.settings?.sfxVolume === 'number' ? newest.settings.sfxVolume : 0.90,
    crowdVolume: typeof newest.settings?.crowdVolume === 'number' ? newest.settings.crowdVolume : 0.70,
    umpireVolume: typeof newest.settings?.umpireVolume === 'number' ? newest.settings.umpireVolume : 0.85,
    shoutVolume: typeof newest.settings?.shoutVolume === 'number' ? newest.settings.shoutVolume : 0.75,
    bgmVolume: typeof newest.settings?.bgmVolume === 'number' ? newest.settings.bgmVolume : 0.35,
    synthBgmEnabled: newest.settings?.synthBgmEnabled ?? false,
    commentaryEnabled: newest.settings?.commentaryEnabled ?? true,
    commentaryVolume: typeof newest.settings?.commentaryVolume === 'number' ? newest.settings.commentaryVolume : 0.85,
    commentarySubtitles: newest.settings?.commentarySubtitles ?? false,
    arenaTheme: newest.settings?.arenaTheme ?? 'shuttle_lab_arena',
    lightingMode: newest.settings?.lightingMode === 'day' ? 'day' : 'evening',
    hitEffects: newest.settings?.hitEffects ?? true,
    matchPoints: newest.settings?.matchPoints ?? 21,
    matchBestOf: newest.settings?.matchBestOf ?? 3,
    onlineServerUrl: resolveOnlineServerUrl(newest.settings?.onlineServerUrl),
    graphicsQuality:
      newest.settings?.graphicsQuality === 'low' ||
      newest.settings?.graphicsQuality === 'medium' ||
      newest.settings?.graphicsQuality === 'high'
        ? newest.settings.graphicsQuality
        : 'auto',
    buttonSize: newest.settings?.buttonSize === 'large' ? 'large' : 'standard',
    leftHandMirror: Boolean(newest.settings?.leftHandMirror),
    matchDiscipline: newest.settings?.matchDiscipline === 'doubles' ? 'doubles' : 'singles',
  };
  if (typeof candidate.tutorialCompleted !== 'boolean') {
    newest.tutorialCompleted = (newest.wins + newest.losses) > 0;
  }
  if (!candidate.defaultDifficulty) {
    newest.defaultDifficulty = (newest.wins + newest.losses) > 0 ? 'club' : 'amateur';
  }
  if (typeof newest.minimapHintSeen !== 'boolean') newest.minimapHintSeen = false;
  if (!Array.isArray(newest.recentResults)) newest.recentResults = [];
  if (typeof newest.xp !== 'number' || !Number.isFinite(newest.xp)) newest.xp = 0;
  if (typeof newest.coins !== 'number' || !Number.isFinite(newest.coins)) newest.coins = 0;
  if (!newest.career) {
    newest.career = createDefaultCareerProgress();
  } else {
    const def = createDefaultCareerProgress();
    newest.career = {
      created: Boolean(newest.career.created),
      dominantHand: newest.career.dominantHand === 'left' ? 'left' : 'right',
      unlockedTierIndex: Math.max(0, Math.min(3, newest.career.unlockedTierIndex ?? 0)),
      titlesWon: newest.career.titlesWon ?? {},
      rankingPoints: typeof newest.career.rankingPoints === 'number' ? newest.career.rankingPoints : def.rankingPoints,
      level: typeof newest.career.level === 'number' ? Math.max(1, newest.career.level) : def.level,
      skillPoints: typeof newest.career.skillPoints === 'number' ? Math.max(0, newest.career.skillPoints) : def.skillPoints,
      careerGuideSeen: Boolean(newest.career.careerGuideSeen),
    };
  }
  if (!newest.appearance) {
    newest.appearance = { ...DEFAULT_APPEARANCE };
  } else {
    const a = newest.appearance;
    newest.appearance = {
      jerseyHex: a.jerseyHex || DEFAULT_APPEARANCE.jerseyHex,
      racketHex: a.racketHex || DEFAULT_APPEARANCE.racketHex,
      shoeHex: a.shoeHex || DEFAULT_APPEARANCE.shoeHex,
      headbandHex: a.headbandHex || DEFAULT_APPEARANCE.headbandHex,
      ...(a.bodyType && a.bodyType in BODY_TYPES ? { bodyType: a.bodyType } : {}),
      ...(a.hairStyle && a.hairStyle in HAIR_STYLE_NAMES ? { hairStyle: a.hairStyle } : {}),
      ...(typeof a.hairHex === 'string' && /^#[0-9a-f]{6}$/i.test(a.hairHex) ? { hairHex: a.hairHex } : {}),
      ...(typeof a.skinHex === 'string' && /^#[0-9a-f]{6}$/i.test(a.skinHex) ? { skinHex: a.skinHex } : {}),
    };
  }
  if (!Array.isArray(newest.ownedCosmetics) || newest.ownedCosmetics.length === 0) {
    newest.ownedCosmetics = [...DEFAULT_OWNED_COSMETICS];
  }
  if (newest.activeTournament === undefined) {
    newest.activeTournament = null;
  }
  if (!newest.trainingRecords || typeof newest.trainingRecords !== 'object') {
    newest.trainingRecords = createDefaultTrainingRecords();
  } else {
    const def = createDefaultTrainingRecords();
    const tr = newest.trainingRecords;
    newest.trainingRecords = {
      feederBestScore: typeof tr.feederBestScore === 'number' && Number.isFinite(tr.feederBestScore) ? tr.feederBestScore : def.feederBestScore,
      footworkBestTimeSec: typeof tr.footworkBestTimeSec === 'number' && Number.isFinite(tr.footworkBestTimeSec) && tr.footworkBestTimeSec > 0 ? tr.footworkBestTimeSec : null,
      footworkBestScore: typeof tr.footworkBestScore === 'number' && Number.isFinite(tr.footworkBestScore) ? tr.footworkBestScore : def.footworkBestScore,
      smashBestKmh: typeof tr.smashBestKmh === 'number' && Number.isFinite(tr.smashBestKmh) ? tr.smashBestKmh : def.smashBestKmh,
    };
  }
  newest.achievements = backfillLegacyAchievements(
    sanitizeAchievementMap(candidate.achievements),
    {
      wins: newest.wins,
      losses: newest.losses,
      rivalWins: newest.rivalWins,
      careerCreated: newest.career?.created,
      titlesWon: newest.career?.titlesWon,
      ownedCosmeticsCount: newest.ownedCosmetics?.length ?? 0,
      feederBestScore: newest.trainingRecords?.feederBestScore ?? 0,
      footworkBestTimeSec: newest.trainingRecords?.footworkBestTimeSec ?? null,
    }
  );
  newest.adaptiveDifficulty = sanitizeAdaptiveDifficulty(candidate.adaptiveDifficulty);
  return newest;
}

export function exportSaveJson(data: CareerSaveData): string {
  const payload: CareerSaveData = {
    ...data,
    version: CURRENT_SAVE_VERSION,
    playerName: sanitizePlayerName(data.playerName),
    savedAtIso: new Date().toISOString(),
  };
  const payloadJson = JSON.stringify(payload);
  return JSON.stringify({
    format: 'shuttle-lab-save',
    version: CURRENT_SAVE_VERSION,
    checksum: computeChecksum(payloadJson),
    payload,
  });
}

export function importSaveJson(
  jsonText: string
): { ok: true; data: CareerSaveData } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText.trim());
  } catch {
    return { ok: false, error: 'JSON 格式錯誤，請確認複製內容完整' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: '無效的存檔格式' };
  }
  const obj = parsed as Partial<WrappedSave> & { format?: string };
  let rawPayload: unknown = parsed;
  if (obj.payload && typeof obj.payload === 'object') {
    if (typeof obj.checksum === 'number') {
      const checkJson = JSON.stringify(obj.payload);
      if (computeChecksum(checkJson) !== obj.checksum) {
        return { ok: false, error: '存檔校驗碼不符（內容可能已損毀或被修改）' };
      }
    }
    rawPayload = obj.payload;
  }
  const migrated = migrateSaveData(rawPayload);
  if (!migrated) {
    return { ok: false, error: '不支援的存檔版本或欄位不完整' };
  }
  return { ok: true, data: migrated };
}

export class SaveManager {
  private writeSlot = 0;
  private lastSavedMs = 0;
  public activeBackupCount = 0;

  public load(): CareerSaveData {
    let newest: CareerSaveData | null = null;
    let validCount = 0;

    for (const key of SAVE_KEYS) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as WrappedSave;
        if (!parsed || !parsed.payload) continue;
        if (parsed.payload.version !== 3 && parsed.payload.version !== 4) continue;
        const payloadJson = JSON.stringify(parsed.payload);
        if (computeChecksum(payloadJson) !== parsed.checksum) continue;

        validCount++;
        if (!newest || parsed.payload.savedAtIso > newest.savedAtIso) {
          newest = parsed.payload;
        }
      } catch {
        // Corrupted slot is safely skipped while intact backup slots survive
      }
    }

    this.activeBackupCount = validCount;
    if (newest) {
      const migrated = migrateSaveData(newest);
      if (migrated) return migrated;
    }

    const fresh = createDefaultSave();
    this.save(fresh);
    return fresh;
  }

  public save(data: CareerSaveData): void {
    data.version = CURRENT_SAVE_VERSION;
    data.playerName = sanitizePlayerName(data.playerName);
    const nowMs = Math.max(Date.now(), this.lastSavedMs + 1);
    this.lastSavedMs = nowMs;
    data.savedAtIso = new Date(nowMs).toISOString();

    const payloadJson = JSON.stringify(data);
    const wrapped: WrappedSave = {
      checksum: computeChecksum(payloadJson),
      payload: data,
    };
    const serialized = JSON.stringify(wrapped);

    // Write to rotating slot + ensure all 3 backup slots remain populated
    try {
      const targetKey = SAVE_KEYS[this.writeSlot % SAVE_KEYS.length];
      localStorage.setItem(targetKey, serialized);
      this.writeSlot = (this.writeSlot + 1) % SAVE_KEYS.length;

      let validCount = 0;
      for (const k of SAVE_KEYS) {
        if (!localStorage.getItem(k)) {
          localStorage.setItem(k, serialized);
        }
        if (localStorage.getItem(k)) validCount++;
      }
      this.activeBackupCount = validCount;
    } catch {
      // Storage quota fallback without crashing gameplay
    }
  }
}
