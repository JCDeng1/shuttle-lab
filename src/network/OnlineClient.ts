import { ClockSyncEstimator } from './ClockSync';
import {
  DEFAULT_ONLINE_SERVER_URL,
  OnlineMatchConfig,
  OnlinePositionPayload,
  OnlineRole,
  OnlineScorePayload,
  OnlineShotPayload,
  OnlineSide,
  RoomStatePayload,
  ServerToClientMessage,
  normalizeRoomCode,
  normalizeServerUrl,
  wsOriginToHttpOrigin,
} from './OnlineProtocol';

export interface OnlineClientCallbacks {
  onJoined?: (role: OnlineRole, roomCode: string, room: RoomStatePayload) => void;
  onRoomState?: (room: RoomStatePayload) => void;
  onCountdown?: (countdownSec: number, startAtServerMs: number, config: OnlineMatchConfig) => void;
  onRemoteShot?: (from: OnlineSide, serverTimeMs: number, shot: OnlineShotPayload) => void;
  onRemotePosition?: (from: OnlineSide, serverTimeMs: number, pos: OnlinePositionPayload) => void;
  onScoreUpdate?: (serverTimeMs: number, score: OnlineScorePayload) => void;
  onMatchEnd?: (winner: OnlineSide, score: OnlineScorePayload) => void;
  onLatencyUpdate?: (selfRttMs: number, opponentRttMs: number) => void;
  onOpponentDisconnected?: (role: OnlineSide, graceMs: number, deadlineServerMs: number) => void;
  onOpponentReconnected?: (role: OnlineSide) => void;
  onStateSnapshot?: (room: RoomStatePayload, score: OnlineScorePayload | null, serverTimeMs: number) => void;
  onMatchForfeit?: (
    winnerRole: OnlineSide,
    reason: 'opponent_disconnect_timeout' | 'opponent_left',
    score: OnlineScorePayload | null
  ) => void;
  onReconnectStatus?: (reconnecting: boolean, remainingMs: number) => void;
  onError?: (code: string, message: string) => void;
  onClose?: (intentional: boolean) => void;
}

export class OnlineClient {
  public readonly clock = new ClockSyncEstimator();
  public serverUrl: string = DEFAULT_ONLINE_SERVER_URL;
  public roomCode: string | null = null;
  public role: OnlineRole | null = null;
  public reconnectToken: string | null = null;
  public currentRoom: RoomStatePayload | null = null;
  public callbacks: OnlineClientCallbacks = {};

  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private rttReportTimer: number | null = null;
  private posSendAccum = 0;
  private intentionalClose = false;
  private shotSeq = 0;
  private lastPlayerName = '挑戰者';

  // Auto-reconnect state (Commit 3 expands UI feedback cleanly)
  private reconnectTimer: number | null = null;
  private reconnectDeadlineMs = 0;

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public isPlayer(): boolean {
    return this.role === 'host' || this.role === 'guest';
  }

  public setServerUrl(raw: string): string {
    this.serverUrl = normalizeServerUrl(raw);
    return this.serverUrl;
  }

  public async requestNewRoomCode(): Promise<string> {
    const httpOrigin = wsOriginToHttpOrigin(this.serverUrl);
    const res = await fetch(`${httpOrigin}/api/rooms`, { method: 'POST' });
    if (!res.ok) {
      throw new Error(`無法建立房間 (${res.status})`);
    }
    const data = (await res.json()) as { roomCode?: string };
    const code = normalizeRoomCode(data.roomCode ?? '');
    if (code.length !== 5) {
      throw new Error('伺服器回傳的房間碼格式錯誤');
    }
    return code;
  }

  public async createRoom(playerName: string, config: OnlineMatchConfig): Promise<string> {
    this.lastPlayerName = playerName;
    const code = await this.requestNewRoomCode();
    await this.openSocket(code, () => {
      this.sendRaw({ type: 'create', playerName, config });
    });
    return code;
  }

