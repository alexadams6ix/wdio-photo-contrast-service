// Only compiled, never run: the command and its result have to be known to TypeScript.
import '@wdio/globals/types';
import PhotoContrastService, { type PhotoContrastResult } from '../src/index.js';

new PhotoContrastService({ level: 'AAA', ignore: '.logo' });

export async function check() {
  const weak: PhotoContrastResult[] = await browser.checkPhotoContrast({ all: true });
  // @ts-expect-error There is no level A for contrast.
  await browser.checkPhotoContrast({ level: 'A' });
  return weak.map(({ words, ratio, shade }) => `${words}: ${ratio}, ${shade?.percent ?? 0}`);
}
