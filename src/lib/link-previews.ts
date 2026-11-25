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

const CACHE_FILE = path.resolve(process.cwd(), '.cache', 'link-previews.json');
const BASELINE_FILE = path.resolve(process.cwd(), 'src', 'data', 'link-previews.json');
const OVERRIDES_FILE = path.resolve(process.cwd(), 'src', 'data', 'link-preview-overrides.json');

interface JsonFileState {
  mtimeMs: number;
  data: Record<string, LinkPreviewMeta>;
}

const fileStates = new Map<string, JsonFileState>();

function readPreviewJson(filePath: string): Record<string, LinkPreviewMeta> {
  try {
    const stat = fs.statSync(filePath);
    const prev = fileStates.get(filePath);
    if (prev && prev.mtimeMs === stat.mtimeMs) {
      return prev.data;
    }
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, LinkPreviewMeta>;
    fileStates.set(filePath, { mtimeMs: stat.mtimeMs, data });
    return data;
  } catch {
    fileStates.delete(filePath);
    return {};
  }
}

export function getLinkPreview(url: string): LinkPreviewMeta | null {
  const cacheEntry = readPreviewJson(CACHE_FILE)[url];
  const baselineEntry = readPreviewJson(BASELINE_FILE)[url];
  const overrideEntry = readPreviewJson(OVERRIDES_FILE)[url];
  if (!cacheEntry && !baselineEntry && !overrideEntry) return null;
  const meta: LinkPreviewMeta = {
    ...cacheEntry,
    ...baselineEntry,
    ...overrideEntry,
  };
  if (!meta.title && !meta.description) return null;
  return meta;
}
