/*
 * Privacy guard: verifies that NO image under src/content/ contains embedded
 * GPS coordinates or EXIF/XMP/IPTC location metadata.
 *
 * Used by:
 *   - Astro build (`astro:build:start` in src/integrations/site-pipeline.ts)
 *   - Git pre-commit hook (`.githooks/pre-commit`)
 *   - Manual check (`npm run check:location`)
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import exifr from 'exifr';

const IMAGE_EXT = /\.(jpe?g|png|webp|tiff?)$/i;
const LOCATION_KEY = /^(gps|latitude|longitude|altitude|city|state|country|sublocation|location)/i;

function walkImages(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkImages(full, out);
    else if (IMAGE_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

export async function checkPhotoLocations(rootDir = process.cwd()) {
  const contentDir = path.join(rootDir, 'src', 'content');
  const files = walkImages(contentDir);
  const violations = [];

  for (const file of files) {
    const gps = await exifr.gps(file).catch(() => null);
    const meta = await exifr
      .parse(file, { gps: true, xmp: true, iptc: true, tiff: false, exif: false })
      .catch(() => null);

    const keys = meta
      ? Object.keys(meta).filter(
          (k) => LOCATION_KEY.test(k) && meta[k] !== undefined && meta[k] !== ''
        )
      : [];

    const hasCoords = Boolean(
      gps && (gps.latitude !== undefined || gps.longitude !== undefined)
    );

    if (hasCoords || keys.length > 0) {
      violations.push({
        file: path.relative(rootDir, file),
        hasCoords,
        keys,
      });
    }
  }

  if (violations.length > 0) {
    const lines = violations.map(
      (v) => `  - ${v.file} (${v.keys.join(', ') || 'GPS coordinates'})`
    );
    throw new Error(
      `Location/GPS metadata detected in ${violations.length} image(s):\n${lines.join('\n')}\nStrip GPS/location metadata before building or committing.`
    );
  }

  return files.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkPhotoLocations()
    .then((count) => {
      console.log(`[location-check] OK — ${count} image(s) scanned, 0 location/GPS tags found.`);
    })
    .catch((err) => {
      console.error(`[location-check] FAILED:\n${err.message}`);
      process.exit(1);
    });
}
