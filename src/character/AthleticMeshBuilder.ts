import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type HairStyle =
  | 'swept_crop'
  | 'high_ponytail'
  | 'buzz_cut'
  | 'side_part'
  | 'curly_top'
  | 'short_bob';

export const HAIR_STYLE_IDS: HairStyle[] = [
  'swept_crop',
  'high_ponytail',
  'buzz_cut',
  'side_part',
  'curly_top',
  'short_bob',
];

export interface AthletePalette {
  jerseyMain: string;
  jerseyAccent: string;
  jerseyStripe: string;
  shortsColor: string;
  skinHex: number;
  hairHex: number;
  hairStyle: HairStyle;
  headbandHex: number;
  shoeMainHex: number;
  shoeAccentHex: number;
  shoeSoleHex: number;
  racketFrameHex: number;
  racketGripHex: number;
  trailHex: number;
  playerNumber: string;
  playerTag: string;
}

export const PLAYER_PALETTE: AthletePalette = {
  jerseyMain: '#f8fafc',
  jerseyAccent: '#1d4ed8',
  jerseyStripe: '#38bdf8',
  shortsColor: '#0f172a',
  skinHex: 0xdba984,
  hairHex: 0x1a1921,
  hairStyle: 'swept_crop',
  headbandHex: 0x2563eb,
  shoeMainHex: 0xf8fafc,
  shoeAccentHex: 0x2563eb,
  shoeSoleHex: 0xd97706,
  racketFrameHex: 0x0f172a,
  racketGripHex: 0xf8fafc,
  trailHex: 0x60a5fa,
  playerNumber: '01',
  playerTag: 'PRO',
};

export const AI_PALETTE: AthletePalette = {
  jerseyMain: '#dc2626',
  jerseyAccent: '#111827',
  jerseyStripe: '#facc15',
  shortsColor: '#111827',
  skinHex: 0xd59f79,
  hairHex: 0x18181b,
  hairStyle: 'high_ponytail',
  headbandHex: 0xfacc15,
  shoeMainHex: 0x1e293b,
  shoeAccentHex: 0xef4444,
  shoeSoleHex: 0xf59e0b,
  racketFrameHex: 0x111827,
  racketGripHex: 0xfacc15,
  trailHex: 0xf87171,
  playerNumber: '07',
  playerTag: 'RIVAL',
};

export interface LoftRing {
  y: number;
  rx: number;
  rz: number;
  offsetX?: number;
  offsetZ?: number;
  /** Up to 2 bone influences: [boneIdx0, weight0, boneIdx1, weight1] */
  weights: [number, number, number?, number?];
  /** Material index (for multi-material groups) */
  matIndex?: number;
  /** Optional anatomical contour modulation on (rx, rz) as a function of angle theta */
  shape?: (theta: number, rx: number, rz: number) => [number, number];
}

/** Body meshes are parented to the rig root with an identity local transform. */
const IDENTITY_BIND = new THREE.Matrix4();

/**
 * Builds a continuous, smoothly skinned organic mesh by lofting cross-section rings
 * in root-space coordinates. Outward normals are guaranteed for bottom-to-top rings.
 */
export function buildSkinnedLoft(
  rings: LoftRing[],
  radialSegments: number,
  materials: THREE.Material[],
  skeleton: THREE.Skeleton,
  /** Body-type girth: scales cross-section radii only (bone lengths/offsets untouched). */
  radiusScale = 1
): THREE.SkinnedMesh {
  const cols = radialSegments + 1;
  const rows = rings.length;
  const vertCount = rows * cols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const skinIndices = new Uint16Array(vertCount * 4);
  const skinWeights = new Float32Array(vertCount * 4);

  for (let r = 0; r < rows; r++) {
    const ring = rings[r];
    const vCoord = r / Math.max(1, rows - 1);
    const ox = ring.offsetX ?? 0;
    const oz = ring.offsetZ ?? 0;
    const [b0, w0, b1 = 0, w1 = 0] = ring.weights;

    for (let c = 0; c < cols; c++) {
      const uCoord = c / radialSegments;
      const theta = uCoord * Math.PI * 2;
      let rx = ring.rx * radiusScale;
      let rz = ring.rz * radiusScale;
      if (ring.shape) {
        [rx, rz] = ring.shape(theta, rx, rz);
      }

      const vx = ox + Math.cos(theta) * rx;
      const vy = ring.y;
      const vz = oz - Math.sin(theta) * rz;

      const idx = r * cols + c;
      positions[idx * 3] = vx;
      positions[idx * 3 + 1] = vy;
      positions[idx * 3 + 2] = vz;

      uvs[idx * 2] = uCoord;
      uvs[idx * 2 + 1] = vCoord;

      skinIndices[idx * 4] = b0;
      skinIndices[idx * 4 + 1] = b1;
      skinIndices[idx * 4 + 2] = 0;
      skinIndices[idx * 4 + 3] = 0;

      const sum = w0 + w1 || 1;
      skinWeights[idx * 4] = w0 / sum;
      skinWeights[idx * 4 + 1] = w1 / sum;
      skinWeights[idx * 4 + 2] = 0;
      skinWeights[idx * 4 + 3] = 0;
    }
  }

  const geo = new THREE.BufferGeometry();
  const indices: number[] = [];

  for (let r = 0; r < rows - 1; r++) {
    const matIdx = rings[r].matIndex ?? 0;
    const startIdx = indices.length;
    for (let c = 0; c < radialSegments; c++) {
      const a = r * cols + c;
      const b = (r + 1) * cols + c;
      const cIdx = r * cols + (c + 1);
      const d = (r + 1) * cols + (c + 1);
      indices.push(a, cIdx, b, cIdx, d, b);
    }
    const count = indices.length - startIdx;
    geo.addGroup(startIdx, count, matIdx);
  }

  // Merge contiguous groups that share the same materialIndex for fewer draw calls
  const mergedGroups: Array<{ start: number; count: number; materialIndex: number }> = [];
  for (const g of geo.groups) {
    const prev = mergedGroups[mergedGroups.length - 1];
    if (prev && prev.materialIndex === g.materialIndex!) {
      prev.count += g.count;
    } else {
      mergedGroups.push({ start: g.start, count: g.count, materialIndex: g.materialIndex! });
    }
  }
  geo.clearGroups();
  for (const g of mergedGroups) {
    geo.addGroup(g.start, g.count, g.materialIndex);
  }

  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.computeVertexNormals();

  const mesh = new THREE.SkinnedMesh(geo, materials);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Pass the bind matrix explicitly: bind(skeleton) alone makes three.js call
  // skeleton.calculateInverses() from the CURRENT pose, which corrupts the shared
  // skeleton when a body is rebuilt mid-match (posed, rotated rig).
  mesh.bind(skeleton, IDENTITY_BIND);
  return mesh;
}

function normalizeStaticGeo(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.attributes.tangent) g.deleteAttribute('tangent');
  return g.index ? g.toNonIndexed() : g;
}

