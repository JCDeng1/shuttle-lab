import { ShotType } from '../constants/court';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;

  public unlock(): void {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 1.0;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  public playRacketHit(shotType: ShotType, power = 1.0, isSweetSpot = true): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    if (this.ctx.state === 'suspended') return;

    const now = this.ctx.currentTime;
    const isSmash = shotType === 'SMASH' || shotType === 'JUMP_SMASH';
    const isSoft = shotType === 'NET_SHOT' || shotType === 'SERVE_LOW' || shotType === 'DROP';

    // 1. Crisp string-bed impact transient
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(
      isSmash ? 1900 : isSoft ? 1200 : 1600,
      now
    );
    filter.Q.setValueAtTime(isSweetSpot ? 2.4 : 1.1, now);

    const nGain = this.ctx.createGain();
    const vol = (isSmash ? 0.52 : isSoft ? 0.16 : 0.34) * Math.min(1.2, power);
    nGain.gain.setValueAtTime(vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (isSmash ? 0.14 : 0.075));

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.18);

    // 2. Resonant string tension "pang"
    const osc = this.ctx.createOscillator();
    osc.type = isSmash ? 'triangle' : 'sine';
    const baseFreq = isSmash ? 440 : isSoft ? 620 : 540;
    osc.frequency.setValueAtTime(baseFreq * (isSweetSpot ? 1.05 : 0.86), now);
    osc.frequency.exponentialRampToValueAtTime(160, now + (isSmash ? 0.13 : 0.08));

    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(vol * 0.65, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + (isSmash ? 0.15 : 0.085));

    osc.connect(oGain);
    oGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);

    // 3. Smash sub-punch boom
    if (isSmash) {
      const sub = this.ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(155, now);
      sub.frequency.exponentialRampToValueAtTime(48, now + 0.16);
      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.45, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      sub.connect(sGain);
      sGain.connect(this.ctx.destination);
      sub.start(now);
      sub.stop(now + 0.19);
    }
  }

  public playNetHit(isClip: boolean): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isClip ? 1800 : 850, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(isClip ? 0.22 : 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.13);
  }

  public playShoeSqueak(intensity = 0.7): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const startF = 1950 + Math.random() * 450;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(startF * 1.24, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(startF * 0.92, now + 0.09);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.045 * intensity, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.10);
  }

  public playHawkEyeChime(isIn: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = isIn ? [523.25, 659.25, 783.99] : [440, 349.23];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.12, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.25);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.26);
    });
  }

  public playPointCheer(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1050, now);
    filter.Q.setValueAtTime(0.8, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.9);
  }
}
