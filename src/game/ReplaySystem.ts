import { ActionAnimName } from '../character/BiomechPoses';

export interface ReplayFrame {
  t: number;
  shuttlePos: [number, number, number];
  shuttleActive: boolean;
  shuttleNose: [number, number, number];
  playerPos: [number, number, number];
  playerAction: ActionAnimName | null;
  aiPos: [number, number, number];
  aiAction: ActionAnimName | null;
  partnerPos?: [number, number, number];
  aiPartnerPos?: [number, number, number];
}

export type HighlightCategory = 'smash_winner' | 'long_rally' | 'diving_save' | 'close_line';

export interface HighlightCandidate {
  frames: ReplayFrame[];
  durationSec: number; // Real wall-clock playback duration (clamped 4.0 - 6.0s)
  simWindowSec: number; // Original simulation duration represented
  category: HighlightCategory;
  score: number;
  labelZh: string;
  detailZh: string;
  peakSpeedKmh: number;
  rallyHits: number;
  winner: 'player' | 'ai';
  lineMarginCm?: number;
}

export interface RallyMeta {
  winner: 'player' | 'ai';
  reason: 'winner' | 'out' | 'net' | 'serve_fault';
  peakSpeedKmh: number;
  rallyHits: number;
  hadDivingSave: boolean;
  lineMarginCm?: number;
  lastShotType?: string;
}

export interface ReplaySample {
  progress: number; // 0..1
  cameraPhase: 'track_side' | 'low_finish';
  frame: ReplayFrame;
}

const SAMPLE_INTERVAL_SEC = 1 / 30;
const MAX_RALLY_FRAMES = 320; // ~10.6s rolling window at 30Hz

/**
 * Lightweight state-only highlight recorder & slow-motion playback engine.
 * Stores only shuttle trajectory & athlete positions/actions (~30Hz) — zero video capture.
 */
export class HighlightReplaySystem {
  private rallyFrames: ReplayFrame[] = [];
  private sampleAccum = 0;
  private rallyTime = 0;
  private rallyPeakSpeedKmh = 0;

  public bestSetHighlight: HighlightCandidate | null = null;
  public bestMatchHighlight: HighlightCandidate | null = null;

  private activeCandidate: HighlightCandidate | null = null;
  private playbackElapsed = 0;

  public resetMatch(): void {
    this.clearCurrentRally();
    this.bestSetHighlight = null;
    this.bestMatchHighlight = null;
    this.activeCandidate = null;
    this.playbackElapsed = 0;
  }

  public resetSet(): void {
    this.clearCurrentRally();
    this.bestSetHighlight = null;
  }

  public clearCurrentRally(): void {
    this.rallyFrames = [];
    this.sampleAccum = 0;
    this.rallyTime = 0;
    this.rallyPeakSpeedKmh = 0;
  }

  public noteShotSpeed(speedKmh: number): void {
    if (Number.isFinite(speedKmh) && speedKmh > this.rallyPeakSpeedKmh) {
      this.rallyPeakSpeedKmh = speedKmh;
    }
  }

  public recordFrame(dt: number, sample: Omit<ReplayFrame, 't'>): void {
    this.rallyTime += dt;
    this.sampleAccum += dt;
    if (this.rallyFrames.length === 0 || this.sampleAccum >= SAMPLE_INTERVAL_SEC) {
      this.sampleAccum = 0;
      this.rallyFrames.push({ t: this.rallyTime, ...sample });
      if (this.rallyFrames.length > MAX_RALLY_FRAMES) {
        this.rallyFrames.shift();
      }
    }
  }

