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

  private currentPos = new THREE.Vector3(0, 6.1, 14.3);
  private currentLook = new THREE.Vector3(0, 1.1, 0.2);
  private shakeIntensity = 0;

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

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    shuttlePos: THREE.Vector3,
    isTitleDemo = false,
    jumpOffset = 0
  ): void {
    if (this.hawkEyeActive) {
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
      this.updateFirstPerson(dt, playerPos, shuttlePos, jumpOffset);
      return;
    }

    this.setNear(0.15);

    if (this.preset === 'immersive' && !isTitleDemo) {
      this.updateImmersive(dt, playerPos, shuttlePos);
      return;
    }
    this.setFov(this.camera.aspect < 1 ? 58 : 48);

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
      const baseZ = Math.max(12.1, playerPos.z + 8.2);
      desiredPos = new THREE.Vector3(
        playerPos.x * 0.48,
        4.0 + highLift * 0.24,
        (baseZ + highLift * 0.62) * portraitScale
      );
      desiredLook = new THREE.Vector3(
        THREE.MathUtils.lerp(playerPos.x, shuttlePos.x, 0.34),
        0.92 + highLift * 0.14,
        0.35 + highLift * 0.08
      );
    } else if (this.preset === 'standard') {
      const baseZ = Math.max(12.8, playerPos.z + 9.0);
      desiredPos = new THREE.Vector3(
        playerPos.x * 0.36,
        4.75 + highLift * 0.22,
        (baseZ + highLift * 0.58) * portraitScale
      );
      desiredLook = new THREE.Vector3(
        THREE.MathUtils.lerp(playerPos.x * 0.3, shuttlePos.x * 0.24, 0.5),
        1.05 + highLift * 0.15,
        0.15 + highLift * 0.08
      );
    } else {
      // DEFAULT: Pure Badminton elevated wide tactical perspective!
      // Both baselines (including player's own +6.70m), both athletes, net, and 8m high clears stay visible!
      desiredPos = new THREE.Vector3(
        playerPos.x * 0.22,
        6.1 + highLift * 0.22,
        (14.3 + highLift * 0.58) * portraitScale
      );
      desiredLook = new THREE.Vector3(
        shuttlePos.x * 0.14,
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

  /** Shoulder-height chase camera: stays with the athlete and tilts up with the shuttle. */
  private updateImmersive(dt: number, playerPos: THREE.Vector3, shuttlePos: THREE.Vector3): void {
    const portrait = this.camera.aspect < 1;
    const back = portrait ? 3.9 : 3.3;
    const side = portrait ? 0.35 : 0.75;
    const desiredPos = new THREE.Vector3(playerPos.x * 0.92 + side, portrait ? 2.3 : 2.05, playerPos.z + back);

    // Rest view: across the net at the opponent. High shuttle: tilt up towards it.
    const rest = new THREE.Vector3(playerPos.x * 0.45 + shuttlePos.x * 0.12, 1.35, -2.2);
    const lift = THREE.MathUtils.smoothstep(shuttlePos.y, 2.6, 6.2);
    const pitchRest = Math.atan2(rest.y - desiredPos.y, desiredPos.z - rest.z);
    const dz = Math.max(0.9, desiredPos.z - shuttlePos.z);
    const pitchShuttle = Math.atan2(shuttlePos.y - desiredPos.y, dz);
    const halfV = THREE.MathUtils.degToRad(this.camera.fov / 2);
    // Keep the shuttle in the upper part of the frame, never past it
    const pitchNeeded = pitchShuttle - halfV * 0.66;
    const pitch = Math.min(0.95, Math.max(pitchRest + lift * 0.1, pitchNeeded));
    const yaw = Math.atan2(rest.x - desiredPos.x, desiredPos.z - rest.z) * (1 - lift * 0.5)
      + Math.atan2(shuttlePos.x - desiredPos.x, Math.max(2.2, dz)) * lift * 0.5;
    const D = 8;
    const desiredLook = new THREE.Vector3(
      desiredPos.x + Math.sin(yaw) * Math.cos(pitch) * D,
      desiredPos.y + Math.sin(pitch) * D,
      desiredPos.z - Math.cos(yaw) * Math.cos(pitch) * D
    );

    this.currentPos.lerp(desiredPos, 1 - Math.exp(-9 * dt));
    this.currentLook.lerp(desiredLook, 1 - Math.exp(-11 * dt));
    this.setFov(portrait ? 72 : 62);
    this.camera.position.copy(this.currentPos);
    if (this.shakeIntensity > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity * 0.6;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.6;
      this.shakeIntensity *= Math.exp(-16 * dt);
    } else {
      this.shakeIntensity = 0;
    }
    this.camera.lookAt(this.currentLook);
  }

  /** First-person eye view showing own hands/racket and keeping the shuttle framed at all heights. */
  private updateFirstPerson(
    dt: number,
    playerPos: THREE.Vector3,
    shuttlePos: THREE.Vector3,
    jumpOffset: number
  ): void {
    const portrait = this.camera.aspect < 1;
    this.setFov(portrait ? 84 : 74);
    this.setNear(0.05);

    const eyeY = 1.54 + Math.max(0, jumpOffset);
    // Smoothly pull back only as the shuttle arcs overhead (no hard threshold snap)
    const highBlend = THREE.MathUtils.smoothstep(shuttlePos.y, 2.0, 3.8);
    const overheadPull =
      highBlend * THREE.MathUtils.clamp((shuttlePos.z - (playerPos.z - 0.6)) * 0.55, 0, 0.55);
    const desiredPos = new THREE.Vector3(playerPos.x, eyeY, playerPos.z - 0.12 + overheadPull);

    const restX = playerPos.x * 0.45 + shuttlePos.x * 0.25;
    const restY = 1.32;
    const restZ = -2.6;
    const pitchRest = Math.atan2(restY - desiredPos.y, desiredPos.z - restZ);
    const yawRest = Math.atan2(restX - desiredPos.x, desiredPos.z - restZ);

    const dx = shuttlePos.x - desiredPos.x;
    const dy = shuttlePos.y - desiredPos.y;
    const dz = Math.max(0.45, desiredPos.z - shuttlePos.z);
    const pitchShuttle = Math.atan2(dy, Math.hypot(dx, dz));
    const yawShuttle = Math.atan2(dx, dz);

    const halfV = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const halfH = Math.atan(Math.tan(halfV) * this.camera.aspect);

    const highLift = THREE.MathUtils.smoothstep(shuttlePos.y, 1.9, 5.2);
    let pitch = THREE.MathUtils.lerp(pitchRest, pitchShuttle, 0.35 + highLift * 0.55);
    pitch = THREE.MathUtils.clamp(pitch, pitchShuttle - halfV * 0.62, pitchShuttle + halfV * 0.62);
    pitch = THREE.MathUtils.clamp(pitch, -0.45, 1.36);

    let yaw = THREE.MathUtils.lerp(yawRest, yawShuttle, 0.4 + highLift * 0.35);
    yaw = THREE.MathUtils.clamp(yaw, yawShuttle - halfH * 0.62, yawShuttle + halfH * 0.62);

    const D = 8;
    const desiredLook = new THREE.Vector3(
      desiredPos.x + Math.sin(yaw) * Math.cos(pitch) * D,
      desiredPos.y + Math.sin(pitch) * D,
      desiredPos.z - Math.cos(yaw) * Math.cos(pitch) * D
    );

    this.currentPos.lerp(desiredPos, 1 - Math.exp(-18 * dt));
    this.currentLook.lerp(desiredLook, 1 - Math.exp(-15 * dt));

    this.camera.position.copy(this.currentPos);
    if (this.shakeIntensity > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity * 0.35;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.35;
      this.shakeIntensity *= Math.exp(-16 * dt);
    } else {
      this.shakeIntensity = 0;
    }

    this.camera.lookAt(this.currentLook);
    this.camera.updateMatrixWorld(true);

    // Progressive frustum guard: gently pulls look target so shuttle stays framed without snapping
    const ndc = shuttlePos.clone().project(this.camera);
    const maxEdge = Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
    if (ndc.z > 0.99 || ndc.z < -1 || maxEdge > 0.84) {
      const guardAlpha =
        ndc.z > 0.99 || ndc.z < -1
          ? 0.92
          : THREE.MathUtils.clamp((maxEdge - 0.84) * 6.5, 0.18, 0.92);
      this.currentLook.lerp(shuttlePos, guardAlpha);
      this.camera.lookAt(this.currentLook);
      this.camera.updateMatrixWorld(true);
    }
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
