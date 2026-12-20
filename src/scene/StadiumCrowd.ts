import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assetUrl } from '../assets/assetUrl';

/**
 * Tiered stands, molded seats and an instanced crowd of realistic seated people
 * (MakeHuman CC0 low-poly bodies posed offline by tools/athlete/gen_crowd.py).
 *
 * Every spectator is one instance in a "sit" body mesh, a "cheer" (standing, arms up) body mesh and a
 * head mesh; per-instance shirt / trouser / skin / hair colours are mixed in the shader from the
 * vertex-colour masks baked into the meshes. Before the crowd model loads, seats are simply empty.
 */

export interface CrowdReaction {
  kind: 'cheer' | 'groan';
  intensity: number;
  /** seconds since the reaction started */
  age: number;
  duration: number;
}

interface Slot {
  x: number;
  y: number; // seat surface height
  z: number;
  rotY: number;
  phase: number;
  freq: number;
  gender: 'm' | 'f';
  scale: number;
  shirt: THREE.Color;
  pants: THREE.Color;
  skin: THREE.Color;
  hair: THREE.Color;
  /** index inside its gender's instanced meshes */
  index: number;
}

interface GenderMeshes {
  sit: THREE.InstancedMesh;
  cheer: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  slots: Slot[];
  neckSit: THREE.Vector3;
  neckCheer: THREE.Vector3;
  active: number;
}

const ROWS = 6;
const TREAD_DEPTH = 0.82;
const RISER = 0.4;
const FIRST_TREAD_Y = 0.5;
const SEAT_PITCH = 0.55;
const SEAT_HEIGHT = 0.44;
const BACK_FRONT_Z = 10.4; // back stand (behind the far court) front edge, at -Z
const SIDE_FRONT_X = 7.2; // side stands front edge
const AISLE_EVERY = 12;

const SHIRTS = [0xf8fafc, 0x1e3a8a, 0xdc2626, 0x111827, 0x0f766e, 0xf59e0b, 0x6b7280, 0x7c3aed, 0x0ea5e9, 0x15803d, 0xbe185d, 0x9ca3af, 0xfde68a, 0x334155];
const PANTS = [0x1f2937, 0x1e3a5f, 0x374151, 0x111827, 0x4b5563, 0x2b3a55, 0x57534e, 0xd6d3d1];
const SKINS = [0xf1c7a5, 0xe0ac87, 0xd49a6a, 0xc68642, 0x8d5524, 0xf3d1b5, 0xe8b98f];
const HAIRS = [0x111111, 0x1c1410, 0x2b1d14, 0x3b2a1e, 0x4a3426, 0x6b4f3a, 0x9a8a78, 0xbfa77a];
const SEAT_COLORS = [0x1d4ed8, 0x1e40af, 0x0e7490];

export interface OfficialSpec {
  x: number;
  /** seat surface height */
  y: number;
  z: number;
  rotY: number;
  gender: 'm' | 'f';
  /** parent object (e.g. the umpire chair group, which moves on end changes); defaults to the crowd group */
  parent?: THREE.Object3D;
  /** add a plain chair under the official */
  chair?: boolean;
}

export class StadiumCrowd {
  public readonly group = new THREE.Group();
  private readonly slots: Slot[] = [];
  private genders: Record<'m' | 'f', GenderMeshes> | null = null;
  private time = 0;
  private activeTotal = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly mat4 = new THREE.Matrix4();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly tmpV = new THREE.Vector3();
  private loaded = false;
  private geos: Map<string, THREE.BufferGeometry> | null = null;
  private seatGeo: THREE.BufferGeometry | null = null;
  private officialSpecs: OfficialSpec[] = [];
  private readonly officialObjects: THREE.Object3D[] = [];

  constructor() {
    this.group.name = 'stadium-crowd';
    this.buildStands();
  }

  public get totalSpectators(): number {
    return this.slots.length;
  }

  public isLoaded(): boolean {
    return this.loaded;
  }

  // -------------------------------------------------------------------------------------------
  // Stands & seats
  // -------------------------------------------------------------------------------------------

