"""Turn a photo of a drawing into a transparent cut-out of just the artwork.

Stages: load -> detect_page -> warp_page -> estimate_paper -> cut_out -> crop.
Images are RGB uint8 unless a name says otherwise.
"""

from __future__ import annotations

import io
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image, ImageCms, ImageOps
from pillow_heif import register_heif_opener

register_heif_opener()

MAX_SIDE = 3000  # working resolution, long side
MAX_PIXELS = 100_000_000  # refuse decompression bombs
FORMATS = ("JPEG", "PNG", "WEBP", "HEIF")

DETECT_SIDE = 800
MIN_CONFIDENCE = 0.5  # below this, use the full photo and ask the user for corners
SURE_CONFIDENCE = 0.75  # below this, the page was found but the corners need a look
MIN_PAPER = 0.12  # below this share of bare paper, a cut-out isn't trustworthy

FULL_FRAME = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], np.float32)


class ImageError(ValueError):
    """The upload can't be used; the message is safe to show to the user."""


@dataclass
class Detection:
    corners: np.ndarray  # 4x2, 0..1 of the photo: top-left, top-right, bottom-right, bottom-left
    confidence: float

    @property
    def found(self) -> bool:
        return self.confidence >= MIN_CONFIDENCE


@dataclass
class Result:
    image: np.ndarray  # RGBA
    box: list[float]  # the part of the flattened page shown: left, top, right, bottom, 0..1
    corners: np.ndarray
    confidence: float
    paper_share: float | None  # None when the sheet was kept whole
    whole_sheet: bool
    warnings: list[str]


# --- Loading -----------------------------------------------------------------


def load_image(data: bytes) -> np.ndarray:
    """Decode an upload: upright, sRGB, on white, at most MAX_SIDE on the long side."""
    try:
        img = Image.open(io.BytesIO(data), formats=FORMATS)
        if img.width * img.height > MAX_PIXELS:
            raise ImageError("That photo is too large.")
        img.load()
    except ImageError:
        raise
    except Exception as exc:
        raise ImageError("That file isn't a readable JPEG, PNG, WebP or HEIC photo.") from exc

    icc = img.info.get("icc_profile")
    img = ImageOps.exif_transpose(img)
    img.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)

    if img.mode in ("RGBA", "LA", "PA") or "transparency" in img.info:
        rgba = img.convert("RGBA")
        img = Image.new("RGB", rgba.size, "white")
        img.paste(rgba, mask=rgba.getchannel("A"))
    elif icc and img.mode == "RGB":
        # iPhone photos are Display P3; without this, colors come out dull.
        try:
            src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
            img = ImageCms.profileToProfile(img, src, ImageCms.createProfile("sRGB"))
        except ImageCms.PyCMSError:
            pass
    return np.asarray(img.convert("RGB"))


# --- Finding and flattening the page -------------------------------------------


def order_corners(pts: np.ndarray) -> np.ndarray:
    """Order four points clockwise, starting from the top-left."""
    pts = np.asarray(pts, np.float32).reshape(4, 2)
    c = pts.mean(axis=0)
    pts = pts[np.argsort(np.arctan2(pts[:, 1] - c[1], pts[:, 0] - c[0]))]
    return np.roll(pts, -int(np.argmin(pts.sum(axis=1))), axis=0)


def _quad_from_contour(contour: np.ndarray) -> np.ndarray | None:
    hull = cv2.convexHull(contour)
    perimeter = cv2.arcLength(hull, True)
    for eps in (0.01, 0.02, 0.03, 0.05):
        approx = cv2.approxPolyDP(hull, eps * perimeter, True)
        if len(approx) == 4:
            return approx.reshape(4, 2).astype(np.float32)
        if len(approx) < 4:
            break
    return None


