import * as THREE from 'three';

export type ActionAnimName =
  | 'READY'
  | 'SPLIT_STEP'
  | 'OVERHEAD_CLEAR'
  | 'OVERHEAD_DROP'
  | 'SMASH_JUMP'
  | 'JUMP_SMASH'
  | 'AROUND_THE_HEAD'
  | 'BACKHAND_OVERHEAD'
  | 'NET_LUNGE_FH'
  | 'NET_LUNGE_BH'
  | 'UNDERARM_LIFT'
  | 'DRIVE_FH'
  | 'DRIVE_BH'
  | 'SERVE_LOW'
  | 'SERVE_HIGH'
  | 'DIVING_SAVE'
  | 'ENTRANCE_WAVE'
  | 'CELEBRATE_FIST'
  | 'CELEBRATE_SKY'
  | 'DEJECTED_DROP';

export type AnticipationType = 'NONE' | 'OVERHEAD' | 'BACKHAND' | 'NET_FH' | 'NET_BH';

export interface BiomechPose {
  pelvisOffset: THREE.Vector3;
  pelvisRot: THREE.Euler;
  spineRot: THREE.Euler;
  chestRot: THREE.Euler;
  shoulderR: THREE.Euler;
  elbowR: number;
  pronationR: number;
  wristR: THREE.Euler;
  shoulderL: THREE.Euler;
  elbowL: number;
  footL: THREE.Vector3;
  footR: THREE.Vector3;
  footLPitch: number;
  footRPitch: number;
  footLYaw: number;
  footRYaw: number;
  trailIntensity: number;
}

export interface Keyframe {
  t: number;
  pose: BiomechPose;
}

function p(
  pelvisOffset: [number, number, number],
  pelvisRotDeg: [number, number, number],
  spineRotDeg: [number, number, number],
  chestRotDeg: [number, number, number],
  shoulderRDeg: [number, number, number],
  elbowRDeg: number,
  pronationRDeg: number,
  wristRDeg: [number, number, number],
  shoulderLDeg: [number, number, number],
  elbowLDeg: number,
  footL: [number, number, number],
  footR: [number, number, number],
  opts: {
    footLPitchDeg?: number;
    footRPitchDeg?: number;
    footLYawDeg?: number;
    footRYawDeg?: number;
    trail?: number;
  } = {}
): BiomechPose {
  const d2r = THREE.MathUtils.degToRad;
  return {
    pelvisOffset: new THREE.Vector3(...pelvisOffset),
    pelvisRot: new THREE.Euler(d2r(pelvisRotDeg[0]), d2r(pelvisRotDeg[1]), d2r(pelvisRotDeg[2]), 'YXZ'),
    spineRot: new THREE.Euler(d2r(spineRotDeg[0]), d2r(spineRotDeg[1]), d2r(spineRotDeg[2]), 'YXZ'),
    chestRot: new THREE.Euler(d2r(chestRotDeg[0]), d2r(chestRotDeg[1]), d2r(chestRotDeg[2]), 'YXZ'),
    shoulderR: new THREE.Euler(d2r(shoulderRDeg[0]), d2r(shoulderRDeg[1]), d2r(shoulderRDeg[2]), 'YXZ'),
    elbowR: d2r(elbowRDeg),
    pronationR: d2r(pronationRDeg),
    wristR: new THREE.Euler(d2r(wristRDeg[0]), d2r(wristRDeg[1]), d2r(wristRDeg[2]), 'YXZ'),
    shoulderL: new THREE.Euler(d2r(shoulderLDeg[0]), d2r(shoulderLDeg[1]), d2r(shoulderLDeg[2]), 'YXZ'),
    elbowL: d2r(elbowLDeg),
    footL: new THREE.Vector3(...footL),
    footR: new THREE.Vector3(...footR),
    footLPitch: d2r(opts.footLPitchDeg ?? 0),
    footRPitch: d2r(opts.footRPitchDeg ?? 0),
    footLYaw: d2r(opts.footLYawDeg ?? 0),
    footRYaw: d2r(opts.footRYawDeg ?? 0),
    trailIntensity: opts.trail ?? 0,
  };
}

// Pro Ready Stance:
// Low athletic COG (~42 deg knee bend), ~16 deg forward trunk lean,
// elbows tucked comfortably in front of ribcage, racket poised upright at chest/chin level!
export const READY_POSE: BiomechPose = p(
  [0, -0.11, 0],
  [0, -5, 0],
  [-11, 3, 0],
  [-7, 3, 0],
  [24, -18, 12],
  86,
  -18,
  [4, 0, -6],
  [26, 16, -16],
  78,
  [-0.21, 0, -0.05],
  [0.21, 0, 0.06],
  { footLYawDeg: 10, footRYawDeg: -10 }
);

// Anticipation Preparation Poses (blended smoothly before swing starts)
export const PREP_POSES: Record<Exclude<AnticipationType, 'NONE'>, BiomechPose> = {
  OVERHEAD: p(
    [0, -0.10, 0.03],
    [0, -62, 0],
    [-4, -14, -5],
    [4, -12, -6],
    [46, 52, 74],
    96,
    -60,
    [-16, 0, 12],
    [108, 14, -24], // Non-racket arm pointing up toward shuttle!
    34,
    [-0.22, 0, -0.20],
    [0.20, 0, 0.24],
    { footLYawDeg: -30, footRYawDeg: -66 }
  ),
  BACKHAND: p(
    [0, -0.11, 0.03],
    [0, 96, 0],
    [-12, 16, 6],
    [-8, 12, 4],
    [68, -48, 22],
    104,
    68,
    [-10, 0, 14],
    [26, 12, -28],
    78,
    [-0.22, 0, 0.16],
    [0.20, 0, -0.22],
    { footLYawDeg: 65, footRYawDeg: 92 }
  ),
  NET_FH: p(
    [0, -0.17, -0.08],
    [0, -18, 0],
    [-16, 6, 2],
    [-10, 6, 2],
    [60, -12, 18],
    44,
    -35,
    [10, 0, -8],
    [-18, 12, -26],
    56,
    [-0.19, 0, 0.16],
    [0.20, 0, -0.26],
    { footRYawDeg: -8 }
  ),
  NET_BH: p(
    [0, -0.17, -0.08],
    [0, 24, 0],
    [-16, -8, -2],
    [-10, -8, -2],
    [58, -32, 12],
    44,
    56,
    [10, 0, 8],
    [-18, 12, -26],
    56,
    [-0.20, 0, 0.16],
    [0.18, 0, -0.26],
    { footRYawDeg: 10 }
  ),
};

