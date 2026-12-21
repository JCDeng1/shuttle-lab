import { ShotType } from '../constants/court';

export interface HitSoundOptions {
  /** off-centre contact (late / early / stretched): duller, quieter */
  mishit?: boolean;
  actor?: 'player' | 'ai';
  worldX?: number;
  worldZ?: number;
  listenerX?: number;
  listenerZ?: number;
}

interface AudioManifest {
  maxTotalBytes?: number;
  slots?: Record<string, string[]>;
}

export interface AudioAssetSpecItem {
  slot: string;
  filenames: string[];
  durationSec: string;
  format: string;
  description: string;
}

/** Optional user-supplied assets placed in public/audio/ and listed in public/audio/manifest.json */
export const AUDIO_ASSET_SPEC: ReadonlyArray<AudioAssetSpecItem> = [
  { slot: 'hit_smash', filenames: ['smash_1.mp3', 'smash_2.mp3', 'smash_3.mp3', 'smash_4.mp3'], durationSec: '0.60s', format: 'MP3 48kHz mono', description: '重殺／跳殺／撲球（使用者本人球館錄製，-17 dB）' },
  { slot: 'hit_clear', filenames: ['clear_1.mp3', 'clear_2.mp3', 'clear_3.mp3', 'clear_4.mp3'], durationSec: '0.48s', format: 'MP3 48kHz mono', description: '高遠球／挑球／偷後場（使用者本人球館錄製，-23 dB）' },
  { slot: 'hit_drive', filenames: ['drive_1.mp3', 'drive_2.mp3', 'drive_3.mp3', 'drive_4.mp3'], durationSec: '0.26s', format: 'MP3 48kHz mono', description: '平抽球／推球（使用者本人球館錄製，-28 dB）' },
  { slot: 'hit_drop', filenames: ['drop_1.mp3', 'drop_2.mp3', 'drop_3.mp3', 'drop_4.mp3'], durationSec: '0.22s', format: 'MP3 48kHz mono', description: '劈吊／吊球／搓放網（使用者本人球館錄製，-38 dB）' },
  { slot: 'swing_whoosh', filenames: ['swing_1.mp3', 'swing_2.mp3', 'swing_3.mp3', 'swing_4.mp3'], durationSec: '0.18–0.36s', format: 'MP3 48kHz stereo', description: '揮拍風切聲（CC0 錄音）' },
  { slot: 'floor', filenames: ['floor_1.mp3', 'floor_2.mp3', 'floor_3.mp3'], durationSec: '0.12–0.25s', format: 'MP3 48kHz mono', description: '羽球落地聲（Shuttle Lab 合成低沉悶響）' },
  { slot: 'hit_net', filenames: ['hit_net_1.ogg', 'hit_net_2.ogg'], durationSec: '0.04–0.09s', format: 'OGG/MP3 48kHz mono', description: '可選：獨立網前輕觸音（無檔時沿用 drop）' },
  { slot: 'footstep', filenames: ['shoe_1.mp3', 'shoe_2.mp3', 'shoe_3.mp3', 'shoe_4.mp3'], durationSec: '0.10–0.22s', format: 'MP3 48kHz mono', description: '球鞋急停摩擦聲（Shuttle Lab 合成）' },
  { slot: 'crowd_ambience', filenames: ['crowd_ambience.ogg'], durationSec: '8–15s (無縫循環)', format: 'OGG/MP3 48kHz stereo', description: '場館底噪環境音' },
  { slot: 'crowd_cheer', filenames: ['crowd_cheer_1.mp3', 'crowd_cheer_2.mp3', 'crowd_cheer_3.mp3', 'crowd_cheer_4.mp3', 'crowd_cheer_5.mp3', 'crowd_cheer_6.mp3', 'crowd_cheer_7.mp3'], durationSec: '1.2–2.2s', format: 'MP3 48kHz mono/stereo', description: '我方得分觀眾歡呼（CC0 錄音）' },
  { slot: 'crowd_ohh', filenames: ['crowd_ohh_1.mp3', 'crowd_ohh_2.mp3', 'crowd_ohh_3.mp3', 'crowd_ohh_4.mp3', 'crowd_ohh_5.mp3', 'crowd_ohh_6.mp3'], durationSec: '0.8–1.5s', format: 'MP3 48kHz mono/stereo', description: '失分觀眾惋惜聲（CC0 錄音）' },
  { slot: 'ui_click', filenames: ['ui_click.ogg'], durationSec: '0.05–0.10s', format: 'OGG/MP3 48kHz mono', description: '介面點擊回饋音' },
  { slot: 'umpire_point', filenames: ['umpire_point_1.ogg', 'umpire_point_2.ogg'], durationSec: '0.8–1.8s', format: 'OGG/MP3 48kHz mono', description: '裁判報分提示／語音（一般分）' },
  { slot: 'umpire_gamepoint', filenames: ['umpire_gamepoint.ogg'], durationSec: '1.2–2.2s', format: 'OGG/MP3 48kHz mono', description: '裁判報分（局點／賽點）' },
  { slot: 'umpire_match', filenames: ['umpire_match.ogg'], durationSec: '1.8–3.0s', format: 'OGG/MP3 48kHz mono', description: '裁判宣告比賽結束' },
  { slot: 'shout_player', filenames: ['shout_player_1.ogg', 'shout_player_2.ogg'], durationSec: '0.35–0.85s', format: 'OGG/MP3 48kHz mono', description: '我方得分吶喊聲' },
  { slot: 'shout_opponent', filenames: ['shout_opponent_1.ogg'], durationSec: '0.35–0.80s', format: 'OGG/MP3 48kHz mono', description: '對手得分吶喊聲' },
  { slot: 'match_bgm', filenames: ['match_bgm.ogg'], durationSec: '30–90s (無縫循環)', format: 'OGG/MP3 44.1/48kHz stereo', description: '比賽背景音樂（建議 ≤600KB，無音檔時預設不播電音）' },
  { slot: 'comm_smash_win', filenames: ['comm_smash_win_1.mp3', 'comm_smash_win_2.mp3', 'comm_smash_win_3.mp3', 'comm_smash_win_4.mp3', 'comm_smash_win_5.mp3', 'comm_smash_win_6.mp3', 'comm_smash_win_7.mp3', 'comm_smash_win_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): smash winner' },
  { slot: 'comm_net_win', filenames: ['comm_net_win_1.mp3', 'comm_net_win_2.mp3', 'comm_net_win_3.mp3', 'comm_net_win_4.mp3', 'comm_net_win_5.mp3', 'comm_net_win_6.mp3', 'comm_net_win_7.mp3', 'comm_net_win_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): net winner' },
  { slot: 'comm_long_rally', filenames: ['comm_long_rally_1.mp3', 'comm_long_rally_2.mp3', 'comm_long_rally_3.mp3', 'comm_long_rally_4.mp3', 'comm_long_rally_5.mp3', 'comm_long_rally_6.mp3', 'comm_long_rally_7.mp3', 'comm_long_rally_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): long rally' },
  { slot: 'comm_opp_error', filenames: ['comm_opp_error_1.mp3', 'comm_opp_error_2.mp3', 'comm_opp_error_3.mp3', 'comm_opp_error_4.mp3', 'comm_opp_error_5.mp3', 'comm_opp_error_6.mp3', 'comm_opp_error_7.mp3', 'comm_opp_error_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): opponent error' },
  { slot: 'comm_my_error', filenames: ['comm_my_error_1.mp3', 'comm_my_error_2.mp3', 'comm_my_error_3.mp3', 'comm_my_error_4.mp3', 'comm_my_error_5.mp3', 'comm_my_error_6.mp3', 'comm_my_error_7.mp3', 'comm_my_error_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): player error' },
  { slot: 'comm_out', filenames: ['comm_out_1.mp3', 'comm_out_2.mp3', 'comm_out_3.mp3', 'comm_out_4.mp3', 'comm_out_5.mp3', 'comm_out_6.mp3', 'comm_out_7.mp3', 'comm_out_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): out' },
  { slot: 'comm_net_cord', filenames: ['comm_net_cord_1.mp3', 'comm_net_cord_2.mp3', 'comm_net_cord_3.mp3', 'comm_net_cord_4.mp3', 'comm_net_cord_5.mp3', 'comm_net_cord_6.mp3', 'comm_net_cord_7.mp3', 'comm_net_cord_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): net cord' },
  { slot: 'comm_dive_save', filenames: ['comm_dive_save_1.mp3', 'comm_dive_save_2.mp3', 'comm_dive_save_3.mp3', 'comm_dive_save_4.mp3', 'comm_dive_save_5.mp3', 'comm_dive_save_6.mp3', 'comm_dive_save_7.mp3', 'comm_dive_save_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): diving save' },
  { slot: 'comm_game_point', filenames: ['comm_game_point_1.mp3', 'comm_game_point_2.mp3', 'comm_game_point_3.mp3', 'comm_game_point_4.mp3', 'comm_game_point_5.mp3', 'comm_game_point_6.mp3', 'comm_game_point_7.mp3', 'comm_game_point_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): game point' },
  { slot: 'comm_match_point', filenames: ['comm_match_point_1.mp3', 'comm_match_point_2.mp3', 'comm_match_point_3.mp3', 'comm_match_point_4.mp3', 'comm_match_point_5.mp3', 'comm_match_point_6.mp3', 'comm_match_point_7.mp3', 'comm_match_point_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): match point' },
  { slot: 'comm_tie', filenames: ['comm_tie_1.mp3', 'comm_tie_2.mp3', 'comm_tie_3.mp3', 'comm_tie_4.mp3', 'comm_tie_5.mp3', 'comm_tie_6.mp3', 'comm_tie_7.mp3', 'comm_tie_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): tied score' },
  { slot: 'comm_streak', filenames: ['comm_streak_1.mp3', 'comm_streak_2.mp3', 'comm_streak_3.mp3', 'comm_streak_4.mp3', 'comm_streak_5.mp3', 'comm_streak_6.mp3', 'comm_streak_7.mp3', 'comm_streak_8.mp3'], durationSec: '1.0–1.8s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): winning streak' },
  { slot: 'comm_match_end', filenames: ['comm_match_end_1.mp3', 'comm_match_end_2.mp3', 'comm_match_end_3.mp3', 'comm_match_end_4.mp3', 'comm_match_end_5.mp3', 'comm_match_end_6.mp3', 'comm_match_end_7.mp3', 'comm_match_end_8.mp3'], durationSec: '1.2–2.2s', format: 'MP3 48kHz mono', description: 'English commentary (Kokoro-82M bm_george): match end' },
];

const DEFAULT_MAX_AUDIO_BYTES = 2621440; // 2.5 MB

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private crispNoiseBuffer: AudioBuffer | null = null;
  private hallHumBuffer: AudioBuffer | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private hitsBus: GainNode | null = null;
  private hitsDryBus: GainNode | null = null;
  private footstepsBus: GainNode | null = null;
  private crowdBus: GainNode | null = null;
  private crowdDuckGain: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private umpireBus: GainNode | null = null;
  private shoutBus: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private commentaryBus: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private ambienceSrc: AudioBufferSourceNode | null = null;
  private ambienceFilter: BiquadFilterNode | null = null;
  private ambienceGain: GainNode | null = null;
  private bgmDesiredActive = false;
  private bgmTimerId: number | null = null;
  private bgmStep = 0;
  private bgmSampleSrc: AudioBufferSourceNode | null = null;
  private commentarySrc: AudioBufferSourceNode | null = null;
  private commentaryGain: GainNode | null = null;
  private readonly activeNodes = new Set<AudioNode>();

  private sampleBuffers = new Map<string, AudioBuffer[]>();
  private lastVariantIdx = new Map<string, number>();
  private manifestLoadStarted = false;

  public muted = false;
  public masterVolume = 0.85;
  public sfxVolume = 0.90;
  public crowdVolume = 0.70;
  public umpireVolume = 0.85;
  public shoutVolume = 0.75;
  public bgmVolume = 0.35;
  /** Original drum loop for menus / results (public/audio/menu_music.mp3), on by default. */
  public menuMusicEnabled = true;
  private menuMusicDesired = false;
  private menuMusicBuf: AudioBuffer | null = null;
  private menuMusicLoading = false;
  private menuMusicSrc: AudioBufferSourceNode | null = null;
  private menuMusicGain: GainNode | null = null;
  private menuMusicStopTimer: number | null = null;
  /** Recorded umpire score calls: one sprite file + offsets (public/audio/umpire_calls.*) */
  private umpireSprite: AudioBuffer | null = null;
  private umpireOffsets: Record<string, [number, number]> | null = null;
  private umpireLoading = false;
  public synthBgmEnabled = false;

  constructor() {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', this.handlePageHide);
    }
  }

  /** Test hook for headless Node lifecycle verification (zero runtime effect in production). */
  public attachTestContext(ctx: AudioContext): void {
    this.stopBgmLoop();
    this.stopAmbienceLoop();
    this.activeNodes.clear();
    this.ctx = ctx;
    this.buildGraph();
    this.buildNoiseBuffer();
    this.buildReverbIR();
  }

  public getActiveNodeCount(): number {
    return this.activeNodes.size;
  }

  private trackNodes(source: AudioScheduledSourceNode, chain: AudioNode[]): void {
    const all: AudioNode[] = [source, ...chain];
    for (const n of all) this.activeNodes.add(n);
    const prevOnEnded = source.onended;
    source.onended = (ev: Event) => {
      if (typeof prevOnEnded === 'function') prevOnEnded.call(source, ev);
      for (const n of all) {
        try {
          n.disconnect();
        } catch {
          // Already disconnected
        }
        this.activeNodes.delete(n);
      }
    };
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
      this.stopBgmLoop();
      this.stopAmbienceLoop();
    } else if (!this.muted) {
      void this.ctx.resume().then(() => {
        if (this.ctx && this.masterGain && !this.muted) {
          this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.03);
        }
        this.startAmbienceLoop();
        if (this.bgmDesiredActive) {
          this.startBgmLoop();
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
    if (this.bgmDesiredActive && !this.muted) {
      this.startBgmLoop();
    }
    if (!this.manifestLoadStarted) {
      this.manifestLoadStarted = true;
      void this.loadManifestInBackground();
    }
    this.updateMenuMusic();
    this.loadUmpireCalls();
  }

  private loadUmpireCalls(): void {
    if (this.umpireLoading || !this.ctx || typeof fetch !== 'function') return;
    this.umpireLoading = true;
    const ctx = this.ctx;
    void Promise.all([
      fetch('./audio/umpire_calls.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('json')))),
      fetch('./audio/umpire_calls.mp3')
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('mp3'))))
        .then((b) => ctx.decodeAudioData(b)),
    ])
      .then(([offs, buf]) => {
        this.umpireOffsets = offs as Record<string, [number, number]>;
        this.umpireSprite = buf;
      })
      .catch(() => {
        // keep the chime fallback
      });
  }

  /** "Love all" before the first serve of a game (recorded umpire voice only). */
  public playUmpireGameStart(): void {
    if (this.muted || !this.ctx || !this.umpireBus || this.ctx.state === 'suspended') return;
    const o = this.umpireOffsets?.['tie0'];
    if (!this.umpireSprite || !o) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.umpireSprite;
    const g = this.ctx.createGain();
    g.gain.value = 0.6;
    src.connect(g);
    g.connect(this.umpireBus);
    this.trackNodes(src, [g]);
    src.start(this.ctx.currentTime + 0.5, Math.max(0, o[0] - 0.05), o[1] + 0.11);
  }

  /** Words of a BWF-style score call: server's score first; "game point" between the two scores. */
  public static umpireWords(server: number, receiver: number, isGamePoint: boolean, isMatchPoint: boolean, isGameOver: boolean): string[] {
    if (isGameOver) return ['game'];
    const flag = isMatchPoint ? 'matchpoint' : isGamePoint ? 'gamepoint' : null;
    if (server === receiver && server <= 29) return flag ? [`tie${server}`, flag] : [`tie${server}`];
    const s = `n${Math.min(30, server)}`;
    const r = `n${Math.min(30, receiver)}`;
    return flag ? [s, flag, r] : [s, r];
  }

  /** Menu / results music: plays while not in a match (needs a first tap to unlock audio). */
  public setMenuMusicActive(active: boolean): void {
    this.menuMusicDesired = active;
    this.updateMenuMusic();
  }

  public setMenuMusicEnabled(enabled: boolean): void {
    this.menuMusicEnabled = enabled;
    this.updateMenuMusic();
  }

  private updateMenuMusic(): void {
    if (typeof window === 'undefined' || !this.ctx || !this.bgmBus) return;
    const want = this.menuMusicDesired && this.menuMusicEnabled;
    if (want && !this.menuMusicBuf) {
      if (!this.menuMusicLoading && typeof fetch === 'function') {
        this.menuMusicLoading = true;
        void fetch('./audio/menu_music.mp3')
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
          .then((b) => this.ctx!.decodeAudioData(b))
          .then((buf) => {
            this.menuMusicBuf = buf;
            this.updateMenuMusic();
          })
          .catch(() => {
            // no music file: menus stay quiet
          });
      }
      return;
    }
    const ctx = this.ctx;
    if (want) {
      if (this.menuMusicStopTimer !== null) {
        window.clearTimeout(this.menuMusicStopTimer);
        this.menuMusicStopTimer = null;
      }
      if (!this.menuMusicSrc && this.menuMusicBuf) {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(this.bgmBus);
        const src = ctx.createBufferSource();
        src.buffer = this.menuMusicBuf;
        // the file carries 1 s of wrapped audio on each side; loop the exact 30 s in the middle
        const pad = Math.max(0, (this.menuMusicBuf.duration - 32) / 2);
        src.loop = true;
        src.loopStart = 1 + pad;
        src.loopEnd = 31 + pad;
        src.connect(g);
        src.start(ctx.currentTime + 0.02, 1 + pad);
        this.menuMusicSrc = src;
        this.menuMusicGain = g;
      }
      this.menuMusicGain?.gain.setTargetAtTime(0.85, ctx.currentTime, 0.45);
    } else if (this.menuMusicSrc && this.menuMusicGain) {
      this.menuMusicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
      if (this.menuMusicStopTimer === null) {
        this.menuMusicStopTimer = window.setTimeout(() => {
          this.menuMusicStopTimer = null;
          if (this.menuMusicDesired && this.menuMusicEnabled) return;
          try {
            this.menuMusicSrc?.stop();
          } catch {
            // already stopped
          }
          this.menuMusicSrc?.disconnect();
          this.menuMusicGain?.disconnect();
          this.menuMusicSrc = null;
          this.menuMusicGain = null;
        }, 1400);
      }
    }
  }

  private buildGraph(): void {
    if (!this.ctx) return;
    this.hitsBus = this.ctx.createGain();
    this.hitsDryBus = this.ctx.createGain();
    this.footstepsBus = this.ctx.createGain();
    this.crowdBus = this.ctx.createGain();
    this.crowdDuckGain = this.ctx.createGain();
    this.uiBus = this.ctx.createGain();
    this.umpireBus = this.ctx.createGain();
    this.shoutBus = this.ctx.createGain();
    this.bgmBus = this.ctx.createGain();
    this.commentaryBus = this.ctx.createGain();

    this.hitsBus.gain.value = this.sfxVolume;
    this.hitsDryBus.gain.value = this.sfxVolume;
    this.footstepsBus.gain.value = this.sfxVolume * 0.85;
    this.crowdBus.gain.value = this.crowdVolume;
    this.crowdDuckGain.gain.value = 1.0;
    this.uiBus.gain.value = this.sfxVolume * 0.75;
    this.umpireBus.gain.value = this.umpireVolume;
    this.shoutBus.gain.value = this.shoutVolume;
    this.bgmBus.gain.value = this.bgmVolume;
    this.commentaryBus.gain.value = 0.5; // sits under the court like a TV booth, not on top of it

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.16;

    // Short indoor badminton hall reverb fed from hits, footsteps, umpire & shouts
    this.reverbSendGain = this.ctx.createGain();
    this.reverbSendGain.gain.value = 0.22;
    this.reverbNode = this.ctx.createConvolver();

    this.hitsBus.connect(this.masterGain);
    this.hitsDryBus.connect(this.masterGain); // Pre-reverbed recordings bypass convolver reverb
    this.footstepsBus.connect(this.masterGain);
    this.crowdBus.connect(this.crowdDuckGain);
    this.crowdDuckGain.connect(this.masterGain);
    this.uiBus.connect(this.masterGain);
    this.umpireBus.connect(this.masterGain);
    this.shoutBus.connect(this.masterGain);
    this.bgmBus.connect(this.masterGain);
    // Broadcast booth chain: band-limited (headset mic), gently levelled, a hint of booth room.
    {
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 150;
      hp.Q.value = 0.7;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 7200;
      lp.Q.value = 0.6;
      const presence = this.ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2600;
      presence.Q.value = 0.9;
      presence.gain.value = 1.5;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.knee.value = 10;
      comp.ratio.value = 3;
      comp.attack.value = 0.006;
      comp.release.value = 0.22;
      const booth = this.ctx.createDelay(0.1);
      booth.delayTime.value = 0.023;
      const boothTone = this.ctx.createBiquadFilter();
      boothTone.type = 'lowpass';
      boothTone.frequency.value = 2600;
      const boothGain = this.ctx.createGain();
      boothGain.gain.value = 0.11;
      this.commentaryBus.connect(hp);
      hp.connect(lp);
      lp.connect(presence);
      presence.connect(comp);
      // level after the compressor (its automatic make-up gain would undo a pre-gain)
      const out = this.ctx.createGain();
      out.gain.value = 0.55;
      comp.connect(out);
      out.connect(this.masterGain);
      out.connect(booth);
      booth.connect(boothTone);
      boothTone.connect(boothGain);
      boothGain.connect(this.masterGain);
    }

    this.hitsBus.connect(this.reverbSendGain);
    this.footstepsBus.connect(this.reverbSendGain);
    this.umpireBus.connect(this.reverbSendGain);
    this.shoutBus.connect(this.reverbSendGain);
    this.reverbSendGain.connect(this.reverbNode);
    // Big-hall tail for the (already roomy) recorded hits: long, dark, quiet, after a short pre-delay.
    {
      const tailSend = this.ctx.createGain();
      tailSend.gain.value = 0.22;
      const pre = this.ctx.createDelay(0.2);
      pre.delayTime.value = 0.025;
      const tail = this.ctx.createConvolver();
      tail.buffer = this.buildArenaTailIR(1.6);
      const tailTone = this.ctx.createBiquadFilter();
      tailTone.type = 'highpass';
      tailTone.frequency.value = 220; // keep the low end clean
      this.hitsDryBus.connect(tailSend);
      this.hitsBus.connect(tailSend);
      tailSend.connect(pre);
      pre.connect(tail);
      tail.connect(tailTone);
      tailTone.connect(this.masterGain);
    }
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

    // Warm ultra-low-frequency brown noise buffer for gentle non-hissing hall ambience
    const humBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const humData = humBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      humData[i] = last * 3.0;
    }
    this.hallHumBuffer = humBuf;

    // Ultra-short crisp impulse noise (80ms) with fast leading crest for realistic racket pop
    const crispLen = Math.max(1, Math.floor(this.ctx.sampleRate * 0.08));
    const crispBuf = this.ctx.createBuffer(1, crispLen, this.ctx.sampleRate);
    const crispData = crispBuf.getChannelData(0);
    for (let i = 0; i < crispLen; i++) {
      const env = Math.exp((-i / crispLen) * 8.0);
      crispData[i] = (Math.random() * 2 - 1) * env;
    }
    this.crispNoiseBuffer = crispBuf;
  }

  /** Stereo arena tail: exponential decay with high frequencies dying faster (air absorption). */
  private buildArenaTailIR(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const ir = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // one-pole low-pass whose cutoff falls over the tail
        const a = 0.55 - 0.47 * t;
        lp += a * ((Math.random() * 2 - 1) - lp);
        const env = Math.exp(-6.2 * t) * Math.min(1, i / (rate * 0.012));
        data[i] = lp * env * 0.9;
      }
    }
    return ir;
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

      // Load commentary slots FIRST, then hits, then remaining SFX so commentary is never truncated by byte cap
      const slotPriority = (slot: string) => (slot.startsWith('comm_') ? 0 : slot.startsWith('hit_') ? 1 : 2);
      const orderedEntries = Object.entries(slots).sort(([a], [b]) => slotPriority(a) - slotPriority(b));

      for (const [slot, files] of orderedEntries) {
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
          // The ambience loop starts at unlock (before files arrive) on the synthetic
          // hum; swap it for the recorded hall murmur as soon as that loads.
          if (slot === 'crowd_ambience' && this.ambienceSrc && this.ambienceSrc.buffer !== decodedList[0]) {
            this.stopAmbienceLoop();
            this.startAmbienceLoop();
          }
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
    if (m) {
      this.stopBgmLoop();
      this.stopAmbienceLoop();
    } else {
      this.unlock();
      this.startAmbienceLoop();
      if (this.bgmDesiredActive) {
        this.startBgmLoop();
      }
    }
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
  }

  public setSfxVolume(vol: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, vol));
    if (!this.ctx) return;
    if (this.hitsBus) this.hitsBus.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.02);
    if (this.hitsDryBus) this.hitsDryBus.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.02);
    if (this.footstepsBus) this.footstepsBus.gain.setTargetAtTime(this.sfxVolume * 0.85, this.ctx.currentTime, 0.02);
    if (this.uiBus) this.uiBus.gain.setTargetAtTime(this.sfxVolume * 0.75, this.ctx.currentTime, 0.02);
  }

  public setCrowdVolume(vol: number): void {
    this.crowdVolume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.crowdBus) {
      this.crowdBus.gain.setTargetAtTime(this.crowdVolume, this.ctx.currentTime, 0.03);
    }
  }

  public setUmpireVolume(vol: number): void {
    this.umpireVolume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.umpireBus) {
      this.umpireBus.gain.setTargetAtTime(this.umpireVolume, this.ctx.currentTime, 0.03);
    }
  }

  public setShoutVolume(vol: number): void {
    this.shoutVolume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.shoutBus) {
      this.shoutBus.gain.setTargetAtTime(this.shoutVolume, this.ctx.currentTime, 0.03);
    }
  }

  public setBgmVolume(vol: number): void {
    this.bgmVolume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.bgmBus) {
      this.bgmBus.gain.setTargetAtTime(this.bgmVolume, this.ctx.currentTime, 0.04);
    }
  }

  public setSynthBgmEnabled(enabled: boolean): void {
    this.synthBgmEnabled = enabled;
    if (!enabled && this.bgmTimerId !== null) {
      this.stopBgmLoop();
    } else if (enabled && this.bgmDesiredActive && !this.muted) {
      this.startBgmLoop();
    }
  }

  /** Tears down any persistent match loop cleanly across pause/rematch/menu transitions. */
  public resetMatchAudio(): void {
    this.stopBgmLoop();
    this.stopAmbienceLoop();
    this.stopCommentarySample();
    if (!this.muted && this.ctx && (typeof document === 'undefined' || !document.hidden)) {
      this.startAmbienceLoop();
    }
  }

  private duckCrowd(ducked: boolean): void {
    if (!this.ctx || !this.crowdDuckGain) return;
    const g = this.crowdDuckGain.gain;
    const now = this.ctx.currentTime;
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      // Duck by ~6 dB (0.5) during commentary, restore to 1.0 within 0.45s (<= 0.5s) after
      // ~6 dB dip under the voice, eased in (0.25 s) so the hall does not visibly "pump"
      g.linearRampToValueAtTime(ducked ? 0.5 : 1.0, now + (ducked ? 0.25 : 0.45));
    } catch {
      g.value = ducked ? 0.5 : 1.0;
    }
  }

  /** Plays a pre-recorded commentary clip for `slot`; returns played variant index (0..N-1) or -1 if unavailable. */
  public playCommentarySample(slot: string, volume = 0.85, preferredIdx?: number): number {
    if (this.muted || !this.ctx || !this.commentaryBus || this.ctx.state === 'suspended') {
      return -1;
    }
    const list = this.sampleBuffers.get(slot);
    if (!list || list.length === 0) return -1;

    let idx: number;
    if (typeof preferredIdx === 'number' && Number.isFinite(preferredIdx)) {
      idx = ((Math.floor(preferredIdx) % list.length) + list.length) % list.length;
      this.lastVariantIdx.set(slot, idx);
    } else {
      const prev = this.lastVariantIdx.get(slot) ?? -1;
      idx = Math.floor(Math.random() * list.length);
      if (list.length > 1 && idx === prev) {
        idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
      }
      this.lastVariantIdx.set(slot, idx);
    }
    const sample = list[idx];
    if (!sample) return -1;

    this.stopCommentarySample();
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = sample;
    const gain = this.ctx.createGain();
    const vol = Math.max(0, Math.min(1, volume));
    // ease in and out so the voice never pops on or off
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.06);
    const endAt = now + sample.duration;
    gain.gain.setValueAtTime(vol, Math.max(now + 0.07, endAt - 0.14));
    gain.gain.linearRampToValueAtTime(0, endAt);
    src.connect(gain);
    gain.connect(this.commentaryBus);
    this.activeNodes.add(src);
    this.activeNodes.add(gain);
    this.duckCrowd(true);
    src.onended = () => {
      try { src.disconnect(); } catch { /* ignore */ }
      try { gain.disconnect(); } catch { /* ignore */ }
      this.activeNodes.delete(src);
      this.activeNodes.delete(gain);
      if (this.commentarySrc === src) {
        this.commentarySrc = null;
        this.commentaryGain = null;
        this.duckCrowd(false);
      }
    };
    this.commentarySrc = src;
    this.commentaryGain = gain;
    src.start(now);
    return idx;
  }

  public stopCommentarySample(): void {
    const hadActive = this.commentarySrc !== null;
    // a cut-off line fades out over 90 ms instead of clicking off
    const fadeEnd = this.ctx ? this.ctx.currentTime + 0.09 : 0;
    if (this.commentaryGain && this.ctx) {
      const g = this.commentaryGain.gain;
      try {
        g.cancelScheduledValues(this.ctx.currentTime);
        g.setValueAtTime(g.value, this.ctx.currentTime);
        g.linearRampToValueAtTime(0, fadeEnd);
      } catch {
        // ignore
      }
    }
    if (this.commentarySrc) {
      const s = this.commentarySrc;
      this.commentarySrc = null;
      try { s.stop(fadeEnd); } catch { /* already stopped */ }
      this.activeNodes.delete(s);
    }
    if (this.commentaryGain) {
      const g = this.commentaryGain;
      this.commentaryGain = null;
      window.setTimeout(() => {
        try { g.disconnect(); } catch { /* already disconnected */ }
      }, 150);
      this.activeNodes.delete(g);
    }
    if (hadActive) {
      this.duckCrowd(false);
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

  private resolveDistance(opts: HitSoundOptions): number {
    if (typeof opts.worldZ === 'number') {
      const lx = opts.listenerX ?? 0;
      const lz = opts.listenerZ ?? 3.6;
      return Math.hypot((opts.worldX ?? 0) - lx, opts.worldZ - lz);
    }
    return opts.actor === 'ai' ? 8.5 : 1.2;
  }

  private connectRouted(
    node: AudioNode,
    targetBus: GainNode,
    worldX = 0,
    isOpponent = false,
    distanceM?: number
  ): AudioNode[] {
    if (!this.ctx) return [];
    const created: AudioNode[] = [];
    let tail: AudioNode = node;

    const effDist = distanceM ?? (isOpponent ? 8.5 : 1.2);
    // Physical distance attenuation (volume + air absorption high-frequency rolloff)
    if (effDist > 1.4) {
      const distGain = this.ctx.createGain();
      distGain.gain.setValueAtTime(
        Math.max(0.34, Math.min(1.0, 1 / (1 + Math.max(0, effDist - 1.2) * 0.14))),
        this.ctx.currentTime
      );
      tail.connect(distGain);
      tail = distGain;
      created.push(distGain);
    }

    if (isOpponent || effDist > 2.2) {
      const muffle = this.ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      const cutoff = Math.max(2200, Math.min(16000, 16000 - Math.max(0, effDist - 1.5) * 1250));
      muffle.frequency.setValueAtTime(cutoff, this.ctx.currentTime);
      muffle.Q.setValueAtTime(0.65, this.ctx.currentTime);
      tail.connect(muffle);
      tail = muffle;
      created.push(muffle);
    }

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(this.computePan(worldX), this.ctx.currentTime);
      tail.connect(panner);
      tail = panner;
      created.push(panner);
    }
    tail.connect(targetBus);
    return created;
  }

  private mapShotSlots(shotType: ShotType): string[] {
    if (shotType === 'SMASH' || shotType === 'STICK_SMASH' || shotType === 'JUMP_SMASH') {
      return ['hit_smash', 'smash'];
    }
    // a net kill is a short sharp tap, not a full smash: the tight drive recording, a bit hotter
    if (shotType === 'NET_KILL') {
      return ['hit_drive', 'drive', 'hit_smash', 'smash'];
    }
    if (
      shotType === 'NET_SHOT' ||
      shotType === 'NET_SPIN' ||
      shotType === 'BLOCK_NET' ||
      shotType === 'SERVE_LOW'
    ) {
      return ['hit_net', 'hit_drop', 'drop'];
    }
    if (shotType === 'DROP' || shotType === 'SLICE_DROP') {
      return ['hit_drop', 'drop'];
    }
    if (shotType === 'DRIVE' || shotType === 'NET_PUSH') {
      return ['hit_drive', 'drive', 'hit_clear', 'clear'];
    }
    return ['hit_clear', 'clear'];
  }

  private pickFirstVariant(slots: string[]): AudioBuffer | null {
    for (const s of slots) {
      const v = this.pickVariant(s);
      if (v) return v;
    }
    return null;
  }

  private startAmbienceLoop(): void {
    if (!this.ctx || !this.crowdBus || this.ambienceSrc || this.muted) return;
    const custom = this.pickVariant('crowd_ambience');
    const buf = custom ?? this.hallHumBuffer;
    if (!buf) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    // Custom recorded ambience preserves hall warmth; procedural fallback cuts all hiss above 150 Hz
    filter.frequency.value = custom ? 1600 : 150;
    filter.Q.value = 0.5;

    const gain = this.ctx.createGain();
    gain.gain.value = custom ? 0.035 : 0.005;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.crowdBus);
    src.start();

    this.ambienceSrc = src;
    this.ambienceFilter = filter;
    this.ambienceGain = gain;
  }

  private stopAmbienceLoop(): void {
    if (this.ambienceSrc) {
      try {
        this.ambienceSrc.stop();
      } catch {
        // Already stopped
      }
      try {
        this.ambienceSrc.disconnect();
      } catch {
        // Already disconnected
      }
      this.ambienceSrc = null;
    }
    if (this.ambienceFilter) {
      try {
        this.ambienceFilter.disconnect();
      } catch {
        // Already disconnected
      }
      this.ambienceFilter = null;
    }
    if (this.ambienceGain) {
      try {
        this.ambienceGain.disconnect();
      } catch {
        // Already disconnected
      }
      this.ambienceGain = null;
    }
  }

  public setRallyTension(rallyHits: number): void {
    if (!this.ctx || !this.ambienceGain) return;
    const norm = Math.max(0, Math.min(1, rallyHits / 14));
    const hasCustom = (this.sampleBuffers.get('crowd_ambience')?.length ?? 0) > 0;
    // Eased curve: the hall murmur stays calm for short exchanges and swells audibly
    // once a rally passes ~6 shots (recorded walla loop ~-48 dBFS → ~-38 dBFS at peak).
    const eased = norm * norm * (3 - 2 * norm);
    const target = hasCustom ? 0.035 + eased * 0.075 : 0.005 + eased * 0.007;
    this.ambienceGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
  }

  /** Subtle racket air-cut "whoosh" played slightly before contact (stronger on smashes). */
  public playSwingWhoosh(shotType: ShotType, opts: HitSoundOptions = {}): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || !this.hitsBus) return;
    if (this.ctx.state === 'suspended') return;
    const isNet =
      shotType === 'NET_SHOT' ||
      shotType === 'NET_SPIN' ||
      shotType === 'BLOCK_NET' ||
      shotType === 'SERVE_LOW';
    if (isNet) return;

    const now = this.ctx.currentTime;
    const isOpponent = opts.actor === 'ai';
    const worldX = opts.worldX ?? 0;
    const distM = this.resolveDistance(opts);
    const isSmash =
      shotType === 'SMASH' ||
      shotType === 'STICK_SMASH' ||
      shotType === 'NET_KILL' ||
      shotType === 'JUMP_SMASH';
    const pitchVar = 0.965 + Math.random() * 0.07;

    const sample = this.pickFirstVariant(['swing_whoosh', 'swing']);
    if (sample) {
      const pitch3 = 0.97 + Math.random() * 0.06; // +/- 3%
      const vol10 = 0.90 + Math.random() * 0.20; // +/- 10%
      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.value = pitch3 * (isSmash ? 1.06 : 0.98);
      // the swing is only as loud as the stroke is hard: full smash > clear > drive > net kill > drop
      const isDropSwing = shotType === 'DROP' || shotType === 'SLICE_DROP';
      const isDriveSwing = shotType === 'DRIVE' || shotType === 'NET_PUSH';
      const swingLevel =
        shotType === 'NET_KILL' ? 0.62 : isSmash ? 0.92 : isDropSwing ? 0.34 : isDriveSwing ? 0.48 : 0.6;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(swingLevel * vol10, now);
      let swingTail: AudioNode = src;
      if (swingLevel < 0.5) {
        // a gentle swing moves less air: duller, not just quieter
        const soft = this.ctx.createBiquadFilter();
        soft.type = 'lowpass';
        soft.frequency.setValueAtTime(2600, now);
        src.connect(soft);
        swingTail = soft;
      }
      swingTail.connect(gain);
      const dryBus = this.hitsDryBus ?? this.hitsBus;
      const routed = this.connectRouted(gain, dryBus, worldX, isOpponent, distM);
      this.trackNodes(src, [gain, ...routed]);
      src.start(now);
      return;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const dur = isSmash ? 0.105 : 0.082;
    filter.frequency.setValueAtTime((isSmash ? 620 : 520) * pitchVar, now);
    filter.frequency.exponentialRampToValueAtTime((isSmash ? 1650 : 1150) * pitchVar, now + dur * 0.72);
    filter.Q.setValueAtTime(1.8, now);

    const g = this.ctx.createGain();
    const peak = (isSmash ? 0.095 : 0.045) * (0.94 + Math.random() * 0.12);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(peak, now + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(g);
    const routed = this.connectRouted(g, this.hitsBus, worldX, isOpponent, distM);
    this.trackNodes(noise, [filter, g, ...routed]);
    noise.start(now);
    noise.stop(now + dur + 0.008);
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
    const distM = this.resolveDistance(opts);
    const pitchVar = 0.965 + Math.random() * 0.07; // +/- 3.5%
    const volVar = 0.94 + Math.random() * 0.12; // +/- 6%
    const pwrScale = Math.max(0.55, Math.min(1.18, power));

    const isSmash =
      shotType === 'SMASH' ||
      shotType === 'STICK_SMASH' ||
      shotType === 'NET_KILL' ||
      shotType === 'JUMP_SMASH';
    const isNet =
      shotType === 'NET_SHOT' ||
      shotType === 'NET_SPIN' ||
      shotType === 'BLOCK_NET' ||
      shotType === 'SERVE_LOW';
    const isDrop = shotType === 'DROP' || shotType === 'SLICE_DROP';
    const isDrive = shotType === 'DRIVE' || shotType === 'NET_PUSH';

    // 1. Prefer custom recorded audio file variant if available (already contains hall reverb -> dry bus!)
    const sample = this.pickFirstVariant(this.mapShotSlots(shotType));
    if (sample) {
      const recPitch = (0.975 + Math.random() * 0.05) * (opts.mishit ? 0.955 : 1); // off-centre = lower, deader
      const recVol = 0.92 + Math.random() * 0.16; // +/- 8%
      // The recordings span ~20 dB (smash -1 dBFS .. drop -22 dBFS). Lift the soft touches a little so
      // drops and net shots stay audible over the hall, keeping them clearly the quietest.
      const softLift = isNet ? 2.3 : isDrop ? 2.6 : shotType === 'NET_KILL' ? 1.35 : 1.0;
      // how hard the shot was struck moves the level about +/- 2.5 dB (a soft clear vs a full one)
      const powerTrim = 0.74 + 0.26 * Math.min(1.18, Math.max(0.55, power)) / 0.9;
      const netSoftTrim = softLift * powerTrim;

      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.value = recPitch;

      const chain: AudioNode[] = [];
      let tail: AudioNode = src;

      // Mishit: frame-ish, dull contact (no string ring) -> lowpass and a touch quieter
      if (opts.mishit) {
        const dull = this.ctx.createBiquadFilter();
        dull.type = 'lowpass';
        dull.frequency.setValueAtTime(2300, now);
        dull.Q.setValueAtTime(0.8, now);
        tail.connect(dull);
        tail = dull;
        chain.push(dull);
      }
      // Express sweet-spot crisply via subtle high-shelf brightness ONLY (preserve baked -17/-23/-28/-38 dB tiers!)
      if (isSweetSpot && !isOpponent) {
        const shelf = this.ctx.createBiquadFilter();
        shelf.type = 'highshelf';
        shelf.frequency.setValueAtTime(3200, now);
        shelf.gain.setValueAtTime(2.5, now);
        tail.connect(shelf);
        tail = shelf;
        chain.push(shelf);
      }

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(netSoftTrim * recVol * (opts.mishit ? 0.8 : 1), now);
      tail.connect(gain);
      chain.push(gain);

      const dryBus = this.hitsDryBus ?? this.hitsBus;
      const routed = this.connectRouted(gain, dryBus, worldX, isOpponent, distM);
      this.trackNodes(src, [...chain, ...routed]);
      src.start(now);
      return;
    }

    // 2. Crisp short procedural badminton contact (5-15ms transient + 2-4kHz stringbed ring, <= 56ms total)
    const profile = isSmash
      ? { peak: 0.72, transSec: 0.011, bpFreq: 2600, bpQ: 1.1, f1: 2650, f2: 3720, ringSec: 0.044, stopSec: 0.056 }
      : isDrive
        ? { peak: 0.50, transSec: 0.009, bpFreq: 2400, bpQ: 1.2, f1: 2450, f2: 3400, ringSec: 0.038, stopSec: 0.048 }
        : isDrop
          ? { peak: 0.28, transSec: 0.007, bpFreq: 2050, bpQ: 1.0, f1: 2150, f2: 0, ringSec: 0.028, stopSec: 0.036 }
          : isNet
            ? { peak: 0.16, transSec: 0.005, bpFreq: 1900, bpQ: 0.9, f1: 1980, f2: 0, ringSec: 0.020, stopSec: 0.028 }
            : { peak: 0.54, transSec: 0.010, bpFreq: 2300, bpQ: 1.15, f1: 2320, f2: 3280, ringSec: 0.040, stopSec: 0.050 };

    const peak = profile.peak * pwrScale * volVar * (isSweetSpot ? 1.06 : 0.84);

    // Layer A: ultra-short cork-on-string transient snap (5-11ms)
    const snapNoise = this.ctx.createBufferSource();
    snapNoise.buffer = this.crispNoiseBuffer ?? this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(profile.bpFreq * pitchVar, now);
    bp.Q.setValueAtTime(profile.bpQ, now);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(peak, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + profile.transSec);

    snapNoise.connect(bp);
    bp.connect(nGain);
    const nRouted = this.connectRouted(nGain, this.hitsBus, worldX, isOpponent, distM);
    this.trackNodes(snapNoise, [bp, nGain, ...nRouted]);
    snapNoise.start(now);
    snapNoise.stop(now + profile.transSec + 0.006);

    // Layer B: short constant-pitch stringbed resonance (2-4 kHz, NO low-freq drone or cartoon droop)
    const ring1 = this.ctx.createOscillator();
    ring1.type = 'sine';
    ring1.frequency.setValueAtTime(profile.f1 * pitchVar, now);
    const r1Gain = this.ctx.createGain();
    r1Gain.gain.setValueAtTime(peak * (isSweetSpot ? 0.42 : 0.25), now);
    r1Gain.gain.exponentialRampToValueAtTime(0.001, now + profile.ringSec);
    ring1.connect(r1Gain);
    const r1Routed = this.connectRouted(r1Gain, this.hitsBus, worldX, isOpponent, distM);
    this.trackNodes(ring1, [r1Gain, ...r1Routed]);
    ring1.start(now);
    ring1.stop(now + profile.stopSec);

    if (profile.f2 > 0) {
      const ring2 = this.ctx.createOscillator();
      ring2.type = 'sine';
      ring2.frequency.setValueAtTime(profile.f2 * pitchVar, now);
      const r2Gain = this.ctx.createGain();
      r2Gain.gain.setValueAtTime(peak * (isSweetSpot ? 0.24 : 0.12), now);
      r2Gain.gain.exponentialRampToValueAtTime(0.001, now + profile.ringSec * 0.85);
      ring2.connect(r2Gain);
      const r2Routed = this.connectRouted(r2Gain, this.hitsBus, worldX, isOpponent, distM);
      this.trackNodes(ring2, [r2Gain, ...r2Routed]);
      ring2.start(now);
      ring2.stop(now + Math.min(profile.stopSec, profile.ringSec + 0.006));
    }
  }

  /**
   * A fast shuttle passing close to the listener: short feathery "fsst" sweeping down in pitch
   * (approach -> recede). Louder for faster / closer passes.
   */
  public playShuttleFlyby(speedMs: number, closestM: number, worldX = 0): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || !this.hitsBus || this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const loud = Math.min(1, Math.max(0, (speedMs - 8) / 16)) * Math.min(1, 1.1 / Math.max(0.4, closestM));
    if (loud < 0.05) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.crispNoiseBuffer ?? this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(2.2, now);
    bp.frequency.setValueAtTime(4200, now);
    bp.frequency.exponentialRampToValueAtTime(1500, now + 0.2);
    const g = this.ctx.createGain();
    const peak = 0.22 * loud;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    src.connect(bp);
    bp.connect(g);
    const routed = this.connectRouted(g, this.hitsBus, worldX, false, Math.max(1.2, closestM));
    this.trackNodes(src, [bp, g, ...routed]);
    src.start(now);
    src.stop(now + 0.26);
  }

  /** Feet landing after a jump: a short low thud through the court floor (plus a little shoe scuff). */
  public playLandingThud(intensity: number, worldX = 0, isOpponent = false): void {
    if (this.muted || !this.ctx || !this.footstepsBus || this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.12);
    const g = this.ctx.createGain();
    const peak = 0.32 * Math.max(0.2, Math.min(1, intensity)) * (isOpponent ? 0.5 : 1);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(g);
    const routed = this.connectRouted(g, this.footstepsBus, worldX, isOpponent);
    this.trackNodes(osc, [g, ...routed]);
    osc.start(now);
    osc.stop(now + 0.18);
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(peak * 0.35, now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
      n.connect(lp);
      lp.connect(ng);
      const r2 = this.connectRouted(ng, this.footstepsBus, worldX, isOpponent);
      this.trackNodes(n, [lp, ng, ...r2]);
      n.start(now);
      n.stop(now + 0.08);
    }
  }

  public playFloorHit(worldX = 0, speed = 4): void {
    if (this.muted || !this.ctx || !this.hitsBus || this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const dryBus = this.hitsDryBus ?? this.hitsBus;
    const sample = this.pickFirstVariant(['floor', 'shuttle_floor']);
    if (sample) {
      const recPitch = 0.97 + Math.random() * 0.06; // +/- 3%
      const recVol = 0.90 + Math.random() * 0.20; // +/- 10%
      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.value = recPitch;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(Math.max(0.14, Math.min(0.36, speed / 22)) * recVol, now);
      src.connect(gain);
      const routed = this.connectRouted(gain, dryBus, worldX, false);
      this.trackNodes(src, [gain, ...routed]);
      src.start(now);
      return;
    }

    // Short, muted, constant-pitch cork-on-PVC thud ("篤", <= 35ms, NO pitch glide!)
    const v = Math.max(0.08, Math.min(0.22, speed / 24));
    const noiseBuf = this.crispNoiseBuffer ?? this.noiseBuffer;
    if (noiseBuf) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(280, now);
      lp.Q.setValueAtTime(0.7, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(v * 0.75, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
      nSrc.connect(lp);
      lp.connect(nGain);
      const nRouted = this.connectRouted(nGain, dryBus, worldX, false);
      this.trackNodes(nSrc, [lp, nGain, ...nRouted]);
      nSrc.start(now);
      nSrc.stop(now + 0.034);
    }

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(v * 0.42, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    osc.connect(gain);
    const routed = this.connectRouted(gain, dryBus, worldX, false);
    this.trackNodes(osc, [gain, ...routed]);
    osc.start(now);
    osc.stop(now + 0.032);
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
      const routed = this.connectRouted(g, this.hitsBus, worldX, false);
      this.trackNodes(src, [g, ...routed]);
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
    const routed = this.connectRouted(gain, this.hitsBus, worldX, false);
    this.trackNodes(noise, [filter, gain, ...routed]);
    noise.start(now);
    noise.stop(now + 0.13);
  }

  public playShoeSqueak(intensity = 0.7, worldX = 0, isOpponent = false): void {
    if (this.muted || !this.ctx || !this.footstepsBus) return;
    if (this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const scale = isOpponent ? 0.55 : 1.0;
    const dryBus = this.hitsDryBus ?? this.footstepsBus;

    const sample = this.pickVariant('footstep');
    if (sample) {
      const recPitch = 0.97 + Math.random() * 0.06; // +/- 3%
      const recVol = 0.90 + Math.random() * 0.20; // +/- 10%
      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.value = recPitch;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.24 * intensity * scale * recVol, now);
      src.connect(g);
      const routed = this.connectRouted(g, dryBus, worldX, isOpponent);
      this.trackNodes(src, [g, ...routed]);
      src.start(now);
      return;
    }

    // Subtle filtered-noise court scuff fallback (NO sine chirp / bird-call sweep!)
    const noiseBuf = this.crispNoiseBuffer ?? this.noiseBuffer;
    if (!noiseBuf) return;
    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600, now);
    bp.Q.setValueAtTime(1.6, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.022 * intensity * scale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

    noise.connect(bp);
    bp.connect(gain);
    const routed = this.connectRouted(gain, dryBus, worldX, isOpponent);
    this.trackNodes(noise, [bp, gain, ...routed]);
    noise.start(now);
    noise.stop(now + 0.052);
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
      this.trackNodes(osc, [gain]);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.22);
    });
  }

  /**
   * Crowd reaction after a point. `intensity` (0..1) scales with how exciting the
   * point was (rally length, smash winner, diving save, game/match point): bigger
   * moments get a louder cheer and, above 0.7, a second layered cheer for depth.
   */
  public playPointReaction(winner: 'player' | 'ai', isBigPoint = false, intensity?: number): void {
    if (this.muted || !this.ctx || !this.crowdBus) return;
    if (this.ctx.state === 'suspended') return;
    const slot = winner === 'player' ? 'crowd_cheer' : 'crowd_ohh';
    const sample = this.pickVariant(slot);
    if (!sample) return; // No synthetic noise sweep ("咻") fallback

    const level = Math.max(0, Math.min(1, intensity ?? (isBigPoint ? 0.75 : 0.3)));
    const now = this.ctx.currentTime;
    const baseVol = winner === 'player' ? 0.34 + level * 0.38 : 0.30 + level * 0.16;
    const playLayer = (buf: AudioBuffer, at: number, vol: number) => {
      if (!this.ctx || !this.crowdBus) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.97 + Math.random() * 0.06; // +/- 3%
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol * (0.94 + Math.random() * 0.12), at);
      src.connect(gain);
      gain.connect(this.crowdBus);
      this.trackNodes(src, [gain]);
      src.start(at);
    };
    playLayer(sample, now, baseVol);
    // a fair crowd still applauds the opponent's great points (long rally / big winner), after the groan
    if (winner === 'ai' && level > 0.6) {
      const applause = this.pickVariant('crowd_cheer');
      if (applause) playLayer(applause, now + 0.55, (0.16 + level * 0.14));
    }
    if (winner === 'player' && level > 0.7) {
      const second = this.pickVariant(slot);
      if (second) playLayer(second, now + 0.16, baseVol * 0.55 * level);
    }
  }

  public playPointCheer(): void {
    this.playPointReaction('player', false);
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
      this.trackNodes(src, []);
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
    this.trackNodes(osc, [g]);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  /** Stadium PA umpire call chime/cadence placeholder (supports custom manifest voice slots). */
  public playUmpireCall(
    playerScore: number,
    aiScore: number,
    isGamePoint: boolean,
    isMatchOver: boolean,
    opts: { serverIsPlayer?: boolean; isMatchPoint?: boolean } = {}
  ): number {
    if (this.muted || !this.ctx || !this.umpireBus || this.ctx.state === 'suspended') return 0;
    const now = this.ctx.currentTime;
    // recorded voice: "Eleven, nine" / "Twenty, game point, nineteen" / "Fourteen all"
    if (this.umpireSprite && this.umpireOffsets) {
      const serverScore = opts.serverIsPlayer === false ? aiScore : playerScore;
      const receiverScore = opts.serverIsPlayer === false ? playerScore : aiScore;
      const words = SoundEngine.umpireWords(serverScore, receiverScore, isGamePoint, !!opts.isMatchPoint, isMatchOver);
      let t = now + 0.6; // after the first burst of crowd noise
      for (const w of words) {
        const o = this.umpireOffsets[w];
        if (!o) continue;
        const src = this.ctx.createBufferSource();
        src.buffer = this.umpireSprite;
        const g = this.ctx.createGain();
        g.gain.value = 0.6; // a court PA voice, a little behind the TV booth
        src.connect(g);
        g.connect(this.umpireBus);
        this.trackNodes(src, [g]);
        // 0.2 s of silence separates the words in the sprite: generous margins absorb the MP3
        // encoder delay whether or not the browser trims it
        src.start(t, Math.max(0, o[0] - 0.05), o[1] + 0.11);
        t += o[1] + 0.02;
      }
      return t - now;
    }
    const slot = isMatchOver ? 'umpire_match' : isGamePoint ? 'umpire_gamepoint' : 'umpire_point';
    const sample = this.pickVariant(slot);
    if (sample) {
      const src = this.ctx.createBufferSource();
      src.buffer = sample;
      src.connect(this.umpireBus);
      this.trackNodes(src, []);
      src.start(now);
      return sample.duration;
    }

    const total = playerScore + aiScore;
    const leadTone = 493.88 + Math.min(6, Math.max(0, total % 7)) * 12;
    const notes = isMatchOver
      ? [523.25, 659.25, 783.99, 1046.5]
      : isGamePoint
        ? [587.33, 698.46, 880.0]
        : [leadTone, playerScore >= aiScore ? leadTone * 1.189 : leadTone * 0.891];

    notes.forEach((freq, i) => {
      if (!this.ctx || !this.umpireBus) return;
      const t0 = now + 0.14 + i * 0.11;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450, t0);
      bp.Q.setValueAtTime(1.1, t0);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(isMatchOver ? 0.16 : 0.11, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + (isMatchOver ? 0.32 : 0.18));
      osc.connect(bp);
      bp.connect(g);
      g.connect(this.umpireBus);
      this.trackNodes(osc, [bp, g]);
      osc.start(t0);
      osc.stop(t0 + (isMatchOver ? 0.35 : 0.2));
    });
    return 0.5;
  }

  /** Plays optional recorded score shout only (sawtooth synth fallback removed; replaced by CommentaryEngine). */
  public playPlayerShout(winner: 'player' | 'ai', _isSmashWinner = false): void {
    if (this.muted || !this.ctx || !this.shoutBus || this.ctx.state === 'suspended') return;
    const slot = winner === 'player' ? 'shout_player' : 'shout_opponent';
    const sample = this.pickVariant(slot);
    if (!sample) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = sample;
    src.playbackRate.value = this.pitchJitter();
    const routed = this.connectRouted(src, this.shoutBus, winner === 'player' ? 0 : 0.15, winner === 'ai');
    this.trackNodes(src, routed);
    src.start(now);
  }

  public setMatchBgmActive(active: boolean): void {
    this.bgmDesiredActive = active;
    if (typeof window === 'undefined') return;
    if (active && !this.muted && (typeof document === 'undefined' || !document.hidden)) {
      this.startBgmLoop();
    } else {
      this.stopBgmLoop();
    }
  }

  private startBgmLoop(): void {
    if (typeof window === 'undefined' || !this.ctx || !this.bgmBus || this.ctx.state === 'suspended') return;
    if (this.bgmSampleSrc || this.bgmTimerId !== null) return;

    const custom = this.pickVariant('match_bgm');
    if (custom) {
      const src = this.ctx.createBufferSource();
      src.buffer = custom;
      src.loop = true;
      src.connect(this.bgmBus);
      src.start();
      this.bgmSampleSrc = src;
      return;
    }

    // Synthetic oscillator BGM is strictly OFF by default to prevent harsh electronic drone
    if (!this.synthBgmEnabled) return;

    // Optional lightweight 120 BPM pulse if user explicitly turns on synth BGM in Settings
    const bassNotes = [110.0, 110.0, 130.81, 146.83];
    const arpNotes = [329.63, 392.0, 440.0, 392.0, 293.66, 392.0, 493.88, 440.0];
    const tick = () => {
      if (!this.ctx || !this.bgmBus || this.muted || this.ctx.state === 'suspended' || !this.synthBgmEnabled) return;
      const now = this.ctx.currentTime;
      const step = this.bgmStep++;

      if (step % 2 === 0) {
        const bOsc = this.ctx.createOscillator();
        bOsc.type = 'sine';
        const f = bassNotes[Math.floor(step / 4) % bassNotes.length];
        bOsc.frequency.setValueAtTime(f, now);
        const bg = this.ctx.createGain();
        bg.gain.setValueAtTime(0.001, now);
        bg.gain.linearRampToValueAtTime(0.055, now + 0.025);
        bg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        bOsc.connect(bg);
        bg.connect(this.bgmBus);
        this.trackNodes(bOsc, [bg]);
        bOsc.start(now);
        bOsc.stop(now + 0.45);
      }

      const pOsc = this.ctx.createOscillator();
      pOsc.type = 'triangle';
      pOsc.frequency.setValueAtTime(arpNotes[step % arpNotes.length], now);
      const pg = this.ctx.createGain();
      pg.gain.setValueAtTime(0.001, now);
      pg.gain.linearRampToValueAtTime(0.018, now + 0.015);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      pOsc.connect(pg);
      pg.connect(this.bgmBus);
      this.trackNodes(pOsc, [pg]);
      pOsc.start(now);
      pOsc.stop(now + 0.26);
    };
    tick();
    this.bgmTimerId = window.setInterval(tick, 500);
  }

  private stopBgmLoop(): void {
    if (this.bgmTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.bgmTimerId);
      this.bgmTimerId = null;
    }
    if (this.bgmSampleSrc) {
      try {
        this.bgmSampleSrc.stop();
      } catch {
        // Already stopped
      }
      this.bgmSampleSrc.disconnect();
      this.bgmSampleSrc = null;
    }
  }
}
