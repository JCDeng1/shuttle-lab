/**
 * Adaptive snapshot interpolator for smoothing remote opponent movement under latency/jitter.
 * Buffers timestamped position snapshots in local court coordinates and samples slightly in
 * the past (`clamp(rttMs * 0.6 + 35, 50, 140)` ms) with bounded velocity-damped extrapolation.
 */
export interface RemotePosSnapshot {
  serverTimeMs: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  action?: string;
}

export interface InterpolatedRemoteState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  action?: string;
}

export class RemoteInterpolator {
  private buffer: RemotePosSnapshot[] = [];
  private readonly maxBuffer = 24;
  private readonly maxExtrapolateMs = 120;

  public push(snap: RemotePosSnapshot): void {
    // Keep snapshots strictly ordered by serverTimeMs
    if (this.buffer.length > 0 && snap.serverTimeMs < this.buffer[this.buffer.length - 1].serverTimeMs) {
      return;
    }
    this.buffer.push(snap);
    if (this.buffer.length > this.maxBuffer) {
      this.buffer.shift();
    }
  }

  public getAdaptiveDelayMs(rttMs: number): number {
    return Math.max(50, Math.min(140, rttMs * 0.6 + 35));
  }

  public sample(serverNowMs: number, rttMs: number): InterpolatedRemoteState | null {
    if (this.buffer.length === 0) return null;

    const renderTime = serverNowMs - this.getAdaptiveDelayMs(rttMs);

    // Prune stale history older than renderTime - 250ms while keeping at least 2 entries
    while (this.buffer.length > 2 && this.buffer[1].serverTimeMs <= renderTime - 250) {
      this.buffer.shift();
    }

    if (renderTime <= this.buffer[0].serverTimeMs) {
      const s = this.buffer[0];
      return { x: s.x, z: s.z, vx: s.vx, vz: s.vz, action: s.action };
    }

    // Interpolate between bracketing snapshots
    for (let i = 0; i < this.buffer.length - 1; i++) {
      const a = this.buffer[i];
      const b = this.buffer[i + 1];
      if (renderTime >= a.serverTimeMs && renderTime <= b.serverTimeMs) {
        const span = Math.max(1, b.serverTimeMs - a.serverTimeMs);
        const t = Math.max(0, Math.min(1, (renderTime - a.serverTimeMs) / span));
        return {
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
          vx: a.vx + (b.vx - a.vx) * t,
          vz: a.vz + (b.vz - a.vz) * t,
          action: t > 0.5 ? b.action : a.action,
        };
      }
    }

    // Bounded velocity-damped extrapolation if newest snapshot is slightly behind renderTime
    const last = this.buffer[this.buffer.length - 1];
    const extrapMs = Math.max(0, Math.min(this.maxExtrapolateMs, renderTime - last.serverTimeMs));
    const extrapSec = extrapMs / 1000;
    const damp = Math.exp(-extrapSec * 5.0);
    return {
      x: last.x + last.vx * extrapSec * damp,
      z: last.z + last.vz * extrapSec * damp,
      vx: last.vx * damp,
      vz: last.vz * damp,
      action: last.action,
    };
  }

  public clear(): void {
    this.buffer = [];
  }
}
