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
    tumble = 0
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
    const dir = velocity.clone().normalize();
    this.noseDir
      .set(-dir.x * 0.35 + (Math.random() - 0.5) * 0.25, -dir.y * 0.2 + 0.55, -dir.z * 0.35)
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
        if (crossY < netTop - 0.025 && crossY >= COURT.NET_BOTTOM_HEIGHT - 0.05) {
          // Hit into the net mesh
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
    } = params;

    const dx = targetX - origin.x;
    const dz = targetZ - origin.z;
    const horizDist = Math.max(0.4, Math.hypot(dx, dz));
    const ux = dx / horizDist;
    const uz = dz / horizDist;

    const tv =
      shotType === 'NET_SHOT' || shotType === 'SLICE_DROP'
        ? BASE_TERMINAL_VELOCITY * 0.94
        : BASE_TERMINAL_VELOCITY;

    // Shot archetype kinematic parameters (elevation angle in radians, initial speed bounds)
    let elevDeg = 28;
    let speedMin = 10;
    let speedMax = 95;
    let minNetClearance = 0.25 + clearanceBias;

    switch (shotType) {
      case 'CLEAR':
        // High soaring clear: 40 deg achieves ~7.2m apex AND reaches full 12.5m baseline-to-baseline
        elevDeg = 40;
        speedMin = 24;
        speedMax = 96;
        minNetClearance = 2.0;
        break;
      case 'LIFT':
        // High forecourt lift: 44 deg gives ~7.8m apex and plenty of recovery time
        elevDeg = 44;
        speedMin = 22;
        speedMax = 94;
        minNetClearance = 2.2;
        break;
      case 'SERVE_HIGH':
        elevDeg = 48;
        speedMin = 24;
        speedMax = 90;
        minNetClearance = 2.4;
        break;
      case 'SMASH':
        // Compute direct downward angle toward target, adjusted slightly for drag drop
        elevDeg = THREE.MathUtils.radToDeg(Math.atan2(0.42 - origin.y, horizDist)) + 3.2;
        speedMin = 56 * powerFactor;
        speedMax = 94 * powerFactor;
        minNetClearance = 0.08 + clearanceBias;
        break;
      case 'JUMP_SMASH':
        elevDeg = THREE.MathUtils.radToDeg(Math.atan2(0.35 - origin.y, horizDist)) + 2.4;
        speedMin = 72 * powerFactor;
        speedMax = 108 * powerFactor;
        minNetClearance = 0.06 + clearanceBias;
        break;
      case 'DRIVE':
        elevDeg = Math.max(2, THREE.MathUtils.radToDeg(Math.atan2(1.75 - origin.y, Math.max(1.5, Math.abs(origin.z)))));
        speedMin = 32;
        speedMax = 74;
        minNetClearance = 0.16 + clearanceBias;
        break;
      case 'DROP':
      case 'SLICE_DROP':
        elevDeg = origin.y > 2.1 ? 6 : 16;
        speedMin = 15;
        speedMax = 52;
        minNetClearance = 0.14 + clearanceBias;
        break;
      case 'NET_SHOT':
        elevDeg = 46;
        speedMin = 6;
        speedMax = 26;
        minNetClearance = 0.08 + clearanceBias;
        break;
      case 'SERVE_LOW':
        elevDeg = 20;
        speedMin = 11;
        speedMax = 30;
        minNetClearance = 0.08 + clearanceBias;
        break;
      case 'SAVE':
        elevDeg = 42;
        speedMin = 20;
        speedMax = 86;
        minNetClearance = 1.4;
        break;
    }

    // Helper: simulate horizontal travel and net clearance for (speed, elevRad)
    const simShot = (speed: number, elevRad: number) => {
      const cosE = Math.cos(elevRad);
      const sinE = Math.sin(elevRad);
      const vx0 = ux * speed * cosE;
      const vy0 = speed * sinE;
      const vz0 = uz * speed * cosE;

      let px = origin.x;
      let py = origin.y;
      let pz = origin.z;
      let vx = vx0;
      let vy = vy0;
      let vz = vz0;
      let netMargin = 99;

      const dragFactor = GRAVITY / (tv * tv);
      const dt = 1 / 120;
      for (let i = 0; i < 420 && py > FLOOR_CONTACT_Y; i++) {
        const prevZ = pz;
        const prevY = py;
        const prevX = px;
        const spd = Math.hypot(vx, vy, vz);
        const ax = -dragFactor * spd * vx;
        const ay = -GRAVITY - dragFactor * spd * vy;
        const az = -dragFactor * spd * vz;

        px += vx * dt + 0.5 * ax * dt * dt;
        py += vy * dt + 0.5 * ay * dt * dt;
        pz += vz * dt + 0.5 * az * dt * dt;
        vx += ax * dt;
        vy += ay * dt;
        vz += az * dt;

        if ((prevZ > 0 && pz <= 0) || (prevZ < 0 && pz >= 0)) {
          const alpha = Math.abs(pz - prevZ) > 1e-6 ? -prevZ / (pz - prevZ) : 0.5;
          const crossX = prevX + (px - prevX) * alpha;
          const crossY = prevY + (py - prevY) * alpha;
          netMargin = crossY - netHeightAt(crossX);
        }
      }

      const traveled = Math.hypot(px - origin.x, pz - origin.z);
      return { traveled, netMargin, endX: px, endZ: pz };
    };

    // For smashes, choose speed from powerFactor and tune elevation angle to clear net & hit target
    if (shotType === 'SMASH' || shotType === 'JUMP_SMASH') {
      const speed = THREE.MathUtils.lerp(speedMin, speedMax, 0.78);
      let loDeg = -18;
      let hiDeg = 16;
      for (let iter = 0; iter < 12; iter++) {
        const mid = 0.5 * (loDeg + hiDeg);
        const res = simShot(speed, THREE.MathUtils.degToRad(mid));
        if (res.netMargin < minNetClearance || res.traveled < horizDist) {
          loDeg = mid;
        } else {
          hiDeg = mid;
        }
      }
      const finalRad = THREE.MathUtils.degToRad(hiDeg);
      const cosE = Math.cos(finalRad);
      return new THREE.Vector3(ux * speed * cosE, speed * Math.sin(finalRad), uz * speed * cosE);
    }

    // For clears, drops, drives, lifts, serves, net shots: elevate slightly if needed to clear net, binary search speed
    let elevRad = THREE.MathUtils.degToRad(elevDeg);
    for (let angleTries = 0; angleTries < 5; angleTries++) {
      let lo = speedMin;
      let hi = speedMax;
      for (let iter = 0; iter < 12; iter++) {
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
      if (check.netMargin >= minNetClearance || angleTries === 4) {
        const cosE = Math.cos(elevRad);
        return new THREE.Vector3(ux * bestSpeed * cosE, bestSpeed * Math.sin(elevRad), uz * bestSpeed * cosE);
      }
      // Raise elevation slightly so the shuttle clears the tape cleanly
      elevRad += THREE.MathUtils.degToRad(4.5);
    }

    const fallbackCos = Math.cos(elevRad);
    return new THREE.Vector3(ux * 25 * fallbackCos, 25 * Math.sin(elevRad), uz * 25 * fallbackCos);
  }
}
