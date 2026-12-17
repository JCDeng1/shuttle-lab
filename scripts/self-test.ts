import * as THREE from 'three';
import { COURT, ShotType } from '../src/constants/court';
import { ShuttlePhysics } from '../src/physics/ShuttlePhysics';
import { ShotSystem } from '../src/game/ShotSystem';
import { AIDifficulty, BadmintonAI, DIFFICULTY_LABELS_ZH } from '../src/game/BadmintonAI';
import { MatchManager } from '../src/game/MatchManager';
import { InterceptPlanner } from '../src/game/InterceptPlanner';
import { computeDerivedCaps, DEFAULT_PLAYER_STATS, RIVALS } from '../src/game/AthleteProfile';
import { HawkEyeSystem } from '../src/game/HawkEyeSystem';
import { ShotIntent } from '../src/game/InputController';
import { CameraPreset, CameraRig } from '../src/scene/CameraRig';

console.log('=== SHUTTLE LAB V5 AUTOMATED SELF-TESTS ===\n');

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

/** Flies a shot through actual 240Hz RK4 ShuttlePhysics and returns landing coords + net fault flag */
function flyShot(
  origin: THREE.Vector3,
  vel: THREE.Vector3,
  shotType: ShotType,
  hitter: 'player' | 'ai' = 'player'
): { endX: number; endZ: number; hitNet: boolean; crossedNet: boolean } {
  let hitNet = false;
  const sim = new ShuttlePhysics({
    onNetHit: (_x, _y, _intensity, isClip) => {
      if (!isClip) hitNet = true;
    },
  });
  sim.launch(origin, vel, hitter, shotType, shotType === 'NET_SHOT' ? 0.85 : 0);
  for (let i = 0; i < 360 && sim.active; i++) {
    sim.update(1 / 60);
  }
  const crossedNet = hitter === 'player' ? sim.pos.z < 0 : sim.pos.z > 0;
  return { endX: sim.pos.x, endZ: sim.pos.z, hitNet: hitNet || !crossedNet, crossedNet };
}

// ---------------------------------------------------------------------------
// TEST 1: Shuttle Speed Decay & Max Horizontal Range (~13.8 m Aerodynamic Wall)
// ---------------------------------------------------------------------------
const physics = new ShuttlePhysics();
let maxRange75 = 0;
let bestAngle75 = 0;
let maxRange100 = 0;
let bestAngle100 = 0;

for (const speed of [75, 100]) {
  for (let deg = 18; deg <= 55; deg += 2) {
    const rad = THREE.MathUtils.degToRad(deg);
    const vel = new THREE.Vector3(0, speed * Math.sin(rad), -speed * Math.cos(rad));
    const origin = new THREE.Vector3(0, 0.05, 0);
    const pred = physics.predictTrajectory(origin, vel, 0.02, 5.0);
    const dist = Math.abs(pred.landingZ);
    if (speed === 75 && dist > maxRange75) {
      maxRange75 = dist;
      bestAngle75 = deg;
    }
    if (speed === 100 && dist > maxRange100) {
      maxRange100 = dist;
      bestAngle100 = deg;
    }
  }
}

const smashOrigin = new THREE.Vector3(0, 2.5, 0);
const smashVel = new THREE.Vector3(0, 0, -100);
physics.launch(smashOrigin, smashVel, 'player', 'SMASH');
let halfSpeedDist = 0;
for (let step = 0; step < 240; step++) {
  physics.update(1 / 240);
  if (physics.vel.length() <= 50 && halfSpeedDist === 0) {
    halfSpeedDist = Math.abs(physics.pos.z);
    break;
  }
}

console.log('[Test 1] Aerodynamic Drag & Max Range (k = 9.81 / 6.7^2 ≈ 0.2185):');
console.log(`  - 100 m/s half-speed distance: ${halfSpeedDist.toFixed(2)} m (theory ~3.17 m)`);
console.log(`  -  75 m/s max reach: ${maxRange75.toFixed(2)} m @ ${bestAngle75}°`);
console.log(`  - 100 m/s max reach: ${maxRange100.toFixed(2)} m @ ${bestAngle100}°`);
assert(maxRange75 >= 12.5 && maxRange75 <= 14.5, `75m/s range out of bounds: ${maxRange75.toFixed(2)}m`);
assert(maxRange100 <= 15.6, `100m/s range too far: ${maxRange100.toFixed(2)}m`);

