import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { renderMermaidSVG } from 'beautiful-mermaid';
import katex from 'katex';
import { defineHastPlugin, defineMdastPlugin, htmlToHast } from 'satteri';
import type { Element as HastElement, ElementContent as HastElementContent } from 'hast';
import sharp from 'sharp';
import slugify from 'slugify';

function isDisplaySlice(slice: string | null): boolean {
  return Boolean(slice && slice.startsWith('$$') && slice.endsWith('$$'));
}

function shouldKeepLiteralDollar(
  value: string,
  startOffset: number | undefined,
  source: string
): boolean {
  if (startOffset !== undefined && startOffset > 0 && /[\w$]/.test(source[startOffset - 1])) {
    return true;
  }
  if (value.includes('\n')) return true;
  if (!value.trim() || /^\s|\s$/.test(value)) return true;
  return false;
}

/**
 * Guards literal currency `$` spans from entering math mode and normalizes
 * single-line `$$...$$` display formulas to `math` nodes so `katexHastPlugin`
 * renders them in display mode.
 */
export const katexMdastPlugin = defineMdastPlugin({
  name: 'katex-math-mdast',
  options: { position: true },
  inlineMath(node, ctx) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    const rawSlice = start !== undefined && end !== undefined ? ctx.source.slice(start, end) : null;
    const isDisplay = isDisplaySlice(rawSlice);

    if (isDisplay) {
      ctx.replaceNode(node, {
        type: 'math',
        value: node.value.trim(),
      });
      return;
    }

    if (shouldKeepLiteralDollar(node.value, start, ctx.source)) {
      ctx.replaceNode(node, {
        type: 'text',
        value: rawSlice ?? `$${node.value}$`,
      });
    }
  },
});

function normalizeHastNamespaces(nodes: HastElementContent[]): HastElementContent[] {
  for (const node of nodes) {
    if (node.type !== 'element') continue;
    if (node.properties && ':xmlns' in node.properties) {
      const xmlns = node.properties[':xmlns'];
      if (typeof xmlns === 'string') {
        node.properties.xmlns = xmlns;
      }
      delete node.properties[':xmlns'];
    }
    if (node.children?.length) {
      normalizeHastNamespaces(node.children as HastElementContent[]);
    }
  }
  return nodes;
}

function renderKatexToHast(tex: string, displayMode: boolean): HastElementContent[] {
  const html = katex.renderToString(tex, {
    displayMode,
    throwOnError: false,
    errorColor: 'var(--color-katex-error, #b91c1c)',
  });
  const root = htmlToHast(html);
  const rootChildren: HastElementContent[] =
    'children' in root ? (root.children as HastElementContent[]) : [];
  const htmlEl = rootChildren.find(
    (c): c is HastElement => c.type === 'element' && c.tagName === 'html'
  );
  const bodyEl = htmlEl?.children.find(
    (c): c is HastElement => c.type === 'element' && c.tagName === 'body'
  );
  const children = (bodyEl?.children ?? rootChildren) as HastElementContent[];
  return normalizeHastNamespaces(children);
}

/**
 * Renders Sätteri's standard `math-display` and `math-inline` HAST nodes with
 * KaTeX directly into HAST elements. Works cleanly for both Markdown and MDX
 * without re-parsing HTML as Markdown (preventing GFM autolinks inside MathML).
 */
export const katexHastPlugin = defineHastPlugin({
  name: 'katex-math-hast',
  element: {
    filter: ['pre', 'code'],
    visit(node, ctx) {
      if (node.tagName === 'pre' && node.children.length === 1) {
        const child = node.children[0];
        if (child.type === 'element' && child.tagName === 'code') {
          const classes = child.properties?.className;
          if (Array.isArray(classes) && classes.includes('math-display')) {
            ctx.replaceNode(node, renderKatexToHast(ctx.textContent(child).trim(), true));
            return;
          }
        }
      }

      if (node.tagName === 'code') {
        const classes = node.properties?.className;
        if (!Array.isArray(classes)) return;
        if (classes.includes('math-inline')) {
          ctx.replaceNode(node, renderKatexToHast(ctx.textContent(node), false));
        }
      }
    },
  },
});