const SPLIT_STEP_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.36,
    pose: p(
      [0, 0.08, 0],
      [0, 0, 0],
      [-10, 0, 0],
      [-6, 0, 0],
      [30, -12, 20],
      82,
      -15,
      [4, 0, -6],
      [30, 12, -24],
      76,
      [-0.25, 0.10, 0],
      [0.25, 0.10, 0],
      { footLPitchDeg: -16, footRPitchDeg: -16 }
    ),
  },
  {
    t: 0.72,
    pose: p(
      [0, -0.18, 0],
      [0, 0, 0],
      [-18, 0, 0],
      [-10, 0, 0],
      [32, -10, 26],
      78,
      -18,
      [4, 0, -6],
      [32, 10, -28],
      74,
      [-0.33, 0, -0.04],
      [0.33, 0, 0.04],
      { footLYawDeg: 18, footRYawDeg: -18 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

// Overhead Forehand Clear: Trophy Bow-and-Arrow -> X-Factor Drop -> High Pronation Whip -> Follow-through
const OVERHEAD_CLEAR_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.24,
    // Bow-and-Arrow side-on coil
    pose: p(
      [0, -0.11, 0.04],
      [0, -72, 0],
      [-4, -18, -6],
      [8, -16, -8],
      [48, 56, 78],
      98,
      -65,
      [-18, 0, 14],
      [118, 12, -24],
      28,
      [-0.22, 0, -0.24],
      [0.20, 0, 0.30],
      { footLYawDeg: -38, footRYawDeg: -78 }
    ),
  },
  {
    t: 0.38,
    // Pelvis drives first while upper chest lags; racket drops behind shoulder blade
    pose: p(
      [0, -0.07, 0.02],
      [0, -34, 0],
      [10, -24, -10],
      [14, -18, -10],
      [78, 88, 88],
      110,
      -82,
      [-22, 0, 18],
      [58, 18, -32],
      88,
      [-0.21, 0, -0.24],
      [0.19, 0.05, 0.26],
      { footLYawDeg: -18, footRYawDeg: -54, footRPitchDeg: -20, trail: 0.45 }
    ),
  },
  {
    t: 0.50,
    // PEAK IMPACT: Tall upward reach + shoulder internal rotation + forearm pronation snap (+82 deg)
    pose: p(
      [0, 0.04, -0.04],
      [0, -6, 0],
      [6, 14, -10],
      [4, 16, -6],
      [150, -16, 18],
      14,
      82,
      [-18, 0, -8],
      [18, 18, -36],
      92,
      [-0.20, 0, -0.18],
      [0.18, 0.06, 0.22],
      { footRPitchDeg: -24, trail: 1.0 }
    ),
  },
  {
    t: 0.72,
    // Diagonal follow-through across non-racket hip + rear leg steps forward
    pose: p(
      [0, -0.09, -0.12],
      [0, 32, 0],
      [-16, 26, 7],
      [-12, 20, 5],
      [42, -44, -18],
      56,
      88,
      [-6, 0, -14],
      [18, 22, -32],
      78,
      [-0.19, 0, 0.14],
      [0.19, 0, -0.18],
      { footLYawDeg: 10, footRYawDeg: 18, trail: 0.3 }
    ),
  },
  {
    t: 0.86,
    // Crisp recoil / racket tucked forward to ready recovery
    pose: p(
      [0, -0.13, -0.06],
      [0, 14, 0],
      [-16, 8, 2],
      [-10, 6, 1],
      [34, -18, 12],
      76,
      12,
      [-4, 0, -8],
      [26, 16, -26],
      80,
      [-0.21, 0, 0.04],
      [0.21, 0, -0.06],
      { trail: 0.05 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const OVERHEAD_DROP_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  OVERHEAD_CLEAR_KEYFRAMES[1],
  OVERHEAD_CLEAR_KEYFRAMES[2],
  {
    t: 0.50,
    pose: p(
      [0, 0.01, -0.02],
      [0, -10, 0],
      [2, 10, -8],
      [0, 12, -4],
      [142, -10, 24],
      20,
      46,
      [-22, 0, -12],
      [24, 16, -32],
      86,
      [-0.20, 0, -0.18],
      [0.18, 0.02, 0.22],
      { trail: 0.6 }
    ),
  },
  {
    t: 0.74,
    pose: p(
      [0, -0.09, -0.08],
      [0, 14, 0],
      [-12, 12, 2],
      [-8, 10, 2],
      [56, -24, 6],
      66,
      50,
      [-6, 0, -8],
      [24, 15, -26],
      78,
      [-0.19, 0, 0.05],
      [0.19, 0, -0.10],
      { trail: 0.15 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

// Standard Overhead Smash Jump (+0.38m athletic hop + scissor kick for every regular smash)
const SMASH_JUMP_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.16,
    pose: p(
      [0, -0.20, 0.05],
      [0, -56, 0],
      [-18, -14, -4],
      [-10, -10, -4],
      [36, 28, 48],
      94,
      -44,
      [-10, 0, 10],
      [62, 12, -30],
      68,
      [-0.22, 0, -0.14],
      [0.22, 0, 0.18],
      { footLYawDeg: -22, footRYawDeg: -48 }
    ),
  },
  {
    t: 0.34,
    pose: p(
      [0, 0.30, 0],
      [0, -64, 0],
      [14, -24, -10],
      [16, -20, -10],
      [82, 92, 90],
      108,
      -84,
      [-22, 0, 18],
      [104, 16, -32],
      46,
      [-0.20, 0.26, -0.06],
      [0.20, 0.22, 0.14],
      { footLPitchDeg: -24, footRPitchDeg: -28, trail: 0.45 }
    ),
  },
  {
    t: 0.50,
    pose: p(
      [0, 0.38, -0.05],
      [0, -4, 0],
      [-14, 18, -11],
      [-16, 20, -8],
      [142, -20, 20],
      14,
      84,
      [-26, 0, -10],
      [14, 22, -38],
      94,
      [-0.18, 0.28, -0.32],
      [0.21, 0.30, 0.34],
      { footLPitchDeg: -10, footRPitchDeg: -36, trail: 1.0 }
    ),
  },
  {
    t: 0.74,
    pose: p(
      [0, -0.15, -0.14],
      [0, 36, 0],
      [-22, 26, 7],
      [-14, 20, 5],
      [34, -48, -22],
      60,
      90,
      [-10, 0, -12],
      [16, 22, -32],
      80,
      [-0.21, 0, -0.24],
      [0.21, 0.04, 0.26],
      { footRPitchDeg: -22, trail: 0.32 }
    ),
  },
  {
    t: 0.88,
    pose: p(
      [0, -0.14, -0.07],
      [0, 14, 0],
      [-16, 8, 2],
      [-10, 6, 1],
      [32, -16, 14],
      78,
      10,
      [0, 0, -8],
      [26, 16, -26],
      82,
      [-0.22, 0, -0.06],
      [0.22, 0, 0.08],
      { trail: 0.06 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

// Jump Smash: Deep Load -> Explosive Leap (+0.58m) Bow Arch -> Apex Pronation Whip + Scissor Kick -> Left-Foot Landing
const JUMP_SMASH_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.16,
    // Deep elastic loading crouch
    pose: p(
      [0, -0.24, 0.06],
      [0, -56, 0],
      [-22, -14, -4],
      [-12, -10, -4],
      [34, 24, 46],
      92,
      -42,
      [-8, 0, 8],
      [54, 10, -32],
      74,
      [-0.22, 0, -0.14],
      [0.22, 0, 0.18],
      { footLYawDeg: -22, footRYawDeg: -48 }
    ),
  },
  {
    t: 0.34,
    // Airborne Bow-and-Arrow Arch (+0.50m lift), legs coiling
    pose: p(
      [0, 0.50, 0],
      [0, -66, 0],
      [16, -26, -12],
      [18, -22, -10],
      [84, 96, 92],
      108,
      -86,
      [-24, 0, 20],
      [108, 16, -32],
      42,
      [-0.20, 0.42, -0.06],
      [0.20, 0.36, 0.16],
      { footLPitchDeg: -26, footRPitchDeg: -32, trail: 0.5 }
    ),
  },
  {
    t: 0.50,
    // APEX IMPACT + SCISSOR KICK: Right leg kicks backward (+0.42), Left leg swings forward (-0.38)!
    pose: p(
      [0, 0.58, -0.06],
      [0, -2, 0],
      [-16, 20, -12],
      [-18, 22, -8],
      [140, -22, 20],
      12,
      86,
      [-28, 0, -10], // Closed racket angle downward steep smash!
      [12, 24, -40],
      96,
      [-0.18, 0.42, -0.38],
      [0.22, 0.44, 0.42],
      { footLPitchDeg: -10, footRPitchDeg: -40, trail: 1.0 }
    ),
  },
  {
    t: 0.72,
    // Non-racket LEFT leg lands first absorbing force while torso twists & racket tucks across hip
    pose: p(
      [0, -0.19, -0.15],
      [0, 40, 0],
      [-24, 30, 8],
      [-16, 22, 6],
      [32, -52, -24],
      62,
      94,
      [-10, 0, -12],
      [14, 24, -34],
      82,
      [-0.21, 0, -0.26],
      [0.21, 0.04, 0.28],
      { footRPitchDeg: -22, trail: 0.38 }
    ),
  },
  {
    t: 0.86,
    // Balanced recoil recovery: weight sinks briefly, racket lifts back to guard
    pose: p(
      [0, -0.16, -0.08],
      [0, 16, 0],
      [-18, 10, 2],
      [-12, 6, 1],
      [32, -16, 14],
      78,
      10,
      [0, 0, -8],
      [26, 16, -26],
      82,
      [-0.22, 0, -0.06],
      [0.22, 0, 0.08],
      { trail: 0.06 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

// Around-The-Head Overhead Forehand
const AROUND_THE_HEAD_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.28,
    pose: p(
      [-0.08, -0.10, 0.03],
      [0, -58, 0],
      [8, -18, -18],
      [10, -16, -14],
      [88, 84, 76],
      106,
      -80,
      [-20, 0, 14],
      [88, 16, -34],
      68,
      [-0.24, 0, -0.16],
      [0.18, 0, 0.24],
      { trail: 0.3 }
    ),
  },
  {
    t: 0.50,
    pose: p(
      [-0.06, 0.02, -0.04],
      [0, -6, 0],
      [4, 14, -22],
      [4, 16, -14],
      [146, -14, 12],
      14,
      80,
      [-20, 0, -10],
      [22, 22, -44],
      88,
      [-0.24, 0, -0.18],
      [0.20, 0.08, 0.22],
      { footRPitchDeg: -22, trail: 1.0 }
    ),
  },
  {
    t: 0.74,
    pose: p(
      [0, -0.10, -0.10],
      [0, 24, 0],
      [-14, 18, 4],
      [-10, 14, 2],
      [46, -32, -10],
      55,
      80,
      [-6, 0, -8],
      [24, 16, -30],
      76,
      [-0.19, 0, 0.08],
      [0.19, 0, -0.14],
      { trail: 0.25 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

// Backhand Overhead Clear: Turn back ~125 deg, High Elbow Lead, Explosive Supination + Punch-and-Stop
const BACKHAND_OVERHEAD_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.26,
    pose: p(
      [0, -0.11, 0.04],
      [0, 118, 0],
      [-14, 18, 8],
      [-8, 14, 6],
      [64, -52, 18],
      108,
      78,
      [-14, 0, 16],
      [24, 10, -28],
      82,
      [-0.22, 0, 0.18],
      [0.20, 0, -0.26],
      { footLYawDeg: 85, footRYawDeg: 115 }
    ),
  },
  {
    t: 0.39,
    pose: p(
      [0, -0.07, 0.02],
      [0, 124, 0],
      [-6, 12, 12],
      [-4, 10, 10],
      [122, -40, 28],
      102,
      70,
      [-12, 0, 16],
      [22, 12, -38],
      72,
      [-0.22, 0, 0.20],
      [0.20, 0, -0.28],
      { footLYawDeg: 90, footRYawDeg: 120, trail: 0.35 }
    ),
  },
  {
    t: 0.50,
    // Explosive Forearm SUPINATION (-82 deg) + punch-and-stop
    pose: p(
      [0, 0.01, 0.0],
      [0, 108, 0],
      [-4, -6, 14],
      [0, -10, 10],
      [142, 18, 42],
      16,
      -84,
      [-16, 0, -12],
      [18, 16, -46],
      68,
      [-0.22, 0, 0.18],
      [0.20, 0, -0.26],
      { footLYawDeg: 82, footRYawDeg: 105, trail: 0.95 }
    ),
  },
  {
    t: 0.72,
    pose: p(
      [0, -0.09, -0.04],
      [0, 56, 0],
      [-12, -10, 6],
      [-8, -8, 4],
      [88, 10, 44],
      34,
      -65,
      [-8, 0, -8],
      [26, 14, -34],
      70,
      [-0.20, 0, 0.06],
      [0.20, 0, -0.14],
      { footLYawDeg: 35, footRYawDeg: 45, trail: 0.2 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

// Forehand Net Lunge: Deep right-leg lunge (-0.78m), rear leg extended with toe drag, left arm counterweight back!
const NET_LUNGE_FH_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.28,
    pose: p(
      [0, -0.22, -0.18],
      [0, -24, 0],
      [-20, 8, 4],
      [-12, 8, 2],
      [66, -14, 20],
      48,
      -42,
      [10, 0, -10],
      [-32, 12, -32],
      42,
      [-0.18, 0.04, 0.34],
      [0.20, 0, -0.52],
      { footLPitchDeg: 28, footRYawDeg: -10, trail: 0.2 }
    ),
  },
  {
    t: 0.50,
    pose: p(
      [0, -0.33, -0.26],
      [0, -28, 0],
      [-26, 12, 4],
      [-14, 10, 2],
      [84, -8, 22],
      28,
      -52,
      [12, 0, -8],
      [-52, 18, -42], // Left arm swept straight back as counterweight
      28,
      [-0.18, 0.06, 0.48],
      [0.22, 0, -0.76],
      { footLPitchDeg: 38, footRYawDeg: -8, trail: 0.3 }
    ),
  },
  {
    t: 0.74,
    pose: p(
      [0, -0.20, -0.14],
      [0, -16, 0],
      [-18, 6, 2],
      [-10, 6, 2],
      [60, -16, 18],
      52,
      -32,
      [10, 0, -8],
      [-12, 14, -30],
      55,
      [-0.19, 0, 0.24],
      [0.20, 0, -0.34],
      { footLPitchDeg: 18 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const NET_LUNGE_BH_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.28,
    pose: p(
      [0, -0.22, -0.18],
      [0, 32, 0],
      [-20, -10, -4],
      [-12, -8, -2],
      [64, -38, 12],
      46,
      58,
      [8, 0, 10],
      [-32, 12, -32],
      40,
      [-0.20, 0.04, 0.34],
      [0.18, 0, -0.52],
      { footLPitchDeg: 28, footRYawDeg: 14, trail: 0.2 }
    ),
  },
  {
    t: 0.50,
    pose: p(
      [0, -0.33, -0.26],
      [0, 38, 0],
      [-26, -14, -4],
      [-14, -12, -2],
      [84, -24, 10],
      24,
      78,
      [10, 0, 12],
      [-52, 18, -44],
      28,
      [-0.20, 0.06, 0.48],
      [0.16, 0, -0.76],
      { footLPitchDeg: 38, footRYawDeg: 16, trail: 0.35 }
    ),
  },
  {
    t: 0.74,
    pose: p(
      [0, -0.20, -0.14],
      [0, 20, 0],
      [-18, -6, -2],
      [-10, -6, -2],
      [58, -24, 14],
      52,
      45,
      [8, 0, 6],
      [-10, 14, -30],
      55,
      [-0.19, 0, 0.24],
      [0.19, 0, -0.34],
      { footLPitchDeg: 18 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const UNDERARM_LIFT_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.28,
    pose: p(
      [0, -0.26, -0.14],
      [0, -26, 0],
      [-22, 6, 4],
      [-12, 4, 2],
      [18, 18, 28],
      48,
      -52,
      [4, 0, 10],
      [-34, 14, -36],
      46,
      [-0.19, 0.04, 0.32],
      [0.21, 0, -0.48],
      { footLPitchDeg: 24, trail: 0.2 }
    ),
  },
  {
    t: 0.50,
    pose: p(
      [0, -0.28, -0.20],
      [0, -14, 0],
      [-16, 12, 2],
      [-8, 10, 2],
      [84, -12, 18],
      24,
      38,
      [8, 0, -10],
      [-44, 16, -40],
      42,
      [-0.19, 0.04, 0.38],
      [0.21, 0, -0.60],
      { footLPitchDeg: 28, trail: 0.75 }
    ),
  },
  {
    t: 0.74,
    pose: p(
      [0, -0.18, -0.10],
      [0, -4, 0],
      [-14, 8, 0],
      [-8, 6, 0],
      [102, -22, 14],
      42,
      54,
      [8, 0, -8],
      [-8, 12, -28],
      58,
      [-0.19, 0, 0.18],
      [0.20, 0, -0.28]
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const DRIVE_FH_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.28,
    pose: p(
      [0, -0.16, 0],
      [0, -34, 0],
      [-16, -10, -2],
      [-10, -8, -2],
      [54, 24, 62],
      76,
      -58,
      [-12, 0, 12],
      [38, 12, -32],
      74,
      [-0.26, 0, -0.06],
      [0.26, 0, 0.10],
      { trail: 0.25 }
    ),
  },
  {
    t: 0.50,
    pose: p(
      [0, -0.15, -0.05],
      [0, 6, 0],
      [-16, 14, -2],
      [-10, 14, -2],
      [84, -26, 46],
      28,
      68,
      [-8, 0, -10],
      [26, 18, -38],
      82,
      [-0.25, 0, -0.08],
      [0.25, 0, 0.08],
      { trail: 0.85 }
    ),
  },
  {
    t: 0.75,
    pose: p(
      [0, -0.12, -0.02],
      [0, 16, 0],
      [-14, 10, 0],
      [-8, 8, 0],
      [54, -30, 10],
      58,
      42,
      [-4, 0, -8],
      [30, 16, -28],
      74,
      [-0.22, 0, -0.05],
      [0.22, 0, 0.06],
      { trail: 0.15 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const DRIVE_BH_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.28,
    pose: p(
      [0, -0.16, 0],
      [0, 32, 0],
      [-16, 12, 2],
      [-10, 10, 2],
      [62, -48, -8],
      88,
      62,
      [-10, 0, 12],
      [36, 12, -32],
      76,
      [-0.25, 0, 0.08],
      [0.25, 0, -0.08],
      { trail: 0.25 }
    ),
  },
  {
    t: 0.50,
    pose: p(
      [0, -0.15, -0.05],
      [0, 14, 0],
      [-16, -10, 4],
      [-10, -10, 4],
      [88, 12, 46],
      24,
      -78,
      [-12, 0, -12],
      [24, 18, -38],
      82,
      [-0.24, 0, 0.08],
      [0.24, 0, -0.10],
      { trail: 0.85 }
    ),
  },
  {
    t: 0.75,
    pose: p(
      [0, -0.12, -0.02],
      [0, 6, 0],
      [-14, -4, 0],
      [-8, -4, 0],
      [54, 4, 34],
      54,
      -42,
      [-4, 0, -8],
      [30, 16, -28],
      74,
      [-0.21, 0, 0.04],
      [0.21, 0, -0.06],
      { trail: 0.15 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const SERVE_LOW_KEYFRAMES: Keyframe[] = [
  {
    t: 0.0,
    pose: p(
      [0, -0.09, 0],
      [0, 8, 0],
      [-10, 4, 0],
      [-6, 4, 0],
      [42, -30, 10],
      76,
      58,
      [4, 0, 8],
      [56, 28, -14],
      56,
      [-0.17, 0, 0.14],
      [0.17, 0, -0.18],
      { footRYawDeg: -6 }
    ),
  },
  {
    t: 0.34,
    pose: p(
      [0, -0.09, 0],
      [0, 10, 0],
      [-10, 6, 0],
      [-6, 6, 0],
      [34, -32, 12],
      82,
      64,
      [0, 0, 12],
      [56, 28, -14],
      56,
      [-0.17, 0, 0.14],
      [0.17, 0, -0.18]
    ),
  },
  {
    t: 0.50,
    pose: p(
      [0, -0.09, -0.02],
      [0, 4, 0],
      [-10, 0, 0],
      [-6, 0, 0],
      [62, -24, 10],
      66,
      36,
      [8, 0, 4],
      [40, 20, -24],
      68,
      [-0.17, 0, 0.14],
      [0.17, 0, -0.18],
      { trail: 0.25 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const SERVE_HIGH_KEYFRAMES: Keyframe[] = [
  {
    t: 0.0,
    pose: p(
      [0, -0.09, 0],
      [0, -44, 0],
      [-8, -10, 0],
      [-4, -8, 0],
      [-14, 24, 30],
      36,
      -52,
      [-14, 0, 8],
      [60, 22, -16],
      34,
      [-0.18, 0, -0.16],
      [0.18, 0, 0.20],
      { footLYawDeg: -14, footRYawDeg: -48 }
    ),
  },
  {
    t: 0.34,
    pose: p(
      [0, -0.11, 0],
      [0, -50, 0],
      [-10, -14, -4],
      [-6, -12, -4],
      [-32, 32, 38],
      48,
      -64,
      [-18, 0, 10],
      [46, 18, -28],
      52,
      [-0.18, 0, -0.16],
      [0.18, 0, 0.20],
      { trail: 0.2 }
    ),
  },
  {
    t: 0.50,
    pose: p(
      [0, -0.08, -0.04],
      [0, -14, 0],
      [-6, 8, -2],
      [-4, 10, -2],
      [56, -14, 20],
      28,
      46,
      [-8, 0, -10],
      [26, 18, -32],
      68,
      [-0.18, 0, -0.16],
      [0.18, 0, 0.20],
      { trail: 0.85 }
    ),
  },
  {
    t: 0.74,
    pose: p(
      [0, -0.09, -0.06],
      [0, 12, 0],
      [-10, 14, 2],
      [-6, 12, 2],
      [108, -36, 12],
      56,
      68,
      [-6, 0, -10],
      [26, 16, -28],
      72,
      [-0.18, 0, -0.10],
      [0.18, 0, 0.12],
      { trail: 0.25 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const DIVING_SAVE_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.14,
    // 1. Explosive wide push-off step (跨步蓄勢)
    pose: p(
      [0.06, -0.24, -0.10],
      [0, -28, -10],
      [-22, 10, 8],
      [-10, 8, 6],
      [56, -16, 30],
      48,
      -20,
      [8, 0, -6],
      [-12, 16, -34],
      58,
      [-0.26, 0, 0.24],
      [0.34, 0, -0.34],
      { footLPitchDeg: 18, footRPitchDeg: -10 }
    ),
  },
  {
    t: 0.34,
    // 2. Peak horizontal airborne extension & single-hand racket contact (伸展身體・單手持拍觸球)
    pose: p(
      [0.16, -0.46, -0.26],
      [0, -44, -26],
      [-34, 18, 16],
      [-16, 12, 12],
      [104, -10, 58],
      8,
      -28,
      [14, 0, -4],
      [-52, 18, -58],
      22,
      [-0.28, 0.14, 0.54],
      [0.36, 0.04, -0.76],
      { footLPitchDeg: 48, footRPitchDeg: -22, trail: 0.8 }
    ),
  },
  {
    t: 0.56,
    // 3. Controlled floor slide/landing (倒地緩衝)
    pose: p(
      [0.22, -0.58, -0.32],
      [18, -36, -34],
      [-28, 12, 18],
      [-12, 8, 12],
      [78, -22, 46],
      26,
      -18,
      [8, 0, -6],
      [-28, 24, -68],
      32,
      [-0.28, 0.06, 0.50],
      [0.32, 0.0, -0.56],
      { footLPitchDeg: 52, trail: 0.15 }
    ),
  },
  {
    t: 0.80,
    // 4. Push off floor with non-racket hand & knee tuck (撐起起身)
    pose: p(
      [0.10, -0.34, -0.14],
      [6, -18, -12],
      [-20, 6, 6],
      [-10, 4, 4],
      [42, -16, 22],
      68,
      -14,
      [6, 0, -6],
      [18, 20, -40],
      48,
      [-0.22, 0, 0.18],
      [0.24, 0, -0.22],
      { footLPitchDeg: 18 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const ENTRANCE_WAVE_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.30,
    pose: p(
      [0, -0.05, 0],
      [0, 4, 0],
      [3, 4, 0],
      [4, 6, 0],
      [112, -16, 26],
      48,
      20,
      [6, 0, -4],
      [18, 12, -12],
      68,
      [-0.20, 0, -0.04],
      [0.20, 0, 0.05],
      { footLYawDeg: 8, footRYawDeg: -8 }
    ),
  },
  {
    t: 0.58,
    pose: p(
      [0, -0.06, 0],
      [0, -4, 0],
      [2, -2, 0],
      [3, -4, 0],
      [104, -28, 36],
      62,
      -10,
      [10, 0, 6],
      [22, 14, -14],
      72,
      [-0.20, 0, -0.04],
      [0.20, 0, 0.05],
      { footLYawDeg: 8, footRYawDeg: -8 }
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const CELEBRATE_FIST_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.28,
    pose: p(
      [0, -0.17, 0.02],
      [0, -14, 0],
      [-6, -8, -4],
      [-4, -10, -4],
      [78, -22, 24],
      108,
      45,
      [12, 0, -8],
      [44, 24, -26],
      102,
      [-0.24, 0, -0.06],
      [0.24, 0, 0.08],
      { footLYawDeg: 14, footRYawDeg: -14 }
    ),
  },
  {
    t: 0.58,
    pose: p(
      [0, -0.07, -0.02],
      [0, 12, 0],
      [6, 10, 2],
      [8, 12, 2],
      [96, -10, 16],
      96,
      38,
      [8, 0, -6],
      [36, 18, -20],
      94,
      [-0.22, 0, -0.04],
      [0.22, 0, 0.06]
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const CELEBRATE_SKY_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.34,
    pose: p(
      [0, -0.04, 0],
      [0, 8, 0],
      [8, 6, -2],
      [10, 8, -2],
      [148, -6, 12],
      14,
      18,
      [4, 0, 0],
      [24, 16, -22],
      66,
      [-0.20, 0, -0.05],
      [0.20, 0, 0.05]
    ),
  },
  {
    t: 0.64,
    pose: p(
      [0, -0.05, 0],
      [0, 6, 0],
      [6, 4, 0],
      [8, 6, 0],
      [138, -10, 16],
      20,
      12,
      [4, 0, 0],
      [26, 14, -18],
      70,
      [-0.20, 0, -0.05],
      [0.20, 0, 0.05]
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

const DEJECTED_DROP_KEYFRAMES: Keyframe[] = [
  { t: 0.0, pose: READY_POSE },
  {
    t: 0.38,
    pose: p(
      [0, -0.15, 0.03],
      [0, 0, 0],
      [-20, 0, 0],
      [-18, 0, 0],
      [14, -8, 16],
      42,
      0,
      [-10, 0, 0],
      [12, 8, -16],
      36,
      [-0.20, 0, -0.04],
      [0.20, 0, 0.04]
    ),
  },
  {
    t: 0.68,
    pose: p(
      [0, -0.14, 0.02],
      [0, 0, 0],
      [-16, 0, 0],
      [-14, 0, 0],
      [18, -10, 14],
      52,
      0,
      [-6, 0, 0],
      [16, 10, -14],
      46,
      [-0.20, 0, -0.04],
      [0.20, 0, 0.04]
    ),
  },
  { t: 1.0, pose: READY_POSE },
];

export const ACTION_CLIP_MAP: Record<ActionAnimName, { duration: number; impactT?: number; keyframes: Keyframe[] }> = {
  READY: { duration: 0.4, keyframes: [{ t: 0, pose: READY_POSE }, { t: 1, pose: READY_POSE }] },
  SPLIT_STEP: { duration: 0.20, keyframes: SPLIT_STEP_KEYFRAMES },
  OVERHEAD_CLEAR: { duration: 0.54, keyframes: OVERHEAD_CLEAR_KEYFRAMES },
  OVERHEAD_DROP: { duration: 0.52, keyframes: OVERHEAD_DROP_KEYFRAMES },
  SMASH_JUMP: { duration: 0.58, impactT: 0.50, keyframes: SMASH_JUMP_KEYFRAMES },
  JUMP_SMASH: { duration: 0.68, keyframes: JUMP_SMASH_KEYFRAMES },
  AROUND_THE_HEAD: { duration: 0.56, keyframes: AROUND_THE_HEAD_KEYFRAMES },
  BACKHAND_OVERHEAD: { duration: 0.58, keyframes: BACKHAND_OVERHEAD_KEYFRAMES },
  NET_LUNGE_FH: { duration: 0.56, keyframes: NET_LUNGE_FH_KEYFRAMES },
  NET_LUNGE_BH: { duration: 0.56, keyframes: NET_LUNGE_BH_KEYFRAMES },
  UNDERARM_LIFT: { duration: 0.54, keyframes: UNDERARM_LIFT_KEYFRAMES },
  DRIVE_FH: { duration: 0.42, keyframes: DRIVE_FH_KEYFRAMES },
  DRIVE_BH: { duration: 0.42, keyframes: DRIVE_BH_KEYFRAMES },
  SERVE_LOW: { duration: 0.56, keyframes: SERVE_LOW_KEYFRAMES },
  SERVE_HIGH: { duration: 0.62, keyframes: SERVE_HIGH_KEYFRAMES },
  DIVING_SAVE: { duration: 1.16, impactT: 0.34, keyframes: DIVING_SAVE_KEYFRAMES },
  ENTRANCE_WAVE: { duration: 0.78, keyframes: ENTRANCE_WAVE_KEYFRAMES },
  CELEBRATE_FIST: { duration: 0.75, keyframes: CELEBRATE_FIST_KEYFRAMES },
  CELEBRATE_SKY: { duration: 0.78, keyframes: CELEBRATE_SKY_KEYFRAMES },
  DEJECTED_DROP: { duration: 0.76, keyframes: DEJECTED_DROP_KEYFRAMES },
};

export function clonePose(src: BiomechPose): BiomechPose {
  return {
    pelvisOffset: src.pelvisOffset.clone(),
    pelvisRot: src.pelvisRot.clone(),
    spineRot: src.spineRot.clone(),
    chestRot: src.chestRot.clone(),
    shoulderR: src.shoulderR.clone(),
    elbowR: src.elbowR,
    pronationR: src.pronationR,
    wristR: src.wristR.clone(),
    shoulderL: src.shoulderL.clone(),
    elbowL: src.elbowL,
    footL: src.footL.clone(),
    footR: src.footR.clone(),
    footLPitch: src.footLPitch,
    footRPitch: src.footRPitch,
    footLYaw: src.footLYaw,
    footRYaw: src.footRYaw,
    trailIntensity: src.trailIntensity,
  };
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpEuler(a: THREE.Euler, b: THREE.Euler, t: number, out: THREE.Euler): void {
  out.set(lerpAngle(a.x, b.x, t), lerpAngle(a.y, b.y, t), lerpAngle(a.z, b.z, t), a.order);
}

export function interpolatePoses(a: BiomechPose, b: BiomechPose, t: number, out: BiomechPose): BiomechPose {
  out.pelvisOffset.lerpVectors(a.pelvisOffset, b.pelvisOffset, t);
  lerpEuler(a.pelvisRot, b.pelvisRot, t, out.pelvisRot);
  lerpEuler(a.spineRot, b.spineRot, t, out.spineRot);
  lerpEuler(a.chestRot, b.chestRot, t, out.chestRot);
  lerpEuler(a.shoulderR, b.shoulderR, t, out.shoulderR);
  out.elbowR = lerpAngle(a.elbowR, b.elbowR, t);
  out.pronationR = lerpAngle(a.pronationR, b.pronationR, t);
  lerpEuler(a.wristR, b.wristR, t, out.wristR);
  lerpEuler(a.shoulderL, b.shoulderL, t, out.shoulderL);
  out.elbowL = lerpAngle(a.elbowL, b.elbowL, t);
  out.footL.lerpVectors(a.footL, b.footL, t);
  out.footR.lerpVectors(a.footR, b.footR, t);
  out.footLPitch = lerpAngle(a.footLPitch, b.footLPitch, t);
  out.footRPitch = lerpAngle(a.footRPitch, b.footRPitch, t);
  out.footLYaw = lerpAngle(a.footLYaw, b.footLYaw, t);
  out.footRYaw = lerpAngle(a.footRYaw, b.footRYaw, t);
  out.trailIntensity = lerpAngle(a.trailIntensity, b.trailIntensity, t);
  return out;
}

export function sampleClip(name: ActionAnimName, normTime: number, out: BiomechPose): BiomechPose {
  const clip = ACTION_CLIP_MAP[name];
  const kfs = clip.keyframes;
  const clamped = THREE.MathUtils.clamp(normTime, 0, 1);

  for (let i = 0; i < kfs.length - 1; i++) {
    const k0 = kfs[i];
    const k1 = kfs[i + 1];
    if (clamped >= k0.t && clamped <= k1.t) {
      const span = Math.max(1e-4, k1.t - k0.t);
      const localT = (clamped - k0.t) / span;
      const eased = localT * localT * (3 - 2 * localT);
      return interpolatePoses(k0.pose, k1.pose, eased, out);
    }
  }
  return interpolatePoses(kfs[kfs.length - 1].pose, kfs[kfs.length - 1].pose, 0, out);
}

/**
 * Generates authentic badminton footwork pose based on local velocity:
 * - Subtle idle athletic breathing & weight shift
 * - Forward/diagonal chasse sprint
 * - Sideways shuffle keeping chest open to net
 * - Side-on rear-court chasse retreat (rotates torso ~65 deg sideways, never walking backward stiffly)
 */
export function evaluateLocomotionPose(
  localVx: number,
  localVz: number,
  phase: number,
  breathPhase: number,
  out: BiomechPose
): BiomechPose {
  const speed = Math.hypot(localVx, localVz);
  if (speed < 0.25) {
    const base = clonePose(READY_POSE);
    const bob = Math.sin(breathPhase * 3.1) * 0.012;
    base.pelvisOffset.y += bob;
    base.shoulderR.x += Math.sin(breathPhase * 3.1) * 0.02;
    base.shoulderL.x += Math.sin(breathPhase * 3.1) * 0.018;
    return interpolatePoses(base, base, 0, out);
  }

  const moveBlend = THREE.MathUtils.clamp(speed / 5.5, 0, 1);
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const liftL = Math.max(0, s) * 0.12 * moveBlend;
  const liftR = Math.max(0, -s) * 0.12 * moveBlend;
  const stride = 0.26 * moveBlend;

  const isRetreating = localVz > 0.45;
  const isDiagonalCrossover =
    !isRetreating && Math.abs(localVx) > 1.5 && Math.abs(localVz) > 1.0 && speed > 3.1;
  const isLateral = Math.abs(localVx) > Math.abs(localVz) * 1.1;

  const base = clonePose(READY_POSE);
  base.pelvisOffset.y = -0.12 - 0.04 * moveBlend + Math.abs(s) * 0.025 * moveBlend;

  if (isRetreating) {
    const turnDir = localVx < -0.5 ? 1 : -1;
    base.pelvisRot.y = THREE.MathUtils.degToRad(64 * turnDir * moveBlend);
    base.spineRot.y = THREE.MathUtils.degToRad(-18 * turnDir * moveBlend);
    base.spineRot.x = THREE.MathUtils.degToRad(-12);
    // Racket raised early in rear-court preparation
    base.shoulderR.set(
      THREE.MathUtils.degToRad(58),
      THREE.MathUtils.degToRad(26),
      THREE.MathUtils.degToRad(52)
    );
    base.elbowR = THREE.MathUtils.degToRad(92);
    base.shoulderL.set(
      THREE.MathUtils.degToRad(62),
      THREE.MathUtils.degToRad(14),
      THREE.MathUtils.degToRad(-32)
    );
    // Rear-court chasse rhythm: trailing foot gathers toward lead foot each cycle
    const chasse = (s + 1) * 0.5;
    base.footL.set(-0.20, liftL, -0.06 + (chasse - 0.5) * stride * 0.9);
    base.footR.set(0.20, liftR, 0.06 - (chasse - 0.5) * stride * 0.9);
  } else if (isDiagonalCrossover) {
    // Fast diagonal Crossover step (交叉步): rear leg swings across midline past front foot
    const dirSign = Math.sign(localVx);
    const crossSwing = c * stride * 1.15 * dirSign;
    base.pelvisRot.y = THREE.MathUtils.degToRad(-32 * dirSign * moveBlend);
    base.spineRot.y = THREE.MathUtils.degToRad(20 * dirSign * moveBlend);
    base.spineRot.x = THREE.MathUtils.degToRad(-20 * moveBlend - 8);
    base.spineRot.z = THREE.MathUtils.degToRad(-10 * dirSign * moveBlend);
    base.shoulderR.set(
      THREE.MathUtils.degToRad(44 - 10 * s * dirSign),
      THREE.MathUtils.degToRad(-18 * dirSign),
      THREE.MathUtils.degToRad(20)
    );
    base.shoulderL.set(
      THREE.MathUtils.degToRad(28 + 14 * s * dirSign),
      THREE.MathUtils.degToRad(14 * dirSign),
      THREE.MathUtils.degToRad(-32)
    );
    base.footL.set(-0.14 + crossSwing * 0.95, liftL * 1.15, -c * stride * 0.85);
    base.footR.set(0.14 - crossSwing * 0.95, liftR * 1.15, c * stride * 0.85);
    base.footLYaw = THREE.MathUtils.degToRad(-14 * dirSign * moveBlend);
    base.footRYaw = THREE.MathUtils.degToRad(-14 * dirSign * moveBlend);
  } else if (isLateral) {
    // Lateral Chasse (側併步): lead foot opens wide, trailing foot draws close beside it
    const dirSign = Math.sign(localVx);
    const chasse = (s + 1) * 0.5;
    const spread = 0.14 + chasse * 0.24 * moveBlend;
    const glide = (chasse - 0.5) * 0.16 * dirSign * moveBlend;
    base.pelvisRot.y = THREE.MathUtils.degToRad(-16 * dirSign * moveBlend);
    base.spineRot.z = THREE.MathUtils.degToRad(-9 * dirSign * moveBlend);
    base.spineRot.x = THREE.MathUtils.degToRad(-17);
    base.pelvisOffset.y = -0.13 - 0.05 * moveBlend + Math.abs(c) * 0.032 * moveBlend;
    base.footL.set(-spread + glide, liftL, -0.04);
    base.footR.set(spread + glide, liftR, 0.04);
  } else {
    base.spineRot.x = THREE.MathUtils.degToRad(-18 * moveBlend - 10);
    base.pelvisRot.y = THREE.MathUtils.degToRad(-12 * Math.sign(localVx || 0.01) * moveBlend);
    base.shoulderR.set(
      THREE.MathUtils.degToRad(48),
      THREE.MathUtils.degToRad(-14),
      THREE.MathUtils.degToRad(16)
    );
    base.shoulderL.set(
      THREE.MathUtils.degToRad(20 - 14 * moveBlend),
      THREE.MathUtils.degToRad(12),
      THREE.MathUtils.degToRad(-30)
    );
    base.footL.set(-0.19, liftL, -c * stride);
    base.footR.set(0.19, liftR, c * stride);
  }

  base.footLPitch = liftL > 0.02 ? -0.18 : 0;
  base.footRPitch = liftR > 0.02 ? -0.18 : 0;
  return interpolatePoses(base, base, 0, out);
}
