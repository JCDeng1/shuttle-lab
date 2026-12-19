/**
 * Shared wire protocol and pure validation helpers for Shuttle Lab relay server.
 * ZERO `cloudflare:workers` imports so this module can be imported directly by Node unit tests.
 */

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;

export const ALLOWED_SHOT_TYPES = [
  'SERVE_LOW',
  'SERVE_HIGH',
  'FLICK_CLEAR',
  'CLEAR',
  'LIFT',
  'DROP',
  'SLICE_DROP',
  'NET_SHOT',
  'NET_SPIN',
  'DRIVE',
  'PUSH',
  'BLOCK',
  'SMASH',
  'STICK_SMASH',
  'NET_KILL',
  'JUMP_SMASH',
  'SAVE',
] as const;

export type WireShotType = (typeof ALLOWED_SHOT_TYPES)[number];
export type OnlineRole = 'host' | 'guest' | 'spectator';
export type OnlineRoomPhase = 'WAITING' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';
export type OnlineSide = 'host' | 'guest';

export interface OnlineMatchConfig {
  pointsPerSet: 11 | 15 | 21;
  bestOf: 1 | 3;
}

export interface OnlinePlayerSummary {
  name: string;
  ready: boolean;
  connected: boolean;
  rttMs: number;
}

export interface OnlineShotPayload {
  seq: number;
  clientTimeMs: number;
  shotType: WireShotType;
  origin: [number, number, number];
  velocity: [number, number, number];
  targetX: number;
  targetZ: number;
  seed: number;
  isServe: boolean;
}

export interface OnlinePositionPayload {
  x: number;
  z: number;
  vx: number;
  vz: number;
  action?: string;
}

export interface OnlineSetRecord {
  setNumber: number;
  hostScore: number;
  guestScore: number;
}

export interface OnlineScorePayload {
  hostScore: number;
  guestScore: number;
  hostSets: number;
  guestSets: number;
  server: OnlineSide;
  setHistory: OnlineSetRecord[];
  reason?: 'winner' | 'out' | 'net' | 'serve_fault' | 'forfeit';
  lastPointWinner?: OnlineSide;
  matchOver: boolean;
  matchWinner: OnlineSide | null;
}

export interface RoomStatePayload {
  roomCode: string;
  phase: OnlineRoomPhase;
  config: OnlineMatchConfig;
  host: OnlinePlayerSummary | null;
  guest: OnlinePlayerSummary | null;
  spectatorCount: number;
}

export type ClientToServerMessage =
  | {
      type: 'create';
      playerName: string;
      config?: Partial<OnlineMatchConfig>;
    }
  | {
      type: 'join';
      playerName: string;
      reconnectToken?: string;
    }
  | {
      type: 'spectate';
      playerName?: string;
    }
  | {
      type: 'ready';
      ready: boolean;
    }
  | {
      type: 'shot_event';
      shot: OnlineShotPayload;
    }
  | {
      type: 'pos';
      pos: OnlinePositionPayload;
      clientTimeMs?: number;
    }
  | {
      type: 'ping';
      clientSendMs: number;
    }
  | {
      type: 'rtt_report';
      rttMs: number;
    }
  | {
      type: 'score_update';
      score: OnlineScorePayload;
    }
  | {
      type: 'match_end';
      winner: OnlineSide;
      score: OnlineScorePayload;
    }
  | {
      type: 'leave';
    };

