import { render } from 'astro:content';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { loadRenderers } from 'astro:container';
import { getContainerRenderer as getMdxRenderer } from '@astrojs/mdx/container-renderer';
import type { APIRoute } from 'astro';
import PostImage from '@components/PostImage.astro';
import site from '../data/site.json';
import { absoluteizeHtml, getLivePosts } from '../lib/posts';

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeCdata(html: string): string {
  return html.replaceAll(']]>', ']]]]><![CDATA[>');
}

export const GET: APIRoute = async ({ site: astroSite }) => {
  const container = await AstroContainer.create({
    renderers: await loadRenderers([getMdxRenderer()]),
  });

  const posts = await getLivePosts();
  const baseUrl = (astroSite ? astroSite.href : site.url).replace(/\/+$/, '');
  const updated = posts.length > 0 ? posts[0].data.date.toISOString() : new Date().toISOString();

  const entries = await Promise.all(
    posts.map(async (post) => {
      const { Content } = await render(post);
      const rawHtml = await container.renderToString(Content, {
        props: { components: { img: PostImage } },
      });
      const absHtml = absoluteizeHtml(rawHtml, baseUrl);
      const postUrl = `${baseUrl}/posts/${post.id}/`;

      return [
        '  <entry>',
        `    <title>${escapeXml(post.data.title)}</title>`,
        `    <link href="${escapeXml(postUrl)}"/>`,
        `    <updated>${post.data.date.toISOString()}</updated>`,
        `    <id>${escapeXml(postUrl)}</id>`,
        `    <content type="html"><![CDATA[${escapeCdata(absHtml)}]]></content>`,
        '  </entry>',
      ].join('\n');
    })
  );

  const xml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <title>${escapeXml(site.name)}</title>`,
    '  <subtitle></subtitle>',
    `  <link href="${escapeXml(baseUrl)}/feed.xml" rel="self"/>`,
    `  <link href="${escapeXml(baseUrl)}/"/>`,
    `  <updated>${updated}</updated>`,
    `  <id>${escapeXml(baseUrl)}</id>`,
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
