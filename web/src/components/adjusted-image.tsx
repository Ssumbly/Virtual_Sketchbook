"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { type Adjustments, AdjustRenderer } from "@/lib/adjust";

/** The drawing with its adjustments, redrawn live. */
export default function AdjustedImage({
  image,
  adjust,
  canvas,
  onReady,
  onError,
  ...rest
}: {
  image: Blob;
  adjust: Adjustments;
  canvas: RefObject<HTMLCanvasElement | null>;
  /** Whether the canvas holds the drawing, and so can be saved. */
  onReady: (ready: boolean) => void;
  onError: (error: unknown) => void;
} & React.ComponentProps<"canvas">) {
  const renderer = useRef<AdjustRenderer>(null);
  const [loaded, setLoaded] = useState<Blob>();

  useEffect(() => {
    let current = true;
    createImageBitmap(image, { premultiplyAlpha: "premultiply" })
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
      onReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only for a new image
  }, [image]);

  useEffect(() => {
    if (!loaded) return;
    renderer.current!.draw(adjust);
    onReady(true);
  }, [loaded, adjust, onReady]);

  return <canvas ref={canvas} role="img" aria-label="Your drawing with the paper removed" {...rest} />;
}
