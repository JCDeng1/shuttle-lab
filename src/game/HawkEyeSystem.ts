import { COURT, isInsideServiceBox, isInsideSinglesCourt } from '../constants/court';

export interface HawkEyeVerdict {
  isIn: boolean;
  isCloseCall: boolean;
  impactX: number;
  impactZ: number;
  /** Positive = inside by X cm, Negative = out by X cm */
  marginCm: number;
  nearestLineLabel: string;
}

export class HawkEyeSystem {
  public static evaluateLanding(
    x: number,
    z: number,
    isServe: boolean,
    serveReceiverSide: 'player' | 'ai',
    expectedServiceCourt: 'right' | 'left'
  ): HawkEyeVerdict {
    if (isServe) {
      const isIn = isInsideServiceBox(x, z, serveReceiverSide, expectedServiceCourt, true);
      const distSide = Math.min(
        COURT.SINGLES_HALF_WIDTH + COURT.SHUTTLE_CORK_RADIUS - Math.abs(x),
        Math.abs(x) + COURT.SHUTTLE_CORK_RADIUS
      );
      const distShort = Math.abs(z) - (COURT.SHORT_SERVICE_LINE - COURT.SHUTTLE_CORK_RADIUS);
      const distBack = COURT.HALF_LENGTH + COURT.SHUTTLE_CORK_RADIUS - Math.abs(z);
      const minMarginM = Math.min(distSide, distShort, distBack);

      return {
        isIn,
        isCloseCall: Math.abs(minMarginM) < 0.28,
        impactX: x,
        impactZ: z,
        marginCm: Number((minMarginM * 100).toFixed(1)),
        nearestLineLabel: distShort < distBack ? '發球前線' : '單打發球區線',
      };
    }

    const isIn = isInsideSinglesCourt(x, z, true);
    const marginSideM = COURT.SINGLES_HALF_WIDTH + COURT.SHUTTLE_CORK_RADIUS - Math.abs(x);
    const marginBaseM = COURT.HALF_LENGTH + COURT.SHUTTLE_CORK_RADIUS - Math.abs(z);
    const minMarginM = Math.min(marginSideM, marginBaseM);

    return {
      isIn,
      isCloseCall: Math.abs(minMarginM) < 0.34,
      impactX: x,
      impactZ: z,
      marginCm: Number((minMarginM * 100).toFixed(1)),
      nearestLineLabel: marginSideM < marginBaseM ? '單打邊線' : '後場底線',
    };
  }
}
