"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { positionOf, visiblePages } from "@/lib/book-math";
import { sheetsFor } from "@/lib/book-model";
import { coverOf } from "@/lib/covers";
import { demoDrawings, type Drawing } from "@/lib/drawings";
import {
  type Book, FIRST_BOOK, loadBook, loadDrawings, removeBook, removeDrawing, saveBook, type SavedDrawing, saveDrawing,
} from "@/lib/library";
import BookDialog from "./book-dialog";
import BookScene from "./book-scene";
import DrawingEditor from "./drawing-editor";
import { main, quiet } from "./styles";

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

/** Pages left behind stay in the document, hidden, so only count a dialog that can be seen. */
const dialogOpen = () => [...document.querySelectorAll("dialog[open]")].some((dialog) => dialog.checkVisibility());

const NO_DRAWINGS: Drawing[] = [];

export default function Sketchbook({ id }: { id: string }) {
  const router = useRouter();
  const demo = id === FIRST_BOOK ? demoDrawings : NO_DRAWINGS;
  /** Undefined while loading, null if it isn't in this browser. */
  const [book, setBook] = useState<Book | null>();
  const [changing, setChanging] = useState(false);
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
    [last, setPosition],
  );

  useEffect(() => {
    let current = true;
    Promise.all([loadBook(id), loadDrawings(id)]).then(
      ([found, saved]) => {
        if (!current) return;
        setBook(found ?? null);
        setAdded(saved.map(toDrawing));
      },
      (error) => {
        console.error("Couldn't load the sketchbook", error);
        if (current) setBook(null);
      },
    );
    return () => {
      current = false;
    };
  }, [id]);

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
      if (!dialogOpen()) start(event.dataTransfer?.files ?? []);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [start]);

  const save = async (edited: Omit<SavedDrawing, "book">) => {
    const drawing = { ...edited, book: id };
    await saveDrawing(drawing);
    setAdded([...added, toDrawing(drawing)]);
    setPosition(positionOf(drawings.length + 1));
    setQueue(queue.slice(1));
  };

  const update = async (edited: Omit<SavedDrawing, "book">) => {
    const drawing = { ...edited, book: id };
    await saveDrawing(drawing);
    setAdded(added.map((old) => (old.saved!.id === drawing.id ? toDrawing(drawing) : old)));
    setEditing(null);
  };

  const remove = async (drawing: Drawing) => {
    if (!window.confirm(`Remove “${drawing.title}” from this sketchbook? This can't be undone.`)) return;
    await removeDrawing(drawing.saved!.id);
    setAdded(added.filter((other) => other !== drawing));
    setPosition((p) => Math.min(p, positionOf(Math.max(1, drawings.length - 1))));
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (dialogOpen()) return;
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
    "grid size-11 place-items-center rounded-full text-2xl font-light text-mocha hover:bg-mocha/10 disabled:opacity-25 " +
    "disabled:hover:bg-transparent";

  if (!book)
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-8 px-6 text-center">
        {book === null && (
          <>
            <h1 className="text-xl font-light tracking-[0.12em]">This sketchbook isn’t in this browser</h1>
            <Link href="/" className={main}>
              Back to the shelf
            </Link>
          </>
        )}
      </main>
    );

  return (
    <main className="relative flex h-dvh flex-col">
      {/* Floats over the scene, so a turning page passes behind it instead of being cut off. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-1 px-2 pt-4 *:pointer-events-auto sm:px-8 sm:pt-7">
        <Link href="/" className={quiet}>
          <span aria-hidden>← </span>Shelf
        </Link>
        <div className="flex items-center gap-1 sm:gap-3">
          <button type="button" className={quiet} onClick={() => setChanging(true)}>
            Cover
          </button>
          <button type="button" className={main} onClick={() => picker.current?.click()}>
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
        <BookScene drawings={drawings} position={position} cover={coverOf(book.cover)} title={book.title} />
      </div>
      <nav aria-label="Pages" className="mx-auto flex w-full max-w-2xl items-center justify-between gap-4 px-4 pt-1 pb-2">
        <button type="button" className={button} aria-label="Previous page" disabled={position === 0} onClick={() => turn(-1)}>
          ←
        </button>
        <p aria-live="polite" className="min-w-0 text-center tabular-nums">
          <span className="block min-h-[1.5em] truncate text-lg font-light tracking-[0.12em]">{what || book.title}</span>
          <span className="label mt-1 block text-mocha">{where}</span>
        </p>
        <button type="button" className={button} aria-label="Next page" disabled={position === last} onClick={() => turn(1)}>
          →
        </button>
      </nav>
      <div className="flex min-h-9 flex-wrap justify-center gap-x-10 gap-y-1 px-4 pb-5">
        {editable.map((drawing) => (
          <span key={drawing.saved!.id} className="flex">
            <button type="button" className={quiet} onClick={() => setEditing(drawing.saved!)}>
              Edit {drawing.title}
            </button>
            <button type="button" className={quiet} onClick={() => remove(drawing)}>
              Remove<span className="sr-only"> {drawing.title}</span>
            </button>
          </span>
        ))}
      </div>
      {changing && (
        <BookDialog
          book={book}
          onSave={async (changes) => {
            const next = { ...book, ...changes };
            await saveBook(next);
            setBook(next);
            setPosition(0); // close it, so the new cover can be seen
            setChanging(false);
          }}
          onDelete={async () => {
            const pages = drawings.length === 1 ? "the drawing" : `all ${drawings.length} drawings`;
            const what = drawings.length ? `“${book.title}” and ${pages} in it` : `“${book.title}”`;
            if (!window.confirm(`Delete ${what}? This can't be undone.`)) return;
            await removeBook(id);
            router.replace("/");
          }}
          onClose={() => setChanging(false)}
        />
      )}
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
