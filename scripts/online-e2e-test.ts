import { spawn, execSync, ChildProcess } from 'node:child_process';
import * as path from 'node:path';
import * as THREE from 'three';
import { ShuttlePhysics } from '../src/physics/ShuttlePhysics';
import { ShotType } from '../src/constants/court';
import { ClockSyncEstimator } from '../src/network/ClockSync';
import {
  OnlineScorePayload,
  OnlineShotPayload,
  OnlineSide,
  ServerToClientMessage,
  fromCanonicalPos,
  fromCanonicalVel,
  isValidRoomCode,
  toCanonicalPos,
  toCanonicalVel,
} from '../src/network/OnlineProtocol';

const PORT = 8799;
// E2E_SERVER_URL=https://<relay>.workers.dev runs the same match against a deployed relay
// instead of a local `wrangler dev`.
const REMOTE = (process.env.E2E_SERVER_URL || '').trim().replace(/\/+$/, '');
const HTTP_BASE = REMOTE ? REMOTE.replace(/^ws/, 'http') : `http://127.0.0.1:${PORT}`;
const WS_BASE = REMOTE ? HTTP_BASE.replace(/^http/, 'ws') : `ws://127.0.0.1:${PORT}`;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class HeadlessClient {
  public ws!: WebSocket;
  public role: OnlineSide | null = null;
  public reconnectToken: string | null = null;
  public clock = new ClockSyncEstimator();
  public score: OnlineScorePayload | null = null;
  public inbox: ServerToClientMessage[] = [];
  private waiters: Array<{
    pred: (m: ServerToClientMessage) => boolean;
    res: (m: ServerToClientMessage) => void;
    rej: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  public async connect(roomCode: string): Promise<void> {
    this.ws = new WebSocket(`${WS_BASE}/ws/${roomCode}`);
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data)) as ServerToClientMessage;
      if (m.type === 'pong') {
        this.clock.recordPong(m.clientSendMs, m.serverTimeMs, Date.now());
      } else if (m.type === 'joined') {
        this.role = m.role as OnlineSide;
        if (m.reconnectToken) this.reconnectToken = m.reconnectToken;
      } else if (m.type === 'score_update' || m.type === 'match_end') {
        this.score = m.score;
      } else if (m.type === 'state_snapshot' && m.score) {
        this.score = m.score;
      }

      const idx = this.waiters.findIndex((w) => w.pred(m));
      if (idx >= 0) {
        const w = this.waiters.splice(idx, 1)[0];
        clearTimeout(w.timer);
        w.res(m);
      } else {
        this.inbox.push(m);
      }
    });
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('WS open timeout')), 5000);
      this.ws.addEventListener('open', () => { clearTimeout(t); res(); }, { once: true });
      this.ws.addEventListener('error', () => { clearTimeout(t); rej(new Error('WS error')); }, { once: true });
    });
  }

  public send(payload: unknown): void {
    this.ws.send(JSON.stringify(payload));
  }

  public waitFor<T extends ServerToClientMessage>(
    pred: (m: ServerToClientMessage) => m is T,
    timeoutMs?: number,
    label?: string
  ): Promise<T>;
  public waitFor(
    pred: (m: ServerToClientMessage) => boolean,
    timeoutMs?: number,
    label?: string
  ): Promise<ServerToClientMessage>;
  public waitFor(
    pred: (m: ServerToClientMessage) => boolean,
    timeoutMs = 5000,
    label = 'message'
  ): Promise<ServerToClientMessage> {
    const existingIdx = this.inbox.findIndex(pred);
    if (existingIdx >= 0) {
      return Promise.resolve(this.inbox.splice(existingIdx, 1)[0]);
    }
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        const wi = this.waiters.findIndex((w) => w.timer === timer);
        if (wi >= 0) this.waiters.splice(wi, 1);
        rej(new Error(`Timeout waiting for ${label} (${timeoutMs}ms). inbox=${JSON.stringify(this.inbox.slice(-5))}`));
      }, timeoutMs);
      this.waiters.push({ pred, res, rej, timer });
    });
  }

  public close(): void {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

async function waitForHealth(timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${HTTP_BASE}/health`);
      if (res.ok) return;
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error(REMOTE ? `Relay ${HTTP_BASE} is not healthy` : 'Local wrangler dev did not become healthy in time');
}

function killProcessTree(proc: ChildProcess): void {
  if (!proc.pid) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /PID ${proc.pid} /T /F`, { stdio: 'ignore' });
    } else {
      // Spawned detached with a shell: signal the whole process group so the
      // wrangler/workerd children exit too, not just the wrapper shell.
      try { process.kill(-proc.pid, 'SIGTERM'); } catch { proc.kill('SIGTERM'); }
    }
  } catch {
    // Already exited
  }
}

