import * as THREE from 'three';
import { ShotType } from '../constants/court';
import { ShuttlePhysics } from '../physics/ShuttlePhysics';
import { AthleteStats, AIPlaystyleId, RIVALS, RivalProfile, computeDerivedCaps, computeStaminaSpeedFactor } from './AthleteProfile';
import { ShotIntent } from './InputController';
import { InterceptPlan, InterceptPlanner } from './InterceptPlanner';
import { PlayerScout } from './PlayerScout';
import { ResolvedShot, ShotSystem } from './ShotSystem';

export type AIDifficulty = 'amateur' | 'club' | 'pro';
export type ClutchPersonality = 'conservative' | 'aggressive' | 'balanced';
export type ClutchPressureState = 'NORMAL' | 'GAME_POINT' | 'MATCH_POINT';

export function getClutchPersonality(archetype: AIPlaystyleId): ClutchPersonality {
  if (archetype === 'power_attack' || archetype === 'speed_blitz') return 'aggressive';
  if (archetype === 'control_rally' || archetype === 'counter_defense' || archetype === 'net_craft') {
    return 'conservative';
  }
  return 'balanced';
}

export function computeLongRallyFatigue(
  rallyHits: number,
  stamina: number
): { recoveryScale: number; extraErrorChance: number } {
  let recoveryScale =
    rallyHits >= 8 ? THREE.MathUtils.clamp(1 - (rallyHits - 8) * 0.024, 0.68, 1.0) : 1.0;
  if (rallyHits >= 6 && stamina < 45) recoveryScale *= 0.92;
  const extraErrorChance =
    rallyHits >= 10 ? Math.min(0.055, (rallyHits - 9) * 0.0045) : 0;
  return { recoveryScale, extraErrorChance };
}

/**
 * Enforces natural rally pacing so the AI never plays 5+ identical shots in a row
 * and weaves front/back depth variations organically.
 */
export function enforceRallyPacing(
  proposed: ShotIntent,
  recentIntents: ShotIntent[],
  recentDepths: Array<'front' | 'back'>,
  ctx: {
    isHigh: boolean;
    distNet: number;
    oppCrowdingNet: boolean;
    oppFarBack: boolean;
    defendingSmash?: boolean;
    rallyHits?: number;
  }
): ShotIntent {
  let intent = proposed;

  // Hard cap: strictly < 5 consecutive identical shots
  const tail4 = recentIntents.slice(-4);
  if (tail4.length === 4 && tail4.every((t) => t === intent)) {
    if (intent === 'clear') {
      if (ctx.isHigh && ctx.distNet < 5.4) intent = 'attack';
      else if (!ctx.oppCrowdingNet) intent = 'finesse';
      else intent = 'drive';
    } else if (intent === 'attack') {
      intent = ctx.oppFarBack || !ctx.oppCrowdingNet ? 'finesse' : 'drive';
    } else if (intent === 'finesse') {
      intent = ctx.oppCrowdingNet || recentIntents.length % 2 === 0 ? 'clear' : 'drive';
    } else {
      if (ctx.isHigh && ctx.distNet < 5.0) intent = 'attack';
      else if (ctx.oppFarBack) intent = 'finesse';
      else intent = 'clear';
    }
    return intent;
  }

  // Natural front/back rhythm (respecting archetype identity & anti-smash defense!)
  if (!ctx.defendingSmash && (ctx.rallyHits ?? 0) >= 4) {
    const d3 = recentDepths.slice(-3);
    if (d3.length === 3 && d3.every((d) => d === 'back') && intent === 'clear' && !ctx.oppCrowdingNet) {
      return 'finesse';
    }
    if (d3.length === 3 && d3.every((d) => d === 'front') && intent === 'finesse') {
      return ctx.oppCrowdingNet ? 'clear' : 'drive';
    }
  }

  return intent;
}

export const DIFFICULTY_LABELS_ZH: Record<AIDifficulty, string> = {
  amateur: '業餘新手',
  club: '球館進階',
  pro: '職業聯賽',
};

interface DifficultyModifiers {
  reactionDelay: number;
  errorChance: number;
  cornerPrecision: number;
  statScale: number;
}

