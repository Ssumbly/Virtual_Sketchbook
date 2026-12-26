"use client";

import { useState } from "react";

const MIN = 0.01;
const MAX = 0.2;

export interface Brush {
  mode: "erase" | "restore";
  size: number;
}

export default function CleanupControls({
  brush,
  onBrush,
  strength,
  onStrength,
  wholeSheet,
  onWholeSheet,
}: {
  brush: Brush;
  onBrush: (brush: Brush) => void;
  strength: number;
  /** Called when the slider is let go: removing the paper again takes a few seconds. */
  onStrength: (strength: number) => void;
  wholeSheet: boolean;
  onWholeSheet: (whole: boolean) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const commit = () => {
    if (draft !== null && draft !== strength) onStrength(draft);
    setDraft(null);
  };
  const slider = "h-8 min-w-0 flex-1 accent-[#ffd84d]";

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-2">
      <div className="flex items-center gap-4">
        <div role="group" aria-label="Brush" className="flex rounded-full bg-white/10 p-1">
          {(["erase", "restore"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={brush.mode === mode}
              onClick={() => onBrush({ ...brush, mode })}
              className={`rounded-full px-4 py-1.5 ${brush.mode === mode ? "bg-[#f6efdf] font-medium text-[#17211c]" : ""}`}
            >
              {mode === "erase" ? "Erase" : "Restore"}
            </button>
          ))}
        </div>
        <label className="flex min-w-0 flex-1 items-center gap-3">
          Size
          <input
            type="range"
            className={slider}
            min={0}
            max={100}
            // Small sizes get more of the slider, where precision matters.
            value={Math.round(100 * Math.sqrt((brush.size - MIN) / (MAX - MIN)))}
            onChange={(event) => onBrush({ ...brush, size: MIN + (MAX - MIN) * (Number(event.target.value) / 100) ** 2 })}
          />
        </label>
      </div>
      <label className={`flex items-center gap-3 ${wholeSheet ? "opacity-40" : ""}`}>
        Paper removal
        <input
          type="range"
          className={slider}
          min={0}
          max={100}
          step={5}
          disabled={wholeSheet}
          value={Math.round((draft ?? strength) * 100)}
          onChange={(event) => setDraft(Number(event.target.value) / 100)}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
        <span className="w-8 text-right tabular-nums">{Math.round((draft ?? strength) * 100)}</span>
      </label>
      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-3">
        Keep the whole sheet
        <input
          type="checkbox"
          role="switch"
          checked={wholeSheet}
          onChange={(event) => onWholeSheet(event.target.checked)}
          className="relative h-7 w-12 cursor-pointer appearance-none rounded-full bg-white/25 transition-colors before:absolute before:top-1 before:left-1 before:size-5 before:rounded-full before:bg-white before:transition-transform checked:bg-[#ffd84d] checked:before:translate-x-5 checked:before:bg-[#17211c]"
        />
      </label>
    </div>
  );
}