  public async joinRoom(roomCode: string, playerName: string, reconnectToken?: string): Promise<void> {
    const code = normalizeRoomCode(roomCode);
    this.lastPlayerName = playerName;
    await this.openSocket(code, () => {
      this.sendRaw({ type: 'join', playerName, reconnectToken });
    });
  }

  public async spectateRoom(roomCode: string, playerName: string): Promise<void> {
    const code = normalizeRoomCode(roomCode);
    this.lastPlayerName = playerName;
    await this.openSocket(code, () => {
      this.sendRaw({ type: 'spectate', playerName });
    });
  }

  private openSocket(roomCode: string, onOpen: () => void): Promise<void> {
    this.cleanupTimers();
    this.intentionalClose = false;
    if (this.ws) {
      try {
        this.ws.close(1000, 'Reopening');
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.roomCode = roomCode;
    const wsUrl = `${normalizeServerUrl(this.serverUrl)}/ws/${roomCode}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch (err) {
        reject(err);
        return;
      }
      this.ws = ws;

      ws.addEventListener('open', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
        this.startHeartbeats();
        onOpen();
      });

      ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return;
        this.handleMessage(ev.data);
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          reject(new Error('無法連線至聯機伺服器，請確認本機 wrangler dev 是否已啟動'));
        }
      });

      ws.addEventListener('close', () => {
        this.stopHeartbeats();
        this.ws = null;
        if (this.intentionalClose) {
          this.callbacks.onClose?.(true);
          return;
        }
        this.callbacks.onClose?.(false);
        this.maybeScheduleReconnect();
      });
    });
  }

  private startHeartbeats(): void {
    this.stopHeartbeats();
    this.sendPing();
    this.pingTimer = window.setInterval(() => this.sendPing(), 1000);
    this.rttReportTimer = window.setInterval(() => {
      if (this.isConnected() && this.isPlayer()) {
        this.sendRaw({ type: 'rtt_report', rttMs: this.clock.getRttMs() });
      }
    }, 2000);
  }

  private stopHeartbeats(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.rttReportTimer !== null) {
      window.clearInterval(this.rttReportTimer);
      this.rttReportTimer = null;
    }
  }

  private cleanupTimers(): void {
    this.stopHeartbeats();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private maybeScheduleReconnect(): void {
    if (!this.roomCode || !this.reconnectToken || !this.isPlayer()) return;
    if (!this.currentRoom || (this.currentRoom.phase !== 'PLAYING' && this.currentRoom.phase !== 'COUNTDOWN')) {
      return;
    }
    const now = Date.now();
    if (this.reconnectDeadlineMs === 0) {
      this.reconnectDeadlineMs = now + 10_000;
    }
    const remaining = this.reconnectDeadlineMs - now;
    if (remaining <= 0) {
      this.reconnectDeadlineMs = 0;
      this.callbacks.onReconnectStatus?.(false, 0);
      return;
    }
    this.callbacks.onReconnectStatus?.(true, remaining);
    const code = this.roomCode;
    const token = this.reconnectToken;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.intentionalClose || this.isConnected()) return;
      this.joinRoom(code, this.lastPlayerName, token).catch(() => {
        this.maybeScheduleReconnect();
      });
    }, 1000);
  }

  private sendPing(): void {
    if (!this.isConnected()) return;
    this.sendRaw({ type: 'ping', clientSendMs: Date.now() });
  }

  private handleMessage(raw: string): void {
    let msg: ServerToClientMessage;
    try {
      msg = JSON.parse(raw) as ServerToClientMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'joined':
        this.role = msg.role;
        this.roomCode = msg.roomCode;
        if (msg.reconnectToken) this.reconnectToken = msg.reconnectToken;
        this.currentRoom = msg.room;
        this.reconnectDeadlineMs = 0;
        this.callbacks.onReconnectStatus?.(false, 0);
        this.callbacks.onJoined?.(msg.role, msg.roomCode, msg.room);
        return;

      case 'room_state':
        this.currentRoom = msg.room;
        this.callbacks.onRoomState?.(msg.room);
        return;

      case 'countdown':
        if (this.currentRoom) this.currentRoom.phase = 'PLAYING';
        this.callbacks.onCountdown?.(msg.countdownSec, msg.startAtServerMs, msg.config);
        return;

      case 'shot_event':
        this.callbacks.onRemoteShot?.(msg.from, msg.serverTimeMs, msg.shot);
        return;

      case 'pos':
        this.callbacks.onRemotePosition?.(msg.from, msg.serverTimeMs, msg.pos);
        return;

      case 'pong':
        this.clock.recordPong(msg.clientSendMs, msg.serverTimeMs, Date.now());
        this.callbacks.onLatencyUpdate?.(this.clock.getRttMs(), this.clock.opponentRttMs);
        return;

      case 'opponent_rtt':
        if (msg.from !== this.role) {
          this.clock.opponentRttMs = Math.round(msg.rttMs);
          this.callbacks.onLatencyUpdate?.(this.clock.getRttMs(), this.clock.opponentRttMs);
        }
        return;

      case 'score_update':
        this.callbacks.onScoreUpdate?.(msg.serverTimeMs, msg.score);
        return;

      case 'match_end':
        if (this.currentRoom) this.currentRoom.phase = 'FINISHED';
        this.callbacks.onMatchEnd?.(msg.winner, msg.score);
        return;

      case 'opponent_disconnected':
        this.callbacks.onOpponentDisconnected?.(msg.role, msg.graceMs, msg.deadlineServerMs);
        return;

      case 'opponent_reconnected':
        this.callbacks.onOpponentReconnected?.(msg.role);
        return;

      case 'state_snapshot':
        this.currentRoom = msg.room;
        this.reconnectDeadlineMs = 0;
        this.callbacks.onReconnectStatus?.(false, 0);
        this.callbacks.onStateSnapshot?.(msg.room, msg.score, msg.serverTimeMs);
        return;

      case 'match_forfeit':
        if (this.currentRoom) this.currentRoom.phase = 'FINISHED';
        this.callbacks.onMatchForfeit?.(msg.winnerRole, msg.reason, msg.score);
        return;

      case 'error':
        this.callbacks.onError?.(msg.code, msg.message);
        return;
    }
  }

  private sendRaw(payload: unknown): void {
    if (!this.isConnected() || !this.ws) return;
    try {
      this.ws.send(JSON.stringify(payload));
    } catch {
      // ignore send errors
    }
  }

  public setReady(ready: boolean): void {
    this.sendRaw({ type: 'ready', ready });
  }

  public nextShotSeq(): number {
    this.shotSeq += 1;
    return this.shotSeq;
  }

  public sendShotEvent(shot: OnlineShotPayload): void {
    this.sendRaw({ type: 'shot_event', shot });
  }

  public tickSendPosition(dt: number, pos: OnlinePositionPayload): void {
    if (!this.isConnected() || !this.isPlayer()) return;
    this.posSendAccum += dt;
    if (this.posSendAccum < 0.05) return; // 20 Hz throttled position sync
    this.posSendAccum = 0;
    this.sendRaw({
      type: 'pos',
      pos,
      clientTimeMs: Date.now(),
    });
  }

  public sendScoreUpdate(score: OnlineScorePayload): void {
    if (this.role !== 'host') return;
    this.sendRaw({ type: 'score_update', score });
  }

  public sendMatchEnd(winner: OnlineSide, score: OnlineScorePayload): void {
    if (this.role !== 'host') return;
    this.sendRaw({ type: 'match_end', winner, score });
  }

  public disconnect(): void {
    this.intentionalClose = true;
    this.reconnectDeadlineMs = 0;
    this.cleanupTimers();
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.sendRaw({ type: 'leave' });
      }
      try {
        this.ws.close(1000, 'Client disconnected');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.roomCode = null;
    this.role = null;
    this.reconnectToken = null;
    this.currentRoom = null;
    this.clock.reset();
    this.callbacks.onReconnectStatus?.(false, 0);
  }
}
