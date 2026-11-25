import { getCollection, type CollectionEntry } from 'astro:content';
import slugify from 'slugify';

export type PostEntry = CollectionEntry<'posts'>;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SUFFIXES = ['th', 'st', 'nd', 'rd'];

function appendOrdinalSuffix(day: number): string {
  const v = day % 100;
  return `${day}${SUFFIXES[(v - 20) % 10] || SUFFIXES[v] || SUFFIXES[0]}`;
}

export function tagSlug(tag: string): string {
  return slugify(tag, { replacement: '-', lower: true });
}

export function isLivePost(post: PostEntry, now = new Date()): boolean {
  return !post.data.draft && post.data.date <= now;
}

export async function getLivePosts(): Promise<PostEntry[]> {
  const now = new Date();
  const posts = await getCollection('posts', (post) => isLivePost(post, now));
  return posts.sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime() || b.id.localeCompare(a.id)
  );
}

export function getAllLiveTags(posts: PostEntry[]): string[] {
  const unique = new Set<string>();
  for (const post of posts) {
    for (const tag of post.data.tags) {
      if (tag && tag !== 'page' && tag !== 'post') {
        unique.add(tag);
      }
    }
  }
  return Array.from(unique).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

export function getAdjacentPosts(
  livePosts: PostEntry[],
  currentId: string
): { newer: PostEntry | null; older: PostEntry | null } {
  const index = livePosts.findIndex((p) => p.id === currentId);
  if (index < 0) return { newer: null, older: null };
  return {
    newer: index > 0 ? livePosts[index - 1] : null,
    older: index < livePosts.length - 1 ? livePosts[index + 1] : null,
  };
}

/**
 * Returns live posts belonging to the named series, ordered by seriesOrder then date ascending.
 */
export function getSeriesPosts(posts: PostEntry[], seriesName: string): PostEntry[] {
  return posts
    .filter((p) => p.data.series === seriesName)
    .sort((a, b) => {
      const orderA = a.data.seriesOrder ?? Number.MAX_SAFE_INTEGER;
      const orderB = b.data.seriesOrder ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return a.data.date.getTime() - b.data.date.getTime();
    });
}

export function formatDate(date: Date): string {
  const dayWithSuffix = appendOrdinalSuffix(date.getUTCDate());
  return `${dayWithSuffix} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function formatW3Date(date: Date): string {
  return date.toISOString();
}

export function getReadingTime(text: string): number {
  const wordsPerMinute = 200;
  const trimmed = text.trim();
  const numberOfWords = trimmed ? trimmed.split(/\s+/g).length : 0;
  return Math.max(1, Math.ceil(numberOfWords / wordsPerMinute));
}

const ROOT_RELATIVE = /(src|href)="\/(?!\/)/g;

export function absoluteizeHtml(html: string, baseUrl: string): string {
  if (!html || !baseUrl) return html;
  const base = baseUrl.replace(/\/+$/, '');
  return html.replace(ROOT_RELATIVE, (_m, attr: string) => `${attr}="${base}/`);
}

export function postHasMath(post: PostEntry): boolean {
  if (post.rendered?.html) {
    return (
      post.rendered.html.includes('class="katex"') || post.rendered.html.includes('class="katex ')
    );
  }
  const stripped = (post.body ?? '').replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]+`/g, '');
  if (/\$\$[\s\S]+?\$\$/.test(stripped)) return true;
  return /(^|[^\w$])\$(?!\s)[^$\n]+?(?<!\s)\$(?!\w)/.test(stripped);
}
