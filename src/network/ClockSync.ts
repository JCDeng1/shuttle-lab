/**
 * Clock offset & RTT estimator using an 8-sample sliding window.
 * Uses the minimum-RTT sample in the window to reject queueing spikes
 * when estimating server-minus-client clock offset.
 */
interface ClockSample {
  rttMs: number;
  offsetMs: number;
}

export class ClockSyncEstimator {
  private readonly maxSamples = 8;
  private samples: ClockSample[] = [];
  private smoothedRttMs = 0;
  private jitterMs = 0;
  private bestOffsetMs = 0;
  public opponentRttMs = 0;

  public recordPong(clientSendMs: number, serverTimeMs: number, clientRecvMs: number): void {
    const rttMs = Math.max(0, Math.min(5000, clientRecvMs - clientSendMs));
    const offsetMs = serverTimeMs - (clientSendMs + rttMs * 0.5);

    if (this.samples.length === 0) {
      this.smoothedRttMs = rttMs;
      this.jitterMs = 0;
    } else {
      const delta = Math.abs(rttMs - this.smoothedRttMs);
      this.jitterMs = this.jitterMs * 0.8 + delta * 0.2;
      this.smoothedRttMs = this.smoothedRttMs * 0.7 + rttMs * 0.3;
    }

    this.samples.push({ rttMs, offsetMs });
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }

    let best = this.samples[0];
    for (let i = 1; i < this.samples.length; i++) {
      if (this.samples[i].rttMs < best.rttMs) {
        best = this.samples[i];
      }
    }
    this.bestOffsetMs = best.offsetMs;
  }

  public getRttMs(): number {
    return Math.round(this.smoothedRttMs);
  }

  public getJitterMs(): number {
    return Math.round(this.jitterMs);
  }

  public getClockOffsetMs(): number {
    return this.bestOffsetMs;
  }

  public getSampleCount(): number {
    return this.samples.length;
  }

  public getServerNowMs(localNowMs: number = Date.now()): number {
    return localNowMs + this.bestOffsetMs;
  }

  public reset(): void {
    this.samples = [];
    this.smoothedRttMs = 0;
    this.jitterMs = 0;
    this.bestOffsetMs = 0;
    this.opponentRttMs = 0;
  }
}
