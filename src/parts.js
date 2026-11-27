/* the parts of a repository on the tower's floor: its biggest top-level folders, five or six, by how much of the
 * newest tree they hold, then "the rest" (the files at the top and every smaller folder). taken from the tree, which
 * comes in one request, so the floor is laid out once and does not move while the commits come in. each part has
 * a colour, chosen in OKLCH and checked for colour-blind eyes (colour.js; tests/), and its name in words wherever the
 * colour shows */

import { oklch } from './colour.js';

/* the colours in the order the parts take them, the biggest first: the first tower's neon, for most eyes */
export const COLOURS = ['#4fc8ff', '#7dffa8', '#ffd25c', '#ff5fa8', '#ff8a5c', '#b48cff'];

/* the same six told apart by every eye, a choice in the settings: near the neon hues, and the smallest OKLab distance
 * between any two, the red of a file taken out and the grey of the rest among them, is 0.08 or more for normal,
 * protan, deutan and tritan eyes [measured, tests/colour]. the neon set is 0.06 for deutan and tritan eyes */
export const CONTRAST = [
  oklch(0.77, 0.14, 232),                              // cyan
  oklch(0.88, 0.2, 162),                               // mint
  oklch(0.9, 0.16, 88),                                // gold
  oklch(0.68, 0.16, 335),                              // magenta
  oklch(0.81, 0.16, 62),                               // orange
  oklch(0.66, 0.2, 298),                               // violet
];
export const REST = oklch(0.78, 0.02, 250);            // the rest: a grey with a little blue
export const GONE = oklch(0.66, 0.2, 22);              // a file taken out: the one red in the tower

/* a person's colour, by their place among the people (the most commits first): the hue a golden angle on from the
 * last, so neighbours in the list are far apart, at one light lightness that reads on the dark. by colour alone
 * people are not told apart for every kind of eyes; their names are always beside it */
export function personColour(rank) {
  return oklch(0.8, 0.13, (215 + rank * 137.508) % 360);
}

/* a commit's bead on the spine, by how many files it changed: blue for one, through cyan and yellow to near white
 * for 64 and more, on a log scale. the lightness rises all the way, so it reads as more or less for every kind of
 * eyes, colour blind or not: at least 0.02 of OKLab lightness between the steps tested [tests/]; red is not in it, red is a file taken out. a commit whose files are not here yet
 * is grey */
export const HEAT = [
  [0.58, 0.15, 264],                                   // 1 file: still seen on the dark
  [0.67, 0.14, 240],
  [0.76, 0.12, 215],
  [0.84, 0.1, 150],
  [0.97, 0.06, 100],                                   // 64 files and more
];
export const HEAT_MAX = 64;
export const WAITING = oklch(0.55, 0.02, 250);         // its files still coming
export function heat(n) {
  const t = Math.max(0, Math.min(1, Math.log2(Math.max(1, n)) / Math.log2(HEAT_MAX))) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(t));
  const f = t - i;
  const a = HEAT[i];
  const b = HEAT[i + 1];
  let dh = b[2] - a[2];
  if (dh > 180) {
    dh -= 360;
  } else if (dh < -180) {
    dh += 360;
  }
  return oklch(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + dh * f);
}

const MIN_SHARE = 0.03;                               // a folder with less of the tree goes to the rest
const HEAVY = /\.(png|jpe?g|gif|webp|ico|bmp|svg|mp4|webm|mov|mp3|wav|ogg|ttf|otf|woff2?|pdf|zip|gz|bin|exe|dll|so|a|lib|jar|wasm|lock)$/i;
const LIGHT = 0.05;                                    // a picture or a binary weighs this much of its size: a folder of
                                                       // pictures is not the main part of a project

const topOf = (path) => {
  const i = path.indexOf('/');
  return i < 0 ? '' : path.slice(0, i);
};

/* files: the tree's { path, size }, or for a history.txt with no tree, every path it names with the lines changed */
export function partsOf(files) {
  const size = new Map();
  let all = 0;
  for (const f of files) {
    const top = topOf(f.path);
    const s = (1 + Math.sqrt(Math.max(0, f.size || 0) / 1000)) * (HEAVY.test(f.path) ? LIGHT : 1);   // a file counts, a
                                                       // big one a little more: one huge built file is not a part
    all += s;
    if (top) {
      size.set(top, (size.get(top) || 0) + s);
    }
  }
  const big = [...size.entries()].filter(([, s]) => s / Math.max(1, all) >= MIN_SHARE).sort((a, b) => b[1] - a[1]).slice(0, COLOURS.length);
  const parts = big.map(([name], i) => ({ name, where: `${name}/`, colour: COLOURS[i], folders: [name] }));
  const restFolders = [...size.keys()].filter((k) => !big.some(([n]) => n === k));
  parts.push({ name: parts.length ? 'the rest' : 'all files', where: restFolders.length ? `top files and ${restFolders.length} more folders` : 'top files',
    colour: REST, folders: restFolders, rest: true });
  const index = new Map(big.map(([name], i) => [name, i]));
  const restIndex = parts.length - 1;
  return { parts, of: (path) => (index.has(topOf(path)) ? index.get(topOf(path)) : restIndex) };
}
