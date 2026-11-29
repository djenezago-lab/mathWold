import {
  ArcRotateCamera,
  Engine,
  Scene,
  Vector3,
} from '@babylonjs/core';
import {
  detectGpuProfile,
  resolveGraphicsSettings,
  type GpuDetectionResult,
} from '../configuration/graphicsConfig';
import type {
  CameraPreset,
  EngineTelemetry,
  GraphicsQualityPreset,
  MovementInputState,
  PlayerMovePayload,
  RemotePlayerSnapshot,
  TimeOfDayPreset,
} from '../shared/types';
import { CharacterController } from './characters/CharacterController';
import {
  createProvisionalCharacter,
  type ProvisionalCharacterHandle,
} from './characters/createProvisionalCharacter';
import { RemotePlayerManager } from './characters/RemotePlayerManager';
import { InputManager } from './input/InputManager';
import {
  createWorldScene,
  type WorldEnvironmentHandle,
} from './world/createWorldScene';
import { groundHeightAt } from './world/terrainMath';
import { getWalkableFloorHeight, isPointInsideCollider } from './world/worldColliders';

export interface EngineCallbacks {
  onTelemetry: (telemetry: EngineTelemetry) => void;
  onContextLostChange: (lost: boolean) => void;
  onJump?: () => void;
  onLand?: (impactSpeed: number) => void;
  onFootstep?: (isRunning: boolean) => void;
  onInteractPrompt?: () => void;
  onLocalMovementSample?: (payload: PlayerMovePayload) => void;
}

export class GameEngineManager {
  private canvas: HTMLCanvasElement;
  private engine: Engine;
  private scene: Scene;
  private camera: ArcRotateCamera;
  private world: WorldEnvironmentHandle;
  private characterHandle: ProvisionalCharacterHandle;
  private characterController: CharacterController;
  private remotePlayerManager: RemotePlayerManager;
  private inputManager: InputManager;

  private gpuProfile: GpuDetectionResult;
  private qualityPreset: GraphicsQualityPreset;
  private isTitleMode = true;
  private isPaused = false;

  private desiredRadius = 14.5;
  private targetAlpha = -Math.PI * 0.5;
  private targetBeta = 1.24;
  private targetRadius = 6.0;
  private cameraTransitionActive = false;

  // Pre-allocated scratch buffers to avoid GC in the 60fps loop
  private readonly inputScratch: MovementInputState = {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    jumpPressed: false,
    interactPressed: false,
  };
  private readonly moveSampleScratch: PlayerMovePayload = {
    x: 0,
    y: 1.2,
    z: 2.5,
    yaw: Math.PI,
    vx: 0,
    vz: 0,
    locomotion: 'idle',
    grounded: true,
  };
  private readonly desiredTargetScratch = new Vector3();
  private readonly smoothedTargetScratch = new Vector3();

  private elapsed = 0;
  private lastTelemetryAt = 0;
  private contextLost = false;
  private callbacks: EngineCallbacks;
  private resizeObserver: ResizeObserver;

