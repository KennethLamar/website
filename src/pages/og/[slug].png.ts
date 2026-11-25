import { getCollection } from 'astro:content';
import type { APIRoute, GetStaticPaths } from 'astro';
import site from '../../data/site.json';
import { renderOgCardPng } from '../../lib/og-image';
import { formatDate } from '../../lib/posts';

interface OgRouteProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
}

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await getCollection('posts');

  return [
    {
      params: { slug: 'default' },
      props: {
        title: site.name,
        subtitle: site.shortDesc,
        eyebrow: 'kennethmlamar.com',
      } satisfies OgRouteProps,
    },
    ...posts
      .filter((post) => !post.data.socialImage)
      .map((post) => ({
        params: { slug: post.id },
        props: {
          title: post.data.title,
          subtitle: post.data.metaDesc,
          eyebrow: formatDate(post.data.date),
        } satisfies OgRouteProps,
      })),
  ];
};

export const GET: APIRoute = async ({ props }) => {
  const png = await renderOgCardPng(props as OgRouteProps);
  return new Response(png, {
    headers: {
      'Content-Type': 'image/png',
    },
  });
};
