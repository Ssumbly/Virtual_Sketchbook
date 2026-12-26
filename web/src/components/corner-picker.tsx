"use client";

import { useRef, useState } from "react";
import { type Corners, isUsable, moveCorner } from "@/lib/crop";

const NAMES = ["Top left", "Top right", "Bottom right", "Bottom left"];
const LOUPE = 128;
const ZOOM = 2.5;

/** The photo with four corners to drag. A magnifier shows what is under the finger. */
export default function CornerPicker({
  src,
  corners,
  onChange,
}: {
  src: string;
  corners: Corners;
  onChange: (corners: Corners) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const grab = useRef({ dx: 0, dy: 0 });
  const [active, setActive] = useState<number | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const down = (index: number) => (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    const box = frame.current!.getBoundingClientRect();
    const [x, y] = corners[index];
    // Keep the distance between finger and corner, so grabbing one doesn't make it jump.
    grab.current = { dx: box.left + x * box.width - event.clientX, dy: box.top + y * box.height - event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSize({ width: box.width, height: box.height });
    setActive(index);
  };

  const move = (index: number) => (event: React.PointerEvent) => {
    if (active !== index) return;
    const box = frame.current!.getBoundingClientRect();
    const x = (event.clientX + grab.current.dx - box.left) / box.width;
    const y = (event.clientY + grab.current.dy - box.top) / box.height;
    onChange(moveCorner(corners, index, x, y));
  };

  const nudge = (index: number) => (event: React.KeyboardEvent) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!way) return;
    event.preventDefault();
    const box = frame.current!.getBoundingClientRect();
    const pixels = event.shiftKey ? 10 : 1;
    const [x, y] = corners[index];
    onChange(moveCorner(corners, index, x + (way[0] * pixels) / box.width, y + (way[1] * pixels) / box.height));
  };

  const outline = corners.map(([x, y]) => `${x},${y}`).join(" ");
  const point = active === null ? null : corners[active];
  const above = point && point[1] * size.height > LOUPE + 40;

  return (
    <div ref={frame} className="relative w-fit select-none">
      {/* A blob URL of any size: next/image has nothing to add. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Your photo" draggable={false} className="block max-h-[calc(100dvh-15rem)] max-w-full" />
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full overflow-visible">
        <path d={`M0,0H1V1H0Z M${outline}Z`} fillRule="evenodd" fill="#3a2a20" fillOpacity={0.55} />
        {/* A dark line on a light one shows up on any photo. */}
        <polygon points={outline} fill="none" stroke="#fbf6ec" strokeWidth={5} vectorEffect="non-scaling-stroke" />
        <polygon
          points={outline}
          fill="none"
          stroke={isUsable(corners) ? "#7b573f" : "#d0342c"}
          strokeWidth={2.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {corners.map(([x, y], i) => (
        <button
          key={i}
          type="button"
          aria-label={`${NAMES[i]} corner. Drag, or use the arrow keys.`}
          className="group absolute grid size-12 -translate-1/2 cursor-grab touch-none place-items-center rounded-full outline-none active:cursor-grabbing"
          style={{ left: `${x * 100}%`, top: `${y * 100}%`, zIndex: active === i ? 2 : 1 }}
          onPointerDown={down(i)}
          onPointerMove={move(i)}
          onLostPointerCapture={() => setActive(null)}
          onKeyDown={nudge(i)}
        >
          <span className="size-5 rounded-full border-3 border-[#f1e7d8] bg-mocha shadow-md group-focus-visible:ring-4 group-focus-visible:ring-white" />
        </button>
      ))}
      {point && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-10 -translate-x-1/2 overflow-hidden rounded-full border-3 border-white bg-ink shadow-lg"
          style={{
            width: LOUPE,
            height: LOUPE,
            left: Math.min(size.width - LOUPE / 2, Math.max(LOUPE / 2, point[0] * size.width)),
            top: point[1] * size.height + (above ? -LOUPE - 32 : 32),
          }}
        >
          <svg className="size-full" viewBox={`${-LOUPE / 2} ${-LOUPE / 2} ${LOUPE} ${LOUPE}`}>
            <g transform={`scale(${ZOOM}) translate(${-point[0] * size.width} ${-point[1] * size.height})`}>
              <image href={src} width={size.width} height={size.height} preserveAspectRatio="none" />
              <polygon
                points={corners.map(([x, y]) => `${x * size.width},${y * size.height}`).join(" ")}
                fill="none"
                stroke="#7b573f"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          </svg>
        </div>
      )}
    </div>
  );
}