function cloneElement(el: Readonly<HastElement>, omitTitle = false): HastElement {
  const properties: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(el.properties ?? {})) {
    if (omitTitle && k === 'title') continue;
    properties[k] = v;
  }
  return {
    type: 'element',
    tagName: el.tagName,
    properties: properties as HastElement['properties'],
    children: el.children as HastElementContent[],
  };
}

function makeHeadingPermalink(id: string): HastElement {
  return {
    type: 'element',
    tagName: 'a',
    properties: {
      href: `#${id}`,
      className: ['heading-permalink'],
    },
    children: [
      {
        type: 'element',
        tagName: 'span',
        properties: { className: ['visually-hidden'] },
        children: [{ type: 'text', value: ' permalink' }],
      },
      {
        type: 'element',
        tagName: 'svg',
        properties: {
          fill: 'currentColor',
          'aria-hidden': 'true',
          focusable: 'false',
          width: '1em',
          height: '1em',
          xmlns: 'http://www.w3.org/2000/svg',
          viewBox: '0 0 24 24',
        },
        children: [
          {
            type: 'element',
            tagName: 'path',
            properties: {
              d: 'M9.199 13.599a5.99 5.99 0 0 0 3.949 2.345 5.987 5.987 0 0 0 5.105-1.702l2.995-2.994a5.992 5.992 0 0 0 1.695-4.285 5.976 5.976 0 0 0-1.831-4.211 5.99 5.99 0 0 0-6.431-1.242 6.003 6.003 0 0 0-1.905 1.24l-1.731 1.721a.999.999 0 1 0 1.41 1.418l1.709-1.699a3.985 3.985 0 0 1 2.761-1.123 3.975 3.975 0 0 1 2.799 1.122 3.997 3.997 0 0 1 .111 5.644l-3.005 3.006a3.982 3.982 0 0 1-3.395 1.126 3.987 3.987 0 0 1-2.632-1.563A1 1 0 0 0 9.201 13.6zm5.602-3.198a5.99 5.99 0 0 0-3.949-2.345 5.987 5.987 0 0 0-5.105 1.702l-2.995 2.994a5.992 5.992 0 0 0-1.695 4.285 5.976 5.976 0 0 0 1.831 4.211 5.99 5.99 0 0 0 6.431 1.242 6.003 6.003 0 0 0 1.905-1.24l1.723-1.723a.999.999 0 1 0-1.414-1.414L9.836 19.81a3.985 3.985 0 0 1-2.761 1.123 3.975 3.975 0 0 1-2.799-1.122 3.997 3.997 0 0 1-.111-5.644l3.005-3.006a3.982 3.982 0 0 1 3.395-1.126 3.987 3.987 0 0 1 2.632 1.563 1 1 0 0 0 1.602-1.198z',
            },
            children: [],
          },
        ],
      },
    ],
  };
}

export const postEnhancementsHastPlugin = defineHastPlugin({
  name: 'post-enhancements',
  element: {
    filter: ['h2', 'h3', 'p', 'iframe'],
    visit(node, ctx) {
      if (node.tagName === 'h2' || node.tagName === 'h3') {
        const headingText = ctx.textContent(node);
        const dataBag = ctx.data as Record<string, unknown>;
        let counts = dataBag.__headingSlugCounts as Map<string, number> | undefined;
        if (!counts) {
          counts = new Map<string, number>();
          dataBag.__headingSlugCounts = counts;
        }
        const base = `heading-${slugify(headingText.toLowerCase()) || 'section'}`;
        const seen = counts.get(base) ?? 0;
        counts.set(base, seen + 1);
        const id = seen === 0 ? base : `${base}-${seen + 1}`;
        ctx.setProperty(node, 'id', id);
        ctx.appendChild(node, makeHeadingPermalink(id));
        return;
      }

      if (node.tagName === 'p') {
        const hasImg = node.children.some(
          (child) => child.type === 'element' && child.tagName === 'img'
        );
        if (!hasImg) return;

        // Split paragraphs containing images into block-level <figure>/<a> nodes
        // alongside <p> runs for any surrounding inline content, while keeping
        // each <img> as a real HAST element so Astro optimizes it.
        const blocks: HastElement[] = [];
        let inlineBuf: HastElementContent[] = [];

        const flushInline = () => {
          const meaningful = inlineBuf.some((c) => c.type !== 'text' || c.value.trim().length > 0);
          if (meaningful) {
            blocks.push({
              type: 'element',
              tagName: 'p',
              properties: { ...(node.properties ?? {}) },
              children: inlineBuf,
            });
          }
          inlineBuf = [];
        };

        for (const child of node.children) {
          if (child.type === 'element' && child.tagName === 'img') {
            flushInline();
            blocks.push(cloneElement(child));
          } else {
            inlineBuf.push(child as HastElementContent);
          }
        }
        flushInline();

        if (blocks.length > 0) {
          ctx.replaceNode(node, blocks);
        }
        return;
      }

      if (node.tagName === 'iframe') {
        if (
          node.properties?.allowfullscreen === undefined &&
          node.properties?.allowFullScreen === undefined
        ) {
          return;
        }
        ctx.wrapNode(node, {
          type: 'element',
          tagName: 'div',
          properties: { className: ['video-player'] },
          children: [],
        });
      }
    },
  },
});

