import { ShotType } from '../constants/court';

export interface ScoutedShot {
  shotType: ShotType;
  targetX: number;
  targetZ: number;
}

const MAX_SCOUT_HISTORY = 20;

/**
 * Pure, dependency-free scouting module that lets club/pro AI observe the
 * player's last 20 shots (zone & shot-type distribution) and left/right side
 * error tendencies without breaking shared physical speed or power caps.
 */
export class PlayerScout {
  private history: ScoutedShot[] = [];
  private leftSamples = 0;
  private leftErrors = 0;
  private rightSamples = 0;
  private rightErrors = 0;

  public reset(): void {
    this.history.length = 0;
    this.leftSamples = 0;
    this.leftErrors = 0;
    this.rightSamples = 0;
    this.rightErrors = 0;
  }

  public getHistoryLength(): number {
    return this.history.length;
  }

  public recordShot(shotType: ShotType, targetX: number, targetZ: number): void {
    if (!Number.isFinite(targetX) || !Number.isFinite(targetZ)) return;
    this.history.push({ shotType, targetX, targetZ });
    if (this.history.length > MAX_SCOUT_HISTORY) {
      this.history.shift();
    }
  }

  public recordSideOutcome(playerHitX: number, playerErrored: boolean): void {
    if (!Number.isFinite(playerHitX) || Math.abs(playerHitX) < 0.25) return;
    if (playerHitX < 0) {
      this.leftSamples += 1;
      if (playerErrored) this.leftErrors += 1;
    } else {
      this.rightSamples += 1;
      if (playerErrored) this.rightErrors += 1;
    }
  }

  /**
   * Computes a safe, physically legal base pre-positioning offset biased toward
   * the player's most frequently targeted zone across their last 20 shots.
   * Returns {0, 0} if history is small or evenly distributed.
   */
  public getAnticipatedZoneOffset(): { x: number; z: number } {
    const n = this.history.length;
    if (n < 8) return { x: 0, z: 0 };

    let weightSum = 0;
    let sumX = 0;
    let sumZ = 0;
    for (let i = 0; i < n; i++) {
      // Newer shots carry slightly higher weight (0.5 -> 1.5)
      const w = 0.5 + (i / Math.max(1, n - 1));
      sumX += this.history[i].targetX * w;
      sumZ += this.history[i].targetZ * w;
      weightSum += w;
    }
    const meanX = sumX / weightSum;
    const meanZ = sumZ / weightSum;

    // Spatial spread: high spread (balanced player) shrinks pre-positioning lean
    let varX = 0;
    let varZ = 0;
    for (let i = 0; i < n; i++) {
      const w = 0.5 + (i / Math.max(1, n - 1));
      varX += (this.history[i].targetX - meanX) ** 2 * w;
      varZ += (this.history[i].targetZ - meanZ) ** 2 * w;
    }
    const stdX = Math.sqrt(varX / weightSum);
    const stdZ = Math.sqrt(varZ / weightSum);

    const concX = Math.max(0, Math.min(1, 1 - stdX / 1.35));
    const concZ = Math.max(0, Math.min(1, 1 - stdZ / 1.8));
    // Require true 2D zone concentration so wide left-right corner spreads stay balanced at center base
    const zoneConc = concX * concZ;
    if (zoneConc < 0.12) return { x: 0, z: 0 };

    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    return {
      x: clamp(meanX * 0.34 * zoneConc, -0.65, 0.65),
      z: clamp((meanZ + 3.5) * 0.26 * zoneConc, -0.55, 0.55),
    };
  }

  /**
   * Identifies which side (left: x < 0, right: x > 0) of the player's half-court
   * has a meaningfully higher unforced-error rate (>= 12% gap & >= 2 errors).
   */
  public getPlayerWeakSide(minSamples = 4): 'left' | 'right' | null {
    const total = this.leftSamples + this.rightSamples;
    if (total < minSamples) return null;

    const leftRate = this.leftSamples > 0 ? this.leftErrors / this.leftSamples : 0;
    const rightRate = this.rightSamples > 0 ? this.rightErrors / this.rightSamples : 0;

    if (leftRate - rightRate >= 0.12 && this.leftErrors >= 2) return 'left';
    if (rightRate - leftRate >= 0.12 && this.rightErrors >= 2) return 'right';
    return null;
  }

  public getShotDistribution(): Record<string, number> {
    const dist: Record<string, number> = {};
    for (const s of this.history) {
      dist[s.shotType] = (dist[s.shotType] ?? 0) + 1;
    }
    return dist;
  }

  public getSideStats(): {
    leftSamples: number;
    leftErrors: number;
    rightSamples: number;
    rightErrors: number;
  } {
    return {
      leftSamples: this.leftSamples,
      leftErrors: this.leftErrors,
      rightSamples: this.rightSamples,
      rightErrors: this.rightErrors,
    };
  }
}
