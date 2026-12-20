import './style.css';
import { GameEngine } from './game/GameEngine';
import { UIManager } from './ui/UIManager';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

let ui: UIManager;

const engine = new GameEngine(canvas, {
  onScoreChange: () => ui?.updateScoreboard(),
  onTelemetry: (ev) => ui?.showTelemetry(ev),
  onPointBanner: (ev) => ui?.showPointBanner(ev),
  onPhaseChange: (phase) => ui?.updatePhase(phase),
  onStaminaUpdate: (stamina, splitReady, timingPct) =>
    ui?.updateStaminaAndTiming(stamina, splitReady, timingPct),
  onCameraPresetChange: (label) => ui?.updateCameraLabel(label),
  onTutorialUpdate: (state) => ui?.updateTutorial(state),
  onLineCall: (verdict) => ui?.showLineCall(verdict),
  onQuickCall: (isIn) => ui?.showQuickCall(isIn),
  onChallengeOffer: (offer) => ui?.updateChallengeOffer(offer),
  onMatchIntro: (data) => ui?.showMatchIntro(data),
  onSetBreak: (summary) => ui?.showSetBreak(summary),
  onChangeEnds: () => ui?.showChangeEnds(),
  onCommentary: (text) => ui?.showCommentarySubtitle(text),
  onOnlineLatency: (selfRtt, oppRtt) => ui?.updateOnlineLatency(selfRtt, oppRtt),
  onOnlineBanner: (text) => ui?.showOnlineBanner(text),
  onTrainingHudUpdate: (state) => ui?.updateTrainingHud(state),
  onDoublesCallout: (state) => ui?.updateDoublesCallout(state),
  onHighlightReplay: (info) => ui?.updateHighlightReplay(info),
  onAchievementUnlocked: (ach) => ui?.enqueueAchievementToast(ach),
});

ui = new UIManager(hudRoot, engine);
engine.refreshTutorialPrompt();

if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
  (window as unknown as Record<string, unknown>).__shuttleLab = { engine, ui };
}

// Browsers only allow audio after a user gesture: the first tap / key anywhere starts the menu music.
{
  const firstGesture = (): void => {
    engine.sound.unlock();
    window.removeEventListener('pointerdown', firstGesture, true);
    window.removeEventListener('keydown', firstGesture, true);
  };
  window.addEventListener('pointerdown', firstGesture, true);
  window.addEventListener('keydown', firstGesture, true);
}
