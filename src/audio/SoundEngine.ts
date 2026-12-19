import { ShotType } from '../constants/court';

export interface HitSoundOptions {
  actor?: 'player' | 'ai';
  worldX?: number;
}

interface AudioManifest {
  maxTotalBytes?: number;
  slots?: Record<string, string[]>;
}

const DEFAULT_MAX_AUDIO_BYTES = 1572864; // 1.5 MB

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private hitsBus: GainNode | null = null;
  private footstepsBus: GainNode | null = null;
  private crowdBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private ambienceGain: GainNode | null = null;
  private ambienceStarted = false;

  private sampleBuffers = new Map<string, AudioBuffer[]>();
  private lastVariantIdx = new Map<string, number>();
  private manifestLoadStarted = false;

  public muted = false;
  public masterVolume = 0.85;
  public crowdVolume = 0.7;

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      window.addEventListener('pagehide', this.handlePageHide);
    }
  }

  private handleVisibilityChange = (): void => {
    if (!this.ctx) return;
    if (document.hidden) {
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
      }
      if (this.ctx.state === 'running') {
        void this.ctx.suspend();
      }
    } else if (!this.muted) {
      void this.ctx.resume().then(() => {
        if (this.ctx && this.masterGain && !this.muted) {
          this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.03);
        }
      });
    }
  };

  private handlePageHide = (): void => {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend();
    }
  };

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.buildGraph();
      this.buildNoiseBuffer();
      this.buildReverbIR();
    }
    if (this.ctx.state === 'suspended' && !this.muted && (typeof document === 'undefined' || !document.hidden)) {
      void this.ctx.resume();
    }
    this.startAmbienceLoop();
    if (!this.manifestLoadStarted) {
      this.manifestLoadStarted = true;
      void this.loadManifestInBackground();
    }
  }

  private buildGraph(): void {
    if (!this.ctx) return;
    this.hitsBus = this.ctx.createGain();
    this.footstepsBus = this.ctx.createGain();
    this.crowdBus = this.ctx.createGain();
    this.uiBus = this.ctx.createGain();

    this.hitsBus.gain.value = 1.0;
    this.footstepsBus.gain.value = 0.85;
    this.crowdBus.gain.value = this.crowdVolume;
    this.uiBus.gain.value = 0.75;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.16;

    // Short indoor badminton hall reverb fed from hits & footsteps
    this.reverbSendGain = this.ctx.createGain();
    this.reverbSendGain.gain.value = 0.22;
    this.reverbNode = this.ctx.createConvolver();

    this.hitsBus.connect(this.masterGain);
    this.footstepsBus.connect(this.masterGain);
    this.crowdBus.connect(this.masterGain);
    this.uiBus.connect(this.masterGain);

    this.hitsBus.connect(this.reverbSendGain);
    this.footstepsBus.connect(this.reverbSendGain);
    this.reverbSendGain.connect(this.reverbNode);
    this.reverbNode.connect(this.masterGain);

    this.masterGain.connect(this.compressor);
    this.compressor.connect(this.ctx.destination);
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 2.0;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private buildReverbIR(): void {
    if (!this.ctx || !this.reverbNode) return;
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * 0.52); // Short crisp arena decay
    const ir = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.exp((-5.2 * i) / length);
        data[i] = (Math.random() * 2 - 1) * decay * 0.45;
      }
    }
    this.reverbNode.buffer = ir;
  }

  private async loadManifestInBackground(): Promise<void> {
    if (typeof fetch !== 'function' || !this.ctx) return;
    try {
      const res = await fetch('./audio/manifest.json', { cache: 'force-cache' });
      if (!res.ok) return;
      const manifest = (await res.json()) as AudioManifest;
      const slots = manifest.slots ?? {};
      const maxBytes = Math.min(manifest.maxTotalBytes ?? DEFAULT_MAX_AUDIO_BYTES, DEFAULT_MAX_AUDIO_BYTES);
      let totalBytes = 0;

      for (const [slot, files] of Object.entries(slots)) {
        if (!Array.isArray(files) || files.length === 0) continue;
        const decodedList: AudioBuffer[] = [];
        for (const filename of files) {
          if (totalBytes >= maxBytes || !this.ctx) break;
          try {
            const audioRes = await fetch(`./audio/${filename}`);
            if (!audioRes.ok) continue;
            const buf = await audioRes.arrayBuffer();
            if (totalBytes + buf.byteLength > maxBytes) continue;
            totalBytes += buf.byteLength;
            const audioBuf = await this.ctx.decodeAudioData(buf);
            decodedList.push(audioBuf);
          } catch {
            // Silently fall back to synthetic sound if a custom file is unreadable
          }
        }
        if (decodedList.length > 0) {
          this.sampleBuffers.set(slot, decodedList);
        }
      }
    } catch {
      // Missing manifest cleanly keeps synthetic audio active with zero console errors
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : this.masterVolume, this.ctx.currentTime, 0.02);
    }
    if (!m) {
      this.unlock();
    }
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
  }

  public setCrowdVolume(vol: number): void {
    this.crowdVolume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.crowdBus) {
      this.crowdBus.gain.setTargetAtTime(this.crowdVolume, this.ctx.currentTime, 0.03);
    }
  }

  private pickVariant(slot: string): AudioBuffer | null {
    const list = this.sampleBuffers.get(slot);
    if (!list || list.length === 0) return null;
    if (list.length === 1) return list[0];
    const prev = this.lastVariantIdx.get(slot) ?? -1;
    let idx = Math.floor(Math.random() * list.length);
    if (idx === prev) {
      idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    }
    this.lastVariantIdx.set(slot, idx);
    return list[idx];
  }

  private pitchJitter(): number {
    return 0.96 + Math.random() * 0.08; // +/- 4%
  }

  private computePan(worldX = 0): number {
    return Math.max(-0.78, Math.min(0.78, worldX / 3.2));
  }

  private connectRouted(node: AudioNode, targetBus: GainNode, worldX = 0, isOpponent = false): void {
    if (!this.ctx) return;
    let tail: AudioNode = node;

    if (isOpponent) {
      const muffle = this.ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.setValueAtTime(2150, this.ctx.currentTime);
      tail.connect(muffle);
      tail = muffle;
    }

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(this.computePan(worldX), this.ctx.currentTime);
      tail.connect(panner);
      tail = panner;
    }
    tail.connect(targetBus);
  }

  private mapShotSlot(shotType: ShotType): string {
    if (shotType === 'SMASH' || shotType === 'STICK_SMASH' || shotType === 'NET_KILL' || shotType === 'JUMP_SMASH') {
      return 'smash';
    }
    if (
      shotType === 'DROP' ||
      shotType === 'SLICE_DROP' ||
      shotType === 'NET_SHOT' ||
      shotType === 'NET_SPIN' ||
      shotType === 'BLOCK_NET' ||
      shotType === 'SERVE_LOW'
    ) {
      return 'drop';
    }
    if (shotType === 'DRIVE' || shotType === 'NET_PUSH') return 'drive';
    return 'clear';
  }

  private startAmbienceLoop(): void {
    if (!this.ctx || !this.crowdBus || !this.noiseBuffer || this.ambienceStarted) return;
    this.ambienceStarted = true;

    const custom = this.pickVariant('crowd_ambience');
    const src = this.ctx.createBufferSource();
    src.buffer = custom ?? this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 620;
    filter.Q.value = 0.6;

    this.ambienceGain = this.ctx.createGain();
    this.ambienceGain.gain.value = 0.018;

    src.connect(filter);
    filter.connect(this.ambienceGain);
    this.ambienceGain.connect(this.crowdBus);
    src.start();
  }

  public setRallyTension(rallyHits: number): void {
    if (!this.ctx || !this.ambienceGain) return;
    const norm = Math.max(0, Math.min(1, rallyHits / 14));
    const target = 0.018 + norm * 0.068;
    this.ambienceGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
  }

  public playRacketHit(
    shotType: ShotType,
    power = 1.0,
    isSweetSpot = true,
    opts: HitSoundOptions = {}
  ): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || !this.hitsBus) return;
    if (this.ctx.state === 'suspended') return;

    const now = this.ctx.currentTime;
    const isOpponent = opts.actor === 'ai';
    const worldX = opts.worldX ?? 0;
    const jitter = this.pitchJitter();
    const isSmash =
      shotType === 'SMASH' ||
      shotType === 'STICK_SMASH' ||
      shotType === 'NET_KILL' ||
      shotType === 'JUMP_SMASH';
    const isSoft =
      shotType === 'NET_SHOT' ||
      shotType === 'NET_SPIN' ||
      shotType === 'BLOCK_NET' ||
      shotType === 'SERVE_LOW' ||
      shotType === 'DROP';
    const actorScale = isOpponent ? 0.56 : 1.0;

    // 1. Prefer custom audio file variant if available
    const slot = this.mapShotSlot(shotType);
    const sample = this.pickVariant(slot);
    if (sample) {
      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.value = jitter * (isSweetSpot && !isOpponent ? 1.03 : 1.0);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime((isSweetSpot ? 1.05 : 0.82) * Math.min(1.15, power) * actorScale, now);

      src.connect(gain);
      this.connectRouted(gain, this.hitsBus, worldX, isOpponent);
      src.start(now);
      if (isSweetSpot && !isOpponent) {
        this.triggerSweetSpotCrisp(now, worldX);
      }
      return;
    }

    // 2. High-craft procedural fallback
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(
      (isSmash ? 1950 : isSoft ? 1200 : 1650) * jitter,
      now
    );
    filter.Q.setValueAtTime(isSweetSpot ? 3.1 : 1.15, now);

    const nGain = this.ctx.createGain();
    const vol = (isSmash ? 0.52 : isSoft ? 0.16 : 0.34) * Math.min(1.2, power) * actorScale;
    nGain.gain.setValueAtTime(vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (isSmash ? 0.14 : 0.075));

    noise.connect(filter);
    filter.connect(nGain);
    this.connectRouted(nGain, this.hitsBus, worldX, isOpponent);
    noise.start(now);
    noise.stop(now + 0.18);

    const osc = this.ctx.createOscillator();
    osc.type = isSmash ? 'triangle' : 'sine';
    const baseFreq = (isSmash ? 440 : isSoft ? 620 : 540) * jitter;
    osc.frequency.setValueAtTime(baseFreq * (isSweetSpot ? 1.08 : 0.85), now);
    osc.frequency.exponentialRampToValueAtTime(160 * jitter, now + (isSmash ? 0.13 : 0.08));

    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(vol * 0.65, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + (isSmash ? 0.15 : 0.085));

    osc.connect(oGain);
    this.connectRouted(oGain, this.hitsBus, worldX, isOpponent);
    osc.start(now);
    osc.stop(now + 0.16);

    if (isSmash) {
      const sub = this.ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(155 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(48, now + 0.16);
      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.42 * actorScale, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      sub.connect(sGain);
      this.connectRouted(sGain, this.hitsBus, worldX, isOpponent);
      sub.start(now);
      sub.stop(now + 0.19);
    }

    if (isSweetSpot && !isOpponent) {
      this.triggerSweetSpotCrisp(now, worldX);
    }
  }

  private triggerSweetSpotCrisp(now: number, worldX: number): void {
    if (!this.ctx || !this.hitsBus) return;
    const snap = this.ctx.createOscillator();
    snap.type = 'triangle';
    snap.frequency.setValueAtTime(3250 * this.pitchJitter(), now);
    snap.frequency.exponentialRampToValueAtTime(1450, now + 0.045);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    snap.connect(g);
    this.connectRouted(g, this.hitsBus, worldX, false);
    snap.start(now);
    snap.stop(now + 0.055);
  }

  public playFloorHit(worldX = 0, speed = 4): void {
    if (this.muted || !this.ctx || !this.hitsBus || this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const jitter = this.pitchJitter();
    const sample = this.pickVariant('floor');
    if (sample) {
      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.value = jitter;
      const gain = this.ctx.createGain();
      gain.gain.value = Math.max(0.25, Math.min(0.85, speed / 10));
      src.connect(gain);
      this.connectRouted(gain, this.hitsBus, worldX, false);
      src.start(now);
      return;
    }

    // Cork-on-PVC thump
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.075);

    const gain = this.ctx.createGain();
    const v = Math.max(0.14, Math.min(0.38, speed / 14));
    gain.gain.setValueAtTime(v, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(gain);
    this.connectRouted(gain, this.hitsBus, worldX, false);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playNetHit(isClip: boolean, worldX = 0): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || !this.hitsBus) return;
    if (this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const sample = this.pickVariant('net');
    if (sample) {
      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.value = this.pitchJitter();
      const g = this.ctx.createGain();
      g.gain.value = isClip ? 0.5 : 0.7;
      src.connect(g);
      this.connectRouted(g, this.hitsBus, worldX, false);
      src.start(now);
      return;
    }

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
    this.connectRouted(gain, this.hitsBus, worldX, false);
    noise.start(now);
    noise.stop(now + 0.13);
  }

  public playShoeSqueak(intensity = 0.7, worldX = 0, isOpponent = false): void {
    if (this.muted || !this.ctx || !this.footstepsBus) return;
    if (this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const scale = isOpponent ? 0.55 : 1.0;

    const sample = this.pickVariant('footstep');
    if (sample) {
      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.value = this.pitchJitter();
      const g = this.ctx.createGain();
      g.gain.value = 0.25 * intensity * scale;
      src.connect(g);
      this.connectRouted(g, this.footstepsBus, worldX, isOpponent);
      src.start(now);
      return;
    }

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const startF = (1950 + Math.random() * 450) * this.pitchJitter();
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(startF * 1.24, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(startF * 0.92, now + 0.09);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.045 * intensity * scale, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(gain);
    this.connectRouted(gain, this.footstepsBus, worldX, isOpponent);
    osc.start(now);
    osc.stop(now + 0.10);
  }

  public playHawkEyeChime(isIn: boolean): void {
    if (this.muted || !this.ctx || !this.uiBus) return;
    if (this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const notes = isIn ? [523.25, 659.25] : [440, 349.23];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.uiBus) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.075);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.11, now + idx * 0.075);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.075 + 0.2);
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.22);
    });
  }

  public playPointReaction(winner: 'player' | 'ai'): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || !this.crowdBus) return;
    if (this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;

    const slot = winner === 'player' ? 'crowd_cheer' : 'crowd_ohh';
    const sample = this.pickVariant(slot);
    if (sample) {
      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.value = this.pitchJitter();
      src.connect(this.crowdBus);
      src.start(now);
      return;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(winner === 'player' ? 1150 : 620, now);
    filter.frequency.linearRampToValueAtTime(winner === 'player' ? 1480 : 480, now + 0.45);
    filter.Q.setValueAtTime(winner === 'player' ? 0.85 : 1.4, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(winner === 'player' ? 0.14 : 0.085, now + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (winner === 'player' ? 0.95 : 0.65));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.crowdBus);
    src.start(now);
    src.stop(now + 1.0);
  }

  public playPointCheer(): void {
    this.playPointReaction('player');
  }

  public playUIClick(): void {
    if (this.muted || !this.ctx || !this.uiBus || this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const sample = this.pickVariant('ui_click');
    if (sample) {
      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.value = this.pitchJitter();
      src.connect(this.uiBus);
      src.start(now);
      return;
    }

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760 * this.pitchJitter(), now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.045);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    g.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.055);
  }
}
