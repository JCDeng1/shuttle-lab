import * as THREE from 'three';
import { ShotType } from '../constants/court';
import { ShuttlePhysics } from '../physics/ShuttlePhysics';
import { AthleteStats, RIVALS, RivalProfile, computeDerivedCaps } from './AthleteProfile';
import { ShotIntent } from './InputController';
import { InterceptPlan, InterceptPlanner } from './InterceptPlanner';
import { ResolvedShot, ShotSystem } from './ShotSystem';

export type AIDifficulty = 'amateur' | 'club' | 'pro';

export const DIFFICULTY_LABELS_ZH: Record<AIDifficulty, string> = {
  amateur: '業餘新手',
  club: '球館進階',
  pro: '職業 BWF',
};

interface DifficultyModifiers {
  reactionDelay: number;
  errorChance: number;
  cornerPrecision: number;
  statScale: number;
}

const DIFFICULTY_MODS: Record<AIDifficulty, DifficultyModifiers> = {
  amateur: {
    reactionDelay: 0.24,
    errorChance: 0.12,
    cornerPrecision: 0.62,
    statScale: 0.84,
  },
  club: {
    reactionDelay: 0.12,
    errorChance: 0.05,
    cornerPrecision: 0.84,
    statScale: 0.94,
  },
  pro: {
    reactionDelay: 0.05,
    errorChance: 0.015,
    cornerPrecision: 0.95,
    statScale: 1.0,
  },
};

export class BadmintonAI {
  public difficulty: AIDifficulty = 'club';
  public rival: RivalProfile = RIVALS[0];

  private targetPos = new THREE.Vector3(0, 0, -3.5);
  private reactionTimer = 0;
  private hasReactedToCurrentShot = false;
  private splitStepQueued = false;
  public currentIntercept: InterceptPlan | null = null;
  public windupTriggeredForShot = false;

  // Rolling 4-shot player pattern history to prevent single-tactic spam exploits
  private playerHistory: Array<{ shotType: ShotType; targetX: number; targetZ: number }> = [];
  private anticipatedBaseOffset = new THREE.Vector3(0, 0, 0);

  public resetToBase(): void {
    this.targetPos.set(0, 0, -3.5);
    this.reactionTimer = 0;
    this.hasReactedToCurrentShot = false;
    this.splitStepQueued = false;
    this.currentIntercept = null;
    this.windupTriggeredForShot = false;
    this.playerHistory.length = 0;
    this.anticipatedBaseOffset.set(0, 0, 0);
  }

  public recordPlayerPattern(shotType: ShotType, targetX: number, targetZ: number): void {
    this.playerHistory.push({ shotType, targetX, targetZ });
    if (this.playerHistory.length > 4) this.playerHistory.shift();
  }

  public notifyPlayerHit(): void {
    this.hasReactedToCurrentShot = false;
    let reactionDelay = DIFFICULTY_MODS[this.difficulty].reactionDelay;

    // Anti-exploit check: if player repeated same shot type or corner >= 2 times recently,
    // anticipate earlier and lean base toward that zone (same physical speed cap!)
    this.anticipatedBaseOffset.set(0, 0, 0);
    if (this.playerHistory.length >= 2) {
      const last = this.playerHistory[this.playerHistory.length - 1];
      const prev = this.playerHistory[this.playerHistory.length - 2];
      const sameZone = Math.hypot(last.targetX - prev.targetX, last.targetZ - prev.targetZ) < 1.35;
      const sameType = last.shotType === prev.shotType;
      if (sameZone || sameType) {
        reactionDelay *= 0.65;
        this.anticipatedBaseOffset.set(
          THREE.MathUtils.clamp(last.targetX * 0.28, -0.7, 0.7),
          0,
          THREE.MathUtils.clamp((last.targetZ + 3.5) * 0.22, -0.8, 0.8)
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
    side: 'ai' | 'player' = 'ai'
  ): void {
    const caps = computeDerivedCaps(this.getEffectiveStats(), 0);
    const sideSign = side === 'ai' ? -1 : 1;
    const shuttleHeadingToMe = side === 'ai' ? shuttle.vel.z < -0.5 : shuttle.vel.z > 0.5;

    if (shuttle.active && shuttleHeadingToMe) {
      if (this.reactionTimer > 0) {
        this.reactionTimer -= dt;
      } else if (!this.hasReactedToCurrentShot) {
        this.hasReactedToCurrentShot = true;
        const pred = shuttle.predictTrajectory();
        this.currentIntercept = InterceptPlanner.planIntercept(side, aiPos, caps.maxSpeed, pred);
        this.targetPos.set(this.currentIntercept.point.x, 0, this.currentIntercept.point.z);
      }
    } else {
      this.hasReactedToCurrentShot = false;
      this.currentIntercept = null;
      this.targetPos.set(
        this.anticipatedBaseOffset.x,
        0,
        sideSign * 3.45 + (side === 'ai' ? this.anticipatedBaseOffset.z : 0)
      );
    }

    const toTargetX = this.targetPos.x - aiPos.x;
    const toTargetZ = this.targetPos.z - aiPos.z;
    const dist = Math.hypot(toTargetX, toTargetZ);

    let desiredVx = 0;
    let desiredVz = 0;
    if (dist > 0.08) {
      const speedCap = Math.min(caps.maxSpeed, dist * 5.2);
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
  }): { intent: ShotIntent; jumpSmash: boolean; aimX: number; aimZ: number } {
    const { aiPos, opponentPos, shuttlePos, stamina } = params;
    const mod = DIFFICULTY_MODS[this.difficulty];
    const distNet = Math.abs(aiPos.z);
    const isHigh = shuttlePos.y >= 1.80;
    const oppFarBack = Math.abs(opponentPos.z) > 4.4;
    const oppCrowdingNet = Math.abs(opponentPos.z) < 2.3;

    let intent: ShotIntent = 'clear';
    let jumpSmash = false;

    if (isHigh) {
      const r = Math.random();
      if (distNet < 4.7 && r < this.rival.smashBias) {
        intent = 'attack';
        jumpSmash = this.difficulty !== 'amateur' && stamina > 35 && Math.random() < 0.45;
      } else if (oppFarBack && r < this.rival.smashBias + this.rival.dropBias) {
        intent = 'finesse';
      } else {
        intent = 'clear';
      }
    } else if (distNet < 2.5) {
      intent = oppCrowdingNet || Math.random() > this.rival.netBias ? 'clear' : 'finesse';
    } else {
      intent = Math.random() < 0.42 ? 'drive' : 'clear';
    }

    const openSideX = opponentPos.x >= 0 ? -1 : 1;
    const aimX = openSideX * (0.58 + Math.random() * 0.36) * mod.cornerPrecision;
    const aimZ = (Math.random() - 0.5) * 0.55;
    return { intent, jumpSmash, aimX, aimZ };
  }

  public tryStrike(params: {
    aiPos: THREE.Vector3;
    opponentPos: THREE.Vector3;
    shuttle: ShuttlePhysics;
    stamina: number;
    actor?: 'ai' | 'player';
  }): ResolvedShot | null {
    const { aiPos, opponentPos, shuttle, stamina, actor = 'ai' } = params;
    const mod = DIFFICULTY_MODS[this.difficulty];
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
    });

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

    if (Math.random() < mod.errorChance) {
      resolved.velocity.multiplyScalar(1.08);
    }

    return resolved;
  }
}
