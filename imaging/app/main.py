"""HTTP API for the image pipeline. Nothing is stored; photos stay in memory."""

import json

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from .pipeline import (
    FULL_FRAME,
    SURE_CONFIDENCE,
    ImageError,
    detect_page,
    encode_jpeg,
    encode_png,
    load_image,
    process,
)

MAX_UPLOAD = 25 * 1024 * 1024

app = FastAPI(title="Virtual Sketchbook imaging")


def _read(photo: UploadFile) -> np.ndarray:
    data = photo.file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "Photos can be up to 25 MB.")
    try:
        return load_image(data)
    except ImageError as exc:
        raise HTTPException(422, str(exc)) from exc


def _parse_corners(text: str | None) -> np.ndarray | None:
    if not text:
        return None
    try:
        corners = np.array(json.loads(text), np.float32)
    except (ValueError, TypeError, OverflowError) as exc:
        raise HTTPException(422, "corners must be JSON: four [x, y] pairs from 0 to 1.") from exc
    # Written so that NaN fails too.
    if corners.shape != (4, 2) or not ((corners >= 0) & (corners <= 1)).all():
        raise HTTPException(422, "corners must be four [x, y] pairs from 0 to 1.")
    return corners


@app.get("/health")
def health():
    return {"ok": True}


# Plain `def`, so FastAPI runs the heavy work in threads and stays responsive.
@app.post("/prepare")
def prepare(photo: UploadFile = File()):
    """Return the photo as an upright JPEG any browser can show (HEIC included), with the page
    corners in the X-Drawing-Info header. Corners sent to /process refer to this JPEG."""
    img = _read(photo)
    found = detect_page(img)
    if not found.found:
        status = "not_found"
    else:
        status = "found" if found.confidence >= SURE_CONFIDENCE else "check"
    info = {"status": status, "corners": (found.corners if found.found else FULL_FRAME).tolist()}
    return Response(
        encode_jpeg(img), media_type="image/jpeg", headers={"X-Drawing-Info": json.dumps(info)}
    )


@app.post("/process")
def process_photo(
    photo: UploadFile = File(),
    corners: str | None = Form(None),
    strength: float = Form(0.5, ge=0, le=1),
    whole_sheet: bool | None = Form(None),
):
    """Return the artwork as a transparent PNG, with details in the X-Drawing-Info header."""
    img = _read(photo)
    try:
        result = process(img, _parse_corners(corners), strength, whole_sheet)
    except ImageError as exc:
        raise HTTPException(422, str(exc)) from exc
    info = {
        "width": result.image.shape[1],
        "height": result.image.shape[0],
        "box": result.box,
        "corners": result.corners.tolist(),
        "confidence": result.confidence,
        "paper_share": result.paper_share,
        "whole_sheet": result.whole_sheet,
        "warnings": result.warnings,
    }
    return Response(
        encode_png(result.image),
        media_type="image/png",
        headers={"X-Drawing-Info": json.dumps(info)},
    )
