import * as THREE from 'three';
import { COURT, ShotType } from '../constants/court';
import { ActionAnimName } from '../character/BiomechPoses';
import { ShuttlePhysics } from '../physics/ShuttlePhysics';
import { AthleteStats, DEFAULT_PLAYER_STATS, computeDerivedCaps } from './AthleteProfile';
import { ShotIntent } from './InputController';

export type TimingGrade = 'PERFECT' | 'GOOD' | 'EARLY' | 'STRETCHED';

export interface ResolvedShot {
  shotType: ShotType;
  animName: ActionAnimName;
  velocity: THREE.Vector3;
  contactPoint: THREE.Vector3;
  targetX: number;
  targetZ: number;
  speedKmh: number;
  timingGrade: TimingGrade;
  powerFactor: number;
  diagnostic?: string;
}

export class ShotSystem {
  /**
   * Resolves authentic stroke selection, biomechanical animation, timing sweet-spot grade,
   * and Cohen-Texier inverse ballistic launch velocity using decoupled landing placement + shared AthleteStats.
   */
  public static resolveShot(params: {
    actor: 'player' | 'ai';
    actorPos: THREE.Vector3;
    shuttlePos: THREE.Vector3;
    shuttleVel: THREE.Vector3;
    intent: ShotIntent;
    jumpSmashRequested: boolean;
    /** Decoupled target placement (-1..+1 across opponent singles width, -1..+1 depth bias) */
    aimTargetX: number;
    aimTargetZ: number;
    stamina: number;
    stats?: AthleteStats;
    fatigue?: number;
    physics: ShuttlePhysics;
  }): ResolvedShot {
    const {
      actor,
      actorPos,
      shuttlePos,
      intent,
      jumpSmashRequested,
      aimTargetX,
      aimTargetZ,
      stamina,
      stats = DEFAULT_PLAYER_STATS,
      fatigue = 0,
      physics,
    } = params;

    const caps = computeDerivedCaps(stats, fatigue);
    const towardNetZ = actor === 'player' ? -1 : 1;
    const localX = actor === 'player' ? shuttlePos.x - actorPos.x : -(shuttlePos.x - actorPos.x);
    const distToNet = Math.abs(actorPos.z);
    const shuttleHeight = shuttlePos.y;
    const reachDist = Math.hypot(shuttlePos.x - actorPos.x, shuttlePos.z - actorPos.z);

    // 1. Evaluate sweet-spot timing quality from reach distance and contact height
    let timingGrade: TimingGrade = 'GOOD';
    let powerFactor = 0.96;
    let diagnostic: string | undefined;

    if (reachDist <= 0.85 && shuttleHeight >= 0.85) {
      timingGrade = 'PERFECT';
      powerFactor = 1.07;
    } else if (reachDist <= 1.32 && shuttleHeight >= 0.75) {
      timingGrade = 'GOOD';
      powerFactor = 0.97;
    } else if (shuttleHeight < 0.75) {
      timingGrade = 'STRETCHED';
      powerFactor = 0.74;
      diagnostic = `擊球偏晚（離地僅 ${shuttleHeight.toFixed(2)}m）被迫低手救球`;
    } else if (reachDist <= 1.72) {
      timingGrade = 'EARLY';
      powerFactor = 0.86;
      diagnostic = `揮拍稍早（距離身體 ${reachDist.toFixed(2)}m）未踩進甜區`;
    } else {
      timingGrade = 'STRETCHED';
      powerFactor = 0.72;
      diagnostic = `站位偏遠（${reachDist.toFixed(2)}m）伸拍被動救球`;
    }

    // Scale slightly with AthleteStats power & stamina
    const powerAttrScale = 0.90 + ((stats.power - 50) / 50) * 0.16;
    powerFactor *= powerAttrScale;

    if (stamina < 30) {
      powerFactor *= 0.82 + (stamina / 30) * 0.18;
    }

    // 2. Context-aware stroke selection based on court zone, height, and forehand/backhand side
    const isForecourt = distToNet < 2.65;
    const isRearcourt = distToNet > 4.25;
    const isOverhead = shuttleHeight >= 1.80;
    const isBackhandSide = localX < -0.22;
    const isDeepBackhand = localX < -0.54;

    // Shared Backhand physical ceiling: backhand overhead cannot generate a 380 km/h forehand jump smash!
    if (isDeepBackhand && isOverhead) {
      powerFactor = Math.min(powerFactor, caps.backhandPowerCap);
    }

    let shotType: ShotType = 'CLEAR';
    let animName: ActionAnimName = 'OVERHEAD_CLEAR';

    if (timingGrade === 'STRETCHED' && shuttleHeight < 1.15) {
      shotType = 'SAVE';
      animName = 'DIVING_SAVE';
    } else if (intent === 'attack') {
      if (isOverhead) {
        if (isDeepBackhand) {
          shotType = 'DROP';
          animName = 'BACKHAND_OVERHEAD';
        } else if (jumpSmashRequested && stamina > 18 && !isBackhandSide) {
          shotType = 'JUMP_SMASH';
          animName = 'JUMP_SMASH';
        } else if (isBackhandSide) {
          shotType = 'SMASH';
          animName = 'AROUND_THE_HEAD';
        } else {
          shotType = 'SMASH';
          animName = 'OVERHEAD_CLEAR';
        }
      } else if (isForecourt && shuttleHeight >= 1.22) {
        shotType = 'DRIVE';
        animName = isBackhandSide ? 'DRIVE_BH' : 'DRIVE_FH';
      } else if (shuttleHeight >= 1.05) {
        shotType = 'DRIVE';
        animName = isBackhandSide ? 'DRIVE_BH' : 'DRIVE_FH';
      } else {
        shotType = 'LIFT';
        animName = 'UNDERARM_LIFT';
      }
    } else if (intent === 'clear') {
      if (isOverhead) {
        shotType = 'CLEAR';
        if (isDeepBackhand) {
          animName = 'BACKHAND_OVERHEAD';
        } else if (isBackhandSide) {
          animName = 'AROUND_THE_HEAD';
        } else {
          animName = 'OVERHEAD_CLEAR';
        }
      } else {
        shotType = 'LIFT';
        animName = isForecourt && isBackhandSide ? 'NET_LUNGE_BH' : 'UNDERARM_LIFT';
      }
    } else if (intent === 'finesse') {
      if (isOverhead) {
        shotType = Math.abs(aimTargetX) > 0.35 ? 'SLICE_DROP' : 'DROP';
        if (isDeepBackhand) {
          animName = 'BACKHAND_OVERHEAD';
        } else if (isBackhandSide) {
          animName = 'AROUND_THE_HEAD';
        } else {
          animName = 'OVERHEAD_DROP';
        }
      } else {
        shotType = 'NET_SHOT';
        animName = isBackhandSide ? 'NET_LUNGE_BH' : 'NET_LUNGE_FH';
      }
    } else {
      if (isOverhead && isRearcourt) {
        shotType = 'SLICE_DROP';
        animName = isBackhandSide ? 'AROUND_THE_HEAD' : 'OVERHEAD_DROP';
      } else {
        shotType = 'DRIVE';
        animName = isBackhandSide ? 'DRIVE_BH' : 'DRIVE_FH';
      }
    }

    // 3. Compute calibrated target landing (x, z) using Control stat dispersion
    const oppHalfSign = towardNetZ;
    const maxSafeX = COURT.SINGLES_HALF_WIDTH - (timingGrade === 'PERFECT' ? 0.14 : 0.28);
    const gradeScatterMul = timingGrade === 'STRETCHED' ? 1.8 : timingGrade === 'EARLY' ? 1.25 : 0.55;
    const scatter = caps.dispersionBase * gradeScatterMul;
    const noiseX = (Math.random() - 0.5) * scatter;
    const noiseZ = (Math.random() - 0.5) * scatter;

    const targetX = THREE.MathUtils.clamp(
      aimTargetX * maxSafeX + noiseX,
      -COURT.SINGLES_HALF_WIDTH - 0.16,
      COURT.SINGLES_HALF_WIDTH + 0.16
    );

    let baseDepth = 4.6;
    switch (shotType) {
      case 'CLEAR':
      case 'LIFT':
        baseDepth = 6.08 + aimTargetZ * 0.42;
        break;
      case 'SMASH':
        baseDepth = 4.45 + aimTargetZ * 0.85;
        break;
      case 'JUMP_SMASH':
        baseDepth = 3.95 + aimTargetZ * 0.75;
        break;
      case 'DROP':
      case 'SLICE_DROP':
        baseDepth = 1.62 + aimTargetZ * 0.42;
        break;
      case 'NET_SHOT':
        baseDepth = 0.86 + aimTargetZ * 0.25;
        break;
      case 'DRIVE':
        baseDepth = 4.75 + aimTargetZ * 0.8;
        break;
      case 'SAVE':
        baseDepth = 4.35;
        break;
    }

    const targetZ = oppHalfSign * THREE.MathUtils.clamp(baseDepth + noiseZ, 0.58, COURT.HALF_LENGTH + 0.10);

    const contactPoint = shuttlePos.clone();
    if (shotType === 'JUMP_SMASH') {
      contactPoint.y = Math.max(contactPoint.y, 2.55);
    }

    const clearanceBias = timingGrade === 'PERFECT' ? -0.02 : 0.08;
    const velocity = physics.solveLaunchVelocity({
      shotType,
      origin: contactPoint,
      targetX,
      targetZ,
      powerFactor,
      clearanceBias,
      tumble: shotType === 'NET_SHOT' ? 0.85 : 0,
    });

    const speedKmh = Math.round(velocity.length() * 3.6);

    return {
      shotType,
      animName,
      velocity,
      contactPoint,
      targetX,
      targetZ,
      speedKmh,
      timingGrade,
      powerFactor,
      diagnostic,
    };
  }