const DIFFICULTY_MODS: Record<AIDifficulty, DifficultyModifiers> = {
  amateur: {
    reactionDelay: 0.44,
    errorChance: 0.22,
    cornerPrecision: 0.58,
    statScale: 0.72,
  },
  club: {
    reactionDelay: 0.12,
    errorChance: 0.017,
    cornerPrecision: 0.88,
    statScale: 0.96,
  },
  pro: {
    reactionDelay: 0.05,
    errorChance: 0.018,
    cornerPrecision: 0.95,
    statScale: 1.0,
  },
};

export class BadmintonAI {
  public difficulty: AIDifficulty = 'club';
  public rival: RivalProfile = RIVALS[0];
  public adaptiveReactionOffset = 0;
  public adaptiveErrorOffset = 0;

  public setAdaptiveOffsets(reactionOffsetSec: number, errorOffset: number): void {
    this.adaptiveReactionOffset = Number.isFinite(reactionOffsetSec) ? reactionOffsetSec : 0;
    this.adaptiveErrorOffset = Number.isFinite(errorOffset) ? errorOffset : 0;
  }

  private targetPos = new THREE.Vector3(0, 0, -3.5);
  private reactionTimer = 0;
  private hasReactedToCurrentShot = false;
  private splitStepQueued = false;
  public currentIntercept: InterceptPlan | null = null;
  public windupTriggeredForShot = false;

  // Rolling 4-shot player pattern history to prevent single-tactic spam exploits
  private playerHistory: Array<{ shotType: ShotType; targetX: number; targetZ: number }> = [];
  // Rolling 20-shot player scouting memory (persists across rallies within a match)
  public readonly scout = new PlayerScout();
  private recentAiIntents: ShotIntent[] = [];
  private recentAiDepths: Array<'front' | 'back'> = [];
  private anticipatedBaseOffset = new THREE.Vector3(0, 0, 0);

  public resetToBase(): void {
    this.targetPos.set(0, 0, -3.5);
    this.reactionTimer = 0;
    this.hasReactedToCurrentShot = false;
    this.splitStepQueued = false;
    this.currentIntercept = null;
    this.windupTriggeredForShot = false;
    this.playerHistory.length = 0;
    this.recentAiIntents.length = 0;
    this.recentAiDepths.length = 0;
    this.anticipatedBaseOffset.set(0, 0, 0);
  }

  public resetMatchMemory(): void {
    this.scout.reset();
    this.resetToBase();
  }

  public recordPlayerPattern(shotType: ShotType, targetX: number, targetZ: number): void {
    this.playerHistory.push({ shotType, targetX, targetZ });
    if (this.playerHistory.length > 4) this.playerHistory.shift();
    this.scout.recordShot(shotType, targetX, targetZ);
  }

  public recordPlayerSideOutcome(playerHitX: number, playerErrored: boolean): void {
    this.scout.recordSideOutcome(playerHitX, playerErrored);
  }