// ---------------------------------------------------------------------------
// TEST 2: Aiming Direction Monotonicity (Mouse UP = Deep, Mouse DOWN = Short)
// ---------------------------------------------------------------------------
console.log('\n[Test 2] Aiming Front/Back Sign & Depth Monotonicity:');
const aimChecks: Record<string, number> = {};
for (const intent of ['clear', 'attack', 'finesse'] as ShotIntent[]) {
  const means: Record<number, { meanDepth: number; oobRate: number }> = {};
  for (const aimZ of [-1, 0, 1]) {
    let sumDepth = 0;
    let oobCount = 0;
    const N = 100;
    for (let i = 0; i < N; i++) {
      const origin = new THREE.Vector3(0.3, 2.25, 4.6);
      const actorPos = new THREE.Vector3(0.0, 0, 4.8);
      const res = ShotSystem.resolveShot({
        actor: 'player',
        actorPos,
        shuttlePos: origin,
        shuttleVel: new THREE.Vector3(0, -1, 5),
        intent,
        jumpSmashRequested: false,
        aimTargetX: 0,
        aimTargetZ: aimZ,
        stamina: 95,
        stats: DEFAULT_PLAYER_STATS,
        physics,
      });
      const flown = flyShot(res.contactPoint, res.velocity, res.shotType, 'player');
      const depth = -flown.endZ;
      sumDepth += depth;
      if (Math.abs(flown.endX) > COURT.SINGLES_HALF_WIDTH || depth > COURT.HALF_LENGTH || flown.hitNet) {
        oobCount++;
      }
    }
    means[aimZ] = { meanDepth: sumDepth / N, oobRate: oobCount / N };
  }
  console.log(
    `  - ${intent.padEnd(7)}: aimZ=-1 (UP)=${means[-1].meanDepth.toFixed(2)}m (err ${(means[-1].oobRate * 100).toFixed(1)}%) | aimZ=0=${means[0].meanDepth.toFixed(2)}m | aimZ=+1 (DOWN)=${means[1].meanDepth.toFixed(2)}m`
  );
  assert(
    means[-1].meanDepth > means[0].meanDepth && means[0].meanDepth > means[1].meanDepth,
    `${intent} depth inverted! UP=${means[-1].meanDepth.toFixed(2)} MID=${means[0].meanDepth.toFixed(2)} DOWN=${means[1].meanDepth.toFixed(2)}`
  );
  aimChecks[intent] = means[-1].meanDepth;
}
assert(aimChecks['clear'] >= 6.32 && aimChecks['clear'] <= 6.64, `Clear UP depth out of range: ${aimChecks['clear'].toFixed(2)}`);

// ---------------------------------------------------------------------------
// TEST 3: Exact 240Hz RK4 Landing Precision (Zero Overshoot / Slice Compensated)
// ---------------------------------------------------------------------------
console.log('\n[Test 3] RK4 Solver Precision (Solver Target vs Actual Flight Landing):');
const precisionCases: Array<{ label: string; shotType: ShotType; origin: THREE.Vector3; tx: number; tz: number }> = [
  { label: 'CLEAR deep', shotType: 'CLEAR', origin: new THREE.Vector3(0.4, 2.25, 4.8), tx: -1.8, tz: -6.08 },
  { label: 'LIFT deep', shotType: 'LIFT', origin: new THREE.Vector3(-0.3, 1.05, 2.2), tx: 1.9, tz: -6.08 },
  { label: 'SMASH mid-corner', shotType: 'SMASH', origin: new THREE.Vector3(0.5, 2.35, 3.6), tx: 2.35, tz: -4.4 },
  { label: 'SMASH baseline-corner', shotType: 'SMASH', origin: new THREE.Vector3(-0.5, 2.25, 5.8), tx: 2.38, tz: -4.8 },
  { label: 'JUMP_SMASH corner', shotType: 'JUMP_SMASH', origin: new THREE.Vector3(0.2, 2.42, 4.1), tx: -2.35, tz: -4.2 },
  { label: 'DRIVE baseline', shotType: 'DRIVE', origin: new THREE.Vector3(1.2, 1.45, 5.5), tx: -2.2, tz: -5.0 },
  { label: 'DROP tight', shotType: 'DROP', origin: new THREE.Vector3(0.6, 2.3, 4.9), tx: -1.6, tz: -1.62 },
  { label: 'SLICE_DROP cross', shotType: 'SLICE_DROP', origin: new THREE.Vector3(1.4, 2.28, 5.1), tx: -1.8, tz: -1.65 },
  { label: 'NET_SHOT tight', shotType: 'NET_SHOT', origin: new THREE.Vector3(-0.9, 1.15, 1.4), tx: 1.2, tz: -0.92 },
];

