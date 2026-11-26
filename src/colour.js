/* colours written in OKLCH (lightness, chroma, hue in degrees), the space where equal steps look equal, turned into
 * the hex the picture uses; and a check of a palette as eyes with colour blindness see it (Machado, Oliveira and
 * Fernandes 2009, full strength, in linear light), as the smallest distance between two of its colours in OKLab.
 * every colour of the tower also has its name said in words wherever it shows, so a colour is never the only cue */

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

export function oklchToLinear(l, c, h) {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

export function oklch(l, c, h) {
  return `#${oklchToLinear(l, c, h).map((v) => Math.round(clamp01(toGamma(clamp01(v))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

function hexToLinear(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255));
}

function linearToLab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export const VISION = {
  normal: null,
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};

/* a colour as eyes of a kind see it, in OKLab: [lightness, a, b] */
export function seen(hex, vision) {
  const lin = hexToLinear(hex);
  const m = VISION[vision];
  const v = m ? m.map((row) => clamp01(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2])) : lin;
  return linearToLab(v);
}

/* the smallest OKLab distance between two colours of the palette, for each kind of eyes, and the pair it is */
export function checkPalette(hexes) {
  const out = {};
  for (const vision of Object.keys(VISION)) {
    const labs = hexes.map((h) => seen(h, vision));
    let min = Infinity;
    let pair = null;
    for (let i = 0; i < labs.length; i++) {
      for (let j = i + 1; j < labs.length; j++) {
        const d = Math.hypot(labs[i][0] - labs[j][0], labs[i][1] - labs[j][1], labs[i][2] - labs[j][2]);
        if (d < min) {
          min = d;
          pair = [i, j];
        }
      }
    }
    out[vision] = { min, pair };
  }
  return out;
}