  public notifyPlayerHit(): void {
    this.hasReactedToCurrentShot = false;
    let reactionDelay = Math.max(0.03, DIFFICULTY_MODS[this.difficulty].reactionDelay + this.adaptiveReactionOffset);

    // Anti-exploit check: if player repeated same shot type or corner >= 2 times recently,
    // anticipate earlier and lean base toward that zone (same physical speed cap!)
    this.anticipatedBaseOffset.set(0, 0, 0);
    if (this.playerHistory.length >= 2) {
      const last = this.playerHistory[this.playerHistory.length - 1];
      const prev = this.playerHistory[this.playerHistory.length - 2];
      const sameZone = Math.hypot(last.targetX - prev.targetX, last.targetZ - prev.targetZ) < 1.35;
      const sameType = last.shotType === prev.shotType;
      const isSmashShot = (st: ShotType) =>
        st === 'SMASH' || st === 'STICK_SMASH' || st === 'NET_KILL' || st === 'JUMP_SMASH';
      const repeatedSmash = isSmashShot(last.shotType) && isSmashShot(prev.shotType);
      if (repeatedSmash) {
        reactionDelay *= this.difficulty === 'pro' ? 0.15 : 0.45;
      } else if (sameZone || sameType) {
        reactionDelay *= 0.65;
      }
      // Only bias base offset when player actually targets the same court zone;
      // otherwise leaning toward an alternating previous corner creates free open-court winners!
      if (sameZone) {
        this.anticipatedBaseOffset.set(
          THREE.MathUtils.clamp(last.targetX * 0.28, -0.7, 0.7),
          0,
          THREE.MathUtils.clamp((last.targetZ + 3.5) * 0.22, -0.8, 0.8)
        );
      }
    }

    // Club/Pro AI also reads the player's rolling 20-shot zone distribution for safe pre-positioning
    if (this.difficulty !== 'amateur' && this.scout.getHistoryLength() >= 8) {
      const scoutBias = this.scout.getAnticipatedZoneOffset();
      if (Math.abs(scoutBias.x) > 0.02 || Math.abs(scoutBias.z) > 0.02) {
        this.anticipatedBaseOffset.set(
          THREE.MathUtils.clamp(this.anticipatedBaseOffset.x * 0.5 + scoutBias.x * 0.7, -0.65, 0.65),
          0,
          THREE.MathUtils.clamp(this.anticipatedBaseOffset.z * 0.5 + scoutBias.z * 0.7, -0.55, 0.55)
        );
      }
    }

    this.reactionTimer = reactionDelay;
    this.splitStepQueued = true;
    this.currentIntercept = null;
    this.windupTriggeredForShot = false;
  }

  public consumeSplitStep(): boolean {
    if (!this.splitStepQueued) return false;
    this.splitStepQueued = false;
    return true;
  }

  public hasReacted(): boolean {
    return this.hasReactedToCurrentShot;
  }

  public getStaminaDrainFactor(): number {
    return this.rival.staminaDrainFactor;
  }

  public getEffectiveStats(): AthleteStats {
    const mod = DIFFICULTY_MODS[this.difficulty].statScale;
    const base = this.rival.stats;
    return {
      power: Math.round(50 + (base.power - 50) * mod),
      control: Math.round(50 + (base.control - 50) * mod),
      footwork: Math.round(50 + (base.footwork - 50) * mod),
      backhand: Math.round(50 + (base.backhand - 50) * mod),
      stamina: Math.round(50 + (base.stamina - 50) * mod),
    };
  }

