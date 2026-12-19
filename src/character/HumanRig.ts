import * as THREE from 'three';
import { PlayerAppearance } from '../game/CareerSystem';
import {
  AI_PALETTE,
  AthletePalette,
  PLAYER_PALETTE,
  buildArmSkinnedMesh,
  buildAthleticHead,
  buildCourtSneaker,
  buildLegSkinnedMesh,
  buildProBadmintonRacket,
  buildTorsoSkinnedMesh,
  createJerseyTexture,
} from './AthleticMeshBuilder';

export { PLAYER_PALETTE as PLAYER_THEME, AI_PALETTE as AI_THEME };

const TRAIL_SEGMENTS = 14;

let sharedContactShadowTex: THREE.CanvasTexture | null = null;

function getContactShadowTexture(): THREE.CanvasTexture {
  if (sharedContactShadowTex) return sharedContactShadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(4, 10, 20, 0.82)');
  grad.addColorStop(0.35, 'rgba(4, 10, 20, 0.48)');
  grad.addColorStop(0.7, 'rgba(4, 10, 20, 0.14)');
  grad.addColorStop(1.0, 'rgba(4, 10, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedContactShadowTex = tex;
  return tex;
}

/**
 * High-craft SkinnedMesh 3D Badminton Athlete Rig (~1.78m).
 * Local space convention:
 * - -Z = Forward (toward net)
 * - +Y = Up
 * - +X = Character's RIGHT side
 * - -X = Character's LEFT side
 */
export class HumanRig {
  public readonly root = new THREE.Group();

  public readonly pelvis = new THREE.Bone();
  public readonly spine = new THREE.Bone();
  public readonly chest = new THREE.Bone();
  public readonly neck = new THREE.Bone();
  public readonly head = new THREE.Bone();

  public readonly upperArmR = new THREE.Bone();
  public readonly forearmR = new THREE.Bone();
  public readonly wristR = new THREE.Bone();

  public readonly upperArmL = new THREE.Bone();
  public readonly forearmL = new THREE.Bone();
  public readonly handL = new THREE.Bone();

  public readonly hipR = new THREE.Bone();
  public readonly thighR = new THREE.Bone();
  public readonly shinR = new THREE.Bone();
  public readonly footR = new THREE.Bone();

  public readonly hipL = new THREE.Bone();
  public readonly thighL = new THREE.Bone();
  public readonly shinL = new THREE.Bone();
  public readonly footL = new THREE.Bone();

  public readonly racketPivot = new THREE.Group();
  public readonly racketHeadCenter: THREE.Object3D;
  public readonly leftShuttleAnchor = new THREE.Object3D();

  public readonly thighLen = 0.43;
  public readonly shinLen = 0.415;
  public readonly hipOffsetY = 0.94;
  public readonly hipHalfWidth = 0.115;

  private skeleton: THREE.Skeleton;

  // Dynamic racket swing ribbon trail
  public readonly trailMesh: THREE.Mesh;
  private trailPositions: Float32Array;
  private trailHistoryTip: THREE.Vector3[] = [];
  private trailHistoryBase: THREE.Vector3[] = [];
  private racketTipMarker: THREE.Object3D;
  private racketBaseMarker: THREE.Object3D;
  private trailStrength = 0;

  // Ground contact shadow
  public readonly shadowMesh: THREE.Mesh;
  private readonly fpHiddenMeshes: THREE.Object3D[] = [];
  private fpArmSleeveMat: THREE.MeshStandardMaterial | null = null;
  private firstPersonActive = false;
  private basePalette: AthletePalette;
  private matJersey: THREE.MeshStandardMaterial;
  private matBand: THREE.MeshStandardMaterial;
  private headbandMats: THREE.MeshStandardMaterial[] = [];
  private shoeAccentMats: THREE.MeshStandardMaterial[] = [];
  private racketFrameMats: THREE.MeshStandardMaterial[] = [];

  constructor(palette: AthletePalette) {
    this.basePalette = { ...palette };
    // 1. Soft radial contact shadow under feet (subtle grounding without competing with directional shadow)
    const shadowGeo = new THREE.PlaneGeometry(0.86, 0.78);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowMesh.position.y = 0.003;
    this.root.add(this.shadowMesh);

    // 2. Assemble bind-pose Bone Hierarchy (root-space heights match AthleticMeshBuilder rings)
    this.pelvis.position.set(0, this.hipOffsetY, 0); // y = 0.94
    this.root.add(this.pelvis);

    this.spine.position.set(0, 0.08, 0); // y = 1.02
    this.pelvis.add(this.spine);

    this.chest.position.set(0, 0.19, 0); // y = 1.21
    this.spine.add(this.chest);

    this.neck.position.set(0, 0.24, 0); // y = 1.45
    this.chest.add(this.neck);

    this.head.position.set(0, 0.09, 0); // y = 1.54
    this.neck.add(this.head);

    // Right arm (y = 1.41 -> 1.13 -> 0.88)
    this.upperArmR.position.set(0.205, 0.20, 0);
    this.chest.add(this.upperArmR);
    this.forearmR.position.set(0, -0.28, 0);
    this.upperArmR.add(this.forearmR);
    this.wristR.position.set(0, -0.25, 0);
    this.forearmR.add(this.wristR);

    // Left arm
    this.upperArmL.position.set(-0.205, 0.20, 0);
    this.chest.add(this.upperArmL);
    this.forearmL.position.set(0, -0.28, 0);
    this.upperArmL.add(this.forearmL);
    this.handL.position.set(0, -0.25, 0);
    this.forearmL.add(this.handL);

    this.leftShuttleAnchor.position.set(0, -0.06, -0.04);
    this.handL.add(this.leftShuttleAnchor);

    // Right leg (hip y = 0.90 -> knee y = 0.47 -> ankle y = 0.055)
    this.hipR.position.set(this.hipHalfWidth, -0.04, 0);
    this.pelvis.add(this.hipR);
    this.hipR.add(this.thighR);
    this.shinR.position.set(0, -this.thighLen, 0);
    this.thighR.add(this.shinR);
    this.footR.position.set(0, -this.shinLen, 0);
    this.shinR.add(this.footR);

    // Left leg
    this.hipL.position.set(-this.hipHalfWidth, -0.04, 0);
    this.pelvis.add(this.hipL);
    this.hipL.add(this.thighL);
    this.shinL.position.set(0, -this.thighLen, 0);
    this.thighL.add(this.shinL);
    this.footL.position.set(0, -this.shinLen, 0);
    this.shinL.add(this.footL);

    const bones: THREE.Bone[] = [
      this.pelvis,
      this.spine,
      this.chest,
      this.neck,
      this.head,
      this.upperArmR,
      this.forearmR,
      this.wristR,
      this.upperArmL,
      this.forearmL,
      this.handL,
      this.hipR,
      this.thighR,
      this.shinR,
      this.footR,
      this.hipL,
      this.thighL,
      this.shinL,
      this.footL,
    ];

    const boneMap: Record<string, number> = {
      pelvis: 0,
      spine: 1,
      chest: 2,
      neck: 3,
      head: 4,
      upperArmR: 5,
      forearmR: 6,
      wristR: 7,
      upperArmL: 8,
      forearmL: 9,
      handL: 10,
      hipR: 11,
      thighR: 12,
      shinR: 13,
      footR: 14,
      hipL: 15,
      thighL: 16,
      shinL: 17,
      footL: 18,
    };

    // Bind skeleton cleanly in exact bind-pose
    this.root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones);
    this.skeleton.calculateInverses();

    // 3. Shared materials
    const jerseyTex = createJerseyTexture(palette);
    const matJersey = new THREE.MeshStandardMaterial({
      map: jerseyTex,
      roughness: 0.62,
      metalness: 0.04,
    });
    this.matJersey = matJersey;
    const matShorts = new THREE.MeshStandardMaterial({
      color: palette.shortsColor,
      roughness: 0.72,
      metalness: 0.03,
    });
    const matSkin = new THREE.MeshStandardMaterial({
      color: palette.skinHex,
      roughness: 0.58,
      metalness: 0.02,
    });
    const matSock = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.76,
    });
    const matBand = new THREE.MeshStandardMaterial({
      color: palette.headbandHex,
      roughness: 0.5,
    });
    this.matBand = matBand;

    // 4. Attach seamless SkinnedMeshes directly to root
    const matArmSleeve = matJersey.clone();
    this.fpArmSleeveMat = matArmSleeve;
    const torsoMesh = buildTorsoSkinnedMesh(boneMap, palette, matSkin, matShorts, matJersey, this.skeleton);
    const armRMesh = buildArmSkinnedMesh('R', boneMap, matSkin, matArmSleeve, matBand, this.skeleton);
    const armLMesh = buildArmSkinnedMesh('L', boneMap, matSkin, matArmSleeve, matBand, this.skeleton);
    const legRMesh = buildLegSkinnedMesh('R', boneMap, matSkin, matShorts, matSock, this.skeleton);
    const legLMesh = buildLegSkinnedMesh('L', boneMap, matSkin, matShorts, matSock, this.skeleton);
    // Prevent close-up first-person frustum popping on animated SkinnedMeshes
    torsoMesh.frustumCulled = false;
    armRMesh.frustumCulled = false;
    armLMesh.frustumCulled = false;
    legRMesh.frustumCulled = false;
    legLMesh.frustumCulled = false;
    this.root.add(torsoMesh, armRMesh, armLMesh, legRMesh, legLMesh);

    // 5. Rigid anatomical attachments on head, feet, and right hand (racket)
    const headModel = buildAthleticHead(palette, matSkin);
    this.head.add(headModel);

    const sneakerR = buildCourtSneaker(palette);
    const sneakerL = buildCourtSneaker(palette);
    this.footR.add(sneakerR);
    this.footL.add(sneakerL);
    const collectColorMats = (rootObj: THREE.Object3D, targetHex: number, out: THREE.MeshStandardMaterial[]) => {
      rootObj.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh && mesh.material instanceof THREE.MeshStandardMaterial) {
          if (mesh.material.color.getHex() === targetHex) {
            out.push(mesh.material);
          }
        }
      });
    };
    collectColorMats(headModel, palette.headbandHex, this.headbandMats);
    collectColorMats(sneakerR, palette.shoeAccentHex, this.shoeAccentMats);
    collectColorMats(sneakerL, palette.shoeAccentHex, this.shoeAccentMats);

    // Track body meshes hidden only in first-person mode (arms, racket, trail stay visible)
    this.fpHiddenMeshes.push(torsoMesh, legRMesh, legLMesh, headModel, sneakerR, sneakerL, this.shadowMesh);

    this.racketPivot.position.set(0, -0.055, -0.012);
    this.wristR.add(this.racketPivot);
    const racketBuild = buildProBadmintonRacket(palette);
    racketBuild.racketGroup.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.frustumCulled = false;
      }
    });
    this.racketPivot.add(racketBuild.racketGroup);
    collectColorMats(racketBuild.racketGroup, palette.racketFrameHex, this.racketFrameMats);
    this.racketHeadCenter = racketBuild.headCenter;
    this.racketTipMarker = racketBuild.tipMarker;
    this.racketBaseMarker = racketBuild.baseMarker;

    // 6. Dynamic Racket Swing Trail Ribbon (added to scene by GameEngine)
    const vertCount = TRAIL_SEGMENTS * 2;
    this.trailPositions = new Float32Array(vertCount * 3);
    const trailIndices: number[] = [];
    for (let i = 0; i < TRAIL_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      trailIndices.push(a, b, c, b, d, c);
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    trailGeo.setIndex(trailIndices);

    const trailMat = new THREE.MeshBasicMaterial({
      color: palette.trailHex,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.trailMesh = new THREE.Mesh(trailGeo, trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;
  }

  public applyAppearance(appearance: PlayerAppearance): void {
    const newTex = createJerseyTexture({
      ...this.basePalette,
      jerseyMain: appearance.jerseyHex,
    });
    const oldTex = this.matJersey.map;
    this.matJersey.map = newTex;
    this.matJersey.needsUpdate = true;
    if (this.fpArmSleeveMat) {
      this.fpArmSleeveMat.map = newTex;
      this.fpArmSleeveMat.needsUpdate = true;
    }
    if (oldTex && oldTex !== newTex) {
      oldTex.dispose();
    }
    this.matBand.color.set(appearance.headbandHex);
    for (const m of this.headbandMats) m.color.set(appearance.headbandHex);
    for (const m of this.shoeAccentMats) m.color.set(appearance.shoeHex);
    for (const m of this.racketFrameMats) m.color.set(appearance.racketHex);
  }

  public setFirstPersonMode(enabled: boolean): void {
    if (this.firstPersonActive === enabled) return;
    this.firstPersonActive = enabled;
    for (const obj of this.fpHiddenMeshes) {
      obj.visible = !enabled;
    }
    if (this.fpArmSleeveMat) {
      this.fpArmSleeveMat.visible = !enabled;
    }
    if (!enabled) {
      this.resetArmBasePositions();
    }
  }

  public resetArmBasePositions(): void {
    this.upperArmR.position.set(0.205, 0.20, 0);
    this.upperArmL.position.set(-0.205, 0.20, 0);
  }

  public getHeadWorldPos(out = new THREE.Vector3()): THREE.Vector3 {
    return this.head.getWorldPosition(out);
  }

  /** Ensures all visible arm bones stay safely ahead of the camera near plane in first-person mode. */
  public enforceFirstPersonArmsInFront(camera: THREE.Camera, minForwardDist = 0.14): void {
    if (!this.firstPersonActive) return;
    this.resetArmBasePositions();
    this.root.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);

    const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const invChestQuat = new THREE.Quaternion();
    this.chest.getWorldQuaternion(invChestQuat).invert();
    const tmp = new THREE.Vector3();

    const chains: Array<[THREE.Bone, THREE.Bone, THREE.Bone]> = [
      [this.upperArmR, this.forearmR, this.wristR],
      [this.upperArmL, this.forearmL, this.handL],
    ];

    for (const [upper, fore, end] of chains) {
      let maxZ = -Infinity;
      for (const bone of [upper, fore, end]) {
        bone.getWorldPosition(tmp);
        camera.worldToLocal(tmp);
        if (tmp.z > maxZ) maxZ = tmp.z;
      }
      if (maxZ > -minForwardDist) {
        const pushDist = maxZ + minForwardDist;
        const deltaLocal = camFwd.clone().multiplyScalar(pushDist).applyQuaternion(invChestQuat);
        upper.position.add(deltaLocal);
      }
    }
    this.root.updateMatrixWorld(true);
  }

  public isFirstPersonMode(): boolean {
    return this.firstPersonActive;
  }

  public getFirstPersonHiddenObjects(): readonly THREE.Object3D[] {
    return this.fpHiddenMeshes;
  }

  public getRacketHeadWorldPos(): THREE.Vector3 {
    const pos = new THREE.Vector3();
    this.racketHeadCenter.getWorldPosition(pos);
    return pos;
  }

  /**
   * Analytic 2-bone leg IK driving thigh, shin, and foot bones in pelvis space.
   * Ensures knees strictly bend anatomically forward (-Z) and sneakers sit flat on y=0.
   */
  public solveLegIK(
    side: 'L' | 'R',
    footTargetLocalToRoot: THREE.Vector3,
    footPitch = 0,
    footYaw = 0
  ): void {
    const hip = side === 'R' ? this.hipR : this.hipL;
    const thigh = side === 'R' ? this.thighR : this.thighL;
    const shin = side === 'R' ? this.shinR : this.shinL;
    const foot = side === 'R' ? this.footR : this.footL;

    const ankleTargetLocal = footTargetLocalToRoot.clone();
    ankleTargetLocal.y += 0.055;

    this.root.updateMatrixWorld(true);
    const ankleWorld = ankleTargetLocal.clone().applyMatrix4(this.root.matrixWorld);

    const hipWorld = new THREE.Vector3();
    hip.getWorldPosition(hipWorld);

    const pelvisWorldQuat = new THREE.Quaternion();
    this.pelvis.getWorldQuaternion(pelvisWorldQuat);
    const invPelvisQuat = pelvisWorldQuat.clone().invert();

    const toAnklePelvis = ankleWorld.clone().sub(hipWorld).applyQuaternion(invPelvisQuat);

    const L1 = this.thighLen;
    const L2 = this.shinLen;
    const maxReach = (L1 + L2) * 0.992;
    const minReach = 0.14;
    const dist = THREE.MathUtils.clamp(toAnklePelvis.length(), minReach, maxReach);

    const dir = toAnklePelvis.clone().normalize();

    // Knee pole vector strictly forward (-Z) + slight anatomical outward flare
    const poleWorld = new THREE.Vector3(side === 'R' ? 0.20 : -0.20, 0.08, -1.0)
      .normalize()
      .applyQuaternion(this.root.quaternion);
    const polePelvis = poleWorld.applyQuaternion(invPelvisQuat).normalize();

    const bendNormal = new THREE.Vector3().crossVectors(dir, polePelvis);
    if (bendNormal.lengthSq() < 1e-5) {
      bendNormal.set(1, 0, 0);
    } else {
      bendNormal.normalize();
    }
    const forwardInPlane = new THREE.Vector3().crossVectors(bendNormal, dir).normalize();

    const cosAlpha = THREE.MathUtils.clamp(
      (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist),
      -1,
      1
    );
    const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

    const kneeOffset = new THREE.Vector3()
      .addScaledVector(dir, L1 * cosAlpha)
      .addScaledVector(forwardInPlane, L1 * sinAlpha);

    const kneeDir = kneeOffset.clone().normalize();
    const shinDir = toAnklePelvis.clone().sub(kneeOffset).normalize();

    const down = new THREE.Vector3(0, -1, 0);
    const thighQuat = new THREE.Quaternion().setFromUnitVectors(down, kneeDir);
    const shinLocalDir = shinDir.clone().applyQuaternion(thighQuat.clone().invert()).normalize();
    thigh.quaternion.copy(thighQuat);

    const shinQuat = new THREE.Quaternion().setFromUnitVectors(down, shinLocalDir);
    shin.quaternion.copy(shinQuat);

    thigh.updateMatrixWorld(true);
    const shinWorldQuat = new THREE.Quaternion();
    shin.getWorldQuaternion(shinWorldQuat);

    const desiredFootWorldQuat = this.root.quaternion
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(footPitch, footYaw, 0, 'YXZ')));

    foot.quaternion.copy(shinWorldQuat.invert().multiply(desiredFootWorldQuat));
  }

  public updateTrail(dt: number, swingSpeedIntensity: number): void {
    this.trailStrength = THREE.MathUtils.lerp(
      this.trailStrength,
      swingSpeedIntensity,
      1 - Math.exp(-18 * dt)
    );
    if (this.trailStrength < 0.08 && this.trailHistoryTip.length === 0) {
      this.trailMesh.visible = false;
      return;
    }

    const tip = new THREE.Vector3();
    const base = new THREE.Vector3();
    this.racketTipMarker.getWorldPosition(tip);
    this.racketBaseMarker.getWorldPosition(base);

    this.trailHistoryTip.unshift(tip);
    this.trailHistoryBase.unshift(base);
    if (this.trailHistoryTip.length > TRAIL_SEGMENTS) {
      this.trailHistoryTip.pop();
      this.trailHistoryBase.pop();
    }

    if (this.trailHistoryTip.length < 2) return;

    this.trailMesh.visible = true;
    const mat = this.trailMesh.material as THREE.MeshBasicMaterial;
    mat.opacity = Math.min(0.56, this.trailStrength * 0.56);

    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const idx = Math.min(i, this.trailHistoryTip.length - 1);
      const t = this.trailHistoryTip[idx];
      const b = this.trailHistoryBase[idx];
      const ptr = i * 6;
      this.trailPositions[ptr] = t.x;
      this.trailPositions[ptr + 1] = t.y;
      this.trailPositions[ptr + 2] = t.z;
      this.trailPositions[ptr + 3] = b.x;
      this.trailPositions[ptr + 4] = b.y;
      this.trailPositions[ptr + 5] = b.z;
    }
    this.trailMesh.geometry.attributes.position.needsUpdate = true;

    if (swingSpeedIntensity < 0.08 && this.trailStrength < 0.09) {
      this.trailHistoryTip.length = 0;
      this.trailHistoryBase.length = 0;
      this.trailMesh.visible = false;
    }
  }
}
