import assert from "node:assert/strict";
import { test } from "node:test";
import { balance } from "./balance.ts";

type Pixel = [number, number, number, number];
const image = (...parts: [Pixel, number][]) =>
  new Uint8ClampedArray(parts.flatMap(([pixel, count]) => Array.from({ length: count }, () => pixel).flat()));
const CLEAR: Pixel = [0, 0, 0, 0];
const NOTHING = { exposure: 0, blackPoint: 0, contrast: 0, vibrance: 0 };

test("a strong ink drawing is left alone", () => {
  assert.deepEqual(balance(image([CLEAR, 900], [[10, 10, 10, 255], 100]), false), NOTHING);
});

test("faint pencil is deepened, and the fainter it is the more", () => {
  const faint = balance(image([CLEAR, 900], [[0, 0, 0, 90], 100]), false);
  const medium = balance(image([CLEAR, 900], [[0, 0, 0, 200], 100]), false);
  assert.ok(faint.blackPoint > medium.blackPoint && medium.blackPoint > 0);
  assert.ok(faint.contrast > 0);
  assert.equal(faint.vibrance, 0);
});

test("dull color is lifted; vivid color is not", () => {
  assert.ok(balance(image([[150, 110, 100, 255], 100]), false).vibrance > 0);
  assert.equal(balance(image([[250, 20, 20, 255], 100]), false).vibrance, 0);
});

test("a dim sheet is brightened", () => {
  const dim = balance(image([[150, 150, 150, 255], 900], [[20, 20, 20, 255], 100]), true);
  assert.ok(dim.exposure > 0);
  const bright = balance(image([[250, 250, 250, 255], 900], [[5, 5, 5, 255], 100]), true);
  assert.deepEqual(bright, NOTHING);
});

test("a blank or fully erased drawing changes nothing", () => {
  assert.deepEqual(balance(image([CLEAR, 1000]), false), NOTHING);
});