class _SideScorer:
    """Scores how much each side of a page shape looks like a real paper edge."""

    BINS = 12
    BORDER = 0.4  # a side where the page runs off the photo: plausible, but unseen

    def __init__(self, lab: np.ndarray, edges: np.ndarray):
        self.lab = cv2.GaussianBlur(lab, (0, 0), 1.0).astype(np.float32)
        self.h, self.w = edges.shape
        # Paper-like: neutral, and about as light as the lightest thing nearby.
        light = self.lab[..., 0]
        lightest = cv2.blur(cv2.dilate(light, np.ones((61, 61), np.uint8)), (31, 31))
        chroma = np.hypot(self.lab[..., 1] - 128, self.lab[..., 2] - 128)
        self.paper = (light > lightest - 14) & (chroma < 18)
        gx = cv2.Sobel(self.lab, cv2.CV_32F, 1, 0)
        gy = cv2.Sobel(self.lab, cv2.CV_32F, 0, 1)
        top = np.argmax(np.hypot(gx, gy), axis=2)[..., None]
        angle = np.arctan2(np.take_along_axis(gy, top, 2), np.take_along_axis(gx, top, 2))[..., 0]
        # Edges split by direction, so the line search isn't swamped by strokes going the other way.
        lean = np.abs(np.cos(angle))
        self.upright = np.where(lean > 0.7, edges, 0).astype(np.uint8)
        self.level = np.where(lean < 0.72, edges, 0).astype(np.uint8)
        # One edge map per direction, so strokes crossing a side don't count toward it.
        maps = []
        for i in range(self.BINS):
            off = np.abs((angle - i * np.pi / self.BINS + np.pi / 2) % np.pi - np.pi / 2)
            along = ((edges > 0) & (off < np.radians(20))).astype(np.uint8)
            maps.append(cv2.dilate(along, np.ones((3, 3), np.uint8), iterations=2))
        self.maps = np.stack(maps) > 0

    def __call__(self, quads: np.ndarray) -> np.ndarray:
        """quads: N x 4 x 2, clockwise. Returns N x 4 scores from 0 to 1."""
        a, b = quads, np.roll(quads, -1, axis=1)
        d = b - a
        d = d / (np.linalg.norm(d, axis=2, keepdims=True) + 1e-6)
        normal = np.stack([d[..., 1], -d[..., 0]], axis=2)  # points out of the page
        t = np.linspace(0.04, 0.96, 60, dtype=np.float32)[:, None]
        p = a[:, :, None] * (1 - t) + b[:, :, None] * t

        def at(q):
            x = np.round(q[..., 0]).astype(int).clip(0, self.w - 1)
            y = np.round(q[..., 1]).astype(int).clip(0, self.h - 1)
            return y, x

        turn = np.arctan2(normal[..., 1], normal[..., 0]) % np.pi
        bins = np.round(turn / np.pi * self.BINS).astype(int) % self.BINS
        hit = self.maps[(bins[..., None], *at(p))]
        step = normal[:, :, None] * 6
        differs = np.linalg.norm(self.lab[at(p + step)] - self.lab[at(p - step)], axis=3) > 7
        # Bare paper on both sides means the line runs through the page, not along its edge.
        within = self.paper[at(p - step)].mean(axis=2)
        beyond = self.paper[at(p + 2 * step)].mean(axis=2)
        real = 1 - 0.8 * np.minimum(within, beyond)
        x, y = p[..., 0], p[..., 1]
        border = (x <= 3) | (y <= 3) | (x >= self.w - 4) | (y >= self.h - 4)
        return np.where(border, self.BORDER, (hit & differs) * real[..., None]).mean(axis=2)


def _corner_quality(quad: np.ndarray) -> float:
    """1 for square corners, falling to 0 as any corner gets 45 degrees off."""
    a = np.roll(quad, 1, axis=0) - quad
    b = np.roll(quad, -1, axis=0) - quad
    cos = (a * b).sum(1) / (np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1) + 1e-6)
    off = np.abs(90 - np.degrees(np.arccos(np.clip(cos, -1, 1)))).max()
    return float(np.clip(1 - off / 45, 0, 1))


