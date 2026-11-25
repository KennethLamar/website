import type { ImageMetadata } from 'astro';
import { getImage } from 'astro:assets';
import { getCollection, type CollectionEntry } from 'astro:content';
import { formatDate } from './posts';

export type PhotoEntry = CollectionEntry<'photos'>;

export interface PhotoItem {
  id: string;
  image: ImageMetadata;
  title: string;
  takenAt: Date;
  year: number;
  dateLabel: string;
  exif: string;
  camera?: string;
  lens?: string;
  focalLength?: string;
  aperture?: string;
  shutterSpeed?: string;
  iso?: string;
  aspectRatio: number;
  originalSrc: string;
  originalWidth: number;
  originalHeight: number;
  eager: boolean;
  priority: boolean;
}

export function formatExif(d: PhotoEntry['data']): string {
  const parts: string[] = [];
  if (d.camera) parts.push(d.camera);
  if (d.lens) parts.push(d.lens);
  if (d.focalLength) {
    parts.push(/mm$/i.test(d.focalLength) ? d.focalLength : `${d.focalLength}mm`);
  }
  if (d.aperture) {
    parts.push(/^f\//i.test(d.aperture) ? d.aperture : `f/${d.aperture}`);
  }
  if (d.shutterSpeed && !/[∞]|NaN/i.test(d.shutterSpeed)) {
    parts.push(/s$/i.test(d.shutterSpeed) ? d.shutterSpeed : `${d.shutterSpeed}s`);
  }
  if (d.iso) {
    parts.push(/^iso/i.test(d.iso) ? d.iso : `ISO ${d.iso}`);
  }
  return parts.join(' · ');
}

export function getPhotoExifRows(d: PhotoEntry['data']): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [
    { label: 'Date taken', value: formatDate(d.takenAt) },
  ];
  if (d.camera) rows.push({ label: 'Camera', value: d.camera });
  if (d.lens) rows.push({ label: 'Lens', value: d.lens });
  if (d.focalLength) {
    rows.push({
      label: 'Focal length',
      value: /mm$/i.test(d.focalLength) ? d.focalLength : `${d.focalLength}mm`,
    });
  }
  if (d.aperture) {
    rows.push({
      label: 'Aperture',
      value: /^f\//i.test(d.aperture) ? d.aperture : `f/${d.aperture}`,
    });
  }
  if (d.shutterSpeed && !/[∞]|NaN/i.test(d.shutterSpeed)) {
    rows.push({
      label: 'Shutter speed',
      value: /s$/i.test(d.shutterSpeed) ? d.shutterSpeed : `${d.shutterSpeed}s`,
    });
  }
  if (d.iso) rows.push({ label: 'ISO', value: d.iso });
  rows.push({
    label: 'Dimensions',
    value: `${d.image.width} × ${d.image.height}`,
  });
  return rows;
}

export async function getSortedPhotos(): Promise<PhotoEntry[]> {
  const rawPhotos = await getCollection('photos');
  return rawPhotos.sort(
    (a, b) =>
      b.data.takenAt.getTime() - a.data.takenAt.getTime() ||
      a.data.title.localeCompare(b.data.title)
  );
}

export interface YearSummary {
  year: number;
  count: number;
}

export function getPhotoYears(entries: PhotoEntry[]): YearSummary[] {
  const counts = new Map<number, number>();
  for (const e of entries) {
    const y = e.data.takenAt.getUTCFullYear();
    counts.set(y, (counts.get(y) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, count]) => ({ year, count }));
}

export async function buildPhotoItems(entries: PhotoEntry[]): Promise<PhotoItem[]> {
  return Promise.all(
    entries.map(async (entry, idx) => {
      const { image, title, takenAt, camera, lens, focalLength, aperture, shutterSpeed, iso } =
        entry.data;
      const fullImage = await getImage({
        src: image,
        width: image.width,
        format: 'jpeg',
        quality: 90,
        layout: 'none',
      });
      return {
        id: entry.id,
        image,
        title,
        takenAt,
        year: takenAt.getUTCFullYear(),
        dateLabel: formatDate(takenAt),
        exif: formatExif(entry.data),
        camera,
        lens,
        focalLength,
        aperture,
        shutterSpeed,
        iso,
        aspectRatio: Number((image.width / image.height).toFixed(4)),
        originalSrc: fullImage.src,
        originalWidth: image.width,
        originalHeight: image.height,
        eager: idx < 2,
        priority: idx === 0,
      };
    })
  );
}
