"use client";

import { useEffect, useRef, useState } from "react";
import { type Cover, COVERS } from "@/lib/covers";
import type { Book } from "@/lib/library";
import CoverImage from "./cover-image";
import { main, quiet } from "./styles";

/** Name a sketchbook and pick its cover: a new one, or one from the shelf. */
export default function BookDialog({
  book,
  onSave,
  onDelete,
  onClose,
}: {
  book?: Book;
  onSave: (details: Pick<Book, "title" | "cover">) => Promise<void>;
  onDelete?: () => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(book?.title ?? "");
  const [cover, setCover] = useState<Cover["id"]>(book?.cover ?? COVERS[0].id);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = title.trim() || "Sketchbook";

  useEffect(() => dialog.current?.showModal(), []);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch (error) {
      console.error(error);
      setFailed(true);
    }
    setBusy(false);
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="book-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto w-[min(38rem,calc(100vw-2rem))] rounded-sm bg-paper text-ink shadow-2xl backdrop:bg-ink/40"
    >
      <form
        className="flex flex-col gap-9 px-5 py-9 sm:px-12 sm:py-12"
        onSubmit={(event) => {
          event.preventDefault();
          attempt(() => onSave({ title: name, cover }));
        }}
      >
        <h2 id="book-dialog-title" className="text-center text-xl font-light tracking-[0.2em]">
          {book ? "Title and cover" : "New sketchbook"}
        </h2>
        <label className="block">
          <span className="label text-mocha">Title</span>
          <input
            autoFocus={!book}
            maxLength={60}
            placeholder="Sketchbook"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="mt-1 w-full border-b border-mocha/40 bg-transparent py-2 text-lg tracking-[0.06em] outline-none placeholder:text-ink/50 focus:border-mocha"
          />
        </label>
        <fieldset>
          <legend className="label mb-4 text-mocha">Cover</legend>
          <div className="grid grid-cols-3 gap-4 sm:gap-8">
            {COVERS.map((option) => (
              <label key={option.id} className="group cursor-pointer text-center text-sm leading-snug">
                <input
                  type="radio"
                  name="cover"
                  className="sr-only"
                  checked={option.id === cover}
                  onChange={() => setCover(option.id)}
                />
                <CoverImage
                  cover={option}
                  title={name}
                  className="mb-3 w-full rounded-r-md rounded-l-xs shadow-md outline-offset-4 group-has-checked:outline-2 group-has-checked:outline-mocha group-has-focus-visible:outline-3"
                />
                {option.name}
              </label>
            ))}
          </div>
        </fieldset>
        {failed && (
          <p role="alert" className="text-center">
            That didn’t save. This browser may be out of space or in private mode.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onDelete && (
            <button type="button" className={`${quiet} mr-auto`} disabled={busy} onClick={() => attempt(onDelete)}>
              Delete
            </button>
          )}
          <button type="button" className={quiet} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className={main} disabled={busy}>
            {book ? "Save" : "Create"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
