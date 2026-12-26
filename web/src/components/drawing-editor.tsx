"use client";

import { useEffect, useRef, useState } from "react";
import { type Adjustments, isAdjusted, render, SETTINGS, suggest, UNADJUSTED } from "@/lib/adjust";
import { type CutOptions, DEFAULT_CUT, moveStrokes, type Stroke } from "@/lib/cleanup";
import { type Corners, FULL_PHOTO, isUsable } from "@/lib/crop";
import { cutOut, type CutOut, finish, ImagingError, prepare, type Prepared } from "@/lib/imaging";
import type { SavedDrawing } from "@/lib/saved-drawings";
import AdjustControls from "./adjust-controls";
import AdjustedImage from "./adjusted-image";
import BrushSurface from "./brush-surface";
import CleanupControls, { type Brush } from "./cleanup-controls";
import CornerPicker from "./corner-picker";

const HINTS: Record<Prepared["status"], string> = {
  found: "Check that the corners match your page, and drag any that don't.",
  check: "I'm not sure about these corners. Drag any that don't match your page.",
  not_found:
    "I couldn't find the edges of your page. Drag the corners to it. Where the page runs off the photo, leave them at the photo's edge.",
};

const NOTES: Record<string, string> = {
  little_bare_paper: "There's hardly any bare paper to remove, so I kept the whole sheet.",
  no_artwork_found: "I couldn't find a drawing here, so I kept the whole sheet.",
};

function useObjectUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const next = URL.createObjectURL(blob);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL must be revoked with its effect
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return blob && url;
}

const quiet = "rounded-full px-4 py-2.5 hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent";
const main = "rounded-full bg-[#ffd84d] px-6 py-2.5 font-medium text-[#17211c] hover:bg-[#ffe27a] disabled:opacity-40";

interface Cut extends CutOut {
  /** What it was cut with, to tell whether it is still up to date. */
  corners: Corners;
  options: CutOptions;
}

interface Edits {
  adjust: Adjustments;
  strokes: Stroke[];
}

type Tab = "crop" | "adjust" | "cleanup";

/** The cut-out kept with a drawing, unless an earlier version saved it without the details. */
function savedCut(saved: SavedDrawing | null): Cut | undefined {
  if (!saved?.cutout || !saved.box || !saved.options) return undefined;
  const { cutout: image, box, options, corners, wholeSheet = false } = saved;
  return { image, box, options, corners, wholeSheet, warnings: [] };
}

