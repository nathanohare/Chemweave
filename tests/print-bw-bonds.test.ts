// @vitest-environment jsdom
// File > Print > Pure Black and White keeps every bond, arrow and symbol of a drawing: a wedge or a
// bold bond is a filled shape, and must not turn white as a light background does.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { recolorMarkup } from '../src/print-color';
import { inkFixes, markLook, type Ground } from '../src/ui/print-ink';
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
  it('draws each bond in the color that shows on what is under it', () => {
    const on = (...g: Ground[]) => new Set(g);
    expect(markLook(on('paper'), false)).toBe('black');
    expect(markLook(on('dark'), false)).toBe('white');
    expect(markLook(on('dark'), true)).toBe('white');
    // white on a light color that prints white; on white it was not to be seen in color either
    expect(markLook(on('tint', 'paper'), true)).toBe('black');
    expect(markLook(on('paper'), true)).toBe('white');
    // across a dark shape's edge, on a picture, and white across a light and a dark one: black with a white edge
    for (const [g, white] of [[on('dark', 'paper'), false], [on('picture'), false], [on('dark', 'tint'), true]] as const) expect(markLook(g, white)).toBe('edged');
    // (a white number on a black mark: the mark stays black)
    expect(markLook(on('dark'), false, true)).toBe('edged');
  });
  it('never whitens a wedge for words across it, only for ones wholly on it', () => {
    const slab = { order: 1, ink: 'black' as const, x1: 0, y1: 0, x2: 200, y2: 100 }, wedge = { order: 2, ink: 'black' as const, mark: true, x1: 40, y1: 20, x2: 60, y2: 60 };
    const word = (x1: number, x2: number) => ({ order: 3, white: false, x1, x2, y1: 35, y2: 45 });
    expect([...inkFixes([slab, wedge], [word(20, 80)]).whiten]).toEqual([0]);
    expect([...inkFixes([slab, wedge], [word(45, 55)]).whiten].sort()).toEqual([0, 1]);
    // (a white number a little wider than its mark, 100 in an attachment diamond, stays white on it)
    expect([...inkFixes([wedge], [{ ...word(38, 62), white: true }]).blacken]).toEqual([]);
    expect([...inkFixes([wedge], [{ ...word(0, 100), white: true }]).blacken]).toEqual([0]);
  });
  it('notes which light colors print white, in attributes and in styles', () => {
    expect(recolorMarkup('<svg><rect fill="#ffcc66"/><rect fill="#ffffff"/></svg>', 'bw')).toBe('<svg><rect data-tint="1" fill="#ffffff"/><rect fill="#ffffff"/></svg>');
    expect(recolorMarkup('<td style="background:#ffcc66;color:red"></td><td style="background:#fff"></td>', 'bw')).toMatch(/^<td data-tint="1" [^>]*><\/td><td style/);
  });
  it('leaves the box of an atom-map number a background', () => {
    const doc = new Doc();
    doc.bulk(() => { const a = doc.addAtom(20, 20), b = doc.addAtom(50, 20); doc.addBond(a.id, b.id, 1); Object.assign(a, { showNumber: true, atomNumber: '1', mapNo: 1 }); });
    const pic = recordPicture(doc)!, svg = itemsToSvg(pic.items, pic.box, true);
    const box = [...svg.matchAll(/<path [^>]*fill="#(?:fff|ffffff)"[^>]*>/g)].map((m) => m[0]);
    expect(box.length).toBeGreaterThan(0);
    for (const b of box) expect(b).not.toContain('data-ink');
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
    // (one with a hole keeps the rest apart; and a hostile file's many dashes and long color stay small)
    expect(svg([...ring(0, 40), ...ring(10, 30), ...ring(60, 70)], '#000000')).toHaveLength(2);
    expect(svg([...ring(0, 10), ...ring(20, 30)], `rgb(0, 0, 0${' '.repeat(5000)})`)).toHaveLength(1);
    const dashes = Array.from({ length: 50_000 }, (_, i) => [{ k: 'M', x: i, y: 0 }, { k: 'L', x: i + 0.5, y: 0 }]).flat();
    const many = itemsToSvg([{ kind: 'path', segs: dashes, stroke: { color: '#000', width: 1, cap: 'butt', join: 'miter' }, ink: true } as never], { x1: 0, y1: 0, x2: 50, y2: 50 }, true);
    expect(many.match(/<path/g)!.length).toBeLessThanOrEqual(2000);
    expect(many.match(/M/g)).toHaveLength(50_000);
    expect(svg([...ring(0, 10), ...ring(20, 30)], 'rgba(0,0,0,0.5)')).toHaveLength(1);
    expect(svg([...ring(0, 10), ...ring(20, 30)], '#000000')).toHaveLength(2);
  });
  it('marks the line and head of an arrow in a spreadsheet', () => {
    const svg = objectSvg({ id: 1, kind: 'shape', shape: 'arrow', x: 0, y: 0, w: 80, h: 20, line: '#ffff00' } as never);
    expect(recolorMarkup(svg, 'bw')).not.toMatch(/fill="#ffffff"/);
    expect(recolorMarkup(svg, 'bw')).toMatch(/fill="#000000" data-ink/);
    expect(svg.match(/data-ink/g)).toHaveLength(2);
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
