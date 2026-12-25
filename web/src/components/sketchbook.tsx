"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { visiblePages } from "@/lib/book-math";
import { sheetsFor } from "@/lib/book-model";
import type { Drawing } from "@/lib/drawings";
import BookScene from "./book-scene";

const SWIPE = 40; // pixels

function describe(position: number, sheets: number, drawings: Drawing[]) {
  const pages = visiblePages(position, sheets).filter((page) => page !== null);
  if (!pages.length) return { where: position === 0 ? "Front cover" : "Back cover", what: "" };
  const titles = pages.flatMap((page) => drawings[page - 1]?.title ?? []);
  return {
    where: `${pages.length > 1 ? "Pages" : "Page"} ${pages.join("–")} of ${sheets * 2}`,
    what: titles.join(" and "),
  };
}

export default function Sketchbook({ drawings }: { drawings: Drawing[] }) {
  const sheets = sheetsFor(drawings.length);
  const last = sheets + 2;
  const [position, setPosition] = useState(0);
  const turn = useCallback(
    (by: number) => setPosition((p) => Math.min(last, Math.max(0, p + by))),
    [last],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if ((event.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]")) return;
      if (event.key === "ArrowRight") turn(1);
      else if (event.key === "ArrowLeft") turn(-1);
      else if (event.key === "Home") turn(-Infinity);
      else if (event.key === "End") turn(Infinity);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [turn]);

  const press = useRef<{ x: number; y: number } | null>(null);
  const release = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    press.current = null;
    if (!start) return;
    const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) return turn(dx < 0 ? 1 : -1);
    if (Math.hypot(dx, dy) > 10) return;
    // A closed book sits in the middle, so any click opens it.
    if (position === 0) return turn(1);
    if (position === last) return turn(-1);
    const box = event.currentTarget.getBoundingClientRect();
    turn(event.clientX > box.left + box.width / 2 ? 1 : -1);
  };

  const { where, what } = describe(position, sheets, drawings);
  const button =
    "grid size-11 place-items-center rounded-full text-2xl hover:bg-black/10 disabled:opacity-30 " +
    "disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2";

  return (
    <main className="flex h-dvh flex-col">
      <h1 className="sr-only">Virtual Sketchbook</h1>
      <div
        className="min-h-0 flex-1 cursor-pointer touch-pan-y select-none"
        onPointerDown={(e) => {
          press.current = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
        }}
        onPointerUp={release}
        onPointerCancel={() => (press.current = null)}
      >
        <BookScene drawings={drawings} position={position} />
      </div>
      <nav aria-label="Pages" className="flex items-center justify-center gap-4 px-4 pt-1 pb-5">
        <button type="button" className={button} aria-label="Previous page" disabled={position === 0} onClick={() => turn(-1)}>
          ←
        </button>
        <p aria-live="polite" className="w-64 text-center leading-snug tabular-nums">
          <span className="block font-medium">{where}</span>
          <span className="block min-h-[1.4em] text-sm">{what}</span>
        </p>
        <button type="button" className={button} aria-label="Next page" disabled={position === last} onClick={() => turn(1)}>
          →
        </button>
      </nav>
    </main>
  );
}
