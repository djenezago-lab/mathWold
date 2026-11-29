export type GraphicsQualityPreset = 'auto' | 'high' | 'medium' | 'low';
export type ResolvedGraphicsQuality = 'high' | 'medium' | 'low';

export type TimeOfDayPreset = 'dawn' | 'noon' | 'golden' | 'dusk';

export type CameraPreset = 'third-person' | 'overview' | 'hero-closeup';

export type GamePhaseState = 'title' | 'playing' | 'paused';

export type TouchControlsMode = 'auto' | 'on' | 'off';

export type CharacterLocomotionState = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'land';

export interface MovementInputState {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  jumpPressed: boolean;
  interactPressed: boolean;
}

export interface CharacterSimulationState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  grounded: boolean;
  locomotion: CharacterLocomotionState;
  speed: number;
  inWater: boolean;
}

export interface CylinderCollider {
  kind: 'cylinder';
  id: string;
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
}

export interface BoxCollider {
  kind: 'box';
  id: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  cosYaw: number;
  sinYaw: number;
  minY: number;
  maxY: number;
}

export type WorldCollider = CylinderCollider | BoxCollider;

export interface WalkableDeck {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
  rampZ?: number;
}

export interface GraphicsSettings {
  preset: GraphicsQualityPreset;
  resolved: ResolvedGraphicsQuality;
  hardwareScaling: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  antialias: boolean;
  terrainSubdivisions: number;
  treeCount: number;
  rockCount: number;
  isSoftwareGl: boolean;
  isMobileDevice: boolean;
}

export interface EngineTelemetry {
  fps: number;
  drawCalls: number;
  activeMeshes: number;
  gpuRenderer: string;
  isSoftwareGl: boolean;
  resolvedQuality: ResolvedGraphicsQuality;
  contextLost: boolean;
  locomotion: CharacterLocomotionState;
  playerPos: { x: number; y: number; z: number };
}

export type MultiplayerConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface PlayerMovePayload {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  locomotion: CharacterLocomotionState;
  grounded: boolean;
}

export interface RemotePlayerSnapshot {
  sessionId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  locomotion: CharacterLocomotionState;
  grounded: boolean;
  colorIndex: number;
}

export interface MultiplayerSessionInfo {
  status: MultiplayerConnectionStatus;
  roomId: string | null;
  sessionId: string | null;
  playerCount: number;
  maxPlayers: number;
  errorMessage: string | null;
}

