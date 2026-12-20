import {
  COURT,
  MatchDiscipline,
  isInsideDoublesCourt,
  isInsideDoublesServiceBox,
  isInsideServiceBox,
  isInsideSinglesCourt,
} from '../constants/court';

export interface HawkEyeVerdict {
  isIn: boolean;
  isCloseCall: boolean;
  /** Signed distance from cork center to nearest active line (meters). Negative = IN, Positive = OUT. */
  signedDistM: number;
  /** True when outside auto-Hawk-Eye range (|d| > 0.06m) yet close enough to challenge (|d| <= 0.25m). */
  canChallenge: boolean;
  impactX: number;
  impactZ: number;
  /** Positive = inside by X cm, Negative = out by X cm */
  marginCm: number;
  nearestLineLabel: string;
}

export class HawkEyeSystem {
  public static readonly AUTO_HAWKEYE_THRESHOLD_M = 0.06;
  public static readonly CHALLENGE_THRESHOLD_M = 0.25;

  public static evaluateLanding(
    x: number,
    z: number,
    isServe: boolean,
    serveReceiverSide: 'player' | 'ai',
    expectedServiceCourt: 'right' | 'left',
    discipline: MatchDiscipline = 'singles'
  ): HawkEyeVerdict {
    const isDoubles = discipline === 'doubles';
    const sideHalfW = isDoubles ? COURT.DOUBLES_HALF_WIDTH : COURT.SINGLES_HALF_WIDTH;
    const serveLongZ = isDoubles ? COURT.DOUBLES_LONG_SERVICE_LINE : COURT.HALF_LENGTH;

    if (isServe) {
      const tol = COURT.SHUTTLE_CORK_RADIUS;
      const zSignValid = serveReceiverSide === 'ai' ? z < 0 : z > 0;
      const isIn = isDoubles
        ? isInsideDoublesServiceBox(x, z, serveReceiverSide, expectedServiceCourt, true)
        : isInsideServiceBox(x, z, serveReceiverSide, expectedServiceCourt, true);

      let signedDistM: number;
      let nearestLineLabel: string;
      if (!zSignValid) {
        signedDistM = Math.abs(z) + COURT.SHORT_SERVICE_LINE;
        nearestLineLabel = '發球前線';
      } else {
        const dSide = Math.abs(x) - (sideHalfW + tol);
        const expectRightOnAi = serveReceiverSide === 'ai' && expectedServiceCourt === 'right';
        const expectRightOnPlayer = serveReceiverSide === 'player' && expectedServiceCourt === 'right';
        const dCenter =
          expectRightOnAi || (!expectRightOnPlayer && serveReceiverSide === 'player')
            ? x - tol
            : -x - tol;
        const dShort = COURT.SHORT_SERVICE_LINE - tol - Math.abs(z);
        const dBack = Math.abs(z) - (serveLongZ + tol);

        const candidates: Array<{ d: number; label: string }> = [
          { d: dSide, label: isDoubles ? '雙打發球區線' : '單打發球區線' },
          { d: dCenter, label: '發球中線' },
          { d: dShort, label: '發球前線' },
          { d: dBack, label: isDoubles ? '雙打發球長線' : '後場底線' },
        ];
        candidates.sort((a, b) => b.d - a.d);
        signedDistM = candidates[0].d;
        nearestLineLabel = candidates[0].label;
      }

      const absD = Math.abs(signedDistM);
      const isCloseCall = absD <= HawkEyeSystem.AUTO_HAWKEYE_THRESHOLD_M;
      const canChallenge = !isCloseCall && absD <= HawkEyeSystem.CHALLENGE_THRESHOLD_M;

      return {
        isIn,
        isCloseCall,
        signedDistM: Number(signedDistM.toFixed(4)),
        canChallenge,
        impactX: x,
        impactZ: z,
        marginCm: Number((-signedDistM * 100).toFixed(1)),
        nearestLineLabel,
      };
    }

    const isIn = isDoubles ? isInsideDoublesCourt(x, z, true) : isInsideSinglesCourt(x, z, true);
    const tol = COURT.SHUTTLE_CORK_RADIUS;
    const dSide = Math.abs(x) - (sideHalfW + tol);
    const dBase = Math.abs(z) - (COURT.HALF_LENGTH + tol);
    const signedDistM = Math.max(dSide, dBase);
    const absD = Math.abs(signedDistM);
    const isCloseCall = absD <= HawkEyeSystem.AUTO_HAWKEYE_THRESHOLD_M;
    const canChallenge = !isCloseCall && absD <= HawkEyeSystem.CHALLENGE_THRESHOLD_M;

    return {
      isIn,
      isCloseCall,
      signedDistM: Number(signedDistM.toFixed(4)),
      canChallenge,
      impactX: x,
      impactZ: z,
      marginCm: Number((-signedDistM * 100).toFixed(1)),
      nearestLineLabel: dSide > dBase ? (isDoubles ? '雙打邊線' : '單打邊線') : '後場底線',
    };
  }
}
