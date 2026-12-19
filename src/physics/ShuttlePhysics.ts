import * as THREE from 'three';
import { COURT, ShotType, netHeightAt } from '../constants/court';

export interface ShuttleLaunchParams {
  shotType: ShotType;
  origin: THREE.Vector3;
  targetX: number;
  targetZ: number;
  /** Multiplier for shot quality / stamina / sweet spot (0.7 - 1.12) */
  powerFactor?: number;
  /** Extra net clearance bias in meters */
  clearanceBias?: number;
  /** Post-solve vertical pitch error in degrees (allows forced net faults / mishits) */
  pitchErrorDeg?: number;
  /** Hitter side used to match SLICE_DROP Magnus lateral drift */
  hitter?: 'player' | 'ai';
  /** Slight curve/slice spin around Y */
  spinRate?: number;
  /** Whether shuttle should tumble (e.g. tight net shot) */
  tumble?: number;
}

export interface PredictedTrajectory {
  landingX: number;
  landingZ: number;
  flightTime: number;
  hitsNet: boolean;
  apexY: number;
  points: THREE.Vector3[];
  times: number[];
}

export interface ShuttleEvents {
  onNetHit?: (x: number, y: number, intensity: number, isClip: boolean) => void;
  onFloorHit?: (x: number, z: number, speed: number) => void;
}

const GRAVITY = 9.81;
const BASE_TERMINAL_VELOCITY = 6.7; // m/s -> k = 9.81 / 6.7^2 ≈ 0.21853
const FIXED_DT = 1 / 240;
const FLOOR_CONTACT_Y = 0.025;

export class ShuttlePhysics {
  public pos = new THREE.Vector3(0, 1.2, 3.0);
  public vel = new THREE.Vector3(0, 0, 0);
  /** Unit vector pointing in direction of cork nose */
  public noseDir = new THREE.Vector3(0, -1, 0);
  public active = false;
  public landed = false;
  public lastHitter: 'player' | 'ai' = 'player';
  public lastShotType: ShotType = 'SERVE_LOW';
  public initialLaunchSpeed = 0;

  /** Axial feather spin in rad/s */
  public spinAngle = 0;
  public spinRate = 28;
  /** Angular oscillation from impact turnover or net clip */
  private noseVel = new THREE.Vector3(0, 0, 0);
  private tumbleAmount = 0;
  private effectiveTerminalVel = BASE_TERMINAL_VELOCITY;

  private accumulator = 0;
  private events: ShuttleEvents;

  // Scratch vectors to avoid GC churn inside 240Hz RK4 loop
  private _k1p = new THREE.Vector3();
  private _k1v = new THREE.Vector3();
  private _k2p = new THREE.Vector3();
  private _k2v = new THREE.Vector3();
  private _k3p = new THREE.Vector3();
  private _k3v = new THREE.Vector3();
  private _k4p = new THREE.Vector3();
  private _k4v = new THREE.Vector3();
  private _tmpVel = new THREE.Vector3();

  constructor(events: ShuttleEvents = {}) {
    this.events = events;
  }

  public holdAt(pos: THREE.Vector3, facingZSign: number): void {
    this.pos.copy(pos);
    this.vel.set(0, 0, 0);
    this.noseDir.set(0, -0.85, facingZSign * 0.52).normalize();
    this.noseVel.set(0, 0, 0);
    this.active = false;
    this.landed = false;
    this.tumbleAmount = 0;
    this.accumulator = 0;
  }