const CALLOUT_LABELS: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
};

const CALLOUT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+([^\r\n]+))?(?:\r?\n|$)/i;

/**
 * Converts GitHub-style callout blockquotes (`> [!NOTE]`, `> [!TIP]`,
 * `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`) into styled `<aside>` blocks
 * with zero runtime JavaScript.
 */
export const calloutsHastPlugin = defineHastPlugin({
  name: 'markdown-callouts',
  element: {
    filter: ['blockquote'],
    visit(node, ctx) {
      const firstIdx = node.children.findIndex((c) => c.type === 'element' && c.tagName === 'p');
      if (firstIdx < 0) return;

      const firstP = node.children[firstIdx] as HastElement;
      const firstText = firstP.children[0];
      if (!firstText || firstText.type !== 'text') return;

      const match = firstText.value.match(CALLOUT_RE);
      if (!match) return;

      const kind = match[1].toLowerCase();
      const titleText = match[2]?.trim() || CALLOUT_LABELS[kind] || 'Note';
      const strippedFirst = firstText.value.slice(match[0].length);

      const newFirstChildren: HastElementContent[] = [];
      if (strippedFirst) {
        newFirstChildren.push({ type: 'text', value: strippedFirst });
      }
      for (const rest of firstP.children.slice(1)) {
        newFirstChildren.push(rest as HastElementContent);
      }

      const bodyChildren: HastElementContent[] = [];
      if (newFirstChildren.length > 0) {
        bodyChildren.push({
          type: 'element',
          tagName: 'p',
          properties: { ...(firstP.properties ?? {}) },
          children: newFirstChildren,
        });
      }
      for (let i = firstIdx + 1; i < node.children.length; i += 1) {
        bodyChildren.push(node.children[i] as HastElementContent);
      }

      ctx.replaceNode(node, {
        type: 'element',
        tagName: 'aside',
        properties: {
          className: ['callout', `callout--${kind}`],
          role: 'note',
        },
        children: [
          {
            type: 'element',
            tagName: 'p',
            properties: { className: ['callout__title'] },
            children: [{ type: 'text', value: titleText }],
          },
          ...bodyChildren,
        ],
      });
    },
  },
});

const DIAGRAMS_CACHE_DIR = path.resolve(process.cwd(), '.cache', 'diagrams');

/**
 * Renders fenced ```mermaid blocks at build time using `beautiful-mermaid` into
 * cached static `.svg` files paired with raster `.png` fallbacks via `<picture>`,
 * matching the site's zero-JS SVG-first architecture.
 */
