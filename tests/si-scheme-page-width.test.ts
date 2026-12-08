// @vitest-environment jsdom
//
// The Scheme editor's preview is laid out at the compiled SI's text width (compile-doc.ts textW):
// Project Settings ▸ Page's paper less its left and right margins, turned with a landscape section,
// not a fixed 6.5 inches. Letter paper is 8.5 × 11 in and A4 is 210 × 297 mm (ISO 216).

import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import type { Contents } from '../src/model';

const widths = vi.hoisted(() => [] as number[]);
vi.mock('../src/si/scheme-draw', async (orig) => {
  const real = await orig<typeof import('../src/si/scheme-draw')>();
  return { ...real, drawScheme: (_s: unknown, _t: unknown, _l: unknown, maxW: number) => { widths.push(maxW); return null; } };
});
const { SiSchemePage } = await import('../src/ui/si-scheme');

const ROOT = join(__dirname, 'fixtures', 'si-example');
function folder(): MemoryFolder {
  const f = new MemoryFolder('si-example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(ROOT, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(ROOT);
  return f;
}

async function laidOutAt(set: (p: SiProject) => void): Promise<number> {
  const p = await SiProject.open(folder());
  set(p);
  const scheme = p.schemes.find((x) => x.id === 'k-730d7f01')!;
  const page = new SiSchemePage({
    project: p, scheme, flash: () => {}, label: (r) => r, mentionable: () => [], contentsOf: () => ({}) as Contents,
    molfileOf: () => ({ molblock: null }), pictureOf: () => null, drawingSvg: () => null, editStructure: () => {},
    readClipboard: async () => ({}) as never, idOf: () => '1', chosen: () => {}, redraw: () => {}, openCompound: () => {},
  });
  widths.length = 0;
  await page.drawPreview();
  return widths[0];
}

describe('Scheme editor page width', () => {
  it('lays the scheme out at the page’s text width, from its paper and margins', async () => {
    // Letter, 1 in margins: 8.5 − 2 = 6.5 in
    expect(await laidOutAt(() => {})).toBeCloseTo(6.5 * 72, 6);
    // Letter, 0.75 in side margins: 8.5 − 1.5 = 7 in
    expect(await laidOutAt((p) => { p.settings.page = { margins: { top: 1, bottom: 1, left: 0.75, right: 0.75 } }; })).toBeCloseTo(7 * 72, 6);
    // A4 (210 mm wide), 1 in margins
    expect(await laidOutAt((p) => { p.settings.page = { paper: 'a4' }; })).toBeCloseTo((210 / 25.4) * 72 - 2 * 72, 1);
  });

  it('uses the page’s length when its section is turned to landscape', async () => {
    // Letter on its side: 11 − 2 = 9 in
    expect(await laidOutAt((p) => { p.section(p.schemes.find((x) => x.id === 'k-730d7f01')!.sectionId).data.orientation = 'landscape'; })).toBeCloseTo(9 * 72, 6);
  });
});
