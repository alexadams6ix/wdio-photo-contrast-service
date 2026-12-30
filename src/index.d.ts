import 'webdriverio';

export interface PhotoContrastOptions {
  level?: 'AA' | 'AAA';
  ignore?: string;
}

export interface CheckPhotoContrastOptions extends PhotoContrastOptions {
  all?: boolean;
}

export interface PhotoContrastResult {
  words: string;
  selector: string;
  ratio: number;
  needed: 3 | 4.5 | 7;
  size: number;
  share: number;
  ink: 'black' | 'white' | null;
  shade: { colour: 'black' | 'white'; percent: number } | null;
}

declare global {
  namespace WebdriverIO {
    interface Browser {
      checkPhotoContrast(options?: CheckPhotoContrastOptions): Promise<PhotoContrastResult[]>;
    }

    interface MultiRemoteBrowser {
      checkPhotoContrast(options?: CheckPhotoContrastOptions): Promise<PhotoContrastResult[][]>;
    }
  }
}

export default class PhotoContrastService {
  constructor(options?: PhotoContrastOptions);
  before(capabilities: unknown, specs: string[], browser: WebdriverIO.Browser | WebdriverIO.MultiRemoteBrowser): void;
}