export const mermaidHastPlugin = defineHastPlugin({
  name: 'mermaid-diagrams',
  element: {
    filter: ['pre'],
    async visit(node, ctx) {
      const codeChild = node.children.find(
        (c): c is HastElement => c.type === 'element' && c.tagName === 'code'
      );
      if (!codeChild) return;

      const classes = codeChild.properties?.className;
      const lang =
        (codeChild.data as { lang?: string } | undefined)?.lang ??
        (Array.isArray(classes)
          ? classes.find((c) => typeof c === 'string' && c.startsWith('language-'))?.slice(9)
          : undefined);
      if (lang !== 'mermaid') return;

      const source = ctx.textContent(codeChild).trim();
      if (!source) return;

      const meta = (codeChild.data as { meta?: string } | undefined)?.meta ?? '';
      const altMatch = meta.match(/\balt=(?:"([^"]+)"|'([^']+)')/);
      const captionMatch = meta.match(/\btitle=(?:"([^"]+)"|'([^']+)')/);
      const alt =
        altMatch?.[1] ?? altMatch?.[2] ?? captionMatch?.[1] ?? captionMatch?.[2] ?? 'Diagram';
      const caption = captionMatch?.[1] ?? captionMatch?.[2] ?? null;

      const renderVariant = (theme: { bg: string; fg: string; accent: string }) =>
        renderMermaidSVG(source, {
          ...theme,
          font: 'system-ui, -apple-system, sans-serif',
        }).replace(/@import\s+url\([^)]+\);\s*/g, '');

      // Strip external font imports so cached SVG works standalone offline & under CSP.
      const lightSvg = renderVariant({ bg: '#ffffff', fg: '#1f2937', accent: '#173854' });
      const darkSvg = renderVariant({ bg: '#262b33', fg: '#f3f5f8', accent: '#8bb8df' });

      const dimMatch = lightSvg.match(/\bwidth="([\d.]+)"\s+height="([\d.]+)"/);
      const width = dimMatch ? Math.round(Number.parseFloat(dimMatch[1])) : undefined;
      const height = dimMatch ? Math.round(Number.parseFloat(dimMatch[2])) : undefined;

      const hash = crypto
        .createHash('sha1')
        .update(`${lightSvg}\0${darkSvg}`)
        .digest('hex')
        .slice(0, 16);
      fs.mkdirSync(DIAGRAMS_CACHE_DIR, { recursive: true });

      const lightSvgFile = `${hash}-light.svg`;
      const lightPngFile = `${hash}-light.png`;
      const darkSvgFile = `${hash}-dark.svg`;
      const darkPngFile = `${hash}-dark.png`;

      const writeAssetPair = async (svgContent: string, svgFile: string, pngFile: string) => {
        const svgPath = path.join(DIAGRAMS_CACHE_DIR, svgFile);
        const pngPath = path.join(DIAGRAMS_CACHE_DIR, pngFile);
        if (!fs.existsSync(svgPath)) {
          fs.writeFileSync(svgPath, svgContent, 'utf8');
        }
        if (!fs.existsSync(pngPath)) {
          await sharp(Buffer.from(svgContent), { density: 144 }).png().toFile(pngPath);
        }
      };

      await Promise.all([
        writeAssetPair(lightSvg, lightSvgFile, lightPngFile),
        writeAssetPair(darkSvg, darkSvgFile, darkPngFile),
      ]);

      const makeDiagramLink = (variant: 'light' | 'dark', svgFile: string, pngFile: string) => ({
        type: 'element' as const,
        tagName: 'a',
        properties: {
          className: ['img', `diagram__${variant}`],
          href: `/assets/images/diagrams/${pngFile}`,
          title: 'Click to view full-size',
          ...(variant === 'dark' ? { 'aria-label': alt, hidden: true } : {}),
        },
        children: [
          {
            type: 'element' as const,
            tagName: 'picture',
            properties: {},
            children: [
              {
                type: 'element' as const,
                tagName: 'source',
                properties: {
                  srcSet: `/assets/images/diagrams/${svgFile}`,
                  type: 'image/svg+xml',
                },
                children: [],
              },
              {
                type: 'element' as const,
                tagName: 'img',
                properties: {
                  className: ['diagram__img'],
                  src: `/assets/images/diagrams/${pngFile}`,
                  alt: variant === 'light' ? alt : '',
                  ...(width ? { width: String(width) } : {}),
                  ...(height ? { height: String(height) } : {}),
                  loading: 'lazy',
                  decoding: 'async',
                },
                children: [],
              },
            ],
          },
        ],
      });

      const figureChildren: HastElementContent[] = [
        makeDiagramLink('light', lightSvgFile, lightPngFile),
        makeDiagramLink('dark', darkSvgFile, darkPngFile),
      ];

      if (caption) {
        figureChildren.push({
          type: 'element',
          tagName: 'figcaption',
          properties: {},
          children: [{ type: 'text', value: caption }],
        });
      }

      ctx.replaceNode(node, {
        type: 'element',
        tagName: 'figure',
        properties: { className: ['diagram'] },
        children: figureChildren,
      });
    },
  },
});
