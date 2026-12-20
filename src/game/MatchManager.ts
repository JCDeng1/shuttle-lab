import { MatchDiscipline, ShotType } from '../constants/court';
import {
  DoublesRotationState,
  advanceDoublesRotation,
  createInitialDoublesRotation,
} from './DoublesRules';

export type GameMode = 'pro21' | 'quick7' | 'training' | 'tutorial' | 'online';
export type TrainingDrill =
  | 'mixed'
  | 'clear_smash'
  | 'net_play'
  | 'backhand'
  | 'showcase_jump_smash'
  | 'showcase_clear'
  | 'showcase_backhand'
  | 'showcase_net_lunge'
  | 'showcase_around_head'
  | 'showcase_diving_save';

export const DRILL_LABELS_ZH: Record<TrainingDrill, string> = {
  mixed: '實戰：全場四點拉吊',
  clear_smash: '實戰：高遠球 / 跳殺',
  net_play: '實戰：網前搓放對決',
  backhand: '實戰：被動反手訓練',
  showcase_jump_smash: '示範：剪刀腳跳殺',
  showcase_clear: '示範：正手高遠鞭打',
  showcase_backhand: '示範：反手高遠（高抬肘）',
  showcase_net_lunge: '示範：網前跨步配重',
  showcase_around_head: '示範：頭頂繞頭殺球',
  showcase_diving_save: '示範：魚躍救球（五段動作）',
};

export type CourtZone = 'backhand_rear' | 'forehand_rear' | 'midcourt' | 'net_front';

export interface LostPointRecord {
  reason: 'winner' | 'out' | 'net' | 'serve_fault';
  shotType?: ShotType;
  zone: CourtZone;
}

export interface MatchDiagnosis {
  hasConclusion: boolean;
  headline: string;
  advice: string;
  recommendedDrill: TrainingDrill | null;
}

const ZONE_LABELS_ZH: Record<CourtZone, string> = {
  backhand_rear: '反手後場',
  forehand_rear: '正手後場',
  midcourt: '中場兩側',
  net_front: '網前區域',
};

const ZONE_ADVICE: Record<CourtZone, { advice: string; drill: TrainingDrill }> = {
  backhand_rear: {
    advice: '被壓到反手後場時先求挑高回位或轉頭頂繞擊，避免勉強抽長。',
    drill: 'backhand',
  },
  forehand_rear: {
    advice: '後場退步再早半拍，站穩甜區再用高遠球與重殺壓迫對手。',
    drill: 'clear_smash',
  },
  net_front: {
    advice: '網前處理可加強推挑與貼網搓放，擊球後重心快速退回中場。',
    drill: 'net_play',
  },
  midcourt: {
    advice: '中場守轉攻易失去節奏，多練四點移動與接殺平抽轉換。',
    drill: 'mixed',
  },
};

export function classifyLostZone(x: number, z: number): CourtZone {
  if (z < 2.35) return 'net_front';
  if (z >= 3.85) return x < -0.35 ? 'backhand_rear' : 'forehand_rear';
  return 'midcourt';
}

