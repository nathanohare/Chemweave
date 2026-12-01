// Packages the command line and MCP server (dist-cli, from `npm run build:cli`) two ways:
//   - an npm package, "chemweave" (`npm install -g chemweave`, or `npx chemweave`), whose
//     dependencies (RDKit and jsdom) npm installs;
//   - a Claude Desktop extension (.mcpb: a zip of the server, its node_modules and a manifest,
//     as the MCP Bundle specification describes, github.com/anthropics/mcpb, MANIFEST.md),
//     which Claude Desktop installs with a double click and runs with the Node it comes with.
//
//   node scripts/package-cli.mjs <version> <out folder>
//     writes <out>/chemweave-<version>.tgz (for npm publish) and <out>/chemweave-<version>.mcpb
//
// Both carry an npm-shrinkwrap.json cut from package-lock.json, so they get exactly the versions
// of RDKit, jsdom and jsdom's own dependencies that the app is tested with, never newer ones.
//
// The release workflow (desktop.yml) runs it for each release of main: both go on the release
// beside the installers, and the .tgz is published to npm once that is set up (NPM_PUBLISH).

import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, mkdtempSync, readdirSync, statSync, rmSync, realpathSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const REPO = 'https://github.com/nathanohare/Chemweave';

/** The packages the built command line loads from node_modules (vite.cli.config.ts, external), at the versions the app is tested with. */
export const RUNTIME_PACKAGES = ['@rdkit/rdkit', 'jsdom'];

/** The exact version of each runtime package, from package-lock.json. */
export function runtimeVersions(lock) {
  return Object.fromEntries(RUNTIME_PACKAGES.map((p) => {
    const v = lock.packages?.[`node_modules/${p}`]?.version;
    if (!v) throw new Error(`${p} is not in package-lock.json`);
    return [p, v];
  }));
}

/** The Node versions the command line runs on: jsdom's own (the bundle itself is built for Node 20). */
export const NODE_VERSION = '^20.19.0 || ^22.12.0 || >=24.0.0';

/**
 * An npm-shrinkwrap.json for a package that depends on `deps`: the entries of package-lock.json
 * for those packages and everything they need (found as Node finds them: in a package's own
 * node_modules, then each folder up), so installing it gets exactly the tested versions.
 */
export function shrinkwrap(lock, name, version, deps) {
  const all = lock.packages ?? {};
  const packages = { '': { name, version, dependencies: deps } };
  const visit = (from, dep) => {
    for (let at = from; ;) {
      const path = at ? `${at}/node_modules/${dep}` : `node_modules/${dep}`;
      if (all[path]) {
        if (!packages[path]) {
          const { dev, devOptional, peer, ...entry } = all[path];
          packages[path] = entry;
          for (const d of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })) visit(path, d);
        }
        return;
      }
      if (!at) throw new Error(`${dep} (needed by ${from || name}) is not in package-lock.json`);
      // one folder up: node_modules/a/node_modules/b → node_modules/a → the top
      const i = at.lastIndexOf('node_modules/');
      at = i <= 0 ? '' : at.slice(0, i - 1);
    }
  };
  for (const d of Object.keys(deps)) visit('', d);
  return { name, version, lockfileVersion: 3, requires: true, packages };
}

