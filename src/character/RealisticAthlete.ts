import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { HumanRig } from './HumanRig';
import { assetUrl } from '../assets/assetUrl';
import { MocapLayer, type MocapBundle } from './MocapLayer';
import type { HairStyle } from './AthleticMeshBuilder';
import type { BodyTypeId } from '../game/CareerSystem';

/**
 * Realistic athlete body (MakeHuman CC0 assets, generated offline by tools/athlete/gen_athlete.py).
 *
 * The game keeps animating its own lightweight 19-bone HumanRig (gameplay, IK, replays and online
 * sync are untouched). Every frame this class copies the rig's pose onto the realistic skeleton:
 * each mapped bone gets the same root-space rotation change as its HumanRig counterpart, applied on
 * top of a bind-time alignment, and the legs are re-solved with two-bone IK so the feet land
 * exactly where the gameplay feet are.
 */

export interface RealisticAssetBundle {
  gltf: GLTF;
  skins: Record<SkinBase, THREE.Texture>;
  suitNormal: THREE.Texture;
  suitAO: THREE.Texture;
  suitRegions: ImageData;
  meta: AthleteMeta;
}

interface AthleteMeta {
  height: number;
  hem: number;
  suitBoxes: Record<'front' | 'back' | 'sleeve' | 'shorts', number[][]>;
}

type SkinBase = 'young_caucasian_male' | 'young_asian_male' | 'young_african_male';
const SKIN_BASES: SkinBase[] = ['young_caucasian_male', 'young_asian_male', 'young_african_male'];

export interface RealisticKit {
  jerseyMain: string;
  jerseyAccent: string;
  jerseyStripe: string;
  shortsColor: string;
  playerNumber: string;
  playerTag: string;
  shoeAccentHex?: string;
  headbandHex?: string;
}

export interface RealisticLook {
  bodyType: BodyTypeId;
  hairStyle: HairStyle;
  hairHex: string;
  skinHex: string;
}

let bundlePromise: Promise<RealisticAssetBundle> | null = null;
let loadedBundle: RealisticAssetBundle | null = null;

export function getLoadedRealisticBundle(): RealisticAssetBundle | null {
  return loadedBundle;
}

export function loadRealisticAthleteAssets(baseUrl = 'models/athlete/'): Promise<RealisticAssetBundle> {
  if (bundlePromise) return bundlePromise;
  const texLoader = new THREE.TextureLoader();
  const tex = (url: string, srgb: boolean) =>
    new Promise<THREE.Texture>((res, rej) =>
      texLoader.load(
        assetUrl(baseUrl + url),
        (t) => {
          t.flipY = false; // glTF UV convention
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = 4;
          res(t);
        },
        undefined,
        rej,
      ),
    );
  const image = (url: string) =>
    new Promise<ImageData>((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        res(ctx.getImageData(0, 0, c.width, c.height));
      };
      img.onerror = rej;
      img.src = assetUrl(baseUrl + url);
    });
  bundlePromise = (async () => {
    const [gltf, meta, suitNormal, suitAO, suitRegions, ...skinTex] = await Promise.all([
      new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(assetUrl(baseUrl + 'athlete.glb')),
      fetch(assetUrl(baseUrl + 'athlete_meta.json')).then((r) => r.json() as Promise<AthleteMeta>),
      tex('suit_normal.webp', false),
      tex('suit_ao.webp', false),
      image('suit_regions.png'),
      ...SKIN_BASES.map((s) => tex(`skins/${s}.webp`, true)),
    ]);
    const skins = {} as Record<SkinBase, THREE.Texture>;
    SKIN_BASES.forEach((s, i) => (skins[s] = skinTex[i]));
    loadedBundle = { gltf, skins, suitNormal, suitAO, suitRegions, meta };
    return loadedBundle;
  })();
  bundlePromise.catch(() => {
    bundlePromise = null;
  });
  return bundlePromise;
}

// ---------------------------------------------------------------------------------------------
// Jersey texture painted into the suit's own UV layout
// ---------------------------------------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