  private buildStands(): void {
    let rng = 424242;
    const rand = () => {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      return rng / 4294967296;
    };
    const concrete: THREE.BufferGeometry[] = [];
    const riserGeo: THREE.BufferGeometry[] = [];
    const railGeo: THREE.BufferGeometry[] = [];
    const seatSpots: Array<{ x: number; y: number; z: number; rotY: number; color: number }> = [];

    const rail = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r = 0.022) => {
      const a = new THREE.Vector3(ax, ay, az);
      const b = new THREE.Vector3(bx, by, bz);
      const len = a.distanceTo(b);
      const g = new THREE.CylinderGeometry(r, r, len, 8);
      g.applyMatrix4(
        new THREE.Matrix4().compose(
          a.clone().add(b).multiplyScalar(0.5),
          new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      railGeo.push(g);
    };

    // A stand is described in its own frame: rows run along local X (length `len`), stepping back along -Z,
    // spectators face +Z. `place` maps the local frame into the arena.
    const stand = (len: number, place: THREE.Matrix4, rotY: number, seatColor: number) => {
      const perRow = Math.floor(len / SEAT_PITCH);
      for (let r = 0; r < ROWS; r++) {
        const treadY = FIRST_TREAD_Y + r * RISER;
        const front = -r * TREAD_DEPTH;
        const back = front - TREAD_DEPTH;
        // solid tier block from the floor up to this tread
        const blk = new THREE.BoxGeometry(len, treadY, TREAD_DEPTH);
        blk.translate(0, treadY / 2, (front + back) / 2);
        blk.applyMatrix4(place);
        concrete.push(blk);
        // lighter riser face (front of the step)
        const riser = new THREE.PlaneGeometry(len, RISER * 0.92);
        riser.translate(0, treadY - RISER * 0.5, front + 0.002);
        riser.applyMatrix4(place);
        riserGeo.push(riser);
        for (let i = 0; i < perRow; i++) {
          if ((i + 1) % AISLE_EVERY === 0) continue; // aisle
          const lx = -len / 2 + SEAT_PITCH * (i + 0.5);
          const lz = back + 0.3;
          const p = new THREE.Vector3(lx, treadY + SEAT_HEIGHT, lz).applyMatrix4(place);
          seatSpots.push({ x: p.x, y: p.y, z: p.z, rotY, color: seatColor });
        }
        // aisle steps (half-height step in each aisle)
        for (let i = AISLE_EVERY - 1; i < perRow; i += AISLE_EVERY) {
          const lx = -len / 2 + SEAT_PITCH * (i + 0.5);
          const st = new THREE.BoxGeometry(SEAT_PITCH * 0.9, RISER / 2, TREAD_DEPTH / 2);
          st.translate(lx, treadY + RISER / 4, front - TREAD_DEPTH * 0.25);
          st.applyMatrix4(place);
          concrete.push(st);
        }
      }
      // front safety rail along the first row
      const a = new THREE.Vector3(-len / 2, FIRST_TREAD_Y + 0.85, 0.05).applyMatrix4(place);
      const b = new THREE.Vector3(len / 2, FIRST_TREAD_Y + 0.85, 0.05).applyMatrix4(place);
      rail(a.x, a.y, a.z, b.x, b.y, b.z, 0.025);
      for (let t = 0; t <= 1.0001; t += 1 / 10) {
        const p = new THREE.Vector3(-len / 2 + t * len, 0, 0.05).applyMatrix4(place);
        rail(p.x, FIRST_TREAD_Y, p.z, p.x, FIRST_TREAD_Y + 0.85, p.z, 0.018);
      }
    };

    // back stand behind the far (AI) court: faces +Z
    stand(20.4, new THREE.Matrix4().makeTranslation(0, 0, -BACK_FRONT_Z), 0, SEAT_COLORS[0]);
    // side stands: local +Z points at the court centre
    for (const s of [-1, 1]) {
      const rot = s < 0 ? Math.PI / 2 : -Math.PI / 2;
      const m = new THREE.Matrix4().makeRotationY(rot).setPosition(s * SIDE_FRONT_X, 0, 0);
      stand(19.8, m, rot, SEAT_COLORS[s < 0 ? 1 : 2]);
    }

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.92 });
    const riserMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.85 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.3 });
    const tiers = new THREE.Mesh(mergeGeometries(concrete.map((g) => g.toNonIndexed()), false), concreteMat);
    tiers.receiveShadow = true;
    const risers = new THREE.Mesh(mergeGeometries(riserGeo, false), riserMat);
    const rails = new THREE.Mesh(mergeGeometries(railGeo, false), railMat);
    this.group.add(tiers, risers, rails);

    // molded plastic stadium seats (pan + backrest + stem), one instanced mesh
    const seatParts: THREE.BufferGeometry[] = [];
    const pan = new THREE.BoxGeometry(0.46, 0.045, 0.4);
    pan.rotateX(-0.06);
    pan.translate(0, -0.022, 0.02);
    seatParts.push(pan.toNonIndexed());
    const lip = new THREE.CylinderGeometry(0.024, 0.024, 0.46, 8);
    lip.rotateZ(Math.PI / 2);
    lip.translate(0, -0.03, 0.22);
    seatParts.push(lip.toNonIndexed());
    const backrest = new THREE.BoxGeometry(0.44, 0.4, 0.04);
    backrest.rotateX(-0.16);
    backrest.translate(0, 0.21, -0.2);
    seatParts.push(backrest.toNonIndexed());
    const stem = new THREE.BoxGeometry(0.06, SEAT_HEIGHT - 0.04, 0.06);
    stem.translate(0, -(SEAT_HEIGHT - 0.04) / 2 - 0.04, -0.05);
    seatParts.push(stem.toNonIndexed());
    const seatGeo = mergeGeometries(seatParts, false);
    this.seatGeo = seatGeo;
    const seatMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.0 });
    const seats = new THREE.InstancedMesh(seatGeo, seatMat, seatSpots.length);
    const c = new THREE.Color();
    seatSpots.forEach((s, i) => {
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(0, s.rotY, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      seats.setMatrixAt(i, this.dummy.matrix);
      seats.setColorAt(i, c.setHex(s.color));
    });
    seats.instanceMatrix.needsUpdate = true;
    this.group.add(seats);

    // occupy ~78% of the seats; shuffle so a lower quality tier thins the whole crowd evenly
    const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
    for (const s of seatSpots) {
      if (rand() > 0.78) continue;
      const gender: 'm' | 'f' = rand() < 0.55 ? 'm' : 'f';
      this.slots.push({
        x: s.x,
        y: s.y,
        z: s.z,
        rotY: s.rotY + (rand() - 0.5) * 0.22,
        phase: rand() * Math.PI * 2,
        freq: 1.1 + rand() * 0.9,
        gender,
        scale: (gender === 'm' ? 1.0 : 1.02) * (0.94 + rand() * 0.1),
        shirt: new THREE.Color(pick(SHIRTS)).multiplyScalar(0.82 + rand() * 0.18),
        pants: new THREE.Color(pick(PANTS)),
        skin: new THREE.Color(pick(SKINS)),
        hair: new THREE.Color(pick(HAIRS)),
        index: 0,
      });
    }
    for (let i = this.slots.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [this.slots[i], this.slots[j]] = [this.slots[j], this.slots[i]];
    }
    this.activeTotal = this.slots.length;
  }

  // -------------------------------------------------------------------------------------------
  // People
  // -------------------------------------------------------------------------------------------

  public load(baseUrl = 'models/crowd/'): Promise<void> {
    return Promise.all([
      new GLTFLoader().loadAsync(assetUrl(baseUrl + 'crowd.glb')),
      fetch(assetUrl(baseUrl + 'crowd_meta.json')).then((r) => r.json()),
    ]).then(([gltf, meta]) => {
      const geos = new Map<string, THREE.BufferGeometry>();
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) geos.set(m.name, m.geometry);
      });
      const result = {} as Record<'m' | 'f', GenderMeshes>;
      for (const g of ['m', 'f'] as const) {
        const slots = this.slots.filter((s) => s.gender === g);
        slots.forEach((s, i) => (s.index = i));
        const n = Math.max(1, slots.length);
        const attrs = {
          aShirt: new Float32Array(n * 3),
          aPants: new Float32Array(n * 3),
          aSkin: new Float32Array(n * 3),
          aHair: new Float32Array(n * 3),
        };
        slots.forEach((s, i) => {
          s.shirt.toArray(attrs.aShirt, i * 3);
          s.pants.toArray(attrs.aPants, i * 3);
          s.skin.toArray(attrs.aSkin, i * 3);
          s.hair.toArray(attrs.aHair, i * 3);
        });
        const make = (name: string, isHead: boolean) => {
          const src = geos.get(name);
          if (!src) throw new Error(`crowd mesh ${name} missing`);
          const geo = src.clone();
          for (const [k, arr] of Object.entries(attrs)) geo.setAttribute(k, new THREE.InstancedBufferAttribute(arr, 3));
          const mesh = new THREE.InstancedMesh(geo, crowdMaterial(isHead), n);
          mesh.frustumCulled = false;
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          for (let i = 0; i < n; i++) mesh.setMatrixAt(i, this.zero);
          this.group.add(mesh);
          return mesh;
        };
        const neck = (k: string) => new THREE.Vector3().fromArray(meta[k].neck as number[]);
        result[g] = {
          sit: make(`sit_body_${g}`, false),
          cheer: make(`cheer_body_${g}`, false),
          head: make(`sit_head_${g}`, true),
          slots,
          neckSit: neck(`sit_${g}`),
          neckCheer: neck(`cheer_${g}`),
          active: slots.length,
        };
      }
      this.genders = result;
      this.geos = geos;
      this.loaded = true;
      this.buildOfficials();
      this.setActiveCount(this.activeTotal);
      this.update(0, 0, null, true);
    });
  }

  /** Umpire, service judge and line judges: seated bodies in officials' blazers. */
  public setOfficials(specs: OfficialSpec[]): void {
    this.officialSpecs = specs;
    this.buildOfficials();
  }

  private buildOfficials(): void {
    if (!this.geos || !this.seatGeo) return;
    for (const o of this.officialObjects) o.removeFromParent();
    this.officialObjects.length = 0;
    const blazer = new THREE.Color(0x1f2a44);
    const trousers = new THREE.Color(0x2d3748);
    const chairMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.6 });
    this.officialSpecs.forEach((sp, k) => {
      const parent = sp.parent ?? this.group;
      const skin = new THREE.Color(SKINS[(k * 3 + 1) % SKINS.length]);
      const hair = new THREE.Color(HAIRS[k % 3]);
      const attrs = (geo: THREE.BufferGeometry) => {
        geo.setAttribute('aShirt', new THREE.InstancedBufferAttribute(new Float32Array(blazer.toArray()), 3));
        geo.setAttribute('aPants', new THREE.InstancedBufferAttribute(new Float32Array(trousers.toArray()), 3));
        geo.setAttribute('aSkin', new THREE.InstancedBufferAttribute(new Float32Array(skin.toArray()), 3));
        geo.setAttribute('aHair', new THREE.InstancedBufferAttribute(new Float32Array(hair.toArray()), 3));
        return geo;
      };
      const body = new THREE.InstancedMesh(attrs(this.geos!.get(`sit_body_${sp.gender}`)!.clone()), crowdMaterial(false), 1);
      const head = new THREE.InstancedMesh(attrs(this.geos!.get(`sit_head_${sp.gender}`)!.clone()), crowdMaterial(true), 1);
      const d = this.dummy;
      d.position.set(sp.x, sp.y, sp.z);
      d.rotation.set(0.04, sp.rotY, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      body.setMatrixAt(0, d.matrix);
      // neck offset comes from the same pose the crowd uses
      const neck = this.genders![sp.gender].neckSit.clone().applyMatrix4(d.matrix);
      d.position.copy(neck);
      d.rotation.set(0.1, sp.rotY, 0);
      d.updateMatrix();
      head.setMatrixAt(0, d.matrix);
      for (const m of [body, head]) {
        m.castShadow = true;
        m.frustumCulled = false;
        parent.add(m);
        this.officialObjects.push(m);
      }
      if (sp.chair) {
        const chair = new THREE.Mesh(this.seatGeo!, chairMat);
        chair.position.set(sp.x, sp.y, sp.z);
        chair.rotation.y = sp.rotY;
        chair.castShadow = true;
        parent.add(chair);
        this.officialObjects.push(chair);
      }
    });
  }

  /** Show only the first `count` spectators of the shuffled order (quality tiers thin the crowd evenly). */
  public setActiveCount(count: number): void {
    this.activeTotal = Math.max(0, Math.min(this.slots.length, Math.round(count)));
    if (!this.genders) return;
    const shown = new Set(this.slots.slice(0, this.activeTotal));
    for (const g of ['m', 'f'] as const) {
      const gm = this.genders[g];
      // hide the ones beyond the cut; the per-gender order follows the global shuffle
      let active = 0;
      gm.slots.forEach((s, i) => {
        if (shown.has(s)) active = i + 1;
      });
      gm.active = active;
      for (const mesh of [gm.sit, gm.cheer, gm.head]) {
        mesh.count = active;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  /**
   * Animate the crowd. `tension` 0..1 leans fans toward the court during long rallies; a cheer makes a
   * share of the crowd stand with arms up, a groan slumps them back.
   */
  public update(dt: number, tension: number, react: CrowdReaction | null, sway: boolean): void {
    if (!this.genders) return;
    this.time += dt;
    const d = this.dummy;
    for (const g of ['m', 'f'] as const) {
      const gm = this.genders[g];
      for (let i = 0; i < gm.active; i++) {
        const sp = gm.slots[i];
        const wave = sway ? Math.sin(this.time * sp.freq + sp.phase) : 0;
        const swayZ = wave * 0.035;
        let lean = (sway ? Math.cos(this.time * sp.freq * 0.8 + sp.phase) * 0.02 : 0) + tension * 0.14;
        let headDrop = 0;
        let stand = 0;
        let bounce = 0;
        if (react) {
          const seed = (Math.sin((i + (g === 'f' ? 977 : 0)) * 12.9898) * 43758.5453) % 1;
          const pickV = seed < 0 ? seed + 1 : seed;
          if (pickV < 0.3 + react.intensity * 0.65) {
            const local = react.age - pickV * 0.35;
            const dur = react.duration * (0.75 + pickV * 0.25);
            if (local > 0 && local < dur) {
              const u = local / dur;
              const env = Math.min(1, u / 0.12) * Math.min(1, (1 - u) / 0.3);
              if (react.kind === 'cheer') {
                stand = env;
                bounce = Math.abs(Math.sin(local * 9.5 + sp.phase)) * 0.05 * env * react.intensity;
              } else {
                lean -= 0.16 * env; // slump back
                headDrop = 0.35 * env;
              }
            }
          }
        }
        const standing = stand > 0.35;
        // body pivots at the seat (hips): leaning forward = rotate toward local +Z
        // standing fans step ~20 cm forward, out of the seat
        const fwd = standing ? 0.2 : 0;
        d.position.set(sp.x + Math.sin(sp.rotY) * fwd, sp.y + bounce, sp.z + Math.cos(sp.rotY) * fwd);
        d.rotation.set(standing ? 0 : lean, sp.rotY, standing ? Math.sin(this.time * 8 + sp.phase) * 0.06 : swayZ);
        d.scale.setScalar(sp.scale);
        d.updateMatrix();
        gm.sit.setMatrixAt(i, standing ? this.zero : d.matrix);
        gm.cheer.setMatrixAt(i, standing ? d.matrix : this.zero);
        // head on the neck of whichever body is shown
        const neck = this.tmpV.copy(standing ? gm.neckCheer : gm.neckSit).applyMatrix4(d.matrix);
        d.position.copy(neck);
        d.rotation.set((standing ? -0.25 : lean * 0.6) + headDrop, sp.rotY, swayZ * 1.3);
        d.updateMatrix();
        gm.head.setMatrixAt(i, d.matrix);
      }
      gm.sit.instanceMatrix.needsUpdate = true;
      gm.cheer.instanceMatrix.needsUpdate = true;
      gm.head.instanceMatrix.needsUpdate = true;
    }
    void this.mat4;
  }
}

/** Standard PBR material whose base colour is mixed per instance from the baked region masks. */
function crowdMaterial(isHead: boolean): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 color;
attribute vec3 aShirt;
attribute vec3 aPants;
attribute vec3 aSkin;
attribute vec3 aHair;
varying vec3 vCrowdCol;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 m = color.rgb;
  float rest = clamp(1.0 - m.r - m.g - m.b, 0.0, 1.0);
  ${
    isHead
      ? 'vCrowdCol = aSkin * (m.r + rest) + aHair * m.b + vec3(0.05) * m.g;'
      : 'vCrowdCol = aSkin * m.r + vec3(0.07) * m.g + aShirt * m.b + aPants * rest;'
  }
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCrowdCol;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * vCrowdCol, opacity );');
  };
  mat.customProgramCacheKey = () => (isHead ? 'crowd-head' : 'crowd-body');
  return mat;
}