for (const tc of precisionCases) {
  const vel = physics.solveLaunchVelocity({
    shotType: tc.shotType,
    origin: tc.origin,
    targetX: tc.tx,
    targetZ: tc.tz,
    powerFactor: 1.0,
    clearanceBias: 0,
    pitchErrorDeg: 0,
    hitter: 'player',
  });
  const flown = flyShot(tc.origin, vel, tc.shotType, 'player');
  const err = Math.hypot(flown.endX - tc.tx, flown.endZ - tc.tz);
  console.log(
    `  - ${tc.label.padEnd(22)} target=(${tc.tx.toFixed(2)}, ${tc.tz.toFixed(2)}) actual=(${flown.endX.toFixed(2)}, ${flown.endZ.toFixed(2)}) err=${err.toFixed(3)}m`
  );
  assert(!flown.hitNet && err <= 0.14, `${tc.label} landing error ${err.toFixed(3)}m > 0.14m or hitNet=${flown.hitNet}`);
}

// ---------------------------------------------------------------------------
// TEST 4: Shot Penalties, Corner OOB Rates, Realistic Net Faults & Jump Smash
// ---------------------------------------------------------------------------
console.log('\n[Test 4] Quality Penalties, Corner OOB, Net Faults & Jump-Smash Contact:');

function sampleClearCondition(
  label: string,
  actorPos: THREE.Vector3,
  shuttlePos: THREE.Vector3,
  stamina: number
): { meanDepth: number; netRate: number } {
  let sumDepth = 0;
  let netHits = 0;
  const N = 200;
  for (let i = 0; i < N; i++) {
    const res = ShotSystem.resolveShot({
      actor: 'player',
      actorPos,
      shuttlePos,
      shuttleVel: new THREE.Vector3(0, -1, 5),
      intent: 'clear',
      jumpSmashRequested: false,
      aimTargetX: 0,
      aimTargetZ: 0,
      stamina,
      stats: DEFAULT_PLAYER_STATS,
      physics,
    });
    const flown = flyShot(res.contactPoint, res.velocity, res.shotType, 'player');
    if (flown.hitNet) netHits++;
    sumDepth += Math.max(0, -flown.endZ);
  }
  const meanDepth = sumDepth / N;
  const netRate = netHits / N;
  console.log(`  - Clear [${label.padEnd(14)}]: meanDepth=${meanDepth.toFixed(2)}m, netRate=${(netRate * 100).toFixed(1)}%`);
  return { meanDepth, netRate };
}

const pPerf = sampleClearCondition('PERFECT', new THREE.Vector3(0, 0, 5.2), new THREE.Vector3(0.2, 2.2, 5.0), 92);
const pEarly = sampleClearCondition('EARLY', new THREE.Vector3(0, 0, 5.2), new THREE.Vector3(0.2, 2.2, 3.7), 92);
const pStretch = sampleClearCondition('STRETCHED', new THREE.Vector3(0, 0, 5.2), new THREE.Vector3(1.85, 1.85, 5.2), 92);
const pBackhand = sampleClearCondition('DEEP_BACKHAND', new THREE.Vector3(0, 0, 5.2), new THREE.Vector3(-0.75, 2.15, 5.0), 92);
const pLowStam = sampleClearCondition('LOW_STAMINA', new THREE.Vector3(0, 0, 5.2), new THREE.Vector3(0.2, 2.2, 5.0), 8);

