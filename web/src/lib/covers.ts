export const COVERS = [
  { id: "moleskine", name: "Black Moleskine", color: "#121214", lining: "#e6ddc6" },
  { id: "brown-leather", name: "Brown leather", color: "#7d4c2b", lining: "#cdb294" },
  { id: "maroon-leather", name: "Maroon leather", color: "#611a24", lining: "#d8c8a4" },
] as const;

export type Cover = (typeof COVERS)[number];

export const coverOf = (id: string | null): Cover => COVERS.find((cover) => cover.id === id) ?? COVERS[0];
