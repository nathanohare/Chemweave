// The packages of the command line (scripts/package-cli.mjs): the npm package's package.json and
// the Claude Desktop extension's manifest. The manifest's required fields are those of the MCP
// Bundle manifest specification, version 0.3 (github.com/anthropics/mcpb, MANIFEST.md, and its
// JSON schema mcpb-manifest-v0.3.schema.json: name, version, description, author and server;
// server needs type, entry_point and mcp_config with a command).

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-expect-error: a plain JavaScript script
import { mcpbManifest, npmPackage, runtimeVersions, shrinkwrap, RUNTIME_PACKAGES, NODE_VERSION } from '../scripts/package-cli.mjs';
import { answer } from '../src/cli/mcp';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));

describe('command-line packages', () => {
  it('pins the runtime packages to the versions the app is tested with', () => {
    const deps = runtimeVersions(lock);
    expect(Object.keys(deps)).toEqual(RUNTIME_PACKAGES);
    for (const p of RUNTIME_PACKAGES) expect(deps[p]).toBe(lock.packages[`node_modules/${p}`].version);
    // (the bundle leaves exactly these out, so they must be installed beside it)
    const config = readFileSync('vite.cli.config.ts', 'utf8');
    for (const p of RUNTIME_PACKAGES) expect(config).toContain(`'${p}'`);
  });

  it('asks for a Node that jsdom runs on', () => {
    expect(NODE_VERSION).toBe(JSON.parse(readFileSync('node_modules/jsdom/package.json', 'utf8')).engines.node);
  });

  it('names the same Node versions in the guide', () => {
    const named = [...NODE_VERSION.matchAll(/(?:\^|>=)(\d+)\.(\d+)\.0/g)].map(([, major, minor]) => (minor === '0' ? major : `${major}.${minor}`));
    expect(readFileSync('docs/guide/command-line.md', 'utf8')).toContain(`${named.join(', ')} or newer`);
  });

  it('locks every package the command line needs, and only those, to the tested versions', () => {
    const deps = runtimeVersions(lock);
    const w = shrinkwrap(lock, 'chemweave', '0.1.5', deps);
    expect(w.lockfileVersion).toBe(3);
    expect(w.packages['']).toEqual({ name: 'chemweave', version: '0.1.5', dependencies: deps });
    const paths = Object.keys(w.packages).filter(Boolean);
    for (const p of paths) {
      const { dev, devOptional, peer, ...entry } = lock.packages[p];
      expect(w.packages[p], p).toEqual(entry);
      expect(w.packages[p].dev, p).toBeUndefined();
    }
    // each dependency of each locked package is itself locked, where Node would find it
    const has = (from: string, dep: string) => {
      for (let at = from; ;) {
        if (w.packages[`${at ? `${at}/` : ''}node_modules/${dep}`]) return true;
        if (!at) return false;
        const i = at.lastIndexOf('node_modules/');
        at = i <= 0 ? '' : at.slice(0, i - 1);
      }
    };
    for (const p of paths) for (const d of Object.keys(w.packages[p].dependencies ?? {})) expect(has(p, d), `${p} needs ${d}`).toBe(true);
    expect(paths).toEqual(expect.arrayContaining(['node_modules/jsdom', 'node_modules/@rdkit/rdkit']));
    // nothing for building or testing the app comes along
    expect(paths).not.toContain('node_modules/vite');
    expect(paths).not.toContain('node_modules/vitest');
  });

  it('makes an npm package named chemweave whose command is the built file', () => {
    const p = npmPackage('0.1.5', runtimeVersions(lock));
    expect(p.name).toBe('chemweave');
    expect(p.version).toBe('0.1.5');
    expect(p.bin).toEqual({ chemweave: 'chemweave.mjs' });
    expect(p.license).toBe('GPL-3.0-or-later');
    expect(p.files).toEqual(expect.arrayContaining(['chemweave.mjs', 'model3d-worker.mjs', 'ocl-resources.json', 'opsin', 'resvg', 'fonts', 'LICENSE', 'THIRD-PARTY-NOTICES.md', 'npm-shrinkwrap.json']));
  });

  it('makes a Claude Desktop manifest with what the specification requires, listing the server\'s own tools', async () => {
    const r = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, 'test') as { result: { tools: { name: string; description: string }[] } };
    const m = mcpbManifest('0.1.5', r.result.tools);
    expect(m.manifest_version).toBe('0.3');
    for (const k of ['name', 'version', 'description', 'author', 'server']) expect(m[k]).toBeTruthy();
    expect(m.author.name).toBeTruthy();
    expect(m.server.type).toBe('node');
    expect(m.server.entry_point).toBe('server/chemweave.mjs');
    expect(m.server.mcp_config).toEqual({ command: 'node', args: ['${__dirname}/server/chemweave.mjs', 'mcp'] });
    expect(m.tools.map((t: { name: string }) => t.name)).toEqual(r.result.tools.map((t) => t.name));
    expect(m.icon).toBe('icon.png');
    expect(m.compatibility.runtimes.node).toBe(NODE_VERSION);
  });
});