export function paintSuitTexture(bundle: RealisticAssetBundle, kit: RealisticKit): THREE.CanvasTexture {
  const reg = bundle.suitRegions;
  const W = reg.width;
  const H = reg.height;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const out = ctx.createImageData(W, H);
  const main = hexToRgb(kit.jerseyMain);
  const shorts = hexToRgb(kit.shortsColor);
  const src = reg.data;
  const dst = out.data;
  for (let i = 0; i < src.length; i += 4) {
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    let col = main;
    if (r > 128 && g > 128) col = shorts;
    else if (b > 128) col = main;
    dst[i] = col[0];
    dst[i + 1] = col[1];
    dst[i + 2] = col[2];
    dst[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);

  const box = (kind: keyof AthleteMeta['suitBoxes'], idx = 0) => {
    const b = bundle.meta.suitBoxes[kind]?.[idx];
    return b ? { x0: b[0] * W, y0: b[1] * H, x1: b[2] * W, y1: b[3] * H } : null;
  };
  const clipTo = (kind: 'front' | 'back' | 'sleeve' | 'shorts') => {
    // Clip drawing to the region's pixels so graphics never bleed into other UV islands.
    const mask = document.createElement('canvas');
    mask.width = W;
    mask.height = H;
    const mctx = mask.getContext('2d')!;
    const md = mctx.createImageData(W, H);
    for (let i = 0; i < src.length; i += 4) {
      const r = src[i];
      const g = src[i + 1];
      const b = src[i + 2];
      const hit =
        kind === 'shorts' ? r > 128 && g > 128 : kind === 'front' ? r > 128 && g < 128 : kind === 'back' ? g > 128 && r < 128 : b > 128;
      md.data[i + 3] = hit ? 255 : 0;
    }
    mctx.putImageData(md, 0, 0);
    return mask;
  };
  const drawClipped = (kind: 'front' | 'back' | 'sleeve' | 'shorts', paint: (c: CanvasRenderingContext2D) => void) => {
    const layer = document.createElement('canvas');
    layer.width = W;
    layer.height = H;
    const lctx = layer.getContext('2d')!;
    paint(lctx);
    lctx.globalCompositeOperation = 'destination-in';
    lctx.drawImage(clipTo(kind), 0, 0);
    ctx.drawImage(layer, 0, 0);
  };

  const front = box('front');
  const back = box('back');
  // Side panels + diagonal chest graphic (front), side panels (back), sleeve cuffs, shorts side stripes.
  if (front) {
    drawClipped('front', (c) => {
      const w = front.x1 - front.x0;
      const h = front.y1 - front.y0;
      c.fillStyle = kit.jerseyAccent;
      c.fillRect(front.x0, front.y0, w * 0.1, h);
      c.fillRect(front.x1 - w * 0.1, front.y0, w * 0.1, h);
      c.beginPath();
      c.moveTo(front.x0, front.y0 + h * 0.62);
      c.lineTo(front.x1, front.y0 + h * 0.36);
      c.lineTo(front.x1, front.y0 + h * 0.48);
      c.lineTo(front.x0, front.y0 + h * 0.74);
      c.closePath();
      c.fill();
      c.fillStyle = kit.jerseyStripe;
      c.beginPath();
      c.moveTo(front.x0, front.y0 + h * 0.58);
      c.lineTo(front.x1, front.y0 + h * 0.32);
      c.lineTo(front.x1, front.y0 + h * 0.345);
      c.lineTo(front.x0, front.y0 + h * 0.605);
      c.closePath();
      c.fill();
      // small fictional crest on the left chest (wearer's left = image right on the front piece)
      c.fillStyle = kit.jerseyAccent;
      const cx = front.x0 + w * 0.68;
      const cy = front.y0 + h * 0.2;
      c.beginPath();
      c.arc(cx, cy, w * 0.045, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = kit.jerseyStripe;
      c.font = `800 ${Math.round(w * 0.05)}px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('SL', cx, cy + 1);
    });
  }
  if (back) {
    drawClipped('back', (c) => {
      const w = back.x1 - back.x0;
      const h = back.y1 - back.y0;
      c.fillStyle = kit.jerseyAccent;
      c.fillRect(back.x0, back.y0, w * 0.1, h);
      c.fillRect(back.x1 - w * 0.1, back.y0, w * 0.1, h);
      const cx = (back.x0 + back.x1) / 2;
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      c.fillStyle = kit.jerseyAccent;
      c.font = `800 ${Math.round(w * 0.075)}px system-ui, sans-serif`;
      c.fillText(kit.playerTag, cx, back.y0 + h * 0.24);
      c.font = `900 ${Math.round(w * 0.3)}px system-ui, sans-serif`;
      c.lineWidth = w * 0.012;
      c.strokeStyle = kit.jerseyStripe;
      c.strokeText(kit.playerNumber, cx, back.y0 + h * 0.58);
      c.fillText(kit.playerNumber, cx, back.y0 + h * 0.58);
    });
  }
  drawClipped('sleeve', (c) => {
    c.fillStyle = kit.jerseyAccent;
    for (const b of bundle.meta.suitBoxes.sleeve ?? []) {
      const y1 = b[3] * H;
      const y0 = b[1] * H;
      c.fillRect(b[0] * W, y1 - (y1 - y0) * 0.16, (b[2] - b[0]) * W, (y1 - y0) * 0.16);
    }
  });
  drawClipped('shorts', (c) => {
    c.fillStyle = kit.jerseyAccent;
    for (const b of bundle.meta.suitBoxes.shorts ?? []) {
      const x0 = b[0] * W;
      const x1 = b[2] * W;
      const y0 = b[1] * H;
      const y1 = b[3] * H;
      const w = x1 - x0;
      // outer-seam stripes on both edges of each leg piece
      c.fillRect(x0, y0, w * 0.06, y1 - y0);
      c.fillRect(x1 - w * 0.06, y0, w * 0.06, y1 - y0);
    }
  });

  // Fabric weave + bake the cloth's own ambient occlusion so folds read on solid colours.
  const aoImg = bundle.suitAO.image as CanvasImageSource | undefined;
  if (aoImg) {
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(aoImg, 0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------------------------------------
// Retargeting
// ---------------------------------------------------------------------------------------------

type RigBoneKey =
  | 'pelvis'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'upperArmR'
  | 'forearmR'
  | 'wristR'
  | 'upperArmL'
  | 'forearmL'
  | 'handL'
  | 'thighR'
  | 'shinR'
  | 'footR'
  | 'thighL'
  | 'shinL'
  | 'footL';

/** realistic bone -> HumanRig bone whose rotation change it follows (and the child used for its direction). */
const BONE_MAP: Array<{ mh: string; rig: RigBoneKey; mhTip?: string; rigTip?: RigBoneKey }> = [
  { mh: 'pelvis', rig: 'pelvis', mhTip: 'spine_01', rigTip: 'spine' },
  { mh: 'spine_01', rig: 'spine', mhTip: 'spine_02', rigTip: 'chest' },
  { mh: 'spine_02', rig: 'spine' },
  { mh: 'spine_03', rig: 'chest', mhTip: 'neck_01', rigTip: 'neck' },
  { mh: 'clavicle_r', rig: 'chest' },
  { mh: 'clavicle_l', rig: 'chest' },
  { mh: 'neck_01', rig: 'neck', mhTip: 'head', rigTip: 'head' },
  { mh: 'head', rig: 'head' },
  { mh: 'upperarm_r', rig: 'upperArmR', mhTip: 'lowerarm_r', rigTip: 'forearmR' },
  { mh: 'lowerarm_r', rig: 'forearmR', mhTip: 'hand_r', rigTip: 'wristR' },
  { mh: 'hand_r', rig: 'wristR' },
  { mh: 'upperarm_l', rig: 'upperArmL', mhTip: 'lowerarm_l', rigTip: 'forearmL' },
  { mh: 'lowerarm_l', rig: 'forearmL', mhTip: 'hand_l', rigTip: 'handL' },
  { mh: 'hand_l', rig: 'handL' },
  { mh: 'thigh_r', rig: 'thighR', mhTip: 'calf_r', rigTip: 'shinR' },
  { mh: 'calf_r', rig: 'shinR', mhTip: 'foot_r', rigTip: 'footR' },
  { mh: 'foot_r', rig: 'footR' },
  { mh: 'thigh_l', rig: 'thighL', mhTip: 'calf_l', rigTip: 'shinL' },
  { mh: 'calf_l', rig: 'shinL', mhTip: 'foot_l', rigTip: 'footL' },
  { mh: 'foot_l', rig: 'footL' },
];

const FINGERS = ['index', 'middle', 'ring', 'pinky'];

interface MappedBone {
  bone: THREE.Bone;
  rigBone: THREE.Bone;
  /** rig bone's root-space rotation at bind, inverted */
  rigBindInv: THREE.Quaternion;
  /** realistic bone's (aligned) root-space rotation at bind */
  mhBindAligned: THREE.Quaternion;
}

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();

/** Root-space rotation of a HumanRig bone, from local quaternions only (no matrixWorld dependency). */
function rigRootSpaceQuat(bone: THREE.Object3D, rigRoot: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  out.identity();
  let b: THREE.Object3D | null = bone;
  const chain: THREE.Object3D[] = [];
  while (b && b !== rigRoot) {
    chain.push(b);
    b = b.parent;
  }
  for (let i = chain.length - 1; i >= 0; i--) out.multiply(chain[i].quaternion);
  return out;
}

function rigRootSpacePos(bone: THREE.Object3D, rigRoot: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
  // position of bone origin expressed in rigRoot space
  const chain: THREE.Object3D[] = [];
  let b: THREE.Object3D | null = bone;
  while (b && b !== rigRoot) {
    chain.push(b);
    b = b.parent;
  }
  out.set(0, 0, 0);
  for (let i = 0; i < chain.length; i++) {
    const o = chain[i];
    out.multiply(o.scale).applyQuaternion(o.quaternion).add(o.position);
  }
  return out;
}

export class RealisticAthlete {
  public readonly object: THREE.Group;
  /** Meshes shown only in first person (realistic forearms/hands + sleeves). */
  private readonly fpMeshes: THREE.SkinnedMesh[] = [];
  private readonly fullMeshes: THREE.Object3D[] = [];
  /** eyes / brows / lashes: hidden in first person (hair is handled per style). */
  private readonly headOnlyMeshes: THREE.Object3D[] = [];
  private readonly hairMeshes = new Map<string, THREE.SkinnedMesh>();
  private readonly morphMeshes: THREE.SkinnedMesh[] = [];
  private readonly bones = new Map<string, THREE.Bone>();
  /** glTF rest transform of every bone (captured before any posing) */
  private readonly restPose = new Map<THREE.Bone, [THREE.Vector3, THREE.Quaternion]>();
  private readonly mapped: MappedBone[] = [];
  private readonly bodyMat: THREE.MeshStandardMaterial;
  private readonly suitMat: THREE.MeshStandardMaterial;
  private readonly hairMat: THREE.MeshStandardMaterial[] = [];
  private readonly baseQuat = new THREE.Quaternion();
  private readonly mhPelvisBindPos = new THREE.Vector3();
  private readonly rigPelvisBindPos = new THREE.Vector3();
  private readonly scale: number;
  /** Two-bone chains re-solved every frame so realistic ankles / wrists sit on the gameplay joints. */
  private readonly chains: Array<{
    upper: THREE.Bone;
    lower: THREE.Bone;
    end: THREE.Bone;
    rigEnd: THREE.Bone;
    rigMid: THREE.Bone;
    l1: number;
    l2: number;
  }> = [];
  private firstPerson = false;
  private look: RealisticLook | null = null;
  private kitKey = '';

  constructor(
    private readonly bundle: RealisticAssetBundle,
    private readonly rig: HumanRig,
    kit: RealisticKit,
    look: RealisticLook,
  ) {
    const scene = cloneSkinned(bundle.gltf.scene) as THREE.Group;
    this.object = new THREE.Group();
    this.object.name = 'realistic-athlete';
    // glTF athlete faces +Z with its right side on -X; the HumanRig faces -Z with its right on +X.
    this.object.rotation.y = Math.PI;
    this.object.add(scene);

    scene.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        this.bones.set(o.name, o as THREE.Bone);
        this.restPose.set(o as THREE.Bone, [o.position.clone(), o.quaternion.clone()]);
      }
    });

    this.bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.56, metalness: 0, color: 0xffffff });
    this.suitMat = new THREE.MeshStandardMaterial({
      roughness: 0.78,
      metalness: 0,
      normalMap: bundle.suitNormal,
      normalScale: new THREE.Vector2(0.9, 0.9),
      side: THREE.DoubleSide,
    });

    scene.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      const name = m.name || m.parent?.name || '';
      const meshName = this.meshName(m);
      if (meshName === 'body' || meshName === 'fp_arms_body') m.material = this.bodyMat;
      else if (meshName === 'suit' || meshName === 'fp_arms_suit') m.material = this.suitMat;
      else {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        if (meshName.startsWith('hair_') || meshName === 'brows' || meshName === 'lashes') {
          mat.transparent = false;
          mat.alphaTest = 0.45;
          mat.depthWrite = true;
          mat.side = THREE.DoubleSide;
          mat.roughness = 0.7;
          if (meshName.startsWith('hair_')) this.hairMat.push(mat);
        }
        if (meshName === 'eyes') {
          mat.transparent = false;
          mat.roughness = 0.15;
          m.castShadow = false;
        }
        if (meshName === 'shoes') mat.roughness = 0.6;
        m.material = mat;
      }
      if (meshName === 'eyes' || meshName === 'brows' || meshName === 'lashes') this.headOnlyMeshes.push(m);
      if (meshName.startsWith('fp_arms')) {
        this.fpMeshes.push(m);
        m.visible = false;
        m.castShadow = false;
      } else {
        this.fullMeshes.push(m);
      }
      if (meshName.startsWith('hair_')) this.hairMeshes.set(meshName.slice(5), m);
      if (m.morphTargetDictionary && ('lean' in m.morphTargetDictionary || 'sturdy' in m.morphTargetDictionary)) {
        this.morphMeshes.push(m);
      }
      void name;
    });

    // Scale so the realistic legs (hip -> ankle) match the gameplay legs exactly.
    scene.updateMatrixWorld(true);
    const mhLeg =
      this.bonePos('thigh_r').distanceTo(this.bonePos('calf_r')) + this.bonePos('calf_r').distanceTo(this.bonePos('foot_r'));
    const rigLeg = rig.thighLen + rig.shinLen;
    this.scale = rigLeg / mhLeg;
    this.object.scale.setScalar(this.scale);
    // Put the realistic pelvis on the gameplay pelvis height.
    this.object.updateMatrixWorld(true);
    const mhPelvisY = this.bonePos('pelvis').y * this.scale;
    this.object.position.y = rig.hipOffsetY - mhPelvisY;
    this.object.updateMatrixWorld(true);

    this.bindRetarget();
    this.applyLook(look);
    this.applyKit(kit);
    this.setGrip();
  }

  private meshName(m: THREE.Object3D): string {
    // GLTFLoader names a skinned mesh after its node; multi-primitive meshes sit under a group.
    const n = m.name;
    return n.replace(/_\d+$/, '');
  }

  /** Bind-pose position of a realistic bone in the glTF scene space (unscaled, before our rotation). */
  private bonePos(name: string): THREE.Vector3 {
    const b = this.bones.get(name);
    if (!b) throw new Error(`Realistic athlete is missing bone ${name}`);
    const p = b.getWorldPosition(new THREE.Vector3());
    // remove our wrapper transform (identity at the time this is first called)
    return this.object.worldToLocal(p);
  }

  /** Rotation of a realistic bone expressed in the HumanRig root space. */
  private mhRootQuat(bone: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
    const chain: THREE.Object3D[] = [];
    let b: THREE.Object3D | null = bone;
    while (b && b !== this.object) {
      chain.push(b);
      b = b.parent;
    }
    out.copy(this.object.quaternion);
    for (let i = chain.length - 1; i >= 0; i--) out.multiply(chain[i].quaternion);
    return out;
  }

  private mhRootPos(bone: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
    const chain: THREE.Object3D[] = [];
    let b: THREE.Object3D | null = bone;
    while (b && b !== this.object) {
      chain.push(b);
      b = b.parent;
    }
    out.set(0, 0, 0);
    for (let i = 0; i < chain.length; i++) {
      const o = chain[i];
      out.multiply(o.scale).applyQuaternion(o.quaternion).add(o.position);
    }
    return out.multiply(this.object.scale).applyQuaternion(this.object.quaternion).add(this.object.position);
  }

  private bindRetarget(): void {
    const rig = this.rig;
    const rigRoot = rig.root;
    const rigBones = rig as unknown as Record<RigBoneKey, THREE.Bone>;
    // The rig must be in bind pose here: snapshot its rest pose and restore afterwards.
    const saved = new Map<THREE.Object3D, [THREE.Vector3, THREE.Quaternion]>();
    rig.skeleton.bones.forEach((b) => saved.set(b, [b.position.clone(), b.quaternion.clone()]));
    rig.skeleton.pose();
    // pose() writes the bind world matrix into the root bone's local matrix (rig root is identity at
    // construction), so local position/quaternion now hold the bind pose.
    for (const b of rig.skeleton.bones) b.matrix.decompose(b.position, b.quaternion, b.scale);

    const parent = this.bones.get('pelvis')!.parent!;
    this.mhRootQuat(parent, this.baseQuat);

    for (const entry of BONE_MAP) {
      const bone = this.bones.get(entry.mh);
      const rigBone = rigBones[entry.rig];
      if (!bone || !rigBone) continue;
      const rigBind = rigRootSpaceQuat(rigBone, rigRoot, new THREE.Quaternion());
      const mhBind = this.mhRootQuat(bone, new THREE.Quaternion());
      const align = new THREE.Quaternion();
      if (entry.mhTip && entry.rigTip) {
        const mhDir = this.mhRootPos(this.bones.get(entry.mhTip)!, new THREE.Vector3())
          .sub(this.mhRootPos(bone, new THREE.Vector3()))
          .normalize();
        const rigDir = rigRootSpacePos(rigBones[entry.rigTip], rigRoot, new THREE.Vector3())
          .sub(rigRootSpacePos(rigBone, rigRoot, new THREE.Vector3()))
          .normalize();
        align.setFromUnitVectors(mhDir, rigDir);
      } else {
        // follow the alignment of the parent mapping so children keep their natural offset
        const prev = this.mapped.find((m) => m.rigBone === rigBone) ?? this.mapped[this.mapped.length - 1];
        if (prev) {
          const prevBind = this.mhRootQuat(prev.bone, new THREE.Quaternion());
          align.copy(prev.mhBindAligned).multiply(prevBind.invert());
        }
      }
      this.mapped.push({
        bone,
        rigBone,
        rigBindInv: rigBind.clone().invert(),
        mhBindAligned: align.multiply(mhBind),
      });
    }

    rigRootSpacePos(rig.pelvis, rigRoot, this.rigPelvisBindPos);
    this.mhPelvisBindPos.copy(this.bones.get('pelvis')!.position);

    const chain = (u: string, l: string, e: string, rigEnd: THREE.Bone, rigMid: THREE.Bone) => {
      const upper = this.bones.get(u)!;
      const lower = this.bones.get(l)!;
      const end = this.bones.get(e)!;
      const pu = this.mhRootPos(upper, new THREE.Vector3());
      const pl = this.mhRootPos(lower, new THREE.Vector3());
      const pe = this.mhRootPos(end, new THREE.Vector3());
      this.chains.push({ upper, lower, end, rigEnd, rigMid, l1: pu.distanceTo(pl), l2: pl.distanceTo(pe) });
    };
    chain('thigh_r', 'calf_r', 'foot_r', rig.footR, rig.shinR);
    chain('thigh_l', 'calf_l', 'foot_l', rig.footL, rig.shinL);
    chain('upperarm_r', 'lowerarm_r', 'hand_r', rig.wristR, rig.forearmR);
    chain('upperarm_l', 'lowerarm_l', 'hand_l', rig.handL, rig.forearmL);

    rig.skeleton.bones.forEach((b) => {
      const s = saved.get(b)!;
      b.position.copy(s[0]);
      b.quaternion.copy(s[1]);
    });
  }

  /** Copy the HumanRig pose onto the realistic skeleton. Call once per rendered frame. */
  // ------------------------------------------------------------------ motion capture
  private mocap: MocapLayer | null = null;
  private mocapMap: Array<{ bone: THREE.Bone; mix: string; mixBindInvRs: THREE.Quaternion; mhBindAligned: THREE.Quaternion }> = [];
  private mocapPelvisBindY = 0;
  private lastSyncMs = 0;
  private lastDriveStamp = 0;
  private staleFrames = 99;
  private racketGrip: THREE.Matrix4 | null = null;
  /** racket-hand orientation (rig-root space) with the racket head up, learned from the ready pose */
  private readyHandQ: THREE.Quaternion | null = null;
  private readonly racketBaseQuat = new THREE.Quaternion();
  public mocapEnabled = true;

  /** realistic bone <- Mixamo bone (and the child used to align bind directions) */
  private static readonly MIXAMO_MAP: Array<[string, string, string?, string?]> = [
    ['pelvis', 'Hips', 'spine_01', 'Spine'],
    ['spine_01', 'Spine', 'spine_02', 'Spine1'],
    ['spine_02', 'Spine1', 'spine_03', 'Spine2'],
    ['spine_03', 'Spine2', 'neck_01', 'Neck'],
    ['neck_01', 'Neck', 'head', 'Head'],
    ['head', 'Head'],
    ['clavicle_r', 'RightShoulder', 'upperarm_r', 'RightArm'],
    ['upperarm_r', 'RightArm', 'lowerarm_r', 'RightForeArm'],
    ['lowerarm_r', 'RightForeArm', 'hand_r', 'RightHand'],
    ['hand_r', 'RightHand', 'middle_01_r', 'RightHandMiddle1'],
    ['clavicle_l', 'LeftShoulder', 'upperarm_l', 'LeftArm'],
    ['upperarm_l', 'LeftArm', 'lowerarm_l', 'LeftForeArm'],
    ['lowerarm_l', 'LeftForeArm', 'hand_l', 'LeftHand'],
    ['hand_l', 'LeftHand', 'middle_01_l', 'LeftHandMiddle1'],
    ['thigh_r', 'RightUpLeg', 'calf_r', 'RightLeg'],
    ['calf_r', 'RightLeg', 'foot_r', 'RightFoot'],
    ['foot_r', 'RightFoot', 'ball_r', 'RightToeBase'],
    ['thigh_l', 'LeftUpLeg', 'calf_l', 'LeftLeg'],
    ['calf_l', 'LeftLeg', 'foot_l', 'LeftFoot'],
    ['foot_l', 'LeftFoot', 'ball_l', 'LeftToeBase'],
  ];

  /** Drive this body from motion-capture clips (falls back to pose copying when the gameplay state is stale). */
  public attachMocap(bundle: MocapBundle): void {
    const layer = new MocapLayer(bundle);
    // Bind alignment, all in the HumanRig root space (Mixamo model space rotated like our wrapper).
    const wrapQ = this.object.quaternion;
    const saved = new Map<THREE.Bone, [THREE.Vector3, THREE.Quaternion]>();
    this.bones.forEach((b) => saved.set(b, [b.position.clone(), b.quaternion.clone()]));
    // realistic bind pose = the glTF rest pose
    this.restPose.forEach(([p, q], b) => {
      b.position.copy(p);
      b.quaternion.copy(q);
    });
    const headBone = this.bones.get('head');
    if (headBone) this.restHeadRootQ = this.mhRootQuat(headBone, new THREE.Quaternion());
    const mixRs = (name: string) => wrapQ.clone().multiply(layer.bindQuat(name));
    const mixPosRs = (name: string) => layer.bindPos(name).applyQuaternion(wrapQ);
    const map: typeof this.mocapMap = [];
    for (const [mh, mix, mhTip, mixTip] of RealisticAthlete.MIXAMO_MAP) {
      const bone = this.bones.get(mh);
      if (!bone || !layer.bone(mix)) continue;
      const mhBind = this.mhRootQuat(bone, new THREE.Quaternion());
      const align = new THREE.Quaternion();
      if (mhTip && mixTip && this.bones.get(mhTip) && layer.bone(mixTip)) {
        const mhDir = this.mhRootPos(this.bones.get(mhTip)!, new THREE.Vector3()).sub(this.mhRootPos(bone, new THREE.Vector3())).normalize();
        const mixDir = mixPosRs(mixTip).sub(mixPosRs(mix)).normalize();
        align.setFromUnitVectors(mhDir, mixDir);
      }
      map.push({ bone, mix, mixBindInvRs: mixRs(mix).invert(), mhBindAligned: align.multiply(mhBind) });
    }
    this.mocapPelvisBindY = this.mhRootPos(this.bones.get('pelvis')!, new THREE.Vector3()).y;
    // restore the live pose
    saved.forEach(([p, q], b) => {
      b.position.copy(p);
      b.quaternion.copy(q);
    });
    this.mocapMap = map;
    this.mocap = layer;
  }

  /** Between-point body language (fist pump, head shake, catching breath, wiping sweat ...). */
  public mocapReaction(clip: string, dur?: number, from?: number, to?: number): void {
    this.mocap?.playReaction(clip, dur, from, to);
  }

  /** diving or getting up from the floor (mocap) */
  public get isDown(): boolean {
    return this.mocap?.isDown ?? false;
  }

  /** Relaxed stance while the rally is not live. */
  public setMocapRelaxed(relaxed: boolean): void {
    if (this.mocap) this.mocap.relaxed = relaxed;
  }

  public hasMocap(): boolean {
    return this.mocap !== null;
  }

  private syncMocap(dt: number): void {
    const layer = this.mocap!;
    layer.update(dt, this.rig.drive);
    const wrapQ = this.object.quaternion;
    const worldQs = new Map<THREE.Object3D, THREE.Quaternion>();
    const q = new THREE.Quaternion();
    for (const m of this.mocapMap) {
      layer.worldQuat(m.mix, q);
      const target = wrapQ.clone().multiply(q).multiply(m.mixBindInvRs).multiply(m.mhBindAligned);
      const p = m.bone.parent!;
      const pq = worldQs.get(p) ?? this.mhRootQuat(p, new THREE.Quaternion());
      m.bone.quaternion.copy(pq.clone().invert().multiply(target));
      worldQs.set(m.bone, target);
    }
    // pelvis height follows the clip (scaled to this body); horizontal stays on the gameplay root
    const hipsY = layer.worldPos('Hips', new THREE.Vector3()).y;
    const pelvis = this.bones.get('pelvis')!;
    pelvis.position.set(this.mhPelvisBindPos.x, this.mhPelvisBindPos.y, this.mhPelvisBindPos.z);
    const ratio = hipsY / Math.max(0.01, layer.hipsBindY);
    // vertical offset in rig-root space, converted into the pelvis' parent space
    let dyRs = (ratio - 1) * this.mocapPelvisBindY;
    // split step: a quick light hop as the opponent strikes (both feet just leave the floor)
    const d = this.rig.drive;
    if (d.action === 'SPLIT_STEP') dyRs += 0.055 * Math.sin(Math.PI * THREE.MathUtils.clamp(d.normT, 0, 1));
    // light bounce on the toes while waiting in the ready stance (not between points, not moving)
    {
      const still = 1 - THREE.MathUtils.smoothstep(Math.hypot(d.localVel.x, d.localVel.z), 0.1, 0.5);
      const w = still * (1 - layer.strokeWeight) * (1 - layer.relaxWeight);
      this.bouncePhase += dt * Math.PI * 2 * 2.1;
      if (w > 0.02) dyRs += 0.011 * w * (0.5 + 0.5 * Math.sin(this.bouncePhase));
    }
    const up = new THREE.Vector3(0, dyRs, 0).applyQuaternion(this.baseQuat.clone().invert()).divideScalar(this.scale);
    pelvis.position.add(up);

    this.trackShuttleWithHead(layer, dt);
    this.handsOnKnees(layer, dt);

    // Badminton ready position: between strokes keep the racket up in front of the chest
    // (mocap stances are generic athletic poses with the hands low).
    const readyW = (1 - layer.strokeWeight) * 0.92 * (1 - 0.8 * layer.relaxWeight);
    if (readyW > 0.02 && this.readyHandQ) {
      const c = this.chains.find((ch) => ch.upper.name === 'upperarm_r');
      if (c) {
        const chest = this.mhRootPos(this.bones.get('neck_01')!, new THREE.Vector3());
        const sway = Math.sin(performance.now() * 0.0021) * 0.012;
        // racket hand a little below chest height, in front of the body and slightly to the racket side
        const readyHand = chest.clone().add(new THREE.Vector3(0.3, -0.36 + sway, -0.32));
        // serving: racket held low beside the hip, cocked back, ready to swing through
        if (this.serveW > 0.02) readyHand.lerp(chest.clone().add(new THREE.Vector3(0.36, -0.72, 0.02)), this.serveW);
        const mocapHand = this.mhRootPos(c.end, new THREE.Vector3());
        const want = mocapHand.lerp(readyHand, readyW);
        const pole = chest.clone().add(new THREE.Vector3(0.6, -0.7, 0.15));
        const endQ = (worldQs.get(c.end) ?? this.mhRootQuat(c.end, new THREE.Quaternion())).clone().slerp(this.readyHandQ, readyW);
        this.solveTwoBone(c, want, pole, endQ);
        worldQs.set(c.end, endQ);
      }
    }

    // Serving: the free hand holds the shuttle by the feathers in front of the body.
    this.serveW += ((this.serveHoldWorld && layer.strokeWeight < 0.5 ? 1 : 0) - this.serveW) * (1 - Math.exp(-8 * dt));
    if (this.serveW > 0.02 && this.serveHoldWorld) {
      const c = this.chains.find((ch) => ch.upper.name === 'upperarm_l');
      if (c) {
        const hold = this.rig.root.worldToLocal(this.serveHoldWorld.clone()).add(new THREE.Vector3(0, 0.07, 0));
        const mocapHand = this.mhRootPos(c.end, new THREE.Vector3());
        const want = mocapHand.lerp(hold, this.serveW);
        const shoulder = this.mhRootPos(c.upper, new THREE.Vector3());
        const pole = shoulder.add(new THREE.Vector3(-0.35, -0.55, 0.25));
        this.solveTwoBone(c, want, pole, null);
      }
    }

    // Pull the racket hand onto the real contact point around impact (gameplay wrist is IK-solved there).
    if (layer.contactBlend > 0.02) {
      const c = this.chains.find((ch) => ch.upper.name === 'upperarm_r');
      if (c) {
        const mocapHand = this.mhRootPos(c.end, new THREE.Vector3());
        const gameWrist = rigRootSpacePos(this.rig.wristR, this.rig.root, new THREE.Vector3());
        const want = mocapHand.lerp(gameWrist, Math.min(1, layer.contactBlend * 1.15));
        const elbow = this.mhRootPos(c.lower, new THREE.Vector3());
        this.solveTwoBone(c, want, elbow, worldQs.get(c.end) ?? null);
      }
    }
    this.attachRacketToHand();
  }

  /** world position of the held shuttle while this athlete is serving (set by the game), else null */
  public serveHoldWorld: THREE.Vector3 | null = null;
  private serveW = 0;
  private tiredW = 0;
  private bouncePhase = Math.random() * Math.PI * 2;

  /** After a long rally: bend forward and rest both hands on the knees while catching breath. */
  private handsOnKnees(layer: MocapLayer, dt: number): void {
    const goal = layer.reactionActive === 'tired' ? 1 : 0;
    this.tiredW += (goal - this.tiredW) * (1 - Math.exp(-5 * dt));
    if (this.tiredW < 0.02) return;
    const axis = new THREE.Vector3(1, 0, 0);
    for (const name of ['spine_01', 'spine_02', 'spine_03']) {
      const b = this.bones.get(name);
      if (!b || !b.parent) continue;
      const wq = this.mhRootQuat(b, new THREE.Quaternion());
      const bend = new THREE.Quaternion().setFromAxisAngle(axis, -0.27 * this.tiredW);
      const parentQ = this.mhRootQuat(b.parent, new THREE.Quaternion());
      b.quaternion.copy(parentQ.invert().multiply(bend.multiply(wq)));
    }
    for (const side of ['l', 'r'] as const) {
      const c = this.chains.find((ch) => ch.upper.name === `upperarm_${side}`);
      const calf = this.bones.get(`calf_${side}`);
      if (!c || !calf) continue;
      const knee = this.mhRootPos(calf, new THREE.Vector3()).add(new THREE.Vector3(0, 0.1, -0.07));
      const hand = this.mhRootPos(c.end, new THREE.Vector3());
      const shoulder = this.mhRootPos(c.upper, new THREE.Vector3());
      const pole = shoulder.add(new THREE.Vector3(side === 'l' ? -0.45 : 0.45, -0.25, 0.1));
      this.solveTwoBone(c, hand.lerp(knee, this.tiredW), pole, null);
    }
  }

  private headLookW = 0;
  private restHeadRootQ: THREE.Quaternion | null = null;
  private headFwdLocal: THREE.Vector3 | null = null;

  /**
   * Players watch the shuttle: turn neck + head toward it (limited to a natural range). Off during
   * between-point gestures, softer during dives and the get-up.
   */
  private trackShuttleWithHead(layer: MocapLayer, dt: number): void {
    const head = this.bones.get('head');
    const neck = this.bones.get('neck_01');
    const look = this.rig.drive.lookLocal;
    if (!head || !neck) return;
    if (!this.headFwdLocal) {
      // the face points along the athlete's forward (-Z of the rig) in the rest pose
      const restQ = this.restHeadRootQ ?? this.mhRootQuat(head, new THREE.Quaternion());
      this.headFwdLocal = new THREE.Vector3(0, 0, -1).applyQuaternion(restQ.clone().invert());
    }
    const s = layer.activeStroke ?? '';
    const gesture = !!layer.reactionActive && !layer.reactionActive.startsWith('getup');
    const goal = !look || gesture ? 0 : s.startsWith('dive') || s.startsWith('getup') ? 0.35 : s ? 0.6 : 0.85;
    this.headLookW += (goal - this.headLookW) * (1 - Math.exp(-6 * dt));
    if (!look || this.headLookW < 0.02) return;
    const headQ = this.mhRootQuat(head, new THREE.Quaternion());
    const headPos = this.mhRootPos(head, new THREE.Vector3());
    const cur = this.headFwdLocal.clone().applyQuaternion(headQ).normalize();
    const want = look.clone().sub(headPos).normalize();
    // limit: at most ~65 deg away from where the clip already points the face
    const ang = cur.angleTo(want);
    const maxAng = THREE.MathUtils.degToRad(65);
    if (ang > maxAng) want.copy(cur).lerp(want, maxAng / ang).normalize();
    const delta = new THREE.Quaternion().setFromUnitVectors(cur, want);
    const id = new THREE.Quaternion();
    const neckQ = this.mhRootQuat(neck, new THREE.Quaternion());
    const neckWant = id.clone().slerp(delta, 0.4 * this.headLookW).multiply(neckQ);
    const neckParent = this.mhRootQuat(neck.parent!, new THREE.Quaternion());
    neck.quaternion.copy(neckParent.invert().multiply(neckWant));
    const headWant = id.clone().slerp(delta, this.headLookW).multiply(headQ);
    const headParent = this.mhRootQuat(head.parent!, new THREE.Quaternion());
    head.quaternion.copy(headParent.invert().multiply(headWant));
  }

  /** two-bone IK toward `target`, bending toward `poleRootPos`, then restoring the end bone's world rotation */
  private solveTwoBone(
    c: { upper: THREE.Bone; lower: THREE.Bone; end: THREE.Bone; l1: number; l2: number },
    target: THREE.Vector3,
    poleRootPos: THREE.Vector3,
    endWorld: THREE.Quaternion | null,
  ): void {
    const base = this.mhRootPos(c.upper, new THREE.Vector3());
    const toT = target.clone().sub(base);
    let d = toT.length();
    d = Math.min(Math.max(d, Math.abs(c.l1 - c.l2) + 1e-4), c.l1 + c.l2 - 1e-4);
    const dir = toT.normalize();
    const a = (c.l1 * c.l1 - c.l2 * c.l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, c.l1 * c.l1 - a * a));
    const poleDir = poleRootPos.clone().sub(base);
    poleDir.sub(dir.clone().multiplyScalar(poleDir.dot(dir)));
    if (poleDir.lengthSq() < 1e-8) poleDir.set(0, -1, 0);
    poleDir.normalize();
    const mid = base.clone().addScaledVector(dir, a).addScaledVector(poleDir, h);
    const end = base.clone().addScaledVector(dir, d);
    this.aimBone(c.upper, c.lower, mid);
    this.aimBone(c.lower, c.end, end);
    if (endWorld) {
      const pw = this.mhRootQuat(c.end.parent!, new THREE.Quaternion());
      c.end.quaternion.copy(pw.invert().multiply(endWorld));
    }
  }

  /** Racket follows the realistic right hand (grip learned from the pose-copy mode). */
  private attachRacketToHand(): void {
    if (!this.racketGrip) return;
    const pivot = this.rig.racketPivot;
    const hand = this.bones.get('hand_r')!;
    const handM = new THREE.Matrix4().compose(
      this.mhRootPos(hand, new THREE.Vector3()),
      this.mhRootQuat(hand, new THREE.Quaternion()),
      new THREE.Vector3(1, 1, 1),
    );
    const want = handM.multiply(this.racketGrip); // racket pivot in rig-root space
    const wrist = this.rig.wristR;
    const wristM = new THREE.Matrix4().compose(
      rigRootSpacePos(wrist, this.rig.root, new THREE.Vector3()),
      rigRootSpaceQuat(wrist, this.rig.root, new THREE.Quaternion()),
      new THREE.Vector3(1, 1, 1),
    );
    const local = wristM.invert().multiply(want);
    local.decompose(pivot.position, pivot.quaternion, new THREE.Vector3());
  }

  /** Remember how the racket sits in the realistic hand (measured in pose-copy mode). */
  private learnRacketGrip(): void {
    const pivot = this.rig.racketPivot;
    const hand = this.bones.get('hand_r')!;
    const handM = new THREE.Matrix4().compose(
      this.mhRootPos(hand, new THREE.Vector3()),
      this.mhRootQuat(hand, new THREE.Quaternion()),
      new THREE.Vector3(1, 1, 1),
    );
    const pivotM = new THREE.Matrix4().compose(
      rigRootSpacePos(pivot, this.rig.root, new THREE.Vector3()),
      rigRootSpaceQuat(pivot, this.rig.root, new THREE.Quaternion()),
      new THREE.Vector3(1, 1, 1),
    );
    this.racketGrip = handM.invert().multiply(pivotM);
    // Racket long axis and string-face normal, expressed in the hand bone's frame.
    const pivotQ = rigRootSpaceQuat(pivot, this.rig.root, new THREE.Quaternion());
    const pivotP = rigRootSpacePos(pivot, this.rig.root, new THREE.Vector3());
    const headP = rigRootSpacePos(this.rig.racketHeadCenter, this.rig.root, new THREE.Vector3());
    const handQ = this.mhRootQuat(hand, new THREE.Quaternion());
    const handInv = handQ.clone().invert();
    const axisRs = headP.sub(pivotP).normalize();
    const faceRs = new THREE.Vector3(1, 0, 0).applyQuaternion(pivotQ);
    faceRs.sub(axisRs.clone().multiplyScalar(faceRs.dot(axisRs))).normalize();
    const a = axisRs.applyQuaternion(handInv);
    const n = faceRs.applyQuaternion(handInv);
    // Wanted in the ready position: head up and a touch forward / to the racket side, face toward the net.
    const wantAxis = new THREE.Vector3(0.3, 1, -0.28).normalize();
    const wantFace = new THREE.Vector3(0, 0, -1);
    wantFace.sub(wantAxis.clone().multiplyScalar(wantFace.dot(wantAxis))).normalize();
    const basis = (x: THREE.Vector3, y: THREE.Vector3) => new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y));
    const mLocal = basis(a, n);
    const mWant = basis(wantAxis, wantFace);
    this.readyHandQ = new THREE.Quaternion().setFromRotationMatrix(mWant.multiply(mLocal.transpose()));
    this.racketBaseQuat.copy(pivot.quaternion);
  }

  public sync(): void {
    if (!this.object.visible || !this.object.parent) return;
    const now = performance.now();
    const dt = this.lastSyncMs ? Math.min(0.1, Math.max(0, (now - this.lastSyncMs) / 1000)) : 1 / 60;
    this.lastSyncMs = now;
    // Fresh = the gameplay animator updated since the last few rendered frames (replays pose bones directly).
    if (this.rig.drive.stamp !== this.lastDriveStamp) {
      this.lastDriveStamp = this.rig.drive.stamp;
      this.staleFrames = 0;
    } else {
      this.staleFrames++;
    }
    const fresh = this.rig.drive.stamp > 0 && this.staleFrames < 4;
    // First person keeps the gameplay arm placement (tuned to stay clear of the camera).
    if (this.mocap && this.mocapEnabled && fresh && this.racketGrip && !this.firstPerson) {
      this.syncMocap(dt);
      return;
    }
    this.syncFromRig();
    if (!this.racketGrip && this.racketBasePos) this.learnRacketGrip();
  }

  private syncFromRig(): void {
    const rigRoot = this.rig.root;
    const rootQ = new THREE.Quaternion();
    const worldQs = new Map<THREE.Object3D, THREE.Quaternion>();
    const parentQ = (b: THREE.Object3D): THREE.Quaternion => {
      const p = b.parent!;
      const cached = worldQs.get(p);
      if (cached) return cached;
      return this.mhRootQuat(p, new THREE.Quaternion());
    };
    for (const m of this.mapped) {
      // delta = rigNow * rigBind^-1 ; target = delta * mhBindAligned
      rigRootSpaceQuat(m.rigBone, rigRoot, rootQ);
      const target = _q.copy(rootQ).multiply(m.rigBindInv).multiply(m.mhBindAligned);
      const pq = parentQ(m.bone);
      m.bone.quaternion.copy(_q2.copy(pq).invert().multiply(target));
      worldQs.set(m.bone, target.clone());
    }
    // Pelvis translation (crouch, jump, lunge) follows the gameplay pelvis.
    const pelvis = this.bones.get('pelvis')!;
    rigRootSpacePos(this.rig.pelvis, rigRoot, _v).sub(this.rigPelvisBindPos);
    // convert the root-space offset into the pelvis parent's space
    const invParent = _q.copy(this.baseQuat).invert();
    _v.applyQuaternion(invParent).divideScalar(this.scale);
    pelvis.position.copy(this.mhPelvisBindPos).add(_v);

    this.solveChains(worldQs);
    this.seatRacketInFist();
  }

  private racketBasePos: THREE.Vector3 | null = null;
  /** Grip point on the racket, in racketPivot space (handle runs along the tilted local Z). */
  private static readonly GRIP_LOCAL = new THREE.Vector3(0, 0, -0.022).applyAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(44));

  /** Slide the racket (visual only, a few cm) so its handle sits inside the curled realistic fingers. */
  private seatRacketInFist(): void {
    const pivot = this.rig.racketPivot;
    if (!this.racketBasePos) this.racketBasePos = pivot.position.clone();
    pivot.position.copy(this.racketBasePos);
    if (this.racketGrip) pivot.quaternion.copy(this.racketBaseQuat);
    const fist = new THREE.Vector3();
    let n = 0;
    for (const f of FINGERS) {
      for (const seg of ['01', '02']) {
        const b = this.bones.get(`${f}_${seg}_r`);
        if (!b) continue;
        fist.add(this.mhRootPos(b, _v));
        n++;
      }
    }
    if (!n) return;
    fist.divideScalar(n);
    // pull slightly toward the palm (hand bone origin) so the handle is wrapped, not resting on the knuckles
    const hand = this.mhRootPos(this.bones.get('hand_r')!, new THREE.Vector3());
    fist.lerp(hand, 0.18);
    const rigRoot = this.rig.root;
    const wristQ = rigRootSpaceQuat(this.rig.wristR, rigRoot, new THREE.Quaternion());
    const pivotQ = wristQ.clone().multiply(pivot.quaternion);
    const pivotPos = rigRootSpacePos(pivot, rigRoot, new THREE.Vector3());
    const grip = RealisticAthlete.GRIP_LOCAL.clone().applyQuaternion(pivotQ).add(pivotPos);
    const delta = fist.sub(grip).applyQuaternion(wristQ.invert());
    if (delta.length() < 0.12) pivot.position.add(delta);
  }

  /**
   * Two-bone IK so realistic ankles / wrists land exactly on the gameplay joints (the racket hangs off
   * the gameplay wrist); the knee / elbow bends toward the gameplay knee / elbow.
   */
  private solveChains(targets: Map<THREE.Object3D, THREE.Quaternion>): void {
    const rigRoot = this.rig.root;
    for (const c of this.chains) {
      const base = this.mhRootPos(c.upper, new THREE.Vector3());
      const target = rigRootSpacePos(c.rigEnd, rigRoot, new THREE.Vector3());
      const pole = rigRootSpacePos(c.rigMid, rigRoot, new THREE.Vector3());
      const l1 = c.l1;
      const l2 = c.l2;
      const toTarget = _v.copy(target).sub(base);
      let d = toTarget.length();
      d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4);
      const dir = toTarget.normalize();
      const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
      const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
      const poleDir = _v2.copy(pole).sub(base);
      poleDir.sub(_v3.copy(dir).multiplyScalar(poleDir.dot(dir)));
      if (poleDir.lengthSq() < 1e-8) poleDir.set(0, 0, -1);
      poleDir.normalize();
      const mid = new THREE.Vector3().copy(base).addScaledVector(dir, a).addScaledVector(poleDir, h);
      const end = new THREE.Vector3().copy(base).addScaledVector(dir, d);
      this.aimBone(c.upper, c.lower, mid);
      this.aimBone(c.lower, c.end, end);
      // keep the copied hand / foot orientation after its parents moved
      const want = targets.get(c.end);
      if (want) {
        const parentWorld = this.mhRootQuat(c.end.parent!, new THREE.Quaternion());
        c.end.quaternion.copy(parentWorld.invert().multiply(want));
      }
    }
  }

  /** Rotate `bone` (minimal arc, root space) so its child `tip` sits on `targetRootPos`. */
  private aimBone(bone: THREE.Bone, tip: THREE.Bone, targetRootPos: THREE.Vector3): void {
    const origin = this.mhRootPos(bone, new THREE.Vector3());
    const cur = this.mhRootPos(tip, new THREE.Vector3()).sub(origin).normalize();
    const want = targetRootPos.clone().sub(origin).normalize();
    const delta = new THREE.Quaternion().setFromUnitVectors(cur, want);
    const world = this.mhRootQuat(bone, new THREE.Quaternion());
    const newWorld = delta.multiply(world);
    const parentWorld = this.mhRootQuat(bone.parent!, new THREE.Quaternion());
    bone.quaternion.copy(parentWorld.invert().multiply(newWorld));
  }

  /** Curl the racket-hand fingers into a handle grip and relax the left hand. */
  public static gripAxis = new THREE.Vector3(1, 0, 0);
  public static gripSign = 1;
  private setGrip(): void {
    const ax = RealisticAthlete.gripAxis;
    const sg = RealisticAthlete.gripSign;
    const curl = (side: 'r' | 'l', amount: number, thumb: number) => {
      for (const f of FINGERS) {
        for (let seg = 1; seg <= 3; seg++) {
          const b = this.bones.get(`${f}_0${seg}_${side}`);
          if (!b) continue;
          // MakeHuman bones point along local +Y; fingers flex around local X
          b.quaternion.multiply(_q.setFromAxisAngle(ax, sg * amount * (seg === 1 ? 0.9 : 1.1)));
        }
      }
      for (let seg = 2; seg <= 3; seg++) {
        const b = this.bones.get(`thumb_0${seg}_${side}`);
        if (b) b.quaternion.multiply(_q.setFromAxisAngle(ax, sg * thumb));
      }
    };
    curl('r', 1.2, 0.5);
    curl('l', 0.5, 0.25);
  }

  public applyKit(kit: RealisticKit): void {
    const key = JSON.stringify(kit);
    if (key === this.kitKey) return;
    this.kitKey = key;
    const old = this.suitMat.map;
    this.suitMat.map = paintSuitTexture(this.bundle, kit);
    this.suitMat.needsUpdate = true;
    if (old) old.dispose();
  }

  public applyLook(look: RealisticLook): void {
    const prev = this.look;
    this.look = { ...look };
    // body type -> morph targets
    const lean = look.bodyType === 'lean' ? 1 : 0;
    const sturdy = look.bodyType === 'sturdy' ? 1 : 0;
    for (const m of this.morphMeshes) {
      const dict = m.morphTargetDictionary!;
      const infl = m.morphTargetInfluences!;
      if ('lean' in dict) infl[dict.lean] = lean;
      if ('sturdy' in dict) infl[dict.sturdy] = sturdy;
    }
    // hair
    for (const [id, mesh] of this.hairMeshes) mesh.visible = id === look.hairStyle && !this.firstPerson;
    for (const mat of this.hairMat) {
      // Hair textures carry strand detail; tint toward the chosen colour while keeping highlights.
      mat.color.set(look.hairHex).lerp(new THREE.Color(0xffffff), 0.12).multiplyScalar(1.6);
    }
    // skin: pick the closest base texture, then a gentle tint toward the exact tone
    if (!prev || prev.skinHex !== look.skinHex) {
      const c = new THREE.Color(look.skinHex);
      const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      const base: SkinBase = lum > 0.62 ? 'young_caucasian_male' : lum > 0.38 ? 'young_asian_male' : 'young_african_male';
      this.bodyMat.map = this.bundle.skins[base];
      const ref = base === 'young_caucasian_male' ? 0.7 : base === 'young_asian_male' ? 0.55 : 0.3;
      const tint = new THREE.Color(1, 1, 1).lerp(c.clone().multiplyScalar(ref / Math.max(lum, 0.05)), 0.35);
      this.bodyMat.color.copy(tint);
      this.bodyMat.needsUpdate = true;
    }
  }

  /**
   * First person keeps the whole body (so the player sees their own realistic arms, racket hand and
   * legs) but collapses the head bone so the camera never looks out through the face or hair.
   */
  public setFirstPerson(enabled: boolean): void {
    this.firstPerson = enabled;
    for (const m of this.fpMeshes) m.visible = false;
    for (const m of this.headOnlyMeshes) m.visible = !enabled;
    if (this.look) for (const [id, mesh] of this.hairMeshes) mesh.visible = !enabled && id === this.look.hairStyle;
    const head = this.bones.get('head');
    if (head) head.scale.setScalar(enabled ? 0.001 : 1);
    for (const m of this.fullMeshes) if ((m as THREE.SkinnedMesh).isSkinnedMesh) m.castShadow = true;
  }

  public getBone(name: string): THREE.Bone | undefined {
    return this.bones.get(name);
  }

  public dispose(): void {
    this.suitMat.map?.dispose();
    this.suitMat.dispose();
    this.bodyMat.dispose();
    this.object.removeFromParent();
  }
}