  public updateMovement(
    dt: number,
    aiPos: THREE.Vector3,
    aiVel: THREE.Vector3,
    shuttle: ShuttlePhysics,
    side: 'ai' | 'player' = 'ai',
    stamina = 100,
    lockedHitPoint?: THREE.Vector3,
    rallyHits = 0
  ): void {
    const caps = computeDerivedCaps(this.getEffectiveStats(), 0);
    const staminaFactor = computeStaminaSpeedFactor(stamina);
    const rallyFatigue = computeLongRallyFatigue(rallyHits, stamina);
    const effectiveMaxSpeed = caps.maxSpeed * staminaFactor;
    const sideSign = side === 'ai' ? -1 : 1;
    const shuttleHeadingToMe = side === 'ai' ? shuttle.vel.z < -0.5 : shuttle.vel.z > 0.5;
    const playerSpammingSmash =
      this.playerHistory.length >= 2 &&
      this.playerHistory
        .slice(-2)
        .every(
          (h) =>
            h.shotType === 'SMASH' ||
            h.shotType === 'STICK_SMASH' ||
            h.shotType === 'NET_KILL' ||
            h.shotType === 'JUMP_SMASH'
        );

    if (shuttle.active && shuttleHeadingToMe) {
      if (this.reactionTimer > 0) {
        this.reactionTimer -= dt;
      } else if (!this.hasReactedToCurrentShot) {
        this.hasReactedToCurrentShot = true;
        const pred = shuttle.predictTrajectory();
        this.currentIntercept = InterceptPlanner.planIntercept(side, aiPos, effectiveMaxSpeed, pred);
      }
      if (lockedHitPoint) {
        // During live swingToContact, stand so the shuttle sits in front of the racket shoulder (mirrored for AI facing +Z)
        const overhead = lockedHitPoint.y >= 1.7;
        const bh = !overhead && (side === 'ai' ? (this.currentIntercept?.isBackhand ?? false) : (this.currentIntercept?.isBackhand ?? false));
        const offsetX = side === 'ai' ? (bh ? -0.42 : 0.30) : (bh ? 0.42 : -0.30);
        const offsetZ = side === 'ai' ? -(overhead ? 0.22 : 0.60) : (overhead ? 0.22 : 0.60);
        this.targetPos.set(lockedHitPoint.x + offsetX, 0, lockedHitPoint.z + offsetZ);
      } else if (this.currentIntercept) {
        this.targetPos.set(this.currentIntercept.point.x, 0, this.currentIntercept.point.z);
      }
    } else {
      this.hasReactedToCurrentShot = false;
      this.currentIntercept = null;
      const baseDepth =
        side === 'ai'
          ? this.rival.baseDepth + (playerSpammingSmash ? 0.30 : 0)
          : 3.45;
      this.targetPos.set(
        this.anticipatedBaseOffset.x,
        0,
        sideSign * baseDepth + (side === 'ai' ? this.anticipatedBaseOffset.z : 0)
      );
    }

    const toTargetX = this.targetPos.x - aiPos.x;
    const toTargetZ = this.targetPos.z - aiPos.z;
    const dist = Math.hypot(toTargetX, toTargetZ);

    let desiredVx = 0;
    let desiredVz = 0;
    if (dist > 0.08) {
      const returningToBase = !(shuttle.active && shuttleHeadingToMe);
      const k = returningToBase
        ? this.rival.recoveryUrgency * rallyFatigue.recoveryScale
        : 5.2;
      const moveMaxSpeed = returningToBase
        ? effectiveMaxSpeed * rallyFatigue.recoveryScale
        : effectiveMaxSpeed;
      const speedCap = Math.min(moveMaxSpeed, dist * k);
      desiredVx = (toTargetX / dist) * speedCap;
      desiredVz = (toTargetZ / dist) * speedCap;
    }

    const accelAlpha = 1 - Math.exp(-caps.accel * dt);
    aiVel.x = THREE.MathUtils.lerp(aiVel.x, desiredVx, accelAlpha);
    aiVel.z = THREE.MathUtils.lerp(aiVel.z, desiredVz, accelAlpha);

    aiPos.x += aiVel.x * dt;
    aiPos.z += aiVel.z * dt;
  }

