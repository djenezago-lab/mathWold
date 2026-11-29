import { Play, RotateCcw, X } from 'lucide-react';
import type {
  EngineTelemetry,
  MultiplayerSessionInfo,
  TouchControlsMode,
} from '../shared/types';

interface PauseSettingsModalProps {
  telemetry: EngineTelemetry;
  multiplayer: MultiplayerSessionInfo;
  touchMode: TouchControlsMode;
  onSelectTouchMode: (mode: TouchControlsMode) => void;
  onReconnectMultiplayer: () => void;
  onResume: () => void;
  onReturnToTitle: () => void;
}

const TOUCH_MODE_OPTIONS: Array<{ id: TouchControlsMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'on', label: 'Sempre Attivi' },
  { id: 'off', label: 'Disattivi' },
];

export function PauseSettingsModal({
  telemetry,
  multiplayer,
  touchMode,
  onSelectTouchMode,
  onReconnectMultiplayer,
  onResume,
  onReturnToTitle,
}: PauseSettingsModalProps) {
  const statusLabel =
    multiplayer.status === 'connected'
      ? 'Connesso'
      : multiplayer.status === 'connecting'
        ? 'Connessione...'
        : multiplayer.status === 'reconnecting'
          ? 'Riconnessione...'
          : multiplayer.status === 'error'
            ? 'Errore rete'
            : 'Disconnesso';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-modal-title"
      className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-black/65"
    >
      <div className="w-full max-w-md bg-[#121822] border border-white/15 rounded-xl p-6 shadow-2xl text-slate-100">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 id="pause-modal-title" className="font-display text-xl font-bold text-[#f7f2e7]">
              Menu di Gioco
            </h2>
            <p className="text-xs text-slate-400">
              Fase 3 · Multiplayer Colyseus (MathWorldRoom)
            </p>
          </div>
          <button
            type="button"
            onClick={onResume}
            aria-label="Chiudi menu"
            className="min-w-[44px] min-h-[44px] rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4 text-sm text-slate-300 mb-6">
          <div className="border-t border-white/10 pt-3">
            <h3 className="text-xs font-semibold text-amber-300 mb-1.5">
              Comandi Computer e Smartphone
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Computer: WASD o Frecce per muoverti, Shift per correre, Spazio per saltare, E per interagire, mouse per ruotare e zoomare la camera.
            </p>
            <p className="text-xs text-slate-300 leading-relaxed mt-1.5">
              Smartphone: joystick sinistro per muoverti, pulsanti Corsa, Salta e Usa a destra, trascina sullo schermo per ruotare la visuale.
            </p>
          </div>

          <div className="border-t border-white/10 pt-3">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-amber-300">
                Controlli Touch su Schermo
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 bg-black/35 p-1 rounded-lg">
              {TOUCH_MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSelectTouchMode(opt.id)}
                  className={`min-h-[36px] px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    touchMode === opt.id
                      ? 'bg-amber-500 text-[#11161f]'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-white/10 pt-3">
            <h3 className="text-xs font-semibold text-amber-300 mb-1.5">
              Stanza Multiplayer e Motore 3D
            </h3>
            <div className="grid grid-cols-2 gap-1.5 text-xs font-mono-tabular">
              <div className="text-slate-400">Connessione</div>
              <div className="text-right text-slate-100">{statusLabel}</div>
              <div className="text-slate-400">Giocatori</div>
              <div className="text-right text-slate-100">
                {multiplayer.playerCount} / {multiplayer.maxPlayers}
              </div>
              <div className="text-slate-400">Stanza</div>
              <div className="text-right text-slate-100">
                {multiplayer.roomId ?? '—'}
              </div>
              <div className="text-slate-400">Framerate</div>
              <div className="text-right text-slate-100">{telemetry.fps} FPS</div>
              <div className="text-slate-400">Posizione</div>
              <div className="text-right text-slate-100">
                {telemetry.playerPos.x.toFixed(1)}, {telemetry.playerPos.y.toFixed(1)}, {telemetry.playerPos.z.toFixed(1)}
              </div>
              <div className="text-slate-400">Qualità attiva</div>
              <div className="text-right text-slate-100">{telemetry.resolvedQuality}</div>
            </div>
            {(multiplayer.status === 'error' || multiplayer.status === 'disconnected') && (
              <button
                type="button"
                onClick={onReconnectMultiplayer}
                className="mt-2.5 w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-amber-200 text-xs font-medium cursor-pointer"
              >
                Riconnetti alla stanza MathWorldRoom
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onResume}
            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#11161f] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-4 h-4" />
            <span>Riprendi</span>
          </button>
          <button
            type="button"
            onClick={onReturnToTitle}
            className="min-h-[44px] px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-100 font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Schermata Iniziale</span>
          </button>
        </div>
      </div>
    </div>
  );
}
