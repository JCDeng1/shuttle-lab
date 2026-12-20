import * as THREE from 'three';
import { HumanRig } from './HumanRig';
import {
  ActionAnimName,
  ACTION_CLIP_MAP,
  AnticipationType,
  BiomechPose,
  PREP_POSES,
  READY_POSE,
  clonePose,
  evaluateLocomotionPose,
  interpolatePoses,
  sampleClip,
} from './BiomechPoses';

export interface CharacterAnimatorCallbacks {
  onFootstep?: (intensity: number, isLunge: boolean) => void;
  /** both feet back on the court after a jump (jump smash) */
  onLanding?: (intensity: number) => void;
}

export class CharacterAnimator {
  public readonly rig: HumanRig;

  private activeAction: ActionAnimName | null = null;
  private actionTime = 0;
  private actionDuration = 0.5;
  private showcaseLoop = false;

  private currentPose: BiomechPose = clonePose(READY_POSE);
  private targetPose: BiomechPose = clonePose(READY_POSE);
  private locoPose: BiomechPose = clonePose(READY_POSE);

  private locoPhase = 0;
  private breathPhase = Math.random() * Math.PI * 2;
  private prevStepSign = 1;
  private lungeStepTriggered = false;
  private prevPlanarSpeed = 0;
  private prevPelvisOffsetY = 0;
  private weightSink = 0;

  private anticipationType: AnticipationType = 'NONE';
  private anticipationWeight = 0;

  private contactAimOffset = new THREE.Vector3(0, 0, 0);
  private contactTargetWorld: THREE.Vector3 | null = null;
  private headLookTarget = new THREE.Vector3(0, 1.5, 0);
  private callbacks: CharacterAnimatorCallbacks;

  constructor(rig: HumanRig, callbacks: CharacterAnimatorCallbacks = {}) {
    this.rig = rig;
    this.callbacks = callbacks;
  }

  public playAction(
    name: ActionAnimName,
    durationOverride?: number,
    contactTargetWorld?: THREE.Vector3,
    startNormTime = 0
  ): void {
    this.showcaseLoop = false;
    this.activeAction = name;
    this.actionDuration = durationOverride ?? ACTION_CLIP_MAP[name].duration;
    this.actionTime = THREE.MathUtils.clamp(startNormTime, 0, 0.95) * this.actionDuration;
    this.lungeStepTriggered = false;
    this.landingTriggered = false;

    if (contactTargetWorld) {
      this.contactTargetWorld = contactTargetWorld.clone();
      const localContact = contactTargetWorld.clone();
      this.rig.root.worldToLocal(localContact);
      this.contactAimOffset.set(
        THREE.MathUtils.clamp(localContact.x * 0.28, -0.32, 0.32),
        THREE.MathUtils.clamp((localContact.y - 2.05) * 0.22, -0.34, 0.34),
        THREE.MathUtils.clamp(localContact.z * 0.16, -0.25, 0.25)
      );
    } else {
      this.contactTargetWorld = null;
      this.contactAimOffset.set(0, 0, 0);
    }
  }

  /**
   * Aligns the clip's exact biomechanical impact frame (t = 0.50) to `timeToImpact`
   * so the racket strings arrive at the shuttlecock right on time.
   */
  public playActionSyncedToImpact(
    name: ActionAnimName,
    timeToImpact: number,
    contactTargetWorld: THREE.Vector3
  ): void {
    const baseDuration = ACTION_CLIP_MAP[name].duration;
    const impactT = ACTION_CLIP_MAP[name].impactT ?? 0.50;
    const clampedImpactT = THREE.MathUtils.clamp(timeToImpact, 0.08, 0.38);
    // Align exact biomechanical impact frame (default normT = 0.50, DIVING_SAVE = 0.34)
    const startNorm = THREE.MathUtils.clamp(impactT - clampedImpactT / baseDuration, 0.02, Math.max(0.05, impactT - 0.06));
    this.playAction(name, baseDuration, contactTargetWorld, startNorm);
  }

  /**
   * Loops a full 0 -> 1 biomechanical stroke cleanly in Training Lab Showcase mode.
   */
  public playShowcaseLoop(name: ActionAnimName): void {
    if (this.activeAction === name && this.showcaseLoop) return;
    this.activeAction = name;
    this.showcaseLoop = true;
    this.actionDuration = ACTION_CLIP_MAP[name].duration * 1.15;
    this.actionTime = 0;
    this.lungeStepTriggered = false;
    this.landingTriggered = false;
    this.contactAimOffset.set(0, 0, 0);
  }

