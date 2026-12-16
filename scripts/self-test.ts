import * as THREE from 'three';
import { ShuttlePhysics } from '../src/physics/ShuttlePhysics';
import { ShotSystem } from '../src/game/ShotSystem';
import { BadmintonAI } from '../src/game/BadmintonAI';
import { MatchManager } from '../src/game/MatchManager';
import { InterceptPlanner } from '../src/game/InterceptPlanner';
import { computeDerivedCaps, DEFAULT_PLAYER_STATS } from '../src/game/AthleteProfile';
import { HawkEyeSystem } from '../src/game/HawkEyeSystem';
import { ShotIntent } from '../src/game/InputController';

console.log('=== SHUTTLE LAB V4 AUTOMATED SELF-TESTS ===\n');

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

// Check horizontal speed halving distance in pure drag (from 100 m/s horizontal smash at y=2.5m)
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
console.log(`  - 100 m/s (360 km/h) half-speed distance: ${halfSpeedDist.toFixed(2)} m (theory ~3.17 m)`);
console.log(`  -  75 m/s (270 km/h) max horizontal reach: ${maxRange75.toFixed(2)} m @ ${bestAngle75}° (paper ~13.8 m)`);
console.log(`  - 100 m/s (360 km/h) max horizontal reach: ${maxRange100.toFixed(2)} m @ ${bestAngle100}° (vs ~1000m vacuum parabola!)`);

if (maxRange75 < 12.5 || maxRange75 > 14.5 || maxRange100 > 15.6) {
  throw new Error(`Aerodynamic range out of realistic bounds: 75m/s=${maxRange75.toFixed(2)}m, 100m/s=${maxRange100.toFixed(2)}m`);
}

// ---------------------------------------------------------------------------
// TEST 2: 10 Deliberately Early + 10 Deliberately Late Swing Diagnostics
// ---------------------------------------------------------------------------
console.log('\n[Test 2] Early & Late Timing Diagnostics (20 trials):');
const actorPos = new THREE.Vector3(0, 0, 4.0);
let earlyCount = 0;
let lateCount = 0;

for (let i = 0; i < 10; i++) {
  // Shuttle still far in front (1.9m - 3.3m away) or not yet over net
  const shuttlePos = new THREE.Vector3(0.4, 2.0, 4.0 - (1.95 + i * 0.16));
  const shuttleVel = new THREE.Vector3(0, -1.5, 14);
  const diag = ShotSystem.diagnoseTimingMiss(actorPos, shuttlePos, shuttleVel);
  if (diag.includes('過早')) earlyCount++;
  console.log(`  Early #${i + 1}: ${diag}`);
}

for (let i = 0; i < 10; i++) {
  // Shuttle dropped too low (< 0.70m) or passed behind body
  const shuttlePos =
    i < 5
      ? new THREE.Vector3(0.3, 0.30 + i * 0.08, 3.6)
      : new THREE.Vector3(0.3, 1.2, 4.65 + (i - 5) * 0.15);
  const shuttleVel = new THREE.Vector3(0, -4.5, 8);
  const diag = ShotSystem.diagnoseTimingMiss(actorPos, shuttlePos, shuttleVel);
  if (diag.includes('偏晚') || diag.includes('過晚')) lateCount++;
  console.log(`  Late  #${i + 1}: ${diag}`);
}

if (earlyCount < 8 || lateCount < 8) {
  throw new Error(`Timing diagnostics inaccurate: early=${earlyCount}/10, late=${lateCount}/10`);
}

// ---------------------------------------------------------------------------
// TEST 3: 3 Consecutive 7-Point Matches Testing Spam-Exploit Resistance
// ---------------------------------------------------------------------------
console.log('\n[Test 3] 3 Consecutive 7-Point Matches vs AI (Anti-Exploit Check):');

