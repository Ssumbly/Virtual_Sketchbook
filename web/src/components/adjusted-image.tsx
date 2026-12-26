"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { type Adjustments, AdjustRenderer, decode } from "@/lib/adjust";
import type { Box, Stroke } from "@/lib/cleanup";

/** The drawing with its adjustments, redrawn live. */
export default function AdjustedImage({
  image,
  box,
  adjust,
  strokes,
  ghost,
  canvas,
  onError,
  ...rest
}: {
  image: Blob;
  box: Box;
  adjust: Adjustments;
  strokes: Stroke[];
  /** Show erased parts faintly. */
  ghost: boolean;
  canvas: RefObject<HTMLCanvasElement | null>;
  onError: (error: unknown) => void;
} & React.ComponentProps<"canvas">) {
  const renderer = useRef<AdjustRenderer>(null);
  const [loaded, setLoaded] = useState<Blob>();

  useEffect(() => {
    let current = true;
    decode(image)
      .then((bitmap) => {
        if (current) {
          renderer.current ??= new AdjustRenderer(canvas.current!);
          renderer.current.load(bitmap);
          setLoaded(image);
        }
        bitmap.close();
      })
      .catch((error) => current && onError(error));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only for a new image
  }, [image]);

  useEffect(() => {
    // While a new image loads, the old one stays up: its box no longer matches, so leave it be.
    if (loaded === image) renderer.current!.erase(strokes, box);
  }, [loaded, image, strokes, box]);

  useEffect(() => {
    if (loaded === image) renderer.current!.draw(adjust, ghost ? 0.25 : 0);
  }, [loaded, image, strokes, box, adjust, ghost]);

  return <canvas ref={canvas} role="img" aria-label="Your drawing with the paper removed" {...rest} />;
}