export type ServerToClientMessage =
  | {
      type: 'joined';
      role: OnlineRole;
      roomCode: string;
      reconnectToken?: string;
      room: RoomStatePayload;
    }
  | {
      type: 'room_state';
      room: RoomStatePayload;
    }
  | {
      type: 'countdown';
      countdownSec: number;
      startAtServerMs: number;
      config: OnlineMatchConfig;
    }
  | {
      type: 'shot_event';
      from: OnlineSide;
      serverTimeMs: number;
      shot: OnlineShotPayload;
    }
  | {
      type: 'pos';
      from: OnlineSide;
      serverTimeMs: number;
      pos: OnlinePositionPayload;
    }
  | {
      type: 'pong';
      clientSendMs: number;
      serverTimeMs: number;
    }
  | {
      type: 'opponent_rtt';
      from: OnlineSide;
      rttMs: number;
    }
  | {
      type: 'score_update';
      serverTimeMs: number;
      score: OnlineScorePayload;
    }
  | {
      type: 'match_end';
      winner: OnlineSide;
      score: OnlineScorePayload;
    }
  | {
      type: 'opponent_disconnected';
      role: OnlineSide;
      graceMs: number;
      deadlineServerMs: number;
    }
  | {
      type: 'opponent_reconnected';
      role: OnlineSide;
    }
  | {
      type: 'state_snapshot';
      room: RoomStatePayload;
      score: OnlineScorePayload | null;
      serverTimeMs: number;
    }
  | {
      type: 'match_forfeit';
      winnerRole: OnlineSide;
      reason: 'opponent_disconnect_timeout' | 'opponent_left';
      score: OnlineScorePayload | null;
    }
  | {
      type: 'error';
      code:
        | 'BAD_REQUEST'
        | 'ROOM_FULL'
        | 'ROOM_NOT_FOUND'
        | 'FORBIDDEN'
        | 'INVALID_SHOT'
        | 'RATE_LIMITED'
        | 'INVALID_ROOM_CODE';
      message: string;
    };

export const MAX_MESSAGE_BYTES = 4096;
export const MAX_SPECTATORS = 6;
export const DEFAULT_DISCONNECT_GRACE_MS = 10_000;

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}

export function isValidRoomCode(raw: string): boolean {
  if (typeof raw !== 'string' || raw.length !== ROOM_CODE_LENGTH) return false;
  for (let i = 0; i < raw.length; i++) {
    if (!ROOM_CODE_ALPHABET.includes(raw[i])) return false;
  }
  return true;
}