  public stopShowcaseLoop(): void {
    if (this.showcaseLoop) {
      this.showcaseLoop = false;
      this.activeAction = null;
    }
  }

  /**
   * Sets anticipatory preparation pose (e.g., Bow-and-Arrow Trophy pose when shuttle arcs overhead)
   * so the athlete visibly prepares before the stroke triggers.
   */
  public setAnticipation(type: AnticipationType, weight: number): void {
    this.anticipationType = type;
    this.anticipationWeight = THREE.MathUtils.clamp(weight, 0, 0.92);
  }

  private contactIK: { target: THREE.Vector3; time: number; clock: number } | null = null;

  /** Swing whose strings meet `contact` exactly `lead` seconds from now (arm IK closes the gap). */
  public swingToContact(name: ActionAnimName, lead: number, contact: THREE.Vector3): void {
    const duration = ACTION_CLIP_MAP[name].duration;
    const impactT = ACTION_CLIP_MAP[name].impactT ?? 0.50;
    const start = THREE.MathUtils.clamp(impactT - lead / duration, 0.02, Math.max(0.05, impactT - 0.04));
    this.playAction(name, duration, contact, start);
    this.contactIK = { target: contact.clone(), time: Math.max(0.03, lead), clock: 0 };
  }

  public isSwingingToContact(): boolean {
    return this.contactIK !== null;
  }

  private applyContactIK(dt: number): void {
    const ik = this.contactIK;
    if (!ik) return;
    ik.clock += dt;
    const rel = ik.clock - ik.time;
    if (rel > 0.18) {
      this.contactIK = null;
      return;
    }
    const w =
      rel < 0
        ? THREE.MathUtils.smoothstep(ik.clock, Math.max(0, ik.time - 0.15), ik.time)
        : 1 - THREE.MathUtils.smoothstep(rel, 0.02, 0.18);
    if (w < 0.01) return;

    const joints = [this.rig.wristR, this.rig.forearmR, this.rig.upperArmR, this.rig.chest];
    const limits = [0.5, 1.6, 2.4, 0.18];
    const base = joints.map((j) => j.quaternion.clone());
    const jp = new THREE.Vector3();
    const pq = new THREE.Quaternion();
    const delta = new THREE.Quaternion();
    for (let iter = 0; iter < 6; iter++) {
      joints.forEach((joint, i) => {
        this.rig.root.updateMatrixWorld(true);
        joint.getWorldPosition(jp);
        const from = this.rig.getRacketHeadWorldPos().sub(jp);
        const to = ik.target.clone().sub(jp);
        if (from.lengthSq() < 1e-5 || to.lengthSq() < 1e-5) return;
        delta.setFromUnitVectors(from.normalize(), to.normalize());
        joint.parent!.getWorldQuaternion(pq);
        // local' = parent^-1 * delta * parent * local
        const local = pq.clone().invert().multiply(delta).multiply(pq).multiply(joint.quaternion);
        const ang = base[i].angleTo(local);
        joint.quaternion.copy(ang > limits[i] ? base[i].clone().slerp(local, limits[i] / ang) : local);
      });
    }
    joints.forEach((j, i) => j.quaternion.copy(base[i].clone().slerp(j.quaternion, w)));
  }

  public isPlayingAction(): boolean {
    return this.activeAction !== null;
  }

  public getCurrentAction(): ActionAnimName | null {
    return this.activeAction;
  }

  public getActionNormTime(): number {
    return this.activeAction ? this.actionTime / Math.max(0.01, this.actionDuration) : 0;
  }

  private squeakCooldown = 0;
  private landingTriggered = false;
  private readonly prevLocalVel = new THREE.Vector3();

  public setShuttleLookTarget(worldPos: THREE.Vector3): void {
    this.headLookTarget.copy(worldPos);
  }

