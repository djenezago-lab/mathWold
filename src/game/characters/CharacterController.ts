import type {
  CharacterSimulationState,
  MovementInputState,
  WalkableDeck,
  WorldCollider,
} from '../../shared/types';
import {
  MovementPhysics,
  type PhysicsStepEvents,
} from '../physics/MovementPhysics';
import { groundHeightAt } from '../world/terrainMath';
import {
  CharacterAnimationController,
  type AnimationEvents,
} from './CharacterAnimationController';
import type { ProvisionalCharacterHandle } from './createProvisionalCharacter';

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export interface CharacterControllerCallbacks {
  onJump?: () => void;
  onLand?: (impactSpeed: number) => void;
  onFootstep?: (isRunning: boolean) => void;
}

/**
 * Coordinates player simulation state, physics/collisions, gradual facing rotation,
 * and procedural joint animation. Prepared for Phase 3 Colyseus state sync.
 */
export class CharacterController {
  private readonly handle: ProvisionalCharacterHandle;
  private readonly physics: MovementPhysics;
  private readonly animator: CharacterAnimationController;
  private readonly state: CharacterSimulationState;
  private readonly callbacks: CharacterControllerCallbacks;

  private readonly physicsEvents: PhysicsStepEvents = {
    jumped: false,
    landed: false,
    landingImpactSpeed: 0,
    floorY: 0,
  };
  private readonly animEvents: AnimationEvents = {
    stepTriggered: false,
  };

  constructor(
    handle: ProvisionalCharacterHandle,
    callbacks: CharacterControllerCallbacks = {}
  ) {
    this.handle = handle;
    this.callbacks = callbacks;
    this.physics = new MovementPhysics();
    this.animator = new CharacterAnimationController();

    const p = handle.root.position;
    this.state = {
      x: p.x,
      y: p.y,
      z: p.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: handle.root.rotation.y,
      grounded: true,
      locomotion: 'idle',
      speed: 0,
      inWater: false,
    };
  }

  /**
   * Advances character simulation for one frame without heap allocations.
   * Returns true if a buffered jump input was consumed.
   */
  public update(
    input: MovementInputState,
    camForwardX: number,
    camForwardZ: number,
    dt: number,
    colliders: WorldCollider[],
    decks: WalkableDeck[]
  ): boolean {
    const consumedJump = this.physics.step(
      this.state,
      input,
      camForwardX,
      camForwardZ,
      dt,
      colliders,
      decks,
      this.physicsEvents
    );

    if (this.physicsEvents.jumped) {
      this.callbacks.onJump?.();
    }
    if (this.physicsEvents.landed) {
      this.animator.triggerLandSquash(this.physicsEvents.landingImpactSpeed);
      this.callbacks.onLand?.(this.physicsEvents.landingImpactSpeed);
    }

    // Smoothly turn character toward horizontal velocity direction
    if (this.state.speed > 0.25) {
      const targetYaw = Math.atan2(this.state.vx, this.state.vz);
      const diff = shortestAngleDiff(this.state.yaw, targetYaw);
      const turnFactor = 1 - Math.exp(-13 * dt);
      this.state.yaw += diff * turnFactor;
    }

    // Sync transform to Babylon root node
    this.handle.root.position.set(this.state.x, this.state.y, this.state.z);
    this.handle.root.rotation.y = this.state.yaw;

    // Ground contact shadow hugs the floor beneath the player even during jumps
    const heightAboveFloor = Math.max(0, this.state.y - this.physicsEvents.floorY);
    this.handle.contactDisc.position.y = -heightAboveFloor + 0.025;
    const shadowScale = Math.max(0.45, 1 - heightAboveFloor * 0.22);
    this.handle.contactDisc.scaling.set(shadowScale, shadowScale, 1);

    // Update procedural joint animation
    this.animator.update(this.handle, this.state, dt, this.animEvents);

    if (this.animEvents.stepTriggered && this.state.grounded) {
      this.callbacks.onFootstep?.(this.state.locomotion === 'run');
    }

    return consumedJump;
  }

  public updateIdleOnly(dt: number): void {
    this.state.vx = 0;
    this.state.vz = 0;
    this.state.speed = 0;
    this.state.locomotion = 'idle';
    this.animator.update(this.handle, this.state, dt, this.animEvents);
  }

  public getState(): Readonly<CharacterSimulationState> {
    return this.state;
  }

  /**
   * Hook for Phase 3 Colyseus server reconciliation.
   */
  public applyAuthoritativePosition(x: number, y: number, z: number, yaw: number): void {
    this.state.x = x;
    this.state.y = Math.max(y, groundHeightAt(x, z));
    this.state.z = z;
    this.state.yaw = yaw;
    this.handle.root.position.set(this.state.x, this.state.y, this.state.z);
    this.handle.root.rotation.y = this.state.yaw;
  }
}
