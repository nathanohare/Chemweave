// The files PDF.js fetches while it draws a page: its picture decoders (JPEG 2000, JBIG2 and fax,
// which scanned PDFs are full of) and the character maps of Chinese, Japanese and Korean PDFs.
// This Vite plugin (vite.config.ts) puts them in the build, in a folder named after PDF.js's
// version, and serves them while developing; src/render/pdfjs.ts gives PDF.js their address.
// PDF.js asks for them by name, so the files keep plain names: the folder's version keeps a page
// opened before an update from getting decoders that don't fit it.
//
// Each decoder comes twice: as WebAssembly, and as plain JavaScript that PDF.js turns to where the
// engine can't run the first (Safari before 16.4 has no SIMD, and Safari no relaxed SIMD).
// Left out: the color profile and script engines (not used), and the stand-in fonts (Foxit's and
// Liberation's, which aren't under the SIL Open Font License: CONTRIBUTING.md).
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const DECODERS = ['openjpeg.wasm', 'openjpeg_nowasm_fallback.js', 'jbig2.wasm', 'jbig2_nowasm_fallback.js'];
const LICENSES = ['LICENSE_OPENJPEG', 'LICENSE_PDFJS_OPENJPEG', 'LICENSE_JBIG2', 'LICENSE_PDFJS_JBIG2'];

export const FOLDER = `pdfjs-${JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version}`;

/** The files, by the name they have in FOLDER, with where each one is. */
export function pdfjsFiles() {
  const files = new Map([...DECODERS, ...LICENSES].map((f) => [f, path.join(root, 'wasm', f)]));
  for (const f of readdirSync(path.join(root, 'cmaps'))) {
    if (f.endsWith('.bcmap')) files.set(f, path.join(root, 'cmaps', f));
  }
  files.set('LICENSE_CMAPS', path.join(root, 'cmaps', 'LICENSE'));
  return files;
}

export default function pdfjsFilesPlugin() {
  return {
    name: 'pdfjs-files',
    configureServer(server) {
      const files = pdfjsFiles();
      server.middlewares.use((req, res, next) => {
        const [, folder, name, more] = (req.url ?? '').split('?')[0].split('/');
        const file = folder === FOLDER && more === undefined ? files.get(name) : undefined;
        if (!file) return next();
        res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const [name, file] of pdfjsFiles()) this.emitFile({ type: 'asset', fileName: `${FOLDER}/${name}`, source: readFileSync(file) });
    },
  };
}
