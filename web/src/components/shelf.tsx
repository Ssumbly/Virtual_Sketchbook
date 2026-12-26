"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { coverOf } from "@/lib/covers";
import { demoDrawings } from "@/lib/drawings";
import { type Book, countDrawings, FIRST_BOOK, loadBooks, saveBook } from "@/lib/library";
import BookDialog from "./book-dialog";
import CoverImage from "./cover-image";

const label = (count: number) => (count === 0 ? "Empty" : `${count} drawing${count === 1 ? "" : "s"}`);

export default function Shelf() {
  const router = useRouter();
  const [books, setBooks] = useState<(Book & { count: number })[]>();
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let current = true;
    loadBooks()
      .then((all) =>
        Promise.all(
          all.map(async (book) => ({
            ...book,
            count: (await countDrawings(book.id)) + (book.id === FIRST_BOOK ? demoDrawings.length : 0),
          })),
        ),
      )
      .then(
        (all) => current && setBooks(all),
        (error) => {
          console.error("Couldn't load the sketchbooks", error);
          if (current) setFailed(true);
        },
      );
    return () => {
      current = false;
    };
  }, []);

  if (failed)
    return (
      <p role="alert" className="mx-auto max-w-prose text-center leading-loose">
        Your sketchbooks couldn’t be opened. This browser may be blocking storage, as some do in private windows.
      </p>
    );

  return (
    <>
      <ul className="shelf flex flex-wrap justify-center gap-x-8 sm:gap-x-16" aria-label="Your sketchbooks">
        {books?.map((book) => (
          <li key={book.id}>
            <Link href={`/book/${book.id}`} className="block pt-10">
              <span className="book block">
                <span aria-hidden className="pages" />
                <CoverImage cover={coverOf(book.cover)} title={book.title} className="front" />
              </span>
              <span className="mt-13 line-clamp-2 text-center leading-snug tracking-[0.1em] wrap-anywhere">
                {book.title}
              </span>
              <span className="label mt-1.5 block text-center text-mocha">{label(book.count)}</span>
            </Link>
          </li>
        ))}
        {books && (
          <li>
            <button type="button" onClick={() => setAdding(true)} className="group block w-full cursor-pointer pt-10">
              <span className="grid aspect-3/4 w-full place-items-center rounded-t-sm border border-b-0 border-dashed border-mocha/50 text-4xl font-extralight text-mocha transition-colors group-hover:bg-mocha/10">
                <span aria-hidden>+</span>
              </span>
              <span className="-mx-4 mt-13 block text-center leading-snug tracking-[0.1em] whitespace-nowrap">New sketchbook</span>
            </button>
          </li>
        )}
      </ul>
      {adding && (
        <BookDialog
          onSave={async (details) => {
            const book = { id: crypto.randomUUID(), createdAt: Date.now(), ...details };
            await saveBook(book);
            setAdding(false); // the shelf stays alive behind the next page, and so would the dialog
            router.push(`/book/${book.id}`);
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}
