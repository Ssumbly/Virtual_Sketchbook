import assert from "node:assert/strict";
import { test } from "node:test";
import { FULL_PHOTO, isUsable, moveCorner } from "./crop.ts";

test("accepts pages, including tilted ones", () => {
  assert.ok(isUsable(FULL_PHOTO));
  assert.ok(isUsable([[0.2, 0.1], [0.9, 0.25], [0.8, 0.9], [0.05, 0.7]]));
});

test("rejects crossed, dented and flat shapes", () => {
  assert.ok(!isUsable([[1, 0], [0, 0], [1, 1], [0, 1]]));
  assert.ok(!isUsable([[0, 0], [1, 0], [0.3, 0.3], [0, 1]]));
  assert.ok(!isUsable([[0, 0.5], [1, 0.5], [1, 0.501], [0, 0.501]]));
});

test("corners stay on the photo", () => {
  assert.deepEqual(moveCorner(FULL_PHOTO, 2, 1.4, -0.2)[2], [1, 0]);
  assert.deepEqual(FULL_PHOTO[2], [1, 1]);
});
