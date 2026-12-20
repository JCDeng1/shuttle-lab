import * as THREE from 'three';
import { COURT, ShotType } from '../constants/court';
import { ActionAnimName } from '../character/BiomechPoses';
import { ShuttlePhysics } from '../physics/ShuttlePhysics';
import { AthleteStats, DEFAULT_PLAYER_STATS, computeDerivedCaps } from './AthleteProfile';
import { ShotIntent } from './InputController';

export type TimingGrade = 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' | 'STRETCHED';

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

export interface ShotLandingPreview {
  intent: ShotIntent;
  shotType: ShotType;
  x: number;
  z: number;
}

export class ShotSystem {
  /**
   * Pure time-based timing grade used in Touch Auto-Footwork mode and Timing Tutorial:
   *   |deltaSec| <= 60ms  -> PERFECT
   *   |deltaSec| <= 140ms -> GOOD
   *   deltaSec > +140ms   -> EARLY
   *   deltaSec < -140ms   -> LATE
   * Positive deltaSec means pressed BEFORE optimal intercept; negative means AFTER.
   */
  public static evaluateAutoTouchTiming(deltaSec: number): TimingGrade {
    const abs = Math.abs(deltaSec);
    if (abs <= 0.06) return 'PERFECT';
    if (abs <= 0.14) return 'GOOD';
    return deltaSec > 0 ? 'EARLY' : 'LATE';
  }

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
    /** Optional signed seconds until optimal intercept (+ early, - late) for Touch Auto-Footwork */
    timingDeltaSec?: number;
    /** Optional dominant hand ('right' default; 'left' mirrors forehand/backhand lateral side) */
    dominantHand?: 'right' | 'left';
  }): ResolvedShot {
    const {
      actor,
      actorPos,
      shuttlePos,
      shuttleVel,
      intent,
      jumpSmashRequested,
      aimTargetX,
      aimTargetZ,
      stamina,
      stats = DEFAULT_PLAYER_STATS,
      fatigue = 0,
      physics,
      timingDeltaSec,
      dominantHand = 'right',
    } = params;

    const caps = computeDerivedCaps(stats, fatigue);
    const shuttleHeight = shuttlePos.y;
    const reachDist = Math.hypot(shuttlePos.x - actorPos.x, shuttlePos.z - actorPos.z);

    const incomingSpeed = shuttleVel.length();
    // Defending a steep downward smash or fast drive (> 13.5 m/s after aerodynamic drag) compresses timing window
    const isPressuredAttack = incomingSpeed > 13.5 && (shuttleVel.y < -4.2 || incomingSpeed > 19);
    const speedPressure = isPressuredAttack && reachDist > 0.88 ? 0.36 : 0;
    const effectiveReach = reachDist + speedPressure;

    // 1. Evaluate sweet-spot timing quality from reach distance and contact height
    let timingGrade: TimingGrade = 'GOOD';
    let powerFactor = 0.96;
    let diagnostic: string | undefined;

    if (timingDeltaSec !== undefined) {
      const deltaMs = Math.round(timingDeltaSec * 1000);
      timingGrade = ShotSystem.evaluateAutoTouchTiming(timingDeltaSec);
      if (timingGrade === 'PERFECT') {
        powerFactor = 1.07;
      } else if (timingGrade === 'GOOD') {
        powerFactor = 0.97;
      } else if (timingGrade === 'EARLY') {
        powerFactor = 0.86;
        diagnostic = `揮拍過早（提早 ${deltaMs}ms）未踩進甜區`;
      } else {
        timingGrade = 'LATE';
        powerFactor = 0.74;
        diagnostic = `擊球偏晚（延遲 ${Math.abs(deltaMs)}ms）球速與控制下降`;
      }
    } else if (effectiveReach <= 0.85 && shuttleHeight >= 0.85) {
      timingGrade = 'PERFECT';
      powerFactor = 1.07;
    } else if (effectiveReach <= 1.24 && shuttleHeight >= 0.75) {
      timingGrade = 'GOOD';
      powerFactor = 0.97;
    } else if (shuttleHeight < 0.75) {
      timingGrade = 'STRETCHED';
      powerFactor = 0.74;
      diagnostic = `擊球偏晚（離地僅 ${shuttleHeight.toFixed(2)}m）被迫低手救球`;
    } else if (effectiveReach <= 1.56) {
      timingGrade = 'EARLY';
      powerFactor = 0.86;
      diagnostic =
        speedPressure > 0
          ? `高速來球被動接殺（${Math.round(incomingSpeed * 3.6)} km/h）品質下降`
          : `揮拍稍早（距離身體 ${reachDist.toFixed(2)}m）未踩進甜區`;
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

    const plan = ShotSystem.computeStrokeAndTarget({
      actor,
      actorPos,
      shuttlePos,
      intent,
      jumpSmashRequested,
      aimTargetX,
      aimTargetZ,
      stamina,
      fatigue,
      timingGrade,
      reachDist,
      powerFactor,
      caps,
      incomingSpeed,
      shuttleVelY: shuttleVel.y,
      dominantHand,
    });
    powerFactor = plan.powerFactor;

    const effectiveScatter = plan.isTightNetShot ? plan.scatter * caps.netPrecisionFactor : plan.scatter;
    const noiseX = (Math.random() - 0.5) * effectiveScatter * 1.45;
    const noiseZ = (Math.random() - 0.5) * effectiveScatter * 1.45;

    const targetX = THREE.MathUtils.clamp(
      plan.targetXNoNoise + noiseX,
      -COURT.SINGLES_HALF_WIDTH - 0.55,
      COURT.SINGLES_HALF_WIDTH + 0.55
    );
    const targetZ =
      plan.oppHalfSign * THREE.MathUtils.clamp(plan.baseDepthAdjusted + noiseZ, 0.42, COURT.HALF_LENGTH + 0.55);

    // Launch strictly from true shuttle contact point (no vertical teleport on Jump Smash!)
    const contactPoint = shuttlePos.clone();

    const isSmashFamily =
      plan.shotType === 'SMASH' ||
      plan.shotType === 'STICK_SMASH' ||
      plan.shotType === 'NET_KILL' ||
      plan.shotType === 'JUMP_SMASH';
    let pitchErrorDeg = 0;
    if (timingGrade === 'GOOD') {
      pitchErrorDeg =
        isSmashFamily
          ? (Math.random() - 0.56) * (plan.isRearSmash ? 1.8 : 1.1)
          : plan.isTightNetShot
            ? (Math.random() - 0.52) * 0.7
            : 0;
    } else if (timingGrade === 'EARLY') {
      pitchErrorDeg = plan.isTightNetShot
        ? (Math.random() - 0.66) * (plan.isRearSmash ? 2.8 : 2.2)
        : (Math.random() - 0.55) * 1.0;
    } else if (timingGrade === 'STRETCHED' || timingGrade === 'LATE') {
      if (plan.isTightNetShot) {
        pitchErrorDeg = (Math.random() - 0.74) * 3.8;
      } else if (shuttleHeight < 0.75 || stamina < 25) {
        pitchErrorDeg = (Math.random() - 0.70) * 6.5;
      } else {
        pitchErrorDeg = (Math.random() - 0.60) * 2.4;
      }
    }
    if (stamina < 25 && plan.isTightNetShot) {
      const fatigueScale = (25 - Math.max(0, stamina)) / 25;
      pitchErrorDeg += (Math.random() - 0.62) * 1.8 * fatigueScale;
    }

    const smashAimScale = isSmashFamily ? 0.93 + plan.depthBias * 0.09 : 1.0;
    const rearSmashDecay =
      isSmashFamily && plan.distToNet > 4.4
        ? 1.0 - Math.min(1, (plan.distToNet - 4.4) / 2.3) * 0.14
        : 1.0;

    const clearanceBias =
      timingGrade === 'PERFECT'
        ? 0.0
        : timingGrade === 'GOOD'
          ? 0.02
          : timingGrade === 'EARLY'
            ? -0.02
            : -0.04;

    const velocity = physics.solveLaunchVelocity({
      shotType: plan.shotType,
      origin: contactPoint,
      targetX,
      targetZ,
      powerFactor: powerFactor * smashAimScale * rearSmashDecay * caps.powerScale,
      clearanceBias,
      pitchErrorDeg,
      hitter: actor,
      tumble: plan.shotType === 'NET_SPIN' ? 1.0 : plan.shotType === 'NET_SHOT' ? 0.65 : 0,
    });

    const speedKmh = Math.round(velocity.length() * 3.6);

    return {
      shotType: plan.shotType,
      animName: plan.animName,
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
   * Computes deterministic (zero-noise) actual landing preview coordinates for all 4 shot buttons
   * (`attack`, `clear`, `finesse`, `drive`) from the current player/intercept contact context.
   * Does not alter any shot trajectories or RNG state.
   */
  public static previewLandingTargets(params: {
    actorPos: THREE.Vector3;
    shuttlePos: THREE.Vector3;
    aimTargetX: number;
    aimTargetZ: number;
    stamina: number;
    stats?: AthleteStats;
    fatigue?: number;
    physics: ShuttlePhysics;
  }): ShotLandingPreview[] {
    const {
      actorPos,
      shuttlePos,
      aimTargetX,
      aimTargetZ,
      stamina,
      stats = DEFAULT_PLAYER_STATS,
      fatigue = 0,
      physics,
    } = params;

    const caps = computeDerivedCaps(stats, fatigue);
    const powerAttrScale = 0.90 + ((stats.power - 50) / 50) * 0.16;
    let basePower = 1.07 * powerAttrScale;
    if (stamina < 30) {
      basePower *= 0.82 + (stamina / 30) * 0.18;
    }

    const intents: ShotIntent[] = ['attack', 'clear', 'finesse', 'drive'];
    return intents.map((intent) => {
      const plan = ShotSystem.computeStrokeAndTarget({
        actor: 'player',
        actorPos,
        shuttlePos,
        intent,
        jumpSmashRequested: false,
        aimTargetX,
        aimTargetZ,
        stamina,
        fatigue,
        timingGrade: 'PERFECT',
        reachDist: 0.4,
        powerFactor: basePower,
        caps,
        incomingSpeed: 0,
        shuttleVelY: 0,
      });

      const targetX = THREE.MathUtils.clamp(
        plan.targetXNoNoise,
        -COURT.SINGLES_HALF_WIDTH - 0.55,
        COURT.SINGLES_HALF_WIDTH + 0.55
      );
      const targetZ =
        plan.oppHalfSign * THREE.MathUtils.clamp(plan.baseDepthAdjusted, 0.42, COURT.HALF_LENGTH + 0.55);

      if (
        plan.shotType === 'SMASH' ||
        plan.shotType === 'STICK_SMASH' ||
        plan.shotType === 'NET_KILL' ||
        plan.shotType === 'JUMP_SMASH'
      ) {
        const smashAimScale = 0.93 + plan.depthBias * 0.09;
        const rearSmashDecay =
          plan.distToNet > 4.4 ? 1.0 - Math.min(1, (plan.distToNet - 4.4) / 2.3) * 0.14 : 1.0;
        const vel = physics.solveLaunchVelocity({
          shotType: plan.shotType,
          origin: shuttlePos,
          targetX,
          targetZ,
          powerFactor: plan.powerFactor * smashAimScale * rearSmashDecay,
          clearanceBias: 0,
          pitchErrorDeg: 0,
          hitter: 'player',
          tumble: 0,
        });
        const simPred = physics.predictTrajectory(shuttlePos, vel, 0.06, 2.2);
        return {
          intent,
          shotType: plan.shotType,
          x: simPred.landingX,
          z: simPred.landingZ,
        };
      }

      return {
        intent,
        shotType: plan.shotType,
        x: targetX,
        z: targetZ,
      };
    });
  }

  private static computeStrokeAndTarget(args: {
    actor: 'player' | 'ai';
    actorPos: THREE.Vector3;
    shuttlePos: THREE.Vector3;
    intent: ShotIntent;
    jumpSmashRequested: boolean;
    aimTargetX: number;
    aimTargetZ: number;
    stamina: number;
    fatigue: number;
    timingGrade: TimingGrade;
    reachDist: number;
    powerFactor: number;
    caps: ReturnType<typeof computeDerivedCaps>;
    incomingSpeed: number;
    shuttleVelY: number;
    dominantHand?: 'right' | 'left';
  }): {
    shotType: ShotType;
    animName: ActionAnimName;
    powerFactor: number;
    targetXNoNoise: number;
    baseDepthAdjusted: number;
    oppHalfSign: number;
    depthBias: number;
    isBackhandSide: boolean;
    isDeepBackhand: boolean;
    isTightNetShot: boolean;
    isRearSmash: boolean;
    scatter: number;
    distToNet: number;
  } {
    const {
      actor,
      actorPos,
      shuttlePos,
      intent,
      jumpSmashRequested,
      aimTargetX,
      aimTargetZ,
      stamina,
      fatigue,
      timingGrade,
      reachDist,
      caps,
      incomingSpeed,
      shuttleVelY,
      dominantHand = 'right',
    } = args;
    let powerFactor = args.powerFactor;
    const towardNetZ = actor === 'player' ? -1 : 1;
    const rawLocalX = actor === 'player' ? shuttlePos.x - actorPos.x : -(shuttlePos.x - actorPos.x);
    const localX = dominantHand === 'left' ? -rawLocalX : rawLocalX;
    const distToNet = Math.abs(actorPos.z);
    const shuttleHeight = shuttlePos.y;

    // 2. Context-aware stroke selection (4 buttons -> 13+ authentic badminton shot types)
    const isForecourt = distToNet < 2.65;
    const isRearcourt = distToNet > 4.25;
    const isOverhead = shuttleHeight >= 1.80;
    const isBackhandSide = localX < -0.22;
    const isDeepBackhand = localX < -0.54;
    const isDefendingSmash = incomingSpeed > 13.5 && (shuttleVelY < -3.2 || incomingSpeed > 18.5);

    if (isDeepBackhand && isOverhead) {
      powerFactor = Math.min(powerFactor, caps.backhandPowerCap);
    }

    let shotType: ShotType = 'CLEAR';
    let animName: ActionAnimName = 'OVERHEAD_CLEAR';

    if (timingGrade === 'STRETCHED' && shuttleHeight < 1.15) {
      // a stretched low save is a deep lunge (a full dive is only the separate desperate-dive path)
      shotType = 'SAVE';
      animName = isBackhandSide ? 'NET_LUNGE_BH' : 'NET_LUNGE_FH';
    } else if (intent === 'attack') {
      if (Math.abs(shuttlePos.z) < 1.65 && distToNet < 1.85 && shuttleHeight >= 1.72 && reachDist <= 1.10) {
        shotType = 'NET_KILL';
        animName = isBackhandSide ? 'DRIVE_BH' : 'NET_LUNGE_FH';
      } else if (isOverhead) {
        if (isDeepBackhand) {
          shotType = 'DROP';
          animName = 'BACKHAND_OVERHEAD';
        } else if (
          jumpSmashRequested &&
          reachDist <= 1.0 &&
          shuttleHeight >= 2.08 &&
          stamina > 32 &&
          !isBackhandSide
        ) {
          shotType = 'JUMP_SMASH';
          animName = 'JUMP_SMASH';
        } else if (
          aimTargetZ > 0.35 ||
          (isBackhandSide && !isDeepBackhand) ||
          (shuttleHeight < 2.02 && distToNet > 3.2)
        ) {
          shotType = 'STICK_SMASH';
          animName = isBackhandSide ? 'AROUND_THE_HEAD' : 'SMASH_JUMP';
        } else {
          shotType = 'SMASH';
          animName = 'SMASH_JUMP';
        }
      } else if (shuttleHeight >= 1.05) {
        shotType = 'DRIVE';
        animName = isBackhandSide ? 'DRIVE_BH' : 'DRIVE_FH';
      } else {
        shotType = 'LIFT';
        animName = 'UNDERARM_LIFT';
      }
    } else if (intent === 'clear') {
      if (isForecourt && shuttleHeight >= 0.95 && shuttleHeight < 1.78 && aimTargetZ < -0.15) {
        shotType = 'FLICK_CLEAR';
        animName = isBackhandSide ? 'DRIVE_BH' : 'DRIVE_FH';
      } else if (isOverhead) {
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
      } else if (isForecourt && (Math.abs(aimTargetX) > 0.28 || aimTargetZ > 0.35)) {
        shotType = 'NET_SPIN';
        animName = isBackhandSide ? 'NET_LUNGE_BH' : 'NET_LUNGE_FH';
      } else {
        shotType = 'NET_SHOT';
        animName = isBackhandSide ? 'NET_LUNGE_BH' : 'NET_LUNGE_FH';
      }
    } else {
      if (isDefendingSmash) {
        shotType = 'BLOCK_NET';
        animName = isBackhandSide ? 'NET_LUNGE_BH' : 'NET_LUNGE_FH';
      } else if (isForecourt) {
        shotType = 'NET_PUSH';
        animName = isBackhandSide ? 'DRIVE_BH' : 'DRIVE_FH';
      } else if (isOverhead && isRearcourt) {
        shotType = 'SLICE_DROP';
        animName = isBackhandSide ? 'AROUND_THE_HEAD' : 'OVERHEAD_DROP';
      } else {
        shotType = 'DRIVE';
        animName = isBackhandSide ? 'DRIVE_BH' : 'DRIVE_FH';
      }
    }

    // 3. Compute calibrated target landing (x, z)
    const oppHalfSign = towardNetZ;
    const maxAimX = COURT.SINGLES_HALF_WIDTH - 0.18;
    const clampedAimX = THREE.MathUtils.clamp(aimTargetX, -1, 1);
    const depthBias = -THREE.MathUtils.clamp(aimTargetZ, -1, 1);

    const gradeScatterMul =
      timingGrade === 'PERFECT'
        ? 0.24
        : timingGrade === 'GOOD'
          ? 0.68
          : timingGrade === 'EARLY'
            ? 1.65
            : 2.85;
    const staminaScatterMul = stamina < 38 ? 1 + ((38 - Math.max(0, stamina)) / 38) * 1.45 : 1.0;
    const bhScatterMul = isDeepBackhand ? 1.40 : isBackhandSide ? 1.12 : 1.0;
    const isRearSmash =
      (shotType === 'SMASH' || shotType === 'STICK_SMASH' || shotType === 'JUMP_SMASH') && distToNet > 4.7;
    const rearSmashScatterMul = isRearSmash ? 1.35 : 1.0;
    const shotScatterMul =
      shotType === 'NET_KILL'
        ? 1.02
        : shotType === 'STICK_SMASH'
          ? 0.88
          : shotType === 'FLICK_CLEAR' || shotType === 'NET_SPIN'
            ? 1.18
            : shotType === 'BLOCK_NET'
              ? 0.90
              : shotType === 'NET_SHOT'
                ? 0.85
                : 1.0;
    const scatter =
      caps.dispersionBase *
      gradeScatterMul *
      staminaScatterMul *
      bhScatterMul *
      rearSmashScatterMul *
      shotScatterMul;
    const targetXNoNoise = clampedAimX * maxAimX;

    let baseDepth = 4.6;
    switch (shotType) {
      case 'CLEAR':
      case 'LIFT':
        baseDepth = 6.08 + depthBias * 0.40;
        break;
      case 'FLICK_CLEAR':
        baseDepth = 6.18 + depthBias * 0.35;
        break;
      case 'SMASH':
      case 'JUMP_SMASH':
        baseDepth = 5.15 + depthBias * 0.90;
        break;
      case 'STICK_SMASH':
        baseDepth = 4.05 + depthBias * 0.70;
        break;
      case 'NET_KILL':
        baseDepth = 2.85 + depthBias * 0.70;
        break;
      case 'DROP':
      case 'SLICE_DROP':
        baseDepth = 1.62 + depthBias * 0.40;
        break;
      case 'NET_SHOT':
        baseDepth = 0.96 + depthBias * 0.22;
        break;
      case 'NET_SPIN':
        baseDepth = 0.72 + depthBias * 0.18;
        break;
      case 'BLOCK_NET':
        baseDepth = 1.25 + depthBias * 0.35;
        break;
      case 'NET_PUSH':
        baseDepth = 5.05 + depthBias * 0.65;
        break;
      case 'DRIVE':
        baseDepth = 4.65 + depthBias * 0.80;
        break;
      case 'SAVE':
        baseDepth = 4.35 + depthBias * 0.35;
        break;
    }

    let depthPenalty =
      timingGrade === 'PERFECT'
        ? 0
        : timingGrade === 'GOOD'
          ? 0.16
          : timingGrade === 'EARLY'
            ? 0.65
            : shuttleHeight < 0.75
              ? 1.65
              : 1.30;
    if (isOverhead) {
      if (isDeepBackhand) {
        depthPenalty += (1.0 - caps.backhandPowerCap) * 4.0;
      } else if (isBackhandSide) {
        depthPenalty += 0.25;
      }
    }
    if (stamina < 45) {
      depthPenalty += ((45 - Math.max(0, stamina)) / 45) * 2.05;
    }
    if (fatigue > 60) {
      depthPenalty += ((fatigue - 60) / 40) * 0.45;
    }

    let baseDepthAdjusted = baseDepth;
    if (shotType === 'CLEAR' || shotType === 'LIFT' || shotType === 'FLICK_CLEAR' || shotType === 'SAVE') {
      baseDepthAdjusted = Math.max(2.55, baseDepth - depthPenalty);
    } else if (
      shotType === 'SMASH' ||
      shotType === 'STICK_SMASH' ||
      shotType === 'NET_KILL' ||
      shotType === 'JUMP_SMASH' ||
      shotType === 'DRIVE' ||
      shotType === 'NET_PUSH'
    ) {
      baseDepthAdjusted = Math.max(2.20, baseDepth - depthPenalty * 0.35);
    } else {
      baseDepthAdjusted = baseDepth + depthPenalty * 0.20;
    }

    const isTightNetShot =
      shotType === 'SMASH' ||
      shotType === 'STICK_SMASH' ||
      shotType === 'NET_KILL' ||
      shotType === 'JUMP_SMASH' ||
      shotType === 'DRIVE' ||
      shotType === 'NET_PUSH' ||
      shotType === 'BLOCK_NET' ||
      shotType === 'DROP' ||
      shotType === 'SLICE_DROP' ||
      shotType === 'NET_SHOT' ||
      shotType === 'NET_SPIN';

    return {
      shotType,
      animName,
      powerFactor,
      targetXNoNoise,
      baseDepthAdjusted,
      oppHalfSign,
      depthBias,
      isBackhandSide,
      isDeepBackhand,
      isTightNetShot,
      isRearSmash,
      scatter,
      distToNet,
    };
  }

  public static readonly AI_DIVE_PROBABILITY: Record<'amateur' | 'club' | 'pro', number> = {
    amateur: 0.35,
    club: 0.6,
    pro: 0.8,
  };

  /** Strict trigger: ONLY when genuinely unreachable at full run speed, just barely out of normal reach. */
  public static shouldTriggerDivingSave(params: {
    reachable: boolean;
    distToShuttle: number;
    reachRadius: number;
    shuttleY: number;
    shuttleVelY: number;
    timeToFloor: number;
    stamina: number;
    recoveryTimer: number;
    cooldown: number;
    /** current top running speed (m/s); 0 = unknown */
    runSpeed?: number;
  }): boolean {
    const {
      reachable,
      distToShuttle,
      reachRadius,
      shuttleY,
      shuttleVelY,
      timeToFloor,
      stamina,
      recoveryTimer,
      cooldown,
    } = params;
    // The intercept planner assumes instant top speed, so it is very optimistic. Only trust it while
    // there is still time; once the shuttle is about to land out of racket reach, it is a dive.
    if (recoveryTimer > 0 || cooldown > 0 || stamina < 18) return false;
    if (reachable && timeToFloor > 0.34) return false;
    // still reachable on foot (a late lunge counts): no dive. Dives are for genuinely lost causes.
    const run = params.runSpeed ?? 0;
    if (run > 0 && distToShuttle - reachRadius < run * timeToFloor * 0.85 + 0.25) return false;
    if (shuttleVelY >= 0 || shuttleY < 0.2 || shuttleY > 1.6) return false;
    if (timeToFloor > 0.48) return false;
    return distToShuttle > reachRadius && distToShuttle <= reachRadius + 1.3;
  }

  /** Desperate diving save return: ONLY weak defensive LIFT or floaty BLOCK_NET with wide error scatter. */
  public static resolveDivingSave(params: {
    actor: 'player' | 'ai';
    actorPos: THREE.Vector3;
    shuttlePos: THREE.Vector3;
    stamina: number;
    physics: ShuttlePhysics;
  }): ResolvedShot {
    const { actor, shuttlePos, physics } = params;
    const oppSign = actor === 'player' ? -1 : 1;
    const nearNet = Math.abs(shuttlePos.z) < 2.8;
    const shotType: ShotType = nearNet ? 'BLOCK_NET' : 'LIFT';
    const powerFactor = nearNet ? 0.72 : 0.76;
    const scatterX = nearNet ? (Math.random() - 0.5) * 1.3 : (Math.random() - 0.5) * 1.9;
    const targetX = THREE.MathUtils.clamp(scatterX, -2.35, 2.35);
    const targetZ = oppSign * (nearNet ? 1.15 + Math.random() * 0.95 : 3.45 + Math.random() * 1.15);

    const contactPoint = shuttlePos.clone();
    contactPoint.y = Math.max(0.28, Math.min(1.20, contactPoint.y));
    const velocity = physics.solveLaunchVelocity({
      shotType,
      origin: contactPoint,
      targetX,
      targetZ,
      powerFactor,
      pitchErrorDeg: nearNet ? 3.0 : 4.2,
      hitter: actor,
    });
    const speedKmh = Math.round(velocity.length() * 3.6);

    return {
      shotType,
      velocity,
      contactPoint,
      targetX,
      targetZ,
      speedKmh,
      timingGrade: 'STRETCHED',
      animName: 'DIVING_SAVE',
      diagnostic: '魚躍救球！重心失衡',
      powerFactor,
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
