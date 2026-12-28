import type { Tones } from './water-paint';

type Three = [number, number, number];

/** sRGB, 0 to 1, as OKLab. */
function lab([r, g, b]: Three): Three {
  const line = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
    [x, y, z] = [line(r), line(g), line(b)];
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z),
    m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z),
    s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/**
 * The tones of a water of this colour. Deeper, a clear liquid does not only go darker: its colour
 * turns away from yellow, lime towards green and amber towards red. In `glass`, which is dark,
 * the water is deep and only its surface has the colour at full strength, so that white words read
 * over all of it. Elsewhere it is the colour itself.
 */
export function tonesOf(colour: Three, glass: boolean): Tones {
  const [L, a, b] = lab(colour),
    C = Math.hypot(a, b),
    hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const turned = (by: number) => {
    // Yellow is the one colour that turns to olive in the dark, so it goes further, to honey.
    if (hue > 76 && hue <= 112) return Math.max(76, hue - by * 3.6);
    if (hue <= 112) return hue - by;
    return hue < 285 ? Math.min(285, hue + by) : Math.max(285, hue - by * 0.8);
  };
  const tone = (light: number, chroma: number, by: number): Three => {
    const h = (turned(by) * Math.PI) / 180;
    return [light, chroma * Math.cos(h), chroma * Math.sin(h)];
  };
  // Of a pale colour there is more in the depth of the water than in a drop of it.
  const full = C < 0.04 ? C : Math.max(C, C * 0.35 + 0.13);
  if (glass)
    return {
      light: tone(Math.min(L, 0.84) * 0.9, C * 0.6 + full * 0.36, 1),
      body: tone(Math.min(0.55, L * 0.78), full * 0.77, 6),
      deep: tone(Math.min(0.49, L * 0.7), full * 0.7, 8),
      top: tone(Math.min(0.45, L * 0.62), full * 0.5, 4),
      line: tone(L > 0.55 ? Math.max(L, 0.88) : L + 0.2, Math.min(C, 0.2) * 0.95, 0),
    };
  return {
    light: tone(Math.min(0.94, L + 0.05), C, 0),
    body: tone(L, C, 0),
    deep: tone(L * 0.93, C, 3),
    top: tone(L * 0.7 + 0.24, C * 0.8, 1),
    line: tone(Math.min(0.97, L * 0.4 + 0.57), C * 0.5, 0),
  };
}

let dot: CanvasRenderingContext2D | null | undefined;
/** Any colour CSS can say, as sRGB from 0 to 1. */
export function read(colour: string): Three {
  dot ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!dot) return [0.5, 0.5, 0.5];
  dot.fillStyle = colour;
  dot.fillRect(0, 0, 1, 1);
  const [r, g, b] = dot.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}
