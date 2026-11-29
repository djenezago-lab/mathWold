import { ArrowUp, Hand, Zap } from 'lucide-react';
import { useRef, useState } from 'react';

interface MobileJoystickProps {
  onMoveAxes: (x: number, y: number) => void;
  onSprintChange: (sprinting: boolean) => void;
  onJump: () => void;
  onInteract: () => void;
}

const PAD_RADIUS = 54;
const DEADZONE = 0.14;

/**
 * Ergonomic touch/pointer virtual joystick (left) and action cluster (right).
 * Uses pointer capture and stopPropagation so dragging the joystick never rotates the 3D camera.
 */
export function MobileJoystick({
  onMoveAxes,
  onSprintChange,
  onJump,
  onInteract,
}: MobileJoystickProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [sprintLocked, setSprintLocked] = useState(false);

  const updateStickFromPointer = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > PAD_RADIUS) {
      const scale = PAD_RADIUS / dist;
      dx *= scale;
      dy *= scale;
    }

    setKnobOffset({ x: dx, y: dy });

    const normX = dx / PAD_RADIUS;
    const normY = -dy / PAD_RADIUS; // Up on screen = +forward
    const mag = Math.hypot(normX, normY);

    if (mag < DEADZONE) {
      onMoveAxes(0, 0);
    } else {
      const rescaled = (mag - DEADZONE) / (1 - DEADZONE);
      const factor = Math.min(1, rescaled) / mag;
      onMoveAxes(normX * factor, normY * factor);
    }
  };

  const resetStick = () => {
    activePointerId.current = null;
    setIsDragging(false);
    setKnobOffset({ x: 0, y: 0 });
    onMoveAxes(0, 0);
  };

  const handlePadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (activePointerId.current !== null) return;
    activePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateStickFromPointer(e.clientX, e.clientY);
  };

  const handlePadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateStickFromPointer(e.clientX, e.clientY);
  };

  const handlePadPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    resetStick();
  };

  const toggleSprint = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const next = !sprintLocked;
    setSprintLocked(next);
    onSprintChange(next);
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-20 sm:bottom-24 z-20 flex items-end justify-between px-4 sm:px-8">
      {/* Left Thumb Zone: Analog Virtual Joystick */}
      <div
        ref={padRef}
        role="application"
        aria-label="Joystick movimento"
        onPointerDown={handlePadPointerDown}
        onPointerMove={handlePadPointerMove}
        onPointerUp={handlePadPointerUp}
        onPointerCancel={handlePadPointerUp}
        className="pointer-events-auto relative w-28 h-28 rounded-full bg-[#0e131b]/70 border-2 border-amber-200/30 touch-none select-none flex items-center justify-center shadow-xl"
      >
        {/* Crosshair guides */}
        <div className="absolute inset-3 rounded-full border border-white/10 pointer-events-none" />
        <div
          style={{
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          }}
          className={`w-12 h-12 rounded-full border transition-colors pointer-events-none flex items-center justify-center shadow-lg ${
            isDragging
              ? 'bg-amber-400 border-amber-200'
              : 'bg-amber-500/85 border-amber-200/70'
          }`}
        >
          <div className="w-3 h-3 rounded-full bg-[#11161f]/65" />
        </div>
      </div>

      {/* Right Thumb Zone: Sprint, Interact, Jump */}
      <div className="pointer-events-auto flex items-end gap-3 touch-none select-none">
        <div className="flex flex-col gap-2.5 items-end">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onInteract();
            }}
            aria-label="Interagisci"
            className="min-w-[52px] min-h-[52px] px-3 rounded-full bg-[#0e131b]/82 active:bg-amber-500/30 border border-white/20 text-slate-100 flex flex-col items-center justify-center gap-0.5 shadow-lg cursor-pointer"
          >
            <Hand className="w-4 h-4 text-amber-300" />
            <span className="text-[10px] font-medium leading-none">Usa</span>
          </button>

          <button
            type="button"
            onPointerDown={toggleSprint}
            aria-pressed={sprintLocked}
            aria-label="Attiva o disattiva corsa"
            className={`min-w-[56px] min-h-[56px] px-3 rounded-full border flex flex-col items-center justify-center gap-0.5 shadow-lg transition-colors cursor-pointer ${
              sprintLocked
                ? 'bg-amber-500 border-amber-200 text-[#11161f]'
                : 'bg-[#0e131b]/82 border-white/20 text-slate-100'
            }`}
          >
            <Zap className="w-4 h-4" />
            <span className="text-[10px] font-semibold leading-none">Corsa</span>
          </button>
        </div>

        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onJump();
          }}
          aria-label="Salta"
          className="w-16 h-16 rounded-full bg-amber-500 active:bg-amber-400 active:scale-95 border-2 border-amber-200/80 text-[#11161f] flex flex-col items-center justify-center gap-0.5 shadow-xl transition-transform cursor-pointer"
        >
          <ArrowUp className="w-5 h-5 stroke-[2.5]" />
          <span className="text-[11px] font-bold leading-none">Salta</span>
        </button>
      </div>
    </div>
  );
}
