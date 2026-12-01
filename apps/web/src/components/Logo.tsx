import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { OriginNote } from "./OriginNote.tsx";

const TAP_GAP_MS = 700;
const TAPS_TO_REVEAL = 3;
const TAP_SLOP = 18;

export function JackalMark({ className = "size-12" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const tapsRef = useRef(0);
  const lastTapRef = useRef(0);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function onPointerDown(event: ReactPointerEvent<HTMLSpanElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    startRef.current = { x: event.clientX, y: event.clientY };
  }

  function onPointerUp(event: ReactPointerEvent<HTMLSpanElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const start = startRef.current;
    startRef.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (dx * dx + dy * dy > TAP_SLOP * TAP_SLOP) {
      tapsRef.current = 0;
      return;
    }
    if (open) {
      tapsRef.current = 0;
      setOpen(false);
      return;
    }
    const now = Date.now();
    tapsRef.current = now - lastTapRef.current <= TAP_GAP_MS ? tapsRef.current + 1 : 1;
    lastTapRef.current = now;
    if (tapsRef.current >= TAPS_TO_REVEAL) {
      tapsRef.current = 0;
      setOpen(true);
    }
  }

  return (
    <span ref={rootRef} className="relative inline-flex">
      <span
        className="inline-flex touch-manipulation select-none p-1 [-webkit-touch-callout:none]"
        draggable={false}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          startRef.current = null;
          tapsRef.current = 0;
        }}
        onContextMenu={(event) => event.preventDefault()}
      >
        <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
          <path d="M12 34 L18 8 L32 26 Z" fill="#f0c27a" stroke="#24180f" strokeWidth="3" strokeLinejoin="round" />
          <path d="M52 34 L46 8 L32 26 Z" fill="#e39b3a" stroke="#24180f" strokeWidth="3" strokeLinejoin="round" />
          <path d="M18 16 L24 10 L22 22 Z" fill="#24180f" />
          <path d="M46 16 L40 10 L42 22 Z" fill="#24180f" />
          <ellipse cx="32" cy="40" rx="20" ry="16" fill="#f6d7a4" stroke="#24180f" strokeWidth="3" />
          <ellipse cx="24" cy="40" rx="3" ry="3.4" fill="#24180f" />
          <ellipse cx="40" cy="40" rx="3" ry="3.4" fill="#24180f" />
          <ellipse cx="32" cy="47" rx="3" ry="2.2" fill="#d4532b" />
          <path d="M27 50 Q32 54 37 50" fill="none" stroke="#24180f" strokeWidth="2" strokeLinecap="round" />
          <circle cx="20" cy="46" r="2.2" fill="#ff8f7a" />
          <circle cx="44" cy="46" r="2.2" fill="#ff8f7a" />
        </svg>
      </span>
      {open ? (
        <OriginNote className="absolute left-0 top-[calc(100%+0.35rem)] z-30 w-[min(19rem,calc(100vw-2.5rem))] rounded-2xl border-[3px] border-ink bg-paper px-3 py-2 text-left shadow-[4px_4px_0_#24180f]" />
      ) : null}
    </span>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <JackalMark className={compact ? "size-9" : "size-12"} />
      <span className="display text-2xl leading-none md:text-3xl">
        Exploding <span className="text-rust">Jackals</span>
      </span>
    </span>
  );
}
