import fs from 'node:fs';
import path from 'node:path';

export interface LinkPreviewMeta {
  title?: string;
  description?: string;
  image?: string;
  logo?: string;
  logoFavicon?: string;
  publisher?: string;
  author?: string;
  imageWidth?: number;
  imageHeight?: number;
  logoWidth?: number;
  logoHeight?: number;
}

const DATA_FILE = path.resolve(process.cwd(), '.cache', 'link-previews.json');

let cached: Record<string, LinkPreviewMeta> = {};
let cachedMtime = 0;

export function getLinkPreview(url: string): LinkPreviewMeta | null {
  try {
    const stat = fs.statSync(DATA_FILE);
    if (stat.mtimeMs !== cachedMtime) {
      cached = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      cachedMtime = stat.mtimeMs;
    }
    const meta = cached[url];
    if (!meta || (!meta.title && !meta.description)) return null;
    return meta;
  } catch {
    return null;
  }
}
