import { COURT } from '../constants/court';
import { AthleteStats, RIVALS } from '../game/AthleteProfile';
import { AIDifficulty } from '../game/BadmintonAI';
import { GameEngine, PointBannerEvent, TelemetryEvent } from '../game/GameEngine';
import { ControlScheme, ShotIntent } from '../game/InputController';
import { GameMode, TrainingDrill } from '../game/MatchManager';
import { CAMERA_PRESET_LABELS } from '../scene/CameraRig';

export class UIManager {
  private root: HTMLElement;
  private engine: GameEngine;

  // Selections in start menu
  private selectedMode: GameMode = 'quick7';
  private selectedDiff: AIDifficulty = 'club';
  private selectedDrill: TrainingDrill = 'mixed';
  private selectedScheme: ControlScheme;
  private selectedAssist: boolean;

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
  private assistBtnEl!: HTMLButtonElement;
  private touchBtnEl!: HTMLButtonElement;
  private aidBtnEl!: HTMLButtonElement;
  private soundBtnEl!: HTMLButtonElement;
  private orbitBtnEl!: HTMLButtonElement;
  private slowMoSelectEl!: HTMLSelectElement;

  private bannerTimeout: number | null = null;
  private telemetryTimeout: number | null = null;

  constructor(root: HTMLElement, engine: GameEngine) {
    this.root = root;
    this.engine = engine;
    this.selectedScheme = engine.careerData.settings.controlScheme;
    this.selectedAssist = engine.careerData.settings.assistFootwork;
    this.renderShell();
    this.renderControlsLegend();
    this.renderCareerPanel();
    this.bindEvents();
  }