  public launch(
    origin: THREE.Vector3,
    velocity: THREE.Vector3,
    hitter: 'player' | 'ai',
    shotType: ShotType,
    tumble = 0,
    seed?: number
  ): void {
    this.pos.copy(origin);
    this.vel.copy(velocity);
    this.lastHitter = hitter;
    this.lastShotType = shotType;
    this.initialLaunchSpeed = velocity.length();
    this.active = true;
    this.landed = false;
    this.accumulator = 0;
    this.tumbleAmount = tumble;

    // Slight aerodynamic drag difference for tumbling net shots / heavy slice
    this.effectiveTerminalVel =
      shotType === 'NET_SHOT' || shotType === 'SLICE_DROP'
        ? BASE_TERMINAL_VELOCITY * 0.94
        : BASE_TERMINAL_VELOCITY;

    // Cohen-Texier initial turnover perturbation: cork flips into velocity over ~45ms
    // When seed is provided (online multiplayer), perturbation is strictly deterministic across peers.
    const dir = velocity.clone().normalize();
    const randUnit =
      seed !== undefined
        ? (((Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) / 4294967296) - 0.5)
        : (Math.random() - 0.5);
    this.noseDir
      .set(-dir.x * 0.35 + randUnit * 0.25, -dir.y * 0.2 + 0.55, -dir.z * 0.35)
      .normalize();
    this.noseVel.set(0, 0, 0);
    this.spinRate = shotType === 'NET_SHOT' ? 14 : 32;
  }

  private computeAccel(vel: THREE.Vector3, termVel: number, out: THREE.Vector3): THREE.Vector3 {
    const speed = vel.length();
    const dragFactor = GRAVITY / (termVel * termVel);
    out.set(
      -dragFactor * speed * vel.x,
      -GRAVITY - dragFactor * speed * vel.y,
      -dragFactor * speed * vel.z
    );
    // Subtle Magnus drift for slice drops
    if (this.lastShotType === 'SLICE_DROP' && speed > 6) {
      out.x += (this.lastHitter === 'player' ? -0.45 : 0.45);
    }
    return out;
  }

  private stepRK4(dt: number): void {
    const prevX = this.pos.x;
    const prevY = this.pos.y;
    const prevZ = this.pos.z;
    const tv = this.effectiveTerminalVel;

    // k1
    this._k1p.copy(this.vel);
    this.computeAccel(this.vel, tv, this._k1v);

    // k2
    this._tmpVel.copy(this.vel).addScaledVector(this._k1v, 0.5 * dt);
    this._k2p.copy(this._tmpVel);
    this.computeAccel(this._tmpVel, tv, this._k2v);

    // k3
    this._tmpVel.copy(this.vel).addScaledVector(this._k2v, 0.5 * dt);
    this._k3p.copy(this._tmpVel);
    this.computeAccel(this._tmpVel, tv, this._k3v);

    // k4
    this._tmpVel.copy(this.vel).addScaledVector(this._k3v, dt);
    this._k4p.copy(this._tmpVel);
    this.computeAccel(this._tmpVel, tv, this._k4v);

    const sixth = dt / 6;
    this.pos.x += sixth * (this._k1p.x + 2 * this._k2p.x + 2 * this._k3p.x + this._k4p.x);
    this.pos.y += sixth * (this._k1p.y + 2 * this._k2p.y + 2 * this._k3p.y + this._k4p.y);
    this.pos.z += sixth * (this._k1p.z + 2 * this._k2p.z + 2 * this._k3p.z + this._k4p.z);

    this.vel.x += sixth * (this._k1v.x + 2 * this._k2v.x + 2 * this._k3v.x + this._k4v.x);
    this.vel.y += sixth * (this._k1v.y + 2 * this._k2v.y + 2 * this._k3v.y + this._k4v.y);
    this.vel.z += sixth * (this._k1v.z + 2 * this._k2v.z + 2 * this._k3v.z + this._k4v.z);

    // Swept net plane check (z = 0)
    if ((prevZ > 0 && this.pos.z <= 0) || (prevZ < 0 && this.pos.z >= 0)) {
      const denom = this.pos.z - prevZ;
      const alpha = Math.abs(denom) > 1e-6 ? -prevZ / denom : 0.5;
      const crossX = prevX + (this.pos.x - prevX) * alpha;
      const crossY = prevY + (this.pos.y - prevY) * alpha;

      if (Math.abs(crossX) <= COURT.NET_POST_X + 0.04) {
        const netTop = netHeightAt(crossX);
        if (crossY < netTop - 0.025) {
          // Hit into or below the net plane -> fault!
          this.pos.x = crossX;
          this.pos.y = crossY;
          this.pos.z = prevZ > 0 ? 0.03 : -0.03;
          const speed = this.vel.length();
          this.vel.z = -this.vel.z * 0.14;
          this.vel.x *= 0.25;
          this.vel.y = Math.min(this.vel.y * 0.2, -0.5);
          this.tumbleAmount = 1.0;
          this.events.onNetHit?.(crossX, crossY, Math.min(1, speed / 35), false);
        } else if (crossY >= netTop - 0.025 && crossY <= netTop + 0.028) {
          // Authentic Net-Cord Clip! (擦網球)
          const speed = this.vel.length();
          this.vel.z *= 0.58;
          this.vel.x *= 0.72;
          this.vel.y = Math.max(this.vel.y * 0.5 + 1.35, 1.1);
          this.tumbleAmount = 0.85;
          this.events.onNetHit?.(crossX, netTop, Math.min(1, speed / 30), true);
        }
      }
    }

    // Floor contact check
    if (this.pos.y <= FLOOR_CONTACT_Y) {
      const denom = this.pos.y - prevY;
      const alpha = Math.abs(denom) > 1e-6 ? (FLOOR_CONTACT_Y - prevY) / denom : 1;
      this.pos.x = prevX + (this.pos.x - prevX) * alpha;
      this.pos.z = prevZ + (this.pos.z - prevZ) * alpha;
      this.pos.y = FLOOR_CONTACT_Y;

      const impactSpeed = this.vel.length();
      this.vel.set(0, 0, 0);
      this.active = false;
      this.landed = true;
      this.events.onFloorHit?.(this.pos.x, this.pos.z, impactSpeed);
      return;
    }

    // Update self-righting nose orientation (cork always seeks velocity vector)
    const speed = this.vel.length();
    if (speed > 0.25) {
      this._tmpVel.copy(this.vel).divideScalar(speed);
      const omega = 42 + speed * 1.4; // Fast restoring aerodynamic torque
      const zeta = 0.65;
      // Spring-damper toward target velocity direction
      const ax = (this._tmpVel.x - this.noseDir.x) * omega * omega - 2 * zeta * omega * this.noseVel.x;
      const ay = (this._tmpVel.y - this.noseDir.y) * omega * omega - 2 * zeta * omega * this.noseVel.y;
      const az = (this._tmpVel.z - this.noseDir.z) * omega * omega - 2 * zeta * omega * this.noseVel.z;
      this.noseVel.x += ax * dt;
      this.noseVel.y += ay * dt;
      this.noseVel.z += az * dt;
      this.noseDir.addScaledVector(this.noseVel, dt);
      if (this.tumbleAmount > 0.01) {
        this.noseDir.y += Math.sin(this.spinAngle * 2.1) * 0.18 * this.tumbleAmount;
        this.tumbleAmount = Math.max(0, this.tumbleAmount - dt * 2.2);
      }
      this.noseDir.normalize();
    }

    this.spinAngle += this.spinRate * dt;
  }