/** Crop, adjust and clean up one drawing: a new photo, or one already in the book. */
export default function DrawingEditor({
  source,
  progress = "",
  more = false,
  onSave,
  onClose,
}: {
  source: File | SavedDrawing;
  progress?: string;
  /** More photos are waiting after this one. */
  more?: boolean;
  onSave: (drawing: SavedDrawing) => Promise<void>;
  onClose: () => void;
}) {
  const saved = source instanceof File ? null : source;
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const work = useRef<AbortController>(null);
  const [attempt, setAttempt] = useState(0);
  const [prepared, setPrepared] = useState<Prepared | undefined>(
    saved ? { photo: saved.photo, corners: saved.corners, status: "found" } : undefined,
  );
  const [corners, setCorners] = useState<Corners>(saved?.corners ?? FULL_PHOTO);
  const [cut, setCut] = useState<Cut | undefined>(() => savedCut(saved));
  const [options, setOptions] = useState<CutOptions>(saved?.options ?? DEFAULT_CUT);
  const [tab, setTab] = useState<Tab>(cut ? "adjust" : "crop");
  const [edits, setEdits] = useState<Edits>({
    adjust: { ...UNADJUSTED, ...saved?.adjust }, // earlier versions had fewer settings
    strokes: saved?.strokes ?? [],
  });
  const [history, setHistory] = useState<Edits[]>([]);
  const [brush, setBrush] = useState<Brush>({ mode: "erase", size: 0.06 });
  const [balanced, setBalanced] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [turns, setTurns] = useState(saved?.turns ?? 0);
  const [title, setTitle] = useState(saved?.title ?? "");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const photoUrl = useObjectUrl(prepared?.photo);

  useEffect(() => {
    dialog.current?.showModal();
    return () => work.current?.abort();
  }, []);

  useEffect(() => {
    if (!(source instanceof File)) return;
    const control = new AbortController();
    prepare(source, control.signal).then(
      (ready) => {
        setPrepared(ready);
        setCorners(ready.corners);
      },
      (reason) => {
        if (!control.signal.aborted) setError(message(reason));
      },
    );
    return () => control.abort();
  }, [source, attempt]);

  /** Remove the paper with the current corners. Returns false if that failed or was overtaken. */
  const recut = async (next: CutOptions) => {
    work.current?.abort();
    const control = (work.current = new AbortController());
    setOptions(next);
    setError(undefined);
    setBusy(true);
    try {
      const result = await cutOut(prepared!.photo, corners, next, control.signal);
      const image = await finish(result.image);
      if (control.signal.aborted) return false;
      if (cut && cut.corners !== corners) {
        const follow = (old: Edits) => ({ ...old, strokes: moveStrokes(old.strokes, cut.corners, corners) });
        setEdits(follow);
        setHistory((past) => past.map(follow));
      }
      setCut({ ...result, image, corners, options: next });
      setBusy(false);
      return true;
    } catch (reason) {
      if (control.signal.aborted) return false;
      setError(message(reason));
      if (cut) setOptions(cut.options);
      setBusy(false);
      return false;
    }
  };

  const open = async (next: Tab) => {
    setError(undefined);
    setBalanced(false);
    if (next === "crop" || cut?.corners === corners || (await recut(options))) setTab(next);
  };

  const remember = () => {
    setBalanced(false);
    setHistory((past) => [...past, edits]);
  };

  const auto = async () => {
    try {
      const adjust = await suggest(cut!.image, edits.strokes, cut!.box);
      if (SETTINGS.some((key) => adjust[key] !== edits.adjust[key])) {
        remember();
        setEdits((old) => ({ ...old, adjust }));
      }
      setBalanced(!isAdjusted(adjust));
    } catch (reason) {
      setError(message(reason));
    }
  };

  const save = async () => {
    setBusy(true);
    setSaving(true);
    setError(undefined);
    try {
      await onSave({
        id: saved?.id ?? crypto.randomUUID(),
        title: title.trim() || "Untitled",
        image: await finish(await render(cut!.image, edits.adjust, edits.strokes, cut!.box), turns),
        photo: prepared!.photo,
        corners,
        turns,
        ...edits,
        options: cut!.options,
        cutout: cut!.image,
        box: cut!.box,
        wholeSheet: cut!.wholeSheet,
        addedAt: saved?.addedAt ?? Date.now(),
      });
    } catch (reason) {
      console.error(reason);
      setError("Couldn't save the drawing. This browser may be out of space or in private mode.");
      setBusy(false);
      setSaving(false);
    }
  };

  const editing = tab !== "crop" && cut;
  const cleaning = tab === "cleanup";
  const note = cut?.warnings.flatMap((warning) => NOTES[warning] ?? [])[0];
  const usable = isUsable(corners);
  let hint = "Finding your page…";
  if (error) hint = error;
  else if (busy) hint = saving ? "Saving…" : "Removing the paper…";
  else if (editing && note) hint = note;
  else if (cleaning)
    hint =
      brush.mode === "erase"
        ? "Paint over anything that isn't part of your drawing."
        : "Paint over the faded parts to bring them back.";
  else if (editing && balanced) hint = "This drawing already looks balanced, so Auto left it as it was.";
  else if (editing) hint = "Pick a setting and slide the dial. Hold the drawing to see it before your changes.";
  else if (prepared) hint = usable ? HINTS[prepared.status] : "Those corners cross over. Move them apart to continue.";

  const tabStyle = (on: boolean) =>
    `rounded-full px-2.5 py-2 sm:px-4 disabled:opacity-40 ${on ? "bg-white/20 font-medium" : "hover:bg-white/10"}`;

  return (
    <dialog
      ref={dialog}
      aria-label={saved ? "Edit drawing" : "Add a drawing"}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-[#17211c] text-[#f6efdf]"
    >
      <div className="flex h-full flex-col items-center gap-3 overflow-y-auto px-4 py-4 sm:px-7">
        <header className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(["crop", "adjust", "cleanup"] as const).map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={tab === name}
                disabled={busy || (name !== "crop" && (!prepared || !usable))}
                className={`capitalize ${tabStyle(tab === name)}`}
                onClick={() => open(name)}
              >
                {name}
              </button>
            ))}
            {progress && <span className="pl-2 text-sm whitespace-nowrap opacity-70">{progress}</span>}
          </div>
          <button type="button" className={`${quiet} max-sm:px-2.5`} onClick={onClose}>
            {more ? "Skip" : "Cancel"}
          </button>
        </header>
        <p role="status" className="min-h-12 max-w-prose text-center text-balance">
          {hint}
        </p>
        {editing ? (
          <div className="@container-size grid min-h-52 w-full flex-1 place-items-center">
            <div
              inert={busy}
              className={`relative grid aspect-3/4 w-[min(100cqw,75cqh)] touch-none place-items-center overflow-hidden rounded-sm bg-[#f6efdf] select-none ${busy ? "opacity-60" : ""}`}
              onPointerDown={() => setComparing(!cleaning)}
              onPointerUp={() => setComparing(false)}
              onPointerLeave={() => setComparing(false)}
              onPointerCancel={() => setComparing(false)}
              onContextMenu={(event) => event.preventDefault()}
            >
              {/* The same margins as a page in the book: 5.5% of its width. */}
              <div className="@container-size relative h-[91.75%] w-[89%]">
                <AdjustedImage
                  image={cut.image}
                  box={cut.box}
                  adjust={comparing ? UNADJUSTED : edits.adjust}
                  strokes={edits.strokes}
                  ghost={cleaning && brush.mode === "restore"}
                  canvas={canvas}
                  onError={(reason) => setError(message(reason))}
                  className="absolute top-1/2 left-1/2 max-w-none object-contain"
                  style={{
                    width: turns % 2 ? "100cqh" : "100cqw",
                    height: turns % 2 ? "100cqw" : "100cqh",
                    transform: `translate(-50%, -50%) rotate(${turns * 90}deg)`,
                  }}
                />
              </div>
              {cleaning && (
                <BrushSurface
                  canvas={canvas}
                  turns={turns}
                  box={cut.box}
                  brush={brush}
                  onStart={(stroke) => {
                    remember();
                    setEdits((old) => ({ ...old, strokes: [...old.strokes, stroke] }));
                  }}
                  onStroke={(stroke) => setEdits((old) => ({ ...old, strokes: [...old.strokes.slice(0, -1), stroke] }))}
                />
              )}
            </div>
          </div>
        ) : (
          <div className="grid min-h-0 w-full flex-1 place-items-center">
            {prepared && photoUrl && (
              <div inert={busy} className={busy ? "opacity-50" : ""}>
                <CornerPicker src={photoUrl} corners={corners} onChange={setCorners} />
              </div>
            )}
          </div>
        )}
        {editing && (
          <div inert={saving} className="w-full">
            {cleaning ? (
              <CleanupControls
                brush={brush}
                onBrush={setBrush}
                strength={options.strength}
                onStrength={(strength) => recut({ ...options, strength })}
                wholeSheet={options.wholeSheet ?? cut.wholeSheet}
                onWholeSheet={(wholeSheet) => recut({ ...options, wholeSheet })}
              />
            ) : (
              <AdjustControls
                adjust={edits.adjust}
                onStart={remember}
                onChange={(adjust) => setEdits((old) => ({ ...old, adjust }))}
                onAuto={auto}
              />
            )}
          </div>
        )}
        <footer className="flex flex-wrap items-center justify-center gap-x-1 gap-y-2">
          {editing ? (
            <>
              <button
                type="button"
                className={quiet}
                disabled={busy || !history.length}
                onClick={() => {
                  setEdits(history[history.length - 1]);
                  setHistory(history.slice(0, -1));
                }}
              >
                Undo
              </button>
              <button
                type="button"
                className={quiet}
                disabled={busy || (cleaning ? !edits.strokes.length : !isAdjusted(edits.adjust))}
                onClick={() => {
                  remember();
                  setEdits(cleaning ? { ...edits, strokes: [] } : { ...edits, adjust: UNADJUSTED });
                }}
              >
                {cleaning ? "Clear brush" : "Reset all"}
              </button>
              <button type="button" className={quiet} disabled={busy} onClick={() => setTurns((turns + 1) % 4)}>
                Rotate
              </button>
              <input
                aria-label="Title"
                placeholder="Title (optional)"
                maxLength={60}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="w-36 rounded-full border border-white/40 bg-transparent px-4 py-2.5 placeholder:text-[#f6efdf]/70 sm:w-48"
              />
              <button type="button" className={`${main} ml-2`} disabled={busy} onClick={save}>
                {saved ? "Save" : "Add to sketchbook"}
              </button>
            </>
          ) : prepared ? (
            <>
              <button type="button" className={quiet} disabled={busy} onClick={() => setCorners(FULL_PHOTO)}>
                Use full photo
              </button>
              {prepared.status !== "not_found" && (
                <button type="button" className={quiet} disabled={busy} onClick={() => setCorners(prepared.corners)}>
                  Reset corners
                </button>
              )}
              <button type="button" className={main} disabled={busy || !usable} onClick={() => open("adjust")}>
                Continue
              </button>
            </>
          ) : (
            error && (
              <button
                type="button"
                className={main}
                onClick={() => {
                  setError(undefined);
                  setAttempt(attempt + 1);
                }}
              >
                Try again
              </button>
            )
          )}
        </footer>
      </div>
    </dialog>
  );
}

function message(reason: unknown) {
  if (reason instanceof ImagingError) return reason.message;
  console.error(reason);
  return "Something went wrong with this photo. Try again.";
}
