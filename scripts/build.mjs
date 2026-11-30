// Builds the whole site into dist/: one static HTML page per route (all sharing the sidebar layout), the
// browser bundle (site/app.js with its Preact islands), styles, fonts, KaTeX, RSS and a sitemap. It also writes
// src/knowledge.js, the site's text that the chat worker hands to the model. flint runs this before every
// dev build and deploy (see flint.config.ts), so dist/ and src/knowledge.js are never edited by hand.

import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import { Marked } from 'marked';
import katex from 'katex';
import * as esbuild from 'esbuild';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
// Every output goes through write(), which skips files whose content is unchanged: `flint dev` watches the
// project and rebuilds on any write, so rewriting identical files would rebuild forever. Files in dist/ that
// this build didn't produce are deleted at the end.
const written = new Set();
function write(p, data) {
  const file = join(OUT, p);
  written.add(file);
  const next = Buffer.isBuffer(data) ? data : Buffer.from(data);
  try { if (readFileSync(file).equals(next)) return; } catch { /* new file */ }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, next);
}
function copy(from, to, keep = () => true) {
  for (const e of readdirSync(join(ROOT, from), { withFileTypes: true })) {
    if (e.isDirectory()) copy(join(from, e.name), join(to, e.name), keep);
    else if (keep(e.name)) write(join(to, e.name), readFileSync(join(ROOT, from, e.name)));
  }
}

const SITE = {
  name: 'Jeff Baumes',
  url: 'https://io27.com',
  description: 'Hey all.',
  disclaimer: 'Views are my own, and do not represent the views of my employer.',
  links: [
    { label: 'GitHub', href: 'https://github.com/jeffbaumes', icon: 'code-bracket-square' },
    { label: 'LinkedIn', href: 'https://linkedin.com/in/jeffbaumes', icon: 'briefcase' },
    { label: 'Google Scholar', href: 'https://scholar.google.com/citations?user=fQh9kkoAAAAJ', icon: 'academic-cap' },
  ],
};

// ---------- helpers ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const icons = new Map();
function icon(name, size = 20, cls = '') {
  if (!icons.has(name)) {
    icons.set(name, read(`node_modules/heroicons/24/outline/${name}.svg`).replace(/\s*(aria-hidden|data-slot)="[^"]*"/g, '').replace(/\s+/g, ' ').trim());
  }
  return icons.get(name).replace('<svg ', `<svg class="icon${cls ? ' ' + cls : ''}" width="${size}" height="${size}" aria-hidden="true" focusable="false" `);
}

const todo = (what) => `<span class="todo">${icon('pencil', 14)}TODO: ${esc(what)}</span>`;

function fmtDate(iso, month = 'short') {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { year: 'numeric', month, day: 'numeric', timeZone: 'UTC' });
}
const isoDate = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d));
const time = (iso, month) => `<time datetime="${iso}">${fmtDate(iso, month)}</time>`;

// $$…$$ math (the old site used remark-math), rendered to static KaTeX HTML at build time.
const mathExtension = {
  extensions: [{
    name: 'math', level: 'inline',
    start: (src) => { const i = src.indexOf('$$'); return i < 0 ? undefined : i; },
    tokenizer(src) { const m = /^\$\$([^$]+?)\$\$/.exec(src); if (m) return { type: 'math', raw: m[0], text: m[1].trim() }; },
    renderer: (t) => katex.renderToString(t.text, { throwOnError: false }),
  }],
};
const markdown = new Marked(mathExtension);

