import type { SavedDrawing } from "./library";

export interface Drawing {
  title: string;
  /** Transparent cut-out from the imaging service. */
  src: string;
  /** Set for drawings added here; demo pages have none. */
  saved?: SavedDrawing;
}

/** Local demo pages (web/public/drawings is ignored by git). They open the first sketchbook. */
export const demoDrawings: Drawing[] = [
  { title: "Spider-Man", src: "/drawings/spider-man.webp" },
  { title: "Baseball studies", src: "/drawings/baseball.webp" },
  { title: "Teen Titans", src: "/drawings/teen-titans.webp" },
];
