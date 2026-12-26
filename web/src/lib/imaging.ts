import type { Box, CutOptions } from "./cleanup";
import type { Corners } from "./crop";

const MAX_UPLOAD = 25 * 1024 * 1024; // same limit as the imaging service

export interface Prepared {
  photo: Blob;
  corners: Corners;
  status: "found" | "check" | "not_found";
}

export interface CutOut {
  image: Blob;
  /** Which part of the page the image shows. */
  box: Box;
  wholeSheet: boolean;
  warnings: string[];
}

/** Its message is written for the person using the site. */
export class ImagingError extends Error {}

async function send(action: "prepare" | "process", form: FormData, signal: AbortSignal) {
  let reply: Response;
  try {
    reply = await fetch(`/api/imaging/${action}`, { method: "POST", body: form, signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ImagingError("Couldn't reach the site. Check your connection and try again.");
  }
  const info = reply.headers.get("X-Drawing-Info");
  if (reply.ok && info) return { blob: await reply.blob(), info: JSON.parse(info) };
  if (reply.status === 413 || reply.status === 422) {
    const detail = (await reply.json().catch(() => null))?.detail;
    if (typeof detail === "string") throw new ImagingError(detail);
  }
  throw new ImagingError("The photo service isn't responding. Make sure it's running, then try again.");
}

/** Get an upright copy the browser can show, with the page's corners. */
export async function prepare(file: Blob, signal: AbortSignal): Promise<Prepared> {
  if (file.size > MAX_UPLOAD) throw new ImagingError("Photos can be up to 25 MB.");
  const form = new FormData();
  form.append("photo", file);
  const { blob, info } = await send("prepare", form, signal);
  return { photo: blob, corners: info.corners, status: info.status };
}

export async function cutOut(
  photo: Blob,
  corners: Corners,
  { strength, wholeSheet }: CutOptions,
  signal: AbortSignal,
): Promise<CutOut> {
  const form = new FormData();
  form.append("photo", photo, "photo.jpg");
  form.append("corners", JSON.stringify(corners));
  form.append("strength", `${strength}`);
  if (wholeSheet !== undefined) form.append("whole_sheet", `${wholeSheet}`);
  const { blob, info } = await send("process", form, signal);
  return { image: blob, box: info.box, wholeSheet: info.whole_sheet, warnings: info.warnings };
}

const MAX_SIDE = 1800; // plenty for a page in the book

/** Shrink a drawing to the size the book needs, and turn it by quarter turns. */
export async function finish(image: Blob | ImageBitmap, turns = 0): Promise<Blob> {
  const bitmap = image instanceof Blob ? await createImageBitmap(image) : image;
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const [w, h] = [Math.round(bitmap.width * scale), Math.round(bitmap.height * scale)];
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = turns % 2 ? [h, w] : [w, h];
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Encoding failed"))), "image/webp", 0.93),
  );
}