function addCapsuleSegment(
  parts: THREE.BufferGeometry[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  rTop: number,
  rBottom: number,
  radialSegs = 6
): void {
  const dir = b.clone().sub(a);
  const len = dir.length();
  if (len < 1e-4) return;
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const cyl = new THREE.CylinderGeometry(rTop, rBottom, len, radialSegs, 1);
  cyl.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
  parts.push(normalizeStaticGeo(cyl));
  const cap = new THREE.SphereGeometry(rTop, radialSegs, 5);
  cap.translate(b.x, b.y, b.z);
  parts.push(normalizeStaticGeo(cap));
}

function appendRigidSkinnedParts(
  skinnedMesh: THREE.SkinnedMesh,
  parts: THREE.BufferGeometry[],
  boneIndex: number,
  matIndex: number,
  skeleton: THREE.Skeleton
): void {
  if (parts.length === 0) return;
  const baseGeo = skinnedMesh.geometry.index
    ? skinnedMesh.geometry.toNonIndexed()
    : skinnedMesh.geometry;
  const baseVertCount = baseGeo.attributes.position.count;
  const savedGroups = baseGeo.groups.map((g) => ({
    start: g.start,
    count: g.count,
    materialIndex: g.materialIndex ?? 0,
  }));

  const partsGeo = mergeGeometries(parts.map(normalizeStaticGeo), false);
  const pCount = partsGeo.attributes.position.count;
  const skinIdx = new Uint16Array(pCount * 4);
  const skinWt = new Float32Array(pCount * 4);
  for (let i = 0; i < pCount; i++) {
    skinIdx[i * 4] = boneIndex;
    skinWt[i * 4] = 1;
  }
  partsGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
  partsGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWt, 4));

  const merged = mergeGeometries([baseGeo, partsGeo], false);
  merged.clearGroups();
  for (const g of savedGroups) {
    merged.addGroup(g.start, g.count, g.materialIndex);
  }
  merged.addGroup(baseVertCount, pCount, matIndex);

  baseGeo.dispose();
  partsGeo.dispose();
  skinnedMesh.geometry = merged;
  skinnedMesh.bind(skeleton, IDENTITY_BIND);
}

