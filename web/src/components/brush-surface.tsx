"use client";

import { type RefObject, useRef, useState } from "react";
import type { Box, Stroke } from "@/lib/cleanup";
import type { Point } from "@/lib/crop";
import type { Brush } from "./cleanup-controls";

/** Lies over the preview page and turns drags into brush strokes. */
export default function BrushSurface({
  canvas,
  turns,
  box,
  brush,
  onStart,
  onStroke,
}: {
  canvas: RefObject<HTMLCanvasElement | null>;
  turns: number;
  box: Box;
  brush: Brush;
  /** A new stroke begins. */
  onStart: (stroke: Stroke) => void;
  /** The stroke so far. */
  onStroke: (stroke: Stroke) => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const stroke = useRef<Stroke | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number; size: number } | null>(null);

  /** Where the pointer is on the flattened page, allowing for rotation and the canvas's fit. */
  const locate = (event: { clientX: number; clientY: number }) => {
    const el = canvas.current!;
    const rect = el.getBoundingClientRect();
    const scale = Math.min(el.offsetWidth / el.width, el.offsetHeight / el.height);
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const [x, y] = [[dx, dy], [dy, -dx], [-dx, -dy], [-dy, dx]][turns % 4];
    const u = x / scale / el.width + 0.5;
    const v = y / scale / el.height + 0.5;
    const point: Point = [box[0] + u * (box[2] - box[0]), box[1] + v * (box[3] - box[1])];
    return { point, pageWidth: (el.width * scale) / (box[2] - box[0]) };
  };

  const showCursor = (event: React.PointerEvent, pageWidth: number) => {
    const rect = surface.current!.getBoundingClientRect();
    setCursor({ x: event.clientX - rect.left, y: event.clientY - rect.top, size: brush.size * pageWidth });
  };

  return (
    <div
      ref={surface}
      className="absolute inset-0 cursor-none touch-none overflow-hidden"
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const { point, pageWidth } = locate(event);
        showCursor(event, pageWidth);
        stroke.current = { ...brush, points: [point] };
        onStart(stroke.current);
      }}
      onPointerMove={(event) => {
        if (!event.isPrimary) return;
        showCursor(event, locate(event).pageWidth);
        if (!stroke.current) return;
        const moves = event.nativeEvent.getCoalescedEvents?.() ?? [];
        const points = (moves.length ? moves : [event]).map((move) => locate(move).point);
        stroke.current = { ...stroke.current, points: [...stroke.current.points, ...points] };
        onStroke(stroke.current);
      }}
      onLostPointerCapture={() => (stroke.current = null)}
      onPointerLeave={() => setCursor(null)}
    >
      {cursor && (
        <div
          aria-hidden
          className="pointer-events-none absolute -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1.5px_#3a2a20]"
          style={{ left: cursor.x, top: cursor.y, width: cursor.size, height: cursor.size }}
        />
      )}
    </div>
  );
}
