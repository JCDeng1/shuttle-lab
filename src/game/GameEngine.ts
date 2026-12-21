import { loadRealisticAthleteAssets } from '../character/RealisticAthlete';
import { loadMocapClips } from '../character/MocapLayer';
import { resolveOnlineServerUrl } from '../network/OnlineProtocol';
import * as THREE from 'three';
import { COURT, MatchDiscipline, SHOT_LABELS_ZH, ShotType } from '../constants/court';
import { ActionAnimName, AnticipationType } from '../character/BiomechPoses';
import { HumanRig, PLAYER_THEME, AI_THEME } from '../character/HumanRig';
import { CharacterAnimator } from '../character/CharacterAnimator';
import { ARENA_THEMES, ArenaLightingMode, ArenaScene, ArenaThemeId } from '../scene/ArenaScene';
import { computePointExcitement, rallyTension } from './CrowdExcitement';
import { CameraPreset, CameraRig, CAMERA_PRESET_LABELS } from '../scene/CameraRig';
import {
  AutoQualityGovernor,
  EffectiveQualityTier,
  GraphicsQualitySetting,
} from '../scene/QualityManager';
import { HighlightCandidate, HighlightReplaySystem } from './ReplaySystem';
import {
  AchievementDef,
  AchievementEvent,
  AchievementProgressMap,
  applyAchievementEvent,
  sanitizeAchievementMap,
} from './AchievementSystem';
import {
  createDefaultAdaptiveDifficulty,
  recordAdaptiveMatchResult,
} from './AdaptiveDifficulty';
import { SoundEngine } from '../audio/SoundEngine';
import { CommentaryEngine } from '../audio/CommentaryEngine';
import { ShuttlePhysics } from '../physics/ShuttlePhysics';
import { InputController } from './InputController';
import { InterceptPlanner } from './InterceptPlanner';
import { ShotSystem, ResolvedShot, ShotLandingPreview, TimingGrade } from './ShotSystem';
import { BadmintonAI, AIDifficulty } from './BadmintonAI';
import {
  FictionalRegion,
  PLAYER_REGION,
  RIVALS,
  RadarStats,
  computeDerivedCaps,
  computeStaminaSpeedFactor,
  getRadarStats,
} from './AthleteProfile';
import {
  CAREER_TIERS,
  CareerTierId,
  DEFAULT_APPEARANCE,
  DominantHand,
  PlayerAppearance,
  appearanceForName,
  applyExperienceGain,
  createDefaultCareerProgress,
  getCareerTier,
} from './CareerSystem';
import { DEFAULT_OWNED_COSMETICS, equipCosmetic, purchaseCosmetic } from './CosmeticShop';
import {
  TournamentState,
  createTournament,
  getNextPlayerMatch,
  recordPlayerMatchResult,
} from './TournamentSystem';
import { HitAuthorityArbiter } from '../network/SyncProtocol';
import { OnlineClient } from '../network/OnlineClient';
import {
  OnlineMatchConfig,
  OnlineRole,
  OnlineScorePayload,
  OnlineShotPayload,
  OnlineSide,
  fromCanonicalPos,
  fromCanonicalVel,
  fromCanonicalXZ,
  toCanonicalPos,
  toCanonicalVel,
  toCanonicalXZ,
} from '../network/OnlineProtocol';
import { RemoteInterpolator } from '../network/RemoteInterpolator';
import { CareerSaveData, SaveManager, computeMatchRewards, importSaveJson } from '../storage/SaveManager';
import { HawkEyeSystem, HawkEyeVerdict } from './HawkEyeSystem';
import { GameMode, MatchFormatOptions, MatchManager, SetSummary, TrainingDrill } from './MatchManager';
import { getDoublesServePositions } from './DoublesRules';
import {
  DoublesFormation,
  assignDoublesShotOwner,
  computePartnerHomeTarget,
  determineFormation,
} from './DoublesCoordinator';
import {
  FEEDER_PATTERN_LABELS,
  FEEDER_SPEED_LABELS,
  FeederPattern,
  FeederSpeed,
  FootworkTarget,
  TrainingHudState,
  TrainingModeType,
  computeFeederFeed,
  createDefaultTrainingRecords,
  generateFootworkSequence,
  getFeederIntervalSec,
  updateTrainingRecords,
} from './TrainingSystem';

export type EnginePhase =
  | 'MENU_DEMO'
  | 'MATCH_INTRO'
  | 'SERVING'
  | 'RALLY'
  | 'POINT_PAUSE'
  | 'SET_BREAK'
  | 'HIGHLIGHT_REPLAY'
  | 'HAWKEYE'
  | 'PAUSED'
  | 'MATCH_OVER';

export interface HighlightReplayOverlayInfo {
  active: boolean;
  labelZh: string;
  detailZh: string;
  progress: number;
}

export interface MatchIntroPlayerCard {
  name: string;
  region: FictionalRegion;
  styleLabel: string;
  recordLabel: string;
  recentForm: Array<'W' | 'L'>;
  radar: RadarStats;
}

export interface MatchIntroData {
  tournamentName: string;
  arenaName: string;
  formatLabel: string;
  player: MatchIntroPlayerCard;
  opponent: MatchIntroPlayerCard;
}

export interface TelemetryEvent {
  hitter: 'player' | 'ai';
  shotType: ShotType;
  label: string;
  speedKmh: number;
  timingGrade: TimingGrade;
  diagnostic?: string;
}

export interface PointBannerEvent {
  winner: 'player' | 'ai';
  title: string;
  subtitle: string;
  hawkEye?: HawkEyeVerdict;
}

export interface TutorialUIState {
  step: 1 | 2 | 3 | 4;
  total: 4;
  message: string;
  hint: string;
  retryNotice?: string;
  highlightTarget?: 'minimap' | 'clear' | 'any_shot' | 'smash';
}

export interface DoublesCalloutState {
  active: boolean;
  owner: 'player' | 'partner';
  midline: boolean;
  yielded: boolean;
  formation: 'attack' | 'defense';
}

export interface EngineCallbacks {
  onScoreChange?: () => void;
  onTelemetry?: (ev: TelemetryEvent) => void;
  onPointBanner?: (ev: PointBannerEvent) => void;
  onPhaseChange?: (phase: EnginePhase) => void;
  onStaminaUpdate?: (stamina: number, splitReady: boolean, timingWindowPct: number | null) => void;
  onCameraPresetChange?: (label: string) => void;
  onTutorialUpdate?: (state: TutorialUIState | null) => void;
  onLineCall?: (verdict: HawkEyeVerdict) => void;
  onQuickCall?: (isIn: boolean) => void;
  onChallengeOffer?: (offer: { visible: boolean; remaining: number }) => void;
  onMatchIntro?: (data: MatchIntroData | null) => void;
  onSetBreak?: (summary: SetSummary | null) => void;
  onChangeEnds?: () => void;
  onCommentary?: (text: string) => void;
  onOnlineLatency?: (selfRttMs: number, opponentRttMs: number) => void;
  onOnlineBanner?: (text: string | null) => void;
  onTrainingHudUpdate?: (state: TrainingHudState | null) => void;
  onDoublesCallout?: (state: DoublesCalloutState | null) => void;
  onHighlightReplay?: (info: HighlightReplayOverlayInfo | null) => void;
  onAchievementUnlocked?: (ach: AchievementDef) => void;
}

export class GameEngine {
  public readonly arena: ArenaScene;
  public readonly cameraRig: CameraRig;
  public readonly sound = new SoundEngine();
  public readonly commentary = new CommentaryEngine();
  public readonly input: InputController;
  public readonly shuttle: ShuttlePhysics;
  public readonly match = new MatchManager();
  public readonly ai = new BadmintonAI();
  public readonly saveManager = new SaveManager();
  public readonly arbiter = new HitAuthorityArbiter();
  public readonly qualityGovernor = new AutoQualityGovernor('auto');
  public readonly replay = new HighlightReplaySystem();
  public achievements: AchievementProgressMap = {};
  private matchSmashWinners = 0;
  private setUnforcedErrors = 0;
  private maxDeficitThisMatch = 0;
  private pendingPostReplay:
    | { type: 'set_break'; completedSet: SetSummary }
    | { type: 'match_over' }
    | null = null;
  private lastReplayPlayerAction: ActionAnimName | null = null;
  private lastReplayAiAction: ActionAnimName | null = null;
  private replayPrevPlayerAction: ActionAnimName | null = null;
  private replayPrevAiAction: ActionAnimName | null = null;
  public readonly online = new OnlineClient();
  public readonly remoteInterp = new RemoteInterpolator();
  public onlineActive = false;
  public onlineRole: OnlineRole | null = null;
  public onlineOpponentName = '對手';
  public onlineSelfRttMs = 0;
  public onlineOpponentRttMs = 0;
  public careerData: CareerSaveData;
  public lastMatchRewards: { xp: number; coins: number; leveledUpTo?: number } | null = null;
  public tournamentMatchActive = false;

  // Extended Round 14 Training modes state
  public trainingMode: TrainingModeType = 'action_lab';
  public feederPattern: FeederPattern = 'clear';
  public feederSpeed: FeederSpeed = 'normal';
  private feederSeq = 0;
  private feederScore = 0;
  private feederStreak = 0;
  private footworkSeq: FootworkTarget[] = [];
  private footworkIdx = 0;
  private footworkElapsedSec = 0;
  private footworkDone = false;
  private smashPeakKmh = 0;
  private smashCount = 0;
  private trainingNewBest = false;

  private playerRig: HumanRig;
  private aiRig: HumanRig;
  private playerAnim: CharacterAnimator;
  private aiAnim: CharacterAnimator;

  // Round 15 Doubles additional rigs (hidden in singles)
  private partnerRig: HumanRig;
  private aiPartnerRig: HumanRig;
  private partnerAnim: CharacterAnimator;
  private aiPartnerAnim: CharacterAnimator;
  public partnerPos = new THREE.Vector3(-1.15, 0, 4.1);
  public partnerVel = new THREE.Vector3(0, 0, 0);
  public aiPartnerPos = new THREE.Vector3(1.15, 0, -4.1);
  public aiPartnerVel = new THREE.Vector3(0, 0, 0);
  private partnerAI = new BadmintonAI();
  private aiPartnerAI = new BadmintonAI();
  public yieldToPartner = false;
  public doublesShotOwner: 'player' | 'partner' | null = null;
  public doublesAiOwner: 'ai' | 'aiPartner' | null = null;
  public doublesMidlineAlert = false;
  public doublesPlayerFormation: DoublesFormation = 'defense_side_by_side';
  public doublesAiFormation: DoublesFormation = 'defense_side_by_side';
  private doublesAssignedShotId = -1;
  private doublesAiAssignedShotId = -1;
  private lastDoublesCalloutKey = '';

  // Demo player controller for attract mode
  private demoPlayerAI = new BadmintonAI();

  public playerPos = new THREE.Vector3(0.8, 0, 3.3);
  public playerVel = new THREE.Vector3(0, 0, 0);
  public aiPos = new THREE.Vector3(-0.8, 0, -3.5);
  public aiVel = new THREE.Vector3(0, 0, 0);

  public playerStamina = 100;
  public aiStamina = 100;
  private splitStepBurstTimer = 0;
  private splitStepCooldown = 0;

  public phase: EnginePhase = 'MENU_DEMO';
  private phaseTimer = 0;
  public showLandingAid = true;
  public assistFootwork = true;
  public timeScale = 1.0;
  private hitStopTimer = 0;

  private callbacks: EngineCallbacks;
  private lastFrameTime = performance.now();
  private rafId = 0;
  private uiTickAccum = 0;
  private lastServeWasIn = true;
  private pendingPointData: {
    winner: 'player' | 'ai';
    reason: 'winner' | 'out' | 'net' | 'serve_fault';
    verdict?: HawkEyeVerdict;
  } | null = null;
  private hawkEyeVerdictShown = false;
  private lastChallengeableVerdict: { verdict: HawkEyeVerdict; winner: 'player' | 'ai' } | null = null;
  private challengeOfferTimer = 0;
  private activeChallengeReplay: {
    challenger: 'player' | 'ai';
    verdict: HawkEyeVerdict;
    winner: 'player' | 'ai';
  } | null = null;

  private launcherTimer = 0;
  private shotCounter = 0;
  private trackedIncomingShotId = -1;
  private incomingFlightElapsed = 0;
  private incomingOptimalFlightTime: number | null = null;
  private incomingOptimalPoint: THREE.Vector3 | null = null;
  private touchSwingCooldown = 0;
  private minimapPreviewCacheKey = '';
  private minimapPreviewCache: ShotLandingPreview[] = [];
  private lastAutoSplitShotId = -1;
  private lastPlayerHitPos = new THREE.Vector3(0, 0, 3.3);
  private tmpHeadPos = new THREE.Vector3();
  private lastPlayerShotType: ShotType = 'SERVE_LOW';
  private rallyHadDivingSave = false;
  /** 0..1 excitement of the last finished point (crowd audio + stands animation). */
  public lastPointExcitement = 0;
  private rallyHadNetClip = false;
  private lastPointWinner: 'player' | 'ai' | null = null;
  private winStreakCount = 0;