  public update(dt: number): void {
    if (!this.active) return;
    this.accumulator += Math.min(dt, 0.05);
    while (this.accumulator >= FIXED_DT && this.active) {
      this.stepRK4(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }
  }

  /**
   * Advances shuttle simulation deterministically across network latency catch-up windows
   * without the per-frame 0.05s clamp used by update().
   */
  public advanceDeterministic(elapsedSec: number): void {
    if (!this.active) return;
    const clamped = Math.max(0, Math.min(0.35, elapsedSec));
    if (clamped <= 0) return;
    this.accumulator += clamped;
    while (this.accumulator >= FIXED_DT && this.active) {
      this.stepRK4(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }
  }

  /**
   * Predicts where the shuttle will land (or intercept a height) under exact Cohen-Texier drag.
   */
  public predictTrajectory(
    startPos: THREE.Vector3 = this.pos,
    startVel: THREE.Vector3 = this.vel,
    sampleInterval = 0.04,
    maxTime = 3.2
  ): PredictedTrajectory {
    const p = startPos.clone();
    const v = startVel.clone();
    const tv = this.effectiveTerminalVel;
    const dragFactor = GRAVITY / (tv * tv);
    const dt = 1 / 120;

    const points: THREE.Vector3[] = [p.clone()];
    const times: number[] = [0];
    let t = 0;
    let nextSample = sampleInterval;
    let apexY = p.y;
    let hitsNet = false;

    const k1v = new THREE.Vector3();
    const k2v = new THREE.Vector3();
    const k3v = new THREE.Vector3();
    const k4v = new THREE.Vector3();
    const tv1 = new THREE.Vector3();

    const accel = (vel: THREE.Vector3, out: THREE.Vector3) => {
      const spd = vel.length();
      out.set(-dragFactor * spd * vel.x, -GRAVITY - dragFactor * spd * vel.y, -dragFactor * spd * vel.z);
      if (this.lastShotType === 'SLICE_DROP' && spd > 6) {
        out.x += this.lastHitter === 'player' ? -0.45 : 0.45;
      }
    };

    while (t < maxTime && p.y > FLOOR_CONTACT_Y) {
      const prevZ = p.z;
      const prevY = p.y;
      const prevX = p.x;

      accel(v, k1v);
      tv1.copy(v).addScaledVector(k1v, 0.5 * dt);
      accel(tv1, k2v);
      tv1.copy(v).addScaledVector(k2v, 0.5 * dt);
      accel(tv1, k3v);
      tv1.copy(v).addScaledVector(k3v, dt);
      accel(tv1, k4v);

      const k1p = v;
      const k2p = v.clone().addScaledVector(k1v, 0.5 * dt);
      const k3p = v.clone().addScaledVector(k2v, 0.5 * dt);
      const k4p = v.clone().addScaledVector(k3v, dt);

      p.x += (dt / 6) * (k1p.x + 2 * k2p.x + 2 * k3p.x + k4p.x);
      p.y += (dt / 6) * (k1p.y + 2 * k2p.y + 2 * k3p.y + k4p.y);
      p.z += (dt / 6) * (k1p.z + 2 * k2p.z + 2 * k3p.z + k4p.z);

      v.x += (dt / 6) * (k1v.x + 2 * k2v.x + 2 * k3v.x + k4v.x);
      v.y += (dt / 6) * (k1v.y + 2 * k2v.y + 2 * k3v.y + k4v.y);
      v.z += (dt / 6) * (k1v.z + 2 * k2v.z + 2 * k3v.z + k4v.z);

      t += dt;
      if (p.y > apexY) apexY = p.y;

      if ((prevZ > 0 && p.z <= 0) || (prevZ < 0 && p.z >= 0)) {
        const alpha = Math.abs(p.z - prevZ) > 1e-6 ? -prevZ / (p.z - prevZ) : 0.5;
        const cx = prevX + (p.x - prevX) * alpha;
        const cy = prevY + (p.y - prevY) * alpha;
        if (Math.abs(cx) <= COURT.NET_POST_X && cy < netHeightAt(cx) - 0.025) {
          hitsNet = true;
          p.z = prevZ > 0 ? 0.03 : -0.03;
          v.z = 0;
          v.x = 0;
          v.y = Math.min(v.y, -1);
        }
      }

      if (p.y <= FLOOR_CONTACT_Y) {
        const denom = p.y - prevY;
        const alpha = Math.abs(denom) > 1e-6 ? (FLOOR_CONTACT_Y - prevY) / denom : 1;
        p.x = prevX + (p.x - prevX) * alpha;
        p.z = prevZ + (p.z - prevZ) * alpha;
        p.y = FLOOR_CONTACT_Y;
        break;
      }

      if (t >= nextSample) {
        points.push(p.clone());
        times.push(t);
        nextSample += sampleInterval;
      }
    }

    points.push(p.clone());
    times.push(t);
    return {
      landingX: p.x,
      landingZ: p.z,
      flightTime: t,
      hitsNet,
      apexY,
      points,
      times,
    };
  }

  /**
   * Computes exact initial velocity under Cohen-Texier drag so the shuttle lands at
   * (targetX, targetZ) while respecting realistic shot arc & net clearance.
   */
  public solveLaunchVelocity(params: ShuttleLaunchParams): THREE.Vector3 {
    const {
      shotType,
      origin,
      targetX,
      targetZ,
      powerFactor = 1.0,
      clearanceBias = 0,
      pitchErrorDeg = 0,
      hitter = origin.z >= 0 ? 'player' : 'ai',
    } = params;

    const sliceDriftX = shotType === 'SLICE_DROP' ? (hitter === 'player' ? -0.45 : 0.45) : 0;
    const dxRaw = targetX - origin.x;
    const dzRaw = targetZ - origin.z;
    const horizDist = Math.max(0.4, Math.hypot(dxRaw, dzRaw));

    // Compensate initial horizontal aim azimuth if slice drop curves laterally in flight
    let aimDx = dxRaw;
    let aimDz = dzRaw;
    if (sliceDriftX !== 0) {
      aimDx -= sliceDriftX * 0.14;
    }
    const aimLen = Math.max(0.4, Math.hypot(aimDx, aimDz));
    let ux = aimDx / aimLen;
    let uz = aimDz / aimLen;

    const tv =
      shotType === 'NET_SHOT' || shotType === 'SLICE_DROP'
        ? BASE_TERMINAL_VELOCITY * 0.94
        : BASE_TERMINAL_VELOCITY;

    // Shot archetype kinematic parameters (elevation angle in degrees, initial speed bounds)
    let elevDeg = 28;
    let speedMin = 10;
    let speedMax = 95;
    let minNetClearance = Math.max(0.03, 0.25 + clearanceBias);

    switch (shotType) {
      case 'CLEAR':
        // High soaring clear: 40 deg achieves ~7.2m apex AND reaches full 12.5m baseline-to-baseline
        elevDeg = 40;
        speedMin = 14;
        speedMax = Math.max(42, 96 * powerFactor);
        minNetClearance = 1.9 + clearanceBias;
        break;
      case 'FLICK_CLEAR':
        // Flat attacking flick clear to catch an opponent leaning forward
        elevDeg = 28;
        speedMin = 12;
        speedMax = Math.max(46, 84 * powerFactor);
        minNetClearance = Math.max(0.25, 0.85 + clearanceBias);
        break;
      case 'LIFT':
        // High forecourt lift: 44 deg gives ~7.8m apex and plenty of recovery time
        elevDeg = 44;
        speedMin = 14;
        speedMax = Math.max(42, 94 * powerFactor);
        minNetClearance = 2.1 + clearanceBias;
        break;
      case 'SERVE_HIGH':
        elevDeg = 48;
        speedMin = 20;
        speedMax = 90;
        minNetClearance = 2.4;
        break;
      case 'SMASH':
        elevDeg = THREE.MathUtils.radToDeg(Math.atan2(0.42 - origin.y, horizDist)) + 3.2;
        speedMin = 42;
        speedMax = Math.max(58, 90 * powerFactor);
        minNetClearance = Math.max(0.03, 0.09 + clearanceBias);
        break;
      case 'STICK_SMASH':
        // Crisp wrist snap downward press (faster recovery, steeper mid-court placement)
        elevDeg = THREE.MathUtils.radToDeg(Math.atan2(0.38 - origin.y, horizDist)) + 2.6;
        speedMin = 22;
        speedMax = Math.max(52, 78 * powerFactor);
        minNetClearance = Math.max(0.03, 0.08 + clearanceBias);
        break;
      case 'NET_KILL':
        // Steep forecourt downward tap-kill (~140-165 km/h crisp wrist snap)
        elevDeg = THREE.MathUtils.radToDeg(Math.atan2(0.22 - origin.y, Math.max(0.8, horizDist))) + 1.4;
        speedMin = 12;
        speedMax = Math.max(34, 46 * powerFactor);
        minNetClearance = Math.max(0.02, 0.04 + clearanceBias);
        break;
      case 'JUMP_SMASH':
        elevDeg = THREE.MathUtils.radToDeg(Math.atan2(0.35 - origin.y, horizDist)) + 2.4;
        speedMin = 50;
        speedMax = Math.max(66, 98 * powerFactor);
        minNetClearance = Math.max(0.02, 0.05 + clearanceBias);
        break;
      case 'DRIVE':
        elevDeg = Math.max(
          2,
          THREE.MathUtils.radToDeg(Math.atan2(1.75 - origin.y, Math.max(1.5, Math.abs(origin.z))))
        );
        speedMin = 22;
        speedMax = Math.max(42, 76 * powerFactor);
        minNetClearance = Math.max(0.04, 0.14 + clearanceBias);
        break;
      case 'NET_PUSH':
        // Flat fast push past the net player toward mid/back corners
        elevDeg = 12;
        speedMin = 10;
        speedMax = Math.max(38, 66 * powerFactor);
        minNetClearance = Math.max(0.04, 0.10 + clearanceBias);
        break;
      case 'BLOCK_NET':
        // Soft smash-absorbing block dropping just over the tape
        elevDeg = 28;
        speedMin = 6;
        speedMax = 30;
        minNetClearance = Math.max(0.08, 0.18 + clearanceBias);
        break;
      case 'DROP':
      case 'SLICE_DROP':
        elevDeg = origin.y > 2.1 ? 6 : 16;
        speedMin = 10;
        speedMax = 56;
        minNetClearance = Math.max(0.04, 0.12 + clearanceBias);
        break;
      case 'NET_SHOT':
        elevDeg = 46;
        speedMin = 4;
        speedMax = 28;
        minNetClearance = Math.max(0.03, 0.07 + clearanceBias);
        break;
      case 'NET_SPIN':
        // Steep high-tumble hairpin spinning net shot
        elevDeg = 52;
        speedMin = 4;
        speedMax = 24;
        minNetClearance = Math.max(0.02, 0.04 + clearanceBias);
        break;
      case 'SERVE_LOW':
        elevDeg = 20;
        speedMin = 10;
        speedMax = 30;
        minNetClearance = Math.max(0.03, 0.08 + clearanceBias);
        break;
      case 'SAVE':
        elevDeg = 42;
        speedMin = 14;
        speedMax = Math.max(38, 86 * powerFactor);
        minNetClearance = 1.1 + clearanceBias;
        break;
    }

    const dragFactor = GRAVITY / (tv * tv);

    // Exact 240Hz RK4 forward rollout matching stepRK4 1:1 (zero solver/flight mismatch)
    const simShot = (speed: number, elevRad: number, dirX = ux, dirZ = uz) => {
      const cosE = Math.cos(elevRad);
      let px = origin.x;
      let py = origin.y;
      let pz = origin.z;
      let vx = dirX * speed * cosE;
      let vy = speed * Math.sin(elevRad);
      let vz = dirZ * speed * cosE;
      let netMargin = 99;
      const dt = FIXED_DT;
      const sixth = dt / 6;

      for (let i = 0; i < 960 && py > FLOOR_CONTACT_Y; i++) {
        const prevX = px;
        const prevY = py;
        const prevZ = pz;

        // k1
        const s1 = Math.hypot(vx, vy, vz);
        const k1px = vx;
        const k1py = vy;
        const k1pz = vz;
        const k1vx = -dragFactor * s1 * vx + (s1 > 6 ? sliceDriftX : 0);
        const k1vy = -GRAVITY - dragFactor * s1 * vy;
        const k1vz = -dragFactor * s1 * vz;

        // k2
        const v2x = vx + 0.5 * dt * k1vx;
        const v2y = vy + 0.5 * dt * k1vy;
        const v2z = vz + 0.5 * dt * k1vz;
        const s2 = Math.hypot(v2x, v2y, v2z);
        const k2vx = -dragFactor * s2 * v2x + (s2 > 6 ? sliceDriftX : 0);
        const k2vy = -GRAVITY - dragFactor * s2 * v2y;
        const k2vz = -dragFactor * s2 * v2z;

        // k3
        const v3x = vx + 0.5 * dt * k2vx;
        const v3y = vy + 0.5 * dt * k2vy;
        const v3z = vz + 0.5 * dt * k2vz;
        const s3 = Math.hypot(v3x, v3y, v3z);
        const k3vx = -dragFactor * s3 * v3x + (s3 > 6 ? sliceDriftX : 0);
        const k3vy = -GRAVITY - dragFactor * s3 * v3y;
        const k3vz = -dragFactor * s3 * v3z;

        // k4
        const v4x = vx + dt * k3vx;
        const v4y = vy + dt * k3vy;
        const v4z = vz + dt * k3vz;
        const s4 = Math.hypot(v4x, v4y, v4z);
        const k4vx = -dragFactor * s4 * v4x + (s4 > 6 ? sliceDriftX : 0);
        const k4vy = -GRAVITY - dragFactor * s4 * v4y;
        const k4vz = -dragFactor * s4 * v4z;

        px += sixth * (k1px + 2 * v2x + 2 * v3x + v4x);
        py += sixth * (k1py + 2 * v2y + 2 * v3y + v4y);
        pz += sixth * (k1pz + 2 * v2z + 2 * v3z + v4z);

        vx += sixth * (k1vx + 2 * k2vx + 2 * k3vx + k4vx);
        vy += sixth * (k1vy + 2 * k2vy + 2 * k3vy + k4vy);
        vz += sixth * (k1vz + 2 * k2vz + 2 * k3vz + k4vz);

        if ((prevZ > 0 && pz <= 0) || (prevZ < 0 && pz >= 0)) {
          const alpha = Math.abs(pz - prevZ) > 1e-6 ? -prevZ / (pz - prevZ) : 0.5;
          const crossX = prevX + (px - prevX) * alpha;
          const crossY = prevY + (py - prevY) * alpha;
          netMargin = crossY - netHeightAt(crossX);
        }

        if (py <= FLOOR_CONTACT_Y) {
          const denom = py - prevY;
          const alpha = Math.abs(denom) > 1e-6 ? (FLOOR_CONTACT_Y - prevY) / denom : 1;
          px = prevX + (px - prevX) * alpha;
          pz = prevZ + (pz - prevZ) * alpha;
          py = FLOOR_CONTACT_Y;
          break;
        }
      }

      const traveled = Math.hypot(px - origin.x, pz - origin.z);
      return { traveled, netMargin, endX: px, endZ: pz };
    };

    const findMinClearElevDeg = (speed: number, loInit: number, hiInit: number): number => {
      let lo = loInit;
      let hi = hiInit;
      for (let i = 0; i < 12; i++) {
        const mid = 0.5 * (lo + hi);
        const res = simShot(speed, THREE.MathUtils.degToRad(mid));
        if (res.netMargin < minNetClearance) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      return hi;
    };

    let solvedSpeed = 25;
    let solvedElevRad = THREE.MathUtils.degToRad(elevDeg);

    // Speed-first ballistic solver for SMASH / JUMP_SMASH:
    // Preserves full smash velocity whenever steepest net-clearing trajectory lands safely in-bounds;
    // only reduces speed from deep rear-court so the shuttle stays inside the opponent baseline.
    if (shotType === 'SMASH' || shotType === 'STICK_SMASH' || shotType === 'NET_KILL' || shotType === 'JUMP_SMASH') {
      const inBoundsTarget =
        Math.abs(targetZ) <= COURT.HALF_LENGTH - 0.1 &&
        Math.abs(targetX) <= COURT.SINGLES_HALF_WIDTH - 0.04;
      const safeMaxZ = inBoundsTarget
        ? Math.min(COURT.HALF_LENGTH - 0.18, Math.abs(targetZ) + 1.35)
        : Math.abs(targetZ);
      const safeMaxX = inBoundsTarget ? COURT.SINGLES_HALF_WIDTH - 0.12 : Math.abs(targetX);
      const isWithinEnvelope = (res: { endX: number; endZ: number }) =>
        Math.abs(res.endZ) <= safeMaxZ && Math.abs(res.endX) <= safeMaxX;

      const minElevAtMax = findMinClearElevDeg(speedMax, -28, 26);
      const atMax = simShot(speedMax, THREE.MathUtils.degToRad(minElevAtMax));

      if (atMax.traveled <= horizDist) {
        solvedSpeed = speedMax;
        let loDeg = minElevAtMax;
        let hiDeg = 24;
        for (let iter = 0; iter < 14; iter++) {
          const mid = 0.5 * (loDeg + hiDeg);
          const res = simShot(solvedSpeed, THREE.MathUtils.degToRad(mid));
          if (res.traveled < horizDist) {
            loDeg = mid;
          } else {
            hiDeg = mid;
          }
        }
        solvedElevRad = THREE.MathUtils.degToRad(0.5 * (loDeg + hiDeg));
      } else if (isWithinEnvelope(atMax)) {
        // Keep full smash speed and let shuttle land deeper inside bounds rather than slowing down
        solvedSpeed = speedMax;
        solvedElevRad = THREE.MathUtils.degToRad(minElevAtMax);
      } else {
        // Deep baseline smash: binary-search maximum speed whose steepest clearing path stays in bounds
        let loSpd = speedMin;
        let hiSpd = speedMax;
        for (let iter = 0; iter < 14; iter++) {
          const mid = 0.5 * (loSpd + hiSpd);
          const eDeg = findMinClearElevDeg(mid, -28, 26);
          const res = simShot(mid, THREE.MathUtils.degToRad(eDeg));
          if (isWithinEnvelope(res)) {
            loSpd = mid;
          } else {
            hiSpd = mid;
          }
        }
        solvedSpeed = loSpd;
        solvedElevRad = THREE.MathUtils.degToRad(findMinClearElevDeg(solvedSpeed, -28, 26));
      }
    } else if (shotType === 'DRIVE' || shotType === 'NET_PUSH') {
      // Precision 2D (elev, speed) solver for fast flat drives
      const minElevAtMax = findMinClearElevDeg(speedMax, -22, 26);
      const atMax = simShot(speedMax, THREE.MathUtils.degToRad(minElevAtMax));

      if (atMax.traveled <= horizDist) {
        solvedSpeed = speedMax;
        let loDeg = minElevAtMax;
        let hiDeg = 28;
        for (let iter = 0; iter < 14; iter++) {
          const mid = 0.5 * (loDeg + hiDeg);
          const res = simShot(solvedSpeed, THREE.MathUtils.degToRad(mid));
          if (res.traveled < horizDist) {
            loDeg = mid;
          } else {
            hiDeg = mid;
          }
        }
        solvedElevRad = THREE.MathUtils.degToRad(0.5 * (loDeg + hiDeg));
      } else {
        let loSpd = speedMin;
        let hiSpd = speedMax;
        for (let iter = 0; iter < 14; iter++) {
          const mid = 0.5 * (loSpd + hiSpd);
          const eDeg = findMinClearElevDeg(mid, -22, 26);
          const res = simShot(mid, THREE.MathUtils.degToRad(eDeg));
          if (res.traveled < horizDist) {
            loSpd = mid;
          } else {
            hiSpd = mid;
          }
        }
        solvedSpeed = 0.5 * (loSpd + hiSpd);
        solvedElevRad = THREE.MathUtils.degToRad(findMinClearElevDeg(solvedSpeed, -22, 26));
      }
    } else {
      // For clears, lifts, drops, net shots, serves, saves: raise elevation if needed to clear net, binary search speed
      let elevRad = THREE.MathUtils.degToRad(elevDeg);
      for (let angleTries = 0; angleTries < 6; angleTries++) {
        let lo = speedMin;
        let hi = speedMax;
        for (let iter = 0; iter < 16; iter++) {
          const mid = 0.5 * (lo + hi);
          const res = simShot(mid, elevRad);
          if (res.traveled < horizDist) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
        const bestSpeed = 0.5 * (lo + hi);
        const check = simShot(bestSpeed, elevRad);
        solvedSpeed = bestSpeed;
        solvedElevRad = elevRad;
        if (check.netMargin >= minNetClearance || angleTries === 5) {
          break;
        }
        elevRad += THREE.MathUtils.degToRad(4.0);
      }

      // One-step azimuth correction for SLICE_DROP lateral Magnus drift
      if (sliceDriftX !== 0) {
        const probe = simShot(solvedSpeed, solvedElevRad, ux, uz);
        const corrDx = dxRaw - (probe.endX - targetX);
        const corrDz = dzRaw - (probe.endZ - targetZ);
        const corrLen = Math.max(0.4, Math.hypot(corrDx, corrDz));
        ux = corrDx / corrLen;
        uz = corrDz / corrLen;
      }
    }

    const finalElevRad = solvedElevRad + THREE.MathUtils.degToRad(pitchErrorDeg);
    const cosE = Math.cos(finalElevRad);
    return new THREE.Vector3(
      ux * solvedSpeed * cosE,
      solvedSpeed * Math.sin(finalElevRad),
      uz * solvedSpeed * cosE
    );
  }
}
