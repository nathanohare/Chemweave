// @vitest-environment jsdom
// File > Print > Pure Black and White keeps every bond, arrow and symbol of a drawing: a wedge or a
// bold bond is a filled shape, and must not turn white as a light background does.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { recolorMarkup } from '../src/print-color';
import { inkFixes } from '../src/ui/print-ink';
import { recordPicture } from '../src/render/picture';
import { itemsToSvg } from '../src/render/svg';
import { Doc } from '../src/model';
import { objectSvg } from '../src/sheet/sheet-objects';

describe('Pure Black and White keeps bonds, arrows and symbols', () => {
  /** A light wedge bond, as it is recorded for printing. */
  function wedge(): string {
    const doc = new Doc();
    doc.bulk(() => {
      const a = doc.addAtom(20, 20), b = doc.addAtom(50, 20);
      Object.assign(doc.addBond(a.id, b.id, 1), { display: 'wedge', color: '#ffff00' });
    });
    return itemsToSvg(recordPicture(doc)!.items, { x1: 0, y1: 0, x2: 100, y2: 40 }, true);
  }
  it('prints a wedge in a light color black, not white', () => {
    const svg = wedge();
    expect(svg).toMatch(/fill="#ffff00"[^>]*data-ink/);
    expect(recolorMarkup(svg, 'bw')).toMatch(/fill="#000000"[^>]*data-ink/);
  });
  it('still prints a light background white', () => {
    expect(recolorMarkup('<svg><path d="M0 0" fill="#ffff00"/></svg>', 'bw')).toContain('fill="#ffffff"');
  });
  it('makes white bonds black when the dark background they are on is made white for the words', () => {
    const fills = [{ order: 1, ink: 'black' as const, x1: 0, y1: 0, x2: 100, y2: 50 }];
    const word = { order: 2, white: false, x1: 10, y1: 10, x2: 60, y2: 22 }, bond = { order: 3, white: true, mark: true, x1: 10, y1: 30, x2: 60, y2: 30 };
    const both = inkFixes(fills, [word, bond]);
    expect([[...both.whiten], [...both.blacken]]).toEqual([[0], [1]]);
    expect([...inkFixes(fills, [bond]).blacken]).toEqual([]);
  });
  it('makes white bonds black on a light color that prints white, and leaves them hidden on white', () => {
    expect(recolorMarkup('<svg><rect fill="#ffcc66"/><rect fill="#ffffff"/></svg>', 'bw')).toBe('<svg><rect data-tint="1" fill="#ffffff"/><rect fill="#ffffff"/></svg>');
    const fill = { order: 1, ink: 'white' as const, x1: 0, y1: 0, x2: 100, y2: 50 }, bond = { order: 3, white: true, mark: true, x1: 10, y1: 30, x2: 60, y2: 30 };
    expect([...inkFixes([{ ...fill, tint: true }], [bond]).blacken]).toEqual([0]);
    expect([...inkFixes([fill], [bond]).blacken]).toEqual([]);
    // running out over its edge, and onto a shape that stays dark
    const out = { ...bond, x2: 160 }, dark = { order: 2, ink: 'black' as const, x1: 120, y1: 0, x2: 200, y2: 50 };
    expect([...inkFixes([{ ...fill, tint: true }], [out]).blacken]).toEqual([0]);
    expect([...inkFixes([{ ...fill, tint: true }, dark], [out]).blacken]).toEqual([]);
    // (a slide's own white background under both)
    const slide = { order: 0, ink: 'white' as const, x1: 0, y1: 0, x2: 960, y2: 540 };
    expect([...inkFixes([slide, { ...fill, tint: true }], [out]).blacken]).toEqual([0]);
  });
  it('looks at each bond where it is, not at all the bonds of a page as one', () => {
    const doc = new Doc();
    doc.bulk(() => {
      for (const x of [20, 220]) for (const display of ['solid', 'wedge'] as const) {
        const y = display === 'solid' ? 20 : 60, a = doc.addAtom(x, y), b = doc.addAtom(x + 30, y);
        doc.addBond(a.id, b.id, 1, display);
      }
    });
    const pic = recordPicture(doc)!;
    const printed = itemsToSvg(pic.items, pic.box, true), saved = itemsToSvg(pic.items, pic.box);
    for (const [, d] of printed.matchAll(/ d="([^"]*)"/g)) expect(d.match(/M/g)).toHaveLength(1);
    // (a picture saved to a file is as it was: the lines in one path, the wedges in another)
    expect(saved).toMatch(/ d="M[^"M]*M[^"]*"/);
    expect(saved).not.toContain('data-ink');
  });
  it('keeps a hole in a filled mark, and a see-through color in one piece', () => {
    const ring = (x1: number, x2: number) => [{ k: 'M', x: x1, y: x1 }, { k: 'L', x: x2, y: x1 }, { k: 'L', x: x2, y: x2 }, { k: 'Z' }] as const;
    const svg = (segs: unknown[], fill: string) => itemsToSvg([{ kind: 'path', segs, fill, ink: true } as never], { x1: 0, y1: 0, x2: 50, y2: 50 }, true).match(/<path/g);
    expect(svg([...ring(0, 40), ...ring(10, 30)], '#000000')).toHaveLength(1);
    expect(svg([...ring(0, 10), ...ring(20, 30)], 'rgba(0,0,0,0.5)')).toHaveLength(1);
    expect(svg([...ring(0, 10), ...ring(20, 30)], '#000000')).toHaveLength(2);
  });
  it('prints the head of a light arrow in a spreadsheet black', () => {
    const svg = objectSvg({ id: 1, kind: 'shape', shape: 'arrow', x: 0, y: 0, w: 80, h: 20, line: '#ffff00' } as never);
    expect(recolorMarkup(svg, 'bw')).not.toMatch(/fill="#ffffff"/);
    expect(recolorMarkup(svg, 'bw')).toMatch(/fill="#000000" data-ink/);
  });
  it('marks the bonds in every page printed: documents, slides and drawings', () => {
    // (main.ts is the app's shell and can't be loaded in a test: the print code is checked in its source)
    const main = readFileSync('src/main.ts', 'utf8'), at = main.indexOf('function printSource(');
    const calls = [...main.slice(at, main.indexOf('\n}\n', at)).matchAll(/itemsToSvg\(.*/g)].map((m) => m[0]);
    expect(calls.length).toBeGreaterThan(2);
    for (const c of calls) expect(c).toMatch(/^itemsToSvg\((?:[^()]|\([^()]*\))*, true\)/);
    expect(main).toMatch(/const pageSvgOf|function pageSvgOf/);
    expect(main.slice(main.search(/(?:const|function) pageSvgOf/)).match(/itemsToSvg\(.*/)![0]).toContain(', true)');
  });
});