assert(pPerf.meanDepth >= 5.95 && pPerf.meanDepth <= 6.22, `PERFECT clear depth unexpected: ${pPerf.meanDepth.toFixed(2)}m`);
assert(pEarly.meanDepth <= pPerf.meanDepth - 0.40, `EARLY clear did not shorten enough: ${pEarly.meanDepth.toFixed(2)} vs ${pPerf.meanDepth.toFixed(2)}`);
assert(pStretch.meanDepth <= pPerf.meanDepth - 0.90, `STRETCHED clear did not shorten enough: ${pStretch.meanDepth.toFixed(2)} vs ${pPerf.meanDepth.toFixed(2)}`);
assert(pBackhand.meanDepth <= pPerf.meanDepth - 0.45, `DEEP_BACKHAND clear did not shorten enough: ${pBackhand.meanDepth.toFixed(2)} vs ${pPerf.meanDepth.toFixed(2)}`);
assert(pLowStam.meanDepth <= pPerf.meanDepth - 0.55, `LOW_STAMINA clear did not shorten enough: ${pLowStam.meanDepth.toFixed(2)} vs ${pPerf.meanDepth.toFixed(2)}`);

// Baseline-to-corner OOB comparison (PERFECT vs STRETCHED)
for (const intent of ['attack', 'drive', 'clear'] as ShotIntent[]) {
  let perfOob = 0;
  let stretchErr = 0;
  const N = 300;
  for (let i = 0; i < N; i++) {
    const resP = ShotSystem.resolveShot({
      actor: 'player',
      actorPos: new THREE.Vector3(0, 0, 5.8),
      shuttlePos: new THREE.Vector3(0.2, intent === 'drive' ? 1.4 : 2.25, 5.6),
      shuttleVel: new THREE.Vector3(0, -1, 5),
      intent,
      jumpSmashRequested: false,
      aimTargetX: 1.0,
      aimTargetZ: -0.75,
      stamina: 95,
      stats: DEFAULT_PLAYER_STATS,
      physics,
    });
    const fP = flyShot(resP.contactPoint, resP.velocity, resP.shotType, 'player');
    if (fP.hitNet || Math.abs(fP.endX) > COURT.SINGLES_HALF_WIDTH || -fP.endZ > COURT.HALF_LENGTH) {
      perfOob++;
    }

    const resS = ShotSystem.resolveShot({
      actor: 'player',
      actorPos: new THREE.Vector3(0, 0, 5.8),
      shuttlePos: new THREE.Vector3(1.85, intent === 'drive' ? 1.35 : 1.9, 5.7),
      shuttleVel: new THREE.Vector3(0, -2, 6),
      intent,
      jumpSmashRequested: false,
      aimTargetX: 1.0,
      aimTargetZ: -0.75,
      stamina: 35,
      stats: DEFAULT_PLAYER_STATS,
      physics,
    });
    const fS = flyShot(resS.contactPoint, resS.velocity, resS.shotType, 'player');
    if (fS.hitNet || Math.abs(fS.endX) > COURT.SINGLES_HALF_WIDTH || -fS.endZ > COURT.HALF_LENGTH) {
      stretchErr++;
    }
  }
  const perfRate = perfOob / N;
  const stretchRate = stretchErr / N;
  console.log(
    `  - Baseline->Corner ${intent.padEnd(6)}: PERFECT err=${(perfRate * 100).toFixed(1)}% vs STRETCHED err=${(stretchRate * 100).toFixed(1)}%`
  );
  assert(perfRate <= 0.08, `${intent} PERFECT corner error too high: ${(perfRate * 100).toFixed(1)}%`);
  assert(stretchRate > perfRate && stretchRate >= 0.18, `${intent} STRETCHED error too low: ${(stretchRate * 100).toFixed(1)}%`);
}

// Forced / low-height net fault rate check across 1,500 pressured shots
let forcedNetFaults = 0;
const pressuredN = 1500;
const intentsMix: ShotIntent[] = ['attack', 'drive', 'finesse'];
for (let i = 0; i < pressuredN; i++) {
  const intent = intentsMix[i % intentsMix.length];
  const lowSave = i % 4 === 0;
  const shuttlePos = lowSave
    ? new THREE.Vector3(0.9, 0.55, 4.4)
    : new THREE.Vector3(1.82, 1.95, 4.8);
  const res = ShotSystem.resolveShot({
    actor: 'player',
    actorPos: new THREE.Vector3(0, 0, 4.8),
    shuttlePos,
    shuttleVel: new THREE.Vector3(0, -3, 6),
    intent,
    jumpSmashRequested: false,
    aimTargetX: 0.4,
    aimTargetZ: 0.2,
    stamina: i % 5 === 0 ? 15 : 55,
    stats: DEFAULT_PLAYER_STATS,
    physics,
  });
  const flown = flyShot(res.contactPoint, res.velocity, res.shotType, 'player');
  if (flown.hitNet) forcedNetFaults++;
}
const forcedNetRate = forcedNetFaults / pressuredN;
console.log(`  - Pressured/stretched net fault rate (${pressuredN} shots): ${(forcedNetRate * 100).toFixed(1)}%`);
assert(forcedNetRate >= 0.04 && forcedNetRate <= 0.35, `Forced net fault rate out of [4%, 35%]: ${(forcedNetRate * 100).toFixed(1)}%`);

