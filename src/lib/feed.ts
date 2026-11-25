import { render } from 'astro:content';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { loadRenderers } from 'astro:container';
import { getContainerRenderer as getMdxRenderer } from '@astrojs/mdx/container-renderer';
import PostImage from '@components/PostImage.astro';
import { absoluteizeHtml, getLivePosts, type PostEntry } from './posts';

export interface RenderedFeedPost {
  post: PostEntry;
  url: string;
  html: string;
}

export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function escapeCdata(html: string): string {
  return html.replaceAll(']]>', ']]]]><![CDATA[>');
}

/**
 * Renders every live post body once with absolute URLs for Atom and JSON feeds.
 */
export async function getRenderedFeedPosts(baseUrl: string): Promise<RenderedFeedPost[]> {
  const container = await AstroContainer.create({
    renderers: await loadRenderers([getMdxRenderer()]),
  });
  const posts = await getLivePosts();

  return Promise.all(
    posts.map(async (post) => {
      const { Content } = await render(post);
      const rawHtml = await container.renderToString(Content, {
        props: { components: { img: PostImage } },
      });
      const feedSafeHtml = rawHtml.replace(
        /<a\b[^>]*class="[^"]*\bdiagram__dark\b[^"]*"[^>]*>[\s\S]*?<\/a>/gi,
        ''
      );
      return {
        post,
        url: `${baseUrl}/posts/${post.id}/`,
        html: absoluteizeHtml(feedSafeHtml, baseUrl),
      };
    })
  );
}
