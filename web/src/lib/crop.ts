/** A point on the photo, from 0 to 1 across and down. */
export type Point = [number, number];
/** Clockwise from the page's top-left corner. */
export type Corners = [Point, Point, Point, Point];

export const FULL_PHOTO: Corners = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** True if the corners outline a page: no crossed sides, no dents, and not a sliver. */
export function isUsable(corners: Corners): boolean {
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [corners[i], corners[(i + 1) % 4], corners[(i + 2) % 4]];
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (turn < 0.002) return false;
    area += (a[0] * b[1] - b[0] * a[1]) / 2;
  }
  return area > 0.02;
}

export function moveCorner(corners: Corners, index: number, x: number, y: number): Corners {
  const point: Point = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
  return corners.map((corner, i) => (i === index ? point : corner)) as Corners;
}
