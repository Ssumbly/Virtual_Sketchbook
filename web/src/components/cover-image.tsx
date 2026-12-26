"use client";

import { useEffect, useRef } from "react";
import { coverFront } from "@/lib/cover-art";
import type { Cover } from "@/lib/covers";

/** The front of a sketchbook, drawn just as it is on the 3D book. */
export default function CoverImage({ cover, title, className }: { cover: Cover; title: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const { width, height } = canvas.current!;
    const ctx = canvas.current!.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(coverFront(cover, title), 0, 0, width, height);
  }, [cover, title]);
  return (
    <canvas ref={canvas} width={450} height={600} aria-hidden className={className} style={{ background: cover.color }} />
  );
}
