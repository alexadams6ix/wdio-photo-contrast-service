# wdio-photo-contrast-service

A WebdriverIO service that finds words on photos, gradients and videos that are hard to read.

Accessibility checkers compare the colour of a text with one background colour. On a photo there is no such colour, so they leave these texts out or mark them for you to check by eye. This service takes screenshots and measures the letters where they stand.

![A hotel page: white words on a bright photo of a bay](https://raw.githubusercontent.com/alexadams6ix/wdio-photo-contrast-service/main/docs/bay.jpg)

```js
it('has words that can be read on every photo', async () => {
  await browser.url('/');
  expect(await browser.checkPhotoContrast()).toEqual([]);
});
```

For the page above, the test fails and shows this:

```js
[
  {
    words: 'Seven quiet rooms, one long jetty, and a boat you can borrow. Breakfast is on the terrace until eleven.',
    selector: '#storybook-root > section > p',
    ratio: 1.28,
    needed: 4.5,
    size: 16,
    share: 93,
    ink: null,
    shade: { colour: 'black', percent: 49 },
  },
  {
    words: 'A week by the water',
    selector: '#storybook-root > section > h1',
    ratio: 1.24,
    needed: 3,
    size: 40,
    share: 100,
    ink: 'black',
    shade: { colour: 'black', percent: 38 },
  },
]
```

## Install

```sh
npm install --save-dev wdio-photo-contrast-service
```

It runs with WebdriverIO 9 and 10. Add it to `wdio.conf.js`:

```js
export const config = {
  // ...
  services: [['photo-contrast', { level: 'AA' }]],
};
```

With TypeScript, add `"wdio-photo-contrast-service"` to the `types` in your `tsconfig.json`.

## Options

You can set `level` and `ignore` for all tests in `wdio.conf.js`, or for one call: `browser.checkPhotoContrast({ level: 'AAA' })`.

| Option | Default | What it does |
| --- | --- | --- |
| `level` | `'AA'` | AA asks for a contrast of 4.5, and 3 for large text. AAA asks for 7 and 4.5. |
| `ignore` | `''` | Leaves out everything that matches this CSS selector, for example `'.logo'`. |
| `all` | `false` | Also returns the texts that pass. Only for one call. |

Text is large from 24 px on, or from 18.66 px on if it is bold.

## Result

You get a list with the worst text first. An empty list means that nothing is too weak.

| Field | Meaning |
| --- | --- |
| `words` | The text, up to 120 characters. |
| `selector` | A CSS selector for its element. For a text in a shadow root, the selector of the host. |
| `ratio` | The contrast in the weakest spot, from 1 to 21. |
| `needed` | The contrast that this text needs. |
| `size` | The font size in CSS pixels. |
| `share` | How much of the letters falls short, in percent. |
| `ink` | `'black'` or `'white'` if letters in that colour could be read everywhere, else `null`. |
| `shade` | The lightest black or white layer behind the words that would be enough, else `null`. |

With several browsers in one test (multiremote) you get one list for each browser, in the order of `browser.instances`.

## How it measures

1. The page is scrolled from top to bottom, one window after the other. Each time the service waits for pictures and fonts, stops everything that moves, and looks for words that stand on a picture.
2. It takes three screenshots: one without words, one with all words white and one with all words black. Where white and black give a different pixel, there is a letter that people can see. If a filter, a blend or an opacity changes the colour of the words, one to four more screenshots show their real colour.
3. It goes along each line in steps smaller than a letter and compares the letters with what lies under and beside them. The weakest spot counts. An average would hide it: white words that run from a dark wall into a bright sky are readable on average, and unreadable at their end.

A dark shadow around white letters helps, and is counted. When the check is over, the page is as it was before.

Most of the time goes into the screenshots. A page of ten windows, full of large photos at double pixel density, took 32 seconds on an M3 Pro. For long pages, raise the `timeout` of your test.

## What it does not do

- Words on one solid colour are left out. [axe](https://github.com/dequelabs/axe-core) is good at those.
- It does not read words inside a picture, in form fields, in `::before` and `::after`, or in closed shadow roots.
- It scrolls the page, but not the panels inside it, and it does not look into frames.
- It judges one moment. A video or a slideshow can show a brighter picture a second later.
- Enough contrast does not make a busy photo calm. If a text passes and still tires you, trust your eyes.

## Who makes this

The [imagera.ai Team](https://imagera.ai/). We put a lot of words on pictures. The code was written with AI assistance, and its results are compared with values worked out by hand.

For Storybook we made the same check as an addon: [storybook-addon-photo-contrast](https://github.com/alexadams6ix/storybook-addon-photo-contrast).

[MIT](LICENSE)
