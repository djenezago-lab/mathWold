import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from '../components/GameHud';
import { MobileJoystick } from '../components/MobileJoystick';
import { PauseSettingsModal } from '../components/PauseSettingsModal';
import { TitleOverlay } from '../components/TitleOverlay';
import { AmbientAudioController } from '../game/audio/ambientAudio';
import { GameEngineManager } from '../game/GameEngineManager';
import { MultiplayerClient } from '../multiplayer/MultiplayerClient';
import type {
  CameraPreset,
  EngineTelemetry,
  GamePhaseState,
  GraphicsQualityPreset,
  MultiplayerSessionInfo,
  TimeOfDayPreset,
  TouchControlsMode,
} from '../shared/types';

const INITIAL_TELEMETRY: EngineTelemetry = {
  fps: 60,
  drawCalls: 0,
  activeMeshes: 0,
  gpuRenderer: 'WebGL2',
  isSoftwareGl: false,
  resolvedQuality: 'high',
  contextLost: false,
  locomotion: 'idle',
  playerPos: { x: 0, y: 1.2, z: 2.5 },
};

const INITIAL_MULTIPLAYER: MultiplayerSessionInfo = {
  status: 'disconnected',
  roomId: null,
  sessionId: null,
  playerCount: 0,
  maxPlayers: 20,
  errorMessage: null,
};

function detectTouchCapable(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0
  );
}

