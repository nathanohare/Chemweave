// The build's memory: the Mac app's build ran out of it, as Node gives a 7 GB Mac half of what it
// gives the 16 GB Linux machine the pull request checks run on.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { build, type Rollup } from 'vite';
import viteConfig from '../vite.config';

const text = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('the app’s build', () => {
  it('takes data files in as text, not as code', async () => {
    const file = 'src/kb/pka-pics.json';
    const out = await build({
      configFile: false, logLevel: 'silent', json: viteConfig.json,
      build: { write: false, minify: false, lib: { entry: file, formats: ['es'], fileName: 'data' } },
    }) as Rollup.RollupOutput[];
    const { code } = out[0].output[0];
    expect(code).toContain('JSON.parse(');
    const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
    expect((await import(/* @vite-ignore */ url)).default).toEqual(JSON.parse(text(file)));
  }, 30_000);

  it('has one memory limit for the web build, on people’s computers, on pull requests and in the desktop app', () => {
    const { scripts } = JSON.parse(text('package.json')) as { scripts: Record<string, string> };
    const limit = (script: string) => /^node --max-old-space-size=(\d+) node_modules\//.exec(scripts[script])?.[1];
    expect(limit('build:web')).toBeDefined();
    // (the type checks run TypeScript 7, a native program: Node's limit doesn't reach it, and it has none of its own to raise)
    for (const script of ['build', 'typecheck:strict']) {
      for (const run of scripts[script].split('&&').filter((c) => /\btsc\b/.test(c))) expect(run.trim()).toMatch(/^node node_modules\/@typescript\/native\/bin\/tsc /);
    }
    expect(scripts.build).toContain('npm run build:web');
    const ci = text('.github/workflows/ci.yml');
    expect(ci).toMatch(/- run: npm run build:web\r?\n/);
    // (the speed check also builds the code before the change, which may have no build:web)
    expect(ci.match(/npx vite build/g) ?? []).toHaveLength(1);
  });
});
