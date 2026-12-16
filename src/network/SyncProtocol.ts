import { ShotType } from '../constants/court';
import { TimingGrade } from '../game/ShotSystem';

/**
 * Deterministic Shot Event Packet for low-bandwidth event-driven PvP networking.
 * Because shuttlecock trajectory is fully deterministic under Cohen-Texier RK4 drag,
 * peers only sync hit events rather than streaming 60Hz position updates (preventing shuttle teleportation).
 */
export interface ShotEventPacket {
  seq: number;
  timestampMs: number;
  hitter: 'player' | 'ai';
  shotType: ShotType;
  origin: [number, number, number];
  velocity: [number, number, number];
  targetX: number;
  targetZ: number;
  timingGrade: TimingGrade;
  seed: number;
}

export interface NetworkQualityStatus {
  mode: 'offline_ai' | 'p2p_ready';
  simulatedPingMs: number;
  jitterMs: number;
  lastPacketSeq: number;
}

/**
 * Deterministic Hit-Authority Arbiter for resolving simultaneous hit claims under latency.
 */
export class HitAuthorityArbiter {
  private lastSeq = 0;

  public createPacket(params: Omit<ShotEventPacket, 'seq' | 'timestampMs'>): ShotEventPacket {
    this.lastSeq += 1;
    return {
      seq: this.lastSeq,
      timestampMs: Math.round(performance.now()),
      ...params,
    };
  }

  /**
   * Resolves conflict if two players claim to strike the same rally shot under network delay:
   * earlier authoritative server/host timestamp wins; tie breaks by expected receiver side.
   */
  public resolveHitConflict(
    a: ShotEventPacket,
    b: ShotEventPacket,
    expectedReceiver: 'player' | 'ai'
  ): ShotEventPacket {
    if (Math.abs(a.timestampMs - b.timestampMs) > 12) {
      return a.timestampMs < b.timestampMs ? a : b;
    }
    return a.hitter === expectedReceiver ? a : b;
  }

  public getStatus(): NetworkQualityStatus {
    return {
      mode: 'offline_ai',
      simulatedPingMs: 14,
      jitterMs: 2,
      lastPacketSeq: this.lastSeq,
    };
  }
}