def _drawn_on_paper(quad: np.ndarray, lab: np.ndarray) -> bool:
    """True for a smallish shape surrounded by lighter, neutral paper: part of the art."""
    h, w = lab.shape[:2]
    if cv2.contourArea(quad) > 0.4 * h * w:
        return False
    shape = np.zeros((h, w), np.uint8)
    cv2.fillConvexPoly(shape, np.int32(np.round(quad)), 1)
    near, far = np.ones((9, 9), np.uint8), np.ones((25, 25), np.uint8)
    inside = (cv2.erode(shape, near) - cv2.erode(shape, far)) > 0
    outside = (cv2.dilate(shape, far) - cv2.dilate(shape, near)) > 0
    if not inside.any() or not outside.any():
        return False
    around = np.median(lab[outside], axis=0)
    neutral = np.hypot(around[1] - 128, around[2] - 128) < 18
    return bool(neutral and around[0] > np.median(lab[inside][:, 0]) + 8)


def _quads_from_lines(upright_edges: np.ndarray, level_edges: np.ndarray) -> list[np.ndarray]:
    """Combine long straight lines into page shapes, for outlines with gaps in them."""
    h, w = level_edges.shape
    # The photo's own borders count as lines too, for pages that run off the edge.
    upright = [((x, x), (1.0, 0.0, -x)) for x in (0.0, w - 1.0)]
    level = [((y, y), (0.0, 1.0, -y)) for y in (0.0, h - 1.0)]
    for edges, group in ((upright_edges, upright), (level_edges, level)):
        lines = cv2.HoughLines(edges, 1, np.pi / 720, int(0.2 * min(h, w)))
        for rho, theta in [] if lines is None else lines.reshape(-1, 2)[:4000]:
            c, s = np.cos(theta), np.sin(theta)
            if abs(c if group is upright else s) < 0.85:  # over about 30 degrees off square
                continue
            # Where the line crosses the two photo borders it runs between.
            ends = (rho / c, (rho - h * s) / c) if group is upright else (rho / s, (rho - w * c) / s)
            if all(
                max(abs(ends[0] - e[0]), abs(ends[1] - e[1])) > 0.02 * max(h, w) for e, _ in group
            ):
                group.append((ends, (c, s, -rho)))
                if len(group) == 14:
                    break

    def pairs(group, gap):
        for i, (a, la) in enumerate(group):
            for b, lb in group[i + 1 :]:
                if min(abs(a[0] - b[0]), abs(a[1] - b[1])) > gap:
                    yield la, lb

    quads = []
    for left, right in pairs(upright, 0.25 * w):
        for top, bottom in pairs(level, 0.25 * h):
            pts = [np.cross(a, b) for a, b in ((left, top), (right, top), (right, bottom), (left, bottom))]
            quad = np.array([[p[0] / p[2], p[1] / p[2]] for p in pts], np.float32)
            if (quad > -3).all() and (quad < [w + 3, h + 3]).all():
                quads.append(order_corners(quad.clip(0, [w - 1, h - 1])))
    return quads