/** Run a command (npm), trying again after a pause when it fails: the registry refuses a request now and then. */
function run(cmd, args, cwd, tries = 3) {
  for (let i = 1; ; i++) {
    const r = spawnSync(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
    if (r.status === 0) return;
    if (i >= tries) throw new Error(`${cmd} ${args.join(' ')} failed${r.error ? `: ${r.error.message}` : ` (exit ${r.status})`}`);
    console.error(`${cmd} ${args[0]} failed; trying again in ${15 * i} s`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15000 * i);
  }
}

/** package.json of the npm package. */
export function npmPackage(version, deps) {
  return {
    name: 'chemweave',
    version,
    description: 'Chemweave from the command line, and an MCP server for AI assistants: convert, draw and describe chemistry files (ChemDraw CDXML/CDX, molfiles, SD, SMILES, RXN, Marvin, CML, Ketcher), and save pictures (SVG, PNG, EMF, PDF) and PowerPoint and Word files; make figure objects and compare a drawing with a copy another program saved.',
    keywords: ['chemistry', 'cdxml', 'chemdraw', 'smiles', 'molfile', 'mcp', 'cheminformatics'],
    homepage: `${REPO}/wiki/Command-Line`,
    bugs: `${REPO}/issues`,
    repository: { type: 'git', url: `git+${REPO}.git` },
    license: 'GPL-3.0-or-later',
    type: 'module',
    bin: { chemweave: 'chemweave.mjs' },
    files: ['chemweave.mjs', 'model3d-worker.mjs', 'opsin', 'ocl-resources.json', 'resvg', 'fonts', 'README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md', 'npm-shrinkwrap.json'],
    engines: { node: NODE_VERSION },
    dependencies: deps,
  };
}

/** The Claude Desktop extension's manifest.json (MCP Bundle manifest version 0.3). */
export function mcpbManifest(version, tools) {
  return {
    manifest_version: '0.3',
    name: 'chemweave',
    display_name: 'Chemweave',
    version,
    description: 'Read, convert and draw chemistry files, and look at pictures of them.',
    long_description: 'Chemweave\'s own readers and writers, for Claude: open ChemDraw (CDXML, CDX), molfiles, SD, SMILES, RXN, Marvin, CML and Ketcher files; convert between them; draw structures from SMILES or names; describe them (formula, molecular weight, exact mass, InChI and InChIKey); save SVG, PNG, EMF and PDF pictures and PowerPoint and Word files; make figure objects (TLC plates, gels, MO, energy and torsion diagrams, Newman projections, crystal structures, equations, charts) and compare a drawing with a copy another program saved; and show Claude a picture so it can check what it drew. Files on this computer are only replaced when Claude is told it may, and a file being read is never replaced.',
    author: { name: 'Chemweave contributors', url: REPO },
    repository: { type: 'git', url: `${REPO}.git` },
    homepage: REPO,
    documentation: `${REPO}/wiki/Command-Line`,
    support: `${REPO}/issues`,
    icon: 'icon.png',
    server: {
      type: 'node',
      entry_point: 'server/chemweave.mjs',
      mcp_config: { command: 'node', args: ['${__dirname}/server/chemweave.mjs', 'mcp'] },
    },
    tools: tools.map((t) => ({ name: t.name, description: t.description })),
    keywords: ['chemistry', 'chemdraw', 'cdxml', 'smiles', 'molfile'],
    license: 'GPL-3.0-or-later',
    compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: NODE_VERSION } },
  };
}

/** The tools the built server offers, asked of it over MCP (so the manifest can't fall out of step with it). */
export function serverTools(entry) {
  const input = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'package-cli', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  ].map((m) => JSON.stringify(m)).join('\n') + '\n';
  const r = spawnSync(process.execPath, [entry, 'mcp'], { input, encoding: 'utf8', timeout: 60000 });
  if (r.error || typeof r.stdout !== 'string') throw new Error(`The server didn't start: ${r.error?.message ?? `exit ${r.status}`}`);
  const list = r.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 2);
  if (!list?.result?.tools?.length) throw new Error(`The server didn't list its tools: ${r.stderr || r.stdout}`);
  const said = r.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 1)?.result?.serverInfo?.version;
  return { tools: list.result.tools, version: said };
}

const README = (version) => `# Chemweave command line and MCP server

Version ${version}. Chemweave's own readers and writers, without the window: convert, draw and
describe chemistry files, and save pictures, from scripts or from AI assistants such as Claude.

\`\`\`
npm install -g chemweave
chemweave convert scheme.cdx --to cdxml
chemweave draw "CC(=O)Oc1ccccc1C(=O)O" -o aspirin.png --background white
chemweave info aspirin.cdxml
chemweave mcp            # the MCP server, for Claude and other AI assistants
\`\`\`

The full guide: ${REPO}/wiki/Command-Line

Chemweave is free software under the GNU General Public License version 3 or later (LICENSE).
The libraries and fonts it uses, and their licenses, are listed in THIRD-PARTY-NOTICES.md.
`;

