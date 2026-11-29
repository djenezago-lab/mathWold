import type {
  CharacterSimulationState,
  MovementInputState,
  WalkableDeck,
  WorldCollider,
} from '../../shared/types';
import { groundHeightAt, WATER_LEVEL, WORLD_RADIUS } from '../world/terrainMath';
import { getWalkableFloorHeight } from '../world/worldColliders';

export interface MovementPhysicsConfig {
  walkSpeed: number;
  runSpeed: number;
  groundAccel: number;
  groundDecel: number;
  airAccel: number;
  airDecel: number;
  gravity: number;
  jumpSpeed: number;
  coyoteDuration: number;
  characterRadius: number;
  characterHeight: number;
  maxWalkableSlope: number;
}

const DEFAULT_CONFIG: MovementPhysicsConfig = {
  walkSpeed: 4.8,
  runSpeed: 8.3,
  groundAccel: 32,
  groundDecel: 38,
  airAccel: 14,
  airDecel: 4,
  gravity: 25,
  jumpSpeed: 8.9,
  coyoteDuration: 0.11,
  characterRadius: 0.42,
  characterHeight: 1.75,
  maxWalkableSlope: 1.05, // ~46 degrees
};

export interface PhysicsStepEvents {
  jumped: boolean;
  landed: boolean;
  landingImpactSpeed: number;
  floorY: number;
}

/**
 * Deterministic, frame-rate independent local character physics & collision solver.
 * Isolated from Babylon meshes so it can later align with Colyseus server reconciliation.
 */
export class MovementPhysics {
  private readonly cfg: MovementPhysicsConfig;
  private coyoteTimer = 0;
  private landTimer = 0;

  constructor(config?: Partial<MovementPhysicsConfig>) {
    this.cfg = { ...DEFAULT_CONFIG, ...config };
  }

  public step(
    state: CharacterSimulationState,
    input: MovementInputState,
    camForwardX: number,
    camForwardZ: number,
    dt: number,
    colliders: WorldCollider[],
    decks: WalkableDeck[],
    eventsOut: PhysicsStepEvents
  ): boolean {
    eventsOut.jumped = false;
    eventsOut.landed = false;
    eventsOut.landingImpactSpeed = 0;

    // Camera-relative horizontal basis (left-handed Babylon: right = (forwardZ, -forwardX))
    const camRightX = camForwardZ;
    const camRightZ = -camForwardX;

    let wishX = camRightX * input.moveX + camForwardX * input.moveZ;
    let wishZ = camRightZ * input.moveX + camForwardZ * input.moveZ;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1e-4) {
      const inv = 1 / Math.max(1, wishLen);
      wishX *= inv;
      wishZ *= inv;
    } else {
      wishX = 0;
      wishZ = 0;
    }

    const inShallowWater = state.grounded && state.y < WATER_LEVEL - 0.18;
    state.inWater = inShallowWater;

    const maxSpeed =
      (input.sprint ? this.cfg.runSpeed : this.cfg.walkSpeed) *
      (inShallowWater ? 0.78 : 1.0);

    const targetVx = wishX * maxSpeed;
    const targetVz = wishZ * maxSpeed;

    const hasWish = wishLen > 0.02;
    const rate = state.grounded
      ? hasWish
        ? this.cfg.groundAccel
        : this.cfg.groundDecel
      : hasWish
        ? this.cfg.airAccel
        : this.cfg.airDecel;

    const dvx = targetVx - state.vx;
    const dvz = targetVz - state.vz;
    const dvLen = Math.hypot(dvx, dvz);
    const maxDelta = rate * dt;

    if (dvLen <= maxDelta || dvLen < 1e-5) {
      state.vx = targetVx;
      state.vz = targetVz;
    } else {
      const ratio = maxDelta / dvLen;
      state.vx += dvx * ratio;
      state.vz += dvz * ratio;
    }

