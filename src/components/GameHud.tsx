import {
  Camera,
  ChevronDown,
  ChevronUp,
  Pause,
  SlidersHorizontal,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useState } from 'react';
import type {
  CameraPreset,
  CharacterLocomotionState,
  EngineTelemetry,
  GraphicsQualityPreset,
  MultiplayerSessionInfo,
  TimeOfDayPreset,
} from '../shared/types';

interface GameHudProps {
  cameraPreset: CameraPreset;
  timeOfDay: TimeOfDayPreset;
  graphicsPreset: GraphicsQualityPreset;
  isMuted: boolean;
  telemetry: EngineTelemetry;
  multiplayer: MultiplayerSessionInfo;
  interactNotice: string | null;
  onSelectCamera: (preset: CameraPreset) => void;
  onSelectTimeOfDay: (preset: TimeOfDayPreset) => void;
  onSelectGraphics: (preset: GraphicsQualityPreset) => void;
  onToggleMute: () => void;
  onReconnectMultiplayer: () => void;
  onOpenPause: () => void;
}

const CAMERA_OPTIONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'third-person', label: 'Terza Persona' },
  { id: 'overview', label: 'Panoramica' },
  { id: 'hero-closeup', label: 'Dettaglio' },
];

const TIME_OPTIONS: Array<{ id: TimeOfDayPreset; label: string }> = [
  { id: 'dawn', label: 'Alba' },
  { id: 'noon', label: 'Giorno' },
  { id: 'golden', label: 'Tramonto' },
  { id: 'dusk', label: 'Sera' },
];

const QUALITY_OPTIONS: Array<{ id: GraphicsQualityPreset; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'high', label: 'Alta' },
  { id: 'medium', label: 'Media' },
  { id: 'low', label: 'Bassa' },
];

const LOCOMOTION_LABELS: Record<CharacterLocomotionState, string> = {
  idle: 'Fermo',
  walk: 'Cammina',
  run: 'Corsa',
  jump: 'Salto',
  fall: 'Caduta',
  land: 'Atterraggio',
};

export function GameHud({
  cameraPreset,
  timeOfDay,
  graphicsPreset,
  isMuted,
  telemetry,
  multiplayer,
  interactNotice,
  onSelectCamera,
  onSelectTimeOfDay,
  onSelectGraphics,
  onToggleMute,
  onReconnectMultiplayer,
  onOpenPause,
}: GameHudProps) {
  const [dockOpen, setDockOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  const mpStatusText =
    multiplayer.status === 'connected'
      ? `Online · ${multiplayer.playerCount}/${multiplayer.maxPlayers} giocatori`
      : multiplayer.status === 'connecting'
        ? 'Connessione stanza...'
        : multiplayer.status === 'reconnecting'
          ? 'Riconnessione...'
          : 'Offline';

  return (
    <div className="absolute inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
      {/* Top Perimeter Row */}
      <div className="flex items-start justify-between gap-4">
        <div className="bg-[#0e131b]/82 border border-white/12 rounded-lg px-3.5 py-2 pointer-events-auto">
          <div className="font-display text-sm sm:text-base font-semibold text-[#f6efe2] leading-tight">
            Villaggio dei Numeri
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300 font-mono-tabular mt-0.5">
            <span>{telemetry.fps} FPS</span>
            <span aria-hidden="true">·</span>
            <span>{LOCOMOTION_LABELS[telemetry.locomotion]}</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">
              {telemetry.playerPos.x.toFixed(1)}, {telemetry.playerPos.z.toFixed(1)}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono-tabular mt-1">
            <span
              className={
                multiplayer.status === 'connected'
                  ? 'text-emerald-300'
                  : multiplayer.status === 'error'
                    ? 'text-rose-300'
                    : 'text-amber-300'
              }
            >
              {mpStatusText}
            </span>
            {(multiplayer.status === 'error' || multiplayer.status === 'disconnected') && (
              <button
                type="button"
                onClick={onReconnectMultiplayer}
                className="text-amber-200 underline hover:text-amber-100 cursor-pointer"
              >
                Riconnetti
              </button>
            )}
          </div>
        </div>

        {/* Top-right functional triggers (>= 44px touch targets) */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Attiva audio ambientale' : 'Disattiva audio ambientale'}
            className="min-w-[44px] min-h-[44px] px-3 rounded-lg bg-[#0e131b]/85 hover:bg-[#192230] border border-white/15 text-slate-100 flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-slate-300" /> : <Volume2 className="w-4 h-4 text-amber-300" />}
            <span className="hidden md:inline">{isMuted ? 'Audio Off' : 'Audio On'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenPause}
            aria-label="Apri menu"
            className="min-w-[44px] min-h-[44px] px-3.5 rounded-lg bg-[#0e131b]/85 hover:bg-[#192230] border border-white/15 text-slate-100 flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Pause className="w-4 h-4" />
            <span className="hidden sm:inline">Menu</span>
          </button>
        </div>
      </div>

      {/* Transient interaction prompt notice (prepared for Phase 5 NPCs/objects) */}
      {interactNotice && (
        <div className="self-center bg-[#0e131b]/90 border border-amber-300/30 rounded-lg px-4 py-2 text-xs text-amber-100 shadow-lg">
          {interactNotice}
        </div>
      )}

      {/* Bottom Collapsible Control Dock (leaves center >= 85% clear) */}
      <div className="flex flex-col items-center gap-1.5">
        <button
          type="button"
          onClick={() => setDockOpen((prev) => !prev)}
          className="pointer-events-auto min-h-[34px] px-3 py-1 rounded-md bg-[#0e131b]/85 hover:bg-[#18212f] border border-white/15 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          <span>{dockOpen ? 'Nascondi controlli' : 'Controlli scena'}</span>
        </button>

        {dockOpen && (
          <div className="pointer-events-auto w-full max-w-[920px] bg-[#0e131b]/90 border border-white/15 rounded-xl p-2.5 sm:p-3 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Camera presets */}
              <div className="flex items-center gap-1.5">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 mr-1 whitespace-nowrap">
                  <Camera className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Camera</span>
                </span>
                <div className="flex items-center gap-1 bg-black/35 p-1 rounded-lg">
                  {CAMERA_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSelectCamera(opt.id)}
                      className={`min-h-[36px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        cameraPreset === opt.id
                          ? 'bg-amber-500 text-[#11161f]'
                          : 'text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Time of Day */}
              <div className="flex items-center gap-1.5">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 mr-1 whitespace-nowrap">
                  <Sun className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Luce</span>
                </span>
                <div className="flex items-center gap-1 bg-black/35 p-1 rounded-lg">
                  {TIME_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSelectTimeOfDay(opt.id)}
                      className={`min-h-[36px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        timeOfDay === opt.id
                          ? 'bg-amber-500 text-[#11161f]'
                          : 'text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Graphics quality */}
              <div className="flex items-center gap-1.5">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 mr-1 whitespace-nowrap">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Grafica</span>
                </span>
                <div className="flex items-center gap-1 bg-black/35 p-1 rounded-lg">
                  {QUALITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSelectGraphics(opt.id)}
                      className={`min-h-[36px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        graphicsPreset === opt.id
                          ? 'bg-amber-500 text-[#11161f]'
                          : 'text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
