import fs from 'node:fs';
import path from 'node:path';

const YT_CACHE_DIR = path.resolve(process.cwd(), '.cache', 'yt');

export function posterUrlForVideo(id: string): string {
  const cached = path.join(YT_CACHE_DIR, `${id}.webp`);
  return fs.existsSync(cached)
    ? `/assets/images/yt/${id}.webp`
    : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}