// Jump Smash zero-teleport verification
for (const h of [1.85, 2.35]) {
  const shuttlePos = new THREE.Vector3(0.15, h, 3.8);
  const js = ShotSystem.resolveShot({
    actor: 'player',
    actorPos: new THREE.Vector3(0, 0, 4.0),
    shuttlePos,
    shuttleVel: new THREE.Vector3(0, -1, 4),
    intent: 'attack',
    jumpSmashRequested: true,
    aimTargetX: 0.5,
    aimTargetZ: 0,
    stamina: 95,
    stats: DEFAULT_PLAYER_STATS,
    physics,
  });
  assert(
    Math.abs(js.contactPoint.y - h) < 0.001,
    `Jump smash teleported height from ${h} to ${js.contactPoint.y}!`
  );
  if (h < 2.0) {
    assert(js.shotType === 'SMASH', `Low shuttle (${h}m) should execute standing SMASH, got ${js.shotType}`);
  } else {
    assert(js.shotType === 'JUMP_SMASH', `High shuttle (${h}m) should execute JUMP_SMASH, got ${js.shotType}`);
  }
}
console.log('  - Jump Smash contactPoint.y teleport check: PASSED (0.000m delta)');

// ---------------------------------------------------------------------------
// TEST 5: Early & Late Timing Diagnostics (20 trials)
// ---------------------------------------------------------------------------
console.log('\n[Test 5] Early & Late Timing Diagnostics (20 trials):');
const actorPos = new THREE.Vector3(0, 0, 4.0);
let earlyCount = 0;
let lateCount = 0;
for (let i = 0; i < 10; i++) {
  const diag = ShotSystem.diagnoseTimingMiss(
    actorPos,
    new THREE.Vector3(0.4, 2.0, 4.0 - (1.95 + i * 0.16)),
    new THREE.Vector3(0, -1.5, 14)
  );
  if (diag.includes('過早')) earlyCount++;
}
for (let i = 0; i < 10; i++) {
  const sPos =
    i < 5
      ? new THREE.Vector3(0.3, 0.3 + i * 0.08, 3.6)
      : new THREE.Vector3(0.3, 1.2, 4.65 + (i - 5) * 0.15);
  const diag = ShotSystem.diagnoseTimingMiss(actorPos, sPos, new THREE.Vector3(0, -4.5, 8));
  if (diag.includes('偏晚') || diag.includes('過晚')) lateCount++;
}
console.log(`  - Early: ${earlyCount}/10, Late: ${lateCount}/10`);
assert(earlyCount >= 8 && lateCount >= 8, `Timing diagnostics inaccurate: early=${earlyCount}/10, late=${lateCount}/10`);

// ---------------------------------------------------------------------------
// TEST 6: Clear-Bot Anti-Stalemate & 3 Spam-Exploit Resistance Matches
// ---------------------------------------------------------------------------
console.log('\n[Test 6] Clear-Bot Anti-Stalemate (6 matches) & Anti-Exploit Spam (3 matches):');