    // Coyote time & Jump trigger
    if (state.grounded) {
      this.coyoteTimer = this.cfg.coyoteDuration;
    } else if (this.coyoteTimer > 0) {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    let consumedJump = false;
    if (input.jumpPressed && this.coyoteTimer > 0) {
      state.vy = this.cfg.jumpSpeed;
      state.grounded = false;
      this.coyoteTimer = 0;
      this.landTimer = 0;
      eventsOut.jumped = true;
      consumedJump = true;
    }

    // Gravity
    if (!state.grounded) {
      state.vy -= this.cfg.gravity * dt;
      if (state.vy < -28) state.vy = -28;
    }

    // Horizontal integration with slope resistance & obstacle resolution
    const prevX = state.x;
    const prevZ = state.z;
    const prevFloorY = getWalkableFloorHeight(prevX, prevZ, state.y, decks);

    let nextX = prevX + state.vx * dt;
    let nextZ = prevZ + state.vz * dt;

    // Slope check when grounded so player cannot climb sheer mountain cliffs
    if (state.grounded) {
      const horizStep = Math.hypot(nextX - prevX, nextZ - prevZ);
      if (horizStep > 1e-4) {
        const nextFloorProbe = getWalkableFloorHeight(nextX, nextZ, state.y, decks);
        const slope = (nextFloorProbe - prevFloorY) / horizStep;
        if (slope > this.cfg.maxWalkableSlope) {
          // Test X and Z separately for smooth cliff sliding
          const floorOnlyX = getWalkableFloorHeight(nextX, prevZ, state.y, decks);
          const slopeX = (floorOnlyX - prevFloorY) / Math.max(1e-4, Math.abs(nextX - prevX));
          if (slopeX > this.cfg.maxWalkableSlope) {
            nextX = prevX;
            state.vx = 0;
          }
          const floorOnlyZ = getWalkableFloorHeight(prevX, nextZ, state.y, decks);
          const slopeZ = (floorOnlyZ - prevFloorY) / Math.max(1e-4, Math.abs(nextZ - prevZ));
          if (slopeZ > this.cfg.maxWalkableSlope) {
            nextZ = prevZ;
            state.vz = 0;
          }
        }
      }
    }

    // Resolve circle vs solid world colliders (2 iterations for clean corners)
    const r = this.cfg.characterRadius;
    const charTop = state.y + this.cfg.characterHeight;
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < colliders.length; i++) {
        const col = colliders[i];
        if (charTop < col.minY || state.y > col.maxY - 0.1) continue;

        if (col.kind === 'cylinder') {
          const dx = nextX - col.x;
          const dz = nextZ - col.z;
          const minDist = col.radius + r;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            if (dist > 1e-5) {
              const nx = dx / dist;
              const nz = dz / dist;
              const push = minDist - dist;
              nextX += nx * push;
              nextZ += nz * push;
              const vn = state.vx * nx + state.vz * nz;
              if (vn < 0) {
                state.vx -= vn * nx;
                state.vz -= vn * nz;
              }
            } else {
              nextX += minDist;
            }
          }
        } else {
          // Oriented bounding box in XZ
          const dx = nextX - col.x;
          const dz = nextZ - col.z;
          const localX = dx * col.cosYaw - dz * col.sinYaw;
          const localZ = dx * col.sinYaw + dz * col.cosYaw;

          const clampedX = Math.max(-col.halfW, Math.min(col.halfW, localX));
          const clampedZ = Math.max(-col.halfD, Math.min(col.halfD, localZ));

          const diffX = localX - clampedX;
          const diffZ = localZ - clampedZ;
          const distSq = diffX * diffX + diffZ * diffZ;

          if (distSq < r * r) {
            let pushLocalX = 0;
            let pushLocalZ = 0;
            if (distSq > 1e-6) {
              const dist = Math.sqrt(distSq);
              const overlap = r - dist;
              pushLocalX = (diffX / dist) * overlap;
              pushLocalZ = (diffZ / dist) * overlap;
            } else {
              // Center inside box: push out along shallowest axis
              const penX = col.halfW - Math.abs(localX);
              const penZ = col.halfD - Math.abs(localZ);
              if (penX < penZ) {
                pushLocalX = (localX >= 0 ? 1 : -1) * (penX + r);
              } else {
                pushLocalZ = (localZ >= 0 ? 1 : -1) * (penZ + r);
              }
            }

            // Transform push back to world XZ (inverse rotation = transpose)
            const pushWorldX = pushLocalX * col.cosYaw + pushLocalZ * col.sinYaw;
            const pushWorldZ = -pushLocalX * col.sinYaw + pushLocalZ * col.cosYaw;
            nextX += pushWorldX;
            nextZ += pushWorldZ;

            const pushLen = Math.hypot(pushWorldX, pushWorldZ);
            if (pushLen > 1e-5) {
              const nx = pushWorldX / pushLen;
              const nz = pushWorldZ / pushLen;
              const vn = state.vx * nx + state.vz * nz;
              if (vn < 0) {
                state.vx -= vn * nx;
                state.vz -= vn * nz;
              }
            }
          }
        }
      }
    }

    // Natural perimeter containment inside outer mountain valley
    const maxPlayableR = WORLD_RADIUS - 7;
    const distFromOrigin = Math.hypot(nextX, nextZ);
    if (distFromOrigin > maxPlayableR) {
      const inv = maxPlayableR / distFromOrigin;
      nextX *= inv;
      nextZ *= inv;
    }

    state.x = nextX;
    state.z = nextZ;

    // Vertical integration & floor snapping
    const wasGrounded = state.grounded;
    const floorY = getWalkableFloorHeight(state.x, state.z, state.y, decks);
    eventsOut.floorY = floorY;

    let nextY = state.y + state.vy * dt;

    if (nextY <= floorY) {
      if (!wasGrounded && state.vy < -2.2) {
        eventsOut.landed = true;
        eventsOut.landingImpactSpeed = Math.abs(state.vy);
        this.landTimer = 0.14;
      }
      nextY = floorY;
      state.vy = 0;
      state.grounded = true;
    } else if (wasGrounded && nextY - floorY <= 0.32 && state.vy <= 0.1) {
      // Smoothly hug downward slopes & bridge ramps without unintended micro-falls
      nextY = floorY;
      state.vy = 0;
      state.grounded = true;
    } else {
      state.grounded = false;
    }

    // Safety fallback if character ever drops below valid terrain bounds
    const rawGround = groundHeightAt(state.x, state.z);
    if (nextY < rawGround - 1.5) {
      nextY = rawGround;
      state.vy = 0;
      state.grounded = true;
    }

    state.y = nextY;
    state.speed = Math.hypot(state.vx, state.vz);

    if (this.landTimer > 0) {
      this.landTimer = Math.max(0, this.landTimer - dt);
    }

    // Derive locomotion state
    if (!state.grounded) {
      state.locomotion = state.vy > 0.6 ? 'jump' : 'fall';
    } else if (this.landTimer > 0 && state.speed < 1.8) {
      state.locomotion = 'land';
    } else if (state.speed > this.cfg.walkSpeed * 1.18) {
      state.locomotion = 'run';
    } else if (state.speed > 0.35) {
      state.locomotion = 'walk';
    } else {
      state.locomotion = 'idle';
    }

    return consumedJump;
  }
}
