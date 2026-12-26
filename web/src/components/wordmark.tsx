/**
 * The title, drawn as one thin line whose letters lean on each other. Letters are 120 units tall.
 * Each entry is one stroke; the joins are where a stroke serves two letters.
 */
const WORDS = [
  {
    width: 340,
    strokes: [
      "M0 0 26 120 52 0H104", // V, and the bar it shares with I and R
      "M78 0V120", // I
      "M104 120V0H112A30 30 0 0 1 112 60H104L160 120", // R, its leg reaching the foot of T
      "M160 120V0M146 0H232", // T, roofing U
      "M186 20V96A23 23 0 0 0 232 96V0", // U, whose right side is also the left of A
      "M232 0 290 120M232 64H263", // A, landing in the corner of L
      "M290 0V120H340", // L
    ],
  },
  {
    width: 596,
    strokes: [
      "M76 0H30A30 30 0 0 0 30 60A30 30 0 0 1 30 120H0", // S, holding on to K
      "M76 0V120M122 0 76 66M89 47 122 120", // K, touching both corners of E
      "M122 0V120H158M122 60H152", // E
      "M122 0H254M184 0V120", // T, whose bar runs from E to C
      "M242 0A38 60 0 0 0 242 120H278", // C, resting against H
      "M278 0V120M324 0V120M278 60H348", // H, reaching across to B
      "M348 0V120H372A30 30 0 0 0 372 60H348M368 60A30 30 0 0 0 368 0H348", // B
      "M410 60A38 60 0 1 0 486 60A38 60 0 1 0 410 60", // O, linked
      "M466 60A38 60 0 1 0 542 60A38 60 0 1 0 466 60", // with O
      "M542 0V120M594 0 542 66M556 48 594 120", // K, leaning on O
    ],
  },
];

export default function Wordmark() {
  return (
    <h1 className="flex flex-wrap justify-center gap-x-14 gap-y-6 sm:gap-y-10">
      <span className="sr-only">Virtual Sketchbook</span>
      {WORDS.map(({ width, strokes }) => (
        <svg
          key={width}
          aria-hidden
          viewBox={`-2 -2 ${width + 4} 124`}
          // The longer word fills a phone's width; the shorter one matches its height.
          className="h-[min(7.75rem,calc((100vw-2.5rem)*0.2066))]"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {strokes.map((d) => (
            <path key={d} d={d} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
      ))}
    </h1>
  );
}
