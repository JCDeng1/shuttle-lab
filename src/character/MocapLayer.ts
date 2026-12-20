import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { ActionAnimName } from './BiomechPoses';
import type { RigDriveState } from './HumanRig';
import { assetUrl } from '../assets/assetUrl';

/**
 * Motion-capture layer (Mixamo clips on a hidden Mixamo skeleton).
 *
 * The gameplay animator still decides *what* the athlete does (which stroke, when it contacts, how fast
 * it moves); this layer picks matching motion-capture clips, time-warps strokes so the clip's own
 * contact frame lands on the gameplay contact, blends locomotion clips by speed and direction, and
 * exposes the resulting pose as root-space rotations per Mixamo bone.
 */

export interface MocapBundle {
  gltf: GLTF;
  /** clip name -> contact time (s): frame where the right hand moves fastest */
  contact: Map<string, number>;
}

let mocapPromise: Promise<MocapBundle> | null = null;

export function loadMocapClips(url = 'models/athlete/mocap.glb'): Promise<MocapBundle> {
  if (mocapPromise) return mocapPromise;
  mocapPromise = new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(assetUrl(url))
    .then((gltf) => ({ gltf, contact: analyseContacts(gltf) }));
  mocapPromise.catch(() => {
    mocapPromise = null;
  });
  return mocapPromise;
}

const STROKE_CLIPS = ['overhead', 'overhead2', 'backhand', 'forehand', 'underhand', 'dive_l', 'dive_r', 'jumpcatch', 'net_low', 'net_kill', 'net_high', 'net_thrust'];

/** Find each stroke's contact frame: peak right-hand speed between 25% and 90% of the clip. */
function analyseContacts(gltf: GLTF): Map<string, number> {
  const out = new Map<string, number>();
  const scene = cloneSkinned(gltf.scene);
  const hand = scene.getObjectByName('RightHand');
  if (!hand) return out;
  const mixer = new THREE.AnimationMixer(scene);
  const prev = new THREE.Vector3();
  const cur = new THREE.Vector3();
  for (const clip of gltf.animations) {
    if (!STROKE_CLIPS.includes(clip.name)) continue;
    const action = mixer.clipAction(clip);
    action.play();
    let best = clip.duration * 0.5;
    let bestSpeed = -1;
    const step = 1 / 30;
    for (let t = 0; t <= clip.duration; t += step) {
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      hand.getWorldPosition(cur);
      if (t > 0 && t >= clip.duration * 0.25 && t <= clip.duration * 0.9) {
        const v = cur.distanceTo(prev) / step;
        if (v > bestSpeed) {
          bestSpeed = v;
          best = t;
        }
      }
      prev.copy(cur);
    }
    action.stop();
    mixer.uncacheAction(clip);
    out.set(clip.name, best);
  }
  // apex of the two-footed jump (hips highest) for jump smashes
  const jump = gltf.animations.find((c) => c.name === 'jumpcatch');
  const hips = scene.getObjectByName('Hips');
  if (jump && hips) {
    const a = mixer.clipAction(jump);
    a.play();
    let bestT = jump.duration * 0.5;
    let bestY = -Infinity;
    for (let t = 0; t <= jump.duration; t += 1 / 30) {
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      const y = hips.getWorldPosition(cur).y;
      if (y > bestY) {
        bestY = y;
        bestT = t;
      }
    }
    a.stop();
    out.set('jumpcatch:apex', bestT);
  }
  return out;
}