  constructor(
    canvas: HTMLCanvasElement,
    initialQuality: GraphicsQualityPreset,
    initialTime: TimeOfDayPreset,
    callbacks: EngineCallbacks
  ) {
    this.canvas = canvas;
    this.qualityPreset = initialQuality;
    this.callbacks = callbacks;

    this.gpuProfile = detectGpuProfile();
    const settings = resolveGraphicsSettings(initialQuality, this.gpuProfile);

    this.engine = new Engine(canvas, settings.antialias, {
      preserveDrawingBuffer: false,
      stencil: true,
      powerPreference: 'high-performance',
      adaptToDeviceRatio: true,
    });
    this.engine.setHardwareScalingLevel(settings.hardwareScaling);

    this.scene = new Scene(this.engine);

    // Third-person ArcRotateCamera (mouse drag/wheel & smartphone touch drag/pinch)
    this.camera = new ArcRotateCamera(
      'third_person_camera',
      -Math.PI * 0.5,
      1.22,
      14.5,
      new Vector3(0, 2.6, 2.5),
      this.scene
    );
    this.camera.attachControl(canvas, true);
    this.camera.lowerRadiusLimit = 2.6;
    this.camera.upperRadiusLimit = 36;
    this.camera.lowerBetaLimit = 0.28;
    this.camera.upperBetaLimit = Math.PI * 0.485;
    this.camera.inertia = 0.78;
    this.camera.wheelPrecision = 24;
    this.camera.pinchPrecision = 36;
    this.camera.panningSensibility = 0;

    this.world = createWorldScene(this.scene, settings, initialTime);
    this.characterHandle = createProvisionalCharacter(this.scene, this.world.shadowGenerator);
    this.remotePlayerManager = new RemotePlayerManager(this.scene, this.world.shadowGenerator);

    this.inputManager = new InputManager();
    this.inputManager.setEnabled(false); // Disabled while on Title Screen

    this.characterController = new CharacterController(this.characterHandle, {
      onJump: () => this.callbacks.onJump?.(),
      onLand: (impact) => this.callbacks.onLand?.(impact),
      onFootstep: (running) => this.callbacks.onFootstep?.(running),
    });

    const charPos = this.characterHandle.root.position;
    this.smoothedTargetScratch.set(charPos.x, charPos.y + 1.32, charPos.z);
    this.camera.setTarget(this.smoothedTargetScratch.clone());

    this.canvas.addEventListener('pointerdown', this.handleUserCameraInteract);
    this.canvas.addEventListener('wheel', this.handleUserCameraZoom, { passive: true });
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.resizeObserver = new ResizeObserver(() => {
      this.engine.resize();
    });
    this.resizeObserver.observe(canvas);

    this.startLoop();
  }

  private handleUserCameraInteract = () => {
    this.cameraTransitionActive = false;
  };

  private handleUserCameraZoom = () => {
    this.cameraTransitionActive = false;
    this.desiredRadius = this.camera.radius;
  };