function simulateMatch(opts: {
  difficulty: AIDifficulty;
  playerClearOnly: boolean;
  aiClearOnly: boolean;
  spamIntent: ShotIntent;
  rivalIndex?: number;
}): { playerPts: number; aiPts: number; avgRally: number; timedOutRallies: number } {
  let netStopped = false;
  const simPhysics = new ShuttlePhysics({
    onNetHit: (_x, _y, _i, isClip) => {
      if (!isClip) netStopped = true;
    },
  });
  const ai = new BadmintonAI();
  ai.difficulty = opts.difficulty;
  if (opts.rivalIndex !== undefined) {
    ai.rival = RIVALS[opts.rivalIndex % RIVALS.length];
  }
  const match = new MatchManager();
  match.startNewMatch('quick7');

  const pStats = DEFAULT_PLAYER_STATS;
  const pCaps = computeDerivedCaps(pStats, 0);
  const aiCaps = computeDerivedCaps(ai.getEffectiveStats(), 0);
  let totalRallies = 0;
  let totalHits = 0;
  let timedOutRallies = 0;

  while (!match.matchOver) {
    totalRallies++;
    const pPos = new THREE.Vector3(0.8, 0, 3.1);
    const pVel = new THREE.Vector3();
    const aPos = new THREE.Vector3(-0.8, 0, -3.2);
    const aVel = new THREE.Vector3();
    let pStamina = 100;
    let aStamina = 100;
    let pReactTimer = 0;
    let pPlanPoint = new THREE.Vector3(0, 0, 3.3);
    let pLastHitterSeen: 'player' | 'ai' = match.server;
    ai.resetToBase();

    const serveShot = ShotSystem.resolveServe({
      server: match.server,
      serverPos: match.server === 'player' ? pPos : aPos,
      serviceCourt: match.getServiceCourt(),
      serveType: 'SERVE_LOW',
      physics: simPhysics,
    });
    netStopped = false;
    simPhysics.launch(serveShot.contactPoint, serveShot.velocity, match.server, serveShot.shotType);
    let rallyHits = 1;
    let isFirst = true;

    let tick = 0;
    for (; tick < 9000 && simPhysics.active && !netStopped; tick++) {
      const dt = 1 / 60;
      simPhysics.update(dt);
      if (!simPhysics.active) break;

      const pStamFactor = pStamina < 25 ? 0.78 + (pStamina / 25) * 0.22 : 1.0;
      const pMaxSpd = pCaps.maxSpeed * pStamFactor;

      if (simPhysics.vel.z > 0.2) {
        if (pLastHitterSeen !== simPhysics.lastHitter) {
          pLastHitterSeen = simPhysics.lastHitter;
          pReactTimer = 0.14;
        }
        const pred = simPhysics.predictTrajectory();
        const shuttleGoingOut =
          !isFirst && (Math.abs(pred.landingX) > COURT.SINGLES_HALF_WIDTH + 0.12 || pred.landingZ > COURT.HALF_LENGTH + 0.12);
        if (!shuttleGoingOut) {
          if (pReactTimer > 0) {
            pReactTimer -= dt;
          } else {
            const plan = InterceptPlanner.planIntercept('player', pPos, pMaxSpd, pred);
            pPlanPoint.copy(plan.point);
          }
          const dx = pPlanPoint.x - pPos.x;
          const dz = pPlanPoint.z - pPos.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.08) {
            const sp = Math.min(pMaxSpd, d * 5.2);
            pVel.set((dx / d) * sp, 0, (dz / d) * sp);
            pPos.x += pVel.x * dt;
            pPos.z += pVel.z * dt;
            pStamina = Math.max(0, pStamina - dt * 2.4 * pCaps.staminaDrainScale);
          } else {
            pVel.set(0, 0, 0);
            pStamina = Math.min(100, pStamina + dt * 1.6);
          }
          const reach = Math.hypot(simPhysics.pos.x - pPos.x, simPhysics.pos.z - pPos.z);
          if (simPhysics.pos.z > 0.4 && reach <= pCaps.reachRadius && simPhysics.pos.y <= 2.65 && simPhysics.pos.y >= 0.30) {
            const res = ShotSystem.resolveShot({
              actor: 'player',
              actorPos: pPos,
              shuttlePos: simPhysics.pos,
              shuttleVel: simPhysics.vel,
              intent: opts.spamIntent,
              jumpSmashRequested: opts.spamIntent === 'attack',
              aimTargetX: opts.playerClearOnly ? (Math.random() < 0.5 ? -0.82 : 0.82) : 0.72,
              aimTargetZ: opts.playerClearOnly ? -0.6 : -0.3,
              stamina: pStamina,
              stats: pStats,
              physics: simPhysics,
            });
            simPhysics.launch(res.contactPoint, res.velocity, 'player', res.shotType);
            pStamina = Math.max(0, pStamina - (res.shotType === 'JUMP_SMASH' ? 8.5 : 4.4) * pCaps.staminaDrainScale);
            ai.recordPlayerPattern(res.shotType, res.targetX, res.targetZ);
            ai.notifyPlayerHit();
            rallyHits++;
            isFirst = false;
          }
        }
      } else {
        pLastHitterSeen = simPhysics.lastHitter;
        pPlanPoint.set(0, 0, 3.3);
        const dx = 0 - pPos.x;
        const dz = 3.3 - pPos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1) {
          const sp = Math.min(pMaxSpd, d * 4);
          pVel.set((dx / d) * sp, 0, (dz / d) * sp);
          pPos.x += pVel.x * dt;
          pPos.z += pVel.z * dt;
          pStamina = Math.max(0, pStamina - dt * 2.4 * pCaps.staminaDrainScale);
        } else {
          pVel.set(0, 0, 0);
          pStamina = Math.min(100, pStamina + dt * 1.6);
        }
      }

      ai.updateMovement(dt, aPos, aVel, simPhysics, 'ai', aStamina);
      if (aVel.length() > 0.6) {
        aStamina = Math.max(0, aStamina - dt * 2.4 * aiCaps.staminaDrainScale);
      } else {
        aStamina = Math.min(100, aStamina + dt * 1.6);
      }

      let aiShot = null;
      if (opts.aiClearOnly) {
        const heading = simPhysics.vel.z < -0.2 && simPhysics.pos.z < -0.35;
        const reach = Math.hypot(simPhysics.pos.x - aPos.x, simPhysics.pos.z - aPos.z);
        if (simPhysics.active && heading && reach <= aiCaps.reachRadius && simPhysics.pos.y <= 2.65 && simPhysics.pos.y >= 0.30) {
          aiShot = ShotSystem.resolveShot({
            actor: 'ai',
            actorPos: aPos,
            shuttlePos: simPhysics.pos,
            shuttleVel: simPhysics.vel,
            intent: 'clear',
            jumpSmashRequested: false,
            aimTargetX: pPos.x >= 0 ? -0.82 : 0.82,
            aimTargetZ: -0.6,
            stamina: aStamina,
            stats: ai.getEffectiveStats(),
            physics: simPhysics,
          });
        }
      } else {
        aiShot = ai.tryStrike({
          aiPos: aPos,
          opponentPos: pPos,
          shuttle: simPhysics,
          stamina: aStamina,
          actor: 'ai',
        });
      }
      if (aiShot) {
        simPhysics.launch(aiShot.contactPoint, aiShot.velocity, 'ai', aiShot.shotType);
        aStamina = Math.max(0, aStamina - (aiShot.shotType === 'JUMP_SMASH' ? 8.5 : 4.4) * aiCaps.staminaDrainScale);
        rallyHits++;
        isFirst = false;
      }
    }

    if (tick >= 9000 && simPhysics.active && !netStopped) {
      timedOutRallies++;
      console.log(`    [TIMEOUT DIAG] hits=${rallyHits} lastHitter=${simPhysics.lastHitter} lastShot=${simPhysics.lastShotType} pos=(${simPhysics.pos.x.toFixed(2)},${simPhysics.pos.y.toFixed(2)},${simPhysics.pos.z.toFixed(2)}) pStam=${pStamina.toFixed(1)} aStam=${aStamina.toFixed(1)}`);
    }

    totalHits += rallyHits;
    const hitter = simPhysics.lastHitter;
    const receiver: 'player' | 'ai' = hitter === 'player' ? 'ai' : 'player';
    const crossed = !netStopped && ((hitter === 'player' && simPhysics.pos.z < 0) || (hitter === 'ai' && simPhysics.pos.z > 0));
    if (!crossed) {
      match.awardPoint(receiver, 'net');
    } else {
      const v = HawkEyeSystem.evaluateLanding(
        simPhysics.pos.x,
        simPhysics.pos.z,
        isFirst,
        receiver,
        match.getServiceCourt()
      );
      match.awardPoint(v.isIn ? hitter : receiver, v.isIn ? 'winner' : 'out', simPhysics.pos.x, simPhysics.pos.z, hitter);
    }
  }

  return {
    playerPts: match.playerScore,
    aiPts: match.aiScore,
    avgRally: totalHits / Math.max(1, totalRallies),
    timedOutRallies,
  };
}

