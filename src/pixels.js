import { isLarge, judge, places, plainInk, smallestShade } from './measure.js';

function crop(image, x, y, width, height) {
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const start = ((y + row) * image.width + x) * 4;
    data.set(image.data.subarray(start, start + width * 4), row * width * 4);
  }
  return { data, width, height };
}

/**
 * Words that a filter, a blend, an opacity or a picture inside them has coloured. Only a screenshot shows that colour. Each
 * square takes it from the fullest pixel close by, away from the edge of the letter if there is one.
 */
function inkFrom(inkOf, width, part, side) {
  const cols = Math.ceil(width / side);
  const squareOf = (i) => Math.floor(i / width / side) * cols + Math.floor((i % width) / side);
  const depth = (i) => part[i] + [i - 1, i + 1, i - width, i + width].reduce((sum, near) => sum + (part[near] ?? 0), 0) / 4;
  const best = new Map();
  part.forEach((value, i) => {
    if (value < 0.8) return;
    const square = squareOf(i);
    const deep = depth(i);
    if (deep > (best.get(square)?.deep ?? 0)) best.set(square, { i, deep });
  });
  const inks = new Map();
  for (const square of best.keys()) {
    const near = [-1, 0, 1].flatMap((row) => [-1, 0, 1]
      .filter((col) => square % cols + col >= 0 && square % cols + col < cols)
      .map((col) => best.get(square + row * cols + col))).filter(Boolean);
    const { i } = near.reduce((a, b) => (b.deep > a.deep ? b : a));
    inks.set(square, inkOf(i * 4));
  }
  return (i) => inks.get(squareOf(i)) ?? null;
}

/** Thin letters fill no pixel completely. Thick ones do, so the two together say how much ground is mixed into the colour. */
function unmixed({ page, ground, white, black, thickWhite, thickBlack }, at) {
  const difference = (one, other) => [0, 1, 2].reduce((sum, c) => sum + Math.abs(one.data[at + c] - other.data[at + c]), 0);
  const filled = Math.min(1, difference(white, black) / Math.max(1, difference(thickWhite, thickBlack)));
  return [0, 1, 2].map((c) => Math.max(0, Math.min(255, ground.data[at + c] + (page.data[at + c] - ground.data[at + c]) / filled)));
}

function lettersOf(shots, own, size, ink) {
  const { ground, white, black } = shots;
  const part = new Float32Array(ground.width * ground.height);
  let fullest = 0;
  for (let i = 0; i < part.length; i++) {
    const at = i * 4;
    const difference = Math.max(
      Math.abs(white.data[at] - black.data[at]),
      Math.abs(white.data[at + 1] - black.data[at + 1]),
      Math.abs(white.data[at + 2] - black.data[at + 2]),
    );
    if (difference < 8 || !own(i)) continue;
    part[i] = difference;
    fullest = Math.max(fullest, difference);
  }
  if (fullest < 24) return null;
  for (let i = 0; i < part.length; i++) part[i] /= fullest;
  if (Array.isArray(ink)) return { part, inkAt: () => ink, alpha: ink[3] / 255 };
  const inkOf = ink === 'thick' ? (at) => [...shots.thick.data.subarray(at, at + 3)] : (at) => unmixed(shots, at);
  return { part, inkAt: inkFrom(inkOf, ground.width, part, Math.max(2, Math.round(size / 3))), alpha: 1 };
}

export function measure({ words, selector, lines, size, weight, ink }, images, scale, level) {
  const boxes = lines.map(({ left, top, right, bottom }) => ({
    left: Math.floor(left * scale), top: Math.floor(top * scale),
    right: Math.ceil(right * scale), bottom: Math.ceil(bottom * scale),
  }));
  const x = Math.max(0, Math.min(...boxes.map((box) => box.left)));
  const y = Math.max(0, Math.min(...boxes.map((box) => box.top)));
  const width = Math.min(images.ground.width, Math.max(...boxes.map((box) => box.right))) - x;
  const height = Math.min(images.ground.height, Math.max(...boxes.map((box) => box.bottom))) - y;
  if (width <= 0 || height <= 0) return null;

  const own = (i) => {
    const px = x + i % width;
    const py = y + Math.floor(i / width);
    return boxes.some(({ left, top, right, bottom }) => px >= left && px < right && py >= top && py < bottom);
  };
  const crops = {};
  for (const [name, image] of Object.entries(images)) {
    crops[name] = crop(image, x, y, width, height);
  }
  const letters = lettersOf(crops, own, size * scale, ink);
  if (!letters) return null;
  const list = places(crops.ground, letters, size * scale);
  const [large, small] = level === 'AAA' ? [4.5, 7] : [3, 4.5];
  const needed = isLarge(size, weight) ? large : small;
  const { worst, share, passes } = judge(list, needed);
  return {
    words, selector,
    // A ratio of 4.496 must still fail a 4.5 threshold.
    ratio: Math.floor(worst * 100 + 1e-6) / 100,
    needed, size: Math.round(size * 10) / 10, share: Math.round(share * 100),
    ink: passes ? null : plainInk(list, needed),
    shade: passes ? null : smallestShade(list, needed),
  };
}
