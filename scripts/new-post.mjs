/*
 * Scaffolds a new Markdown or MDX blog post under src/content/posts/.
 *
 * Usage:
 *   npm run new-post -- --title "My Post Title" [--mdx] [--folder]
 *                     [--tags "tag1,tag2"] [--series "Name"] [--series-order N] [--draft]
 */
import fs from 'node:fs';
import path from 'node:path';
import slugify from 'slugify';

const root = path.resolve(import.meta.dirname, '..');
const postsDir = path.join(root, 'src', 'content', 'posts');

function printHelp() {
  console.log(`Usage:
  npm run new-post -- --title "My Post Title" [options]

Options:
  --title <text>         Post title (also accepted as first positional argument)
  --slug <slug>          Custom URL slug (defaults to slugified title)
  --mdx                  Create .mdx file instead of .md
  --folder               Create <slug>/index.md[x] folder for co-located images
  --tags <csv>           Comma-separated tags (e.g. "personal, hardware")
  --series <name>        Optional series name
  --series-order <n>     Optional 1-based position within the series
  --draft                Set draft: true in frontmatter
  -h, --help             Show this help message`);
}

function parseArgs(argv) {
  const opts = {
    title: '',
    slug: '',
    mdx: false,
    folder: false,
    tags: [],
    series: '',
    seriesOrder: undefined,
    draft: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--mdx') {
      opts.mdx = true;
    } else if (arg === '--folder') {
      opts.folder = true;
    } else if (arg === '--draft') {
      opts.draft = true;
    } else if (arg === '--title' && argv[i + 1]) {
      opts.title = argv[i + 1];
      i += 1;
    } else if (arg === '--slug' && argv[i + 1]) {
      opts.slug = argv[i + 1];
      i += 1;
    } else if (arg === '--tags' && argv[i + 1]) {
      opts.tags = argv[i + 1]
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      i += 1;
    } else if (arg === '--series' && argv[i + 1]) {
      opts.series = argv[i + 1].trim();
      i += 1;
    } else if (arg === '--series-order' && argv[i + 1]) {
      const n = Number(argv[i + 1]);
      if (!Number.isInteger(n) || n <= 0) {
        throw new Error(`Invalid --series-order "${argv[i + 1]}": must be a positive integer.`);
      }
      opts.seriesOrder = n;
      i += 1;
    } else if (!arg.startsWith('-') && !opts.title) {
      opts.title = arg;
    } else {
      throw new Error(`Unknown or incomplete option: ${arg}`);
    }
  }

  return opts;
}

function escapeYamlString(value) {
  return `"${String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  if (!opts.title.trim()) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  const slug =
    opts.slug.trim() ||
    slugify(opts.title, { replacement: '-', lower: true, strict: true }) ||
    'new-post';
  const ext = opts.mdx ? 'mdx' : 'md';
  const targetPath = opts.folder
    ? path.join(postsDir, slug, `index.${ext}`)
    : path.join(postsDir, `${slug}.${ext}`);

  const siblingCandidates = [
    path.join(postsDir, `${slug}.md`),
    path.join(postsDir, `${slug}.mdx`),
    path.join(postsDir, slug, 'index.md'),
    path.join(postsDir, slug, 'index.mdx'),
  ];
  const collision = siblingCandidates.find((p) => fs.existsSync(p));
  if (collision) {
    throw new Error(`Refusing to overwrite existing post at ${path.relative(root, collision)}`);
  }

  const date = new Date().toISOString().slice(0, 10);
  const lines = [
    '---',
    `title: ${escapeYamlString(opts.title.trim())}`,
    `date: ${escapeYamlString(date)}`,
    'metaDesc: ""',
  ];

  if (opts.series) {
    lines.push(`series: ${escapeYamlString(opts.series)}`);
  }
  if (opts.seriesOrder !== undefined) {
    lines.push(`seriesOrder: ${opts.seriesOrder}`);
  }
  if (opts.draft) {
    lines.push('draft: true');
  }

  lines.push('tags:');
  if (opts.tags.length > 0) {
    for (const tag of opts.tags) {
      lines.push(`  - ${tag}`);
    }
  } else {
    lines.push('  - personal');
  }

  lines.push('---', '');

  if (opts.mdx) {
    lines.push("import LinkPreview from '@components/LinkPreview.astro';", '');
  }

  lines.push('Write your post here.', '');

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, lines.join('\n'));
  console.log(`[new-post] Created ${path.relative(root, targetPath)}`);
}

try {
  main();
} catch (err) {
  console.error(`[new-post] ${err.message}`);
  process.exit(1);
}
