import type { Adjustments } from "./adjust";
import type { Box, CutOptions, Stroke } from "./cleanup";
import { type Cover, coverOf } from "./covers";
import type { Corners } from "./crop";

// Sketchbooks and their drawings are kept in this browser (IndexedDB) until accounts and storage exist.

export interface SavedDrawing {
  id: string;
  /** The sketchbook it's in. */
  book: string;
  title: string;
  /** The finished page. */
  image: Blob;
  /** The original and every edit made to it, so all of them can be changed later. */
  photo: Blob;
  corners: Corners;
  turns: number;
  // The rest is missing on drawings saved by earlier versions.
  adjust?: Adjustments;
  strokes?: Stroke[];
  /** How the paper was removed, and the result before rotating, adjusting and erasing. */
  options?: CutOptions;
  cutout?: Blob;
  box?: Box;
  wholeSheet?: boolean;
  addedAt: number;
}

export interface Book {
  id: string;
  title: string;
  cover: Cover["id"];
  createdAt: number;
}

/** Everyone starts with one sketchbook. It holds the demo pages, and any drawings from before there were several. */
export const FIRST_BOOK = "first";

function upgrade(db: IDBDatabase, transaction: IDBTransaction, from: number) {
  const drawings =
    from < 1 ? db.createObjectStore("drawings", { keyPath: "id" }) : transaction.objectStore("drawings");
  if (from >= 2) return;
  drawings.createIndex("book", "book");
  drawings.openCursor().onsuccess = (event) => {
    const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
    if (!cursor) return;
    cursor.update({ ...cursor.value, book: FIRST_BOOK });
    cursor.continue();
  };
  let cover: string | null = null;
  try {
    cover = localStorage.getItem("sketchbook-cover"); // where the choice was kept for the only book
  } catch {}
  const first: Book = { id: FIRST_BOOK, title: "Sketchbook", cover: coverOf(cover).id, createdAt: Date.now() };
  db.createObjectStore("books", { keyPath: "id" }).add(first);
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("virtual-sketchbook", 2);
    request.onupgradeneeded = (event) => upgrade(request.result, request.transaction!, event.oldVersion);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Everything `work` does succeeds or fails together. */
async function run<T>(
  mode: IDBTransactionMode,
  work: (books: IDBObjectStore, drawings: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(["books", "drawings"], mode);
      const request = work(transaction.objectStore("books"), transaction.objectStore("drawings"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function loadBooks(): Promise<Book[]> {
  const all = await run<Book[]>("readonly", (books) => books.getAll());
  return all.sort((a, b) => a.createdAt - b.createdAt);
}

export const loadBook = (id: string) => run<Book | undefined>("readonly", (books) => books.get(id));
export const saveBook = (book: Book) => run("readwrite", (books) => books.put(book));
export const countDrawings = (book: string) =>
  run("readonly", (_, drawings) => drawings.index("book").count(book));

/** Removes the drawings in it too. */
export const removeBook = (id: string) =>
  run("readwrite", (books, drawings) => {
    drawings.index("book").openCursor(id).onsuccess = (event) => {
      const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
      cursor?.delete();
      cursor?.continue();
    };
    return books.delete(id);
  });

export async function loadDrawings(book: string): Promise<SavedDrawing[]> {
  const all = await run<SavedDrawing[]>("readonly", (_, drawings) => drawings.index("book").getAll(book));
  return all.sort((a, b) => a.addedAt - b.addedAt);
}

export const saveDrawing = (drawing: SavedDrawing) => run("readwrite", (_, drawings) => drawings.put(drawing));
export const removeDrawing = (id: string) => run("readwrite", (_, drawings) => drawings.delete(id));
