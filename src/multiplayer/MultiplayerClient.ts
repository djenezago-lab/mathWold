import { Client, getStateCallbacks, type Room } from '@colyseus/sdk';
import type { MapSchema, Schema } from '@colyseus/schema';
import type {
  CharacterLocomotionState,
  MultiplayerConnectionStatus,
  MultiplayerSessionInfo,
  PlayerMovePayload,
  RemotePlayerSnapshot,
} from '../shared/types';

interface RemotePlayerSchemaLike extends Schema {
  sessionId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  locomotion: string;
  grounded: boolean;
  colorIndex: number;
}

interface MathWorldRoomStateLike extends Schema {
  players: MapSchema<RemotePlayerSchemaLike>;
}

export interface MultiplayerClientCallbacks {
  onSessionChange: (info: MultiplayerSessionInfo) => void;
  onRemoteJoin: (player: RemotePlayerSnapshot) => void;
  onRemoteUpdate: (player: RemotePlayerSnapshot) => void;
  onRemoteLeave: (sessionId: string) => void;
  onClearRemotes: () => void;
}

const VALID_LOCOMOTIONS = new Set<CharacterLocomotionState>([
  'idle',
  'walk',
  'run',
  'jump',
  'fall',
  'land',
]);

const SEND_INTERVAL_MS = 50; // 20 Hz outbound network cap
const IDLE_HEARTBEAT_MS = 500;
const MAX_PLAYERS_DEFAULT = 20;

function toLocomotion(value: string): CharacterLocomotionState {
  return VALID_LOCOMOTIONS.has(value as CharacterLocomotionState)
    ? (value as CharacterLocomotionState)
    : 'idle';
}

function resolveMultiplayerEndpoint(): string | null {
  const configured = import.meta.env.VITE_MULTIPLAYER_URL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    const trimmed = configured.trim().replace(/\/+$/, '');
    try {
      const parsed = new URL(trimmed);
      if (
        typeof window !== 'undefined' &&
        window.location.protocol === 'https:' &&
        (parsed.protocol === 'http:' || parsed.protocol === 'ws:')
      ) {
        const isLoopback =
          parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
        if (!isLoopback) {
          parsed.protocol = parsed.protocol === 'ws:' ? 'wss:' : 'https:';
        }
      }
      return parsed.toString().replace(/\/+$/, '');
    } catch {
      return null;
    }
  }

  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }

  return null;
}

function snapshotFromSchema(
  sessionId: string,
  player: RemotePlayerSchemaLike
): RemotePlayerSnapshot {
  return {
    sessionId,
    x: Number.isFinite(player.x) ? player.x : 0,
    y: Number.isFinite(player.y) ? player.y : 1.2,
    z: Number.isFinite(player.z) ? player.z : 2.5,
    yaw: Number.isFinite(player.yaw) ? player.yaw : Math.PI,
    vx: Number.isFinite(player.vx) ? player.vx : 0,
    vz: Number.isFinite(player.vz) ? player.vz : 0,
    locomotion: toLocomotion(player.locomotion),
    grounded: Boolean(player.grounded),
    colorIndex: Number.isFinite(player.colorIndex) ? player.colorIndex : 0,
  };
}

/**
 * Client multiplayer Colyseus isolato dal motore 3D locale.
 * Gestisce connessione alla stanza MathWorldRoom, invio a 20 Hz e riconnessione automatica.
 */
export class MultiplayerClient {
  private readonly callbacks: MultiplayerClientCallbacks;
  private client: Client | null = null;
  private room: Room<any, MathWorldRoomStateLike> | null = null;
  private status: MultiplayerConnectionStatus = 'disconnected';
  private errorMessage: string | null = null;

  private intentionalDisconnect = false;
  private connectInFlight = false;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private activeSessionIds = new Set<string>();

  private lastSentAt = 0;
  private lastSentPayload: PlayerMovePayload | null = null;

  constructor(callbacks: MultiplayerClientCallbacks) {
    this.callbacks = callbacks;
  }

  public async connect(): Promise<void> {
    if (this.connectInFlight || this.room) {
      return;
    }

    const endpoint = resolveMultiplayerEndpoint();
    if (!endpoint) {
      this.setStatus('error', 'Indirizzo server multiplayer non configurato.');
      return;
    }

    this.clearReconnectTimer();
    this.intentionalDisconnect = false;
    this.connectInFlight = true;
    this.setStatus('connecting', null);

    try {
      const client = new Client(endpoint);
      this.client = client;

      const room = await client.joinOrCreate<MathWorldRoomStateLike>('MathWorldRoom');
      if (this.intentionalDisconnect) {
        await room.leave(true);
        return;
      }

      this.room = room;
      this.reconnectAttempts = 0;
      this.activeSessionIds.clear();
      this.activeSessionIds.add(room.sessionId);
      this.lastSentPayload = null;
      this.lastSentAt = 0;

      this.bindRoomEvents(room);
      this.setStatus('connected', null);
    } catch (err) {
      this.room = null;
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Connessione al server multiplayer non riuscita.';

      if (!this.intentionalDisconnect) {
        this.scheduleReconnect(msg);
      } else {
        this.setStatus('disconnected', null);
      }
    } finally {
      this.connectInFlight = false;
    }
  }

