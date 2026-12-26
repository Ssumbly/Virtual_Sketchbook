import * as THREE from "three";
import { PAGE_H, PAGE_W } from "./book-math";

export const PAPER = "#fbf6ec"; // --color-paper in globals.css
const WIDTH = 1200;
const HEIGHT = Math.round((WIDTH * PAGE_H) / PAGE_W);
const MARGIN = 0.055;

function canvas() {
  const el = document.createElement("canvas");
  el.width = WIDTH;
  el.height = HEIGHT;
  return { el, ctx: el.getContext("2d")! };
}

export function toTexture(el: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(el);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

let paper: HTMLCanvasElement | undefined;

/** Pale paper with a fine tooth. Drawn once and shared by every page. */
function paperCanvas() {
  if (paper) return paper;
  const { el, ctx } = canvas();
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const image = ctx.getImageData(0, 0, WIDTH, HEIGHT);
  for (let i = 0; i < image.data.length; i += 4) {
    const grain = (Math.random() - 0.5) * 7;
    for (let c = 0; c < 3; c++) image.data[i + c] += grain;
  }
  ctx.putImageData(image, 0, 0);
  return (paper = el);
}

export const blankPage = () => toTexture(paperCanvas());

export async function drawnPage(src: string): Promise<THREE.Texture> {
  const image = new Image();
  image.src = src;
  await image.decode();
  const { el, ctx } = canvas();
  ctx.drawImage(paperCanvas(), 0, 0);
  const pad = WIDTH * MARGIN;
  const scale = Math.min((WIDTH - 2 * pad) / image.width, (HEIGHT - 2 * pad) / image.height);
  const [w, h] = [image.width * scale, image.height * scale];
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
  return toTexture(el);
}
