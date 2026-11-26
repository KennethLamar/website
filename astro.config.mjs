import mdx from '@astrojs/mdx';
import { satteri } from '@astrojs/markdown-satteri';
import { defineConfig } from 'astro/config';
import sitePipeline from './src/integrations/site-pipeline.ts';
import {
  calloutsHastPlugin,
  graphvizHastPlugin,
  katexHastPlugin,
  katexMdastPlugin,
  mermaidHastPlugin,
  postEnhancementsHastPlugin,
} from './src/lib/markdown-plugins.ts';
import { codeMetaTransformer } from './src/lib/shiki-transformers.ts';

export default defineConfig({
  site: 'https://kennethmlamar.com',
  output: 'static',
  build: {
    format: 'directory',
    inlineStylesheets: 'always',
  },
  image: {
    service: {
      entrypoint: './src/lib/p3-image-service.ts',
    },
    layout: 'constrained',
    responsiveStyles: false,
    breakpoints: [300, 600, 928, 1280, 1856],
  },
  integrations: [mdx(), sitePipeline()],
  markdown: {
    syntaxHighlight: {
      type: 'shiki',
      excludeLangs: ['mermaid', 'dot', 'graphviz'],
    },
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark-high-contrast',
      },
      defaultColor: false,
      wrap: false,
      transformers: [codeMetaTransformer()],
    },
    processor: satteri({
      features: {
        gfm: true,
        math: true,
        smartPunctuation: { quotes: false, dashes: false, ellipses: false },
      },
      mdastPlugins: [katexMdastPlugin],
      hastPlugins: [
        katexHastPlugin,
        mermaidHastPlugin,
        graphvizHastPlugin,
        calloutsHastPlugin,
        postEnhancementsHastPlugin,
      ],
    }),
  },
  vite:
    process.env.ASTRO_POLL === '1'
      ? {
          server: {
            watch: {
              usePolling: true,
              interval: 300,
            },
          },
        }
      : {},
});
