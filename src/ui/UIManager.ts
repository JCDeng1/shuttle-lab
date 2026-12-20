import { COURT, MatchDiscipline, SHOT_LABELS_ZH } from '../constants/court';
import {
  FictionalRegion,
  PLAYER_REGION,
  RIVALS,
  RadarStats,
  STAT_CAP,
} from '../game/AthleteProfile';
import {
  AllocatableStatKey,
  BODY_TYPES,
  BodyTypeId,
  CAREER_TIERS,
  CareerTierId,
  DEFAULT_APPEARANCE,
  DominantHand,
  HAIR_COLORS,
  HAIR_STYLE_NAMES,
  PlayerAppearance,
  SKIN_TONES,
  allocateCareerStat,
  createDefaultCareerProgress,
  xpRequiredForLevel,
} from '../game/CareerSystem';
import type { HairStyle } from '../character/AthleticMeshBuilder';
import {
  COSMETIC_CATEGORY_LABELS,
  COSMETIC_ITEMS,
  CosmeticCategory,
  DEFAULT_OWNED_COSMETICS,
} from '../game/CosmeticShop';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_CATEGORY_LABELS,
  AchievementCategory,
  AchievementDef,
  countUnlockedAchievements,
  getAchievementIconSvg,
} from '../game/AchievementSystem';
import {
  createDefaultAdaptiveDifficulty,
  formatAdaptiveStatusZh,
} from '../game/AdaptiveDifficulty';
import {
  formatShareCardSummary,
  renderShareCardCanvas,
} from './ShareCardGenerator';
import { getNextPlayerMatch, getRoundLabelZh } from '../game/TournamentSystem';
import { DOUBLES_PLAYER_LABELS_ZH } from '../game/DoublesRules';
import { computeWorldRankings } from '../game/WorldRankings';
import { AIDifficulty } from '../game/BadmintonAI';
import { HawkEyeVerdict } from '../game/HawkEyeSystem';
import {
  DoublesCalloutState,
  GameEngine,
  HighlightReplayOverlayInfo,
  MatchIntroData,
  PointBannerEvent,
  TelemetryEvent,
  TutorialUIState,
} from '../game/GameEngine';
import { ControlScheme, ShotIntent } from '../game/InputController';
import { DRILL_LABELS_ZH, GameMode, SetSummary, TrainingDrill, analyzeMatchLosses } from '../game/MatchManager';
import {
  FEEDER_PATTERN_LABELS,
  FEEDER_SPEED_LABELS,
  FeederPattern,
  FeederSpeed,
  TrainingHudState,
  createDefaultTrainingRecords,
} from '../game/TrainingSystem';
import { exportSaveJson } from '../storage/SaveManager';
import {
  DEFAULT_ONLINE_SERVER_URL,
  OnlineMatchConfig,
  RoomStatePayload,
  isValidRoomCode,
  normalizeRoomCode,
} from '../network/OnlineProtocol';
import { ARENA_LIGHTING_MODES, ARENA_THEMES, ArenaLightingMode, ArenaThemeId } from '../scene/ArenaScene';
import { CAMERA_PRESET_LABELS } from '../scene/CameraRig';
import { GraphicsQualitySetting, QUALITY_PRESETS } from '../scene/QualityManager';

export class UIManager {
  private root: HTMLElement;
  private engine: GameEngine;

  // Selections in start menu
  private selectedMode: GameMode = 'pro21';
  private selectedPoints: 7 | 11 | 15 | 21 = 21;
  private selectedBestOf: 1 | 3 = 3;
  private selectedDiscipline: MatchDiscipline = 'singles';
  private selectedTourneyDiscipline: MatchDiscipline = 'singles';
  private selectedArena: ArenaThemeId = 'shuttle_lab_arena';
  private selectedDiff: AIDifficulty = 'club';
  private selectedDrill: TrainingDrill = 'mixed';
  private selectedScheme: ControlScheme;
  private selectedAssist: boolean;
  private rankingsFilter: 'top20' | 'near' | 'all' = 'near';
  private shopCategory: CosmeticCategory = 'jersey';
  private onlinePoints: 11 | 15 | 21 = 11;
  private onlineBestOf: 1 | 3 = 1;
  private onlineReady = false;
  private onlineStatusMsg = '';
  private onlineCountdownTimer: number | null = null;
  private onlinePingBadgeEl!: HTMLElement;
  private onlineReconnectBannerEl!: HTMLElement;
  private trainingHudCardEl!: HTMLElement;
  private selectedFeederPattern: FeederPattern = 'clear';
  private selectedFeederSpeed: FeederSpeed = 'normal';
  private careerGuideModalEl!: HTMLElement;
  private careerGuideStep: 1 | 2 | 3 = 1;

  // Cached DOM references
  private scoreboardEl!: HTMLElement;
  private modeLabelEl!: HTMLElement;
  private rallyCountEl!: HTMLElement;
  private pSetsEl!: HTMLElement;
  private aSetsEl!: HTMLElement;
  private pScoreEl!: HTMLElement;
  private aScoreEl!: HTMLElement;
  private pServeDot!: HTMLElement;
  private aServeDot!: HTMLElement;
  private playerLabelEl!: HTMLElement;
  private rivalLabelEl!: HTMLElement;
  private pointStatusBadgeEl!: HTMLElement;
  private pRegionBarEl!: HTMLElement;
  private aRegionBarEl!: HTMLElement;
  private lastPlayerScore = 0;
  private lastAiScore = 0;

  private telemetryEl!: HTMLElement;
  private telemetrySpeedEl!: HTMLElement;
  private telemetryShotEl!: HTMLElement;
  private telemetryGradeEl!: HTMLElement;

  private bannerEl!: HTMLElement;
  private bannerTitleEl!: HTMLElement;
  private bannerSubEl!: HTMLElement;
  private servePromptEl!: HTMLElement;

  private staminaFillEl!: HTMLElement;
  private staminaPctEl!: HTMLElement;
  private splitStatusEl!: HTMLElement;
  private telemetryDiagEl!: HTMLElement;

  private menuModalEl!: HTMLElement;
  private pauseModalEl!: HTMLElement;
  private analyticsModalEl!: HTMLElement;
  private labToolbarEl!: HTMLElement;
  private controlsCardEl!: HTMLElement;
  private touchControlsEl!: HTMLElement;

  private camBtnEl!: HTMLButtonElement;
  private settingsModalEl!: HTMLElement;
  private settingCamBtnEl!: HTMLButtonElement;
  private settingFpBtnEl!: HTMLButtonElement;
  private settingTouchBtnEl!: HTMLButtonElement;
  private settingJoystickBtnEl!: HTMLButtonElement;
  private settingAssistBtnEl!: HTMLButtonElement;
  private settingAidBtnEl!: HTMLButtonElement;
  private settingHapticsBtnEl!: HTMLButtonElement;
  private settingFxBtnEl!: HTMLButtonElement;
  private settingSoundBtnEl!: HTMLButtonElement;
  private settingMasterVolEl!: HTMLInputElement;
  private settingSfxVolEl!: HTMLInputElement;
  private settingCrowdVolEl!: HTMLInputElement;
  private settingUmpireVolEl!: HTMLInputElement;
  private settingShoutVolEl!: HTMLInputElement;
  private settingBgmVolEl!: HTMLInputElement;
  private settingSynthBgmBtnEl!: HTMLButtonElement;
  private settingCommentaryBtnEl!: HTMLButtonElement;
  private settingCommentarySubBtnEl!: HTMLButtonElement;
  private settingCommentaryVolEl!: HTMLInputElement;
  private settingCommentaryValEl!: HTMLElement;
  private commentarySubtitleEl!: HTMLElement;
  private commentaryTimeout: number | null = null;
  private settingMasterValEl!: HTMLElement;
  private settingSfxValEl!: HTMLElement;
  private settingCrowdValEl!: HTMLElement;
  private settingUmpireValEl!: HTMLElement;
  private settingShoutValEl!: HTMLElement;
  private settingBgmValEl!: HTMLElement;
  private menuAssistBtnEl!: HTMLButtonElement;
  private orbitBtnEl!: HTMLButtonElement;
  private slowMoSelectEl!: HTMLSelectElement;
  private touchMinimapEl!: HTMLElement;
  private minimapCanvasEl!: HTMLCanvasElement;
  private minimapLegendEl!: HTMLElement;
  private minimapLegendTimer: number | null = null;
  private hawkEyeSkipEl!: HTMLElement;
  private replayOverlayEl!: HTMLElement;
  private replayTitleEl!: HTMLElement;
  private replayDetailEl!: HTMLElement;
  private replayProgressBarEl!: HTMLElement;
  private touchJoystickEl!: HTMLElement;
  private touchSplitBtnEl!: HTMLElement;
  private doublesHudBarEl!: HTMLElement;
  private doublesOwnerPillEl!: HTMLElement;
  private yieldPartnerBtnEl!: HTMLButtonElement;
  private tutorialOverlayEl!: HTMLElement;
  private tutorialBadgeEl!: HTMLElement;
  private tutorialMsgEl!: HTMLElement;
  private tutorialHintEl!: HTMLElement;
  private tutorialRetryEl!: HTMLElement;
  private lineCallCardEl!: HTMLElement;
  private lineCallBadgeEl!: HTMLElement;
  private lineCallDistEl!: HTMLElement;
  private lineCallCanvasEl!: HTMLCanvasElement;
  private quickCallBadgeEl!: HTMLElement;
  private challengeBtnEl!: HTMLButtonElement;
  private matchIntroEl!: HTMLElement;
  private setBreakModalEl!: HTMLElement;
  private changeEndsBannerEl!: HTMLElement;
  private bracketModalEl!: HTMLElement;
  private changeEndsTimeout: number | null = null;
  private quickCallTimeout: number | null = null;
  private diagHeadlineEl!: HTMLElement;
  private diagAdviceEl!: HTMLElement;
  private trainWeaknessBtnEl!: HTMLButtonElement;
  private recommendedDrill: TrainingDrill | null = null;

  private bannerTimeout: number | null = null;
  private telemetryTimeout: number | null = null;
  private lineCallTimeout: number | null = null;

  constructor(root: HTMLElement, engine: GameEngine) {
    this.root = root;
    this.engine = engine;
    this.selectedDiff = engine.careerData.defaultDifficulty ?? 'amateur';
    this.selectedPoints = engine.careerData.settings.matchPoints ?? 21;
    this.selectedBestOf = engine.careerData.settings.matchBestOf ?? 3;
    this.selectedDiscipline = engine.careerData.settings.matchDiscipline ?? 'singles';
    this.selectedTourneyDiscipline = this.selectedDiscipline;
    this.selectedArena = engine.careerData.settings.arenaTheme ?? 'shuttle_lab_arena';
    this.selectedScheme = engine.careerData.settings.controlScheme;
    this.selectedAssist = engine.careerData.settings.assistFootwork;
    this.renderShell();
    this.refreshAchievementCounter();
    this.applyAccessibilityClasses();
    this.renderControlsLegend();
    this.renderCareerPanel();
    this.renderTrainingPanel();
    this.wireOnlineLobbyCallbacks();
    this.renderOnlinePanel();
    this.bindEvents();

    // Auto-open Online tab if URL contains ?room=XXXXX deep-link
    const roomParam =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('room') : null;
    if (roomParam) {
      const code = normalizeRoomCode(roomParam);
      if (isValidRoomCode(code)) {
        (this.root.querySelector('#nav-online') as HTMLElement | null)?.click();
        const inp = this.root.querySelector('#input-room-code') as HTMLInputElement | null;
        if (inp) inp.value = code;
      }
    }

    if (!this.engine.careerData.tutorialCompleted) {
      this.menuModalEl.classList.add('hidden');
      this.engine.startTutorial();
      this.syncHUDVisibility(true);
    }
  }