/** gameplay action -> motion clip */
function clipForAction(action: ActionAnimName, drive: RigDriveState): string | null {
  switch (action) {
    case 'OVERHEAD_CLEAR':
      return 'overhead2';
    case 'SERVE_HIGH':
      return 'forehand'; // underarm swing, legs stay in the serving stance
    case 'OVERHEAD_DROP':
    case 'SMASH_JUMP':
    case 'JUMP_SMASH':
    case 'AROUND_THE_HEAD':
      return 'overhead';
    case 'BACKHAND_OVERHEAD':
    case 'DRIVE_BH':
    case 'NET_LUNGE_BH':
      return 'backhand';
    case 'DRIVE_FH':
      return 'forehand';
    case 'NET_LUNGE_FH':
      // taken high at the tape = a short downward kill; low = a deep lunge with a reach
      return (drive.contactLocal?.y ?? 0) > 1.4 ? 'net_kill' : 'net_low';
    case 'UNDERARM_LIFT':
      return 'net_low';
    case 'SERVE_LOW':
      return 'backhand'; // short backhand push, legs stay in the serving stance
    case 'DIVING_SAVE':
      return (drive.contactLocal?.x ?? 1) >= 0 ? 'dive_r' : 'dive_l';
    case 'CELEBRATE_FIST':
      return 'fistpump';
    case 'CELEBRATE_SKY':
    case 'ENTRANCE_WAVE':
      return 'cheer';
    case 'DEJECTED_DROP':
      return 'sad';
    default:
      return null; // READY / SPLIT_STEP -> locomotion set
  }
}

/**
 * Throwing clips stand in for overhead strokes; their legs (pitcher's knee lift and leg kick) are
 * wrong for badminton, so these strokes take only the upper body from the clip. The legs keep the
 * athlete's footwork, or a real two-footed jump for jump smashes.
 */
const LEG_SWAP = new Set(['overhead', 'overhead2']);
const LOWER_BONES = new Set([
  'Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
]);

const ONE_SHOT = new Set([
  'cheer', 'cheer2', 'sad', 'fistpump', 'headshake', 'frustr', 'sweat', 'look', 'tired', 'getup', 'getup2',
]);
/** Reactions requested by the game between points (or the automatic get-up after a dive). */
interface Reaction {
  clip: string;
  t: number;
  /** wall-clock length of the reaction; the clip is time-scaled to fit */
  dur: number;
  /** clip-time window [from, to] played over `dur` */
  from: number;
  to: number;
}
const LOCO = ['ready', 'idle', 'side_l', 'side_r', 'jog_f', 'jog_b'];

export class MocapLayer {
  public readonly root: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly weights = new Map<string, number>();
  private readonly bones = new Map<string, THREE.Object3D>();
  private readonly invRootQ = new THREE.Quaternion();
  /** second copy of the skeleton for the legs (see LEG_SWAP) */
  private readonly lowerRoot: THREE.Object3D;
  private readonly lowerMixer: THREE.AnimationMixer;
  private readonly lowerActions = new Map<string, THREE.AnimationAction>();
  private readonly lowerWeights = new Map<string, number>();
  private readonly lowerBones = new Map<string, THREE.Object3D>();
  public hipsBindY = 1;
  /** true while a stroke / dive / celebration clip dominates */
  public strokeWeight = 0;
  public activeStroke: string | null = null;
  /** 0..1 bell around the gameplay contact moment (for hand IK toward the real contact point) */
  public contactBlend = 0;
  /** 0..1: relaxed between-point stance (weight-shift idle, racket lowered) instead of the crouched ready */
  public relaxWeight = 0;
  /** set by the game: true while the rally is not live (point pause, waiting to serve) */
  public relaxed = false;
  private reaction: Reaction | null = null;
  private prevStroke: string | null = null;
  /** dive clip time reached when the dive action ended (get-up starts from the same body posture) */