async function run(): Promise<void> {
  console.log('=== SHUTTLE LAB LOCAL ONLINE E2E TEST (11-PT MATCH) ===');
  const serverDir = path.resolve('server');
  const isWin = process.platform === 'win32';
  const srv: ChildProcess | null = REMOTE
    ? null
    : spawn(isWin ? 'npx.cmd' : 'npx', ['wrangler', 'dev', '--port', String(PORT)], {
        cwd: serverDir,
        shell: true,
        detached: !isWin,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
  let serverStderr = '';
  srv?.stderr?.on('data', (d) => { serverStderr += String(d); });

  const host = new HeadlessClient();
  const guest = new HeadlessClient();

  try {
    await waitForHealth();
    console.log(REMOTE ? `  - Remote relay healthy: ${HTTP_BASE}` : `  - Local wrangler dev ready on port ${PORT}`);

    // 1. Create room via REST
    const roomRes = await fetch(`${HTTP_BASE}/api/rooms`, { method: 'POST' });
    assert(roomRes.ok, `POST /api/rooms failed: ${roomRes.status}`);
    const { roomCode } = (await roomRes.json()) as { roomCode: string };
    assert(isValidRoomCode(roomCode), `Invalid roomCode: ${roomCode}`);
    console.log('  - Created room code:', roomCode);

    // 2. Connect Host & Guest
    await host.connect(roomCode);
    host.send({ type: 'create', playerName: '房主E2E', config: { pointsPerSet: 11, bestOf: 1 } });
    const hJoined = await host.waitFor((m) => m.type === 'joined');
    assert(hJoined.type === 'joined' && hJoined.role === 'host', 'Host role mismatch');

    await guest.connect(roomCode);
    guest.send({ type: 'join', playerName: '挑戰者E2E' });
    const gJoined = await guest.waitFor((m) => m.type === 'joined');
    assert(gJoined.type === 'joined' && gJoined.role === 'guest', 'Guest role mismatch');
    assert(Boolean(guest.reconnectToken), 'Missing guest reconnectToken');

    // 3. Clock sync ping/pong
    host.send({ type: 'ping', clientSendMs: Date.now() });
    await host.waitFor((m) => m.type === 'pong');
    guest.send({ type: 'ping', clientSendMs: Date.now() });
    await guest.waitFor((m) => m.type === 'pong');
    console.log(`  - Clock sync OK (host rtt=${host.clock.getRttMs()}ms, guest rtt=${guest.clock.getRttMs()}ms)`);

    // 4. Live anti-cheat checks
    host.send({
      type: 'shot_event',
      shot: {
        seq: 999,
        clientTimeMs: Date.now(),
        shotType: 'SMASH',
        origin: [0, 2.2, 3.5],
        velocity: [0, -1, -200],
        targetX: 0,
        targetZ: -4.0,
        seed: 7,
        isServe: false,
      },
    });
    const cheatShotErr = await host.waitFor((m) => m.type === 'error');
    assert(cheatShotErr.type === 'error' && cheatShotErr.code === 'INVALID_SHOT', `Expected INVALID_SHOT, got ${JSON.stringify(cheatShotErr)}`);

    guest.send({
      type: 'score_update',
      score: {
        hostScore: 0, guestScore: 11, hostSets: 0, guestSets: 1,
        server: 'guest', setHistory: [], matchOver: true, matchWinner: 'guest',
      },
    });
    const cheatScoreErr = await guest.waitFor((m) => m.type === 'error');
    assert(cheatScoreErr.type === 'error' && cheatScoreErr.code === 'FORBIDDEN', `Expected FORBIDDEN, got ${JSON.stringify(cheatScoreErr)}`);
    console.log('  - Live anti-cheat verified (INVALID_SHOT & FORBIDDEN)');

    // Ensure >=250ms passes after anti-cheat test shot
    await sleep(260);

    // 5. Ready & Countdown
    host.send({ type: 'ready', ready: true });
    guest.send({ type: 'ready', ready: true });
    const hCd = await host.waitFor((m) => m.type === 'countdown');
    const gCd = await guest.waitFor((m) => m.type === 'countdown');
    assert(hCd.type === 'countdown' && gCd.type === 'countdown', 'Countdown missing');
    console.log('  - Both ready -> countdown received');

    // 6. Full 11-point match with deterministic shot parity + mid-match reconnect
    let hostScore = 0;
    let guestScore = 0;
    let server: OnlineSide = 'host';
    let shotSeq = 1;
    let maxTrajErrorM = 0;
    let reconnectTested = false;
    let totalShots = 0;

    // Seeded deterministic PRNG
    let rng = 20261220;
    const rand = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    };

    const shotCycle: ShotType[] = ['CLEAR', 'SLICE_DROP', 'SMASH', 'NET_SHOT', 'DRIVE'];
    const lastHitAt: Record<OnlineSide, number> = { host: 0, guest: 0 };

    while (true) {
      const winner: OnlineSide = (hostScore + guestScore) % 3 === 0 ? 'guest' : 'host';
      const rallyLen = 2 + Math.floor(rand() * 2); // 2 or 3 shots per rally
      let hitter: OnlineSide = server;

      for (let i = 0; i < rallyLen; i++) {
        const sender = hitter === 'host' ? host : guest;
        const receiver = hitter === 'host' ? guest : host;
        const receiverSide: OnlineSide = hitter === 'host' ? 'guest' : 'host';

        // Respect server 220ms per-player rate limit
        const sinceLast = Date.now() - lastHitAt[hitter];
        if (sinceLast < 245) await sleep(245 - sinceLast);

        const isServe = i === 0;
        const shotType: ShotType = isServe ? 'SERVE_LOW' : shotCycle[Math.floor(rand() * shotCycle.length)];
        const localOrigin = isServe
          ? new THREE.Vector3(0.7, 1.15, 2.8)
          : shotType === 'NET_SHOT'
            ? new THREE.Vector3((rand() - 0.5) * 1.4, 1.3, 1.2)
            : new THREE.Vector3((rand() - 0.5) * 2.0, 2.2, 4.2);
        const localTargetX = (rand() - 0.5) * 2.6;
        const localTargetZ = shotType === 'NET_SHOT' ? -1.0 : -4.8 + (rand() - 0.5) * 1.2;

        const solver = new ShuttlePhysics();
        const localVel = solver.solveLaunchVelocity({
          shotType,
          origin: localOrigin,
          targetX: localTargetX,
          targetZ: localTargetZ,
          hitter: 'player',
        });
        const seed = Math.floor(rand() * 1_000_000);
        const tumble = shotType === 'NET_SHOT' ? 0.65 : 0;

        const canOrigin = toCanonicalPos([localOrigin.x, localOrigin.y, localOrigin.z], hitter);
        const canVel = toCanonicalVel([localVel.x, localVel.y, localVel.z], hitter);

        const shotMsg: OnlineShotPayload = {
          seq: shotSeq++,
          clientTimeMs: Date.now(),
          shotType,
          origin: canOrigin,
          velocity: canVel,
          targetX: hitter === 'host' ? localTargetX : -localTargetX,
          targetZ: hitter === 'host' ? localTargetZ : -localTargetZ,
          seed,
          isServe,
        };

        lastHitAt[hitter] = Date.now();
        sender.send({ type: 'shot_event', shot: shotMsg });
        const relayed = await receiver.waitFor((m) => m.type === 'shot_event', 5000, `shot_event #${shotMsg.seq} (${shotType}) from ${hitter}`);
        assert(relayed.type === 'shot_event' && relayed.from === hitter, 'Relayed shot mismatch');

        // Simulate realistic 40..110ms network delivery delay + deterministic catch-up
        const synthDelaySec = (40 + Math.floor(rand() * 70)) / 1000;
        const simSender = new ShuttlePhysics();
        const simReceiver = new ShuttlePhysics();
        simSender.launch(localOrigin, localVel, 'player', shotType, tumble, seed);

        const rOrig = fromCanonicalPos(relayed.shot.origin, receiverSide);
        const rVel = fromCanonicalVel(relayed.shot.velocity, receiverSide);
        simReceiver.launch(
          new THREE.Vector3(...rOrig),
          new THREE.Vector3(...rVel),
          'ai',
          relayed.shot.shotType,
          tumble,
          relayed.shot.seed
        );

        let e = 0;
        while (e + 1 / 120 <= synthDelaySec + 1e-9) {
          simSender.update(1 / 120);
          e += 1 / 120;
        }
        if (synthDelaySec - e > 1e-6) simSender.update(synthDelaySec - e);
        simReceiver.advanceDeterministic(synthDelaySec);

        // Compare canonical 3D trajectories across flight until landing
        for (let f = 0; f < 180 && simSender.active && simReceiver.active; f++) {
          simSender.update(1 / 60);
          simReceiver.update(1 / 60);
          const sc = toCanonicalPos([simSender.pos.x, simSender.pos.y, simSender.pos.z], hitter);
          const rc = toCanonicalPos([simReceiver.pos.x, simReceiver.pos.y, simReceiver.pos.z], receiverSide);
          const err = Math.hypot(sc[0] - rc[0], sc[1] - rc[1], sc[2] - rc[2]);
          if (err > maxTrajErrorM) maxTrajErrorM = err;
        }

        totalShots++;
        hitter = receiverSide;
      }

      if (winner === 'host') hostScore++;
      else guestScore++;
      server = winner;

      const lead = Math.abs(hostScore - guestScore);
      const matchOver = (hostScore >= 11 || guestScore >= 11) && (lead >= 2 || hostScore >= 15 || guestScore >= 15);
      const matchWinner: OnlineSide | null = matchOver ? (hostScore > guestScore ? 'host' : 'guest') : null;

      const scorePayload: OnlineScorePayload = {
        hostScore,
        guestScore,
        hostSets: matchOver && matchWinner === 'host' ? 1 : 0,
        guestSets: matchOver && matchWinner === 'guest' ? 1 : 0,
        server,
        setHistory: matchOver ? [{ setNumber: 1, hostScore, guestScore }] : [],
        reason: 'winner',
        lastPointWinner: winner,
        matchOver,
        matchWinner,
      };
      host.send({ type: 'score_update', score: scorePayload });
      const hs = await host.waitFor((m) => m.type === 'score_update');
      const gs = await guest.waitFor((m) => m.type === 'score_update');
      assert(hs.type === 'score_update' && gs.type === 'score_update', 'Score update missing');
      assert(
        hs.score.hostScore === gs.score.hostScore && hs.score.guestScore === gs.score.guestScore,
        'Score desync between host and guest'
      );

      // Mid-match disconnect & reconnect test at 4 total points
      if (!reconnectTested && hostScore + guestScore === 4) {
        reconnectTested = true;
        const savedToken = guest.reconnectToken!;
        const savedH = hostScore;
        const savedG = guestScore;
        guest.close();
        const disc = await host.waitFor((m) => m.type === 'opponent_disconnected');
        assert(disc.type === 'opponent_disconnected' && disc.role === 'guest', 'Expected opponent_disconnected');
        await sleep(300);

        await guest.connect(roomCode);
        guest.send({ type: 'join', playerName: '挑戰者E2E', reconnectToken: savedToken });
        const snap = await guest.waitFor((m) => m.type === 'state_snapshot');
        const reConn = await host.waitFor((m) => m.type === 'opponent_reconnected');
        assert(reConn.type === 'opponent_reconnected' && reConn.role === 'guest', 'Expected opponent_reconnected');
        assert(
          snap.type === 'state_snapshot' &&
            snap.score?.hostScore === savedH &&
            snap.score?.guestScore === savedG,
          `Reconnect snapshot mismatch: ${JSON.stringify(snap)}`
        );
        console.log(`  - Mid-match reconnect OK (restored ${savedH}-${savedG})`);
      }

      if (matchOver) {
        host.send({ type: 'match_end', winner: matchWinner!, score: scorePayload });
        await host.waitFor((m) => m.type === 'match_end');
        await guest.waitFor((m) => m.type === 'match_end');
        break;
      }
    }

    assert(reconnectTested, 'Reconnect check did not run');
    assert(Math.max(hostScore, guestScore) >= 11, `Final score < 11: ${hostScore}-${guestScore}`);
    assert(
      host.score?.hostScore === guest.score?.hostScore && host.score?.guestScore === guest.score?.guestScore,
      'Final host/guest score mismatch'
    );
    assert(maxTrajErrorM < 0.05, `Max trajectory error ${(maxTrajErrorM * 100).toFixed(2)}cm >= 5cm`);

    console.log(`  - Final score synced: Host ${hostScore} - ${guestScore} Guest (${totalShots} shots)`);
    console.log(`  - Max 3D trajectory error: ${(maxTrajErrorM * 100).toFixed(3)} cm (< 5 cm PASSED)`);
    console.log('ALL LOCAL ONLINE E2E TESTS PASSED!');
  } catch (err) {
    if (serverStderr) {
      console.error('Server stderr tail:', serverStderr.slice(-800));
    }
    throw err;
  } finally {
    host.close();
    guest.close();
    if (srv) killProcessTree(srv);
  }
}

run().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