  public async disconnect(): Promise<void> {
    this.intentionalDisconnect = true;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.lastSentPayload = null;

    const currentRoom = this.room;
    this.room = null;
    this.activeSessionIds.clear();
    this.callbacks.onClearRemotes();

    if (currentRoom) {
      try {
        await currentRoom.leave(true);
      } catch {
        // Ignora errori durante la chiusura intenzionale
      }
    }
    this.setStatus('disconnected', null);
  }

  public sendLocalMovement(payload: PlayerMovePayload): void {
    const room = this.room;
    if (!room || this.status !== 'connected') {
      return;
    }

    const now = performance.now();
    const prev = this.lastSentPayload;
    const stateTransition =
      !prev ||
      prev.locomotion !== payload.locomotion ||
      prev.grounded !== payload.grounded;

    const movedSignificantly =
      !prev ||
      Math.abs(prev.x - payload.x) > 0.008 ||
      Math.abs(prev.y - payload.y) > 0.008 ||
      Math.abs(prev.z - payload.z) > 0.008 ||
      Math.abs(prev.yaw - payload.yaw) > 0.015;

    const elapsed = now - this.lastSentAt;

    if (!stateTransition) {
      if (elapsed < SEND_INTERVAL_MS) return;
      if (!movedSignificantly && elapsed < IDLE_HEARTBEAT_MS) return;
    } else if (elapsed < 18) {
      return;
    }

    this.lastSentAt = now;
    this.lastSentPayload = {
      x: payload.x,
      y: payload.y,
      z: payload.z,
      yaw: payload.yaw,
      vx: payload.vx,
      vz: payload.vz,
      locomotion: payload.locomotion,
      grounded: payload.grounded,
    };

    try {
      room.send('player:move', this.lastSentPayload);
    } catch {
      // Gestito dagli eventi onLeave/onError della stanza
    }
  }

  private bindRoomEvents(room: Room<any, MathWorldRoomStateLike>): void {
    const $ = getStateCallbacks(room);

    $(room.state).players.onAdd((player, sessionId) => {
      this.activeSessionIds.add(sessionId);
      this.emitSessionInfo();

      if (sessionId !== room.sessionId) {
        this.callbacks.onRemoteJoin(snapshotFromSchema(sessionId, player));
        $(player).onChange(() => {
          if (this.room !== room) return;
          this.callbacks.onRemoteUpdate(snapshotFromSchema(sessionId, player));
        });
      }
    });

    $(room.state).players.onRemove((_player, sessionId) => {
      this.activeSessionIds.delete(sessionId);
      if (sessionId !== room.sessionId) {
        this.callbacks.onRemoteLeave(sessionId);
      }
      this.emitSessionInfo();
    });

    room.onError((code, message) => {
      if (this.room !== room) return;
      this.errorMessage = message ? `${message} (${code})` : `Errore stanza (${code})`;
      this.emitSessionInfo();
    });

    room.onLeave(() => {
      if (this.room !== room) return;
      this.room = null;
      this.activeSessionIds.clear();
      this.callbacks.onClearRemotes();

      if (!this.intentionalDisconnect) {
        this.scheduleReconnect('Connessione persa con il server.');
      } else {
        this.setStatus('disconnected', null);
      }
    });
  }

  private scheduleReconnect(reason: string): void {
    if (this.intentionalDisconnect) return;

    this.reconnectAttempts++;
    if (this.reconnectAttempts > 4) {
      this.setStatus('error', reason);
      return;
    }

    const delayMs = Math.min(6000, 1200 * Math.pow(1.6, this.reconnectAttempts - 1));
    this.setStatus('reconnecting', reason);

    this.clearReconnectTimer();
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delayMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private setStatus(status: MultiplayerConnectionStatus, errorMessage: string | null): void {
    this.status = status;
    this.errorMessage = errorMessage;
    this.emitSessionInfo();
  }

  private emitSessionInfo(): void {
    this.callbacks.onSessionChange({
      status: this.status,
      roomId: this.room?.roomId ?? null,
      sessionId: this.room?.sessionId ?? null,
      playerCount: this.status === 'connected' ? Math.max(1, this.activeSessionIds.size) : 0,
      maxPlayers: MAX_PLAYERS_DEFAULT,
      errorMessage: this.errorMessage,
    });
  }
}
