#!/usr/bin/env node
// Before anything from this folder is published (npm, the MCP Registry, an .mcpb, the Claude
// directory): every decision left open is closed, and every manifest names the same package,
// version and repository. npm runs it as prepublishOnly. node tools/check-release.mjs [folder]
// prints each problem and exits 1 while there is one.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MANIFESTS = [
  'package.json',
  'server.json',
  'manifest.json',
  '.claude-plugin/plugin.json',
  '.claude-plugin/marketplace.json',
  'glama.json',
  'README.md',
];

export function releaseProblems(folder) {
  const problems = [];
  const read = (name) => {
    try {
      return JSON.parse(readFileSync(path.join(folder, name), 'utf8'));
    } catch (error) {
      problems.push(`${name}: cannot be read (${error.message})`);
      return {};
    }
  };
  const pkg = read('package.json'),
    server = read('server.json'),
    mcpb = read('manifest.json'),
    plugin = read('.claude-plugin/plugin.json');

  // Decisions still open.
  if (pkg.private)
    problems.push(
      'package.json: "private": true (remove it once the license and owner are chosen)',
    );
  for (const [name, value] of [
    ['package.json', pkg.license],
    ['manifest.json', mcpb.license],
    ['.claude-plugin/plugin.json', plugin.license],
  ])
    if (!value || value === 'UNLICENSED')
      problems.push(`${name}: no license chosen ("${value ?? ''}")`);
  const license = existsSync(path.join(folder, 'LICENSE'))
    ? readFileSync(path.join(folder, 'LICENSE'), 'utf8')
    : '';
  if (!license || /^LICENSE NOT CHOSEN YET/.test(license))
    problems.push('LICENSE: no license text yet');
  for (const name of MANIFESTS) {
    const file = path.join(folder, name);
    if (existsSync(file) && /\bOWNER\b/.test(readFileSync(file, 'utf8')))
      problems.push(
        `${name}: names the placeholder OWNER (the GitHub owner of the public repository)`,
      );
  }

  // One package, one version, one name.
  const versions = {
    'package.json': pkg.version,
    'server.json': server.version,
    'server.json packages[0]': server.packages?.[0]?.version,
    'manifest.json': mcpb.version,
    '.claude-plugin/plugin.json': plugin.version,
  };
  if (new Set(Object.values(versions)).size !== 1)
    problems.push(
      `versions differ: ${Object.entries(versions)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ')}`,
    );
  if (server.name !== pkg.mcpName)
    problems.push(`server.json name ${server.name} is not package.json mcpName ${pkg.mcpName}`);
  if (server.packages?.[0]?.identifier !== pkg.name)
    problems.push(
      `server.json packages[0].identifier ${server.packages?.[0]?.identifier} is not ${pkg.name}`,
    );
  if (!server.description || server.description.length > 100)
    problems.push(
      `server.json description is ${server.description?.length ?? 0} characters (1 to 100)`,
    );
  if (server.title && server.title.length > 100)
    problems.push('server.json title is over 100 characters');

  // One license, one repository, one author, one homepage, as every store shows them.
  const market = read('.claude-plugin/marketplace.json'),
    glama = read('glama.json');
  const differ = (what, values) => {
    if (new Set(Object.values(values)).size !== 1)
      problems.push(
        `${what} differ: ${Object.entries(values)
          .map(([k, v]) => `${k} ${v}`)
          .join(', ')}`,
      );
  };
  const licenses = {
    'package.json': pkg.license,
    'manifest.json': mcpb.license,
    '.claude-plugin/plugin.json': plugin.license,
  };
  if (Object.values(licenses).every((v) => v && v !== 'UNLICENSED')) {
    differ('licenses', licenses);
    if (pkg.license === 'MIT' && license) {
      if (!/^MIT License\s/.test(license) || !license.includes('THE SOFTWARE IS PROVIDED "AS IS"'))
        problems.push('LICENSE does not hold the MIT License text that package.json names');
      else {
        const holder = /^Copyright \(c\) \d{4}(?:-\d{4})? (.+)$/m.exec(license)?.[1]?.trim();
        if (holder !== pkg.author)
          problems.push(
            `LICENSE copyright line does not name ${pkg.author} (package.json author): "${holder ?? ''}"`,
          );
      }
    }
  }
  const bare = (url) =>
    String(url ?? '')
      .replace(/^git\+/, '')
      .replace(/\.git$/, '')
      .replace(/(#readme|\/issues)$/, '');
  const repo = bare(pkg.repository?.url ?? pkg.repository);
  differ('repositories', {
    'package.json repository': repo,
    'package.json bugs': bare(pkg.bugs?.url ?? pkg.bugs),
    'server.json repository': bare(server.repository?.url),
    'manifest.json repository': bare(mcpb.repository?.url),
    'manifest.json support': bare(mcpb.support),
    '.claude-plugin/plugin.json repository': bare(plugin.repository),
    '.claude-plugin/plugin.json documentationUrl': bare(plugin.documentationUrl),
    '.claude-plugin/plugin.json supportUrl': bare(plugin.supportUrl),
  });
  differ('authors', {
    'package.json': typeof pkg.author === 'object' ? pkg.author?.name : pkg.author,
    'manifest.json': mcpb.author?.name,
    '.claude-plugin/plugin.json': plugin.author?.name,
    '.claude-plugin/marketplace.json owner': market.owner?.name,
  });
  differ('homepages', {
    'package.json': pkg.homepage,
    'server.json websiteUrl': server.websiteUrl,
    'manifest.json': mcpb.homepage,
    '.claude-plugin/plugin.json': plugin.homepage,
  });
  if (!Array.isArray(glama.maintainers) || glama.maintainers.length === 0)
    problems.push('glama.json: no maintainers (GitHub usernames that may claim the listing)');
  const readme = existsSync(path.join(folder, 'README.md'))
    ? readFileSync(path.join(folder, 'README.md'), 'utf8')
    : '';
  const ownRepo = repo.replace(/^https:\/\/github\.com\//, '');
  for (const [, link] of readme.matchAll(/github\.com\/([\w.-]+\/[\w.-]+)/g))
    if (link !== ownRepo && !/\bOWNER\b/.test(link))
      problems.push(`README.md links github.com/${link}, not the repository ${ownRepo}`);
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = path.resolve(
    process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  );
  const problems = releaseProblems(folder);
  if (problems.length) {
    process.stderr.write(
      `Not ready to publish (${problems.length}):\n${problems.map((p) => `  - ${p}`).join('\n')}\n`,
    );
    process.exit(1);
  }
  process.stdout.write('Ready to publish: every decision is made and every manifest agrees.\n');
}
