import type { MovementInputState } from '../../shared/types';

/**
 * Aggregates desktop keyboard inputs (WASD, Arrows, Shift, Space, E) and
 * touch/virtual joystick inputs into a normalized, allocation-free snapshot.
 * Ready for Phase 3 Colyseus input-packet serialization.
 */
export class InputManager {
  private heldKeys = new Set<string>();
  private jumpBufferTimer = 0;
  private interactQueued = false;

  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchSprint = false;
  private enabled = true;

  private readonly jumpBufferDuration = 0.14;

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.resetAll();
    }
  }

  public resetAll(): void {
    this.heldKeys.clear();
    this.jumpBufferTimer = 0;
    this.interactQueued = false;
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchSprint = false;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.enabled) return;

    // Ignore keyboard movement when typing in an input element
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    const code = e.code;
    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (code === 'Space' && !e.repeat) {
      this.jumpBufferTimer = this.jumpBufferDuration;
    }

    if (code === 'KeyE' && !e.repeat) {
      this.interactQueued = true;
    }

    this.heldKeys.add(code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
  };

  private onWindowBlur = () => {
    this.heldKeys.clear();
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchSprint = false;
  };

  private onVisibilityChange = () => {
    if (document.hidden) {
      this.onWindowBlur();
    }
  };

  public setTouchAxes(x: number, y: number): void {
    // Joystick up = negative screen Y -> positive forward (+moveZ)
    this.touchMoveX = Math.max(-1, Math.min(1, x));
    this.touchMoveZ = Math.max(-1, Math.min(1, y));
  }

  public setTouchSprint(active: boolean): void {
    this.touchSprint = active;
  }

  public triggerTouchJump(): void {
    if (!this.enabled) return;
    this.jumpBufferTimer = this.jumpBufferDuration;
  }

  public triggerTouchInteract(): void {
    if (!this.enabled) return;
    this.interactQueued = true;
  }

  public consumeJumpBuffer(): void {
    this.jumpBufferTimer = 0;
  }

  public stepTimers(dt: number): void {
    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }
  }

  /**
   * Writes current aggregated input into `out` without allocating new objects.
   */
  public readInput(out: MovementInputState): MovementInputState {
    if (!this.enabled) {
      out.moveX = 0;
      out.moveZ = 0;
      out.sprint = false;
      out.jumpPressed = false;
      out.interactPressed = false;
      return out;
    }

    let kx = 0;
    let kz = 0;

    if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) kx -= 1;
    if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) kx += 1;
    if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) kz += 1;
    if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) kz -= 1;

    let mx = kx + this.touchMoveX;
    let mz = kz + this.touchMoveZ;

    const magSq = mx * mx + mz * mz;
    if (magSq > 1) {
      const inv = 1 / Math.sqrt(magSq);
      mx *= inv;
      mz *= inv;
    }

    out.moveX = mx;
    out.moveZ = mz;
    out.sprint =
      this.heldKeys.has('ShiftLeft') ||
      this.heldKeys.has('ShiftRight') ||
      this.touchSprint;
    out.jumpPressed = this.jumpBufferTimer > 0;
    out.interactPressed = this.interactQueued;
    this.interactQueued = false;

    return out;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }
}
