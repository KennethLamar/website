import type { AstroUserConfig } from 'astro';

type Transformers = NonNullable<
  NonNullable<NonNullable<AstroUserConfig['markdown']>['shikiConfig']>['transformers']
>;
type ShikiTransformer = Transformers[number];

function parseHighlightRanges(rawMeta: string): Set<number> {
  const lines = new Set<number>();
  const match = rawMeta.match(/\{([\d,\s-]+)\}/);
  if (!match) return lines;
  for (const part of match[1].split(',')) {
    const trimmed = part.trim();
    const range = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const start = Number.parseInt(range[1], 10);
      const end = Number.parseInt(range[2], 10);
      for (let n = start; n <= end && n <= start + 500; n += 1) {
        lines.add(n);
      }
    } else if (/^\d+$/.test(trimmed)) {
      lines.add(Number.parseInt(trimmed, 10));
    }
  }
  return lines;
}

function parseTitle(rawMeta: string): string | null {
  const m = rawMeta.match(/\btitle=(?:"([^"]+)"|'([^']+)'|(\S+))/);
  return m?.[1] ?? m?.[2] ?? m?.[3] ?? null;
}

const NOTATION_RE =
  /\s*(?:\/\/|#|\/\*|<!--)\s*\[!code\s+(\+\+|--|highlight)\](?:\s*\*\/|\s*-->)?\s*$/;

/**
 * Adds build-time support for:
 * - `{2,4-6}` line highlighting via fence metadata
 * - `title="filename"` header badges on `<pre data-title="...">`
 * - Inline notation markers `[!code ++]`, `[!code --]`, and `[!code highlight]`
 */
export function codeMetaTransformer(): ShikiTransformer {
  return {
    name: 'site-code-meta',
    preprocess(code, options) {
      const lines = code.split('\n');
      const markers = new Map<number, string>();
      const cleaned = lines.map((line, i) => {
        const m = line.match(NOTATION_RE);
        if (m) {
          markers.set(i + 1, m[1]);
          return line.slice(0, m.index).replace(/\s+$/, '');
        }
        return line;
      });
      const rawMeta = options.meta?.__raw ?? '';
      if (!this.meta) {
        this.meta = {};
      }
      const metaObj = this.meta as Record<string, unknown>;
      metaObj.__highlighted = parseHighlightRanges(rawMeta);
      metaObj.__title = parseTitle(rawMeta);
      metaObj.__markers = markers;
      return cleaned.join('\n');
    },
    pre(node) {
      const title = (this.meta as Record<string, unknown>)?.__title;
      if (typeof title === 'string' && title) {
        node.properties['data-title'] = title;
      }
    },
    line(node, lineNumber) {
      const meta = (this.meta ?? {}) as Record<string, unknown>;
      const highlighted = meta.__highlighted as Set<number> | undefined;
      const markers = meta.__markers as Map<number, string> | undefined;

      if (highlighted?.has(lineNumber)) {
        this.addClassToHast(node, 'highlighted');
      }
      const marker = markers?.get(lineNumber);
      if (marker === '++') {
        this.addClassToHast(node, 'diff');
        this.addClassToHast(node, 'add');
      } else if (marker === '--') {
        this.addClassToHast(node, 'diff');
        this.addClassToHast(node, 'remove');
      } else if (marker === 'highlight') {
        this.addClassToHast(node, 'highlighted');
      }
    },
  };
}
