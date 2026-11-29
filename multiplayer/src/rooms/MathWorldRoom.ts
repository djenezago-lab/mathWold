import { CloseCode, Room, type Client } from 'colyseus';
import {
  MathWorldState,
  PlayerState,
  type MathWorldStateType,
} from '../schema/MathWorldState.js';
import {
  groundHeightAt,
  WORLD_BOUNDARY_RADIUS,
} from '../world/terrainMath.js';

export interface PlayerMoveInputPayload {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  locomotion: string;
  grounded: boolean;
}

/**
 * Predisposizione architetturale per la futura persistenza su Neon PostgreSQL (Fasi successive).
 * Nella Fase 3 non viene eseguita alcuna connessione o scrittura verso database.
 */
export interface WorldPersistenceHook {
  loadPlayerCheckpoint?: (sessionId: string) => Promise<{ x: number; y: number; z: number } | null>;
  savePlayerCheckpoint?: (sessionId: string, x: number, y: number, z: number) => Promise<void>;
}

interface SessionTracker {
  lastAcceptedAt: number;
  lastMovementAt: number;
  violationCount: number;
}

const VALID_LOCOMOTIONS = new Set(['idle', 'walk', 'run', 'jump', 'fall', 'land']);
const MIN_UPDATE_INTERVAL_MS = 22;
const MAX_SPEED_MPS = 10.5;
const LAG_DISTANCE_ALLOWANCE = 1.8;
const MAX_HEIGHT_ABOVE_TERRAIN = 24;
const PALETTE_COUNT = 8;

function normalizeAngle(rad: number): number {
  let a = ((rad + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class MathWorldRoom extends Room<{ state: MathWorldStateType }> {
  override maxClients = 20;
  override patchRate = 50; // 20 Hz state broadcast
  override maxMessagesPerSecond = 60;

  override state = new MathWorldState();

  private readonly trackers = new Map<string, SessionTracker>();
  private nextColorIndex = 0;
  private spawnCounter = 0;

  override onCreate(): void {
    this.setMetadata({
      world: 'Villaggio dei Numeri',
      maxPlayers: this.maxClients,
    });

    this.onMessage('player:move', (client: Client, payload: unknown) => {
      this.handlePlayerMove(client, payload);
    });
  }

  override onJoin(client: Client): void {
    const slot = this.spawnCounter++;
    const angle = (slot % 12) * ((Math.PI * 2) / 12);
    const ringRadius = slot === 0 ? 0 : 2.2;
    const spawnX = Math.cos(angle) * ringRadius;
    const spawnZ = 2.5 + Math.sin(angle) * ringRadius;
    const spawnY = groundHeightAt(spawnX, spawnZ);

    const player = new PlayerState({
      sessionId: client.sessionId,
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      yaw: Math.PI,
      vx: 0,
      vz: 0,
      locomotion: 'idle',
      grounded: true,
      colorIndex: this.nextColorIndex % PALETTE_COUNT,
    });
    this.nextColorIndex++;

    this.state.players.set(client.sessionId, player);

    const now = Date.now();
    this.trackers.set(client.sessionId, {
      lastAcceptedAt: now - MIN_UPDATE_INTERVAL_MS,
      lastMovementAt: now,
      violationCount: 0,
    });
  }

  override async onDrop(client: Client): Promise<void> {
    try {
      // Consente breve riconnessione (es. cambio rete o pausa Safari iOS)
      await this.allowReconnection(client, 8);
    } catch {
      // Timeout scaduto: onLeave gestirà la rimozione pulita
    }
  }

  override onReconnect(client: Client): void {
    const tracker = this.trackers.get(client.sessionId);
    if (tracker) {
      tracker.lastMovementAt = Date.now();
      tracker.lastAcceptedAt = Date.now() - MIN_UPDATE_INTERVAL_MS;
    }
  }

  override onLeave(client: Client, _code?: number): void {
    this.state.players.delete(client.sessionId);
    this.trackers.delete(client.sessionId);
  }

  override onDispose(): void {
    this.trackers.clear();
  }

  private handlePlayerMove(client: Client, raw: unknown): void {
    const player = this.state.players.get(client.sessionId);
    const tracker = this.trackers.get(client.sessionId);
    if (!player || !tracker) return;

    const now = Date.now();
    if (now - tracker.lastAcceptedAt < MIN_UPDATE_INTERVAL_MS) {
      // Rate limit: scarta aggiornamenti troppo ravvicinati senza disconnettere
      return;
    }

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      tracker.violationCount++;
      if (tracker.violationCount > 20) {
        client.leave(CloseCode.WITH_ERROR, 'Invalid movement payload');
      }
      return;
    }

    const data = raw as Record<string, unknown>;
    const x = data.x;
    const y = data.y;
    const z = data.z;
    const yaw = data.yaw;
    const vx = data.vx;
    const vz = data.vz;
    const locomotion = data.locomotion;
    const grounded = data.grounded;

    if (
      typeof x !== 'number' || !Number.isFinite(x) ||
      typeof y !== 'number' || !Number.isFinite(y) ||
      typeof z !== 'number' || !Number.isFinite(z) ||
      typeof yaw !== 'number' || !Number.isFinite(yaw) ||
      typeof vx !== 'number' || !Number.isFinite(vx) ||
      typeof vz !== 'number' || !Number.isFinite(vz) ||
      typeof grounded !== 'boolean' ||
      typeof locomotion !== 'string' ||
      !VALID_LOCOMOTIONS.has(locomotion)
    ) {
      tracker.violationCount++;
      if (tracker.violationCount > 20) {
        client.leave(CloseCode.WITH_ERROR, 'Malformed movement fields');
      }
      return;
    }

    // 1. Limite circolare del mondo di gioco
    let nextX = x;
    let nextZ = z;
    const radialDist = Math.hypot(nextX, nextZ);
    if (radialDist > WORLD_BOUNDARY_RADIUS) {
      const scale = WORLD_BOUNDARY_RADIUS / radialDist;
      nextX *= scale;
      nextZ *= scale;
    }

    // 2. Verifica plausibilità velocità / anti-teleport rispetto all'ultimo stato valido
    const dtSec = clamp((now - tracker.lastMovementAt) / 1000, 0.04, 1.0);
    const maxStep = MAX_SPEED_MPS * dtSec + LAG_DISTANCE_ALLOWANCE;
    const dx = nextX - player.x;
    const dz = nextZ - player.z;
    const stepDist = Math.hypot(dx, dz);

    if (stepDist > maxStep) {
      const clampScale = maxStep / stepDist;
      nextX = player.x + dx * clampScale;
      nextZ = player.z + dz * clampScale;
    }

    // 3. Verifica elevazione rispetto al terreno deterministico (+ altezza massima salto/ponte)
    const minGroundY = groundHeightAt(nextX, nextZ) - 0.35;
    const maxGroundY = minGroundY + MAX_HEIGHT_ABOVE_TERRAIN;
    const nextY = clamp(y, minGroundY, maxGroundY);

    // 4. Aggiorna stato autorevole nella stanza
    player.x = nextX;
    player.y = nextY;
    player.z = nextZ;
    player.yaw = normalizeAngle(yaw);
    player.vx = clamp(vx, -MAX_SPEED_MPS, MAX_SPEED_MPS);
    player.vz = clamp(vz, -MAX_SPEED_MPS, MAX_SPEED_MPS);
    player.locomotion = locomotion;
    player.grounded = grounded;

    tracker.lastAcceptedAt = now;
    tracker.lastMovementAt = now;
  }
}
