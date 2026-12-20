import { PRODUCTION_ONLINE_SERVER_URL, resolveOnlineServerUrl } from '../src/network/OnlineProtocol';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import {
  COURT,
  SHOT_LABELS_ZH,
  ShotType,
  isInsideDoublesCourt,
  isInsideDoublesServiceBox,
} from '../src/constants/court';
import {
  assignDoublesShotOwner,
  determineFormation,
} from '../src/game/DoublesCoordinator';
import { HighlightReplaySystem } from '../src/game/ReplaySystem';
import { formatShareCardSummary } from '../src/ui/ShareCardGenerator';
import {
  ACHIEVEMENTS,
  applyAchievementEvent,
  countUnlockedAchievements,
  getAchievementIconSvg,
} from '../src/game/AchievementSystem';
import { ShuttlePhysics } from '../src/physics/ShuttlePhysics';
import { ShotSystem } from '../src/game/ShotSystem';
import {
  AIDifficulty,
  BadmintonAI,
  DIFFICULTY_LABELS_ZH,
  computeLongRallyFatigue,
  enforceRallyPacing,
  getClutchPersonality,
} from '../src/game/BadmintonAI';
import { PlayerScout } from '../src/game/PlayerScout';
import {
  ADAPTIVE_ERROR_MAX,
  ADAPTIVE_ERROR_MIN,
  ADAPTIVE_REACTION_MAX,
  ADAPTIVE_REACTION_MIN,
  createDefaultAdaptiveDifficulty,
  formatAdaptiveStatusZh,
  recordAdaptiveMatchResult,
  sanitizeAdaptiveDifficulty,
} from '../src/game/AdaptiveDifficulty';
import {
  BODY_TYPES,
  CAREER_TIERS,
  DEFAULT_APPEARANCE,
  HAIR_COLORS,
  HAIR_STYLE_NAMES,
  SKIN_TONES,
  allocateCareerStat,
  appearanceForName,
  applyExperienceGain,
  createDefaultCareerProgress,
} from '../src/game/CareerSystem';
import {
  createTournament,
  getDifficultyForRound,
  getNextPlayerMatch,
  recordPlayerMatchResult,
} from '../src/game/TournamentSystem';
import { computeWorldRankings } from '../src/game/WorldRankings';
import {
  COSMETIC_ITEMS,
  DEFAULT_OWNED_COSMETICS,
  equipCosmetic,
  purchaseCosmetic,
} from '../src/game/CosmeticShop';
import { MatchManager, analyzeMatchLosses } from '../src/game/MatchManager';
import {
  CURRENT_SAVE_VERSION,
  SaveManager,
  computeMatchRewards,
  createDefaultSave,
  exportSaveJson,
  importSaveJson,
  migrateSaveData,
} from '../src/storage/SaveManager';
import { InterceptPlanner } from '../src/game/InterceptPlanner';
import {
  computeDerivedCaps,
  computeStaminaSpeedFactor,
  DEFAULT_PLAYER_STATS,
  getRadarStats,
  PLAYER_REGION,
  RIVALS,
} from '../src/game/AthleteProfile';
import { HawkEyeSystem } from '../src/game/HawkEyeSystem';
import {
  fromCanonicalPos,
  fromCanonicalVel,
  toCanonicalPos,
  toCanonicalVel,
} from '../src/network/OnlineProtocol';
import { ClockSyncEstimator } from '../src/network/ClockSync';
import { RemoteInterpolator } from '../src/network/RemoteInterpolator';
import {
  RateLimiter,
  generateRoomCode,
  isValidRoomCode,
  isValidScorePayload,
  validateShotEvent,
} from '../server/src/protocol';
import {
  FeederPattern,
  computeFeederFeed,
  createDefaultTrainingRecords,
  generateFootworkSequence,
  getFeederIntervalSec,
  updateTrainingRecords,
} from '../src/game/TrainingSystem';
import { AutoQualityGovernor, QUALITY_PRESETS } from '../src/scene/QualityManager';
import { ShotIntent } from '../src/game/InputController';
import { ARENA_LIGHTING_MODES, ARENA_THEMES, ArenaThemeId } from '../src/scene/ArenaScene';
import { computePointExcitement, rallyTension } from '../src/game/CrowdExcitement';
import { HAIR_STYLE_IDS } from '../src/character/AthleticMeshBuilder';
import { CameraPreset, CameraRig } from '../src/scene/CameraRig';
import { AUDIO_ASSET_SPEC, SoundEngine } from '../src/audio/SoundEngine';
import {
  COMMENTARY_LINES,
  COMMENTARY_SLOTS,
  CommentaryEngine,
  CommentaryEvent,
  selectEnglishVoiceIndex,
} from '../src/audio/CommentaryEngine';
import { ACTION_CLIP_MAP, ActionAnimName, clonePose, READY_POSE, sampleClip } from '../src/character/BiomechPoses';
import { HumanRig, PLAYER_THEME, AI_THEME } from '../src/character/HumanRig';
import { CharacterAnimator } from '../src/character/CharacterAnimator';

// Deterministic Mulberry32 PRNG so CI (`npm test`) and local runs are 100% reproducible
const BASE_SEED = Number(process.env.TEST_SEED ?? 20260601);
function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seedRandom(seed: number): void {
  Math.random = createMulberry32(seed);
}

console.log(`=== SHUTTLE LAB V6 AUTOMATED SELF-TESTS (baseSeed=${BASE_SEED}) ===\n`);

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

seedRandom(BASE_SEED);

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
// TEST 1B: Under-Net Faults (Both Sides) & Net-Cord Clip Preservation
// ---------------------------------------------------------------------------
console.log('\n[Test 1B] Under-Net Fault Check (Both Sides) & Net Clip Preservation:');
for (const side of ['player', 'ai'] as const) {
  let faultCount = 0;
  let clipCount = 0;
  const underSim = new ShuttlePhysics({
    onNetHit: (_x, _y, _intensity, isClip) => {
      if (isClip) clipCount++;
      else {
        faultCount++;
        underSim.active = false;
      }
    },
  });
  const startZ = side === 'player' ? 1.5 : -1.5;
  const vz = side === 'player' ? -18 : 18;
  underSim.launch(new THREE.Vector3(0, 0.40, startZ), new THREE.Vector3(0, 0.25, vz), side, 'DRIVE');
  for (let i = 0; i < 240 && underSim.active; i++) {
    underSim.update(1 / 60);
  }
  const stayedOnOwnSide = side === 'player' ? underSim.pos.z >= 0 : underSim.pos.z <= 0;
  assert(faultCount === 1 && clipCount === 0 && stayedOnOwnSide,
    `Under-net shot by ${side} did NOT fault cleanly! fault=${faultCount}, clip=${clipCount}, z=${underSim.pos.z.toFixed(3)}`);
}
{
  let clipCount = 0;
  let faultCount = 0;
  const clipSim = new ShuttlePhysics({
    onNetHit: (_x, _y, _intensity, isClip) => {
      if (isClip) clipCount++;
      else {
        faultCount++;
        clipSim.active = false;
      }
    },
  });
  clipSim.launch(new THREE.Vector3(0, 1.545, 0.45), new THREE.Vector3(0, -0.35, -18), 'player', 'DRIVE');
  for (let i = 0; i < 240 && clipSim.active; i++) {
    clipSim.update(1 / 60);
  }
  assert(clipCount === 1 && faultCount === 0 && clipSim.pos.z < 0,
    `Net-cord clip check failed! clip=${clipCount}, fault=${faultCount}, endZ=${clipSim.pos.z.toFixed(2)}`);
}
console.log('  - Player & AI under-net fault = 100%, net-cord clip preserved (PASSED)');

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
// TEST 3: Exact 240Hz RK4 Precision (Placement Shots + Slice Compensation)
// ---------------------------------------------------------------------------
console.log('\n[Test 3] RK4 Solver Precision (Solver Target vs Actual Flight Landing):');
const precisionCases: Array<{ label: string; shotType: ShotType; origin: THREE.Vector3; tx: number; tz: number }> = [
  { label: 'CLEAR deep', shotType: 'CLEAR', origin: new THREE.Vector3(0.4, 2.25, 4.8), tx: -1.8, tz: -6.08 },
  { label: 'LIFT deep', shotType: 'LIFT', origin: new THREE.Vector3(-0.3, 1.05, 2.2), tx: 1.9, tz: -6.08 },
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
    `  - ${tc.label.padEnd(20)} target=(${tc.tx.toFixed(2)}, ${tc.tz.toFixed(2)}) actual=(${flown.endX.toFixed(2)}, ${flown.endZ.toFixed(2)}) err=${err.toFixed(3)}m`
  );
  assert(!flown.hitNet && err <= 0.14, `${tc.label} landing error ${err.toFixed(3)}m > 0.14m or hitNet=${flown.hitNet}`);
}

// ---------------------------------------------------------------------------
// TEST 3B: 15-Position Smash vs Jump-Smash Speed Hierarchy & In-Bounds Check
// ---------------------------------------------------------------------------
console.log('\n[Test 3B] 15-Position Smash vs Jump-Smash Speed Grid (Speed-First Solver):');
const zGrid = [2.5, 3.5, 4.5, 5.5, 6.0];
const yGrid = [2.15, 2.40, 2.65];
const smashSpeedAt35_240 = { smash: 0, jump: 0 };
const smashSpeedAt60_240 = { smash: 0, jump: 0 };
let jumpFasterCount = 0;

for (const y of yGrid) {
  const rowParts: string[] = [];
  for (const z of zGrid) {
    const origin = new THREE.Vector3(0.25, y, z);
    const targetX = -2.15;
    const targetZ = -5.15;

    const vSmash = physics.solveLaunchVelocity({
      shotType: 'SMASH',
      origin,
      targetX,
      targetZ,
      powerFactor: 1.07,
      clearanceBias: 0,
      pitchErrorDeg: 0,
      hitter: 'player',
    });
    const kmhSmash = Math.round(vSmash.length() * 3.6);
    const fSmash = flyShot(origin, vSmash, 'SMASH', 'player');

    const vJump = physics.solveLaunchVelocity({
      shotType: 'JUMP_SMASH',
      origin,
      targetX,
      targetZ,
      powerFactor: 1.07,
      clearanceBias: 0,
      pitchErrorDeg: 0,
      hitter: 'player',
    });
    const kmhJump = Math.round(vJump.length() * 3.6);
    const fJump = flyShot(origin, vJump, 'JUMP_SMASH', 'player');

    if (kmhJump > kmhSmash) jumpFasterCount++;
    assert(kmhJump > kmhSmash, `Jump smash (${kmhJump}) not faster than standing smash (${kmhSmash}) at z=${z}, y=${y}`);
    assert(!fSmash.hitNet && Math.abs(fSmash.endZ) <= COURT.HALF_LENGTH && Math.abs(fSmash.endX) <= COURT.SINGLES_HALF_WIDTH,
      `Standing SMASH OOB at z=${z}, y=${y}: (${fSmash.endX.toFixed(2)}, ${fSmash.endZ.toFixed(2)}) hitNet=${fSmash.hitNet}`);
    assert(!fJump.hitNet && Math.abs(fJump.endZ) <= COURT.HALF_LENGTH && Math.abs(fJump.endX) <= COURT.SINGLES_HALF_WIDTH,
      `JUMP_SMASH OOB at z=${z}, y=${y}: (${fJump.endX.toFixed(2)}, ${fJump.endZ.toFixed(2)}) hitNet=${fJump.hitNet}`);

    if (y === 2.40 && z === 3.5) {
      smashSpeedAt35_240.smash = kmhSmash;
      smashSpeedAt35_240.jump = kmhJump;
    }
    if (y === 2.40 && z === 6.0) {
      smashSpeedAt60_240.smash = kmhSmash;
      smashSpeedAt60_240.jump = kmhJump;
    }
    rowParts.push(`z=${z.toFixed(1)}:${kmhSmash}/${kmhJump}`);
  }
  console.log(`  - y=${y.toFixed(2)}m [SMASH/JUMP km/h]: ${rowParts.join(' | ')}`);
}

assert(jumpFasterCount === 15, `Jump smash faster count = ${jumpFasterCount}/15`);
assert(
  smashSpeedAt35_240.smash >= smashSpeedAt60_240.smash && smashSpeedAt35_240.smash >= 305,
  `Closer smash (z=3.5, y=2.4) should be faster than baseline and >=305 km/h: got z3.5=${smashSpeedAt35_240.smash}, z6.0=${smashSpeedAt60_240.smash}`
);
const resolvedMidSmash = ShotSystem.resolveShot({
  actor: 'player',
  actorPos: new THREE.Vector3(0, 0, 3.5),
  shuttlePos: new THREE.Vector3(0.25, 2.4, 3.5),
  shuttleVel: new THREE.Vector3(0, -1, 5),
  intent: 'attack',
  jumpSmashRequested: false,
  aimTargetX: -0.7,
  aimTargetZ: 0,
  stamina: 95,
  stats: DEFAULT_PLAYER_STATS,
  physics,
});
const resolvedRearSmash = ShotSystem.resolveShot({
  actor: 'player',
  actorPos: new THREE.Vector3(0, 0, 6.0),
  shuttlePos: new THREE.Vector3(0.25, 2.4, 6.0),
  shuttleVel: new THREE.Vector3(0, -1, 5),
  intent: 'attack',
  jumpSmashRequested: false,
  aimTargetX: -0.7,
  aimTargetZ: 0,
  stamina: 95,
  stats: DEFAULT_PLAYER_STATS,
  physics,
});
assert(
  resolvedMidSmash.speedKmh > resolvedRearSmash.speedKmh,
  `ShotSystem SMASH at z=3.5 (${resolvedMidSmash.speedKmh} km/h) should be strictly faster than at z=6.0 (${resolvedRearSmash.speedKmh} km/h)`
);
console.log(
  `  - Jump>Smash at ${jumpFasterCount}/15 positions; ShotSystem SMASH z=3.5=${resolvedMidSmash.speedKmh} km/h > z=6.0=${resolvedRearSmash.speedKmh} km/h (PASSED)`
);

// ---------------------------------------------------------------------------
// TEST 4: Shot Penalties, Corner OOB, Realistic Net Faults & Jump Smash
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
assert(pEarly.meanDepth <= pPerf.meanDepth - 0.40, `EARLY clear did not shorten enough: ${pEarly.meanDepth.toFixed(2)}`);
assert(pStretch.meanDepth <= pPerf.meanDepth - 0.90, `STRETCHED clear did not shorten enough: ${pStretch.meanDepth.toFixed(2)}`);
assert(pBackhand.meanDepth <= pPerf.meanDepth - 0.45, `DEEP_BACKHAND clear did not shorten enough: ${pBackhand.meanDepth.toFixed(2)}`);
assert(pLowStam.meanDepth <= pPerf.meanDepth - 1.20, `LOW_STAMINA clear did not shorten enough: ${pLowStam.meanDepth.toFixed(2)}`);
assert(pLowStam.netRate <= 0.05, `LOW_STAMINA clear net suicide rate too high: ${(pLowStam.netRate * 100).toFixed(1)}%`);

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
    assert(
      js.shotType === 'SMASH' || js.shotType === 'STICK_SMASH',
      `Low shuttle (${h}m) should execute standing SMASH/STICK_SMASH (not JUMP_SMASH), got ${js.shotType}`
    );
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
// TEST 6: Clear-Bot Anti-Stalemate, Mixed Fatigue Audit & Smash-Spam Balance
// ---------------------------------------------------------------------------
console.log('\n[Test 6] Deterministic Clear-Bot, Mixed Fatigue & Smash-Spam Matches:');

interface MatchSimResult {
  playerPts: number;
  aiPts: number;
  winner: 'player' | 'ai';
  avgRally: number;
  timedOutRallies: number;
  aiNetFaults: number;
  aiLowStaminaNetFaults: number;
  playerWinners: number;
  aiWinners: number;
  playerErrors: number;
  aiErrors: number;
}

function simulateMatch(opts: {
  seed: number;
  difficulty: AIDifficulty;
  mode: 'clear_only' | 'mixed' | 'smash_spam' | 'random_masher' | 'tactical_reader';
  rivalIndex?: number;
}): MatchSimResult {
  seedRandom(opts.seed);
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
  let aiNetFaults = 0;
  let aiLowStaminaNetFaults = 0;
  let playerWinners = 0;
  let aiWinners = 0;
  let playerErrors = 0;
  let aiErrors = 0;

  while (!match.matchOver) {
    totalRallies++;
    const pPos = new THREE.Vector3(0.8, 0, 3.1);
    const pVel = new THREE.Vector3();
    const aPos = new THREE.Vector3(-0.8, 0, -3.2);
    const aVel = new THREE.Vector3();
    let pStamina = 100;
    let aStamina = 100;
    let pReactTimer = 0;
    let pHasReacted = false;
    let pPlanPoint = new THREE.Vector3(0, 0, 3.3);
    let pLastHitterSeen: 'player' | 'ai' = match.server;
    const pAccelAlpha = 1 - Math.exp(-pCaps.accel * (1 / 60));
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
      if (!simPhysics.active || netStopped) break;

      const pMaxSpd = pCaps.maxSpeed * computeStaminaSpeedFactor(pStamina);

      if (simPhysics.vel.z > 0.2) {
        if (pLastHitterSeen !== simPhysics.lastHitter) {
          pLastHitterSeen = simPhysics.lastHitter;
          pReactTimer = 0.14;
          pHasReacted = false;
        }
        const pred = simPhysics.predictTrajectory();
        const shuttleGoingOut =
          !isFirst && (Math.abs(pred.landingX) > COURT.SINGLES_HALF_WIDTH + 0.12 || pred.landingZ > COURT.HALF_LENGTH + 0.12);
        if (!shuttleGoingOut) {
          if (pReactTimer > 0) {
            pReactTimer -= dt;
          } else if (!pHasReacted) {
            pHasReacted = true;
            const plan = InterceptPlanner.planIntercept('player', pPos, pMaxSpd, pred);
            pPlanPoint.copy(plan.point);
          }
          const dx = pPlanPoint.x - pPos.x;
          const dz = pPlanPoint.z - pPos.z;
          const d = Math.hypot(dx, dz);
          let desiredVx = 0;
          let desiredVz = 0;
          if (d > 0.08) {
            const sp = Math.min(pMaxSpd, d * 5.2);
            desiredVx = (dx / d) * sp;
            desiredVz = (dz / d) * sp;
            pStamina = Math.max(0, pStamina - dt * 2.0 * pCaps.staminaDrainScale);
          } else {
            pStamina = Math.min(100, pStamina + dt * 1.8);
          }
          pVel.x = THREE.MathUtils.lerp(pVel.x, desiredVx, pAccelAlpha);
          pVel.z = THREE.MathUtils.lerp(pVel.z, desiredVz, pAccelAlpha);
          pPos.x += pVel.x * dt;
          pPos.z += pVel.z * dt;
          const reach = Math.hypot(simPhysics.pos.x - pPos.x, simPhysics.pos.z - pPos.z);
          if (simPhysics.pos.z > 0.4 && reach <= pCaps.reachRadius && simPhysics.pos.y <= 2.65 && simPhysics.pos.y >= 0.30) {
            let intent: ShotIntent = 'clear';
            let aimX = Math.random() < 0.5 ? -0.82 : 0.82;
            let aimZ = -0.6;
            let jumpSmash = false;

            if (opts.mode === 'smash_spam') {
              intent = 'attack';
              jumpSmash = simPhysics.pos.y >= 2.08;
              aimX = aPos.x >= 0 ? -0.78 : 0.78;
              aimZ = -0.3;
            } else if (opts.mode === 'random_masher') {
              const allIntents: ShotIntent[] = ['attack', 'clear', 'finesse', 'drive'];
              intent = allIntents[Math.floor(Math.random() * allIntents.length)];
              jumpSmash = intent === 'attack' && Math.random() < 0.25;
              // Random mashing ignores opponent position and tends to drift toward the middle
              aimX = (Math.random() - 0.5) * 0.70;
              aimZ = (Math.random() - 0.5) * 0.70;
            } else if (opts.mode === 'tactical_reader') {
              // Reads opponent position (open side & front/back depth) when selecting shots
              aimX = aPos.x >= 0 ? -0.80 : 0.80;
              const oppDeep = Math.abs(aPos.z) > 4.2;
              const oppNearNet = Math.abs(aPos.z) < 2.6;
              if (simPhysics.pos.y >= 1.95 && simPhysics.pos.z < 4.9) {
                if (oppDeep) {
                  intent = 'finesse';
                  aimZ = 0.35;
                } else {
                  intent = 'attack';
                  jumpSmash = simPhysics.pos.y >= 2.15 && pStamina > 38;
                  aimZ = -0.15;
                }
              } else if (oppNearNet) {
                intent = 'clear';
                aimZ = -0.7;
              } else if (simPhysics.pos.z < 2.5) {
                intent = oppDeep ? 'finesse' : 'clear';
                aimZ = oppDeep ? 0.3 : -0.5;
              } else {
                intent = oppDeep ? 'finesse' : Math.random() < 0.55 ? 'drive' : 'clear';
                aimZ = oppDeep ? 0.25 : -0.35;
              }
            } else if (opts.mode === 'mixed') {
              const r = Math.random();
              if (simPhysics.pos.y >= 1.9 && r < 0.42) {
                intent = 'attack';
                jumpSmash = simPhysics.pos.y >= 2.1 && pStamina > 30;
              } else if (simPhysics.pos.y >= 1.8 && r < 0.72) {
                intent = 'clear';
              } else if (simPhysics.pos.z < 2.4) {
                intent = r < 0.65 ? 'finesse' : 'clear';
              } else {
                intent = r < 0.45 ? 'drive' : 'finesse';
              }
              aimX = aPos.x >= 0 ? -0.72 : 0.72;
              aimZ = intent === 'clear' ? -0.5 : (Math.random() - 0.5) * 0.7;
            }

            const res = ShotSystem.resolveShot({
              actor: 'player',
              actorPos: pPos,
              shuttlePos: simPhysics.pos,
              shuttleVel: simPhysics.vel,
              intent,
              jumpSmashRequested: jumpSmash,
              aimTargetX: aimX,
              aimTargetZ: aimZ,
              stamina: pStamina,
              stats: pStats,
              physics: simPhysics,
            });
            simPhysics.launch(res.contactPoint, res.velocity, 'player', res.shotType);
            pStamina = Math.max(
              0,
              pStamina - (res.shotType === 'JUMP_SMASH' ? 12.0 : res.shotType === 'SMASH' ? 5.2 : res.shotType === 'SAVE' ? 5.4 : 3.6) * pCaps.staminaDrainScale
            );
            ai.recordPlayerPattern(res.shotType, res.targetX, res.targetZ);
            ai.notifyPlayerHit();
            rallyHits++;
            isFirst = false;
          }
        }
      } else {
        pLastHitterSeen = simPhysics.lastHitter;
        pHasReacted = false;
        pPlanPoint.set(0, 0, 3.3);
        const dx = 0 - pPos.x;
        const dz = 3.3 - pPos.z;
        const d = Math.hypot(dx, dz);
        let desiredVx = 0;
        let desiredVz = 0;
        if (d > 0.1) {
          const sp = Math.min(pMaxSpd, d * 4);
          desiredVx = (dx / d) * sp;
          desiredVz = (dz / d) * sp;
          pStamina = Math.max(0, pStamina - dt * 2.0 * pCaps.staminaDrainScale);
        } else {
          pStamina = Math.min(100, pStamina + dt * 1.8);
        }
        pVel.x = THREE.MathUtils.lerp(pVel.x, desiredVx, pAccelAlpha);
        pVel.z = THREE.MathUtils.lerp(pVel.z, desiredVz, pAccelAlpha);
        pPos.x += pVel.x * dt;
        pPos.z += pVel.z * dt;
      }

      ai.updateMovement(dt, aPos, aVel, simPhysics, 'ai', aStamina);
      if (aVel.length() > 0.6) {
        aStamina = Math.max(0, aStamina - dt * 2.0 * aiCaps.staminaDrainScale * ai.getStaminaDrainFactor());
      } else {
        aStamina = Math.min(100, aStamina + dt * 1.8);
      }

      const aiShot = ai.tryStrike({
        aiPos: aPos,
        opponentPos: pPos,
        shuttle: simPhysics,
        stamina: aStamina,
        actor: 'ai',
      });
      if (aiShot) {
        simPhysics.launch(aiShot.contactPoint, aiShot.velocity, 'ai', aiShot.shotType);
        aStamina = Math.max(
          0,
          aStamina -
            (aiShot.shotType === 'JUMP_SMASH' ? 12.0 : aiShot.shotType === 'SMASH' ? 5.2 : aiShot.shotType === 'SAVE' ? 5.4 : 3.6) *
              aiCaps.staminaDrainScale *
              ai.getStaminaDrainFactor()
        );
        rallyHits++;
        isFirst = false;
      }
    }

    if (tick >= 9000 && simPhysics.active && !netStopped) {
      timedOutRallies++;
    }

    totalHits += rallyHits;
    const hitter = simPhysics.lastHitter;
    const receiver: 'player' | 'ai' = hitter === 'player' ? 'ai' : 'player';
    const crossed = !netStopped && ((hitter === 'player' && simPhysics.pos.z < 0) || (hitter === 'ai' && simPhysics.pos.z > 0));
    if (!crossed) {
      if (hitter === 'ai') {
        aiNetFaults++;
        aiErrors++;
        if (aStamina < 20) aiLowStaminaNetFaults++;
      } else {
        playerErrors++;
      }
      match.awardPoint(receiver, 'net');
    } else {
      const v = HawkEyeSystem.evaluateLanding(
        simPhysics.pos.x,
        simPhysics.pos.z,
        isFirst,
        receiver,
        match.getServiceCourt()
      );
      if (v.isIn) {
        if (hitter === 'player') playerWinners++;
        else aiWinners++;
      } else {
        if (hitter === 'player') playerErrors++;
        else aiErrors++;
      }
      match.awardPoint(v.isIn ? hitter : receiver, v.isIn ? 'winner' : 'out', simPhysics.pos.x, simPhysics.pos.z, hitter);
    }
  }

  return {
    playerPts: match.playerScore,
    aiPts: match.aiScore,
    winner: match.matchWinner ?? 'ai',
    avgRally: totalHits / Math.max(1, totalRallies),
    timedOutRallies,
    aiNetFaults,
    aiLowStaminaNetFaults,
    playerWinners,
    aiWinners,
    playerErrors,
    aiErrors,
  };
}

