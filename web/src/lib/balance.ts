/** The most the black point moves, as a share of the range from black to white. */
export const BLACK_RANGE = 0.3;
/** Contrast darkens tones below this and lightens those above. */
export const CONTRAST_PIVOT = 0.8;

const DARK = 0.1; // where the darkest marks of a well-exposed drawing sit
const PAPER = 0.95; // and its paper, when the whole sheet is kept

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const percent = (value: number) => Math.round(value * 100);

/**
 * Settings that suit a drawing, judged from its marks alone. `data` is RGBA pixels; see-through
 * ones are paper, or erased. Sheets that were kept whole have paper to brighten as well.
 */
export function balance(data: Uint8ClampedArray, sheet: boolean) {
  const lights: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255;
    const [r, g, b] = [0, 1, 2].map((c) => 1 - alpha + (alpha * data[i + c]) / 255);
    if (alpha < 0.02 || (!sheet && Math.min(r, g, b) > 0.92)) continue;
    lights.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
    colors.push(Math.max(r, g, b) - Math.min(r, g, b));
  }
  const result = { exposure: 0, blackPoint: 0, contrast: 0, vibrance: 0 };
  if (lights.length < 50) return result;
  lights.sort((a, b) => a - b);
  let dark = lights[Math.floor(lights.length * (sheet ? 0.01 : 0.05))];

  if (sheet) {
    const paper = clamp(lights[Math.floor(lights.length * 0.8)], 0.05, 0.99);
    const exposure = clamp(-Math.log2(Math.log(PAPER) / Math.log(paper)) / 1.2, 0, 1);
    result.exposure = percent(exposure);
    dark **= 2 ** (-1.2 * exposure);
  }

  // Deepen washed-out marks: first with the black point, then with contrast if that's not enough.
  const black = clamp((dark - DARK) / (1 - DARK), 0, BLACK_RANGE);
  result.blackPoint = percent(black / BLACK_RANGE);
  dark = (dark - black) / (1 - black);
  if (dark > DARK + 0.05) {
    const power = Math.log(DARK / CONTRAST_PIVOT) / Math.log(Math.min(dark, 0.75) / CONTRAST_PIVOT);
    result.contrast = percent(clamp((power - 1) / 1.5, 0, 0.6));
  }

  // Lift dull color, but leave grey drawings grey.
  const colored = colors.filter((color) => color > 0.08);
  if (colored.length > colors.length * 0.1) {
    const mean = colored.reduce((sum, color) => sum + color, 0) / colored.length;
    result.vibrance = percent(clamp((0.5 - mean) * 1.2, 0, 0.4));
  }
  return result;
}
