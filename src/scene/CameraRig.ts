import * as THREE from 'three';

export type CameraPreset = 'pure_wide' | 'standard' | 'pro_close';

export const CAMERA_PRESET_LABELS: Record<CameraPreset, string> = {
  pure_wide: '寬廣轉播',
  standard: '標準背後',
  pro_close: '近距競技',
};

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  public preset: CameraPreset = 'pure_wide';

  private currentPos = new THREE.Vector3(0, 5.5, 12.6);
  private currentLook = new THREE.Vector3(0, 1.35, -0.4);
  private shakeIntensity = 0;

  // Hawk-Eye cinematic close-up override
  private hawkEyeActive = false;
  private hawkEyeTarget = new THREE.Vector3();

  // Training Lab 360-degree Orbit Inspection mode
  public orbitMode = false;
  private orbitAzimuth = 0.55;
  private orbitElevation = 0.28;
  private orbitDistance = 3.2;
  private orbitTarget = new THREE.Vector3(0, 1.05, 3.0);

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(aspect < 1 ? 54 : 44, aspect, 0.1, 90);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public cyclePreset(): CameraPreset {
    const order: CameraPreset[] = ['pure_wide', 'standard', 'pro_close'];
    const next = order[(order.indexOf(this.preset) + 1) % order.length];
    this.preset = next;
    return next;
  }

  public addSmashShake(amount: number): void {
    this.shakeIntensity = Math.min(0.14, this.shakeIntensity + amount);
  }

  public startHawkEyeFocus(impactX: number, impactZ: number): void {
    this.hawkEyeActive = true;
    this.hawkEyeTarget.set(impactX, 0.05, impactZ);
  }

  public stopHawkEyeFocus(): void {
    this.hawkEyeActive = false;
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
    isTitleDemo = false
  ): void {
    if (this.hawkEyeActive) {
      const sideSign = this.hawkEyeTarget.x >= 0 ? 1 : -1;
      const desiredPos = new THREE.Vector3(
        this.hawkEyeTarget.x + sideSign * 1.15,
        0.58,
        this.hawkEyeTarget.z + (this.hawkEyeTarget.z >= 0 ? 1.15 : -1.15)
      );
      const alpha = 1 - Math.exp(-6.5 * dt);
      this.currentPos.lerp(desiredPos, alpha);
      this.currentLook.lerp(this.hawkEyeTarget, alpha);
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    if (this.orbitMode) {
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

    // Dynamic vertical tracking for high clears / lifts so shuttle NEVER leaves top of screen!
    const highLiftOffset = Math.max(0, shuttlePos.y - 3.0);
    const portraitScale = this.camera.aspect < 1 ? 1.26 : 1.0;

    let desiredPos: THREE.Vector3;
    let desiredLook: THREE.Vector3;

    if (isTitleDemo) {
      const t = performance.now() * 0.00018;
      desiredPos = new THREE.Vector3(
        Math.sin(t) * 2.4,
        5.1 + highLiftOffset * 0.12,
        (12.2 + Math.cos(t) * 0.5) * portraitScale
      );
      desiredLook = new THREE.Vector3(shuttlePos.x * 0.2, 1.35 + highLiftOffset * 0.34, -0.5);
    } else if (this.preset === 'pro_close') {
      desiredPos = new THREE.Vector3(
        playerPos.x * 0.56,
        2.7 + highLiftOffset * 0.18,
        Math.max(6.8, playerPos.z + 4.0 + highLiftOffset * 0.25) * portraitScale
      );
      desiredLook = new THREE.Vector3(
        THREE.MathUtils.lerp(playerPos.x, shuttlePos.x, 0.38),
        1.25 + highLiftOffset * 0.45,
        -1.5
      );
    } else if (this.preset === 'standard') {
      const netPushZoom = THREE.MathUtils.clamp((3.4 - playerPos.z) * 0.3, -0.3, 1.0);
      desiredPos = new THREE.Vector3(
        playerPos.x * 0.42,
        3.7 + highLiftOffset * 0.16,
        (Math.max(8.6, playerPos.z + 5.1 - netPushZoom * 0.35) + highLiftOffset * 0.24) * portraitScale
      );
      desiredLook = new THREE.Vector3(
        THREE.MathUtils.lerp(playerPos.x * 0.35, shuttlePos.x * 0.28, 0.5),
        1.3 + highLiftOffset * 0.42,
        -1.2
      );
    } else {
      // DEFAULT: Pure Badminton elevated wide tactical perspective!
      // Both baselines, both athletes, net, and 8m high clears stay clearly visible in frame!
      desiredPos = new THREE.Vector3(
        playerPos.x * 0.24,
        5.55 + highLiftOffset * 0.14,
        (12.6 + highLiftOffset * 0.24) * portraitScale
      );
      desiredLook = new THREE.Vector3(
        shuttlePos.x * 0.14,
        1.35 + highLiftOffset * 0.40,
        -0.45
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

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1 ? 54 : 44;
    this.camera.updateProjectionMatrix();
  }
}