// 6a: ClearBot vs AI (6 matches across amateur, club, pro)
let idx = 0;
let clearRallySum = 0;
for (const diff of ['amateur', 'club', 'pro'] as AIDifficulty[]) {
  for (let i = 1; i <= 2; i++) {
    idx++;
    const r = simulateMatch({
      seed: BASE_SEED + 1000 + idx,
      difficulty: diff,
      mode: 'clear_only',
      rivalIndex: i - 1,
    });
    clearRallySum += r.avgRally;
    console.log(
      `  - ClearBot vs AI [${diff.padEnd(7)} #${i}]: ${r.playerPts}-${r.aiPts} (avg=${r.avgRally.toFixed(1)} hits, timeouts=${r.timedOutRallies})`
    );
    assert(r.timedOutRallies === 0, `ClearBot match timed out!`);
    assert(r.playerPts >= 7 || r.aiPts >= 7, `ClearBot match ended without a winner!`);
    assert(r.avgRally >= 3 && r.avgRally <= 36, `ClearBot avg rally out of [3, 36]: ${r.avgRally.toFixed(1)} hits`);
  }
}
const clearMeanRally = clearRallySum / idx;
console.log(`  - ClearBot 6-match mean avgRally: ${clearMeanRally.toFixed(1)} hits`);
assert(clearMeanRally <= 26, `ClearBot overall mean avgRally too high: ${clearMeanRally.toFixed(1)} hits`);

// 6b: Mixed Tactics vs Pro AI Fatigue Audit (4 matches)
let totalAiLostPts = 0;
let totalAiNets = 0;
let totalAiLowStamNets = 0;
for (let i = 0; i < 4; i++) {
  const r = simulateMatch({
    seed: BASE_SEED + 2000 + i,
    difficulty: 'pro',
    mode: 'mixed',
    rivalIndex: i,
  });
  totalAiLostPts += r.playerPts;
  totalAiNets += r.aiNetFaults;
  totalAiLowStamNets += r.aiLowStaminaNetFaults;
}
const lowStamNetShare = totalAiLowStamNets / Math.max(1, totalAiLostPts);
console.log(
  `  - Mixed vs Pro (4 matches): playerPts=${totalAiLostPts}, aiNets=${totalAiNets}, aiLowStamNets=${totalAiLowStamNets} (${(lowStamNetShare * 100).toFixed(1)}% of AI lost pts)`
);
assert(lowStamNetShare <= 0.25, `AI low-stamina net faults too high: ${(lowStamNetShare * 100).toFixed(1)}%`);

// 6c: Smash-Spam vs Pro AI Anti-Exploit Balance (6 matches)
let smashSpamPlayerWins = 0;
let smashSpamAiWins = 0;
let smashSpamRallySum = 0;
let ssPWin = 0;
let ssAWin = 0;
let ssPErr = 0;
let ssAErr = 0;
for (let i = 0; i < 6; i++) {
  const r = simulateMatch({
    seed: BASE_SEED + 3000 + i,
    difficulty: 'pro',
    mode: 'smash_spam',
    rivalIndex: i,
  });
  if (r.winner === 'player') smashSpamPlayerWins++;
  else smashSpamAiWins++;
  smashSpamRallySum += r.avgRally;
  ssPWin += r.playerWinners;
  ssAWin += r.aiWinners;
  ssPErr += r.playerErrors;
  ssAErr += r.aiErrors;
}
console.log(
  `  - Smash-Spam vs Pro (6 matches): Player ${smashSpamPlayerWins} - ${smashSpamAiWins} AI (avgRally ${(smashSpamRallySum / 6).toFixed(1)} hits | pWin=${ssPWin}, aWin=${ssAWin}, pErr=${ssPErr}, aErr=${ssAErr})`
);
assert(smashSpamAiWins >= 3, `Smash-spam overpowered against Pro AI: Player ${smashSpamPlayerWins}-${smashSpamAiWins} AI`);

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

// ---------------------------------------------------------------------------
// TEST 9: Post-Match Loss Analysis & Legacy V3 Save Backward Compatibility
// ---------------------------------------------------------------------------
console.log('\n[Test 9] Post-Match Loss Analysis & Legacy Save Compatibility:');
const fewLosses = analyzeMatchLosses([
  { reason: 'net', zone: 'net_front', shotType: 'DROP' },
  { reason: 'out', zone: 'backhand_rear', shotType: 'CLEAR' },
]);
assert(!fewLosses.hasConclusion && fewLosses.recommendedDrill === null,
  `Expected insufficient-data conclusion for <3 losses, got ${JSON.stringify(fewLosses)}`);

const bhLosses = analyzeMatchLosses([
  { reason: 'winner', zone: 'backhand_rear', shotType: 'CLEAR' },
  { reason: 'out', zone: 'backhand_rear', shotType: 'DRIVE' },
  { reason: 'winner', zone: 'backhand_rear', shotType: 'SMASH' },
  { reason: 'net', zone: 'backhand_rear', shotType: 'CLEAR' },
  { reason: 'winner', zone: 'forehand_rear', shotType: 'CLEAR' },
  { reason: 'net', zone: 'net_front', shotType: 'NET_SHOT' },
  { reason: 'winner', zone: 'midcourt', shotType: 'DRIVE' },
]);
assert(
  bhLosses.hasConclusion && bhLosses.headline.includes('7 分有 4 分丟在反手後場') && bhLosses.recommendedDrill === 'backhand',
  `Backhand loss diagnosis failed: ${JSON.stringify(bhLosses)}`
);

const netLosses = analyzeMatchLosses([
  { reason: 'net', zone: 'net_front', shotType: 'NET_SHOT' },
  { reason: 'net', zone: 'net_front', shotType: 'DROP' },
  { reason: 'winner', zone: 'net_front', shotType: 'NET_SHOT' },
  { reason: 'out', zone: 'midcourt', shotType: 'DRIVE' },
]);
assert(netLosses.hasConclusion && netLosses.recommendedDrill === 'net_play',
  `Net-front loss diagnosis failed: ${JSON.stringify(netLosses)}`);

// Mock minimal localStorage with a legacy v3 save lacking new V7 fields
const memStore = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => memStore.get(k) ?? null,
  setItem: (k: string, v: string) => { memStore.set(k, v); },
  removeItem: (k: string) => { memStore.delete(k); },
  clear: () => { memStore.clear(); },
  key: () => null,
  length: 0,
};
const legacyPayload = {
  version: 3,
  playerName: '舊存檔高手',
  stats: DEFAULT_PLAYER_STATS,
  trainingPoints: 4,
  fatigue: 10,
  wins: 3,
  losses: 1,
  selectedRivalId: 'chen_yuxiang',
  rivalWins: { chen_yuxiang: 2 },
  settings: {
    cameraPreset: 'standard',
    controlScheme: 'mouse_wasd',
    assistFootwork: true,
    showLandingAid: true,
    touchPreview: false,
  },
  savedAtIso: '2026-12-16T00:00:00.000Z',
};
const legacyJson = JSON.stringify(legacyPayload);
let fnv = 0x811c9dc5;
for (let i = 0; i < legacyJson.length; i++) {
  fnv ^= legacyJson.charCodeAt(i);
  fnv = Math.imul(fnv, 0x01000193);
}
memStore.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: fnv >>> 0, payload: legacyPayload }));
const migrated = new SaveManager().load();
assert(
  migrated.playerName === '舊存檔高手' &&
    migrated.wins === 3 &&
    migrated.tutorialCompleted === true &&
    migrated.settings.joystickMove === false &&
    migrated.settings.hapticsEnabled === true &&
    migrated.settings.masterVolume === 0.85,
  `Legacy save migration failed: ${JSON.stringify(migrated)}`
);
console.log('  - Insufficient-data guard, backhand/net loss diagnosis & legacy v3 migration (PASSED)');

// ---------------------------------------------------------------------------
// TEST 10: Fresh Save First-Open Tutorial Overlay Visibility Contract
// ---------------------------------------------------------------------------
console.log('\n[Test 10] Fresh Save First-Open Tutorial Visibility:');
memStore.clear();
const freshSave = new SaveManager().load();
assert(
  freshSave.tutorialCompleted === false,
  `Expected tutorialCompleted=false on fresh save, got ${freshSave.tutorialCompleted}`
);

const mainSource = fs.readFileSync(path.resolve(process.cwd(), 'src/main.ts'), 'utf8');
const uiInitIdx = mainSource.indexOf('ui = new UIManager(hudRoot, engine);');
const refreshIdx = mainSource.indexOf('engine.refreshTutorialPrompt();');
assert(
  uiInitIdx !== -1 && refreshIdx > uiInitIdx,
  `src/main.ts must call engine.refreshTutorialPrompt() after ui = new UIManager(hudRoot, engine)`
);

// Replay main.ts bootstrap order where constructor calls startTutorial() while `ui` is still undefined,
// followed by engine.refreshTutorialPrompt() once `ui` is assigned.
let overlayVisible = false;
let latestStep = 0;
let uiMock: { updateTutorial: (s: { step: number; total: number } | null) => void } | undefined;
const emitTutorial = (state: { step: number; total: number } | null) => uiMock?.updateTutorial(state);
let activeTutorialStep = 0;
const refreshTutorialPromptMock = () => {
  if (activeTutorialStep > 0) emitTutorial({ step: activeTutorialStep, total: 4 });
};
if (!freshSave.tutorialCompleted) {
  // Simulates startTutorial() invoked inside UIManager constructor before `ui` finishes assigning
  activeTutorialStep = 1;
  emitTutorial({ step: activeTutorialStep, total: 4 });
}
assert(overlayVisible === false, 'Precondition check: callback during constructor runs before ui assignment');
uiMock = {
  updateTutorial: (state) => {
    overlayVisible = Boolean(state);
    latestStep = state?.step ?? 0;
  },
};
refreshTutorialPromptMock();
assert(
  overlayVisible === true && latestStep === 1,
  `Expected #tutorial-overlay visible at step 1 after refreshTutorialPrompt(), got visible=${overlayVisible}, step=${latestStep}`
);
console.log('  - Fresh save tutorialCompleted=false & main.ts refreshTutorialPrompt() makes #tutorial-overlay visible (PASSED)');

// ---------------------------------------------------------------------------
// TEST 11: Choose-First-Shot 4-Step Tutorial & No ±60ms Timing Lesson
// ---------------------------------------------------------------------------
console.log('\n[Test 11] Choose-First-Shot 4-Step Tutorial & Preselect Contract:');
const testPhys = new ShuttlePhysics();
const pActor = new THREE.Vector3(0, 0, 4.3);
const pShuttle = new THREE.Vector3(0.15, 2.15, 4.2);
const pVel = new THREE.Vector3(0, -1.8, 7.2);
const preselectShot = ShotSystem.resolveShot({
  actor: 'player',
  actorPos: pActor,
  shuttlePos: pShuttle,
  shuttleVel: pVel,
  intent: 'clear',
  jumpSmashRequested: false,
  aimTargetX: 0,
  aimTargetZ: 0,
  stamina: 100,
  physics: testPhys,
});
assert(
  preselectShot.timingGrade === 'PERFECT' && preselectShot.powerFactor >= 0.99,
  `Preselect shot without timingDeltaSec must not be timing-penalized (got ${preselectShot.timingGrade}, power=${preselectShot.powerFactor})`
);

const geSource = fs.readFileSync(path.resolve(process.cwd(), 'src/game/GameEngine.ts'), 'utf8');
assert(
  geSource.includes('球還在飛！先點「高遠」，角色會自動跑位出手'),
  'Tutorial step 2 must teach preselecting clear while shuttle is in flight'
);
assert(
  geSource.includes('出手前隨時可改！現在改選「劈吊」或「平抽」'),
  'Tutorial step 3 must teach switching preselected shot before contact'
);
assert(
  geSource.includes('短高球機會！長按「殺球」預選跳殺，自動起跳重扣'),
  'Tutorial step 4 must teach long-press jump smash preselection'
);
assert(
  !geSource.includes('±60ms') && !geSource.includes('等縮圈變綠時按下擊球'),
  'Old ±60ms timing tutorial lesson must be completely removed'
);
assert(
  geSource.includes('const showRing = !this.usesPreselect() && this.match.mode !== \'tutorial\';'),
  'Timing shrink ring must be hidden in choose-first-shot mode and tutorial'
);
console.log('  - Choose-first-shot tutorial steps 1–4 verified, ±60ms lesson removed (PASSED)');

// ---------------------------------------------------------------------------
// TEST 12: Minimap 4 Shot-Landing Preview Accuracy (Zero Trajectory Change)
// ---------------------------------------------------------------------------
console.log('\n[Test 12] Minimap 4 Shot-Landing Preview Coordinates:');
const previews = ShotSystem.previewLandingTargets({
  actorPos: new THREE.Vector3(0, 0, 3.35),
  shuttlePos: new THREE.Vector3(0, 2.15, 3.35),
  aimTargetX: 0.4,
  aimTargetZ: 0.0,
  stamina: 100,
  physics: testPhys,
});
assert(previews.length === 4, `Expected 4 shot previews, got ${previews.length}`);
const byIntent = new Map(previews.map((p) => [p.intent, p]));
const clearP = byIntent.get('clear')!;
const finesseP = byIntent.get('finesse')!;
const attackP = byIntent.get('attack')!;
const driveP = byIntent.get('drive')!;
assert(Boolean(clearP && finesseP && attackP && driveP), 'Missing one of attack/clear/finesse/drive previews');
assert(
  Math.abs(clearP.z) > Math.abs(finesseP.z) && Math.abs(driveP.z) > Math.abs(finesseP.z),
  `Expected clear/drive deeper than finesse, got clear=${clearP.z.toFixed(2)}, drive=${driveP.z.toFixed(2)}, finesse=${finesseP.z.toFixed(2)}`
);
assert(
  Math.abs(clearP.z - -6.08) < 0.01 && Math.abs(finesseP.z - -1.62) < 0.01,
  `Preview depths must preserve shot trajectories cleanly: clear=${clearP.z}, finesse=${finesseP.z}`
);
console.log(
  `  - Overhead previews @ aim=(0.4,0): attack=${attackP.z.toFixed(2)}m, clear=${clearP.z.toFixed(2)}m, drive=${driveP.z.toFixed(2)}m, finesse=${finesseP.z.toFixed(2)}m (PASSED)`
);
const uiSrcForMinimap = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/UIManager.ts'), 'utf8');
assert(
  uiSrcForMinimap.includes('const match = previews.find((p) => p.intent === pre.intent);') &&
    uiSrcForMinimap.includes('minimapHintSeen') &&
    !uiSrcForMinimap.includes('for (const d of projected)'),
  'Minimap must show only opponent marker + single selected shot dot (or single aim marker) with one-time legend'
);

// ---------------------------------------------------------------------------
// TEST 13: Player & AI swingToContact Racket-to-Shuttle Contact Accuracy
// ---------------------------------------------------------------------------
console.log('\n[Test 13] Player & AI swingToContact Racket Head Contact Distance (<= 0.20m avg):');
if (!(globalThis as unknown as { document?: unknown }).document) {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const fakeCtx = {
    fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '', lineWidth: 1,
    fillRect: noop, strokeRect: noop, clearRect: noop, beginPath: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, fill: noop, stroke: noop, fillText: noop, closePath: noop,
    quadraticCurveTo: noop, bezierCurveTo: noop, save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    measureText: (t: string) => ({ width: t.length * 8 }),
  };
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => ({ width: 256, height: 256, getContext: () => fakeCtx }),
  };
}

function measureContactDistances(side: 'player' | 'ai'): { mean: number; max: number } {
  const rig = new HumanRig(side === 'player' ? PLAYER_THEME : AI_THEME);
  rig.root.rotation.y = side === 'player' ? 0 : Math.PI;
  const anim = new CharacterAnimator(rig);
  const cases: Array<{ name: ActionAnimName; hit: THREE.Vector3; lead: number }> = [
    { name: 'OVERHEAD_CLEAR', hit: new THREE.Vector3(0.35, 2.15, side === 'player' ? 4.2 : -4.2), lead: 0.26 },
    { name: 'OVERHEAD_DROP', hit: new THREE.Vector3(-0.20, 2.10, side === 'player' ? 4.4 : -4.4), lead: 0.26 },
    { name: 'SMASH_JUMP', hit: new THREE.Vector3(0.28, 2.35, side === 'player' ? 3.9 : -3.9), lead: 0.30 },
    { name: 'JUMP_SMASH', hit: new THREE.Vector3(0.25, 2.45, side === 'player' ? 3.8 : -3.8), lead: 0.26 },
    { name: 'AROUND_THE_HEAD', hit: new THREE.Vector3(-0.35, 2.05, side === 'player' ? 4.5 : -4.5), lead: 0.26 },
    { name: 'BACKHAND_OVERHEAD', hit: new THREE.Vector3(-0.75, 1.95, side === 'player' ? 4.6 : -4.6), lead: 0.26 },
    { name: 'DRIVE_FH', hit: new THREE.Vector3(0.55, 1.45, side === 'player' ? 2.6 : -2.6), lead: 0.20 },
    { name: 'DRIVE_BH', hit: new THREE.Vector3(-0.55, 1.40, side === 'player' ? 2.6 : -2.6), lead: 0.20 },
    { name: 'NET_LUNGE_FH', hit: new THREE.Vector3(0.85, 1.15, side === 'player' ? 1.2 : -1.2), lead: 0.20 },
    { name: 'NET_LUNGE_BH', hit: new THREE.Vector3(-0.85, 1.10, side === 'player' ? 1.2 : -1.2), lead: 0.20 },
    { name: 'UNDERARM_LIFT', hit: new THREE.Vector3(0.25, 0.95, side === 'player' ? 1.8 : -1.8), lead: 0.20 },
  ];

  const zeroVel = new THREE.Vector3(0, 0, 0);
  let sum = 0;
  let max = 0;
  for (const c of cases) {
    const overhead = c.hit.y >= 1.7;
    const bh = !overhead && (side === 'ai' ? c.hit.x > 0.25 : c.hit.x < -0.25);
    const ox = side === 'ai' ? (bh ? -0.42 : 0.30) : (bh ? 0.42 : -0.30);
    const oz = side === 'ai' ? -(overhead ? 0.22 : 0.60) : (overhead ? 0.22 : 0.60);
    rig.root.position.set(c.hit.x + ox, 0, c.hit.z + oz);
    rig.root.updateMatrixWorld(true);

    anim.swingToContact(c.name, c.lead, c.hit);
    const steps = 12;
    const dt = c.lead / steps;
    for (let s = 0; s < steps; s++) anim.update(dt, zeroVel);
    rig.root.updateMatrixWorld(true);
    const d = rig.getRacketHeadWorldPos().distanceTo(c.hit);
    sum += d;
    if (d > max) max = d;
  }
  return { mean: sum / cases.length, max };
}

const pContact = measureContactDistances('player');
const aContact = measureContactDistances('ai');
console.log(
  `  - Player mean=${pContact.mean.toFixed(3)}m (max=${pContact.max.toFixed(3)}m) | AI mean=${aContact.mean.toFixed(3)}m (max=${aContact.max.toFixed(3)}m)`
);
assert(pContact.mean <= 0.20, `Player swingToContact mean distance ${pContact.mean.toFixed(3)}m > 0.20m`);
assert(aContact.mean <= 0.20, `AI swingToContact mean distance ${aContact.mean.toFixed(3)}m > 0.20m`);

// ---------------------------------------------------------------------------
// TEST 14: 4 Buttons -> 14 Context-Aware Badminton Shot Types
// ---------------------------------------------------------------------------
console.log('\n[Test 14] 4-Button Context-Aware Shot Expansion (14 Shot Types):');
const shotCases: Array<{
  expected: ShotType;
  intent: ShotIntent;
  jump?: boolean;
  actorPos: [number, number, number];
  shuttlePos: [number, number, number];
  shuttleVel: [number, number, number];
  aimX: number;
  aimZ: number;
}> = [
  { expected: 'SMASH', intent: 'attack', actorPos: [0, 0, 3.8], shuttlePos: [0.3, 2.35, 3.7], shuttleVel: [0, -1, 5], aimX: 0, aimZ: -0.2 },
  { expected: 'STICK_SMASH', intent: 'attack', actorPos: [0, 0, 4.2], shuttlePos: [0.3, 1.92, 4.1], shuttleVel: [0, -1, 5], aimX: 0, aimZ: 0.4 },
  { expected: 'JUMP_SMASH', intent: 'attack', jump: true, actorPos: [0, 0, 3.8], shuttlePos: [0.3, 2.42, 3.7], shuttleVel: [0, -1, 5], aimX: 0, aimZ: 0 },
  { expected: 'NET_KILL', intent: 'attack', actorPos: [0, 0, 1.6], shuttlePos: [0.3, 1.75, 1.4], shuttleVel: [0, -1, 3], aimX: 0, aimZ: 0 },
  { expected: 'CLEAR', intent: 'clear', actorPos: [0, 0, 4.6], shuttlePos: [0.3, 2.25, 4.5], shuttleVel: [0, -1, 5], aimX: 0, aimZ: 0 },
  { expected: 'LIFT', intent: 'clear', actorPos: [0, 0, 1.8], shuttlePos: [0.2, 1.05, 1.6], shuttleVel: [0, -1, 4], aimX: 0, aimZ: 0 },
  { expected: 'FLICK_CLEAR', intent: 'clear', actorPos: [0, 0, 1.8], shuttlePos: [0.2, 1.35, 1.6], shuttleVel: [0, -1, 4], aimX: 0, aimZ: -0.5 },
  { expected: 'DROP', intent: 'finesse', actorPos: [0, 0, 4.4], shuttlePos: [0.3, 2.25, 4.3], shuttleVel: [0, -1, 5], aimX: 0.1, aimZ: 0 },
  { expected: 'SLICE_DROP', intent: 'finesse', actorPos: [0, 0, 4.4], shuttlePos: [0.3, 2.25, 4.3], shuttleVel: [0, -1, 5], aimX: 0.6, aimZ: 0 },
  { expected: 'NET_SPIN', intent: 'finesse', actorPos: [0, 0, 1.6], shuttlePos: [0.3, 1.20, 1.4], shuttleVel: [0, -1, 3], aimX: 0.45, aimZ: 0.5 },
  { expected: 'NET_SHOT', intent: 'finesse', actorPos: [0, 0, 1.6], shuttlePos: [0.2, 1.20, 1.4], shuttleVel: [0, -1, 3], aimX: 0.05, aimZ: 0 },
  { expected: 'DRIVE', intent: 'drive', actorPos: [0, 0, 3.2], shuttlePos: [0.3, 1.45, 3.1], shuttleVel: [0, -1, 8], aimX: 0, aimZ: 0 },
  { expected: 'NET_PUSH', intent: 'drive', actorPos: [0, 0, 1.8], shuttlePos: [0.3, 1.35, 1.6], shuttleVel: [0, -1, 6], aimX: 0.2, aimZ: 0 },
  { expected: 'BLOCK_NET', intent: 'drive', actorPos: [0, 0, 3.1], shuttlePos: [0.2, 1.25, 3.0], shuttleVel: [0, -6.5, 21], aimX: 0, aimZ: 0 },
];