  private renderShell(): void {
    const camLabel = CAMERA_PRESET_LABELS[this.engine.cameraRig.preset];
    const touchActive = this.engine.input.shouldShowTouchUI();

    this.root.innerHTML = `
      <!-- Top-Left Broadcast Scoreboard -->
      <div id="scoreboard" class="scoreboard hidden">
        <div class="scoreboard-header">
          <span id="mode-label">BWF 單打</span>
          <span id="rally-count">來回 0 拍</span>
        </div>
        <div class="score-row">
          <div class="score-name">
            <span id="p-serve-dot" class="serve-dot active"></span>
            <span id="p-label-name">YOU 我方</span>
          </div>
          <div class="score-nums">
            <span id="p-sets" class="set-badge">0 局</span>
            <span id="p-score" class="pts-num">0</span>
          </div>
        </div>
        <div class="score-row">
          <div class="score-name">
            <span id="a-serve-dot" class="serve-dot"></span>
            <span id="a-label-name">對手</span>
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
        </select>
        <select id="lab-slowmo" class="lab-select" title="慢動作倍速">
          <option value="1">1.0x 原速</option>
          <option value="0.5">0.5x 動作觀察</option>
          <option value="0.25">0.25x 極慢剖析</option>
        </select>
        <button id="btn-orbit" class="icon-btn">🎥 360° 環繞觀察</button>
      </div>

      <!-- Top-Right Quick Actions & Shot Telemetry -->
      <div class="telemetry-stack interactive">
        <div class="quick-actions">
          <button id="btn-cam" class="icon-btn" title="切換視角 (V)">📷 ${camLabel}</button>
          <button id="btn-touch" class="icon-btn ${touchActive ? 'active' : ''}" title="切換手機平板觸控操作">📱 觸控介面</button>
          <button id="btn-assist" class="icon-btn ${this.selectedAssist ? 'active' : ''}" title="智慧跑位輔助">🦶 輔助步法</button>
          <button id="btn-aid" class="icon-btn ${this.engine.showLandingAid ? 'active' : ''}" title="落點與高度線 (H)">🎯 落點線</button>
          <button id="btn-sound" class="icon-btn active" title="音效開關">🔊 音效</button>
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
      </div>

      <!-- Center Point / Hawk-Eye Banner -->
      <div id="center-banner" class="center-banner hidden">
        <h2 id="banner-title"></h2>
        <p id="banner-sub"></p>
      </div>

      <div id="serve-prompt" class="serve-prompt faded">
        發球準備中：按 <b>滑鼠左鍵</b> 發貼網短球，或 <b>右鍵</b> 發後場高遠球
      </div>

      <!-- Bottom-Left Stamina & Split-Step Card (Timing Ring is now diegetic on court!) -->
      <div id="player-status" class="player-status hidden">
        <div class="status-card">
          <div class="bar-label">
            <span>體力與重心穩定</span>
            <span id="stamina-pct">100%</span>
          </div>
          <div class="bar-track">
            <div id="stamina-fill" class="bar-fill" style="width:100%"></div>
          </div>
          <div style="margin-top:5px;display:flex;justify-content:space-between;font-size:11px;">
            <span style="color:var(--text-muted);">落點縮圈＝最佳甜區</span>
            <span id="split-status" style="color:#38bdf8;font-weight:700;">啟動步就緒</span>
          </div>
        </div>
      </div>

      <!-- Bottom-Right Controls Legend -->
      <div id="controls-card" class="controls-card hidden"></div>

      <!-- Mobile / Tablet Ergonomic Touch Controls (Arc Pad + Drag-to-Aim) -->
      <div id="touch-controls" class="touch-controls hidden">
        <button id="touch-split-btn" class="touch-split-btn">⚡ 啟動步</button>
        <div id="touch-joystick" class="touch-joystick">
          <div id="touch-knob" class="touch-knob"></div>
        </div>
        <div class="touch-aim-hint">按住拖曳球路按鈕可微調落點</div>
        <div class="touch-arc-pad">
          <button class="touch-shot-btn attack" data-intent="attack">殺球<br/><small>長按跳殺</small></button>
          <button class="touch-shot-btn clear" data-intent="clear">高遠<br/>挑球</button>
          <button class="touch-shot-btn finesse" data-intent="finesse">劈吊<br/>搓網</button>
          <button class="touch-shot-btn drive" data-intent="drive">平抽<br/>變線</button>
        </div>
      </div>

      <!-- Start Menu Modal over Live 3D Pure Badminton Arena -->
      <div id="menu-modal" class="modal-backdrop interactive">
        <div class="modal-card">
          <div class="brand-eyebrow">SHUTTLE LAB V3 • PURE BADMINTON EDITION</div>
          <h1 class="modal-title">真實羽毛球競技場</h1>
          <p class="modal-sub">
            室內木地板場館與寬廣轉播視角、k=0.22 真實氣動急墜、手機平板觸控優先設計，並確保與 AI 共享同等物理上限。
          </p>

          <div class="menu-tabs">
            <button id="tab-play-btn" class="tab-btn active">🏸 對戰 & 動作實驗室</button>
            <button id="tab-career-btn" class="tab-btn">🏆 生涯 & 宿敵球風</button>
          </div>

          <!-- Tab 1: Match & Controls -->
          <div id="tab-play-panel">
            <div class="option-group">
              <span class="option-label">選擇模式</span>
              <div class="segmented" id="mode-seg">
                <button class="seg-btn selected" data-mode="quick7">7 分快速局</button>
                <button class="seg-btn" data-mode="bwf21">21 分正規賽</button>
                <button class="seg-btn" data-mode="training">動作實驗室</button>
              </div>
            </div>

            <div class="option-group" id="diff-group">
              <span class="option-label">AI 反應強度（使用與玩家相同移速/反手物理上限）</span>
              <div class="segmented" id="diff-seg">
                <button class="seg-btn" data-diff="amateur">業餘新手</button>
                <button class="seg-btn selected" data-diff="club">球館進階</button>
                <button class="seg-btn" data-diff="pro">職業 BWF</button>
              </div>
            </div>

            <div class="option-group hidden" id="drill-group">
              <span class="option-label">訓練與慢動作示範項目</span>
              <div class="segmented" id="drill-seg" style="grid-template-columns:repeat(2,1fr);">
                <button class="seg-btn selected" data-drill="mixed">實戰：全場四點拉吊</button>
                <button class="seg-btn" data-drill="clear_smash">實戰：高遠 / 跳殺</button>
                <button class="seg-btn" data-drill="showcase_jump_smash">示範：剪刀腳跳殺</button>
                <button class="seg-btn" data-drill="showcase_net_lunge">示範：網前跨步配重</button>
              </div>
            </div>

            <div class="option-group">
              <span class="option-label">操作配置（移動與落點瞄準完全分離）</span>
              <div class="segmented" id="scheme-seg" style="grid-template-columns:1fr 1fr 1fr;">
                <button class="seg-btn ${this.selectedScheme === 'mouse_wasd' ? 'selected' : ''}" data-scheme="mouse_wasd">滑鼠瞄準 + WASD</button>
                <button class="seg-btn ${this.selectedScheme === 'keyboard_compact' ? 'selected' : ''}" data-scheme="keyboard_compact">純鍵盤 分離瞄準</button>
                <button id="menu-assist-btn" class="seg-btn ${this.selectedAssist ? 'selected' : ''}" type="button">🦶 輔助步法：${this.selectedAssist ? '開' : '關'}</button>
              </div>
            </div>
          </div>

          <!-- Tab 2: Career, Rivals, Fatigue & 3-Slot Save -->
          <div id="tab-career-panel" class="career-panel hidden"></div>

          <button id="btn-start" class="primary-btn">踏上場館開戰</button>
          <div class="status-footnote">
            <span id="save-status-badge">💾 存檔：3 重自動備份正常</span>
            <span>🌐 擊球事件同步引擎就緒 • 預估 14ms</span>
          </div>
        </div>
      </div>

      <!-- Pause Modal -->
      <div id="pause-modal" class="modal-backdrop interactive hidden">
        <div class="modal-card" style="max-width:360px;text-align:center;">
          <div class="brand-eyebrow">MATCH PAUSED</div>
          <h2 class="modal-title" style="font-size:24px;">比賽暫停</h2>
          <button id="btn-resume" class="primary-btn" style="margin-top:18px;">繼續比賽</button>
          <button id="btn-quit" class="seg-btn" style="width:100%;margin-top:10px;padding:12px;">返回主選單</button>
        </div>
      </div>

      <!-- End of Match Analytics Modal -->
      <div id="analytics-modal" class="modal-backdrop interactive hidden">
        <div class="modal-card">
          <div class="brand-eyebrow">POST-MATCH BIOMECHANICS & HAWK-EYE REPORT</div>
          <h2 id="match-result-title" class="modal-title">比賽結束</h2>
          <div class="analytics-grid">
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
          <button id="btn-rematch" class="primary-btn">再來一局</button>
          <button id="btn-back-menu" class="seg-btn" style="width:100%;margin-top:10px;padding:11px;">返回主選單</button>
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
    this.labToolbarEl = this.root.querySelector('#lab-toolbar')!;
    this.controlsCardEl = this.root.querySelector('#controls-card')!;
    this.touchControlsEl = this.root.querySelector('#touch-controls')!;

    this.camBtnEl = this.root.querySelector('#btn-cam')!;
    this.touchBtnEl = this.root.querySelector('#btn-touch')!;
    this.assistBtnEl = this.root.querySelector('#btn-assist')!;
    this.aidBtnEl = this.root.querySelector('#btn-aid')!;
    this.soundBtnEl = this.root.querySelector('#btn-sound')!;
    this.orbitBtnEl = this.root.querySelector('#btn-orbit')!;
    this.slowMoSelectEl = this.root.querySelector('#lab-slowmo')!;
  }

  private renderCareerPanel(): void {
    const panel = this.root.querySelector('#tab-career-panel')!;
    const cd = this.engine.careerData;
    const riskText = cd.fatigue > 75 ? '⚠️ 高疲勞 / 傷病風險' : cd.fatigue > 45 ? '輕度疲勞' : '狀態極佳';
    const riskColor = cd.fatigue > 75 ? '#f87171' : cd.fatigue > 45 ? '#facc15' : '#34d399';

    const statLabels: Array<[keyof AthleteStats, string]> = [
      ['power', '殺球爆發'],
      ['control', '落點控球'],
      ['footwork', '步法移速'],
      ['backhand', '反手上限'],
      ['stamina', '耐力恢復'],
    ];

    panel.innerHTML = `
      <div class="career-row">
        <div>
          <span style="color:var(--text-muted);">選手名稱</span>
          <input id="career-name-input" class="name-input" type="text" maxlength="18" value="${cd.playerName.replace(/"/g, '&quot;')}" />
        </div>
        <div style="font-weight:700;">戰績 ${cd.wins}勝 ${cd.losses}敗</div>
      </div>

      <div class="career-row">
        <div>
          <span>疲勞度：<b>${cd.fatigue}%</b></span>
          <span style="margin-left:8px;color:${riskColor};font-weight:700;">${riskText}</span>
        </div>
        <button id="career-rest-btn" class="mini-btn" ${cd.fatigue === 0 ? 'disabled' : ''}>🛌 休息恢復</button>
      </div>

      <div class="career-row" style="flex-direction:column;align-items:stretch;gap:6px;">
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>能力強化（可用訓練點：<b style="color:var(--accent-gold);">${cd.trainingPoints}</b>）</span>
        </div>
        ${statLabels
          .map(
            ([key, label]) => `
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;">
            <span>${label}：<b>${cd.stats[key]}</b> / 100</span>
            <button class="mini-btn stat-up-btn" data-stat="${key}" ${cd.trainingPoints <= 0 || cd.stats[key] >= 100 ? 'disabled' : ''}>+2</button>
          </div>
        `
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
    `;

    const nameInput = panel.querySelector('#career-name-input') as HTMLInputElement;
    nameInput.addEventListener('change', () => {
      cd.playerName = nameInput.value;
      this.engine.saveManager.save(cd);
      this.updateSaveBadge();
    });

    panel.querySelector('#career-rest-btn')?.addEventListener('click', () => {
      cd.fatigue = 0;
      this.engine.saveManager.save(cd);
      this.renderCareerPanel();
      this.updateSaveBadge();
    });

    panel.querySelectorAll('.stat-up-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = (btn as HTMLElement).dataset.stat as keyof AthleteStats;
        if (cd.trainingPoints > 0 && cd.stats[key] < 100) {
          cd.trainingPoints -= 1;
          cd.stats[key] = Math.min(100, cd.stats[key] + 2);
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
        this.renderCareerPanel();
      });
    });

    this.updateSaveBadge();
  }

  private updateSaveBadge(): void {
    const el = this.root.querySelector('#save-status-badge');
    if (el) {
      el.textContent = `💾 存檔：${this.engine.saveManager.activeBackupCount} 重自動備份正常`;
    }
  }

  private bindEvents(): void {
    // Menu Tabs
    const tabPlayBtn = this.root.querySelector('#tab-play-btn')!;
    const tabCareerBtn = this.root.querySelector('#tab-career-btn')!;
    const tabPlayPanel = this.root.querySelector('#tab-play-panel')!;
    const tabCareerPanel = this.root.querySelector('#tab-career-panel')!;

    tabPlayBtn.addEventListener('click', () => {
      tabPlayBtn.classList.add('active');
      tabCareerBtn.classList.remove('active');
      tabPlayPanel.classList.remove('hidden');
      tabCareerPanel.classList.add('hidden');
    });

    tabCareerBtn.addEventListener('click', () => {
      tabCareerBtn.classList.add('active');
      tabPlayBtn.classList.remove('active');
      tabCareerPanel.classList.remove('hidden');
      tabPlayPanel.classList.add('hidden');
      this.renderCareerPanel();
    });

    // Mode segmented
    const modeBtns = this.root.querySelectorAll('#mode-seg .seg-btn');
    const diffGroup = this.root.querySelector('#diff-group')!;
    const drillGroup = this.root.querySelector('#drill-group')!;
    modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        modeBtns.forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.selectedMode = (btn as HTMLElement).dataset.mode as GameMode;
        const isTraining = this.selectedMode === 'training';
        diffGroup.classList.toggle('hidden', isTraining);
        drillGroup.classList.toggle('hidden', !isTraining);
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
      });
    });

    const menuAssistBtn = this.root.querySelector('#menu-assist-btn')!;
    menuAssistBtn.addEventListener('click', () => {
      this.selectedAssist = !this.selectedAssist;
      this.engine.assistFootwork = this.selectedAssist;
      this.engine.careerData.settings.assistFootwork = this.selectedAssist;
      this.engine.saveManager.save(this.engine.careerData);
      menuAssistBtn.classList.toggle('selected', this.selectedAssist);
      menuAssistBtn.textContent = this.selectedAssist ? '🦶 輔助步法：開' : '🦶 輔助步法：關';
      this.assistBtnEl.classList.toggle('active', this.selectedAssist);
    });

    this.root.querySelector('#btn-start')!.addEventListener('click', () => {
      this.menuModalEl.classList.add('hidden');
      this.analyticsModalEl.classList.add('hidden');
      this.engine.input.scheme = this.selectedScheme;
      this.engine.assistFootwork = this.selectedAssist;
      this.renderControlsLegend();
      this.engine.startGame(this.selectedMode, this.selectedDiff, this.selectedDrill);
      this.syncHUDVisibility(true);
    });

    this.root.querySelector('#btn-resume')!.addEventListener('click', () => {
      this.pauseModalEl.classList.add('hidden');
      this.engine.input.onTogglePause?.();
    });

    this.root.querySelector('#btn-quit')!.addEventListener('click', () => {
      this.pauseModalEl.classList.add('hidden');
      this.syncHUDVisibility(false);
      this.renderCareerPanel();
      this.menuModalEl.classList.remove('hidden');
      this.engine.returnToMenu();
    });

    this.root.querySelector('#btn-rematch')!.addEventListener('click', () => {
      this.analyticsModalEl.classList.add('hidden');
      this.engine.startGame(this.selectedMode, this.selectedDiff, this.selectedDrill);
      this.syncHUDVisibility(true);
    });

    this.root.querySelector('#btn-back-menu')!.addEventListener('click', () => {
      this.analyticsModalEl.classList.add('hidden');
      this.syncHUDVisibility(false);
      this.renderCareerPanel();
      this.menuModalEl.classList.remove('hidden');
      this.engine.returnToMenu();
    });

    this.camBtnEl.addEventListener('click', () => {
      this.engine.input.onToggleCamera?.();
    });

    this.touchBtnEl.addEventListener('click', () => {
      this.engine.input.touchPreview = !this.engine.input.touchPreview;
      this.engine.careerData.settings.touchPreview = this.engine.input.touchPreview;
      this.engine.saveManager.save(this.engine.careerData);
      this.touchBtnEl.classList.toggle('active', this.engine.input.shouldShowTouchUI());
      this.renderControlsLegend();
      const playing = !this.scoreboardEl.classList.contains('hidden');
      const isTouch = this.engine.input.shouldShowTouchUI();
      this.root.classList.toggle('touch-active', playing && isTouch);
      this.touchControlsEl.classList.toggle('hidden', !playing || !isTouch);
      this.controlsCardEl.classList.toggle('hidden', !playing || isTouch);
    });

    this.assistBtnEl.addEventListener('click', () => {
      this.selectedAssist = !this.engine.assistFootwork;
      this.engine.assistFootwork = this.selectedAssist;
      this.engine.careerData.settings.assistFootwork = this.selectedAssist;
      this.engine.saveManager.save(this.engine.careerData);
      this.assistBtnEl.classList.toggle('active', this.selectedAssist);
      menuAssistBtn.classList.toggle('selected', this.selectedAssist);
      menuAssistBtn.textContent = this.selectedAssist ? '🦶 輔助步法：開' : '🦶 輔助步法：關';
    });

    this.aidBtnEl.addEventListener('click', () => {
      this.engine.showLandingAid = !this.engine.showLandingAid;
      this.engine.careerData.settings.showLandingAid = this.engine.showLandingAid;
      this.engine.saveManager.save(this.engine.careerData);
      this.aidBtnEl.classList.toggle('active', this.engine.showLandingAid);
    });

    this.soundBtnEl.addEventListener('click', () => {
      this.engine.sound.muted = !this.engine.sound.muted;
      this.soundBtnEl.classList.toggle('active', !this.engine.sound.muted);
      this.soundBtnEl.textContent = this.engine.sound.muted ? '🔇 靜音' : '🔊 音效';
    });

    this.root.querySelector('#btn-pause')!.addEventListener('click', () => {
      this.engine.input.onTogglePause?.();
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
  }

  private setupTouchControls(): void {
    const joy = this.root.querySelector('#touch-joystick') as HTMLElement;
    const knob = this.root.querySelector('#touch-knob') as HTMLElement;
    let activeTouchId: number | null = null;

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
      const t = e.changedTouches[0];
      activeTouchId = t.identifier;
      updateJoy(t.clientX, t.clientY);
    });

    joy.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === activeTouchId) updateJoy(t.clientX, t.clientY);
      }
    });

    const endJoy = () => {
      activeTouchId = null;
      knob.style.transform = 'translate(0px, 0px)';
      this.engine.input.touchMoveX = 0;
      this.engine.input.touchMoveZ = 0;
      this.engine.input.touchSprint = false;
    };
    joy.addEventListener('touchend', endJoy);
    joy.addEventListener('touchcancel', endJoy);

    // Split step quick thumb button
    this.root.querySelector('#touch-split-btn')?.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.engine.input.triggerTouchSplitStep();
    });
    this.root.querySelector('#touch-split-btn')?.addEventListener('click', () => {
      this.engine.input.triggerTouchSplitStep();
    });

    // Arc Shot Buttons with Drag-to-Aim + Long-Press Jump Smash!
    this.root.querySelectorAll('.touch-shot-btn').forEach((btn) => {
      const el = btn as HTMLElement;
      const intent = el.dataset.intent as ShotIntent;
      let downTime = 0;
      let startX = 0;
      let startY = 0;
      let pointerActive = false;

      const onStart = (cx: number, cy: number) => {
        pointerActive = true;
        downTime = performance.now();
        startX = cx;
        startY = cy;
        if (intent === 'attack') {
          this.engine.input.setTouchChargeActive(true);
        }
      };

      const onMove = (cx: number, cy: number) => {
        if (!pointerActive) return;
        const dx = (cx - startX) / 48;
        const dy = (cy - startY) / 48;
        this.engine.input.setTouchDragAim(true, dx, dy);
      };

      const onEnd = () => {
        if (!pointerActive) return;
        pointerActive = false;
        const heldMs = performance.now() - downTime;
        const jump = intent === 'attack' && heldMs >= 130;
        this.engine.input.setTouchChargeActive(false);
        this.engine.input.triggerTouchShot(intent, jump);
        this.engine.input.setTouchDragAim(false);
      };

      el.addEventListener('touchstart', (e) => {
        e.preventDefault();
        const t = e.changedTouches[0];
        onStart(t.clientX, t.clientY);
      });
      el.addEventListener('touchmove', (e) => {
        e.preventDefault();
        const t = e.changedTouches[0];
        onMove(t.clientX, t.clientY);
      });
      el.addEventListener('touchend', (e) => {
        e.preventDefault();
        onEnd();
      });

      // Also support mouse click testing when Previewing Touch UI on desktop!
      el.addEventListener('mousedown', (e) => onStart(e.clientX, e.clientY));
      el.addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY));
      el.addEventListener('mouseup', onEnd);
    });
  }

  private renderControlsLegend(): void {
    const isTouch = this.engine.input.shouldShowTouchUI();
    if (isTouch) {
      this.servePromptEl.innerHTML =
        '發球準備中：點按右下 <b>殺球</b> 發貼網短球，或 <b>高遠挑球</b> 發後場球';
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
    const isTouch = this.engine.input.shouldShowTouchUI();
    this.root.classList.toggle('touch-active', playing && isTouch);
    this.scoreboardEl.classList.toggle('hidden', !playing);
    this.root.querySelector('#player-status')!.classList.toggle('hidden', !playing);
    this.controlsCardEl.classList.toggle('hidden', !playing || isTouch);
    this.root.querySelector('#btn-pause')!.classList.toggle('hidden', !playing);
    this.labToolbarEl.classList.toggle('hidden', !playing || this.engine.match.mode !== 'training');
    this.touchControlsEl.classList.toggle('hidden', !playing || !isTouch);

    if (playing) {
      const m = this.engine.match;
      this.modeLabelEl.textContent =
        m.mode === 'training' ? '動作實驗室' : m.mode === 'quick7' ? '7 分快速賽' : 'BWF 21 分制';
      this.playerLabelEl.textContent = this.engine.careerData.playerName;
      this.rivalLabelEl.textContent = `${this.engine.ai.rival.name} (${this.engine.ai.rival.styleLabel})`;
      const labDrill = this.root.querySelector('#lab-drill') as HTMLSelectElement;
      labDrill.value = this.selectedDrill;
      this.slowMoSelectEl.value = '1';
      this.orbitBtnEl.classList.remove('active');
    }
  }

  public updateScoreboard(): void {
    const m = this.engine.match;
    this.pScoreEl.textContent = String(m.playerScore);
    this.aScoreEl.textContent = String(m.aiScore);
    this.pSetsEl.textContent = `${m.playerSets} 局`;
    this.aSetsEl.textContent = `${m.aiSets} 局`;
    this.rallyCountEl.textContent = `來回 ${m.rallyHits} 拍`;
    this.pServeDot.classList.toggle('active', m.server === 'player');
    this.aServeDot.classList.toggle('active', m.server === 'ai');
  }

  public showTelemetry(ev: TelemetryEvent): void {
    this.updateScoreboard();
    this.telemetryEl.classList.remove('hidden');
    this.telemetrySpeedEl.textContent = ev.speedKmh > 0 ? `${ev.speedKmh} km/h` : '失誤';
    this.telemetryShotEl.textContent = `${ev.hitter === 'player' ? '我方' : this.engine.ai.rival.name} • ${ev.label}`;

    this.telemetryGradeEl.textContent = ev.timingGrade;
    this.telemetryGradeEl.className = 'grade-tag';
    if (ev.timingGrade === 'EARLY') this.telemetryGradeEl.classList.add('early');
    if (ev.timingGrade === 'STRETCHED') this.telemetryGradeEl.classList.add('stretched');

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

  public updatePhase(phase: string): void {
    const showServeHint = phase === 'SERVING' && this.engine.match.server === 'player';
    this.servePromptEl.classList.toggle('faded', !showServeHint);
    this.pauseModalEl.classList.toggle('hidden', phase !== 'PAUSED');

    if (phase === 'MATCH_OVER') {
      this.showAnalyticsModal();
    }
  }

  public updateStaminaAndTiming(stamina: number, splitReady: boolean, _timingPct: number | null): void {
    const pct = Math.round(stamina);
    this.staminaPctEl.textContent = `${pct}%`;
    this.staminaFillEl.style.width = `${pct}%`;
    this.staminaFillEl.classList.toggle('low', pct < 26);

    this.splitStatusEl.textContent = splitReady ? '啟動步就緒' : '重心恢復中';
    this.splitStatusEl.style.color = splitReady ? '#38bdf8' : '#94a3b8';
  }

  public updateCameraLabel(label: string): void {
    this.camBtnEl.textContent = `📷 ${label}`;
  }

  private showAnalyticsModal(): void {
    const m = this.engine.match;
    const stats = m.stats;
    const titleEl = this.root.querySelector('#match-result-title')!;
    titleEl.textContent = m.matchWinner === 'player' ? '🏆 勝利！制霸全場' : '惜敗！再接再厲';

    this.root.querySelector('#stat-smash')!.textContent = `${stats.maxSmashKmh} km/h`;
    const sweetPct =
      stats.totalPlayerShots > 0
        ? Math.round((stats.sweetSpotHits / stats.totalPlayerShots) * 100)
        : 0;
    this.root.querySelector('#stat-sweet')!.textContent = `${sweetPct}%`;
    this.root.querySelector('#stat-winners')!.textContent = String(stats.winners);
    this.root.querySelector('#stat-rally')!.textContent = `${stats.longestRally} 拍`;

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