export function analyzeMatchLosses(lostPoints: LostPointRecord[]): MatchDiagnosis {
  const total = lostPoints.length;
  if (total < 3) {
    return {
      hasConclusion: false,
      headline: '失分資料不足，暫不下結論',
      advice: '多打幾回合累積更多球路數據後，系統會分析你最常失分的區域。',
      recommendedDrill: null,
    };
  }

  const zoneCounts: Record<CourtZone, number> = {
    backhand_rear: 0,
    forehand_rear: 0,
    midcourt: 0,
    net_front: 0,
  };
  let netErr = 0;
  let outErr = 0;

  for (const lp of lostPoints) {
    zoneCounts[lp.zone] = (zoneCounts[lp.zone] ?? 0) + 1;
    if (lp.reason === 'net') netErr++;
    if (lp.reason === 'out' || lp.reason === 'serve_fault') outErr++;
  }

  let topZone: CourtZone = 'midcourt';
  let topZoneCount = -1;
  for (const z of Object.keys(zoneCounts) as CourtZone[]) {
    if (zoneCounts[z] > topZoneCount) {
      topZoneCount = zoneCounts[z];
      topZone = z;
    }
  }

  if (topZoneCount >= 2 && topZoneCount / total >= 0.35) {
    const info = ZONE_ADVICE[topZone];
    return {
      hasConclusion: true,
      headline: `${total} 分有 ${topZoneCount} 分丟在${ZONE_LABELS_ZH[topZone]}`,
      advice: info.advice,
      recommendedDrill: info.drill,
    };
  }

  if (netErr >= 2 && netErr / total >= 0.45) {
    return {
      hasConclusion: true,
      headline: `${total} 分有 ${netErr} 分為掛網失誤`,
      advice: '過網高度偏低或出手太急，建議練習網前挑放節奏與安全弧度。',
      recommendedDrill: 'net_play',
    };
  }

  if (outErr >= 2 && outErr / total >= 0.45) {
    return {
      hasConclusion: true,
      headline: `${total} 分有 ${outErr} 分為擊球出界`,
      advice: '瞄準太貼線或移動未到位就硬打，建議練習高遠／殺球深度控制。',
      recommendedDrill: 'clear_smash',
    };
  }

  return {
    hasConclusion: true,
    headline: '失分平均分布，尚無單一明顯漏洞',
    advice: '建議進行全場四點拉吊練習，強化移動銜接與出手穩定度。',
    recommendedDrill: 'mixed',
  };
}

export interface LandingRecord {
  x: number;
  z: number;
  by: 'player' | 'ai';
  isIn: boolean;
}

export interface SetSummary {
  setNumber: number;
  playerScore: number;
  aiScore: number;
  playerWinners: number;
  aiWinners: number;
  playerErrors: number;
  aiErrors: number;
  longestRally: number;
  maxSpeedKmh: number;
}

export interface PlayerMatchMetrics {
  smashWinners: number;
  netWinners: number;
  otherWinners: number;
  opponentErrors: number;
  opponentOuts: number;
  maxSpeedKmh: number;
  divingSaves: number;
  challengesWon: number;
  challengesAttempted: number;
}

export interface BestShotRecord {
  actor: 'player' | 'ai';
  shotType: ShotType;
  speedKmh: number;
  rallyHits: number;
}

export interface MatchStats {
  maxSmashKmh: number;
  totalPlayerShots: number;
  sweetSpotHits: number;
  winners: number;
  unforcedErrors: number;
  longestRally: number;
  totalRallies: number;
  totalRallyHits: number;
  bestShot: BestShotRecord | null;
  player: PlayerMatchMetrics;
  ai: PlayerMatchMetrics;
  shotCounts: Partial<Record<ShotType, number>>;
  landings: LandingRecord[];
  lostPoints: LostPointRecord[];
}

export interface MatchFormatOptions {
  pointsPerSet?: 7 | 11 | 15 | 21;
  bestOf?: 1 | 3;
  discipline?: MatchDiscipline;
}

export class MatchManager {
  public mode: GameMode = 'pro21';
  public discipline: MatchDiscipline = 'singles';
  public doublesRotation: DoublesRotationState = createInitialDoublesRotation('player');
  public drill: TrainingDrill = 'mixed';
  public targetPoints = 21;
  public bestOf: 1 | 3 = 3;

  public playerScore = 0;
  public aiScore = 0;
  public playerSets = 0;
  public aiSets = 0;
  public server: 'player' | 'ai' = 'player';
  public rallyHits = 0;
  public isFirstShotOfRally = true;
  public matchOver = false;
  public matchWinner: 'player' | 'ai' | null = null;
  public playerChallengesLeft = 2;
  public aiChallengesLeft = 2;
  public setHistory: SetSummary[] = [];
  public endsSwapped = false;
  public decidingSetEndsSwapped = false;
  private currentSetStats = this.createEmptySetStats();

  public stats: MatchStats = this.createEmptyStats();

  private createEmptySetStats() {
    return {
      playerWinners: 0,
      aiWinners: 0,
      playerErrors: 0,
      aiErrors: 0,
      longestRally: 0,
      maxSpeedKmh: 0,
    };
  }

  private createEmptyMetrics(): PlayerMatchMetrics {
    return {
      smashWinners: 0,
      netWinners: 0,
      otherWinners: 0,
      opponentErrors: 0,
      opponentOuts: 0,
      maxSpeedKmh: 0,
      divingSaves: 0,
      challengesWon: 0,
      challengesAttempted: 0,
    };
  }

