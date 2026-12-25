"use client";

import { useRef, useState } from "react";
import { type Adjustments, type Setting, SETTINGS } from "@/lib/adjust";

const PIXELS = 2.6; // dial travel for one step
const SNAP = 3; // the dial catches at zero

const LABELS: Record<Setting, string> = {
  exposure: "Exposure",
  contrast: "Contrast",
  saturation: "Saturation",
  warmth: "Warmth",
};

const ICONS: Record<Setting, React.ReactNode> = {
  exposure: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
    </>
  ),
  contrast: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" />
    </>
  ),
  saturation: <path d="M12 3.5c3.5 4 6 7 6 10.200a6 6 0 0 1-12 0c0-3.200 2.500-6.200 6-10.200Z" />,
  warmth: <path d="M10 13.500V5.500a2 2 0 0 1 4 0v8a4 4 0 1 1-4 0ZM12 9v8" />,
};

const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`.replace("-", "−"));

/** Round buttons to pick a setting, and a ruler to slide, as in the iPhone's photo editor. */
export default function AdjustControls({
  adjust,
  onStart,
  onChange,
}: {
  adjust: Adjustments;
  /** A change is about to begin: the moment to remember for undo. */
  onStart: () => void;
  onChange: (adjust: Adjustments) => void;
}) {
  const [setting, setSetting] = useState<Setting>("exposure");
  const drag = useRef<{ x: number; value: number; moved: boolean } | null>(null);
  const value = adjust[setting];
  const set = (next: number) => onChange({ ...adjust, [setting]: Math.round(Math.min(100, Math.max(-100, next))) });

  const move = (event: React.PointerEvent) => {
    if (!drag.current) return;
    const travel = drag.current.x - event.clientX;
    if (!drag.current.moved) {
      if (Math.abs(travel) < 3) return;
      drag.current.moved = true;
      onStart();
    }
    const next = drag.current.value + travel / PIXELS;
    set(Math.abs(next) < SNAP ? 0 : next);
  };

  const key = (event: React.KeyboardEvent) => {
    const step = event.shiftKey ? 10 : 1;
    const next = {
      ArrowRight: value + step,
      ArrowUp: value + step,
      ArrowLeft: value - step,
      ArrowDown: value - step,
      Home: -100,
      End: 100,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (!event.repeat) onStart();
    set(next);
  };

  return (
    <div className="flex w-full flex-col items-center gap-2">
      <div role="group" aria-label="Setting" className="flex gap-3">
        {SETTINGS.map((name) => {
          const amount = adjust[name];
          return (
            <button
              key={name}
              type="button"
              aria-pressed={name === setting}
              onClick={() => setSetting(name)}
              className={`flex w-18 flex-col items-center gap-1 rounded-xl py-1 text-xs ${name === setting ? "" : "opacity-60 hover:opacity-100"}`}
            >
              <span className="relative grid size-12 place-items-center">
                <svg viewBox="0 0 48 48" aria-hidden className="absolute inset-0 -rotate-90" fill="none" strokeWidth="2.5">
                  <circle cx="24" cy="24" r="22" stroke="currentColor" strokeOpacity={0.3} />
                  <circle
                    cx="24"
                    cy="24"
                    r="22"
                    pathLength={100}
                    stroke="#ffd84d"
                    strokeDasharray={`${Math.abs(amount)} 200`}
                    strokeOpacity={amount ? 1 : 0}
                    transform={amount < 0 ? "matrix(1 0 0 -1 0 48)" : undefined}
                  />
                </svg>
                {name === setting && amount !== 0 ? (
                  <span className="text-sm font-medium tabular-nums">{signed(amount)}</span>
                ) : (
                  <svg viewBox="0 0 24 24" aria-hidden className="size-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    {ICONS[name]}
                  </svg>
                )}
              </span>
              {LABELS[name]}
            </button>
          );
        })}
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={LABELS[setting]}
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={value}
        title="Slide to adjust. Double-click to reset."
        className="relative h-12 w-full max-w-sm cursor-ew-resize touch-none overflow-hidden rounded-lg select-none"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, value, moved: false };
        }}
        onPointerMove={move}
        onLostPointerCapture={() => (drag.current = null)}
        onDoubleClick={() => {
          if (value === 0) return;
          onStart();
          set(0);
        }}
        onKeyDown={key}
      >
        <svg
          aria-hidden
          className="absolute top-0 left-1/2 h-full overflow-visible"
          width="1"
          style={{ transform: `translateX(${-value * PIXELS}px)` }}
        >
          {Array.from({ length: 41 }, (_, i) => (i - 20) * 5).map((tick) => (
            <line
              key={tick}
              x1={tick * PIXELS}
              x2={tick * PIXELS}
              y1={tick % 25 ? 20 : 14}
              y2={34}
              stroke="currentColor"
              strokeWidth={tick === 0 ? 2.5 : 1.5}
              strokeOpacity={tick % 25 ? 0.45 : 0.9}
            />
          ))}
        </svg>
        <div aria-hidden className="absolute top-1.5 left-1/2 h-9 w-0.75 -translate-x-1/2 rounded-full bg-[#ffd84d]" />
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-linear-to-r from-[#17211c] via-transparent to-[#17211c]" />
      </div>
    </div>
  );
}
