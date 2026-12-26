"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { positionOf, visiblePages } from "@/lib/book-math";
import { sheetsFor } from "@/lib/book-model";
import { useCover } from "@/lib/covers";
import type { Drawing } from "@/lib/drawings";
import { loadDrawings, removeDrawing, type SavedDrawing, saveDrawing } from "@/lib/saved-drawings";
import BookScene from "./book-scene";
import DrawingEditor from "./drawing-editor";
import StyleMenu from "./style-menu";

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

const toDrawing = (saved: SavedDrawing): Drawing => ({
  title: saved.title,
  src: URL.createObjectURL(saved.image),
  saved,
});

export default function Sketchbook({ demo }: { demo: Drawing[] }) {
  const cover = useCover();
  const [added, setAdded] = useState<Drawing[]>([]);
  const drawings = useMemo(() => [...demo, ...added], [demo, added]);
  const [queue, setQueue] = useState<File[]>([]);
  const [queued, setQueued] = useState(0);
  const [editing, setEditing] = useState<SavedDrawing | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const sheets = sheetsFor(drawings.length);
  const last = sheets + 2;
  const [position, setPosition] = useState(0);
  const turn = useCallback(
    (by: number) => setPosition((p) => Math.min(last, Math.max(0, p + by))),
    [last],
  );

  useEffect(() => {
    let current = true;
    loadDrawings().then(
      (saved) => current && setAdded(saved.map(toDrawing)),
      (error) => console.error("Couldn't load saved drawings", error),
    );
    return () => {
      current = false;
    };
  }, []);

  const start = useCallback((files: Iterable<File>) => {
    // Some systems report no type at all for HEIC, so go by name as well.
    const photos = [...files].filter((f) => f.type.startsWith("image/") || /\.hei[cf]$/i.test(f.name));
    setQueue(photos);
    setQueued(photos.length);
  }, []);

  useEffect(() => {
    // Without these, a photo dropped a little off target would replace the whole site.
    const over = (event: DragEvent) => event.preventDefault();
    const drop = (event: DragEvent) => {
      event.preventDefault();
      if (!document.querySelector("dialog[open]")) start(event.dataTransfer?.files ?? []);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [start]);

  const save = async (drawing: SavedDrawing) => {
    await saveDrawing(drawing);
    setAdded([...added, toDrawing(drawing)]);
    setPosition(positionOf(drawings.length + 1));
    setQueue(queue.slice(1));
  };

  const update = async (drawing: SavedDrawing) => {
    await saveDrawing(drawing);
    setAdded(added.map((old) => (old.saved!.id === drawing.id ? toDrawing(drawing) : old)));
    setEditing(null);
  };

  const remove = async (drawing: Drawing) => {
    if (!window.confirm(`Remove “${drawing.title}” from your sketchbook? This can't be undone.`)) return;
    await removeDrawing(drawing.saved!.id);
    setAdded(added.filter((other) => other !== drawing));
    setPosition((p) => Math.min(p, positionOf(Math.max(1, drawings.length - 1))));
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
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
  const editable = visiblePages(position, sheets).flatMap((page) => {
    const drawing = page ? drawings[page - 1] : undefined;
    return drawing?.saved ? [drawing] : [];
  });
  const button =
    "grid size-11 place-items-center rounded-full text-2xl hover:bg-black/10 disabled:opacity-30 " +
    "disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2";

  return (
    <main className="relative flex h-dvh flex-col">
      {/* Floats over the scene, so a turning page passes behind it instead of being cut off. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 px-4 pt-4 sm:px-5">
        <h1 className="font-medium whitespace-nowrap sm:text-lg">Virtual Sketchbook</h1>
        <div className="flex items-center gap-1">
          {/* Close the book, so the new cover can be seen. */}
          <StyleMenu onChoose={() => setPosition(0)} />
          <button
            type="button"
            onClick={() => picker.current?.click()}
            className="pointer-events-auto rounded-full bg-[#17211c] px-3 py-2.5 font-medium whitespace-nowrap text-[#f6efdf] sm:px-5 hover:bg-[#26382f] focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Add drawings
          </button>
        </div>
        <input
          ref={picker}
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          hidden
          onChange={(event) => {
            start(event.target.files ?? []);
            event.target.value = ""; // so the same photo can be picked again
          }}
        />
      </header>
      <div
        className="min-h-0 flex-1 cursor-pointer touch-pan-y select-none"
        onPointerDown={(e) => {
          press.current = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
        }}
        onPointerUp={release}
        onPointerCancel={() => (press.current = null)}
      >
        <BookScene drawings={drawings} position={position} cover={cover} />
      </div>
      <nav aria-label="Pages" className="flex items-center justify-center gap-4 px-4 pt-1 pb-1">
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
      <div className="flex min-h-9 flex-wrap justify-center gap-x-10 gap-y-2 px-4 pb-3 text-sm">
        {editable.map((drawing) => (
          <span key={drawing.saved!.id} className="flex gap-4">
            <button type="button" className="underline underline-offset-4" onClick={() => setEditing(drawing.saved!)}>
              Edit {drawing.title}
            </button>
            <button type="button" className="underline underline-offset-4" onClick={() => remove(drawing)}>
              Remove<span className="sr-only"> {drawing.title}</span>
            </button>
          </span>
        ))}
      </div>
      {queue.length > 0 && (
        <DrawingEditor
          key={queued - queue.length}
          source={queue[0]}
          progress={queued > 1 ? `${queued - queue.length + 1} of ${queued}` : ""}
          onSave={save}
          more={queue.length > 1}
          onClose={() => setQueue(queue.slice(1))}
        />
      )}
      {editing && (
        <DrawingEditor key={editing.id} source={editing} onSave={update} onClose={() => setEditing(null)} />
      )}
    </main>
  );
}