  private handleContextLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
    this.callbacks.onContextLostChange(true);
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    this.callbacks.onContextLostChange(false);
  };

  private startLoop(): void {
    this.engine.runRenderLoop(() => {
      if (this.contextLost) return;

      const rawDt = this.engine.getDeltaTime() * 0.001;
      const dt = Math.min(rawDt, 0.05);
      this.elapsed += dt;

      this.world.update(this.elapsed);

      if (this.isTitleMode || this.isPaused) {
        this.characterController.updateIdleOnly(dt);
        if (this.isTitleMode) {
          this.camera.alpha += dt * 0.14;
        }
      } else {
        // 1. Read player input snapshot (keyboard + mobile virtual joystick)
        this.inputManager.stepTimers(dt);
        this.inputManager.readInput(this.inputScratch);

        if (this.inputScratch.interactPressed) {
          this.callbacks.onInteractPrompt?.();
        }

        // 2. Compute horizontal camera forward vector (no heap allocations)
        const camPos = this.camera.position;
        const camTarget = this.camera.target;
        let fx = camTarget.x - camPos.x;
        let fz = camTarget.z - camPos.z;
        const fLen = Math.hypot(fx, fz);
        if (fLen > 1e-4) {
          fx /= fLen;
          fz /= fLen;
        } else {
          fx = 0;
          fz = -1;
        }

        // 3. Step local character physics & animation
        const consumedJump = this.characterController.update(
          this.inputScratch,
          fx,
          fz,
          dt,
          this.world.colliders,
          this.world.walkableDecks
        );
        if (consumedJump) {
          this.inputManager.consumeJumpBuffer();
        }
      }

      // 4. Interpolate remote multiplayer players smoothly every frame
      this.remotePlayerManager.update(dt, this.world.walkableDecks);

      // 5. Third-person camera follow + preset glide + terrain/building collision prevention
      const charState = this.characterController.getState();
      if (!this.isTitleMode && this.callbacks.onLocalMovementSample) {
        this.moveSampleScratch.x = charState.x;
        this.moveSampleScratch.y = charState.y;
        this.moveSampleScratch.z = charState.z;
        this.moveSampleScratch.yaw = charState.yaw;
        this.moveSampleScratch.vx = charState.vx;
        this.moveSampleScratch.vz = charState.vz;
        this.moveSampleScratch.locomotion = charState.locomotion;
        this.moveSampleScratch.grounded = charState.grounded;
        this.callbacks.onLocalMovementSample(this.moveSampleScratch);
      }

      this.desiredTargetScratch.set(charState.x, charState.y + 1.32, charState.z);

      if (this.cameraTransitionActive) {
        const factor = 1 - Math.exp(-7 * dt);
        let dAlpha = ((this.targetAlpha - this.camera.alpha + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (dAlpha < -Math.PI) dAlpha += Math.PI * 2;
        this.camera.alpha += dAlpha * factor;
        this.camera.beta += (this.targetBeta - this.camera.beta) * factor;
        this.desiredRadius += (this.targetRadius - this.desiredRadius) * factor;
        this.camera.radius = this.desiredRadius;

        if (
          Math.abs(this.targetRadius - this.camera.radius) < 0.05 &&
          Math.abs(this.targetBeta - this.camera.beta) < 0.015 &&
          Math.abs(dAlpha) < 0.02
        ) {
          this.cameraTransitionActive = false;
        }
      } else if (!this.isTitleMode && Math.abs(this.camera.inertialRadiusOffset) > 0.0005) {
        // Sync desiredRadius when user pinches on mobile or zooms with wheel
        this.desiredRadius = this.camera.radius;
      }

      const targetFollowFactor = 1 - Math.exp(-15 * dt);
      Vector3.LerpToRef(
        this.smoothedTargetScratch,
        this.desiredTargetScratch,
        targetFollowFactor,
        this.smoothedTargetScratch
      );
      this.camera.setTarget(this.smoothedTargetScratch);

      if (!this.isTitleMode) {
        this.enforceCameraCollisions(dt);
      } else {
        const camPos = this.camera.position;
        const minCamY = groundHeightAt(camPos.x, camPos.z) + 0.65;
        if (camPos.y < minCamY) {
          this.camera.beta = Math.max(0.28, this.camera.beta - dt * 1.4);
        }
      }

      this.scene.render();

      const now = performance.now();
      if (now - this.lastTelemetryAt > 350) {
        this.lastTelemetryAt = now;
        const settings = resolveGraphicsSettings(this.qualityPreset, this.gpuProfile);
        this.callbacks.onTelemetry({
          fps: Math.round(this.engine.getFps()),
          drawCalls: this.scene.getActiveIndices() > 0 ? this.scene.getActiveMeshes().length : 0,
          activeMeshes: this.scene.getActiveMeshes().length,
          gpuRenderer: this.gpuProfile.gpuRenderer,
          isSoftwareGl: this.gpuProfile.isSoftwareGl,
          resolvedQuality: settings.resolved,
          contextLost: this.contextLost,
          locomotion: charState.locomotion,
          playerPos: {
            x: Math.round(charState.x * 10) / 10,
            y: Math.round(charState.y * 10) / 10,
            z: Math.round(charState.z * 10) / 10,
          },
        });
      }
    });
  }

  /**
   * Prevents the third-person camera from clipping underground or inside buildings
   * by sampling the camera ray and smoothly tightening radius/elevation when blocked.
   */
  private enforceCameraCollisions(dt: number): void {
    const t = this.smoothedTargetScratch;
    const camPos = this.camera.position;

    // 1. Terrain & walkable surface height clamp
    const surfaceUnderCam = getWalkableFloorHeight(
      camPos.x,
      camPos.z,
      camPos.y,
      this.world.walkableDecks
    );
    const minCamY = surfaceUnderCam + 0.55;
    if (camPos.y < minCamY) {
      this.camera.beta = Math.max(0.28, this.camera.beta - dt * 2.4);
    }

    // 2. Building/collider occlusion check along ray from target -> desired camera position
    const dx = camPos.x - t.x;
    const dy = camPos.y - t.y;
    const dz = camPos.z - t.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.5) return;

    const invDist = 1 / dist;
    const dirX = dx * invDist;
    const dirY = dy * invDist;
    const dirZ = dz * invDist;

    const checkDist = Math.max(dist, this.desiredRadius);
    const samples = 7;
    let obstructedRadius: number | null = null;

    for (let s = 1; s <= samples; s++) {
      const sampleDist = (checkDist * s) / samples;
      const sx = t.x + dirX * sampleDist;
      const sy = t.y + dirY * sampleDist;
      const sz = t.z + dirZ * sampleDist;

      if (isPointInsideCollider(sx, sy, sz, 0.35, this.world.colliders)) {
        obstructedRadius = Math.max(2.3, (checkDist * Math.max(0.35, s - 1)) / samples);
        break;
      }
    }

    if (obstructedRadius !== null) {
      if (this.camera.radius > obstructedRadius) {
        this.camera.radius += (obstructedRadius - this.camera.radius) * Math.min(1, dt * 14);
      }
    } else if (!this.cameraTransitionActive && Math.abs(this.camera.inertialRadiusOffset) <= 0.0005) {
      // Smoothly restore user's desired camera distance once clear of buildings
      this.camera.radius += (this.desiredRadius - this.camera.radius) * Math.min(1, dt * 5.5);
    }
  }

  // Mobile Touch Control bridges
  public setTouchAxes(x: number, y: number): void {
    this.inputManager.setTouchAxes(x, y);
  }

  public setTouchSprint(active: boolean): void {
    this.inputManager.setTouchSprint(active);
  }

  public triggerTouchJump(): void {
    this.inputManager.triggerTouchJump();
  }

  public triggerTouchInteract(): void {
    this.inputManager.triggerTouchInteract();
  }

  public setPaused(paused: boolean): void {
    this.isPaused = paused;
    this.inputManager.setEnabled(!paused && !this.isTitleMode);
  }

  public setTitleMode(titleMode: boolean): void {
    this.isTitleMode = titleMode;
    this.inputManager.setEnabled(!titleMode && !this.isPaused);

    if (!titleMode) {
      this.setCameraPreset('third-person');
    } else {
      const p = this.characterController.getState();
      this.targetAlpha = p.yaw - Math.PI * 0.5;
      this.targetBeta = 1.18;
      this.targetRadius = 14.5;
      this.cameraTransitionActive = true;
    }
  }

  public setCameraPreset(preset: CameraPreset): void {
    const p = this.characterController.getState();
    const behindAlpha = -p.yaw - Math.PI * 0.5;

    if (preset === 'third-person') {
      this.targetAlpha = behindAlpha;
      this.targetBeta = 1.24;
      this.targetRadius = 6.0;
    } else if (preset === 'overview') {
      this.targetAlpha = -Math.PI * 0.35;
      this.targetBeta = 0.86;
      this.targetRadius = 24;
    } else {
      this.targetAlpha = behindAlpha + 0.4;
      this.targetBeta = 1.35;
      this.targetRadius = 2.9;
    }
    this.cameraTransitionActive = true;
  }

  public setTimeOfDay(preset: TimeOfDayPreset): void {
    this.world.applyTimeOfDay(preset);
    const lanternMap: Record<TimeOfDayPreset, number> = {
      dawn: 0.95,
      noon: 0.35,
      golden: 1.05,
      dusk: 2.1,
    };
    this.characterHandle.setLanternIntensity(lanternMap[preset]);
  }

  public setGraphicsQuality(preset: GraphicsQualityPreset): void {
    this.qualityPreset = preset;
    const settings = resolveGraphicsSettings(preset, this.gpuProfile);
    this.engine.setHardwareScalingLevel(settings.hardwareScaling);
    if (this.world.shadowGenerator) {
      const shadowMap = this.world.shadowGenerator.getShadowMap();
      if (shadowMap) {
        shadowMap.renderList = settings.shadowsEnabled ? shadowMap.renderList : [];
      }
    }
    this.world.sunLight.shadowEnabled = settings.shadowsEnabled;
  }

  public upsertRemotePlayer(snapshot: RemotePlayerSnapshot): void {
    this.remotePlayerManager.addOrUpdatePlayer(snapshot);
  }

  public removeRemotePlayer(sessionId: string): void {
    this.remotePlayerManager.removePlayer(sessionId);
  }

  public clearRemotePlayers(): void {
    this.remotePlayerManager.clearAll();
  }

  public dispose(): void {
    this.remotePlayerManager.clearAll();
    this.inputManager.dispose();
    this.canvas.removeEventListener('pointerdown', this.handleUserCameraInteract);
    this.canvas.removeEventListener('wheel', this.handleUserCameraZoom);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.resizeObserver.disconnect();
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}
