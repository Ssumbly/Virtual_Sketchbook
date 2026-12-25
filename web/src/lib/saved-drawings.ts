import type { Adjustments } from "./adjust";
import type { Corners } from "./crop";

// Drawings are kept in this browser (IndexedDB) until accounts and storage exist.

export interface SavedDrawing {
  id: string;
  title: string;
  /** The finished page. */
  image: Blob;
  /** The original and every edit made to it, so all of them can be changed later. */
  photo: Blob;
  corners: Corners;
  turns: number;
  /** Before rotating and adjusting. Missing, like `adjust`, on drawings from before Adjust. */
  cutout?: Blob;
  adjust?: Adjustments;
  addedAt: number;
}

const STORE = "drawings";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("virtual-sketchbook", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function loadDrawings(): Promise<SavedDrawing[]> {
  const all = await run<SavedDrawing[]>("readonly", (store) => store.getAll());
  return all.sort((a, b) => a.addedAt - b.addedAt);
}

export const saveDrawing = (drawing: SavedDrawing) => run("readwrite", (store) => store.put(drawing));
export const removeDrawing = (id: string) => run("readwrite", (store) => store.delete(id));