  public finalizeRally(meta: RallyMeta): HighlightCandidate | null {
    const frames = this.rallyFrames;
    const peakSpeed = Math.max(meta.peakSpeedKmh, this.rallyPeakSpeedKmh);
    this.clearCurrentRally();

    if (frames.length < 12) return null;

    // Score highlight worthiness across all 4 signature categories
    let category: HighlightCategory = 'smash_winner';
    let labelZh = '極速重殺致勝';
    let detailZh = `${Math.round(peakSpeed)} km/h`;
    let score = peakSpeed * 0.45 + meta.rallyHits * 4;

    if (meta.hadDivingSave && meta.reason === 'winner') {
      category = 'diving_save';
      labelZh = '魚躍救球逆襲';
      detailZh = `${meta.rallyHits} 拍絕地救球`;
      score = Math.max(score, 210 + meta.rallyHits * 5);
    } else if (
      typeof meta.lineMarginCm === 'number' &&
      meta.lineMarginCm >= 0 &&
      meta.lineMarginCm <= 12 &&
      meta.reason === 'winner'
    ) {
      category = 'close_line';
      labelZh = '極限壓線致勝';
      detailZh = `壓線 ${meta.lineMarginCm.toFixed(1)} cm`;
      score = Math.max(score, 195 + (12 - meta.lineMarginCm) * 6);
    } else if (meta.rallyHits >= 12) {
      category = 'long_rally';
      labelZh = '馬拉松多拍對決';
      detailZh = `連續 ${meta.rallyHits} 拍`;
      score = Math.max(score, 160 + meta.rallyHits * 7);
    } else if (meta.reason === 'winner' && peakSpeed >= 220) {
      category = 'smash_winner';
      labelZh = '極速殺球致勝';
      detailZh = `${Math.round(peakSpeed)} km/h`;
      score = Math.max(score, peakSpeed * 0.72);
    } else if (meta.hadDivingSave) {
      category = 'diving_save';
      labelZh = '精彩魚躍救球';
      detailZh = `${meta.rallyHits} 拍精彩防守`;
      score = Math.max(score, 145 + meta.rallyHits * 4);
    }

    // Trim to the final ~2.4s of simulation played at ~0.42x slow-mo (4.0s - 6.0s real time)
    const endT = frames[frames.length - 1].t;
    const windowSim = 2.4;
    const startCutoff = Math.max(frames[0].t, endT - windowSim);
    let trimmed = frames.filter((f) => f.t >= startCutoff);
    if (trimmed.length < 10) trimmed = frames.slice(-Math.min(frames.length, 45));

    const t0 = trimmed[0].t;
    const normalized = trimmed.map((f) => ({ ...f, t: f.t - t0 }));
    const simWindowSec = Math.max(0.8, normalized[normalized.length - 1].t);
    // Wall playback duration clamped cleanly between 4.0 and 6.0 seconds
    const durationSec = Math.min(6.0, Math.max(4.0, simWindowSec / 0.42));

    const candidate: HighlightCandidate = {
      frames: normalized,
      durationSec,
      simWindowSec,
      category,
      score,
      labelZh,
      detailZh,
      peakSpeedKmh: Math.round(peakSpeed),
      rallyHits: meta.rallyHits,
      winner: meta.winner,
      lineMarginCm: meta.lineMarginCm,
    };

    if (!this.bestSetHighlight || candidate.score >= this.bestSetHighlight.score) {
      this.bestSetHighlight = candidate;
    }
    if (!this.bestMatchHighlight || candidate.score >= this.bestMatchHighlight.score) {
      this.bestMatchHighlight = candidate;
    }
    return candidate;
  }

  public startPlayback(candidate: HighlightCandidate): boolean {
    if (!candidate || candidate.frames.length < 2) return false;
    this.activeCandidate = candidate;
    this.playbackElapsed = 0;
    return true;
  }

  public stopPlayback(): void {
    this.activeCandidate = null;
    this.playbackElapsed = 0;
  }

  public isPlaying(): boolean {
    return this.activeCandidate !== null;
  }

  public getActiveCandidate(): HighlightCandidate | null {
    return this.activeCandidate;
  }

  public advancePlayback(dt: number): ReplaySample | null {
    const c = this.activeCandidate;
    if (!c) return null;
    this.playbackElapsed += Math.max(0, dt);
    const progress = Math.min(1, this.playbackElapsed / c.durationSec);
    if (progress >= 1) {
      this.activeCandidate = null;
      return null;
    }

    const targetT = progress * c.simWindowSec;
    const frames = c.frames;
    let idx = 0;
    while (idx < frames.length - 2 && frames[idx + 1].t < targetT) {
      idx++;
    }
    const a = frames[idx];
    const b = frames[Math.min(frames.length - 1, idx + 1)];
    const span = Math.max(0.0001, b.t - a.t);
    const alpha = Math.min(1, Math.max(0, (targetT - a.t) / span));

    const lerp3 = (
      p: [number, number, number],
      q: [number, number, number]
    ): [number, number, number] => [
      p[0] + (q[0] - p[0]) * alpha,
      p[1] + (q[1] - p[1]) * alpha,
      p[2] + (q[2] - p[2]) * alpha,
    ];

    const frame: ReplayFrame = {
      t: targetT,
      shuttlePos: lerp3(a.shuttlePos, b.shuttlePos),
      shuttleActive: alpha < 0.5 ? a.shuttleActive : b.shuttleActive,
      shuttleNose: lerp3(a.shuttleNose, b.shuttleNose),
      playerPos: lerp3(a.playerPos, b.playerPos),
      playerAction: alpha < 0.5 ? a.playerAction : b.playerAction,
      aiPos: lerp3(a.aiPos, b.aiPos),
      aiAction: alpha < 0.5 ? a.aiAction : b.aiAction,
      partnerPos: a.partnerPos && b.partnerPos ? lerp3(a.partnerPos, b.partnerPos) : a.partnerPos,
      aiPartnerPos:
        a.aiPartnerPos && b.aiPartnerPos ? lerp3(a.aiPartnerPos, b.aiPartnerPos) : a.aiPartnerPos,
    };

    return {
      progress,
      cameraPhase: progress < 0.55 ? 'track_side' : 'low_finish',
      frame,
    };
  }
}