  public chooseTacticalShot(params: {
    aiPos: THREE.Vector3;
    opponentPos: THREE.Vector3;
    shuttlePos: THREE.Vector3;
    stamina: number;
    rallyHits?: number;
    clutchState?: ClutchPressureState;
  }): { intent: ShotIntent; jumpSmash: boolean; aimX: number; aimZ: number } {
    const {
      aiPos,
      opponentPos,
      shuttlePos,
      stamina,
      rallyHits = 0,
      clutchState = 'NORMAL',
    } = params;
    const mod = DIFFICULTY_MODS[this.difficulty];
    const clutchMode = clutchState === 'NORMAL' ? null : getClutchPersonality(this.rival.archetype);
    const distNet = Math.abs(aiPos.z);
    const isHigh = shuttlePos.y >= 1.80;
    const oppFarBack = Math.abs(opponentPos.z) > 4.4;
    const oppCrowdingNet = Math.abs(opponentPos.z) < 2.3;

    let intent: ShotIntent = 'clear';
    let jumpSmash = false;

    const playerSpammingClear =
      this.playerHistory.length >= 2 &&
      this.playerHistory.slice(-2).every((h) => h.shotType === 'CLEAR' || h.shotType === 'FLICK_CLEAR' || h.shotType === 'LIFT');
    const playerSpammingSmash =
      this.playerHistory.length >= 2 &&
      this.playerHistory
        .slice(-2)
        .every(
          (h) =>
            h.shotType === 'SMASH' ||
            h.shotType === 'STICK_SMASH' ||
            h.shotType === 'NET_KILL' ||
            h.shotType === 'JUMP_SMASH'
        );

    if (isHigh) {
      const r = Math.random();
      if (this.difficulty === 'amateur') {
        // Beginner-friendly: no ruthless punishment on short clears
        if (distNet < 3.4 && r < 0.25) {
          intent = 'attack';
        } else if (oppFarBack && r < 0.32) {
          intent = 'finesse';
        } else {
          intent = r < 0.22 ? 'finesse' : 'clear';
        }
      } else if (distNet < 5.35) {
        const arch = this.rival.archetype;
        if (arch === 'control_rally' || arch === 'counter_defense') {
          const punish = this.rival.smashBias + (arch === 'control_rally' ? 0.30 : 0.16);
          if (r < punish) {
            intent = 'attack';
            jumpSmash = shuttlePos.y >= 2.15 && stamina > 40 && Math.random() < 0.32;
          } else if (r < punish + this.rival.dropBias * 0.7) {
            intent = 'finesse';
          } else {
            intent = 'clear';
          }
        } else if (arch === 'net_craft') {
          if (r < this.rival.dropBias) {
            intent = 'finesse';
          } else if (r < this.rival.dropBias + this.rival.smashBias) {
            intent = 'attack';
            jumpSmash = shuttlePos.y >= 2.10 && stamina > 35 && Math.random() < 0.42;
          } else {
            intent = 'clear';
          }
        } else {
          // power_attack, speed_blitz, all_round punish short clears aggressively
          const shortPunish = Math.min(0.95, this.rival.smashBias + 0.50);
          if (r < shortPunish) {
            intent = 'attack';
            jumpSmash =
              shuttlePos.y >= 2.08 &&
              stamina > 30 &&
              Math.random() < (arch === 'power_attack' ? 0.72 : arch === 'speed_blitz' ? 0.42 : 0.56);
          } else {
            intent = arch === 'speed_blitz' && Math.random() < 0.45 ? 'drive' : 'finesse';
          }
        }
      } else if (playerSpammingClear && distNet < 6.05) {
        // Opponent is spamming deep clears: mix in sharp cross drops & stick smashes to draw them forward
        const attackChance = Math.min(0.75, this.rival.smashBias + 0.25);
        if (r < attackChance * 0.55) {
          intent = 'attack';
          jumpSmash =
            shuttlePos.y >= 2.08 &&
            stamina > 35 &&
            Math.random() < 0.48;
        } else {
          intent = 'finesse';
        }
      } else if (oppFarBack && r < this.rival.smashBias + this.rival.dropBias) {
        intent = 'finesse';
      } else {
        intent = 'clear';
      }
    } else if (!isHigh && playerSpammingSmash && this.difficulty !== 'amateur') {
      // High-percentage anti-smash defense: tight cross net block -> deep backhand-corner lift -> flat counter
      const r = Math.random();
      if (r < (this.rival.archetype === 'counter_defense' ? 0.55 : 0.45)) {
        intent = 'finesse';
      } else if (r < 0.80) {
        intent = 'clear';
      } else {
        intent = 'drive';
      }
    } else if (distNet < 2.5) {
      intent = oppCrowdingNet || Math.random() > this.rival.netBias ? 'clear' : 'finesse';
    } else {
      intent = Math.random() < this.rival.driveBias ? 'drive' : 'clear';
    }

    const openSideX = opponentPos.x >= 0 ? -1 : 1;
    let targetSignX = openSideX;
    let aimX = targetSignX * (0.68 + Math.random() * 0.28) * mod.cornerPrecision;
    if (this.difficulty !== 'amateur') {
      const weakSide = this.scout.getPlayerWeakSide();
      if (weakSide && Math.random() < 0.68) {
        targetSignX = weakSide === 'left' ? -1 : 1;
        aimX = targetSignX * (0.58 + Math.random() * 0.34) * mod.cornerPrecision;
      }
    }
    if (!isHigh && playerSpammingSmash && this.difficulty !== 'amateur') {
      if (intent === 'finesse') aimX = targetSignX * 0.84 * mod.cornerPrecision;
      else if (intent === 'clear') aimX = (this.scout.getPlayerWeakSide() === 'right' ? 0.86 : -0.86) * mod.cornerPrecision;
      else aimX = targetSignX * 0.84 * mod.cornerPrecision;
    }
    // Clutch Game Point / Match Point personality shift
    if (clutchMode === 'conservative') {
      if (intent === 'attack' && Math.random() < 0.42) {
        intent = 'clear';
        jumpSmash = false;
      } else if (jumpSmash && Math.random() < 0.5) {
        jumpSmash = false;
      }
      aimX *= 0.90;
    } else if (clutchMode === 'aggressive') {
      if (isHigh && intent !== 'attack' && Math.random() < 0.42) {
        intent = 'attack';
        jumpSmash = shuttlePos.y >= 2.02 && stamina > 25 && Math.random() < 0.58;
      } else if (isHigh && intent === 'attack' && shuttlePos.y >= 2.02 && stamina > 25 && Math.random() < 0.25) {
        jumpSmash = true;
      }
      aimX = THREE.MathUtils.clamp(aimX * 1.04, -0.96, 0.96);
    } else if (clutchMode === 'balanced' && clutchState === 'MATCH_POINT' && isHigh && intent === 'clear' && Math.random() < 0.22) {
      intent = 'attack';
    }

    // Enforce rally pacing variety (< 5 consecutive identical shots) & front/back rhythm
    const pacedIntent = enforceRallyPacing(intent, this.recentAiIntents, this.recentAiDepths, {
      isHigh,
      distNet,
      oppCrowdingNet,
      oppFarBack,
      defendingSmash: !isHigh && playerSpammingSmash,
      rallyHits,
    });
    if (pacedIntent !== intent) {
      intent = pacedIntent;
      if (intent !== 'attack') jumpSmash = false;
    }
    this.recentAiIntents.push(intent);
    if (this.recentAiIntents.length > 8) this.recentAiIntents.shift();
    if (intent === 'finesse') {
      this.recentAiDepths.push('front');
    } else if (intent === 'clear' || intent === 'attack') {
      this.recentAiDepths.push('back');
    }
    if (this.recentAiDepths.length > 8) this.recentAiDepths.shift();

    // Negative aimZ = deeper toward opponent baseline; positive = tight near net
    const aimZ =
      !isHigh && playerSpammingSmash && this.difficulty !== 'amateur'
        ? intent === 'clear'
          ? -0.85
          : intent === 'finesse'
            ? 0.78
            : 0
        : intent === 'clear'
          ? -0.35 + (Math.random() - 0.5) * 0.65
          : intent === 'finesse' && playerSpammingClear
            ? 0.55
            : (Math.random() - 0.5) * 0.65;
    return { intent, jumpSmash, aimX, aimZ };
  }