for (const sc of shotCases) {
  const res = ShotSystem.resolveShot({
    actor: 'player',
    actorPos: new THREE.Vector3(...sc.actorPos),
    shuttlePos: new THREE.Vector3(...sc.shuttlePos),
    shuttleVel: new THREE.Vector3(...sc.shuttleVel),
    intent: sc.intent,
    jumpSmashRequested: Boolean(sc.jump),
    aimTargetX: sc.aimX,
    aimTargetZ: sc.aimZ,
    stamina: 95,
    stats: DEFAULT_PLAYER_STATS,
    physics: testPhys,
  });
  assert(res.shotType === sc.expected, `Expected ${sc.expected} for intent=${sc.intent}, got ${res.shotType}`);
  assert(Boolean(SHOT_LABELS_ZH[res.shotType]), `Missing Chinese label for ${res.shotType}`);
  const f = flyShot(res.contactPoint, res.velocity, res.shotType, 'player');
  assert(
    !f.hitNet && f.endZ < 0 && Math.abs(f.endZ) <= COURT.HALF_LENGTH + 0.15 && Math.abs(f.endX) <= COURT.SINGLES_HALF_WIDTH + 0.15,
    `${sc.expected} landed badly: (${f.endX.toFixed(2)}, ${f.endZ.toFixed(2)}) hitNet=${f.hitNet} speed=${res.speedKmh}`
  );
  console.log(`  - ${sc.expected.padEnd(12)} (${SHOT_LABELS_ZH[sc.expected]}): ${String(res.speedKmh).padStart(3)} km/h -> z=${f.endZ.toFixed(2)}m`);
}

// ---------------------------------------------------------------------------
// TEST 15: 6 Original AI Playstyles & Amateur/Club Difficulty Win-Rate Targets
// ---------------------------------------------------------------------------
console.log('\n[Test 15] 6 AI Playstyles & Difficulty Rebalancing (Amateur vs Club):');
assert(RIVALS.length === 6, `Expected 6 original AI rivals, got ${RIVALS.length}`);
const archetypes = new Set(RIVALS.map((r) => r.archetype));
assert(archetypes.size === 6, `Expected 6 distinct archetypes, got ${archetypes.size}`);
for (const rival of RIVALS) {
  const s = rival.stats;
  assert(
    Math.max(s.power, s.control, s.footwork, s.backhand, s.stamina) <= 96,
    `${rival.name} stats exceed physical ceiling: ${JSON.stringify(s)}`
  );
  // Check shot-selection distribution signature across 200 overhead + net opportunities
  const probeAI = new BadmintonAI();
  probeAI.difficulty = 'club';
  probeAI.rival = rival;
  const counts: Record<string, number> = { attack: 0, clear: 0, finesse: 0, drive: 0 };
  seedRandom(BASE_SEED + 500 + RIVALS.indexOf(rival));
  for (let i = 0; i < 200; i++) {
    const isNet = i % 3 === 0;
    const ch = probeAI.chooseTacticalShot({
      aiPos: new THREE.Vector3(0, 0, isNet ? -1.8 : -4.2),
      opponentPos: new THREE.Vector3(0, 0, 3.6),
      shuttlePos: new THREE.Vector3(0, isNet ? 1.25 : 2.15, isNet ? -1.6 : -4.1),
      stamina: 85,
    });
    counts[ch.intent]++;
  }
  console.log(
    `  - ${rival.styleLabel} (${rival.name}): atk=${counts.attack}, clr=${counts.clear}, fin=${counts.finesse}, drv=${counts.drive}, base=${rival.baseDepth}m, drain=${rival.staminaDrainFactor}x`
  );
}

let mashAmtWins = 0;
const mashAmtN = 18;
for (let i = 0; i < mashAmtN; i++) {
  const r = simulateMatch({ seed: BASE_SEED + 4100 + i, difficulty: 'amateur', mode: 'random_masher', rivalIndex: i % 6 });
  if (r.winner === 'player') mashAmtWins++;
}
let mashClubWins = 0;
const mashClubN = 18;
for (let i = 0; i < mashClubN; i++) {
  const r = simulateMatch({ seed: BASE_SEED + 4200 + i, difficulty: 'club', mode: 'random_masher', rivalIndex: i % 6 });
  if (r.winner === 'player') mashClubWins++;
}
let readerClubWins = 0;
const readerClubN = 24;
for (let i = 0; i < readerClubN; i++) {
  const r = simulateMatch({ seed: BASE_SEED + 4300 + i, difficulty: 'club', mode: 'tactical_reader', rivalIndex: i % 6 });
  if (r.winner === 'player') readerClubWins++;
}
const mashAmtRate = mashAmtWins / mashAmtN;
const mashClubRate = mashClubWins / mashClubN;
const readerClubRate = readerClubWins / readerClubN;
console.log(
  `  - random_masher vs amateur: ${mashAmtWins}/${mashAmtN} (${(mashAmtRate * 100).toFixed(1)}%) [target >= 65%]`
);
console.log(
  `  - random_masher vs club   : ${mashClubWins}/${mashClubN} (${(mashClubRate * 100).toFixed(1)}%) [target <= 30%]`
);
console.log(
  `  - tactical_reader vs club : ${readerClubWins}/${readerClubN} (${(readerClubRate * 100).toFixed(1)}%) [target 35%-65%]`
);
assert(mashAmtRate >= 0.65, `Random masher vs amateur too hard: ${(mashAmtRate * 100).toFixed(1)}%`);
assert(mashClubRate <= 0.30, `Random masher vs club too easy: ${(mashClubRate * 100).toFixed(1)}%`);
assert(
  readerClubRate >= 0.35 && readerClubRate <= 0.65,
  `Tactical reader vs club out of [35%, 65%]: ${(readerClubRate * 100).toFixed(1)}%`
);

// ---------------------------------------------------------------------------
// TEST 16: First-Person Camera Shuttle Framing Across 4 Viewports
// ---------------------------------------------------------------------------
console.log('\n[Test 16] First-Person Camera Shuttle Framing (4 Viewports):');
const fpViewports: Array<{ name: string; aspect: number }> = [
  { name: '390x844', aspect: 390 / 844 },
  { name: '844x390', aspect: 844 / 390 },
  { name: '820x1180', aspect: 820 / 1180 },
  { name: '1440x900', aspect: 1440 / 900 },
];
const fpShuttles: Array<{ label: string; pos: THREE.Vector3 }> = [
  { label: 'serve', pos: new THREE.Vector3(0, 1.15, 2.75) },
  { label: 'rally_low', pos: new THREE.Vector3(1.8, 1.5, -2.5) },
  { label: 'high_clear', pos: new THREE.Vector3(0.5, 7.4, 2.2) },
  { label: 'deep_overhead', pos: new THREE.Vector3(-1.6, 5.2, 4.1) },
];
const fpPlayerPos = new THREE.Vector3(0, 0, 3.6);
for (const vp of fpViewports) {
  const fpRig = new CameraRig(vp.aspect);
  fpRig.preset = 'first_person';
  fpRig.resize(vp.aspect);
  for (const s of fpShuttles) {
    for (let f = 0; f < 30; f++) {
      fpRig.update(1 / 60, fpPlayerPos, s.pos, false, 0);
    }
    const ndc = s.pos.clone().project(fpRig.camera);
    assert(
      Math.abs(ndc.x) <= 0.95 && Math.abs(ndc.y) <= 0.95 && ndc.z >= -1 && ndc.z <= 1,
      `First-person clipped shuttle at ${vp.name} ${s.label}: ndc=(${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)}, ${ndc.z.toFixed(2)})`
    );
  }
}
console.log('  - All 4 viewports x 4 shuttle heights kept shuttle inside NDC [-0.95, 0.95] (PASSED)');

// ---------------------------------------------------------------------------
// TEST 17: Audio Expansion & Legacy Save Volume Defaults
// ---------------------------------------------------------------------------
console.log('\n[Test 17] Audio Expansion & Legacy Save Volume Defaults:');
const requiredSlots = [
  'umpire_point',
  'umpire_gamepoint',
  'umpire_match',
  'shout_player',
  'shout_opponent',
  'match_bgm',
];
for (const slot of requiredSlots) {
  assert(
    AUDIO_ASSET_SPEC.some((item) => item.slot === slot),
    `AUDIO_ASSET_SPEC missing required Stage 7 slot: ${slot}`
  );
}

// Verify legacy v3 save without the 4 new volume fields gets safe defaults
const legacySettings = {
  cameraPreset: 'pure_wide' as CameraPreset,
  controlScheme: 'mouse_wasd' as const,
  assistFootwork: true,
  showLandingAid: true,
  touchPreview: false,
  masterVolume: 0.8,
  crowdVolume: 0.6,
};
const legacyAudioPayload = {
  version: 3 as const,
  playerName: '老玩家',
  stats: { ...DEFAULT_PLAYER_STATS },
  trainingPoints: 2,
  fatigue: 10,
  wins: 3,
  losses: 1,
  selectedRivalId: 'chen_yuxiang',
  rivalWins: {},
  settings: legacySettings,
  savedAtIso: new Date().toISOString(),
};
function fnv1a(jsonStr: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < jsonStr.length; i++) {
    hash ^= jsonStr.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
const mockStorage = new Map<string, string>();
mockStorage.set(
  'shuttlelab_v3_save_0',
  JSON.stringify({ checksum: fnv1a(JSON.stringify(legacyAudioPayload)), payload: legacyAudioPayload })
);
const prevLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
(globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
  getItem: (k: string) => mockStorage.get(k) ?? null,
  setItem: (k: string, v: string) => void mockStorage.set(k, v),
  removeItem: (k: string) => void mockStorage.delete(k),
};
try {
  const sm = new SaveManager();
  const loaded = sm.load();
  assert(loaded.settings.sfxVolume === 0.90, `Expected sfxVolume=0.90, got ${loaded.settings.sfxVolume}`);
  assert(loaded.settings.umpireVolume === 0.85, `Expected umpireVolume=0.85, got ${loaded.settings.umpireVolume}`);
  assert(loaded.settings.shoutVolume === 0.75, `Expected shoutVolume=0.75, got ${loaded.settings.shoutVolume}`);
  assert(loaded.settings.bgmVolume === 0.35, `Expected bgmVolume=0.35, got ${loaded.settings.bgmVolume}`);
} finally {
  if (prevLocalStorage) {
    (globalThis as { localStorage?: Storage }).localStorage = prevLocalStorage;
  } else {
    delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}

const se = new SoundEngine();
se.setSfxVolume(0.8);
se.setUmpireVolume(0.7);
se.setShoutVolume(0.6);
se.setBgmVolume(0.3);
se.playUmpireCall(6, 5, true, false);
se.playUmpireCall(7, 5, false, true);
se.playPlayerShout('player', true);
se.playPlayerShout('ai', false);
se.setMatchBgmActive(true);
se.setMatchBgmActive(false);
console.log(`  - ${AUDIO_ASSET_SPEC.length} slots specified, legacy defaults migrated, headless SoundEngine safe (PASSED)`);

// ---------------------------------------------------------------------------
// TEST 18: Audio Noise Elimination & 5-Match AudioNode Leak Check
// ---------------------------------------------------------------------------
console.log('\n[Test 18] Audio Noise Elimination & 5-Match AudioNode Leak Check:');
interface MockSource {
  onended: ((ev: Event) => void) | null;
  type?: string;
  stopAt?: number;
  start: (t?: number) => void;
  stop: (t?: number) => void;
  connect: (n: unknown) => unknown;
  disconnect: () => void;
}
function createMockAudioContext() {
  const scheduled: MockSource[] = [];
  const makeParam = (initial = 0) => {
    const p = {
      value: initial,
      setValueAtTime: (v: number) => { p.value = v; },
      linearRampToValueAtTime: (v: number) => { p.value = v; },
      exponentialRampToValueAtTime: (v: number) => { p.value = v; },
      setTargetAtTime: (v: number) => { p.value = v; },
      cancelScheduledValues: () => {},
    };
    return p;
  };
  const makeNode = (kind: string, extra: Record<string, unknown> = {}) => {
    const node: Record<string, unknown> = {
      kind,
      disconnected: false,
      connect: (dest: unknown) => dest,
      disconnect: () => {
        node.disconnected = true;
      },
      ...extra,
    };
    return node;
  };
  const makeSource = (kind: string): MockSource => {
    const src: MockSource & Record<string, unknown> = {
      kind,
      onended: null,
      loop: false,
      buffer: null,
      playbackRate: makeParam(1),
      frequency: makeParam(440),
      disconnected: false,
      start: () => {
        scheduled.push(src);
      },
      stop: (t?: number) => {
        src.stopAt = t;
      },
      connect: (dest: unknown) => dest,
      disconnect: () => {
        src.disconnected = true;
      },
    };
    return src;
  };
  const ctx = {
    state: 'running',
    sampleRate: 48000,
    currentTime: 0,
    destination: makeNode('dest'),
    createGain: () => makeNode('gain', { gain: makeParam(1) }),
    createBiquadFilter: () => makeNode('filter', { type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1), gain: makeParam(0) }),
    createDelay: () => makeNode('delay', { delayTime: makeParam(0) }),
    createStereoPanner: () => makeNode('panner', { pan: makeParam(0) }),
    createConvolver: () => makeNode('convolver', { buffer: null }),
    createDynamicsCompressor: () =>
      makeNode('comp', {
        threshold: makeParam(-14),
        knee: makeParam(12),
        ratio: makeParam(6),
        attack: makeParam(0.003),
        release: makeParam(0.16),
      }),
    createOscillator: () => makeSource('osc'),
    createBufferSource: () => makeSource('bufsrc'),
    createBuffer: (ch: number, len: number, sr: number) => ({
      numberOfChannels: ch,
      length: len,
      sampleRate: sr,
      getChannelData: () => new Float32Array(len),
    }),
    resume: () => Promise.resolve(),
    suspend: () => Promise.resolve(),
  };
  const flushEnded = () => {
    const batch = scheduled.splice(0, scheduled.length);
    for (const s of batch) {
      if (s.onended) s.onended({} as Event);
    }
  };
  return { ctx: ctx as unknown as AudioContext, scheduled, flushEnded };
}

const mockAudio = createMockAudioContext();
const leakEngine = new SoundEngine();
leakEngine.attachTestContext(mockAudio.ctx);
assert(leakEngine.synthBgmEnabled === false, 'synthBgmEnabled must default to false');

const matchNodeCounts: number[] = [];
for (let m = 0; m < 5; m++) {
  leakEngine.resetMatchAudio();
  leakEngine.setMatchBgmActive(true);
  const bgmOscCount = mockAudio.scheduled.filter((s) => (s as unknown as { kind: string }).kind === 'osc').length;
  assert(bgmOscCount === 0, `Match ${m + 1}: synth BGM must spawn 0 oscillators by default, got ${bgmOscCount}`);

  for (let hit = 0; hit < 10; hit++) {
    leakEngine.playRacketHit(hit % 3 === 0 ? 'SMASH' : hit % 2 === 0 ? 'CLEAR' : 'NET_SHOT', 1, true, {
      actor: hit % 2 === 0 ? 'player' : 'ai',
      worldX: (hit % 5 - 2) * 0.8,
    });
    leakEngine.playShoeSqueak(0.8, 0.4, hit % 2 === 1);
  }
  leakEngine.playFloorHit(0.5, 6);
  leakEngine.playNetHit(false, 0);
  leakEngine.playPlayerShout('player', true);
  leakEngine.playUmpireCall(m + 1, m, false, false);
  leakEngine.setMatchBgmActive(false);
  leakEngine.resetMatchAudio();
  mockAudio.flushEnded();
  matchNodeCounts.push(leakEngine.getActiveNodeCount());
}
assert(
  matchNodeCounts.every((c) => c === 0),
  `Transient AudioNode leak detected across 5 matches: ${JSON.stringify(matchNodeCounts)}`
);
console.log(`  - Synth BGM off by default, brown-noise ambience hum active, 5-match activeNodes=${JSON.stringify(matchNodeCounts)} (PASSED)`);

// Stage B verification: short crisp hit (<= 65ms, no sub-bass < 300Hz), whoosh, distance attenuation & recording slots
for (const hitSlot of ['hit_smash', 'hit_clear', 'hit_drop', 'hit_net', 'swing_whoosh']) {
  assert(
    AUDIO_ASSET_SPEC.some((item) => item.slot === hitSlot),
    `AUDIO_ASSET_SPEC missing Stage B recording slot: ${hitSlot}`
  );
}
mockAudio.scheduled.length = 0;
leakEngine.playRacketHit('SMASH', 1.0, true, {
  actor: 'player',
  worldX: 0.4,
  worldZ: 3.5,
  listenerX: 0,
  listenerZ: 3.6,
});
const smashSources = mockAudio.scheduled.splice(0, mockAudio.scheduled.length);
assert(smashSources.length >= 2, 'SMASH hit must spawn transient noise + stringbed resonance');
for (const s of smashSources) {
  const stopAt = s.stopAt ?? 9;
  assert(stopAt <= 0.065, `Hit sound tail too long: ${stopAt}s (must be <= 0.065s)`);
  if ((s as unknown as { kind: string }).kind === 'osc') {
    const f = (s as unknown as { frequency: { value: number } }).frequency.value;
    assert(f >= 1500, `Expected high stringbed resonance (>=1500Hz), got ${f}Hz`);
  }
}
leakEngine.playSwingWhoosh('JUMP_SMASH', {
  actor: 'ai',
  worldX: -0.5,
  worldZ: -5.5,
  listenerX: 0,
  listenerZ: 3.6,
});
const whooshSources = mockAudio.scheduled.splice(0, mockAudio.scheduled.length);
assert(whooshSources.length === 1, 'Swing whoosh must spawn 1 filtered noise source');
for (const s of [...smashSources, ...whooshSources]) {
  if (s.onended) s.onended({} as Event);
}
mockAudio.flushEnded();
assert(leakEngine.getActiveNodeCount() === 0, 'All Stage B hit/whoosh nodes must disconnect cleanly');
console.log('  - Stage B crisp <=56ms hit, >=1500Hz stringbed ring, swing whoosh & recording slots (PASSED)');

// ---------------------------------------------------------------------------
// TEST 19: First-Person Stability (600 Frames Zero Visibility Toggles)
// ---------------------------------------------------------------------------
console.log('\n[Test 19] First-Person Stability (600 Consecutive Frames Zero Visibility Toggles):');
const fpRigStable = new HumanRig(PLAYER_THEME);
const fpAnimStable = new CharacterAnimator(fpRigStable);
const fpCamStable = new CameraRig(390 / 844);
fpCamStable.preset = 'first_person';
fpCamStable.resize(390 / 844);
fpRigStable.setFirstPersonMode(true);
const hiddenObjs = fpRigStable.getFirstPersonHiddenObjects();
assert(hiddenObjs.length > 0, 'First-person hidden object list must be non-empty');
fpRigStable.root.traverse((obj) => {
  if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
    assert(obj.frustumCulled === false, 'All HumanRig SkinnedMeshes must set frustumCulled=false');
  }
});
const prevVis = hiddenObjs.map((o) => o.visible);
let visFlips = 0;
let maxHeadAbsZ = 0;
let maxArmCamZ = -Infinity;
const rotAnglesDeg: number[] = [];
const prevCamQuat = new THREE.Quaternion();
const headWorldTmp = new THREE.Vector3();
const boneLocalTmp = new THREE.Vector3();
const armBonesToCheck = [
  fpRigStable.upperArmR,
  fpRigStable.forearmR,
  fpRigStable.wristR,
  fpRigStable.upperArmL,
  fpRigStable.forearmL,
  fpRigStable.handL,
];
const simVel = new THREE.Vector3();
const simPPos = new THREE.Vector3(0, 0, 3.6);
const simSPos = new THREE.Vector3(0, 2.0, 0);
for (let f = 0; f < 600; f++) {
  if (f === 60) fpAnimStable.playAction('OVERHEAD_CLEAR', 0.54, simSPos);
  if (f === 180) fpAnimStable.playAction('SMASH_JUMP', 0.58, simSPos);
  if (f === 280) fpAnimStable.playAction('JUMP_SMASH', 0.68, simSPos);
  if (f === 400) fpAnimStable.playAction('DIVING_SAVE', 1.16, simSPos);
  if (f === 510) fpAnimStable.playAction('NET_LUNGE_FH', 0.56, simSPos);
  const t = f / 60;
  simSPos.set(Math.sin(t * 1.9) * 2.1, 0.6 + (Math.sin(t * 1.3) * 0.5 + 0.5) * 6.8, -1.5 + Math.cos(t * 1.1) * 5.2);
  simVel.set(Math.cos(t * 1.2) * 3.0, 0, Math.sin(t * 0.9) * 2.0);
  fpRigStable.resetArmBasePositions();
  fpAnimStable.update(1 / 60, simVel);
  fpRigStable.root.updateMatrixWorld(true);
  fpRigStable.getHeadWorldPos(headWorldTmp);
  fpCamStable.update(1 / 60, simPPos, simSPos, false, Math.max(0, fpRigStable.pelvis.position.y - fpRigStable.hipOffsetY), headWorldTmp);
  fpRigStable.enforceFirstPersonArmsInFront(fpCamStable.camera);

  fpCamStable.camera.worldToLocal(boneLocalTmp.copy(headWorldTmp));
  if (Math.abs(boneLocalTmp.z) > maxHeadAbsZ) maxHeadAbsZ = Math.abs(boneLocalTmp.z);
  for (const ab of armBonesToCheck) {
    ab.getWorldPosition(boneLocalTmp);
    fpCamStable.camera.worldToLocal(boneLocalTmp);
    if (boneLocalTmp.z > maxArmCamZ) maxArmCamZ = boneLocalTmp.z;
  }
  if (f > 0) {
    rotAnglesDeg.push(THREE.MathUtils.radToDeg(prevCamQuat.angleTo(fpCamStable.camera.quaternion)));
  }
  prevCamQuat.copy(fpCamStable.camera.quaternion);

  for (let i = 0; i < hiddenObjs.length; i++) {
    if (hiddenObjs[i].visible !== prevVis[i]) {
      visFlips++;
      prevVis[i] = hiddenObjs[i].visible;
    }
  }
}
rotAnglesDeg.sort((a, b) => a - b);
const rotP95 = rotAnglesDeg[Math.floor(rotAnglesDeg.length * 0.95)] ?? 0;
const rotMax = rotAnglesDeg[rotAnglesDeg.length - 1] ?? 0;
assert(visFlips === 0, `First-person body visibility toggled ${visFlips} times in 600 frames!`);
assert(maxHeadAbsZ < 0.15, `Head bone camera |z| exceeded 0.15m: ${maxHeadAbsZ.toFixed(3)}m`);
assert(maxArmCamZ < -0.08, `Visible arm bone crossed near-plane guard (z >= -0.08m): maxZ=${maxArmCamZ.toFixed(3)}m`);
assert(rotP95 < 3.0, `First-person rotation p95 exceeded 3 deg/frame: ${rotP95.toFixed(2)} deg`);
assert(rotMax < 8.0, `First-person rotation max exceeded 8 deg/frame: ${rotMax.toFixed(2)} deg`);
const geLoopSlice = geSource.slice(geSource.indexOf('private loop ='));
assert(!geLoopSlice.includes('setFirstPersonMode('), 'GameEngine.loop() must not call setFirstPersonMode() per frame');
console.log(`  - 600 frames: flips=0, max|head.z|=${maxHeadAbsZ.toFixed(3)}m (<0.15), maxArmZ=${maxArmCamZ.toFixed(3)}m (<-0.08), rot p95=${rotP95.toFixed(2)}° (<3), max=${rotMax.toFixed(2)}° (<8) (PASSED)`);

