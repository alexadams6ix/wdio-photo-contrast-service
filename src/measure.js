/**
 * How well words can be read on whatever lies under them. Contrast as WCAG 2.2 defines it (success criterion 1.4.3), but
 * taken letter by letter, because a photo is bright in one corner and dark in the next. Pure: pixels in, numbers out.
 * A colour is [red, green, blue], 0 to 255.
 */

const linear = (value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
const luminance = ([red, green, blue]) => 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
const mix = (from, to, amount) => from.map((value, i) => value + (to[i] - value) * amount);

const PLAIN = { white: [255, 255, 255], black: [0, 0, 0] };

/** 1 (same colour) to 21 (black on white). */
export function contrast(a, b) {
  const [one, two] = [luminance(a), luminance(b)];
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

/** WCAG is less strict with large words: 24 px, or 18.66 px in bold. */
export const isLarge = (size, weight) => size >= 24 || (size >= 18.66 && weight >= 700);

/** Every pixel right under a letter or beside it. A shadow does its work there; what lies further away says little. */
function around(part, width, height, reach) {
  const near = new Uint8Array(part.length);
  for (let i = 0; i < part.length; i += 1) {
    if (part[i] < 0.5) continue;
    const [x, y] = [i % width, Math.floor(i / width)];
    for (let row = Math.max(0, y - reach); row <= Math.min(height - 1, y + reach); row += 1) near.fill(1, row * width + Math.max(0, x - reach), row * width + Math.min(width - 1, x + reach) + 1);
  }
  return near;
}

/**
 * Goes through a text in small steps, and looks at each step in a window as large as one letter.
 *
 * @param {ImageData} ground what lies under the words, without them
 * @param {{part: Float32Array, inkAt: (pixel: number) => number[] | null, alpha: number}} letters how much of each pixel a
 *   letter fills (0 to 1), its colour there, and how solid that colour is
 * @param {number} size of the letters, in pixels
 */
export function places({ data, width, height }, { part, inkAt, alpha }, size) {
  const step = Math.max(2, Math.round(size / 3));
  const near = around(part, width, height, Math.max(1, Math.round(size / 12)));
  const cols = Math.ceil(width / step);
  const cells = Array.from({ length: cols * Math.ceil(height / step) }, () => ({ weight: 0, ink: [0, 0, 0], pixels: 0, ground: [0, 0, 0] }));
  for (let i = 0; i < part.length; i += 1) {
    if (!near[i]) continue;
    const cell = cells[Math.floor(i / width / step) * cols + Math.floor((i % width) / step)];
    cell.pixels += 1;
    for (let c = 0; c < 3; c += 1) cell.ground[c] += data[i * 4 + c];
    // The edge of a letter is half see-through, so its colour is read where it fills the pixel.
    const ink = part[i] >= 0.8 ? inkAt(i) : null;
    if (!ink) continue;
    cell.weight += 1;
    for (let c = 0; c < 3; c += 1) cell.ink[c] += ink[c];
  }
  return cells.flatMap(({ weight, ink }, at) => {
    if (!weight) return [];
    const letter = [-1, 0, 1].flatMap((row) => [-1, 0, 1].filter((col) => (at % cols) + col >= 0 && (at % cols) + col < cols).map((col) => cells[at + row * cols + col])).filter(Boolean);
    const pixels = letter.reduce((sum, cell) => sum + cell.pixels, 0);
    return [{ weight, alpha, ink: ink.map((value) => value / weight), ground: [0, 1, 2].map((c) => letter.reduce((sum, cell) => sum + cell.ground[c], 0) / pixels) }];
  });
}

/** The contrast a person sees; letters that are see-through take on some of the ground. */
const seen = ({ ink, ground, alpha }) => contrast(mix(ground, ink, alpha), ground);

/** The weakest place, and which part of the letters falls short. */
export function judge(list, need) {
  const all = list.reduce((sum, { weight }) => sum + weight, 0);
  const short = list.reduce((sum, place) => sum + (seen(place) < need ? place.weight : 0), 0);
  const worst = Math.min(...list.map(seen));
  return { worst, share: short / all, passes: worst >= need };
}

/** On top of what is needed, so that rounding never leaves the repair just below it. */
const SPARE = 0.15;

/** The lightest shade behind the words, black or white, that makes every place readable; null when none does. */
export function smallestShade(list, need) {
  const works = (colour, strength) => list.every((place) => seen({ ...place, ground: mix(place.ground, colour, strength) }) >= need + SPARE);
  const found = Object.entries(PLAIN).flatMap(([name, colour]) => {
    const percent = Array.from({ length: 91 }, (_, i) => i + 5).find((strength) => works(colour, strength / 100));
    return percent ? [{ colour: name, percent }] : [];
  });
  return found.sort((a, b) => a.percent - b.percent)[0] ?? null;
}

/** 'black' or 'white', whichever words could be read everywhere here; null when neither could. */
export function plainInk(list, need) {
  const [best] = Object.entries(PLAIN).map(([name, ink]) => ({ name, worst: judge(list.map((place) => ({ ...place, ink, alpha: 1 })), need).worst })).sort((a, b) => b.worst - a.worst);
  return best.worst >= need ? best.name : null;
}
