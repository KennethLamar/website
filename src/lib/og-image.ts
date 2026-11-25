import sharp from 'sharp';
import { escapeXml } from './feed';

export interface OgCardOptions {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  footer?: string;
}

function wrapLines(raw: string, maxChars: number, maxLines: number): string[] {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const tokens = normalized.split(' ').flatMap((word) => {
    if (word.length <= maxChars) return [word];
    const chunks: string[] = [];
    for (let i = 0; i < word.length; i += maxChars - 1) {
      chunks.push(word.slice(i, i + maxChars - 1));
    }
    return chunks;
  });

  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < tokens.length; i += 1) {
    const word = tokens[i];
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }

    if (lines.length + 1 >= maxLines) {
      const base = current || word.slice(0, maxChars - 1);
      lines.push(`${base.replace(/[.,;:!?-]+$/, '').slice(0, maxChars - 1)}…`);
      return lines;
    }

    if (current) lines.push(current);
    current = word;
  }

  if (current) {
    lines.push(current);
  }

  return lines.slice(0, maxLines);
}

/**
 * Renders a 1200x630 PNG OpenGraph social card directly from SVG via Sharp.
 */
export async function renderOgCardPng({
  title,
  subtitle,
  eyebrow,
  footer = 'Kenneth Lamar · kennethmlamar.com',
}: OgCardOptions): Promise<ArrayBuffer> {
  const longTitle = title.trim().length > 62;
  const titleSize = longTitle ? 46 : 56;
  const titleLineHeight = longTitle ? 58 : 68;
  const titleMaxChars = longTitle ? 34 : 28;
  const titleLines = wrapLines(title, titleMaxChars, 4);

  const titleStartY = eyebrow ? 168 : 136;
  const afterTitleY = titleStartY + titleLines.length * titleLineHeight;
  const subtitleLines = subtitle ? wrapLines(subtitle, 58, 2) : [];
  const subtitleStartY = Math.min(afterTitleY + 28, 446);

  const titleText = titleLines
    .map(
      (line, index) =>
        `<text x="76" y="${titleStartY + index * titleLineHeight}" fill="#f3f5f8" font-family="Georgia, 'Times New Roman', serif" font-size="${titleSize}" font-weight="700">${escapeXml(line)}</text>`
    )
    .join('\n  ');

  const subtitleText = subtitleLines
    .map(
      (line, index) =>
        `<text x="76" y="${subtitleStartY + index * 36}" fill="#c4cedb" font-family="'DejaVu Sans', 'Liberation Sans', sans-serif" font-size="26">${escapeXml(line)}</text>`
    )
    .join('\n  ');

  const eyebrowText = eyebrow
    ? `<text x="76" y="108" fill="#60a5fa" font-family="'DejaVu Sans', 'Liberation Sans', sans-serif" font-size="22" font-weight="700" letter-spacing="2">${escapeXml(eyebrow.toUpperCase())}</text>`
    : '';

  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">',
    '  <rect width="1200" height="630" fill="#151c26"/>',
    '  <rect x="0" y="0" width="1200" height="12" fill="#3b82f6"/>',
    '  <rect x="36" y="42" width="1128" height="546" rx="12" fill="none" stroke="#253041" stroke-width="2"/>',
    '  <circle cx="1084" cy="120" r="140" fill="#3b82f6" fill-opacity="0.08"/>',
    eyebrowText ? `  ${eyebrowText}` : '',
    `  ${titleText}`,
    subtitleText ? `  ${subtitleText}` : '',
    '  <line x1="76" y1="526" x2="1124" y2="526" stroke="#253041" stroke-width="2"/>',
    `  <text x="76" y="562" fill="#9aa6b5" font-family="'DejaVu Sans', 'Liberation Sans', sans-serif" font-size="24" font-weight="600">${escapeXml(footer)}</text>`,
    '</svg>',
  ]
    .filter(Boolean)
    .join('\n');

  const buf = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
  const ab = new ArrayBuffer(buf.byteLength);
  new Uint8Array(ab).set(buf);
  return ab;
}
