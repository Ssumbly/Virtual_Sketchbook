import type { Cover } from "./covers";

const W = 900;
const H = 1200;

function makeCanvas(width: number, height: number) {
  const el = document.createElement("canvas");
  el.width = width;
  el.height = height;
  return { el, ctx: el.getContext("2d")! };
}

/** Pebbled hide: raised cells with creases between them, as heights from 0 to 1. */
function hide(width: number, height: number, cell: number): Float32Array {
  const cols = Math.ceil(width / cell) + 3;
  const rows = Math.ceil(height / cell) + 3;
  const jitter = Float32Array.from({ length: cols * rows * 2 }, () => Math.random());
  const heights = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [cx, cy] = [Math.floor(x / cell) + 1, Math.floor(y / cell) + 1];
      let [first, second] = [Infinity, Infinity];
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (let i = cx - 1; i <= cx + 1; i++) {
          const k = (j * cols + i) * 2;
          const d = Math.hypot((i - 1 + jitter[k]) * cell - x, (j - 1 + jitter[k + 1]) * cell - y);
          if (d < first) [first, second] = [d, first];
          else if (d < second) second = d;
        }
      }
      heights[y * width + x] = Math.min(1, ((second - first) / cell) * 1.8);
    }
  }
  return heights;
}

function material(cover: Cover) {
  const leather = cover.id !== "moleskine";
  const [w, h] = [W / 2, H / 2];
  const heights = hide(w, h, leather ? 9 : 3.5);
  const color = makeCanvas(w, h);
  const bump = makeCanvas(w, h);
  color.ctx.fillStyle = cover.color;
  color.ctx.fillRect(0, 0, w, h);
  if (leather) {
    // Uneven dye: a few soft patches, stretched over the whole hide.
    const patches = makeCanvas(9, 12);
    for (let i = 0; i < 108; i++) {
      patches.ctx.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${Math.random() * 0.3})` : `rgba(255,190,140,${Math.random() * 0.1})`;
      patches.ctx.fillRect(i % 9, Math.floor(i / 9), 1, 1);
    }
    color.ctx.imageSmoothingQuality = "high";
    color.ctx.drawImage(patches.el, 0, 0, w, h);
  }
  const tint = color.ctx.getImageData(0, 0, w, h);
  const relief = bump.ctx.createImageData(w, h);
  const depth = leather ? 0.34 : 0.14;
  heights.forEach((height, i) => {
    for (let c = 0; c < 3; c++) {
      tint.data[i * 4 + c] *= 1 - depth + depth * height;
      relief.data[i * 4 + c] = height * 255;
    }
    relief.data[i * 4 + 3] = 255;
  });
  color.ctx.putImageData(tint, 0, 0);
  bump.ctx.putImageData(relief, 0, 0);
  return { color: color.el, bump: bump.el };
}

const inset = (ctx: CanvasRenderingContext2D, by: number, radius: number) => {
  ctx.beginPath();
  ctx.roundRect(by, by, W - 2 * by, H - 2 * by, radius);
};

/** The spine is on the left. */
const decorate: Record<Cover["id"], (ctx: CanvasRenderingContext2D, title: string) => void> = {
  // Nothing but the elastic that holds it shut.
  moleskine(ctx) {
    const [x, width] = [W * 0.865, 26];
    ctx.fillStyle = "#000";
    ctx.fillRect(x - 4, 0, width + 10, H);
    const band = ctx.createLinearGradient(x, 0, x + width, 0);
    band.addColorStop(0, "#050506");
    band.addColorStop(0.4, "#2c2c30");
    band.addColorStop(1, "#050506");
    ctx.fillStyle = band;
    ctx.fillRect(x, 0, width, H);
    ctx.fillStyle = "rgba(0,0,0,.35)";
    for (let y = 0; y < H; y += 5) ctx.fillRect(x, y, width, 2);
  },

  // Saddle stitching around the edge and a title in the color of the thread.
  "brown-leather"(ctx, title) {
    ctx.lineCap = "round";
    ctx.lineWidth = 11;
    ctx.strokeStyle = "rgba(40,18,6,.45)";
    inset(ctx, 48, 26);
    ctx.stroke();
    ctx.setLineDash([17, 15]);
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#dcb98a";
    ctx.stroke();
    ctx.setLineDash([]);
    drawTitle(ctx, title, 3, "rgba(30,12,3,.7)");
    drawTitle(ctx, title, 0, "#e3c69b");
  },

  // Gold tooling: a double frame with a diamond in each corner, and a gilt title.
  "maroon-leather"(ctx, title) {
    const gold = ctx.createLinearGradient(0, 0, W, H);
    ["#c99a45", "#efd08a", "#b98634", "#e8c67a", "#c08f3c"].forEach((c, i) => gold.addColorStop(i / 4, c));
    ctx.strokeStyle = ctx.fillStyle = gold;
    ctx.lineWidth = 6;
    inset(ctx, 52, 0);
    ctx.stroke();
    ctx.lineWidth = 2.5;
    inset(ctx, 70, 0);
    ctx.stroke();
    for (const x of [116, W - 116]) {
      for (const y of [116, H - 116]) {
        ctx.beginPath();
        [[0, -24], [24, 0], [0, 24], [-24, 0]].forEach(([dx, dy]) => ctx.lineTo(x + dx, y + dy));
        ctx.fill();
      }
    }
    drawTitle(ctx, title, 0, gold);
  },
};

/** As large as fits: short titles on a line or two, long ones smaller. */
function drawTitle(ctx: CanvasRenderingContext2D, title: string, dy: number, fill: string | CanvasGradient) {
  const width = W * 0.68;
  let lines: string[] = [];
  let size = 0;
  for (const [step, most] of [[88, 2], [68, 3], [52, 4]]) {
    size = step;
    ctx.font = `600 ${size}px Georgia, 'Times New Roman', serif`;
    lines = [];
    for (const word of title.split(/\s+/)) {
      const longer = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && ctx.measureText(longer).width <= width) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
    if (lines.length <= most && lines.every((line) => ctx.measureText(line).width <= width)) break;
  }
  ctx.fillStyle = fill;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.slice(0, 4).forEach((line, i, { length }) => {
    ctx.fillText(line, W / 2, H * 0.36 + dy + (i - (length - 1) / 2) * size * 1.2, width);
  });
}

/** Drawing a hide takes a moment, so each is only drawn once. */
const hides = new Map<Cover["id"], { color: HTMLCanvasElement; bump: HTMLCanvasElement }>();

/** The undecorated cover, and the height of its grain. */
export function coverMaterial(cover: Cover) {
  let made = hides.get(cover.id);
  if (!made) hides.set(cover.id, (made = material(cover)));
  return made;
}

export function coverFront(cover: Cover, title: string): HTMLCanvasElement {
  const { el, ctx } = makeCanvas(W, H);
  ctx.drawImage(coverMaterial(cover).color, 0, 0, W, H);
  // The hinge: a groove where the board bends open.
  const groove = ctx.createLinearGradient(26, 0, 62, 0);
  groove.addColorStop(0, "rgba(0,0,0,0)");
  groove.addColorStop(0.5, "rgba(0,0,0,.4)");
  groove.addColorStop(1, "rgba(255,255,255,.05)");
  ctx.fillStyle = groove;
  ctx.fillRect(26, 0, 36, H);
  decorate[cover.id](ctx, title);
  return el;
}