  private createEmptyStats(): MatchStats {
    return {
      maxSmashKmh: 0,
      totalPlayerShots: 0,
      sweetSpotHits: 0,
      winners: 0,
      unforcedErrors: 0,
      longestRally: 0,
      totalRallies: 0,
      totalRallyHits: 0,
      bestShot: null,
      player: this.createEmptyMetrics(),
      ai: this.createEmptyMetrics(),
      shotCounts: {},
      landings: [],
      lostPoints: [],
    };
  }

  public getAverageRallyHits(): number {
    if (this.stats.totalRallies <= 0) return 0;
    return Number((this.stats.totalRallyHits / this.stats.totalRallies).toFixed(1));
  }

  public recordShotTelemetry(actor: 'player' | 'ai', shotType: ShotType, speedKmh: number): void {
    const m = actor === 'player' ? this.stats.player : this.stats.ai;
    if (speedKmh > m.maxSpeedKmh) {
      m.maxSpeedKmh = speedKmh;
    }
    if (speedKmh > this.currentSetStats.maxSpeedKmh) {
      this.currentSetStats.maxSpeedKmh = speedKmh;
    }
    if (!this.stats.bestShot || speedKmh > this.stats.bestShot.speedKmh) {
      this.stats.bestShot = { actor, shotType, speedKmh, rallyHits: Math.max(1, this.rallyHits) };
    }
  }

  public recordDivingSave(actor: 'player' | 'ai'): void {
    const m = actor === 'player' ? this.stats.player : this.stats.ai;
    m.divingSaves++;
  }

  public startNewMatch(mode: GameMode, drill: TrainingDrill = 'mixed', opts?: MatchFormatOptions): void {
    this.mode = mode;
    this.discipline = opts?.discipline ?? 'singles';
    this.doublesRotation = createInitialDoublesRotation('player');
    this.drill = drill;
    this.targetPoints = opts?.pointsPerSet ?? (mode === 'quick7' ? 7 : 21);
    this.bestOf = opts?.bestOf ?? (mode === 'quick7' ? 1 : 3);
    this.playerScore = 0;
    this.aiScore = 0;
    this.playerSets = 0;
    this.aiSets = 0;
    this.server = 'player';
    this.rallyHits = 0;
    this.isFirstShotOfRally = true;
    this.matchOver = false;
    this.matchWinner = null;
    this.playerChallengesLeft = 2;
    this.aiChallengesLeft = 2;
    this.setHistory = [];
    this.endsSwapped = false;
    this.decidingSetEndsSwapped = false;
    this.currentSetStats = this.createEmptySetStats();
    this.stats = this.createEmptyStats();
  }

  public consumeChallenge(challenger: 'player' | 'ai', succeeded: boolean): number {
    const m = challenger === 'player' ? this.stats.player : this.stats.ai;
    m.challengesAttempted++;
    if (succeeded) {
      m.challengesWon++;
    } else {
      if (challenger === 'player') {
        this.playerChallengesLeft = Math.max(0, this.playerChallengesLeft - 1);
      } else {
        this.aiChallengesLeft = Math.max(0, this.aiChallengesLeft - 1);
      }
    }
    return challenger === 'player' ? this.playerChallengesLeft : this.aiChallengesLeft;
  }

  public getServiceCourt(): 'right' | 'left' {
    if (this.discipline === 'doubles') {
      return this.doublesRotation.serverCourt;
    }
    const score = this.server === 'player' ? this.playerScore : this.aiScore;
    return score % 2 === 0 ? 'right' : 'left';
  }

  public getPointStatus(): 'GAME_POINT' | 'MATCH_POINT' | null {
    if (this.mode === 'training' || this.mode === 'tutorial' || this.matchOver) {
      return null;
    }
    const setsToWin = this.bestOf === 3 ? 2 : 1;
    const cap = this.targetPoints === 21 ? 30 : this.targetPoints === 15 ? 21 : this.targetPoints === 11 ? 15 : 11;
    const p = this.playerScore;
    const a = this.aiScore;
    const pCanWin = (p + 1 >= this.targetPoints && p + 1 - a >= 2) || p + 1 >= cap;
    const aCanWin = (a + 1 >= this.targetPoints && a + 1 - p >= 2) || a + 1 >= cap;
    if (!pCanWin && !aCanWin) return null;
    const isMatchPoint =
      (pCanWin && this.playerSets >= setsToWin - 1) ||
      (aCanWin && this.aiSets >= setsToWin - 1);
    return isMatchPoint ? 'MATCH_POINT' : 'GAME_POINT';
  }

