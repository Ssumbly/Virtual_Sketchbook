import io
import json

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app
from app.pipeline import cut_out, detect_page, estimate_paper, load_image, process, warp_page

from .synthetic import H, W, cases, pencil, photo

FAKES = cases()
WITH_PAGE = [n for n in FAKES if n != "close_up"]
WITH_PAPER = [n for n in FAKES if n not in ("close_up", "painting")]
client = TestClient(app)


def jpeg(img, **kwargs):
    buf = io.BytesIO()
    Image.fromarray(img).save(buf, "JPEG", quality=92, **kwargs)
    return buf.getvalue()


@pytest.mark.parametrize("name", WITH_PAGE)
def test_finds_page_corners(name):
    fake = FAKES[name]
    found = detect_page(fake.photo)
    assert found.found
    assert np.abs(found.corners - fake.corners).max() < 0.012


def test_finds_page_with_busy_art_and_clutter():
    # Bold strokes across the page, up to its edges, used to be mistaken for its sides.
    rng = np.random.default_rng(3)
    art = pencil(rng, 60)
    for _ in range(160):
        a = rng.integers((0, 0), (W, H))
        b = a + rng.integers(-300, 300, 2)
        shade = int(rng.integers(20, 170))
        cv2.line(art, a.tolist(), b.tolist(), (shade,) * 3, int(rng.integers(4, 30)), cv2.LINE_AA)
    fake = photo(art, rng, tilt=0.03, light="gradient")
    cv2.line(fake.photo, (0, 160), (1100, 20), (30, 50, 170), 90)  # a ruler on the table
    found = detect_page(fake.photo)
    assert found.found
    assert np.abs(found.corners - fake.corners).max() < 0.012


def test_close_up_falls_back_to_full_photo():
    result = process(FAKES["close_up"].photo)
    assert "page_not_found" in result.warnings
    assert not result.whole_sheet


@pytest.mark.parametrize("name", WITH_PAPER)
def test_removes_paper_and_keeps_art(name):
    fake = FAKES[name]
    page = warp_page(fake.photo, fake.corners)
    rgba = cut_out(page, *estimate_paper(page)).astype(np.float32)
    alpha = rgba[..., 3:] / 255
    over_white = rgba[..., :3] * alpha + 255 * (1 - alpha)

    truth = cv2.resize(fake.art, (page.shape[1], page.shape[0]), interpolation=cv2.INTER_AREA)
    gray = truth.min(axis=2)
    inner = np.zeros(gray.shape, bool)
    inner[20:-20, 20:-20] = True
    blank = cv2.erode((gray > 253).astype(np.uint8), np.ones((15, 15))).astype(bool) & inner
    solid = cv2.erode((gray < 245).astype(np.uint8), np.ones((9, 9))).astype(bool) & inner
    marks = (gray < 225) & inner

    assert (alpha[blank] > 0.03).mean() < 0.003, "paper left behind"
    assert (alpha[marks] > 0.03).mean() > 0.97, "marks lost"
    if solid.any():
        assert np.abs(over_white[solid] - truth[solid]).mean() < 12, "colors shifted"


def test_painting_keeps_whole_sheet():
    result = process(FAKES["painting"].photo)
    assert result.whole_sheet and "little_bare_paper" in result.warnings


def test_box_locates_the_art_on_the_page():
    fake = FAKES["color_even"]
    page = warp_page(fake.photo, fake.corners, inset=0.006)
    result = process(fake.photo, fake.corners)
    h, w = page.shape[:2]
    left, top, right, bottom = result.box
    assert result.image.shape[:2] == (round((bottom - top) * h), round((right - left) * w))
    ink = cv2.cvtColor(page, cv2.COLOR_RGB2HSV)[..., 1] > 120  # the colored shapes
    ys, xs = np.nonzero(ink[20:-20, 20:-20])
    assert left * w <= xs.min() + 20 and right * w >= xs.max() + 20
    assert top * h <= ys.min() + 20 and bottom * h >= ys.max() + 20
    assert process(fake.photo, fake.corners, whole_sheet=True).box == [0, 0, 1, 1]


def test_strength_decides_how_much_faint_detail_stays():
    fake = FAKES["pencil_faint"]
    kept = [
        (process(fake.photo, fake.corners, strength=s, whole_sheet=False).image[..., 3] > 8).sum()
        for s in (0.0, 0.5, 1.0)
    ]
    assert kept[0] > kept[1] > kept[2]
    assert kept[2] > kept[1] / 2  # the drawing itself must survive the strongest setting


def test_blank_page_is_reported():
    page = np.full((900, 700, 3), 230, np.uint8)
    assert "no_artwork_found" in process(page).warnings


def test_photo_rotation_is_applied():
    exif = Image.Exif()
    exif[0x0112] = 6
    assert load_image(jpeg(np.zeros((40, 80, 3), np.uint8), exif=exif)).shape == (80, 40, 3)


def test_heic_is_supported():
    buf = io.BytesIO()
    Image.new("RGB", (64, 48), "red").save(buf, "HEIF")
    assert load_image(buf.getvalue()).shape == (48, 64, 3)


def test_api_round_trip():
    photo = FAKES["color_even"].photo
    exif = Image.Exif()
    exif[0x0112] = 6
    sideways = jpeg(np.rot90(photo), exif=exif)  # stored on its side, as phones do
    ready = client.post("/prepare", files={"photo": ("a.jpg", sideways, "image/jpeg")})
    assert Image.open(io.BytesIO(ready.content)).size == photo.shape[1::-1]
    found = json.loads(ready.headers["X-Drawing-Info"])
    assert found["status"] == "found"
    assert np.abs(np.array(found["corners"]) - FAKES["color_even"].corners).max() < 0.012

    files = {"photo": ("a.jpg", ready.content, "image/jpeg")}
    reply = client.post("/process", files=files, data={"corners": json.dumps(found["corners"])})
    assert reply.status_code == 200
    info = json.loads(reply.headers["X-Drawing-Info"])
    img = Image.open(io.BytesIO(reply.content))
    assert img.mode == "RGBA" and img.size == (info["width"], info["height"])


def test_api_offers_full_photo_when_no_page_is_found():
    files = {"photo": ("a.jpg", jpeg(FAKES["close_up"].photo), "image/jpeg")}
    info = json.loads(client.post("/prepare", files=files).headers["X-Drawing-Info"])
    assert info == {"status": "not_found", "corners": [[0, 0], [1, 0], [1, 1], [0, 1]]}


@pytest.mark.parametrize(
    "corners", ["nope", "[1,2]", "[[0,0],[1,0],[1,NaN],[0,1]]", "[[0,0],[0,0],[0,0],[0,0]]"]
)
def test_api_rejects_bad_corners(corners):
    files = {"photo": ("a.jpg", jpeg(np.zeros((90, 90, 3), np.uint8)), "image/jpeg")}
    assert client.post("/process", files=files, data={"corners": corners}).status_code == 422


def test_api_rejects_non_images():
    assert client.post("/prepare", files={"photo": ("a.jpg", b"hello")}).status_code == 422
