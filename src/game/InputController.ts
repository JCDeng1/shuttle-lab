export type ShotIntent = 'attack' | 'clear' | 'finesse' | 'drive';
export type ControlScheme = 'mouse_wasd' | 'keyboard_compact';

export const CONTROL_SCHEME_LABELS_ZH: Record<ControlScheme, string> = {
  mouse_wasd: '滑鼠瞄準 + WASD',
  keyboard_compact: '純鍵盤 (WASD移動 + 方向瞄準 + JKL擊球)',
};

export interface ShotInputEvent {
  intent: ShotIntent;
  jumpSmashRequested: boolean;
  timestamp: number;
}

export class InputController {
  private keys = new Set<string>();
  public scheme: ControlScheme = 'mouse_wasd';

  /** Strictly player footwork movement (-1..+1) */
  public moveX = 0;
  public moveZ = 0;
  public sprint = false;

  /**
   * 100% Decoupled Shot Target Aim (-1..+1 across opponent singles width & depth).
   * Controlled by mouse cursor / touch drag-to-aim / independent Arrow keys — NEVER coupled to WASD!
   */
  public aimTargetX = 0;
  public aimTargetZ = 0;
  private touchAimActive = false;
  public minimapActive = true;

  private queuedShot: ShotInputEvent | null = null;
  private attackHoldStart: number | null = null;
  private touchChargeActive = false;
  private splitStepTrigger = false;

  // Touch joystick / buttons support
  public isTouchDevice = false;
  public touchPreview = false;
  public touchMoveX = 0;
  public touchMoveZ = 0;
  public touchSprint = false;

  // Utility callbacks
  public onToggleCamera?: () => void;
  public onToggleLandingAid?: () => void;
  public onToggleSlowMo?: () => void;
  public onTogglePause?: () => void;
  public onAnyInteraction?: () => void;
  public onAimChanged?: () => void;

