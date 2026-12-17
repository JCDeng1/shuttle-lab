import { ShotType } from '../constants/court';

export type GameMode = 'pro21' | 'quick7' | 'training' | 'tutorial';
export type TrainingDrill =
  | 'mixed'
  | 'clear_smash'
  | 'net_play'
  | 'backhand'
  | 'showcase_jump_smash'
  | 'showcase_clear'
  | 'showcase_backhand'
  | 'showcase_net_lunge'
  | 'showcase_around_head';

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
};

export interface LandingRecord {
  x: number;
  z: number;
  by: 'player' | 'ai';
  isIn: boolean;
}

export interface MatchStats {
  maxSmashKmh: number;
  totalPlayerShots: number;
  sweetSpotHits: number;
  winners: number;
  unforcedErrors: number;
  longestRally: number;
  shotCounts: Partial<Record<ShotType, number>>;
  landings: LandingRecord[];
}

export class MatchManager {
  public mode: GameMode = 'pro21';
  public drill: TrainingDrill = 'mixed';
  public targetPoints = 21;

  public playerScore = 0;
  public aiScore = 0;
  public playerSets = 0;
  public aiSets = 0;
  public server: 'player' | 'ai' = 'player';
  public rallyHits = 0;
  public isFirstShotOfRally = true;
  public matchOver = false;
  public matchWinner: 'player' | 'ai' | null = null;

  public stats: MatchStats = this.createEmptyStats();

  private createEmptyStats(): MatchStats {
    return {
      maxSmashKmh: 0,
      totalPlayerShots: 0,
      sweetSpotHits: 0,
      winners: 0,
      unforcedErrors: 0,
      longestRally: 0,
      shotCounts: {},
      landings: [],
    };
  }

  public startNewMatch(mode: GameMode, drill: TrainingDrill = 'mixed'): void {
    this.mode = mode;
    this.drill = drill;
    this.targetPoints = mode === 'quick7' ? 7 : 21;
    this.playerScore = 0;
    this.aiScore = 0;
    this.playerSets = 0;
    this.aiSets = 0;
    this.server = 'player';
    this.rallyHits = 0;
    this.isFirstShotOfRally = true;
    this.matchOver = false;
    this.matchWinner = null;
    this.stats = this.createEmptyStats();
  }

  public getServiceCourt(): 'right' | 'left' {
    const score = this.server === 'player' ? this.playerScore : this.aiScore;
    return score % 2 === 0 ? 'right' : 'left';
  }

  public recordPlayerShot(shotType: ShotType, speedKmh: number, isPerfect: boolean): void {
    this.stats.totalPlayerShots++;
    if (isPerfect) this.stats.sweetSpotHits++;
    if (speedKmh > this.stats.maxSmashKmh) {
      this.stats.maxSmashKmh = speedKmh;
    }
    this.stats.shotCounts[shotType] = (this.stats.shotCounts[shotType] ?? 0) + 1;
  }

  public awardPoint(
    winner: 'player' | 'ai',
    reason: 'winner' | 'out' | 'net' | 'serve_fault',
    landingX?: number,
    landingZ?: number,
    lastHitter?: 'player' | 'ai'
  ): { setWon: boolean; matchWon: boolean } {
    if (this.rallyHits > this.stats.longestRally) {
      this.stats.longestRally = this.rallyHits;
    }

    if (landingX !== undefined && landingZ !== undefined && lastHitter) {
      this.stats.landings.push({
        x: landingX,
        z: landingZ,
        by: lastHitter,
        isIn: reason === 'winner',
      });
    }

    if (winner === 'player' && reason === 'winner') {
      this.stats.winners++;
    } else if (winner === 'ai' && (reason === 'out' || reason === 'net' || reason === 'serve_fault')) {
      this.stats.unforcedErrors++;
    }

    if (this.mode === 'training' || this.mode === 'tutorial') {
      if (this.mode === 'training') {
        if (winner === 'player') this.playerScore++;
        else this.aiScore++;
      }
      this.server = 'ai';
      this.rallyHits = 0;
      return { setWon: false, matchWon: false };
    }

    if (winner === 'player') this.playerScore++;
    else this.aiScore++;

    this.server = winner;
    this.rallyHits = 0;

    // Standard 21-point or 7-point win condition (win by 2, cap at 30 / 11)
    const cap = this.targetPoints === 21 ? 30 : 11;
    const p = this.playerScore;
    const a = this.aiScore;
    const lead = Math.abs(p - a);
    const setWon =
      (p >= this.targetPoints || a >= this.targetPoints) &&
      (lead >= 2 || p >= cap || a >= cap);

    if (setWon) {
      if (p > a) this.playerSets++;
      else this.aiSets++;

      const setsToWin = this.mode === 'quick7' ? 1 : 2;
      if (this.playerSets >= setsToWin || this.aiSets >= setsToWin) {
        this.matchOver = true;
        this.matchWinner = this.playerSets > this.aiSets ? 'player' : 'ai';
        return { setWon: true, matchWon: true };
      }

      // Reset for next set
      this.playerScore = 0;
      this.aiScore = 0;
      return { setWon: true, matchWon: false };
    }

    return { setWon: false, matchWon: false };
  }
}