export function createJerseyTexture(palette: AthletePalette): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Base breathable fabric gradient
  ctx.fillStyle = palette.jerseyMain;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle athletic micro-mesh weave
  ctx.fillStyle = 'rgba(15, 23, 42, 0.035)';
  for (let y = 0; y < 512; y += 6) {
    for (let x = (y % 12 === 0 ? 0 : 3); x < 512; x += 6) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Note on UV theta mapping:
  // theta = 0 -> +X (right side), theta = 0.25 -> -Z (FRONT chest),
  // theta = 0.50 -> -X (left side), theta = 0.75 -> +Z (BACK!).
  const frontU = 0.25 * 512;
  const backU = 0.75 * 512;

  // Dynamic diagonal pro-tour jersey graphics across front chest & sides
  ctx.save();
  ctx.fillStyle = palette.jerseyAccent;
  ctx.beginPath();
  ctx.moveTo(0, 320);
  ctx.lineTo(256, 460);
  ctx.lineTo(256, 395);
  ctx.lineTo(0, 260);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = palette.jerseyStripe;
  ctx.beginPath();
  ctx.moveTo(0, 255);
  ctx.lineTo(256, 388);
  ctx.lineTo(256, 368);
  ctx.lineTo(0, 235);
  ctx.closePath();
  ctx.fill();

  // Side ventilation panels
  ctx.fillStyle = palette.jerseyAccent;
  ctx.fillRect(0, 0, 26, 512);
  ctx.fillRect(242, 0, 30, 512);
  ctx.fillRect(486, 0, 26, 512);
  ctx.restore();

  // Front subtle crest
  ctx.fillStyle = palette.jerseyAccent;
  ctx.fillRect(frontU - 24, 355, 48, 8);
  ctx.fillStyle = palette.jerseyStripe;
  ctx.fillRect(frontU - 14, 344, 28, 6);

  // Back player nameplate & tournament number (drawn flipped vertically since v=0 is bottom, v=1 is top?
  // Wait: CanvasTexture has flipY=true by default, so y=0 in canvas corresponds to v=1 (TOP)!)
  ctx.save();
  ctx.fillStyle = palette.jerseyAccent;
  ctx.font = '800 18px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(palette.playerTag, backU, 155);

  ctx.font = '900 68px system-ui, sans-serif';
  ctx.fillText(palette.playerNumber, backU, 222);
  ctx.restore();

  // Collar trim band at top
  ctx.fillStyle = palette.jerseyAccent;
  ctx.fillRect(0, 50, 512, 16);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function buildTorsoSkinnedMesh(
  boneMap: Record<string, number>,
  palette: AthletePalette,
  matSkin: THREE.Material,
  matShorts: THREE.Material,
  matJersey: THREE.Material,
  skeleton: THREE.Skeleton,
  girth = 1
): THREE.SkinnedMesh {
  const bPelvis = boneMap.pelvis;
  const bSpine = boneMap.spine;
  const bChest = boneMap.chest;
  const bNeck = boneMap.neck;

  // Athletic torso shaping: slightly broader chest/lats, contoured pectorals & back
  const torsoShape = (theta: number, rx: number, rz: number, chestBulk = 1): [number, number] => {
    // sin(theta) > 0 is -Z (FRONT), sin(theta) < 0 is +Z (BACK)
    const front = Math.max(0, Math.sin(theta));
    const back = Math.max(0, -Math.sin(theta));
    const side = Math.abs(Math.cos(theta));
    return [
      rx * (1 + side * 0.04 * chestBulk),
      rz * (1 + front * 0.08 * chestBulk + back * 0.04 * chestBulk),
    ];
  };

  // Continuous rings from shorts bottom (y=0.84) to upper neck (y=1.54)
  const rings: LoftRing[] = [
    // Shorts hip/crotch base
    { y: 0.84, rx: 0.145, rz: 0.125, weights: [bPelvis, 1.0], matIndex: 0 },
    { y: 0.90, rx: 0.165, rz: 0.135, weights: [bPelvis, 1.0], matIndex: 0 },
    { y: 0.958, rx: 0.156, rz: 0.126, weights: [bPelvis, 0.72, bSpine, 0.28], matIndex: 0 },
    // Crisp layered jersey hem thickness step (shared pelvis/spine weights prevent twist clipping)
    { y: 0.972, rx: 0.150, rz: 0.120, weights: [bPelvis, 0.55, bSpine, 0.45], matIndex: 1 },
    { y: 0.977, rx: 0.163, rz: 0.131, weights: [bPelvis, 0.55, bSpine, 0.45], matIndex: 1 },
    { y: 1.005, rx: 0.154, rz: 0.123, weights: [bSpine, 0.65, bPelvis, 0.35], matIndex: 1 },
    { y: 1.055, rx: 0.147, rz: 0.117, weights: [bSpine, 0.88, bPelvis, 0.12], matIndex: 1 },
    { y: 1.115, rx: 0.157, rz: 0.123, weights: [bSpine, 0.58, bChest, 0.42], matIndex: 1, shape: (t, x, z) => torsoShape(t, x, z, 0.45) },
    // Ribcage / Lats / Chest V-taper
    { y: 1.185, rx: 0.177, rz: 0.134, weights: [bChest, 0.78, bSpine, 0.22], matIndex: 1, shape: (t, x, z) => torsoShape(t, x, z, 0.82) },
    { y: 1.27, rx: 0.194, rz: 0.142, weights: [bChest, 1.0], matIndex: 1, shape: (t, x, z) => torsoShape(t, x, z, 1.0) },
    { y: 1.35, rx: 0.205, rz: 0.138, weights: [bChest, 1.0], matIndex: 1, shape: (t, x, z) => torsoShape(t, x, z, 1.0) },
    // Smooth shoulder trapezius into fitted crew-neck collar transition
    { y: 1.404, rx: 0.168, rz: 0.114, weights: [bChest, 0.88, bNeck, 0.12], matIndex: 1 },
    { y: 1.422, rx: 0.096, rz: 0.084, weights: [bChest, 0.62, bNeck, 0.38], matIndex: 1 },
    { y: 1.434, rx: 0.068, rz: 0.066, weights: [bChest, 0.45, bNeck, 0.55], matIndex: 2 },
    // Sculpted neck
    { y: 1.464, rx: 0.058, rz: 0.058, weights: [bNeck, 0.78, bChest, 0.22], matIndex: 2 },
    { y: 1.50, rx: 0.055, rz: 0.055, weights: [bNeck, 0.92, bChest, 0.08], matIndex: 2 },
    { y: 1.54, rx: 0.052, rz: 0.054, weights: [bNeck, 1.0], matIndex: 2 },
  ];

  // Note: palette unused directly here because matJersey already holds the texture
  void palette;
  return buildSkinnedLoft(rings, 22, [matShorts, matJersey, matSkin], skeleton, girth);
}

export function buildArmSkinnedMesh(
  side: 'L' | 'R',
  boneMap: Record<string, number>,
  matSkin: THREE.Material,
  matJersey: THREE.Material,
  matBand: THREE.Material,
  skeleton: THREE.Skeleton,
  girth = 1
): THREE.SkinnedMesh {
  const sSign = side === 'R' ? 1 : -1;
  const cx = sSign * 0.205;
  const bUpper = side === 'R' ? boneMap.upperArmR : boneMap.upperArmL;
  const bForearm = side === 'R' ? boneMap.forearmR : boneMap.forearmL;
  const bWrist = side === 'R' ? boneMap.wristR : boneMap.handL;

  // Arm hangs from shoulder (y = 1.41) down to wrist (y = 0.87) with sculpted rigid-weighted hand below
  // Upper arm length 0.28 -> elbow at y = 1.13; forearm length 0.25 -> wrist at y = 0.88
  const rings: LoftRing[] = [
    // Wrist taper (hand geometry attaches below rigidly to bWrist)
    { y: 0.865, rx: 0.022, rz: 0.026, offsetX: cx, weights: [bWrist, 0.85, bForearm, 0.15], matIndex: 0 },
    { y: 0.88, rx: 0.024, rz: 0.029, offsetX: cx, weights: [bWrist, 0.55, bForearm, 0.45], matIndex: 0 },
    // Wristband
    { y: 0.89, rx: 0.030, rz: 0.031, offsetX: cx, weights: [bForearm, 0.7, bWrist, 0.3], matIndex: 2 },
    { y: 0.935, rx: 0.031, rz: 0.032, offsetX: cx, weights: [bForearm, 0.9, bWrist, 0.1], matIndex: 2 },
    // Forearm flexor/extensor contour
    { y: 0.99, rx: 0.034, rz: 0.036, offsetX: cx, weights: [bForearm, 1.0], matIndex: 0 },
    { y: 1.055, rx: 0.041, rz: 0.042, offsetX: cx, weights: [bForearm, 1.0], matIndex: 0 },
    // Smooth 5-ring Elbow cubic blend (y = 1.13)
    { y: 1.09, rx: 0.040, rz: 0.041, offsetX: cx, weights: [bForearm, 0.88, bUpper, 0.12], matIndex: 0 },
    { y: 1.11, rx: 0.039, rz: 0.040, offsetX: cx, weights: [bForearm, 0.70, bUpper, 0.30], matIndex: 0 },
    { y: 1.13, rx: 0.039, rz: 0.039, offsetX: cx, weights: [bForearm, 0.50, bUpper, 0.50], matIndex: 0 },
    { y: 1.15, rx: 0.040, rz: 0.041, offsetX: cx, weights: [bUpper, 0.70, bForearm, 0.30], matIndex: 0 },
    { y: 1.17, rx: 0.042, rz: 0.044, offsetX: cx, weights: [bUpper, 0.88, bForearm, 0.12], matIndex: 0 },
    // Bicep/Tricep contour
    { y: 1.23, rx: 0.046, rz: 0.049, offsetX: cx, weights: [bUpper, 1.0], matIndex: 0 },
    // Sleeve cuff thickness lip (identical bUpper weights prevent skin-sleeve clipping)
    { y: 1.294, rx: 0.047, rz: 0.050, offsetX: cx, weights: [bUpper, 1.0], matIndex: 0 },
    { y: 1.299, rx: 0.048, rz: 0.051, offsetX: cx, weights: [bUpper, 1.0], matIndex: 1 },
    { y: 1.304, rx: 0.056, rz: 0.058, offsetX: cx, weights: [bUpper, 1.0], matIndex: 1 },
    // Smooth 5-ring Deltoid & shoulder blend into torso
    { y: 1.335, rx: 0.058, rz: 0.059, offsetX: cx - sSign * 0.002, weights: [bUpper, 0.94, boneMap.chest, 0.06], matIndex: 1 },
    { y: 1.365, rx: 0.058, rz: 0.059, offsetX: cx - sSign * 0.007, weights: [bUpper, 0.82, boneMap.chest, 0.18], matIndex: 1 },
    { y: 1.395, rx: 0.055, rz: 0.056, offsetX: cx - sSign * 0.015, weights: [bUpper, 0.62, boneMap.chest, 0.38], matIndex: 1 },
    { y: 1.420, rx: 0.045, rz: 0.047, offsetX: cx - sSign * 0.028, weights: [boneMap.chest, 0.62, bUpper, 0.38], matIndex: 1 },
    { y: 1.442, rx: 0.024, rz: 0.027, offsetX: cx - sSign * 0.048, weights: [boneMap.chest, 0.86, bUpper, 0.14], matIndex: 1 },
  ];

  const armMesh = buildSkinnedLoft(rings, 14, [matSkin, matJersey, matBand], skeleton, girth);

  // Build sculpted hand geometry rigidly weighted to bWrist (0 extra draw calls)
  const handParts: THREE.BufferGeometry[] = [];
  if (side === 'R') {
    // Handle axis & normal derived strictly from racketPivot (0.205, 0.825, -0.012) & gripTilt.x = +44 deg
    const p0 = new THREE.Vector3(0.205, 0.825, -0.012);
    const rad = THREE.MathUtils.degToRad(44);
    const uH = new THREE.Vector3(0, Math.sin(rad), -Math.cos(rad)); // along shaft toward cone
    const uK = new THREE.Vector3(0, Math.cos(rad), Math.sin(rad)); // knuckle-up normal
    const hPt = (dx: number, uk: number, s: number) =>
      p0.clone().addScaledVector(uH, s).addScaledVector(uK, uk).add(new THREE.Vector3(dx, 0, 0));

    // Wrist-to-outer-palm bridge (keeps clear of handle radius 0.015)
    addCapsuleSegment(handParts, new THREE.Vector3(0.205, 0.870, 0.0), hPt(0.023, 0.016, 0.016), 0.012, 0.015, 7);

    // Sculpted back-of-hand / metacarpal palm pad on outer +X side (inner face >= +0.0165)
    const palmBox = new THREE.BoxGeometry(0.013, 0.040, 0.068);
    const palmCenter = hPt(0.0235, 0.002, 0.018);
    const palmRot = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(1, 0, 0),
      uK.clone(),
      uH.clone().negate()
    );
    palmBox.applyMatrix4(palmRot);
    palmBox.translate(palmCenter.x, palmCenter.y, palmCenter.z);
    handParts.push(palmBox);

    // Inner heel / palm base bridge cradling bottom edge outside handle
    addCapsuleSegment(handParts, hPt(0.020, -0.014, 0.012), hPt(0.004, -0.021, 0.016), 0.0085, 0.0095, 6);

    // 4 curled fingers wrapping cleanly around handle perimeter at radial distance >= 0.0215 (> 0.015)
    const fingerSpecs: Array<[number, number]> = [
      [0.046, 0.0062], // Index
      [0.027, 0.0060], // Middle
      [0.008, 0.0056], // Ring
      [-0.011, 0.0051], // Pinky
    ];
    for (const [sOff, rF] of fingerSpecs) {
      const k0 = hPt(0.0225, 0.006, sOff);
      const k1 = hPt(0.0105, -0.0205, sOff + 0.002);
      const k2 = hPt(-0.0155, -0.0175, sOff + 0.004);
      const k3 = hPt(-0.0220, 0.002, sOff + 0.005);
      addCapsuleSegment(handParts, k0, k1, rF, rF * 0.96, 6);
      addCapsuleSegment(handParts, k1, k2, rF * 0.92, rF * 0.88, 6);
      addCapsuleSegment(handParts, k2, k3, rF * 0.82, rF * 0.78, 6);
    }

    // Opposing thumb wrapping over top bevel in athletic V-grip
    const t0 = hPt(0.016, 0.023, 0.008);
    const t1 = hPt(0.004, 0.0235, 0.036);
    const t2 = hPt(-0.014, 0.019, 0.060);
    addCapsuleSegment(handParts, t0, t1, 0.0072, 0.0080, 6);
    addCapsuleSegment(handParts, t1, t2, 0.0062, 0.0070, 6);
  } else {
    // Left Hand (naturally half-open athletic balance hand near leftShuttleAnchor)
    addCapsuleSegment(
      handParts,
      new THREE.Vector3(cx, 0.870, 0.0),
      new THREE.Vector3(cx - 0.002, 0.840, -0.006),
      0.014,
      0.017,
      7
    );

    const lPalm = new THREE.BoxGeometry(0.018, 0.050, 0.052);
    lPalm.translate(cx - 0.002, 0.836, -0.006);
    handParts.push(lPalm);

    // 4 relaxed fanned fingers curving subtly inward (+X)
    const leftFingers: Array<[number, number, number]> = [
      [-0.025, 0.793, 0.0055], // Index
      [-0.009, 0.787, 0.0056], // Middle
      [0.006, 0.791, 0.0053], // Ring
      [0.020, 0.798, 0.0048], // Pinky
    ];
    for (const [zOff, tipY, rF] of leftFingers) {
      const k0 = new THREE.Vector3(cx - 0.002, 0.812, zOff);
      const k1 = new THREE.Vector3(cx + 0.006, (0.812 + tipY) * 0.5, zOff * 1.04 - 0.002);
      const k2 = new THREE.Vector3(cx + 0.014, tipY, zOff * 1.06 - 0.004);
      addCapsuleSegment(handParts, k0, k1, rF, rF * 0.96, 6);
      addCapsuleSegment(handParts, k1, k2, rF * 0.88, rF * 0.82, 6);
    }

    // Relaxed opposing left thumb
    const lt0 = new THREE.Vector3(cx + 0.004, 0.846, -0.028);
    const lt1 = new THREE.Vector3(cx + 0.012, 0.832, -0.039);
    const lt2 = new THREE.Vector3(cx + 0.018, 0.818, -0.044);
    addCapsuleSegment(handParts, lt0, lt1, 0.0068, 0.0075, 6);
    addCapsuleSegment(handParts, lt1, lt2, 0.0058, 0.0064, 6);
  }

  appendRigidSkinnedParts(armMesh, handParts, bWrist, 0, skeleton);
  return armMesh;
}

