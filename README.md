# io27.com

Jeff Baumes's personal site: a static site with a sidebar, plus a chat for asking about Jeff. Hosted on flint as the worker `io27`, at https://io27.com (and https://io27.flintapp.anb.codes).
as the worker `io27`. Testing at https://io27.flintapp.anb.codes. The old Astro site (`~/code/io27`) still serves io27.com from Cloudflare Pages.

## Layout

- `content/home.md`: the home page text
- `content/posts/*.md`: blog posts (front matter: `title`, `description`, `date`, optional `draft: true`). `$$…$$` is math. An interactive widget is `<div data-island="water-sim" data-props='{…}'></div>`
- `content/projects.json`: which sidebar group each GitHub repo goes in, repos to hide, description overrides, and non-GitHub projects. A new public repo that isn't listed shows up under "Other"
- `content/github/`: repo metadata and READMEs. Refresh with `npm run repos` (uses the `gh` CLI), then commit
- `scripts/build.mjs`: renders every page into `dist/`, bundles `site/app.js`, and writes `src/knowledge.js` (the chat's reference text). flint runs it before every dev build and deploy
- `site/`: `styles.css` (grays only, light and dark), `app.js` (theme, sidebar, in-page navigation, chat), `islands/` (Preact widgets used in posts), `static/` (favicons)
- `src/worker.js`: `POST /api/chat`. Streams `gpt-6-luna` answers grounded in `src/knowledge.js`. Answers only questions about Jeff, his projects and posts (anything else gets a fixed refusal). Answers are kept short: the prompt asks for 80 words, and the worker ends the stream at the first sentence end after 90 words (hard stop at 130). Limits: 150 questions per visitor and 1,500 for the whole site per day (D1 table `chat_usage`)

Icons are Heroicons (outline), inlined at build time. The font is Inter, self-hosted.

## Develop and deploy

```sh
npm install
npm run dev        # http://localhost:8827 (reads OPENAI_API_KEY from .dev.vars)
npm run deploy     # flint deploy
```

The OpenAI key is the same one notesy uses. To change it: `flint workers secrets update OPENAI_API_KEY --worker io27`.

## Moving over from the Astro site

Done:

- The home page intro, the 4 published posts, and the old projects list (its descriptions override GitHub's in `projects.json`). The Covid-19 Observable notebook is an "extra" project
- `WaterSimulation.vue` and `InteractiveFunction.vue` are now Preact islands (`site/islands/`). The simulation code is unchanged. Drawing now uses pointer events, so it works with touch, and it scales correctly when the canvas is shown smaller than full size
- Math in "Ode to 27" is rendered with KaTeX at build time
- URLs are unchanged: `/`, `/blog/<slug>`, `/rss.xml`. `/blog` and `/projects` redirect home (posts and projects are listed in the sidebar only)

Left out on purpose: the Blogster sample drafts (style guides, syntax highlighting, external link example), Font Awesome, Tailwind, Vue, and the blue color theme. The favicons were recolored to near-black.

io27.com moved to flint on 2026-11-29: the domain was removed from the Cloudflare Pages project `io27` and its
`CNAME io27.com → io27.pages.dev` record deleted; `domains: ["io27.com"]` in `flint.config.ts` makes flint
create and manage the root A record (unproxied, flint's own Let's Encrypt certificate).

Still to do, if wanted:

- The old Pages project `io27` still exists and serves the Astro site at https://io27.pages.dev. Delete it (and archive `~/code/io27`) once you're happy
- `www.io27.com` has no DNS record. Adding it means a `www` route plus a redirect to `io27.com`
