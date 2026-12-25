"use client";

import { useEffect, useRef, useState } from "react";
import { type Corners, FULL_PHOTO, isUsable } from "@/lib/crop";
import { cutOut, type CutOut, finish, ImagingError, prepare, type Prepared } from "@/lib/imaging";
import type { SavedDrawing } from "@/lib/saved-drawings";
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

/** One photo's trip into the book: find the page, fix the corners, check the result. */
export default function AddDrawing({
  file,
  progress,
  more,
  onSave,
  onClose,
}: {
  file: File;
  progress: string;
  /** More photos are waiting after this one. */
  more: boolean;
  onSave: (drawing: SavedDrawing) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const work = useRef<AbortController>(null);
  const [attempt, setAttempt] = useState(0);
  const [prepared, setPrepared] = useState<Prepared>();
  const [corners, setCorners] = useState<Corners>(FULL_PHOTO);
  const [result, setResult] = useState<CutOut>();
  const [turns, setTurns] = useState(0);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const photoUrl = useObjectUrl(prepared?.photo);
  const resultUrl = useObjectUrl(result?.image);

  useEffect(() => {
    dialog.current?.showModal();
    return () => work.current?.abort();
  }, []);

  useEffect(() => {
    const control = new AbortController();
    prepare(file, control.signal).then(
      (ready) => {
        setPrepared(ready);
        setCorners(ready.corners);
      },
      (reason) => {
        if (!control.signal.aborted) setError(message(reason));
      },
    );
    return () => control.abort();
  }, [file, attempt]);

  const cut = async () => {
    const control = (work.current = new AbortController());
    setBusy(true);
    setError(undefined);
    try {
      const next = await cutOut(prepared!.photo, corners, control.signal);
      if (!control.signal.aborted) setResult(next);
    } catch (reason) {
      if (!control.signal.aborted) setError(message(reason));
    }
    setBusy(false);
  };

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await onSave({
        id: crypto.randomUUID(),
        title: title.trim() || "Untitled",
        image: await finish(result!.image, turns),
        photo: prepared!.photo,
        corners,
        turns,
        addedAt: Date.now(),
      });
    } catch {
      setError("Couldn't save the drawing. This browser may be out of space or in private mode.");
      setBusy(false);
    }
  };

  const notes = result?.warnings.flatMap((warning) => NOTES[warning] ?? []) ?? [];
  let hint = "Finding your page…";
  if (error) hint = error;
  else if (busy && !result) hint = "Removing the paper…";
  else if (result) hint = notes[0] ?? "This is how it will look on the page.";
  else if (prepared) hint = isUsable(corners) ? HINTS[prepared.status] : "Those corners cross over. Move them apart to continue.";

  return (
    <dialog
      ref={dialog}
      aria-label="Add a drawing"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-[#17211c] text-[#f6efdf]"
    >
      <div className="flex h-full flex-col items-center gap-4 overflow-y-auto px-7 py-5">
        <header className="flex w-full items-center justify-between">
          <h2 className="text-lg font-medium">
            {result ? "Preview" : "Crop"} {progress && <span className="font-normal opacity-70">{progress}</span>}
          </h2>
          <button type="button" className={quiet} onClick={onClose}>
            {more ? "Skip this photo" : "Cancel"}
          </button>
        </header>
        <p role="status" className="min-h-12 max-w-prose text-center text-balance">
          {hint}
        </p>
        <div className="grid min-h-0 w-full flex-1 place-items-center">
          {result && resultUrl ? (
            <div
              className="grid aspect-3/4 h-[min(calc(100dvh-19rem),calc((100vw-3.5rem)*4/3))] place-items-center overflow-hidden rounded-sm bg-[#f6efdf]"
            >
              {/* The same margins as a page in the book: 5.5% of its width. */}
              <div className="@container-size relative h-[91.75%] w-[89%]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resultUrl}
                  alt="Your drawing with the paper removed"
                  className="absolute top-1/2 left-1/2 max-w-none object-contain"
                  style={{
                    width: turns % 2 ? "100cqh" : "100cqw",
                    height: turns % 2 ? "100cqw" : "100cqh",
                    transform: `translate(-50%, -50%) rotate(${turns * 90}deg)`,
                  }}
                />
              </div>
            </div>
          ) : prepared && photoUrl ? (
            <div inert={busy} className={busy ? "opacity-50" : ""}>
              <CornerPicker src={photoUrl} corners={corners} onChange={setCorners} />
            </div>
          ) : null}
        </div>
        <footer className="flex flex-wrap items-center justify-center gap-2">
          {result ? (
            <>
              <button type="button" className={quiet} disabled={busy} onClick={() => setResult(undefined)}>
                Back to crop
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
                className="w-48 rounded-full border border-white/40 bg-transparent px-4 py-2.5 placeholder:text-[#f6efdf]/70"
              />
              <button type="button" className={main} disabled={busy} onClick={save}>
                Add to sketchbook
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
              <button type="button" className={main} disabled={busy || !isUsable(corners)} onClick={cut}>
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
