import assert from "node:assert/strict";
import { test } from "node:test";
import * as book from "./book-math.ts";

const SHEETS = 8;
const LEAVES = SHEETS + 2;
const curve = (i: number, turns: number[]) =>
  book.leafCurve(i, turns, new Float32Array((book.SEGMENTS + 1) * 2));
const at = (position: number): number[] => Array.from({ length: LEAVES }, (_, i) => (i < position ? 1 : 0));

/** Height of a curve at x, or null where it doesn't reach. */
function heightAt(c: Float32Array, x: number): number | null {
  for (let i = 0; i < c.length - 2; i += 2) {
    const [a, b] = [c[i], c[i + 2]];
    if ((a <= x && x <= b) || (b <= x && x <= a))
      return c[i + 1] + ((c[i + 3] - c[i + 1]) * (x - a)) / (b - a || 1);
  }
  return null;
}

test("resting leaves stack in order without touching, at every position", () => {
  for (let position = 0; position <= LEAVES; position++) {
    const turns = at(position);
    const curves = turns.map((_, i) => curve(i, turns));
    for (let i = 0; i + 1 < LEAVES; i++) {
      if (turns[i] !== turns[i + 1]) continue;
      for (const d of [0.3, 0.8, 1.5, 2.5, 2.9]) {
        const x = turns[i] ? -d : d;
        const [a, b] = [heightAt(curves[i], x)!, heightAt(curves[i + 1], x)!];
        const gap = turns[i] ? b - a : a - b;
        assert.ok(gap > book.SHEET_T * 0.8, `position ${position}, leaf ${i}, x ${x}: gap ${gap}`);
      }
    }
  }
});

test("a turning sheet never dips below the table or stretches", () => {
  for (let t = 0; t <= 1; t += 0.02) {
    const turns = at(3);
    turns[3] = t;
    const c = curve(3, turns);
    let length = 0;
    for (let i = 0; i < c.length; i += 2) {
      assert.ok(c[i + 1] >= -1e-6, `z ${c[i + 1]} at turn ${t}`);
      if (i) length += Math.hypot(c[i] - c[i - 2], c[i + 1] - c[i - 1]);
    }
    assert.ok(Math.abs(length - book.PAGE_W) < 0.12, `length ${length} at turn ${t}`);
  }
});

test("a turning sheet bends", () => {
  const turns = at(3);
  turns[3] = 0.5;
  const c = curve(3, turns);
  const mid = c.length / 2 - 1 - ((c.length / 2 - 1) % 2);
  const end = c.length - 2;
  const cross = (c[mid] - c[0]) * (c[end + 1] - c[1]) - (c[mid + 1] - c[1]) * (c[end] - c[0]);
  assert.ok(Math.abs(cross) > 0.3, `bend ${cross}`);
});

test("rapid presses and reversals settle, with leaves always in order", () => {
  const turns = at(0);
  const targets = [6, 2, LEAVES, 0, 5];
  for (const [n, target] of targets.entries()) {
    const last = n === targets.length - 1;
    for (let frame = 0; frame < (last ? 1000 : 40); frame++) {
      book.stepTurns(turns, target, 1 / 60);
      for (let i = 1; i < LEAVES; i++) assert.ok(turns[i - 1] >= turns[i], `${turns}`);
    }
  }
  assert.deepEqual(turns, at(5));
  assert.equal(book.stepTurns(turns, 5, 1 / 60), false);
});

test("page numbers", () => {
  assert.deepEqual(book.visiblePages(0, SHEETS), [null, null]);
  assert.deepEqual(book.visiblePages(1, SHEETS), [null, 1]);
  assert.deepEqual(book.visiblePages(2, SHEETS), [2, 3]);
  assert.deepEqual(book.visiblePages(SHEETS + 1, SHEETS), [16, null]);
  assert.deepEqual(book.visiblePages(SHEETS + 2, SHEETS), [null, null]);
});
