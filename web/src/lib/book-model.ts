import * as THREE from "three";
import {
  bindingShade, centerShift, COVER_LIP, COVER_T, leafCurve, PAGE_H, resizeTurns, SEGMENTS, SHEET_T, spineAt, spineWidth, stepTurns,
} from "./book-math";
import { coverFront, coverMaterial } from "./cover-art";
import type { Cover } from "./covers";
import type { Drawing } from "./drawings";
import { blankPage, drawnPage, toTexture } from "./page-art";

const MIN_SHEETS = 8;
const NEARBY = 2; // sheets either side of the open page that keep full-size drawings loaded
const COLS = SEGMENTS + 1;

export const sheetsFor = (drawings: number) => Math.max(MIN_SHEETS, Math.ceil(drawings / 2));

/** A bendable slab: front face, back face, and the thin edges between them. */
class Leaf {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>;
  private readonly curve = new Float32Array(COLS * 2);

  constructor(
    private readonly height: number,
    private readonly thickness: number,
    materials: THREE.Material[],
    curved: boolean,
  ) {
    // Rows of COLS vertices: front bottom/top, back bottom/top, then the same again for the
    // bottom edge, top edge and outer edge, which need normals of their own.
    const count = COLS * 8 + 4;
    const uv = new Float32Array(count * 2);
    const shade = new Float32Array(count * 3).fill(1); // read only by the paper
    for (let i = 0; i < COLS; i++) {
      const u = (i / SEGMENTS) ** (curved ? 1.6 : 1);
      [[u, 0], [u, 1], [1 - u, 0], [1 - u, 1]].forEach((p, row) => uv.set(p, (row * COLS + i) * 2));
      for (let row = 0; row < 4; row++) shade.fill(bindingShade(u), (row * COLS + i) * 3, (row * COLS + i + 1) * 3);
    }
    const index: number[] = [];
    const strip = (a: number, b: number) => {
      for (let i = 0; i < SEGMENTS; i++) index.push(a + i, a + i + 1, b + i + 1, a + i, b + i + 1, b + i);
    };
    strip(0, COLS);
    strip(3 * COLS, 2 * COLS);
    const faces = index.length / 2;
    strip(4 * COLS, 5 * COLS);
    strip(6 * COLS, 7 * COLS);
    const outer = 8 * COLS;
    index.push(outer, outer + 1, outer + 2, outer, outer + 2, outer + 3);

    const geometry = new THREE.BufferGeometry();
    for (const name of ["position", "normal"])
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute("color", new THREE.BufferAttribute(shade, 3));
    geometry.setIndex(index);
    geometry.addGroup(0, faces, 0);
    geometry.addGroup(faces, faces, 1);
    geometry.addGroup(faces * 2, index.length - faces * 2, 2);
    this.mesh = new THREE.Mesh(geometry, materials);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // the shape changes, so its bounds would go stale
  }

