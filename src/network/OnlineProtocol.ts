import { ShotType } from '../constants/court';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;
/** Public relay (Cloudflare Workers, deployed from server/ by GitHub Actions). */
export const PRODUCTION_ONLINE_SERVER_URL = 'wss://shuttle-lab-relay.alex-2020-kellen.workers.dev';
/** `npm run dev` in server/ (wrangler dev). */
export const LOCAL_ONLINE_SERVER_URL = 'ws://localhost:8787';

function isLocalDevPage(): boolean {
  try {
    const host = typeof location !== 'undefined' ? location.hostname : '';
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

/** Local dev pages talk to wrangler dev; everything else (GitHub Pages, previews) uses the public relay. */
export const DEFAULT_ONLINE_SERVER_URL = isLocalDevPage() ? LOCAL_ONLINE_SERVER_URL : PRODUCTION_ONLINE_SERVER_URL;

/**
 * Resolve a saved server URL. Older saves stored the local default even when the player never chose it;
 * outside a local dev page that value can never work, so it falls back to the public relay.
 */
export function resolveOnlineServerUrl(saved: unknown): string {
  if (typeof saved !== 'string' || !saved.trim()) return DEFAULT_ONLINE_SERVER_URL;
  const trimmed = saved.trim();
  if (trimmed === LOCAL_ONLINE_SERVER_URL && !isLocalDevPage()) return DEFAULT_ONLINE_SERVER_URL;
  return trimmed;
}

export type OnlineRole = 'host' | 'guest' | 'spectator';
export type OnlineSide = 'host' | 'guest';
export type OnlineRoomPhase = 'WAITING' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';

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
  shotType: ShotType;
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

/**
 * Normalize a user-supplied server URL into a clean WebSocket origin (`ws://host:port` or `wss://host`).
 */
export function normalizeServerUrl(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_ONLINE_SERVER_URL;
  if (trimmed.startsWith('ws://') || trimmed.startsWith('wss://')) return trimmed;
  if (trimmed.startsWith('https://')) return `wss://${trimmed.slice(8)}`;
  if (trimmed.startsWith('http://')) return `ws://${trimmed.slice(7)}`;
  return `ws://${trimmed}`;
}

export function wsOriginToHttpOrigin(wsOrigin: string): string {
  const norm = normalizeServerUrl(wsOrigin);
  if (norm.startsWith('wss://')) return `https://${norm.slice(6)}`;
  if (norm.startsWith('ws://')) return `http://${norm.slice(5)}`;
  return norm;
}

/**
 * Canonical coordinate helpers:
 * Host defends z >= 0 (local == canonical).
 * Guest is rotated 180° around Y-axis: (x, y, z) <-> (-x, y, -z).
 * Note: ShuttlePhysics SLICE_DROP Magnus drift (`player ? -0.45 : +0.45`)
 * is exact anti-symmetric under 180° Y-rotation, preserving trajectory parity!
 */
export function toCanonicalPos(
  pos: [number, number, number],
  role: OnlineSide
): [number, number, number] {
  return role === 'host' ? [pos[0], pos[1], pos[2]] : [-pos[0], pos[1], -pos[2]];
}

export function fromCanonicalPos(
  pos: [number, number, number],
  role: OnlineSide
): [number, number, number] {
  return role === 'host' ? [pos[0], pos[1], pos[2]] : [-pos[0], pos[1], -pos[2]];
}

export function toCanonicalVel(
  vel: [number, number, number],
  role: OnlineSide
): [number, number, number] {
  return role === 'host' ? [vel[0], vel[1], vel[2]] : [-vel[0], vel[1], -vel[2]];
}

export function fromCanonicalVel(
  vel: [number, number, number],
  role: OnlineSide
): [number, number, number] {
  return role === 'host' ? [vel[0], vel[1], vel[2]] : [-vel[0], vel[1], -vel[2]];
}

export function toCanonicalXZ(x: number, z: number, role: OnlineSide): [number, number] {
  return role === 'host' ? [x, z] : [-x, -z];
}

export function fromCanonicalXZ(x: number, z: number, role: OnlineSide): [number, number] {
  return role === 'host' ? [x, z] : [-x, -z];
}
