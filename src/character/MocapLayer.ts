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
  return out;
}

/** gameplay action -> motion clip */
function clipForAction(action: ActionAnimName, drive: RigDriveState): string | null {
  switch (action) {
    case 'OVERHEAD_CLEAR':
    case 'SERVE_HIGH':
      return 'overhead2';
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
      return 'underhand';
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
    this.root.getWorldQuaternion(this.invRootQ).invert();
  }

  /** Play a between-point reaction (fist pump, head shake, catching breath ...). */
  public playReaction(clip: string, dur?: number, from = 0, to?: number): void {
    const a = this.actions.get(clip);
    if (!a) return;
    const D = a.getClip().duration;
    const end = Math.min(D, to ?? D);
    this.reaction = { clip, t: 0, dur: dur ?? end - from, from, to: end };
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
    this.relaxWeight += ((this.relaxed && !isStroke ? 1 : 0) - this.relaxWeight) * (1 - Math.exp(-4 * dt));
    if (!isStroke && this.reaction) {
      const r = this.reaction;
      r.t += dt;
      const a = this.actions.get(r.clip)!;
      const k = Math.min(1, r.t / Math.max(0.05, r.dur));
      a.time = THREE.MathUtils.clamp(r.from + (r.to - r.from) * k, 0, a.getClip().duration - 0.001);
      target.set(r.clip, 1);
      this.activeStroke = r.clip;
      if (r.t >= r.dur) this.reaction = null;
    } else if (clip && this.actions.has(clip)) {
      const a = this.actions.get(clip)!;
      const D = a.getClip().duration;
      let t: number;
      if (ONE_SHOT.has(clip)) {
        t = Math.min(D - 0.01, drive.normT * Math.min(D, drive.duration * 1.6));
      } else {
        const c = this.bundle.contact.get(clip) ?? D * 0.5;
        const isDive = clip.startsWith('dive');
        const pre = Math.min(c, 0.62);
        // a dive plays all the way down to the floor; strokes only show the follow-through
        const post = isDive ? D - c - 0.02 : Math.min(D - c, 0.55);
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
      // locomotion blend: ready stance at rest, sidesteps / jogs by direction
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
          const a = this.actions.get(k)!;
          const natural = k.startsWith('side') ? 1.6 : 3.0;
          a.setEffectiveTimeScale(THREE.MathUtils.clamp(speed / natural, 0.6, 1.8));
        }
      }
    }

    // smooth cross-fades (fast into strokes, softer between locomotion clips)
    let strokeW = 0;
    for (const [k, a] of this.actions) {
      const goal = target.get(k) ?? 0;
      const rate = goal > (this.weights.get(k) ?? 0) && (STROKE_CLIPS.includes(k) || ONE_SHOT.has(k)) ? 26 : 10;
      const w = (this.weights.get(k) ?? 0) + (goal - (this.weights.get(k) ?? 0)) * (1 - Math.exp(-rate * dt));
      this.weights.set(k, w);
      a.setEffectiveWeight(w);
      if (STROKE_CLIPS.includes(k) || ONE_SHOT.has(k)) strokeW += w;
    }
    this.strokeWeight = Math.min(1, strokeW);
    // normalise so partial fades never shrink the pose toward the bind pose
    let total = 0;
    for (const w of this.weights.values()) total += w;
    if (total > 1e-3 && Math.abs(total - 1) > 1e-3) {
      for (const [k, a] of this.actions) a.setEffectiveWeight((this.weights.get(k) ?? 0) / total);
    }
    this.mixer.update(dt);
    this.root.updateMatrixWorld(true);
  }

  /** Current model-space rotation of a bone. */
  public worldQuat(name: string, out: THREE.Quaternion): THREE.Quaternion {
    return this.bones.get(name)!.getWorldQuaternion(out);
  }

  public worldPos(name: string, out: THREE.Vector3): THREE.Vector3 {
    return this.bones.get(name)!.getWorldPosition(out);
  }

  public get loco(): string[] {
    return LOCO;
  }
}
