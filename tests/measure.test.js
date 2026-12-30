import assert from 'node:assert/strict';
import test from 'node:test';
import { contrast, isLarge } from '../src/measure.js';
import { measure } from '../src/pixels.js';

const black = [0, 0, 0, 255];
const white = [255, 255, 255, 255];

function field(width, height, grey) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = typeof grey === 'function' ? grey(x, y) : grey;
      data.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

function shots(grey, width = 8, height = 4) {
  return {
    ground: field(width, height, grey),
    white: field(width, height, 255),
    black: field(width, height, 0),
  };
}

const text = {
  words: 'Sale', selector: '#sale', size: 16, weight: 400, ink: white,
  lines: [{ left: 0, top: 0, right: 8, bottom: 4 }],
};

test('a single step in grey crosses the AA threshold', () => {
  const passing = measure(text, shots(118), 1, 'AA');
  assert.deepEqual(passing, {
    words: 'Sale', selector: '#sale', size: 16, needed: 4.5,
    ratio: 4.54, share: 0, ink: null, shade: null,
  });
  assert.deepEqual(measure(text, shots(119), 1, 'AA'), {
    ...passing, ratio: 4.47, share: 100, ink: 'black', shade: { colour: 'black', percent: 5 },
  });
  assert.equal(contrast(black, white), 21);
  assert.equal(measure({ ...text, ink: black }, shots(255), 1, 'AA').ratio, 21);
});

test('large type and bold type have different cutoffs in CSS pixels', () => {
  assert.equal(isLarge(18.65, 700), false);
  assert.equal(isLarge(18.66, 700), true);
  assert.equal(isLarge(23.99, 600), false);
  const large = { ...text, size: 24 };
  const aa = measure(large, shots(148), 1, 'AA');
  assert.equal(aa.ratio, 3.03);
  assert.equal(aa.needed, 3);
  assert.equal(aa.share, 0);
  assert.equal(measure(large, shots(148), 1, 'AAA').needed, 4.5);
  const strict = measure(text, shots(118), 1, 'AAA');
  assert.equal(strict.needed, 7);
  assert.equal(strict.ink, null);
  assert.equal(strict.share, 100);
});

test('the worst spot counts and share is weighted by letter pixels', () => {
  const images = shots((x) => x < 12 ? 0 : 255, 24);
  images.white = field(24, 4, (x) => x < 6 || x >= 22 ? 255 : 0);
  const lines = [{ left: 0, top: 0, right: 24, bottom: 4 }];
  const result = measure({ ...text, lines }, images, 1, 'AA');
  assert.equal(result.ratio, 1);
  assert.equal(result.share, 25);
  assert.equal(result.ink, null);
  assert.equal(result.shade.colour, 'black');
});

test('unchanged pixels, faint noise and changes between lines are not letters', () => {
  const lines = [
    { left: 0, top: 0, right: 4, bottom: 1 },
    { left: 4, top: 3, right: 8, bottom: 4 },
  ];
  const images = shots(118);
  images.white = field(8, 4, (_, y) => [0, 255, 255, 7][y]);
  assert.equal(measure({ ...text, lines }, images, 1, 'AA'), null);
  assert.equal(measure(text, { ...images, white: images.black }, 1, 'AA'), null);
});

test('an original screenshot supplies the ink after blending', () => {
  const images = shots(0);
  images.white = field(8, 4, (x) => x < 4 ? 128 : 64);
  images.page = images.white;
  images.thickWhite = field(8, 4, 128);
  images.thickBlack = images.black;
  const mixed = measure({ ...text, ink: 'mixed' }, images, 1, 'AA');
  assert.equal(mixed.ratio, 5.31);
  const translucent = measure({ ...text, ink: [255, 255, 255, 128] }, shots(0), 1, 'AA');
  assert.equal(translucent.ratio, mixed.ratio);
});

test('thin letters that fill no pixel do not make the ink look weaker', () => {
  const images = shots(0);
  // White at half opacity gives 128. These letters fill three quarters of a pixel at most.
  images.white = field(8, 4, 96);
  images.page = images.white;
  images.thickWhite = field(8, 4, 128);
  images.thickBlack = images.black;
  assert.equal(measure({ ...text, ink: 'mixed' }, images, 1, 'AA').ratio, 5.31);
});

test('scale two moves the crop and doubles the sample size, but keeps the AA cutoff', () => {
  const images = shots((x) => x < 24 ? 0 : 255, 32, 12);
  images.white = field(32, 12, (x, y) => x >= 16 && y >= 8 ? 255 : 0);
  const lines = [{ left: 8, top: 4, right: 16, bottom: 6 }];
  const result = measure({ ...text, size: 12, lines }, images, 2, 'AA');
  // Two 8 px cells see both halves. White over their mean grey (127.5) gives 3.97.
  assert.equal(result.ratio, 3.97);
  assert.equal(result.size, 12);
  assert.equal(result.needed, 4.5);
});

test('offscreen edges are clipped to the image', () => {
  const lines = [{ left: -1.5, top: -3, right: 8.2, bottom: 7 }];
  assert.equal(measure({ ...text, lines }, shots(118), 1, 'AA').ratio, 4.54);
  lines[0].top = 5;
  assert.equal(measure({ ...text, lines }, shots(118), 1, 'AA'), null);
});