  public recordPlayerShot(shotType: ShotType, speedKmh: number, isPerfect: boolean): void {
    this.stats.totalPlayerShots++;
    if (isPerfect) this.stats.sweetSpotHits++;
    if (speedKmh > this.stats.maxSmashKmh) {
      this.stats.maxSmashKmh = speedKmh;
    }
    if (speedKmh > this.currentSetStats.maxSpeedKmh) {
      this.currentSetStats.maxSpeedKmh = speedKmh;
    }
    this.stats.shotCounts[shotType] = (this.stats.shotCounts[shotType] ?? 0) + 1;
  }

  public awardPoint(
    winner: 'player' | 'ai',
    reason: 'winner' | 'out' | 'net' | 'serve_fault',
    landingX?: number,
    landingZ?: number,
    lastHitter?: 'player' | 'ai',
    lossMeta?: { shotType?: ShotType; playerPosX?: number; playerPosZ?: number }
  ): { setWon: boolean; matchWon: boolean; changeEnds: boolean; completedSet?: SetSummary } {
    if (this.rallyHits > this.stats.longestRally) {
      this.stats.longestRally = this.rallyHits;
    }
    if (this.rallyHits > this.currentSetStats.longestRally) {
      this.currentSetStats.longestRally = this.rallyHits;
    }
    if (this.mode !== 'training' && this.mode !== 'tutorial') {
      this.stats.totalRallies++;
      this.stats.totalRallyHits += this.rallyHits;
    }

    if (landingX !== undefined && landingZ !== undefined && lastHitter) {
      this.stats.landings.push({
        x: landingX,
        z: landingZ,
        by: lastHitter,
        isIn: reason === 'winner',
      });
    }

    const winMetrics = winner === 'player' ? this.stats.player : this.stats.ai;
    const winShot = lossMeta?.shotType;
    const isSmashShot =
      winShot === 'SMASH' || winShot === 'STICK_SMASH' || winShot === 'JUMP_SMASH';
    const isNetShot =
      winShot === 'NET_SHOT' || winShot === 'NET_SPIN' || winShot === 'NET_KILL' || winShot === 'NET_PUSH' || winShot === 'BLOCK_NET';

    if (reason === 'winner') {
      if (isSmashShot) winMetrics.smashWinners++;
      else if (isNetShot) winMetrics.netWinners++;
      else winMetrics.otherWinners++;
    } else if (reason === 'out') {
      winMetrics.opponentOuts++;
    } else if (reason === 'net' || reason === 'serve_fault') {
      winMetrics.opponentErrors++;
    }

    if (winner === 'player' && reason === 'winner') {
      this.stats.winners++;
      this.currentSetStats.playerWinners++;
    } else if (winner === 'ai' && reason === 'winner') {
      this.currentSetStats.aiWinners++;
    } else if (winner === 'ai' && (reason === 'out' || reason === 'net' || reason === 'serve_fault')) {
      this.stats.unforcedErrors++;
      this.currentSetStats.playerErrors++;
    } else if (winner === 'player' && (reason === 'out' || reason === 'net' || reason === 'serve_fault')) {
      this.currentSetStats.aiErrors++;
    }

    if (winner === 'ai' && this.mode !== 'training' && this.mode !== 'tutorial') {
      const isPlayerFault = reason === 'out' || reason === 'net' || reason === 'serve_fault';
      const zx = isPlayerFault ? (lossMeta?.playerPosX ?? 0) : (landingX ?? 0);
      const zz = isPlayerFault ? (lossMeta?.playerPosZ ?? 3.5) : (landingZ ?? 3.5);
      this.stats.lostPoints.push({
        reason,
        shotType: lossMeta?.shotType,
        zone: classifyLostZone(zx, zz),
      });
    }

    if (this.mode === 'training' || this.mode === 'tutorial') {
      if (this.mode === 'training') {
        if (winner === 'player') this.playerScore++;
        else this.aiScore++;
      }
      this.server = 'ai';
      this.rallyHits = 0;
      return { setWon: false, matchWon: false, changeEnds: false };
    }

    if (winner === 'player') this.playerScore++;
    else this.aiScore++;

    this.server = winner;
    if (this.discipline === 'doubles') {
      this.doublesRotation = advanceDoublesRotation(
        this.doublesRotation,
        winner,
        this.playerScore,
        this.aiScore
      );
    }
    this.rallyHits = 0;

    // Standard 7/11/15/21-point win condition (win by 2, capped)
    const cap = this.targetPoints === 21 ? 30 : this.targetPoints === 15 ? 21 : this.targetPoints === 11 ? 15 : 11;
    const p = this.playerScore;
    const a = this.aiScore;
    const lead = Math.abs(p - a);
    const setWon =
      (p >= this.targetPoints || a >= this.targetPoints) &&
      (lead >= 2 || p >= cap || a >= cap);

    if (setWon) {
      if (p > a) this.playerSets++;
      else this.aiSets++;

      const completedSet: SetSummary = {
        setNumber: this.setHistory.length + 1,
        playerScore: p,
        aiScore: a,
        playerWinners: this.currentSetStats.playerWinners,
        aiWinners: this.currentSetStats.aiWinners,
        playerErrors: this.currentSetStats.playerErrors,
        aiErrors: this.currentSetStats.aiErrors,
        longestRally: this.currentSetStats.longestRally,
        maxSpeedKmh: this.currentSetStats.maxSpeedKmh,
      };
      this.setHistory.push(completedSet);

      const setsToWin = this.bestOf === 3 ? 2 : 1;
      if (this.playerSets >= setsToWin || this.aiSets >= setsToWin) {
        this.matchOver = true;
        this.matchWinner = this.playerSets > this.aiSets ? 'player' : 'ai';
        return { setWon: true, matchWon: true, changeEnds: false, completedSet };
      }

      // Reset for next set (including 2 Hawk-Eye challenges per player & swap ends)
      this.playerScore = 0;
      this.aiScore = 0;
      this.playerChallengesLeft = 2;
      this.aiChallengesLeft = 2;
      this.endsSwapped = !this.endsSwapped;
      this.doublesRotation = createInitialDoublesRotation(winner);
      this.currentSetStats = this.createEmptySetStats();
      return { setWon: true, matchWon: false, changeEnds: true, completedSet };
    }

    // Deciding set interval swap (e.g. Set 3 reaching 11 points in a 21-point best-of-3 match)
    const setsToWin = this.bestOf === 3 ? 2 : 1;
    const isDecidingSet = setsToWin === 2 && this.playerSets === 1 && this.aiSets === 1;
    const swapPoint = Math.ceil(this.targetPoints / 2);
    if (isDecidingSet && !this.decidingSetEndsSwapped && Math.max(p, a) === swapPoint) {
      this.decidingSetEndsSwapped = true;
      this.endsSwapped = !this.endsSwapped;
      return { setWon: false, matchWon: false, changeEnds: true };
    }

    return { setWon: false, matchWon: false, changeEnds: false };
  }

  /**
   * Applies an authoritative online score snapshot already mapped into local perspective
   * (`player` = local player, `ai` = remote opponent).
   */
  public applyAuthoritativeScore(snapshot: {
    playerScore: number;
    aiScore: number;
    playerSets: number;
    aiSets: number;
    server: 'player' | 'ai';
    setHistory: Array<{ setNumber: number; playerScore: number; aiScore: number }>;
    matchOver: boolean;
    matchWinner: 'player' | 'ai' | null;
  }): void {
    this.playerScore = snapshot.playerScore;
    this.aiScore = snapshot.aiScore;
    this.playerSets = snapshot.playerSets;
    this.aiSets = snapshot.aiSets;
    this.server = snapshot.server;
    this.rallyHits = 0;
    this.isFirstShotOfRally = true;
    this.matchOver = snapshot.matchOver;
    this.matchWinner = snapshot.matchWinner;
    this.setHistory = snapshot.setHistory.map((s) => ({
      setNumber: s.setNumber,
      playerScore: s.playerScore,
      aiScore: s.aiScore,
      playerWinners: 0,
      aiWinners: 0,
      playerErrors: 0,
      aiErrors: 0,
      longestRally: 0,
      maxSpeedKmh: 0,
    }));
  }
}
