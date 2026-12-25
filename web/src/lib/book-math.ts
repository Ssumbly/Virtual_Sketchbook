// Shape and motion of the book, with no rendering. The open book lies in the x/y plane with the
// spine along y at x = 0, and z points up at the reader.
//
// "Leaves" are everything that turns: leaf 0 is the front cover, then the sheets of paper, then
// the back cover. Each has a turn from 0 (lying on the right) to 1 (lying on the left).

export const PAGE_W = 3;
export const PAGE_H = 4;
export const SHEET_T = 0.012;
export const COVER_T = 0.05;
export const COVER_LIP = 0.07; // how far the covers stick out past the paper
export const SEGMENTS = 36;

const TURN_SECONDS = 0.95;
const GAP = 0.13; // how far ahead the next leaf stays when several turn at once
const TIP_LAG = 0.42; // how much the outer edge trails the spine: the bend

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Distance between the two cover hinges, i.e. the width of the spine. */
export const spineWidth = (sheets: number) => sheets * SHEET_T + COVER_T;

/**
 * Move every leaf toward `position` (how many leaves should be turned). Leaves set off one after
 * another, so pages never pass through each other. Returns true while anything is moving.
 */
export function stepTurns(turns: number[], position: number, dt: number): boolean {
  const before = turns.slice();
  const delta = dt / TURN_SECONDS;
  for (let i = 0; i < turns.length; i++) {
    if (i >= position || turns[i] === 1) continue;
    const limit = i === 0 || turns[i - 1] === 1 ? 1 : turns[i - 1] - GAP;
    turns[i] = Math.max(turns[i], Math.min(turns[i] + delta, limit, 1));
  }
  for (let i = turns.length - 1; i >= 0; i--) {
    if (i < position || turns[i] === 0) continue;
    const limit = i === turns.length - 1 || turns[i + 1] === 0 ? 0 : turns[i + 1] + GAP;
    turns[i] = Math.min(turns[i], Math.max(turns[i] - delta, limit, 0));
  }
  return turns.some((t, i) => t !== before[i]);
}

/** Carry a half-finished flip over to a book with a different number of leaves. */
export function resizeTurns(turns: number[], leaves: number): number[] {
  if (!turns.length) return new Array(leaves).fill(0);
  const backCover = turns[turns.length - 1];
  return Array.from({ length: leaves }, (_, i) =>
    i === leaves - 1 ? backCover : i < turns.length - 1 ? turns[i] : backCover,
  );
}

/** Brightness of a page at a distance from the spine (0 to 1): light falls off into the binding. */
export const bindingShade = (u: number) => 1 - 0.3 * Math.exp(-u / 0.035) - 0.16 * Math.exp(-u / 0.12);

export interface Spine {
  angle: number;
  /** Hinge of the back cover and of the front cover, as [x, z]. */
  back: [number, number];
  front: [number, number];
}

/** How far round a leaf is (0 to 1) at a distance `u` from the spine; the outer edge trails. */
const bend = (turn: number, u: number) => ease(clamp01(turn * (1 + TIP_LAG) - TIP_LAG * u));

// Covers are stiff, so one can't bend out of a page's way. The front cover keeps up with the
// leading part of the pages behind it, and the back cover waits for their trailing edge.
const frontCover = (turns: number[]) => bend(turns[0], 0);
const backCover = (turns: number[]) => bend(turns[turns.length - 1], 1);

/** The spine stands upright when the book is closed and lies flat when it is open. */
export function spineAt(turns: number[]): Spine {
  const width = spineWidth(turns.length - 2);
  const angle = (Math.PI / 2) * (1 + frontCover(turns) + backCover(turns));
  const x = (Math.cos(angle) * width) / 2;
  const z = (Math.sin(angle) * width) / 2;
  const lift = Math.abs(z);
  return { angle, back: [-x, lift - z], front: [x, lift + z] };
}

/** Slide the book sideways so that it is centered when closed as well as open. */
export const centerShift = (turns: number[]) =>
  (PAGE_W / 2) * (backCover(turns) - (1 - frontCover(turns)));

/** Points along a leaf from spine to outer edge, as [x0, z0, x1, z1, ...]. */
export function leafCurve(index: number, turns: number[], out: Float32Array): Float32Array {
  const spine = spineAt(turns);
  const sheets = turns.length - 2;
  const turn = turns[index];

  if (index === 0 || index === turns.length - 1) {
    const [x, z] = index === 0 ? spine.front : spine.back;
    const angle = Math.PI * (index === 0 ? frontCover(turns) : backCover(turns));
    for (let i = 0; i <= SEGMENTS; i++) {
      const s = (i / SEGMENTS) * (PAGE_W + COVER_LIP);
      out[i * 2] = x + Math.cos(angle) * s;
      out[i * 2 + 1] = z + Math.sin(angle) * s;
    }
    return out;
  }

  const sheet = index - 1;
  // Resting height on top of the sheets below it, on either side.
  const onRight = COVER_T / 2 + (sheets - sheet - 0.5) * SHEET_T;
  const onLeft = COVER_T / 2 + (sheet + 0.5) * SHEET_T;
  // Sheets are bound across the width of the spine, so in an open book they curve up out of the
  // gutter to their resting height. In a closed book there is nothing left to climb.
  const along = onRight / spineWidth(sheets);
  const inside = COVER_T / 2; // glued to the inner face of the spine, not its middle
  let x = lerp(spine.back[0], spine.front[0], along) + Math.sin(spine.angle) * inside;
  let z = lerp(spine.back[1], spine.front[1], along) - Math.cos(spine.angle) * inside;
  const climb = lerp(onRight, onLeft, ease(turn)) - z;
  out[0] = x;
  out[1] = z;
  let previous = 0;
  for (let i = 1; i <= SEGMENTS; i++) {
    const u = (i / SEGMENTS) ** 1.6; // more points near the spine, where it curves most
    const middle = (u + previous) / 2;
    const angle = Math.PI * bend(turn, middle);
    x += Math.cos(angle) * (u - previous) * PAGE_W;
    z += Math.sin(angle) * (u - previous) * PAGE_W;
    out[i * 2] = x;
    out[i * 2 + 1] = z + climb * (1 - Math.exp(-u / 0.045));
    previous = u;
  }
  return out;
}

/** The position that shows a page. Page numbers start at 1. */
export const positionOf = (page: number) => Math.floor(page / 2) + 1;

/** What a reader sees with `position` leaves turned. Page numbers start at 1; null is a cover. */
export function visiblePages(position: number, sheets: number): [number | null, number | null] {
  const left = position >= 2 && position <= sheets + 1 ? 2 * position - 2 : null;
  const right = position >= 1 && position <= sheets ? 2 * position - 1 : null;
  return [left, right];
}