export function generateRoomCode(): string {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

export function generateReconnectToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function sanitizePlayerName(raw: unknown, fallback = '挑戰者'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().replace(/[\r\n\t<>]/g, '').slice(0, 18);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function sanitizeMatchConfig(raw?: Partial<OnlineMatchConfig>): OnlineMatchConfig {
  const pts = raw?.pointsPerSet;
  const pointsPerSet: 11 | 15 | 21 = pts === 11 || pts === 15 || pts === 21 ? pts : 11;
  const bestOf: 1 | 3 = raw?.bestOf === 3 ? 3 : 1;
  return { pointsPerSet, bestOf };
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function isValidScorePayload(raw: unknown): raw is OnlineScorePayload {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (!isFiniteNumber(s.hostScore) || !Number.isInteger(s.hostScore) || s.hostScore < 0 || s.hostScore > 30) {
    return false;
  }
  if (!isFiniteNumber(s.guestScore) || !Number.isInteger(s.guestScore) || s.guestScore < 0 || s.guestScore > 30) {
    return false;
  }
  if (!isFiniteNumber(s.hostSets) || !Number.isInteger(s.hostSets) || s.hostSets < 0 || s.hostSets > 3) {
    return false;
  }
  if (!isFiniteNumber(s.guestSets) || !Number.isInteger(s.guestSets) || s.guestSets < 0 || s.guestSets > 3) {
    return false;
  }
  if (s.server !== 'host' && s.server !== 'guest') return false;
  if (typeof s.matchOver !== 'boolean') return false;
  if (s.matchWinner !== null && s.matchWinner !== 'host' && s.matchWinner !== 'guest') return false;
  if (!Array.isArray(s.setHistory) || s.setHistory.length > 5) return false;
  return true;
}

export function validateShotEvent(
  raw: unknown,
  role: OnlineSide
): { ok: true; shot: OnlineShotPayload } | { ok: false; reason: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, reason: 'shot payload must be an object' };
  }
  const s = raw as Record<string, unknown>;
  if (!isFiniteNumber(s.seq) || !Number.isInteger(s.seq) || s.seq < 0 || s.seq > 1_000_000) {
    return { ok: false, reason: 'invalid seq' };
  }
  if (!isFiniteNumber(s.clientTimeMs)) {
    return { ok: false, reason: 'invalid clientTimeMs' };
  }
  if (typeof s.shotType !== 'string' || !(ALLOWED_SHOT_TYPES as readonly string[]).includes(s.shotType)) {
    return { ok: false, reason: 'invalid shotType' };
  }
  if (!Array.isArray(s.origin) || s.origin.length !== 3 || !s.origin.every(isFiniteNumber)) {
    return { ok: false, reason: 'invalid origin' };
  }
  if (!Array.isArray(s.velocity) || s.velocity.length !== 3 || !s.velocity.every(isFiniteNumber)) {
    return { ok: false, reason: 'invalid velocity' };
  }
  if (!isFiniteNumber(s.targetX) || !isFiniteNumber(s.targetZ)) {
    return { ok: false, reason: 'invalid target' };
  }
  if (!isFiniteNumber(s.seed) || !Number.isInteger(s.seed) || s.seed < 0 || s.seed > 2_147_483_647) {
    return { ok: false, reason: 'invalid seed' };
  }
  if (typeof s.isServe !== 'boolean') {
    return { ok: false, reason: 'invalid isServe' };
  }

  const [ox, oy, oz] = s.origin as [number, number, number];
  const [vx, vy, vz] = s.velocity as [number, number, number];
  const speed = Math.hypot(vx, vy, vz);
  if (speed < 1.0 || speed > 125.0) {
    return { ok: false, reason: `speed out of range: ${speed.toFixed(1)} m/s` };
  }
  if (Math.abs(ox) > 4.2 || oy < 0.05 || oy > 4.2 || Math.abs(oz) > 8.2) {
    return { ok: false, reason: 'origin outside court bounds' };
  }
  // Canonical court coordinates: host defends z >= 0, guest defends z <= 0
  if (role === 'host' && oz < -0.45) {
    return { ok: false, reason: 'host shot origin on guest half' };
  }
  if (role === 'guest' && oz > 0.45) {
    return { ok: false, reason: 'guest shot origin on host half' };
  }

  return {
    ok: true,
    shot: {
      seq: s.seq,
      clientTimeMs: s.clientTimeMs,
      shotType: s.shotType as WireShotType,
      origin: [ox, oy, oz],
      velocity: [vx, vy, vz],
      targetX: s.targetX,
      targetZ: s.targetZ,
      seed: s.seed,
      isServe: s.isServe,
    },
  };
}

export function isValidPositionPayload(raw: unknown): raw is OnlinePositionPayload {
  if (!raw || typeof raw !== 'object') return false;
  const p = raw as Record<string, unknown>;
  if (!isFiniteNumber(p.x) || !isFiniteNumber(p.z) || !isFiniteNumber(p.vx) || !isFiniteNumber(p.vz)) {
    return false;
  }
  if (Math.abs(p.x) > 8 || Math.abs(p.z) > 12 || Math.abs(p.vx) > 20 || Math.abs(p.vz) > 20) {
    return false;
  }
  if (p.action !== undefined && (typeof p.action !== 'string' || p.action.length > 32)) {
    return false;
  }
  return true;
}

export function parseClientMessage(raw: string): ClientToServerMessage | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_MESSAGE_BYTES) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.type !== 'string') return null;
  return obj as ClientToServerMessage;
}

export type RateLimitVerdict = 'ok' | 'drop' | 'rate_limited' | 'flood';

/**
 * Per-socket sliding-window rate limiter protecting the Durable Object relay from
 * spam, impossible shot frequencies, and message floods.
 */
export class RateLimiter {
  private msgTimestamps: number[] = [];
  private posTimestamps: number[] = [];
  private lastShotMs = -Infinity;

  public check(type: string, nowMs: number = Date.now()): RateLimitVerdict {
    const windowStart = nowMs - 1000;
    while (this.msgTimestamps.length > 0 && this.msgTimestamps[0] < windowStart) {
      this.msgTimestamps.shift();
    }
    this.msgTimestamps.push(nowMs);

    if (this.msgTimestamps.length > 150) {
      return 'flood';
    }
    if (this.msgTimestamps.length > 60) {
      return type === 'pos' ? 'drop' : 'rate_limited';
    }

    if (type === 'shot_event') {
      if (nowMs - this.lastShotMs < 220) {
        return 'rate_limited';
      }
      this.lastShotMs = nowMs;
    } else if (type === 'pos') {
      while (this.posTimestamps.length > 0 && this.posTimestamps[0] < windowStart) {
        this.posTimestamps.shift();
      }
      if (this.posTimestamps.length >= 35) {
        return 'drop';
      }
      this.posTimestamps.push(nowMs);
    }

    return 'ok';
  }
}
