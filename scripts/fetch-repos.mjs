// Refreshes content/github/ from GitHub: the metadata of every public, non-fork repo, and each one's README.
// Run with `npm run repos` (needs the `gh` CLI signed in). The build reads only these files, so it never
// needs the network. Which sidebar group each repo goes in lives in content/projects.json.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';

const OWNER = 'jeffbaumes';
const OUT = new URL('../content/github/', import.meta.url);

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });

const fields = 'name,description,primaryLanguage,createdAt,pushedAt,isFork,isArchived,stargazerCount,homepageUrl,url,defaultBranchRef';
const repos = JSON.parse(gh('repo', 'list', OWNER, '--limit', '500', '--visibility', 'public', '--source', '--json', fields))
  .filter((r) => !r.isFork)
  .map((r) => ({
    name: r.name,
    description: r.description || '',
    language: r.primaryLanguage?.name || '',
    created: r.createdAt.slice(0, 10),
    pushed: r.pushedAt.slice(0, 10),
    stars: r.stargazerCount,
    archived: r.isArchived,
    homepage: r.homepageUrl || '',
    url: r.url,
    branch: r.defaultBranchRef?.name || 'main',
  }))
  .sort((a, b) => b.pushed.localeCompare(a.pushed));

rmSync(new URL('readmes/', OUT), { recursive: true, force: true });
mkdirSync(new URL('readmes/', OUT), { recursive: true });
for (const r of repos) {
  try {
    const md = gh('api', `repos/${OWNER}/${r.name}/readme`, '-H', 'Accept: application/vnd.github.raw');
    writeFileSync(new URL(`readmes/${r.name}.md`, OUT), md);
    r.readme = true;
  } catch {
    r.readme = false;
  }
  process.stdout.write(r.readme ? '.' : 'x');
}
writeFileSync(new URL('repos.json', OUT), JSON.stringify(repos, null, 2) + '\n');
console.log(`\n${repos.length} repos, ${repos.filter((r) => r.readme).length} with a README`);