export function buildLegSkinnedMesh(
  side: 'L' | 'R',
  boneMap: Record<string, number>,
  matSkin: THREE.Material,
  matShorts: THREE.Material,
  matSock: THREE.Material,
  skeleton: THREE.Skeleton,
  girth = 1
): THREE.SkinnedMesh {
  const sSign = side === 'R' ? 1 : -1;
  const cx = sSign * 0.115;
  const bHip = side === 'R' ? boneMap.hipR : boneMap.hipL;
  const bThigh = side === 'R' ? boneMap.thighR : boneMap.thighL;
  const bShin = side === 'R' ? boneMap.shinR : boneMap.shinL;
  const bFoot = side === 'R' ? boneMap.footR : boneMap.footL;

  // Hip bone at y = 0.90; Knee at y = 0.47; Ankle at y = 0.055
  const rings: LoftRing[] = [
    // Ankle tucked inside sneaker collar
    { y: 0.055, rx: 0.036, rz: 0.040, offsetX: cx, weights: [bFoot, 0.65, bShin, 0.35], matIndex: 2 },
    // Crew athletic sock
    { y: 0.12, rx: 0.038, rz: 0.042, offsetX: cx, weights: [bShin, 0.92, bFoot, 0.08], matIndex: 2 },
    { y: 0.175, rx: 0.041, rz: 0.044, offsetX: cx, weights: [bShin, 1.0], matIndex: 2 },
    // Achilles taper -> sculpted calf gastrocnemius
    { y: 0.22, rx: 0.043, rz: 0.047, offsetX: cx, offsetZ: 0.006, weights: [bShin, 1.0], matIndex: 0 },
    { y: 0.31, rx: 0.054, rz: 0.060, offsetX: cx, offsetZ: 0.012, weights: [bShin, 1.0], matIndex: 0 },
    { y: 0.39, rx: 0.053, rz: 0.056, offsetX: cx, offsetZ: 0.005, weights: [bShin, 0.96, bThigh, 0.04], matIndex: 0 },
    // Smooth 7-ring Knee cubic blend (y = 0.47) to prevent pinching under deep lunge flexion
    { y: 0.43, rx: 0.052, rz: 0.054, offsetX: cx, weights: [bShin, 0.88, bThigh, 0.12], matIndex: 0 },
    { y: 0.44, rx: 0.0522, rz: 0.0545, offsetX: cx, weights: [bShin, 0.78, bThigh, 0.22], matIndex: 0 },
    { y: 0.45, rx: 0.052, rz: 0.054, offsetX: cx, weights: [bShin, 0.70, bThigh, 0.30], matIndex: 0 },
    { y: 0.47, rx: 0.053, rz: 0.055, offsetX: cx, weights: [bShin, 0.50, bThigh, 0.50], matIndex: 0 },
    { y: 0.48, rx: 0.054, rz: 0.056, offsetX: cx, weights: [bThigh, 0.62, bShin, 0.38], matIndex: 0 },
    { y: 0.49, rx: 0.055, rz: 0.057, offsetX: cx, weights: [bThigh, 0.70, bShin, 0.30], matIndex: 0 },
    { y: 0.515, rx: 0.058, rz: 0.061, offsetX: cx, weights: [bThigh, 0.88, bShin, 0.12], matIndex: 0 },
    // Sculpted Quadriceps / Hamstring
    { y: 0.59, rx: 0.067, rz: 0.072, offsetX: cx, offsetZ: -0.004, weights: [bThigh, 1.0], matIndex: 0 },
    // Athletic shorts cuff thickness step (identical bThigh weights prevent skin clipping)
    { y: 0.672, rx: 0.074, rz: 0.080, offsetX: cx, offsetZ: -0.003, weights: [bThigh, 1.0], matIndex: 0 },
    { y: 0.676, rx: 0.075, rz: 0.081, offsetX: cx, offsetZ: -0.003, weights: [bThigh, 1.0], matIndex: 1 },
    { y: 0.682, rx: 0.087, rz: 0.091, offsetX: cx, weights: [bThigh, 1.0], matIndex: 1 },
    { y: 0.79, rx: 0.090, rz: 0.096, offsetX: cx, weights: [bThigh, 0.9, bHip, 0.1], matIndex: 1 },
    // Hip-to-shorts overlap ring eliminates crease clipping at deep hip flexion
    { y: 0.84, rx: 0.093, rz: 0.100, offsetX: cx * 0.92, weights: [bThigh, 0.68, bHip, 0.32], matIndex: 1 },
    { y: 0.88, rx: 0.094, rz: 0.102, offsetX: cx * 0.85, weights: [bHip, 0.5, bThigh, 0.5], matIndex: 1 },
    { y: 0.92, rx: 0.078, rz: 0.085, offsetX: cx * 0.6, weights: [boneMap.pelvis, 0.75, bThigh, 0.25], matIndex: 1 },
  ];

  return buildSkinnedLoft(rings, 16, [matSkin, matShorts, matSock], skeleton, girth);
}