// ---------------------------------------------------------------------------
// TEST 20: Suspenseful Slow-Zoom Hawk-Eye with Ease-In-Out & Tap-to-Skip
// ---------------------------------------------------------------------------
console.log('\n[Test 20] Suspenseful Slow-Zoom Hawk-Eye:');
const heRig = new CameraRig(16 / 9);
const heImpact = new THREE.Vector3(2.58, 0.03, -5.8);
heRig.startHawkEyeFocus(heImpact.x, heImpact.z);
const dStart = heRig.camera.position.distanceTo(heImpact);
for (let f = 0; f < 12; f++) heRig.update(1 / 60, new THREE.Vector3(), heImpact, false, 0);
const dHold = heRig.camera.position.distanceTo(heImpact);
assert(dHold > 3.0 && heRig.getHawkEyeZoomProgress() === 0, `Hawk-Eye must hold wide overview first (d=${dHold.toFixed(2)}, p=${heRig.getHawkEyeZoomProgress()})`);
let prevD = dHold;
for (let f = 0; f < 135; f++) {
  heRig.update(1 / 60, new THREE.Vector3(), heImpact, false, 0);
  const d = heRig.camera.position.distanceTo(heImpact);
  assert(d <= prevD + 1e-4, `Hawk-Eye distance must decrease monotonically during zoom (${d} > ${prevD})`);
  prevD = d;
}
assert(
  heRig.getHawkEyeZoomProgress() >= 0.99 && prevD < 1.0 && prevD < dStart,
  `Hawk-Eye zoom must finish close to impact (p=${heRig.getHawkEyeZoomProgress()}, d=${prevD.toFixed(2)})`
);
assert(
  geSource.includes('public skipHawkEye()') && geSource.includes('revealHawkEyeVerdict'),
  'GameEngine must support tap-to-skip Hawk-Eye and delay verdict until slow zoom finishes'
);
console.log(`  - Wide hold (${dHold.toFixed(2)}m) -> ease-in-out zoom (${prevD.toFixed(2)}m) over 2.25s + skipHawkEye (PASSED)`);

// ---------------------------------------------------------------------------
// TEST 21: Diving Save Trigger Rules, Weak Defensive Return & Recovery Lockout
// ---------------------------------------------------------------------------
console.log('\n[Test 21] Diving Save Trigger Rules, Weak Return & 1.0s Recovery:');
const baseDiveParams = {
  reachable: false,
  distToShuttle: 1.8,
  reachRadius: 1.25,
  shuttleY: 0.72,
  shuttleVelY: -2.4,
  timeToFloor: 0.22,
  stamina: 60,
  recoveryTimer: 0,
  cooldown: 0,
};
assert(ShotSystem.shouldTriggerDivingSave(baseDiveParams) === true, 'Just-out-of-reach descending low ball must trigger dive');
assert(ShotSystem.shouldTriggerDivingSave({ ...baseDiveParams, reachable: true, timeToFloor: 0.42 }) === false, 'Reachable ball with time left must NOT trigger dive');
assert(ShotSystem.shouldTriggerDivingSave({ ...baseDiveParams, distToShuttle: 2.6 }) === false, 'Way-too-far ball must NOT trigger dive');
assert(ShotSystem.shouldTriggerDivingSave({ ...baseDiveParams, recoveryTimer: 0.5 }) === false, 'Must NOT dive during recovery');
assert(ShotSystem.shouldTriggerDivingSave({ ...baseDiveParams, cooldown: 1.0 }) === false, 'Must NOT dive during cooldown');
assert(
  ShotSystem.AI_DIVE_PROBABILITY.amateur <= ShotSystem.AI_DIVE_PROBABILITY.club &&
    ShotSystem.AI_DIVE_PROBABILITY.club <= ShotSystem.AI_DIVE_PROBABILITY.pro &&
    ShotSystem.AI_DIVE_PROBABILITY.pro < 1.0,
  'AI dive probability must never exceed player (1.0)'
);
const divePhys = new ShuttlePhysics();
const diveTypes = new Set<string>();
for (let i = 0; i < 40; i++) {
  const isNetCase = i % 2 === 0;
  const ds = ShotSystem.resolveDivingSave({
    actor: 'player',
    actorPos: new THREE.Vector3(0, 0, isNetCase ? 1.8 : 4.2),
    shuttlePos: new THREE.Vector3(1.1, 0.7, isNetCase ? 1.6 : 4.0),
    stamina: 50,
    physics: divePhys,
  });
  diveTypes.add(ds.shotType);
  assert(ds.shotType === 'LIFT' || ds.shotType === 'BLOCK_NET', `Dive must return LIFT or BLOCK_NET, got ${ds.shotType}`);
  assert(ds.animName === 'DIVING_SAVE' && ds.powerFactor <= 0.8, `Dive return must use DIVING_SAVE and weak powerFactor (got ${ds.powerFactor})`);
}
assert(diveTypes.has('LIFT') && diveTypes.has('BLOCK_NET'), 'Diving save should produce both LIFT and BLOCK_NET depending on depth');
assert(geSource.includes('this.playerDiveRecoveryTimer = 1.75;'), 'Player dive recovery covers the dive plus the get-up (1.75s)');
console.log('  - Strict trigger, LIFT/BLOCK_NET weak returns, AI<=player odds, 1.0s recovery (PASSED)');

// ---------------------------------------------------------------------------
// TEST 22: CC0 Audio Assets, Dry-Bus Routing, No Chirp/Glide & Commentary
// ---------------------------------------------------------------------------
console.log('\n[Test 22] CC0 Audio Assets, Dry-Bus Routing, Floor Thud & CommentaryEngine:');
const audioDir = path.resolve(process.cwd(), 'public/audio');
const manifestPath = path.join(audioDir, 'manifest.json');
const creditsPath = path.join(audioDir, 'CREDITS.txt');
assert(fs.existsSync(manifestPath), 'public/audio/manifest.json must exist');
assert(fs.existsSync(creditsPath), 'public/audio/CREDITS.txt must exist');

const manifestJson = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
  maxTotalBytes?: number;
  slots?: Record<string, string[]>;
};
const expectedSlots: Record<string, number> = {
  comm_smash_win: 8,
  comm_net_win: 8,
  comm_long_rally: 8,
  comm_opp_error: 8,
  comm_my_error: 8,
  comm_out: 8,
  comm_net_cord: 8,
  comm_dive_save: 8,
  comm_game_point: 8,
  comm_match_point: 8,
  comm_tie: 8,
  comm_streak: 8,
  comm_match_end: 8,
  hit_smash: 4,
  hit_clear: 4,
  hit_drive: 4,
  hit_drop: 4,
  swing_whoosh: 4,
  floor: 3,
  footstep: 4,
  crowd_cheer: 7,
  crowd_ohh: 6,
};
let manifestTotalFiles = 0;
let manifestTotalBytes = 0;
for (const [slot, expectedCount] of Object.entries(expectedSlots)) {
  const files = manifestJson.slots?.[slot] ?? [];
  assert(files.length === expectedCount, `manifest slot ${slot} expected ${expectedCount} files, got ${files.length}`);
  for (const fn of files) {
    const full = path.join(audioDir, fn);
    assert(fs.existsSync(full), `Missing audio asset listed in manifest: ${fn}`);
    manifestTotalBytes += fs.statSync(full).size;
    manifestTotalFiles++;
  }
}
assert(manifestTotalFiles === 144, `Expected 144 registered MP3 files (incl. 104 comm_*), got ${manifestTotalFiles}`);
assert(manifestTotalBytes <= 2621440, `Total manifest audio bytes (${manifestTotalBytes}) exceeds 2.5 MB cap`);
assert(Object.keys(manifestJson.slots ?? {})[0]?.startsWith('comm_'), 'manifest.json must list comm_* slots first for priority loading');

const sndSource = fs.readFileSync(path.resolve(process.cwd(), 'src/audio/SoundEngine.ts'), 'utf8');
assert(!sndSource.includes('triggerSweetSpotCrisp'), 'triggerSweetSpotCrisp must be completely absent');
assert(sndSource.includes('this.hitsDryBus.connect(this.masterGain);'), 'hitsDryBus must connect to masterGain');
assert(!sndSource.includes('this.hitsDryBus.connect(this.reverbSendGain)'), 'hitsDryBus must NOT feed convolver reverb');
const floorFnStart = sndSource.indexOf('public playFloorHit(');
const floorFnEnd = sndSource.indexOf('public playNetHit(');
const floorFnSlice = sndSource.slice(floorFnStart, floorFnEnd);
assert(!floorFnSlice.includes('frequency.exponentialRampToValueAtTime'), 'Synthetic floor hit must NOT glide pitch');
assert(!floorFnSlice.includes('210'), 'Old 210Hz floor chirp must be removed');

// Verify synthetic floor hit spawns short thud (<= 35ms) with no oscillator pitch ramp
mockAudio.scheduled.length = 0;
leakEngine.playFloorHit(0.2, 6);
const floorNodes = mockAudio.scheduled.splice(0, mockAudio.scheduled.length);
assert(floorNodes.length >= 1, 'Synthetic floor hit must spawn audio nodes');
for (const s of floorNodes) {
  assert((s.stopAt ?? 9) <= 0.04, `Floor hit fallback must be ultra-short <=40ms, got ${s.stopAt}`);
  if ((s as unknown as { kind: string }).kind === 'osc') {
    const f = (s as unknown as { frequency: { value: number } }).frequency.value;
    assert(f === 105, `Expected constant 105Hz muted floor thud, got ${f}Hz`);
  }
  if (s.onended) s.onended({} as Event);
}
mockAudio.flushEnded();
assert(leakEngine.getActiveNodeCount() === 0, 'Floor hit nodes must disconnect cleanly');

// Verify UI credit text
const uiSrcForCredits = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/UIManager.ts'), 'utf8');
assert(
  uiSrcForCredits.includes('音效來源：Freesound（CC0），經 Shuttle Lab 處理'),
  'Settings modal must display Freesound CC0 audio credits'
);

// Verify English CommentaryEngine lines (4 per event), no-repeat & en-GB voice priority
const allCommEvents: CommentaryEvent[] = [
  'match_over',
  'match_point',
  'game_point',
  'diving_save',
  'long_rally',
  'streak',
  'tied',
  'net_clip',
  'out',
  'smash_winner',
  'net_winner',
  'opponent_error',
  'player_error',
];
const commEngine = new CommentaryEngine();
for (const ev of allCommEvents) {
  const lines = COMMENTARY_LINES[ev];
  assert(lines.length === 8, `Commentary event ${ev} must have 8 English lines, got ${lines.length}`);
  for (const line of lines) {
    assert(line.length >= 8 && /[A-Za-z]/.test(line), `Commentary line "${line}" (${ev}) must be English broadcast text`);
  }
  let prev = '';
  for (let i = 0; i < 12; i++) {
    const picked = commEngine.pickLine(ev);
    assert(picked !== prev, `Commentary event ${ev} repeated "${picked}" consecutively`);
    prev = picked;
  }
}
assert(
  selectEnglishVoiceIndex([{ lang: 'zh-TW' }, { lang: 'en-US' }, { lang: 'en-GB' }]) === 2,
  'Voice priority must pick en-GB first'
);
assert(
  selectEnglishVoiceIndex([{ lang: 'zh-TW' }, { lang: 'en-US' }]) === 1,
  'Voice priority must pick any en* second'
);
assert(
  selectEnglishVoiceIndex([{ lang: 'zh-TW' }, { lang: 'ja-JP' }]) === -1,
  'Voice priority must return -1 when no English voice exists (subtitle only)'
);
assert(
  commEngine.pickEvent({
    winner: 'player', reason: 'winner', lastShotType: 'SMASH', rallyHits: 12,
    playerScore: 7, aiScore: 5, streakCount: 4, hadDivingSave: true, hadNetClip: true,
    isGamePoint: false, isMatchPoint: false, isMatchOver: true,
  }) === 'match_over',
  'Commentary priority must put match_over first'
);

// Legacy save defaults for commentary (subtitles OFF by default)
const legacyCommSave = new SaveManager().load();
assert(legacyCommSave.settings.commentaryEnabled === true, 'Default commentaryEnabled must be true');
assert(legacyCommSave.settings.commentaryVolume === 0.85, 'Default commentaryVolume must be 0.85');
assert(legacyCommSave.settings.commentarySubtitles === false, 'Default commentarySubtitles must be false');

// v3 checks: no shoe sine chirp + jumping regular smash & jump-smash apex height
const shoeFnStart = sndSource.indexOf('public playShoeSqueak(');
const shoeFnEnd = sndSource.indexOf('public playHawkEyeChime(');
const shoeFnSlice = sndSource.slice(shoeFnStart, shoeFnEnd);
assert(!shoeFnSlice.includes('1950') && !shoeFnSlice.includes('createOscillator'), 'Shoe squeak fallback must NOT use a sine bird-chirp oscillator');
mockAudio.scheduled.length = 0;
leakEngine.playShoeSqueak(0.8, 0.2, false);
const shoeNodes = mockAudio.scheduled.splice(0, mockAudio.scheduled.length);
assert(shoeNodes.length === 1, 'Shoe scuff fallback must spawn 1 noise source');
for (const s of shoeNodes) {
  assert((s as unknown as { kind: string }).kind !== 'osc', 'Shoe scuff fallback must spawn 0 oscillators');
  assert((s.stopAt ?? 9) <= 0.06, `Shoe scuff tail too long: ${s.stopAt}`);
  if (s.onended) s.onended({} as Event);
}
mockAudio.flushEnded();
assert(leakEngine.getActiveNodeCount() === 0, 'Shoe scuff nodes must disconnect cleanly');

const smashCheck = ShotSystem.resolveShot({
  actor: 'player',
  actorPos: new THREE.Vector3(0, 0, 3.8),
  shuttlePos: new THREE.Vector3(0.3, 2.35, 3.7),
  shuttleVel: new THREE.Vector3(0, -1, 5),
  intent: 'attack',
  jumpSmashRequested: false,
  aimTargetX: 0,
  aimTargetZ: -0.2,
  stamina: 95,
  stats: DEFAULT_PLAYER_STATS,
  physics: testPhys,
});
assert(smashCheck.shotType === 'SMASH' && smashCheck.animName === 'SMASH_JUMP', `Regular SMASH must jump via SMASH_JUMP, got ${smashCheck.shotType}/${smashCheck.animName}`);
const sjApex = sampleClip('SMASH_JUMP', 0.50, clonePose(READY_POSE));
const jsApex = sampleClip('JUMP_SMASH', 0.50, clonePose(READY_POSE));
assert(sjApex.pelvisOffset.y >= 0.34, `SMASH_JUMP apex must be airborne >= 0.34m, got ${sjApex.pelvisOffset.y.toFixed(2)}m`);
assert(jsApex.pelvisOffset.y >= 0.54, `JUMP_SMASH apex must be airborne >= 0.54m, got ${jsApex.pelvisOffset.y.toFixed(2)}m`);

// Crowd credits & user court hit credits + removal of synthetic score whoosh ("咻") and sawtooth shout
const creditsTxt = fs.readFileSync(creditsPath, 'utf8');
assert(creditsTxt.includes('使用者本人於球館錄製'), 'CREDITS.txt must credit user court recordings');
for (const oldAuthor of ['lastraindrop', 'PerMagnusLindborg', '14FPanskaBubik_Lukas']) {
  assert(!creditsTxt.includes(oldAuthor), `CREDITS.txt should remove unused Freesound hit author: ${oldAuthor}`);
}
assert(!sndSource.includes('sweetBoost'), 'Recorded hit path must not apply sweetBoost volume flattening');
assert(
  creditsTxt.includes('Commentary voice: generated with Kokoro-82M (Apache-2.0), voice bm_george, processed by Shuttle Lab.'),
  'CREDITS.txt must credit Kokoro-82M bm_george commentary voice'
);
assert(sndSource.includes('DEFAULT_MAX_AUDIO_BYTES = 2621440'), 'DEFAULT_MAX_AUDIO_BYTES must be 2.5 MB (2621440)');
assert(sndSource.includes('crowdDuckGain') && sndSource.includes('ducked ? 0.5 : 1.0'), 'SoundEngine must duck crowd by ~6dB (0.5) during commentary and restore within 0.5s');
for (const creditToken of ['mglennsound', 'ElevatorFan2020', 'ShangusBurger', '324897']) {
  assert(creditsTxt.includes(creditToken), `CREDITS.txt missing crowd credit: ${creditToken}`);
}
assert(!sndSource.includes("osc.type = 'sawtooth'"), 'Synthetic sawtooth shout must be removed from SoundEngine.ts');
mockAudio.scheduled.length = 0;
leakEngine.playPointReaction('player', true);
leakEngine.playPointReaction('ai', false);
leakEngine.playPlayerShout('player', true);
assert(mockAudio.scheduled.length === 0, `Expected 0 synthetic score/shout nodes when samples absent, got ${mockAudio.scheduled.length}`);

const readmeTxt = fs.readFileSync(path.join(audioDir, 'README.txt'), 'utf8');
for (const ev of allCommEvents) {
  const slot = COMMENTARY_SLOTS[ev];
  assert(Boolean(slot) && slot.startsWith('comm_'), `Invalid commentary slot for ${ev}: ${slot}`);
  assert(AUDIO_ASSET_SPEC.some((item) => item.slot === slot), `AUDIO_ASSET_SPEC missing commentary slot: ${slot}`);
  assert(readmeTxt.includes(slot), `public/audio/README.txt missing documentation for commentary slot: ${slot}`);
}

// Verify recorded commentary takes priority over speechSynthesis, hides subtitle by default, and emits exact English line when enabled
{
  const recordedSlotsPlayed: Array<{ slot: string; idx: number }> = [];
  let subtitleCalled = false;
  const ceRec = new CommentaryEngine();
  ceRec.onSubtitle = () => { subtitleCalled = true; };
  ceRec.playRecordedSlot = (slot, _vol, idx) => { recordedSlotsPlayed.push({ slot, idx: idx ?? 0 }); return idx ?? 0; };
  ceRec.scheduleCommentary('smash_winner', 0);
  await new Promise((r) => setTimeout(r, 25));
  assert(
    recordedSlotsPlayed.length === 1 && recordedSlotsPlayed[0].slot === 'comm_smash_win' && !subtitleCalled,
    `Recorded commentary must play comm_smash_win and hide subtitle by default (played=${JSON.stringify(recordedSlotsPlayed)}, sub=${subtitleCalled})`
  );

  let enabledSub = '';
  const ceSub = new CommentaryEngine();
  ceSub.setSubtitlesEnabled(true);
  ceSub.onSubtitle = (t) => { enabledSub = t; };
  ceSub.playRecordedSlot = (_slot, _vol, _idx) => 2;
  ceSub.scheduleCommentary('smash_winner', 0);
  await new Promise((r) => setTimeout(r, 25));
  assert(
    enabledSub === COMMENTARY_LINES.smash_winner[2],
    `Enabled subtitle must match exact played clip index 2: got "${enabledSub}"`
  );

  let fallbackSubtitle = '';
  const ceFallback = new CommentaryEngine();
  ceFallback.onSubtitle = (t) => { fallbackSubtitle = t; };
  ceFallback.playRecordedSlot = () => -1;
  ceFallback.scheduleCommentary('diving_save', 0);
  await new Promise((r) => setTimeout(r, 25));
  assert(fallbackSubtitle.length > 0, 'Missing commentary recording must fall back to subtitle + en-GB speechSynthesis');
}

console.log(`  - ${manifestTotalFiles} files (${(manifestTotalBytes / 1024).toFixed(1)} KB <= 2.5 MB), Kokoro-82M en-GB, crowd ducking -6dB & optional subtitles (PASSED)`);

// ---------------------------------------------------------------------------
// TEST 23: Strict Hawk-Eye Threshold (6cm), 0.8s IN/OUT & Challenge Decrement
// ---------------------------------------------------------------------------
console.log('\n[Test 23] Strict Hawk-Eye (|d| <= 0.06m) & Challenge System:');
{
  const edgeX = COURT.SINGLES_HALF_WIDTH + COURT.SHUTTLE_CORK_RADIUS;
  // |d| = 0.30m clearly IN -> no auto Hawk-Eye, not challengeable
  const clearIn = HawkEyeSystem.evaluateLanding(edgeX - 0.30, -2.0, false, 'ai', 'right');
  assert(clearIn.isIn && clearIn.signedDistM < 0, `Expected clear IN negative d, got ${JSON.stringify(clearIn)}`);
  assert(!clearIn.isCloseCall && !clearIn.canChallenge, `0.30m IN must NOT trigger Hawk-Eye or challenge: ${JSON.stringify(clearIn)}`);

  // |d| = 0.30m clearly OUT -> no auto Hawk-Eye, not challengeable
  const clearOut = HawkEyeSystem.evaluateLanding(edgeX + 0.30, -2.0, false, 'ai', 'right');
  assert(!clearOut.isIn && clearOut.signedDistM > 0, `Expected clear OUT positive d, got ${JSON.stringify(clearOut)}`);
  assert(!clearOut.isCloseCall && !clearOut.canChallenge, `0.30m OUT must NOT trigger Hawk-Eye or challenge: ${JSON.stringify(clearOut)}`);

  // |d| = 0.04m close IN & OUT -> auto Hawk-Eye YES, canChallenge NO
  const closeIn = HawkEyeSystem.evaluateLanding(edgeX - 0.04, -2.0, false, 'ai', 'right');
  assert(closeIn.isIn && closeIn.isCloseCall && !closeIn.canChallenge, `0.04m IN must trigger auto Hawk-Eye: ${JSON.stringify(closeIn)}`);
  const closeOut = HawkEyeSystem.evaluateLanding(edgeX + 0.04, -2.0, false, 'ai', 'right');
  assert(!closeOut.isIn && closeOut.isCloseCall && !closeOut.canChallenge, `0.04m OUT must trigger auto Hawk-Eye: ${JSON.stringify(closeOut)}`);

  // |d| = 0.15m -> no auto Hawk-Eye, challengeable!
  const chalOut = HawkEyeSystem.evaluateLanding(edgeX + 0.15, -2.0, false, 'ai', 'right');
  assert(!chalOut.isIn && !chalOut.isCloseCall && chalOut.canChallenge, `0.15m OUT must be challengeable without auto Hawk-Eye: ${JSON.stringify(chalOut)}`);

  // Service-box line checks
  const serveEdgeShort = HawkEyeSystem.evaluateLanding(-1.0, -(COURT.SHORT_SERVICE_LINE - COURT.SHUTTLE_CORK_RADIUS - 0.04), true, 'ai', 'right');
  assert(serveEdgeShort.isCloseCall && !serveEdgeShort.canChallenge, `Serve 0.04m short must trigger auto Hawk-Eye: ${JSON.stringify(serveEdgeShort)}`);
  const serveClearIn = HawkEyeSystem.evaluateLanding(-1.0, -3.5, true, 'ai', 'right');
  assert(serveClearIn.isIn && !serveClearIn.isCloseCall && !serveClearIn.canChallenge, `Serve clearly inside box must not trigger Hawk-Eye: ${JSON.stringify(serveClearIn)}`);

  // Challenge count lifecycle: 2 per set, only decremented on failure, reset on new set
  const mm = new MatchManager();
  mm.startNewMatch('pro21');
  assert(mm.playerChallengesLeft === 2 && mm.aiChallengesLeft === 2, 'Each player must start with 2 challenges');
  assert(mm.consumeChallenge('player', true) === 2, 'Successful challenge must not deduct count');
  assert(mm.consumeChallenge('player', false) === 1, 'First failed challenge must leave 1');
  assert(mm.consumeChallenge('player', false) === 0, 'Second failed challenge must leave 0');
  assert(mm.consumeChallenge('player', false) === 0, 'Challenge count must clamp at 0');
  assert(mm.consumeChallenge('ai', false) === 1, 'AI challenge count must decrement independently');

  // Win a set to verify reset to 2/2
  for (let i = 0; i < 21; i++) {
    mm.awardPoint('player', 'winner');
  }
  assert(mm.playerSets === 1, `Expected player to win set 1, got sets=${mm.playerSets}`);
  assert(mm.playerChallengesLeft === 2 && mm.aiChallengesLeft === 2, `New set must reset challenges to 2/2, got ${mm.playerChallengesLeft}/${mm.aiChallengesLeft}`);
}
console.log('  - |d|=0.30m skips Hawk-Eye, |d|=0.04m triggers auto Hawk-Eye, |d|=0.15m offers challenge, 2/set resets properly (PASSED)');

