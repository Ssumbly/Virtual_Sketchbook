"""Fake phone photos of drawings, where the right answer is known exactly."""

from dataclasses import dataclass

import cv2
import numpy as np

W, H = 1200, 1600  # page
PW, PH = 1800, 2400  # photo


@dataclass
class Fake:
    photo: np.ndarray
    corners: np.ndarray  # 0..1, clockwise from top-left
    art: np.ndarray  # the page as if on pure white, evenly lit


def _soft(rng, h, w, cell):
    small = rng.random((h // cell + 2, w // cell + 2)).astype(np.float32)
    return cv2.resize(small, (w, h), interpolation=cv2.INTER_CUBIC)


def pencil(rng, shade=150):
    art = np.full((H, W, 3), 255, np.uint8)
    line = lambda pts, t=3: cv2.polylines(art, [np.int32(pts)], False, (shade,) * 3, t, cv2.LINE_AA)  # noqa: E731
    a = np.linspace(0, 2 * np.pi, 100)
    line(np.c_[600 + 260 * np.cos(a), 650 + 330 * np.sin(a)])
    for x in (500, 700):
        line(np.c_[x + 45 * np.cos(a), 580 + 25 * np.sin(a)])
    line([[600, 620], [570, 740], [615, 750]])
    line([[520, 850], [600, 880], [690, 845]])
    for i in range(30):
        line([[380 + i * 9, 1050], [330 + i * 9, 1250]], 2)
    return art


def color(rng):
    art = pencil(rng, 60)
    cv2.circle(art, (280, 300), 130, (250, 215, 60), -1, cv2.LINE_AA)
    cv2.rectangle(art, (150, 1150), (1050, 1420), (90, 170, 90), -1)
    cv2.circle(art, (900, 1000), 120, (225, 70, 60), -1, cv2.LINE_AA)
    cv2.ellipse(art, (880, 300), (190, 80), 0, 0, 360, (185, 215, 240), -1, cv2.LINE_AA)
    return art


def painting(rng):
    layers = [_soft(rng, H, W, 260) for _ in range(3)]
    art = np.dstack(layers) * np.array([170, 130, 150]) + np.array([40, 50, 70])
    return art.clip(0, 235).astype(np.uint8)


def photo(art, rng, table="wood", tilt=0.0, light="even", noise=3.0, margin=0.1) -> Fake:
    yy, xx = np.mgrid[0:PH, 0:PW].astype(np.float32)
    base = {"wood": (120, 82, 55), "dark": (45, 45, 50), "pale": (205, 200, 192)}[table]
    grain = cv2.resize(rng.random((PH, 12)).astype(np.float32), (PW, PH))
    scene = np.array(base, np.float32) * (0.9 + 0.2 * grain[..., None])

    texture = 1 + 0.012 * rng.standard_normal((H, W, 1)).astype(np.float32)
    page = art.astype(np.float32) * np.array([0.95, 0.93, 0.89], np.float32) * texture

    m = margin
    quad = np.array([[m, m], [1 - m, m], [1 - m, 1 - m], [m, 1 - m]], np.float32)
    quad += tilt * np.array([[0.9, 0.2], [-0.5, 0.7], [0.3, -0.4], [-0.4, 0.3]], np.float32)
    src = np.array([[0, 0], [W, 0], [W, H], [0, H]], np.float32)
    matrix = cv2.getPerspectiveTransform(src, quad * np.array([PW, PH], np.float32))
    mask = cv2.warpPerspective(np.ones((H, W), np.float32), matrix, (PW, PH))[..., None]
    page = cv2.warpPerspective(page, matrix, (PW, PH), borderMode=cv2.BORDER_REPLICATE)
    scene = scene * (1 - mask) + page * mask

    if light in ("gradient", "shadow"):
        scene *= (1.0 - 0.38 * (0.6 * xx / PW + 0.4 * yy / PH))[..., None]
    if light == "shadow":  # someone's arm, soft at the edges
        edge = (xx / PW + 0.5 * yy / PH - 0.95) / 0.09
        scene *= (1 - 0.35 / (1 + np.exp(-edge)))[..., None]
    scene += rng.normal(0, noise, scene.shape)
    return Fake(scene.clip(0, 255).astype(np.uint8), quad, art)


def cases() -> dict[str, Fake]:
    rng = np.random.default_rng(7)
    return {
        "color_even": photo(color(rng), rng),
        "color_tilted": photo(color(rng), rng, tilt=0.1, light="gradient"),
        "color_shadow": photo(color(rng), rng, table="dark", tilt=0.04, light="shadow"),
        "pencil_faint": photo(pencil(rng, 200), rng, light="gradient"),
        "pencil_shadow": photo(pencil(rng), rng, tilt=0.06, light="shadow"),
        "pale_table": photo(color(rng), rng, table="pale", tilt=0.03),
        "painting": photo(painting(rng), rng, tilt=0.05, light="gradient"),
        "close_up": photo(color(rng), rng, margin=-0.02, light="gradient"),
    }