  // Mouse drag orbit in Training Lab
  private isDraggingOrbit = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  public orbitModeActive = false;
  public onOrbitDrag?: (dx: number, dy: number) => void;
  public onOrbitZoom?: (dz: number) => void;

  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.isTouchDevice =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : 'ontouchstart' in window || navigator.maxTouchPoints > 0;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    canvas.addEventListener('touchstart', this.handleCanvasTouch, { passive: true });
    canvas.addEventListener('touchmove', this.handleCanvasTouch, { passive: true });
  }

  public shouldShowTouchUI(): boolean {
    return this.isTouchDevice || this.touchPreview;
  }

  private handleCanvasTouch = (e: TouchEvent): void => {
    this.onAnyInteraction?.();
    if (this.orbitModeActive) return;
    if (this.shouldShowTouchUI() && this.minimapActive) return;
    if (e.touches.length === 0) return;
    const t = e.touches[0];
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    // Allow touching upper opponent half of screen in joystick mode to set shot aim target directly
    const ny = (t.clientY - rect.top) / rect.height;
    if (ny < 0.62) {
      const nx = ((t.clientX - rect.left) / rect.width) * 2 - 1;
      this.aimTargetX = Math.max(-1, Math.min(1, nx * 1.45));
      this.aimTargetZ = Math.max(-1, Math.min(1, (ny / 0.62) * 2 - 1));
      this.onAimChanged?.();
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.onAnyInteraction?.();
    // Ignore typing inside input fields (e.g. Career player name box)
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
      return;
    }

    const code = e.code;
    if (
      ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)
    ) {
      e.preventDefault();
    }

    if (e.repeat) return;
    this.keys.add(code);

    if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
      this.splitStepTrigger = true;
    }

    if (this.scheme === 'mouse_wasd') {
      if (code === 'KeyE') {
        this.queueShot('finesse', false);
      } else if (code === 'KeyQ') {
        this.queueShot('drive', false);
      } else if (code === 'KeyF') {
        this.attackHoldStart = performance.now();
      }
    } else {
      // Pure keyboard: WASD = movement, Arrows = independent aim, J/K/L/I = shots
      if (code === 'KeyJ') {
        this.attackHoldStart = performance.now();
      } else if (code === 'KeyK') {
        this.queueShot('clear', false);
      } else if (code === 'KeyL') {
        this.queueShot('finesse', false);
      } else if (code === 'KeyI') {
        this.queueShot('drive', false);
      }
    }

    if (code === 'KeyV') {
      this.onToggleCamera?.();
    } else if (code === 'KeyH') {
      this.onToggleLandingAid?.();
    } else if (code === 'KeyT') {
      this.onToggleSlowMo?.();
    } else if (code === 'KeyP' || code === 'Escape') {
      this.onTogglePause?.();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    this.keys.delete(code);

    const attackKey = this.scheme === 'mouse_wasd' ? 'KeyF' : 'KeyJ';
    if (code === attackKey && this.attackHoldStart !== null) {
      const heldMs = performance.now() - this.attackHoldStart;
      this.attackHoldStart = null;
      this.queueShot('attack', heldMs >= 130);
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    this.onAnyInteraction?.();
    if (this.orbitModeActive && e.button === 0) {
      this.isDraggingOrbit = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      return;
    }
    if (e.button === 0) {
      this.attackHoldStart = performance.now();
    } else if (e.button === 2) {
      this.queueShot('clear', false);
    } else if (e.button === 1) {
      e.preventDefault();
      this.queueShot('finesse', false);
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (this.isDraggingOrbit) {
      this.isDraggingOrbit = false;
      return;
    }
    if (e.button === 0 && this.attackHoldStart !== null) {
      const heldMs = performance.now() - this.attackHoldStart;
      this.attackHoldStart = null;
      this.queueShot('attack', heldMs >= 130);
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.isDraggingOrbit && this.orbitModeActive) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.onOrbitDrag?.(-dx * 0.008, dy * 0.006);
      return;
    }

    if (this.touchAimActive || (this.shouldShowTouchUI() && this.minimapActive)) return;

    const rect = this.canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      this.aimTargetX = Math.max(-1, Math.min(1, nx * 1.4));
      this.aimTargetZ = Math.max(-1, Math.min(1, ny));
      this.onAimChanged?.();
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.orbitModeActive) {
      this.onOrbitZoom?.(e.deltaY * 0.0025);
    }
  };

  public setMinimapAim(normX: number, normZ: number): void {
    this.touchAimActive = true;
    this.aimTargetX = Math.max(-1, Math.min(1, normX));
    this.aimTargetZ = Math.max(-1, Math.min(1, normZ));
    this.onAimChanged?.();
  }

  public releaseTouchAimLock(): void {
    this.touchAimActive = false;
  }

  public setTouchDragAim(active: boolean, normX = 0, normZ = 0): void {
    this.touchAimActive = active;
    if (active) {
      this.aimTargetX = Math.max(-1, Math.min(1, normX));
      this.aimTargetZ = Math.max(-1, Math.min(1, normZ));
      this.onAimChanged?.();
    }
  }

  public setTouchChargeActive(active: boolean): void {
    this.touchChargeActive = active;
    if (active) {
      this.attackHoldStart = performance.now();
    }
  }

  public getChargeState(): { active: boolean; intent: ShotIntent; heldMs: number } | null {
    if (this.attackHoldStart === null && !this.touchChargeActive) return null;
    const heldMs = this.attackHoldStart !== null ? performance.now() - this.attackHoldStart : 0;
    return { active: true, intent: 'attack', heldMs };
  }

  public triggerTouchShot(intent: ShotIntent, jumpSmash = false): void {
    this.onAnyInteraction?.();
    this.queueShot(intent, jumpSmash);
  }

  public triggerTouchSplitStep(): void {
    this.onAnyInteraction?.();
    this.splitStepTrigger = true;
  }

  private queueShot(intent: ShotIntent, jumpSmashRequested: boolean): void {
    this.queuedShot = {
      intent,
      jumpSmashRequested,
      timestamp: performance.now(),
    };
  }

  public update(dt = 0.016): void {
    // Movement is strictly WASD (plus touch joystick), NEVER arrow keys!
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyA')) x -= 1;
    if (this.keys.has('KeyD')) x += 1;
    if (this.keys.has('KeyW')) z -= 1;
    if (this.keys.has('KeyS')) z += 1;

    // On mouse_wasd, allow arrows as backup movement ONLY if WASD not pressed;
    // on keyboard_compact, Arrows are strictly decoupled Shot Aiming!
    if (this.scheme === 'mouse_wasd' && x === 0 && z === 0) {
      if (this.keys.has('ArrowLeft')) x -= 1;
      if (this.keys.has('ArrowRight')) x += 1;
      if (this.keys.has('ArrowUp')) z -= 1;
      if (this.keys.has('ArrowDown')) z += 1;
    } else if (this.scheme === 'keyboard_compact') {
      const aimRate = 2.6 * dt;
      let changed = false;
      if (this.keys.has('ArrowLeft')) { this.aimTargetX = Math.max(-1, this.aimTargetX - aimRate); changed = true; }
      if (this.keys.has('ArrowRight')) { this.aimTargetX = Math.min(1, this.aimTargetX + aimRate); changed = true; }
      if (this.keys.has('ArrowUp')) { this.aimTargetZ = Math.max(-1, this.aimTargetZ - aimRate); changed = true; }
      if (this.keys.has('ArrowDown')) { this.aimTargetZ = Math.min(1, this.aimTargetZ + aimRate); changed = true; }
      if (changed) this.onAimChanged?.();
    }

    if (Math.hypot(this.touchMoveX, this.touchMoveZ) > 0.08) {
      x = this.touchMoveX;
      z = this.touchMoveZ;
    }

    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }

    this.moveX = x;
    this.moveZ = z;
    this.sprint =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.keys.has('Space') ||
      this.touchSprint;

    // Safety auto-release after 650ms so holding too long still executes the jump smash cleanly
    if (this.attackHoldStart !== null && performance.now() - this.attackHoldStart >= 650) {
      this.attackHoldStart = null;
      this.touchChargeActive = false;
      this.queueShot('attack', true);
    }
  }

  public consumeQueuedShot(maxAgeMs = 320): ShotInputEvent | null {
    if (!this.queuedShot) return null;
    if (performance.now() - this.queuedShot.timestamp > maxAgeMs) {
      this.queuedShot = null;
      return null;
    }
    const ev = this.queuedShot;
    this.queuedShot = null;
    return ev;
  }

  public peekQueuedShot(maxAgeMs = 320): ShotInputEvent | null {
    if (!this.queuedShot) return null;
    if (performance.now() - this.queuedShot.timestamp > maxAgeMs) {
      this.queuedShot = null;
      return null;
    }
    return this.queuedShot;
  }

  public consumeSplitStep(): boolean {
    if (!this.splitStepTrigger) return false;
    this.splitStepTrigger = false;
    return true;
  }

  public clearAll(): void {
    this.keys.clear();
    this.queuedShot = null;
    this.attackHoldStart = null;
    this.splitStepTrigger = false;
  }
}
