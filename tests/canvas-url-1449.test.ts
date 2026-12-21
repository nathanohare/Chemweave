// A canvas made into a picture. Past the size a browser can write, or when it may not be read, a canvas
// gives the text "data:," or an error (HTML Living Standard, HTMLCanvasElement.toDataURL): kept or written
// into a file that is a broken picture. src/render/canvas-url.ts tells the two apart, and every place
// that makes a picture from a canvas goes through it (coordinators batch 1449; what those places do then is in a-export-1449.test.ts).

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { canvasPngUrl } from '../src/render/canvas-url';

const PNG = 'data:image/png;base64,AAAA';

describe('a canvas the browser won’t make a picture of', () => {
  it('gives no picture, whether it says so with "data:," or an error', () => {
    let gives = (): string => '';
    const c = { toDataURL: () => gives() } as unknown as HTMLCanvasElement;
    gives = () => PNG;
    expect(canvasPngUrl(c)).toBe(PNG);
    gives = () => 'data:,';
    expect(canvasPngUrl(c)).toBeNull();
    gives = () => { throw new Error('SecurityError'); };
    expect(canvasPngUrl(c)).toBeNull();
  });
});

/**
 * Places that ask a canvas for a data address themselves, without looking at what it gave: places from
 * before this check, that only show it on screen. The list only gets shorter.
 */
const KNOWN: Record<string, number> = { 'src/main.ts': 2, 'src/ui/import-review.ts': 1, 'src/ui/import-structures.ts': 1, 'src/ui/label-tooltip.ts': 1 };

describe('every canvas made into a picture', () => {
  it('goes through canvasPngUrl, or looks at what it was given', () => {
    const root = join(__dirname, '..');
    const files: string[] = [];
    const walk = (d: string): void => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(n)) files.push(p); } };
    walk(join(root, 'src'));
    const found: Record<string, number> = {};
    for (const p of files) {
      const name = relative(root, p).split('\\').join('/');
      if (name === 'src/render/canvas-url.ts') continue;
      const lines = readFileSync(p, 'utf8').split('\n');
      lines.forEach((l, i) => {
        if (!/\.toDataURL\(/.test(l) || /^\s*(\/\/|\*)/.test(l)) return;
        // (its start looked at, or its length: "data:," is six characters)
        if (/startsWith\('data:image\/|\.length > 32/.test(lines.slice(i, i + 4).join('\n'))) return;
        found[name] = (found[name] ?? 0) + 1;
      });
    }
    expect(found).toEqual(KNOWN);
  });
});