def detect_page(img: np.ndarray) -> Detection:
    """Find the sheet of paper. Falls back to the full photo with confidence 0."""
    h, w = img.shape[:2]
    scale = min(1.0, DETECT_SIDE / max(h, w))
    small = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    sh, sw = small.shape[:2]
    lab = cv2.cvtColor(cv2.bilateralFilter(small, 9, 40, 9), cv2.COLOR_RGB2LAB)

    kernel = np.ones((3, 3), np.uint8)
    edges = np.zeros((sh, sw), np.uint8)
    masks = []
    for channel in cv2.split(lab):
        for lo, hi in ((15, 45), (40, 120)):
            found = cv2.Canny(channel, lo, hi)
            edges |= found
            masks.append(cv2.dilate(found, kernel, iterations=2))
    # Paper is usually lighter, or less colorful, than what it lies on.
    light = lab[:, :, 0]
    chroma = np.linalg.norm(lab[:, :, 1:].astype(np.float32) - 128, axis=2)
    chroma = np.clip(chroma * 3, 0, 255).astype(np.uint8)
    close = np.ones((9, 9), np.uint8)
    for channel, flag in ((light, cv2.THRESH_BINARY), (chroma, cv2.THRESH_BINARY_INV)):
        _, mask = cv2.threshold(channel, 0, 255, flag | cv2.THRESH_OTSU)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, close)
        masks.append(cv2.morphologyEx(mask, cv2.MORPH_CLOSE, close))
    score_sides = _SideScorer(lab, edges)

    quads = []
    for mask in masks:
        contours, _ = cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:8]:
            quad = _quad_from_contour(contour)
            if quad is not None:
                quads.append(order_corners(quad))
    quads += _quads_from_lines(score_sides.upright, score_sides.level)
    areas = np.array([cv2.contourArea(q) for q in quads]) / (sh * sw)
    quads = [q for q, area in zip(quads, areas) if 0.12 < area < 0.985]
    areas = areas[(areas > 0.12) & (areas < 0.985)]

    best, confidence = None, 0.0
    if quads:
        square = np.array([min(1.0, 2 * _corner_quality(q)) for q in quads])
        sides = score_sides(np.stack(quads))
        # A doubtful side may cut through the art. Keeping too much is the safer mistake,
        # so let it lose to the photo's border.
        sides = np.where(sides < 0.6, np.where(np.isclose(sides, score_sides.BORDER), sides, sides / 2), sides)
        # The weakest side matters most, but one side hidden by a hand shouldn't sink a page.
        quality = (sides.min(axis=1) + sides.mean(axis=1)) / 2 * square
        # Prefer the outermost good shape: a frame drawn on the page is smaller.
        scores = quality * (0.6 + 0.4 * areas**0.5)
        for i in np.argsort(-scores)[:50]:
            if not _drawn_on_paper(quads[i], lab):
                best, confidence = quads[i], quality[i]
                break
    if best is None:
        return Detection(FULL_FRAME.copy(), 0.0)
    corners = (order_corners(best) + 0.5) / np.array([sw, sh], np.float32)
    return Detection(corners.clip(0, 1), round(float(confidence), 3))


