import { DurableObject } from 'cloudflare:workers';
import {
  DEFAULT_DISCONNECT_GRACE_MS,
  MAX_SPECTATORS,
  OnlineMatchConfig,
  OnlineRole,
  OnlineRoomPhase,
  OnlineScorePayload,
  OnlineSide,
  RateLimiter,
  RoomStatePayload,
  ServerToClientMessage,
  isValidPositionPayload,
  isValidScorePayload,
  parseClientMessage,
  sanitizeMatchConfig,
  sanitizePlayerName,
  generateReconnectToken,
  validateShotEvent,
} from './protocol';

export interface Env {
  ROOMS: DurableObjectNamespace<BadmintonRoom>;
}

interface StoredPlayerSlot {
  name: string;
  ready: boolean;
  connected: boolean;
  rttMs: number;
  reconnectToken: string;
  disconnectedAtMs: number | null;
}

interface StoredRoomState {
  roomCode: string;
  phase: OnlineRoomPhase;
  config: OnlineMatchConfig;
  host: StoredPlayerSlot | null;
  guest: StoredPlayerSlot | null;
  latestScore: OnlineScorePayload | null;
  graceMs: number;
}

interface SocketAttachment {
  role: OnlineRole;
  name: string;
}

const STORAGE_KEY = 'room_state';

function createInitialRoom(roomCode: string): StoredRoomState {
  return {
    roomCode,
    phase: 'WAITING',
    config: { pointsPerSet: 11, bestOf: 1 },
    host: null,
    guest: null,
    latestScore: null,
    graceMs: DEFAULT_DISCONNECT_GRACE_MS,
  };
}