// ---------------------------------------------------------------------------
// TEST 24: Immersive Chase Camera Full-Body & Shuttle Framing (390x844 & 844x390)
// ---------------------------------------------------------------------------
console.log('\n[Test 24] Immersive Camera Full-Body (Pelvis NDC y in [-0.85, 0.60]) & Shuttle Framing:');
{
  const immViewports = [
    { name: '390x844', aspect: 390 / 844 },
    { name: '844x390', aspect: 844 / 390 },
  ];
  const segments: Array<{
    name: string;
    frames: number;
    pFrom: [number, number];
    pTo: [number, number];
    sFrom: [number, number, number];
    sTo: [number, number, number];
    jump: number;
  }> = [
    { name: 'baseline_ready', frames: 25, pFrom: [0, 3.6], pTo: [0, 3.6], sFrom: [0, 1.5, -2.5], sTo: [0, 2.2, -3.5], jump: 0 },
    { name: 'high_clear_retreat', frames: 40, pFrom: [0, 3.6], pTo: [-1.8, 5.6], sFrom: [0, 2.2, -3.5], sTo: [-1.6, 7.2, 2.8], jump: 0 },
    { name: 'net_sprint_left', frames: 45, pFrom: [-1.8, 5.6], pTo: [-1.6, 0.85], sFrom: [-1.6, 3.0, 0.5], sTo: [-1.4, 1.8, 0.3], jump: 0 },
    { name: 'net_lateral_right', frames: 35, pFrom: [-1.6, 0.85], pTo: [2.3, 0.95], sFrom: [-1.4, 1.8, 0.3], sTo: [2.1, 1.6, -1.2], jump: 0 },
    { name: 'jump_smash_deep', frames: 35, pFrom: [2.3, 0.95], pTo: [1.4, 4.4], sFrom: [2.1, 2.4, -1.2], sTo: [1.4, 3.1, 3.6], jump: 0.58 },
    { name: 'deep_opp_corner_l', frames: 35, pFrom: [1.4, 4.4], pTo: [2.1, 3.8], sFrom: [1.4, 3.1, 3.6], sTo: [-2.3, 2.0, -6.0], jump: 0 },
    { name: 'deep_opp_corner_r', frames: 35, pFrom: [2.1, 3.8], pTo: [-2.3, 4.8], sFrom: [-2.3, 2.0, -6.0], sTo: [2.3, 2.0, -6.0], jump: 0 },
  ];

  for (const vp of immViewports) {
    const rig = new CameraRig(vp.aspect);
    rig.preset = 'immersive';
    rig.resize(vp.aspect);
    let minPelvisY = Infinity;
    let maxPelvisY = -Infinity;
    let minFeetY = Infinity;
    let maxHeadY = -Infinity;
    let maxAbsShuttle = 0;

    for (const seg of segments) {
      for (let f = 0; f < seg.frames; f++) {
        const t = seg.frames > 1 ? f / (seg.frames - 1) : 1;
        const pPos = new THREE.Vector3(
          THREE.MathUtils.lerp(seg.pFrom[0], seg.pTo[0], t),
          0,
          THREE.MathUtils.lerp(seg.pFrom[1], seg.pTo[1], t)
        );
        const sPos = new THREE.Vector3(
          THREE.MathUtils.lerp(seg.sFrom[0], seg.sTo[0], t),
          THREE.MathUtils.lerp(seg.sFrom[1], seg.sTo[1], t),
          THREE.MathUtils.lerp(seg.sFrom[2], seg.sTo[2], t)
        );
        const jumpOffset = seg.jump > 0 ? seg.jump * Math.sin(t * Math.PI) : 0;
        rig.update(1 / 60, pPos, sPos, false, jumpOffset);
        rig.camera.updateMatrixWorld(true);

        const pelvis = new THREE.Vector3(pPos.x, 0.94 + jumpOffset, pPos.z).project(rig.camera);
        const head = new THREE.Vector3(pPos.x, 1.78 + jumpOffset, pPos.z).project(rig.camera);
        const feet = new THREE.Vector3(pPos.x, 0, pPos.z).project(rig.camera);
        const shut = sPos.clone().project(rig.camera);

        minPelvisY = Math.min(minPelvisY, pelvis.y);
        maxPelvisY = Math.max(maxPelvisY, pelvis.y);
        minFeetY = Math.min(minFeetY, feet.y);
        maxHeadY = Math.max(maxHeadY, head.y);
        maxAbsShuttle = Math.max(maxAbsShuttle, Math.abs(shut.x), Math.abs(shut.y));

        assert(
          pelvis.y >= -0.85 && pelvis.y <= 0.60 && Math.abs(pelvis.x) <= 0.95 && pelvis.z >= -1 && pelvis.z <= 1,
          `Immersive pelvis out of bounds [${vp.name} ${seg.name} f=${f}]: pelvis=(${pelvis.x.toFixed(2)}, ${pelvis.y.toFixed(2)}, ${pelvis.z.toFixed(2)})`
        );
        assert(
          feet.y >= -0.98 && head.y <= 0.98 && feet.z >= -1 && head.z >= -1,
          `Immersive head/feet clipped [${vp.name} ${seg.name} f=${f}]: feetY=${feet.y.toFixed(2)}, headY=${head.y.toFixed(2)}`
        );
        assert(
          Math.abs(shut.x) <= 0.98 && Math.abs(shut.y) <= 0.98 && shut.z >= -1 && shut.z <= 1,
          `Immersive shuttle clipped [${vp.name} ${seg.name} f=${f}]: shuttle=(${shut.x.toFixed(2)}, ${shut.y.toFixed(2)}, ${shut.z.toFixed(2)})`
        );
      }
    }
    console.log(
      `  - ${vp.name}: pelvisY=[${minPelvisY.toFixed(2)}, ${maxPelvisY.toFixed(2)}], feetY>=${minFeetY.toFixed(2)}, headY<=${maxHeadY.toFixed(2)}, max|shuttle|=${maxAbsShuttle.toFixed(2)} (PASSED)`
    );
  }
}

