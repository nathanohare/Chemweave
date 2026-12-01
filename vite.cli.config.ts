// The command line and MCP server (src/cli/), built for Node into dist-cli/chemweave.mjs:
//   npm run build:cli
//   node dist-cli/chemweave.mjs --help
// RDKit and jsdom stay outside the bundle (they are loaded from node_modules); OPSIN's data file,
// OpenChemLib's force field tables, resvg's WebAssembly and the fonts for PNG pictures are copied beside it,
// and the 3-D model worker (src/cli/model3d-worker.ts) is built beside it as model3d-worker.mjs.
import { defineConfig } from 'vite';
import { readFileSync, readdirSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { model3dWorkerBuild } from './src/cli/model3d-node';

// (a release build gives its own version, as the desktop app's does: desktop.yml)
const version = process.env.CHEMWEAVE_VERSION || (JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).version as string);

export default defineConfig({
  publicDir: false,
  define: { __CHEMWEAVE_VERSION__: JSON.stringify(version) },
  build: {
    ssr: 'src/cli/bin.ts',
    outDir: 'dist-cli',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    rollupOptions: {
      external: ['@rdkit/rdkit', 'jsdom'],
      output: { entryFileNames: 'chemweave.mjs', banner: '#!/usr/bin/env node', inlineDynamicImports: true },
    },
  },
  ssr: { noExternal: true, external: ['@rdkit/rdkit', 'jsdom'] },
  plugins: [{
    name: 'copy-opsin-data',
    closeBundle() {
      mkdirSync('dist-cli/opsin', { recursive: true });
      copyFileSync('public/opsin/opsin-data.dat', 'dist-cli/opsin/opsin-data.dat');
      // (OpenChemLib's force field tables, for Newman projections and torsion charts: src/cli/figures.ts)
      copyFileSync('node_modules/openchemlib/dist/resources.json', 'dist-cli/ocl-resources.json');
      // (the worker thread those run in, so the MCP server keeps answering: src/cli/model3d-node.ts)
      buildSync(model3dWorkerBuild('src/cli/model3d-worker.ts', 'dist-cli/model3d-worker.mjs'));
      // (resvg's WebAssembly and the fonts for PNG pictures, so the command line finds them beside itself)
      mkdirSync('dist-cli/resvg', { recursive: true });
      copyFileSync('node_modules/@resvg/resvg-wasm/index_bg.wasm', 'dist-cli/resvg/index_bg.wasm');
      // (as the app bundles them: each font's Latin, Latin-extended and Greek files, and the Noto
      // fonts the PDF falls back on with the ranges each file holds; src/cli/png-fonts.ts)
      for (const pkg of readdirSync('node_modules/@fontsource')) {
        const from = `node_modules/@fontsource/${pkg}`, to = `dist-cli/fonts/@fontsource/${pkg}`;
        const noto = pkg.startsWith('noto-sans-');
        const keep = noto ? /-400-normal\.woff$/ : /-(latin|latin-ext|greek)-(400|700)-(normal|italic)\.woff$/;
        const files = existsSync(`${from}/files`) ? readdirSync(`${from}/files`).filter((f) => keep.test(f)) : [];
        if (!files.length) continue;
        mkdirSync(`${to}/files`, { recursive: true });
        for (const f of files) copyFileSync(`${from}/files/${f}`, `${to}/files/${f}`);
        if (noto) copyFileSync(`${from}/unicode.json`, `${to}/unicode.json`);
        if (existsSync(`${from}/LICENSE`)) copyFileSync(`${from}/LICENSE`, `${to}/LICENSE`);
      }
    },
  }],
});
