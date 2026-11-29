import type { Scene, ShadowGenerator } from '@babylonjs/core';
import type {
  CharacterSimulationState,
  RemotePlayerSnapshot,
  WalkableDeck,
} from '../../shared/types';
import { getWalkableFloorHeight } from '../world/worldColliders';
import {
  CharacterAnimationController,
  type AnimationEvents,
} from './CharacterAnimationController';
import {
  createProvisionalCharacter,
  type ProvisionalCharacterHandle,
} from './createProvisionalCharacter';

const SCHOLAR_PALETTES: Array<{ tunic: string; cloak: string }> = [
  { tunic: '#274c77', cloak: '#9b3b2e' },
  { tunic: '#2a5c4a', cloak: '#b57b2a' },
  { tunic: '#4a3a6b', cloak: '#8d3b5c' },
  { tunic: '#335c67', cloak: '#7a4b2a' },
  { tunic: '#3d5a45', cloak: '#6d3948' },
  { tunic: '#2e4756', cloak: '#a35b32' },
  { tunic: '#4b4453', cloak: '#2c6e63' },
  { tunic: '#24495e', cloak: '#8c4f2b' },
];

interface RemotePlayerEntity {
  sessionId: string;
  handle: ProvisionalCharacterHandle;
  animator: CharacterAnimationController;
  animEvents: AnimationEvents;
  current: CharacterSimulationState;
  target: RemotePlayerSnapshot;
  lastServerUpdateAt: number;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Gestisce i mesh 3D e l'interpolazione fluida dei giocatori remoti in Babylon.js.
 * Separato dalla logica del giocatore locale per mantenere netcode e fisica disaccoppiati.
 */
export class RemotePlayerManager {
  private readonly scene: Scene;
  private readonly shadowGenerator: ShadowGenerator | null;
  private readonly remotes = new Map<string, RemotePlayerEntity>();

  constructor(scene: Scene, shadowGenerator: ShadowGenerator | null) {
    this.scene = scene;
    this.shadowGenerator = shadowGenerator;
  }

  public addOrUpdatePlayer(snapshot: RemotePlayerSnapshot): void {
    const existing = this.remotes.get(snapshot.sessionId);
    const now = performance.now();

    if (existing) {
      const jumpDist = Math.hypot(
        snapshot.x - existing.current.x,
        snapshot.z - existing.current.z
      );

      // Teletrasporta direttamente solo se lo scarto iniziale è molto ampio (es. spawn / riconnessione)
      if (jumpDist > 12) {
        existing.current.x = snapshot.x;
        existing.current.y = snapshot.y;
        existing.current.z = snapshot.z;
        existing.current.yaw = snapshot.yaw;
      }

      if (snapshot.locomotion === 'land' && existing.target.locomotion !== 'land') {
        existing.animator.triggerLandSquash(4.5);
      }

      existing.target = snapshot;
      existing.lastServerUpdateAt = now;
      return;
    }

    const palette =
      SCHOLAR_PALETTES[Math.abs(snapshot.colorIndex) % SCHOLAR_PALETTES.length];
    const safePrefix = `remote_${snapshot.sessionId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

    const handle = createProvisionalCharacter(this.scene, this.shadowGenerator, {
      isRemote: true,
      idPrefix: safePrefix,
      tunicColorHex: palette.tunic,
      cloakColorHex: palette.cloak,
      initialPosition: {
        x: snapshot.x,
        y: snapshot.y,
        z: snapshot.z,
      },
    });
    handle.root.rotation.y = snapshot.yaw;

    const entity: RemotePlayerEntity = {
      sessionId: snapshot.sessionId,
      handle,
      animator: new CharacterAnimationController(),
      animEvents: { stepTriggered: false },
      current: {
        x: snapshot.x,
        y: snapshot.y,
        z: snapshot.z,
        vx: snapshot.vx,
        vy: 0,
        vz: snapshot.vz,
        yaw: snapshot.yaw,
        grounded: snapshot.grounded,
        locomotion: snapshot.locomotion,
        speed: Math.hypot(snapshot.vx, snapshot.vz),
        inWater: false,
      },
      target: snapshot,
      lastServerUpdateAt: now,
    };

    this.remotes.set(snapshot.sessionId, entity);
  }

  public removePlayer(sessionId: string): void {
    const entity = this.remotes.get(sessionId);
    if (!entity) return;
    entity.handle.dispose();
    this.remotes.delete(sessionId);
  }

  public clearAll(): void {
    for (const entity of this.remotes.values()) {
      entity.handle.dispose();
    }
    this.remotes.clear();
  }

  public update(dt: number, decks: WalkableDeck[]): void {
    if (this.remotes.size === 0) return;

    const now = performance.now();
    const posFactor = 1 - Math.exp(-13 * dt);
    const yawFactor = 1 - Math.exp(-15 * dt);

    for (const entity of this.remotes.values()) {
      const target = entity.target;
      // Piccolo anticipo basato sulla velocità (max 80ms) per compensare il tick a 20 Hz
      const ageSec = Math.min(0.08, Math.max(0, (now - entity.lastServerUpdateAt) * 0.001));
      const goalX = target.x + target.vx * ageSec;
      const goalZ = target.z + target.vz * ageSec;
      const goalY = target.y;

      entity.current.x += (goalX - entity.current.x) * posFactor;
      entity.current.y += (goalY - entity.current.y) * posFactor;
      entity.current.z += (goalZ - entity.current.z) * posFactor;

      const yawDelta = shortestAngleDiff(entity.current.yaw, target.yaw);
      entity.current.yaw += yawDelta * yawFactor;

      entity.current.vx = target.vx;
      entity.current.vz = target.vz;
      entity.current.speed = Math.hypot(target.vx, target.vz);
      entity.current.grounded = target.grounded;
      entity.current.locomotion = target.locomotion;

      entity.handle.root.position.set(
        entity.current.x,
        entity.current.y,
        entity.current.z
      );
      entity.handle.root.rotation.y = entity.current.yaw;

      const floorY = getWalkableFloorHeight(
        entity.current.x,
        entity.current.z,
        entity.current.y,
        decks
      );
      const heightAboveFloor = Math.max(0, entity.current.y - floorY);
      entity.handle.contactDisc.position.y = -heightAboveFloor + 0.025;
      const shadowScale = Math.max(0.45, 1 - heightAboveFloor * 0.22);
      entity.handle.contactDisc.scaling.set(shadowScale, shadowScale, 1);

      entity.animator.update(entity.handle, entity.current, dt, entity.animEvents);
    }
  }
}
