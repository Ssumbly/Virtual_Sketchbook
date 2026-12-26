import assert from "node:assert/strict";
import { test } from "node:test";
import { moveStrokes, type Stroke } from "./cleanup.ts";
import { type Corners, FULL_PHOTO } from "./crop.ts";

const TILTED: Corners = [[0.1, 0.15], [0.93, 0.1], [0.99, 0.95], [0.05, 0.9]];
const stroke = (...points: [number, number][]): Stroke[] => [{ mode: "erase", size: 0.05, points }];
const near = (a: number[], b: number[]) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} is not ${b}`));

test("strokes at the corners of a page land on its corners in the photo", () => {
  const [moved] = moveStrokes(stroke([0, 0], [1, 0], [1, 1], [0, 1]), TILTED, FULL_PHOTO);
  moved.points.forEach((point, i) => near(point, TILTED[i]));
});

test("strokes come back unchanged when the corners do", () => {
  const start = stroke([0.2, 0.3], [0.7, 0.9]);
  const [there] = moveStrokes(start, TILTED, FULL_PHOTO);
  const [back] = moveStrokes([there], FULL_PHOTO, TILTED);
  back.points.forEach((point, i) => near(point, start[0].points[i]));
  near([back.size], [0.05]);
});

test("the brush keeps its size on the photo when the page is cropped tighter", () => {
  const half: Corners = [[0, 0], [0.5, 0], [0.5, 1], [0, 1]];
  const [moved] = moveStrokes(stroke([0.25, 0.5]), FULL_PHOTO, half);
  near(moved.points[0], [0.5, 0.5]);
  near([moved.size], [0.1]);
});
