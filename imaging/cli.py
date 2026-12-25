"""Run the pipeline on a folder of photos and save side-by-side sheets to look at.

    python cli.py                     # ../samples -> ../samples/output
    python cli.py --synthetic         # generated test photos instead
"""

import argparse
import time
from pathlib import Path

import cv2
import numpy as np

from app.pipeline import ImageError, encode_png, load_image, process

ROOT = Path(__file__).resolve().parent.parent
EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}
CREAM = np.array([244, 236, 216], np.float32)


def on_page(rgba: np.ndarray) -> np.ndarray:
    alpha = rgba[..., 3:].astype(np.float32) / 255
    return (rgba[..., :3] * alpha + CREAM * (1 - alpha)).astype(np.uint8)


def fit_height(img: np.ndarray, height: int = 900) -> np.ndarray:
    width = max(1, round(img.shape[1] * height / img.shape[0]))
    return cv2.resize(img, (width, height), interpolation=cv2.INTER_AREA)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, nargs="?", default=ROOT / "samples")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--strength", type=float, default=0.5)
    parser.add_argument("--synthetic", action="store_true")
    args = parser.parse_args()
    out = args.out or args.folder / "output"
    out.mkdir(parents=True, exist_ok=True)

    if args.synthetic:
        from tests.synthetic import cases

        photos = {name: fake.photo for name, fake in cases().items()}
    else:
        photos = {p.name: p for p in sorted(args.folder.iterdir()) if p.suffix.lower() in EXTENSIONS}
    if not photos:
        print(f"No photos in {args.folder}")

    for name, photo in photos.items():
        try:
            img = load_image(photo.read_bytes()) if isinstance(photo, Path) else photo
            start = time.perf_counter()
            result = process(img, strength=args.strength)
            took = time.perf_counter() - start
        except ImageError as exc:
            print(f"{name}: {exc}")
            continue
        marked = img.copy()
        points = np.int32(result.corners * [img.shape[1], img.shape[0]])
        cv2.polylines(marked, [points], True, (255, 0, 120), max(3, max(img.shape) // 250))
        sheet = np.hstack([fit_height(marked), fit_height(on_page(result.image))])
        (out / f"{name}.cutout.png").write_bytes(encode_png(result.image))
        cv2.imencode(".jpg", sheet[..., ::-1])[1].tofile(out / f"{name}.compare.jpg")
        print(
            f"{name}: {took:.1f}s confidence={result.confidence:.2f} paper={result.paper_share}"
            f" whole_sheet={result.whole_sheet} {' '.join(result.warnings)}"
        )


if __name__ == "__main__":
    main()