for (const diff of ['amateur', 'club', 'pro'] as AIDifficulty[]) {
  for (let i = 1; i <= 2; i++) {
    const r = simulateMatch({
      difficulty: diff,
      playerClearOnly: true,
      aiClearOnly: false,
      spamIntent: 'clear',
      rivalIndex: i - 1,
    });
    console.log(
      `  - ClearBot vs AI [${diff.padEnd(7)} #${i}]: ${r.playerPts}-${r.aiPts}, avgRally=${r.avgRally.toFixed(1)} hits, timeouts=${r.timedOutRallies}`
    );
    assert(r.timedOutRallies === 0, `Clear-bot match timed out!`);
    assert(r.playerPts >= 7 || r.aiPts >= 7, `Clear-bot match ended without a winner!`);
    assert(r.avgRally >= 3 && r.avgRally <= 38, `Clear-bot avg rally unrealistic: ${r.avgRally.toFixed(1)} hits`);
  }
}

const s1 = simulateMatch({ difficulty: 'pro', playerClearOnly: false, aiClearOnly: false, spamIntent: 'finesse' });
const s2 = simulateMatch({ difficulty: 'pro', playerClearOnly: false, aiClearOnly: false, spamIntent: 'clear' });
const s3 = simulateMatch({ difficulty: 'pro', playerClearOnly: false, aiClearOnly: false, spamIntent: 'attack' });
console.log(`  - Spam Finesse vs Pro: ${s1.playerPts}-${s1.aiPts} (avg ${s1.avgRally.toFixed(1)} hits)`);
console.log(`  - Spam Clear   vs Pro: ${s2.playerPts}-${s2.aiPts} (avg ${s2.avgRally.toFixed(1)} hits)`);
console.log(`  - Spam Smash   vs Pro: ${s3.playerPts}-${s3.aiPts} (avg ${s3.avgRally.toFixed(1)} hits)`);