  shape(index: number, turns: number[]) {
    const c = leafCurve(index, turns, this.curve);
    const position = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const normal = this.mesh.geometry.attributes.normal as THREE.BufferAttribute;
    const y = this.height / 2;
    const half = this.thickness * 0.45;
    for (let i = 0; i < COLS; i++) {
      const a = Math.max(0, i - 1) * 2;
      const b = Math.min(SEGMENTS, i + 1) * 2;
      let [tx, tz] = [c[b] - c[a], c[b + 1] - c[a + 1]];
      const length = Math.hypot(tx, tz) || 1;
      tx /= length;
      tz /= length;
      const [x, z] = [c[i * 2], c[i * 2 + 1]];
      const [fx, fz] = [x - tz * half, z + tx * half];
      const [bx, bz] = [x + tz * half, z - tx * half];
      const put = (row: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number) => {
        position.setXYZ(row * COLS + i, px, py, pz);
        normal.setXYZ(row * COLS + i, nx, ny, nz);
      };
      put(0, fx, -y, fz, -tz, 0, tx);
      put(1, fx, y, fz, -tz, 0, tx);
      put(2, bx, -y, bz, tz, 0, -tx);
      put(3, bx, y, bz, tz, 0, -tx);
      put(4, bx, -y, bz, 0, -1, 0);
      put(5, fx, -y, fz, 0, -1, 0);
      put(6, fx, y, fz, 0, 1, 0);
      put(7, bx, y, bz, 0, 1, 0);
      if (i === SEGMENTS) {
        const corners = [[bx, -y, bz], [bx, y, bz], [fx, y, fz], [fx, -y, fz]];
        corners.forEach(([px, py, pz], k) => {
          position.setXYZ(8 * COLS + k, px, py, pz);
          normal.setXYZ(8 * COLS + k, tx, 0, tz);
        });
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
}

/** The whole sketchbook as one three.js object. */
export class BookModel {
  readonly group = new THREE.Group();
  readonly sheets: number;
  readonly turns: number[];
  private position = 0;
  private readonly leaves: Leaf[];
  private readonly spine: THREE.Mesh;
  private readonly blank = blankPage();
  private readonly owned: { dispose(): void }[] = [this.blank];
  private readonly pages = new Map<number, THREE.Texture | "loading">();
  private disposed = false;
  private art: THREE.Texture[] = [];
  private readonly coverMaterials = {
    front: this.material({ bumpScale: 1.5 }),
    plain: this.material({ bumpScale: 1.5 }),
    lining: this.material({}),
  };

  /** `onChange` is called when something loads and the scene should be drawn again. */
  constructor(
    private readonly drawings: Drawing[],
    private readonly onChange: () => void,
    /** Turns of the book this one replaces, so an open book stays open. */
    from: number[] = [],
  ) {
    this.sheets = sheetsFor(drawings.length);
    this.turns = resizeTurns(from, this.sheets + 2);
    this.position = this.turns.filter((turn) => turn > 0.5).length;

    const { front, plain, lining } = this.coverMaterials;
    const edge = this.material({ color: "#e3dac4" });
    const coverH = PAGE_H + 2 * COVER_LIP;
    this.leaves = this.turns.map((_, i) => {
      if (i === 0) return new Leaf(coverH, COVER_T, [front, lining, plain], false);
      if (i === this.sheets + 1) return new Leaf(coverH, COVER_T, [lining, plain, plain], false);
      const faces = [0, 1].map(() => this.material({ map: this.blank, vertexColors: true }));
      return new Leaf(PAGE_H, SHEET_T, [...faces, edge], true);
    });
    this.leaves.forEach((leaf) => this.own(leaf.mesh.geometry));

    const box = this.own(new THREE.BoxGeometry(spineWidth(this.sheets) + COVER_T * 0.9, coverH, COVER_T * 0.9));
    // The box's fifth side faces the pages.
    this.spine = new THREE.Mesh(box, [plain, plain, plain, plain, plain, lining]);
    this.spine.castShadow = this.spine.receiveShadow = true;
    this.group.add(this.spine, ...this.leaves.map((leaf) => leaf.mesh));
    this.shape();
    this.loadNearby();
  }

  setCover(cover: Cover, title: string) {
    const old = this.art;
    const { front, plain, lining } = this.coverMaterials;
    const { color, bump } = coverMaterial(cover);
    this.art = [toTexture(coverFront(cover, title)), toTexture(color), toTexture(bump)];
    [front.map, plain.map, front.bumpMap] = this.art;
    this.art[2].colorSpace = THREE.NoColorSpace; // heights, not colors
    plain.bumpMap = front.bumpMap;
    front.roughness = plain.roughness = cover.id === "moleskine" ? 0.85 : 0.65;
    front.needsUpdate = plain.needsUpdate = true;
    lining.color.set(cover.lining);
    old.forEach((texture) => texture.dispose());
  }

  goTo(position: number) {
    this.position = position;
    this.loadNearby();
  }

  /** Advance the animation. Returns true while pages are still moving. */
  step(dt: number): boolean {
    const moving = stepTurns(this.turns, this.position, dt);
    if (moving) this.shape();
    return moving;
  }

  dispose() {
    this.disposed = true;
    this.owned.forEach((item) => item.dispose());
    this.art.forEach((texture) => texture.dispose());
    this.pages.forEach((page) => page !== "loading" && page.dispose());
    this.pages.clear();
  }

  private own<T extends { dispose(): void }>(item: T): T {
    this.owned.push(item);
    return item;
  }

  private material(options: THREE.MeshStandardMaterialParameters) {
    return this.own(new THREE.MeshStandardMaterial({ roughness: 0.95, ...options }));
  }

  private shape() {
    this.leaves.forEach((leaf, i) => leaf.shape(i, this.turns));
    const { angle, back, front } = spineAt(this.turns);
    this.spine.position.set((back[0] + front[0]) / 2, 0, (back[1] + front[1]) / 2);
    this.spine.rotation.y = -angle;
    this.group.position.x = centerShift(this.turns);
  }

  private setPage(page: number, texture: THREE.Texture) {
    const leaf = this.leaves[Math.floor(page / 2) + 1];
    (leaf.mesh.material[page % 2] as THREE.MeshStandardMaterial).map = texture;
  }

  /** Keep only the drawings near the open page in graphics memory. */
  private loadNearby() {
    this.drawings.forEach((drawing, page) => {
      const near = Math.abs(Math.floor(page / 2) + 1.5 - this.position) <= NEARBY;
      const current = this.pages.get(page);
      if (near && !current) {
        this.pages.set(page, "loading");
        drawnPage(drawing.src).then(
          (texture) => {
            if (this.disposed || this.pages.get(page) !== "loading") return texture.dispose();
            this.pages.set(page, texture);
            this.setPage(page, texture);
            this.onChange();
          },
          () => {
            console.error(`Couldn't load the drawing "${drawing.title}"`);
            this.pages.delete(page); // tried again next time the page comes near
          },
        );
      } else if (!near && current && current !== "loading") {
        this.pages.delete(page);
        this.setPage(page, this.blank);
        current.dispose();
      }
    });
  }
}