  public tryStrike(params: {
    aiPos: THREE.Vector3;
    opponentPos: THREE.Vector3;
    shuttle: ShuttlePhysics;
    stamina: number;
    actor?: 'ai' | 'player';
    rallyHits?: number;
    clutchState?: ClutchPressureState;
  }): ResolvedShot | null {
    const { aiPos, opponentPos, shuttle, stamina, actor = 'ai', rallyHits = 0, clutchState = 'NORMAL' } = params;
    const stats = this.getEffectiveStats();
    const caps = computeDerivedCaps(stats, 0);

    const headingToMe = actor === 'ai' ? shuttle.vel.z < -0.2 : shuttle.vel.z > 0.2;
    const inMyZone = actor === 'ai' ? shuttle.pos.z < -0.35 : shuttle.pos.z > 0.35;
    if (!shuttle.active || !headingToMe || !inMyZone) return null;

    const dx = shuttle.pos.x - aiPos.x;
    const dz = shuttle.pos.z - aiPos.z;
    const planarDist = Math.hypot(dx, dz);

    if (planarDist > caps.reachRadius || shuttle.pos.y > 2.85 || shuttle.pos.y < 0.25) {
      return null;
    }

    if (shuttle.vel.y > 1.5 && shuttle.pos.y < 2.2 && planarDist > 0.65) {
      return null;
    }

    const choice = this.chooseTacticalShot({
      aiPos,
      opponentPos,
      shuttlePos: shuttle.pos,
      stamina,
      rallyHits,
      clutchState,
    });

    return this.executePreparedStrike({ aiPos, opponentPos, shuttle, stamina, choice, actor, rallyHits, clutchState });
  }

