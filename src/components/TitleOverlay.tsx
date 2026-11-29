import { Compass } from 'lucide-react';

interface TitleOverlayProps {
  onStart: () => void;
}

export function TitleOverlay({ onStart }: TitleOverlayProps) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-between p-6 md:p-12 pointer-events-none">
      {/* Top quiet header */}
      <div className="flex items-center justify-between text-xs tracking-wider text-amber-100/80">
        <span className="font-medium">Fase 3 · Multiplayer Colyseus</span>
        <span className="hidden sm:inline font-mono-tabular text-amber-100/70">
          Villaggio dei Numeri
        </span>
      </div>

      {/* Left-aligned focal anchor leaving >= 65% of the live 3D valley unobstructed */}
      <div className="max-w-lg bg-[#0e131b]/82 border border-amber-200/20 rounded-xl p-6 md:p-8 shadow-2xl pointer-events-auto">
        <div className="flex items-center gap-3 mb-4">
          <svg
            width="40"
            height="40"
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden="true"
            className="shrink-0 text-amber-300"
          >
            <circle cx="24" cy="24" r="20" stroke="currentColor" strokeWidth="1.75" />
            <circle cx="24" cy="24" r="13" stroke="currentColor" strokeWidth="1.25" strokeDasharray="3 3" />
            <path d="M24 4V44M4 24H44" stroke="currentColor" strokeWidth="1.1" strokeOpacity="0.65" />
            <polygon points="24,10 28,24 24,38 20,24" fill="currentColor" fillOpacity="0.88" />
            <circle cx="24" cy="24" r="3.2" fill="#0e131b" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-wide text-[#f7f2e7]">
              MathWorld
            </h1>
            <p className="text-xs text-amber-200/80 tracking-wide">
              Open World Educational RPG
            </p>
          </div>
        </div>

        <p className="text-sm sm:text-base text-slate-200/90 leading-relaxed mb-6">
          Esplora la Valle dei Numeri in 3D, attraversa il ponte sul fiume, sali verso l&apos;Accademia e la Biblioteca e muoviti liberamente da PC o smartphone.
        </p>

        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={onStart}
            className="min-h-[46px] px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-[0.99] text-[#11161f] font-semibold text-sm flex items-center gap-2 transition-transform cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            <Compass className="w-4 h-4" />
            <span>Entra nel Mondo</span>
          </button>
          <span className="text-xs text-slate-300/85">
            Premi Invio o clicca per iniziare
          </span>
        </div>
      </div>

      {/* Single flat control-hint line */}
      <div className="text-xs text-slate-200/80 bg-[#0e131b]/75 border border-white/10 rounded-lg px-4 py-2 self-start">
        WASD o Frecce Muovi · Shift Corsa · Spazio Salto · Trascina Visuale · Esc Menu
      </div>
    </div>
  );
}
