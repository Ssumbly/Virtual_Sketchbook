import { useSyncExternalStore } from "react";

export const COVERS = [
  { id: "moleskine", name: "Black Moleskine", color: "#121214", lining: "#e6ddc6" },
  { id: "brown-leather", name: "Brown leather", color: "#7d4c2b", lining: "#d2bd94" },
  { id: "maroon-leather", name: "Maroon leather", color: "#611a24", lining: "#d8c8a4" },
] as const;

export type Cover = (typeof COVERS)[number];

// The choice is remembered in this browser, like the drawings.
const KEY = "sketchbook-cover";
const listeners = new Set<() => void>();
let chosen: Cover | undefined;

function current(): Cover {
  if (!chosen) {
    let id: string | null = null;
    try {
      id = localStorage.getItem(KEY);
    } catch {} // storage can be blocked; the default will do
    chosen = COVERS.find((cover) => cover.id === id) ?? COVERS[0];
  }
  return chosen;
}

export function chooseCover(cover: Cover) {
  chosen = cover;
  try {
    localStorage.setItem(KEY, cover.id);
  } catch {}
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useCover = () => useSyncExternalStore(subscribe, current, () => COVERS[0]);