  public executePreparedStrike(params: {
    aiPos: THREE.Vector3;
    opponentPos: THREE.Vector3;
    shuttle: ShuttlePhysics;
    stamina: number;
    choice: { intent: ShotIntent; jumpSmash: boolean; aimX: number; aimZ: number };
    actor?: 'ai' | 'player';
    rallyHits?: number;
    clutchState?: ClutchPressureState;
  }): ResolvedShot {
    const { aiPos, shuttle, stamina, choice, actor = 'ai', rallyHits = 0, clutchState = 'NORMAL' } = params;
    const mod = DIFFICULTY_MODS[this.difficulty];
    const stats = this.getEffectiveStats();

    const resolved = ShotSystem.resolveShot({
      actor,
      actorPos: aiPos,
      shuttlePos: shuttle.pos,
      shuttleVel: shuttle.vel,
      intent: choice.intent,
      jumpSmashRequested: choice.jumpSmash,
      aimTargetX: choice.aimX,
      aimTargetZ: choice.aimZ,
      stamina,
      stats,
      physics: shuttle,
    });

    const rallyFatigue = computeLongRallyFatigue(rallyHits, stamina);
    const clutchErrDelta =
      clutchState === 'NORMAL'
        ? 0
        : getClutchPersonality(this.rival.archetype) === 'aggressive' && clutchState === 'MATCH_POINT'
          ? 0.014
          : getClutchPersonality(this.rival.archetype) === 'conservative'
            ? -0.008
            : 0;
    const effectiveErrorChance = Math.max(
      0.004,
      mod.errorChance +
        this.adaptiveErrorOffset +
        (stamina < 30 ? ((30 - Math.max(0, stamina)) / 30) * 0.08 : 0) +
        rallyFatigue.extraErrorChance +
        clutchErrDelta
    );
    if (Math.random() < effectiveErrorChance) {
      this.applyUnforcedError(resolved, shuttle, actor);
    }

    return resolved;
  }

  private applyUnforcedError(resolved: ResolvedShot, shuttle: ShuttlePhysics, actor: 'ai' | 'player'): void {
    if (Math.random() < 0.5) {
      // Real out-of-bounds unforced error (50% wide sideline, 50% deep past baseline)
      const wideFault = Math.random() < 0.5;
      const outTargetX = wideFault
        ? (Math.random() < 0.5 ? -1 : 1) * (2.78 + Math.random() * 0.32)
        : (Math.random() - 0.5) * 3.8;
      const outTargetZ =
        (actor === 'ai' ? 1 : -1) *
        (wideFault ? 4.4 + Math.random() * 1.8 : 6.95 + Math.random() * 0.4);
      resolved.velocity = shuttle.solveLaunchVelocity({
        shotType: resolved.shotType,
        origin: resolved.contactPoint,
        targetX: outTargetX,
        targetZ: outTargetZ,
        powerFactor: 1.08,
        pitchErrorDeg: resolved.shotType === 'DROP' || resolved.shotType === 'NET_SHOT' ? 3.5 : 1.5,
        hitter: actor,
      });
    } else {
      // Real net-cord unforced error (under-hit or flat into the tape)
      const distToNet = Math.max(0.6, Math.abs(resolved.contactPoint.z));
      const failElev = Math.atan2(1.18 - resolved.contactPoint.y, distToNet);
      const spd = Math.min(28, resolved.velocity.length() * 0.65);
      const dirX = resolved.velocity.x;
      const dirZ = resolved.velocity.z;
      const horiz = Math.max(0.1, Math.hypot(dirX, dirZ));
      resolved.velocity.set(
        (dirX / horiz) * spd * Math.cos(failElev),
        spd * Math.sin(failElev),
        (dirZ / horiz) * spd * Math.cos(failElev)
      );
    }
  }
}