/**
 * Builds an aerodynamic sculpted badminton court sneaker (curved toe-box, padded collar, gum outsole)
 * oriented along -Z in foot-bone local space (where ankle sits at y = 0, sole at y = -0.055).
 */
export function buildCourtSneaker(palette: AthletePalette): THREE.Group {
  const shoeGroup = new THREE.Group();
  const matUpper = new THREE.MeshStandardMaterial({ color: palette.shoeMainHex, roughness: 0.45 });
  const matAccent = new THREE.MeshStandardMaterial({ color: palette.shoeAccentHex, roughness: 0.4 });
  const matSole = new THREE.MeshStandardMaterial({ color: palette.shoeSoleHex, roughness: 0.75 });
  const matLace = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 });

  // Sculpted sneaker profile using extruded/lathed smooth parts along -Z
  // Main streamlined shoe body (rounded capsule hull)
  const hullGeo = new THREE.CapsuleGeometry(0.044, 0.145, 8, 16);
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.scale(1.06, 0.68, 1.0);
  const hull = new THREE.Mesh(hullGeo, matUpper);
  hull.position.set(0, -0.022, -0.055);
  shoeGroup.add(hull);

  // Curved forefoot toe bumper
  const toeGeo = new THREE.SphereGeometry(0.043, 14, 10);
  toeGeo.scale(1.05, 0.54, 1.25);
  const toe = new THREE.Mesh(toeGeo, matUpper);
  toe.position.set(0, -0.028, -0.145);
  shoeGroup.add(toe);

  // Non-marking gum rubber sole following curved footprint
  const soleGeo = new THREE.CapsuleGeometry(0.046, 0.155, 8, 16);
  soleGeo.rotateX(Math.PI / 2);
  soleGeo.scale(1.08, 0.24, 1.04);
  const sole = new THREE.Mesh(soleGeo, matSole);
  sole.position.set(0, -0.046, -0.058);
  shoeGroup.add(sole);

  // Side support lateral stability claw
  const claw = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.022, 0.075), matAccent);
  claw.position.set(0, -0.032, -0.065);
  shoeGroup.add(claw);

  // Padded ankle collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.013, 8, 16), matAccent);
  collar.rotation.x = Math.PI / 2 - 0.15;
  collar.scale.set(1.0, 1.18, 1.0);
  collar.position.set(0, 0.002, 0.005);
  shoeGroup.add(collar);

  // Laces detail on vamp
  for (let i = 0; i < 3; i++) {
    const lace = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.005, 0.007), matLace);
    lace.position.set(0, -0.002 - i * 0.004, -0.055 - i * 0.024);
    shoeGroup.add(lace);
  }

  shoeGroup.traverse((c) => {
    if (c instanceof THREE.Mesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  return shoeGroup;
}

/**
 * Appends a 2-segment curved, tapered, ribbon-like hair strand lock (zero external textures needed).
 */
function addHairStrand(
  parts: THREE.BufferGeometry[],
  start: THREE.Vector3,
  mid: THREE.Vector3,
  tip: THREE.Vector3,
  baseR: number,
  midR: number,
  tipR = 0.0025,
  flattenScale = 0.62
): void {
  const pushSeg = (a: THREE.Vector3, b: THREE.Vector3, rA: number, rB: number, capRoot: boolean) => {
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 1e-4) return;
    const midPt = a.clone().add(b).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const seg = new THREE.CylinderGeometry(rB, rA, len, 7, 1);
    seg.scale(1, 1, flattenScale);
    seg.applyMatrix4(new THREE.Matrix4().compose(midPt, q, new THREE.Vector3(1, 1, 1)));
    parts.push(normalizeStaticGeo(seg));
    if (capRoot) {
      const cap = new THREE.SphereGeometry(rA, 7, 5);
      cap.scale(1, 1, flattenScale);
      cap.applyMatrix4(new THREE.Matrix4().compose(a, q, new THREE.Vector3(1, 1, 1)));
      parts.push(normalizeStaticGeo(cap));
    }
  };
  pushSeg(start, mid, baseR, midR, true);
  pushSeg(mid, tip, midR, tipR, false);
}

/**
 * Builds sculpted stylized athletic head + jawline + nose + layered dynamic sports hair + headband.
 * Attached to `headBone` (origin at base of skull/jaw, facing -Z).
 */
export function buildAthleticHead(palette: AthletePalette, matSkin: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const matHair = new THREE.MeshStandardMaterial({ color: palette.hairHex, roughness: 0.68 });
  const matBand = new THREE.MeshStandardMaterial({ color: palette.headbandHex, roughness: 0.45 });
  const matEye = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.18 });
  const matSclera = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const matMouth = new THREE.MeshStandardMaterial({ color: 0x8f5642, roughness: 0.72 });

  // Merge cranium, jaw, ears & soft sculpted nose into one draw call
  const skinParts: THREE.BufferGeometry[] = [];

  const craniumGeo = new THREE.SphereGeometry(0.106, 20, 16);
  craniumGeo.scale(0.90, 1.06, 0.98);
  craniumGeo.translate(0, 0.095, 0);
  skinParts.push(normalizeStaticGeo(craniumGeo));

  const jawGeo = new THREE.SphereGeometry(0.072, 16, 12);
  jawGeo.scale(0.84, 0.95, 0.96);
  jawGeo.translate(0, 0.045, -0.015);
  skinParts.push(normalizeStaticGeo(jawGeo));

  for (const s of [-1, 1]) {
    const earGeo = new THREE.SphereGeometry(0.021, 10, 8);
    earGeo.scale(0.45, 1.15, 0.75);
    earGeo.translate(s * 0.094, 0.088, 0.008);
    skinParts.push(normalizeStaticGeo(earGeo));
  }

  // Stylized cartoon nose bridge + soft rounded tip
  const noseBridge = new THREE.BoxGeometry(0.011, 0.022, 0.012);
  noseBridge.rotateX(-0.18);
  noseBridge.translate(0, 0.091, -0.099);
  skinParts.push(normalizeStaticGeo(noseBridge));

  const noseTip = new THREE.SphereGeometry(0.0085, 8, 6);
  noseTip.scale(1.05, 0.85, 1.05);
  noseTip.translate(0, 0.079, -0.105);
  skinParts.push(normalizeStaticGeo(noseTip));

  group.add(new THREE.Mesh(mergeGeometries(skinParts, false), matSkin));

  // Stylized sclera + lively irises + crisp catchlights + expressive eyebrows
  const scleraParts: THREE.BufferGeometry[] = [];
  const irisParts: THREE.BufferGeometry[] = [];
  const browParts: THREE.BufferGeometry[] = [];

  for (const s of [-1, 1]) {
    const scleraGeo = new THREE.SphereGeometry(0.0115, 10, 8);
    scleraGeo.scale(1.18, 0.86, 0.48);
    scleraGeo.rotateY(-s * 0.22);
    scleraGeo.translate(s * 0.031, 0.103, -0.092);
    scleraParts.push(normalizeStaticGeo(scleraGeo));

    const irisGeo = new THREE.SphereGeometry(0.0076, 8, 6);
    irisGeo.scale(1.02, 1.08, 0.52);
    irisGeo.rotateY(-s * 0.22);
    irisGeo.translate(s * 0.031, 0.103, -0.0952);
    irisParts.push(normalizeStaticGeo(irisGeo));

    const glintGeo = new THREE.SphereGeometry(0.0024, 6, 4);
    glintGeo.translate(s * 0.031 + 0.0026, 0.106, -0.0982);
    scleraParts.push(normalizeStaticGeo(glintGeo));

    const browGeo = new THREE.BoxGeometry(0.025, 0.0052, 0.007);
    browGeo.rotateZ(-s * 0.13);
    browGeo.rotateY(-s * 0.22);
    browGeo.translate(s * 0.032, 0.118, -0.093);
    browParts.push(normalizeStaticGeo(browGeo));

    // Crisp upper eyelash arc to give eyes clearer athletic definition
    const lashGeo = new THREE.TorusGeometry(0.0118, 0.0019, 6, 10, Math.PI * 0.82);
    lashGeo.rotateZ(Math.PI * 0.09);
    lashGeo.scale(1.12, 0.72, 0.55);
    lashGeo.rotateY(-s * 0.22);
    lashGeo.translate(s * 0.031, 0.1055, -0.0968);
    browParts.push(normalizeStaticGeo(lashGeo));
  }

  group.add(new THREE.Mesh(mergeGeometries(scleraParts, false), matSclera));
  group.add(new THREE.Mesh(mergeGeometries(irisParts, false), matEye));
  group.add(new THREE.Mesh(mergeGeometries(browParts, false), matHair));

  // Subtle determined cartoon mouth line
  const mouthGeo = new THREE.CapsuleGeometry(0.0025, 0.016, 4, 6);
  mouthGeo.rotateZ(Math.PI / 2);
  mouthGeo.translate(0, 0.058, -0.097);
  group.add(new THREE.Mesh(mouthGeo, matMouth));

  // Sports headband
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.096, 0.013, 8, 24),
    matBand
  );
  band.rotation.x = Math.PI / 2 + 0.14;
  band.scale.set(0.95, 1.03, 1.18);
  band.position.set(0, 0.135, 0.004);
  group.add(band);

  // Fitted inner hair base + overlapping sculpted layered strands (never helmet/cap-like)
  const hairParts: THREE.BufferGeometry[] = [];
  const innerScalp = new THREE.SphereGeometry(0.102, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58);
  innerScalp.scale(0.92, 1.04, 1.00);
  innerScalp.rotateX(0.30);
  innerScalp.translate(0, 0.103, 0.010);
  hairParts.push(normalizeStaticGeo(innerScalp));

  const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // Temple sideburn strands on both styles
  for (const s of [-1, 1]) {
    addHairStrand(
      hairParts,
      v3(s * 0.088, 0.148, -0.012),
      v3(s * 0.095, 0.118, -0.025),
      v3(s * 0.086, 0.082, -0.034),
      0.018,
      0.012,
      0.003,
      0.55
    );
  }

  const style = palette.hairStyle;
  if (style === 'swept_crop') {
    // Player Style: dynamic layered swept crown locks + spiky bangs + textured V-cut nape strands
    const frontCrown: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3, number]> = [
      [v3(0.0, 0.205, -0.015), v3(-0.006, 0.214, -0.068), v3(-0.012, 0.168, -0.112), 0.032],
      [v3(-0.035, 0.200, -0.012), v3(-0.056, 0.205, -0.060), v3(-0.068, 0.156, -0.100), 0.028],
      [v3(0.036, 0.200, -0.012), v3(0.058, 0.206, -0.058), v3(0.070, 0.158, -0.098), 0.028],
      [v3(-0.062, 0.186, -0.005), v3(-0.088, 0.182, -0.045), v3(-0.094, 0.138, -0.078), 0.024],
      [v3(0.062, 0.186, -0.005), v3(0.088, 0.182, -0.045), v3(0.094, 0.138, -0.078), 0.024],
      [v3(0.0, 0.206, 0.015), v3(0.012, 0.222, -0.025), v3(0.022, 0.198, -0.085), 0.030],
    ];
    for (const [a, m, t, r] of frontCrown) {
      addHairStrand(hairParts, a, m, t, r, r * 0.72, 0.004, 0.65);
    }

    // Layered back & nape strands visible cleanly from behind (flush curved roots)
    const backLayers: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3, number]> = [
      [v3(0.0, 0.194, 0.022), v3(0.0, 0.158, 0.095), v3(0.0, 0.082, 0.104), 0.030],
      [v3(-0.040, 0.186, 0.018), v3(-0.052, 0.148, 0.084), v3(-0.044, 0.070, 0.092), 0.027],
      [v3(0.040, 0.186, 0.018), v3(0.052, 0.148, 0.084), v3(0.044, 0.070, 0.092), 0.027],
      [v3(-0.070, 0.168, 0.014), v3(-0.084, 0.130, 0.064), v3(-0.072, 0.064, 0.070), 0.024],
      [v3(0.070, 0.168, 0.014), v3(0.084, 0.130, 0.064), v3(0.072, 0.064, 0.070), 0.024],
      // Tapered lower nape wisps
      [v3(-0.024, 0.112, 0.090), v3(-0.026, 0.070, 0.098), v3(-0.018, 0.030, 0.090), 0.021],
      [v3(0.024, 0.112, 0.090), v3(0.026, 0.070, 0.098), v3(0.018, 0.030, 0.090), 0.021],
      [v3(0.0, 0.116, 0.094), v3(0.0, 0.072, 0.102), v3(0.0, 0.026, 0.094), 0.022],
      // Extra layered back-crown volume strands for richer rear silhouette
      [v3(-0.022, 0.202, 0.020), v3(-0.032, 0.172, 0.096), v3(-0.028, 0.110, 0.108), 0.026],
      [v3(0.022, 0.202, 0.020), v3(0.032, 0.172, 0.096), v3(0.028, 0.110, 0.108), 0.026],
    ];
    for (const [a, m, t, r] of backLayers) {
      addHairStrand(hairParts, a, m, t, r, r * 0.72, 0.003, 0.60);
    }
  } else if (style === 'high_ponytail') {
    // AI Style: sleek swept-back athletic updo + hair tie + cascading high ponytail (distinct from rear)
    const tieAnchor = v3(0, 0.148, 0.106);

    // Swept-back crown strands converging into the ponytail tie
    const sweptUp: Array<[THREE.Vector3, THREE.Vector3, number]> = [
      [v3(0.0, 0.196, -0.048), v3(0.0, 0.212, 0.036), 0.034],
      [v3(-0.046, 0.186, -0.042), v3(-0.048, 0.198, 0.034), 0.030],
      [v3(0.046, 0.186, -0.042), v3(0.048, 0.198, 0.034), 0.030],
      [v3(-0.078, 0.162, -0.022), v3(-0.082, 0.166, 0.045), 0.025],
      [v3(0.078, 0.162, -0.022), v3(0.082, 0.166, 0.045), 0.025],
      // Upward nape pull-up strands
      [v3(-0.038, 0.058, 0.082), v3(-0.030, 0.105, 0.102), 0.026],
      [v3(0.038, 0.058, 0.082), v3(0.030, 0.105, 0.102), 0.026],
      [v3(0.0, 0.052, 0.088), v3(0.0, 0.102, 0.106), 0.030],
    ];
    for (const [start, mid, r] of sweptUp) {
      addHairStrand(hairParts, start, mid, tieAnchor, r, r * 0.78, 0.014, 0.72);
    }

    // Accent hair tie torus gripping the ponytail base
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0085, 8, 16), matBand);
    tie.position.set(0, 0.148, 0.108);
    tie.rotation.x = 0.55;
    group.add(tie);

    // Multi-strand cascading high ponytail fanning outward & downward
    const tailStrands: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3, number]> = [
      [tieAnchor, v3(0.0, 0.166, 0.166), v3(0.0, 0.012, 0.188), 0.030],
      [tieAnchor, v3(-0.026, 0.158, 0.162), v3(-0.046, 0.028, 0.174), 0.025],
      [tieAnchor, v3(0.026, 0.158, 0.162), v3(0.046, 0.028, 0.174), 0.025],
      [tieAnchor, v3(0.0, 0.186, 0.156), v3(0.008, 0.058, 0.212), 0.024],
      [tieAnchor, v3(-0.014, 0.142, 0.152), v3(-0.022, -0.012, 0.166), 0.022],
      [tieAnchor, v3(0.014, 0.142, 0.152), v3(0.022, -0.012, 0.166), 0.022],
    ];
    for (const [a, m, t, r] of tailStrands) {
      addHairStrand(hairParts, a, m, t, r, r * 0.85, 0.004, 0.78);
    }
  } else if (style === 'buzz_cut') {
    // Close-cropped buzz: one smooth shell hugging the cranium from hairline to nape
    // Cap spans 92 deg from the crown; tilting it 37 deg back puts the front edge at the
    // hairline (~55 deg) and the back edge down at the nape (~129 deg).
    const shell = new THREE.SphereGeometry(0.1085, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.51);
    shell.scale(0.92, 1.05, 1.0);
    shell.rotateX(0.65);
    shell.translate(0, 0.098, 0.006);
    hairParts.push(normalizeStaticGeo(shell));
  } else if (style === 'side_part') {
    // Neat side part: crown strands comb from a part line on the left over to the right and forward
    const partX = -0.036;
    const combed: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3, number]> = [
      [v3(partX, 0.21, 0.02), v3(partX + 0.03, 0.222, -0.04), v3(partX + 0.07, 0.19, -0.098), 0.031],
      [v3(partX + 0.012, 0.212, 0.045), v3(partX + 0.06, 0.218, -0.01), v3(partX + 0.11, 0.172, -0.075), 0.03],
      [v3(partX + 0.02, 0.205, 0.07), v3(partX + 0.08, 0.205, 0.03), v3(partX + 0.128, 0.15, -0.035), 0.028],
      [v3(partX, 0.205, -0.03), v3(partX + 0.012, 0.21, -0.075), v3(partX + 0.035, 0.172, -0.108), 0.026],
      [v3(partX - 0.01, 0.2, 0.0), v3(partX - 0.04, 0.19, -0.05), v3(partX - 0.058, 0.15, -0.088), 0.025],
      [v3(partX - 0.012, 0.198, 0.04), v3(partX - 0.05, 0.18, 0.02), v3(partX - 0.07, 0.13, -0.02), 0.024],
    ];
    for (const [a, m, t, r] of combed) {
      addHairStrand(hairParts, a, m, t, r, r * 0.75, 0.004, 0.6);
    }
    const back: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3, number]> = [
      [v3(0.0, 0.19, 0.03), v3(0.0, 0.15, 0.098), v3(0.0, 0.07, 0.098), 0.03],
      [v3(-0.045, 0.18, 0.025), v3(-0.058, 0.14, 0.085), v3(-0.05, 0.065, 0.088), 0.027],
      [v3(0.045, 0.18, 0.025), v3(0.058, 0.14, 0.085), v3(0.05, 0.065, 0.088), 0.027],
      [v3(-0.075, 0.16, 0.015), v3(-0.088, 0.12, 0.06), v3(-0.078, 0.065, 0.066), 0.023],
      [v3(0.075, 0.16, 0.015), v3(0.088, 0.12, 0.06), v3(0.078, 0.065, 0.066), 0.023],
    ];
    for (const [a, m, t, r] of back) {
      addHairStrand(hairParts, a, m, t, r, r * 0.72, 0.003, 0.6);
    }
  } else if (style === 'curly_top') {
    // Rounded curly top: clusters of small curls packed over the crown, shorter at the sides
    const shell = new THREE.SphereGeometry(0.104, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
    shell.scale(0.93, 1.03, 1.0);
    shell.rotateX(0.3);
    shell.translate(0, 0.104, 0.01);
    hairParts.push(normalizeStaticGeo(shell));
    const golden = Math.PI * (3 - Math.sqrt(5));
    const curlCount = 34;
    for (let k = 0; k < curlCount; k++) {
      const yN = 1 - (k / (curlCount - 1)) * 0.62; // upper cap only
      const radial = Math.sqrt(Math.max(0, 1 - yN * yN));
      const ang = k * golden;
      const cxp = Math.cos(ang) * radial;
      const czp = Math.sin(ang) * radial;
      // keep the face clear: skip curls low on the forehead
      if (czp < -0.55 && yN < 0.72) continue;
      const rr = 0.0215 + ((k * 37) % 7) * 0.0012;
      const curl = new THREE.SphereGeometry(rr, 7, 5);
      curl.translate(cxp * 0.1, 0.112 + yN * 0.1, czp * 0.1 + 0.012);
      hairParts.push(normalizeStaticGeo(curl));
    }
  } else {
    // Short bob: chin-length rounded layers around the head with a soft straight fringe
    const shell = new THREE.SphereGeometry(0.108, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.6);
    shell.scale(0.95, 1.04, 1.03);
    shell.rotateX(0.26);
    shell.translate(0, 0.104, 0.01);
    hairParts.push(normalizeStaticGeo(shell));
    const ring = 14;
    for (let k = 0; k < ring; k++) {
      // Sweep around the sides and back only; the face (-Z) stays open
      const a = Math.PI * 0.26 + (k / (ring - 1)) * Math.PI * 1.48;
      const sx = Math.sin(a);
      const sz = -Math.cos(a);
      addHairStrand(
        hairParts,
        v3(sx * 0.07, 0.19, sz * 0.07 + 0.01),
        v3(sx * 0.11, 0.13, sz * 0.11 + 0.012),
        v3(sx * 0.104, 0.045, sz * 0.104 + 0.014),
        0.024,
        0.022,
        0.01,
        0.6
      );
    }
    for (const fx of [-0.045, -0.015, 0.015, 0.045]) {
      addHairStrand(hairParts, v3(fx * 0.8, 0.206, -0.03), v3(fx, 0.198, -0.088), v3(fx, 0.158, -0.104), 0.024, 0.02, 0.006, 0.55);
    }
  }

  group.add(new THREE.Mesh(mergeGeometries(hairParts, false), matHair));

  group.traverse((c) => {
    if (c instanceof THREE.Mesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  return group;
}

/**
 * Builds a pro isometric carbon racket mounted with a realistic handshake V-grip angle
 * (~46 deg upward tilt relative to the forearm axis) so Ready Stance and pronation align naturally!
 */
export function buildProBadmintonRacket(palette: AthletePalette): {
  racketGroup: THREE.Group;
  headCenter: THREE.Object3D;
  tipMarker: THREE.Object3D;
  baseMarker: THREE.Object3D;
} {
  const racketGroup = new THREE.Group();
  // Tilt racket upward along +X (pitch up) at realistic handshake V-grip angle
  const gripTilt = new THREE.Group();
  gripTilt.rotation.x = THREE.MathUtils.degToRad(44);
  racketGroup.add(gripTilt);

  const matGrip = new THREE.MeshStandardMaterial({ color: palette.racketGripHex, roughness: 0.78 });
  const matCone = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.45 });
  const matShaft = new THREE.MeshStandardMaterial({ color: palette.racketFrameHex, roughness: 0.22, metalness: 0.72 });
  const matAccent = new THREE.MeshStandardMaterial({ color: palette.shoeAccentHex, roughness: 0.3, metalness: 0.5 });

  // Spiral-look cushioned overgrip handle
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.015, 0.165, 12), matGrip);
  handle.rotation.x = Math.PI / 2;
  handle.position.set(0, 0, -0.045);
  gripTilt.add(handle);

  // Butt cap
  const buttCap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 12), matAccent);
  buttCap.rotation.x = Math.PI / 2;
  buttCap.position.set(0, 0, 0.04);
  gripTilt.add(buttCap);

  // Front cone
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.0135, 0.045, 12), matCone);
  cone.rotation.x = Math.PI / 2;
  cone.position.set(0, 0, -0.145);
  gripTilt.add(cone);

  // Slim carbon shaft
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0048, 0.235, 10), matShaft);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.set(0, 0, -0.28);
  gripTilt.add(shaft);

  // T-joint
  const tJoint = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.022, 0.025), matAccent);
  tJoint.position.set(0, 0, -0.40);
  gripTilt.add(tJoint);

  // Isometric frame head
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0, -0.535);
  gripTilt.add(headGroup);

  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.0068, 10, 28), matShaft);
  frame.rotation.y = Math.PI / 2;
  frame.scale.set(1.26, 0.96, 1);
  headGroup.add(frame);

  // Crisp criss-cross string bed + stencil mark
  const strCanvas = document.createElement('canvas');
  strCanvas.width = 128;
  strCanvas.height = 128;
  const sctx = strCanvas.getContext('2d')!;
  sctx.clearRect(0, 0, 128, 128);
  sctx.strokeStyle = 'rgba(241, 245, 249, 0.82)';
  sctx.lineWidth = 2.4;
  for (let i = 6; i < 128; i += 9) {
    sctx.beginPath();
    sctx.moveTo(i, 0);
    sctx.lineTo(i, 128);
    sctx.stroke();
    sctx.beginPath();
    sctx.moveTo(0, i);
    sctx.lineTo(128, i);
    sctx.stroke();
  }
  // Subtle geometric center stencil emblem on strings
  sctx.fillStyle = 'rgba(239, 68, 68, 0.55)';
  sctx.beginPath();
  sctx.arc(64, 64, 10, 0, Math.PI * 2);
  sctx.fill();

  const strTex = new THREE.CanvasTexture(strCanvas);
  const matStrings = new THREE.MeshBasicMaterial({
    map: strTex,
    transparent: true,
    alphaTest: 0.08,
    side: THREE.DoubleSide,
  });

  const stringsGeo = new THREE.CircleGeometry(0.102, 24);
  stringsGeo.rotateY(Math.PI / 2);
  stringsGeo.scale(1, 0.96, 1.26);
  const strings = new THREE.Mesh(stringsGeo, matStrings);
  headGroup.add(strings);

  const headCenter = new THREE.Object3D();
  headCenter.position.set(0, 0, -0.535);
  gripTilt.add(headCenter);

  const tipMarker = new THREE.Object3D();
  tipMarker.position.set(0, 0, -0.665);
  gripTilt.add(tipMarker);

  const baseMarker = new THREE.Object3D();
  baseMarker.position.set(0, 0, -0.405);
  gripTilt.add(baseMarker);

  racketGroup.traverse((c) => {
    if (c instanceof THREE.Mesh) {
      c.castShadow = true;
    }
  });

  return { racketGroup, headCenter, tipMarker, baseMarker };
}
