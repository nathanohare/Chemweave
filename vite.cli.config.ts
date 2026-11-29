// The command line and MCP server (src/cli/), built for Node into dist-cli/chemweave.mjs:
//   npm run build:cli
//   node dist-cli/chemweave.mjs --help
// RDKit and jsdom stay outside the bundle (they are loaded from node_modules); OPSIN's data file,
// resvg's WebAssembly and the fonts for PNG pictures are copied beside it.
import { defineConfig } from 'vite';
import { readFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { PNG_FONTS } from './src/cli/png';

const version = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).version as string;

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
      // (resvg's WebAssembly and the fonts for PNG pictures, so the command line finds them beside itself)
      mkdirSync('dist-cli/resvg', { recursive: true });
      copyFileSync('node_modules/@resvg/resvg-wasm/index_bg.wasm', 'dist-cli/resvg/index_bg.wasm');
      mkdirSync('dist-cli/fonts', { recursive: true });
      for (const f of PNG_FONTS) for (const file of f.files) copyFileSync(`node_modules/${f.module}/${file}`, `dist-cli/fonts/${file.replace(/^files\//, '')}`);
    },
  }],
});
