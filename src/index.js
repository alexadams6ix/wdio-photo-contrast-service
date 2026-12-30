import { randomUUID } from 'node:crypto';
import { PNG } from 'pngjs';
import { startScan } from './find.js';
import { measure } from './pixels.js';

async function capture(browser, key, top) {
  const { texts, width, next } = await browser.execute((key, top) => window[key].step(top), key, top);
  const shots = {};
  if (texts.length) {
    const paints = { ground: ['transparent'], white: ['#fff'], black: ['#000'] };
    if (texts.some((text) => text.ink === 'thick')) paints.thick = [null, true];
    if (texts.some((text) => text.ink === 'mixed')) {
      Object.assign(paints, { page: [null], thickWhite: ['#fff', true], thickBlack: ['#000', true] });
    }
    for (const [name, [fill, thick = false]] of Object.entries(paints)) {
      await browser.execute((key, fill, thick) => window[key].paint(fill, thick), key, fill, thick);
      shots[name] = await browser.takeScreenshot();
    }
  }
  await browser.execute((key) => window[key].release(), key);

  const images = {};
  for (const [name, shot] of Object.entries(shots)) {
    const image = PNG.sync.read(Buffer.from(shot, 'base64'));
    if (images.ground && (images.ground.width !== image.width || images.ground.height !== image.height)) {
      throw new Error('Screenshot dimensions changed during the contrast check');
    }
    images[name] = image;
  }
  return { texts, images, width, next };
}

const byContrast = (a, b) => a.ratio / a.needed - b.ratio / b.needed;

async function scan(browser, { level, ignore, all }) {
  const key = `wdio-photo-${randomUUID()}`;
  const results = new Map();
  try {
    await browser.execute(startScan, key, ignore);
    let top = 0;
    while (true) {
      const { texts, images, width, next } = await capture(browser, key, top);
      for (const text of texts) {
        const result = measure(text, images, images.ground.width / width, level);
        if (!result || (!all && result.ratio >= result.needed)) continue;
        const previous = results.get(text.id);
        if (!previous || byContrast(result, previous) < 0) results.set(text.id, result);
      }
      if (next === null || next <= top) break;
      top = next;
    }
  } finally {
    await browser.execute((key) => window[key]?.finish(), key);
  }
  return [...results.values()].sort(byContrast);
}

export default class PhotoContrastService {
  constructor({ level = 'AA', ignore = '' } = {}) {
    this.level = level;
    this.ignore = ignore;
  }

  before(capabilities, specs, browser) {
    const defaults = this;
    browser.addCommand('checkPhotoContrast', async function ({
      level = defaults.level, ignore = defaults.ignore, all = false,
    } = {}) {
      if (level !== 'AA' && level !== 'AAA') throw new TypeError('level must be AA or AAA');
      const options = { level, ignore, all };
      if (!Array.isArray(this.instances)) return scan(this, options);

      // Wait for every session to restore its page, even if one failed.
      const scans = this.instances.map((name) => scan(this.getInstance(name), options));
      const results = await Promise.allSettled(scans);
      const error = results.find((result) => result.status === 'rejected');
      if (error) throw error.reason;
      return results.map((result) => result.value);
    });
  }
}
