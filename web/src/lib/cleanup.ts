import type { Corners, Point } from "./crop.ts";

/** Part of the flattened page, from 0 to 1: left, top, right, bottom. */
export type Box = [number, number, number, number];

/**
 * One brush stroke. Points and size are measured on the flattened page rather than on the
 * cut-out, which is trimmed differently each time the paper is removed.
 */
export interface Stroke {
  mode: "erase" | "restore";
  /** Brush width as a share of the page's width. */
  size: number;
  points: Point[];
}

export interface CutOptions {
  /** How much faint detail counts as paper, from 0 to 1. */
  strength: number;
  /** Undefined until the person chooses: the imaging service decides. */
  wholeSheet?: boolean;
}

export const DEFAULT_CUT: CutOptions = { strength: 0.5 };

/** Paint strokes in order on a canvas: opaque where the drawing stays, clear where it's erased. */
export function paintMask(canvas: HTMLCanvasElement, strokes: Stroke[], box: Box) {
  const ctx = canvas.getContext("2d")!;
  const pageW = canvas.width / (box[2] - box[0]);
  const pageH = canvas.height / (box[3] - box[1]);
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = ctx.strokeStyle = "#fff";
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const { mode, size, points } of strokes) {
    ctx.globalCompositeOperation = mode === "erase" ? "destination-out" : "source-over";
    ctx.lineWidth = size * pageW;
    ctx.beginPath();
    points.forEach(([x, y], i) => {
      const [px, py] = [(x - box[0]) * pageW, (y - box[1]) * pageH];
      if (i === 0) ctx.moveTo(px, py);
      ctx.lineTo(px + (i ? 0 : 0.01), py); // a line of no length isn't drawn, and a tap should leave a dot
    });
    ctx.stroke();
  }
}

type Matrix = [number, number, number, number, number, number, number, number, number];

/** The perspective transform that takes the flat page (0 to 1) to its corners on the photo. */
function pageToPhoto([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]: Corners): Matrix {
  const [dx1, dx2, sx] = [x1 - x2, x3 - x2, x0 - x1 + x2 - x3];
  const [dy1, dy2, sy] = [y1 - y2, y3 - y2, y0 - y1 + y2 - y3];
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den;
  const h = (dx1 * sy - sx * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}

/** The inverse, up to a scale that doesn't matter here. */
function invert([a, b, c, d, e, f, g, h, i]: Matrix): Matrix {
  return [
    e * i - f * h, c * h - b * i, b * f - c * e,
    f * g - d * i, a * i - c * g, c * d - a * f,
    d * h - e * g, b * g - a * h, a * e - b * d,
  ];
}

function apply([a, b, c, d, e, f, g, h, i]: Matrix, [x, y]: Point): Point {
  const w = g * x + h * y + i;
  return [(a * x + b * y + c) / w, (d * x + e * y + f) / w];
}

const width = ([a, b, c, d]: Corners) =>
  Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - d[0], c[1] - d[1]);

/** Keep strokes over the same parts of the photo after its corners have moved. */
export function moveStrokes(strokes: Stroke[], from: Corners, to: Corners): Stroke[] {
  const forward = pageToPhoto(from);
  const back = invert(pageToPhoto(to));
  const scale = width(from) / width(to);
  return strokes.map((stroke) => ({
    ...stroke,
    size: stroke.size * scale,
    points: stroke.points.map((point) => apply(back, apply(forward, point))),
  }));
}