  constructor(private readonly bundle: MocapBundle) {
    this.root = cloneSkinned(bundle.gltf.scene);
    this.root.updateMatrixWorld(true);
    this.root.traverse((o) => this.bones.set(o.name, o));
    this.mixer = new THREE.AnimationMixer(this.root);
    for (const clip of bundle.gltf.animations) {
      const a = this.mixer.clipAction(clip);
      a.enabled = true;
      a.setEffectiveWeight(0);
      a.play();
      if (STROKE_CLIPS.includes(clip.name) || ONE_SHOT.has(clip.name)) a.paused = true;
      this.actions.set(clip.name, a);
      this.weights.set(clip.name, 0);
    }
    const hips = this.bones.get('Hips');
    if (hips) this.hipsBindY = hips.getWorldPosition(new THREE.Vector3()).y;
    this.lowerRoot = cloneSkinned(bundle.gltf.scene);
    this.lowerRoot.updateMatrixWorld(true);
    this.lowerRoot.traverse((o) => this.lowerBones.set(o.name, o));
    this.lowerMixer = new THREE.AnimationMixer(this.lowerRoot);
    for (const clip of bundle.gltf.animations) {
      const a = this.lowerMixer.clipAction(clip);
      a.enabled = true;
      a.setEffectiveWeight(0);
      a.play();
      if (STROKE_CLIPS.includes(clip.name) || ONE_SHOT.has(clip.name)) a.paused = true;
      this.lowerActions.set(clip.name, a);
      this.lowerWeights.set(clip.name, 0);
    }
    this.root.getWorldQuaternion(this.invRootQ).invert();
  }

  /** Play a between-point reaction (fist pump, head shake, catching breath ...). */
  public playReaction(clip: string, dur?: number, from = 0, to?: number): void {
    const a = this.actions.get(clip);
    if (!a) return;
    const D = a.getClip().duration;
    const end = Math.min(D, to ?? D);
    const r = { clip, t: 0, dur: dur ?? end - from, from, to: end };
    // still on the floor after a dive: gesture once back on the feet
    const down = (this.reaction?.clip.startsWith('getup') ?? false) || (this.activeStroke?.startsWith('dive') ?? false);
    if (down && !clip.startsWith('getup')) {
      this.pendingReaction = r;
      return;
    }
    this.reaction = r;
  }

  private pendingReaction: Reaction | null = null;

  /** true while the athlete is diving or getting back up */
  public get isDown(): boolean {
    return (this.reaction?.clip.startsWith('getup') ?? false) || (this.activeStroke?.startsWith('dive') ?? false);
  }

  public get reactionActive(): string | null {
    return this.reaction?.clip ?? null;
  }

  public has(name: string): boolean {
    return this.actions.has(name);
  }

  public bone(name: string): THREE.Object3D | undefined {
    return this.bones.get(name);
  }

  /** Bind-pose world (model-space) quaternion of a bone; valid before the first update. */
  public bindQuat(name: string): THREE.Quaternion {
    return this.bones.get(name)!.getWorldQuaternion(new THREE.Quaternion());
  }

  public bindPos(name: string): THREE.Vector3 {
    return this.bones.get(name)!.getWorldPosition(new THREE.Vector3());
  }

