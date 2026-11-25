import fs from 'node:fs';
import path from 'node:path';
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import exifr from 'exifr';

const PHOTO_EXT = /\.(jpe?g|png|webp)$/i;

function formatShutterSpeed(exposureTime: unknown): string | undefined {
  if (typeof exposureTime !== 'number' || !Number.isFinite(exposureTime) || exposureTime <= 0) {
    return undefined;
  }
  if (exposureTime >= 1) {
    return Number.isInteger(exposureTime) ? String(exposureTime) : exposureTime.toFixed(1);
  }
  const denom = Math.round(1 / exposureTime);
  return denom > 0 ? `1/${denom}` : undefined;
}

function formatNumber(value: unknown): string | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(1)));
}

function parseMetadataDate(value: unknown): Date | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string' && value.trim()) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return undefined;
}

function slugifyId(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'photo'
  );
}

const posts = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/posts' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      date: z.coerce.date(),
      metaDesc: z.string().optional(),
      socialImage: image().optional(),
      tags: z.array(z.string()).default([]),
      draft: z.boolean().default(false),
      series: z.string().optional(),
      seriesOrder: z.number().int().positive().optional(),
    }),
});

const photos = defineCollection({
  loader: {
    name: 'photos-exif-loader',
    load: async ({ store, parseData, generateDigest }) => {
      const photosDir = path.resolve(process.cwd(), 'src', 'content', 'photos');
      if (!fs.existsSync(photosDir)) {
        store.clear();
        return;
      }

      const files = fs
        .readdirSync(photosDir)
        .filter((f) => PHOTO_EXT.test(f))
        .sort();

      const seenIds = new Set<string>();
      const toProcess: Array<{
        file: string;
        fullPath: string;
        stat: fs.Stats;
        title: string;
        id: string;
        digest: string;
      }> = [];

      for (const file of files) {
        const fullPath = path.join(photosDir, file);
        const stat = fs.statSync(fullPath);
        const title = path.basename(file, path.extname(file));
        const id = slugifyId(title);
        seenIds.add(id);

        const digest = generateDigest(`v3:${file}:${stat.size}:${stat.mtimeMs}`);
        const existing = store.get(id);
        if (existing && existing.digest === digest) continue;
        toProcess.push({ file, fullPath, stat, title, id, digest });
      }

      const CONCURRENCY = 16;
      for (let i = 0; i < toProcess.length; i += CONCURRENCY) {
        await Promise.all(
          toProcess
            .slice(i, i + CONCURRENCY)
            .map(async ({ file, fullPath, stat, title, id, digest }) => {
              const exifData =
                (await exifr
                  .parse(fullPath, {
                    pick: [
                      'Model',
                      'LensModel',
                      'FocalLength',
                      'FNumber',
                      'ExposureTime',
                      'ISO',
                      'DateTimeOriginal',
                      'CreateDate',
                    ],
                  })
                  .catch(() => null)) || {};

              let takenAt =
                parseMetadataDate(exifData.DateTimeOriginal) ??
                parseMetadataDate(exifData.CreateDate);

              // Some editors (e.g. Lightroom/Photoshop exports) store CreateDate/DateCreated
              // in XMP or IPTC rather than EXIF. Note: exifr's `pick` option skips XMP/IPTC.
              if (!takenAt) {
                const xmpIptc =
                  (await exifr
                    .parse(fullPath, { tiff: false, exif: false, xmp: true, iptc: true })
                    .catch(() => null)) || {};
                takenAt =
                  parseMetadataDate(xmpIptc.DateTimeOriginal) ??
                  parseMetadataDate(xmpIptc.CreateDate) ??
                  parseMetadataDate(xmpIptc.DateCreated);
              }

              takenAt ??= stat.mtime;

              const rawData = {
                title,
                image: `./${file}`,
                takenAt,
                camera: exifData.Model ? String(exifData.Model).trim() : undefined,
                lens: exifData.LensModel ? String(exifData.LensModel).trim() : undefined,
                focalLength: formatNumber(exifData.FocalLength),
                aperture: formatNumber(exifData.FNumber),
                shutterSpeed: formatShutterSpeed(exifData.ExposureTime),
                iso: exifData.ISO ? String(exifData.ISO).trim() : undefined,
              };

              const relFilePath = `src/content/photos/${file}`;
              const data = await parseData({ id, data: rawData, filePath: relFilePath });
              store.set({ id, data, filePath: relFilePath, digest });
            })
        );
      }

      for (const id of store.keys()) {
        if (!seenIds.has(id)) store.delete(id);
      }
    },
  },
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      image: image(),
      takenAt: z.coerce.date(),
      camera: z.string().optional(),
      lens: z.string().optional(),
      focalLength: z.string().optional(),
      aperture: z.string().optional(),
      shutterSpeed: z.string().optional(),
      iso: z.string().optional(),
    }),
});

export const collections = { posts, photos };