export class BadmintonRoom extends DurableObject<Env> {
  private state: StoredRoomState = createInitialRoom('');
  private limiters = new Map<WebSocket, RateLimiter>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<StoredRoomState>(STORAGE_KEY);
      if (saved) {
        this.state = saved;
      }
    });
  }

  private async persist(): Promise<void> {
    await this.ctx.storage.put(STORAGE_KEY, this.state);
  }

  private getAttachment(ws: WebSocket): SocketAttachment | null {
    try {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      return att && att.role ? att : null;
    } catch {
      return null;
    }
  }

  private setAttachment(ws: WebSocket, att: SocketAttachment): void {
    try {
      ws.serializeAttachment(att);
    } catch {
      // ignore in case socket already closed
    }
  }

  private countSpectators(): number {
    let n = 0;
    for (const ws of this.ctx.getWebSockets()) {
      if (this.getAttachment(ws)?.role === 'spectator') n++;
    }
    return n;
  }

  private toPublicRoom(): RoomStatePayload {
    return {
      roomCode: this.state.roomCode,
      phase: this.state.phase,
      config: this.state.config,
      host: this.state.host
        ? {
            name: this.state.host.name,
            ready: this.state.host.ready,
            connected: this.state.host.connected,
            rttMs: this.state.host.rttMs,
          }
        : null,
      guest: this.state.guest
        ? {
            name: this.state.guest.name,
            ready: this.state.guest.ready,
            connected: this.state.guest.connected,
            rttMs: this.state.guest.rttMs,
          }
        : null,
      spectatorCount: this.countSpectators(),
    };
  }

  private send(ws: WebSocket, msg: ServerToClientMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket closed or errored
    }
  }

  private broadcast(msg: ServerToClientMessage, exclude?: WebSocket): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (exclude && ws === exclude) continue;
      try {
        ws.send(raw);
      } catch {
        // Ignore broken sockets
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const upgradeHeader = request.headers.get('Upgrade');
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
      return new Response(JSON.stringify({ ok: true, room: this.toPublicRoom() }), {
        headers: { 'content-type': 'application/json' },
      });
    }

    const url = new URL(request.url);
    const codeParam = url.pathname.split('/').pop() ?? '';
    if (!this.state.roomCode && codeParam) {
      this.state.roomCode = codeParam.toUpperCase();
    }
    const graceParam = Number(url.searchParams.get('graceMs'));
    if (Number.isFinite(graceParam) && graceParam >= 500 && graceParam <= 15_000) {
      this.state.graceMs = Math.round(graceParam);
    }
    await this.persist();

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
    const msg = parseClientMessage(raw);
    if (!msg) {
      this.send(ws, { type: 'error', code: 'BAD_REQUEST', message: 'Invalid message format' });
      return;
    }

    let limiter = this.limiters.get(ws);
    if (!limiter) {
      limiter = new RateLimiter();
      this.limiters.set(ws, limiter);
    }
    const rl = limiter.check(msg.type);
    if (rl === 'flood') {
      this.send(ws, { type: 'error', code: 'RATE_LIMITED', message: '訊息過於頻繁，已中斷連線' });
      try {
        ws.close(1008, 'Flood detected');
      } catch {
        // ignore
      }
      this.limiters.delete(ws);
      return;
    }
    if (rl === 'drop') return;
    if (rl === 'rate_limited') {
      this.send(ws, { type: 'error', code: 'RATE_LIMITED', message: '操作過快，請稍候' });
      return;
    }

    const att = this.getAttachment(ws);

    switch (msg.type) {
      case 'create': {
        const name = sanitizePlayerName(msg.playerName, '房主');
        if (this.state.host && this.state.host.connected) {
          this.send(ws, { type: 'error', code: 'ROOM_FULL', message: '房間已存在房主' });
          return;
        }
        const token = generateReconnectToken();
        this.state.config = sanitizeMatchConfig(msg.config);
        this.state.phase = 'WAITING';
        this.state.latestScore = null;
        this.state.host = {
          name,
          ready: false,
          connected: true,
          rttMs: 0,
          reconnectToken: token,
          disconnectedAtMs: null,
        };
        this.state.guest = null;
        this.setAttachment(ws, { role: 'host', name });
        await this.persist();
        this.send(ws, {
          type: 'joined',
          role: 'host',
          roomCode: this.state.roomCode,
          reconnectToken: token,
          room: this.toPublicRoom(),
        });
        this.broadcast({ type: 'room_state', room: this.toPublicRoom() }, ws);
        return;
      }

      case 'join': {
        const name = sanitizePlayerName(msg.playerName, '挑戰者');
        const tokenIn = typeof msg.reconnectToken === 'string' ? msg.reconnectToken : undefined;

        // Reconnect flow using preserved seat reconnectToken
        if (tokenIn) {
          const reconnectSide: OnlineSide | null =
            this.state.host && this.state.host.reconnectToken === tokenIn
              ? 'host'
              : this.state.guest && this.state.guest.reconnectToken === tokenIn
                ? 'guest'
                : null;
          if (reconnectSide) {
            const slot = reconnectSide === 'host' ? this.state.host! : this.state.guest!;
            const other = reconnectSide === 'host' ? this.state.guest : this.state.host;
            slot.connected = true;
            slot.disconnectedAtMs = null;
            this.setAttachment(ws, { role: reconnectSide, name: slot.name });

            // Cancel forfeit alarm if no player remains disconnected
            if (!other || other.connected) {
              await this.ctx.storage.deleteAlarm();
            }
            await this.persist();
            this.send(ws, {
              type: 'joined',
              role: reconnectSide,
              roomCode: this.state.roomCode,
              reconnectToken: tokenIn,
              room: this.toPublicRoom(),
            });
            this.send(ws, {
              type: 'state_snapshot',
              room: this.toPublicRoom(),
              score: this.state.latestScore,
              serverTimeMs: Date.now(),
            });
            this.broadcast({ type: 'opponent_reconnected', role: reconnectSide }, ws);
            this.broadcast({ type: 'room_state', room: this.toPublicRoom() }, ws);
            return;
          }
        }

        if (!this.state.host) {
          const token = generateReconnectToken();
          this.state.host = {
            name,
            ready: false,
            connected: true,
            rttMs: 0,
            reconnectToken: token,
            disconnectedAtMs: null,
          };
          this.setAttachment(ws, { role: 'host', name });
          await this.persist();
          this.send(ws, {
            type: 'joined',
            role: 'host',
            roomCode: this.state.roomCode,
            reconnectToken: token,
            room: this.toPublicRoom(),
          });
          this.broadcast({ type: 'room_state', room: this.toPublicRoom() }, ws);
          return;
        }

        if (!this.state.guest || (!this.state.guest.connected && this.state.phase === 'WAITING')) {
          const token = generateReconnectToken();
          this.state.guest = {
            name,
            ready: false,
            connected: true,
            rttMs: 0,
            reconnectToken: token,
            disconnectedAtMs: null,
          };
          this.setAttachment(ws, { role: 'guest', name });
          await this.persist();
          this.send(ws, {
            type: 'joined',
            role: 'guest',
            roomCode: this.state.roomCode,
            reconnectToken: token,
            room: this.toPublicRoom(),
          });
          this.broadcast({ type: 'room_state', room: this.toPublicRoom() }, ws);
          return;
        }

        this.send(ws, { type: 'error', code: 'ROOM_FULL', message: '房間已滿（最多 2 名玩家）' });
        return;
      }

      case 'spectate': {
        if (this.countSpectators() >= MAX_SPECTATORS) {
          this.send(ws, { type: 'error', code: 'ROOM_FULL', message: '觀戰人數已滿' });
          return;
        }
        const name = sanitizePlayerName(msg.playerName, '觀戰者');
        this.setAttachment(ws, { role: 'spectator', name });
        this.send(ws, {
          type: 'joined',
          role: 'spectator',
          roomCode: this.state.roomCode,
          room: this.toPublicRoom(),
        });
        this.broadcast({ type: 'room_state', room: this.toPublicRoom() }, ws);
        return;
      }

      case 'ping': {
        if (typeof msg.clientSendMs === 'number' && Number.isFinite(msg.clientSendMs)) {
          this.send(ws, {
            type: 'pong',
            clientSendMs: msg.clientSendMs,
            serverTimeMs: Date.now(),
          });
        }
        return;
      }

      case 'rtt_report': {
        if (!att || att.role === 'spectator') return;
        const rtt = Number(msg.rttMs);
        if (!Number.isFinite(rtt) || rtt < 0 || rtt > 10_000) return;
        const slot = att.role === 'host' ? this.state.host : this.state.guest;
        if (slot) slot.rttMs = Math.round(rtt);
        this.broadcast({ type: 'opponent_rtt', from: att.role, rttMs: Math.round(rtt) }, ws);
        return;
      }

      case 'ready': {
        if (!att || att.role === 'spectator') {
          this.send(ws, { type: 'error', code: 'FORBIDDEN', message: '觀戰者無法準備開戰' });
          return;
        }
        const slot = att.role === 'host' ? this.state.host : this.state.guest;
        if (!slot) return;
        slot.ready = Boolean(msg.ready);

        if (
          this.state.phase === 'WAITING' &&
          this.state.host?.ready &&
          this.state.host.connected &&
          this.state.guest?.ready &&
          this.state.guest.connected
        ) {
          this.state.phase = 'PLAYING';
          this.state.latestScore = {
            hostScore: 0,
            guestScore: 0,
            hostSets: 0,
            guestSets: 0,
            server: 'host',
            setHistory: [],
            matchOver: false,
            matchWinner: null,
          };
          await this.persist();
          this.broadcast({ type: 'room_state', room: this.toPublicRoom() });
          this.broadcast({
            type: 'countdown',
            countdownSec: 3,
            startAtServerMs: Date.now() + 3000,
            config: this.state.config,
          });
        } else {
          await this.persist();
          this.broadcast({ type: 'room_state', room: this.toPublicRoom() });
        }
        return;
      }

      case 'shot_event': {
        if (!att || att.role === 'spectator') {
          this.send(ws, { type: 'error', code: 'FORBIDDEN', message: '觀戰者無法擊球' });
          return;
        }
        const checked = validateShotEvent(msg.shot, att.role);
        if (!checked.ok) {
          this.send(ws, { type: 'error', code: 'INVALID_SHOT', message: checked.reason });
          return;
        }
        this.broadcast(
          {
            type: 'shot_event',
            from: att.role,
            serverTimeMs: Date.now(),
            shot: checked.shot,
          },
          ws
        );
        return;
      }

      case 'pos': {
        if (!att || att.role === 'spectator') return;
        if (!isValidPositionPayload(msg.pos)) return;
        this.broadcast(
          {
            type: 'pos',
            from: att.role,
            serverTimeMs: Date.now(),
            pos: msg.pos,
          },
          ws
        );
        return;
      }

      case 'score_update': {
        if (!att || att.role !== 'host') {
          this.send(ws, { type: 'error', code: 'FORBIDDEN', message: '只有房主可以更新比分' });
          return;
        }
        if (!isValidScorePayload(msg.score)) {
          this.send(ws, { type: 'error', code: 'BAD_REQUEST', message: 'Invalid score payload' });
          return;
        }
        this.state.latestScore = msg.score;
        if (msg.score.matchOver) {
          this.state.phase = 'FINISHED';
        }
        await this.persist();
        this.broadcast({
          type: 'score_update',
          serverTimeMs: Date.now(),
          score: msg.score,
        });
        return;
      }

      case 'match_end': {
        if (!att || att.role !== 'host') {
          this.send(ws, { type: 'error', code: 'FORBIDDEN', message: '只有房主可以結束比賽' });
          return;
        }
        if (!isValidScorePayload(msg.score) || (msg.winner !== 'host' && msg.winner !== 'guest')) {
          this.send(ws, { type: 'error', code: 'BAD_REQUEST', message: 'Invalid match_end payload' });
          return;
        }
        this.state.latestScore = msg.score;
        this.state.phase = 'FINISHED';
        await this.persist();
        this.broadcast({
          type: 'match_end',
          winner: msg.winner,
          score: msg.score,
        });
        return;
      }

      case 'leave': {
        await this.handleDisconnect(ws, true);
        try {
          ws.close(1000, 'Client left');
        } catch {
          // ignore
        }
        return;
      }
    }
  }

  private async handleDisconnect(ws: WebSocket, explicitLeave: boolean): Promise<void> {
    this.limiters.delete(ws);
    const att = this.getAttachment(ws);
    if (!att) return;
    if (att.role === 'spectator') {
      this.broadcast({ type: 'room_state', room: this.toPublicRoom() });
      return;
    }

    const side: OnlineSide = att.role;
    const slot = side === 'host' ? this.state.host : this.state.guest;
    if (!slot) return;

    const now = Date.now();
    slot.connected = false;
    slot.ready = false;
    slot.disconnectedAtMs = now;

    if (explicitLeave && this.state.phase === 'WAITING') {
      if (side === 'host') this.state.host = null;
      else this.state.guest = null;
      await this.persist();
      this.broadcast({ type: 'room_state', room: this.toPublicRoom() }, ws);
      return;
    }

    if (this.state.phase === 'PLAYING' || this.state.phase === 'COUNTDOWN') {
      const winnerRole: OnlineSide = side === 'host' ? 'guest' : 'host';
      if (explicitLeave) {
        this.state.phase = 'FINISHED';
        if (this.state.latestScore) {
          this.state.latestScore = {
            ...this.state.latestScore,
            reason: 'forfeit',
            lastPointWinner: winnerRole,
            matchOver: true,
            matchWinner: winnerRole,
          };
        }
        await this.ctx.storage.deleteAlarm();
        await this.persist();
        this.broadcast(
          {
            type: 'match_forfeit',
            winnerRole,
            reason: 'opponent_left',
            score: this.state.latestScore,
          },
          ws
        );
        return;
      }

      // Unexpected disconnect: preserve seat & start 10s grace timer
      const deadlineServerMs = now + this.state.graceMs;
      await this.persist();
      await this.ctx.storage.setAlarm(deadlineServerMs);
      this.broadcast(
        {
          type: 'opponent_disconnected',
          role: side,
          graceMs: this.state.graceMs,
          deadlineServerMs,
        },
        ws
      );
      this.broadcast({ type: 'room_state', room: this.toPublicRoom() }, ws);
      return;
    }

    await this.persist();
    this.broadcast({ type: 'room_state', room: this.toPublicRoom() }, ws);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws, false);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws, false);
  }

  async alarm(): Promise<void> {
    if (this.state.phase !== 'PLAYING' && this.state.phase !== 'COUNTDOWN') return;
    const now = Date.now();
    const host = this.state.host;
    const guest = this.state.guest;
    const hostTimedOut = host !== null && !host.connected && host.disconnectedAtMs !== null && now - host.disconnectedAtMs >= this.state.graceMs - 100;
    const guestTimedOut = guest !== null && !guest.connected && guest.disconnectedAtMs !== null && now - guest.disconnectedAtMs >= this.state.graceMs - 100;

    if (!hostTimedOut && !guestTimedOut) return;

    this.state.phase = 'FINISHED';
    if (hostTimedOut && guestTimedOut) {
      await this.persist();
      return;
    }

    const winnerRole: OnlineSide = hostTimedOut ? 'guest' : 'host';
    if (this.state.latestScore) {
      this.state.latestScore = {
        ...this.state.latestScore,
        reason: 'forfeit',
        lastPointWinner: winnerRole,
        matchOver: true,
        matchWinner: winnerRole,
      };
    }
    await this.persist();
    this.broadcast({
      type: 'match_forfeit',
      winnerRole,
      reason: 'opponent_disconnect_timeout',
      score: this.state.latestScore,
    });
  }
}