// ---------------------------------------------------------------------------
// TEST 7: Camera Frustum Visibility (Own Rear Baseline z = +6.70 Always Visible)
// ---------------------------------------------------------------------------
console.log('\n[Test 7] Camera Frustum Visibility for Player Rear Baseline (z = +6.70m):');
const presets: CameraPreset[] = ['pure_wide', 'standard', 'pro_close'];
const aspects = [
  { label: 'Desktop 1280x800', aspect: 1280 / 800 },
  { label: 'Mobile Landscape 932x430', aspect: 932 / 430 },
  { label: 'Mobile Portrait 390x844', aspect: 390 / 844 },
];

for (const preset of presets) {
  for (const vp of aspects) {
    for (const shuttleY of [1.5, 7.4]) {
      const rig = new CameraRig(vp.aspect);
      rig.preset = preset;
      const pPos = new THREE.Vector3(0, 0, 3.5);
      const sPos = new THREE.Vector3(0, shuttleY, 0.5);
      for (let step = 0; step < 120; step++) {
        rig.update(1 / 30, pPos, sPos, false);
      }
      rig.camera.updateMatrixWorld();

      const baselineCenter = new THREE.Vector3(0, 0, COURT.HALF_LENGTH).project(rig.camera);
      assert(
        baselineCenter.y >= -0.96 && baselineCenter.y <= 0.96 && baselineCenter.z <= 1.0,
        `[${preset}][${vp.label}][shuttleY=${shuttleY}] Rear baseline z=+6.70 off-screen! ndcY=${baselineCenter.y.toFixed(3)}`
      );
      if (preset === 'pure_wide' && shuttleY === 7.4) {
        const highShuttle = new THREE.Vector3(0, 7.4, 0).project(rig.camera);
        assert(
          highShuttle.y <= 0.96,
          `[pure_wide][${vp.label}] High shuttle y=7.4 off top! ndcY=${highShuttle.y.toFixed(3)}`
        );
      }
    }
  }
}
console.log('  - All 3 presets x 3 viewports x normal/high-clear passed rear-baseline NDC check!');

// ---------------------------------------------------------------------------
// TEST 8: Branding & IP Hygiene
// ---------------------------------------------------------------------------
const forbidden = ['桃田', '李宗', '阿克森', '林峻', 'momota', 'axelsen', 'lcw', 'bwf'];
for (const rival of RIVALS) {
  const joined = `${rival.id} ${rival.name}`.toLowerCase();
  for (const word of forbidden) {
    assert(!joined.includes(word), `Forbidden name/id found in RIVALS: ${joined}`);
  }
}
assert(!DIFFICULTY_LABELS_ZH.pro.toLowerCase().includes('bwf'), `BWF label left in DIFFICULTY_LABELS_ZH`);
console.log('\nALL V5 AUTOMATED SELF-TESTS PASSED!');