// READMEs: relative links point into the repo on GitHub, relative images at its raw files, and the first
// heading (usually just the repo's name, already the page title) is dropped.
function renderReadme(repo, src) {
  const blob = `https://github.com/jeffbaumes/${repo.name}/blob/${repo.branch}/`;
  const raw = `https://raw.githubusercontent.com/jeffbaumes/${repo.name}/${repo.branch}/`;
  const abs = (u, base) => (!u || /^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(u) ? u : new URL(u.replace(/^\.?\//, ''), base).href);
  const m = new Marked(mathExtension, {
    walkTokens(t) {
      if (t.type === 'link') t.href = abs(t.href, blob);
      if (t.type === 'image') t.href = abs(t.href, raw);
    },
  });
  const first = m.lexer(src).find((t) => t.type !== 'space');
  if (first?.type === 'heading' && first.depth === 1) src = src.slice(src.indexOf(first.raw) + first.raw.length);
  return m.parse(src)
    .replace(/(<img\b[^>]*?\ssrc=")([^"]+)"/gi, (_, a, u) => `${a}${abs(u, raw)}"`)
    .replace(/(<a\b[^>]*?\shref=")([^"]+)"/gi, (_, a, u) => `${a}${abs(u, blob)}"`);
}

// Plain text of a markdown document, for the chat's reference material.
const plain = (md) => md
  .replace(/<div data-island="([^"]+)"[^>]*><\/div>/g, '[interactive $1 widget]')
  .replace(/<[^>]+>/g, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

// ---------- content ----------

const posts = readdirSync(join(ROOT, 'content/posts'))
  .filter((f) => f.endsWith('.md'))
  .map((f) => {
    const { data, content } = matter(read(`content/posts/${f}`));
    const slug = f.replace(/\.md$/, '');
    return {
      slug, path: `/blog/${slug}`,
      title: data.title, description: data.description || '', date: isoDate(data.date), draft: !!data.draft,
      source: content, html: markdown.parse(content),
      minutes: Math.max(1, Math.round(content.split(/\s+/).length / 230)),
    };
  })
  .filter((p) => !p.draft)
  .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));

const repos = JSON.parse(read('content/github/repos.json'));
const projCfg = JSON.parse(read('content/projects.json'));
const hidden = new Set(projCfg.hide);
const byName = new Map();
for (const r of [...repos, ...projCfg.extra.map((e) => ({ readme: false, stars: 0, language: '', url: '', ...e }))]) {
  if (hidden.has(r.name)) continue;
  const p = { ...r, ...(projCfg.overrides[r.name] || {}) };
  p.title ||= r.name;
  p.slug = r.name.toLowerCase();
  p.path = `/projects/${p.slug}`;
  p.readmeSource = r.readme ? read(`content/github/readmes/${r.name}.md`) : '';
  p.readmeHtml = p.readmeSource ? renderReadme(p, p.readmeSource) : '';
  const needle = new RegExp(`github\\.com/jeffbaumes/${r.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i');
  p.posts = posts.filter((post) => needle.test(post.source));
  byName.set(r.name, p);
}
const placed = new Set();
const groups = projCfg.groups.map((g) => ({
  ...g,
  items: g.items.filter((n) => byName.has(n)).map((n) => (placed.add(n), byName.get(n))),
}));
const others = [...byName.values()].filter((p) => !placed.has(p.name));
if (others.length) groups.push({ name: 'Other', icon: 'squares-2x2', items: others });
for (const g of groups) {
  g.slug = g.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  g.items.sort((a, b) => b.pushed.localeCompare(a.pushed));
  for (const p of g.items) p.group = g;
}
const projects = groups.flatMap((g) => g.items);
for (const g of projCfg.groups) for (const n of g.items) if (!byName.has(n) && !hidden.has(n)) console.warn(`projects.json: no public repo named "${n}"`);

const homeHtml = markdown.parse(read('content/home.md'));

// ---------- layout ----------

function sidebar() {
  const item = (href, label, ico) =>
    `<a class="sb-item" href="${href}">${ico ? icon(ico, 18) : ''}<span class="sb-label">${esc(label)}</span></a>`;
  return `
<aside class="sidebar" id="sidebar" aria-label="Site navigation">
  <nav class="sb-nav">
    <a class="sb-item" href="/chat">${icon('plus', 18)}<span class="sb-label">New chat</span></a>
    ${item('/', 'Home', 'home')}
  </nav>
  <div class="sb-scroll">
    <details class="sb-group" data-group="chats" id="sb-chats" open hidden>
      <summary>${icon('chat-bubble-left-right', 14)}<span>Chats</span>${icon('chevron-down', 12, 'chev')}</summary>
      <div id="sb-chat-list"></div>
    </details>
    <template id="sb-more-icon">${icon('ellipsis-horizontal', 16)}</template>
    <details class="sb-group" data-group="posts">
      <summary>${icon('pencil', 14)}<span>Posts</span>${icon('chevron-down', 12, 'chev')}</summary>
      ${posts.map((p) => item(p.path, p.title)).join('')}
    </details>
    ${groups.map((g) => `
    <details class="sb-group" data-group="${g.slug}">
      <summary>${icon(g.icon, 14)}<span>${esc(g.name)}</span>${icon('chevron-down', 12, 'chev')}</summary>
      ${g.items.map((p) => item(p.path, p.title)).join('')}
    </details>`).join('')}
    <details class="sb-group" data-group="elsewhere" open>
      <summary>${icon('globe-alt', 14)}<span>Elsewhere</span>${icon('chevron-down', 12, 'chev')}</summary>
      ${SITE.links.map((l) => `<a class="sb-item" href="${l.href}" target="_blank" rel="noopener"><span class="sb-label">${esc(l.label)}</span>${icon('arrow-up-right', 14, 'ext')}</a>`).join('')}
    </details>
  </div>
  <div class="sb-foot">
    <span class="avatar" aria-hidden="true">JB</span>
    <span class="sb-foot-name">${esc(SITE.name)}</span>
    <button class="icon-btn" type="button" data-theme-toggle aria-label="Change theme">
      <span data-mode-icon="system">${icon('computer-desktop', 18)}</span>
      <span data-mode-icon="light">${icon('sun', 18)}</span>
      <span data-mode-icon="dark">${icon('moon', 18)}</span>
    </button>
  </div>
</aside>`;
}
const SIDEBAR = sidebar();

const THEME_SCRIPT = `<script>try{var t=localStorage.getItem('theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;if(localStorage.getItem('sidebar')==='closed')document.documentElement.classList.add('sb-closed')}catch(e){}</script>`;
// Applied right after the sidebar is parsed, so collapsed groups never flash open.
// The Chats list lives only in this browser's localStorage ('chats', newest first, kept by site/app.js).
// It's drawn here, inline, so the sidebar doesn't shift once app.js loads; app.js calls renderChatList()
// again whenever chats change.
const GROUPS_SCRIPT = `<script>
window.renderChatList = function () {
  var list = [];
  try { list = JSON.parse(localStorage.getItem('chats') || '[]'); } catch (e) {}
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var more = document.getElementById('sb-more-icon').innerHTML;
  document.getElementById('sb-chats').hidden = !list.length;
  document.getElementById('sb-chat-list').innerHTML = list.map(function (c) {
    return '<div class="sb-chat"><a class="sb-item" href="/chat?c=' + encodeURIComponent(c.id) + '"><span class="sb-label">' + esc(c.title) + '</span></a>'
      + '<button class="sb-more" type="button" aria-label="Chat options" aria-haspopup="menu" data-chat-menu="' + esc(c.id) + '">' + more + '</button></div>';
  }).join('');
};
try { renderChatList(); } catch (e) {}
// Groups start closed (Elsewhere open); 'sbGroups' remembers each one the visitor opened or closed.
try { var g = JSON.parse(localStorage.getItem('sbGroups') || '{}'); document.querySelectorAll('.sb-group').forEach(function (d) { if (d.dataset.group in g) d.open = !!g[d.dataset.group]; }); } catch (e) {}
</script>`;

function layout({ path, title, heading = title, description = SITE.description, body, kind = 'page' }) {
  const full = path === '/' ? SITE.name : `${title} · ${SITE.name}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE.url}${path}">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1a1a1a" media="(prefers-color-scheme: dark)">
<link rel="canonical" href="${SITE.url}${path}">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="alternate" type="application/rss+xml" title="${esc(SITE.name)}" href="/rss.xml">
<link rel="preload" href="/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/styles.css?v=${BUILD}">
<link rel="stylesheet" href="/katex/katex.min.css">
${THEME_SCRIPT}
<script type="module" src="/app.js?v=${BUILD}"></script>
</head>
<body>
<div class="shell">
<header class="topbar">
  <div class="tb-side">
    <button class="icon-btn" type="button" data-sidebar-toggle aria-label="Toggle sidebar" title="Toggle sidebar">
      <span class="tb-ico tb-close">${icon('chevron-double-left', 18)}</span>
      <span class="tb-ico tb-open">${icon('chevron-double-right', 18)}</span>
      <span class="tb-ico tb-menu">${icon('bars-3', 20)}</span>
    </button>
  </div>
  <span class="topbar-title" id="topbar-title">${esc(heading)}</span>
</header>
${SIDEBAR}
${GROUPS_SCRIPT}
<div class="scrim" data-sidebar-close></div>
<div class="main">
  <main id="page" class="page page-${kind}" data-kind="${kind}" data-title="${esc(heading)}">
${body}
  </main>
  <form class="composer" id="composer" autocomplete="off">
    <div class="composer-box">
      <textarea id="composer-input" rows="1" placeholder="Ask about Jeff…" aria-label="Ask a question about Jeff" maxlength="2000"></textarea>
      <button class="send-btn" type="submit" id="composer-send" aria-label="Send" disabled>
        <span class="when-idle">${icon('arrow-up', 18)}</span>
        <span class="when-busy">${icon('stop', 18)}</span>
      </button>
    </div>
  </form>
</div>
</div>
</body>
</html>
`;
}

// ---------- pages ----------

// The browser bundle and styles are built first, so pages can link them with a content hash for cache-busting.
const bundle = await esbuild.build({
  entryPoints: [join(ROOT, 'site/app.js')],
  outfile: join(OUT, 'app.js'), write: false,
  bundle: true, format: 'esm', minify: true, target: 'es2020',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.svg': 'text' },
  logLevel: 'warning',
});
const appJs = bundle.outputFiles[0].contents;
const stylesCss = readFileSync(join(ROOT, 'site/styles.css'));
const BUILD = createHash('sha256').update(appJs).update(stylesCss).digest('hex').slice(0, 10);

const postRow = (p) => `
  <a class="row" href="${p.path}">
    <span class="row-icon">${icon('document-text', 20)}</span>
    <span class="row-main"><span class="row-title">${esc(p.title)}</span><span class="row-sub">${esc(p.description)}</span></span>
    <span class="row-meta">${time(p.date)}</span>
  </a>`;

const projectRow = (p) => `
  <a class="row" href="${p.path}">
    <span class="row-icon">${icon(p.group.icon, 20)}</span>
    <span class="row-main"><span class="row-title">${esc(p.title)}</span><span class="row-sub">${p.description ? esc(p.description) : todo('describe this project')}</span></span>
    <span class="row-meta">${p.language ? `<span class="chip">${esc(p.language)}</span>` : ''}</span>
  </a>`;

// Posts and projects are listed only in the sidebar, so the home page is just the intro.
function homePage() {
  return layout({
    path: '/', title: SITE.name, heading: 'Home',
    body: `
<article class="prose">
  <h1>${esc(SITE.name)}</h1>
  ${homeHtml}
</article>
<p class="disclaimer">${esc(SITE.disclaimer)}</p>`,
  });
}

function postPage(p) {
  const i = posts.indexOf(p);
  const newer = posts[i - 1], older = posts[i + 1];
  const related = projects.filter((proj) => proj.posts.includes(p));
  return layout({
    path: p.path, title: p.title, description: p.description, kind: 'post',
    body: `
<article class="prose">
  <h1>${esc(p.title)}</h1>
  <p class="meta">
    <span>${icon('calendar', 16)}${time(p.date, 'long')}</span>
    <span>${icon('clock', 16)}${p.minutes} min read</span>
  </p>
  ${p.html}
</article>
${related.length ? `<section class="section"><h2 class="section-title">${icon('folder', 18)}Projects in this post</h2><div class="rows">${related.map(projectRow).join('')}</div></section>` : ''}
<nav class="pager">
  ${older ? `<a class="pager-link" href="${older.path}">${icon('arrow-left', 16)}<span><small>Older</small>${esc(older.title)}</span></a>` : '<span></span>'}
  ${newer ? `<a class="pager-link next" href="${newer.path}"><span><small>Newer</small>${esc(newer.title)}</span>${icon('arrow-right', 16)}</a>` : '<span></span>'}
</nav>
<p class="disclaimer">${esc(SITE.disclaimer)}</p>`,
  });
}

function projectPage(p) {
  const facts = [
    p.language && `<span>${icon('code-bracket', 16)}${esc(p.language)}</span>`,
    p.stars && `<span>${icon('star', 16)}${p.stars} star${p.stars === 1 ? '' : 's'}</span>`,
    `<span>${icon('calendar', 16)}Started ${time(p.created)}</span>`,
    p.pushed !== p.created && `<span>${icon('arrow-path', 16)}Updated ${time(p.pushed)}</span>`,
    p.archived && `<span>${icon('archive-box', 16)}Archived</span>`,
  ].filter(Boolean).join('');
  const buttons = [
    p.url && `<a class="btn" href="${esc(p.url)}" target="_blank" rel="noopener">${icon('code-bracket-square', 18)}GitHub</a>`,
    p.homepage && `<a class="btn" href="${esc(p.homepage)}" target="_blank" rel="noopener">${icon('globe-alt', 18)}${p.url ? 'Live site' : 'Open'}</a>`,
  ].filter(Boolean).join('');
  return layout({
    path: p.path, title: p.title, description: p.description || p.title, kind: 'project',
    body: `
<article class="prose">
  <h1>${esc(p.title)}</h1>
  <p class="lede">${p.description ? esc(p.description) : todo('describe this project')}</p>
  <p class="meta">${facts}</p>
  <div class="link-buttons">${buttons}</div>
</article>
${p.posts.length ? `<section class="section"><h2 class="section-title">${icon('document-text', 18)}Writing about it</h2><div class="rows">${p.posts.map(postRow).join('')}</div></section>` : ''}
${p.readmeHtml ? `
<section class="readme">
  <h2 class="readme-title">${icon('book-open', 18)}README</h2>
  <div class="prose">${p.readmeHtml}</div>
</section>` : ''}`,
  });
}

function chatPage() {
  return layout({
    path: '/chat', title: 'New chat', kind: 'chat',
    body: `
<div class="chat-empty">
  <span class="chat-empty-icon">${icon('chat-bubble-left-right', 28)}</span>
  <p>${todo('a line inviting visitors to ask about you')}</p>
</div>
<div class="thread" id="thread" aria-live="polite"></div>`,
  });
}

function notFoundPage() {
  return layout({
    path: '/404', title: 'Not found',
    body: `
<div class="empty">
  ${icon('question-mark-circle', 32)}
  <h1>Page not found</h1>
  <p><a class="btn" href="/">${icon('home', 18)}Home</a></p>
</div>`,
  });
}

// ---------- write ----------

mkdirSync(OUT, { recursive: true });
// Only files go: removing folders under `flint dev`'s watcher crashes it.
function removeStale(dir = OUT) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) removeStale(p);
    else if (!written.has(p)) rmSync(p);
  }
}

write('index.html', homePage());
for (const p of posts) write(`blog/${p.slug}.html`, postPage(p));
// The old site had /blog and /projects index pages; the sidebar replaces them.
write('_redirects', '/blog / 301\n/projects / 301\n');
for (const p of projects) write(`projects/${p.slug}.html`, projectPage(p));
write('chat.html', chatPage());
write('404.html', notFoundPage());

const rssItem = (p) => `<item><title>${esc(p.title)}</title><link>${SITE.url}${p.path}</link><guid>${SITE.url}${p.path}</guid><description>${esc(p.description)}</description><pubDate>${new Date(p.date + 'T12:00:00Z').toUTCString()}</pubDate></item>`;
write('rss.xml', `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(SITE.name)}</title><link>${SITE.url}</link><description>${esc(SITE.description)}</description>${posts.map(rssItem).join('')}</channel></rss>\n`);
const urls = ['/', ...posts.map((p) => p.path), ...projects.map((p) => p.path)];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${SITE.url}${u}</loc></url>`).join('')}</urlset>\n`);
write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE.url}/sitemap.xml\n`);

copy('site/static', '');
write('styles.css', stylesCss);
write('app.js', Buffer.from(appJs));
copy('node_modules/@fontsource-variable/inter/files', 'fonts', (f) => /^inter-latin-wght-(normal|italic)\.woff2$/.test(f));
write('katex/katex.min.css', readFileSync(join(ROOT, 'node_modules/katex/dist/katex.min.css')));
copy('node_modules/katex/dist/fonts', 'katex/fonts', (f) => f.endsWith('.woff2'));
removeStale();

// ---------- chat reference material ----------

const README_CHARS = 1800;
const knowledge = [
  `# About Jeff Baumes (from the home page, in his words)\n\n${read('content/home.md').trim()}\n\n${SITE.disclaimer}`,
  `# Links\n\n${SITE.links.map((l) => `- ${l.label}: ${l.href}`).join('\n')}\n- This site: ${SITE.url} (home /; each post at /blog/<slug> and each project at /projects/<name>, all listed in the sidebar)`,
  `# Blog posts (written by Jeff)\n\n${posts.map((p) => `## ${p.title}\nPage: ${p.path}\nDate: ${fmtDate(p.date, 'long')}\nSummary: ${p.description}\n\n${plain(p.source)}`).join('\n\n')}`,
  `# Projects (Jeff's public GitHub repositories and other projects, grouped as on the site)\n\n${groups.map((g) => `## Group: ${g.name}\n\n${g.items.map((p) => {
    const lines = [`### ${p.title}`, `Page: ${p.path}`];
    if (p.url) lines.push(`GitHub: ${p.url}`);
    if (p.homepage) lines.push(`Live: ${p.homepage}`);
    if (p.language) lines.push(`Language: ${p.language}`);
    lines.push(`Started: ${p.created}; last updated: ${p.pushed}${p.stars ? `; ${p.stars} stars` : ''}`);
    if (p.description) lines.push(`Description: ${p.description}`);
    if (p.readmeSource) {
      const text = plain(p.readmeSource);
      lines.push(`README excerpt:\n${text.slice(0, README_CHARS)}${text.length > README_CHARS ? ' […]' : ''}`);
    }
    return lines.join('\n');
  }).join('\n\n')}`).join('\n\n')}`,
].join('\n\n---\n\n');
// Written only when it changes: flint dev watches src/ and rebuilds (restarting the worker) on every write.
const knowledgeFile = join(ROOT, 'src/knowledge.js');
const knowledgeSrc = `// Generated by scripts/build.mjs. Do not edit.\nexport const KNOWLEDGE = ${JSON.stringify(knowledge)};\n`;
let oldKnowledge = '';
try { oldKnowledge = readFileSync(knowledgeFile, 'utf8'); } catch { /* first build */ }
if (oldKnowledge !== knowledgeSrc) writeFileSync(knowledgeFile, knowledgeSrc);

console.log(`built ${posts.length} posts, ${projects.length} projects in ${groups.length} groups; chat reference ${Math.round(knowledge.length / 1000)}k chars`);
