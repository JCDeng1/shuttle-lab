import * as THREE from 'three';

export type CameraPreset = 'immersive' | 'first_person' | 'pure_wide' | 'standard' | 'pro_close';

export const CAMERA_PRESET_LABELS: Record<CameraPreset, string> = {
  immersive: '沉浸背後',
  first_person: '第一人稱',
  pure_wide: '寬廣轉播',
  standard: '標準背後',
  pro_close: '近距競技',
};

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  public preset: CameraPreset = 'pure_wide';
  public doublesMode = false;

  private currentPos = new THREE.Vector3(0, 6.1, 14.3);
  private currentLook = new THREE.Vector3(0, 1.1, 0.2);
  private shakeIntensity = 0;

  // First-person head-tracking & critically damped angular smoothing state
  private fpInitialized = false;
  private immersiveInitialized = false;
  private fpYaw = 0;
  private fpPitch = 0;
  private fpYawVel = 0;
  private fpPitchVel = 0;
  private fpFovBoost = 0;
  private fpPrevQuat = new THREE.Quaternion();

  // Hawk-Eye suspenseful slow-zoom override (wide hold -> ease-in-out macro zoom)
  private hawkEyeActive = false;
  private hawkEyeTarget = new THREE.Vector3();
  private hawkEyeStartPos = new THREE.Vector3();
  private hawkEyeEndPos = new THREE.Vector3();
  private hawkEyeStartLook = new THREE.Vector3();
  private hawkEyeEndLook = new THREE.Vector3();
  private hawkEyeElapsed = 0;
  private readonly hawkEyeWideHold = 0.40;
  private readonly hawkEyeZoomDuration = 1.85;

  // Training Lab 360-degree Orbit Inspection mode
  public orbitMode = false;
  private orbitAzimuth = 0.55;
  private orbitElevation = 0.28;
  private orbitDistance = 3.2;
  private orbitTarget = new THREE.Vector3(0, 1.05, 3.0);

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(aspect < 1 ? 58 : 48, aspect, 0.1, 90);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public cyclePreset(): CameraPreset {
    const order: CameraPreset[] = ['immersive', 'first_person', 'pure_wide', 'standard', 'pro_close'];
    const next = order[(order.indexOf(this.preset) + 1) % order.length];
    this.preset = next;
    return next;
  }

  public addSmashShake(amount: number): void {
    this.shakeIntensity = Math.min(0.14, this.shakeIntensity + amount);
  }

  public startHawkEyeFocus(impactX: number, impactZ: number): void {
    const sideSign = impactX >= 0 ? 1 : -1;
    const zSign = impactZ >= 0 ? 1 : -1;
    this.hawkEyeActive = true;
    this.hawkEyeElapsed = 0;
    this.hawkEyeTarget.set(impactX, 0.03, impactZ);
    this.hawkEyeStartPos.set(impactX + sideSign * 2.5, 2.25, impactZ + zSign * 3.1);
    this.hawkEyeEndPos.set(impactX + sideSign * 0.52, 0.34, impactZ + zSign * 0.62);
    this.hawkEyeStartLook.set(impactX * 0.72, 0.16, impactZ * 0.85);
    this.hawkEyeEndLook.copy(this.hawkEyeTarget);
    this.currentPos.copy(this.hawkEyeStartPos);
    this.currentLook.copy(this.hawkEyeStartLook);
    this.setFov(50);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
    this.camera.updateMatrixWorld(true);
  }

  public stopHawkEyeFocus(): void {
    this.hawkEyeActive = false;
    this.hawkEyeElapsed = 0;
    this.fpInitialized = false;
    this.immersiveInitialized = false;
  }

  public isHawkEyeActive(): boolean {
    return this.hawkEyeActive;
  }

  public getHawkEyeZoomProgress(): number {
    const rawU = THREE.MathUtils.clamp(
      (this.hawkEyeElapsed - this.hawkEyeWideHold) / this.hawkEyeZoomDuration,
      0,
      1
    );
    return rawU < 0.5 ? 4 * rawU * rawU * rawU : 1 - Math.pow(-2 * rawU + 2, 3) / 2;
  }

  public adjustOrbit(deltaAzimuth: number, deltaElevation: number, deltaZoom = 0): void {
    this.orbitAzimuth += deltaAzimuth;
    this.orbitElevation = THREE.MathUtils.clamp(this.orbitElevation + deltaElevation, 0.05, 1.15);
    this.orbitDistance = THREE.MathUtils.clamp(this.orbitDistance + deltaZoom, 1.6, 8.0);
  }

  /** Cinematic 2-angle slow-motion highlight replay camera (side tracking -> low finish cut). */
  public updateReplayCinematic(
    dt: number,
    progress: number,
    shuttlePos: THREE.Vector3,
    focusPos: THREE.Vector3
  ): void {
    this.fpInitialized = false;
    this.immersiveInitialized = false;
    this.setNear(0.15);

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    if (progress < 0.55) {
      // Angle 1: Dramatic elevated broadcast side-diagonal dolly tracking the rally
      const u = progress / 0.55;
      desiredPos.set(
        THREE.MathUtils.lerp(6.8, 5.2, u),
        THREE.MathUtils.lerp(3.6, 2.75, u),
        THREE.MathUtils.lerp(5.8, 1.8, u)
      );
      desiredLook.set(
        THREE.MathUtils.lerp(focusPos.x, shuttlePos.x, 0.55),
        THREE.MathUtils.clamp(shuttlePos.y * 0.55 + 0.5, 0.7, 2.8),
        THREE.MathUtils.lerp(focusPos.z, shuttlePos.z, 0.55)
      );
      this.setFov(46);
    } else {
      // Angle 2: Crisp low court-level finish angle watching the winning shuttle land
      const u = (progress - 0.55) / 0.45;
      const sideSign = shuttlePos.x >= 0 ? -1 : 1;
      desiredPos.set(
        shuttlePos.x + sideSign * THREE.MathUtils.lerp(3.4, 2.1, u),
        THREE.MathUtils.lerp(1.45, 0.85, u),
        THREE.MathUtils.clamp(shuttlePos.z + (shuttlePos.z >= 0 ? 3.2 : -3.2), -7.6, 7.6)
      );
      desiredLook.set(
        shuttlePos.x,
        THREE.MathUtils.clamp(shuttlePos.y * 0.6, 0.35, 2.2),
        shuttlePos.z
      );
      this.setFov(THREE.MathUtils.lerp(44, 38, u));
    }

    const alpha = 1 - Math.exp(-8.5 * Math.max(0.001, dt));
    // Hard cut right at angle boundary (around 0.55) for cinematic pacing
    if (progress > 0.54 && progress < 0.57) {
      this.currentPos.copy(desiredPos);
      this.currentLook.copy(desiredLook);
    } else {
      this.currentPos.lerp(desiredPos, alpha);
      this.currentLook.lerp(desiredLook, alpha);
    }
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
    this.camera.updateMatrixWorld(true);
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    shuttlePos: THREE.Vector3,
    isTitleDemo = false,
    jumpOffset = 0,
    headWorldPos?: THREE.Vector3
  ): void {
    if (this.hawkEyeActive) {
      this.fpInitialized = false;
      this.setNear(0.15);
      this.hawkEyeElapsed += dt;
      const ease = this.getHawkEyeZoomProgress();
      this.currentPos.lerpVectors(this.hawkEyeStartPos, this.hawkEyeEndPos, ease);
      this.currentLook.lerpVectors(this.hawkEyeStartLook, this.hawkEyeEndLook, ease);
      this.setFov(THREE.MathUtils.lerp(50, 32, ease));
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    if (this.orbitMode) {
      this.fpInitialized = false;
      this.setNear(0.15);
      this.orbitTarget.lerp(new THREE.Vector3(playerPos.x, 1.05, playerPos.z), 1 - Math.exp(-10 * dt));
      const cosE = Math.cos(this.orbitElevation);
      const desiredPos = new THREE.Vector3(
        this.orbitTarget.x + Math.sin(this.orbitAzimuth) * cosE * this.orbitDistance,
        this.orbitTarget.y + Math.sin(this.orbitElevation) * this.orbitDistance,
        this.orbitTarget.z + Math.cos(this.orbitAzimuth) * cosE * this.orbitDistance
      );
      this.currentPos.lerp(desiredPos, 1 - Math.exp(-14 * dt));
      this.currentLook.copy(this.orbitTarget);
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    if (this.preset === 'first_person' && !isTitleDemo) {
      this.updateFirstPerson(dt, playerPos, shuttlePos, jumpOffset, headWorldPos);
      return;
    }

    this.fpInitialized = false;
    this.setNear(0.15);

    if (this.preset === 'immersive' && !isTitleDemo) {
      this.updateImmersive(dt, playerPos, shuttlePos, jumpOffset);
      return;
    }
    this.immersiveInitialized = false;
    const doublesFov = this.doublesMode ? 3.5 : 0;
    const doublesZ = this.doublesMode ? 0.95 : 0;
    const doublesY = this.doublesMode ? 0.38 : 0;
    this.setFov(Math.min(86, (this.camera.aspect < 1 ? 58 : 48) + doublesFov));

    // Dynamic vertical + pullback tracking so BOTH own rear baseline (z=+6.70) AND high clears stay framed!
    const highLift = Math.max(0, shuttlePos.y - 3.2);
    const portraitScale = this.camera.aspect < 1 ? 1.24 : 1.0;

    let desiredPos: THREE.Vector3;
    let desiredLook: THREE.Vector3;

    if (isTitleDemo) {
      const t = performance.now() * 0.00018;
      desiredPos = new THREE.Vector3(
        Math.sin(t) * 2.4,
        5.8 + highLift * 0.2,
        (13.8 + Math.cos(t) * 0.4 + highLift * 0.55) * portraitScale
      );
      desiredLook = new THREE.Vector3(shuttlePos.x * 0.2, 1.1 + highLift * 0.16, 0.1 + highLift * 0.08);
    } else if (this.preset === 'pro_close') {
      const baseZ = Math.max(12.1, playerPos.z + 8.2) + doublesZ;
      desiredPos = new THREE.Vector3(
        playerPos.x * (this.doublesMode ? 0.32 : 0.48),
        4.0 + doublesY + highLift * 0.24,
        (baseZ + highLift * 0.62) * portraitScale
      );
      desiredLook = new THREE.Vector3(
        THREE.MathUtils.lerp(playerPos.x * (this.doublesMode ? 0.5 : 1), shuttlePos.x, 0.34),
        0.92 + highLift * 0.14,
        0.35 + highLift * 0.08
      );
    } else if (this.preset === 'standard') {
      const baseZ = Math.max(12.8, playerPos.z + 9.0) + doublesZ;
      desiredPos = new THREE.Vector3(
        playerPos.x * (this.doublesMode ? 0.24 : 0.36),
        4.75 + doublesY + highLift * 0.22,
        (baseZ + highLift * 0.58) * portraitScale
      );
      desiredLook = new THREE.Vector3(
        THREE.MathUtils.lerp(playerPos.x * (this.doublesMode ? 0.2 : 0.3), shuttlePos.x * 0.24, 0.5),
        1.05 + highLift * 0.15,
        0.15 + highLift * 0.08
      );
    } else {
      // DEFAULT: Pure Badminton elevated wide tactical perspective!
      // Both baselines (including player's own +6.70m), both athletes, net, and 8m high clears stay visible!
      desiredPos = new THREE.Vector3(
        playerPos.x * (this.doublesMode ? 0.16 : 0.22),
        6.1 + doublesY + highLift * 0.22,
        (14.3 + doublesZ + highLift * 0.58) * portraitScale
      );
      desiredLook = new THREE.Vector3(
        shuttlePos.x * (this.doublesMode ? 0.11 : 0.14),
        1.1 + highLift * 0.16,
        0.2 + highLift * 0.08
      );
    }

    const posAlpha = 1 - Math.exp(-7.5 * dt);
    const lookAlpha = 1 - Math.exp(-9.5 * dt);
    this.currentPos.lerp(desiredPos, posAlpha);
    this.currentLook.lerp(desiredLook, lookAlpha);

    this.camera.position.copy(this.currentPos);
    if (this.shakeIntensity > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.exp(-16 * dt);
    } else {
      this.shakeIntensity = 0;
    }

    this.camera.lookAt(this.currentLook);
  }

  /** Shoulder-height chase camera: keeps full athlete (head-to-feet, pelvis NDC y in [-0.85, 0.60]) and shuttle framed. */
  private updateImmersive(
    dt: number,
    playerPos: THREE.Vector3,
    shuttlePos: THREE.Vector3,
    jumpOffset = 0
  ): void {
    const aspect = Math.max(0.3, this.camera.aspect);
    const portrait = aspect < 1;
    const lift = THREE.MathUtils.smoothstep(shuttlePos.y, 2.4, 7.2);
    const baseBack = portrait ? 4.5 : 4.3;
    const baseSide = portrait ? 0.25 : 0.48;
    const baseCamY = portrait ? 2.25 : 2.1;

    const feetY = 0;
    const pelvisY = 0.94 + Math.max(0, jumpOffset);
    const headY = 1.78 + Math.max(0, jumpOffset);

    let back = baseBack + (this.doublesMode ? 0.85 : 0) + lift * (portrait ? 0.9 : 0.6);
    let camY = baseCamY + (this.doublesMode ? 0.25 : 0) + lift * 0.25 + Math.max(0, jumpOffset) * 0.35;
    let fov = Math.min(86, (portrait ? 74 + lift * 8 : 66 + lift * 10) + (this.doublesMode ? 3.5 : 0));
    let desiredPos = new THREE.Vector3();
    let yaw = 0;
    let pitch = 0;

    for (let iter = 0; iter < 6; iter++) {
      const tanHalfV = Math.tan(THREE.MathUtils.degToRad(fov / 2));
      const tanHalfH = tanHalfV * aspect;

      // Center X between player and shuttle slightly more when horizontally wide
      const xBlend = portrait ? 0.38 : 0.2;
      const camX = THREE.MathUtils.clamp(
        (this.doublesMode ? playerPos.x * 0.55 : playerPos.x * (1 - xBlend)) + shuttlePos.x * xBlend + baseSide * (iter === 0 ? 1 : 0.4),
        -3.4,
        3.4
      );
      const camZ = playerPos.z + back;
      desiredPos.set(camX, camY, camZ);

      const dzPlayer = Math.max(0.8, camZ - playerPos.z);
      const dzShuttle = Math.max(0.8, camZ - shuttlePos.z);
      const dxPlayer = playerPos.x - camX;
      const dxShuttle = shuttlePos.x - camX;

      const yawPlayer = Math.atan2(dxPlayer, dzPlayer);
      const yawShuttle = Math.atan2(dxShuttle, dzShuttle);
      const yawMid = 0.5 * (yawPlayer + yawShuttle);
      const yawHalfSpan = 0.5 * Math.abs(yawShuttle - yawPlayer);

      // Keep both player and shuttle inside horizontal NDC
      yaw = THREE.MathUtils.clamp(
        yawPlayer * (1 - lift * 0.35) + yawShuttle * (lift * 0.35),
        yawMid - Math.max(0, Math.atan(0.82 * tanHalfH) - yawHalfSpan),
        yawMid + Math.max(0, Math.atan(0.82 * tanHalfH) - yawHalfSpan)
      );

      const horizNeed = Math.abs(yawShuttle - yawPlayer) > 2 * Math.atan(0.82 * tanHalfH);

      // Compute forward-projected depth along camera yaw for exact pitch bounds
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const zP = Math.max(0.8, -dxPlayer * sinY + dzPlayer * cosY);
      const zS = Math.max(0.8, -dxShuttle * sinY + dzShuttle * cosY);

      const aFeet = Math.atan2(feetY - camY, zP);
      const aPelvis = Math.atan2(pelvisY - camY, zP);
      const aHead = Math.atan2(headY - camY, zP);
      const aShuttle = Math.atan2(shuttlePos.y - camY, zS);

      const pMax = Math.min(
        aFeet + Math.atan(0.90 * tanHalfV),
        aPelvis + Math.atan(0.76 * tanHalfV)
      );
      const pMin = Math.max(
        aShuttle - Math.atan(0.86 * tanHalfV),
        aHead - Math.atan(0.88 * tanHalfV),
        aPelvis - Math.atan(0.50 * tanHalfV)
      );

      const rest = new THREE.Vector3(playerPos.x * 0.45 + shuttlePos.x * 0.12, 1.35, -2.2);
      const pitchRest = Math.atan2(rest.y - camY, Math.max(1.2, camZ - rest.z));
      const desiredPitch = pitchRest + lift * 0.08;

      if (pMin <= pMax && !horizNeed) {
        pitch = THREE.MathUtils.clamp(desiredPitch, pMin, pMax);
        break;
      }

      // Pull back / lift slightly & widen FOV modestly to fit vertical or horizontal span
      back = Math.min(7.8, back + (pMin > pMax ? 0.68 : 0.72));
      fov = Math.min(portrait ? 84 : 78, fov + 1.8);
      camY = Math.min(3.15, camY + 0.14);
      pitch = THREE.MathUtils.clamp(desiredPitch, Math.min(pMin, pMax), Math.max(pMin, pMax));
    }

    const D = 8;
    const desiredLook = new THREE.Vector3(
      desiredPos.x + Math.sin(yaw) * Math.cos(pitch) * D,
      desiredPos.y + Math.sin(pitch) * D,
      desiredPos.z - Math.cos(yaw) * Math.cos(pitch) * D
    );

    if (!this.immersiveInitialized) {
      this.currentPos.copy(desiredPos);
      this.currentLook.copy(desiredLook);
      this.immersiveInitialized = true;
    } else {
      this.currentPos.lerp(desiredPos, 1 - Math.exp(-16 * dt));
      this.currentLook.lerp(desiredLook, 1 - Math.exp(-18 * dt));
    }
    this.setFov(fov);
    this.camera.position.copy(this.currentPos);
    if (this.shakeIntensity > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity * 0.6;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.6;
      this.shakeIntensity *= Math.exp(-16 * dt);
    } else {
      this.shakeIntensity = 0;
    }
    this.camera.lookAt(this.currentLook);
    this.camera.updateMatrixWorld(true);
  }

  private static smoothDamp(
    current: number,
    target: number,
    velRef: { v: number },
    smoothTime: number,
    maxSpeed: number,
    dt: number
  ): number {
    const safeDt = Math.max(1e-4, dt);
    const st = Math.max(1e-4, smoothTime);
    const omega = 2 / st;
    const x = omega * safeDt;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    let change = current - target;
    const maxChange = maxSpeed * st;
    change = THREE.MathUtils.clamp(change, -maxChange, maxChange);
    const clampedTarget = current - change;
    const temp = (velRef.v + omega * change) * safeDt;
    velRef.v = (velRef.v - omega * temp) * exp;
    let output = clampedTarget + (change + temp) * exp;
    if ((target - current > 0) === (output > target)) {
      output = target;
      velRef.v = 0;
    }
    return output;
  }

  /** First-person eye view tracking the real head bone with critically damped, rate-limited rotation. */
  private updateFirstPerson(
    dt: number,
    playerPos: THREE.Vector3,
    shuttlePos: THREE.Vector3,
    jumpOffset: number,
    headWorldPos?: THREE.Vector3
  ): void {
    const safeDt = Math.max(1e-4, Math.min(dt, 0.1));
    const portrait = this.camera.aspect < 1;
    const baseFov = portrait ? 84 : 74;
    this.setNear(0.05);

    // 1. Track real head bone world position + 0.08m forward eye offset with very short smoothing (tau = 0.032s)
    const headPos = headWorldPos
      ? headWorldPos.clone()
      : new THREE.Vector3(playerPos.x, 1.54 + Math.max(0, jumpOffset), playerPos.z);
    const yawForOffset = this.fpInitialized ? this.fpYaw : 0;
    const fwdHoriz = new THREE.Vector3(Math.sin(yawForOffset), 0, -Math.cos(yawForOffset));
    const targetEye = headPos.clone().addScaledVector(fwdHoriz, 0.08);

    if (!this.fpInitialized) {
      this.currentPos.copy(targetEye);
    } else {
      const posAlpha = 1 - Math.exp(-safeDt / 0.032);
      this.currentPos.lerp(targetEye, posAlpha);
      const offsetFromTarget = this.currentPos.clone().sub(targetEye);
      if (offsetFromTarget.length() > 0.045) {
        offsetFromTarget.setLength(0.045);
        this.currentPos.copy(targetEye).add(offsetFromTarget);
      }
    }

    // 2. Compute smooth target yaw/pitch toward court & shuttle (early turn as shuttle climbs or goes wide)
    const restX = playerPos.x * 0.45 + shuttlePos.x * 0.25;
    const restY = 1.32;
    const restZ = -2.6;
    const pitchRest = Math.atan2(restY - targetEye.y, Math.max(0.6, targetEye.z - restZ));
    const yawRest = Math.atan2(restX - targetEye.x, Math.max(0.6, targetEye.z - restZ));

    const dx = shuttlePos.x - targetEye.x;
    const dy = shuttlePos.y - targetEye.y;
    const rawDz = targetEye.z - shuttlePos.z;
    const dzHoriz = Math.max(0.28, rawDz);
    const pitchShuttle = Math.atan2(dy, Math.hypot(dx, dzHoriz));
    const yawShuttle = Math.atan2(dx, Math.max(0.65, rawDz));

    const halfV = THREE.MathUtils.degToRad((baseFov + this.fpFovBoost) / 2);
    const halfH = Math.atan(Math.tan(halfV) * this.camera.aspect);

    const highLift = THREE.MathUtils.smoothstep(shuttlePos.y, 1.8, 4.8);
    let desiredPitch = THREE.MathUtils.lerp(pitchRest, pitchShuttle, 0.42 + highLift * 0.50);
    desiredPitch = THREE.MathUtils.clamp(desiredPitch, pitchShuttle - halfV * 0.58, pitchShuttle + halfV * 0.58);
    desiredPitch = THREE.MathUtils.clamp(desiredPitch, -0.45, 1.38);

    let desiredYaw = THREE.MathUtils.lerp(yawRest, yawShuttle, 0.45 + highLift * 0.30);
    desiredYaw = THREE.MathUtils.clamp(desiredYaw, yawShuttle - halfH * 0.58, yawShuttle + halfH * 0.58);
    desiredYaw = THREE.MathUtils.clamp(desiredYaw, -0.95, 0.95);

    const buildQuatFromYawPitch = (yaw: number, pitch: number, pos: THREE.Vector3): THREE.Quaternion => {
      const lookDir = new THREE.Vector3(
        Math.sin(yaw) * Math.cos(pitch),
        Math.sin(pitch),
        -Math.cos(yaw) * Math.cos(pitch)
      );
      const m = new THREE.Matrix4().lookAt(pos, pos.clone().add(lookDir), THREE.Object3D.DEFAULT_UP);
      return new THREE.Quaternion().setFromRotationMatrix(m);
    };

    if (!this.fpInitialized) {
      this.fpYaw = desiredYaw;
      this.fpPitch = desiredPitch;
      this.fpYawVel = 0;
      this.fpPitchVel = 0;
      this.fpFovBoost = 0;
      this.fpPrevQuat.copy(buildQuatFromYawPitch(this.fpYaw, this.fpPitch, this.currentPos));
      this.fpInitialized = true;
    } else {
      const maxAngSpeed = THREE.MathUtils.degToRad(165);
      const yVelRef = { v: this.fpYawVel };
      const pVelRef = { v: this.fpPitchVel };
      this.fpYaw = CameraRig.smoothDamp(this.fpYaw, desiredYaw, yVelRef, 0.12, maxAngSpeed, safeDt);
      this.fpPitch = CameraRig.smoothDamp(this.fpPitch, desiredPitch, pVelRef, 0.12, maxAngSpeed, safeDt);
      this.fpYawVel = yVelRef.v;
      this.fpPitchVel = pVelRef.v;
    }

    // Apply tiny clamped shake within head radius
    const renderPos = this.currentPos.clone();
    if (this.shakeIntensity > 0.002) {
      const amp = Math.min(0.012, this.shakeIntensity * 0.18);
      renderPos.x += (Math.random() - 0.5) * amp;
      renderPos.y += (Math.random() - 0.5) * amp;
      this.shakeIntensity *= Math.exp(-16 * safeDt);
    } else {
      this.shakeIntensity = 0;
    }

    let finalQuat = buildQuatFromYawPitch(this.fpYaw, this.fpPitch, renderPos);

    // Hard 3D angular speed cap (~168 deg/s) prevents any single-frame camera whip
    const maxStep = Math.min(THREE.MathUtils.degToRad(168) * safeDt, THREE.MathUtils.degToRad(6.5));
    const stepAngle = this.fpPrevQuat.angleTo(finalQuat);
    if (stepAngle > maxStep && stepAngle > 1e-6) {
      finalQuat = this.fpPrevQuat.clone().slerp(finalQuat, maxStep / stepAngle);
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(finalQuat).normalize();
      this.fpPitch = Math.asin(THREE.MathUtils.clamp(fwd.y, -0.999, 0.999));
      this.fpYaw = Math.atan2(fwd.x, -fwd.z);
      this.fpYawVel *= 0.5;
      this.fpPitchVel *= 0.5;
    }

    this.camera.position.copy(renderPos);
    this.camera.quaternion.copy(finalQuat);
    this.fpPrevQuat.copy(finalQuat);
    this.currentLook.copy(renderPos).add(new THREE.Vector3(0, 0, -8).applyQuaternion(finalQuat));
    this.camera.updateMatrixWorld(true);

    // 3. Soft dynamic FOV boost (max +6 deg) instead of hard-pulling camera rotation when shuttle nears frame edge
    const ndc = shuttlePos.clone().project(this.camera);
    const maxEdge = Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
    const desiredBoost =
      ndc.z < -1 || ndc.z > 1
        ? 6
        : maxEdge > 0.70
          ? THREE.MathUtils.clamp((maxEdge - 0.70) * 24, 0, 6)
          : 0;
    this.fpFovBoost = THREE.MathUtils.lerp(this.fpFovBoost, desiredBoost, 1 - Math.exp(-8 * safeDt));
    this.setFov(baseFov + this.fpFovBoost);
  }

  private setFov(fov: number): void {
    if (Math.abs(this.camera.fov - fov) < 0.01) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private setNear(near: number): void {
    if (Math.abs(this.camera.near - near) < 0.001) return;
    this.camera.near = near;
    this.camera.updateProjectionMatrix();
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    const portrait = aspect < 1;
    if (this.preset === 'first_person') {
      this.camera.fov = portrait ? 84 : 74;
    } else if (this.preset === 'immersive') {
      this.camera.fov = portrait ? 72 : 62;
    } else {
      this.camera.fov = portrait ? 58 : 48;
    }
    this.camera.updateProjectionMatrix();
  }
}