  // Interactive 4-step Onboarding Tutorial state
  public tutorialStep: 0 | 1 | 2 | 3 | 4 = 0;
  private tutorialStage: 'PREP' | 'WAIT_ACTION' | 'AFTER_SHOT' = 'PREP';
  public tutorialFrozen = false;
  private tutorialTimer = 0;
  private tutorialAimOriginX = 0;
  private tutorialAimOriginZ = 0;
  private tutorialRetryNotice: string | undefined;
  private tutorialSwitchedShot = false;

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks = {}) {
    this.callbacks = callbacks;
    this.arena = new ArenaScene(canvas);
    this.careerData = this.saveManager.load();
    this.achievements = sanitizeAchievementMap(this.careerData.achievements);
    this.arena.setArenaTheme(this.careerData.settings.arenaTheme ?? 'shuttle_lab_arena');
    this.arena.setLightingMode(this.careerData.settings.lightingMode ?? 'evening');
    const initialTier = this.qualityGovernor.setSetting(
      this.careerData.settings.graphicsQuality ?? 'auto'
    );
    this.arena.applyQualityTier(initialTier);
    this.cameraRig = new CameraRig(window.innerWidth / Math.max(1, window.innerHeight));
    this.cameraRig.preset = this.careerData.settings.cameraPreset;
    this.input = new InputController(canvas);
    this.input.scheme = this.careerData.settings.controlScheme;
    this.input.touchPreview = this.careerData.settings.touchPreview;
    this.input.minimapActive = !(this.careerData.settings.joystickMove ?? false);
    this.assistFootwork = this.careerData.settings.assistFootwork;
    this.showLandingAid = this.careerData.settings.showLandingAid;
    this.sound.setMasterVolume(this.careerData.settings.masterVolume ?? 0.85);
    this.sound.setSfxVolume(this.careerData.settings.sfxVolume ?? 0.90);
    this.sound.setCrowdVolume(this.careerData.settings.crowdVolume ?? 0.70);
    this.sound.setUmpireVolume(this.careerData.settings.umpireVolume ?? 0.85);
    this.sound.setShoutVolume(this.careerData.settings.shoutVolume ?? 0.75);
    this.sound.setBgmVolume(this.careerData.settings.bgmVolume ?? 0.35);
    this.sound.setSynthBgmEnabled(this.careerData.settings.synthBgmEnabled ?? false);
    this.sound.setMenuMusicEnabled(this.careerData.settings.menuMusicEnabled ?? true);
    this.sound.setMenuMusicActive(this.phase === 'MENU_DEMO');
    this.commentary.onSubtitle = (text) => this.callbacks.onCommentary?.(text);
    this.commentary.playRecordedSlot = (slot, vol, idx) => this.sound.playCommentarySample(slot, vol, idx);
    this.commentary.stopRecordedSlot = () => this.sound.stopCommentarySample();
    this.commentary.setEnabled(this.careerData.settings.commentaryEnabled ?? true);
    this.commentary.setSubtitlesEnabled(this.careerData.settings.commentarySubtitles ?? false);
    this.commentary.setVolume(this.careerData.settings.commentaryVolume ?? 0.85);
    this.commentary.setMasterVolume(this.careerData.settings.masterVolume ?? 0.85);
    this.commentary.setMuted(this.sound.muted);
    this.online.setServerUrl(resolveOnlineServerUrl(this.careerData.settings.onlineServerUrl));
    this.wireOnlineCallbacks();
    const savedRival = RIVALS.find((r) => r.id === this.careerData.selectedRivalId) ?? RIVALS[0];
    this.ai.rival = savedRival;

    this.shuttle = new ShuttlePhysics({
      onNetHit: (x, y, intensity, isClip) => {
        this.arena.triggerNetRipple(x, y, intensity);
        this.sound.playNetHit(isClip, x);
        if (isClip) {
          this.rallyHadNetClip = true;
        } else if (this.phase === 'RALLY' || this.phase === 'MENU_DEMO') {
          this.handleNetFault();
        }
      },
      onFloorHit: (x, z, speed) => {
        if (this.phase !== 'MENU_DEMO') {
          this.sound.playFloorHit(x, speed);
        }
        this.handleFloorContact(x, z);
      },
    });

    this.playerRig = new HumanRig(PLAYER_THEME);
    this.playerRig.applyAppearance(this.careerData.appearance ?? DEFAULT_APPEARANCE);
    this.aiRig = new HumanRig(AI_THEME);
    this.aiRig.root.rotation.y = Math.PI; // AI faces +Z

    this.partnerRig = new HumanRig(PLAYER_THEME);
    this.partnerRig.applyAppearance({
      jerseyHex: '#10b981',
      racketHex: '#0284c7',
      shoeHex: '#0f172a',
      headbandHex: '#10b981',
    });
    this.partnerRig.root.visible = false;
    this.partnerRig.trailMesh.visible = false;

    this.aiPartnerRig = new HumanRig(AI_THEME);
    this.aiPartnerRig.root.rotation.y = Math.PI;
    this.aiPartnerRig.applyAppearance({
      jerseyHex: '#f59e0b',
      racketHex: '#b91c1c',
      shoeHex: '#0f172a',
      headbandHex: '#f59e0b',
    });
    this.aiPartnerRig.root.visible = false;
    this.aiPartnerRig.trailMesh.visible = false;

    this.arena.scene.add(this.playerRig.root, this.playerRig.trailMesh);
    this.arena.scene.add(this.aiRig.root, this.aiRig.trailMesh);
    this.arena.scene.add(this.partnerRig.root, this.partnerRig.trailMesh);
    this.arena.scene.add(this.aiPartnerRig.root, this.aiPartnerRig.trailMesh);
    this.applyHitEffectsSetting();
    this.setupRealisticBodies();

    this.playerAnim = new CharacterAnimator(this.playerRig, {
      onFootstep: (intensity) => {
        if (this.phase !== 'MENU_DEMO') this.sound.playShoeSqueak(intensity, this.playerPos.x, false);
      },
      onLanding: (intensity) => {
        if (this.phase !== 'MENU_DEMO') this.sound.playLandingThud(intensity, this.playerPos.x, false);
      },
    });
    this.aiAnim = new CharacterAnimator(this.aiRig, {
      onFootstep: (intensity) => {
        if (this.phase !== 'MENU_DEMO') this.sound.playShoeSqueak(intensity, this.aiPos.x, true);
      },
      onLanding: (intensity) => {
        if (this.phase !== 'MENU_DEMO') this.sound.playLandingThud(intensity, this.aiPos.x, true);
      },
    });
    this.partnerAnim = new CharacterAnimator(this.partnerRig);
    this.aiPartnerAnim = new CharacterAnimator(this.aiPartnerRig);

    this.demoPlayerAI.difficulty = 'pro';

    this.wireInputUtilities();
    this.setupDemoRally();
    this.syncFirstPersonVisibility();
    window.addEventListener('resize', this.handleResize);
    this.loop();
  }

  private wireInputUtilities(): void {
    this.input.onAnyInteraction = () => this.sound.unlock();
    this.input.onToggleCamera = () => {
      const next = this.cameraRig.cyclePreset();
      this.careerData.settings.cameraPreset = next;
      this.saveManager.save(this.careerData);
      this.syncFirstPersonVisibility();
      this.callbacks.onCameraPresetChange?.(CAMERA_PRESET_LABELS[next]);
    };
    this.input.onToggleLandingAid = () => {
      this.showLandingAid = !this.showLandingAid;
      this.careerData.settings.showLandingAid = this.showLandingAid;
      this.saveManager.save(this.careerData);
    };
    this.input.onToggleSlowMo = () => {
      if (this.match.mode === 'training') {
        this.setTimeScale(this.timeScale < 0.9 ? 1.0 : 0.35);
      }
    };
    this.input.onTogglePause = () => {
      if (this.onlineActive) return; // Cannot pause live online matches
      if (this.phase === 'RALLY' || this.phase === 'SERVING') {
        this.setPhase('PAUSED');
        this.sound.setMatchBgmActive(false);
        this.commentary.cancel();
      } else if (this.phase === 'PAUSED') {
        this.setPhase(this.shuttle.active ? 'RALLY' : 'SERVING');
        this.sound.setMatchBgmActive(this.match.mode !== 'tutorial');
      }
    };
    this.input.onOrbitDrag = (dx, dy) => this.cameraRig.adjustOrbit(dx, dy, 0);
    this.input.onOrbitZoom = (dz) => this.cameraRig.adjustOrbit(0, 0, dz);
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.arena.resize(w, h);
    this.cameraRig.resize(w / h);
  };

  /** Shot chosen in advance; the athlete plays it at the best reachable moment. */
  public preselected: { intent: 'attack' | 'clear' | 'finesse' | 'drive'; jump: boolean } | null = null;
  private swing: { t: number; point: THREE.Vector3 } | null = null;
  private aiSwing: {
    t: number;
    point: THREE.Vector3;
    choice: { intent: 'attack' | 'clear' | 'finesse' | 'drive'; jumpSmash: boolean; aimX: number; aimZ: number };
  } | null = null;
  private sincePlayerHit = 1;
  private playerDiveRecoveryTimer = 0;
  private aiDiveRecoveryTimer = 0;
  private playerDiveCooldown = 0;
  private aiDiveCooldown = 0;
  private aiDiveEvaluatedShotId = -1;

  public setCameraPreset(preset: CameraPreset): void {
    this.cameraRig.preset = preset;
    this.careerData.settings.cameraPreset = preset;
    this.saveManager.save(this.careerData);
    this.syncFirstPersonVisibility();
    this.callbacks.onCameraPresetChange?.(CAMERA_PRESET_LABELS[preset]);
  }

  /** Event-driven first-person body visibility: updated ONLY on camera/phase changes, never per frame. */
  private syncFirstPersonVisibility(): void {
    const fp =
      this.cameraRig.preset === 'first_person' &&
      this.phase !== 'MENU_DEMO' &&
      this.phase !== 'HAWKEYE';
    this.playerRig.setFirstPersonMode(fp);
  }

  public usesPreselect(): boolean {
    return (
      this.match.mode !== 'tutorial' &&
      !this.isShowcaseDrill() &&
      (this.isTouchAutoFootwork() || (!this.input.shouldShowTouchUI() && this.assistFootwork))
    );
  }

  private isAutoMoving(): boolean {
    if (this.isTouchAutoFootwork()) return true;
    return this.usesPreselect() && this.input.moveX === 0 && this.input.moveZ === 0;
  }

  private updatePreselectedShot(dt: number): void {
    this.sincePlayerHit += dt;
    const ev = this.input.consumeQueuedShot(700);
    if (ev && this.sincePlayerHit > 0.25) this.preselected = { intent: ev.intent, jump: ev.jumpSmashRequested };
    const charge = this.input.getChargeState();
    if (charge && this.sincePlayerHit > 0.25) this.preselected = { intent: 'attack', jump: charge.heldMs >= 130 };

    if (this.shuttle.active && this.shuttle.lastHitter === 'ai' && this.shuttle.vel.z <= 0.1) {
      // A shuttle falls almost vertically at the end of its flight: still a dive candidate.
      this.swing = null;
      this.tryPlayerDive();
      return;
    }
    if (!this.shuttle.active || this.shuttle.vel.z <= 0.1 || this.shuttle.lastHitter !== 'ai') {
      this.swing = null;
      return;
    }
    const caps = computeDerivedCaps(this.careerData.stats, this.careerData.fatigue);
    const pre = this.preselected;

    const resolve = (pos: THREE.Vector3) =>
      ShotSystem.resolveShot({
        actor: 'player',
        actorPos: this.playerPos,
        shuttlePos: pos,
        shuttleVel: this.shuttle.vel,
        intent: pre!.intent,
        jumpSmashRequested: pre!.jump,
        aimTargetX: this.input.aimTargetX,
        aimTargetZ: this.input.aimTargetZ,
        stamina: this.playerStamina,
        stats: this.careerData.stats,
        fatigue: this.careerData.fatigue,
        physics: this.shuttle,
      });

    if (this.swing && this.shuttle.vel.y < 0 && this.tryPlayerDive()) return;
    if (this.swing) {
      this.swing.t -= dt;
      if (this.swing.t > dt * 0.5 || !pre) return;
      this.swing = null;
      const d = Math.hypot(this.shuttle.pos.x - this.playerPos.x, this.shuttle.pos.z - this.playerPos.z);
      if (d <= caps.reachRadius && this.shuttle.pos.y >= 0.18 && this.shuttle.pos.z > 0.25) {
        this.applyShot('player', resolve(this.shuttle.pos));
        this.preselected = null;
        this.sincePlayerHit = 0;
      }
      return;
    }
    if (this.tryPlayerDive()) return;
    const speed = caps.maxSpeed * computeStaminaSpeedFactor(this.playerStamina);
    const pred = this.shuttle.predictTrajectory();
    const plan = InterceptPlanner.planIntercept('player', this.playerPos, speed, pred);
    if (!pre) return;

    const lead = plan.zone === 'overhead' ? (pre.intent === 'attack' ? 0.32 : 0.26) : 0.20;
    if (plan.timeToImpact > lead) return;
    this.swing = { t: plan.timeToImpact, point: plan.point.clone() };
    const previewShot = resolve(plan.point);
    this.playerAnim.swingToContact(previewShot.animName, plan.timeToImpact, plan.point);
    if (this.phase !== 'MENU_DEMO') {
      this.sound.playSwingWhoosh(previewShot.shotType, {
        actor: 'player',
        worldX: plan.point.x,
        worldZ: plan.point.z,
        listenerX: this.playerPos.x,
        listenerZ: this.playerPos.z,
      });
    }
  }

  public isTouchAutoFootwork(): boolean {
    return (
      this.input.shouldShowTouchUI() &&
      !(this.careerData.settings.joystickMove ?? false) &&
      !this.isShowcaseDrill()
    );
  }

  public getMinimapShotPreviews(): ShotLandingPreview[] {
    const useIncoming =
      this.shuttle.active && this.shuttle.vel.z > 0.1 && this.incomingOptimalPoint !== null;
    const contactPos = useIncoming
      ? this.incomingOptimalPoint!
      : new THREE.Vector3(this.playerPos.x, 2.05, Math.max(2.0, this.playerPos.z));

    const key = [
      Math.round(this.input.aimTargetX * 50),
      Math.round(this.input.aimTargetZ * 50),
      Math.round(contactPos.x * 10),
      Math.round(contactPos.y * 10),
      Math.round(contactPos.z * 10),
      Math.round(this.playerStamina / 5),
      Math.round(this.playerPos.x * 10),
      Math.round(this.playerPos.z * 10),
    ].join('|');

    if (key === this.minimapPreviewCacheKey && this.minimapPreviewCache.length === 4) {
      return this.minimapPreviewCache;
    }

    this.minimapPreviewCacheKey = key;
    this.minimapPreviewCache = ShotSystem.previewLandingTargets({
      actorPos: this.playerPos,
      shuttlePos: contactPos,
      aimTargetX: this.input.aimTargetX,
      aimTargetZ: this.input.aimTargetZ,
      stamina: this.playerStamina,
      stats: this.careerData.stats,
      fatigue: this.careerData.fatigue,
      physics: this.shuttle,
    });
    return this.minimapPreviewCache;
  }

  public setTouchJoystickMode(enabled: boolean): void {
    this.careerData.settings.joystickMove = enabled;
    this.input.minimapActive = !enabled;
    if (!enabled && !this.input.shouldShowTouchUI()) {
      this.input.releaseTouchAimLock();
    }
    this.saveManager.save(this.careerData);
  }

  public setTimeScale(scale: number): void {
    this.timeScale = THREE.MathUtils.clamp(scale, 0.2, 1.0);
  }

  public setOrbitInspection(enabled: boolean): void {
    this.cameraRig.orbitMode = enabled;
    this.input.orbitModeActive = enabled;
  }

  public setPlayerAppearance(appearance: PlayerAppearance): void {
    this.careerData.appearance = { ...appearance };
    this.playerRig.applyAppearance(this.careerData.appearance);
    this.saveManager.save(this.careerData);
  }

  public buyCosmetic(itemId: string): { ok: boolean; error?: string } {
    const owned = this.careerData.ownedCosmetics ?? [...DEFAULT_OWNED_COSMETICS];
    const res = purchaseCosmetic(this.careerData.coins ?? 0, owned, itemId);
    if (!res.ok) return { ok: false, error: res.error };
    this.careerData.coins = res.coins;
    this.careerData.ownedCosmetics = res.owned;
    this.emitAchievementEvent({ type: 'cosmetics_owned', count: res.owned.length });
    this.equipCosmetic(itemId);
    return { ok: true };
  }

  public equipCosmetic(itemId: string): boolean {
    const owned = this.careerData.ownedCosmetics ?? [...DEFAULT_OWNED_COSMETICS];
    const curr = this.careerData.appearance ?? { ...DEFAULT_APPEARANCE };
    const res = equipCosmetic(curr, owned, itemId);
    if (!res.ok) return false;
    this.setPlayerAppearance(res.appearance);
    return true;
  }

  public setDominantHand(hand: DominantHand): void {
    if (!this.careerData.career) {
      this.careerData.career = createDefaultCareerProgress();
    }
    this.careerData.career.dominantHand = hand;
    this.careerData.career.created = true;
    this.saveManager.save(this.careerData);
  }

  public startTournament(
    tierId: CareerTierId,
    sizeOverride?: 8 | 16,
    discipline: MatchDiscipline = 'singles'
  ): TournamentState {
    const stats = this.careerData.stats;
    const avgRating = Math.round((stats.power + stats.control + stats.footwork + stats.stamina) / 4);
    const t = createTournament({
      tierId,
      size: sizeOverride,
      playerName: this.careerData.playerName,
      playerRating: avgRating,
      discipline,
    });
    this.careerData.activeTournament = t;
    this.saveManager.save(this.careerData);
    return t;
  }

  public playNextTournamentMatch(): boolean {
    const t = this.careerData.activeTournament;
    if (!t || t.status !== 'IN_PROGRESS') return false;
    const nextMatch = getNextPlayerMatch(t);
    if (!nextMatch || !nextMatch.entrantA || !nextMatch.entrantB) return false;
    const opp = nextMatch.entrantA.isPlayer ? nextMatch.entrantB : nextMatch.entrantA;
    const rival = RIVALS.find((r) => r.id === opp.rivalId) ?? RIVALS[0];
    this.ai.rival = { ...rival, name: opp.name, region: opp.region };
    this.setArenaTheme(t.arenaTheme as ArenaThemeId);
    this.tournamentMatchActive = true;
    this.startGame('pro21', nextMatch.difficulty, 'mixed', {
      pointsPerSet: t.pointsPerSet,
      bestOf: t.bestOf,
      discipline: t.discipline ?? 'singles',
    });
    return true;
  }

  public importCareerSaveJson(jsonText: string): { ok: boolean; error?: string } {
    const res = importSaveJson(jsonText);
    if (!res.ok) return { ok: false, error: res.error };
    this.careerData = res.data;
    this.achievements = sanitizeAchievementMap(this.careerData.achievements);
    this.saveManager.save(this.careerData);
    this.playerRig.applyAppearance(this.careerData.appearance ?? DEFAULT_APPEARANCE);
    this.arena.setArenaTheme(this.careerData.settings.arenaTheme ?? 'shuttle_lab_arena');
    this.arena.setLightingMode(this.careerData.settings.lightingMode ?? 'evening');
    this.applyHitEffectsSetting();
    this.sound.setMasterVolume(this.careerData.settings.masterVolume ?? 0.85);
    this.sound.setSfxVolume(this.careerData.settings.sfxVolume ?? 0.90);
    this.sound.setCrowdVolume(this.careerData.settings.crowdVolume ?? 0.70);
    this.commentary.setEnabled(this.careerData.settings.commentaryEnabled ?? true);
    this.commentary.setSubtitlesEnabled(this.careerData.settings.commentarySubtitles ?? false);
    this.commentary.setVolume(this.careerData.settings.commentaryVolume ?? 0.85);
    return { ok: true };
  }

  public setArenaTheme(id: ArenaThemeId): void {
    this.arena.setArenaTheme(id);
    this.careerData.settings.arenaTheme = id;
    this.saveManager.save(this.careerData);
  }

  public setGraphicsQuality(setting: GraphicsQualitySetting): EffectiveQualityTier {
    const tier = this.qualityGovernor.setSetting(setting);
    this.arena.applyQualityTier(tier);
    this.careerData.settings.graphicsQuality = setting;
    this.saveManager.save(this.careerData);
    return tier;
  }

  public getEffectiveQualityTier(): EffectiveQualityTier {
    return this.qualityGovernor.effectiveTier;
  }

  public setButtonSize(size: 'standard' | 'large'): void {
    this.careerData.settings.buttonSize = size;
    this.saveManager.save(this.careerData);
  }

  public setLeftHandMirror(enabled: boolean): void {
    this.careerData.settings.leftHandMirror = enabled;
    this.saveManager.save(this.careerData);
  }

  public triggerHaptic(pattern: number | number[]): void {
    if (!(this.careerData.settings.hapticsEnabled ?? true)) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore blocked/unsupported vibrate calls
    }
  }

  public startGame(
    mode: GameMode,
    difficulty: AIDifficulty,
    drill: TrainingDrill = 'mixed',
    format?: MatchFormatOptions
  ): void {
    this.sound.unlock();
    this.sound.resetMatchAudio();
    this.commentary.cancel();
    this.rallyHadDivingSave = false;
    this.rallyHadNetClip = false;
    this.lastPointWinner = null;
    this.winStreakCount = 0;
    this.tutorialStep = 0;
    this.tutorialFrozen = false;
    this.callbacks.onTutorialUpdate?.(null);
    this.ai.difficulty = difficulty;
    const isAdaptiveQuick =
      (mode === 'pro21' || mode === 'quick7') &&
      !this.tournamentMatchActive &&
      Boolean(this.careerData.adaptiveDifficulty?.enabled);
    if (isAdaptiveQuick) {
      const ad = this.careerData.adaptiveDifficulty!;
      this.ai.setAdaptiveOffsets(ad.reactionOffsetSec, ad.errorOffset);
    } else {
      this.ai.setAdaptiveOffsets(0, 0);
    }
    this.ai.resetMatchMemory();
    this.applyOpponentLooks();
    this.match.startNewMatch(mode, drill, format);
    const isDoubles = this.match.discipline === 'doubles';
    this.cameraRig.doublesMode = isDoubles;
    this.partnerRig.root.visible = isDoubles;
    this.aiPartnerRig.root.visible = isDoubles;
    if (mode !== 'tutorial' && mode !== 'training' && mode !== 'online') {
      this.careerData.settings.matchDiscipline = isDoubles ? 'doubles' : 'singles';
      this.saveManager.save(this.careerData);
    }
    this.emitDoublesCallout(true);
    this.timeScale = 1.0;
    this.preselected = null;
    this.swing = null;
    this.setOrbitInspection(false);
    this.arena.showHawkEyeMarker(false);
    this.arena.setEndsSwapped(false);
    this.cameraRig.stopHawkEyeFocus();
    this.clearChallengeOffer();
    this.activeChallengeReplay = null;
    this.pendingPointData = null;
    this.pendingPostReplay = null;
    this.replay.resetMatch();
    this.matchSmashWinners = 0;
    this.setUnforcedErrors = 0;
    this.maxDeficitThisMatch = 0;
    this.lastReplayPlayerAction = null;
    this.lastReplayAiAction = null;
    this.callbacks.onHighlightReplay?.(null);
    this.callbacks.onSetBreak?.(null);

    if (mode === 'training') {
      this.sound.setMatchBgmActive(true);
      this.beginTrainingRound();
    } else if (mode === 'tutorial') {
      this.sound.setMatchBgmActive(false);
      this.beginTutorialStep(1);
    } else {
      this.sound.setMatchBgmActive(true);
      this.startMatchIntro();
    }
    this.callbacks.onScoreChange?.();
  }

  private startMatchIntro(): void {
    const isDoubles = this.match.discipline === 'doubles';
    this.playerPos.set(0.95, 0, 2.85);
    this.aiPos.set(-0.95, 0, -2.95);
    this.playerVel.set(0, 0, 0);
    this.aiVel.set(0, 0, 0);
    if (isDoubles) {
      this.partnerPos.set(-1.15, 0, 3.85);
      this.aiPartnerPos.set(1.15, 0, -3.85);
      this.partnerVel.set(0, 0, 0);
      this.aiPartnerVel.set(0, 0, 0);
      this.partnerAnim.playAction('ENTRANCE_WAVE');
      this.aiPartnerAnim.playAction('ENTRANCE_WAVE');
    }
    this.ai.resetToBase();
    this.arena.resetShuttleTrail();
    this.shuttle.holdAt(new THREE.Vector3(0.95 + 0.36, 1.18, 2.85 - 0.48), -1);
    this.phaseTimer = 3.0;
    this.playerAnim.playAction('ENTRANCE_WAVE');
    this.aiAnim.playAction('ENTRANCE_WAVE');
    this.arena.holdLightsDown();
    this.setPhase('MATCH_INTRO');

    const cd = this.careerData;
    const rival = this.ai.rival;
    const rWins = cd.rivalWins[rival.id] ?? 0;
    const themeSpec = ARENA_THEMES[this.arena.currentTheme] ?? ARENA_THEMES.shuttle_lab_arena;
    this.callbacks.onMatchIntro?.({
      tournamentName: themeSpec.tournamentName,
      arenaName: themeSpec.venueLabel,
      formatLabel: `${this.match.targetPoints} 分制${isDoubles ? '雙打' : '單打'}・${this.match.bestOf === 3 ? '三戰兩勝' : '一局決勝'}`,
      player: {
        name: cd.playerName,
        region: PLAYER_REGION,
        styleLabel: '挑戰者',
        recordLabel: `${cd.wins}勝 ${cd.losses}敗`,
        recentForm: (cd.recentResults ?? []).slice(-5),
        radar: getRadarStats(cd.stats, 0.45),
      },
      opponent: {
        name: rival.name,
        region: rival.region,
        styleLabel: rival.styleLabel,
        recordLabel: `交手 ${rWins} 勝`,
        recentForm: rival.recentForm,
        radar: getRadarStats(rival.stats, rival.netBias),
      },
    });
  }

  /** Each rival gets a stable, name-derived look (body type, hair, skin) in the AI kit colours. */
  private applyOpponentLooks(): void {
    const rivalName = this.ai.rival?.name ?? 'rival';
    this.aiRig.applyAppearance(
      appearanceForName(rivalName, { jerseyHex: '#dc2626', racketHex: '#111827', shoeHex: '#ef4444', headbandHex: '#facc15' })
    );
    this.aiPartnerRig.applyAppearance(
      appearanceForName(`${rivalName}#partner`, { jerseyHex: '#f59e0b', racketHex: '#b91c1c', shoeHex: '#0f172a', headbandHex: '#f59e0b' })
    );
    this.partnerRig.applyAppearance(
      appearanceForName(`${this.careerData.playerName}#partner`, { jerseyHex: '#10b981', racketHex: '#0284c7', shoeHex: '#0f172a', headbandHex: '#10b981' })
    );
  }

  public skipMatchIntro(): void {
    if (this.phase === 'MATCH_INTRO') {
      this.finishMatchIntro();
    }
  }

  private finishMatchIntro(): void {
    this.callbacks.onMatchIntro?.(null);
    this.arena.playLightsUp();
    this.beginServe();
  }

  public setHitEffectsEnabled(on: boolean): void {
    this.careerData.settings.hitEffects = on;
    this.applyHitEffectsSetting();
    this.saveManager.save(this.careerData);
  }

  /** Load the realistic athlete model and swap it onto every rig (falls back to the procedural figure on failure). */
  private setupRealisticBodies(): void {
    const rigs = () => [this.playerRig, this.aiRig, this.partnerRig, this.aiPartnerRig];
    this.arena.preRenderHooks.push(() => {
      for (const r of rigs()) if (r.root.visible) r.syncRealisticBody();
    });
    if (typeof document === 'undefined') return;
    // Small first-load indicator (≈6 MB of models / motion on the first visit, cached afterwards)
    const toast = document.createElement('div');
    toast.className = 'asset-loading-toast';
    toast.innerHTML = '<span class="lbl">載入寫實球員…</span><span class="bar"><i></i></span>';
    const label = toast.querySelector('.lbl') as HTMLElement;
    const bar = toast.querySelector('.bar > i') as HTMLElement;
    const progress = (pct: number, text: string) => {
      bar.style.width = `${pct}%`;
      label.textContent = text;
    };
    const finish = (text: string) => {
      progress(100, text);
      toast.classList.add('done');
      window.setTimeout(() => toast.remove(), 900);
    };
    // Only show it if loading is not instant (cached visits stay clean)
    const showTimer = window.setTimeout(() => document.body.appendChild(toast), 600);
    progress(10, '載入寫實球員…');
    loadRealisticAthleteAssets()
      .then((bundle) => {
        for (const r of rigs()) r.attachRealisticBody(bundle);
        this.realisticBodiesReady = true;
        progress(65, '載入真人動作…');
        return loadMocapClips().then((clips) => {
          for (const r of rigs()) r.getRealisticBody()?.attachMocap(clips);
          this.mocapReady = true;
        });
      })
      .then(() => {
        window.clearTimeout(showTimer);
        finish('寫實球員已就緒');
      })
      .catch((err) => {
        window.clearTimeout(showTimer);
        finish('已改用簡化人物');
        console.warn('[ShuttleLab] realistic athlete failed to load, keeping procedural figures', err);
      });
  }

  public realisticBodiesReady = false;
  public mocapReady = false;

  private applyHitEffectsSetting(): void {
    const on = this.careerData.settings.hitEffects ?? true;
    this.arena.setHitEffectsEnabled(on);
    for (const rig of [this.playerRig, this.aiRig, this.partnerRig, this.aiPartnerRig]) {
      if (!rig) continue;
      rig.trailEnabled = on;
      if (!on) rig.trailMesh.visible = false;
    }
  }

  public setLightingMode(mode: ArenaLightingMode): void {
    this.arena.setLightingMode(mode);
    this.careerData.settings.lightingMode = this.arena.getLightingMode();
    this.saveManager.save(this.careerData);
  }

  private getLocalPerspectiveSide(): OnlineSide {
    return this.onlineRole === 'guest' ? 'guest' : 'host';
  }

  private wireOnlineCallbacks(): void {
    this.online.callbacks.onLatencyUpdate = (selfRttMs, opponentRttMs) => {
      this.onlineSelfRttMs = selfRttMs;
      this.onlineOpponentRttMs = opponentRttMs;
      if (this.onlineActive) {
        this.callbacks.onOnlineLatency?.(selfRttMs, opponentRttMs);
      }
    };

    this.online.callbacks.onRemoteShot = (from, serverTimeMs, shot) => {
      if (!this.onlineActive) return;
      const localSide = this.getLocalPerspectiveSide();
      if (from === localSide) return;
      this.handleRemoteShot(serverTimeMs, shot);
    };

    this.online.callbacks.onRemotePosition = (from, serverTimeMs, pos) => {
      if (!this.onlineActive) return;
      const localSide = this.getLocalPerspectiveSide();
      if (from === localSide) return;
      const [lx, lz] = fromCanonicalXZ(pos.x, pos.z, localSide);
      const [lvx, lvz] = fromCanonicalXZ(pos.vx, pos.vz, localSide);
      this.remoteInterp.push({ serverTimeMs, x: lx, z: lz, vx: lvx, vz: lvz, action: pos.action });
    };

    this.online.callbacks.onScoreUpdate = (_serverTimeMs, score) => {
      if (!this.onlineActive) return;
      if (this.onlineRole === 'host') return; // Host is authoritative
      this.applyRemoteScore(score);
    };

    this.online.callbacks.onMatchEnd = (_winner, score) => {
      if (!this.onlineActive) return;
      this.applyRemoteScore(score);
      this.callbacks.onOnlineBanner?.(null);
      this.setPhase('MATCH_OVER');
    };

    this.online.callbacks.onOpponentDisconnected = (_role, graceMs) => {
      if (!this.onlineActive) return;
      const sec = Math.max(1, Math.round(graceMs / 1000));
      this.callbacks.onOnlineBanner?.(`對手斷線中，等待重連（${sec} 秒內恢復）...`);
    };

    this.online.callbacks.onOpponentReconnected = () => {
      if (!this.onlineActive) return;
      this.callbacks.onOnlineBanner?.(null);
    };

    this.online.callbacks.onReconnectStatus = (reconnecting, remainingMs) => {
      if (!this.onlineActive) return;
      if (reconnecting) {
        const sec = Math.max(1, Math.ceil(remainingMs / 1000));
        this.callbacks.onOnlineBanner?.(`連線中斷，自動重連中（剩餘 ${sec} 秒）...`);
      } else {
        this.callbacks.onOnlineBanner?.(null);
      }
    };

    this.online.callbacks.onStateSnapshot = (_room, score) => {
      if (!this.onlineActive) return;
      this.callbacks.onOnlineBanner?.(null);
      if (score) {
        this.applyRemoteScore(score, true);
      }
    };

    this.online.callbacks.onMatchForfeit = (winnerRole, reason, score) => {
      if (!this.onlineActive) return;
      const localSide = this.getLocalPerspectiveSide();
      const localWinner: 'player' | 'ai' = winnerRole === localSide ? 'player' : 'ai';
      if (score) {
        this.applyRemoteScore({ ...score, matchOver: true, matchWinner: winnerRole });
      } else {
        this.match.matchOver = true;
        this.match.matchWinner = localWinner;
      }
      this.callbacks.onOnlineBanner?.(null);
      this.callbacks.onPointBanner?.({
        winner: localWinner,
        title: localWinner === 'player' ? '對手超時判勝！' : '已逾時判負',
        subtitle: reason === 'opponent_disconnect_timeout' ? '斷線超過 10 秒' : '對手離開房間',
      });
      this.setPhase('MATCH_OVER');
    };
  }

  public startOnlineMatch(config: OnlineMatchConfig, role: OnlineRole, opponentName: string): void {
    this.sound.unlock();
    this.sound.resetMatchAudio();
    this.commentary.cancel();
    this.onlineActive = true;
    this.onlineRole = role;
    this.onlineOpponentName = opponentName || '對手';
    this.remoteInterp.clear();
    this.rallyHadDivingSave = false;
    this.rallyHadNetClip = false;
    this.lastPointWinner = null;
    this.winStreakCount = 0;
    this.tutorialStep = 0;
    this.tutorialFrozen = false;
    this.callbacks.onTutorialUpdate?.(null);
    this.callbacks.onOnlineBanner?.(null);
    this.match.startNewMatch('online', 'mixed', config);
    // In online mode, Host serves first (`host` is `player` for Host, `ai` for Guest)
    this.match.server = role === 'guest' ? 'ai' : 'player';
    this.timeScale = 1.0;
    this.preselected = null;
    this.swing = null;
    this.setOrbitInspection(false);
    this.arena.showHawkEyeMarker(false);
    this.arena.setEndsSwapped(false);
    this.cameraRig.stopHawkEyeFocus();
    this.clearChallengeOffer();
    this.activeChallengeReplay = null;
    this.pendingPointData = null;
    this.callbacks.onSetBreak?.(null);
    this.callbacks.onTrainingHudUpdate?.(null);
    this.arena.setFootworkTarget(false);
    this.sound.setMatchBgmActive(true);
    this.beginServe();
    this.callbacks.onScoreChange?.();
    this.callbacks.onOnlineLatency?.(this.onlineSelfRttMs, this.onlineOpponentRttMs);
  }

  public leaveOnlineMatch(): void {
    this.onlineActive = false;
    this.onlineRole = null;
    this.remoteInterp.clear();
    this.callbacks.onOnlineBanner?.(null);
    this.online.disconnect();
  }

  public setOnlineServerUrl(raw: string): string {
    const normalized = this.online.setServerUrl(raw);
    this.careerData.settings.onlineServerUrl = normalized;
    this.saveManager.save(this.careerData);
    return normalized;
  }

  private handleRemoteShot(serverTimeMs: number, shot: OnlineShotPayload): void {
    const localSide = this.getLocalPerspectiveSide();
    const [ox, oy, oz] = fromCanonicalPos(shot.origin, localSide);
    const [vx, vy, vz] = fromCanonicalVel(shot.velocity, localSide);
    const origin = new THREE.Vector3(ox, oy, oz);
    const vel = new THREE.Vector3(vx, vy, vz);
    const tumble = shot.shotType === 'NET_SPIN' ? 1.0 : shot.shotType === 'NET_SHOT' ? 0.65 : 0;

    this.shuttle.launch(origin, vel, 'ai', shot.shotType, tumble, shot.seed);
    // Deterministic latency catch-up (bypass update()'s 0.05s clamp)
    const elapsedSec = Math.max(0, Math.min(0.25, (this.online.clock.getServerNowMs() - serverTimeMs) / 1000));
    if (elapsedSec > 0) {
      this.shuttle.advanceDeterministic(elapsedSec);
    }

    this.shotCounter++;
    this.match.isFirstShotOfRally = shot.isServe;
    this.match.rallyHits = shot.isServe ? 1 : this.match.rallyHits + 1;
    this.lastServeWasIn = shot.isServe;

    const animName: ActionAnimName = shot.isServe
      ? 'SERVE_LOW'
      : shot.shotType === 'JUMP_SMASH'
        ? 'JUMP_SMASH'
        : shot.shotType === 'SMASH' || shot.shotType === 'STICK_SMASH'
          ? 'SMASH_JUMP'
          : shot.shotType === 'NET_SHOT' || shot.shotType === 'NET_SPIN'
            ? 'NET_LUNGE_FH'
            : 'OVERHEAD_CLEAR';
    this.aiAnim.playAction(animName, undefined, origin, shot.isServe ? 0 : 0.2);

    this.sound.playRacketHit(shot.shotType, 0.9, true, {
      actor: 'ai',
      worldX: ox,
      worldZ: oz,
      listenerX: this.playerPos.x,
      listenerZ: this.playerPos.z,
    });
    if (this.phase !== 'RALLY') {
      this.setPhase('RALLY');
    }
    this.callbacks.onTelemetry?.({
      hitter: 'ai',
      shotType: shot.shotType,
      label: SHOT_LABELS_ZH[shot.shotType],
      speedKmh: Math.round(vel.length() * 3.6),
      timingGrade: 'GOOD',
    });
  }

  private buildCanonicalScorePayload(
    reason?: OnlineScorePayload['reason'],
    lastPointWinner?: OnlineSide
  ): OnlineScorePayload {
    const isHost = this.onlineRole !== 'guest';
    const hostScore = isHost ? this.match.playerScore : this.match.aiScore;
    const guestScore = isHost ? this.match.aiScore : this.match.playerScore;
    const hostSets = isHost ? this.match.playerSets : this.match.aiSets;
    const guestSets = isHost ? this.match.aiSets : this.match.playerSets;
    const server: OnlineSide =
      (this.match.server === 'player') === isHost ? 'host' : 'guest';
    const matchWinner: OnlineSide | null = this.match.matchWinner
      ? (this.match.matchWinner === 'player') === isHost
        ? 'host'
        : 'guest'
      : null;
    return {
      hostScore,
      guestScore,
      hostSets,
      guestSets,
      server,
      setHistory: this.match.setHistory.map((s) => ({
        setNumber: s.setNumber,
        hostScore: isHost ? s.playerScore : s.aiScore,
        guestScore: isHost ? s.aiScore : s.playerScore,
      })),
      reason,
      lastPointWinner,
      matchOver: this.match.matchOver,
      matchWinner,
    };
  }

  private applyRemoteScore(score: OnlineScorePayload, immediateServe = false): void {
    const localSide = this.getLocalPerspectiveSide();
    const isHost = localSide === 'host';
    this.match.applyAuthoritativeScore({
      playerScore: isHost ? score.hostScore : score.guestScore,
      aiScore: isHost ? score.guestScore : score.hostScore,
      playerSets: isHost ? score.hostSets : score.guestSets,
      aiSets: isHost ? score.guestSets : score.hostSets,
      server: score.server === localSide ? 'player' : 'ai',
      setHistory: score.setHistory.map((s) => ({
        setNumber: s.setNumber,
        playerScore: isHost ? s.hostScore : s.guestScore,
        aiScore: isHost ? s.guestScore : s.hostScore,
      })),
      matchOver: score.matchOver,
      matchWinner: score.matchWinner
        ? score.matchWinner === localSide
          ? 'player'
          : 'ai'
        : null,
    });
    this.callbacks.onScoreChange?.();
    if (score.lastPointWinner && !immediateServe) {
      const winnerLocal: 'player' | 'ai' = score.lastPointWinner === localSide ? 'player' : 'ai';
      this.sound.playPointReaction(winnerLocal, false);
      this.arena.setCrowdTension(0);
      this.arena.triggerCrowdReaction(winnerLocal === 'player' ? 'cheer' : 'groan', 0.4);
      this.triggerHaptic(winnerLocal === 'player' ? [18, 40, 28] : 20);
      const reasonText =
        score.reason === 'net'
          ? '掛網失誤'
          : score.reason === 'out' || score.reason === 'serve_fault'
            ? '擊球出界'
            : '漂亮得分！';
      this.callbacks.onPointBanner?.({
        winner: winnerLocal,
        title: winnerLocal === 'player' ? '我方得分' : '對手得分',
        subtitle: reasonText,
      });
    }
    if (score.matchOver) {
      this.sound.setMatchBgmActive(false);
      this.setPhase('MATCH_OVER');
    } else if (immediateServe) {
      this.beginServe();
    } else {
      this.setPhase('POINT_PAUSE');
      this.phaseTimer = 1.2;
    }
  }

  public startTutorial(): void {
    this.startGame('tutorial', 'amateur', 'mixed');
  }

  public skipTutorial(): void {
    this.careerData.tutorialCompleted = true;
    this.saveManager.save(this.careerData);
    this.tutorialStep = 0;
    this.tutorialFrozen = false;
    this.callbacks.onTutorialUpdate?.(null);
    this.startGame('quick7', 'amateur');
  }

  public refreshTutorialPrompt(): void {
    if (this.match.mode === 'tutorial' && this.tutorialStep > 0) {
      this.emitTutorialState();
    }
  }

  private emitTutorialState(): void {
    if (this.tutorialStep === 0) {
      this.callbacks.onTutorialUpdate?.(null);
      return;
    }
    const isTouch = this.input.shouldShowTouchUI();
    const isKB = !isTouch && this.input.scheme === 'keyboard_compact';
    let message = '';
    let hint = '';
    let highlightTarget: TutorialUIState['highlightTarget'];

    if (this.tutorialStep === 1) {
      highlightTarget = isTouch ? 'minimap' : undefined;
      message = isTouch
        ? '先把落點拉到對手後場角落'
        : isKB
          ? '用方向鍵把落點移到對手後場角落'
          : '把滑鼠準星移到對手後場角落';
      hint = isTouch
        ? '👆 拖曳左下小地圖上方角落'
        : isKB
          ? '⌨ 按 ↑ ＋ ← 或 → 瞄準角落'
          : '🖱 移動滑鼠指向對方後場角落';
    } else if (this.tutorialStep === 2) {
      highlightTarget = 'clear';
      message = isTouch
        ? '球還在飛！先點「高遠」，角色會自動跑位出手'
        : isKB
          ? '球還在飛！先按 K 預選高遠，角色會自動出手'
          : '球還在飛！先按右鍵預選高遠，角色會自動出手';
      hint = isTouch
        ? '👆 球過網前先點「高遠」，之後交給自動揮拍'
        : isKB
          ? '⌨ 先按 K 鍵預選高遠'
          : '🖱 先點擊滑鼠右鍵預選高遠';
    } else if (this.tutorialStep === 3) {
      highlightTarget = 'any_shot';
      message = isTouch
        ? '出手前隨時可改！現在改選「劈吊」或「平抽」'
        : isKB
          ? '出手前隨時可改！按 L（劈吊）或 I（平抽）切換'
          : '出手前隨時可改！按 E（劈吊）或 Q（平抽）切換';
      hint = isTouch
        ? '👆 已預選高遠，改點「劈吊」或「平抽」切換球種'
        : isKB
          ? '⌨ 按 L 或 I 鍵切換已預選球種'
          : '🖱 按 E 或 Q 鍵切換已預選球種';
    } else {
      highlightTarget = 'smash';
      message = isTouch
        ? '短高球機會！長按「殺球」預選跳殺，自動起跳重扣'
        : isKB
          ? '短高球機會！長按 J 預選跳殺，角色自動起跳重扣'
          : '短高球機會！長按左鍵預選跳殺，角色自動起跳重扣';
      hint = isTouch
        ? '🔥 長按「殺球」約 0.15 秒（不用抓擊球點）'
        : isKB
          ? '🔥 長按 J 鍵約 0.15 秒'
          : '🔥 長按滑鼠左鍵約 0.15 秒';
    }

    this.callbacks.onTutorialUpdate?.({
      step: this.tutorialStep,
      total: 4,
      message,
      hint,
      retryNotice: this.tutorialRetryNotice,
      highlightTarget,
    });
  }

  private beginTutorialStep(step: 1 | 2 | 3 | 4, retryNotice?: string): void {
    this.tutorialStep = step;
    this.tutorialRetryNotice = retryNotice;
    this.tutorialTimer = 0;
    this.preselected = null;
    this.swing = null;
    this.tutorialSwitchedShot = false;
    this.trackedIncomingShotId = -1;
    this.incomingFlightElapsed = 0;
    this.incomingOptimalFlightTime = null;
    this.incomingOptimalPoint = null;
    this.touchSwingCooldown = 0;
    this.input.clearAll();
    this.arena.resetShuttleTrail();
    this.playerAnim.stopShowcaseLoop();
    this.aiPos.set(0, 0, -3.5);
    this.aiVel.set(0, 0, 0);
    this.playerVel.set(0, 0, 0);
    this.playerStamina = 100;
    this.aiStamina = 100;
    this.setPhase('RALLY');

    if (step === 1) {
      this.playerPos.set(0, 0, 3.6);
      this.input.aimTargetX = 0;
      this.input.aimTargetZ = 0.2;
      this.tutorialAimOriginX = this.input.aimTargetX;
      this.tutorialAimOriginZ = this.input.aimTargetZ;
      this.shuttle.holdAt(new THREE.Vector3(-0.22, 1.16, 3.15), -1);
      this.tutorialStage = 'WAIT_ACTION';
      this.tutorialFrozen = true;
    } else if (step === 2 || step === 3) {
      this.playerPos.set(0.0, 0, 4.30);
      const origin = new THREE.Vector3(0.0, 2.05, -4.4);
      const vel = this.shuttle.solveLaunchVelocity({
        shotType: 'CLEAR',
        origin,
        targetX: 0.18,
        targetZ: 4.25,
        hitter: 'ai',
      });
      this.shuttle.launch(origin, vel, 'ai', 'CLEAR');
      this.shotCounter++;
      this.aiAnim.playAction('OVERHEAD_CLEAR', undefined, origin);
      if (step === 3) {
        this.preselected = { intent: 'clear', jump: false };
      }
      this.tutorialStage = 'WAIT_ACTION';
      this.tutorialFrozen = false;
    } else {
      this.playerPos.set(0.0, 0, 3.65);
      const origin = new THREE.Vector3(0.0, 2.0, -4.4);
      const vel = this.shuttle.solveLaunchVelocity({
        shotType: 'LIFT',
        origin,
        targetX: 0.18,
        targetZ: 3.55,
        hitter: 'ai',
      });
      this.shuttle.launch(origin, vel, 'ai', 'LIFT');
      this.shotCounter++;
      this.aiAnim.playAction('OVERHEAD_CLEAR', undefined, origin);
      this.tutorialStage = 'WAIT_ACTION';
      this.tutorialFrozen = false;
    }

    this.emitTutorialState();
  }

  public returnToMenu(): void {
    this.tutorialStep = 0;
    this.tutorialFrozen = false;
    this.sound.resetMatchAudio();
    this.sound.setMatchBgmActive(false);
    this.commentary.cancel();
    this.callbacks.onTutorialUpdate?.(null);
    this.timeScale = 1.0;
    this.preselected = null;
    this.swing = null;
    this.setOrbitInspection(false);
    this.playerAnim.stopShowcaseLoop();
    this.arena.showHawkEyeMarker(false);
    this.arena.setFootworkTarget(false);
    this.arena.setEndsSwapped(false);
    this.partnerRig.root.visible = false;
    this.partnerRig.trailMesh.visible = false;
    this.aiPartnerRig.root.visible = false;
    this.aiPartnerRig.trailMesh.visible = false;
    this.cameraRig.doublesMode = false;
    this.emitDoublesCallout(true);
    this.callbacks.onTrainingHudUpdate?.(null);
    this.cameraRig.stopHawkEyeFocus();
    this.clearChallengeOffer();
    this.activeChallengeReplay = null;
    this.pendingPointData = null;
    this.pendingPostReplay = null;
    this.replay.stopPlayback();
    this.callbacks.onHighlightReplay?.(null);
    this.callbacks.onSetBreak?.(null);
    this.callbacks.onMatchIntro?.(null);
    this.arena.releaseLights();
    this.setupDemoRally();
  }

  private setupDemoRally(): void {
    this.setPhase('MENU_DEMO');
    this.playerPos.set(0.5, 0, 3.2);
    this.aiPos.set(-0.5, 0, -3.5);
    this.playerVel.set(0, 0, 0);
    this.aiVel.set(0, 0, 0);
    const launch = this.shuttle.solveLaunchVelocity({
      shotType: 'CLEAR',
      origin: new THREE.Vector3(0.4, 2.1, 3.4),
      targetX: -1.4,
      targetZ: -5.6,
    });
    this.shuttle.launch(new THREE.Vector3(0.4, 2.1, 3.4), launch, 'player', 'CLEAR');
  }

  private beginServe(): void {
    this.walkBack = null;
    if (this.match.playerScore === 0 && this.match.aiScore === 0 && this.match.mode !== 'training' && this.match.mode !== 'tutorial') {
      this.sound.playUmpireGameStart();
    }
    this.input.clearAll();
    this.setAthletesRelaxed(false);
    this.commentary.cancel();
    this.rallyHadDivingSave = false;
    this.rallyHadNetClip = false;
    this.arena.showHawkEyeMarker(false);
    this.cameraRig.stopHawkEyeFocus();

    this.playerStamina = Math.min(100, this.playerStamina + 35);
    this.aiStamina = Math.min(100, this.aiStamina + 35);
    this.playerVel.set(0, 0, 0);
    this.aiVel.set(0, 0, 0);

    const court = this.match.getServiceCourt();
    const rightSign = court === 'right' ? 1 : -1;
    const isDoubles = this.match.discipline === 'doubles';
    this.partnerRig.root.visible = isDoubles;
    this.partnerRig.trailMesh.visible = isDoubles;
    this.aiPartnerRig.root.visible = isDoubles;
    this.aiPartnerRig.trailMesh.visible = isDoubles;
    this.cameraRig.doublesMode = isDoubles;
    this.yieldToPartner = false;
    this.doublesShotOwner = null;
    this.doublesAiOwner = null;
    this.doublesMidlineAlert = false;
    this.lastDoublesCalloutKey = '';
    this.replay.clearCurrentRally();
    this.emitDoublesCallout();
    this.doublesAssignedShotId = -1;
    this.doublesAiAssignedShotId = -1;
    this.partnerVel.set(0, 0, 0);
    this.aiPartnerVel.set(0, 0, 0);

    if (isDoubles) {
      const pos = getDoublesServePositions(this.match.doublesRotation);
      this.playerPos.set(pos.p1[0], 0, pos.p1[1]);
      this.partnerPos.set(pos.p2[0], 0, pos.p2[1]);
      this.aiPos.set(pos.a1[0], 0, pos.a1[1]);
      this.aiPartnerPos.set(pos.a2[0], 0, pos.a2[1]);
      this.partnerAI.difficulty = this.ai.difficulty;
      this.aiPartnerAI.difficulty = this.ai.difficulty;
      this.partnerAI.resetToBase();
      this.aiPartnerAI.resetToBase();
    } else {
      // Position both players in diagonal service courts
      this.playerPos.set(rightSign * 0.95, 0, 2.85);
      this.aiPos.set(-rightSign * 0.95, 0, -2.95);
    }
    this.ai.resetToBase();

    this.match.rallyHits = 0;
    this.match.isFirstShotOfRally = true;
    this.lastAutoSplitShotId = -1;
    this.preselected = null;
    this.swing = null;
    this.aiSwing = null;
    this.playerDiveRecoveryTimer = 0;
    this.aiDiveRecoveryTimer = 0;
    this.playerDiveCooldown = 0;
    this.aiDiveCooldown = 0;
    this.aiDiveEvaluatedShotId = -1;
    this.sound.setRallyTension(0);
    this.arena.setCrowdTension(0);
    this.setPhase('SERVING');
    const partnerAutoServes = isDoubles && this.match.doublesRotation.serverId === 'p2';
    this.phaseTimer = this.match.server === 'ai' || partnerAutoServes ? 0.9 : 999;

    const getActiveServerPos = () => {
      if (!isDoubles) return this.match.server === 'player' ? this.playerPos : this.aiPos;
      const sid = this.match.doublesRotation.serverId;
      if (sid === 'p1') return this.playerPos;
      if (sid === 'p2') return this.partnerPos;
      if (sid === 'a1') return this.aiPos;
      return this.aiPartnerPos;
    };
    const serverPos = getActiveServerPos();
    const facingSign = this.match.server === 'player' ? -1 : 1;
    const sideOffset = this.match.server === 'player' ? 0.14 : -0.14;
    this.arena.resetShuttleTrail();
    this.shuttle.holdAt(
      new THREE.Vector3(serverPos.x + sideOffset, 1.18, serverPos.z + facingSign * 0.48),
      facingSign
    );
  }

  public startTrainingSession(opts: {
    mode: TrainingModeType;
    feederPattern?: FeederPattern;
    feederSpeed?: FeederSpeed;
    drill?: TrainingDrill;
  }): void {
    this.trainingMode = opts.mode;
    if (opts.feederPattern) this.feederPattern = opts.feederPattern;
    if (opts.feederSpeed) this.feederSpeed = opts.feederSpeed;
    this.feederSeq = 0;
    this.feederScore = 0;
    this.feederStreak = 0;
    this.smashPeakKmh = 0;
    this.smashCount = 0;
    this.trainingNewBest = false;
    this.footworkElapsedSec = 0;
    this.footworkIdx = 0;
    this.footworkDone = false;
    this.footworkSeq = opts.mode === 'footwork' ? generateFootworkSequence(8) : [];

    const drill: TrainingDrill = opts.drill ?? (opts.mode === 'smash_challenge' ? 'clear_smash' : 'mixed');
    this.startGame('training', 'club', drill);
    if (opts.mode === 'footwork' && this.footworkSeq.length > 0) {
      const t = this.footworkSeq[0];
      this.shuttle.active = false;
      this.arena.setFootworkTarget(true, t.x, t.z);
    }
    this.emitTrainingHud();
  }

  public restartCurrentTraining(): void {
    this.startTrainingSession({
      mode: this.trainingMode,
      feederPattern: this.feederPattern,
      feederSpeed: this.feederSpeed,
      drill: this.match.drill,
    });
  }

  private emitTrainingHud(): void {
    if (this.match.mode !== 'training' || this.trainingMode === 'action_lab') {
      this.callbacks.onTrainingHudUpdate?.(null);
      return;
    }
    const recs = this.careerData.trainingRecords ?? createDefaultTrainingRecords();
    if (this.trainingMode === 'feeder') {
      this.callbacks.onTrainingHudUpdate?.({
        mode: 'feeder',
        titleZh: `發球機 · ${FEEDER_PATTERN_LABELS[this.feederPattern]} · ${FEEDER_SPEED_LABELS[this.feederSpeed]}`,
        primaryLabel: '得分',
        primaryValue: String(this.feederScore),
        secondaryLabel: '連擊',
        secondaryValue: `${this.feederStreak} 拍`,
        bestLabel: '最佳紀錄',
        bestValue: `${recs.feederBestScore} 分`,
        isNewBest: this.trainingNewBest,
      });
    } else if (this.trainingMode === 'footwork') {
      const bestStr = recs.footworkBestTimeSec !== null ? `${recs.footworkBestTimeSec.toFixed(1)}s` : '--';
      this.callbacks.onTrainingHudUpdate?.({
        mode: 'footwork',
        titleZh: this.footworkDone ? '8 點步法完成！' : `步法計時 · ${this.footworkSeq[this.footworkIdx]?.labelZh ?? ''}`,
        primaryLabel: '用時',
        primaryValue: `${this.footworkElapsedSec.toFixed(1)}s`,
        secondaryLabel: '進度',
        secondaryValue: `${Math.min(this.footworkIdx, this.footworkSeq.length)} / ${this.footworkSeq.length}`,
        bestLabel: '最佳時間',
        bestValue: bestStr,
        completed: this.footworkDone,
        isNewBest: this.trainingNewBest,
      });
    } else if (this.trainingMode === 'smash_challenge') {
      this.callbacks.onTrainingHudUpdate?.({
        mode: 'smash_challenge',
        titleZh: '殺球速度挑戰',
        primaryLabel: '本次最高',
        primaryValue: `${this.smashPeakKmh} km/h`,
        secondaryLabel: '殺球次數',
        secondaryValue: `${this.smashCount} 球`,
        bestLabel: '歷史紀錄',
        bestValue: `${recs.smashBestKmh} km/h`,
        isNewBest: this.trainingNewBest,
      });
    }
  }

  private beginTrainingRound(): void {
    this.input.clearAll();
    this.arena.showHawkEyeMarker(false);
    this.cameraRig.stopHawkEyeFocus();
    this.playerPos.set(0, 0, 3.3);
    this.aiPos.set(0, 0, -3.5);
    this.playerVel.set(0, 0, 0);
    this.aiVel.set(0, 0, 0);
    this.playerStamina = 100;
    this.aiStamina = 100;
    this.aiSwing = null;
    this.playerDiveRecoveryTimer = 0;
    this.aiDiveRecoveryTimer = 0;
    this.playerDiveCooldown = 0;
    this.aiDiveCooldown = 0;
    this.aiDiveEvaluatedShotId = -1;
    this.playerAnim.stopShowcaseLoop();
    this.setPhase('RALLY');

    if (this.trainingMode === 'footwork') {
      this.shuttle.active = false;
      if (this.footworkSeq.length === 0) this.footworkSeq = generateFootworkSequence(8);
      const t = this.footworkSeq[0];
      this.arena.setFootworkTarget(true, t.x, t.z);
    } else if (this.trainingMode === 'action_lab' && this.isShowcaseDrill()) {
      this.shuttle.holdAt(new THREE.Vector3(0.15, 2.2, 3.0), -1);
      this.startShowcaseLoopForDrill(this.match.drill);
    } else {
      this.arena.setFootworkTarget(false);
      this.fireTrainingFeed();
    }
  }

  public isShowcaseDrill(drill: TrainingDrill = this.match.drill): boolean {
    return drill.startsWith('showcase_');
  }

  public setTrainingDrill(drill: TrainingDrill): void {
    this.match.drill = drill;
    if (this.match.mode === 'training') {
      this.beginTrainingRound();
    }
  }

  private startShowcaseLoopForDrill(drill: TrainingDrill): void {
    const map: Record<string, ActionAnimName> = {
      showcase_jump_smash: 'JUMP_SMASH',
      showcase_clear: 'OVERHEAD_CLEAR',
      showcase_backhand: 'BACKHAND_OVERHEAD',
      showcase_net_lunge: 'NET_LUNGE_FH',
      showcase_around_head: 'AROUND_THE_HEAD',
      showcase_diving_save: 'DIVING_SAVE',
    };
    const animName = map[drill] ?? 'JUMP_SMASH';
    this.playerAnim.playShowcaseLoop(animName);
  }

  private fireTrainingFeed(): void {
    let origin = new THREE.Vector3((Math.random() - 0.5) * 1.4, 2.0, -4.6);
    let shotType: ShotType = 'CLEAR';
    let tx = (Math.random() - 0.5) * 3.8;
    let tz = 5.4;

    if (this.trainingMode === 'feeder') {
      const feed = computeFeederFeed(this.feederPattern, this.feederSpeed, this.feederSeq++);
      shotType = feed.shotType;
      origin.set(feed.origin[0], feed.origin[1], feed.origin[2]);
      tx = feed.targetX;
      tz = feed.targetZ;
    } else if (this.trainingMode === 'smash_challenge') {
      shotType = 'LIFT';
      origin.set((Math.random() - 0.5) * 0.9, 1.5, -2.5);
      tx = (Math.random() - 0.5) * 1.6;
      tz = 3.9 + Math.random() * 0.7;
    } else {
      const drill = this.match.drill;
      if (drill === 'clear_smash') {
        shotType = 'LIFT';
        tx = (Math.random() - 0.5) * 3.4;
        tz = 4.6 + Math.random() * 1.4;
      } else if (drill === 'net_play') {
        origin.set((Math.random() - 0.5) * 1.2, 1.3, -1.6);
        shotType = 'NET_SHOT';
        tx = (Math.random() - 0.5) * 3.0;
        tz = 0.95 + Math.random() * 0.65;
      } else if (drill === 'backhand') {
        shotType = Math.random() < 0.5 ? 'CLEAR' : 'DRIVE';
        tx = -1.75 - Math.random() * 0.65; // Player's deep backhand corner
        tz = 4.4 + Math.random() * 1.6;
      } else {
        // Mixed 4-corner drill
        const corner = Math.floor(Math.random() * 4);
        tx = corner % 2 === 0 ? -1.85 : 1.85;
        tz = corner < 2 ? 1.45 : 5.65;
        shotType = corner < 2 ? 'DROP' : 'CLEAR';
      }
    }

    const vel = this.shuttle.solveLaunchVelocity({ shotType, origin, targetX: tx, targetZ: tz });
    this.shuttle.launch(origin, vel, 'ai', shotType);
    this.shotCounter++;
    this.aiAnim.playAction(shotType === 'NET_SHOT' ? 'NET_LUNGE_FH' : 'OVERHEAD_CLEAR', undefined, origin);
    this.sound.playRacketHit(shotType, 0.9, true, {
      actor: 'ai',
      worldX: origin.x,
      worldZ: origin.z,
      listenerX: this.playerPos.x,
      listenerZ: this.playerPos.z,
    });
    this.match.isFirstShotOfRally = false;
  }

  private executeServe(
    server: 'player' | 'ai',
    serveType: 'SERVE_LOW' | 'SERVE_HIGH',
    isFlick = false
  ): void {
    this.clearChallengeOffer();
    const serverPos =
      this.match.discipline === 'doubles'
        ? this.match.doublesRotation.serverId === 'p1'
          ? this.playerPos
          : this.match.doublesRotation.serverId === 'p2'
            ? this.partnerPos
            : this.match.doublesRotation.serverId === 'a1'
              ? this.aiPos
              : this.aiPartnerPos
        : server === 'player'
          ? this.playerPos
          : this.aiPos;
    const resolved = ShotSystem.resolveServe({
      server,
      serverPos,
      serviceCourt: this.match.getServiceCourt(),
      serveType,
      physics: this.shuttle,
    });
    if (isFlick) {
      resolved.shotType = 'FLICK_CLEAR';
      resolved.velocity = this.shuttle.solveLaunchVelocity({
        shotType: 'FLICK_CLEAR',
        origin: resolved.contactPoint,
        targetX: resolved.targetX,
        targetZ: resolved.targetZ,
        powerFactor: 1.0,
        hitter: server,
      });
      resolved.speedKmh = Math.round(resolved.velocity.length() * 3.6);
    }

    const shotSeed = Math.floor(Math.random() * 1_000_000);
    this.shuttle.launch(resolved.contactPoint, resolved.velocity, server, resolved.shotType, 0, shotSeed);
    this.shotCounter++;
    if (this.onlineActive && server === 'player' && this.online.isPlayer()) {
      const localSide = this.getLocalPerspectiveSide();
      const [tx, tz] = toCanonicalXZ(resolved.targetX, resolved.targetZ, localSide);
      this.online.sendShotEvent({
        seq: this.online.nextShotSeq(),
        clientTimeMs: Date.now(),
        shotType: resolved.shotType,
        origin: toCanonicalPos([resolved.contactPoint.x, resolved.contactPoint.y, resolved.contactPoint.z], localSide),
        velocity: toCanonicalVel([resolved.velocity.x, resolved.velocity.y, resolved.velocity.z], localSide),
        targetX: tx,
        targetZ: tz,
        seed: shotSeed,
        isServe: true,
      });
    }
    const anim = server === 'player' ? this.playerAnim : this.aiAnim;
    anim.playAction(resolved.animName, undefined, resolved.contactPoint);
    this.sound.playRacketHit(resolved.shotType, 0.85, true, {
      actor: server,
      worldX: resolved.contactPoint.x,
      worldZ: resolved.contactPoint.z,
      listenerX: this.playerPos.x,
      listenerZ: this.playerPos.z,
    });
    if (isFlick && this.phase !== 'MENU_DEMO') {
      this.callbacks.onTelemetry?.({
        hitter: server,
        shotType: 'FLICK_CLEAR',
        label: SHOT_LABELS_ZH.FLICK_CLEAR,
        speedKmh: resolved.speedKmh,
        timingGrade: 'PERFECT',
      });
    }

    this.match.rallyHits = 1;
    this.match.isFirstShotOfRally = true;
    this.lastServeWasIn = true;
    this.setPhase('RALLY');

    if (server === 'player') {
      this.lastPlayerHitPos.copy(this.playerPos);
      this.lastPlayerShotType = resolved.shotType;
      this.ai.notifyPlayerHit();
    }
  }

  private applyShot(actor: 'player' | 'ai', resolved: ResolvedShot): void {
    const shotSeed = Math.floor(Math.random() * 1_000_000);
    this.shuttle.launch(
      resolved.contactPoint,
      resolved.velocity,
      actor,
      resolved.shotType,
      resolved.shotType === 'NET_SPIN' ? 1.0 : resolved.shotType === 'NET_SHOT' ? 0.65 : 0,
      shotSeed
    );
    this.shotCounter++;
    if (this.onlineActive && actor === 'player' && this.online.isPlayer()) {
      const localSide = this.getLocalPerspectiveSide();
      const [tx, tz] = toCanonicalXZ(resolved.targetX, resolved.targetZ, localSide);
      this.online.sendShotEvent({
        seq: this.online.nextShotSeq(),
        clientTimeMs: Date.now(),
        shotType: resolved.shotType,
        origin: toCanonicalPos([resolved.contactPoint.x, resolved.contactPoint.y, resolved.contactPoint.z], localSide),
        velocity: toCanonicalVel([resolved.velocity.x, resolved.velocity.y, resolved.velocity.z], localSide),
        targetX: tx,
        targetZ: tz,
        seed: shotSeed,
        isServe: false,
      });
    }

    const anim = actor === 'player' ? this.playerAnim : this.aiAnim;
    this.replay.noteShotSpeed(resolved.speedKmh);
    if (actor === 'player') {
      this.lastReplayPlayerAction = resolved.animName;
      if (resolved.shotType === 'JUMP_SMASH') {
        this.emitAchievementEvent({ type: 'jump_smash' });
      }
      if (
        resolved.shotType === 'SMASH' ||
        resolved.shotType === 'JUMP_SMASH' ||
        resolved.shotType === 'STICK_SMASH'
      ) {
        this.emitAchievementEvent({ type: 'smash_speed', speedKmh: resolved.speedKmh });
      }
    } else {
      this.lastReplayAiAction = resolved.animName;
    }
    // Start from early kinetic coil (0.20, or 0.14 for jump smash) rather than skipping straight to contact!
    // If player already pre-wound into the swing (between 0.20 and 0.48), keep natural momentum smoothly.
    const alreadyWinding = anim.getCurrentAction() === resolved.animName && anim.getActionNormTime() >= 0.18 && anim.getActionNormTime() <= 0.48;
    if (!alreadyWinding && !anim.isSwingingToContact()) {
      const entryNorm = resolved.animName === 'JUMP_SMASH' || resolved.animName === 'SMASH_JUMP' ? 0.14 : 0.22;
      anim.playAction(resolved.animName, undefined, resolved.contactPoint, entryNorm);
    }

    const isSmash =
      resolved.shotType === 'SMASH' ||
      resolved.shotType === 'STICK_SMASH' ||
      resolved.shotType === 'NET_KILL' ||
      resolved.shotType === 'JUMP_SMASH';
    if (this.phase !== 'MENU_DEMO') {
      this.match.recordShotTelemetry(actor, resolved.shotType, resolved.speedKmh);
      const hapticsOn = this.careerData.settings.hapticsEnabled ?? true;
      this.sound.playRacketHit(resolved.shotType, resolved.powerFactor, resolved.timingGrade === 'PERFECT', {
        actor,
        mishit: resolved.timingGrade === 'LATE' || resolved.timingGrade === 'EARLY' || resolved.timingGrade === 'STRETCHED',
        worldX: resolved.contactPoint.x,
        worldZ: resolved.contactPoint.z,
        listenerX: this.playerPos.x,
        listenerZ: this.playerPos.z,
      });
      this.arena.triggerImpactBurst(resolved.contactPoint, isSmash, this.cameraRig.camera);
      this.arena.setShuttleTrailSmash(isSmash);
      if (isSmash && hapticsOn) {
        this.cameraRig.addSmashShake(resolved.shotType === 'JUMP_SMASH' ? 0.095 : 0.055);
      }
      if (resolved.timingGrade === 'PERFECT') {
        this.hitStopTimer = 0.05;
      } else if (isSmash) {
        this.hitStopTimer = 0.025;
      }
      if (actor === 'player') {
        const ms = resolved.shotType === 'JUMP_SMASH' ? 28 : (isSmash || resolved.timingGrade === 'PERFECT') ? 16 : 10;
        this.triggerHaptic(ms);
      }
    }

    this.match.rallyHits++;
    this.match.isFirstShotOfRally = false;
    if (this.phase !== 'MENU_DEMO') {
      this.sound.setRallyTension(this.match.rallyHits);
      this.arena.setCrowdTension(rallyTension(this.match.rallyHits));
    }

    // Record deterministic shot event packet for P2P event-sync readiness
    this.arbiter.createPacket({
      hitter: actor,
      shotType: resolved.shotType,
      origin: [resolved.contactPoint.x, resolved.contactPoint.y, resolved.contactPoint.z],
      velocity: [resolved.velocity.x, resolved.velocity.y, resolved.velocity.z],
      targetX: resolved.targetX,
      targetZ: resolved.targetZ,
      timingGrade: resolved.timingGrade,
      seed: Math.floor(Math.random() * 100000),
    });

    if (actor === 'player') {
      this.lastPlayerHitPos.copy(this.playerPos);
      this.lastPlayerShotType = resolved.shotType;
      const caps = computeDerivedCaps(this.careerData.stats, this.careerData.fatigue);
      const baseCost =
        resolved.shotType === 'JUMP_SMASH'
          ? 12.0
          : resolved.shotType === 'SMASH'
            ? 5.2
            : resolved.shotType === 'STICK_SMASH' || resolved.shotType === 'NET_KILL'
              ? 4.0
              : resolved.shotType === 'SAVE'
                ? 5.4
                : 3.6;
      const drain = baseCost * caps.staminaDrainScale;
      this.playerStamina = Math.max(0, this.playerStamina - drain);
      this.ai.recordPlayerPattern(resolved.shotType, resolved.targetX, resolved.targetZ);
      this.ai.notifyPlayerHit();
      this.match.recordPlayerShot(resolved.shotType, resolved.speedKmh, resolved.timingGrade === 'PERFECT');
      if (this.match.mode === 'training' && this.trainingMode === 'smash_challenge' && isSmash) {
        this.smashCount += 1;
        if (resolved.speedKmh > this.smashPeakKmh) {
          this.smashPeakKmh = resolved.speedKmh;
        }
        const recs = this.careerData.trainingRecords ?? createDefaultTrainingRecords();
        const upd = updateTrainingRecords(recs, { smashKmh: resolved.speedKmh });
        this.careerData.trainingRecords = upd.records;
        if (upd.isNewBest) {
          this.trainingNewBest = true;
          this.saveManager.save(this.careerData);
        }
        this.emitTrainingHud();
      }
    } else {
      const aiCaps = computeDerivedCaps(this.ai.getEffectiveStats(), 0);
      const baseCost =
        resolved.shotType === 'JUMP_SMASH'
          ? 12.0
          : resolved.shotType === 'SMASH'
            ? 5.2
            : resolved.shotType === 'STICK_SMASH' || resolved.shotType === 'NET_KILL'
              ? 4.0
              : resolved.shotType === 'SAVE'
                ? 5.4
                : 3.6;
      this.aiStamina = Math.max(0, this.aiStamina - baseCost * aiCaps.staminaDrainScale * this.ai.getStaminaDrainFactor());
    }

    if (this.phase !== 'MENU_DEMO') {
      this.callbacks.onTelemetry?.({
        hitter: actor,
        shotType: resolved.shotType,
        label: SHOT_LABELS_ZH[resolved.shotType],
        speedKmh: resolved.speedKmh,
        timingGrade: resolved.timingGrade,
        diagnostic: resolved.diagnostic,
      });
    }
  }

  private handleNetFault(): void {
    if (this.phase === 'MENU_DEMO') {
      this.setupDemoRally();
      return;
    }
    if (this.match.mode === 'tutorial' && this.tutorialStep !== 0) {
      const step = this.tutorialStep;
      this.shuttle.active = false;
      this.beginTutorialStep(step, '球掛網了，沒關係我們再試一次！');
      return;
    }
    if (this.phase !== 'RALLY') return;

    const hitter = this.shuttle.lastHitter;
    const winner: 'player' | 'ai' = hitter === 'player' ? 'ai' : 'player';
    this.shuttle.active = false;
    if (this.onlineActive && this.onlineRole !== 'host') {
      return; // Guest waits for host-authoritative score_update
    }
    this.finalizePoint(winner, 'net');
  }

  private handleFloorContact(x: number, z: number): void {
    if (this.phase === 'MENU_DEMO') {
      this.setupDemoRally();
      return;
    }
    if (this.phase !== 'RALLY') return;

    if (this.match.mode === 'tutorial') {
      if (this.tutorialStage !== 'AFTER_SHOT' && this.tutorialStep >= 2 && this.tutorialStep !== 0) {
        const step = this.tutorialStep;
        this.beginTutorialStep(step, '錯過球了，再來一次！');
      }
      return;
    }

    if (this.match.mode === 'training') {
      if (this.trainingMode === 'feeder') {
        const cleanReturn =
          this.shuttle.lastHitter === 'player' &&
          z < 0 &&
          Math.abs(x) <= COURT.SINGLES_HALF_WIDTH + 0.08 &&
          z >= -COURT.HALF_LENGTH - 0.08;
        if (cleanReturn) {
          this.feederStreak += 1;
          this.feederScore += 10 + Math.min(20, this.feederStreak * 2);
          const recs = this.careerData.trainingRecords ?? createDefaultTrainingRecords();
          const upd = updateTrainingRecords(recs, { feederScore: this.feederScore });
          this.careerData.trainingRecords = upd.records;
          this.emitAchievementEvent({ type: 'feeder_score', score: this.feederScore });
          if (upd.isNewBest) {
            this.trainingNewBest = true;
            this.saveManager.save(this.careerData);
          }
        } else {
          this.feederStreak = 0;
        }
        this.emitTrainingHud();
        this.phaseTimer = getFeederIntervalSec(this.feederSpeed);
        this.launcherTimer = this.phaseTimer;
        return;
      }
      if (this.trainingMode === 'smash_challenge') {
        this.phaseTimer = 0.8;
        this.launcherTimer = 0.8;
        return;
      }
      this.phaseTimer = 0.75;
      this.launcherTimer = 0.75;
      return;
    }

    const hitter = this.shuttle.lastHitter;
    const isServe = this.match.isFirstShotOfRally && this.lastServeWasIn;
    const receiverSide: 'player' | 'ai' = hitter === 'player' ? 'ai' : 'player';

    if (this.onlineActive && this.onlineRole !== 'host') {
      return; // Guest waits for host-authoritative score_update
    }

    // Did it even cross the net onto opponent's side?
    const landedOnHitterSide = (hitter === 'player' && z >= 0) || (hitter === 'ai' && z <= 0);
    if (landedOnHitterSide) {
      this.finalizePoint(receiverSide, 'net', x, z);
      return;
    }

    const verdict = HawkEyeSystem.evaluateLanding(
      x,
      z,
      isServe,
      receiverSide,
      this.match.getServiceCourt(),
      this.match.discipline
    );

    const winner: 'player' | 'ai' = verdict.isIn ? hitter : receiverSide;
    const reason = verdict.isIn ? 'winner' : isServe ? 'serve_fault' : 'out';

    if (this.onlineActive) {
      // Online matches keep fast authoritative calls without 3s Hawk-Eye drift
      this.callbacks.onQuickCall?.(verdict.isIn);
      this.finalizePoint(winner, reason, x, z, verdict);
      return;
    }

    if (verdict.isCloseCall) {
      // Auto Hawk-Eye ONLY when shuttle cork is genuinely close to the line (|d| <= 0.06m)
      this.clearChallengeOffer();
      this.activeChallengeReplay = null;
      this.pendingPointData = { winner, reason, verdict };
      this.hawkEyeVerdictShown = false;
      this.phaseTimer = 3.05;
      this.arena.showHawkEyeMarker(true, x, z, verdict.isIn);
      this.cameraRig.startHawkEyeFocus(x, z);
      this.preselected = null;
      this.setPhase('HAWKEYE');
    } else {
      // Clear call: short 0.8s IN/OUT badge, no intrusive Hawk-Eye replay
      this.callbacks.onQuickCall?.(verdict.isIn);
      this.finalizePoint(winner, reason, x, z, verdict);

      if (verdict.canChallenge && !this.match.matchOver) {
        if (winner === 'ai' && this.match.playerChallengesLeft > 0) {
          this.lastChallengeableVerdict = { verdict, winner };
          this.challengeOfferTimer = 2.5;
          this.callbacks.onChallengeOffer?.({
            visible: true,
            remaining: this.match.playerChallengesLeft,
          });
        } else if (
          winner === 'player' &&
          this.match.aiChallengesLeft > 0 &&
          Math.abs(verdict.signedDistM) <= 0.18 &&
          Math.random() < 0.12
        ) {
          this.startChallengeReplay('ai', verdict, winner);
        }
      }
    }
  }

  private clearChallengeOffer(): void {
    const hadOffer = this.challengeOfferTimer > 0 || this.lastChallengeableVerdict !== null;
    this.challengeOfferTimer = 0;
    this.lastChallengeableVerdict = null;
    if (hadOffer) {
      this.callbacks.onChallengeOffer?.({
        visible: false,
        remaining: this.match.playerChallengesLeft,
      });
    }
  }

  private startChallengeReplay(
    challenger: 'player' | 'ai',
    verdict: HawkEyeVerdict,
    winner: 'player' | 'ai'
  ): void {
    this.clearChallengeOffer();
    this.activeChallengeReplay = { challenger, verdict, winner };
    this.pendingPointData = null;
    this.hawkEyeVerdictShown = false;
    this.phaseTimer = 3.05;
    this.arena.showHawkEyeMarker(true, verdict.impactX, verdict.impactZ, verdict.isIn);
    this.cameraRig.startHawkEyeFocus(verdict.impactX, verdict.impactZ);
    this.preselected = null;
    this.setPhase('HAWKEYE');
    this.callbacks.onPointBanner?.({
      winner,
      title: challenger === 'player' ? '鷹眼挑戰' : '對手提出挑戰',
      subtitle: `${verdict.nearestLineLabel} 重播確認中`,
    });
  }

  public requestPlayerChallenge(): boolean {
    if (
      !this.lastChallengeableVerdict ||
      this.challengeOfferTimer <= 0 ||
      this.match.playerChallengesLeft <= 0 ||
      (this.phase !== 'POINT_PAUSE' && this.phase !== 'SERVING')
    ) {
      return false;
    }
    const { verdict, winner } = this.lastChallengeableVerdict;
    this.startChallengeReplay('player', verdict, winner);
    return true;
  }

  public skipHawkEye(): void {
    if (this.phase === 'HAWKEYE') {
      this.finishHawkEye();
    }
  }

  private revealHawkEyeVerdict(pd: { winner: 'player' | 'ai'; verdict?: HawkEyeVerdict }): void {
    if (this.hawkEyeVerdictShown || !pd.verdict) return;
    this.hawkEyeVerdictShown = true;
    const v = pd.verdict;
    this.sound.playHawkEyeChime(v.isIn);
    this.callbacks.onLineCall?.(v);
    this.callbacks.onPointBanner?.({
      winner: pd.winner,
      title: v.isIn ? '界內 IN' : '出界 OUT',
      subtitle: `${v.nearestLineLabel} ${Math.abs(v.marginCm)} cm`,
      hawkEye: v,
    });
  }

  private finishHawkEye(): void {
    if (this.activeChallengeReplay) {
      const cr = this.activeChallengeReplay;
      if (!this.hawkEyeVerdictShown) {
        this.revealHawkEyeVerdict({ winner: cr.winner, verdict: cr.verdict });
      }
      // Physics verdict is ground truth; challenged calls are outside 6cm so call stands & challenger loses 1 challenge.
      const remaining = this.match.consumeChallenge(cr.challenger, false);
      this.activeChallengeReplay = null;
      this.arena.showHawkEyeMarker(false);
      this.cameraRig.stopHawkEyeFocus();
      this.callbacks.onPointBanner?.({
        winner: cr.winner,
        title: cr.challenger === 'player' ? '挑戰失敗' : '對手挑戰失敗',
        subtitle: `維持原判（${cr.verdict.isIn ? '界內 IN' : '出界 OUT'}）・剩餘 ${remaining} 次`,
        hawkEye: cr.verdict,
      });
      if (!this.match.matchOver) {
        this.beginServe();
      }
      return;
    }
    if (!this.pendingPointData) return;
    const pd = this.pendingPointData;
    if (!this.hawkEyeVerdictShown) {
      this.revealHawkEyeVerdict(pd);
    }
    this.pendingPointData = null;
    this.arena.showHawkEyeMarker(false);
    this.cameraRig.stopHawkEyeFocus();
    this.finalizePoint(pd.winner, pd.reason, pd.verdict?.impactX, pd.verdict?.impactZ, pd.verdict);
  }

  private finalizePoint(
    winner: 'player' | 'ai',
    reason: 'winner' | 'out' | 'net' | 'serve_fault',
    x?: number,
    z?: number,
    verdict?: HawkEyeVerdict
  ): void {
    const rallyHitsCount = this.match.rallyHits;
    const hadDive = this.rallyHadDivingSave;
    const hadClip = this.rallyHadNetClip;
    const result = this.match.awardPoint(winner, reason, x, z, this.shuttle.lastHitter, {
      shotType: reason === 'winner' ? this.shuttle.lastShotType : this.lastPlayerShotType,
      playerPosX: this.lastPlayerHitPos.x,
      playerPosZ: this.lastPlayerHitPos.z,
    });
    this.callbacks.onScoreChange?.();

    if (this.lastPointWinner === winner) {
      this.winStreakCount++;
    } else {
      this.lastPointWinner = winner;
      this.winStreakCount = 1;
    }

    this.sound.setRallyTension(0);
    if (this.match.mode !== 'tutorial') {
      const isSmashWinner =
        reason === 'winner' &&
        (this.shuttle.lastShotType === 'SMASH' ||
          this.shuttle.lastShotType === 'JUMP_SMASH' ||
          this.shuttle.lastShotType === 'NET_KILL');
      const setsToWin = this.match.bestOf === 3 ? 2 : 1;
      const pLead = this.match.playerScore >= this.match.targetPoints - 1 && this.match.playerScore > this.match.aiScore;
      const aLead = this.match.aiScore >= this.match.targetPoints - 1 && this.match.aiScore > this.match.playerScore;
      const isGamePoint = !result.matchWon && (pLead || aLead);
      const isMatchPoint =
        isGamePoint &&
        ((pLead && this.match.playerSets >= setsToWin - 1) ||
          (aLead && this.match.aiSets >= setsToWin - 1));
      const excitement = computePointExcitement({
        rallyHits: rallyHitsCount,
        isSmashWinner,
        hadDivingSave: hadDive,
        isGamePoint,
        isMatchPoint,
        matchWon: result.matchWon,
      });
      this.lastPointExcitement = excitement;
      this.sound.playPointReaction(winner, isSmashWinner || rallyHitsCount >= 10, excitement);
      this.arena.setCrowdTension(0);
      this.arena.triggerCrowdReaction(winner === 'player' ? 'cheer' : 'groan', excitement);
      this.triggerHaptic(winner === 'player' ? [18, 40, 28] : 20);
      this.sound.playPlayerShout(winner, isSmashWinner);
      const umpireSec = this.sound.playUmpireCall(
        this.match.playerScore,
        this.match.aiScore,
        isGamePoint,
        result.matchWon,
        { serverIsPlayer: this.match.server === 'player', isMatchPoint },
      );
      if (this.match.mode !== 'training') {
        const commEvent = this.commentary.pickEvent({
          winner,
          reason,
          lastShotType: this.shuttle.lastShotType,
          rallyHits: rallyHitsCount,
          playerScore: this.match.playerScore,
          aiScore: this.match.aiScore,
          streakCount: this.winStreakCount,
          hadDivingSave: hadDive,
          hadNetClip: hadClip,
          isGamePoint,
          isMatchPoint,
          isMatchOver: result.matchWon,
        });
        // after the umpire's call and the first burst of crowd noise, like a TV commentator
        if (this.commentary.shouldSpeak(commEvent)) {
          this.commentary.scheduleCommentary(commEvent, Math.max(950, Math.round((umpireSec ?? 0) * 1000) + 250));
        }
      }
      if (result.matchWon) {
        this.sound.setMatchBgmActive(false);
      }
    }

    if (!verdict) {
      const reasonText =
        reason === 'net'
          ? '掛網失誤'
          : reason === 'serve_fault'
            ? '發球出界 / 失誤'
            : reason === 'out'
              ? '擊球出界'
              : '漂亮得分！';
      this.callbacks.onPointBanner?.({
        winner,
        title: winner === 'player' ? '我方得分' : '對手得分',
        subtitle: reasonText,
      });
    }

    if (this.match.mode !== 'training' && this.match.mode !== 'tutorial') {
      const celeb: ActionAnimName = (this.match.playerScore + this.match.aiScore) % 2 === 0
        ? 'CELEBRATE_FIST'
        : 'CELEBRATE_SKY';
      if (winner === 'player') {
        this.playerAnim.playAction(celeb);
        this.aiAnim.playAction('DEJECTED_DROP');
      } else {
        this.aiAnim.playAction(celeb);
        this.playerAnim.playAction('DEJECTED_DROP');
      }
      this.playPointBodyLanguage(winner, reason, rallyHitsCount, !!result.matchWon);
    }

    if (this.onlineActive && this.onlineRole === 'host') {
      const winnerSide: OnlineSide = winner === 'player' ? 'host' : 'guest';
      const payload = this.buildCanonicalScorePayload(reason, winnerSide);
      this.online.sendScoreUpdate(payload);
      if (result.matchWon && payload.matchWinner) {
        this.online.sendMatchEnd(payload.matchWinner, payload);
      }
    }

    if (this.match.mode !== 'tutorial' && this.match.mode !== 'training') {
      if (this.match.aiScore - this.match.playerScore > this.maxDeficitThisMatch) {
        this.maxDeficitThisMatch = this.match.aiScore - this.match.playerScore;
      }
      if (winner === 'ai' && (reason === 'out' || reason === 'net' || reason === 'serve_fault') && this.shuttle.lastHitter === 'player') {
        this.setUnforcedErrors += 1;
        this.ai.recordPlayerSideOutcome(this.lastPlayerHitPos.x, true);
      } else if (winner === 'player') {
        this.ai.recordPlayerSideOutcome(this.lastPlayerHitPos.x, false);
      }
      if (rallyHitsCount >= 10) {
        this.emitAchievementEvent({ type: 'rally_hits', hits: rallyHitsCount });
      }
      if (winner === 'player' && reason === 'winner') {
        const lastType = this.shuttle.lastShotType;
        if (lastType === 'SMASH' || lastType === 'JUMP_SMASH' || lastType === 'STICK_SMASH' || lastType === 'NET_KILL') {
          this.matchSmashWinners += 1;
          this.emitAchievementEvent({ type: 'smash_winner_match', count: this.matchSmashWinners });
        }
        if (lastType === 'NET_SHOT' || lastType === 'NET_SPIN' || lastType === 'NET_KILL') {
          this.emitAchievementEvent({ type: 'net_winner' });
        }
        if (lastType === 'DROP' || lastType === 'SLICE_DROP' || lastType === 'NET_SHOT' || lastType === 'NET_SPIN') {
          this.emitAchievementEvent({ type: 'drop_winner' });
        }
      }
    }

    if (result.setWon && result.completedSet && this.match.mode !== 'tutorial' && this.match.mode !== 'training') {
      if (result.completedSet.playerScore > result.completedSet.aiScore) {
        const wasDeuce = result.completedSet.playerScore > this.match.targetPoints;
        this.emitAchievementEvent({
          type: 'set_won',
          unforcedErrors: this.setUnforcedErrors,
          wasDeuce,
        });
      }
      this.setUnforcedErrors = 0;
    }

    if (result.matchWon) {
      if (this.match.mode !== 'training' && this.match.mode !== 'tutorial') {
        const won = this.match.matchWinner === 'player';
        const uniqueRivals = Object.values(this.careerData.rivalWins ?? {}).filter((n) => n > 0).length;
        const totalWins = this.careerData.wins + (won && this.match.mode !== 'online' ? 1 : 0);
        this.emitAchievementEvent({
          type: 'match_finished',
          won,
          difficulty: this.ai.difficulty,
          discipline: this.match.discipline,
          online: this.match.mode === 'online',
          maxDeficit: this.maxDeficitThisMatch,
          uniqueRivalsBeaten: uniqueRivals,
          totalWins,
        });
      }
      // Update Career stats, XP/coins, recentResults, training points, rival records & 3-slot backup save
      if (this.match.mode !== 'training' && this.match.mode !== 'online') {
        const won = this.match.matchWinner === 'player';
        if (won) {
          this.careerData.wins += 1;
          this.careerData.trainingPoints += this.match.mode === 'pro21' ? 3 : 2;
          const rid = this.ai.rival.id;
          this.careerData.rivalWins[rid] = (this.careerData.rivalWins[rid] ?? 0) + 1;
        } else {
          this.careerData.losses += 1;
          this.careerData.trainingPoints += 1;
        }
        const bestOf = this.match.bestOf;
        const rewards = computeMatchRewards(
          won,
          this.ai.difficulty,
          this.match.targetPoints,
          bestOf,
          this.match.stats.winners
        );
        this.careerData.xp = (this.careerData.xp ?? 0) + rewards.xp;
        this.careerData.coins = (this.careerData.coins ?? 0) + rewards.coins;
        if (!this.careerData.career) this.careerData.career = createDefaultCareerProgress();
        const lvRes = applyExperienceGain(this.careerData.career, this.careerData.xp);
        this.lastMatchRewards = {
          ...rewards,
          leveledUpTo: lvRes.levelsGained > 0 ? lvRes.newLevel : undefined,
        };
        const hist = Array.isArray(this.careerData.recentResults) ? [...this.careerData.recentResults] : [];
        hist.push(won ? 'W' : 'L');
        this.careerData.recentResults = hist.slice(-5);

        // Update active tournament bracket & career tier unlocks
        if (this.tournamentMatchActive && this.careerData.activeTournament) {
          const scoreStr = this.match.setHistory.length > 0
            ? this.match.setHistory.map((s) => `${s.playerScore}-${s.aiScore}`).join(', ')
            : `${this.match.playerScore}-${this.match.aiScore}`;
          const updated = recordPlayerMatchResult(this.careerData.activeTournament, won, scoreStr);
          this.careerData.activeTournament = updated;
          if (!this.careerData.career) this.careerData.career = createDefaultCareerProgress();
          if (updated.status !== 'IN_PROGRESS') {
            this.careerData.career.rankingPoints += updated.pointsAwarded;
            if (updated.status === 'CHAMPION') {
              const tIdx = CAREER_TIERS.findIndex((x) => x.id === updated.tierId);
              const tier = getCareerTier(updated.tierId);
              this.careerData.career.titlesWon[tier.id] = (this.careerData.career.titlesWon[tier.id] ?? 0) + 1;
              if (tIdx >= 0 && tIdx + 1 > this.careerData.career.unlockedTierIndex) {
                this.careerData.career.unlockedTierIndex = Math.min(CAREER_TIERS.length - 1, tIdx + 1);
              }
              const totalTitles = Object.values(this.careerData.career.titlesWon).reduce((a, b) => a + (b || 0), 0);
              this.emitAchievementEvent({ type: 'tournament_titles', totalTitles });
            }
          }
          this.tournamentMatchActive = false;
        } else {
          if (!this.careerData.career) this.careerData.career = createDefaultCareerProgress();
          this.careerData.career.rankingPoints += won ? 15 : 5;
        }

        this.careerData.fatigue = Math.min(100, this.careerData.fatigue + (this.match.mode === 'pro21' ? 22 : 12));
        if ((this.match.mode === 'pro21' || this.match.mode === 'quick7') && !this.tournamentMatchActive && this.careerData.adaptiveDifficulty?.enabled) {
          this.careerData.adaptiveDifficulty = recordAdaptiveMatchResult(
            this.careerData.adaptiveDifficulty ?? createDefaultAdaptiveDifficulty(),
            won
          );
        }
        this.saveManager.save(this.careerData);
      } else {
        this.lastMatchRewards = null;
      }
      const canReplay =
        this.match.mode !== 'tutorial' &&
        this.match.mode !== 'training' &&
        this.match.mode !== 'online';
      if (canReplay) {
        this.replay.finalizeRally({
          winner,
          reason,
          peakSpeedKmh: this.match.stats.maxSmashKmh,
          rallyHits: rallyHitsCount,
          hadDivingSave: hadDive,
          lineMarginCm: verdict ? Math.abs(verdict.marginCm) : undefined,
        });
      }
      if (canReplay && this.replay.bestMatchHighlight && this.replay.startPlayback(this.replay.bestMatchHighlight)) {
        this.pendingPostReplay = { type: 'match_over' };
        this.replayPrevPlayerAction = null;
        this.replayPrevAiAction = null;
        this.setPhase('HIGHLIGHT_REPLAY');
      } else {
        this.setPhase('MATCH_OVER');
      }
    } else if (result.setWon && result.completedSet) {
      this.arena.setEndsSwapped(this.match.endsSwapped);
      const canReplay =
        this.match.mode !== 'tutorial' &&
        this.match.mode !== 'training' &&
        this.match.mode !== 'online';
      if (canReplay) {
        this.replay.finalizeRally({
          winner,
          reason,
          peakSpeedKmh: this.match.stats.maxSmashKmh,
          rallyHits: rallyHitsCount,
          hadDivingSave: hadDive,
          lineMarginCm: verdict ? Math.abs(verdict.marginCm) : undefined,
        });
      }
      if (canReplay && this.replay.bestSetHighlight && this.replay.startPlayback(this.replay.bestSetHighlight)) {
        this.pendingPostReplay = { type: 'set_break', completedSet: result.completedSet };
        this.replayPrevPlayerAction = null;
        this.replayPrevAiAction = null;
        this.setPhase('HIGHLIGHT_REPLAY');
      } else {
        this.callbacks.onSetBreak?.(result.completedSet);
        this.setPhase('SET_BREAK');
      }
    } else {
      if (
        this.match.mode !== 'tutorial' &&
        this.match.mode !== 'training' &&
        this.match.mode !== 'online'
      ) {
        this.replay.finalizeRally({
          winner,
          reason,
          peakSpeedKmh: 0,
          rallyHits: rallyHitsCount,
          hadDivingSave: hadDive,
          lineMarginCm: verdict ? Math.abs(verdict.marginCm) : undefined,
        });
      }
      if (result.changeEnds) {
        this.arena.setEndsSwapped(this.match.endsSwapped);
        this.callbacks.onChangeEnds?.();
      }
      this.setPhase('POINT_PAUSE');
      this.phaseTimer = result.changeEnds ? 2.1 : 1.35;
      this.planWalkBack();
    }
  }

  public emitAchievementEvent(event: AchievementEvent): AchievementDef[] {
    const res = applyAchievementEvent(this.achievements, event);
    this.achievements = res.map;
    this.careerData.achievements = { ...this.achievements };
    this.saveManager.save(this.careerData);
    for (const ach of res.newlyUnlocked) {
      this.callbacks.onAchievementUnlocked?.(ach);
    }
    return res.newlyUnlocked;
  }

  public getBestMatchHighlight(): HighlightCandidate | null {
    return this.replay.bestMatchHighlight;
  }

  public skipHighlightReplay(): void {
    if (this.phase === 'HIGHLIGHT_REPLAY') {
      this.finishHighlightReplay();
    }
  }

  private finishHighlightReplay(): void {
    this.replay.stopPlayback();
    this.callbacks.onHighlightReplay?.(null);
    this.cameraRig.stopHawkEyeFocus();
    const pending = this.pendingPostReplay;
    this.pendingPostReplay = null;
    if (pending?.type === 'set_break') {
      this.replay.resetSet();
      this.callbacks.onSetBreak?.(pending.completedSet);
      this.setPhase('SET_BREAK');
    } else {
      this.setPhase('MATCH_OVER');
    }
  }

  public continueFromSetBreak(): void {
    if (this.phase !== 'SET_BREAK') return;
    this.replay.resetSet();
    this.callbacks.onSetBreak?.(null);
    this.beginServe();
  }

  private setPhase(p: EnginePhase): void {
    this.phase = p;
    if (p === 'HIGHLIGHT_REPLAY') this.replayPrevPos.clear();
    // drum loop while not playing: menu (live demo behind it) and the results screen
    this.sound.setMenuMusicActive(p === 'MENU_DEMO' || p === 'MATCH_OVER');
    this.syncFirstPersonVisibility();
    this.callbacks.onPhaseChange?.(p);
  }

  /** Player desperate dive: works without a preselected shot, including while the shuttle drops vertically. */
  private tryPlayerDive(): boolean {
    const caps = computeDerivedCaps(this.careerData.stats, this.careerData.fatigue);
    const speed = caps.maxSpeed * computeStaminaSpeedFactor(this.playerStamina);
    const pred = this.shuttle.predictTrajectory();
    const plan = InterceptPlanner.planIntercept('player', this.playerPos, speed, pred);
    const distNow = Math.hypot(this.shuttle.pos.x - this.playerPos.x, this.shuttle.pos.z - this.playerPos.z);
    if (
      this.shuttle.pos.z > 0.6 &&
      this.landsInForDive(pred) &&
      ShotSystem.shouldTriggerDivingSave({
        reachable: plan.reachable,
        distToShuttle: distNow,
        reachRadius: caps.reachRadius,
        shuttleY: this.shuttle.pos.y,
        shuttleVelY: this.shuttle.vel.y,
        timeToFloor: Math.max(0.05, pred.flightTime),
        stamina: this.playerStamina,
        recoveryTimer: this.playerDiveRecoveryTimer,
        cooldown: this.playerDiveCooldown,
        runSpeed: speed,
      })
    ) {
      this.triggerDivingSave('player', caps.reachRadius);
      return true;
    }
    return false;
  }

  /**
   * Mocap body language after a point: the winner pumps a fist (a big cheer on long rallies / the
   * match), the loser shakes his head after his own error, bends over to breathe after a long
   * rally, or shows frustration. Both then stand relaxed until the next serve.
   */
  private playPointBodyLanguage(
    winner: 'player' | 'ai',
    reason: 'winner' | 'out' | 'net' | 'serve_fault',
    rallyHits: number,
    matchWon: boolean,
  ): void {
    const winRig = winner === 'player' ? this.playerRig : this.aiRig;
    const loseRig = winner === 'player' ? this.aiRig : this.playerRig;
    const w = winRig.getRealisticBody();
    const l = loseRig.getRealisticBody();
    if (!w?.hasMocap() || !l?.hasMocap()) return;
    if (matchWon) w.mocapReaction('cheer');
    else if (rallyHits >= 12) w.mocapReaction('cheer2', 1.6);
    else w.mocapReaction('fistpump', 1.4, 0.4, 2.4);
    const ownError = reason === 'out' || reason === 'net' || reason === 'serve_fault';
    if (matchWon) l.mocapReaction('sad');
    else if (rallyHits >= 12) l.mocapReaction('tired', 1.5, 0, 1.8);
    else if (ownError) l.mocapReaction('headshake', 1.4);
    else if (Math.random() < 0.5) l.mocapReaction('frustr', 1.5, 0.6, 2.8);
    else l.mocapReaction(Math.random() < 0.5 ? 'look' : 'sweat', 1.5, 0, 2.0);
    for (const r of [w, l]) r.setMocapRelaxed(true);
    if (this.match.discipline === 'doubles') {
      const wp = (winner === 'player' ? this.partnerRig : this.aiPartnerRig)?.getRealisticBody();
      const lp = (winner === 'player' ? this.aiPartnerRig : this.partnerRig)?.getRealisticBody();
      if (wp?.hasMocap()) {
        wp.mocapReaction('fistpump', 1.3, 0.5, 2.3);
        wp.setMocapRelaxed(true);
      }
      if (lp?.hasMocap()) {
        lp.mocapReaction(Math.random() < 0.5 ? 'look' : 'sweat', 1.4, 0, 1.9);
        lp.setMocapRelaxed(true);
      }
    }
  }

  private setAthletesRelaxed(relaxed: boolean): void {
    for (const rig of [this.playerRig, this.aiRig, this.partnerRig, this.aiPartnerRig]) {
      rig?.getRealisticBody()?.setMocapRelaxed(relaxed);
    }
  }

  /** The serving athlete's free hand holds the shuttle (realistic bodies). */
  private updateServeHold(): void {
    const serving = this.phase === 'SERVING' && !this.shuttle.active;
    let serverRig: HumanRig | null = null;
    if (serving) {
      if (this.match.discipline === 'doubles') {
        const sid = this.match.doublesRotation.serverId;
        serverRig = sid === 'p1' ? this.playerRig : sid === 'p2' ? this.partnerRig : sid === 'a1' ? this.aiRig : this.aiPartnerRig;
      } else {
        serverRig = this.match.server === 'player' ? this.playerRig : this.aiRig;
      }
    }
    for (const rig of [this.playerRig, this.aiRig, this.partnerRig, this.aiPartnerRig]) {
      const body = rig?.getRealisticBody();
      if (body) body.serveHoldWorld = rig === serverRig ? this.shuttle.pos : null;
    }
  }

  private readonly replayPrevPos = new Map<string, THREE.Vector3>();

  // ---- shuttle fly-by whoosh past the player ----
  private flyby = { shotId: -1, prevDist: Infinity, minDist: Infinity, done: false };

  private updateShuttleFlyby(): void {
    if (this.phase !== 'RALLY' || !this.shuttle.active || this.shuttle.lastHitter !== 'ai') return;
    const f = this.flyby;
    if (f.shotId !== this.shotCounter) {
      f.shotId = this.shotCounter;
      f.prevDist = Infinity;
      f.minDist = Infinity;
      f.done = false;
    }
    if (f.done) return;
    const p = this.shuttle.pos;
    const d = Math.hypot(p.x - this.playerPos.x, p.y - 1.45, p.z - this.playerPos.z);
    f.minDist = Math.min(f.minDist, d);
    // just passed the closest point
    if (d > f.prevDist + 0.01 && f.minDist < 2.0) {
      f.done = true;
      const speed = this.shuttle.vel.length();
      if (speed > 9) this.sound.playShuttleFlyby(speed, f.minDist, p.x);
    }
    f.prevDist = d;
  }

  // ---- walking back to the service courts between points (singles) ----
  private walkBack: {
    player: THREE.Vector3;
    ai: THREE.Vector3;
    partner?: THREE.Vector3;
    aiPartner?: THREE.Vector3;
    elapsed: number;
  } | null = null;
  private static readonly WALK_REACT_SEC = 1.4;
  private static readonly WALK_SPEED = 1.8;

  /** Next point's serving / receiving spots, walked to during the pause instead of teleporting. */
  private planWalkBack(): void {
    this.walkBack = null;
    if (this.onlineActive) return;
    if (this.match.mode === 'training' || this.match.mode === 'tutorial') return;
    let player: THREE.Vector3;
    let ai: THREE.Vector3;
    let partner: THREE.Vector3 | undefined;
    let aiPartner: THREE.Vector3 | undefined;
    if (this.match.discipline === 'doubles') {
      const pos = getDoublesServePositions(this.match.doublesRotation);
      player = new THREE.Vector3(pos.p1[0], 0, pos.p1[1]);
      partner = new THREE.Vector3(pos.p2[0], 0, pos.p2[1]);
      ai = new THREE.Vector3(pos.a1[0], 0, pos.a1[1]);
      aiPartner = new THREE.Vector3(pos.a2[0], 0, pos.a2[1]);
    } else {
      const rightSign = this.match.getServiceCourt() === 'right' ? 1 : -1;
      player = new THREE.Vector3(rightSign * 0.95, 0, 2.85);
      ai = new THREE.Vector3(-rightSign * 0.95, 0, -2.95);
    }
    const dist = Math.max(
      this.playerPos.distanceTo(player),
      this.aiPos.distanceTo(ai),
      partner ? this.partnerPos.distanceTo(partner) : 0,
      aiPartner ? this.aiPartnerPos.distanceTo(aiPartner) : 0,
    );
    const downExtra = this.playerRig.getRealisticBody()?.isDown || this.aiRig.getRealisticBody()?.isDown ? 1.0 : 0;
    const need = GameEngine.WALK_REACT_SEC + downExtra + dist / GameEngine.WALK_SPEED + 0.25;
    this.phaseTimer = Math.max(this.phaseTimer, Math.min(3.6, need));
    this.walkBack = { player, ai, partner, aiPartner, elapsed: 0 };
  }

  private updateWalkBack(dt: number): void {
    const wb = this.walkBack;
    if (!wb) return;
    wb.elapsed += dt;
    const step = (pos: THREE.Vector3, vel: THREE.Vector3, goal: THREE.Vector3, rig: HumanRig) => {
      // wait until the gesture is over and the athlete is back on his feet
      if (wb.elapsed < GameEngine.WALK_REACT_SEC || rig.getRealisticBody()?.isDown) {
        vel.set(0, 0, 0);
        return;
      }
      const d = goal.clone().sub(pos);
      d.y = 0;
      const len = d.length();
      if (len < 0.02 || dt <= 0) {
        vel.set(0, 0, 0);
        return;
      }
      const move = Math.min(len, GameEngine.WALK_SPEED * dt);
      // ease into the walk and settle on arrival
      const ease = Math.min(1, (wb.elapsed - GameEngine.WALK_REACT_SEC) / 0.3) * Math.min(1, len / 0.35 + 0.25);
      const m = move * ease;
      pos.addScaledVector(d.normalize(), m);
      vel.copy(d).multiplyScalar(m / dt);
    };
    step(this.playerPos, this.playerVel, wb.player, this.playerRig);
    step(this.aiPos, this.aiVel, wb.ai, this.aiRig);
    if (wb.partner) step(this.partnerPos, this.partnerVel, wb.partner, this.partnerRig);
    if (wb.aiPartner) step(this.aiPartnerPos, this.aiPartnerVel, wb.aiPartner, this.aiPartnerRig);
  }

  /** Never dive for a shuttle that is clearly going out. */
  private landsInForDive(pred: { landingX: number; landingZ: number }): boolean {
    const halfW = this.match.discipline === 'doubles' ? COURT.DOUBLES_HALF_WIDTH : COURT.SINGLES_HALF_WIDTH;
    return Math.abs(pred.landingX) <= halfW + 0.05 && Math.abs(pred.landingZ) <= COURT.HALF_LENGTH + 0.05;
  }

  private triggerDivingSave(actor: 'player' | 'ai', _reachRadius: number): void {
    this.rallyHadDivingSave = true;
    if (this.phase !== 'MENU_DEMO') {
      this.match.recordDivingSave(actor);
    }
    const pos = actor === 'player' ? this.playerPos : this.aiPos;
    const dx = this.shuttle.pos.x - pos.x;
    const dz = this.shuttle.pos.z - pos.z;
    const d = Math.max(0.01, Math.hypot(dx, dz));
    // Slide most of the way to the shuttle so the dive actually covers ground (capped at 1.3 m).
    const lunge = THREE.MathUtils.clamp(d - _reachRadius * 0.7, 0.42, 1.3);
    pos.x = THREE.MathUtils.clamp(pos.x + (dx / d) * lunge, -COURT.DOUBLES_HALF_WIDTH - 0.5, COURT.DOUBLES_HALF_WIDTH + 0.5);
    if (actor === 'player') {
      pos.z = THREE.MathUtils.clamp(pos.z + (dz / d) * lunge, 0.45, COURT.HALF_LENGTH + 0.8);
    } else {
      pos.z = THREE.MathUtils.clamp(pos.z + (dz / d) * lunge, -COURT.HALF_LENGTH - 0.8, -0.45);
    }

    const diveShot = ShotSystem.resolveDivingSave({
      actor,
      actorPos: pos,
      shuttlePos: this.shuttle.pos,
      stamina: actor === 'player' ? this.playerStamina : this.aiStamina,
      physics: this.shuttle,
    });
    const anim = actor === 'player' ? this.playerAnim : this.aiAnim;
    if (actor === 'player' && this.phase !== 'MENU_DEMO') {
      this.emitAchievementEvent({ type: 'diving_save' });
    }
    this.replay.noteShotSpeed(diveShot.speedKmh);
    if (actor === 'player') this.lastReplayPlayerAction = diveShot.animName;
    else this.lastReplayAiAction = diveShot.animName;
    anim.swingToContact('DIVING_SAVE', 0.14, diveShot.contactPoint);
    this.applyShot(actor, diveShot);

    if (actor === 'player') {
      this.playerStamina = Math.max(0, this.playerStamina - 14);
      this.playerDiveRecoveryTimer = 1.75;
      this.playerDiveCooldown = 2.8;
      this.preselected = null;
      this.swing = null;
      this.sincePlayerHit = 0;
    } else {
      this.aiStamina = Math.max(0, this.aiStamina - 14);
      this.aiDiveRecoveryTimer = 1.75;
      this.aiDiveCooldown = 3.2;
      this.aiSwing = null;
    }
    this.callbacks.onTelemetry?.({
      hitter: actor,
      shotType: diveShot.shotType,
      label: '魚躍救球',
      speedKmh: diveShot.speedKmh,
      timingGrade: 'STRETCHED',
      diagnostic: '重心失衡・起身恢復中',
    });
  }

  private updatePlayerMovement(dt: number): void {
    this.input.update(dt);

    const caps = computeDerivedCaps(this.careerData.stats, this.careerData.fatigue);
    const staminaFactor = computeStaminaSpeedFactor(this.playerStamina);
    const diveFactor = this.playerDiveRecoveryTimer > 0 ? 0.15 : 1.0;

    if (this.isAutoMoving()) {
      // Touch Auto-Footwork: auto split-step + full-speed intercept within physical speed/accel/stamina caps
      if (
        this.shuttle.active &&
        this.shuttle.lastHitter === 'ai' &&
        this.shuttle.vel.z > 0.35 &&
        this.lastAutoSplitShotId !== this.shotCounter &&
        this.splitStepCooldown <= 0 &&
        !this.playerAnim.isPlayingAction()
      ) {
        this.lastAutoSplitShotId = this.shotCounter;
        this.playerAnim.playAction('SPLIT_STEP', 0.22);
        this.splitStepBurstTimer = 0.45;
        this.splitStepCooldown = 0.75;
      }

      if (this.splitStepCooldown > 0) this.splitStepCooldown -= dt;
      if (this.splitStepBurstTimer > 0) this.splitStepBurstTimer -= dt;

      const burstBoost = this.splitStepBurstTimer > 0 ? 1.24 : 1.0;
      const maxSpeed = caps.maxSpeed * staminaFactor * burstBoost * diveFactor;

      const incoming = this.shuttle.active && this.shuttle.vel.z > 0.25;
      let targetX = 0;
      let targetZ = 3.35;
      if (this.match.mode === 'training' && this.trainingMode === 'footwork') {
        targetX = THREE.MathUtils.clamp(this.input.aimTargetX, -COURT.DOUBLES_HALF_WIDTH, COURT.DOUBLES_HALF_WIDTH);
        targetZ = THREE.MathUtils.clamp(-this.input.aimTargetZ, 0.85, 5.95);
      } else if (incoming) {
        const pred = this.shuttle.predictTrajectory();
        const plan = InterceptPlanner.planIntercept('player', this.playerPos, maxSpeed, pred);
        const hit = this.swing ? this.swing.point : plan.point;
        // Stand so the shuttle is in front of the racket shoulder, not inside the body
        const overhead = hit.y >= 1.7;
        const bh = !overhead && hit.x < this.playerPos.x - 0.25;
        targetX = hit.x + (bh ? 0.42 : -0.3);
        targetZ = hit.z + (overhead ? 0.22 : 0.6);
      }

      const dx = targetX - this.playerPos.x;
      const dz = targetZ - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      const deadzone = incoming ? 0.14 : 0.22;
      let desiredVx = 0;
      let desiredVz = 0;
      if (dist > deadzone) {
        const speedRatio = incoming ? 1.0 : 0.88;
        const speed = Math.min(maxSpeed * speedRatio, dist * 6.0);
        desiredVx = (dx / dist) * speed;
        desiredVz = (dz / dist) * speed;
      }

      const autoMoving = Math.hypot(desiredVx, desiredVz) > 0.35;
      if (autoMoving) {
        this.playerStamina = Math.max(0, this.playerStamina - dt * 2.0 * caps.staminaDrainScale);
      } else {
        this.playerStamina = Math.min(100, this.playerStamina + dt * 1.8);
      }

      const aiMoving = this.aiVel.length() > 0.6;
      const aiCaps = computeDerivedCaps(this.ai.getEffectiveStats(), 0);
      if (aiMoving) {
        this.aiStamina = Math.max(0, this.aiStamina - dt * 2.0 * aiCaps.staminaDrainScale);
      } else {
        this.aiStamina = Math.min(100, this.aiStamina + dt * 1.8);
      }

      const accel = autoMoving ? caps.accel + 4 : caps.accel;
      const alpha = 1 - Math.exp(-accel * dt);
      this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, desiredVx, alpha);
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, desiredVz, alpha);

      this.playerPos.x = THREE.MathUtils.clamp(
        this.playerPos.x + this.playerVel.x * dt,
        -COURT.DOUBLES_HALF_WIDTH - 0.5,
        COURT.DOUBLES_HALF_WIDTH + 0.5
      );
      this.playerPos.z = THREE.MathUtils.clamp(
        this.playerPos.z + this.playerVel.z * dt,
        0.52,
        COURT.HALF_LENGTH + 0.95
      );
      return;
    }

    if (this.input.consumeSplitStep() && this.splitStepCooldown <= 0 && !this.playerAnim.isPlayingAction()) {
      this.playerAnim.playAction('SPLIT_STEP', 0.22);
      this.splitStepBurstTimer = 0.45;
      this.splitStepCooldown = 0.75;
    }

    if (this.splitStepCooldown > 0) this.splitStepCooldown -= dt;
    if (this.splitStepBurstTimer > 0) this.splitStepBurstTimer -= dt;

    const moving = Math.hypot(this.input.moveX, this.input.moveZ) > 0.1;
    if (moving && this.input.sprint && this.playerStamina > 5) {
      this.playerStamina = Math.max(0, this.playerStamina - dt * 14 * caps.staminaDrainScale);
    } else if (moving) {
      this.playerStamina = Math.max(0, this.playerStamina - dt * 2.0 * caps.staminaDrainScale);
    } else {
      this.playerStamina = Math.min(100, this.playerStamina + dt * 1.8);
    }

    // Symmetrical AI movement stamina drain/recovery during active rally
    const aiMoving = this.aiVel.length() > 0.6;
    const aiCaps = computeDerivedCaps(this.ai.getEffectiveStats(), 0);
    if (aiMoving) {
      this.aiStamina = Math.max(0, this.aiStamina - dt * 2.0 * aiCaps.staminaDrainScale);
    } else {
      this.aiStamina = Math.min(100, this.aiStamina + dt * 1.8);
    }

    const burstBoost = this.splitStepBurstTimer > 0 ? 1.24 : 1.0;
    const sprintBoost = this.input.sprint && this.playerStamina > 5 ? 1.20 : 1.0;
    const maxSpeed = caps.maxSpeed * staminaFactor * burstBoost * sprintBoost;

    const desiredVx = this.input.moveX * maxSpeed;
    const desiredVz = this.input.moveZ * maxSpeed;

    // InterceptPlanner-guided Smart Footwork Assist: gently aligns toward reachable 3D intercept
    // without overriding explicit WASD/Joystick player direction.
    let assistVx = 0;
    let assistVz = 0;
    if (this.assistFootwork && this.shuttle.active && this.shuttle.vel.z > 0.35 && !this.isShowcaseDrill()) {
      const pred = this.shuttle.predictTrajectory();
      const plan = InterceptPlanner.planIntercept('player', this.playerPos, maxSpeed, pred);
      const dx = plan.point.x - this.playerPos.x;
      const dz = plan.point.z - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.42 && dist < 4.2) {
        const assistGain = moving ? 0.26 : 0.74;
        const speedCap = Math.min(maxSpeed * assistGain, dist * 4.4);
        assistVx = (dx / dist) * speedCap;
        assistVz = (dz / dist) * speedCap;
      }
    }

    const finalDesiredVx = THREE.MathUtils.clamp(desiredVx + assistVx, -maxSpeed, maxSpeed);
    const finalDesiredVz = THREE.MathUtils.clamp(desiredVz + assistVz, -maxSpeed, maxSpeed);

    const accel = moving || Math.hypot(assistVx, assistVz) > 0.2 ? caps.accel + 4 : caps.accel;
    const alpha = 1 - Math.exp(-accel * dt);
    this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, finalDesiredVx, alpha);
    this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, finalDesiredVz, alpha);

    this.playerPos.x = THREE.MathUtils.clamp(
      this.playerPos.x + this.playerVel.x * dt,
      -COURT.DOUBLES_HALF_WIDTH - 0.5,
      COURT.DOUBLES_HALF_WIDTH + 0.5
    );
    this.playerPos.z = THREE.MathUtils.clamp(
      this.playerPos.z + this.playerVel.z * dt,
      0.52,
      COURT.HALF_LENGTH + 0.95
    );
  }

  private updateAnticipationPoses(): void {
    const computePrep = (
      actor: 'player' | 'ai',
      actorPos: THREE.Vector3
    ): { type: AnticipationType; weight: number } => {
      if (!this.shuttle.active) return { type: 'NONE', weight: 0 };
      const incoming = actor === 'player' ? this.shuttle.vel.z > 0.3 : this.shuttle.vel.z < -0.3;
      if (!incoming) return { type: 'NONE', weight: 0 };

      const distZ = Math.abs(this.shuttle.pos.z - actorPos.z);
      const weight = THREE.MathUtils.clamp(1 - distZ / 6.5, 0.15, 0.85);
      const localX = actor === 'player' ? this.shuttle.pos.x - actorPos.x : -(this.shuttle.pos.x - actorPos.x);
      const isBackhand = localX < -0.35;

      if (this.shuttle.pos.y >= 1.75 || Math.abs(actorPos.z) > 3.8) {
        return { type: isBackhand && localX < -0.65 ? 'BACKHAND' : 'OVERHEAD', weight };
      }
      return { type: isBackhand ? 'NET_BH' : 'NET_FH', weight };
    };

    if (!this.isShowcaseDrill()) {
      const pPrep = computePrep('player', this.playerPos);
      this.playerAnim.setAnticipation(pPrep.type, pPrep.weight);
    } else {
      this.playerAnim.setAnticipation('NONE', 0);
    }
    const aPrep = computePrep('ai', this.aiPos);
    this.aiAnim.setAnticipation(aPrep.type, aPrep.weight);
  }

  private updatePlayerCharge(): void {
    const charge = this.input.getChargeState();
    if (!charge || !this.shuttle.active || this.shuttle.vel.z <= 0.1) return;

    // Immediately initiate jump-smash crouch/coil upon PRESS (zero lag on release!)
    if (this.shuttle.pos.y >= 1.55 && this.playerStamina > 18) {
      if (this.playerAnim.getCurrentAction() !== 'JUMP_SMASH') {
        this.playerAnim.playAction('JUMP_SMASH', 0.72, this.shuttle.pos, 0.04);
      } else if (this.playerAnim.getActionNormTime() >= 0.34) {
        // Hold airborne bow-arch cleanly until player releases to snap smash!
        this.playerAnim.playAction('JUMP_SMASH', 0.72, this.shuttle.pos, 0.34);
      }
    }
  }

  private syncIncomingOptimalPlan(simDt: number): void {
    if (!this.shuttle.active || this.shuttle.vel.z <= 0.1) {
      this.trackedIncomingShotId = -1;
      this.incomingFlightElapsed = 0;
      this.incomingOptimalFlightTime = null;
      this.incomingOptimalPoint = null;
      return;
    }

    if (this.trackedIncomingShotId !== this.shotCounter) {
      this.trackedIncomingShotId = this.shotCounter;
      this.incomingFlightElapsed = 0;
      this.incomingOptimalFlightTime = null;
      this.incomingOptimalPoint = null;
    } else {
      this.incomingFlightElapsed += simDt;
    }

    const shouldRefine =
      this.incomingOptimalFlightTime === null ||
      this.incomingOptimalFlightTime - this.incomingFlightElapsed > 0.12;
    if (shouldRefine) {
      const pred = this.shuttle.predictTrajectory();
      const caps = computeDerivedCaps(this.careerData.stats, this.careerData.fatigue);
      const plan = InterceptPlanner.planIntercept('player', this.playerPos, caps.maxSpeed, pred);
      this.incomingOptimalFlightTime = this.incomingFlightElapsed + plan.timeToImpact;
      this.incomingOptimalPoint = plan.point.clone();
    }
  }

  private getSignedTimeToOptimal(pred?: ReturnType<ShuttlePhysics['predictTrajectory']>): number {
    if (this.incomingOptimalFlightTime !== null && this.trackedIncomingShotId === this.shotCounter) {
      return this.incomingOptimalFlightTime - this.incomingFlightElapsed;
    }
    const p = pred ?? this.shuttle.predictTrajectory();
    const caps = computeDerivedCaps(this.careerData.stats, this.careerData.fatigue);
    return InterceptPlanner.planIntercept('player', this.playerPos, caps.maxSpeed, p).timeToImpact;
  }

  private tryPlayerShot(dt = 1 / 60): void {
    if (this.usesPreselect()) {
      this.updatePreselectedShot(dt);
      return;
    }
    this.updatePlayerCharge();

    if (this.isTouchAutoFootwork()) {
      if (this.touchSwingCooldown > 0) {
        this.input.consumeQueuedShot(90);
        return;
      }
      const ev = this.input.consumeQueuedShot(90);
      if (!ev) return;

      if (!this.shuttle.active || this.shuttle.vel.z <= 0.1 || this.shuttle.pos.z <= 0.25) {
        this.touchSwingCooldown = 0.42;
        this.playerAnim.playAction('DRIVE_FH', 0.22, this.shuttle.pos);
        const diag = this.shuttle.active
          ? ShotSystem.diagnoseTimingMiss(this.playerPos, this.shuttle.pos, this.shuttle.vel)
          : '空揮';
        this.callbacks.onTelemetry?.({
          hitter: 'player',
          shotType: 'SAVE',
          label: '揮空',
          speedKmh: 0,
          timingGrade: 'EARLY',
          diagnostic: diag,
        });
        return;
      }

      const pred = this.shuttle.predictTrajectory();
      const deltaSec = this.getSignedTimeToOptimal(pred);
      const caps = computeDerivedCaps(this.careerData.stats, this.careerData.fatigue);
      const optTarget = this.incomingOptimalPoint ?? pred.points[pred.points.length - 1];
      const optDist = Math.hypot(optTarget.x - this.playerPos.x, optTarget.z - this.playerPos.z);
      const reachAllowance = caps.reachRadius + 0.55 + caps.maxSpeed * Math.max(0, Math.min(0.30, deltaSec));

      if (deltaSec > 0.30 || optDist > reachAllowance || this.shuttle.pos.y < 0.18 || this.shuttle.pos.y > 3.45) {
        this.touchSwingCooldown = 0.42;
        const grade: TimingGrade = deltaSec < -0.14 ? 'LATE' : 'EARLY';
        const diag = ShotSystem.diagnoseTimingMiss(this.playerPos, this.shuttle.pos, this.shuttle.vel);
        this.playerAnim.playAction('DRIVE_FH', 0.22, this.shuttle.pos);
        this.callbacks.onTelemetry?.({
          hitter: 'player',
          shotType: 'SAVE',
          label: '揮空',
          speedKmh: 0,
          timingGrade: grade,
          diagnostic: diag,
        });
        return;
      }

      this.touchSwingCooldown = 0.24;

      const resolved = ShotSystem.resolveShot({
        actor: 'player',
        actorPos: this.playerPos,
        shuttlePos: this.shuttle.pos,
        shuttleVel: this.shuttle.vel,
        intent: ev.intent,
        jumpSmashRequested: ev.jumpSmashRequested,
        aimTargetX: this.input.aimTargetX,
        aimTargetZ: this.input.aimTargetZ,
        stamina: this.playerStamina,
        stats: this.careerData.stats,
        fatigue: this.careerData.fatigue,
        physics: this.shuttle,
        timingDeltaSec: deltaSec,
        dominantHand: this.careerData.career?.dominantHand ?? 'right',
      });
      this.applyShot('player', resolved);
      return;
    }

    const queued = this.input.peekQueuedShot(320);
    if (!queued) return;

    const shuttleHeadingToPlayer = this.shuttle.vel.z > 0.1;
    const inPlayerSide = this.shuttle.pos.z > 0.25;
    if (!this.shuttle.active || !shuttleHeadingToPlayer || !inPlayerSide) {
      // If player pressed very early before shuttle crossed net, emit clear diagnostic
      if (this.shuttle.active && shuttleHeadingToPlayer && this.shuttle.pos.z <= 0.25) {
        const diag = ShotSystem.diagnoseTimingMiss(this.playerPos, this.shuttle.pos, this.shuttle.vel);
        this.input.consumeQueuedShot(320);
        this.callbacks.onTelemetry?.({
          hitter: 'player',
          shotType: 'SAVE',
          label: '揮空',
          speedKmh: 0,
          timingGrade: 'EARLY',
          diagnostic: diag,
        });
      }
      return;
    }

    const caps = computeDerivedCaps(this.careerData.stats, this.careerData.fatigue);
    const planarDist = Math.hypot(this.shuttle.pos.x - this.playerPos.x, this.shuttle.pos.z - this.playerPos.z);

    if (planarDist > caps.reachRadius && planarDist <= caps.reachRadius + 0.85 && !this.playerAnim.isPlayingAction()) {
      const preview = ShotSystem.resolveShot({
        actor: 'player',
        actorPos: this.playerPos,
        shuttlePos: this.shuttle.pos,
        shuttleVel: this.shuttle.vel,
        intent: queued.intent,
        jumpSmashRequested: queued.jumpSmashRequested,
        aimTargetX: this.input.aimTargetX,
        aimTargetZ: this.input.aimTargetZ,
        stamina: this.playerStamina,
        stats: this.careerData.stats,
        fatigue: this.careerData.fatigue,
        physics: this.shuttle,
      });
      this.playerAnim.playActionSyncedToImpact(preview.animName, 0.18, this.shuttle.pos);
      return;
    }

    if (planarDist <= caps.reachRadius && this.shuttle.pos.y <= 3.15 && this.shuttle.pos.y >= 0.18) {
      const ev = this.input.consumeQueuedShot(320)!;

      const resolved = ShotSystem.resolveShot({
        actor: 'player',
        actorPos: this.playerPos,
        shuttlePos: this.shuttle.pos,
        shuttleVel: this.shuttle.vel,
        intent: ev.intent,
        jumpSmashRequested: ev.jumpSmashRequested,
        aimTargetX: this.input.aimTargetX,
        aimTargetZ: this.input.aimTargetZ,
        stamina: this.playerStamina,
        stats: this.careerData.stats,
        fatigue: this.careerData.fatigue,
        physics: this.shuttle,
        dominantHand: this.careerData.career?.dominantHand ?? 'right',
      });
      this.applyShot('player', resolved);
    } else if (planarDist > caps.reachRadius + 0.85) {
      // Too far out of reach when shot queued — diagnose early/out-of-position swing
      const diag = ShotSystem.diagnoseTimingMiss(this.playerPos, this.shuttle.pos, this.shuttle.vel);
      this.input.consumeQueuedShot(320);
      this.callbacks.onTelemetry?.({
        hitter: 'player',
        shotType: 'SAVE',
        label: '揮空',
        speedKmh: 0,
        timingGrade: 'EARLY',
        diagnostic: diag,
      });
    }
  }

  private moveDoublesToTarget(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    targetX: number,
    targetZ: number,
    dt: number,
    maxSpeed = 4.9,
    minZ = -6.5,
    maxZ = 6.5
  ): void {
    const dx = targetX - pos.x;
    const dz = targetZ - pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.14) {
      const spd = Math.min(maxSpeed, dist * 5.2);
      vel.x = THREE.MathUtils.lerp(vel.x, (dx / dist) * spd, Math.min(1, dt * 12));
      vel.z = THREE.MathUtils.lerp(vel.z, (dz / dist) * spd, Math.min(1, dt * 12));
    } else {
      vel.x *= Math.max(0, 1 - dt * 12);
      vel.z *= Math.max(0, 1 - dt * 12);
    }
    pos.x = THREE.MathUtils.clamp(pos.x + vel.x * dt, -COURT.DOUBLES_HALF_WIDTH - 0.5, COURT.DOUBLES_HALF_WIDTH + 0.5);
    pos.z = THREE.MathUtils.clamp(pos.z + vel.z * dt, minZ, maxZ);
  }

  public toggleYieldToPartner(): boolean {
    if (this.match.discipline !== 'doubles') return false;
    this.yieldToPartner = !this.yieldToPartner;
    if (this.shuttle.active && this.shuttle.vel.z > 0.2) {
      const pred = this.shuttle.predictTrajectory();
      const plan = assignDoublesShotOwner({
        team: 'player',
        interceptX: pred.landingX,
        interceptZ: Math.max(0.8, pred.landingZ),
        primaryPos: this.playerPos,
        partnerPos: this.partnerPos,
        formation: this.doublesPlayerFormation,
        yieldToPartner: this.yieldToPartner,
      });
      this.doublesShotOwner = plan.owner === 'primary' ? 'player' : 'partner';
      this.doublesMidlineAlert = plan.midlineContested;
      this.doublesAssignedShotId = this.shotCounter;
    } else if (this.yieldToPartner) {
      this.doublesShotOwner = 'partner';
    } else {
      this.doublesShotOwner = 'player';
    }
    this.emitDoublesCallout(true);
    return this.yieldToPartner;
  }

  public getYieldToPartner(): boolean {
    return this.yieldToPartner;
  }

  public getDoublesPositions(): {
    player: { x: number; z: number };
    partner: { x: number; z: number };
    ai1: { x: number; z: number };
    ai2: { x: number; z: number };
  } {
    return {
      player: { x: this.playerPos.x, z: this.playerPos.z },
      partner: { x: this.partnerPos.x, z: this.partnerPos.z },
      ai1: { x: this.aiPos.x, z: this.aiPos.z },
      ai2: { x: this.aiPartnerPos.x, z: this.aiPartnerPos.z },
    };
  }

  private emitDoublesCallout(force = false): void {
    const isActiveDoubles =
      this.match.discipline === 'doubles' &&
      this.match.mode !== 'tutorial' &&
      this.match.mode !== 'training' &&
      this.phase !== 'MENU_DEMO';
    if (!isActiveDoubles) {
      if (this.lastDoublesCalloutKey !== '' || force) {
        this.lastDoublesCalloutKey = '';
        this.callbacks.onDoublesCallout?.(null);
      }
      return;
    }
    const owner: 'player' | 'partner' = this.doublesShotOwner ?? 'player';
    const formation: 'attack' | 'defense' =
      this.doublesPlayerFormation === 'attack_front_back' ? 'attack' : 'defense';
    const key = `${owner}|${this.doublesMidlineAlert ? 1 : 0}|${this.yieldToPartner ? 1 : 0}|${formation}`;
    if (!force && key === this.lastDoublesCalloutKey) return;
    this.lastDoublesCalloutKey = key;
    this.callbacks.onDoublesCallout?.({
      active: true,
      owner,
      midline: this.doublesMidlineAlert,
      yielded: this.yieldToPartner,
      formation,
    });
  }

  private updateDoublesTeams(dt: number): void {
    const lastHitterTeam = this.shuttle.lastHitter;
    this.doublesPlayerFormation = determineFormation('player', lastHitterTeam, this.shuttle.lastShotType);
    this.doublesAiFormation = determineFormation('ai', lastHitterTeam, this.shuttle.lastShotType);

    const incomingToPlayer = this.shuttle.active && this.shuttle.vel.z > 0.2;
    const incomingToAi = this.shuttle.active && this.shuttle.vel.z < -0.2;
    const pred = this.shuttle.active ? this.shuttle.predictTrajectory() : null;

    // 1. Player Team (p1 = player, p2 = partner AI) — lock single owner per shotCounter
    if (incomingToPlayer && pred) {
      if (this.doublesAssignedShotId !== this.shotCounter) {
        this.doublesAssignedShotId = this.shotCounter;
        const plan = assignDoublesShotOwner({
          team: 'player',
          interceptX: pred.landingX,
          interceptZ: Math.max(0.8, pred.landingZ),
          primaryPos: this.playerPos,
          partnerPos: this.partnerPos,
          formation: this.doublesPlayerFormation,
          yieldToPartner: this.yieldToPartner,
        });
        this.doublesShotOwner = plan.owner === 'primary' ? 'player' : 'partner';
        this.doublesMidlineAlert = plan.midlineContested;
      }

      if (this.doublesShotOwner === 'partner') {
        this.partnerAI.updateMovement(dt, this.partnerPos, this.partnerVel, this.shuttle, 'player', 95);
        const pShot = this.partnerAI.tryStrike({
          aiPos: this.partnerPos,
          opponentPos: this.aiPos,
          shuttle: this.shuttle,
          stamina: 95,
          actor: 'player',
        });
        if (pShot) {
          this.partnerAnim.playAction(pShot.animName, undefined, pShot.contactPoint, 0.2);
          this.yieldToPartner = false;
          this.applyShot('player', pShot);
        }
      } else {
        const home = computePartnerHomeTarget('player', this.doublesPlayerFormation, this.playerPos);
        this.moveDoublesToTarget(this.partnerPos, this.partnerVel, home.x, home.z, dt, 4.8, 0.75, 6.4);
      }
    } else {
      const home = computePartnerHomeTarget('player', this.doublesPlayerFormation, this.playerPos);
      this.moveDoublesToTarget(this.partnerPos, this.partnerVel, home.x, home.z, dt, 4.4, 0.75, 6.4);
    }

    // 2. AI Team (a1 = ai, a2 = aiPartner) — lock single owner per shotCounter
    if (incomingToAi && pred) {
      if (this.doublesAiAssignedShotId !== this.shotCounter) {
        this.doublesAiAssignedShotId = this.shotCounter;
        const plan = assignDoublesShotOwner({
          team: 'ai',
          interceptX: pred.landingX,
          interceptZ: Math.min(-0.8, pred.landingZ),
          primaryPos: this.aiPos,
          partnerPos: this.aiPartnerPos,
          formation: this.doublesAiFormation,
        });
        this.doublesAiOwner = plan.owner === 'primary' ? 'ai' : 'aiPartner';
      }

      if (this.doublesAiOwner === 'aiPartner') {
        this.aiPartnerAI.updateMovement(dt, this.aiPartnerPos, this.aiPartnerVel, this.shuttle, 'ai', this.aiStamina);
        const aShot = this.aiPartnerAI.tryStrike({
          aiPos: this.aiPartnerPos,
          opponentPos: this.playerPos,
          shuttle: this.shuttle,
          stamina: this.aiStamina,
          actor: 'ai',
        });
        if (aShot) {
          this.aiPartnerAnim.playAction(aShot.animName, undefined, aShot.contactPoint, 0.2);
          this.applyShot('ai', aShot);
        }
        const homeA1 = computePartnerHomeTarget('ai', this.doublesAiFormation, this.aiPartnerPos);
        this.moveDoublesToTarget(this.aiPos, this.aiVel, homeA1.x, homeA1.z, dt, 4.6, -6.4, -0.75);
      } else {
        this.ai.updateMovement(dt, this.aiPos, this.aiVel, this.shuttle, 'ai', this.aiStamina, this.aiSwing?.point);
        this.updateAISwingToContact(dt);
        const homeA2 = computePartnerHomeTarget('ai', this.doublesAiFormation, this.aiPos);
        this.moveDoublesToTarget(this.aiPartnerPos, this.aiPartnerVel, homeA2.x, homeA2.z, dt, 4.6, -6.4, -0.75);
      }
    } else {
      const homeA1 = computePartnerHomeTarget('ai', this.doublesAiFormation, this.aiPartnerPos);
      this.moveDoublesToTarget(this.aiPos, this.aiVel, homeA1.x, homeA1.z, dt, 4.2, -6.4, -0.75);
      const homeA2 = computePartnerHomeTarget('ai', this.doublesAiFormation, this.aiPos);
      this.moveDoublesToTarget(this.aiPartnerPos, this.aiPartnerVel, homeA2.x, homeA2.z, dt, 4.2, -6.4, -0.75);
    }

    this.emitDoublesCallout();
  }

  private loop = (): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const now = performance.now();
    const rawDt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = now;
    const nextTier = this.qualityGovernor.sample(rawDt);
    if (nextTier) {
      this.arena.applyQualityTier(nextTier);
    }

    if (this.phase === 'PAUSED') {
      this.arena.render(this.cameraRig.camera);
      return;
    }

    if (this.phase === 'HIGHLIGHT_REPLAY') {
      const sample = this.replay.advancePlayback(rawDt);
      const activeCand = this.replay.getActiveCandidate();
      if (!sample || !activeCand) {
        this.finishHighlightReplay();
        return;
      }
      const f = sample.frame;
      this.playerRig.root.position.set(f.playerPos[0], f.playerPos[1], f.playerPos[2]);
      this.aiRig.root.position.set(f.aiPos[0], f.aiPos[1], f.aiPos[2]);
      if (this.match.discipline === 'doubles') {
        if (f.partnerPos) this.partnerRig.root.position.set(f.partnerPos[0], f.partnerPos[1], f.partnerPos[2]);
        if (f.aiPartnerPos) this.aiPartnerRig.root.position.set(f.aiPartnerPos[0], f.aiPartnerPos[1], f.aiPartnerPos[2]);
      }
      if (f.playerAction && f.playerAction !== this.replayPrevPlayerAction) {
        this.replayPrevPlayerAction = f.playerAction;
        this.playerAnim.playAction(f.playerAction, undefined, undefined, 0.18);
      }
      if (f.aiAction && f.aiAction !== this.replayPrevAiAction) {
        this.replayPrevAiAction = f.aiAction;
        this.aiAnim.playAction(f.aiAction, undefined, undefined, 0.18);
      }
      const shuttleVec = new THREE.Vector3(f.shuttlePos[0], f.shuttlePos[1], f.shuttlePos[2]);
      const noseVec = new THREE.Vector3(f.shuttleNose[0], f.shuttleNose[1], f.shuttleNose[2]);
      this.playerAnim.setShuttleLookTarget(shuttleVec);
      this.aiAnim.setShuttleLookTarget(shuttleVec);
      this.playerRig.resetArmBasePositions();
      const slowDt = rawDt * 0.42;
      // footwork in replays: velocity from the recorded positions (game-time), so steps match the slide
      const replayVel = (key: string, rig: HumanRig): THREE.Vector3 => {
        const cur = rig.root.position;
        const prev = this.replayPrevPos.get(key);
        const v = new THREE.Vector3();
        if (prev && slowDt > 1e-4) {
          v.subVectors(cur, prev).divideScalar(slowDt);
          v.y = 0;
          if (v.length() > 8) v.setLength(8);
        }
        this.replayPrevPos.set(key, cur.clone());
        return v;
      };
      this.playerAnim.update(slowDt, replayVel('p', this.playerRig));
      this.aiAnim.update(slowDt, replayVel('a', this.aiRig));
      if (this.match.discipline === 'doubles') {
        this.partnerAnim.update(slowDt, replayVel('p2', this.partnerRig));
        this.aiPartnerAnim.update(slowDt, replayVel('a2', this.aiPartnerRig));
      }
      this.arena.updateEffects(slowDt);
      this.arena.updateShuttleVisual(shuttleVec, noseVec, sample.progress * 40, true, false, false, f.shuttleActive ? 22 : 0);
      this.arena.setLandingAid(false, 0, 0, true, undefined, null);
      this.arena.setAimMarker(false, 0, 0);
      const focusVec = new THREE.Vector3(
        (f.playerPos[0] + f.aiPos[0]) * 0.5,
        1.0,
        (f.playerPos[2] + f.aiPos[2]) * 0.35
      );
      this.cameraRig.updateReplayCinematic(rawDt, sample.progress, shuttleVec, focusVec);
      this.callbacks.onHighlightReplay?.({
        active: true,
        labelZh: activeCand.labelZh,
        detailZh: activeCand.detailZh,
        progress: sample.progress,
      });
      this.arena.render(this.cameraRig.camera);
      return;
    }

    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDt;
      this.arena.updateEffects(rawDt);
      const jumpOffset = Math.max(0, this.playerRig.pelvis.position.y - this.playerRig.hipOffsetY);
      this.playerRig.root.updateMatrixWorld(true);
      this.cameraRig.update(rawDt, this.playerPos, this.shuttle.pos, false, jumpOffset, this.playerRig.getHeadWorldPos(this.tmpHeadPos));
      if (this.playerRig.isFirstPersonMode()) {
        this.playerRig.enforceFirstPersonArmsInFront(this.cameraRig.camera);
      }
      this.arena.render(this.cameraRig.camera);
      return;
    }

    const simDt =
      this.phase === 'HAWKEYE'
        ? rawDt * 0.22
        : this.match.mode === 'training'
          ? rawDt * this.timeScale
          : rawDt;

    if (this.phase === 'MENU_DEMO') {
      this.shuttle.update(simDt);
      this.demoPlayerAI.updateMovement(simDt, this.playerPos, this.playerVel, this.shuttle, 'player');
      this.ai.updateMovement(simDt, this.aiPos, this.aiVel, this.shuttle, 'ai');

      const pShot = this.demoPlayerAI.tryStrike({
        aiPos: this.playerPos,
        opponentPos: this.aiPos,
        shuttle: this.shuttle,
        stamina: 95,
        actor: 'player',
      });
      if (pShot) this.applyShot('player', pShot);

      const aShot = this.ai.tryStrike({
        aiPos: this.aiPos,
        opponentPos: this.playerPos,
        shuttle: this.shuttle,
        stamina: 95,
        actor: 'ai',
      });
      if (aShot) this.applyShot('ai', aShot);
    } else if (this.phase === 'MATCH_INTRO') {
      this.phaseTimer -= rawDt;
      if (this.phaseTimer <= 0) {
        this.finishMatchIntro();
      }
    } else if (this.phase === 'SERVING') {
      if (this.challengeOfferTimer > 0) {
        this.challengeOfferTimer -= rawDt;
        if (this.challengeOfferTimer <= 0) {
          this.clearChallengeOffer();
        }
      }
      this.input.update(rawDt);
    const isDoubles = this.match.discipline === 'doubles';
    if (isDoubles) {
      const sid = this.match.doublesRotation.serverId;
      const sPos =
        sid === 'p1' ? this.playerPos : sid === 'p2' ? this.partnerPos : sid === 'a1' ? this.aiPos : this.aiPartnerPos;
      const facingSign = this.match.server === 'player' ? -1 : 1;
      const sideOffset = this.match.server === 'player' ? 0.14 : -0.14;
      this.shuttle.holdAt(new THREE.Vector3(sPos.x + sideOffset, 1.05, sPos.z + facingSign * 0.38), facingSign);

      if (this.match.server === 'player') {
        if (sid === 'p2') {
          this.phaseTimer -= rawDt;
          if (this.phaseTimer <= 0) {
            this.executeServe('player', Math.random() < 0.78 ? 'SERVE_LOW' : 'SERVE_HIGH');
          }
        } else {
          const ev = this.input.consumeQueuedShot(350);
          if (ev) {
            const isFlickServe = ev.intent === 'clear' && this.input.aimTargetZ < -0.45;
            const serveType = ev.intent === 'clear' ? 'SERVE_HIGH' : 'SERVE_LOW';
            this.executeServe('player', serveType, isFlickServe);
          }
        }
      } else {
        this.phaseTimer -= rawDt;
        if (!this.onlineActive && this.phaseTimer <= 0) {
          this.executeServe('ai', Math.random() < 0.78 ? 'SERVE_LOW' : 'SERVE_HIGH');
        }
      }
    } else {
      const serverPos = this.match.server === 'player' ? this.playerPos : this.aiPos;
      const facingSign = this.match.server === 'player' ? -1 : 1;
      const sideOffset = this.match.server === 'player' ? 0.14 : -0.14;
      this.shuttle.holdAt(
        new THREE.Vector3(serverPos.x + sideOffset, 1.05, serverPos.z + facingSign * 0.38),
        facingSign
      );

      if (this.match.server === 'player') {
        const ev = this.input.consumeQueuedShot(350);
        if (ev) {
          const isFlickServe = ev.intent === 'clear' && this.input.aimTargetZ < -0.45;
          const serveType = ev.intent === 'clear' ? 'SERVE_HIGH' : 'SERVE_LOW';
          this.executeServe('player', serveType, isFlickServe);
        }
      } else {
        this.phaseTimer -= rawDt;
        if (!this.onlineActive && this.phaseTimer <= 0) {
          this.executeServe('ai', Math.random() < 0.72 ? 'SERVE_LOW' : 'SERVE_HIGH');
        }
      }
    }
    } else if (this.phase === 'RALLY') {
      if (this.match.mode === 'tutorial') {
        this.updateTutorialLoop(rawDt);
      } else if (this.match.mode === 'training' && this.trainingMode === 'footwork') {
        this.updatePlayerMovement(simDt);
        if (!this.footworkDone && this.footworkIdx < this.footworkSeq.length) {
          this.footworkElapsedSec += simDt;
          const target = this.footworkSeq[this.footworkIdx];
          const dist = Math.hypot(this.playerPos.x - target.x, this.playerPos.z - target.z);
          if (dist <= 0.78) {
            this.sound.playHawkEyeChime(true);
            this.footworkIdx += 1;
            if (this.footworkIdx >= this.footworkSeq.length) {
              this.footworkDone = true;
              this.arena.setFootworkTarget(false);
              const score = Math.max(100, Math.round(1000 - this.footworkElapsedSec * 35));
              const recs = this.careerData.trainingRecords ?? createDefaultTrainingRecords();
              const upd = updateTrainingRecords(recs, {
                footworkTimeSec: this.footworkElapsedSec,
                footworkScore: score,
              });
              this.careerData.trainingRecords = upd.records;
              this.trainingNewBest = upd.isNewBest;
              this.emitAchievementEvent({ type: 'footwork_time', seconds: this.footworkElapsedSec });
              this.saveManager.save(this.careerData);
            } else {
              const next = this.footworkSeq[this.footworkIdx];
              this.arena.setFootworkTarget(true, next.x, next.z);
            }
          }
          this.emitTrainingHud();
        }
      } else if (this.match.mode === 'training' && this.trainingMode === 'action_lab' && this.isShowcaseDrill()) {
        // Pure biomechanical showcase inspection loop
        this.input.update(rawDt);
        this.playerVel.set(0, 0, 0);
        this.aiVel.set(0, 0, 0);
        this.shuttle.holdAt(new THREE.Vector3(0.12, 2.25, 2.95), -1);
      } else {
        this.shuttle.update(simDt);
        this.syncIncomingOptimalPlan(simDt);
      if (this.touchSwingCooldown > 0) this.touchSwingCooldown = Math.max(0, this.touchSwingCooldown - simDt);
      if (this.playerDiveRecoveryTimer > 0) this.playerDiveRecoveryTimer = Math.max(0, this.playerDiveRecoveryTimer - simDt);
      if (this.aiDiveRecoveryTimer > 0) this.aiDiveRecoveryTimer = Math.max(0, this.aiDiveRecoveryTimer - simDt);
      if (this.playerDiveCooldown > 0) this.playerDiveCooldown = Math.max(0, this.playerDiveCooldown - simDt);
      if (this.aiDiveCooldown > 0) this.aiDiveCooldown = Math.max(0, this.aiDiveCooldown - simDt);
      this.updatePlayerMovement(simDt);
      if (this.playerDiveRecoveryTimer <= 0) {
        if (this.match.discipline !== 'doubles' || this.doublesShotOwner !== 'partner') {
          this.tryPlayerShot(simDt);
        }
      }

      if (this.match.discipline === 'doubles' && !this.onlineActive) {
        this.updateDoublesTeams(simDt);
      } else if (this.onlineActive) {
          // Interpolate remote opponent movement smoothly & broadcast local position at 20Hz
          const sample = this.remoteInterp.sample(this.online.clock.getServerNowMs(), this.onlineSelfRttMs);
          if (sample) {
            this.aiPos.x = THREE.MathUtils.clamp(sample.x, -COURT.DOUBLES_HALF_WIDTH - 0.8, COURT.DOUBLES_HALF_WIDTH + 0.8);
            this.aiPos.z = THREE.MathUtils.clamp(sample.z, -COURT.HALF_LENGTH - 1.0, -0.35);
            this.aiVel.set(sample.vx, 0, sample.vz);
          }
          const localSide = this.getLocalPerspectiveSide();
          const [cx, cz] = toCanonicalXZ(this.playerPos.x, this.playerPos.z, localSide);
          const [cvx, cvz] = toCanonicalXZ(this.playerVel.x, this.playerVel.z, localSide);
          this.online.tickSendPosition(simDt, { x: cx, z: cz, vx: cvx, vz: cvz });
        } else if (this.match.mode === 'training') {
          if (!this.shuttle.active) {
            this.aiSwing = null;
            this.launcherTimer -= rawDt;
            if (this.launcherTimer <= 0) {
              this.fireTrainingFeed();
            }
          } else if (this.shuttle.lastHitter === 'player' && this.shuttle.pos.z < -0.5) {
            this.ai.updateMovement(
            simDt,
            this.aiPos,
            this.aiVel,
            this.shuttle,
            'ai',
            this.aiStamina,
            this.aiSwing?.point,
            this.match.rallyHits
          );
            this.updateAISwingToContact(simDt);
          } else {
            this.aiSwing = null;
            this.ai.updateMovement(simDt, this.aiPos, this.aiVel, this.shuttle, 'ai', this.aiStamina);
          }
        } else {
          this.ai.updateMovement(
            simDt,
            this.aiPos,
            this.aiVel,
            this.shuttle,
            'ai',
            this.aiStamina,
            this.aiSwing?.point,
            this.match.rallyHits
          );
          if (this.ai.consumeSplitStep() && !this.aiAnim.isPlayingAction()) {
            this.aiAnim.playAction('SPLIT_STEP', 0.2);
          }
          this.updateAISwingToContact(simDt);
        }
      }
    } else if (this.phase === 'HAWKEYE') {
      this.phaseTimer -= rawDt;
      const activeHawkVerdict = this.activeChallengeReplay ?? this.pendingPointData;
      if (activeHawkVerdict && !this.hawkEyeVerdictShown && this.cameraRig.getHawkEyeZoomProgress() >= 0.96) {
        this.revealHawkEyeVerdict({ winner: activeHawkVerdict.winner, verdict: activeHawkVerdict.verdict });
      }
      if (this.phaseTimer <= 0 && activeHawkVerdict) {
        this.finishHawkEye();
      }
    } else if (this.phase === 'POINT_PAUSE') {
      this.phaseTimer -= rawDt;
      this.updateWalkBack(rawDt);
      if (this.challengeOfferTimer > 0) {
        this.challengeOfferTimer -= rawDt;
        if (this.challengeOfferTimer <= 0) {
          this.clearChallengeOffer();
        }
      }
      if (this.phaseTimer <= 0) {
        this.beginServe();
      }
    }

    this.updateShuttleFlyby();
    this.updateServeHold();

    // Sync Rig transforms & Biomechanical Animators
    this.playerRig.root.position.copy(this.playerPos);
    this.aiRig.root.position.copy(this.aiPos);
    if (this.match.discipline === 'doubles') {
      this.partnerRig.root.position.copy(this.partnerPos);
      this.aiPartnerRig.root.position.copy(this.aiPartnerPos);
      this.partnerAnim.setShuttleLookTarget(this.shuttle.pos);
      this.aiPartnerAnim.setShuttleLookTarget(this.shuttle.pos);
    }

    this.updateAnticipationPoses();
    this.playerAnim.setShuttleLookTarget(this.shuttle.pos);
    this.aiAnim.setShuttleLookTarget(this.shuttle.pos);
    const simPoseDt = this.match.mode === 'tutorial' && this.tutorialFrozen
      ? (this.tutorialStep === 4 && this.input.getChargeState() ? rawDt * 0.65 : 0)
      : (this.match.mode === 'tutorial' && this.tutorialStep === 3 && this.tutorialStage === 'WAIT_ACTION'
          ? (this.shuttle.pos.z >= -0.8 ? rawDt * 0.34 : rawDt * 0.85)
          : simDt);
    this.playerRig.resetArmBasePositions();
    this.playerAnim.update(simPoseDt, this.playerVel);
    this.aiAnim.update(simPoseDt, this.aiVel);
    if (this.match.discipline === 'doubles') {
      this.partnerAnim.update(simPoseDt, this.partnerVel);
      this.aiPartnerAnim.update(simPoseDt, this.aiPartnerVel);
    }

    // Sync Shuttle & Visual Aids
    this.arena.updateNetRipple(simDt);
    this.arena.updateEffects(rawDt);
    this.arena.updateShuttleVisual(
      this.shuttle.pos,
      this.shuttle.noseDir,
      this.shuttle.spinAngle,
      !this.isShowcaseDrill(),
      this.showLandingAid && this.shuttle.active && this.phase !== 'MENU_DEMO',
      this.phase === 'SERVING',
      this.shuttle.vel.length()
    );

    if (this.showLandingAid && this.shuttle.active && this.phase !== 'MENU_DEMO') {
      const pred = this.shuttle.predictTrajectory();
      const onPlayerSide = pred.landingZ > 0 && this.shuttle.vel.z > 0.1;
      if (onPlayerSide) {
        const displayPt = this.incomingOptimalPoint ?? pred.points[pred.points.length - 1];
        const showRing = !this.usesPreselect() && this.match.mode !== 'tutorial';
        const deltaSec = showRing ? this.getSignedTimeToOptimal(pred) : null;
        this.arena.setLandingAid(true, displayPt.x, displayPt.z, true, pred.points, deltaSec);
      } else {
        this.arena.setLandingAid(true, pred.landingX, pred.landingZ, false, pred.points, null);
      }
    } else {
      this.arena.setLandingAid(false, 0, 0, true, undefined, null);
    }

    // Decoupled aim target marker on opponent court during active play (excluding showcase)
    if (this.phase === 'RALLY' && !this.isShowcaseDrill()) {
      const aimX = THREE.MathUtils.clamp(this.input.aimTargetX * (COURT.SINGLES_HALF_WIDTH - 0.15), -2.5, 2.5);
      const aimZ = THREE.MathUtils.clamp(-3.65 + this.input.aimTargetZ * 2.75, -6.5, -0.7);
      this.arena.setAimMarker(true, aimX, aimZ);
    } else {
      this.arena.setAimMarker(false, 0, 0);
    }

    const jumpOffset = Math.max(0, this.playerRig.pelvis.position.y - this.playerRig.hipOffsetY);
    this.playerRig.root.updateMatrixWorld(true);
    this.cameraRig.update(
      rawDt,
      this.playerPos,
      this.shuttle.pos,
      this.phase === 'MENU_DEMO',
      jumpOffset,
      this.playerRig.getHeadWorldPos(this.tmpHeadPos)
    );
    if (this.playerRig.isFirstPersonMode()) {
      this.playerRig.enforceFirstPersonArmsInFront(this.cameraRig.camera);
    }
    this.arena.render(this.cameraRig.camera);

    // Throttled HUD updates (~20Hz)
    this.uiTickAccum += rawDt;
    if (this.uiTickAccum >= 0.05) {
      this.uiTickAccum = 0;
      let timingPct: number | null = null;
      if (this.phase === 'RALLY' && this.shuttle.active && this.shuttle.vel.z > 0.2 && this.shuttle.pos.z > 0) {
        const d = Math.hypot(this.shuttle.pos.x - this.playerPos.x, this.shuttle.pos.z - this.playerPos.z);
        if (d < 2.6) {
          timingPct = THREE.MathUtils.clamp(1 - d / 2.2, 0, 1);
        }
      }
      this.callbacks.onStaminaUpdate?.(this.playerStamina, this.splitStepCooldown <= 0, timingPct);
    }

    if (
      this.phase === 'RALLY' &&
      this.match.mode !== 'tutorial' &&
      this.match.mode !== 'training' &&
      this.match.mode !== 'online'
    ) {
      this.replay.recordFrame(simDt, {
        shuttlePos: [this.shuttle.pos.x, this.shuttle.pos.y, this.shuttle.pos.z],
        shuttleActive: this.shuttle.active,
        shuttleNose: [this.shuttle.noseDir.x, this.shuttle.noseDir.y, this.shuttle.noseDir.z],
        playerPos: [this.playerPos.x, this.playerPos.y, this.playerPos.z],
        playerAction: this.lastReplayPlayerAction,
        aiPos: [this.aiPos.x, this.aiPos.y, this.aiPos.z],
        aiAction: this.lastReplayAiAction,
        partnerPos:
          this.match.discipline === 'doubles'
            ? [this.partnerPos.x, this.partnerPos.y, this.partnerPos.z]
            : undefined,
        aiPartnerPos:
          this.match.discipline === 'doubles'
            ? [this.aiPartnerPos.x, this.aiPartnerPos.y, this.aiPartnerPos.z]
            : undefined,
      });
      this.lastReplayPlayerAction = null;
      this.lastReplayAiAction = null;
    }
  };

  private updateTutorialLoop(dt: number): void {
    this.input.update(dt);

    if (this.tutorialStep === 1) {
      if (this.tutorialStage === 'WAIT_ACTION') {
        const moved = Math.hypot(
          this.input.aimTargetX - this.tutorialAimOriginX,
          this.input.aimTargetZ - this.tutorialAimOriginZ
        );
        const reachedCorner =
          moved >= 0.42 &&
          (Math.abs(this.input.aimTargetX) >= 0.35 || this.input.aimTargetZ <= -0.25);
        if (reachedCorner) {
          this.tutorialRetryNotice = '✅ 落點設定成功！';
          this.emitTutorialState();
          this.tutorialStage = 'AFTER_SHOT';
          this.tutorialTimer = 0.65;
        }
      } else if (this.tutorialStage === 'AFTER_SHOT') {
        this.tutorialTimer -= dt;
        if (this.tutorialTimer <= 0) {
          this.beginTutorialStep(2);
        }
      }
      return;
    }

    if (this.tutorialStage === 'WAIT_ACTION') {
      const ev = this.input.consumeQueuedShot(700);
      const charge = this.input.getChargeState();
      if (this.tutorialStep === 4) {
        this.updatePlayerCharge();
      }

      if (this.tutorialStep === 2) {
        if (ev) {
          if (ev.intent === 'clear') {
            this.preselected = { intent: 'clear', jump: false };
            this.tutorialRetryNotice = '✅ 已預選高遠！看角色自動跑位揮拍...';
            this.emitTutorialState();
          } else {
            this.tutorialRetryNotice = '試試點「高遠」先預選球種！';
            this.emitTutorialState();
          }
        }
      } else if (this.tutorialStep === 3) {
        if (ev && ev.intent !== 'clear') {
          this.preselected = { intent: ev.intent, jump: ev.jumpSmashRequested };
          this.tutorialSwitchedShot = true;
          this.tutorialRetryNotice = '✅ 切換球種成功！等角色自動出手...';
          this.emitTutorialState();
        } else if (charge && charge.heldMs >= 130) {
          this.preselected = { intent: 'attack', jump: true };
          this.tutorialSwitchedShot = true;
          this.tutorialRetryNotice = '✅ 已改選跳殺！等角色自動出手...';
          this.emitTutorialState();
        } else if (ev && ev.intent === 'clear') {
          this.tutorialRetryNotice = '目前已經是高遠，改點「劈吊」或「平抽」切換！';
          this.emitTutorialState();
        }
      } else if (this.tutorialStep === 4) {
        if ((charge && charge.heldMs >= 130) || (ev && ev.intent === 'attack' && ev.jumpSmashRequested)) {
          this.preselected = { intent: 'attack', jump: true };
          this.tutorialRetryNotice = '✅ 已預選跳殺！準備起跳重扣...';
          this.emitTutorialState();
        } else if (ev && (ev.intent !== 'attack' || !ev.jumpSmashRequested)) {
          this.tutorialRetryNotice = '長按「殺球」不放約 0.15 秒即可預選跳殺！';
          this.emitTutorialState();
        }
      }

      const readyToStrike =
        (this.tutorialStep === 2 && this.preselected?.intent === 'clear') ||
        (this.tutorialStep === 3 && this.tutorialSwitchedShot && this.preselected !== null) ||
        (this.tutorialStep === 4 && this.preselected?.intent === 'attack' && this.preselected.jump);

      if (readyToStrike) {
        this.tutorialFrozen = false;
      } else if (this.shuttle.active && this.shuttle.pos.z >= 2.2) {
        // Gently pause in mid-air while waiting for preselection so player has all the time needed
        this.tutorialFrozen = true;
        return;
      }

      const stepDt = readyToStrike ? dt : dt * 0.58;
      this.shuttle.update(stepDt);
      this.syncIncomingOptimalPlan(stepDt);
      this.ai.updateMovement(stepDt, this.aiPos, this.aiVel, this.shuttle, 'ai', 100);

      const caps = computeDerivedCaps(this.careerData.stats, this.careerData.fatigue);
      const speed = caps.maxSpeed;
      const pred = this.shuttle.predictTrajectory();
      const plan = InterceptPlanner.planIntercept('player', this.playerPos, speed, pred);
      const targetX = this.swing ? this.swing.point.x - 0.30 : plan.point.x;
      const targetZ = this.swing ? this.swing.point.z + 0.22 : (this.tutorialStep === 4 ? 3.65 : 4.30);
      this.playerPos.x = THREE.MathUtils.lerp(this.playerPos.x, targetX, Math.min(1, stepDt * 7));
      this.playerPos.z = THREE.MathUtils.lerp(this.playerPos.z, targetZ, Math.min(1, stepDt * 7));

      if (!readyToStrike || !this.preselected || !this.shuttle.active) return;

      const pre = this.preselected;
      const resolve = (pos: THREE.Vector3) =>
        ShotSystem.resolveShot({
          actor: 'player',
          actorPos: this.playerPos,
          shuttlePos: pos,
          shuttleVel: this.shuttle.vel,
          intent: pre.intent,
          jumpSmashRequested: pre.jump,
          aimTargetX: this.input.aimTargetX,
          aimTargetZ: this.input.aimTargetZ,
          stamina: 100,
          stats: this.careerData.stats,
          fatigue: 0,
          physics: this.shuttle,
        });

      if (this.swing) {
        this.swing.t -= stepDt;
        if (this.swing.t > stepDt * 0.5) return;
        this.swing = null;
        this.applyShot('player', resolve(this.shuttle.pos));
        this.preselected = null;
        this.sincePlayerHit = 0;
        this.tutorialFrozen = false;
        this.tutorialRetryNotice =
          this.tutorialStep === 2
            ? '✅ 高遠球自動擊出！'
            : this.tutorialStep === 3
              ? '✅ 臨場改球成功！'
              : '✅ 霸氣跳殺！即將開始 7 分實戰！';
        this.emitTutorialState();
        this.tutorialStage = 'AFTER_SHOT';
        this.tutorialTimer = this.tutorialStep === 4 ? 1.0 : 0.85;
        return;
      }

      const lead = plan.zone === 'overhead' ? 0.26 : 0.2;
      if (plan.timeToImpact <= lead) {
        this.swing = { t: plan.timeToImpact, point: plan.point.clone() };
        this.playerAnim.swingToContact(resolve(plan.point).animName, plan.timeToImpact, plan.point);
      }
      return;
    }

    if (this.tutorialStage === 'AFTER_SHOT') {
      this.shuttle.update(dt);
      this.ai.updateMovement(dt, this.aiPos, this.aiVel, this.shuttle, 'ai', 100);
      this.tutorialTimer -= dt;
      if (this.tutorialTimer <= 0) {
        if (this.tutorialStep === 2) {
          this.beginTutorialStep(3);
        } else if (this.tutorialStep === 3) {
          this.beginTutorialStep(4);
        } else if (this.tutorialStep === 4) {
          this.careerData.tutorialCompleted = true;
          this.saveManager.save(this.careerData);
          this.tutorialStep = 0;
          this.tutorialFrozen = false;
          this.callbacks.onTutorialUpdate?.(null);
          this.startGame('quick7', 'amateur');
        }
      }
    }
  }

  private tryAIDive(reachRadius: number, reachable: boolean, pred: ReturnType<ShuttlePhysics['predictTrajectory']>): boolean {
    if (this.aiDiveEvaluatedShotId === this.shotCounter || this.shuttle.pos.z >= -0.6 || !this.landsInForDive(pred)) return false;
    const distAI = Math.hypot(this.shuttle.pos.x - this.aiPos.x, this.shuttle.pos.z - this.aiPos.z);
    if (
      !ShotSystem.shouldTriggerDivingSave({
        reachable,
        distToShuttle: distAI,
        reachRadius,
        shuttleY: this.shuttle.pos.y,
        shuttleVelY: this.shuttle.vel.y,
        timeToFloor: Math.max(0.05, pred.flightTime),
        stamina: this.aiStamina,
        recoveryTimer: this.aiDiveRecoveryTimer,
        cooldown: this.aiDiveCooldown,
        runSpeed: computeDerivedCaps(this.ai.getEffectiveStats(), 0).maxSpeed * computeStaminaSpeedFactor(this.aiStamina),
      })
    ) return false;
    this.aiDiveEvaluatedShotId = this.shotCounter;
    if (Math.random() >= ShotSystem.AI_DIVE_PROBABILITY[this.ai.difficulty]) return false;
    this.triggerDivingSave('ai', reachRadius);
    return true;
  }

  private updateAISwingToContact(dt: number): void {
    if (
      this.shuttle.active &&
      this.shuttle.lastHitter === 'player' &&
      this.shuttle.vel.z >= -0.2 &&
      this.ai.hasReacted() &&
      this.aiDiveRecoveryTimer <= 0
    ) {
      // Shuttle dropping almost vertically on the AI side: still a dive candidate.
      this.aiSwing = null;
      const aiCaps = computeDerivedCaps(this.ai.getEffectiveStats(), 0);
      const sp = aiCaps.maxSpeed * computeStaminaSpeedFactor(this.aiStamina);
      const pr = this.shuttle.predictTrajectory();
      this.tryAIDive(aiCaps.reachRadius, InterceptPlanner.planIntercept('ai', this.aiPos, sp, pr).reachable, pr);
      return;
    }
    if (!this.shuttle.active || this.shuttle.vel.z >= -0.2 || this.shuttle.lastHitter !== 'player') {
      this.aiSwing = null;
      return;
    }

    const aiStats = this.ai.getEffectiveStats();
    const caps = computeDerivedCaps(aiStats, 0);

    if (this.aiSwing && this.shuttle.vel.y < 0 && this.ai.hasReacted() && this.aiDiveRecoveryTimer <= 0) {
      const sp = caps.maxSpeed * computeStaminaSpeedFactor(this.aiStamina);
      const pr = this.shuttle.predictTrajectory();
      if (this.tryAIDive(caps.reachRadius, InterceptPlanner.planIntercept('ai', this.aiPos, sp, pr).reachable, pr)) {
        this.aiSwing = null;
        return;
      }
    }
    if (this.aiSwing) {
      this.aiSwing.t -= dt;
      if (this.aiSwing.t > dt * 0.5) return;
      const pending = this.aiSwing;
      this.aiSwing = null;
      const d = Math.hypot(this.shuttle.pos.x - this.aiPos.x, this.shuttle.pos.z - this.aiPos.z);
      if (d <= caps.reachRadius && this.shuttle.pos.y >= 0.22 && this.shuttle.pos.y <= 2.95 && this.shuttle.pos.z < -0.25) {
        const aiShot = this.ai.executePreparedStrike({
          aiPos: this.aiPos,
          opponentPos: this.playerPos,
          shuttle: this.shuttle,
          stamina: this.aiStamina,
          choice: pending.choice,
          actor: 'ai',
          rallyHits: this.match.rallyHits,
          clutchState: this.match.getPointStatus() ?? 'NORMAL',
        });
        this.applyShot('ai', aiShot);
      }
      return;
    }

    if (!this.ai.hasReacted() || this.aiDiveRecoveryTimer > 0) return;
    const speed = caps.maxSpeed * computeStaminaSpeedFactor(this.aiStamina);
    const pred = this.shuttle.predictTrajectory();
    const plan = InterceptPlanner.planIntercept('ai', this.aiPos, speed, pred);

    if (this.tryAIDive(caps.reachRadius, plan.reachable, pred)) return;

    const lead = plan.zone === 'overhead' ? 0.32 : 0.20;
    if (plan.timeToImpact > lead || !plan.reachable) return;

    const choice = this.ai.chooseTacticalShot({
      aiPos: this.aiPos,
      opponentPos: this.playerPos,
      shuttlePos: plan.point,
      stamina: this.aiStamina,
      rallyHits: this.match.rallyHits,
      clutchState: this.match.getPointStatus() ?? 'NORMAL',
    });
    const preview = ShotSystem.resolveShot({
      actor: 'ai',
      actorPos: this.aiPos,
      shuttlePos: plan.point,
      shuttleVel: this.shuttle.vel,
      intent: choice.intent,
      jumpSmashRequested: choice.jumpSmash,
      aimTargetX: choice.aimX,
      aimTargetZ: choice.aimZ,
      stamina: this.aiStamina,
      stats: aiStats,
      physics: this.shuttle,
    });
    this.ai.windupTriggeredForShot = true;
    this.aiSwing = { t: plan.timeToImpact, point: plan.point.clone(), choice };
    this.aiAnim.swingToContact(preview.animName, plan.timeToImpact, plan.point);
    if (this.phase !== 'MENU_DEMO') {
      this.sound.playSwingWhoosh(preview.shotType, {
        actor: 'ai',
        worldX: plan.point.x,
        worldZ: plan.point.z,
        listenerX: this.playerPos.x,
        listenerZ: this.playerPos.z,
      });
    }
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
  }
}
