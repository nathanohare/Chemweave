/// <reference types="vitest/config" />
import colorMixFallback from './scripts/color-mix-fallback.mjs';
import pdfjsFiles from './scripts/pdfjs-files.mjs';
import { defineConfig, type Plugin } from 'vite';

// The web version (GitHub Pages) has no server to send a Content-Security-Policy header, so its
// pages carry one of their own: only the app's own scripts run (nothing written into a file the
// person opens can run as a script and read the AI key kept in this browser). The desktop app
// gets its policy from src-tauri/tauri.conf.json instead, so its build leaves this out.
// connect-src stays open to https: and this computer because an OpenAI-compatible AI model can be
// at any address the person types in.
const WEB_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob: https: http://localhost:* http://127.0.0.1:*",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function webCsp(): Plugin {
  return {
    name: 'web-csp',
    apply: 'build',
    transformIndexHtml(html) {
      if (process.env.TAURI_ENV_PLATFORM) return html;
      return html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n  <meta http-equiv="Content-Security-Policy" content="${WEB_CSP}" />`);
    },
  };
}

// The web version's build: each build has its own id, written to version.json beside the page so a
// page that is already open can tell a newer version has been published (src/ui/web-update.ts).
// The web build's files carry a stamp of their contents in their names (app-1a2b3c4d.js), so a page
// opened before a new version was published keeps loading the files of its own version, which the
// Web version workflow keeps on the site for a while (scripts/keep-old-web-files.mjs), instead of
// a same-named file of the new version that no longer fits it. The desktop app keeps plain names:
// it never has two versions at once.
const WEB = !process.env.TAURI_ENV_PLATFORM;
const BUILD_ID = `${(process.env.GITHUB_SHA ?? 'local').slice(0, 12)}-${Date.now().toString(36)}`;
const STAMP = WEB ? '-[hash]' : '';

/**
 * Files fetched by a name the code doesn't choose, so they keep their plain names on the web too:
 * Tesseract (the text reader for Make Editable, src/recognise/text-reader.ts) is given only the
 * folder of its model and fetches eng.traineddata.gz from it by that name. The model is the same
 * in every version, so an open page of an older version still finds the one it needs.
 */
export const PLAIN_ASSETS: ReadonlySet<string> = new Set(['eng.traineddata.gz']);

/** The name pattern of an asset in the build (Rollup's assetFileNames). */
export function assetFileName(asset: { names?: readonly string[]; name?: string }): string {
  const names = asset.names ?? (asset.name ? [asset.name] : []);
  return names.some((n) => PLAIN_ASSETS.has(n)) ? '[name][extname]' : `[name]${STAMP}[extname]`;
}

// (the id goes in the pages, not the code, so two builds of the same code have the same file names)
function webVersion(): Plugin {
  return {
    name: 'web-version',
    apply: 'build',
    transformIndexHtml(html) {
      if (!WEB) return html;
      return html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n  <meta name="chemweave-build" content="${BUILD_ID}" />`);
    },
    generateBundle() {
      if (!WEB) return;
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) + '\n' });
    },
  };
}

// (polygon-clipping is dropped from a bundle that never calls it, as the build before Vite 8 did)
const TREESHAKE = { moduleSideEffects: [{ test: /node_modules[\\/](polygon-clipping|splaytree|robust-predicates)[\\/]/, sideEffects: false }] };

export default defineConfig({
  base: './',
  plugins: [webCsp(), webVersion(), pdfjsFiles()],
  // The desktop app's development mode expects this exact port (src-tauri/tauri.conf.json).
  // docs/ holds the README pictures; the picture scripts write there while the page is open, so don't reload it
  server: { port: 5173, strictPort: true, watch: { ignored: ['**/docs/**'] } },
  // (Vite 8 takes a package's "browser" file over its "module" one; polygon-clipping's is a UMD bundle that can't be
  // tree-shaken, so every worker would carry it, used or not. Its module build makes objects at its top level, so it
  // must also be named as free of side effects: see treeshake below)
  resolve: { alias: { 'polygon-clipping': 'polygon-clipping/dist/polygon-clipping.esm.js' } },
  build: {
    // the oldest web engine the app runs on: Safari 15.4 (macOS 12.3's apps, older iPads). For a "safari15.4" script
    // target Vite 8 rewrites every class field and #private member (for a WebKit bug in field initializers that the
    // build before never worked around either), which makes several hundred more WeakMaps and a helper call for each
    // field. What 15.4 can't read of ES2022 is the class static block, which "safari16" rewrites too;
    // scripts/check-old-webkit.mjs fails the build if one gets through. The style sheets are still made for 15.4, and
    // for older Chrome and Firefox too, so that the -webkit- prefixes they need stay in.
    target: ['es2022', 'safari16'],
    cssTarget: ['safari15.4', 'chrome100', 'firefox100'],
    assetsInlineLimit: 0,
    rolldownOptions: {
      // the app, and the audience's window for presenter view
      input: { app: 'index.html', audience: 'audience.html' },
      output: { entryFileNames: `[name]${STAMP}.js`, assetFileNames: assetFileName, chunkFileNames: `[name]${STAMP}.js` },
      treeshake: TREESHAKE,
    },
  },
  // Data in .json files goes into the build as text the app parses, not as code: read as code, the
  // Knowledge Base's structure pictures alone were 270,000 pieces of syntax, held in memory for the
  // whole build. (Vite does this only for files whose fields can't be imported by name.)
  json: { namedExports: false },
  // color-mix() has a plain fallback for Safari before 16.2
  css: { postcss: { plugins: [colorMixFallback()] } },
  // ("-run": without a build stamp, a worker and the chunk holding its ?worker&url address would otherwise
  // share a name and one would overwrite the other)
  worker: { format: 'iife', rolldownOptions: { output: { entryFileNames: `[name]-run${STAMP}.js`, strict: true }, treeshake: TREESHAKE } },
  // (clearMocks: a mock keeps its calls from one test to the next, as the tests were written; Vitest 5 changed that)
  // Tests run on UTC, as on the Checks machines, so tests with clock times (Word comment dates)
  // give the same answer on a computer in any time zone. A test about time zones sets its own.
  // The real-file suites (tests/real-files.ts) are counted when skipped, and the count printed at the end.
  // (vitest.config.ts adds the test sequencer, so the app's builds never load tests/)
  test: { env: { TZ: 'UTC' }, clearMocks: false, globalSetup: ['tests/setup/real-files-summary.ts'], setupFiles: ['tests/setup/quiet-spelling.ts'] },
});