def warp_page(img: np.ndarray, corners: np.ndarray, inset: float = 0.0) -> np.ndarray:
    """Flatten the page to a rectangle. `inset` trims a sliver of table off each side."""
    h, w = img.shape[:2]
    src = order_corners(corners) * np.array([w, h], np.float32)
    tl, tr, br, bl = src
    side = lambda a, b: float(np.linalg.norm(a - b))  # noqa: E731
    out_w = int(round(max(side(tl, tr), side(bl, br))))
    out_h = int(round(max(side(tl, bl), side(tr, br))))
    if min(out_w, out_h) < 32 or not cv2.isContourConvex(src.reshape(-1, 1, 2)):
        raise ImageError("Those corners don't outline a usable page.")
    dx, dy = out_w * inset, out_h * inset
    dst = np.array(
        [[-dx, -dy], [out_w + dx, -dy], [out_w + dx, out_h + dy], [-dx, out_h + dy]], np.float32
    )
    matrix = cv2.getPerspectiveTransform(src, dst)
    return cv2.warpPerspective(
        img, matrix, (out_w, out_h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )


# --- Lighting and paper removal --------------------------------------------------


def _poly_terms(h: int, w: int) -> np.ndarray:
    y, x = np.mgrid[-1 : 1 : h * 1j, -1 : 1 : w * 1j].astype(np.float32)
    return np.stack([np.ones_like(x), x, y, x * y, x * x, y * y], axis=-1).reshape(-1, 6)


def estimate_paper(page: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Estimate the color bare paper would have at every pixel.

    Returns the paper image (float32, 0..1) and a small mask of where paper is visible.
    Working from paper only, instead of a plain local average, is what keeps large
    painted areas from being mistaken for shadow and washed out.
    """
    h, w = page.shape[:2]
    scale = min(1.0, 500 / max(h, w))
    small = cv2.resize(page, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    sh, sw = small.shape[:2]
    small = cv2.GaussianBlur(small, (0, 0), 1.0)
    log = np.log(small.astype(np.float32) / 255 + 0.01)
    light = log.mean(axis=2)

    gx, gy = cv2.Sobel(light, cv2.CV_32F, 1, 0) / 8, cv2.Sobel(light, cv2.CV_32F, 0, 1) / 8
    flat = np.hypot(gx, gy) < 0.02

    # 1. A smooth surface through the lightest flat pixels: ordinary uneven light.
    terms = _poly_terms(sh, sw)
    pick = flat & (light > np.percentile(light, 50) - 0.05)
    if pick.sum() < 200:
        pick = light > np.percentile(light, 70)
    for _ in range(8):
        sel = pick.reshape(-1)
        coef, *_ = np.linalg.lstsq(terms[sel], log.reshape(-1, 3)[sel], rcond=None)
        surface = (terms @ coef).reshape(sh, sw, 3)
        diff = log - surface
        level = diff.mean(axis=2)
        tint = np.abs(diff - level[..., None]).max(axis=2)
        # Lopsided on purpose: art is darker than paper, almost never lighter.
        new = flat & (level > -0.06) & (level < 0.25) & (tint < 0.05)
        if new.sum() < 200:
            break
        pick = new

    # 2. Follow soft shadows: areas joined to known paper with no sharp edge between.
    maybe = (flat & (level > -0.9) & (level < 0.3) & (tint < 0.09)).astype(np.uint8)
    maybe = cv2.erode(maybe, np.ones((3, 3), np.uint8))
    _, labels = cv2.connectedComponents(maybe, connectivity=4)
    total = np.bincount(labels.ravel())
    known = np.bincount(labels.ravel(), weights=pick.ravel())
    is_paper = (known > 0.3 * total) & (total > 20)
    is_paper[0] = False
    paper = is_paper[labels]

    # 3. Refine the surface from that paper, coarse to fine.
    weight = paper.astype(np.float32)
    for sigma in (60, 20, 7):
        near = cv2.GaussianBlur(weight, (0, 0), sigma)
        diff = cv2.GaussianBlur((log - surface) * weight[..., None], (0, 0), sigma)
        trust = near / (near + 0.05)
        surface += diff / (near[..., None] + 1e-4) * trust[..., None]

    full = cv2.resize(np.exp(surface) - 0.01, (w, h), interpolation=cv2.INTER_CUBIC)
    return full.clip(0.02, 1.2), paper


def _smoothstep(lo: float, hi: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def cut_out(
    page: np.ndarray, paper: np.ndarray, paper_mask: np.ndarray, strength: float = 0.5
) -> np.ndarray:
    """Make the paper transparent. Over white, the result looks like the cleaned page."""
    h, w = page.shape[:2]
    clean = np.clip(page.astype(np.float32) / 255 / paper, 0, 1)

    # How far each pixel is from white paper, with grain smoothed for the decision only.
    ink = 1 - cv2.GaussianBlur(clean, (0, 0), 1.2).min(axis=2)
    on_paper = cv2.resize(paper_mask.astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST) > 0
    grain = float(np.percentile(ink[on_paper], 90)) if on_paper.sum() > 500 else 0.03
    grain = min(max(grain, 0.012), 0.08)

    # From keeping nearly every mark (0) to dropping pencil lines beside ink (1).
    usual = grain * 1.5
    lo = usual * 8 ** (2 * float(np.clip(strength, 0, 1)) - 1)
    if lo > usual:
        # Stay well below the drawing's own dark marks, or a pencil drawing would vanish.
        marks = ink[ink > usual * 2.2 + 0.01]
        if marks.size:
            lo = min(lo, max(usual, float(np.percentile(marks, 90)) * 0.25))
    hi = lo * 2.2 + 0.01

    # Real marks are strong somewhere; drop isolated specks, keep faint edges near marks.
    strong = (ink > hi).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(strong, connectivity=8)
    x, y, bw, bh, area = stats.T
    keep = area >= max(6, h * w * 2e-6)
    m = 0.015 * min(h, w)  # slivers of table left along the page edge
    keep &= ~((x + bw < m) | (y + bh < m) | (x > w - m) | (y > h - m))
    keep[0] = False
    marks = keep[labels].astype(np.uint8)
    size = 2 * max(2, round(max(h, w) / 600)) + 1
    around = cv2.dilate(marks, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size)))
    around = cv2.GaussianBlur(around.astype(np.float32), (0, 0), 1.0)
    gate = np.maximum(marks, around * _smoothstep(lo * 0.5, lo * 1.5, ink))

    # "Color to alpha": the most transparent color that still matches over white.
    raw = 1 - clean.min(axis=2)
    color = 1 - (1 - clean) / np.maximum(raw, 1e-3)[..., None]
    rgba = np.dstack([color, raw * gate])
    rgba[rgba[..., 3] < 1 / 255] = 0
    return np.round(rgba.clip(0, 1) * 255).astype(np.uint8)


def crop_to_art(rgba: np.ndarray, padding: float = 0.02) -> tuple[np.ndarray, list[float]] | None:
    """Trim empty space. Returns the art and its box, or None if there is no artwork."""
    mask = rgba[..., 3] > 8
    if not mask.any():
        return None
    rows, cols = np.flatnonzero(mask.any(axis=1)), np.flatnonzero(mask.any(axis=0))
    pad = round(max(rgba.shape[:2]) * padding)
    h, w = mask.shape
    top, bottom = max(int(rows[0]) - pad, 0), min(int(rows[-1]) + pad + 1, h)
    left, right = max(int(cols[0]) - pad, 0), min(int(cols[-1]) + pad + 1, w)
    return rgba[top:bottom, left:right], [left / w, top / h, right / w, bottom / h]


# --- Everything together -----------------------------------------------------------


def process(
    img: np.ndarray,
    corners: np.ndarray | None = None,
    strength: float = 0.5,
    whole_sheet: bool | None = None,
) -> Result:
    """Run the pipeline.

    corners: set by the user, else detected. whole_sheet: None lets the pipeline
    decide, keeping the sheet when too little bare paper is visible to work from.
    """
    warnings: list[str] = []
    if corners is not None:
        confidence = 1.0
    else:
        found = detect_page(img)
        corners, confidence = found.corners, found.confidence
        if not found.found:
            corners = FULL_FRAME.copy()
            warnings.append("page_not_found")
        elif confidence < SURE_CONFIDENCE:
            warnings.append("check_corners")

    page = warp_page(img, corners, inset=0.0 if "page_not_found" in warnings else 0.006)
    share = None
    if whole_sheet is not True:
        paper, mask = estimate_paper(page)
        share = round(float(mask.mean()), 3)
        if whole_sheet is None and share < MIN_PAPER:
            whole_sheet = True
            warnings.append("little_bare_paper")
        else:
            art = crop_to_art(cut_out(page, paper, mask, strength))
            if art is not None:
                return Result(*art, corners, confidence, share, False, warnings)
            warnings.append("no_artwork_found")
    opaque = np.dstack([page, np.full(page.shape[:2], 255, np.uint8)])
    return Result(opaque, [0.0, 0.0, 1.0, 1.0], corners, confidence, share, True, warnings)


def encode_png(rgba: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGRA))
    if not ok:
        raise RuntimeError("PNG encoding failed")
    return buf.tobytes()


def encode_jpeg(rgb: np.ndarray) -> bytes:
    buf = io.BytesIO()
    # High quality with full color detail: the cut-out is made from this copy.
    Image.fromarray(rgb).save(buf, "JPEG", quality=95, subsampling=0)
    return buf.getvalue()
