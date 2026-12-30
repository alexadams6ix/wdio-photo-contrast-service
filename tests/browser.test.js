import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import * as wdio from 'webdriverio';
import PhotoContrastService from '../src/index.js';

const types = {
  '.html': 'text/html', '.css': 'text/css', '.ttf': 'font/ttf', '.png': 'image/png', '.webm': 'video/webm',
};

async function serve() {
  const server = createServer(async ({ url }, response) => {
    const { pathname, search } = new URL(url, 'http://127.0.0.1');
    const extension = extname(pathname);
    if (!/^\/[\w-]+\.\w+$/.test(pathname) || !types[extension]) return response.writeHead(404).end();
    try {
      if (search === '?late') await delay(500);
      const file = await readFile(new URL('./pages' + pathname, import.meta.url));
      if (extension === '.css' || extension === '.ttf') response.setHeader('Access-Control-Allow-Origin', '*');
      response.writeHead(200, { 'Content-Type': types[extension], 'Content-Length': file.length }).end(file);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

let site, other;
before(async () => {
  site = await serve();
  other = await serve();
});
after(() => {
  site?.close();
  other?.close();
});

const address = (page) => `http://127.0.0.1:${site.address().port}/case.html?case=${page}&port=${other.address().port}`;

function chrome(scale = 1) {
  return {
    logLevel: 'error',
    capabilities: {
      browserName: 'chrome',
      'goog:chromeOptions': {
        args: [
          '--headless=new', '--window-size=1000,800', '--force-color-profile=srgb',
          '--autoplay-policy=no-user-gesture-required', `--force-device-scale-factor=${scale}`,
        ],
      },
    },
  };
}

const whiteOn = (ratio) => [['White words on grey', ratio]];
const grey = whiteOn(4.54);
const expected = {
  image: grey,
  background: grey,
  gradient: [['Sale', 4.47]],
  'half-dark-half-white': [['White words from black into white', 1]],
  'picture-element': grey,
  'up-to-the-edge': whiteOn(21),
  'own-font': [['ABCDEFGHIJ', 1]],
  'font-from-another-server': [['ABCDEFGHIJ', 1]],
  'large-words': [['Large', 3.03]],
  'video-poster': grey,
  'video-that-nobody-started': whiteOn(1),
  'loaded-video': whiteOn(1),
  'playing-video': whiteOn([4.5, 4.7]),
  'late-picture': grey,
  'lazy-far-down': grey,
  canvas: grey,
  drawing: grey,
  'words-in-a-drawing': grey,
  'picture-of-before': grey,
  'photo-of-after': grey,
  'shadow-root': [['Words in the shadow', 4.54], ['Words in a slot', 4.54]],
  'shadow-twins': [['Twins', 1], ['Twins', 21]],
  emoji: [],
  'see-through-words': whiteOn([5.2, 5.4]),
  'faded-words': whiteOn([5.2, 5.4]),
  'faded-together': whiteOn([3.9, 4.1]),
  'faded-half-seen': whiteOn([1.9, 2.1]),
  'words-filled-with-a-picture': whiteOn([4.4, 4.6]),
  'thin-words-filled-with-a-picture': whiteOn([4.4, 4.6]),
  'blended-words': whiteOn([20.5, 21]),
  'filtered-words': whiteOn([4.5, 4.6]),
  'dark-edge': whiteOn([4.5, 21]),
  'soft-shadow': whiteOn([1.1, 3]),
  'margin-above': whiteOn(21),
  'framed-page': whiteOn(21),
  turned: grey,
  'far-down': grey,
  'dark-page': grey,
  'same-colour': whiteOn(1),
  unfolded: grey,
  'on-a-solid-label': [],
  'picture-behind-a-sheet': [],
  'picture-beside': [],
  'switched-off': [],
  invisible: [],
  'hidden-overlap': [['Visible', 4.54]],
  'for-screen-readers': [],
  'scrolled-away': [],
  'cut-off-lines': [],
  'picture-cut-off': [],
  covered: [],
  'behind-a-dialog': [['Inside', 1]],
  'open-dialog': [['Inside', 21]],
  'form-fields': [],
  ignored: [['Words', 21]],
  'closed-server': grey,
  'three-windows': [['Overlap', 1], ['Last line', 1]],
  sticky: [['Sticky', 1]],
  order: [['Small', 1], ['Large', 1], ['Readable', 21]],
};

function compare(results, rows) {
  assert.deepEqual(results.map(({ words }) => words), rows.map(([words]) => words));
  for (const [i, [, target]] of rows.entries()) {
    const { ratio } = results[i];
    if (Array.isArray(target)) {
      assert.ok(ratio >= target[0] && ratio <= target[1], `${ratio} outside ${target.join(' to ')}`);
    } else {
      assert.equal(ratio, target);
    }
  }
}

describe('Chrome screenshots', () => {
  let browser;
  let screenshots = 0;
  let failScreenshot = false;

  before(async () => {
    browser = await wdio.remote(chrome());
    new PhotoContrastService().before({}, [], browser);
    browser.overwriteCommand('takeScreenshot', async function (original) {
      screenshots++;
      if (failScreenshot) {
        const frozen = await browser.execute(() => {
          const text = document.querySelector('#host').shadowRoot.querySelector('p');
          return {
            videos: [...document.querySelectorAll('video')].map((video) => video.paused),
            running: document.getAnimations().some((animation) => animation.playState === 'running'),
            transition: getComputedStyle(text).transitionDuration,
            caret: getComputedStyle(text).caretColor,
            background: getComputedStyle(text).backgroundImage,
          };
        });
        assert.deepEqual(frozen, {
          videos: [true, true], running: false, transition: '0s', caret: 'rgba(0, 0, 0, 0)', background: 'none',
        });
        throw new Error('Interrupted screenshot');
      }
      return original();
    });
  });
  after(async () => { await browser?.deleteSession(); });

  for (const [page, rows] of Object.entries(expected)) {
    test(page, async (t) => {
      await browser.url(address(page));
      if (page === 'emoji') {
        const installed = await browser.execute(async () => {
          const font = new FontFace('Emoji', 'local("Noto Color Emoji"), local("Apple Color Emoji"), local("Segoe UI Emoji")');
          return font.load().then(() => true, () => false);
        });
        if (!installed) return t.skip('No colour emoji font on this system');
      }
      if (page === 'loaded-video') {
        await browser.waitUntil(() => browser.execute(() => document.querySelector('video').readyState >= 2));
      }
      if (page === 'playing-video') {
        await browser.waitUntil(() => browser.execute(() => document.querySelector('video').currentTime > 0));
      }
      screenshots = 0;
      const options = page === 'ignored' ? { all: true, ignore: '.brand' } : { all: true };
      const results = await browser.checkPhotoContrast(options);
      compare(results, rows);
      if (page === 'image') assert.equal(screenshots, 3);
      if (page === 'faded-words') assert.equal(screenshots, 4);
      if (page === 'faded-half-seen') assert.equal(screenshots, 6);
      if (page === 'picture-beside') assert.equal(screenshots, 0);
      if (page === 'shadow-root') assert.equal(results[0].selector, '#host');
      if (page === 'playing-video') assert.equal(await browser.execute(() => document.querySelector('video').paused), false);
    });
  }

  test('the default is failures only, ranked relative to the contrast needed', async () => {
    await browser.url(address('order'));
    compare(await browser.checkPhotoContrast(), [['Small', 1], ['Large', 1]]);
    await browser.url(address('image'));
    assert.deepEqual(await browser.checkPhotoContrast(), []);
    const strict = await browser.checkPhotoContrast({ level: 'AAA' });
    compare(strict, grey);
    assert.equal(strict[0].needed, 7);
  });

  test('a failing result includes two possible changes', async () => {
    await browser.url(address('gradient'));
    assert.deepEqual(await browser.checkPhotoContrast(), [{
      words: 'Sale', selector: '#sale', ratio: 4.47, needed: 4.5,
      size: 16, share: 100, ink: 'black', shade: { colour: 'black', percent: 5 },
    }]);
  });

  for (const fail of [false, true]) {
    test(`the page is restored after ${fail ? 'a screenshot error' : 'a scan'}`, async () => {
      await browser.url(address('restore'));
      await browser.waitUntil(() => browser.execute(() => !document.querySelector('video').paused));
      await browser.execute(rememberPage);
      failScreenshot = fail;
      try {
        if (fail) await assert.rejects(browser.checkPhotoContrast(), /Interrupted screenshot/);
        else compare(await browser.checkPhotoContrast({ all: true }), [
          ['Words in the shadow', [4.4, 4.54]], ['Words in a slot', 4.54],
        ]);
      } finally {
        failScreenshot = false;
      }
      assert.deepEqual(await browser.execute(() => window.changes()), []);
    });
  }
});

function rememberPage() {
  scrollTo({ left: 37, top: 83, behavior: 'instant' });
  const shadow = document.querySelector('#host').shadowRoot;
  const moving = document.querySelector('#moving');
  const running = moving.animate([{ opacity: 1 }, { opacity: 0.8 }], { duration: 900, iterations: Infinity });
  const paused = moving.animate([{ color: 'red' }, { color: 'green' }], 1000);
  paused.pause();

  const nodes = (root) => {
    const walker = document.createTreeWalker(root);
    const list = [];
    while (walker.nextNode()) list.push(walker.currentNode);
    return list;
  };
  const state = () => ({
    scroll: [scrollX, scrollY],
    markup: [document.documentElement.outerHTML, shadow.innerHTML],
    nodes: [...nodes(document), ...nodes(shadow)],
    sheets: [...document.styleSheets, ...document.adoptedStyleSheets, ...shadow.adoptedStyleSheets],
    videos: [...document.querySelectorAll('video')].map((video) => video.paused),
    animations: [running.playState, paused.playState, getComputedStyle(moving).animationPlayState],
    keys: Object.getOwnPropertyNames(window).filter((key) => key.startsWith('wdio-photo-')),
  });
  const original = state();
  window.changes = () => Object.entries(state()).filter(([key, items]) =>
    items.length !== original[key].length || items.some((item, i) => item !== original[key][i])
  ).map(([key]) => key);
}

test('multiremote gives a list for each instance, takes options for one call, and measures at scale two', async (t) => {
  const multiRemote = wdio.multiRemote ?? wdio.multiremote;
  const group = await multiRemote({ first: chrome(), second: chrome(2) });
  t.after(() => group.deleteSession());
  new PhotoContrastService({ level: 'AAA', ignore: '.brand' }).before({}, [], group);
  const first = group.getInstance('first');
  const second = group.getInstance('second');
  await first.url(address('ignored'));
  await second.url(address('image'));
  assert.equal(await second.execute(() => devicePixelRatio), 2);
  const results = await group.checkPhotoContrast();
  // WebdriverIO lists the instances in the order in which they have started.
  const [a, b] = ['first', 'second'].map((name) => results[group.instances.indexOf(name)]);
  assert.deepEqual(a, []);
  compare(b, grey);
  assert.equal(b[0].size, 16);
  assert.equal(b[0].needed, 7);
  assert.deepEqual(await second.checkPhotoContrast({ level: 'AA' }), []);
  compare(await first.checkPhotoContrast({ ignore: '' }), [['Brand', 1]]);
});
