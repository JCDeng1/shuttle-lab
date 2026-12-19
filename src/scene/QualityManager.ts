export type GraphicsQualitySetting = 'auto' | 'low' | 'medium' | 'high';
export type EffectiveQualityTier = 'low' | 'medium' | 'high';

export interface QualityPresetSpec {
  tier: EffectiveQualityTier;
  labelZh: string;
  pixelRatioCap: number;
  shadowsEnabled: boolean;
  spectatorRatio: number;
  spectatorSway: boolean;
}

export const QUALITY_PRESETS: Record<EffectiveQualityTier, QualityPresetSpec> = {
  low: {
    tier: 'low',
    labelZh: '低',
    pixelRatioCap: 1.0,
    shadowsEnabled: false,
    spectatorRatio: 0.25,
    spectatorSway: false,
  },
  medium: {
    tier: 'medium',
    labelZh: '中',
    pixelRatioCap: 1.5,
    shadowsEnabled: true,
    spectatorRatio: 0.60,
    spectatorSway: true,
  },
  high: {
    tier: 'high',
    labelZh: '高',
    pixelRatioCap: 2.0,
    shadowsEnabled: true,
    spectatorRatio: 1.0,
    spectatorSway: true,
  },
};

const TIER_ORDER: EffectiveQualityTier[] = ['low', 'medium', 'high'];

/**
 * Adaptive frame-rate governor for targeting smooth 60fps on mid-range mobile devices.
 * In `'auto'` mode it steps down when FPS stays below 46 for 2.5s and steps back up
 * when FPS stays >= 57 for 5.0s, with anti-thrashing cooldowns.
 */
export class AutoQualityGovernor {
  public setting: GraphicsQualitySetting;
  public effectiveTier: EffectiveQualityTier;

  private smoothedFps = 60;
  private lowAccumSec = 0;
  private highAccumSec = 0;
  private cooldownSec = 3.0; // Warm-up grace before first auto adjustment

  constructor(initialSetting: GraphicsQualitySetting = 'auto') {
    this.setting = initialSetting;
    this.effectiveTier = initialSetting === 'auto' ? 'medium' : initialSetting;
  }

  public setSetting(setting: GraphicsQualitySetting): EffectiveQualityTier {
    this.setting = setting;
    this.lowAccumSec = 0;
    this.highAccumSec = 0;
    this.cooldownSec = 3.0;
    this.effectiveTier = setting === 'auto' ? 'medium' : setting;
    return this.effectiveTier;
  }

  public sample(dtSec: number): EffectiveQualityTier | null {
    if (dtSec <= 0.001 || dtSec > 0.25) return null;
    const fps = Math.min(144, 1 / dtSec);
    this.smoothedFps = this.smoothedFps * 0.9 + fps * 0.1;

    if (this.setting !== 'auto') return null;

    if (this.cooldownSec > 0) {
      this.cooldownSec = Math.max(0, this.cooldownSec - dtSec);
      return null;
    }

    const idx = TIER_ORDER.indexOf(this.effectiveTier);
    if (this.smoothedFps < 46 && idx > 0) {
      this.lowAccumSec += dtSec;
      this.highAccumSec = 0;
      if (this.lowAccumSec >= 2.5) {
        this.effectiveTier = TIER_ORDER[idx - 1];
        this.lowAccumSec = 0;
        this.cooldownSec = 6.0;
        return this.effectiveTier;
      }
    } else if (this.smoothedFps >= 57 && idx < TIER_ORDER.length - 1) {
      this.highAccumSec += dtSec;
      this.lowAccumSec = 0;
      if (this.highAccumSec >= 5.0) {
        this.effectiveTier = TIER_ORDER[idx + 1];
        this.highAccumSec = 0;
        this.cooldownSec = 8.0;
        return this.effectiveTier;
      }
    } else {
      this.lowAccumSec = Math.max(0, this.lowAccumSec - dtSec * 0.5);
      this.highAccumSec = Math.max(0, this.highAccumSec - dtSec * 0.5);
    }

    return null;
  }

  public getSmoothedFps(): number {
    return Math.round(this.smoothedFps);
  }
}