  /** Advance clips from the gameplay drive state; afterwards bone world matrices are current. */
  public update(dt: number, drive: RigDriveState): void {
    const target = new Map<string, number>();
    for (const k of this.actions.keys()) target.set(k, 0);
    this.activeStroke = null;
    this.contactBlend = 0;

    let clip = drive.action ? clipForAction(drive.action, drive) : null;
    // dive finished -> get up from the floor instead of popping back to the stance
    if (this.prevStroke && this.prevStroke.startsWith('dive') && clip !== this.prevStroke && !(clip && STROKE_CLIPS.includes(clip))) {
      if (this.has('getup')) this.playReaction('getup', 0.8, 0.3);
    }
    const isStroke = !!clip && STROKE_CLIPS.includes(clip);
    if (isStroke) {
      if (this.reaction?.clip.startsWith('getup')) this.reaction = null; // a new shot interrupts the get-up
    } else if (this.reaction) {
      clip = null; // the reaction owns the body (drive celebrations are replaced by it)
    }
    this.prevStroke = isStroke ? clip : null;
    // a between-point gesture ends as soon as the athlete starts walking (no sliding gestures)
    if (this.reaction && !this.reaction.clip.startsWith('getup') && Math.hypot(drive.localVel.x, drive.localVel.z) > 0.35) {
      this.reaction = null;
    }
    this.relaxWeight += ((this.relaxed && !isStroke ? 1 : 0) - this.relaxWeight) * (1 - Math.exp(-4 * dt));
    if (!isStroke && this.reaction) {
      const r = this.reaction;
      r.t += dt;
      const a = this.actions.get(r.clip)!;
      const k = Math.min(1, r.t / Math.max(0.05, r.dur));
      a.time = THREE.MathUtils.clamp(r.from + (r.to - r.from) * k, 0, a.getClip().duration - 0.001);
      target.set(r.clip, 1);
      this.activeStroke = r.clip;
      if (r.t >= r.dur) {
        this.reaction = null;
        if (r.clip.startsWith('getup') && this.pendingReaction) {
          this.reaction = this.pendingReaction;
          this.pendingReaction = null;
        }
      }
    } else if (clip && this.actions.has(clip)) {
      const a = this.actions.get(clip)!;
      const D = a.getClip().duration;
      let t: number;
      if (ONE_SHOT.has(clip)) {
        t = Math.min(D - 0.01, drive.normT * Math.min(D, drive.duration * 1.6));
      } else {
        const c = this.bundle.contact.get(clip) ?? D * 0.5;
        const isDive = clip.startsWith('dive');
        // a low serve is a short push: only a small slice of the clip around contact
        const compact = drive.action === 'SERVE_LOW';
        const pre = Math.min(c, compact ? 0.24 : 0.62);
        // a dive plays all the way down to the floor; strokes only show the follow-through
        const post = isDive ? D - c - 0.02 : Math.min(D - c, compact ? 0.2 : 0.55);
        const it = Math.max(0.05, drive.impactT);
        t =
          drive.normT <= it
            ? c - pre * (1 - drive.normT / it)
            : c + post * Math.min(1, (drive.normT - it) / Math.max(0.05, 1 - it));
        this.contactBlend = Math.exp(-Math.pow((drive.normT - it) / 0.09, 2));
      }
      a.time = THREE.MathUtils.clamp(t, 0, D - 0.001);
      target.set(clip, 1);
      this.activeStroke = clip;
    } else {
      this.fillLoco(drive, target);
    }

    // Legs: overhead throws and serves keep the athlete's footwork; jump smashes get a real jump.
    const lower = new Map(target);
    const legClip = isStroke && !this.reaction ? clip : null;
    const isServe = drive.action === 'SERVE_LOW' || drive.action === 'SERVE_HIGH';
    const isJump = drive.action === 'SMASH_JUMP' || drive.action === 'JUMP_SMASH';
    let subClip: string | null = null;
    let subT: number | null = null;
    const isNetBH = drive.action === 'NET_LUNGE_BH';
    if (legClip && (LEG_SWAP.has(legClip) || isServe || isNetBH)) {
      lower.set(legClip, 0);
      // legs from another clip, timed so its key moment (jump apex / lunge contact) meets the hit
      const sub = isJump ? 'jumpcatch' : isNetBH ? 'net_low' : null;
      const sa = sub ? this.actions.get(sub) : undefined;
      if (sub && sa) {
        const D = sa.getClip().duration;
        const key = sub === 'jumpcatch' ? this.bundle.contact.get('jumpcatch:apex') ?? D * 0.4 : this.bundle.contact.get(sub) ?? D * 0.5;
        const it = Math.max(0.05, drive.impactT);
        const pre = Math.min(key, sub === 'jumpcatch' ? 0.5 : 0.62);
        const post = Math.min(D - key, sub === 'jumpcatch' ? 0.6 : 0.55);
        subT =
          drive.normT <= it
            ? key - pre * (1 - drive.normT / it)
            : key + post * Math.min(1, (drive.normT - it) / Math.max(0.05, 1 - it));
        subClip = sub;
        lower.set(sub, 1);
      } else {
        this.fillLoco(drive, lower);
      }
    }

    this.strokeWeight = Math.min(1, this.blend(target, this.weights, this.actions, dt));
    this.blend(lower, this.lowerWeights, this.lowerActions, dt);
    // manually timed clips play the same frame on both skeletons (except the swapped-in jump)
    for (const [k, a] of this.actions) {
      if (!a.paused) continue;
      const b = this.lowerActions.get(k);
      if (b) b.time = a.time;
    }
    if (subClip && subT !== null) {
      const j = this.lowerActions.get(subClip)!;
      j.time = THREE.MathUtils.clamp(subT, 0, j.getClip().duration - 0.001);
    }
    this.mixer.update(dt);
    this.root.updateMatrixWorld(true);
    this.lowerMixer.update(dt);
    this.lowerRoot.updateMatrixWorld(true);
  }

