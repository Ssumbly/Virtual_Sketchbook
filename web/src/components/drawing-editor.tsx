"use client";

import { useEffect, useRef, useState } from "react";
import { type Adjustments, isAdjusted, UNADJUSTED } from "@/lib/adjust";
import { type Corners, FULL_PHOTO, isUsable } from "@/lib/crop";
import { cutOut, finish, ImagingError, prepare, type Prepared } from "@/lib/imaging";
import type { SavedDrawing } from "@/lib/saved-drawings";
import AdjustControls from "./adjust-controls";
import AdjustedImage from "./adjusted-image";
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

interface Cut {
  image: Blob;
  /** The corners it was cut with, to tell whether it is still up to date. */
  corners: Corners;
  notes: string[];
}

async function cutPage(photo: Blob, corners: Corners, signal: AbortSignal): Promise<Cut> {
  const { image, warnings } = await cutOut(photo, corners, signal);
  return { image: await finish(image), corners, notes: warnings.flatMap((warning) => NOTES[warning] ?? []) };
}

/** Crop and adjust one drawing: a new photo, or one already in the book. */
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
  const [cut, setCut] = useState<Cut | undefined>(
    saved?.cutout && { image: saved.cutout, corners: saved.corners, notes: [] },
  );
  const [tab, setTab] = useState<"crop" | "adjust">(saved?.cutout ? "adjust" : "crop");
  const [adjust, setAdjust] = useState<Adjustments>(saved?.adjust ?? UNADJUSTED);
  const [history, setHistory] = useState<Adjustments[]>([]);
  const [ready, setReady] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [turns, setTurns] = useState(saved?.turns ?? 0);
  const [title, setTitle] = useState(saved?.title ?? "");
  const [busy, setBusy] = useState(false);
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

  const openAdjust = async () => {
    setError(undefined);
    if (cut?.corners === corners) return setTab("adjust");
    const control = (work.current = new AbortController());
    setBusy(true);
    try {
      const next = await cutPage(prepared!.photo, corners, control.signal);
      if (control.signal.aborted) return;
      setCut(next);
      setTab("adjust");
    } catch (reason) {
      if (!control.signal.aborted) setError(message(reason));
    }
    setBusy(false);
  };

  const remember = () => setHistory((past) => [...past, adjust]);

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await onSave({
        id: saved?.id ?? crypto.randomUUID(),
        title: title.trim() || "Untitled",
        image: await finish(canvas.current!, turns),
        photo: prepared!.photo,
        corners,
        turns,
        cutout: cut!.image,
        adjust,
        addedAt: saved?.addedAt ?? Date.now(),
      });
    } catch (reason) {
      console.error(reason);
      setError("Couldn't save the drawing. This browser may be out of space or in private mode.");
      setBusy(false);
    }
  };

  const adjusting = tab === "adjust" && cut;
  const usable = isUsable(corners);
  let hint = "Finding your page…";
  if (error) hint = error;
  else if (busy) hint = adjusting ? "Saving…" : "Removing the paper…";
  else if (adjusting) hint = cut.notes[0] ?? "Pick a setting and slide the dial. Hold the drawing to see it before your changes.";
  else if (prepared) hint = usable ? HINTS[prepared.status] : "Those corners cross over. Move them apart to continue.";

  const tabStyle = (on: boolean) =>
    `rounded-full px-4 py-2 disabled:opacity-40 ${on ? "bg-white/20 font-medium" : "hover:bg-white/10"}`;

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
      <div className="flex h-full flex-col items-center gap-3 overflow-y-auto px-7 py-4">
        <header className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button type="button" aria-pressed={!adjusting} disabled={busy} className={tabStyle(!adjusting)} onClick={() => setTab("crop")}>
              Crop
            </button>
            <button
              type="button"
              aria-pressed={!!adjusting}
              disabled={busy || !prepared || !usable}
              className={tabStyle(!!adjusting)}
              onClick={openAdjust}
            >
              Adjust
            </button>
            {progress && <span className="pl-2 text-sm whitespace-nowrap opacity-70">{progress}</span>}
          </div>
          <button type="button" className={quiet} onClick={onClose}>
            {more ? "Skip" : "Cancel"}
          </button>
        </header>
        <p role="status" className="min-h-12 max-w-prose text-center text-balance">
          {hint}
        </p>
        {adjusting ? (
          <div className="@container-size grid min-h-52 w-full flex-1 place-items-center">
            <div
              className="grid aspect-3/4 w-[min(100cqw,75cqh)] touch-none place-items-center overflow-hidden rounded-sm bg-[#f6efdf] select-none"
              onPointerDown={() => setComparing(true)}
              onPointerUp={() => setComparing(false)}
              onPointerLeave={() => setComparing(false)}
              onPointerCancel={() => setComparing(false)}
              onContextMenu={(event) => event.preventDefault()}
            >
              {/* The same margins as a page in the book: 5.5% of its width. */}
              <div className="@container-size relative h-[91.75%] w-[89%]">
                <AdjustedImage
                  image={cut.image}
                  adjust={comparing ? UNADJUSTED : adjust}
                  canvas={canvas}
                  onReady={setReady}
                  onError={(reason) => setError(message(reason))}
                  className="absolute top-1/2 left-1/2 max-w-none object-contain"
                  style={{
                    width: turns % 2 ? "100cqh" : "100cqw",
                    height: turns % 2 ? "100cqw" : "100cqh",
                    transform: `translate(-50%, -50%) rotate(${turns * 90}deg)`,
                  }}
                />
              </div>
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
        {adjusting && (
          <div inert={busy} className="w-full">
            <AdjustControls adjust={adjust} onStart={remember} onChange={setAdjust} />
          </div>
        )}
        <footer className="flex flex-wrap items-center justify-center gap-x-1 gap-y-2">
          {adjusting ? (
            <>
              <button
                type="button"
                className={quiet}
                disabled={busy || !history.length}
                onClick={() => {
                  setAdjust(history[history.length - 1]);
                  setHistory(history.slice(0, -1));
                }}
              >
                Undo
              </button>
              <button
                type="button"
                className={quiet}
                disabled={busy || !isAdjusted(adjust)}
                onClick={() => {
                  remember();
                  setAdjust(UNADJUSTED);
                }}
              >
                Reset all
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
              <button type="button" className={`${main} ml-2`} disabled={busy || !ready} onClick={save}>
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
              <button type="button" className={main} disabled={busy || !usable} onClick={openAdjust}>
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