export function WorldPage() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngineManager | null>(null);
  const audioRef = useRef<AmbientAudioController | null>(null);
  const multiplayerRef = useRef<MultiplayerClient | null>(null);
  const interactTimerRef = useRef<number | null>(null);

  const [gameState, setGameState] = useState<GamePhaseState>('title');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('third-person');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDayPreset>('golden');
  const [graphicsPreset, setGraphicsPreset] = useState<GraphicsQualityPreset>('auto');
  const [touchMode, setTouchMode] = useState<TouchControlsMode>('auto');
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(detectTouchCapable);
  const [isMuted, setIsMuted] = useState(true);
  const [telemetry, setTelemetry] = useState<EngineTelemetry>(INITIAL_TELEMETRY);
  const [multiplayer, setMultiplayer] = useState<MultiplayerSessionInfo>(INITIAL_MULTIPLAYER);
  const [contextLost, setContextLost] = useState(false);
  const [interactNotice, setInteractNotice] = useState<string | null>(null);

  const showInteractPrompt = useCallback(() => {
    setInteractNotice('Interazione pronta: NPC e oggetti interattivi arriveranno nella Fase 5.');
    if (interactTimerRef.current !== null) {
      window.clearTimeout(interactTimerRef.current);
    }
    interactTimerRef.current = window.setTimeout(() => {
      setInteractNotice(null);
    }, 2400);
  }, []);

  useEffect(() => {
    const updateTouchCheck = () => setIsTouchDevice(detectTouchCapable());
    window.addEventListener('resize', updateTouchCheck);
    return () => window.removeEventListener('resize', updateTouchCheck);
  }, []);

  // Initialize Babylon.js scene once in an isolated canvas ref
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const audio = new AmbientAudioController();
    audioRef.current = audio;

    const mp = new MultiplayerClient({
      onSessionChange: (info) => setMultiplayer(info),
      onRemoteJoin: (snapshot) => engineRef.current?.upsertRemotePlayer(snapshot),
      onRemoteUpdate: (snapshot) => engineRef.current?.upsertRemotePlayer(snapshot),
      onRemoteLeave: (sessionId) => engineRef.current?.removeRemotePlayer(sessionId),
      onClearRemotes: () => engineRef.current?.clearRemotePlayers(),
    });
    multiplayerRef.current = mp;

    const manager = new GameEngineManager(canvas, 'auto', 'golden', {
      onTelemetry: (next) => setTelemetry(next),
      onContextLostChange: (lost) => setContextLost(lost),
      onJump: () => audio.playJump(),
      onLand: (impact) => audio.playLand(impact),
      onFootstep: (running) => audio.playFootstep(running),
      onInteractPrompt: showInteractPrompt,
      onLocalMovementSample: (payload) => mp.sendLocalMovement(payload),
    });
    engineRef.current = manager;

    return () => {
      if (interactTimerRef.current !== null) {
        window.clearTimeout(interactTimerRef.current);
      }
      void mp.disconnect();
      multiplayerRef.current = null;
      manager.dispose();
      engineRef.current = null;
      audio.dispose();
      audioRef.current = null;
    };
  }, [showInteractPrompt]);

  // Sync paused state with engine input manager
  useEffect(() => {
    engineRef.current?.setPaused(gameState === 'paused');
  }, [gameState]);

  const handleEnterWorld = useCallback(() => {
    setGameState('playing');
    setCameraPreset('third-person');
    engineRef.current?.setTitleMode(false);
    void audioRef.current?.playEnterWorldChime();
    void multiplayerRef.current?.connect();
  }, []);

  const handleReturnToTitle = useCallback(() => {
    setGameState('title');
    engineRef.current?.setTitleMode(true);
    audioRef.current?.playUiClick();
    void multiplayerRef.current?.disconnect();
  }, []);

  const handleReconnectMultiplayer = useCallback(() => {
    audioRef.current?.playUiClick();
    void multiplayerRef.current?.connect();
  }, []);

  // Keyboard shortcuts: Enter/Space on Title Screen, Esc to toggle Pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (gameState === 'title' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        handleEnterWorld();
      } else if (e.key === 'Escape') {
        if (gameState === 'playing') {
          setGameState('paused');
        } else if (gameState === 'paused') {
          setGameState('playing');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState, handleEnterWorld]);

  const handleSelectCamera = (preset: CameraPreset) => {
    setCameraPreset(preset);
    engineRef.current?.setCameraPreset(preset);
    audioRef.current?.playUiClick();
  };

  const handleSelectTime = (preset: TimeOfDayPreset) => {
    setTimeOfDay(preset);
    engineRef.current?.setTimeOfDay(preset);
    audioRef.current?.playUiClick();
  };

  const handleSelectGraphics = (preset: GraphicsQualityPreset) => {
    setGraphicsPreset(preset);
    engineRef.current?.setGraphicsQuality(preset);
    audioRef.current?.playUiClick();
  };

  const handleToggleMute = async () => {
    if (!audioRef.current) return;
    const nextMuted = await audioRef.current.setMuted(!isMuted);
    setIsMuted(nextMuted);
  };

  const showTouchControls =
    gameState === 'playing' &&
    (touchMode === 'on' || (touchMode === 'auto' && isTouchDevice));

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0d1117] select-none">
      {/* Isolated WebGL canvas: React HUD updates never tear down or recreate the 3D scene */}
      <canvas
        ref={canvasRef}
        className="block w-full h-full outline-none touch-none"
        aria-label="Mondo 3D di MathWorld"
      />

      {contextLost && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0d1117]/95 p-6 text-center">
          <div className="max-w-sm border border-white/15 rounded-xl p-6 bg-[#141a24]">
            <h2 className="font-display text-lg font-bold text-amber-300 mb-2">
              Contesto grafico sospeso
            </h2>
            <p className="text-sm text-slate-300">
              Il dispositivo sta ripristinando la memoria WebGL. Attendi un istante o ricarica la pagina se il problema persiste.
            </p>
          </div>
        </div>
      )}

      {gameState === 'title' && <TitleOverlay onStart={handleEnterWorld} />}

      {gameState !== 'title' && (
        <GameHud
          cameraPreset={cameraPreset}
          timeOfDay={timeOfDay}
          graphicsPreset={graphicsPreset}
          isMuted={isMuted}
          telemetry={telemetry}
          multiplayer={multiplayer}
          interactNotice={interactNotice}
          onSelectCamera={handleSelectCamera}
          onSelectTimeOfDay={handleSelectTime}
          onSelectGraphics={handleSelectGraphics}
          onToggleMute={handleToggleMute}
          onReconnectMultiplayer={handleReconnectMultiplayer}
          onOpenPause={() => setGameState('paused')}
        />
      )}

      {showTouchControls && (
        <MobileJoystick
          onMoveAxes={(x, y) => engineRef.current?.setTouchAxes(x, y)}
          onSprintChange={(active) => engineRef.current?.setTouchSprint(active)}
          onJump={() => engineRef.current?.triggerTouchJump()}
          onInteract={() => engineRef.current?.triggerTouchInteract()}
        />
      )}

      {gameState === 'paused' && (
        <PauseSettingsModal
          telemetry={telemetry}
          multiplayer={multiplayer}
          touchMode={touchMode}
          onSelectTouchMode={setTouchMode}
          onReconnectMultiplayer={handleReconnectMultiplayer}
          onResume={() => setGameState('playing')}
          onReturnToTitle={handleReturnToTitle}
        />
      )}
    </main>
  );
}