/** Every file under a folder, as zip entries (paths with forward slashes, under `prefix`). */
function addFolder(entries, folder, prefix) {
  for (const name of readdirSync(folder)) {
    // (npm's own records and command links, which point at files already there)
    if (name === '.bin' || name === '.package-lock.json') continue;
    const path = join(folder, name);
    const at = `${prefix}${name}`;
    if (statSync(path).isDirectory()) addFolder(entries, path, `${at}/`);
    else entries[at] = [new Uint8Array(readFileSync(path)), { level: 9 }];
  }
}

function main(version, outDir) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('Usage: node scripts/package-cli.mjs <version, such as 0.1.300> <out folder>');
  const dist = join(ROOT, 'dist-cli');
  if (!existsSync(join(dist, 'chemweave.mjs'))) throw new Error('Build the command line first: npm run build:cli');
  const out = resolve(outDir);
  mkdirSync(out, { recursive: true });
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
  const deps = runtimeVersions(lock);
  const work = mkdtempSync(join(tmpdir(), 'chemweave-package-'));
  try {
    // the npm package
    const pkg = join(work, 'package');
    cpSync(dist, pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify(npmPackage(version, deps), null, 2) + '\n');
    writeFileSync(join(pkg, 'README.md'), README(version));
    cpSync(join(ROOT, 'LICENSE'), join(pkg, 'LICENSE'));
    cpSync(join(ROOT, 'THIRD-PARTY-NOTICES.md'), join(pkg, 'THIRD-PARTY-NOTICES.md'));
    writeFileSync(join(pkg, 'npm-shrinkwrap.json'), JSON.stringify(shrinkwrap(lock, 'chemweave', version, deps), null, 2) + '\n');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    // (packed where it is, then copied out: no paths on the command line, which Windows' shell would split at spaces)
    run(npm, ['pack', '--loglevel=error'], pkg, 1);
    // (the .tgz goes to the out folder only once the built version is known to match, below, so a mismatch leaves no package there)
    const tgz = join(work, `chemweave-${version}.tgz`);
    cpSync(join(pkg, `chemweave-${version}.tgz`), tgz);
    rmSync(join(pkg, `chemweave-${version}.tgz`));
    // the Claude Desktop extension: the same files with their node_modules, and the manifest
    const bundle = join(work, 'bundle');
    const server = join(bundle, 'server');
    cpSync(pkg, server, { recursive: true });
    run(npm, ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], server);
    const { tools, version: built } = serverTools(join(server, 'chemweave.mjs'));
    if (built !== version) throw new Error(`The command line was built as version ${built}, not ${version}: build it with CHEMWEAVE_VERSION=${version} npm run build:cli`);
    cpSync(tgz, join(out, `chemweave-${version}.tgz`));
    writeFileSync(join(bundle, 'manifest.json'), JSON.stringify(mcpbManifest(version, tools), null, 2) + '\n');
    cpSync(join(ROOT, 'src-tauri', 'icons', '128x128.png'), join(bundle, 'icon.png'));
    const entries = {};
    addFolder(entries, bundle, '');
    const mcpb = join(out, `chemweave-${version}.mcpb`);
    writeFileSync(mcpb, zipSync(entries));
    console.log(`Wrote ${relative(process.cwd(), join(out, `chemweave-${version}.tgz`)).split(sep).join('/')} and ${relative(process.cwd(), mcpb).split(sep).join('/')} (${tools.length} tools)`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// (the real path on both sides: a checkout reached through a link would otherwise do nothing)
if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv[2], process.argv[3] ?? 'out');
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