  private renderShell(): void {
    const camLabel = CAMERA_PRESET_LABELS[this.engine.cameraRig.preset];
    const touchActive = this.engine.input.shouldShowTouchUI();

    this.root.innerHTML = `
      <!-- Top-Left Broadcast Scoreboard -->
      <div id="scoreboard" class="scoreboard hidden">
        <div class="scoreboard-header">
          <span id="mode-label">21 分單打</span>
          <span id="rally-count">來回 0 拍</span>
        </div>
        <div id="point-status-badge" class="point-status-badge hidden">局點 GAME POINT</div>
        <div id="doubles-server-row" class="doubles-server-row hidden">發球：我方(右)</div>
        <div class="score-row">
          <div class="score-name">
            <span id="p-region-bar" class="sb-region-bar"></span>
            <span id="p-serve-dot" class="serve-dot active"></span>
            <span id="p-label-name">YOU 我方</span>
            <span id="p-court-badge" class="doubles-court-badges hidden">R</span>
          </div>
          <div class="score-nums">
            <span id="p-sets" class="set-badge">0 局</span>
            <span id="p-score" class="pts-num">0</span>
          </div>
        </div>
        <div class="score-row">
          <div class="score-name">
            <span id="a-region-bar" class="sb-region-bar"></span>
            <span id="a-serve-dot" class="serve-dot"></span>
            <span id="a-label-name">對手</span>
            <span id="a-court-badge" class="doubles-court-badges hidden">R</span>
          </div>
          <div class="score-nums">
            <span id="a-sets" class="set-badge">0 局</span>
            <span id="a-score" class="pts-num">0</span>
          </div>
        </div>
      </div>

      <!-- Training Lab Floating Toolbar -->
      <div id="lab-toolbar" class="lab-toolbar interactive hidden">
        <select id="lab-drill" class="lab-select" title="訓練與動作示範">
          <option value="mixed">實戰：全場四點拉吊</option>
          <option value="clear_smash">實戰：高遠球 / 跳殺</option>
          <option value="net_play">實戰：網前搓放對決</option>
          <option value="backhand">實戰：被動反手訓練</option>
          <option value="showcase_jump_smash">示範：剪刀腳跳殺</option>
          <option value="showcase_clear">示範：正手高遠鞭打</option>
          <option value="showcase_backhand">示範：反手高遠（高抬肘）</option>
          <option value="showcase_net_lunge">示範：網前跨步配重</option>
          <option value="showcase_around_head">示範：頭頂繞頭殺球</option>
          <option value="showcase_diving_save">示範：魚躍救球（五段動作）</option>
        </select>
        <select id="lab-slowmo" class="lab-select" title="慢動作倍速">
          <option value="1">1.0x 原速</option>
          <option value="0.5">0.5x 動作觀察</option>
          <option value="0.25">0.25x 極慢剖析</option>
        </select>
        <button id="btn-orbit" class="icon-btn">🎥 360° 環繞觀察</button>
      </div>

      <!-- Top-Right Settings Entry & Pause + Shot Telemetry -->
      <div class="telemetry-stack interactive">
        <div class="quick-actions">
          <div id="online-ping-badge" class="online-ping-badge hidden">🌐 --ms</div>
          <button id="btn-settings" class="icon-btn" title="設定">⚙ 設定</button>
          <button id="btn-pause" class="icon-btn hidden" title="暫停 (P)">⏸</button>
        </div>
        <div id="telemetry-pill" class="telemetry-pill hidden" style="flex-direction:column;align-items:flex-end;gap:3px;">
          <div style="display:flex;align-items:center;gap:10px;">
            <span id="tel-speed" class="speed-val">312 km/h</span>
            <span id="tel-shot" style="font-size:13px;font-weight:700;">跳殺</span>
            <span id="tel-grade" class="grade-tag">PERFECT</span>
          </div>
          <div id="tel-diag" style="font-size:11px;color:#fde047;display:none;"></div>
        </div>
        <div id="quick-call-badge" class="quick-call-badge hidden">IN</div>
        <div id="line-call-card" class="line-call-card hidden">
          <div class="line-call-head">
            <span id="line-call-badge" class="lc-badge in">界內 IN</span>
            <span id="line-call-dist" class="lc-dist">2.4 cm</span>
          </div>
          <canvas id="line-call-canvas" width="132" height="64"></canvas>
        </div>
        <button id="btn-challenge" class="btn-challenge interactive hidden">🦅 挑戰（剩 2 次）</button>
      </div>

      <!-- Center Point / Hawk-Eye Banner -->
      <div id="center-banner" class="center-banner hidden">
        <h2 id="banner-title"></h2>
        <p id="banner-sub"></p>
      </div>

      <!-- Interactive 4-Step First-Open Tutorial Bar -->
      <div id="tutorial-overlay" class="tutorial-overlay interactive hidden">
        <div class="tutorial-top-row">
          <span id="tut-badge" class="tut-badge">教學 1 / 4</span>
          <button id="btn-skip-tutorial" class="tut-skip-btn">跳過教學</button>
        </div>
        <div id="tut-msg" class="tut-msg">先把落點拉到對手後場角落</div>
        <div id="tut-hint" class="tut-hint">👆 拖曳左下小地圖角落</div>
        <div id="tut-retry" class="tut-retry hidden"></div>
      </div>

      <!-- Single-line Commentary Subtitle (top center, auto-fades ~2s) -->
      <div id="commentary-subtitle" class="commentary-subtitle hidden"></div>

      <div id="serve-prompt" class="serve-prompt faded">
        發球準備中：按 <b>滑鼠左鍵</b> 發貼網短球，或 <b>右鍵</b> 發後場高遠球
      </div>

      <!-- Tap-to-skip overlay during suspenseful Hawk-Eye slow-zoom replay -->
      <div id="hawkeye-skip-overlay" class="hawkeye-skip-overlay interactive hidden">
        <div class="hawkeye-skip-pill">鷹眼慢動作重播・點一下跳過</div>
      </div>

      <!-- Round 16: Automatic Lightweight Cinematic Highlight Replay Overlay -->
      <div id="replay-overlay" class="replay-overlay hidden">
        <div class="replay-top-row">
          <div class="replay-badge">
            <span class="replay-dot"></span>
            <span id="replay-title">精彩重播</span>
            <span id="replay-detail" class="replay-detail"></span>
          </div>
          <button id="btn-skip-replay" class="replay-skip-btn interactive" type="button">⏭ 跳過重播</button>
        </div>
        <div class="replay-progress-track">
          <div id="replay-progress-fill" class="replay-progress-fill" style="width:0%"></div>
        </div>
      </div>

      <!-- Broadcast 3s Match Intro Overlay (Skippable) -->
      <div id="match-intro-overlay" class="match-intro-overlay interactive hidden">
        <div class="match-intro-inner">
          <div class="intro-header">
            <div id="intro-tournament" class="intro-tournament">Shuttle Lab Open</div>
            <div id="intro-arena" class="intro-arena">Shuttle Lab Arena · Court 1</div>
            <div id="intro-format" class="intro-format"></div>
          </div>
          <div class="intro-cards-row">
            <div id="intro-card-player" class="intro-player-card"></div>
            <div class="intro-vs">VS</div>
            <div id="intro-card-opponent" class="intro-player-card"></div>
          </div>
          <div class="intro-skip-hint">點一下畫面跳過開場介紹</div>
        </div>
      </div>

      <!-- Doubles Shot Ownership Callout & Yield-to-Partner Toggle -->
      <div id="doubles-hud-bar" class="doubles-hud-bar hidden">
        <div id="doubles-owner-pill" class="doubles-owner-pill">👤 你接</div>
        <button id="btn-yield-partner" class="yield-partner-btn interactive" type="button">🤝 讓隊友接</button>
      </div>

      <!-- Bottom-Left Stamina & Split-Step Card (Timing Ring is now diegetic on court!) -->
      <div id="chosen-shot" class="chosen-shot hidden"></div>
      <div id="player-status" class="player-status hidden">
        <div class="status-card">
          <div class="bar-label">
            <span>體力與重心穩定</span>
            <span id="stamina-pct">100%</span>
          </div>
          <div class="bar-track">
            <div id="stamina-fill" class="bar-fill" style="width:100%"></div>
          </div>
          <div class="status-hint-row" style="margin-top:5px;display:flex;justify-content:space-between;gap:8px;font-size:11px;">
            <span id="stamina-mode-hint" style="color:var(--text-muted);">先選球種・自動揮拍</span>
            <span id="split-status" style="color:#38bdf8;font-weight:700;">啟動步就緒</span>
          </div>
        </div>
      </div>

      <!-- Bottom-Right Controls Legend -->
      <div id="controls-card" class="controls-card hidden"></div>

      <!-- Mobile / Tablet Ergonomic Touch Controls (Minimap Aim + Auto-Footwork default; Optional Joystick) -->
      <div id="touch-controls" class="touch-controls hidden">
        <div id="touch-minimap" class="touch-minimap">
          <div id="minimap-legend" class="minimap-legend hidden">🔴 對手　🎯 落點</div>
          <canvas id="minimap-canvas" width="136" height="156"></canvas>
        </div>
        <button id="touch-split-btn" class="touch-split-btn hidden">⚡ 啟動步</button>
        <div id="touch-joystick" class="touch-joystick hidden">
          <div id="touch-knob" class="touch-knob"></div>
        </div>
        <div class="touch-arc-pad">
          <button class="touch-shot-btn attack" data-intent="attack">殺球<br/><small>長按跳殺</small></button>
          <button class="touch-shot-btn clear" data-intent="clear">高遠<br/><small>挑球</small></button>
          <button class="touch-shot-btn finesse" data-intent="finesse">劈吊<br/><small>搓網</small></button>
          <button class="touch-shot-btn drive" data-intent="drive">平抽<br/><small>變線</small></button>
        </div>
      </div>

      <!-- Round 16: Achievement Unlock Toast -->
      <div id="achievement-toast" class="achievement-toast hidden">
        <div id="ach-toast-icon" class="ach-toast-icon"></div>
        <div class="ach-toast-text">
          <div class="ach-toast-kicker">🏆 成就解鎖</div>
          <div id="ach-toast-title" class="ach-toast-title"></div>
        </div>
      </div>

      <!-- Round 16: Achievements Page Modal -->
      <div id="achievements-modal" class="modal-backdrop interactive hidden" style="z-index:112;">
        <div class="modal-card achievements-modal-card">
          <div class="ach-modal-head">
            <div>
              <h2 style="margin:0;font-size:19px;">🏆 成就徽章</h2>
              <div id="ach-summary-text" class="ach-summary-text">0 / 30 已解鎖</div>
            </div>
            <button id="btn-ach-close" class="seg-btn" style="padding:6px 12px;" type="button">✕</button>
          </div>
          <div class="ach-filter-row" id="ach-filter-row">
            ${(['all', 'stroke', 'rally', 'match', 'career', 'modes'] as const)
              .map(
                (cat) =>
                  `<button type="button" class="ach-filter-btn ${cat === 'all' ? 'active' : ''}" data-ach-cat="${cat}">${ACHIEVEMENT_CATEGORY_LABELS[cat]}</button>`
              )
              .join('')}
          </div>
          <div id="ach-grid" class="ach-grid"></div>
        </div>
      </div>

      <!-- Start Menu Modal over Live 3D Badminton Arena -->
      <div id="menu-modal" class="modal-backdrop interactive">
        <div class="modal-card menu-modal-card">
          <div class="menu-header-bar">
            <div>
              <div class="brand-eyebrow">SHUTTLE LAB • 3D BADMINTON</div>
              <h1 class="modal-title">真實羽毛球競技場</h1>
            </div>
            <button id="btn-open-achievements" class="ach-launch-btn" type="button">🏆 <span id="ach-btn-count">0/30</span></button>
          </div>

          <div class="menu-hub-nav">
            <button id="nav-quick" class="hub-btn active" type="button">⚡ 快速比賽</button>
            <button id="nav-career" class="hub-btn" type="button">🏆 生涯</button>
            <button id="nav-tournament" class="hub-btn" type="button">🗓 錦標賽</button>
            <button id="nav-training" class="hub-btn" type="button">🎯 訓練</button>
            <button id="nav-online" class="hub-btn" type="button">🌐 聯機</button>
            <button id="nav-settings" class="hub-btn" type="button">⚙ 設定</button>
          </div>

          <div class="menu-scroll-area">
            <!-- Panel 1: Quick Match Setup -->
            <div id="tab-play-panel">
              <div class="option-group" id="format-group">
                <span class="option-label">賽制設定（每局分數／局數）</span>
                <div class="segmented" id="points-seg" style="grid-template-columns:repeat(3,1fr);">
                  <button class="seg-btn ${this.selectedPoints === 11 ? 'selected' : ''}" data-points="11">11 分</button>
                  <button class="seg-btn ${this.selectedPoints === 15 ? 'selected' : ''}" data-points="15">15 分</button>
                  <button class="seg-btn ${this.selectedPoints === 21 ? 'selected' : ''}" data-points="21">21 分</button>
                </div>
                <div class="segmented" id="bestof-seg" style="grid-template-columns:1fr 1fr;margin-top:6px;">
                  <button class="seg-btn ${this.selectedBestOf === 1 ? 'selected' : ''}" data-bestof="1">一局決勝</button>
                  <button class="seg-btn ${this.selectedBestOf === 3 ? 'selected' : ''}" data-bestof="3">三戰兩勝</button>
                </div>
                <div class="segmented" id="discipline-seg" style="grid-template-columns:1fr 1fr;margin-top:6px;">
                  <button class="seg-btn ${this.selectedDiscipline === 'singles' ? 'selected' : ''}" data-discipline="singles">單打 1v1</button>
                  <button class="seg-btn ${this.selectedDiscipline === 'doubles' ? 'selected' : ''}" data-discipline="doubles">雙打 2v2</button>
                </div>
              </div>

              <div class="option-group" id="arena-group">
                <span class="option-label">比賽場館與燈光（即時預覽）</span>
                <div class="segmented" id="arena-seg" style="grid-template-columns:repeat(3,1fr);">
                  ${(Object.values(ARENA_THEMES)).map(
                    (t) =>
                      `<button class="seg-btn ${this.selectedArena === t.id ? 'selected' : ''}" data-arena="${t.id}">${t.nameZh}</button>`
                  ).join('')}
                </div>
                <div class="segmented" id="lighting-seg" style="grid-template-columns:1fr 1fr;margin-top:6px;">
                  ${(Object.keys(ARENA_LIGHTING_MODES) as ArenaLightingMode[]).map(
                    (m) =>
                      `<button class="seg-btn ${(this.engine.careerData.settings.lightingMode ?? 'evening') === m ? 'selected' : ''}" data-lighting="${m}">${ARENA_LIGHTING_MODES[m].nameZh}</button>`
                  ).join('')}
                </div>
              </div>

              <div class="option-group" id="diff-group">
                <span class="option-label">AI 反應強度（與玩家相同移速與反手物理上限）</span>
                <div class="segmented" id="diff-seg">
                  <button class="seg-btn ${this.selectedDiff === 'amateur' ? 'selected' : ''}" data-diff="amateur">業餘新手</button>
                  <button class="seg-btn ${this.selectedDiff === 'club' ? 'selected' : ''}" data-diff="club">球館進階</button>
                  <button class="seg-btn ${this.selectedDiff === 'pro' ? 'selected' : ''}" data-diff="pro">職業聯賽</button>
                </div>
                <div class="adaptive-diff-row">
                  <button id="btn-adaptive-diff" class="seg-btn ${this.engine.careerData.adaptiveDifficulty?.enabled ? 'selected' : ''}" type="button">
                    🎯 自適應難度：${this.engine.careerData.adaptiveDifficulty?.enabled ? '開' : '關'}
                  </button>
                  <div id="adaptive-diff-hint" class="adaptive-diff-hint">${formatAdaptiveStatusZh(this.engine.careerData.adaptiveDifficulty)}</div>
                </div>
              </div>

              <div class="option-group" id="rival-style-group">
                <span class="option-label">對手打法（6 種原創球風）</span>
                <div class="segmented" id="rival-style-seg" style="grid-template-columns:repeat(3,1fr);">
                  ${RIVALS.map(
                    (r) =>
                      `<button class="seg-btn ${r.id === this.engine.careerData.selectedRivalId ? 'selected' : ''}" data-rival-style="${r.id}">${r.styleLabel}</button>`
                  ).join('')}
                </div>
              </div>

              <div class="option-group">
                <span class="option-label">電腦鍵鼠操作配置</span>
                <div class="segmented" id="scheme-seg" style="grid-template-columns:1fr 1fr 1fr;">
                  <button class="seg-btn ${this.selectedScheme === 'mouse_wasd' ? 'selected' : ''}" data-scheme="mouse_wasd">滑鼠瞄準 + WASD</button>
                  <button class="seg-btn ${this.selectedScheme === 'keyboard_compact' ? 'selected' : ''}" data-scheme="keyboard_compact">純鍵盤 分離瞄準</button>
                  <button id="menu-assist-btn" class="seg-btn ${this.selectedAssist ? 'selected' : ''}" type="button">🦶 輔助步法：${this.selectedAssist ? '開' : '關'}</button>
                </div>
              </div>
            </div>

            <!-- Panel 2: Career, Ladder, Stats, Rankings & Cosmetic Shop -->
            <div id="tab-career-panel" class="career-panel hidden"></div>

            <!-- Panel 3: Tournament Launcher & Bracket -->
            <div id="tab-tournament-panel" class="hidden"></div>

            <!-- Panel 4: Training Hub (Feeder, Footwork, Smash Challenge, Action Lab) -->
            <div id="tab-training-panel" class="training-panel hidden"></div>

            <!-- Panel 5: Online Room-Code PvP Lobby -->
            <div id="tab-online-panel" class="online-panel hidden"></div>
          </div>

          <div class="menu-footer-bar">
            <button id="btn-start" class="primary-btn">踏上場館開戰</button>
            <div class="status-footnote">
              <span id="save-status-badge">💾 存檔：3 重自動備份正常</span>
              <button id="btn-menu-tutorial" class="link-btn" type="button">🎓 重玩新手教學</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Unified Settings Modal -->
      <div id="settings-modal" class="modal-backdrop interactive hidden">
        <div class="modal-card settings-modal-card">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div class="brand-eyebrow">SETTINGS</div>
              <h2 class="modal-title" style="font-size:22px;">遊戲設定</h2>
            </div>
            <button id="btn-close-settings" class="icon-btn" style="padding:8px 14px;font-size:13px;">✕ 完成</button>
          </div>
          <div class="settings-list">
            <div class="setting-row">
              <span>📷 視角預設 (V)</span>
              <button id="setting-cam-btn" class="mini-btn">${camLabel}</button>
            </div>
            <div class="setting-row">
              <span>👁 第一人稱視角</span>
              <button id="setting-fp-btn" class="mini-btn">${this.engine.cameraRig.preset === 'first_person' ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>📱 觸控介面顯示</span>
              <button id="setting-touch-btn" class="mini-btn">${touchActive ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>🕹 進階：搖桿移動</span>
              <button id="setting-joystick-btn" class="mini-btn">${this.engine.careerData.settings.joystickMove ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>🎯 落點與高度線 (H)</span>
              <button id="setting-aid-btn" class="mini-btn">${this.engine.showLandingAid ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>🦶 輔助步法（鍵鼠 / 搖桿）</span>
              <button id="setting-assist-btn" class="mini-btn">${this.selectedAssist ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row" style="flex-direction:column;align-items:stretch;gap:6px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span>🎨 畫質設定</span>
                <small id="val-quality-tier" style="color:#38bdf8;font-weight:700;">目前：${QUALITY_PRESETS[this.engine.getEffectiveQualityTier()].labelZh}</small>
              </div>
              <div class="segmented" id="setting-quality-seg" style="grid-template-columns:repeat(4,1fr);">
                <button type="button" class="seg-btn" data-q="auto">自動</button>
                <button type="button" class="seg-btn" data-q="low">低</button>
                <button type="button" class="seg-btn" data-q="medium">中</button>
                <button type="button" class="seg-btn" data-q="high">高</button>
              </div>
            </div>
            <div class="setting-row">
              <span>🔘 觸控按鈕大小</span>
              <div class="segmented" id="setting-btnsize-seg" style="grid-template-columns:1fr 1fr;width:136px;">
                <button type="button" class="seg-btn" data-bsize="standard">標準</button>
                <button type="button" class="seg-btn" data-bsize="large">大</button>
              </div>
            </div>
            <div class="setting-row">
              <span>🤚 左撇子按鈕鏡像</span>
              <button id="setting-mirror-btn" class="mini-btn">${this.engine.careerData.settings.leftHandMirror ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>✨ 擊球特效（拖尾・殺球閃光）</span>
              <button id="setting-fx-btn" class="mini-btn">${(this.engine.careerData.settings.hitEffects ?? true) ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>📳 震動回饋（擊球與得分）</span>
              <button id="setting-haptics-btn" class="mini-btn">${(this.engine.careerData.settings.hapticsEnabled ?? true) ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>🔊 音效開關</span>
              <button id="setting-sound-btn" class="mini-btn">${this.engine.sound.muted ? '靜音' : '開啟'}</button>
            </div>
            <div class="setting-row">
              <span>🎚 總音量 <b id="val-master-vol">${Math.round((this.engine.careerData.settings.masterVolume ?? 0.85) * 100)}%</b></span>
              <input id="setting-master-vol" class="vol-slider" type="range" min="0" max="100" value="${Math.round((this.engine.careerData.settings.masterVolume ?? 0.85) * 100)}" />
            </div>
            <div class="setting-row">
              <span>🏸 擊球音效 <b id="val-sfx-vol">${Math.round((this.engine.careerData.settings.sfxVolume ?? 0.90) * 100)}%</b></span>
              <input id="setting-sfx-vol" class="vol-slider" type="range" min="0" max="100" value="${Math.round((this.engine.careerData.settings.sfxVolume ?? 0.90) * 100)}" />
            </div>
            <div class="setting-row">
              <span>📣 觀眾音量 <b id="val-crowd-vol">${Math.round((this.engine.careerData.settings.crowdVolume ?? 0.70) * 100)}%</b></span>
              <input id="setting-crowd-vol" class="vol-slider" type="range" min="0" max="100" value="${Math.round((this.engine.careerData.settings.crowdVolume ?? 0.70) * 100)}" />
            </div>
            <div class="setting-row">
              <span>🧑‍⚖️ 裁判報分 <b id="val-umpire-vol">${Math.round((this.engine.careerData.settings.umpireVolume ?? 0.85) * 100)}%</b></span>
              <input id="setting-umpire-vol" class="vol-slider" type="range" min="0" max="100" value="${Math.round((this.engine.careerData.settings.umpireVolume ?? 0.85) * 100)}" />
            </div>
            <div class="setting-row">
              <span>🗣 球員呼喊 <b id="val-shout-vol">${Math.round((this.engine.careerData.settings.shoutVolume ?? 0.75) * 100)}%</b></span>
              <input id="setting-shout-vol" class="vol-slider" type="range" min="0" max="100" value="${Math.round((this.engine.careerData.settings.shoutVolume ?? 0.75) * 100)}" />
            </div>
            <div class="setting-row">
              <span>🎵 背景音樂 <b id="val-bgm-vol">${Math.round((this.engine.careerData.settings.bgmVolume ?? 0.35) * 100)}%</b></span>
              <input id="setting-bgm-vol" class="vol-slider" type="range" min="0" max="100" value="${Math.round((this.engine.careerData.settings.bgmVolume ?? 0.35) * 100)}" />
            </div>
            <div class="setting-row">
              <span>🥁 選單音樂</span>
              <button id="setting-menu-music-btn" class="mini-btn">${(this.engine.careerData.settings.menuMusicEnabled ?? true) ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>🎼 合成背景音樂（無音檔時）</span>
              <button id="setting-synth-bgm-btn" class="mini-btn">${this.engine.careerData.settings.synthBgmEnabled ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>🎙 比賽解說</span>
              <button id="setting-commentary-btn" class="mini-btn">${(this.engine.careerData.settings.commentaryEnabled ?? true) ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>🗣 解說音量 <b id="val-commentary-vol">${Math.round((this.engine.careerData.settings.commentaryVolume ?? 0.85) * 100)}%</b></span>
              <input id="setting-commentary-vol" class="vol-slider" type="range" min="0" max="100" value="${Math.round((this.engine.careerData.settings.commentaryVolume ?? 0.85) * 100)}" />
            </div>
            <div class="setting-row">
              <span>💬 解說字幕</span>
              <button id="setting-comm-sub-btn" class="mini-btn">${(this.engine.careerData.settings.commentarySubtitles ?? false) ? '開啟' : '關閉'}</button>
            </div>
            <div class="setting-row">
              <span>🎓 新手教學</span>
              <button id="btn-setting-tutorial" class="mini-btn">重玩教學</button>
            </div>
            <div class="save-io-box">
              <div class="save-io-head">🌐 聯機伺服器位址</div>
              <input id="setting-online-url" class="save-json-textarea" type="text" style="min-height:36px;padding:7px 9px;" placeholder="wss://…workers.dev 或 ws://localhost:8787" value="${this.engine.online.serverUrl}" />
              <div class="save-io-actions">
                <button id="btn-save-online-url" type="button" class="mini-btn">套用位址</button>
                <button id="btn-reset-online-url" type="button" class="mini-btn">重設本機</button>
              </div>
              <div id="online-url-status" class="save-io-status"></div>
            </div>
            <div class="save-io-box">
              <div class="save-io-head">💾 存檔匯出／匯入（JSON）</div>
              <textarea id="save-json-input" class="save-json-textarea" rows="3" placeholder="點「匯出」產生存檔文字，或貼上後點「匯入」"></textarea>
              <div class="save-io-actions">
                <button id="btn-export-save" type="button" class="mini-btn">匯出存檔 JSON</button>
                <button id="btn-import-save" type="button" class="mini-btn">匯入存檔 JSON</button>
              </div>
              <div id="save-io-status" class="save-io-status"></div>
            </div>
            <div class="settings-credits">音效來源：Freesound（CC0），經 Shuttle Lab 處理</div>
          </div>
        </div>
      </div>

      <!-- Tournament Bracket Modal (8 / 16 Single-Elimination) -->
      <div id="online-reconnect-banner" class="online-reconnect-banner hidden"></div>
      <div id="training-hud-card" class="training-hud-card interactive hidden"></div>
      <div id="career-guide-modal" class="modal-backdrop interactive hidden">
        <div class="modal-card career-guide-card">
          <div class="cg-head">
            <span class="brand-eyebrow">CAREER GUIDE</span>
            <button id="btn-cg-skip" type="button" class="link-btn">跳過</button>
          </div>
          <div id="cg-pills" class="cg-pills"></div>
          <div id="cg-icon" class="cg-icon">🏸</div>
          <h3 id="cg-title" class="cg-title">選球種</h3>
          <p id="cg-body" class="cg-body"></p>
          <button id="btn-cg-next" type="button" class="primary-btn">下一步</button>
        </div>
      </div>
      <div id="bracket-modal" class="modal-backdrop interactive hidden">
        <div class="modal-card bracket-modal-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <div class="brand-eyebrow">TOURNAMENT BRACKET</div>
              <h2 id="bracket-title" class="modal-title" style="font-size:20px;">錦標賽賽程圖</h2>
            </div>
            <button id="btn-close-bracket" class="icon-btn" style="padding:7px 12px;">✕ 關閉</button>
          </div>
          <div id="bracket-status" class="bracket-status-bar"></div>
          <div class="modal-scroll-body">
            <div id="bracket-rounds" class="bracket-rounds"></div>
          </div>
          <div class="modal-sticky-footer">
            <button id="btn-play-next-bracket" class="primary-btn">開始本輪比賽</button>
          </div>
        </div>
      </div>

      <!-- Set Break Summary Modal -->
      <div id="set-break-modal" class="modal-backdrop interactive hidden">
        <div class="modal-card" style="max-width:420px;text-align:center;">
          <div class="brand-eyebrow">INTERVAL & SET SUMMARY</div>
          <h2 id="set-break-title" class="modal-title" style="font-size:24px;">第 1 局結束</h2>
          <div id="set-break-score" class="set-break-score">21 - 16</div>
          <div id="set-break-sets" class="set-break-sets">局數 1 : 0</div>
          <div id="set-break-stats" class="set-break-stats"></div>
          <button id="btn-next-set" class="primary-btn" style="margin-top:16px;">繼續下一局</button>
        </div>
      </div>

      <!-- Change Ends Broadcast Banner (Set 3 @ 11 pts) -->
      <div id="change-ends-banner" class="change-ends-banner hidden">
        <div class="ce-en">CHANGE ENDS</div>
        <div class="ce-zh">雙方換邊・下半場開始</div>
      </div>

      <!-- Pause Modal (with Live Broadcast Match Stats) -->
      <div id="pause-modal" class="modal-backdrop interactive hidden">
        <div class="modal-card pause-modal-card">
          <div class="brand-eyebrow">MATCH PAUSED • LIVE STATS</div>
          <h2 class="modal-title" style="font-size:22px;text-align:center;">比賽暫停</h2>
          <div class="modal-scroll-body">
            <div id="pause-live-stats" class="compare-stats-box"></div>
          </div>
          <div class="modal-sticky-footer">
            <button id="btn-resume" class="primary-btn">繼續比賽</button>
            <button id="btn-quit" class="seg-btn" style="width:100%;margin-top:8px;padding:10px;">返回主選單</button>
          </div>
        </div>
      </div>

      <!-- End of Match Analytics Modal (Broadcast Post-Match Report) -->
      <div id="analytics-modal" class="modal-backdrop interactive hidden">
        <div class="modal-card report-modal-card">
          <div class="report-hero">
            <div class="brand-eyebrow">POST-MATCH BROADCAST REPORT</div>
            <h2 id="match-result-title" class="report-verdict">VICTORY</h2>
            <div id="report-result-sub" class="report-sub"></div>
            <div id="report-set-scores" class="report-set-scores"></div>
          </div>
          <div class="modal-scroll-body report-scroll">
            <div class="report-highlights-row">
              <div id="report-best-shot" class="highlight-card">
                <div class="hl-label">本場最佳一球</div>
                <div class="hl-value">—</div>
              </div>
              <div id="report-rewards" class="highlight-card reward">
                <div class="hl-label">比賽獎勵</div>
                <div class="hl-value">+0 EXP · +0 金幣</div>
              </div>
            </div>
            <div id="report-compare-stats" class="compare-stats-box"></div>
            <div class="analytics-grid" style="margin-top:8px;">
              <div class="stat-list">
                <div class="stat-box">
                  <div id="stat-smash" class="val">0 km/h</div>
                  <div class="lbl">最高殺球時速</div>
                </div>
                <div class="stat-box">
                  <div id="stat-sweet" class="val">0%</div>
                  <div class="lbl">甜區完美擊球率</div>
                </div>
                <div class="stat-box">
                  <div id="stat-winners" class="val">0</div>
                  <div class="lbl">制勝分 Winners</div>
                </div>
                <div class="stat-box">
                  <div id="stat-rally" class="val">0 拍</div>
                  <div class="lbl">最長多拍來回</div>
                </div>
              </div>
              <canvas id="heatmap-canvas" width="160" height="240"></canvas>
            </div>
            <div id="analytics-diagnosis" class="diagnosis-card">
              <div id="diag-headline" class="diag-headline">失分分析</div>
              <div id="diag-advice" class="diag-advice"></div>
            </div>
          </div>
          <div class="modal-sticky-footer">
            <button id="btn-view-bracket" class="seg-btn hidden" style="width:100%;margin-bottom:8px;padding:9px;border-color:#38bdf8;color:#7dd3fc;">🗓 查看賽程圖</button>
            <button id="btn-train-weakness" class="primary-btn hidden" style="background:linear-gradient(135deg,#facc15,#f59e0b);">🎯 練這個</button>
            <div class="report-footer-btns">
              <button id="btn-share-card" class="seg-btn share-card-launch-btn" type="button">📸 分享戰績卡</button>
              <button id="btn-rematch" class="primary-btn">再來一局</button>
              <button id="btn-back-menu" class="seg-btn" style="padding:10px;">返回主選單</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Round 16: Post-Match Canvas Share Card Modal -->
      <div id="share-card-modal" class="modal-backdrop interactive hidden" style="z-index:110;">
        <div class="modal-card share-card-modal-card">
          <div class="share-card-header">
            <h2 style="margin:0;font-size:18px;">📸 賽後分享卡</h2>
            <button id="btn-share-close" class="seg-btn" style="padding:6px 12px;" type="button">✕</button>
          </div>
          <div class="share-card-preview-wrap">
            <img id="share-card-img" class="share-card-img" alt="Shuttle Lab Match Share Card" />
          </div>
          <div id="share-card-status" class="share-card-status">可複製圖片或下載儲存至相簿</div>
          <div id="share-card-longpress-hint" class="share-card-longpress-hint">
            若裝置無法自動複製或下載，請直接長按上方圖片儲存。
          </div>
          <div class="share-card-actions">
            <button id="btn-share-copy" class="primary-btn" type="button">📋 複製圖片</button>
            <button id="btn-share-download" class="seg-btn" style="padding:12px;" type="button">⬇ 下載圖片</button>
          </div>
        </div>
      </div>
    `;

    this.scoreboardEl = this.root.querySelector('#scoreboard')!;
    this.modeLabelEl = this.root.querySelector('#mode-label')!;
    this.rallyCountEl = this.root.querySelector('#rally-count')!;
    this.pSetsEl = this.root.querySelector('#p-sets')!;
    this.aSetsEl = this.root.querySelector('#a-sets')!;
    this.pScoreEl = this.root.querySelector('#p-score')!;
    this.aScoreEl = this.root.querySelector('#a-score')!;
    this.pServeDot = this.root.querySelector('#p-serve-dot')!;
    this.aServeDot = this.root.querySelector('#a-serve-dot')!;
    this.playerLabelEl = this.root.querySelector('#p-label-name')!;
    this.rivalLabelEl = this.root.querySelector('#a-label-name')!;
    this.pointStatusBadgeEl = this.root.querySelector('#point-status-badge')!;
    this.pRegionBarEl = this.root.querySelector('#p-region-bar')!;
    this.aRegionBarEl = this.root.querySelector('#a-region-bar')!;

    this.telemetryEl = this.root.querySelector('#telemetry-pill')!;
    this.telemetrySpeedEl = this.root.querySelector('#tel-speed')!;
    this.telemetryShotEl = this.root.querySelector('#tel-shot')!;
    this.telemetryGradeEl = this.root.querySelector('#tel-grade')!;
    this.telemetryDiagEl = this.root.querySelector('#tel-diag')!;

    this.bannerEl = this.root.querySelector('#center-banner')!;
    this.bannerTitleEl = this.root.querySelector('#banner-title')!;
    this.bannerSubEl = this.root.querySelector('#banner-sub')!;
    this.servePromptEl = this.root.querySelector('#serve-prompt')!;

    this.staminaFillEl = this.root.querySelector('#stamina-fill')!;
    this.staminaPctEl = this.root.querySelector('#stamina-pct')!;
    this.splitStatusEl = this.root.querySelector('#split-status')!;

    this.menuModalEl = this.root.querySelector('#menu-modal')!;
    this.pauseModalEl = this.root.querySelector('#pause-modal')!;
    this.analyticsModalEl = this.root.querySelector('#analytics-modal')!;
    this.settingsModalEl = this.root.querySelector('#settings-modal')!;
    this.labToolbarEl = this.root.querySelector('#lab-toolbar')!;
    this.controlsCardEl = this.root.querySelector('#controls-card')!;
    this.touchControlsEl = this.root.querySelector('#touch-controls')!;

    this.camBtnEl = this.root.querySelector('#setting-cam-btn')!;
    this.settingCamBtnEl = this.root.querySelector('#setting-cam-btn')!;
    this.settingFpBtnEl = this.root.querySelector('#setting-fp-btn')!;
    this.settingTouchBtnEl = this.root.querySelector('#setting-touch-btn')!;
    this.settingJoystickBtnEl = this.root.querySelector('#setting-joystick-btn')!;
    this.settingAssistBtnEl = this.root.querySelector('#setting-assist-btn')!;
    this.settingAidBtnEl = this.root.querySelector('#setting-aid-btn')!;
    this.settingHapticsBtnEl = this.root.querySelector('#setting-haptics-btn')!;
    this.settingFxBtnEl = this.root.querySelector('#setting-fx-btn')!;
    this.settingSoundBtnEl = this.root.querySelector('#setting-sound-btn')!;
    this.settingMasterVolEl = this.root.querySelector('#setting-master-vol')!;
    this.settingSfxVolEl = this.root.querySelector('#setting-sfx-vol')!;
    this.settingCrowdVolEl = this.root.querySelector('#setting-crowd-vol')!;
    this.settingUmpireVolEl = this.root.querySelector('#setting-umpire-vol')!;
    this.settingShoutVolEl = this.root.querySelector('#setting-shout-vol')!;
    this.settingBgmVolEl = this.root.querySelector('#setting-bgm-vol')!;
    this.settingSynthBgmBtnEl = this.root.querySelector('#setting-synth-bgm-btn')!;
    this.settingCommentaryBtnEl = this.root.querySelector('#setting-commentary-btn')!;
    this.settingCommentarySubBtnEl = this.root.querySelector('#setting-comm-sub-btn')!;
    this.settingCommentaryVolEl = this.root.querySelector('#setting-commentary-vol')!;
    this.settingCommentaryValEl = this.root.querySelector('#val-commentary-vol')!;
    this.commentarySubtitleEl = this.root.querySelector('#commentary-subtitle')!;
    this.settingMasterValEl = this.root.querySelector('#val-master-vol')!;
    this.settingSfxValEl = this.root.querySelector('#val-sfx-vol')!;
    this.settingCrowdValEl = this.root.querySelector('#val-crowd-vol')!;
    this.settingUmpireValEl = this.root.querySelector('#val-umpire-vol')!;
    this.settingShoutValEl = this.root.querySelector('#val-shout-vol')!;
    this.settingBgmValEl = this.root.querySelector('#val-bgm-vol')!;
    this.menuAssistBtnEl = this.root.querySelector('#menu-assist-btn')!;
    this.orbitBtnEl = this.root.querySelector('#btn-orbit')!;
    this.slowMoSelectEl = this.root.querySelector('#lab-slowmo')!;
    this.touchMinimapEl = this.root.querySelector('#touch-minimap')!;
    this.doublesHudBarEl = this.root.querySelector('#doubles-hud-bar')!;
    this.doublesOwnerPillEl = this.root.querySelector('#doubles-owner-pill')!;
    this.yieldPartnerBtnEl = this.root.querySelector('#btn-yield-partner') as HTMLButtonElement;
    this.minimapCanvasEl = this.root.querySelector('#minimap-canvas')!;
    this.minimapLegendEl = this.root.querySelector('#minimap-legend')!;
    this.hawkEyeSkipEl = this.root.querySelector('#hawkeye-skip-overlay')!;
    this.replayOverlayEl = this.root.querySelector('#replay-overlay')!;
    this.replayTitleEl = this.root.querySelector('#replay-title')!;
    this.replayDetailEl = this.root.querySelector('#replay-detail')!;
    this.replayProgressBarEl = this.root.querySelector('#replay-progress-fill')!;
    this.touchJoystickEl = this.root.querySelector('#touch-joystick')!;
    this.touchSplitBtnEl = this.root.querySelector('#touch-split-btn')!;
    this.tutorialOverlayEl = this.root.querySelector('#tutorial-overlay')!;
    this.tutorialBadgeEl = this.root.querySelector('#tut-badge')!;
    this.tutorialMsgEl = this.root.querySelector('#tut-msg')!;
    this.tutorialHintEl = this.root.querySelector('#tut-hint')!;
    this.tutorialRetryEl = this.root.querySelector('#tut-retry')!;
    this.lineCallCardEl = this.root.querySelector('#line-call-card')!;
    this.lineCallBadgeEl = this.root.querySelector('#line-call-badge')!;
    this.lineCallDistEl = this.root.querySelector('#line-call-dist')!;
    this.lineCallCanvasEl = this.root.querySelector('#line-call-canvas')!;
    this.quickCallBadgeEl = this.root.querySelector('#quick-call-badge')!;
    this.challengeBtnEl = this.root.querySelector('#btn-challenge')!;
    this.matchIntroEl = this.root.querySelector('#match-intro-overlay')!;
    this.setBreakModalEl = this.root.querySelector('#set-break-modal')!;
    this.changeEndsBannerEl = this.root.querySelector('#change-ends-banner')!;
    this.bracketModalEl = this.root.querySelector('#bracket-modal')!;
    this.onlinePingBadgeEl = this.root.querySelector('#online-ping-badge')!;
    this.onlineReconnectBannerEl = this.root.querySelector('#online-reconnect-banner')!;
    this.trainingHudCardEl = this.root.querySelector('#training-hud-card')!;
    this.careerGuideModalEl = this.root.querySelector('#career-guide-modal')!;
    // Close the career guide whenever the menu closes (match start, tournament, training, online...).
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => {
        if (this.menuModalEl?.classList.contains('hidden')) this.careerGuideModalEl.classList.add('hidden');
      }).observe(this.root.querySelector('#menu-modal') ?? this.root, { attributes: true, attributeFilter: ['class'] });
    }
    this.diagHeadlineEl = this.root.querySelector('#diag-headline')!;
    this.diagAdviceEl = this.root.querySelector('#diag-advice')!;
    this.trainWeaknessBtnEl = this.root.querySelector('#btn-train-weakness')!;
  }

  private renderCareerPanel(): void {
    const panel = this.root.querySelector('#tab-career-panel')!;
    const cd = this.engine.careerData;
    const career = cd.career ?? createDefaultCareerProgress();
    const appearance = cd.appearance ?? { ...DEFAULT_APPEARANCE };
    const riskText = cd.fatigue > 75 ? '⚠️ 高疲勞 / 傷病風險' : cd.fatigue > 45 ? '輕度疲勞' : '狀態極佳';
    const riskColor = cd.fatigue > 75 ? '#f87171' : cd.fatigue > 45 ? '#facc15' : '#34d399';
    const jerseySwatches = ['#f8fafc', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'];

    const statLabels: Array<[AllocatableStatKey, string]> = [
      ['power', '力量'],
      ['footwork', '速度'],
      ['control', '控制'],
      ['stamina', '耐力'],
      ['netPlay', '網前'],
    ];
    const nextLvReq = xpRequiredForLevel(career.level);

    panel.innerHTML = `
      <div class="career-row" style="flex-direction:column;align-items:stretch;gap:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div>
            <span style="color:var(--text-muted);font-size:12px;">選手名稱</span>
            <input id="career-name-input" class="name-input" type="text" maxlength="18" value="${cd.playerName.replace(/"/g, '&quot;')}" />
          </div>
          <div style="font-weight:700;font-size:13px;">戰績 ${cd.wins}勝 ${cd.losses}敗</div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;">
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="color:var(--text-muted);">球衣主色</span>
            ${jerseySwatches.map((hex) => `<button type="button" class="swatch-btn ${appearance.jerseyHex === hex ? 'selected' : ''}" data-jersey="${hex}" style="background:${hex};"></button>`).join('')}
          </div>
          <div style="display:flex;align-items:center;gap:5px;">
            <span style="color:var(--text-muted);">慣用手</span>
            <button type="button" class="mini-btn hand-btn ${career.dominantHand === 'right' ? 'active' : ''}" data-hand="right">右手</button>
            <button type="button" class="mini-btn hand-btn ${career.dominantHand === 'left' ? 'active' : ''}" data-hand="left">左手</button>
          </div>
        </div>
        <div class="look-editor">
          <div class="look-row">
            <span class="look-label">體型</span>
            ${(Object.keys(BODY_TYPES) as BodyTypeId[]).map((id) => `<button type="button" class="mini-btn look-btn ${(appearance.bodyType ?? 'standard') === id ? 'active' : ''}" data-body="${id}">${BODY_TYPES[id].nameZh}</button>`).join('')}
          </div>
          <div class="look-row">
            <span class="look-label">髮型</span>
            ${(Object.keys(HAIR_STYLE_NAMES) as HairStyle[]).map((id) => `<button type="button" class="mini-btn look-btn ${(appearance.hairStyle ?? 'swept_crop') === id ? 'active' : ''}" data-hair="${id}">${HAIR_STYLE_NAMES[id]}</button>`).join('')}
          </div>
          <div class="look-row">
            <span class="look-label">膚色</span>
            ${SKIN_TONES.map((hex, i) => `<button type="button" class="swatch-btn ${(appearance.skinHex ?? '#dba984').toLowerCase() === hex ? 'selected' : ''}" data-skin="${hex}" style="background:${hex};" aria-label="膚色 ${i + 1}"></button>`).join('')}
          </div>
          <div class="look-row">
            <span class="look-label">髮色</span>
            ${HAIR_COLORS.map((hex, i) => `<button type="button" class="swatch-btn ${(appearance.hairHex ?? '#1a1921').toLowerCase() === hex ? 'selected' : ''}" data-hairhex="${hex}" style="background:${hex};" aria-label="髮色 ${i + 1}"></button>`).join('')}
          </div>
        </div>
      </div>

      <div class="option-label" style="margin-top:8px;">生涯四級巡迴階梯（原創賽事）</div>
      <div class="career-tier-grid">
        ${CAREER_TIERS.map((tier, idx) => {
          const unlocked = idx <= career.unlockedTierIndex;
          const titles = career.titlesWon[tier.id] ?? 0;
          return `
            <div class="career-tier-card ${unlocked ? 'unlocked' : 'locked'}" ${unlocked ? `data-start-tier="${tier.id}" style="cursor:pointer;"` : ''}>
              <div class="ct-head">
                <b>${tier.nameZh}</b>
                <span>${unlocked ? (titles > 0 ? `🏆 ${titles} 冠` : '點此開賽') : '🔒 未解鎖'}</span>
              </div>
              <div class="ct-sub">${tier.subtitle}</div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="career-row">
        <div>
          <span>疲勞度：<b>${cd.fatigue}%</b></span>
          <span style="margin-left:8px;color:${riskColor};font-weight:700;">${riskText}</span>
        </div>
        <button id="career-rest-btn" class="mini-btn" ${cd.fatigue === 0 ? 'disabled' : ''}>🛌 休息恢復</button>
      </div>
      <div style="text-align:right;margin:-2px 0 4px;">
        <button id="btn-open-career-guide" type="button" class="link-btn" style="font-size:11.5px;">📖 查看新手提示</button>
      </div>

      <div class="career-row" style="flex-direction:column;align-items:stretch;gap:6px;">
        <div style="display:flex;justify-content:space-between;font-weight:700;font-size:12.5px;">
          <span>Lv.${career.level} · 經驗 ${cd.xp ?? 0}（下級需 ${nextLvReq}）</span>
          <span>可用點數：<b style="color:var(--accent-gold);">${career.skillPoints}</b></span>
        </div>
        ${statLabels
          .map(
            ([key, label]) => {
              const val = key === 'netPlay' ? (cd.stats.netPlay ?? 74) : cd.stats[key];
              return `
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;">
            <span>${label}：<b>${val}</b> / ${STAT_CAP}</span>
            <button class="mini-btn stat-up-btn" data-stat="${key}" ${career.skillPoints <= 0 || val >= STAT_CAP ? 'disabled' : ''}>+1</button>
          </div>
        `;
            }
          )
          .join('')}
      </div>

      <div class="option-label" style="margin-top:10px;">選擇本場宿敵（不同個人球風）</div>
      <div class="rival-grid">
        ${RIVALS.map(
          (r) => `
          <button class="rival-card ${cd.selectedRivalId === r.id ? 'selected' : ''}" data-rival="${r.id}">
            <div class="r-name">${r.name} <span style="font-size:11px;color:var(--text-muted);">(${cd.rivalWins[r.id] ?? 0}勝)</span></div>
            <div class="r-style">${r.styleLabel}</div>
            <div class="r-desc">${r.description}</div>
          </button>
        `
        ).join('')}
      </div>

      ${this.renderWorldRankingsSectionHtml()}

      ${this.renderCosmeticShopSectionHtml()}
    `;

    const nameInput = panel.querySelector('#career-name-input') as HTMLInputElement;
    nameInput.addEventListener('change', () => {
      cd.playerName = nameInput.value;
      if (!cd.career) cd.career = createDefaultCareerProgress();
      cd.career.created = true;
      this.engine.emitAchievementEvent({ type: 'career_created' });
      this.engine.saveManager.save(cd);
      this.updateSaveBadge();
    });

    panel.querySelectorAll('.swatch-btn[data-jersey]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hex = (btn as HTMLElement).dataset.jersey!;
        const curr = cd.appearance ?? { ...DEFAULT_APPEARANCE };
        this.engine.setPlayerAppearance({ ...curr, jerseyHex: hex });
        this.renderCareerPanel();
      });
    });

    const patchLook = (patch: Partial<PlayerAppearance>) => {
      const curr = cd.appearance ?? { ...DEFAULT_APPEARANCE };
      this.engine.setPlayerAppearance({ ...curr, ...patch });
      this.renderCareerPanel();
    };
    panel.querySelectorAll('.look-btn[data-body]').forEach((btn) => {
      btn.addEventListener('click', () => patchLook({ bodyType: (btn as HTMLElement).dataset.body as BodyTypeId }));
    });
    panel.querySelectorAll('.look-btn[data-hair]').forEach((btn) => {
      btn.addEventListener('click', () => patchLook({ hairStyle: (btn as HTMLElement).dataset.hair as HairStyle }));
    });
    panel.querySelectorAll('.swatch-btn[data-skin]').forEach((btn) => {
      btn.addEventListener('click', () => patchLook({ skinHex: (btn as HTMLElement).dataset.skin! }));
    });
    panel.querySelectorAll('.swatch-btn[data-hairhex]').forEach((btn) => {
      btn.addEventListener('click', () => patchLook({ hairHex: (btn as HTMLElement).dataset.hairhex! }));
    });

    panel.querySelectorAll('.hand-btn[data-hand]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hand = (btn as HTMLElement).dataset.hand as DominantHand;
        this.engine.setDominantHand(hand);
        this.renderCareerPanel();
      });
    });

    panel.querySelectorAll('[data-start-tier]').forEach((card) => {
      card.addEventListener('click', () => {
        const tierId = (card as HTMLElement).dataset.startTier as CareerTierId;
        this.engine.startTournament(tierId);
        this.showBracketModal();
      });
    });

    panel.querySelector('#btn-open-career-guide')?.addEventListener('click', () => {
      this.openCareerGuide();
    });
    panel.querySelector('#career-rest-btn')?.addEventListener('click', () => {
      cd.fatigue = 0;
      this.engine.saveManager.save(cd);
      this.renderCareerPanel();
      this.updateSaveBadge();
    });

    panel.querySelectorAll('.stat-up-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = (btn as HTMLElement).dataset.stat as AllocatableStatKey;
        if (!cd.career) cd.career = createDefaultCareerProgress();
        if (allocateCareerStat(cd.stats, cd.career, key)) {
          this.engine.saveManager.save(cd);
          this.renderCareerPanel();
          this.updateSaveBadge();
        }
      });
    });

    panel.querySelectorAll('.rival-card').forEach((card) => {
      card.addEventListener('click', () => {
        const rid = (card as HTMLElement).dataset.rival!;
        cd.selectedRivalId = rid;
        const rival = RIVALS.find((r) => r.id === rid) ?? RIVALS[0];
        this.engine.ai.rival = rival;
        this.engine.saveManager.save(cd);
        this.root.querySelectorAll('#rival-style-seg .seg-btn').forEach((b) =>
          b.classList.toggle('selected', (b as HTMLElement).dataset.rivalStyle === rid)
        );
        this.renderCareerPanel();
      });
    });

    panel.querySelectorAll('[data-rank-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.rankingsFilter = (btn as HTMLElement).dataset.rankFilter as 'top20' | 'near' | 'all';
        this.renderCareerPanel();
      });
    });

    panel.querySelectorAll('[data-shop-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.shopCategory = (btn as HTMLElement).dataset.shopCat as CosmeticCategory;
        this.renderCareerPanel();
      });
    });

    panel.querySelectorAll('[data-shop-buy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.shopBuy!;
        const r = this.engine.buyCosmetic(id);
        if (!r.ok && r.error) {
          this.showCommentarySubtitle(r.error);
        }
        this.renderCareerPanel();
      });
    });

    panel.querySelectorAll('[data-shop-equip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.engine.equipCosmetic((btn as HTMLElement).dataset.shopEquip!);
        this.renderCareerPanel();
      });
    });

    this.updateSaveBadge();
  }

  private renderCosmeticShopSectionHtml(): string {
    const cd = this.engine.careerData;
    const coins = cd.coins ?? 0;
    const owned = cd.ownedCosmetics ?? [...DEFAULT_OWNED_COSMETICS];
    const app = cd.appearance ?? { ...DEFAULT_APPEARANCE };
    const cats = Object.keys(COSMETIC_CATEGORY_LABELS) as CosmeticCategory[];
    const items = COSMETIC_ITEMS.filter((i) => i.category === this.shopCategory);

    const isEquipped = (item: (typeof COSMETIC_ITEMS)[number]) =>
      (item.category === 'jersey' && app.jerseyHex === item.colorHex) ||
      (item.category === 'racket' && app.racketHex === item.colorHex) ||
      (item.category === 'shoe' && app.shoeHex === item.colorHex) ||
      (item.category === 'headband' && app.headbandHex === item.colorHex);

    return `
      <div class="option-label" style="margin-top:12px;display:flex;justify-content:space-between;align-items:center;">
        <span>外觀商店（純造型・不影響能力）</span>
        <b style="color:#fde047;">🪙 ${coins}</b>
      </div>
      <div class="segmented" style="grid-template-columns:repeat(4,1fr);margin-top:4px;">
        ${cats.map((c) => `<button type="button" class="seg-btn ${this.shopCategory === c ? 'selected' : ''}" data-shop-cat="${c}">${COSMETIC_CATEGORY_LABELS[c]}</button>`).join('')}
      </div>
      <div class="shop-grid">
        ${items
          .map((item) => {
            const has = owned.includes(item.id);
            const eq = has && isEquipped(item);
            const btnHtml = eq
              ? `<span class="shop-eq-tag">已裝備</span>`
              : has
                ? `<button type="button" class="mini-btn" data-shop-equip="${item.id}">裝備</button>`
                : `<button type="button" class="mini-btn shop-buy-btn" data-shop-buy="${item.id}" ${coins < item.priceCoins ? 'disabled' : ''}>🪙 ${item.priceCoins}</button>`;
            return `
              <div class="shop-item-card ${eq ? 'equipped' : ''}">
                <span class="shop-swatch" style="background:${item.colorHex};"></span>
                <div class="shop-name">${item.nameZh}</div>
                ${btnHtml}
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  private renderWorldRankingsSectionHtml(): string {
    const cd = this.engine.careerData;
    const pts = cd.career?.rankingPoints ?? 0;
    const { playerRank, totalEntrants, entries } = computeWorldRankings(
      cd.playerName,
      pts,
      cd.wins,
      cd.losses
    );
    const slice =
      this.rankingsFilter === 'top20'
        ? entries.slice(0, 20)
        : this.rankingsFilter === 'near'
          ? entries.slice(Math.max(0, playerRank - 5), Math.min(entries.length, playerRank + 5))
          : entries;
    return `
      <div class="option-label" style="margin-top:12px;display:flex;justify-content:space-between;align-items:center;">
        <span>世界排名（我方 #${playerRank} / ${totalEntrants} · ${pts} 分）</span>
      </div>
      <div class="segmented" style="grid-template-columns:repeat(3,1fr);margin-top:4px;">
        <button type="button" class="seg-btn ${this.rankingsFilter === 'top20' ? 'selected' : ''}" data-rank-filter="top20">前 20 名</button>
        <button type="button" class="seg-btn ${this.rankingsFilter === 'near' ? 'selected' : ''}" data-rank-filter="near">我方附近</button>
        <button type="button" class="seg-btn ${this.rankingsFilter === 'all' ? 'selected' : ''}" data-rank-filter="all">全部 100</button>
      </div>
      <div class="rankings-table">
        ${slice
          .map(
            (e) => `
          <div class="rank-row ${e.isPlayer ? 'is-player' : ''}">
            <span class="rr-num">#${e.rank}</span>
            <span class="rr-name">${e.name} <small>${e.region.code}</small></span>
            <span class="rr-pts">${e.points} 分</span>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  private updateSaveBadge(): void {
    const el = this.root.querySelector('#save-status-badge');
    if (el) {
      el.textContent = `💾 存檔：${this.engine.saveManager.activeBackupCount} 重自動備份正常`;
    }
  }

  private renderTournamentPanel(): void {
    const panel = this.root.querySelector('#tab-tournament-panel')!;
    const cd = this.engine.careerData;
    const career = cd.career ?? createDefaultCareerProgress();
    const active = cd.activeTournament;
    const activeCardHtml = active
      ? `
        <div class="hub-info-card" style="border-color:rgba(56,189,248,0.55);margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <b>進行中：${active.tierName}（${active.size} 人・${(active.discipline ?? 'singles') === 'doubles' ? '雙打' : '單打'}）</b>
            <span style="font-size:11px;color:#fde047;">${active.status === 'CHAMPION' ? '已奪冠' : active.status === 'ELIMINATED' ? '已淘汰' : `第 ${active.currentRound + 1} 輪`}</span>
          </div>
          <button type="button" id="btn-open-active-bracket" class="primary-btn" style="margin-top:8px;padding:9px;font-size:14px;">🗓 查看賽程圖 / 繼續比賽</button>
        </div>
      `
      : '';

    panel.innerHTML = `
      ${activeCardHtml}
      <div class="option-label">開新錦標賽（選擇項目、級別與 8／16 人籤表）</div>
      <div class="segmented" id="tourney-discipline-seg" style="grid-template-columns:1fr 1fr;margin-top:6px;margin-bottom:8px;">
        <button class="seg-btn ${this.selectedTourneyDiscipline === 'singles' ? 'selected' : ''}" data-t-discipline="singles" type="button">單打 1v1</button>
        <button class="seg-btn ${this.selectedTourneyDiscipline === 'doubles' ? 'selected' : ''}" data-t-discipline="doubles" type="button">雙打 2v2</button>
      </div>
      <div class="career-tier-grid" style="margin-top:6px;">
        ${CAREER_TIERS.map((tier, idx) => {
          const unlocked = idx <= career.unlockedTierIndex;
          return `
            <div class="career-tier-card ${unlocked ? 'unlocked' : 'locked'}">
              <div class="ct-head"><b>${tier.nameZh}</b><span>${unlocked ? '可開賽' : '🔒 未解鎖'}</span></div>
              <div class="ct-sub">${tier.subtitle}</div>
              ${unlocked ? `
                <div style="display:flex;gap:6px;margin-top:6px;">
                  <button type="button" class="mini-btn" style="flex:1;" data-launch-t="${tier.id}" data-launch-size="8">8 人賽</button>
                  <button type="button" class="mini-btn" style="flex:1;" data-launch-t="${tier.id}" data-launch-size="16">16 人賽</button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;

    panel.querySelector('#btn-open-active-bracket')?.addEventListener('click', () => {
      this.showBracketModal();
    });
    panel.querySelectorAll('[data-t-discipline]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedTourneyDiscipline = ((btn as HTMLElement).dataset.tDiscipline === 'doubles'
          ? 'doubles'
          : 'singles') as MatchDiscipline;
        this.renderTournamentPanel();
      });
    });
    panel.querySelectorAll('[data-launch-t]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tierId = (btn as HTMLElement).dataset.launchT as CareerTierId;
        const size = Number((btn as HTMLElement).dataset.launchSize) as 8 | 16;
        this.engine.startTournament(tierId, size, this.selectedTourneyDiscipline);
        this.renderTournamentPanel();
        this.showBracketModal();
      });
    });
  }

  private wireOnlineLobbyCallbacks(): void {
    const oc = this.engine.online.callbacks;
    oc.onJoined = (_role, code) => {
      this.onlineReady = false;
      this.onlineStatusMsg = `已進入房間 ${code}`;
      this.renderOnlinePanel();
    };
    oc.onRoomState = () => {
      if (!this.engine.onlineActive) {
        this.renderOnlinePanel();
      }
    };
    oc.onCountdown = (countdownSec, startAtServerMs, config) => {
      this.startOnlineCountdown(countdownSec, startAtServerMs, config);
    };
    oc.onError = (code, message) => {
      this.onlineStatusMsg = `⚠️ ${message} (${code})`;
      this.renderOnlinePanel();
    };
    oc.onClose = (intentional) => {
      if (intentional) {
        this.clearOnlineCountdown();
        this.onlineReady = false;
        this.onlineStatusMsg = '';
        this.renderOnlinePanel();
      }
    };
  }

  private clearOnlineCountdown(): void {
    if (this.onlineCountdownTimer !== null) {
      window.clearInterval(this.onlineCountdownTimer);
      this.onlineCountdownTimer = null;
    }
  }

  private startOnlineCountdown(
    countdownSec: number,
    startAtServerMs: number,
    config: OnlineMatchConfig
  ): void {
    this.clearOnlineCountdown();
    this.renderOnlinePanel();
    const box = this.root.querySelector('#online-countdown-box') as HTMLElement | null;
    const tick = () => {
      const serverNow = this.engine.online.clock.getServerNowMs();
      const remainMs = startAtServerMs - serverNow;
      if (remainMs <= 0) {
        this.clearOnlineCountdown();
        const room = this.engine.online.currentRoom;
        const role = this.engine.online.role ?? 'host';
        const oppName =
          role === 'guest'
            ? room?.host?.name ?? '房主'
            : room?.guest?.name ?? '挑戰者';
        this.menuModalEl.classList.add('hidden');
        this.engine.startOnlineMatch(config, role, oppName);
        this.syncHUDVisibility(true);
        return;
      }
      const sec = Math.max(1, Math.min(countdownSec, Math.ceil(remainMs / 1000)));
      if (box) {
        box.classList.remove('hidden');
        box.textContent = `比賽即將開始：${sec}`;
      }
    };
    tick();
    this.onlineCountdownTimer = window.setInterval(tick, 120);
  }

  private renderOnlinePanel(): void {
    const panel = this.root.querySelector('#tab-online-panel');
    if (!panel) return;
    const client = this.engine.online;
    const room: RoomStatePayload | null = client.currentRoom;

    if (room && client.roomCode) {
      const myRole = client.role ?? 'spectator';
      const hostReady = Boolean(room.host?.ready);
      const guestReady = Boolean(room.guest?.ready);
      const canReady = myRole === 'host' || myRole === 'guest';
      const roleLabel =
        myRole === 'host' ? '房主' : myRole === 'guest' ? '挑戰者' : '觀戰者';
      const fmtLabel = `${room.config.pointsPerSet} 分制・${room.config.bestOf === 3 ? '三戰兩勝' : '一局決勝'}`;

      panel.innerHTML = `
        <div class="online-room-hero">
          <div class="online-room-label">房間碼（${roleLabel}・${fmtLabel}）</div>
          <div id="online-room-code" class="online-room-code">${room.roomCode}</div>
          <div class="online-share-row">
            <button id="btn-online-copy" type="button" class="mini-btn">📋 複製房間碼</button>
            <button id="btn-online-share" type="button" class="mini-btn">📤 分享邀請</button>
          </div>
        </div>
        <div class="online-slots">
          <div class="online-slot ${hostReady ? 'ready' : ''}">
            <div>
              <span class="online-slot-tag">房主</span>
              <b>${room.host ? room.host.name : '等待中...'}</b>
            </div>
            <span class="online-ready-pill ${hostReady ? 'is-ready' : ''}">${room.host ? (hostReady ? '已準備' : '準備中') : '空位'}</span>
          </div>
          <div class="online-slot ${guestReady ? 'ready' : ''}">
            <div>
              <span class="online-slot-tag">對手</span>
              <b>${room.guest ? room.guest.name : '等待加入...'}</b>
            </div>
            <span class="online-ready-pill ${guestReady ? 'is-ready' : ''}">${room.guest ? (guestReady ? '已準備' : '準備中') : '空位'}</span>
          </div>
        </div>
        ${room.spectatorCount > 0 ? `<div class="online-spec-note">👀 目前觀戰人數：${room.spectatorCount}</div>` : ''}
        <div id="online-countdown-box" class="online-countdown-box hidden">比賽即將開始：3</div>
        <div class="online-lobby-actions">
          ${canReady ? `<button id="btn-online-ready" type="button" class="primary-btn">${this.onlineReady ? '取消準備' : '準備開戰'}</button>` : ''}
          <button id="btn-online-leave" type="button" class="mini-btn online-leave-btn">離開房間</button>
        </div>
        <div id="online-status-msg" class="online-status-msg">${this.onlineStatusMsg}</div>
      `;

      panel.querySelector('#btn-online-copy')?.addEventListener('click', () => {
        const code = room.roomCode;
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(code).catch(() => {});
        }
        this.onlineStatusMsg = `✅ 已複製房間碼 ${code}`;
        const st = panel.querySelector('#online-status-msg');
        if (st) st.textContent = this.onlineStatusMsg;
      });
      panel.querySelector('#btn-online-share')?.addEventListener('click', () => {
        const url = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;
        const text = `來一場羽球好友對戰！房間碼：${room.roomCode}`;
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          void navigator.share({ title: 'Shuttle Lab 好友對戰', text, url }).catch(() => {});
        } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(`${text} ${url}`).catch(() => {});
          this.onlineStatusMsg = `✅ 已複製邀請連結`;
          const st = panel.querySelector('#online-status-msg');
          if (st) st.textContent = this.onlineStatusMsg;
        }
      });
      panel.querySelector('#btn-online-ready')?.addEventListener('click', () => {
        this.onlineReady = !this.onlineReady;
        client.setReady(this.onlineReady);
        this.renderOnlinePanel();
      });
      panel.querySelector('#btn-online-leave')?.addEventListener('click', () => {
        this.clearOnlineCountdown();
        this.onlineReady = false;
        this.engine.leaveOnlineMatch();
        this.renderOnlinePanel();
      });
      return;
    }

    const prevInput = (panel.querySelector('#input-room-code') as HTMLInputElement | null)?.value ?? '';
    panel.innerHTML = `
      <div class="online-server-pill">
        <span>🔌 伺服器：<code>${client.serverUrl}</code></span>
        <button id="btn-online-open-settings" type="button" class="link-btn">修改</button>
      </div>
      <div class="option-group">
        <span class="option-label">建立房間賽制（預設 11 分一局）</span>
        <div class="segmented" style="grid-template-columns:repeat(3,1fr);">
          <button type="button" class="seg-btn ${this.onlinePoints === 11 ? 'selected' : ''}" data-online-pts="11">11 分</button>
          <button type="button" class="seg-btn ${this.onlinePoints === 15 ? 'selected' : ''}" data-online-pts="15">15 分</button>
          <button type="button" class="seg-btn ${this.onlinePoints === 21 ? 'selected' : ''}" data-online-pts="21">21 分</button>
        </div>
        <div class="segmented" style="grid-template-columns:repeat(2,1fr);margin-top:6px;">
          <button type="button" class="seg-btn ${this.onlineBestOf === 1 ? 'selected' : ''}" data-online-bo="1">一局決勝</button>
          <button type="button" class="seg-btn ${this.onlineBestOf === 3 ? 'selected' : ''}" data-online-bo="3">三戰兩勝</button>
        </div>
      </div>
      <button id="btn-online-create" type="button" class="primary-btn" style="padding:12px;">建立房間</button>
      <div class="online-divider">或輸入好友 5 碼房間碼</div>
      <div class="online-join-row">
        <input id="input-room-code" class="online-code-input" type="text" maxlength="5" autocapitalize="characters" placeholder="例如 7K9MX" value="${prevInput}" />
        <button id="btn-online-join" type="button" class="mini-btn online-join-btn">加入房間</button>
        <button id="btn-online-spectate" type="button" class="mini-btn">觀戰</button>
      </div>
      <div id="online-status-msg" class="online-status-msg">${this.onlineStatusMsg}</div>
    `;

    panel.querySelector('#btn-online-open-settings')?.addEventListener('click', () => {
      this.settingsModalEl.classList.remove('hidden');
      this.syncSettingsUI();
    });
    panel.querySelectorAll('[data-online-pts]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.onlinePoints = Number((btn as HTMLElement).dataset.onlinePts) as 11 | 15 | 21;
        this.renderOnlinePanel();
      });
    });
    panel.querySelectorAll('[data-online-bo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.onlineBestOf = Number((btn as HTMLElement).dataset.onlineBo) as 1 | 3;
        this.renderOnlinePanel();
      });
    });
    panel.querySelector('#btn-online-create')?.addEventListener('click', async () => {
      this.onlineStatusMsg = '建立房間中...';
      const st = panel.querySelector('#online-status-msg');
      if (st) st.textContent = this.onlineStatusMsg;
      try {
        await client.createRoom(this.engine.careerData.playerName, {
          pointsPerSet: this.onlinePoints,
          bestOf: this.onlineBestOf,
        });
      } catch (err) {
        this.onlineStatusMsg = `⚠️ ${err instanceof Error ? err.message : '建立失敗'}`;
        this.renderOnlinePanel();
      }
    });

    const codeInp = panel.querySelector('#input-room-code') as HTMLInputElement;
    codeInp?.addEventListener('input', () => {
      codeInp.value = normalizeRoomCode(codeInp.value);
    });

    panel.querySelector('#btn-online-join')?.addEventListener('click', async () => {
      const code = normalizeRoomCode(codeInp.value);
      if (!isValidRoomCode(code)) {
        this.onlineStatusMsg = '⚠️ 請輸入有效的 5 碼房間碼（不含 0/O/1/I/L）';
        const st = panel.querySelector('#online-status-msg');
        if (st) st.textContent = this.onlineStatusMsg;
        return;
      }
      this.onlineStatusMsg = `連線房間 ${code}...`;
      const st = panel.querySelector('#online-status-msg');
      if (st) st.textContent = this.onlineStatusMsg;
      try {
        await client.joinRoom(code, this.engine.careerData.playerName);
      } catch (err) {
        this.onlineStatusMsg = `⚠️ ${err instanceof Error ? err.message : '加入失敗'}`;
        this.renderOnlinePanel();
      }
    });

    panel.querySelector('#btn-online-spectate')?.addEventListener('click', async () => {
      const code = normalizeRoomCode(codeInp.value);
      if (!isValidRoomCode(code)) {
        this.onlineStatusMsg = '⚠️ 請輸入有效的 5 碼房間碼';
        const st = panel.querySelector('#online-status-msg');
        if (st) st.textContent = this.onlineStatusMsg;
        return;
      }
      try {
        await client.spectateRoom(code, this.engine.careerData.playerName);
      } catch (err) {
        this.onlineStatusMsg = `⚠️ ${err instanceof Error ? err.message : '觀戰連線失敗'}`;
        this.renderOnlinePanel();
      }
    });
  }

  public updateOnlineLatency(_selfRttMs: number, opponentRttMs: number): void {
    if (!this.engine.onlineActive) {
      this.onlinePingBadgeEl.classList.add('hidden');
      return;
    }
    this.onlinePingBadgeEl.classList.remove('hidden');
    const ms = Math.max(0, Math.round(opponentRttMs || _selfRttMs));
    this.onlinePingBadgeEl.textContent = `🌐 對手 ${ms}ms`;
    this.onlinePingBadgeEl.classList.toggle('good', ms < 80);
    this.onlinePingBadgeEl.classList.toggle('warn', ms >= 80 && ms <= 150);
    this.onlinePingBadgeEl.classList.toggle('bad', ms > 150);
  }

  public showOnlineBanner(text: string | null): void {
    if (!text) {
      this.onlineReconnectBannerEl.classList.add('hidden');
      return;
    }
    this.onlineReconnectBannerEl.textContent = text;
    this.onlineReconnectBannerEl.classList.remove('hidden');
  }

  private renderTrainingPanel(): void {
    const panel = this.root.querySelector('#tab-training-panel');
    if (!panel) return;
    const recs = this.engine.careerData.trainingRecords ?? createDefaultTrainingRecords();
    const patterns: FeederPattern[] = ['clear', 'smash', 'net', 'drive', 'mixed'];
    const speeds: FeederSpeed[] = ['slow', 'normal', 'fast'];
    const fwBest = recs.footworkBestTimeSec !== null ? `${recs.footworkBestTimeSec.toFixed(1)}s` : '--';

    panel.innerHTML = `
      <div class="training-mode-card">
        <div class="tm-head">
          <b>🎾 發球機練習</b>
          <span class="tm-best">最佳 ${recs.feederBestScore} 分</span>
        </div>
        <div class="segmented" style="grid-template-columns:repeat(5,1fr);">
          ${patterns.map((p) => `<button type="button" class="seg-btn ${this.selectedFeederPattern === p ? 'selected' : ''}" data-fp="${p}">${FEEDER_PATTERN_LABELS[p]}</button>`).join('')}
        </div>
        <div class="segmented" style="grid-template-columns:repeat(3,1fr);margin-top:6px;">
          ${speeds.map((s) => `<button type="button" class="seg-btn ${this.selectedFeederSpeed === s ? 'selected' : ''}" data-fs="${s}">${FEEDER_SPEED_LABELS[s]}</button>`).join('')}
        </div>
        <button id="btn-launch-feeder" type="button" class="primary-btn tm-launch-btn">開始發球機練習</button>
      </div>

      <div class="training-pair-grid">
        <div class="training-mode-card">
          <div class="tm-head">
            <b>👟 步法計時</b>
            <span class="tm-best">最佳 ${fwBest}</span>
          </div>
          <p class="tm-desc">依序跑過 8 個場上光柱目標點（支援鍵盤／搖桿／觸控小地圖）。</p>
          <button id="btn-launch-footwork" type="button" class="mini-btn tm-sub-btn">開始計時</button>
        </div>
        <div class="training-mode-card">
          <div class="tm-head">
            <b>⚡ 殺球測速</b>
            <span class="tm-best">${recs.smashBestKmh} km/h</span>
          </div>
          <p class="tm-desc">連續高遠餵球到後場甜區，挑戰你的最高殺球時速！</p>
          <button id="btn-launch-smash" type="button" class="mini-btn tm-sub-btn">開始測速</button>
        </div>
      </div>

      <div class="training-mode-card">
        <div class="tm-head"><b>🔬 動作實驗室（分解與示範）</b></div>
        <div class="segmented" style="grid-template-columns:repeat(2,1fr);margin-top:4px;">
          <button type="button" class="seg-btn" data-lab-start="mixed">實戰：四點拉吊</button>
          <button type="button" class="seg-btn" data-lab-start="clear_smash">實戰：高遠 / 跳殺</button>
          <button type="button" class="seg-btn" data-lab-start="showcase_jump_smash">示範：剪刀腳跳殺</button>
          <button type="button" class="seg-btn" data-lab-start="showcase_net_lunge">示範：網前跨步</button>
        </div>
      </div>
    `;

    panel.querySelectorAll('[data-fp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedFeederPattern = (btn as HTMLElement).dataset.fp as FeederPattern;
        this.renderTrainingPanel();
      });
    });
    panel.querySelectorAll('[data-fs]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedFeederSpeed = (btn as HTMLElement).dataset.fs as FeederSpeed;
        this.renderTrainingPanel();
      });
    });
    panel.querySelector('#btn-launch-feeder')?.addEventListener('click', () => {
      this.menuModalEl.classList.add('hidden');
      this.selectedMode = 'training';
      this.engine.startTrainingSession({
        mode: 'feeder',
        feederPattern: this.selectedFeederPattern,
        feederSpeed: this.selectedFeederSpeed,
      });
      this.syncHUDVisibility(true);
    });
    panel.querySelector('#btn-launch-footwork')?.addEventListener('click', () => {
      this.menuModalEl.classList.add('hidden');
      this.selectedMode = 'training';
      this.engine.startTrainingSession({ mode: 'footwork' });
      this.syncHUDVisibility(true);
    });
    panel.querySelector('#btn-launch-smash')?.addEventListener('click', () => {
      this.menuModalEl.classList.add('hidden');
      this.selectedMode = 'training';
      this.engine.startTrainingSession({ mode: 'smash_challenge' });
      this.syncHUDVisibility(true);
    });
    panel.querySelectorAll('[data-lab-start]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const drill = (btn as HTMLElement).dataset.labStart as TrainingDrill;
        this.selectedDrill = drill;
        this.selectedMode = 'training';
        this.menuModalEl.classList.add('hidden');
        this.engine.startTrainingSession({ mode: 'action_lab', drill });
        this.syncHUDVisibility(true);
      });
    });
  }

  public updateTrainingHud(state: TrainingHudState | null): void {
    if (!state) {
      this.trainingHudCardEl.classList.add('hidden');
      return;
    }
    this.trainingHudCardEl.classList.remove('hidden');
    this.trainingHudCardEl.innerHTML = `
      <div class="thud-head">
        <span class="thud-title">${state.titleZh}</span>
        ${state.isNewBest ? '<span class="thud-badge">NEW BEST</span>' : ''}
      </div>
      <div class="thud-metrics">
        <div><small>${state.primaryLabel}</small><b>${state.primaryValue}</b></div>
        <div><small>${state.secondaryLabel}</small><b>${state.secondaryValue}</b></div>
        <div><small>${state.bestLabel}</small><b>${state.bestValue}</b></div>
      </div>
      <div class="thud-actions">
        <button id="btn-training-restart" type="button" class="mini-btn">↻ 重來</button>
        <button id="btn-training-exit" type="button" class="mini-btn">← 返回選單</button>
      </div>
    `;
    this.trainingHudCardEl.querySelector('#btn-training-restart')?.addEventListener('click', () => {
      this.engine.restartCurrentTraining();
    });
    this.trainingHudCardEl.querySelector('#btn-training-exit')?.addEventListener('click', () => {
      this.trainingHudCardEl.classList.add('hidden');
      this.syncHUDVisibility(false);
      this.engine.returnToMenu();
      this.renderTrainingPanel();
      this.menuModalEl.classList.remove('hidden');
    });
  }

  private openCareerGuide(): void {
    this.careerGuideStep = 1;
    this.renderCareerGuideStep();
    this.careerGuideModalEl.classList.remove('hidden');
  }

  private dismissCareerGuide(): void {
    this.careerGuideModalEl.classList.add('hidden');
    if (!this.engine.careerData.career) {
      this.engine.careerData.career = createDefaultCareerProgress();
    }
    this.engine.careerData.career.careerGuideSeen = true;
    this.engine.saveManager.save(this.engine.careerData);
  }

  private applyAccessibilityClasses(): void {
    const bSize = this.engine.careerData.settings.buttonSize ?? 'standard';
    const mirrorOn = Boolean(this.engine.careerData.settings.leftHandMirror);
    this.root.classList.toggle('btn-size-large', bSize === 'large');
    this.root.classList.toggle('left-hand-mirror', mirrorOn);
  }

  private renderCareerGuideStep(): void {
    const steps: Array<{ icon: string; title: string; body: string }> = [
      {
        icon: '🏸',
        title: '1. 選球種',
        body: '對手一出手即可點「高遠／劈吊／平抽／殺球」，角色會自動跑位並抓時機揮拍。',
      },
      {
        icon: '🗺',
        title: '2. 拖落點',
        body: '滑動左下角小地圖（或桌機移動滑鼠）決定球要落在對手哪個角落。',
      },
      {
        icon: '⚡',
        title: '3. 長按跳殺',
        body: '長按「殺球」鍵起跳蓄力，放開瞬間打出高點重殺！',
      },
    ];
    const info = steps[this.careerGuideStep - 1];
    this.careerGuideModalEl.querySelector('#cg-icon')!.textContent = info.icon;
    this.careerGuideModalEl.querySelector('#cg-title')!.textContent = info.title;
    this.careerGuideModalEl.querySelector('#cg-body')!.textContent = info.body;
    this.careerGuideModalEl.querySelector('#cg-pills')!.innerHTML = [1, 2, 3]
      .map((n) => `<span class="cg-pill ${n === this.careerGuideStep ? 'active' : ''}">${n}/3</span>`)
      .join('');
    const nextBtn = this.careerGuideModalEl.querySelector('#btn-cg-next') as HTMLButtonElement;
    nextBtn.textContent = this.careerGuideStep === 3 ? '開始生涯' : '下一步';
  }

  private bindEvents(): void {
    // 6-Entry Main Menu Hub Navigation
    const navButtons = {
      quick: this.root.querySelector('#nav-quick')!,
      career: this.root.querySelector('#nav-career')!,
      tournament: this.root.querySelector('#nav-tournament')!,
      training: this.root.querySelector('#nav-training')!,
      online: this.root.querySelector('#nav-online')!,
    };
    const panels = {
      quick: this.root.querySelector('#tab-play-panel')!,
      career: this.root.querySelector('#tab-career-panel')!,
      tournament: this.root.querySelector('#tab-tournament-panel')!,
      training: this.root.querySelector('#tab-training-panel')!,
      online: this.root.querySelector('#tab-online-panel')!,
    };
    const startBtn = this.root.querySelector('#btn-start') as HTMLButtonElement;

    const activateHub = (key: keyof typeof navButtons) => {
      // the career guide belongs to the career page only
      if (key !== 'career') this.careerGuideModalEl.classList.add('hidden');
      (Object.keys(navButtons) as Array<keyof typeof navButtons>).forEach((k) => {
        navButtons[k].classList.toggle('active', k === key);
        panels[k].classList.toggle('hidden', k !== key);
      });
      if (key === 'quick') {
        this.selectedMode = 'pro21';
        startBtn.textContent = '踏上場館開戰';
        startBtn.classList.remove('hidden');
      } else if (key === 'training') {
        this.selectedMode = 'training';
        startBtn.classList.add('hidden');
        this.renderTrainingPanel();
      } else {
        startBtn.classList.add('hidden');
      }
      if (key === 'career') {
        this.renderCareerPanel();
        if (!this.engine.careerData.career?.careerGuideSeen) {
          this.openCareerGuide();
        }
      }
      if (key === 'tournament') this.renderTournamentPanel();
      if (key === 'online') this.renderOnlinePanel();
    };

    navButtons.quick.addEventListener('click', () => activateHub('quick'));
    navButtons.career.addEventListener('click', () => activateHub('career'));
    navButtons.tournament.addEventListener('click', () => activateHub('tournament'));
    navButtons.training.addEventListener('click', () => activateHub('training'));
    navButtons.online.addEventListener('click', () => activateHub('online'));
    this.root.querySelector('#nav-settings')!.addEventListener('click', () => {
      this.careerGuideModalEl.classList.add('hidden');
      this.settingsModalEl.classList.remove('hidden');
      this.syncSettingsUI();
    });

    // Match points & best-of segmented
    const ptBtns = this.root.querySelectorAll('#points-seg .seg-btn');
    ptBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        ptBtns.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedPoints = Number((btn as HTMLElement).dataset.points) as 11 | 15 | 21;
        this.engine.careerData.settings.matchPoints = this.selectedPoints;
        this.engine.saveManager.save(this.engine.careerData);
      });
    });

    const boBtns = this.root.querySelectorAll('#bestof-seg .seg-btn');
    boBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        boBtns.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedBestOf = Number((btn as HTMLElement).dataset.bestof) as 1 | 3;
        this.engine.careerData.settings.matchBestOf = this.selectedBestOf;
        this.engine.saveManager.save(this.engine.careerData);
      });
    });

    const discBtns = this.root.querySelectorAll('#discipline-seg .seg-btn');
    discBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        discBtns.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedDiscipline = ((btn as HTMLElement).dataset.discipline === 'doubles'
          ? 'doubles'
          : 'singles') as MatchDiscipline;
        this.engine.careerData.settings.matchDiscipline = this.selectedDiscipline;
        this.engine.saveManager.save(this.engine.careerData);
      });
    });

    // Original Arena Theme live switcher
    const arenaBtns = this.root.querySelectorAll('#arena-seg .seg-btn');
    arenaBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        arenaBtns.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedArena = (btn as HTMLElement).dataset.arena as ArenaThemeId;
        this.engine.setArenaTheme(this.selectedArena);
      });
    });

    // Day / evening lighting switcher (applies live behind the menu)
    const lightingBtns = this.root.querySelectorAll('#lighting-seg .seg-btn');
    lightingBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        lightingBtns.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.engine.setLightingMode((btn as HTMLElement).dataset.lighting as ArenaLightingMode);
      });
    });

    // Difficulty segmented
    const diffBtns = this.root.querySelectorAll('#diff-seg .seg-btn');
    diffBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        diffBtns.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedDiff = (btn as HTMLElement).dataset.diff as AIDifficulty;
      });
    });

    // Rival playstyle segmented (synced with Career tab)
    const styleBtns = this.root.querySelectorAll('#rival-style-seg .seg-btn');
    styleBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const rid = (btn as HTMLElement).dataset.rivalStyle!;
        styleBtns.forEach((b) => b.classList.toggle('selected', b === btn));
        this.engine.careerData.selectedRivalId = rid;
        this.engine.ai.rival = RIVALS.find((r) => r.id === rid) ?? RIVALS[0];
        this.engine.saveManager.save(this.engine.careerData);
        this.renderCareerPanel();
      });
    });

    // Drill segmented
    const drillBtns = this.root.querySelectorAll('#drill-seg .seg-btn');
    drillBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        drillBtns.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedDrill = (btn as HTMLElement).dataset.drill as TrainingDrill;
      });
    });

    // Control scheme & smart footwork assist in start menu
    const schemeBtns = this.root.querySelectorAll('#scheme-seg .seg-btn[data-scheme]');
    schemeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        schemeBtns.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedScheme = (btn as HTMLElement).dataset.scheme as ControlScheme;
        this.engine.input.scheme = this.selectedScheme;
        this.engine.careerData.settings.controlScheme = this.selectedScheme;
        this.engine.saveManager.save(this.engine.careerData);
        this.renderControlsLegend();
        this.engine.refreshTutorialPrompt();
      });
    });

    const menuAssistBtn = this.menuAssistBtnEl;
    menuAssistBtn.addEventListener('click', () => {
      this.selectedAssist = !this.selectedAssist;
      this.engine.assistFootwork = this.selectedAssist;
      this.engine.careerData.settings.assistFootwork = this.selectedAssist;
      this.engine.saveManager.save(this.engine.careerData);
      this.syncSettingsUI();
    });

    this.root.querySelector('#btn-start')!.addEventListener('click', () => {
      this.menuModalEl.classList.add('hidden');
      this.analyticsModalEl.classList.add('hidden');
      this.settingsModalEl.classList.add('hidden');
      this.engine.input.scheme = this.selectedScheme;
      this.engine.assistFootwork = this.selectedAssist;
      this.renderControlsLegend();
      this.engine.startGame(
        this.selectedMode,
        this.selectedDiff,
        this.selectedDrill,
        {
          pointsPerSet: this.selectedPoints,
          bestOf: this.selectedBestOf,
          discipline: this.selectedDiscipline,
        }
      );
      this.syncHUDVisibility(true);
    });

    this.root.querySelector('#btn-resume')!.addEventListener('click', () => {
      this.pauseModalEl.classList.add('hidden');
      this.engine.input.onTogglePause?.();
    });

    this.root.querySelector('#btn-quit')!.addEventListener('click', () => {
      this.pauseModalEl.classList.add('hidden');
      if (this.engine.onlineActive) {
        this.engine.leaveOnlineMatch();
      }
      this.syncHUDVisibility(false);
      this.renderCareerPanel();
      this.renderOnlinePanel();
      this.menuModalEl.classList.remove('hidden');
      this.engine.returnToMenu();
    });

    this.root.querySelector('#btn-adaptive-diff')?.addEventListener('click', () => {
      const ad = this.engine.careerData.adaptiveDifficulty ?? createDefaultAdaptiveDifficulty();
      ad.enabled = !ad.enabled;
      this.engine.careerData.adaptiveDifficulty = ad;
      this.engine.saveManager.save(this.engine.careerData);
      const btn = this.root.querySelector('#btn-adaptive-diff') as HTMLButtonElement | null;
      const hint = this.root.querySelector('#adaptive-diff-hint') as HTMLElement | null;
      if (btn) {
        btn.classList.toggle('selected', ad.enabled);
        btn.textContent = `🎯 自適應難度：${ad.enabled ? '開' : '關'}`;
      }
      if (hint) hint.textContent = formatAdaptiveStatusZh(ad);
    });

    this.root.querySelector('#btn-open-achievements')?.addEventListener('click', () => {
      this.openAchievementsModal();
    });
    this.root.querySelector('#btn-ach-close')?.addEventListener('click', () => {
      this.root.querySelector('#achievements-modal')?.classList.add('hidden');
    });
    this.root.querySelectorAll('[data-ach-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.achFilter = (btn as HTMLElement).dataset.achCat as AchievementCategory | 'all';
        this.root.querySelectorAll('[data-ach-cat]').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        this.renderAchievementsGrid();
      });
    });

    this.root.querySelector('#btn-share-card')?.addEventListener('click', () => {
      this.openShareCardModal();
    });
    this.root.querySelector('#btn-share-close')?.addEventListener('click', () => {
      this.root.querySelector('#share-card-modal')?.classList.add('hidden');
    });
    this.root.querySelector('#btn-share-copy')?.addEventListener('click', async () => {
      await this.copyShareCardImage();
    });
    this.root.querySelector('#btn-share-download')?.addEventListener('click', () => {
      this.downloadShareCardImage();
    });

    this.root.querySelector('#btn-rematch')!.addEventListener('click', () => {
      this.analyticsModalEl.classList.add('hidden');
      if (this.engine.onlineActive) {
        this.engine.leaveOnlineMatch();
        this.syncHUDVisibility(false);
        this.renderOnlinePanel();
        this.menuModalEl.classList.remove('hidden');
        (this.root.querySelector('#nav-online') as HTMLElement | null)?.click();
        this.engine.returnToMenu();
        return;
      }
      this.engine.startGame(
        this.selectedMode,
        this.selectedDiff,
        this.selectedDrill,
        {
          pointsPerSet: this.selectedPoints,
          bestOf: this.selectedBestOf,
          discipline: this.selectedDiscipline,
        }
      );
      this.syncHUDVisibility(true);
    });

    this.root.querySelector('#btn-back-menu')!.addEventListener('click', () => {
      this.analyticsModalEl.classList.add('hidden');
      if (this.engine.onlineActive) {
        this.engine.leaveOnlineMatch();
      }
      this.syncHUDVisibility(false);
      this.renderCareerPanel();
      this.renderOnlinePanel();
      this.menuModalEl.classList.remove('hidden');
      this.engine.returnToMenu();
    });

    this.trainWeaknessBtnEl.addEventListener('click', () => {
      const drill = this.recommendedDrill ?? 'mixed';
      this.analyticsModalEl.classList.add('hidden');
      this.selectedMode = 'training';
      this.selectedDrill = drill;
      this.engine.startGame('training', this.selectedDiff, drill);
      this.syncHUDVisibility(true);
    });

    // Settings Drawer Entry & Options
    this.root.querySelector('#btn-settings')!.addEventListener('click', () => {
      if (this.engine.phase === 'RALLY' || this.engine.phase === 'SERVING') {
        this.engine.input.onTogglePause?.();
        this.pauseModalEl.classList.add('hidden');
      }
      this.syncSettingsUI();
      this.settingsModalEl.classList.remove('hidden');
    });

    const closeSettings = () => {
      this.settingsModalEl.classList.add('hidden');
      if (this.engine.phase === 'PAUSED') {
        this.engine.input.onTogglePause?.();
      }
    };
    this.root.querySelector('#btn-close-settings')!.addEventListener('click', closeSettings);
    this.settingsModalEl.addEventListener('click', (e) => {
      if (e.target === this.settingsModalEl) closeSettings();
    });

    this.settingCamBtnEl.addEventListener('click', () => {
      this.engine.input.onToggleCamera?.();
      this.syncSettingsUI();
    });

    this.settingFpBtnEl.addEventListener('click', () => {
      const next = this.engine.cameraRig.preset === 'first_person' ? 'immersive' : 'first_person';
      this.engine.setCameraPreset(next);
      this.syncSettingsUI();
    });

    this.settingTouchBtnEl.addEventListener('click', () => {
      this.engine.input.touchPreview = !this.engine.input.touchPreview;
      if (!this.engine.input.shouldShowTouchUI()) {
        this.engine.input.releaseTouchAimLock();
      }
      this.engine.careerData.settings.touchPreview = this.engine.input.touchPreview;
      this.engine.saveManager.save(this.engine.careerData);
      this.syncSettingsUI();
      this.renderControlsLegend();
      this.engine.refreshTutorialPrompt();
      const playing = !this.scoreboardEl.classList.contains('hidden');
      if (!playing) {
      this.lineCallCardEl.classList.add('hidden');
      this.quickCallBadgeEl.classList.add('hidden');
      this.challengeBtnEl.classList.add('hidden');
      this.doublesHudBarEl.classList.add('hidden');
    } else if (this.engine.match.discipline !== 'doubles' || this.engine.match.mode === 'tutorial' || this.engine.match.mode === 'training') {
      this.doublesHudBarEl.classList.add('hidden');
    }
    this.syncTouchLayout(playing);
    });

    this.root.querySelector('#btn-menu-tutorial')!.addEventListener('click', () => {
      this.menuModalEl.classList.add('hidden');
      this.analyticsModalEl.classList.add('hidden');
      this.settingsModalEl.classList.add('hidden');
      this.engine.startTutorial();
      this.syncHUDVisibility(true);
    });

    this.root.querySelector('#btn-setting-tutorial')!.addEventListener('click', () => {
      this.settingsModalEl.classList.add('hidden');
      this.menuModalEl.classList.add('hidden');
      this.analyticsModalEl.classList.add('hidden');
      this.engine.startTutorial();
      this.syncHUDVisibility(true);
    });

    this.root.querySelector('#btn-skip-tutorial')!.addEventListener('click', () => {
      this.engine.skipTutorial();
      this.syncHUDVisibility(true);
    });

    this.hawkEyeSkipEl.addEventListener('click', () => {
      this.engine.skipHawkEye();
    });
    this.yieldPartnerBtnEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.engine.toggleYieldToPartner();
    });
    this.root.querySelector('#btn-skip-replay')?.addEventListener('click', () => {
      this.engine.skipHighlightReplay();
    });
    window.addEventListener('keydown', (e) => {
      if (this.engine.phase === 'HIGHLIGHT_REPLAY' && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) {
        e.preventDefault();
        this.engine.skipHighlightReplay();
        return;
      }
      if (this.engine.phase === 'HAWKEYE' && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) {
        e.preventDefault();
        this.engine.skipHawkEye();
        return;
      }
      if (e.code === 'KeyQ' && this.engine.match.discipline === 'doubles' && this.engine.phase === 'RALLY') {
        e.preventDefault();
        this.engine.toggleYieldToPartner();
      }
    });

    this.settingJoystickBtnEl.addEventListener('click', () => {
      const next = !(this.engine.careerData.settings.joystickMove ?? false);
      this.engine.setTouchJoystickMode(next);
      this.syncSettingsUI();
      this.syncTouchLayout(!this.scoreboardEl.classList.contains('hidden'));
    });

    this.settingAssistBtnEl.addEventListener('click', () => {
      this.selectedAssist = !this.engine.assistFootwork;
      this.engine.assistFootwork = this.selectedAssist;
      this.engine.careerData.settings.assistFootwork = this.selectedAssist;
      this.engine.saveManager.save(this.engine.careerData);
      this.syncSettingsUI();
    });

    this.settingAidBtnEl.addEventListener('click', () => {
      this.engine.showLandingAid = !this.engine.showLandingAid;
      this.engine.careerData.settings.showLandingAid = this.engine.showLandingAid;
      this.engine.saveManager.save(this.engine.careerData);
      this.syncSettingsUI();
    });

    this.settingFxBtnEl.addEventListener('click', () => {
      this.engine.setHitEffectsEnabled(!(this.engine.careerData.settings.hitEffects ?? true));
      this.syncSettingsUI();
    });

    this.settingHapticsBtnEl.addEventListener('click', () => {
      const next = !(this.engine.careerData.settings.hapticsEnabled ?? true);
      this.engine.careerData.settings.hapticsEnabled = next;
      this.engine.saveManager.save(this.engine.careerData);
      this.syncSettingsUI();
    });

    this.settingSoundBtnEl.addEventListener('click', () => {
      const nextMuted = !this.engine.sound.muted;
      this.engine.sound.setMuted(nextMuted);
      this.engine.commentary.setMuted(nextMuted);
      this.engine.sound.playUIClick();
      this.syncSettingsUI();
    });

    this.settingMasterVolEl.addEventListener('input', () => {
      const val = Number(this.settingMasterVolEl.value) / 100;
      this.engine.sound.unlock();
      this.engine.sound.setMasterVolume(val);
      this.engine.commentary.setMasterVolume(val);
      this.engine.careerData.settings.masterVolume = val;
      this.engine.saveManager.save(this.engine.careerData);
      this.settingMasterValEl.textContent = `${this.settingMasterVolEl.value}%`;
    });

    this.settingSfxVolEl.addEventListener('input', () => {
      const val = Number(this.settingSfxVolEl.value) / 100;
      this.engine.sound.unlock();
      this.engine.sound.setSfxVolume(val);
      this.engine.careerData.settings.sfxVolume = val;
      this.engine.saveManager.save(this.engine.careerData);
      this.settingSfxValEl.textContent = `${this.settingSfxVolEl.value}%`;
    });

    this.settingCrowdVolEl.addEventListener('input', () => {
      const val = Number(this.settingCrowdVolEl.value) / 100;
      this.engine.sound.unlock();
      this.engine.sound.setCrowdVolume(val);
      this.engine.careerData.settings.crowdVolume = val;
      this.engine.saveManager.save(this.engine.careerData);
      this.settingCrowdValEl.textContent = `${this.settingCrowdVolEl.value}%`;
    });

    this.settingUmpireVolEl.addEventListener('input', () => {
      const val = Number(this.settingUmpireVolEl.value) / 100;
      this.engine.sound.unlock();
      this.engine.sound.setUmpireVolume(val);
      this.engine.careerData.settings.umpireVolume = val;
      this.engine.saveManager.save(this.engine.careerData);
      this.settingUmpireValEl.textContent = `${this.settingUmpireVolEl.value}%`;
    });

    this.settingShoutVolEl.addEventListener('input', () => {
      const val = Number(this.settingShoutVolEl.value) / 100;
      this.engine.sound.unlock();
      this.engine.sound.setShoutVolume(val);
      this.engine.careerData.settings.shoutVolume = val;
      this.engine.saveManager.save(this.engine.careerData);
      this.settingShoutValEl.textContent = `${this.settingShoutVolEl.value}%`;
    });

    this.settingBgmVolEl.addEventListener('input', () => {
      const val = Number(this.settingBgmVolEl.value) / 100;
      this.engine.sound.unlock();
      this.engine.sound.setBgmVolume(val);
      this.engine.careerData.settings.bgmVolume = val;
      this.engine.saveManager.save(this.engine.careerData);
      this.settingBgmValEl.textContent = `${this.settingBgmVolEl.value}%`;
    });

    document.getElementById('setting-menu-music-btn')?.addEventListener('click', () => {
      const next = !(this.engine.careerData.settings.menuMusicEnabled ?? true);
      this.engine.sound.unlock();
      this.engine.sound.setMenuMusicEnabled(next);
      this.engine.careerData.settings.menuMusicEnabled = next;
      this.engine.saveManager.save(this.engine.careerData);
      this.syncSettingsUI();
    });

    this.settingSynthBgmBtnEl.addEventListener('click', () => {
      const next = !(this.engine.careerData.settings.synthBgmEnabled ?? false);
      this.engine.sound.unlock();
      this.engine.sound.setSynthBgmEnabled(next);
      this.engine.careerData.settings.synthBgmEnabled = next;
      this.engine.saveManager.save(this.engine.careerData);
      this.syncSettingsUI();
    });

    this.settingCommentaryBtnEl.addEventListener('click', () => {
      const next = !(this.engine.careerData.settings.commentaryEnabled ?? true);
      this.engine.commentary.setEnabled(next);
      this.engine.careerData.settings.commentaryEnabled = next;
      this.engine.saveManager.save(this.engine.careerData);
      this.syncSettingsUI();
    });

    this.settingCommentaryVolEl.addEventListener('input', () => {
      const val = Number(this.settingCommentaryVolEl.value) / 100;
      this.engine.commentary.setVolume(val);
      this.engine.careerData.settings.commentaryVolume = val;
      this.engine.saveManager.save(this.engine.careerData);
      this.settingCommentaryValEl.textContent = `${this.settingCommentaryVolEl.value}%`;
    });

    this.settingCommentarySubBtnEl.addEventListener('click', () => {
      const next = !(this.engine.careerData.settings.commentarySubtitles ?? false);
      this.engine.commentary.setSubtitlesEnabled(next);
      this.engine.careerData.settings.commentarySubtitles = next;
      this.engine.saveManager.save(this.engine.careerData);
      this.syncSettingsUI();
    });

    this.root.querySelectorAll('#setting-btnsize-seg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const size = (btn as HTMLElement).dataset.bsize as 'standard' | 'large';
        this.engine.setButtonSize(size);
        this.applyAccessibilityClasses();
        this.syncSettingsUI();
      });
    });

    this.root.querySelector('#setting-mirror-btn')?.addEventListener('click', () => {
      const next = !(this.engine.careerData.settings.leftHandMirror ?? false);
      this.engine.setLeftHandMirror(next);
      this.applyAccessibilityClasses();
      this.syncSettingsUI();
    });

    this.root.querySelectorAll('#setting-quality-seg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = (btn as HTMLElement).dataset.q as GraphicsQualitySetting;
        this.engine.setGraphicsQuality(q);
        this.syncSettingsUI();
      });
    });

    this.root.querySelector('#btn-save-online-url')?.addEventListener('click', () => {
      const inp = this.root.querySelector('#setting-online-url') as HTMLInputElement;
      const status = this.root.querySelector('#online-url-status')!;
      const saved = this.engine.setOnlineServerUrl(inp.value);
      inp.value = saved;
      status.textContent = `✅ 已套用伺服器：${saved}`;
      this.renderOnlinePanel();
    });

    this.root.querySelector('#btn-reset-online-url')?.addEventListener('click', () => {
      const inp = this.root.querySelector('#setting-online-url') as HTMLInputElement;
      const status = this.root.querySelector('#online-url-status')!;
      const saved = this.engine.setOnlineServerUrl(DEFAULT_ONLINE_SERVER_URL);
      inp.value = saved;
      status.textContent = `↩ 已重設為本機：${saved}`;
      this.renderOnlinePanel();
    });

    this.root.querySelector('#btn-export-save')?.addEventListener('click', () => {
      const json = exportSaveJson(this.engine.careerData);
      const area = this.root.querySelector('#save-json-input') as HTMLTextAreaElement;
      const status = this.root.querySelector('#save-io-status')!;
      area.value = json;
      area.select?.();
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(json).catch(() => {});
      }
      status.textContent = `已匯出 v4 存檔（${json.length} 字元）`;
    });

    this.root.querySelector('#btn-import-save')?.addEventListener('click', () => {
      const area = this.root.querySelector('#save-json-input') as HTMLTextAreaElement;
      const status = this.root.querySelector('#save-io-status')!;
      const res = this.engine.importCareerSaveJson(area.value);
      if (res.ok) {
        status.textContent = '✅ 匯入成功，已更新球員與進度';
        this.renderCareerPanel();
        this.syncSettingsUI();
        this.updateSaveBadge();
      } else {
        status.textContent = `⚠️ ${res.error ?? '匯入失敗'}`;
      }
    });

    this.root.querySelector('#btn-pause')!.addEventListener('click', () => {
      this.engine.input.onTogglePause?.();
    });

    this.challengeBtnEl.addEventListener('click', () => {
      this.engine.requestPlayerChallenge();
    });

    this.matchIntroEl.addEventListener('click', () => {
      this.engine.skipMatchIntro();
    });

    this.root.querySelector('#btn-next-set')!.addEventListener('click', () => {
      this.engine.continueFromSetBreak();
    });

    this.root.querySelector('#btn-cg-skip')?.addEventListener('click', () => {
      this.dismissCareerGuide();
    });
    this.root.querySelector('#btn-cg-next')?.addEventListener('click', () => {
      if (this.careerGuideStep < 3) {
        this.careerGuideStep = (this.careerGuideStep + 1) as 1 | 2 | 3;
        this.renderCareerGuideStep();
      } else {
        this.dismissCareerGuide();
      }
    });

    this.root.querySelector('#btn-close-bracket')!.addEventListener('click', () => {
      this.bracketModalEl.classList.add('hidden');
    });

    this.root.querySelector('#btn-view-bracket')!.addEventListener('click', () => {
      this.analyticsModalEl.classList.add('hidden');
      this.showBracketModal();
    });

    this.root.querySelector('#btn-play-next-bracket')!.addEventListener('click', () => {
      this.bracketModalEl.classList.add('hidden');
      this.menuModalEl.classList.add('hidden');
      if (this.engine.playNextTournamentMatch()) {
        this.syncHUDVisibility(true);
      }
    });

    // Training Lab controls
    const labDrill = this.root.querySelector('#lab-drill') as HTMLSelectElement;
    labDrill.addEventListener('change', () => {
      this.selectedDrill = labDrill.value as TrainingDrill;
      this.engine.setTrainingDrill(this.selectedDrill);
    });

    this.slowMoSelectEl.addEventListener('change', () => {
      this.engine.setTimeScale(parseFloat(this.slowMoSelectEl.value));
    });

    this.orbitBtnEl.addEventListener('click', () => {
      const next = !this.engine.cameraRig.orbitMode;
      this.engine.setOrbitInspection(next);
      this.orbitBtnEl.classList.toggle('active', next);
    });

    this.setupTouchControls();
    this.syncSettingsUI();
  }

  private syncSettingsUI(): void {
    const camLabel = CAMERA_PRESET_LABELS[this.engine.cameraRig.preset];
    const isTouch = this.engine.input.shouldShowTouchUI();
    const joyOn = Boolean(this.engine.careerData.settings.joystickMove);
    this.settingCamBtnEl.textContent = camLabel;
    const fpOn = this.engine.cameraRig.preset === 'first_person';
    this.settingFpBtnEl.textContent = fpOn ? '開啟' : '關閉';
    this.settingFpBtnEl.classList.toggle('off', !fpOn);
    this.settingTouchBtnEl.textContent = isTouch ? '開啟' : '關閉';
    this.settingTouchBtnEl.classList.toggle('off', !isTouch);
    this.settingJoystickBtnEl.textContent = joyOn ? '開啟' : '關閉';
    this.settingJoystickBtnEl.classList.toggle('off', !joyOn);
    this.settingAssistBtnEl.textContent = this.selectedAssist ? '開啟' : '關閉';
    this.settingAssistBtnEl.classList.toggle('off', !this.selectedAssist);
    this.settingAidBtnEl.textContent = this.engine.showLandingAid ? '開啟' : '關閉';
    this.settingAidBtnEl.classList.toggle('off', !this.engine.showLandingAid);
    const hapOn = this.engine.careerData.settings.hapticsEnabled ?? true;
    const fxOn = this.engine.careerData.settings.hitEffects ?? true;
    this.settingFxBtnEl.textContent = fxOn ? '開啟' : '關閉';
    this.settingFxBtnEl.classList.toggle('off', !fxOn);
    this.settingHapticsBtnEl.textContent = hapOn ? '開啟' : '關閉';
    this.settingHapticsBtnEl.classList.toggle('off', !hapOn);
    this.settingSoundBtnEl.textContent = this.engine.sound.muted ? '靜音' : '開啟';
    this.settingSoundBtnEl.classList.toggle('off', this.engine.sound.muted);
    const mv = Math.round((this.engine.careerData.settings.masterVolume ?? 0.85) * 100);
    const sv = Math.round((this.engine.careerData.settings.sfxVolume ?? 0.90) * 100);
    const cv = Math.round((this.engine.careerData.settings.crowdVolume ?? 0.70) * 100);
    const uv = Math.round((this.engine.careerData.settings.umpireVolume ?? 0.85) * 100);
    const shv = Math.round((this.engine.careerData.settings.shoutVolume ?? 0.75) * 100);
    const bv = Math.round((this.engine.careerData.settings.bgmVolume ?? 0.35) * 100);
    this.settingMasterVolEl.value = String(mv);
    this.settingSfxVolEl.value = String(sv);
    this.settingCrowdVolEl.value = String(cv);
    this.settingUmpireVolEl.value = String(uv);
    this.settingShoutVolEl.value = String(shv);
    this.settingBgmVolEl.value = String(bv);
    this.settingMasterValEl.textContent = `${mv}%`;
    this.settingSfxValEl.textContent = `${sv}%`;
    this.settingCrowdValEl.textContent = `${cv}%`;
    this.settingUmpireValEl.textContent = `${uv}%`;
    this.settingShoutValEl.textContent = `${shv}%`;
    this.settingBgmValEl.textContent = `${bv}%`;
    const menuBtn = document.getElementById('setting-menu-music-btn');
    if (menuBtn) {
      const menuOn = this.engine.careerData.settings.menuMusicEnabled ?? true;
      menuBtn.textContent = menuOn ? '開啟' : '關閉';
      menuBtn.classList.toggle('off', !menuOn);
    }
    const synthOn = Boolean(this.engine.careerData.settings.synthBgmEnabled);
    this.settingSynthBgmBtnEl.textContent = synthOn ? '開啟' : '關閉';
    this.settingSynthBgmBtnEl.classList.toggle('off', !synthOn);
    const commOn = this.engine.careerData.settings.commentaryEnabled ?? true;
    this.settingCommentaryBtnEl.textContent = commOn ? '開啟' : '關閉';
    this.settingCommentaryBtnEl.classList.toggle('off', !commOn);
    const comv = Math.round((this.engine.careerData.settings.commentaryVolume ?? 0.85) * 100);
    this.settingCommentaryVolEl.value = String(comv);
    this.settingCommentaryValEl.textContent = `${comv}%`;
    const urlInp = this.root.querySelector('#setting-online-url') as HTMLInputElement | null;
    if (urlInp) urlInp.value = this.engine.online.serverUrl;
    const qSet = this.engine.careerData.settings.graphicsQuality ?? 'auto';
    this.root.querySelectorAll('#setting-btnsize-seg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const size = (btn as HTMLElement).dataset.bsize as 'standard' | 'large';
        this.engine.setButtonSize(size);
        this.applyAccessibilityClasses();
        this.syncSettingsUI();
      });
    });

    this.root.querySelector('#setting-mirror-btn')?.addEventListener('click', () => {
      const next = !(this.engine.careerData.settings.leftHandMirror ?? false);
      this.engine.setLeftHandMirror(next);
      this.applyAccessibilityClasses();
      this.syncSettingsUI();
    });

    this.root.querySelectorAll('#setting-quality-seg .seg-btn').forEach((btn) => {
      btn.classList.toggle('selected', (btn as HTMLElement).dataset.q === qSet);
    });
    const qTierEl = this.root.querySelector('#val-quality-tier');
    if (qTierEl) {
      qTierEl.textContent = `目前：${QUALITY_PRESETS[this.engine.getEffectiveQualityTier()].labelZh}`;
    }
    const bSize = this.engine.careerData.settings.buttonSize ?? 'standard';
    this.root.querySelectorAll('#setting-btnsize-seg .seg-btn').forEach((btn) => {
      btn.classList.toggle('selected', (btn as HTMLElement).dataset.bsize === bSize);
    });
    const mirrorOn = Boolean(this.engine.careerData.settings.leftHandMirror);
    const mirrorBtn = this.root.querySelector('#setting-mirror-btn');
    if (mirrorBtn) {
      mirrorBtn.textContent = mirrorOn ? '開啟' : '關閉';
      mirrorBtn.classList.toggle('off', !mirrorOn);
    }
    const commSubOn = Boolean(this.engine.careerData.settings.commentarySubtitles);
    this.settingCommentarySubBtnEl.textContent = commSubOn ? '開啟' : '關閉';
    this.settingCommentarySubBtnEl.classList.toggle('off', !commSubOn);

    this.menuAssistBtnEl.classList.toggle('selected', this.selectedAssist);
    this.menuAssistBtnEl.textContent = this.selectedAssist ? '🦶 輔助步法：開' : '🦶 輔助步法：關';
  }

  private syncTouchLayout(playing: boolean): void {
    const isTouch = this.engine.input.shouldShowTouchUI();
    const joyOn = Boolean(this.engine.careerData.settings.joystickMove);
    this.root.classList.toggle('touch-active', playing && isTouch);
    this.touchControlsEl.classList.toggle('hidden', !playing || !isTouch);
    this.controlsCardEl.classList.toggle('hidden', !playing || isTouch);
    this.touchMinimapEl.classList.toggle('hidden', joyOn);
    this.touchJoystickEl.classList.toggle('hidden', !joyOn);
    this.touchSplitBtnEl.classList.toggle('hidden', !joyOn);
    if (playing && isTouch && !joyOn) {
      this.drawMinimap();
      this.maybeShowMinimapLegend();
    } else if (this.minimapLegendEl) {
      this.minimapLegendEl.classList.add('hidden');
    }
  }

  private dismissMinimapLegend(): void {
    if (this.minimapLegendTimer !== null) {
      window.clearTimeout(this.minimapLegendTimer);
      this.minimapLegendTimer = null;
    }
    this.minimapLegendEl?.classList.add('hidden');
    if (!this.engine.careerData.minimapHintSeen) {
      this.engine.careerData.minimapHintSeen = true;
      this.engine.saveManager.save(this.engine.careerData);
    }
  }

  private maybeShowMinimapLegend(): void {
    if (this.engine.match.mode === 'tutorial' || this.engine.careerData.minimapHintSeen) {
      this.minimapLegendEl?.classList.add('hidden');
      return;
    }
    this.minimapLegendEl.classList.remove('hidden');
    if (this.minimapLegendTimer !== null) window.clearTimeout(this.minimapLegendTimer);
    this.minimapLegendTimer = window.setTimeout(() => this.dismissMinimapLegend(), 6000);
  }

  private setupTouchControls(): void {
    // 1. Bottom-Left Opponent Half-Court Minimap Aiming (retains aim on release, multi-touch safe)
    const minimapEl = this.touchMinimapEl;
    const minimapCanvas = this.minimapCanvasEl;
    let minimapTouchId: number | null = null;
    let minimapMouseDown = false;

    const updateMinimapFromPoint = (clientX: number, clientY: number) => {
      const rect = minimapCanvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const padX = (12 / minimapCanvas.width) * rect.width;
      const padTop = (16 / minimapCanvas.height) * rect.height;
      const padBot = (16 / minimapCanvas.height) * rect.height;
      const cw = Math.max(1, rect.width - padX * 2);
      const ch = Math.max(1, rect.height - padTop - padBot);

      const u = Math.max(0, Math.min(1, (clientX - rect.left - padX) / cw));
      const v = Math.max(0, Math.min(1, (clientY - rect.top - padTop) / ch));
      // Top = Baseline (-1), Bottom = Net (+1); Left = -1, Right = +1
      this.engine.input.setMinimapAim(u * 2 - 1, v * 2 - 1);
      if (this.engine.match.mode !== 'tutorial' && !this.engine.careerData.minimapHintSeen) {
        this.dismissMinimapLegend();
      }
      this.drawMinimap();
    };

    minimapEl.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.engine.sound.unlock();
      const t = e.changedTouches[0];
      if (!t) return;
      minimapTouchId = t.identifier;
      updateMinimapFromPoint(t.clientX, t.clientY);
    }, { passive: false });

    minimapEl.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === minimapTouchId) {
          updateMinimapFromPoint(t.clientX, t.clientY);
        }
      }
    }, { passive: false });

    const endMinimapTouch = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === minimapTouchId) {
          minimapTouchId = null;
        }
      }
      // Note: aimTargetX/Z intentionally retained when finger lifts!
    };
    minimapEl.addEventListener('touchend', endMinimapTouch);
    minimapEl.addEventListener('touchcancel', endMinimapTouch);

    minimapEl.addEventListener('mousedown', (e) => {
      minimapMouseDown = true;
      updateMinimapFromPoint(e.clientX, e.clientY);
    });
    window.addEventListener('mousemove', (e) => {
      if (minimapMouseDown) updateMinimapFromPoint(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', () => {
      minimapMouseDown = false;
    });

    // 2. Optional Advanced Joystick Movement
    const joy = this.touchJoystickEl;
    const knob = this.root.querySelector('#touch-knob') as HTMLElement;
    let activeJoyTouchId: number | null = null;

    const updateJoy = (clientX: number, clientY: number) => {
      const rect = joy.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.42;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.engine.input.touchMoveX = dx / maxR;
      this.engine.input.touchMoveZ = dy / maxR;
      this.engine.input.touchSprint = dist > maxR * 0.85;
    };

    joy.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.engine.sound.unlock();
      const t = e.changedTouches[0];
      activeJoyTouchId = t.identifier;
      updateJoy(t.clientX, t.clientY);
    }, { passive: false });

    joy.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === activeJoyTouchId) updateJoy(t.clientX, t.clientY);
      }
    }, { passive: false });

    const endJoy = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === activeJoyTouchId) {
          activeJoyTouchId = null;
          knob.style.transform = 'translate(0px, 0px)';
          this.engine.input.touchMoveX = 0;
          this.engine.input.touchMoveZ = 0;
          this.engine.input.touchSprint = false;
        }
      }
    };
    joy.addEventListener('touchend', endJoy);
    joy.addEventListener('touchcancel', endJoy);

    // Split step quick thumb button (joystick mode)
    this.touchSplitBtnEl.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.engine.input.triggerTouchSplitStep();
    }, { passive: false });
    this.touchSplitBtnEl.addEventListener('click', () => {
      this.engine.input.triggerTouchSplitStep();
    });

    // 3. Right-Side 4 Shot Buttons (NO drag-to-aim; Smash retains long-press jump smash; multi-touch safe)
    this.root.querySelectorAll('.touch-shot-btn').forEach((btn) => {
      const el = btn as HTMLElement;
      const intent = el.dataset.intent as ShotIntent;
      let downTime = 0;
      let activeTouchId: number | null = null;
      let mouseActive = false;

      const onStart = () => {
        downTime = performance.now();
        el.classList.add('pressed');
        if (intent === 'attack') {
          this.engine.input.setTouchChargeActive(true);
        }
      };

      const onEnd = () => {
        el.classList.remove('pressed');
        const heldMs = performance.now() - downTime;
        const jump = intent === 'attack' && heldMs >= 130;
        if (intent === 'attack') {
          this.engine.input.setTouchChargeActive(false);
        }
        this.engine.input.triggerTouchShot(intent, jump);
      };

      el.addEventListener('touchstart', (e) => {
        e.preventDefault();
        this.engine.sound.unlock();
        if (activeTouchId !== null) return;
        const t = e.changedTouches[0];
        if (!t) return;
        activeTouchId = t.identifier;
        onStart();
      }, { passive: false });

      const finishTouch = (e: TouchEvent) => {
        e.preventDefault();
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier === activeTouchId) {
            activeTouchId = null;
            onEnd();
          }
        }
      };
      el.addEventListener('touchend', finishTouch, { passive: false });
      el.addEventListener('touchcancel', finishTouch, { passive: false });

      el.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        mouseActive = true;
        onStart();
      });
      window.addEventListener('mouseup', () => {
        if (mouseActive) {
          mouseActive = false;
          onEnd();
        }
      });
    });
  }

  private drawMinimap(): void {
    const canvas = this.minimapCanvasEl;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const padX = 12;
    const padTop = 16;
    const padBot = 16;
    const cw = w - padX * 2;
    const ch = h - padTop - padBot;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(7, 17, 30, 0.9)';
    ctx.fillRect(0, 0, w, h);

    // Opponent half-court surface
    ctx.fillStyle = '#156b4c';
    ctx.fillRect(padX, padTop, cw, ch);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(padX, padTop, cw, ch);

    // Singles sidelines & service lines
    const singlesInset = cw * ((COURT.DOUBLES_HALF_WIDTH - COURT.SINGLES_HALF_WIDTH) / COURT.DOUBLES_WIDTH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    // Left & right singles lines
    ctx.moveTo(padX + singlesInset, padTop);
    ctx.lineTo(padX + singlesInset, padTop + ch);
    ctx.moveTo(padX + cw - singlesInset, padTop);
    ctx.lineTo(padX + cw - singlesInset, padTop + ch);
    // Short service line (z = -1.98 out of -6.70 -> ~70.4% down from top)
    const shortY = padTop + ch * (1 - COURT.SHORT_SERVICE_LINE / COURT.HALF_LENGTH);
    ctx.moveTo(padX, shortY);
    ctx.lineTo(padX + cw, shortY);
    // Center line (between short service line and baseline)
    ctx.moveTo(padX + cw / 2, padTop);
    ctx.lineTo(padX + cw / 2, shortY);
    const isDoubles = this.engine.match.discipline === 'doubles';
    if (isDoubles) {
      // Doubles back service line (5.94m from net -> 0.76m in front of 6.70m baseline)
      const backSvcY = padTop + ch * (1 - COURT.DOUBLES_LONG_SERVICE_LINE / COURT.HALF_LENGTH);
      ctx.moveTo(padX, backSvcY);
      ctx.lineTo(padX + cw, backSvcY);
    }
    ctx.stroke();

    if (isDoubles) {
      // Highlight outer doubles sidelines subtly
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(padX, padTop, cw, ch);
    }

    // Net bar at bottom
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(padX - 3, padTop + ch);
    ctx.lineTo(padX + cw + 3, padTop + ch);
    ctx.stroke();

    // Orientation labels
    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.font = '700 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isDoubles ? '雙打底線' : '底線', w / 2, 11);
    ctx.fillStyle = '#fde047';
    ctx.fillText('球網', w / 2, h - 4);

    const drawPlayerDot = (wx: number, wz: number, color: string, label: string, clampOpp: boolean) => {
      const u = Math.max(0.06, Math.min(0.94, (wx + COURT.DOUBLES_HALF_WIDTH) / COURT.DOUBLES_WIDTH));
      const rawV = clampOpp
        ? (wz + COURT.HALF_LENGTH) / COURT.HALF_LENGTH
        : 1 - Math.min(1, Math.max(0, wz / COURT.HALF_LENGTH));
      const v = clampOpp
        ? Math.max(0.06, Math.min(0.94, rawV))
        : Math.max(0.86, Math.min(0.98, 0.88 + (1 - rawV) * 0.1));
      const px = padX + u * cw;
      const py = padTop + v * ch;
      ctx.beginPath();
      ctx.arc(px, py, clampOpp ? 5.0 : 4.2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.font = '700 7.5px system-ui, sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.fillText(label, px, clampOpp ? Math.max(padTop + 9, py - 6.8) : py - 6.2);
    };

    if (isDoubles) {
      const pos = this.engine.getDoublesPositions();
      drawPlayerDot(pos.ai1.x, pos.ai1.z, '#ef4444', '敵1', true);
      drawPlayerDot(pos.ai2.x, pos.ai2.z, '#f59e0b', '敵2', true);
      // Mirror player & partner right along the net edge so all 4 athletes are visible simultaneously
      drawPlayerDot(pos.player.x, pos.player.z, '#38bdf8', '我', false);
      drawPlayerDot(pos.partner.x, pos.partner.z, '#10b981', '友', false);
    } else {
      // Live Opponent AI position dot (aiPos.z in [-6.7, 0]) — distinct white bullseye so it stands apart from shot preview dots
      const aiU = Math.max(0.05, Math.min(0.95, (this.engine.aiPos.x + COURT.DOUBLES_HALF_WIDTH) / COURT.DOUBLES_WIDTH));
      const aiV = Math.max(0.05, Math.min(0.95, (this.engine.aiPos.z + COURT.HALF_LENGTH) / COURT.HALF_LENGTH));
      const ax = padX + aiU * cw;
      const ay = padTop + aiV * ch;
      ctx.beginPath();
      ctx.arc(ax, ay, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.strokeStyle = '#fef2f2';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ax, ay, 2.0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.font = '700 8px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(254, 226, 226, 0.92)';
      ctx.textAlign = 'center';
      ctx.fillText('對手', ax, Math.max(padTop + 10, ay - 7.5));
    }

    // Aim target reticle (top=-1 baseline, bottom=+1 net)
    const tx = padX + ((this.engine.input.aimTargetX + 1) * 0.5) * cw;
    const ty = padTop + ((this.engine.input.aimTargetZ + 1) * 0.5) * ch;

    const pre = this.engine.preselected;
    if (pre) {
      // Only show the SINGLE predicted landing dot matching the currently selected shot button color
      const previews = this.engine.getMinimapShotPreviews();
      const match = previews.find((p) => p.intent === pre.intent);
      const dotColors: Record<ShotIntent, string> = {
        attack: '#ef4444',
        clear: '#38bdf8',
        finesse: '#10b981',
        drive: '#facc15',
      };
      const color = dotColors[pre.intent];
      const lx = match
        ? padX + Math.max(0.03, Math.min(0.97, (match.x + COURT.DOUBLES_HALF_WIDTH) / COURT.DOUBLES_WIDTH)) * cw
        : tx;
      const ly = match
        ? padTop + Math.max(0.03, Math.min(0.97, (match.z + COURT.HALF_LENGTH) / COURT.HALF_LENGTH)) * ch
        : ty;

      if (Math.hypot(lx - tx, ly - ty) > 6) {
        ctx.save();
        ctx.setLineDash([2.5, 2.5]);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(lx, ly);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(lx, ly, 6.2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.3;
      ctx.fill();
      ctx.globalAlpha = 1.0;

      ctx.beginPath();
      ctx.arc(lx, ly, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else {
      // No shot selected yet: show ONLY one clean aim marker (never 4 confusing colored dots)
      ctx.beginPath();
      ctx.arc(tx, ty, 7.5, 0, Math.PI * 2);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(tx, ty, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = '#fef08a';
      ctx.fill();
    }
  }

  private renderControlsLegend(): void {
    const isTouch = this.engine.input.shouldShowTouchUI();
    if (isTouch) {
      this.servePromptEl.innerHTML =
        '發球：按「<b>殺球</b>」短發，或「<b>高遠</b>」長發';
    } else if (this.selectedScheme === 'mouse_wasd') {
      this.servePromptEl.innerHTML =
        '發球準備中：按 <b>滑鼠左鍵</b> 發貼網短球，或 <b>右鍵</b> 發後場高遠球';
    } else {
      this.servePromptEl.innerHTML =
        '發球準備中：按 <b>J</b> 發貼網短球，或 <b>K</b> 發後場高遠球';
    }

    if (this.selectedScheme === 'mouse_wasd') {
      this.controlsCardEl.innerHTML = `
        <div><kbd>WASD</kbd>：純步法移動（不干擾瞄準）</div>
        <div><b>滑鼠游標指向對方半場</b>：獨立控制落點</div>
        <div><b>左鍵</b>按下蓄力起跳／放開殺球 &nbsp; <b>右鍵</b>：高遠挑球</div>
        <div><kbd>E</kbd> / 中鍵：劈吊‧搓放 &nbsp; <kbd>Q</kbd>：平抽 &nbsp; <kbd>Space</kbd>：啟動步</div>
      `;
    } else {
      this.controlsCardEl.innerHTML = `
        <div><kbd>WASD</kbd>：純移動 &nbsp; <kbd>↑↓←→</kbd>：獨立控制落點</div>
        <div><kbd>Space</kbd>：啟動步 &nbsp; <kbd>J</kbd>：按下起跳／放開殺球</div>
        <div><kbd>K</kbd>：高遠挑球 &nbsp; <kbd>L</kbd>：吊球搓網 &nbsp; <kbd>I</kbd>：平抽</div>
      `;
    }
  }

  private syncHUDVisibility(playing: boolean): void {
    this.scoreboardEl.classList.toggle('hidden', !playing);
    this.root.querySelector('#player-status')!.classList.toggle('hidden', !playing);
    this.root.querySelector('#btn-pause')!.classList.toggle('hidden', !playing || this.engine.onlineActive);
    this.onlinePingBadgeEl.classList.toggle('hidden', !playing || !this.engine.onlineActive);
    if (!playing || !this.engine.onlineActive) {
      this.onlineReconnectBannerEl.classList.add('hidden');
    }
    this.labToolbarEl.classList.toggle('hidden', !playing || this.engine.match.mode !== 'training');
    if (!playing) {
      this.root.classList.remove('doubles-active');
      this.lineCallCardEl.classList.add('hidden');
      this.quickCallBadgeEl.classList.add('hidden');
      this.challengeBtnEl.classList.add('hidden');
      this.doublesHudBarEl.classList.add('hidden');
    } else {
      this.root.classList.toggle('doubles-active', this.engine.match.discipline === 'doubles');
      if (this.engine.match.discipline !== 'doubles' || this.engine.match.mode === 'tutorial' || this.engine.match.mode === 'training') {
        this.doublesHudBarEl.classList.add('hidden');
      }
    }
    this.syncTouchLayout(playing);

    if (playing) {
      const m = this.engine.match;
      const discTag = m.discipline === 'doubles' ? '雙打' : '單打';
      this.labToolbarEl.classList.toggle(
        'hidden',
        m.mode !== 'training' || this.engine.trainingMode !== 'action_lab'
      );
      this.modeLabelEl.textContent =
        m.mode === 'training'
          ? '動作實驗室'
          : m.mode === 'tutorial'
            ? '新手教學'
            : m.mode === 'online'
              ? `聯機 ${m.targetPoints} 分・${m.bestOf === 3 ? '三戰兩勝' : '一局'}`
              : `${m.targetPoints} 分${discTag}・${m.bestOf === 3 ? '三戰兩勝' : '一局'}`;
      this.playerLabelEl.textContent = this.engine.careerData.playerName;
      if (m.mode === 'online') {
        this.rivalLabelEl.textContent = this.engine.onlineOpponentName;
      } else {
        // name first; the play-style tag is secondary and drops out on narrow screens
        this.rivalLabelEl.textContent = this.engine.ai.rival.name;
        const tag = document.createElement('small');
        tag.className = 'sb-style-tag';
        tag.textContent = this.engine.ai.rival.styleLabel;
        this.rivalLabelEl.appendChild(tag);
        this.rivalLabelEl.title = `${this.engine.ai.rival.name}（${this.engine.ai.rival.styleLabel}）`;
      }
      const labDrill = this.root.querySelector('#lab-drill') as HTMLSelectElement;
      labDrill.value = this.selectedDrill;
      this.slowMoSelectEl.value = '1';
      this.orbitBtnEl.classList.remove('active');
    }
  }

  public updateDoublesCallout(state: DoublesCalloutState | null): void {
    if (!this.doublesHudBarEl) return;
    if (!state || !state.active) {
      this.doublesHudBarEl.classList.add('hidden');
      return;
    }
    this.doublesHudBarEl.classList.remove('hidden');
    const isPartner = state.owner === 'partner';
    const baseLabel = isPartner ? '🤝 隊友接' : '👤 你接';
    const formTag = state.formation === 'attack' ? '前後' : '左右';
    this.doublesOwnerPillEl.textContent = state.midline
      ? `中線球 · ${baseLabel}`
      : `${baseLabel} · ${formTag}`;
    this.doublesOwnerPillEl.classList.toggle('owner-partner', isPartner);
    this.doublesOwnerPillEl.classList.toggle('midline-alert', state.midline);
    this.yieldPartnerBtnEl.textContent = state.yielded ? '🙋 我來接' : '🤝 讓隊友接';
    this.yieldPartnerBtnEl.classList.toggle('active', state.yielded);
  }

  public updateScoreboard(): void {
    const m = this.engine.match;
    const isDoubles = m.discipline === 'doubles';
    const discTag = isDoubles ? '雙打' : '單打';
    this.modeLabelEl.textContent =
      m.mode === 'training'
        ? '動作實驗室'
        : m.mode === 'tutorial'
          ? '新手教學'
          : m.mode === 'online'
            ? `聯機 ${m.targetPoints} 分・${m.bestOf === 3 ? '三戰兩勝' : '一局'}`
            : `${m.targetPoints} 分${discTag}・${m.bestOf === 3 ? '三戰兩勝' : '一局'}`;
    const dServerRow = this.root.querySelector('#doubles-server-row') as HTMLElement | null;
    const pCourtBadge = this.root.querySelector('#p-court-badge') as HTMLElement | null;
    const aCourtBadge = this.root.querySelector('#a-court-badge') as HTMLElement | null;
    if (dServerRow && pCourtBadge && aCourtBadge) {
      if (isDoubles) {
        const rot = m.doublesRotation;
        const srvName = DOUBLES_PLAYER_LABELS_ZH[rot.serverId];
        const courtZh = rot.serverCourt === 'right' ? '右' : '左';
        dServerRow.textContent = `發球：${srvName}(${courtZh})`;
        dServerRow.classList.remove('hidden');
        pCourtBadge.textContent = rot.p1Court === 'right' ? 'R/L' : 'L/R';
        aCourtBadge.textContent = rot.a1Court === 'right' ? 'R/L' : 'L/R';
        pCourtBadge.classList.remove('hidden');
        aCourtBadge.classList.remove('hidden');
      } else {
        dServerRow.classList.add('hidden');
        pCourtBadge.classList.add('hidden');
        aCourtBadge.classList.add('hidden');
      }
    }
    this.labToolbarEl.classList.toggle('hidden', m.mode !== 'training' || this.scoreboardEl.classList.contains('hidden'));
    this.pRegionBarEl.style.background = `linear-gradient(180deg, ${PLAYER_REGION.colors[0]} 0 50%, ${PLAYER_REGION.colors[1]} 50% 100%)`;
    const rCol = this.engine.ai.rival.region.colors;
    this.aRegionBarEl.style.background = `linear-gradient(180deg, ${rCol[0]} 0 50%, ${rCol[1]} 50% 100%)`;

    if (m.playerScore !== this.lastPlayerScore) {
      this.pScoreEl.classList.remove('score-pop');
      void this.pScoreEl.offsetWidth;
      this.pScoreEl.classList.add('score-pop');
      this.lastPlayerScore = m.playerScore;
    }
    if (m.aiScore !== this.lastAiScore) {
      this.aScoreEl.classList.remove('score-pop');
      void this.aScoreEl.offsetWidth;
      this.aScoreEl.classList.add('score-pop');
      this.lastAiScore = m.aiScore;
    }

    this.pScoreEl.textContent = String(m.playerScore);
    this.aScoreEl.textContent = String(m.aiScore);
    this.pSetsEl.textContent = `${m.playerSets} 局`;
    this.aSetsEl.textContent = `${m.aiSets} 局`;
    this.rallyCountEl.textContent = `來回 ${m.rallyHits} 拍`;
    this.pServeDot.classList.toggle('active', m.server === 'player');
    this.aServeDot.classList.toggle('active', m.server === 'ai');

    const status = m.getPointStatus();
    if (status === 'MATCH_POINT') {
      this.pointStatusBadgeEl.textContent = '賽點 MATCH POINT';
      this.pointStatusBadgeEl.className = 'point-status-badge match-point';
    } else if (status === 'GAME_POINT') {
      this.pointStatusBadgeEl.textContent = '局點 GAME POINT';
      this.pointStatusBadgeEl.className = 'point-status-badge game-point';
    } else {
      this.pointStatusBadgeEl.classList.add('hidden');
    }
  }

  public showTelemetry(ev: TelemetryEvent): void {
    this.updateScoreboard();
    this.telemetryEl.classList.remove('hidden');
    this.telemetrySpeedEl.textContent = ev.speedKmh > 0 ? `${ev.speedKmh} km/h` : '失誤';
    this.telemetryShotEl.textContent = `${ev.hitter === 'player' ? '我方' : this.engine.ai.rival.name} • ${ev.label}`;

    this.telemetryGradeEl.textContent = ev.timingGrade;
    this.telemetryGradeEl.className = 'grade-tag';
    if (ev.timingGrade === 'EARLY') this.telemetryGradeEl.classList.add('early');
    if (ev.timingGrade === 'STRETCHED' || ev.timingGrade === 'LATE') this.telemetryGradeEl.classList.add('stretched');

    if (ev.diagnostic) {
      this.telemetryDiagEl.textContent = ev.diagnostic;
      this.telemetryDiagEl.style.display = 'block';
    } else {
      this.telemetryDiagEl.style.display = 'none';
    }

    this.telemetryEl.classList.add('pop');
    window.setTimeout(() => this.telemetryEl.classList.remove('pop'), 160);

    if (this.telemetryTimeout) window.clearTimeout(this.telemetryTimeout);
    this.telemetryTimeout = window.setTimeout(() => {
      this.telemetryEl.classList.add('hidden');
    }, 2600);
  }

  public showCommentarySubtitle(text: string): void {
    if (!this.commentarySubtitleEl || !text) return;
    this.commentarySubtitleEl.textContent = `🎙 ${text}`;
    this.commentarySubtitleEl.classList.remove('hidden', 'fading');
    if (this.commentaryTimeout) window.clearTimeout(this.commentaryTimeout);
    this.commentaryTimeout = window.setTimeout(() => {
      this.commentarySubtitleEl.classList.add('fading');
      this.commentaryTimeout = window.setTimeout(() => {
        this.commentarySubtitleEl.classList.add('hidden');
        this.commentarySubtitleEl.classList.remove('fading');
      }, 280);
    }, 1850);
  }

  public showPointBanner(ev: PointBannerEvent): void {
    this.bannerTitleEl.textContent = ev.title;
    this.bannerTitleEl.style.color = ev.winner === 'player' ? '#34d399' : '#f87171';
    this.bannerSubEl.textContent = ev.subtitle;
    this.bannerEl.classList.remove('hidden');

    if (this.bannerTimeout) window.clearTimeout(this.bannerTimeout);
    this.bannerTimeout = window.setTimeout(() => {
      this.bannerEl.classList.add('hidden');
    }, ev.hawkEye ? 1850 : 1250);
  }

  public showQuickCall(isIn: boolean): void {
    this.quickCallBadgeEl.textContent = isIn ? 'IN' : 'OUT';
    this.quickCallBadgeEl.className = `quick-call-badge ${isIn ? 'in' : 'out'}`;
    if (this.quickCallTimeout) window.clearTimeout(this.quickCallTimeout);
    this.quickCallTimeout = window.setTimeout(() => {
      this.quickCallBadgeEl.classList.add('hidden');
    }, 800);
  }

  public updateChallengeOffer(offer: { visible: boolean; remaining: number }): void {
    if (!offer.visible || offer.remaining <= 0) {
      this.challengeBtnEl.classList.add('hidden');
      return;
    }
    this.challengeBtnEl.textContent = `🦅 挑戰（剩 ${offer.remaining} 次）`;
    this.challengeBtnEl.classList.remove('hidden');
  }

  public showLineCall(verdict: HawkEyeVerdict): void {
    this.lineCallCardEl.classList.remove('hidden');
    this.lineCallBadgeEl.textContent = verdict.isIn ? '界內 IN' : '出界 OUT';
    this.lineCallBadgeEl.className = `lc-badge ${verdict.isIn ? 'in' : 'out'}`;
    this.lineCallDistEl.textContent = `${verdict.nearestLineLabel} ${Math.abs(verdict.marginCm)} cm`;

    const canvas = this.lineCallCanvasEl;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Left = Out-of-Bounds dark apron, Right = Green In-Court surface
      ctx.fillStyle = '#0f2035';
      ctx.fillRect(0, 0, w * 0.45, h);
      ctx.fillStyle = '#146b4b';
      ctx.fillRect(w * 0.45, 0, w * 0.55, h);

      // Bright crisp court boundary line at x = 0.45 * w
      const lineX = Math.round(w * 0.45);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(lineX - 3, 0, 6, h);

      // Shuttle cork footprint relative to line (marginCm > 0 => inside court on right)
      const pxOffset = Math.max(-44, Math.min(54, verdict.marginCm * 1.4));
      const cx = lineX + pxOffset;
      const cy = h * 0.52;

      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fillStyle = verdict.isIn ? 'rgba(52, 211, 153, 0.35)' : 'rgba(248, 113, 113, 0.35)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = verdict.isIn ? '#34d399' : '#f87171';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    if (this.lineCallTimeout) window.clearTimeout(this.lineCallTimeout);
    this.lineCallTimeout = window.setTimeout(() => {
      this.lineCallCardEl.classList.add('hidden');
    }, 2500);
  }

  private renderRegionBadgeHtml(region: FictionalRegion): string {
    return `<span class="region-badge" title="${region.name}">
      <span class="region-swatch" style="background:${region.colors[0]}"></span>
      <span class="region-swatch" style="background:${region.colors[1]}"></span>
      <span class="region-swatch" style="background:${region.colors[2]}"></span>
      <span class="region-code">${region.code}</span>
    </span>`;
  }

  private drawRadarChart(canvas: HTMLCanvasElement, radar: RadarStats, color: string): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2 + 2;
    const maxR = Math.min(w, h) * 0.34;
    ctx.clearRect(0, 0, w, h);

    const axes: Array<{ label: string; value: number }> = [
      { label: '力量', value: radar.power },
      { label: '速度', value: radar.speed },
      { label: '控制', value: radar.control },
      { label: '耐力', value: radar.stamina },
      { label: '網前', value: radar.net },
    ];
    const n = axes.length;
    const angleAt = (i: number) => -Math.PI / 2 + (i * Math.PI * 2) / n;

    // Grid rings
    for (const frac of [0.33, 0.66, 1.0]) {
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = angleAt(i);
        const x = cx + Math.cos(a) * maxR * frac;
        const y = cy + Math.sin(a) * maxR * frac;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Spokes & labels
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const a = angleAt(i);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.stroke();
      const lx = cx + Math.cos(a) * (maxR + 14);
      const ly = cy + Math.sin(a) * (maxR + 12);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(axes[i].label, lx, ly);
    }

    // Data polygon
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = angleAt(i);
      const frac = Math.max(0.15, Math.min(1, axes[i].value / 100));
      const x = cx + Math.cos(a) * maxR * frac;
      const y = cy + Math.sin(a) * maxR * frac;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = color === '#38bdf8' ? 'rgba(56, 189, 248, 0.28)' : 'rgba(251, 113, 133, 0.28)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  public showMatchIntro(data: MatchIntroData | null): void {
    if (!data) {
      this.matchIntroEl.classList.add('hidden');
      return;
    }
    this.root.querySelector('#intro-tournament')!.textContent = data.tournamentName;
    this.root.querySelector('#intro-arena')!.textContent = data.arenaName;
    this.root.querySelector('#intro-format')!.textContent = data.formatLabel;

    const fillCard = (id: string, p: MatchIntroData['player'], accent: string) => {
      const card = this.root.querySelector(id)!;
      const formHtml = p.recentForm.length > 0
        ? p.recentForm.map((r) => `<span class="form-chip ${r === 'W' ? 'win' : 'loss'}">${r}</span>`).join('')
        : '<span class="form-empty">首戰</span>';
      card.innerHTML = `
        <div class="intro-card-top">
          ${this.renderRegionBadgeHtml(p.region)}
          <span class="intro-style-pill">${p.styleLabel}</span>
        </div>
        <div class="intro-player-name">${p.name}</div>
        <div class="intro-meta-row">
          <span class="intro-region-name">${p.region.name}</span>
          <span class="intro-record">${p.recordLabel}</span>
        </div>
        <div class="intro-form-row">近期 ${formHtml}</div>
        <canvas class="intro-radar-canvas" width="128" height="112"></canvas>
      `;
      const canvas = card.querySelector('.intro-radar-canvas') as HTMLCanvasElement;
      this.drawRadarChart(canvas, p.radar, accent);
    };

    fillCard('#intro-card-player', data.player, '#38bdf8');
    fillCard('#intro-card-opponent', data.opponent, '#fb7185');
    this.matchIntroEl.classList.remove('hidden');
  }

  public showBracketModal(): void {
    const t = this.engine.careerData.activeTournament;
    if (!t) return;
    this.root.querySelector('#bracket-title')!.textContent = `${t.tierName}（${t.size} 人單淘汰）`;
    const statusEl = this.root.querySelector('#bracket-status')!;
    const playBtn = this.root.querySelector('#btn-play-next-bracket') as HTMLButtonElement;
    const nextMatch = getNextPlayerMatch(t);

    if (t.status === 'CHAMPION') {
      statusEl.textContent = `🏆 恭喜奪冠！獲得積分 +${t.pointsAwarded}`;
      playBtn.classList.add('hidden');
    } else if (t.status === 'ELIMINATED') {
      statusEl.textContent = `止步${getRoundLabelZh(t.eliminatedRound ?? 0, t.totalRounds)}・獲得積分 +${t.pointsAwarded}`;
      playBtn.classList.add('hidden');
    } else if (nextMatch) {
      const opp = nextMatch.entrantA?.isPlayer ? nextMatch.entrantB : nextMatch.entrantA;
      statusEl.textContent = `下一輪：${getRoundLabelZh(nextMatch.round, t.totalRounds)} vs ${opp?.name ?? '待定'}（${t.pointsPerSet}分・${t.bestOf === 3 ? '三戰兩勝' : '一局'}）`;
      playBtn.classList.remove('hidden');
    }

    const roundsHtml: string[] = [];
    for (let r = 0; r < t.totalRounds; r++) {
      const rMatches = t.matches.filter((m) => m.round === r).sort((a, b) => a.slot - b.slot);
      roundsHtml.push(`
        <div class="bracket-round-col">
          <div class="bracket-round-title">${getRoundLabelZh(r, t.totalRounds)}</div>
          ${rMatches.map((m) => {
            const aWin = m.winnerId && m.entrantA && m.winnerId === m.entrantA.id;
            const bWin = m.winnerId && m.entrantB && m.winnerId === m.entrantB.id;
            const isPlayerMatch = Boolean(m.entrantA?.isPlayer || m.entrantB?.isPlayer);
            return `
              <div class="bracket-match-card ${isPlayerMatch ? 'player-match' : ''}">
                <div class="bm-row ${m.entrantA?.isPlayer ? 'is-player' : ''} ${aWin ? 'winner' : ''}">
                  <span>${m.entrantA?.name ?? '待定'}</span>
                </div>
                <div class="bm-row ${m.entrantB?.isPlayer ? 'is-player' : ''} ${bWin ? 'winner' : ''}">
                  <span>${m.entrantB?.name ?? '待定'}</span>
                </div>
                <div class="bm-score">${m.scoreText || (m.simulated ? '模擬' : isPlayerMatch ? '待戰' : '未開始')}</div>
              </div>
            `;
          }).join('')}
        </div>
      `);
    }
    this.root.querySelector('#bracket-rounds')!.innerHTML = roundsHtml.join('');
    this.bracketModalEl.classList.remove('hidden');
  }

  public showSetBreak(summary: SetSummary | null): void {
    if (!summary) {
      this.setBreakModalEl.classList.add('hidden');
      return;
    }
    this.root.querySelector('#set-break-title')!.textContent = `第 ${summary.setNumber} 局結束`;
    this.root.querySelector('#set-break-score')!.textContent = `${summary.playerScore} - ${summary.aiScore}`;
    this.root.querySelector('#set-break-sets')!.textContent =
      `目前局數 ${this.engine.match.playerSets} : ${this.engine.match.aiSets}（換邊準備）`;
    this.root.querySelector('#set-break-stats')!.innerHTML = `
      <div class="sb-stat"><span>致勝球</span><b>${summary.playerWinners} : ${summary.aiWinners}</b></div>
      <div class="sb-stat"><span>失誤</span><b>${summary.playerErrors} : ${summary.aiErrors}</b></div>
      <div class="sb-stat"><span>最長回合</span><b>${summary.longestRally} 拍</b></div>
      <div class="sb-stat"><span>最高球速</span><b>${summary.maxSpeedKmh} km/h</b></div>
    `;
    this.setBreakModalEl.classList.remove('hidden');
  }

  public showChangeEnds(): void {
    this.changeEndsBannerEl.classList.remove('hidden');
    if (this.changeEndsTimeout) window.clearTimeout(this.changeEndsTimeout);
    this.changeEndsTimeout = window.setTimeout(() => {
      this.changeEndsBannerEl.classList.add('hidden');
    }, 2000);
  }

  private renderStatsComparisonHtml(): string {
    const s = this.engine.match.stats;
    const p = s.player;
    const a = s.ai;
    const avgRally = this.engine.match.getAverageRallyHits();
    const rows: Array<[string, string, string]> = [
      [String(p.smashWinners), '殺球致勝', String(a.smashWinners)],
      [String(p.netWinners), '網前致勝', String(a.netWinners)],
      [String(p.opponentErrors), '對手失誤', String(a.opponentErrors)],
      [String(p.opponentOuts), '對手出界', String(a.opponentOuts)],
      [`${p.maxSpeedKmh} km/h`, '最高球速', `${a.maxSpeedKmh} km/h`],
      [String(p.divingSaves), '魚躍救球', String(a.divingSaves)],
      [`${p.challengesWon}/${p.challengesAttempted}`, '挑戰成功', `${a.challengesWon}/${a.challengesAttempted}`],
    ];
    return `
      <div class="cs-head">
        <span>我方</span>
        <span class="cs-meta">平均 ${avgRally} 拍 · 最長 ${s.longestRally} 拍</span>
        <span>${this.engine.ai.rival.name}</span>
      </div>
      ${rows.map(([lv, lbl, rv]) => `<div class="cs-row"><b>${lv}</b><span>${lbl}</span><b>${rv}</b></div>`).join('')}
    `;
  }

  public updateHighlightReplay(info: HighlightReplayOverlayInfo | null): void {
    if (!this.replayOverlayEl) return;
    if (!info || !info.active) {
      this.replayOverlayEl.classList.add('hidden');
      this.root.classList.remove('replay-active');
      return;
    }
    this.root.classList.add('replay-active');
    this.replayOverlayEl.classList.remove('hidden');
    this.replayTitleEl.textContent = `精彩重播 · ${info.labelZh}`;
    this.replayDetailEl.textContent = info.detailZh;
    this.replayProgressBarEl.style.width = `${Math.round(Math.min(1, Math.max(0, info.progress)) * 100)}%`;
  }

  public updatePhase(phase: string): void {
    const showServeHint = phase === 'SERVING' && this.engine.match.server === 'player';
    this.servePromptEl.classList.toggle('faded', !showServeHint);
    this.pauseModalEl.classList.toggle('hidden', phase !== 'PAUSED');
    if (phase === 'PAUSED') {
      const box = this.root.querySelector('#pause-live-stats');
      if (box) box.innerHTML = this.renderStatsComparisonHtml();
    }
    this.hawkEyeSkipEl?.classList.toggle('hidden', phase !== 'HAWKEYE');
    if (phase === 'HIGHLIGHT_REPLAY') {
      this.root.classList.add('replay-active');
    } else {
      this.root.classList.remove('replay-active');
      this.replayOverlayEl?.classList.add('hidden');
    }
    if (phase !== 'MATCH_INTRO') {
      this.matchIntroEl.classList.add('hidden');
    }
    if (phase !== 'SET_BREAK') {
      this.setBreakModalEl.classList.add('hidden');
    }

    if (phase === 'MATCH_OVER') {
      this.showAnalyticsModal();
    }
  }

  public updateTutorial(state: TutorialUIState | null): void {
    this.touchMinimapEl.classList.remove('tutorial-pulse');
    this.root.querySelectorAll('.touch-shot-btn').forEach((b) => b.classList.remove('tutorial-pulse'));

    this.root.classList.toggle('tutorial-active', Boolean(state));
    if (!state) {
      this.tutorialOverlayEl.classList.add('hidden');
      return;
    }

    this.tutorialOverlayEl.classList.remove('hidden');
    this.tutorialBadgeEl.textContent = `新手教學 ${state.step} / ${state.total}`;
    this.tutorialMsgEl.textContent = state.message;
    this.tutorialHintEl.textContent = state.hint;
    if (state.retryNotice) {
      this.tutorialRetryEl.textContent = state.retryNotice;
      this.tutorialRetryEl.classList.remove('hidden');
    } else {
      this.tutorialRetryEl.classList.add('hidden');
    }

    if (state.highlightTarget === 'minimap') {
      this.touchMinimapEl.classList.add('tutorial-pulse');
    } else if (state.highlightTarget === 'clear') {
      this.root.querySelector('.touch-shot-btn.clear')?.classList.add('tutorial-pulse');
    } else if (state.highlightTarget === 'smash') {
      this.root.querySelector('.touch-shot-btn.attack')?.classList.add('tutorial-pulse');
    } else if (state.highlightTarget === 'any_shot') {
      this.root.querySelector('.touch-shot-btn.finesse')?.classList.add('tutorial-pulse');
      this.root.querySelector('.touch-shot-btn.drive')?.classList.add('tutorial-pulse');
    }
  }

  public updateStaminaAndTiming(stamina: number, splitReady: boolean, _timingPct: number | null): void {
    const pct = Math.round(stamina);
    this.staminaPctEl.textContent = `${pct}%`;
    const pre = this.engine.preselected;
    this.root.querySelectorAll<HTMLElement>('.touch-shot-btn').forEach((b) =>
      b.classList.toggle('chosen', !!pre && b.dataset.intent === pre.intent)
    );
    const tag = this.root.querySelector('#chosen-shot') as HTMLElement;
    const names = { attack: pre?.jump ? '跳殺' : '殺球', clear: '高遠', finesse: '劈吊', drive: '平抽' };
    tag.classList.toggle('hidden', !pre);
    if (pre) tag.textContent = `已選　${names[pre.intent]}`;
    this.staminaFillEl.style.width = `${pct}%`;
    this.staminaFillEl.classList.toggle('low', pct < 26);

    const modeHintEl = this.root.querySelector('#stamina-mode-hint');
    if (modeHintEl) {
      modeHintEl.textContent = this.engine.usesPreselect() || this.engine.match.mode === 'tutorial'
        ? '先選球種・自動揮拍'
        : '落點縮圈＝最佳甜區';
    }
    this.splitStatusEl.textContent = this.engine.isTouchAutoFootwork()
      ? '自動跑位中'
      : splitReady
        ? '啟動步就緒'
        : '重心恢復中';
    this.splitStatusEl.style.color = splitReady ? '#38bdf8' : '#94a3b8';

    if (!this.touchControlsEl.classList.contains('hidden') && !this.touchMinimapEl.classList.contains('hidden')) {
      this.drawMinimap();
    }
  }

  public updateCameraLabel(label: string): void {
    this.camBtnEl.textContent = label;
    this.settingCamBtnEl.textContent = label;
    const fpOn = this.engine.cameraRig.preset === 'first_person';
    this.settingFpBtnEl.textContent = fpOn ? '開啟' : '關閉';
    this.settingFpBtnEl.classList.toggle('off', !fpOn);
  }

  private achFilter: AchievementCategory | 'all' = 'all';
  private achToastQueue: AchievementDef[] = [];
  private achToastShowing = false;
  private achToastTimer: number | null = null;

  public refreshAchievementCounter(): void {
    const el = this.root.querySelector('#ach-btn-count');
    if (el) el.textContent = `${countUnlockedAchievements(this.engine.achievements)}/${ACHIEVEMENTS.length}`;
  }

  public enqueueAchievementToast(ach: AchievementDef): void {
    this.refreshAchievementCounter();
    const modal = this.root.querySelector('#achievements-modal');
    if (modal && !modal.classList.contains('hidden')) {
      this.renderAchievementsGrid();
    }
    this.achToastQueue.push(ach);
    if (!this.achToastShowing) this.showNextAchievementToast();
  }

  private showNextAchievementToast(): void {
    const next = this.achToastQueue.shift();
    const toast = this.root.querySelector('#achievement-toast') as HTMLElement | null;
    if (!next || !toast) {
      this.achToastShowing = false;
      return;
    }
    this.achToastShowing = true;
    const iconEl = this.root.querySelector('#ach-toast-icon');
    const titleEl = this.root.querySelector('#ach-toast-title');
    if (iconEl) iconEl.innerHTML = getAchievementIconSvg(next.iconKey);
    if (titleEl) titleEl.textContent = `${next.titleZh} — ${next.descZh}`;
    toast.classList.remove('hidden');
    if (this.achToastTimer) window.clearTimeout(this.achToastTimer);
    this.achToastTimer = window.setTimeout(() => {
      toast.classList.add('hidden');
      this.achToastTimer = window.setTimeout(() => this.showNextAchievementToast(), 220);
    }, 3200);
  }

  public openAchievementsModal(): void {
    this.refreshAchievementCounter();
    this.renderAchievementsGrid();
    this.root.querySelector('#achievements-modal')?.classList.remove('hidden');
  }

  private renderAchievementsGrid(): void {
    const grid = this.root.querySelector('#ach-grid');
    const summary = this.root.querySelector('#ach-summary-text');
    if (!grid) return;
    const map = this.engine.achievements;
    const unlockedCount = countUnlockedAchievements(map);
    if (summary) summary.textContent = `${unlockedCount} / ${ACHIEVEMENTS.length} 已解鎖`;

    const list = this.achFilter === 'all'
      ? ACHIEVEMENTS
      : ACHIEVEMENTS.filter((a) => a.category === this.achFilter);

    grid.innerHTML = list.map((a) => {
      const entry = map[a.id];
      const unlocked = Boolean(entry?.unlockedAtIso);
      const prog = Math.min(a.target, entry?.progress ?? 0);
      const pct = Math.round((prog / Math.max(1, a.target)) * 100);
      const dateLabel = entry?.unlockedAtIso ? entry.unlockedAtIso.slice(0, 10) : '';
      return `
        <div class="ach-card ${unlocked ? 'unlocked' : 'locked'}">
          <div class="ach-card-icon">${getAchievementIconSvg(a.iconKey)}</div>
          <div class="ach-card-body">
            <div class="ach-card-title">${a.titleZh}</div>
            <div class="ach-card-desc">${a.descZh}</div>
            <div class="ach-prog-row">
              <div class="ach-prog-track"><div class="ach-prog-fill" style="width:${pct}%"></div></div>
              <span class="ach-prog-num">${prog}/${a.target}</span>
            </div>
            ${unlocked ? `<div class="ach-date">✅ ${dateLabel}</div>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  private lastShareCanvas: HTMLCanvasElement | null = null;
  private shareCopyFailed = false;
  private shareDownloadFailed = false;

  public openShareCardModal(): void {
    const modal = this.root.querySelector('#share-card-modal') as HTMLElement | null;
    const img = this.root.querySelector('#share-card-img') as HTMLImageElement | null;
    const statusEl = this.root.querySelector('#share-card-status') as HTMLElement | null;
    const hintEl = this.root.querySelector('#share-card-longpress-hint') as HTMLElement | null;
    if (!modal || !img) return;

    const m = this.engine.match;
    const hl = this.engine.getBestMatchHighlight();
    const setScoresText =
      m.setHistory.length > 0
        ? m.setHistory.map((s) => `${s.playerScore}-${s.aiScore}`).join(' · ')
        : `${m.playerScore}-${m.aiScore}`;

    const canvas = renderShareCardCanvas({
      playerName: this.engine.careerData.playerName,
      opponentName: m.mode === 'online' ? this.engine.onlineOpponentName : this.engine.ai.rival.name,
      won: m.matchWinner === 'player' || (m.matchWinner === null && m.playerScore >= m.aiScore),
      discipline: m.discipline,
      setScoresText,
      finalScoreText: `${m.playerScore}-${m.aiScore}`,
      bestShotLabel: hl?.labelZh ?? formatShareCardSummary({
        playerName: '', opponentName: '', won: true, discipline: 'singles',
        setScoresText: '', finalScoreText: '', bestShotLabel: '', bestShotDetail: '',
        maxSmashKmh: m.stats.maxSmashKmh, longestRally: m.stats.longestRally, winners: m.stats.winners, dateStr: '',
      }).bestShotLabel,
      bestShotDetail: hl?.detailZh ?? `最高殺球 ${Math.round(m.stats.maxSmashKmh)} km/h`,
      maxSmashKmh: m.stats.maxSmashKmh,
      longestRally: m.stats.longestRally,
      winners: m.stats.winners,
      dateStr: new Date().toISOString().slice(0, 10),
    });

    this.lastShareCanvas = canvas;
    this.shareCopyFailed = false;
    this.shareDownloadFailed = false;
    img.src = canvas.toDataURL('image/png');
    if (statusEl) statusEl.textContent = '已生成專屬戰績圖，可複製或下載';
    hintEl?.classList.remove('highlight');
    modal.classList.remove('hidden');
  }

  private async copyShareCardImage(): Promise<void> {
    const statusEl = this.root.querySelector('#share-card-status') as HTMLElement | null;
    const hintEl = this.root.querySelector('#share-card-longpress-hint') as HTMLElement | null;
    if (!this.lastShareCanvas) return;
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        this.lastShareCanvas!.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
      });
      const Ctor = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
      if (!navigator.clipboard?.write || !Ctor) {
        throw new Error('ClipboardItem unsupported');
      }
      await navigator.clipboard.write([new Ctor({ 'image/png': blob })]);
      this.shareCopyFailed = false;
      if (statusEl) statusEl.textContent = '✅ 已複製圖片到剪貼簿！';
    } catch {
      this.shareCopyFailed = true;
      if (statusEl) statusEl.textContent = '⚠ 瀏覽器不支援直接複製圖片，請試試下載或長按圖片';
      hintEl?.classList.add('highlight');
    }
  }

  private downloadShareCardImage(): void {
    const statusEl = this.root.querySelector('#share-card-status') as HTMLElement | null;
    const hintEl = this.root.querySelector('#share-card-longpress-hint') as HTMLElement | null;
    if (!this.lastShareCanvas) return;
    const filename = `shuttle-lab-${new Date().toISOString().slice(0, 10)}.png`;
    // 在 Claude 試玩頁面裡，<a download> 會被沙盒擋掉，改用平台的下載功能。
    const hostDownloads = getHostDownloads();
    if (hostDownloads) {
      try {
        const bytes = dataUrlToBytes(this.lastShareCanvas.toDataURL('image/png'));
        if (statusEl) statusEl.textContent = '⏳ 請在跳出的視窗確認下載…';
        hostDownloads.save({ filename, data: bytes }).then(
          () => {
            this.shareDownloadFailed = false;
            if (statusEl) statusEl.textContent = '✅ 圖片已下載！';
          },
          (err: { code?: string }) => {
            this.shareDownloadFailed = true;
            if (statusEl) {
              statusEl.textContent = err?.code === 'declined'
                ? '已取消下載。也可以直接長按上方圖片儲存'
                : '⚠ 這裡無法下載，請直接長按上方圖片儲存';
            }
            hintEl?.classList.add('highlight');
          },
        );
        return;
      } catch {
        // 退回一般下載方式
      }
    }
    try {
      const url = this.lastShareCanvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      this.shareDownloadFailed = false;
      if (statusEl) statusEl.textContent = '✅ 已觸發圖片下載！';
    } catch {
      this.shareDownloadFailed = true;
      if (statusEl) statusEl.textContent = '⚠ 自動下載失敗，請直接長按上方圖片儲存';
      hintEl?.classList.add('highlight');
    }
    if (this.shareCopyFailed && this.shareDownloadFailed) {
      hintEl?.classList.add('highlight');
    }
  }

  private showAnalyticsModal(): void {
    const m = this.engine.match;
    const stats = m.stats;
    const won = m.matchWinner === 'player';
    const titleEl = this.root.querySelector('#match-result-title')! as HTMLElement;
    titleEl.textContent = won ? 'VICTORY' : 'DEFEAT';
    titleEl.className = `report-verdict ${won ? 'win' : 'loss'}`;
    this.root.querySelector('#report-result-sub')!.textContent = won
      ? `🏆 勝利！擊敗 ${this.engine.ai.rival.name}`
      : `惜敗給 ${this.engine.ai.rival.name}・再接再厲`;

    // Per-set scores strip
    const setsHtml = m.setHistory.length > 0
      ? m.setHistory.map((s) => `<span class="set-chip">第 ${s.setNumber} 局 <b>${s.playerScore}-${s.aiScore}</b></span>`).join('')
      : `<span class="set-chip">比分 <b>${m.playerScore}-${m.aiScore}</b></span>`;
    this.root.querySelector('#report-set-scores')!.innerHTML = setsHtml;

    // Best shot highlight
    const bestEl = this.root.querySelector('#report-best-shot .hl-value')!;
    if (stats.bestShot) {
      const who = stats.bestShot.actor === 'player' ? '我方' : this.engine.ai.rival.name;
      bestEl.textContent = `${who} ${SHOT_LABELS_ZH[stats.bestShot.shotType]} · ${stats.bestShot.speedKmh} km/h`;
    } else {
      bestEl.textContent = `最長回合 ${stats.longestRally} 拍`;
    }

    // Match XP & Coins rewards
    const rewEl = this.root.querySelector('#report-rewards .hl-value')!;
    const rw = this.engine.lastMatchRewards;
    const totalXp = this.engine.careerData.xp ?? 0;
    const totalCoins = this.engine.careerData.coins ?? 0;
    const lvBadge = rw?.leveledUpTo ? ` · ⬆ Lv.${rw.leveledUpTo}!` : '';
    rewEl.textContent = rw
      ? `+${rw.xp} EXP · +${rw.coins} 金幣${lvBadge}（累計 ${totalXp} / ${totalCoins}）`
      : `累計 ${totalXp} EXP · ${totalCoins} 金幣`;

    // Side-by-side comparison table
    const compareBox = this.root.querySelector('#report-compare-stats');
    if (compareBox) compareBox.innerHTML = this.renderStatsComparisonHtml();

    this.root.querySelector('#stat-smash')!.textContent = `${stats.maxSmashKmh} km/h`;
    const sweetPct =
      stats.totalPlayerShots > 0
        ? Math.round((stats.sweetSpotHits / stats.totalPlayerShots) * 100)
        : 0;
    this.root.querySelector('#stat-sweet')!.textContent = `${sweetPct}%`;
    this.root.querySelector('#stat-winners')!.textContent = String(stats.winners);
    this.root.querySelector('#stat-rally')!.textContent = `${stats.longestRally} 拍`;

    const diag = analyzeMatchLosses(stats.lostPoints);
    this.diagHeadlineEl.textContent = diag.headline;
    this.diagAdviceEl.textContent = diag.advice;
    this.recommendedDrill = diag.recommendedDrill;
    if (diag.recommendedDrill) {
      this.trainWeaknessBtnEl.textContent = `🎯 練這個：${DRILL_LABELS_ZH[diag.recommendedDrill]}`;
      this.trainWeaknessBtnEl.classList.remove('hidden');
    } else {
      this.trainWeaknessBtnEl.classList.add('hidden');
    }

    const vbBtn = this.root.querySelector('#btn-view-bracket');
    if (vbBtn) vbBtn.classList.toggle('hidden', !this.engine.careerData.activeTournament);

    this.drawCourtHeatmap();
    this.analyticsModalEl.classList.remove('hidden');
  }

  private drawCourtHeatmap(): void {
    const canvas = this.root.querySelector('#heatmap-canvas') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = '#14332a';
    ctx.fillRect(0, 0, w, h);

    const padX = 16;
    const padY = 16;
    const cw = w - padX * 2;
    const ch = h - padY * 2;

    ctx.fillStyle = '#1b7a58';
    ctx.fillRect(padX, padY, cw, ch);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(padX, padY, cw, ch);

    ctx.strokeStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(padX - 4, h / 2);
    ctx.lineTo(w - padX + 4, h / 2);
    ctx.stroke();

    for (const pt of this.engine.match.stats.landings) {
      const nx = (pt.x + COURT.DOUBLES_HALF_WIDTH) / COURT.DOUBLES_WIDTH;
      const nz = (pt.z + COURT.HALF_LENGTH) / COURT.LENGTH;
      const px = padX + nx * cw;
      const py = padY + nz * ch;

      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fillStyle = pt.by === 'player' ? 'rgba(56, 189, 248, 0.88)' : 'rgba(248, 113, 113, 0.88)';
      ctx.fill();
      ctx.strokeStyle = pt.isIn ? '#ffffff' : '#ef4444';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
}

// ── 試玩頁（Claude artifact）下載支援 ─────────────────────────────
type HostDownloads = { save(req: { filename: string; data: Uint8Array }): Promise<unknown> };
let hostDownloadsNs: HostDownloads | null = null;
let hostDownloadsRequested = false;
function requestHostDownloads(): void {
  if (hostDownloadsRequested) return;
  try {
    const host = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
    if (host && typeof host.use === 'function') {
      hostDownloadsRequested = true;
      host.use('downloads').then((ns) => { hostDownloadsNs = (ns as HostDownloads | null) ?? null; }, () => {});
    }
  } catch {
    // 一般網頁沒有這個功能
  }
}
requestHostDownloads();
if (!hostDownloadsRequested) window.addEventListener('load', requestHostDownloads, { once: true });
function getHostDownloads(): HostDownloads | null {
  requestHostDownloads();
  return hostDownloadsNs;
}
function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