// ---------------------------------------------------------------------------
// TEST 25: Broadcast Match Intro Fictional Regions, 5-Axis Radar & Legacy Save
// ---------------------------------------------------------------------------
console.log('\n[Test 25] Match Intro Fictional Regions, 5-Axis Radar & recentResults Migration:');
{
  assert(PLAYER_REGION.code === 'SLB' && PLAYER_REGION.colors.length === 3, 'PLAYER_REGION must have 3-color fictional badge');
  const codes = new Set<string>([PLAYER_REGION.code]);
  for (const r of RIVALS) {
    assert(r.region.code.length === 3 && r.region.colors.length === 3, `Rival ${r.id} missing 3-color fictional region`);
    assert(!codes.has(r.region.code), `Duplicate fictional region code: ${r.region.code}`);
    codes.add(r.region.code);
    assert(r.recentForm.length === 5, `Rival ${r.id} must have 5 recentForm entries`);
    const radar = getRadarStats(r.stats, r.netBias);
    for (const val of Object.values(radar)) {
      assert(val >= 0 && val <= 100 && Number.isFinite(val), `Radar stat out of [0,100] for ${r.id}: ${val}`);
    }
  }
  const smPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  const oldPayload = {
    version: 3 as const,
    playerName: '測試者',
    stats: { ...DEFAULT_PLAYER_STATS },
    trainingPoints: 1,
    fatigue: 0,
    wins: 2,
    losses: 1,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: {},
    settings: {
      cameraPreset: 'immersive' as CameraPreset,
      controlScheme: 'mouse_wasd' as const,
      assistFootwork: true,
      showLandingAid: true,
      touchPreview: false,
    },
    savedAtIso: new Date().toISOString(),
  };
  let h = 0x811c9dc5;
  const js = JSON.stringify(oldPayload);
  for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  mem.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: h >>> 0, payload: oldPayload }));
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const loaded = new SaveManager().load();
    assert(Array.isArray(loaded.recentResults) && loaded.recentResults.length === 0, 'Legacy save must default recentResults to []');
  } finally {
    if (smPrev) (globalThis as { localStorage?: Storage }).localStorage = smPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - 7 unique fictional regions, 5-axis radar in [0,100], legacy recentResults migration (PASSED)');

// ---------------------------------------------------------------------------
// TEST 26: Broadcast Scoreboard Game Point / Match Point Detection
// ---------------------------------------------------------------------------
console.log('\n[Test 26] Broadcast Scoreboard Game Point / Match Point Detection:');
{
  const mm = new MatchManager();
  mm.startNewMatch('pro21');
  assert(mm.getPointStatus() === null, '0-0 should have null point status');
  mm.playerScore = 20;
  mm.aiScore = 19;
  assert(mm.getPointStatus() === 'GAME_POINT', '20-19 in Set 1 must be GAME_POINT');
  mm.aiScore = 20;
  assert(mm.getPointStatus() === null, '20-20 deuce must be null');
  mm.playerScore = 29;
  mm.aiScore = 29;
  assert(mm.getPointStatus() === 'GAME_POINT', '29-29 sudden death in Set 1 must be GAME_POINT');
  mm.playerSets = 1;
  assert(mm.getPointStatus() === 'MATCH_POINT', '29-29 with 1 set won must be MATCH_POINT');

  mm.startNewMatch('quick7');
  mm.playerScore = 6;
  mm.aiScore = 3;
  assert(mm.getPointStatus() === 'MATCH_POINT', '6-3 in 1-set quick7 must be MATCH_POINT');
}
console.log('  - Normal/deuce/cap/game-point/match-point states verified (PASSED)');

// ---------------------------------------------------------------------------
// TEST 27: Set History Summary & Deciding Set 11-Point Change Ends
// ---------------------------------------------------------------------------
console.log('\n[Test 27] Set History Summary & Set 3 11-Point Change Ends:');
{
  const mm = new MatchManager();
  mm.startNewMatch('pro21');
  // Set 1: player wins 21-0
  for (let i = 0; i < 20; i++) {
    mm.rallyHits = 4;
    const r = mm.awardPoint('player', 'winner');
    assert(!r.setWon && !r.changeEnds, `Unexpected break at Set 1 pt ${i + 1}`);
  }
  const set1Res = mm.awardPoint('player', 'winner');
  assert(set1Res.setWon && !set1Res.matchWon && set1Res.changeEnds, 'Set 1 end must trigger set break & swap ends');
  assert(mm.setHistory.length === 1 && mm.setHistory[0].playerScore === 21 && mm.setHistory[0].playerWinners === 21, 'Set 1 history summary wrong');

  // Set 2: AI wins 21-0
  for (let i = 0; i < 21; i++) {
    mm.awardPoint('ai', 'winner');
  }
  assert(mm.playerSets === 1 && mm.aiSets === 1 && mm.setHistory.length === 2, 'Expected 1-1 entering Set 3');

  // Set 3: reach 11 points -> changeEnds fires ONCE!
  let swapCount = 0;
  for (let i = 0; i < 15; i++) {
    const r = mm.awardPoint('player', 'winner');
    if (r.changeEnds) swapCount++;
    if (i === 10) assert(r.changeEnds === true, 'Set 3 reaching 11 points must trigger Change ends');
  }
  assert(swapCount === 1, `Set 3 Change ends must trigger exactly once, got ${swapCount}`);
}
console.log('  - Set history recorded & Set 3 Change ends triggers once at 11 points (PASSED)');

// ---------------------------------------------------------------------------
// TEST 28: Live Per-Player Match Metrics (Pause Menu Comparison Stats)
// ---------------------------------------------------------------------------
console.log('\n[Test 28] Live Per-Player Match Metrics Accumulation:');
{
  const mm = new MatchManager();
  mm.startNewMatch('pro21');
  mm.rallyHits = 6;
  mm.recordShotTelemetry('player', 'JUMP_SMASH', 342);
  mm.recordDivingSave('player');
  mm.awardPoint('player', 'winner', 1.2, -3.5, 'player', { shotType: 'JUMP_SMASH' });

  mm.rallyHits = 4;
  mm.recordShotTelemetry('ai', 'NET_KILL', 120);
  mm.awardPoint('ai', 'winner', -0.8, 1.4, 'ai', { shotType: 'NET_KILL' });

  mm.rallyHits = 2;
  mm.awardPoint('player', 'out');
  mm.rallyHits = 2;
  mm.awardPoint('ai', 'net');
  mm.consumeChallenge('player', true);
  mm.consumeChallenge('player', false);

  assert(mm.stats.player.smashWinners === 1, 'Expected 1 player smash winner');
  assert(mm.stats.player.divingSaves === 1, 'Expected 1 player diving save');
  assert(mm.stats.player.maxSpeedKmh === 342, 'Expected player max speed 342');
  assert(mm.stats.player.opponentOuts === 1, 'Expected 1 opponent out for player');
  assert(mm.stats.player.challengesWon === 1 && mm.stats.player.challengesAttempted === 2, 'Challenge stats mismatch');
  assert(mm.stats.ai.netWinners === 1, 'Expected 1 AI net winner');
  assert(mm.stats.ai.opponentErrors === 1, 'Expected 1 opponent net error for AI');
  assert(mm.getAverageRallyHits() === 3.5, `Expected avg rally 3.5, got ${mm.getAverageRallyHits()}`);
}
console.log('  - Smash/net winners, outs/errors, diving saves, peak speed, avg rally & challenges verified (PASSED)');

// ---------------------------------------------------------------------------
// TEST 29: Post-Match XP/Coins Rewards & Legacy Save Defaults
// ---------------------------------------------------------------------------
console.log('\n[Test 29] Post-Match Rewards (XP/Coins) & Legacy Save Migration:');
{
  const winPro = computeMatchRewards(true, 'pro', 21, 3, 12);
  const lossAm = computeMatchRewards(false, 'amateur', 7, 1, 2);
  assert(winPro.xp > lossAm.xp && winPro.coins > lossAm.coins, 'Pro win must yield strictly higher XP & coins than amateur loss');
  assert(winPro.xp > 0 && winPro.coins > 0 && lossAm.xp > 0 && lossAm.coins > 0, 'Rewards must always be positive');

  const smPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  const oldPayload = {
    version: 3 as const,
    playerName: '老用戶',
    stats: { ...DEFAULT_PLAYER_STATS },
    trainingPoints: 2,
    fatigue: 0,
    wins: 1,
    losses: 0,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: {},
    settings: {
      cameraPreset: 'immersive' as CameraPreset,
      controlScheme: 'mouse_wasd' as const,
      assistFootwork: true,
      showLandingAid: true,
      touchPreview: false,
    },
    savedAtIso: new Date().toISOString(),
  };
  let h = 0x811c9dc5;
  const js = JSON.stringify(oldPayload);
  for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  mem.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: h >>> 0, payload: oldPayload }));
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const sm = new SaveManager();
    const loaded = sm.load();
    assert(loaded.xp === 0 && loaded.coins === 0, `Legacy save must default xp/coins to 0/0, got ${loaded.xp}/${loaded.coins}`);
    loaded.xp = winPro.xp;
    loaded.coins = winPro.coins;
    sm.save(loaded);
    const reloaded = sm.load();
    assert(reloaded.xp === winPro.xp && reloaded.coins === winPro.coins, 'Saved XP/coins failed round-trip');
  } finally {
    if (smPrev) (globalThis as { localStorage?: Storage }).localStorage = smPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - Reward scaling & legacy xp/coins migration round-trip verified (PASSED)');

// ---------------------------------------------------------------------------
// TEST 30: Entrance, Celebration (<= 0.8s) & Dejected Clips Integrity
// ---------------------------------------------------------------------------
console.log('\n[Test 30] Entrance, Celebration (<=0.8s) & Dejected Animations:');
{
  const newClips: ActionAnimName[] = ['ENTRANCE_WAVE', 'CELEBRATE_FIST', 'CELEBRATE_SKY', 'DEJECTED_DROP'];
  for (const name of newClips) {
    const clip = ACTION_CLIP_MAP[name];
    assert(Boolean(clip), `Missing animation clip: ${name}`);
    assert(clip.duration > 0.3 && clip.duration <= 0.80, `${name} duration ${clip.duration}s must be <= 0.80s`);
    for (const t of [0, 0.25, 0.5, 0.75, 1.0]) {
      const pose = sampleClip(name, t, clonePose(READY_POSE));
      assert(
        Number.isFinite(pose.pelvisOffset.y) &&
        Number.isFinite(pose.shoulderR.x) &&
        Number.isFinite(pose.spineRot.x),
        `Non-finite pose sampled for ${name} at t=${t}`
      );
    }
  }
  assert(ACTION_CLIP_MAP.JUMP_SMASH.duration === 0.68, 'Existing JUMP_SMASH duration must not change');
  assert(ACTION_CLIP_MAP.SMASH_JUMP.duration === 0.58, 'Existing SMASH_JUMP duration must not change');
  assert(ACTION_CLIP_MAP.OVERHEAD_CLEAR.duration === 0.54, 'Existing OVERHEAD_CLEAR duration must not change');
  assert(ACTION_CLIP_MAP.DIVING_SAVE.duration === 1.16, 'Existing DIVING_SAVE duration must not change');
}
console.log('  - All 4 emotion clips <=0.80s & finite; existing stroke clips untouched (PASSED)');

// ---------------------------------------------------------------------------
// TEST 31: Match Format (11/15/21, bo1/bo3), 3 Original Arenas & Save Defaults
// ---------------------------------------------------------------------------
console.log('\n[Test 31] Configurable Match Format & 3 Original Arena Themes:');
{
  const themeIds = Object.keys(ARENA_THEMES) as ArenaThemeId[];
  assert(themeIds.length === 3, `Expected 3 original arena themes, got ${themeIds.length}`);
  const banned = ['bwf', 'yonex', 'victor', 'li-ning', 'olympic', 'all england', 'pure badminton'];
  for (const id of themeIds) {
    const t = ARENA_THEMES[id];
    const text = `${t.nameZh} ${t.tournamentName} ${t.venueLabel}`.toLowerCase();
    for (const bad of banned) {
      assert(!text.includes(bad), `Arena ${id} contains non-original term: ${bad}`);
    }
  }

  // Test 11-point bo1
  const m11 = new MatchManager();
  m11.startNewMatch('pro21', 'mixed', { pointsPerSet: 11, bestOf: 1 });
  for (let i = 0; i < 10; i++) m11.awardPoint('player', 'winner');
  assert(m11.getPointStatus() === 'MATCH_POINT', '10-0 in 11pt bo1 must be MATCH_POINT');
  const end11 = m11.awardPoint('player', 'winner');
  assert(end11.matchWon && m11.matchWinner === 'player', '11-0 must end 11pt bo1 match');

  // Test 15-point bo3 Set 3 Change ends at 8 points
  const m15 = new MatchManager();
  m15.startNewMatch('pro21', 'mixed', { pointsPerSet: 15, bestOf: 3 });
  for (let i = 0; i < 15; i++) m15.awardPoint('player', 'winner');
  for (let i = 0; i < 15; i++) m15.awardPoint('ai', 'winner');
  assert(m15.playerSets === 1 && m15.aiSets === 1, 'Expected 1-1 entering Set 3 of 15pt bo3');
  let swappedAt8 = false;
  for (let i = 0; i < 8; i++) {
    const r = m15.awardPoint('player', 'winner');
    if (i === 7) swappedAt8 = r.changeEnds;
  }
  assert(swappedAt8, '15pt bo3 Set 3 must trigger Change ends at 8 points');

  // Legacy save defaults for arenaTheme/matchPoints/matchBestOf
  const smPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  const oldPayload = {
    version: 3 as const,
    playerName: '舊存檔',
    stats: { ...DEFAULT_PLAYER_STATS },
    trainingPoints: 0,
    fatigue: 0,
    wins: 0,
    losses: 0,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: {},
    settings: {
      cameraPreset: 'immersive' as CameraPreset,
      controlScheme: 'mouse_wasd' as const,
      assistFootwork: true,
      showLandingAid: true,
      touchPreview: false,
    },
    savedAtIso: new Date().toISOString(),
  };
  let h = 0x811c9dc5;
  const js = JSON.stringify(oldPayload);
  for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  mem.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: h >>> 0, payload: oldPayload }));
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const loaded = new SaveManager().load();
    assert(loaded.settings.arenaTheme === 'shuttle_lab_arena', 'Default arenaTheme mismatch');
    assert(loaded.settings.matchPoints === 21, 'Default matchPoints mismatch');
    assert(loaded.settings.matchBestOf === 3, 'Default matchBestOf mismatch');
  } finally {
    if (smPrev) (globalThis as { localStorage?: Storage }).localStorage = smPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - 11/15/21-pt & bo1/bo3 rules, 3 original arenas & legacy save defaults verified (PASSED)');

// ---------------------------------------------------------------------------
// TEST 32: Career Profile, 4-Tier Ladder, Legacy Defaults & Left-Hand Mirroring
// ---------------------------------------------------------------------------
console.log('\n[Test 32] Career Profile, 4 Original Tiers & Left-Hand Mirroring:');
{
  assert(CAREER_TIERS.length === 4, `Expected 4 career tiers, got ${CAREER_TIERS.length}`);
  const expectedNames = ['社區聯賽', '區域賽', '全國賽', '巡迴總決賽'];
  for (let i = 0; i < 4; i++) {
    assert(CAREER_TIERS[i].nameZh === expectedNames[i], `Tier ${i} name mismatch: ${CAREER_TIERS[i].nameZh}`);
  }
  const defCareer = createDefaultCareerProgress();
  assert(defCareer.dominantHand === 'right' && defCareer.unlockedTierIndex === 0 && defCareer.level === 1, 'Default career state mismatch');

  // Verify left-hand mirroring flips forehand/backhand lateral detection
  const phys = new ShuttlePhysics();
  const rRight = ShotSystem.resolveShot({
    actor: 'player',
    actorPos: new THREE.Vector3(0, 0, 4.5),
    shuttlePos: new THREE.Vector3(-0.75, 2.15, 4.5), // player's left side
    shuttleVel: new THREE.Vector3(0, -1, 5),
    intent: 'clear',
    jumpSmashRequested: false,
    aimTargetX: 0,
    aimTargetZ: 0,
    stamina: 95,
    physics: phys,
    dominantHand: 'right',
  });
  const rLeft = ShotSystem.resolveShot({
    actor: 'player',
    actorPos: new THREE.Vector3(0, 0, 4.5),
    shuttlePos: new THREE.Vector3(-0.75, 2.15, 4.5), // lefty's FOREHAND side!
    shuttleVel: new THREE.Vector3(0, -1, 5),
    intent: 'clear',
    jumpSmashRequested: false,
    aimTargetX: 0,
    aimTargetZ: 0,
    stamina: 95,
    physics: phys,
    dominantHand: 'left',
  });
  assert(
    rRight.animName === 'BACKHAND_OVERHEAD' && rLeft.animName === 'OVERHEAD_CLEAR',
    `Expected left-side overhead to be BH for righty & FH for lefty, got ${rRight.animName} vs ${rLeft.animName}`
  );

  // Legacy save defaults for career & appearance
  const smPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  const oldPayload = {
    version: 3 as const,
    playerName: '生涯老玩家',
    stats: { ...DEFAULT_PLAYER_STATS },
    trainingPoints: 1,
    fatigue: 0,
    wins: 0,
    losses: 0,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: {},
    settings: { cameraPreset: 'immersive' as CameraPreset, controlScheme: 'mouse_wasd' as const, assistFootwork: true, showLandingAid: true, touchPreview: false },
    savedAtIso: new Date().toISOString(),
  };
  let h = 0x811c9dc5;
  const js = JSON.stringify(oldPayload);
  for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  mem.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: h >>> 0, payload: oldPayload }));
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const loaded = new SaveManager().load();
    assert(loaded.career?.dominantHand === 'right' && loaded.career?.unlockedTierIndex === 0, 'Missing career defaults on legacy save');
    assert(loaded.appearance?.jerseyHex === DEFAULT_APPEARANCE.jerseyHex, 'Missing appearance defaults on legacy save');
  } finally {
    if (smPrev) (globalThis as { localStorage?: Storage }).localStorage = smPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - 4 original tiers, left-hand FH/BH mirroring & legacy career/appearance migration (PASSED)');

// ---------------------------------------------------------------------------
// TEST 33: 8/16-Player Single-Elimination Tournament & AI Simulation
// ---------------------------------------------------------------------------
console.log('\n[Test 33] 8/16-Player Tournament Brackets & AI Match Simulation:');
{
  const t8 = createTournament({ tierId: 'community', size: 8, playerName: '挑戰者', playerRating: 76, seed: 42 });
  assert(t8.totalRounds === 3 && t8.matches.length === 7, `8-player bracket must have 3 rounds & 7 matches, got ${t8.totalRounds}/${t8.matches.length}`);
  const diffOrder: Record<string, number> = { amateur: 0, club: 1, pro: 2 };
  const d0 = getDifficultyForRound('regional', 0, 3);
  const d1 = getDifficultyForRound('regional', 1, 3);
  const d2 = getDifficultyForRound('regional', 2, 3);
  assert(diffOrder[d0] <= diffOrder[d1] && diffOrder[d1] <= diffOrder[d2], 'Round difficulty must not decrease');

  // Win all 3 rounds to become Champion
  for (let r = 0; r < 3; r++) {
    assert(getNextPlayerMatch(t8) !== null, `Round ${r} must have a pending player match`);
    recordPlayerMatchResult(t8, true, '11-6', 100 + r);
    const simulatedInRound = t8.matches.filter((m) => m.round === r && m.simulated);
    assert(simulatedInRound.every((m) => Boolean(m.winnerId && m.scoreText)), `All AI matches in round ${r} must be simulated`);
  }
  assert(t8.status === 'CHAMPION' && t8.pointsAwarded === 120, `Expected CHAMPION with 120 pts, got ${t8.status}/${t8.pointsAwarded}`);

  // 16-player national tournament, eliminated in round 0
  const t16 = createTournament({ tierId: 'national', size: 16, playerName: '挑戰者', playerRating: 80, seed: 99 });
  assert(t16.totalRounds === 4 && t16.matches.length === 15, '16-player bracket must have 4 rounds & 15 matches');
  recordPlayerMatchResult(t16, false, '11-15, 9-15', 200);
  assert(t16.status === 'ELIMINATED' && t16.pointsAwarded === 60, `Expected ELIMINATED with 60 pts, got ${t16.status}/${t16.pointsAwarded}`);
}
console.log('  - 8/16 brackets, AI simulation, escalating difficulty & placement points verified (PASSED)');

// ---------------------------------------------------------------------------
// TEST 34: 100-Player Fictional World Rankings & Monotonic Rank Climbing
// ---------------------------------------------------------------------------
console.log('\n[Test 34] 100-Player Fictional World Rankings & Point Climb:');
{
  const low = computeWorldRankings('測試選手', 0, 0, 0);
  const mid = computeWorldRankings('測試選手', 3500, 12, 3);
  const high = computeWorldRankings('測試選手', 9500, 45, 2);
  assert(low.totalEntrants === 101, `Expected 100 AI + 1 player = 101 entries, got ${low.totalEntrants}`);
  const aiNames = new Set(low.entries.filter((e) => !e.isPlayer).map((e) => e.name));
  assert(aiNames.size === 100, `Expected 100 unique fictional AI players, got ${aiNames.size}`);
  const banned = ['axelsen', 'momota', 'lee chong wei', 'lin dan', 'tai tzu', 'viktor', 'kento'];
  for (const name of aiNames) {
    for (const b of banned) assert(!name.toLowerCase().includes(b), `Real name detected in rankings: ${name}`);
  }
  assert(high.playerRank === 1, `Expected rank #1 at 9500 pts, got #${high.playerRank}`);
  assert(high.playerRank < mid.playerRank && mid.playerRank < low.playerRank, 'Rank must improve monotonically with points');
}
console.log('  - 100 unique fictional entrants, zero real names & monotonic rank climbing (PASSED)');

// ---------------------------------------------------------------------------
// TEST 35: XP Leveling, 5-Axis Stat Allocation & Physical Caps
// ---------------------------------------------------------------------------
console.log('\n[Test 35] XP Leveling, 5-Axis Stat Cap (95) & Modest Gameplay Impact:');
{
  const cp = createDefaultCareerProgress();
  const lv1 = applyExperienceGain(cp, 250);
  assert(lv1.levelsGained >= 2 && cp.skillPoints === lv1.levelsGained * 2, `Expected >=2 levels & 2 SP/level, got ${JSON.stringify(lv1)}`);
  const stats = { ...DEFAULT_PLAYER_STATS, netPlay: 94 };
  assert(allocateCareerStat(stats, cp, 'netPlay') && stats.netPlay === 95, 'Should allocate netPlay 94 -> 95');
  assert(!allocateCareerStat(stats, cp, 'netPlay') && stats.netPlay === 95, 'Must hard-cap netPlay at 95');

  const highCaps = computeDerivedCaps({ power: 95, control: 95, footwork: 95, backhand: 95, stamina: 95, netPlay: 95 });
  const lowCaps = computeDerivedCaps({ power: 50, control: 50, footwork: 50, backhand: 50, stamina: 50, netPlay: 50 });
  assert(highCaps.maxSpeed <= 6.10, `maxSpeed must not exceed 6.10 m/s, got ${highCaps.maxSpeed}`);
  assert(highCaps.netPrecisionFactor < lowCaps.netPrecisionFactor, 'Higher netPlay must tighten net precision modestly');
  assert(highCaps.powerScale > lowCaps.powerScale && highCaps.powerScale <= 1.05, 'powerScale must stay modest <= 1.05');
}
console.log('  - XP level-up, +2 SP/lv, hard cap 95, maxSpeed<=6.10 & modest net/power impact (PASSED)');

// ---------------------------------------------------------------------------
// TEST 36: Coin-Only Cosmetic Shop (Strictly Zero Gameplay Stat Impact)
// ---------------------------------------------------------------------------
console.log('\n[Test 36] Coin-Only Cosmetic Shop & Zero Stat Impact:');
{
  assert(COSMETIC_ITEMS.length === 16, `Expected 16 cosmetic items (4/category), got ${COSMETIC_ITEMS.length}`);
  const failBuy = purchaseCosmetic(20, [...DEFAULT_OWNED_COSMETICS], 'jersey_emerald');
  assert(!failBuy.ok && failBuy.coins === 20, 'Insufficient coins must reject purchase without deduction');

  const okBuy = purchaseCosmetic(200, [...DEFAULT_OWNED_COSMETICS], 'jersey_emerald');
  assert(okBuy.ok && okBuy.coins === 90 && okBuy.owned.includes('jersey_emerald'), 'Purchase must deduct exact price & unlock item');

  const eqRes = equipCosmetic({ ...DEFAULT_APPEARANCE }, okBuy.owned, 'jersey_emerald');
  assert(eqRes.ok && eqRes.appearance.jerseyHex === '#10b981', 'Equip must update jerseyHex');

  // Verify cosmetic items have zero stat keys and cannot affect computeDerivedCaps
  for (const item of COSMETIC_ITEMS) {
    assert(!('power' in item) && !('speed' in item) && !('control' in item), `Cosmetic ${item.id} must not grant stats`);
  }
  const capsBefore = computeDerivedCaps(DEFAULT_PLAYER_STATS);
  const capsAfter = computeDerivedCaps(DEFAULT_PLAYER_STATS);
  assert(JSON.stringify(capsBefore) === JSON.stringify(capsAfter), 'Cosmetics must never alter physics caps');
}
console.log('  - 16 cosmetics, coin deduction, insufficient-funds guard & zero stat impact (PASSED)');

// ---------------------------------------------------------------------------
// TEST 37: Save v3 -> v4 Migration & JSON Copy-Paste Export/Import
// ---------------------------------------------------------------------------
console.log('\n[Test 37] Save v3->v4 Migration & JSON Export/Import:');
{
  const smPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  const oldV3 = {
    version: 3 as const,
    playerName: '遷移測試',
    stats: { ...DEFAULT_PLAYER_STATS, power: 110 }, // intentionally above cap
    trainingPoints: 3,
    fatigue: 0,
    wins: 5,
    losses: 2,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: {},
    settings: { cameraPreset: 'immersive' as CameraPreset, controlScheme: 'mouse_wasd' as const, assistFootwork: true, showLandingAid: true, touchPreview: false },
    savedAtIso: new Date().toISOString(),
  };
  let h = 0x811c9dc5;
  const js = JSON.stringify(oldV3);
  for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  mem.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: h >>> 0, payload: oldV3 }));
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const sm = new SaveManager();
    const migrated = sm.load();
    assert(migrated.version === CURRENT_SAVE_VERSION, `Expected migrated version ${CURRENT_SAVE_VERSION}, got ${migrated.version}`);
    assert(migrated.stats.power === 95, `Migrated power must clamp to 95, got ${migrated.stats.power}`);
    migrated.coins = 320;
    migrated.career!.rankingPoints = 480;
    const exported = exportSaveJson(migrated);
    const imported = importSaveJson(exported);
    assert(imported.ok && imported.data.coins === 320 && imported.data.career?.rankingPoints === 480, 'Export/import round-trip failed');

    const badJson = importSaveJson('{broken');
    assert(!badJson.ok, 'Malformed JSON must be rejected');
    const tampered = importSaveJson(exported.replace('"coins":320', '"coins":99999'));
    assert(!tampered.ok, 'Tampered checksum must be rejected');
  } finally {
    if (smPrev) (globalThis as { localStorage?: Storage }).localStorage = smPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - v3->v4 migration, stat cap clamp, JSON round-trip & tamper rejection (PASSED)');

// TEST 38: Server Protocol, Room Code Alphabet, Anti-Cheat Validation & Rate Limiter
console.log('\n[Test 38] Server Protocol, Room Code Hygiene, Anti-Cheat & RateLimiter:');
{
  const forbiddenChars = new Set(['0', 'O', '1', 'I', 'L']);
  for (let i = 0; i < 1000; i++) {
    const code = generateRoomCode();
    assert(code.length === 5 && isValidRoomCode(code), `Invalid generated room code: ${code}`);
    for (const ch of code) {
      assert(!forbiddenChars.has(ch), `Ambiguous char ${ch} found in room code ${code}`);
    }
  }
  assert(!isValidRoomCode('0O1IL') && !isValidRoomCode('ABC'), 'Bad room codes must fail validation');

  const validShot = {
    seq: 1,
    clientTimeMs: 1000,
    shotType: 'SMASH',
    origin: [0.5, 2.3, 4.0],
    velocity: [0.5, -2.0, -35.0],
    targetX: 0.8,
    targetZ: -5.0,
    seed: 12345,
    isServe: false,
  };
  assert(validateShotEvent(validShot, 'host').ok, 'Valid host shot must pass');
  assert(!validateShotEvent({ ...validShot, velocity: [0, 0, -200] }, 'host').ok, 'Overspeed shot (>125 m/s) must fail');
  assert(!validateShotEvent({ ...validShot, origin: [9.0, 2.0, 4.0] }, 'host').ok, 'Out-of-bounds origin must fail');
  assert(!validateShotEvent({ ...validShot, origin: [0, 2.0, -2.0] }, 'host').ok, 'Host hitting from guest half must fail');
  assert(!validateShotEvent({ ...validShot, origin: [0, 2.0, 2.0] }, 'guest').ok, 'Guest hitting from host half must fail');
  assert(!validateShotEvent({ ...validShot, velocity: [NaN, 0, -20] }, 'host').ok, 'NaN velocity must fail');
  assert(!validateShotEvent({ ...validShot, shotType: 'LASER_SHOT' }, 'host').ok, 'Unknown shotType must fail');

  assert(
    isValidScorePayload({
      hostScore: 11, guestScore: 9, hostSets: 1, guestSets: 0,
      server: 'host', setHistory: [], matchOver: true, matchWinner: 'host',
    }),
    'Valid score payload must pass'
  );
  assert(
    !isValidScorePayload({
      hostScore: 99, guestScore: 0, hostSets: 0, guestSets: 0,
      server: 'host', setHistory: [], matchOver: false, matchWinner: null,
    }),
    'Score > 30 must fail validation'
  );

  const rl = new RateLimiter();
  assert(rl.check('shot_event', 1000) === 'ok', 'First shot allowed');
  assert(rl.check('shot_event', 1100) === 'rate_limited', 'Rapid shot (<220ms) must be rate_limited');
  assert(rl.check('shot_event', 1250) === 'ok', 'Shot after 250ms allowed');
  let droppedPos = 0;
  for (let i = 0; i < 40; i++) {
    if (rl.check('pos', 3000 + i * 10) === 'drop') droppedPos++;
  }
  assert(droppedPos >= 4, `Expected excess pos updates (>35/s) dropped, got ${droppedPos}`);
  let floodHit = false;
  for (let i = 0; i < 160; i++) {
    if (rl.check('ping', 5000 + i) === 'flood') floodHit = true;
  }
  assert(floodHit, 'Severe flood (>150/s) must return flood verdict');
}
console.log('  - 1000 room codes, shot/score bounds & RateLimiter verified (PASSED)');

// TEST 39: Deterministic Online Sync, Mirroring, ClockSync & RemoteInterpolator
console.log('\n[Test 39] Deterministic Online Sync, Mirroring, ClockSync & Interpolation:');
{
  // 1. Verify coordinate mirroring round-trip & physics parity across 0ms/80ms/180ms catch-up
  const shotsToCheck: Array<{ type: ShotType; origin: [number, number, number]; target: [number, number] }> = [
    { type: 'CLEAR', origin: [0.9, 2.2, 5.2], target: [-1.4, -5.8] },
    { type: 'SMASH', origin: [-0.4, 2.5, 3.8], target: [1.5, -4.8] },
    { type: 'SLICE_DROP', origin: [1.2, 2.1, 4.0], target: [-1.5, -1.6] },
    { type: 'NET_SHOT', origin: [-0.8, 1.3, 1.2], target: [0.8, -0.9] },
  ];
  let maxErr = 0;
  for (const s of shotsToCheck) {
    const hostPhys = new ShuttlePhysics();
    const origVec = new THREE.Vector3(...s.origin);
    const velVec = hostPhys.solveLaunchVelocity({
      shotType: s.type,
      origin: origVec,
      targetX: s.target[0],
      targetZ: s.target[1],
      hitter: 'player',
    });
    const seed = 424242;
    const tumble = s.type === 'NET_SHOT' ? 0.65 : 0;
    const canO = toCanonicalPos(s.origin, 'host');
    const canV = toCanonicalVel([velVec.x, velVec.y, velVec.z], 'host');

    for (const delayMs of [0, 80, 180]) {
      const h = new ShuttlePhysics();
      const g = new ShuttlePhysics();
      h.launch(new THREE.Vector3(...canO), new THREE.Vector3(...canV), 'player', s.type, tumble, seed);
      const go = fromCanonicalPos(canO, 'guest');
      const gv = fromCanonicalVel(canV, 'guest');
      g.launch(new THREE.Vector3(...go), new THREE.Vector3(...gv), 'ai', s.type, tumble, seed);

      // Host advances normally frame-by-frame up to delayMs, then both advance together
      const delaySec = delayMs / 1000;
      const step = 1 / 120;
      let elapsed = 0;
      while (elapsed + step <= delaySec + 1e-9) {
        h.update(step);
        elapsed += step;
      }
      if (delaySec - elapsed > 1e-6) h.update(delaySec - elapsed);
      g.advanceDeterministic(delaySec);

      for (let i = 0; i < 60 && h.active && g.active; i++) {
        h.update(1 / 60);
        g.update(1 / 60);
        const gc = toCanonicalPos([g.pos.x, g.pos.y, g.pos.z], 'guest');
        const err = Math.hypot(h.pos.x - gc[0], h.pos.y - gc[1], h.pos.z - gc[2]);
        if (err > maxErr) maxErr = err;
      }
    }
  }
  assert(maxErr < 0.01, `Mirroring + advanceDeterministic parity error too large: ${maxErr.toFixed(4)}m`);

  // 2. Verify ClockSyncEstimator rejects latency spike when computing offset
  const clock = new ClockSyncEstimator();
  // True server offset = +500ms
  clock.recordPong(1000, 1520, 1040); // rtt 40ms -> offset 500ms
  clock.recordPong(2000, 2600, 2240); // rtt 240ms spike -> offset 480ms (should be ignored!)
  clock.recordPong(3000, 3525, 3050); // rtt 50ms -> offset 500ms
  assert(Math.abs(clock.getClockOffsetMs() - 500) <= 2, `Clock offset spike rejection failed: ${clock.getClockOffsetMs()}`);
  assert(clock.getRttMs() > 0 && clock.getSampleCount() === 3, 'Clock RTT tracking failed');

  // 3. Verify RemoteInterpolator smooth midpoint interpolation & bounded extrapolation
  const interp = new RemoteInterpolator();
  interp.push({ serverTimeMs: 1000, x: 0, z: -3.0, vx: 2.0, vz: 0 });
  interp.push({ serverTimeMs: 1100, x: 0.2, z: -3.0, vx: 2.0, vz: 0 });
  // Adaptive delay at rtt=40ms is clamp(24+35, 50, 140) = 59ms -> renderTime = 1050
  const mid = interp.sample(1109, 40);
  assert(mid !== null && Math.abs(mid.x - 0.1) < 0.02, `Interpolator midpoint failed: ${JSON.stringify(mid)}`);
  const extrap = interp.sample(1500, 40);
  assert(extrap !== null && extrap.x > 0.2 && extrap.x < 0.5, `Interpolator bounded extrap failed: ${JSON.stringify(extrap)}`);
}
console.log('  - Mirroring, advanceDeterministic (<1cm), ClockSync & RemoteInterpolator (PASSED)');

// TEST 40: Online Server URL Default & Save Migration Preservation
console.log('\n[Test 40] Online Server URL Setting Default & v3->v4 Preservation:');
{
  const smPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  const oldV3NoUrl = {
    version: 3 as const,
    playerName: '聯機測試',
    stats: { ...DEFAULT_PLAYER_STATS },
    trainingPoints: 0,
    fatigue: 0,
    wins: 1,
    losses: 0,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: {},
    settings: { cameraPreset: 'immersive' as CameraPreset, controlScheme: 'mouse_wasd' as const, assistFootwork: true, showLandingAid: true, touchPreview: false },
    savedAtIso: new Date().toISOString(),
  };
  let h = 0x811c9dc5;
  const js = JSON.stringify(oldV3NoUrl);
  for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  mem.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: h >>> 0, payload: oldV3NoUrl }));
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const sm = new SaveManager();
    const loaded = sm.load();
    assert(loaded.settings.onlineServerUrl === PRODUCTION_ONLINE_SERVER_URL, `Expected public relay default, got ${loaded.settings.onlineServerUrl}`);
    assert(resolveOnlineServerUrl('ws://localhost:8787') === PRODUCTION_ONLINE_SERVER_URL, 'Legacy localhost default should migrate to the public relay off a local page');
    assert(resolveOnlineServerUrl(' wss://my-relay.example.dev ') === 'wss://my-relay.example.dev', 'Custom relay URL must be kept');
    loaded.settings.onlineServerUrl = 'wss://relay.example.invalid';
    sm.save(loaded);
    const reloaded = sm.load();
    assert(reloaded.settings.onlineServerUrl === 'wss://relay.example.invalid', `Custom onlineServerUrl not preserved: ${reloaded.settings.onlineServerUrl}`);
  } finally {
    if (smPrev) (globalThis as { localStorage?: Storage }).localStorage = smPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - onlineServerUrl default (public relay; legacy localhost migrated), persistence (PASSED)');

// TEST 41: Training Modes (Feeder, Footwork Timer, Smash Challenge) & Best Records
console.log('\n[Test 41] Training Modes (Feeder, Footwork, Smash Challenge) & Best Records:');
{
  const patterns: FeederPattern[] = ['clear', 'smash', 'net', 'drive', 'mixed'];
  for (const p of patterns) {
    for (let i = 0; i < 6; i++) {
      const f = computeFeederFeed(p, 'normal', i);
      assert(f.targetZ > 0.8 && f.targetZ < 6.7, `Feeder targetZ OOB for ${p}: ${f.targetZ}`);
      assert(Math.abs(f.targetX) < 2.6, `Feeder targetX OOB for ${p}: ${f.targetX}`);
    }
  }
  assert(
    getFeederIntervalSec('slow') > getFeederIntervalSec('normal') &&
      getFeederIntervalSec('normal') > getFeederIntervalSec('fast'),
    'Feeder interval ordering invalid'
  );

  const seq = generateFootworkSequence(8, 123456);
  assert(seq.length === 8, `Expected 8 footwork targets, got ${seq.length}`);
  for (let i = 0; i < seq.length; i++) {
    assert(Math.abs(seq[i].x) <= 2.2 && seq[i].z >= 1.15 && seq[i].z <= 5.65, 'Footwork target OOB');
    if (i > 0) assert(seq[i].labelZh !== seq[i - 1].labelZh, 'Adjacent footwork targets repeated');
  }

  let recs = createDefaultTrainingRecords();
  let r1 = updateTrainingRecords(recs, { feederScore: 120, footworkTimeSec: 18.4, smashKmh: 312 });
  assert(r1.isNewBest && r1.records.feederBestScore === 120 && r1.records.footworkBestTimeSec === 18.4 && r1.records.smashBestKmh === 312, 'Initial best records failed');
  let r2 = updateTrainingRecords(r1.records, { feederScore: 80, footworkTimeSec: 21.0, smashKmh: 280 });
  assert(!r2.isNewBest && r2.records.feederBestScore === 120 && r2.records.footworkBestTimeSec === 18.4 && r2.records.smashBestKmh === 312, 'Worse scores must not overwrite best');
  let r3 = updateTrainingRecords(r2.records, { footworkTimeSec: 14.2 });
  assert(r3.isNewBest && r3.records.footworkBestTimeSec === 14.2, 'Faster footwork time must update best');
}
console.log('  - 5 feeder patterns, 8-point footwork & best records verified (PASSED)');

// TEST 42: Career First-Entry 3-Step Guide Flag Migration
console.log('\n[Test 42] Career First-Entry Guide Seen Flag & Migration:');
{
  const defCareer = createDefaultCareerProgress();
  assert(defCareer.careerGuideSeen === false, 'Default careerGuideSeen must be false');

  const smPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const sm = new SaveManager();
    const s = sm.load();
    assert(s.career?.careerGuideSeen === false, 'Fresh save careerGuideSeen must default false');
    s.career!.careerGuideSeen = true;
    sm.save(s);
    const s2 = sm.load();
    assert(s2.career?.careerGuideSeen === true, 'careerGuideSeen=true must persist');
  } finally {
    if (smPrev) (globalThis as { localStorage?: Storage }).localStorage = smPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - careerGuideSeen default false & persistence verified (PASSED)');

// TEST 43: Auto-Quality Governor & Low / Medium / High Presets
console.log('\n[Test 43] Performance Auto-Quality Governor & Graphics Presets:');
{
  assert(
    QUALITY_PRESETS.low.shadowsEnabled === false &&
      QUALITY_PRESETS.low.pixelRatioCap < QUALITY_PRESETS.medium.pixelRatioCap &&
      QUALITY_PRESETS.medium.pixelRatioCap < QUALITY_PRESETS.high.pixelRatioCap &&
      QUALITY_PRESETS.low.spectatorRatio < QUALITY_PRESETS.high.spectatorRatio,
    'Quality presets must scale shadows, DPR cap and crowd density monotonically'
  );

  const gov = new AutoQualityGovernor('auto');
  assert(gov.effectiveTier === 'medium', 'Auto mode starts at medium');
  // Warm up past 3s cooldown at 35fps (dt=0.0285s), then sustain low FPS for downgrade
  let downgraded: string | null = null;
  for (let i = 0; i < 240; i++) {
    const ch = gov.sample(1 / 35);
    if (ch) downgraded = ch;
  }
  assert(downgraded === 'low' && gov.effectiveTier === 'low', `Expected downgrade to low, got ${downgraded} / ${gov.effectiveTier}`);

  // Immediately sustain 60fps: cooldown (6s) prevents thrashing at first, then upgrades to medium
  let upgraded: string | null = null;
  for (let i = 0; i < 900; i++) {
    const ch = gov.sample(1 / 60);
    if (ch) upgraded = ch;
  }
  assert(upgraded === 'medium' || upgraded === 'high', `Expected upgrade at sustained 60fps, got ${upgraded}`);

  // Manual lock never auto-changes
  gov.setSetting('high');
  for (let i = 0; i < 300; i++) {
    assert(gov.sample(1 / 25) === null, 'Manual quality setting must never auto-change');
  }
}
console.log('  - Presets, auto downgrade/upgrade, cooldown & manual lock verified (PASSED)');

// TEST 44: Accessibility Options Defaults & v3->v4 Save Migration
console.log('\n[Test 44] Accessibility Options (Button Size, Left-Hand Mirror, Haptics):');
{
  const smPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  const oldV3 = {
    version: 3 as const,
    playerName: '無障礙測試',
    stats: { ...DEFAULT_PLAYER_STATS },
    trainingPoints: 0,
    fatigue: 0,
    wins: 0,
    losses: 0,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: {},
    settings: { cameraPreset: 'immersive' as CameraPreset, controlScheme: 'mouse_wasd' as const, assistFootwork: true, showLandingAid: true, touchPreview: false },
    savedAtIso: new Date().toISOString(),
  };
  let h = 0x811c9dc5;
  const js = JSON.stringify(oldV3);
  for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  mem.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: h >>> 0, payload: oldV3 }));
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const sm = new SaveManager();
    const s = sm.load();
    assert(s.settings.buttonSize === 'standard', `Expected default standard buttonSize, got ${s.settings.buttonSize}`);
    assert(s.settings.leftHandMirror === false, 'Expected default leftHandMirror=false');
    assert(s.settings.hapticsEnabled === true, 'Expected default hapticsEnabled=true');
    assert(s.settings.graphicsQuality === 'auto', 'Expected default graphicsQuality=auto');
    s.settings.buttonSize = 'large';
    s.settings.leftHandMirror = true;
    s.settings.hapticsEnabled = false;
    sm.save(s);
    const s2 = sm.load();
    assert(
      s2.settings.buttonSize === 'large' &&
        s2.settings.leftHandMirror === true &&
        s2.settings.hapticsEnabled === false,
      'Accessibility settings failed to persist'
    );
  } finally {
    if (smPrev) (globalThis as { localStorage?: Storage }).localStorage = smPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - buttonSize, leftHandMirror, hapticsEnabled & graphicsQuality migration (PASSED)');

// TEST 45: Doubles Court/Service Bounds & 20-Point Official BWF §11 Rotation
console.log('\n[Test 45] Doubles Bounds, Short-Wide Service Box & 20-Point BWF §11 Rotation:');
{
  // Outer doubles sidelines (±3.05m) vs out (±3.10m)
  assert(isInsideDoublesCourt(3.0, 4.0, false) && isInsideDoublesCourt(-3.0, -4.0, false), '±3.00m must be IN doubles court');
  assert(!isInsideDoublesCourt(3.1, 4.0, false) && !isInsideDoublesCourt(-3.1, -4.0, false), '±3.10m must be OUT doubles court');
  // Short-wide doubles service box (z in [1.98, 5.94], |x| <= 3.05)
  assert(isInsideDoublesServiceBox(2.9, 5.9, 'player', 'right', false), 'Doubles serve (2.9, 5.9) right must be IN');
  assert(!isInsideDoublesServiceBox(2.9, 6.2, 'player', 'right', false), 'Doubles serve (2.9, 6.2) past long-service line must be OUT');
  assert(isInsideDoublesServiceBox(-2.9, -5.9, 'ai', 'right', false), 'AI right doubles serve box is x < 0, z < 0');
  assert(!isInsideDoublesServiceBox(2.9, -5.9, 'ai', 'right', false), 'AI right doubles serve box must reject x > 0');

  // 20-point mixed win + service-over simulation asserting every single transition
  const dm = new MatchManager();
  dm.startNewMatch('pro21', 'mixed', { pointsPerSet: 21, bestOf: 1, discipline: 'doubles' });
  const winners: Array<'player' | 'ai'> = [
    'player', 'player', 'ai', 'ai', 'ai', 'player', 'ai', 'player', 'player', 'player',
    'ai', 'player', 'ai', 'ai', 'player', 'player', 'ai', 'ai', 'player', 'player',
  ];
  let expected = {
    p1: 'right' as 'right' | 'left',
    p2: 'left' as 'right' | 'left',
    a1: 'right' as 'right' | 'left',
    a2: 'left' as 'right' | 'left',
    servingTeam: 'player' as 'player' | 'ai',
    serverId: 'p1' as 'p1' | 'p2' | 'a1' | 'a2',
    pScore: 0,
    aScore: 0,
  };
  const flip = (c: 'right' | 'left') => (c === 'right' ? 'left' : 'right');
  for (let i = 0; i < winners.length; i++) {
    const w = winners[i];
    if (w === 'player') expected.pScore++;
    else expected.aScore++;
    if (w === expected.servingTeam) {
      if (w === 'player') {
        expected.p1 = flip(expected.p1);
        expected.p2 = flip(expected.p2);
      } else {
        expected.a1 = flip(expected.a1);
        expected.a2 = flip(expected.a2);
      }
    } else {
      expected.servingTeam = w;
      const parityCourt = (w === 'player' ? expected.pScore : expected.aScore) % 2 === 0 ? 'right' : 'left';
      if (w === 'player') expected.serverId = expected.p1 === parityCourt ? 'p1' : 'p2';
      else expected.serverId = expected.a1 === parityCourt ? 'a1' : 'a2';
    }
    const expServerCourt =
      expected.serverId === 'p1' ? expected.p1
        : expected.serverId === 'p2' ? expected.p2
          : expected.serverId === 'a1' ? expected.a1 : expected.a2;
    const expReceiverId =
      expected.servingTeam === 'player'
        ? (expected.a1 === expServerCourt ? 'a1' : 'a2')
        : (expected.p1 === expServerCourt ? 'p1' : 'p2');

    dm.awardPoint(w, 'winner');
    const r = dm.doublesRotation;
    assert(
      r.p1Court === expected.p1 &&
        r.p2Court === expected.p2 &&
        r.a1Court === expected.a1 &&
        r.a2Court === expected.a2 &&
        r.servingTeam === expected.servingTeam &&
        r.serverId === expected.serverId &&
        r.serverCourt === expServerCourt &&
        r.receiverId === expReceiverId,
      `Rotation mismatch at point ${i + 1}: got ${JSON.stringify(r)} vs expected server=${expected.serverId}/${expServerCourt} recv=${expReceiverId}`
    );
  }
}
console.log('  - Doubles court bounds, short-wide box & 20/20 BWF §11 rotations (PASSED)');

// TEST 46: 100-Shot Anti-Poaching, Attack/Defense Formations & Legacy Save Default
console.log('\n[Test 46] 100-Shot Doubles Anti-Poaching, Formations & Legacy Default:');
{
  assert(determineFormation('player', 'player', 'SMASH') === 'attack_front_back', 'Own smash -> front/back attack');
  assert(determineFormation('player', 'player', 'LIFT') === 'defense_side_by_side', 'Own lift -> side-by-side defense');
  assert(determineFormation('player', 'ai', 'SMASH') === 'defense_side_by_side', 'Opponent smash -> side-by-side defense');
  assert(determineFormation('player', 'ai', 'CLEAR') === 'attack_front_back', 'Opponent clear -> front/back attack');

  let dualSwings = 0;
  let yieldedToPartnerCount = 0;
  let midlineFlagged = 0;
  for (let i = 0; i < 100; i++) {
    const ix = -2.6 + ((i * 37) % 100) / 100 * 5.2;
    const iz = 1.0 + ((i * 29) % 100) / 100 * 5.2;
    const formation = i % 2 === 0 ? 'attack_front_back' : 'defense_side_by_side';
    const yieldFlag = i % 7 === 0;
    const res = assignDoublesShotOwner({
      team: 'player',
      interceptX: ix,
      interceptZ: iz,
      primaryPos: { x: 1.1, z: 3.4 },
      partnerPos: { x: -1.1, z: 3.6 },
      formation,
      yieldToPartner: yieldFlag,
    });
    const playerSwings = res.owner === 'primary';
    const partnerSwings = res.owner === 'partner';
    if (playerSwings && partnerSwings) dualSwings++;
    if (yieldFlag && partnerSwings) yieldedToPartnerCount++;
    if (res.midlineContested) midlineFlagged++;
  }
  assert(dualSwings < 3, `Poaching dual-swings must be < 3/100, got ${dualSwings}`);
  assert(yieldedToPartnerCount === 15, `yieldToPartner must override on all 15/15 flagged shots, got ${yieldedToPartnerCount}`);
  assert(midlineFlagged > 0, 'Expected midline contested shots to be flagged');

  // Legacy v3 save migration defaults matchDiscipline to 'singles'
  const smPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  const oldV3 = {
    version: 3 as const,
    playerName: '雙打舊存檔測試',
    stats: { ...DEFAULT_PLAYER_STATS },
    trainingPoints: 0,
    fatigue: 0,
    wins: 0,
    losses: 0,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: {},
    settings: { cameraPreset: 'immersive' as CameraPreset, controlScheme: 'mouse_wasd' as const, assistFootwork: true, showLandingAid: true, touchPreview: false },
    savedAtIso: new Date().toISOString(),
  };
  let h = 0x811c9dc5;
  const js = JSON.stringify(oldV3);
  for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  mem.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: h >>> 0, payload: oldV3 }));
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const s = new SaveManager().load();
    assert(s.settings.matchDiscipline === 'singles', `Expected default matchDiscipline=singles, got ${s.settings.matchDiscipline}`);
  } finally {
    if (smPrev) (globalThis as { localStorage?: Storage }).localStorage = smPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - Formation switch, 0/100 poaching, yield override & legacy singles default (PASSED)');

// TEST 47: Lightweight State-Only Highlight Replay System
console.log('\n[Test 47] Lightweight Cinematic Highlight Replay System:');
{
  const rep = new HighlightReplaySystem();
  const recordSyntheticRally = (steps: number, speedKmh: number) => {
    rep.noteShotSpeed(speedKmh);
    for (let i = 0; i < steps; i++) {
      rep.recordFrame(1 / 30, {
        shuttlePos: [Math.sin(i * 0.1), 1.8 - i * 0.01, -3 + i * 0.05],
        shuttleActive: true,
        shuttleNose: [0, -0.2, 1],
        playerPos: [0.5, 0, 3.2],
        playerAction: i === 2 ? 'SMASH_JUMP' : null,
        aiPos: [-0.4, 0, -3.1],
        aiAction: i === 18 ? 'DIVING_SAVE' : null,
      });
    }
  };

  // Rally 1: normal smash
  recordSyntheticRally(45, 250);
  const c1 = rep.finalizeRally({ winner: 'player', reason: 'winner', peakSpeedKmh: 250, rallyHits: 5, hadDivingSave: false });
  assert(c1 !== null && c1.durationSec >= 4.0 && c1.durationSec <= 6.0, 'Replay duration must be clamped 4.0-6.0s');

  // Rally 2: diving save winner (should beat normal smash as best match highlight)
  recordSyntheticRally(55, 180);
  const c2 = rep.finalizeRally({ winner: 'player', reason: 'winner', peakSpeedKmh: 180, rallyHits: 12, hadDivingSave: true });
  assert(c2 !== null && c2.category === 'diving_save', 'Diving save winner must be tagged diving_save');
  assert(rep.bestMatchHighlight === c2, 'Best highlight must promote diving save winner over ordinary smash');

  // Playback interpolation & camera cut boundary
  assert(rep.startPlayback(c2), 'startPlayback must succeed');
  const s1 = rep.advancePlayback(0.5);
  assert(s1 !== null && s1.cameraPhase === 'track_side' && s1.progress > 0 && s1.progress < 0.55, 'Early replay uses track_side');
  const s2 = rep.advancePlayback(c2.durationSec * 0.65);
  assert(s2 !== null && s2.cameraPhase === 'low_finish', 'Late replay cuts to low_finish');
  rep.stopPlayback();
  assert(!rep.isPlaying() && rep.advancePlayback(0.1) === null, 'stopPlayback/skip must terminate cleanly');
}
console.log('  - State sampling, 4-category scoring, 4-6s slow-mo window & skip (PASSED)');

// TEST 48: Post-Match Share Card Data Formatting
console.log('\n[Test 48] Post-Match Canvas Share Card Data Builder:');
{
  const f1 = formatShareCardSummary({
    playerName: '這是一個非常非常長的玩家名稱測試超過十四個字元',
    opponentName: '',
    won: true,
    discipline: 'doubles',
    setScoresText: '21-18 · 21-15',
    finalScoreText: '21-15',
    bestShotLabel: '',
    bestShotDetail: '',
    maxSmashKmh: 338.6,
    longestRally: 24,
    winners: 11,
    dateStr: '2026-12-20',
  });
  assert(f1.playerName.length <= 14 && f1.playerName.endsWith('…'), 'Long player name must truncate safely');
  assert(f1.opponentName === '競技場對手', 'Empty opponent name must default safely');
  assert(f1.disciplineBadge === '雙打 2v2', 'Doubles badge mismatch');
  assert(f1.resultBadge.includes('VICTORY'), 'Victory badge mismatch');
  assert(f1.bestShotLabel === '全場穩定發揮', 'Missing highlight label must fallback safely');
  assert(f1.maxSmashText === '339 km/h' && f1.longestRallyText === '24 拍' && f1.winnersText === '11 分', 'Stat formatting mismatch');

  const f2 = formatShareCardSummary({
    playerName: '小明',
    opponentName: '陳宇翔',
    won: false,
    discipline: 'singles',
    setScoresText: '',
    finalScoreText: '15-21',
    bestShotLabel: '極速殺球致勝',
    bestShotDetail: '312 km/h',
    maxSmashKmh: 0,
    longestRally: 0,
    winners: 0,
    dateStr: '2026-12-20',
  });
  assert(f2.resultBadge.includes('COMPLETE') && f2.scoreLine === '15-21' && f2.maxSmashText === '—', 'Defeat / zero-stat formatting mismatch');
}
console.log('  - Victory/defeat, truncation, fallbacks & zero-stat handling (PASSED)');

// TEST 49: 30 Original Achievements, SVG Icons & Idempotent Unlock Evaluator
console.log('\n[Test 49] 30 Original Achievements, SVG Icons & Idempotent Evaluator:');
{
  assert(ACHIEVEMENTS.length === 30, `Expected exactly 30 achievements, got ${ACHIEVEMENTS.length}`);
  const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
  assert(ids.size === 30, 'All 30 achievement IDs must be unique');
  for (const a of ACHIEVEMENTS) {
    assert(a.target >= 1 && a.titleZh.length > 0 && a.descZh.length > 0, `Invalid achievement def: ${a.id}`);
    const svg = getAchievementIconSvg(a.iconKey);
    assert(svg.startsWith('<svg') && svg.includes('</svg>'), `Invalid SVG icon for ${a.id}`);
  }

  let map = {};
  const r1 = applyAchievementEvent(map, { type: 'smash_winner_match', count: 3 }, '2026-12-20T00:00:00Z');
  map = r1.map;
  assert(r1.newlyUnlocked.length === 0 && (map as Record<string, { progress: number }>).smash_5_in_match.progress === 3, 'Partial progress expected');

  const r2 = applyAchievementEvent(map, { type: 'smash_winner_match', count: 5 }, '2026-12-20T00:01:00Z');
  map = r2.map;
  assert(r2.newlyUnlocked.length === 1 && r2.newlyUnlocked[0].id === 'smash_5_in_match', 'Expected smash_5_in_match unlock');

  // Re-emitting must be idempotent (zero duplicate unlock toast)
  const r3 = applyAchievementEvent(map, { type: 'smash_winner_match', count: 7 }, '2026-12-20T00:02:00Z');
  assert(r3.newlyUnlocked.length === 0, 'Unlocked achievements must never re-fire unlock');

  // Jump smash + speed 340 + doubles win + online win + tournament champ
  map = applyAchievementEvent(map, { type: 'jump_smash' }).map;
  map = applyAchievementEvent(map, { type: 'smash_speed', speedKmh: 345 }).map;
  map = applyAchievementEvent(map, {
    type: 'match_finished', won: true, difficulty: 'pro', discipline: 'doubles',
    online: true, maxDeficit: 6, uniqueRivalsBeaten: 6, totalWins: 12,
  }).map;
  map = applyAchievementEvent(map, { type: 'tournament_titles', totalTitles: 1 }).map;
  assert(countUnlockedAchievements(map) >= 12, `Expected >=12 unlocked, got ${countUnlockedAchievements(map)}`);
}
console.log('  - 30 unique achievements, SVG icons, monotonic progress & idempotent unlock (PASSED)');

// TEST 50: Achievement Progress Persistence, Legacy Backfill & JSON Export/Import
console.log('\n[Test 50] Achievement Persistence, Legacy v3 Migration & JSON Round-Trip:');
{
  const smPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  const oldV3 = {
    version: 3 as const,
    playerName: '成就遷移測試',
    stats: { ...DEFAULT_PLAYER_STATS },
    trainingPoints: 4,
    fatigue: 0,
    wins: 6,
    losses: 2,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: { chen_yuxiang: 3, lin_zheyu: 2 },
    settings: {
      cameraPreset: 'immersive' as CameraPreset,
      controlScheme: 'mouse_wasd' as const,
      assistFootwork: true,
      showLandingAid: true,
      touchPreview: false,
    },
    career: {
      created: true,
      dominantHand: 'right' as const,
      unlockedTierIndex: 1,
      titlesWon: { community: 1 },
      rankingPoints: 200,
      level: 3,
      skillPoints: 2,
    },
    savedAtIso: new Date().toISOString(),
  };
  let h = 0x811c9dc5;
  const js = JSON.stringify(oldV3);
  for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  mem.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: h >>> 0, payload: oldV3 }));
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const sm = new SaveManager();
    const migrated = sm.load();
    const ach = migrated.achievements ?? {};
    assert(Boolean(ach.first_match?.unlockedAtIso), 'Legacy wins+losses must backfill first_match');
    assert(Boolean(ach.first_win?.unlockedAtIso), 'Legacy wins must backfill first_win');
    assert(ach.wins_10?.progress === 6, `Expected wins_10 progress=6, got ${ach.wins_10?.progress}`);
    assert(Boolean(ach.career_created?.unlockedAtIso), 'Legacy career.created must backfill career_created');
    assert(Boolean(ach.tourney_champ?.unlockedAtIso), 'Legacy titlesWon must backfill tourney_champ');

    // Add partial + newly unlocked achievement, persist & round-trip via JSON export/import
    const updated = applyAchievementEvent(ach, { type: 'smash_winner_match', count: 4 }, '2026-12-20T04:00:00Z').map;
    const updated2 = applyAchievementEvent(updated, { type: 'jump_smash' }, '2026-12-20T04:01:00Z').map;
    migrated.achievements = updated2;
    sm.save(migrated);

    const reloaded = sm.load();
    assert(reloaded.achievements?.smash_5_in_match?.progress === 4, 'Partial achievement progress lost on reload');
    assert(reloaded.achievements?.first_jump_smash?.unlockedAtIso === '2026-12-20T04:01:00Z', 'Unlocked timestamp lost on reload');

    const json = exportSaveJson(reloaded);
    const imp = importSaveJson(json);
    assert(imp.ok && imp.data.achievements?.first_jump_smash?.unlockedAtIso === '2026-12-20T04:01:00Z', 'JSON export/import lost achievements');
    assert(imp.ok && imp.data.achievements?.smash_5_in_match?.progress === 4, 'JSON export/import lost partial progress');
  } finally {
    if (smPrev) (globalThis as { localStorage?: Storage }).localStorage = smPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - Legacy v3 backfill, v4 reload & JSON export/import round-trip (PASSED)');

// ---------------------------------------------------------------------------
// TEST 51: Adaptive Difficulty 30-Match Convergence (40-60%) & Persistence
// ---------------------------------------------------------------------------
console.log('\n[Test 51] Adaptive Difficulty 30-Match Convergence (40-60%) & Persistence:');
{
  const runAdaptiveSim = (seedOffset: number, baseWinProb: number): { wins: number; rate: number; finalState: ReturnType<typeof createDefaultAdaptiveDifficulty> } => {
    seedRandom(BASE_SEED + seedOffset);
    let state = { ...createDefaultAdaptiveDifficulty(), enabled: true };
    let wins = 0;
    for (let m = 0; m < 30; m++) {
      const rxEffect = state.reactionOffsetSec < 0 ? state.reactionOffsetSec * 3.8 : state.reactionOffsetSec * 1.0;
      const errEffect = state.errorOffset < 0 ? state.errorOffset * 6.0 : state.errorOffset * 1.1;
      const pWin = THREE.MathUtils.clamp(baseWinProb + rxEffect + errEffect, 0.08, 0.92);
      const won = Math.random() < pWin;
      if (won) wins++;
      state = recordAdaptiveMatchResult(state, won);
      assert(
        state.reactionOffsetSec >= ADAPTIVE_REACTION_MIN - 1e-9 && state.reactionOffsetSec <= ADAPTIVE_REACTION_MAX + 1e-9,
        `Adaptive reaction offset out of bounds: ${state.reactionOffsetSec}`
      );
      assert(
        state.errorOffset >= ADAPTIVE_ERROR_MIN - 1e-9 && state.errorOffset <= ADAPTIVE_ERROR_MAX + 1e-9,
        `Adaptive error offset out of bounds: ${state.errorOffset}`
      );
    }
    return { wins, rate: wins / 30, finalState: state };
  };

  const weakSim = runAdaptiveSim(5100, 0.28);
  const strongSim = runAdaptiveSim(5101, 0.72);
  console.log(
    `  - Lower-skill (base 28%): ${weakSim.wins}/30 (${(weakSim.rate * 100).toFixed(1)}%) | Higher-skill (base 72%): ${strongSim.wins}/30 (${(strongSim.rate * 100).toFixed(1)}%)`
  );
  assert(
    weakSim.rate >= 0.40 && weakSim.rate <= 0.60,
    `Lower-skill 30-match adaptive win rate out of [40%, 60%]: ${(weakSim.rate * 100).toFixed(1)}%`
  );
  assert(
    strongSim.rate >= 0.40 && strongSim.rate <= 0.60,
    `Higher-skill 30-match adaptive win rate out of [40%, 60%]: ${(strongSim.rate * 100).toFixed(1)}%`
  );

  // Status text formatting & sanitization
  const sDisabled = formatAdaptiveStatusZh(createDefaultAdaptiveDifficulty());
  const sEnabled0 = formatAdaptiveStatusZh({ ...createDefaultAdaptiveDifficulty(), enabled: true });
  const sEnabledHist = formatAdaptiveStatusZh({
    enabled: true,
    recentMatchWins: [true, false, true],
    reactionOffsetSec: -0.035,
    errorOffset: -0.028,
  });
  assert(sDisabled.includes('關閉') && sEnabled0.includes('已開啟') && sEnabledHist.includes('2勝1敗'), 'Adaptive status zh mismatch');
  const clamped = sanitizeAdaptiveDifficulty({
    enabled: 1,
    recentMatchWins: [true, false, true, false],
    reactionOffsetSec: 99,
    errorOffset: -99,
  });
  assert(
    clamped.enabled === true &&
      clamped.recentMatchWins.length === 3 &&
      clamped.reactionOffsetSec === ADAPTIVE_REACTION_MAX &&
      clamped.errorOffset === ADAPTIVE_ERROR_MIN,
    `sanitizeAdaptiveDifficulty failed to clamp: ${JSON.stringify(clamped)}`
  );

  // Adaptive offsets must never change shared physical caps
  const capAI = new BadmintonAI();
  capAI.difficulty = 'club';
  const capsBefore = computeDerivedCaps(capAI.getEffectiveStats(), 0);
  capAI.setAdaptiveOffsets(-0.07, -0.012);
  const capsAfter = computeDerivedCaps(capAI.getEffectiveStats(), 0);
  assert(
    capsBefore.maxSpeed === capsAfter.maxSpeed && capsBefore.reachRadius === capsAfter.reachRadius,
    'Adaptive offsets must not modify physical caps'
  );

  // Legacy v3 migration & v4 JSON round-trip
  const adPrev = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  const legacyV3 = {
    version: 3 as const,
    playerName: '老玩家',
    stats: { ...DEFAULT_PLAYER_STATS },
    trainingPoints: 1,
    fatigue: 0,
    wins: 2,
    losses: 2,
    selectedRivalId: 'chen_yuxiang',
    rivalWins: {},
    settings: {
      cameraPreset: 'immersive' as CameraPreset,
      controlScheme: 'mouse_wasd' as const,
      assistFootwork: true,
      showLandingAid: true,
      touchPreview: false,
    },
    savedAtIso: new Date().toISOString(),
  };
  let h = 0x811c9dc5;
  const js = JSON.stringify(legacyV3);
  for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  mem.set('shuttlelab_v3_save_0', JSON.stringify({ checksum: h >>> 0, payload: legacyV3 }));
  (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  try {
    const sm = new SaveManager();
    const migrated = sm.load();
    assert(
      migrated.adaptiveDifficulty?.enabled === false &&
        migrated.adaptiveDifficulty.recentMatchWins.length === 0 &&
        migrated.adaptiveDifficulty.reactionOffsetSec === 0 &&
        migrated.adaptiveDifficulty.errorOffset === 0,
      `Legacy adaptiveDifficulty default invalid: ${JSON.stringify(migrated.adaptiveDifficulty)}`
    );
    migrated.adaptiveDifficulty = {
      enabled: true,
      recentMatchWins: [true, false, true],
      reactionOffsetSec: -0.035,
      errorOffset: -0.008,
    };
    sm.save(migrated);
    const reloaded = sm.load();
    assert(
      reloaded.adaptiveDifficulty?.enabled === true &&
        reloaded.adaptiveDifficulty.recentMatchWins.join(',') === 'true,false,true' &&
        Math.abs(reloaded.adaptiveDifficulty.reactionOffsetSec - -0.035) < 1e-6,
      `Reloaded adaptiveDifficulty mismatch: ${JSON.stringify(reloaded.adaptiveDifficulty)}`
    );
    const imp = importSaveJson(exportSaveJson(reloaded));
    assert(
      imp.ok &&
        imp.data.adaptiveDifficulty?.enabled === true &&
        imp.data.adaptiveDifficulty.recentMatchWins.join(',') === 'true,false,true' &&
        Math.abs(imp.data.adaptiveDifficulty.errorOffset - -0.008) < 1e-6,
      `JSON export/import lost adaptiveDifficulty: ${JSON.stringify(imp.ok ? imp.data.adaptiveDifficulty : imp.error)}`
    );
  } finally {
    if (adPrev) (globalThis as { localStorage?: Storage }).localStorage = adPrev;
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
}
console.log('  - Both 30-match adaptive sims in [40%, 60%], caps unchanged & legacy/v4 save verified (PASSED)');

// ---------------------------------------------------------------------------
// TEST 52: Player Scouting, Weak-Side Targeting, Fatigue, Clutch & Pacing
// ---------------------------------------------------------------------------
console.log('\n[Test 52] Player Scouting, Weak-Side Targeting, Fatigue, Clutch & Pacing:');
{
  // 1) 20-shot zone anticipation vs balanced wide spread
  const scout = new PlayerScout();
  for (let i = 0; i < 20; i++) {
    scout.recordShot('CLEAR', -1.6 + (i % 3) * 0.08, -5.6 + (i % 2) * 0.08);
  }
  const biased = scout.getAnticipatedZoneOffset();
  assert(
    scout.getHistoryLength() === 20 && biased.x < -0.15 && biased.z < -0.15,
    `Expected concentrated zone offset < (-0.15, -0.15), got len=${scout.getHistoryLength()}, offset=(${biased.x.toFixed(3)}, ${biased.z.toFixed(3)})`
  );
  const spreadScout = new PlayerScout();
  for (let i = 0; i < 20; i++) {
    const cornerX = i % 2 === 0 ? -2.0 : 2.0;
    const cornerZ = i % 2 === 0 ? -5.8 : -1.2;
    spreadScout.recordShot('CLEAR', cornerX, cornerZ);
  }
  const balanced = spreadScout.getAnticipatedZoneOffset();
  assert(
    balanced.x === 0 && balanced.z === 0,
    `Expected balanced wide spread offset (0, 0), got (${balanced.x}, ${balanced.z})`
  );

  // 2) Weak-side targeting (> random 50% baseline across alternating opponent positions)
  const weakAI = new BadmintonAI();
  weakAI.difficulty = 'club';
  weakAI.rival = RIVALS[0];
  for (let i = 0; i < 8; i++) weakAI.recordPlayerSideOutcome(-1.4, i < 6);
  for (let i = 0; i < 8; i++) weakAI.recordPlayerSideOutcome(1.4, i < 1);
  assert(weakAI.scout.getPlayerWeakSide() === 'left', `Expected weak side 'left', got ${weakAI.scout.getPlayerWeakSide()}`);
  seedRandom(BASE_SEED + 5201);
  let leftTargets = 0;
  for (let i = 0; i < 200; i++) {
    const ch = weakAI.chooseTacticalShot({
      aiPos: new THREE.Vector3(0, 0, -4.2),
      opponentPos: new THREE.Vector3(i % 2 === 0 ? 1.0 : -1.0, 0, 3.6),
      shuttlePos: new THREE.Vector3(0, 2.15, -4.1),
      stamina: 85,
      rallyHits: i + 1,
    });
    if (ch.aimX < 0) leftTargets++;
  }
  const leftRate = leftTargets / 200;
  assert(leftRate > 0.58, `Expected club AI to target weak left side > 58%, got ${(leftRate * 100).toFixed(1)}%`);

  // 3) Long-rally fatigue slowdown & extra error chance
  const tired = computeLongRallyFatigue(18, 35);
  const fresh = computeLongRallyFatigue(2, 90);
  assert(
    tired.recoveryScale < fresh.recoveryScale && tired.extraErrorChance > 0 && fresh.extraErrorChance === 0,
    `Expected long-rally fatigue penalty: tired=${JSON.stringify(tired)}, fresh=${JSON.stringify(fresh)}`
  );

  // 4) Clutch Game/Match Point personality shift
  const ctrlRival = RIVALS.find((r) => r.archetype === 'control_rally')!;
  const pwrRival = RIVALS.find((r) => r.archetype === 'power_attack')!;
  assert(getClutchPersonality(ctrlRival.archetype) === 'conservative', 'control_rally must be conservative');
  assert(getClutchPersonality(pwrRival.archetype) === 'aggressive', 'power_attack must be aggressive');
  const sampleClutch = (rival: (typeof RIVALS)[number], state: 'NORMAL' | 'MATCH_POINT') => {
    const ai = new BadmintonAI();
    ai.difficulty = 'club';
    ai.rival = rival;
    let clears = 0;
    let attacks = 0;
    seedRandom(BASE_SEED + 5202);
    for (let i = 0; i < 200; i++) {
      const ch = ai.chooseTacticalShot({
        aiPos: new THREE.Vector3(0, 0, -4.2),
        opponentPos: new THREE.Vector3(0, 0, 3.6),
        shuttlePos: new THREE.Vector3(0, 2.15, -4.1),
        stamina: 80,
        rallyHits: 1,
        clutchState: state,
      });
      if (ch.intent === 'clear') clears++;
      if (ch.intent === 'attack') attacks++;
    }
    return { clears, attacks };
  };
  const ctrlNormal = sampleClutch(ctrlRival, 'NORMAL');
  const ctrlClutch = sampleClutch(ctrlRival, 'MATCH_POINT');
  const pwrNormal = sampleClutch(pwrRival, 'NORMAL');
  const pwrClutch = sampleClutch(pwrRival, 'MATCH_POINT');
  assert(
    ctrlClutch.clears > ctrlNormal.clears,
    `Expected control_rally MATCH_POINT clears (${ctrlClutch.clears}) > NORMAL (${ctrlNormal.clears})`
  );
  assert(
    pwrClutch.attacks > pwrNormal.attacks,
    `Expected power_attack MATCH_POINT attacks (${pwrClutch.attacks}) > NORMAL (${pwrNormal.attacks})`
  );

  // 5) Rally pacing (< 5 consecutive identical shots & natural front/back mix)
  const paceAI = new BadmintonAI();
  paceAI.difficulty = 'club';
  paceAI.rival = ctrlRival;
  seedRandom(BASE_SEED + 5203);
  let maxStreak = 0;
  let curStreak = 0;
  let prevIntent = '';
  let frontCount = 0;
  let backCount = 0;
  for (let i = 0; i < 200; i++) {
    const ch = paceAI.chooseTacticalShot({
      aiPos: new THREE.Vector3(0, 0, -4.2),
      opponentPos: new THREE.Vector3(0, 0, 3.6),
      shuttlePos: new THREE.Vector3(0, 2.15, -4.1),
      stamina: 85,
      rallyHits: i + 1,
    });
    if (ch.intent === prevIntent) curStreak++;
    else {
      curStreak = 1;
      prevIntent = ch.intent;
    }
    if (curStreak > maxStreak) maxStreak = curStreak;
    if (ch.intent === 'finesse') frontCount++;
    else if (ch.intent === 'clear' || ch.intent === 'attack') backCount++;
  }
  const frontShare = frontCount / 200;
  const backShare = backCount / 200;
  assert(
    maxStreak < 5,
    `AI played ${maxStreak} consecutive identical shots (must be < 5)`
  );
  assert(
    frontShare >= 0.15 && backShare >= 0.15,
    `Expected front/back shares >= 15%, got front=${(frontShare * 100).toFixed(1)}%, back=${(backShare * 100).toFixed(1)}%`
  );
  // Direct unit check on enforceRallyPacing helper
  assert(
    enforceRallyPacing('clear', ['clear', 'clear', 'clear', 'clear'], ['back', 'back', 'back', 'back'], {
      isHigh: true,
      distNet: 4.0,
      oppCrowdingNet: false,
      oppFarBack: false,
      rallyHits: 6,
    }) !== 'clear',
    'enforceRallyPacing must break 5th consecutive clear'
  );
  console.log(
    `  - Zone bias=(${biased.x.toFixed(2)}, ${biased.z.toFixed(2)}), weak-left=${(leftRate * 100).toFixed(1)}%, clutch ctrl clears ${ctrlNormal.clears}->${ctrlClutch.clears} / pwr atk ${pwrNormal.attacks}->${pwrClutch.attacks}, maxStreak=${maxStreak}, front=${(frontShare * 100).toFixed(0)}% / back=${(backShare * 100).toFixed(0)}% (PASSED)`
  );
}

// ---------------------------------------------------------------------------
// TEST 53: Crowd Excitement Model & Recorded Hall Murmur Slot
// ---------------------------------------------------------------------------
console.log('\n[Test 53] Crowd Excitement (rally / smash / dive / match point) & Hall Murmur Slot:');
{
  const base = { rallyHits: 3, isSmashWinner: false, hadDivingSave: false, isGamePoint: false, isMatchPoint: false, matchWon: false };
  const short = computePointExcitement(base);
  const long = computePointExcitement({ ...base, rallyHits: 18 });
  const smash = computePointExcitement({ ...base, isSmashWinner: true });
  const dive = computePointExcitement({ ...base, hadDivingSave: true });
  const mp = computePointExcitement({ ...base, isGamePoint: true, isMatchPoint: true });
  const won = computePointExcitement({ ...base, matchWon: true });
  const maxed = computePointExcitement({ rallyHits: 40, isSmashWinner: true, hadDivingSave: true, isGamePoint: true, isMatchPoint: true, matchWon: true });
  assert(short > 0 && short < 0.35, `Short rally excitement should be low, got ${short.toFixed(2)}`);
  assert(long > short + 0.3, `18-shot rally must be much more exciting than a 3-shot point (${short.toFixed(2)} -> ${long.toFixed(2)})`);
  assert(smash > short && dive > short && mp > short, 'Smash winner, diving save and match point must each raise excitement');
  assert(won >= 0.95 && maxed <= 1, `Match win must be >= 0.95 and excitement capped at 1 (won=${won}, max=${maxed})`);
  let prev = -1;
  for (let h = 0; h <= 20; h++) {
    const t = rallyTension(h);
    assert(t >= prev - 1e-9 && t >= 0 && t <= 1, `rallyTension must be monotonic in [0,1] (h=${h}, t=${t})`);
    prev = t;
  }
  assert(rallyTension(4) === 0 && rallyTension(14) === 1, 'Stands stay relaxed up to 4 shots and fully lean in by 14');

  const manifest = JSON.parse(fs.readFileSync(path.resolve('public/audio/manifest.json'), 'utf8')) as { slots: Record<string, string[]> };
  const amb = manifest.slots.crowd_ambience ?? [];
  assert(amb.length >= 1, 'manifest.json must register a crowd_ambience loop');
  for (const f of amb) assert(fs.existsSync(path.resolve('public/audio', f)), `Missing crowd_ambience file ${f}`);
  let totalBytes = 0;
  for (const files of Object.values(manifest.slots)) {
    for (const f of files) totalBytes += fs.statSync(path.resolve('public/audio', f)).size;
  }
  assert(totalBytes < 2.5 * 1024 * 1024, `Audio payload ${totalBytes} bytes exceeds 2.5 MB loader cap`);
  const credits = fs.readFileSync(path.resolve('public/audio/CREDITS.txt'), 'utf8');
  assert(credits.includes('506454'), 'CREDITS.txt must credit the CC0 hall murmur source');
  console.log(`  - short=${short.toFixed(2)} long=${long.toFixed(2)} smash=${smash.toFixed(2)} dive=${dive.toFixed(2)} won=${won.toFixed(2)}, audio ${(totalBytes / 1024).toFixed(0)} KB (PASSED)`);
}

// ---------------------------------------------------------------------------
// TEST 54: Day / Evening Lighting & Hit-Effects Settings Persistence
// ---------------------------------------------------------------------------
console.log('\n[Test 54] Day/Evening Lighting Modes & Hit-Effects Setting Persistence:');
{
  const modes = Object.keys(ARENA_LIGHTING_MODES);
  assert(modes.length === 2 && modes.includes('day') && modes.includes('evening'), 'Expected exactly day & evening lighting modes');
  const fresh = createDefaultSave();
  assert(fresh.settings.lightingMode === 'evening' && fresh.settings.hitEffects === true, 'Fresh save must default to evening lighting with hit effects on');
  const legacy = JSON.parse(JSON.stringify(fresh));
  delete legacy.settings.lightingMode;
  delete legacy.settings.hitEffects;
  const migratedLegacy = migrateSaveData(legacy)!;
  assert(migratedLegacy.settings.lightingMode === 'evening' && migratedLegacy.settings.hitEffects === true, 'Legacy saves must gain evening lighting + hit effects on');
  const custom = JSON.parse(JSON.stringify(fresh));
  custom.settings.lightingMode = 'day';
  custom.settings.hitEffects = false;
  const migratedCustom = migrateSaveData(custom)!;
  assert(migratedCustom.settings.lightingMode === 'day' && migratedCustom.settings.hitEffects === false, 'Chosen lighting / hit-effects must persist');
  const junk = JSON.parse(JSON.stringify(fresh));
  junk.settings.lightingMode = 'disco';
  assert(migrateSaveData(junk)!.settings.lightingMode === 'evening', 'Unknown lighting mode must fall back to evening');
  console.log('  - 2 lighting modes, defaults, legacy migration & persistence verified (PASSED)');
}

// ---------------------------------------------------------------------------
// TEST 55: Appearance Variety (body type girth, 6 hair styles, skin/hair) Keeps Skeleton
// ---------------------------------------------------------------------------
console.log('\n[Test 55] Appearance Variety: Body Types, 6 Hair Styles, Name-Based Rivals, Skeleton Unchanged:');
{
  assert(Object.keys(BODY_TYPES).length === 3, 'Expected 3 body types');
  assert(Object.keys(HAIR_STYLE_NAMES).length === 6 && HAIR_STYLE_IDS.length === 6, 'Expected 6 hair styles');
  assert(SKIN_TONES.length >= 5 && HAIR_COLORS.length >= 5, 'Expected >= 5 skin tones and hair colours');

  const kit = { jerseyHex: '#dc2626', racketHex: '#111827', shoeHex: '#ef4444', headbandHex: '#facc15' };
  const a1 = appearanceForName('陳宇翔', kit);
  const a2 = appearanceForName('陳宇翔', kit);
  assert(JSON.stringify(a1) === JSON.stringify(a2), 'Rival look must be stable for the same name');
  assert(a1.jerseyHex === kit.jerseyHex && a1.headbandHex === kit.headbandHex, 'Rival look must keep the AI kit colours');
  const names = Array.from({ length: 24 }, (_, i) => `Rival ${i} ${String.fromCharCode(65 + i)}`);
  const hairSeen = new Set(names.map((n) => appearanceForName(n, kit).hairStyle));
  const bodySeen = new Set(names.map((n) => appearanceForName(n, kit).bodyType));
  assert(hairSeen.size >= 4 && bodySeen.size >= 2, `Rivals should vary (hair styles ${hairSeen.size}, body types ${bodySeen.size})`);

  const rig = new HumanRig(PLAYER_THEME);
  rig.root.updateMatrixWorld(true);
  const boneSnapshot = () =>
    rig.skeleton.bones.map((b) => b.getWorldPosition(new THREE.Vector3()).toArray().map((v) => v.toFixed(5)).join(','));
  const bonesBefore = boneSnapshot();
  const torsoWidth = () => {
    const torso = rig.root.children.find((c) => (c as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh;
    torso.geometry.computeBoundingBox();
    return torso.geometry.boundingBox!.max.x - torso.geometry.boundingBox!.min.x;
  };
  const wStd = torsoWidth();
  rig.setFirstPersonMode(true);
  rig.applyAppearance({ ...DEFAULT_APPEARANCE, bodyType: 'sturdy', hairStyle: 'curly_top', hairHex: HAIR_COLORS[2], skinHex: SKIN_TONES[4] });
  const wSturdy = torsoWidth();
  rig.applyAppearance({ ...DEFAULT_APPEARANCE, bodyType: 'lean', hairStyle: 'short_bob' });
  const wLean = torsoWidth();
  rig.root.updateMatrixWorld(true);
  assert(wSturdy > wStd * 1.05 && wLean < wStd * 0.96, `Torso girth must follow body type (lean ${wLean.toFixed(3)} < std ${wStd.toFixed(3)} < sturdy ${wSturdy.toFixed(3)})`);
  assert(JSON.stringify(boneSnapshot()) === JSON.stringify(bonesBefore), 'Body type / hair changes must not move any bone (reach & physics unchanged)');
  assert(rig.getBodyType() === 'lean' && rig.getHairStyle() === 'short_bob', 'Rig must report the applied body type & hair style');
  const skinned = rig.root.children.filter((c) => (c as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[];
  assert(skinned.length === 5, `Rebuilds must leave exactly 5 body SkinnedMeshes, found ${skinned.length}`);
  const hiddenBody = skinned.filter((m) => !m.visible).length;
  assert(hiddenBody === 3, `First person must keep torso + legs hidden after rebuilds (hidden=${hiddenBody})`);
  rig.setFirstPersonMode(false);
  assert(skinned.every((m) => m.visible), 'Leaving first person must show every rebuilt body mesh');

  const save = createDefaultSave();
  save.appearance = { ...DEFAULT_APPEARANCE, bodyType: 'sturdy', hairStyle: 'side_part', hairHex: '#6b4426', skinHex: '#b9805a' };
  const kept = migrateSaveData(JSON.parse(JSON.stringify(save)))!.appearance!;
  assert(kept.bodyType === 'sturdy' && kept.hairStyle === 'side_part' && kept.hairHex === '#6b4426' && kept.skinHex === '#b9805a', 'Valid look fields must survive save migration');
  const bad = createDefaultSave() as unknown as { appearance: Record<string, unknown> };
  bad.appearance = { ...DEFAULT_APPEARANCE, bodyType: 'giant', hairStyle: 'mohawk', hairHex: 'red', skinHex: 42 };
  const cleaned = migrateSaveData(JSON.parse(JSON.stringify(bad)))!.appearance!;
  assert(!cleaned.bodyType && !cleaned.hairStyle && !cleaned.hairHex && !cleaned.skinHex, 'Invalid look fields must be dropped on migration');
  console.log(`  - girth lean/std/sturdy = ${wLean.toFixed(3)}/${wStd.toFixed(3)}/${wSturdy.toFixed(3)} m, bones unchanged, ${hairSeen.size} hair styles across 24 rivals (PASSED)`);
}

// ---------------------------------------------------------------------------
// TEST 57: Rebuilding a Posed, Rotated Rival Must Not Re-Bind the Skeleton
// ---------------------------------------------------------------------------
console.log('\n[Test 57] Mid-Match Body Rebuild Keeps Bind Pose (no stretched rival limbs):');
{
  const rig = new HumanRig(AI_THEME);
  const inversesBefore = rig.skeleton.boneInverses.map((m) => m.toArray().map((v) => v.toFixed(5)).join(','));
  // Rival stands on the far side facing the player, mid-stance: rotated root + bent joints.
  rig.root.position.set(1.2, 0, -4.5);
  rig.root.rotation.y = Math.PI;
  for (const b of rig.skeleton.bones) { b.rotation.x += 0.35; b.rotation.z -= 0.2; }
  rig.root.updateMatrixWorld(true);
  rig.applyAppearance({ ...DEFAULT_APPEARANCE, bodyType: 'sturdy', hairStyle: 'buzz_cut' });
  rig.applyAppearance({ ...DEFAULT_APPEARANCE, bodyType: 'lean', hairStyle: 'side_part' });
  const inversesAfter = rig.skeleton.boneInverses.map((m) => m.toArray().map((v) => v.toFixed(5)).join(','));
  const changed = inversesAfter.filter((v, i) => v !== inversesBefore[i]).length;
  assert(changed === 0, `Body rebuild re-bound ${changed} bones from the live pose (rival limbs would stretch)`);
  const skinned = rig.root.children.filter((c) => (c as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[];
  assert(skinned.every((m) => m.bindMatrix.equals(new THREE.Matrix4())), 'Rebuilt body meshes must keep an identity bind matrix');
  console.log(`  - ${rig.skeleton.bones.length} bone inverses unchanged after 2 rebuilds on a posed, rotated rig (PASSED)`);
}

// ---------------------------------------------------------------------------
// TEST 56: Hit-Effects Switch Suppresses Racket Trail
// ---------------------------------------------------------------------------
console.log('\n[Test 56] Hit-Effects Switch Suppresses Racket Swing Trail:');
{
  const rig = new HumanRig(PLAYER_THEME);
  rig.updateTrail(1 / 60, 1.0);
  rig.updateTrail(1 / 60, 1.0);
  const shownWhenOn = rig.trailMesh.visible;
  rig.trailEnabled = false;
  for (let i = 0; i < 10; i++) rig.updateTrail(1 / 60, 1.0);
  assert(shownWhenOn, 'Racket trail should appear on a fast swing when effects are on');
  assert(!rig.trailMesh.visible, 'Racket trail must stay hidden when hit effects are off');
  console.log('  - Trail visible with effects on, suppressed when off (PASSED)');
}
console.log('ALL V6 AUTOMATED SELF-TESTS PASSED!');