  public update(dt: number, worldVel: THREE.Vector3): void {
    this.breathPhase += dt;

    const invRootQuat = this.rig.root.quaternion.clone().invert();
    const localVel = worldVel.clone().applyQuaternion(invRootQuat);
    const planarSpeed = Math.hypot(localVel.x, localVel.z);

    if (planarSpeed > 0.25) {
      this.locoPhase += dt * (4.8 + planarSpeed * 1.45);
      const stepSign = Math.sin(this.locoPhase) >= 0 ? 1 : -1;
      if (stepSign !== this.prevStepSign) this.prevStepSign = stepSign;
    }
    // Court shoes squeak when the athlete brakes or changes direction hard, not on every stride.
    this.squeakCooldown = Math.max(0, this.squeakCooldown - dt);
    if (dt > 1e-4) {
      const ax = (localVel.x - this.prevLocalVel.x) / dt;
      const az = (localVel.z - this.prevLocalVel.z) / dt;
      const accel = Math.hypot(ax, az);
      const prevSpeed = Math.hypot(this.prevLocalVel.x, this.prevLocalVel.z);
      if (accel > 14 && Math.max(prevSpeed, planarSpeed) > 1.4 && this.squeakCooldown <= 0 && !this.activeAction) {
        this.callbacks.onFootstep?.(Math.min(1, 0.45 + accel / 40), false);
        this.squeakCooldown = 0.42;
      }
    }
    this.prevLocalVel.copy(localVel);

    evaluateLocomotionPose(localVel.x, localVel.z, this.locoPhase, this.breathPhase, this.locoPose);

    // Blend anticipatory Bow-and-Arrow / Net prep into locomotion when shuttle is approaching
    if (!this.activeAction && this.anticipationType !== 'NONE' && this.anticipationWeight > 0.02) {
      const prepPose = PREP_POSES[this.anticipationType];
      // Blend upper body strongly while keeping footwork stride active
      const blended = clonePose(this.locoPose);
      interpolatePoses(this.locoPose, prepPose, this.anticipationWeight, blended);
      if (planarSpeed > 0.6) {
        blended.footL.copy(this.locoPose.footL);
        blended.footR.copy(this.locoPose.footR);
      }
      interpolatePoses(blended, blended, 0, this.locoPose);
    }

    if (this.activeAction) {
      this.actionTime += dt;
      const normT = this.actionTime / Math.max(0.01, this.actionDuration);

      if (!this.landingTriggered && normT >= 0.8 && (this.activeAction === 'SMASH_JUMP' || this.activeAction === 'JUMP_SMASH')) {
        this.landingTriggered = true;
        this.callbacks.onLanding?.(0.85);
      }
      if (!this.lungeStepTriggered && normT >= 0.42) {
        if (
          this.activeAction === 'NET_LUNGE_FH' ||
          this.activeAction === 'NET_LUNGE_BH' ||
          this.activeAction === 'UNDERARM_LIFT' ||
          this.activeAction === 'DIVING_SAVE'
        ) {
          // (the split step is a soft landing, not a squeak)
          this.lungeStepTriggered = true;
          this.callbacks.onFootstep?.(0.9, true);
        }
      }

      if (normT >= 1.0) {
        if (this.showcaseLoop) {
          this.actionTime = 0;
          this.lungeStepTriggered = false;
    this.landingTriggered = false;
          sampleClip(this.activeAction, 0, this.targetPose);
        } else {
          this.activeAction = null;
          interpolatePoses(this.locoPose, this.locoPose, 0, this.targetPose);
        }
      } else {
        sampleClip(this.activeAction, normT, this.targetPose);

        const impactT = ACTION_CLIP_MAP[this.activeAction].impactT ?? 0.5;
        const aimWeight = Math.exp(-Math.pow((normT - impactT) / 0.18, 2));
        this.targetPose.spineRot.z -= this.contactAimOffset.x * 0.44 * aimWeight;
        this.targetPose.shoulderR.x += this.contactAimOffset.y * 0.38 * aimWeight;
        this.targetPose.shoulderR.z -= this.contactAimOffset.x * 0.32 * aimWeight;

        // Fine racket-to-shuttle contact convergence near clip's impact frame
        if (this.contactTargetWorld && normT >= impactT - 0.16 && normT <= impactT + 0.06) {
          const racketNow = this.rig.getRacketHeadWorldPos();
          const errLocal = this.contactTargetWorld.clone().sub(racketNow);
          errLocal.applyQuaternion(this.rig.root.quaternion.clone().invert());
          const conv = 0.35 * aimWeight;
          this.targetPose.spineRot.z -= THREE.MathUtils.clamp(errLocal.x * conv, -0.18, 0.18);
          this.targetPose.shoulderR.x += THREE.MathUtils.clamp(errLocal.y * conv, -0.20, 0.20);
        }
      }
    } else {
      interpolatePoses(this.locoPose, this.locoPose, 0, this.targetPose);
    }

    const blendRate = this.activeAction ? 28 : 15;
    const alpha = 1 - Math.exp(-blendRate * dt);
    interpolatePoses(this.currentPose, this.targetPose, alpha, this.currentPose);

    // Stage G: landing & sharp braking weight-sink impulse (damped spring recovery)
    let sinkImpulse = 0;
    if (this.prevPlanarSpeed - planarSpeed > 1.6) {
      sinkImpulse = Math.max(sinkImpulse, Math.min(0.065, (this.prevPlanarSpeed - planarSpeed) * 0.018));
    }
    if (this.prevPelvisOffsetY > 0.14 && this.currentPose.pelvisOffset.y <= 0.02) {
      sinkImpulse = Math.max(sinkImpulse, 0.08);
    }
    if (sinkImpulse > 0) {
      this.weightSink = Math.min(0.095, this.weightSink + sinkImpulse);
    }
    this.weightSink *= Math.exp(-9.5 * dt);
    this.prevPlanarSpeed = planarSpeed;
    this.prevPelvisOffsetY = this.currentPose.pelvisOffset.y;

    this.applyPoseToRig(this.currentPose, dt);
    this.applyContactIK(dt);

    // Publish what the athlete is doing so a realistic body can pick matching motion-capture clips.
    const drive = this.rig.drive;
    drive.stamp = performance.now();
    if (this.headLookTarget.lengthSq() > 1e-6) {
      drive.lookLocal = drive.lookLocal ?? new THREE.Vector3();
      this.rig.root.worldToLocal(drive.lookLocal.copy(this.headLookTarget));
    } else {
      drive.lookLocal = null;
    }
    drive.action = this.activeAction;
    drive.normT = this.activeAction ? this.actionTime / Math.max(0.01, this.actionDuration) : 0;
    drive.impactT = this.activeAction ? ACTION_CLIP_MAP[this.activeAction].impactT ?? 0.5 : 0.5;
    drive.duration = this.actionDuration;
    drive.localVel.copy(localVel);
    drive.anticipation = this.anticipationType;
    drive.anticipationWeight = this.anticipationWeight;
    if (this.contactTargetWorld) {
      drive.contactLocal = drive.contactLocal ?? new THREE.Vector3();
      this.rig.root.worldToLocal(drive.contactLocal.copy(this.contactTargetWorld));
    } else {
      drive.contactLocal = null;
    }
  }

