import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseProblems } from '../tools/check-release.mjs';

const folder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (dir, name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
const text = (dir, name) => readFileSync(path.join(dir, name), 'utf8');
const REPO = 'https://github.com/missiver/relay-cut-mcp';
const COPIED = [
  'package.json',
  'server.json',
  'manifest.json',
  'glama.json',
  'LICENSE',
  'README.md',
  '.claude-plugin',
];
let root;
before(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'relay-cut-mcp-release-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

let copies = 0;
function copy() {
  const dir = path.join(root, String(++copies));
  for (const name of COPIED)
    cpSync(path.join(folder, name), path.join(dir, name), { recursive: true });
  return dir;
}
function edit(dir, name, change) {
  const value = json(dir, name);
  change(value);
  writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2));
}

test('as committed, release 0.1.0 is decided and ready: MIT, Missiver, missiver/relay-cut-mcp', () => {
  assert.deepEqual(releaseProblems(folder), []);
  const pkg = json(folder, 'package.json'),
    server = json(folder, 'server.json'),
    mcpb = json(folder, 'manifest.json'),
    plugin = json(folder, '.claude-plugin/plugin.json'),
    market = json(folder, '.claude-plugin/marketplace.json');
  assert.equal('private' in pkg, false);
  assert.equal(pkg.name, 'relay-cut-mcp');
  assert.equal(pkg.version, '0.1.0');
  assert.equal(pkg.mcpName, 'ai.relaycut/relay-cut');
  assert.equal(pkg.homepage, 'https://relaycut.ai');
  assert.equal(pkg.author, 'Missiver');
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.repository.url, `git+${REPO}.git`);
  assert.equal(pkg.bugs.url, `${REPO}/issues`);
  assert.equal(server.name, 'ai.relaycut/relay-cut');
  assert.equal(server.repository.url, REPO);
  assert.equal(mcpb.license, 'MIT');
  assert.equal(mcpb.author.name, 'Missiver');
  assert.equal(plugin.license, 'MIT');
  assert.equal(plugin.author.name, 'Missiver');
  assert.equal(market.owner.name, 'Missiver');
  assert.deepEqual(json(folder, 'glama.json').maintainers, ['missiver']);
  const license = text(folder, 'LICENSE');
  assert.match(license, /^MIT License\n\nCopyright \(c\) 2026 Missiver\n/);
  assert.match(license, /THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND/);
  const readme = text(folder, 'README.md');
  assert.ok(readme.includes(`${REPO}/issues`), 'the README links the issues page');
  assert.match(readme, /--marketplace missiver\/relay-cut-mcp/);
  // npm publishes only the launcher: no tests, tools, manifests for other stores or notes.
  assert.deepEqual(pkg.files, ['bin/', 'src/', 'README.md', 'LICENSE']);
});

test('an open decision put back is caught: private, UNLICENSED, the OWNER placeholder', () => {
  const dir = copy();
  edit(dir, 'package.json', (p) => {
    p.private = true;
    p.license = 'UNLICENSED';
  });
  writeFileSync(path.join(dir, 'LICENSE'), 'LICENSE NOT CHOSEN YET\n');
  writeFileSync(
    path.join(dir, 'README.md'),
    text(dir, 'README.md').replace('missiver/relay-cut-mcp', 'OWNER/relay-cut-mcp'),
  );
  const problems = releaseProblems(dir).join('\n');
  assert.match(problems, /"private": true/);
  assert.match(problems, /package.json: no license chosen/);
  assert.match(problems, /LICENSE: no license text yet/);
  assert.match(problems, /README.md: names the placeholder OWNER/);
});

test('a version, name or description that drifts is caught', () => {
  const dir = copy();
  edit(dir, 'manifest.json', (m) => (m.version = '0.1.1'));
  edit(dir, 'server.json', (s) => {
    s.name = 'ai.relaycut/other';
    s.description = 'x'.repeat(101);
  });
  const problems = releaseProblems(dir).join('\n');
  assert.match(problems, /versions differ/);
  assert.match(problems, /is not package.json mcpName/);
  assert.match(problems, /101 characters/);
});

test('the manifests must agree on license, repository, author and homepage', () => {
  const each = (change, pattern) => {
    const dir = copy();
    change(dir);
    const problems = releaseProblems(dir);
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0], pattern);
  };
  each(
    (d) => edit(d, '.claude-plugin/plugin.json', (m) => (m.license = 'Apache-2.0')),
    /licenses differ/,
  );
  each(
    (d) => writeFileSync(path.join(d, 'LICENSE'), 'Apache License\nVersion 2.0, January 2004\n'),
    /LICENSE does not hold the MIT License/,
  );
  each(
    (d) =>
      writeFileSync(
        path.join(d, 'LICENSE'),
        text(d, 'LICENSE').replace('Copyright (c) 2026 Missiver', 'Copyright (c) 2026 Someone'),
      ),
    /LICENSE copyright line does not name Missiver/,
  );
  each(
    (d) =>
      edit(
        d,
        'manifest.json',
        (m) => (m.repository.url = 'https://github.com/other/relay-cut-mcp'),
      ),
    /repositories differ/,
  );
  each(
    (d) => edit(d, 'package.json', (p) => (p.bugs.url = 'https://example.com/issues')),
    /repositories differ/,
  );
  each(
    (d) => edit(d, '.claude-plugin/marketplace.json', (m) => (m.owner.name = 'Someone')),
    /authors differ/,
  );
  each(
    (d) => edit(d, 'server.json', (s) => (s.websiteUrl = 'https://example.com')),
    /homepages differ/,
  );
  each((d) => edit(d, 'glama.json', (g) => (g.maintainers = [])), /glama.json: no maintainers/);
  each(
    (d) =>
      writeFileSync(
        path.join(d, 'README.md'),
        `${text(d, 'README.md')}\nSee https://github.com/someone/fork too.\n`,
      ),
    /README.md links github.com\/someone\/fork, not the repository/,
  );
});

test('the manifests describe this package: names, entry points, the stdio command', () => {
  const pkg = json(folder, 'package.json'),
    server = json(folder, 'server.json'),
    mcpb = json(folder, 'manifest.json'),
    mcp = json(folder, '.mcp.json');
  assert.equal(pkg.bin['relay-cut-mcp'], 'bin/relay-cut-mcp.mjs');
  assert.deepEqual(pkg.dependencies ?? {}, {}, 'no dependencies');
  assert.equal(server.packages[0].transport.type, 'stdio');
  assert.equal(
    server.$schema,
    'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
  );
  assert.equal(mcpb.manifest_version, '0.3');
  assert.equal(mcpb.server.entry_point, pkg.bin['relay-cut-mcp']);
  assert.deepEqual(mcpb.server.mcp_config.args, ['${__dirname}/bin/relay-cut-mcp.mjs']);
  assert.deepEqual(mcp.mcpServers['relay-cut'], {
    command: 'node',
    args: ['${CLAUDE_PLUGIN_ROOT}/bin/relay-cut-mcp.mjs'],
  });
  // No lockfile: the Claude directory holds a plugin whose root installs packages.
  for (const lock of ['package-lock.json', 'npm-shrinkwrap.json'])
    assert.throws(() => readFileSync(path.join(folder, lock)), /ENOENT/);
  const readme = text(folder, 'README.md').replace(/```[\s\S]*?```/g, '');
  assert.ok(
    readme.split(/\s+/).filter(Boolean).length >= 40,
    'the directory needs 40 words outside code blocks',
  );
});
