// WebDriver serializes just this function. Its closure lives for one scan, across the screenshot commands.
export function startScan(key, ignore) {
  const PICTURES = new Set(['img', 'video', 'canvas', 'svg', 'image', 'object', 'embed', 'iframe']);
  const PAINTED = /(url|gradient|image-set|image|cross-fade|paint|element)\(/;
  const SKIP = ':disabled, [aria-disabled="true"], [inert], input, textarea, select, option';
  const HOLDS = ['transform', 'translate', 'rotate', 'scale', 'perspective', 'filter', 'backdropFilter'];

  const origin = { left: scrollX, top: scrollY, behavior: 'instant' };
  const ids = new WeakMap();
  let nextId = 0;

  function* above(node) {
    for (let at = node; at; at = at.assignedSlot ?? at.parentElement ?? at.getRootNode().host) yield at;
  }

  function* everything(root) {
    for (const element of root.children) {
      if (getComputedStyle(element).display === 'none') continue;
      yield element;
      if (element.shadowRoot) yield* everything(element.shadowRoot);
      yield* everything(element);
    }
  }

  const isInside = (outer, node) => [...above(node)].includes(outer);
  const cut = (a, b) => ({
    left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom),
  });
  // An icon beside a word can touch it by a hair.
  const isThere = ({ left, top, right, bottom }) => right - left > 1.5 && bottom - top > 1.5;
  const covers = (outer, line) => outer.left <= line.left + 1 && outer.top <= line.top + 1
    && outer.right >= line.right - 1 && outer.bottom >= line.bottom - 1;

  function visible(whole, element) {
    let rect = cut(whole, { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
    if (!isThere(rect)) return rect;
    let loose = null;
    for (const at of above(element)) {
      if (at === document.body || at === document.documentElement) break;
      const style = getComputedStyle(at);
      const { position, overflowX, overflowY, display } = style;
      // A positioned box can escape clipping up to its containing block.
      if (HOLDS.some((name) => style[name] !== 'none') || (loose === 'absolute' && position !== 'static')) loose = null;
      if (!loose && !['inline', 'contents'].includes(display) && (overflowX !== 'visible' || overflowY !== 'visible')) {
        rect = cut(rect, at.getBoundingClientRect());
      }
      if (position === 'absolute' || position === 'fixed') loose = position;
    }
    return rect;
  }

  function isPicture(element) {
    if (PICTURES.has(element.localName)) return true;
    const { backgroundImage, backgroundClip } = getComputedStyle(element);
    if (!backgroundClip.includes('text') && PAINTED.test(backgroundImage)) return true;
    return ['::before', '::after'].some((part) => {
      const style = getComputedStyle(element, part);
      return style.content !== 'none' && style.content !== 'normal' && PAINTED.test(`${style.backgroundImage} ${style.content}`);
    });
  }

  // Convert CSS colours to sRGB without reading any picture from the page.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const brush = canvas.getContext('2d', { willReadFrequently: true });

  function colour(css) {
    brush.clearRect(0, 0, 1, 1);
    brush.fillStyle = css;
    brush.fillRect(0, 0, 1, 1);
    return [...brush.getImageData(0, 0, 1, 1).data];
  }

  function onPicture(element, lines, pictures) {
    const touching = pictures.filter(({ rect }) => lines.some((line) => isThere(cut(line, rect))));
    if (!touching.length) return false;
    // An opaque label hides pictures outside it. An SVG alone is no background for its own text.
    const floor = [...above(element)].find((at) => {
      const { backgroundColor, backgroundClip, opacity } = getComputedStyle(at);
      if (opacity !== '1' || backgroundClip.includes('text') || colour(backgroundColor)[3] < 255) return false;
      const rect = at.getBoundingClientRect();
      return lines.every((line) => covers(rect, line));
    });
    return touching.some(({ element: picture }) => (!floor || isInside(floor, picture))
      && (picture.localName !== 'svg' || !isInside(picture, element)));
  }

  function selectorOf(element) {
    let at = element;
    while (at.getRootNode() instanceof ShadowRoot) at = at.getRootNode().host;
    const steps = [];
    for (; at && at !== document.body && at.parentElement; at = at.parentElement) {
      const id = at.id && `#${CSS.escape(at.id)}`;
      if (id && document.querySelectorAll(id).length === 1) return [id, ...steps].join(' > ');
      const twins = [...at.parentElement.children].filter(({ localName }) => localName === at.localName);
      steps.unshift(CSS.escape(at.localName) + (twins.length > 1 ? `:nth-of-type(${twins.indexOf(at) + 1})` : ''));
    }
    return ['body', ...steps].join(' > ');
  }

  function isMixed({ backgroundClip, mixBlendMode, filter, opacity }) {
    return backgroundClip.includes('text') || mixBlendMode !== 'normal' || filter !== 'none' || opacity !== '1';
  }

  /**
   * The style does not say what colour such words have on the screen. Drawn with thick letters in their own colour, they show it
   * in every pixel. That fails where fill and stroke would mix: in half-transparent words, and where the fill is another
   * colour than the stroke. There the page is read as it is, and the ground worked out of it.
   */
  function howToRead(style, alpha) {
    return alpha === (style.webkitTextFillColor === style.color ? 255 : 0) ? 'thick' : 'mixed';
  }

  function wordsOnPictures(elements) {
    const pictures = elements.filter(isPicture)
      .map((element) => ({ element, rect: visible(element.getBoundingClientRect(), element) }))
      .filter(({ rect }) => isThere(rect));
    if (!pictures.length) return [];
    const dialog = elements.filter((element) => element.matches(':modal, [aria-modal="true"]')
      && element.checkVisibility({ opacityProperty: true, visibilityProperty: true })).at(-1);
    const found = [];
    const range = document.createRange();
    for (const element of elements) {
      const own = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.data.trim());
      if (!own.length || PICTURES.has(element.localName)) continue;
      const ancestors = [...above(element)];
      if (dialog && !ancestors.includes(dialog)) continue;
      if (ancestors.some((at) => at.matches(SKIP) || (ignore && at.matches(ignore)))) continue;
      const lines = own.flatMap((node) => {
        range.selectNodeContents(node);
        return [...range.getClientRects()].map((line) => visible(line, element)).filter(isThere);
      });
      if (!lines.length || !onPicture(element, lines, pictures)) continue;
      const styles = ancestors.map((at) => getComputedStyle(at));
      const [style] = styles;
      if (style.visibility !== 'visible' || styles.some((at) => at.opacity === '0')) continue;
      const fill = element instanceof SVGElement ? style.fill : style.webkitTextFillColor || style.color;
      // Distinct texts in the same shadow root can share both a host selector and their words.
      if (!ids.has(element)) ids.set(element, nextId++);
      found.push({
        id: ids.get(element), selector: selectorOf(element), lines,
        words: own.map(({ data }) => data.trim()).join(' ').replace(/\s+/g, ' ').slice(0, 120),
        size: parseFloat(style.fontSize), weight: Number(style.fontWeight),
        ink: styles.some(isMixed) ? (element instanceof SVGElement ? 'mixed' : howToRead(style, colour(fill)[3])) : colour(fill),
      });
    }
    return found;
  }

  async function within(time, promises) {
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(resolve, time); });
    await Promise.race([Promise.allSettled(promises), timeout]);
    clearTimeout(timer);
  }

  async function settle() {
    const controller = new AbortController();
    const pictures = [];
    try {
      for (const element of everything(document)) {
        if (element.localName === 'img' && !element.complete) {
          const { top, bottom } = element.getBoundingClientRect();
          // An image without intrinsic dimensions yet can have zero height at the top.
          if (element.loading !== 'lazy' || (top < innerHeight && bottom >= 0)) pictures.push(element.decode());
        }
        if (element.localName === 'video' && element.autoplay && element.readyState < 2) {
          pictures.push(new Promise((resolve) => {
            element.addEventListener('loadeddata', resolve, { once: true, signal: controller.signal });
          }));
        }
      }
      await within(8000, pictures);
    } finally {
      controller.abort();
    }
    const running = document.getAnimations().filter((animation) => animation.playState === 'running'
      && Number.isFinite(animation.effect?.getComputedTiming().endTime));
    await within(1500, [document.fonts.ready, ...running.map(({ finished }) => finished)]);
  }

  const scrolling = new CSSStyleSheet();
  scrolling.replaceSync(':root, body { scroll-snap-type: none !important; overflow-anchor: none !important; }');
  const still = new CSSStyleSheet();
  still.replaceSync(`
    *, *::before, *::after {
      transition-duration: 0s !important;
      transition-delay: 0s !important;
      animation-play-state: paused !important;
      caret-color: transparent !important;
    }`);
  const words = new CSSStyleSheet();
  const roots = [];
  const clipped = [];
  const seeThrough = [];
  const playing = [];
  const marker = `data-${key}`;

  function freeze(elements) {
    roots.push(document);
    for (const element of elements) {
      if (element.shadowRoot) roots.push(element.shadowRoot);
      const { backgroundClip, webkitTextFillColor, color } = getComputedStyle(element);
      if (backgroundClip.includes('text')) clipped.push(element);
      if (webkitTextFillColor !== color) seeThrough.push(element);
      if (element.localName === 'video' && !element.paused && !element.ended) {
        playing.push(element);
        element.pause();
      }
    }
    for (const root of roots) root.adoptedStyleSheets = [...root.adoptedStyleSheets, still, words];
    // CSS alone cannot pause a transition in progress or a script's Web Animation.
    for (const animation of document.getAnimations()) {
      if (animation.playState === 'running') {
        playing.push(animation);
        animation.pause();
      }
    }
  }

  /** Thick letters fill every pixel that a letter touches. The stroke takes no room, so no line moves. */
  function paint(fill, thick) {
    for (const element of clipped) element.toggleAttribute(marker, Boolean(fill));
    for (const element of seeThrough) element.toggleAttribute(`${marker}-fill`, !fill && Boolean(thick));
    const ownColour = `
      *, *::before, *::after { -webkit-text-stroke: 3px currentcolor !important; }
      [${marker}-fill] { -webkit-text-stroke-color: transparent !important; }`;
    words.replaceSync(fill ? `
      *, *::before, *::after {
        -webkit-text-fill-color: ${fill} !important;
        -webkit-text-stroke-color: ${fill} !important;
        text-decoration-color: ${fill} !important;
        ${thick ? '-webkit-text-stroke-width: 3px !important;' : ''}
      }
      text, tspan, textPath { fill: ${fill} !important; stroke: ${thick ? fill : 'none'} !important; stroke-width: 3px !important; }
      [${marker}] { background: none !important; }` : thick ? ownColour : '');
  }

  function release() {
    if (!roots.length) return;
    try {
      paint(null);
      // Flush the real colours while transitions are still suppressed.
      document.documentElement.getBoundingClientRect();
    } finally {
      clipped.length = seeThrough.length = 0;
      for (const root of roots) {
        root.adoptedStyleSheets = root.adoptedStyleSheets.filter((sheet) => sheet !== still && sheet !== words);
      }
      roots.length = 0;
      for (const item of playing.splice(0)) item.play()?.catch(() => {});
    }
  }

  async function step(top) {
    scrollTo({ top, left: 0, behavior: 'instant' });
    await new Promise(requestAnimationFrame);
    await settle();
    // A WebDriver script timeout can trigger cleanup while settle is still waiting.
    if (!window[key]) return;
    const elements = [...everything(document)];
    freeze(elements);
    await new Promise(requestAnimationFrame);
    const texts = wordsOnPictures(elements);
    const scroller = document.scrollingElement ?? document.documentElement;
    const height = scroller.clientHeight || innerHeight;
    const bottom = Math.max(0, scroller.scrollHeight - height);
    const next = Math.min(bottom, scrollY + Math.max(1, Math.floor(height * 0.8)));
    return { texts, width: innerWidth, next: next > scrollY + 0.5 ? next : null };
  }

  function finish() {
    try {
      release();
    } finally {
      delete window[key];
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== scrolling);
      scrollTo(origin);
    }
  }

  window[key] = { step, paint, release, finish };
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, scrolling];
}