  private applyPoseToRig(pose: BiomechPose, dt: number): void {
    this.rig.pelvis.position.set(
      pose.pelvisOffset.x,
      this.rig.hipOffsetY + pose.pelvisOffset.y - this.weightSink,
      pose.pelvisOffset.z
    );
    this.rig.pelvis.rotation.copy(pose.pelvisRot);

    const airLift = Math.max(0, pose.pelvisOffset.y);
    const shadowScale = Math.max(0.54, 1 - airLift * 0.55);
    this.rig.shadowMesh.scale.set(shadowScale, 1, shadowScale);
    (this.rig.shadowMesh.material as THREE.MeshBasicMaterial).opacity = Math.max(
      0.06,
      0.22 * (1 - airLift * 0.92)
    );

    this.rig.spine.rotation.copy(pose.spineRot);
    this.rig.spine.rotation.x -= this.weightSink * 0.85;
    this.rig.chest.rotation.copy(pose.chestRot);

    this.rig.upperArmR.rotation.copy(pose.shoulderR);
    this.rig.forearmR.rotation.set(pose.elbowR, pose.pronationR, 0, 'YXZ');
    this.rig.wristR.rotation.copy(pose.wristR);

    this.rig.upperArmL.rotation.copy(pose.shoulderL);
    this.rig.forearmL.rotation.set(pose.elbowL, 0, 0, 'YXZ');

    this.rig.solveLegIK('L', pose.footL, pose.footLPitch, pose.footLYaw);
    this.rig.solveLegIK('R', pose.footR, pose.footRPitch, pose.footRYaw);

    this.rig.chest.updateMatrixWorld(true);
    const localShuttle = this.headLookTarget.clone();
    this.rig.neck.worldToLocal(localShuttle);
    const yaw = THREE.MathUtils.clamp(Math.atan2(-localShuttle.x, -localShuttle.z), -0.68, 0.68);
    const horiz = Math.max(0.4, Math.hypot(localShuttle.x, localShuttle.z));
    const pitch = THREE.MathUtils.clamp(Math.atan2(localShuttle.y - 0.1, horiz), -0.35, 0.72);
    const headAlpha = 1 - Math.exp(-12 * dt);
    this.rig.head.rotation.y = THREE.MathUtils.lerp(this.rig.head.rotation.y, yaw, headAlpha);
    this.rig.head.rotation.x = THREE.MathUtils.lerp(this.rig.head.rotation.x, pitch, headAlpha);

    this.rig.updateTrail(dt, pose.trailIntensity);
  }
}
