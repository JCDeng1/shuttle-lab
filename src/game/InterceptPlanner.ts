import * as THREE from 'three';
import { COURT } from '../constants/court';
import { PredictedTrajectory } from '../physics/ShuttlePhysics';

export interface InterceptPlan {
  point: THREE.Vector3;
  timeToImpact: number;
  zone: 'overhead' | 'mid' | 'net';
  isBackhand: boolean;
  reachable: boolean;
}

export class InterceptPlanner {
  /**
   * Computes the earliest physically reachable optimal 3D intercept point along a predicted
   * Cohen-Texier shuttle trajectory for either the Player (z > 0) or AI (z < 0).
   */
  public static planIntercept(
    actor: 'player' | 'ai',
    actorPos: THREE.Vector3,
    maxSpeed: number,
    trajectory: PredictedTrajectory
  ): InterceptPlan {
    const pts = trajectory.points;
    const times = trajectory.times;
    const mySign = actor === 'player' ? 1 : -1;

    let bestIdx = pts.length - 1;
    let bestScore = -999;
    let reachable = false;

    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      const t = times[i] ?? (i * 0.04);

      // Must be on actor's half of the court with minimum net clearance
      if (pt.z * mySign < 0.45) continue;
      if (pt.y < 0.30 || pt.y > 2.68) continue;

      const dist = Math.hypot(pt.x - actorPos.x, pt.z - actorPos.z);
      const canReach = dist <= maxSpeed * t + 0.65;
      if (!canReach) continue;

      reachable = true;

      // Score optimal striking height:
      // Prefer taking overheads cleanly (1.95..2.50m) or high net shots (1.15..1.65m) early!
      let score = 0;
      if (pt.y >= 1.95 && pt.y <= 2.52) {
        score = 10 - t * 1.5;
      } else if (pt.y >= 1.15 && pt.y < 1.95) {
        score = 7.5 - t * 1.4;
      } else {
        score = 4.0 - t * 1.2 + pt.y * 1.5;
      }

      // Bonus for staying comfortably inside court boundaries
      if (Math.abs(pt.x) <= COURT.SINGLES_HALF_WIDTH + 0.25 && Math.abs(pt.z) <= COURT.HALF_LENGTH + 0.25) {
        score += 1.5;
      }

      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    // Fallback to landing point clamped inside reasonable play area if nothing scored
    const chosen = pts[bestIdx].clone();
    chosen.x = THREE.MathUtils.clamp(chosen.x, -COURT.DOUBLES_HALF_WIDTH - 0.35, COURT.DOUBLES_HALF_WIDTH + 0.35);
    chosen.z =
      actor === 'player'
        ? THREE.MathUtils.clamp(chosen.z, 0.55, COURT.HALF_LENGTH + 0.45)
        : THREE.MathUtils.clamp(chosen.z, -COURT.HALF_LENGTH - 0.45, -0.55);

    const timeToImpact = Math.max(0.04, times[bestIdx] ?? trajectory.flightTime);
    const localX = actor === 'player' ? chosen.x - actorPos.x : -(chosen.x - actorPos.x);
    const zone: 'overhead' | 'mid' | 'net' =
      chosen.y >= 1.85 ? 'overhead' : Math.abs(chosen.z) < 2.6 ? 'net' : 'mid';

    return {
      point: chosen,
      timeToImpact,
      zone,
      isBackhand: localX < -0.25,
      reachable,
    };
  }
}
