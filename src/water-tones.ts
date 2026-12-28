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
 * The tones of a water of this colour. It is the colour itself, so that it goes by its name;
 * light comes in at the surface, and with the depth it turns a little away from yellow, as a
 * clear liquid does.
 */
export function tonesOf(colour: Three): Tones {
  const [L, a, b] = lab(colour),
    C = Math.hypot(a, b),
    hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const turned = (by: number) => {
    // Yellow itself is soon orange.
    if (hue <= 112) return hue - by * (hue > 80 ? 0.4 : 0.8);
    return hue < 285 ? Math.min(285, hue + by) : Math.max(285, hue - by * 0.8);
  };
  const tone = (light: number, chroma: number, by: number): Three => {
    const h = (turned(by) * Math.PI) / 180;
    return [light, chroma * Math.cos(h), chroma * Math.sin(h)];
  };
  return {
    light: tone(L + 0.035 + Math.max(0, 0.9 - L) * 0.22, C * 0.9, 0),
    body: tone(L, C, 0),
    deep: tone(L * 0.9, C * 1.02, 3),
    top: tone(L * 0.84, C, 3),
    line: tone(L + (1 - L) * 0.64, C * 0.45, 0),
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