  /**
   * Diagnoses why an un-connected swing missed the shuttle (too early vs too late / low).
   */
  public static diagnoseTimingMiss(actorPos: THREE.Vector3, shuttlePos: THREE.Vector3, shuttleVel: THREE.Vector3): string {
    const dist = Math.hypot(shuttlePos.x - actorPos.x, shuttlePos.z - actorPos.z);
    if (shuttlePos.z < 0.25 && shuttleVel.z > 0) {
      return '揮拍過早：羽球尚未過網';
    }
    if (shuttlePos.z > actorPos.z + 0.45) {
      return '擊球過晚：球已飛越身後';
    }
    if (shuttlePos.y < 0.75) {
      return `擊球過晚：羽球已墜落至 ${shuttlePos.y.toFixed(2)}m（過低）`;
    }
    if (dist > 1.75) {
      return `揮拍過早／太遠：球尚在 ${dist.toFixed(2)}m 外`;
    }
    return '未對準最佳擊球點';
  }

  public static resolveServe(params: {
    server: 'player' | 'ai';
    serverPos: THREE.Vector3;
    serviceCourt: 'right' | 'left';
    serveType: 'SERVE_LOW' | 'SERVE_HIGH';
    physics: ShuttlePhysics;
  }): ResolvedShot {
    const { server, serverPos, serviceCourt, serveType, physics } = params;
    const oppSign = server === 'player' ? -1 : 1;

    let targetSignX: number;
    if (server === 'player') {
      targetSignX = serviceCourt === 'right' ? -1 : 1;
    } else {
      targetSignX = serviceCourt === 'right' ? 1 : -1;
    }

    const targetX = targetSignX * (serveType === 'SERVE_LOW' ? 0.85 : 1.55) + (Math.random() - 0.5) * 0.24;
    const targetZ = oppSign * (serveType === 'SERVE_LOW' ? 2.24 : 5.95);

    const origin = new THREE.Vector3(
      serverPos.x + (server === 'player' ? 0.08 : -0.08),
      1.04,
      serverPos.z + oppSign * 0.36
    );

    const velocity = physics.solveLaunchVelocity({
      shotType: serveType,
      origin,
      targetX,
      targetZ,
      powerFactor: 1.0,
    });

    return {
      shotType: serveType,
      animName: serveType,
      velocity,
      contactPoint: origin,
      targetX,
      targetZ,
      speedKmh: Math.round(velocity.length() * 3.6),
      timingGrade: 'PERFECT',
      powerFactor: 1.0,
    };
  }
}