  /** Smooth cross-fades (fast into strokes, softer between locomotion clips); returns stroke weight. */
  private blend(
    target: Map<string, number>,
    weights: Map<string, number>,
    actions: Map<string, THREE.AnimationAction>,
    dt: number,
  ): number {
    let strokeW = 0;
    for (const [k, a] of actions) {
      const goal = target.get(k) ?? 0;
      const cur = weights.get(k) ?? 0;
      const rate = goal > cur && (STROKE_CLIPS.includes(k) || ONE_SHOT.has(k)) ? 26 : 10;
      const w = cur + (goal - cur) * (1 - Math.exp(-rate * dt));
      weights.set(k, w);
      a.setEffectiveWeight(w);
      if (STROKE_CLIPS.includes(k) || ONE_SHOT.has(k)) strokeW += w;
    }
    // normalise so partial fades never shrink the pose toward the bind pose
    let total = 0;
    for (const w of weights.values()) total += w;
    if (total > 1e-3 && Math.abs(total - 1) > 1e-3) {
      for (const [k, a] of actions) a.setEffectiveWeight((weights.get(k) ?? 0) / total);
    }
    return strokeW;
  }

  /** Locomotion blend into `target`: ready stance at rest, sidesteps / jogs by direction. */
  private fillLoco(drive: RigDriveState, target: Map<string, number>): void {
    const vx = drive.localVel.x; // + = athlete's right
    const fwd = -drive.localVel.z; // + = forward
    const speed = Math.hypot(vx, fwd);
    const move = THREE.MathUtils.smoothstep(speed, 0.25, 1.3);
    const rest = this.has('ready') ? 'ready' : 'idle';
    const calm = this.has('shift') ? 'shift' : 'idle';
    target.set(rest, (1 - move) * (1 - this.relaxWeight));
    if (this.has(calm)) target.set(calm, (target.get(calm) ?? 0) + (1 - move) * this.relaxWeight);
    if (speed > 0.01 && move > 0) {
      const dirs: Array<[string, number]> = [
        ['side_r', Math.max(0, vx) / speed],
        ['side_l', Math.max(0, -vx) / speed],
        ['jog_f', Math.max(0, fwd) / speed],
        ['jog_b', Math.max(0, -fwd) / speed],
      ];
      let sum = 0;
      for (const [k, w] of dirs) if (this.has(k)) sum += w;
      for (const [k, w] of dirs) {
        if (!this.has(k) || sum <= 0) continue;
        target.set(k, (move * w) / sum);
        const natural = k.startsWith('side') ? 1.6 : 3.0;
        const ts = THREE.MathUtils.clamp(speed / natural, 0.6, 1.8);
        this.actions.get(k)!.setEffectiveTimeScale(ts);
        this.lowerActions.get(k)?.setEffectiveTimeScale(ts);
      }
    }
  }

  /** Current model-space rotation of a bone. */
  public worldQuat(name: string, out: THREE.Quaternion): THREE.Quaternion {
    return (LOWER_BONES.has(name) ? this.lowerBones : this.bones).get(name)!.getWorldQuaternion(out);
  }

  public worldPos(name: string, out: THREE.Vector3): THREE.Vector3 {
    return (LOWER_BONES.has(name) ? this.lowerBones : this.bones).get(name)!.getWorldPosition(out);
  }

  public get loco(): string[] {
    return LOCO;
  }
}
