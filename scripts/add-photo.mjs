/*
 * Imports a photo into src/content/photos/ while preserving safe camera EXIF
 * metadata and calibrated ICC profiles (e.g. Display P3), stripping all GPS/XMP/IPTC
 * location tags, and verifying privacy compliance with checkPhotoLocations().
 *
 * Usage:
 *   npm run add-photo -- <source-image> [--title "Photo Title"] [--date "YYYY-MM-DD"] [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import exifr from 'exifr';
import sharp from 'sharp';
import { checkPhotoLocations } from './check-photo-location.mjs';

const root = path.resolve(import.meta.dirname, '..');
const photosDir = path.join(root, 'src', 'content', 'photos');

function printHelp() {
  console.log(`Usage:
  npm run add-photo -- <source-image> [options]

Options:
  --title <text>     Destination title / filename without extension
  --date <YYYY-MM-DD> Override EXIF DateTimeOriginal (formatted as YYYY:MM:DD 12:00:00)
  --dry-run          Inspect parsed metadata and output path without writing files
  -h, --help         Show this help message`);
}

function parseArgs(argv) {
  const opts = {
    source: '',
    title: '',
    date: '',
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--title' && argv[i + 1]) {
      opts.title = argv[i + 1].trim();
      i += 1;
    } else if (arg === '--date' && argv[i + 1]) {
      opts.date = argv[i + 1].trim();
      i += 1;
    } else if (!arg.startsWith('-') && !opts.source) {
      opts.source = arg;
    } else {
      throw new Error(`Unknown or incomplete option: ${arg}`);
    }
  }

  return opts;
}

function formatExifDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}:${pad(date.getUTCMonth() + 1)}:${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  );
}

function toExifRational(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  if (value < 1) {
    const denom = Math.round(1 / value);
    return denom > 0 ? `1/${denom}` : undefined;
  }
  const scaled = Math.round(value * 10);
  if (scaled % 10 === 0) return `${scaled / 10}/1`;
  return `${scaled}/10`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  if (!opts.source) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  const sourcePath = path.resolve(process.cwd(), opts.source);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Source file not found: ${sourcePath}`);
  }

  const ext = path.extname(sourcePath).toLowerCase();
  if (!/^\.(jpe?g|png|webp)$/i.test(ext)) {
    throw new Error(`Unsupported extension "${ext}" (expected .jpg, .jpeg, .png, or .webp).`);
  }

  const title = opts.title || path.basename(sourcePath, path.extname(sourcePath));
  if (/[<>:"/\\|?*]/.test(title)) {
    throw new Error(`Title contains invalid filename characters: "${title}"`);
  }

  let overrideExifDate;
  if (opts.date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.date)) {
      throw new Error(`Invalid --date "${opts.date}": expected YYYY-MM-DD.`);
    }
    overrideExifDate = `${opts.date.replaceAll('-', ':')} 12:00:00`;
  }

  const rawExif =
    (await exifr
      .parse(sourcePath, {
        pick: [
          'Make',
          'Model',
          'LensModel',
          'ExposureTime',
          'FNumber',
          'ISO',
          'FocalLength',
          'DateTimeOriginal',
          'CreateDate',
        ],
      })
      .catch(() => null)) || {};

  const ifd0 = {};
  if (rawExif.Make) ifd0.Make = String(rawExif.Make).trim();
  if (rawExif.Model) ifd0.Model = String(rawExif.Model).trim();

  const exifIfd = {};
  const originalDate = overrideExifDate
    ? overrideExifDate
    : rawExif.DateTimeOriginal instanceof Date
      ? formatExifDate(rawExif.DateTimeOriginal)
      : rawExif.CreateDate instanceof Date
        ? formatExifDate(rawExif.CreateDate)
        : undefined;

  if (originalDate) exifIfd.DateTimeOriginal = originalDate;
  if (rawExif.LensModel) exifIfd.LensModel = String(rawExif.LensModel).trim();

  const exposure = toExifRational(rawExif.ExposureTime);
  if (exposure) exifIfd.ExposureTime = exposure;

  const aperture = toExifRational(rawExif.FNumber);
  if (aperture) exifIfd.FNumber = aperture;

  if (typeof rawExif.ISO === 'number' && Number.isFinite(rawExif.ISO) && rawExif.ISO > 0) {
    exifIfd.ISOSpeedRatings = String(Math.round(rawExif.ISO));
  }

  const focalLength = toExifRational(rawExif.FocalLength);
  if (focalLength) exifIfd.FocalLength = focalLength;

  const destPath = path.join(photosDir, `${title}${ext}`);
  if (!opts.dryRun && fs.existsSync(destPath)) {
    throw new Error(`Refusing to overwrite existing photo: ${path.relative(root, destPath)}`);
  }

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          source: path.relative(root, sourcePath),
          destination: path.relative(root, destPath),
          ifd0,
          exifIfd,
        },
        null,
        2
      )
    );
    return;
  }

  let pipeline = sharp(sourcePath).rotate().keepIccProfile();
  if (Object.keys(ifd0).length > 0 || Object.keys(exifIfd).length > 0) {
    pipeline = pipeline.withExif({
      ...(Object.keys(ifd0).length > 0 ? { IFD0: ifd0 } : {}),
      ...(Object.keys(exifIfd).length > 0 ? { ExifIFD: exifIfd } : {}),
    });
  }

  if (ext === '.jpg' || ext === '.jpeg') {
    pipeline = pipeline.jpeg({ quality: 92, mozjpeg: true });
  } else if (ext === '.webp') {
    pipeline = pipeline.webp({ quality: 90 });
  } else if (ext === '.png') {
    pipeline = pipeline.png({ compressionLevel: 9 });
  }

  fs.mkdirSync(photosDir, { recursive: true });
  await pipeline.toFile(destPath);

  try {
    await checkPhotoLocations(root);
  } catch (err) {
    fs.unlinkSync(destPath);
    throw err;
  }

  console.log(`[add-photo] Added ${path.relative(root, destPath)} (0 GPS/location tags)`);
}

main().catch((err) => {
  console.error(`[add-photo] ${err.message}`);
  process.exit(1);
});