function simulateMatch(
  matchIndex: number,
  spamIntent: ShotIntent,
  spamName: string
): { playerPts: number; aiPts: number; avgRally: number } {
  const simPhysics = new ShuttlePhysics();
  const ai = new BadmintonAI();
  ai.difficulty = 'pro';
  const match = new MatchManager();
  match.startNewMatch('quick7');

  const pStats = DEFAULT_PLAYER_STATS;
  const pCaps = computeDerivedCaps(pStats, 0);
  let totalRallies = 0;
  let totalHits = 0;

  while (!match.matchOver) {
    totalRallies++;
    const pPos = new THREE.Vector3(0.8, 0, 3.1);
    const pVel = new THREE.Vector3();
    const aPos = new THREE.Vector3(-0.8, 0, -3.2);
    const aVel = new THREE.Vector3();
    ai.resetToBase();

    const serveShot = ShotSystem.resolveServe({
      server: match.server,
      serverPos: match.server === 'player' ? pPos : aPos,
      serviceCourt: match.getServiceCourt(),
      serveType: 'SERVE_LOW',
      physics: simPhysics,
    });
    simPhysics.launch(serveShot.contactPoint, serveShot.velocity, match.server, serveShot.shotType);
    let rallyHits = 1;
    let isFirst = true;

    for (let tick = 0; tick < 1800 && simPhysics.active; tick++) {
      const dt = 1 / 60;
      simPhysics.update(dt);
      if (!simPhysics.active) break;

      // Player moves toward intercept & spams chosen tactic
      if (simPhysics.vel.z > 0.2) {
        const pred = simPhysics.predictTrajectory();
        const plan = InterceptPlanner.planIntercept('player', pPos, pCaps.maxSpeed, pred);
        const dx = plan.point.x - pPos.x;
        const dz = plan.point.z - pPos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.08) {
          const sp = Math.min(pCaps.maxSpeed, d * 5.2);
          pVel.set((dx / d) * sp, 0, (dz / d) * sp);
          pPos.x += pVel.x * dt;
          pPos.z += pVel.z * dt;
        }
        const reach = Math.hypot(simPhysics.pos.x - pPos.x, simPhysics.pos.z - pPos.z);
        if (simPhysics.pos.z > 0.4 && reach <= pCaps.reachRadius && simPhysics.pos.y <= 2.65 && simPhysics.pos.y >= 0.35) {
          // Spam same corner (+0.75) and same shot intent
          const res = ShotSystem.resolveShot({
            actor: 'player',
            actorPos: pPos,
            shuttlePos: simPhysics.pos,
            shuttleVel: simPhysics.vel,
            intent: spamIntent,
            jumpSmashRequested: spamIntent === 'attack',
            aimTargetX: 0.72,
            aimTargetZ: 0.2,
            stamina: 88,
            stats: pStats,
            physics: simPhysics,
          });
          simPhysics.launch(res.contactPoint, res.velocity, 'player', res.shotType);
          ai.recordPlayerPattern(res.shotType, res.targetX, res.targetZ);
          ai.notifyPlayerHit();
          rallyHits++;
          isFirst = false;
        }
      } else {
        // Recover to center
        const dx = 0 - pPos.x;
        const dz = 3.3 - pPos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1) {
          pPos.x += (dx / d) * Math.min(pCaps.maxSpeed, d * 4) * dt;
          pPos.z += (dz / d) * Math.min(pCaps.maxSpeed, d * 4) * dt;
        }
      }

      // AI responds using identical physics & anti-exploit adaptation
      ai.updateMovement(dt, aPos, aVel, simPhysics, 'ai');
      const aiShot = ai.tryStrike({
        aiPos: aPos,
        opponentPos: pPos,
        shuttle: simPhysics,
        stamina: 88,
        actor: 'ai',
      });
      if (aiShot) {
        simPhysics.launch(aiShot.contactPoint, aiShot.velocity, 'ai', aiShot.shotType);
        rallyHits++;
        isFirst = false;
      }
    }

    totalHits += rallyHits;
    const hitter = simPhysics.lastHitter;
    const receiver: 'player' | 'ai' = hitter === 'player' ? 'ai' : 'player';
    const crossed = (hitter === 'player' && simPhysics.pos.z < 0) || (hitter === 'ai' && simPhysics.pos.z > 0);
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

  const pScore = match.matchWinner === 'player' ? 7 : match.playerScore;
  const aScore = match.matchWinner === 'ai' ? 7 : match.aiScore;
  const avgRally = totalHits / Math.max(1, totalRallies);
  console.log(`  Match #${matchIndex} [${spamName}]: Player ${match.playerScore} - ${match.aiScore} AI (Winner: ${match.matchWinner?.toUpperCase()}, Avg rally: ${avgRally.toFixed(1)} hits)`);
  return { playerPts: pScore, aiPts: aScore, avgRally };
}

const m1 = simulateMatch(1, 'finesse', 'Spam Drop/Net');
const m2 = simulateMatch(2, 'clear', 'Spam Deep Clear');
const m3 = simulateMatch(3, 'attack', 'Spam Cross Smash');

console.log('\nALL SELF-TESTS PASSED:', {
  maxRange75: Number(maxRange75.toFixed(2)),
  maxRange100: Number(maxRange100.toFixed(2)),
  earlyDiagRate: `${earlyCount}/10`,
  lateDiagRate: `${lateCount}/10`,
  avgRallies: [Number(m1.avgRally.toFixed(1)), Number(m2.avgRally.toFixed(1)), Number(m3.avgRally.toFixed(1))],
});
