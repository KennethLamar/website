import { getImage } from 'astro:assets';
import type { APIRoute } from 'astro';
import site from '../../data/site.json';
import { escapeCdata, escapeXml } from '../../lib/feed';
import { formatExif, getSortedPhotos } from '../../lib/photos';
import { formatDate } from '../../lib/posts';

export const GET: APIRoute = async ({ site: astroSite }) => {
  const baseUrl = (astroSite ? astroSite.href : site.url).replace(/\/+$/, '');
  const photos = await getSortedPhotos();
  const updated =
    photos.length > 0 ? photos[0].data.takenAt.toISOString() : new Date().toISOString();

  const entries = await Promise.all(
    photos.map(async (photo) => {
      const photoUrl = `${baseUrl}/photos/${photo.id}/`;
      const thumb = await getImage({
        src: photo.data.image,
        width: 1200,
        format: 'jpeg',
        quality: 85,
      });
      const imgUrl = new URL(thumb.src, baseUrl).href;
      const width = Number(thumb.attributes.width || photo.data.image.width);
      const height = Number(
        thumb.attributes.height ||
          Math.round((photo.data.image.height * width) / photo.data.image.width)
      );
      const exif = formatExif(photo.data);
      const html = [
        `<p><a href="${escapeXml(photoUrl)}"><img src="${escapeXml(imgUrl)}" alt="${escapeXml(photo.data.title)}" width="${width}" height="${height}" /></a></p>`,
        exif
          ? `<p>${escapeXml(exif)} — ${escapeXml(formatDate(photo.data.takenAt))}</p>`
          : `<p>${escapeXml(formatDate(photo.data.takenAt))}</p>`,
      ].join('');

      return [
        '  <entry>',
        `    <title>${escapeXml(photo.data.title)}</title>`,
        `    <link href="${escapeXml(photoUrl)}"/>`,
        `    <updated>${photo.data.takenAt.toISOString()}</updated>`,
        `    <id>${escapeXml(photoUrl)}</id>`,
        `    <content type="html"><![CDATA[${escapeCdata(html)}]]></content>`,
        '  </entry>',
      ].join('\n');
    })
  );

  const xml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <title>${escapeXml(site.name)} — Photography</title>`,
    `  <subtitle>Photography portfolio by ${escapeXml(site.authorName)}.</subtitle>`,
    `  <link href="${escapeXml(baseUrl)}/photos/feed.xml" rel="self"/>`,
    `  <link href="${escapeXml(baseUrl)}/photos/"/>`,
    `  <updated>${updated}</updated>`,
    `  <id>${escapeXml(baseUrl)}/photos/</id>`,
    '  <author>',
    `    <name>${escapeXml(site.authorName)}</name>`,
    '  </author>',
    ...entries,
    '</feed>',
    '',
  ].join('\n');

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/atom+xml; charset=utf-8',
    },
  });
};
