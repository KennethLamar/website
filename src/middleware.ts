import { defineMiddleware } from 'astro:middleware';

function prioritizeFirstArticleImage(html: string): string {
  const mainStart = html.indexOf('<main');
  if (mainStart < 0) return html;
  const mainEnd = html.indexOf('</main>', mainStart);
  if (mainEnd < 0) return html;
  const articleStart = html.indexOf('<article', mainStart);
  if (articleStart < 0 || articleStart >= mainEnd) return html;
  const articleEnd = html.indexOf('</article>', articleStart);
  if (articleEnd < 0 || articleEnd >= mainEnd) return html;

  const article = html.slice(articleStart, articleEnd);
  let patchedFirst = false;
  let promotePairedDiagram = false;
  const updatedArticle = article.replace(/<img\b([^>]*)>/g, (match, attrs: string) => {
    if (patchedFirst && !promotePairedDiagram) return match;
    if (/\bclass=["'][^"']*\bfav\b[^"']*["']/.test(attrs)) return match;

    const isDiagramImg = /\bclass=["'][^"']*\bdiagram__img\b[^"']*["']/.test(attrs);
    if (!patchedFirst) {
      patchedFirst = true;
      promotePairedDiagram = isDiagramImg;
    } else if (isDiagramImg) {
      promotePairedDiagram = false;
    } else {
      promotePairedDiagram = false;
      return match;
    }

    let nextAttrs = /\bloading=["'][^"']*["']/.test(attrs)
      ? attrs.replace(/\bloading=["'][^"']*["']/, 'loading="eager"')
      : `${attrs} loading="eager"`;

    nextAttrs = /\bfetchpriority=["'][^"']*["']/.test(nextAttrs)
      ? nextAttrs.replace(/\bfetchpriority=["'][^"']*["']/, 'fetchpriority="high"')
      : `${nextAttrs} fetchpriority="high"`;

    return `<img${nextAttrs}>`;
  });

  if (!patchedFirst) return html;
  return html.slice(0, articleStart) + updatedArticle + html.slice(articleEnd);
}

export const onRequest = defineMiddleware(async (_context, next) => {
  const response = await next();
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return response;

  const html = prioritizeFirstArticleImage(await response.text());

  const headers = new Headers(response.headers);
  headers.delete('content-length');
  return new Response(html, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
