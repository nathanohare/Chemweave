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
  it('never whitens a wedge for words across it, only for ones wholly on it', () => {
    const slab = { order: 1, ink: 'black' as const, x1: 0, y1: 0, x2: 200, y2: 100 }, wedge = { order: 2, ink: 'black' as const, mark: true, x1: 40, y1: 20, x2: 60, y2: 60 };
    const word = (x1: number, x2: number) => ({ order: 3, white: false, x1, x2, y1: 35, y2: 45 });
    expect([...inkFixes([slab, wedge], [word(20, 80)]).whiten]).toEqual([0]);
    expect([...inkFixes([slab, wedge], [word(45, 55)]).whiten].sort()).toEqual([0, 1]);
    // (a white number a little wider than its mark, 100 in an attachment diamond, stays white on it)
    expect([...inkFixes([wedge], [{ ...word(38, 62), white: true }]).blacken]).toEqual([]);
    expect([...inkFixes([wedge], [{ ...word(0, 100), white: true }]).blacken]).toEqual([0]);
    // (nor is a label three times as wide as a bold bond under its middle)
    expect([...inkFixes([wedge], [{ ...word(21, 79), white: true }]).blacken]).toEqual([0]);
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
  const lines = (n: number, gap: number) => Array.from({ length: n }, (_, i) => [{ k: 'M', x: i * gap, y: 5 }, { k: 'L', x: i * gap + 2, y: 5 }]).flat();
  const stroked = (segs: unknown[], more = {}) => ({ kind: 'path', segs, stroke: { color: '#000', width: 1, cap: 'butt', join: 'miter' }, ...more }) as never;
  it('prints joined bold bonds as the one path they are drawn as, with no seams between them', () => {
    const doc = new Doc();
    doc.bulk(() => {
      const [a, b, c] = [20, 50, 80].map((x, i) => doc.addAtom(x, i % 2 ? 40 : 20));
      doc.addBond(a.id, b.id, 1, 'bold'); doc.addBond(b.id, c.id, 1, 'bold');
    });
    const pic = recordPicture(doc)!, paths = (svg: string) => [...svg.matchAll(/ d="([^"]*)"/g)].map((m) => m[1]);
    expect(paths(itemsToSvg(pic.items, pic.box, true))).toEqual(paths(itemsToSvg(pic.items, pic.box)));
  });
  it('writes only what is on the page, of a drawing over many pages', () => {
    const page = (k: number) => itemsToSvg([stroked(lines(1000, 10), { ink: true }), stroked(lines(1, 10))], { x1: k * 100, y1: 0, x2: (k + 1) * 100, y2: 100 }, true);
    // ten dashes to a page, and those whose ends reach onto it
    expect(page(50).match(/M/g)!.length).toBeLessThan(15);
    expect(page(50)).toContain('M5000 5L5002 5');
    expect(page(50).match(/<path/g)).toHaveLength(1);
    expect(page(0).match(/<path/g)).toHaveLength(2);
    // a file saved as a picture holds everything, as before
    expect(itemsToSvg([stroked(lines(1000, 10))], { x1: 0, y1: 0, x2: 100, y2: 100 }).match(/M/g)).toHaveLength(1000);
  });
  it('writes a see-through color the same however it is given', () => {
    const svg = (color: string) => itemsToSvg([{ kind: 'path', segs: lines(1, 10), fill: color } as never], { x1: 0, y1: 0, x2: 50, y2: 50 }, true);
    // (0x33 of 0xff is 0.2: CSS Color 4, section 5.2)
    expect(svg('#ff000033')).toBe(svg('rgba(255, 0, 0, 0.2)'));
    expect(svg('#f003')).toBe(svg('rgba(255, 0, 0, 0.2)'));
  });
  it('marks every band of a gradient as part of one background, whatever its angle and the bond\'s', () => {
    // (a wedge over them is white all along only when each is counted, however thin: print-ink.ts)
    for (const turn of [0, 30, 45, 60, 90]) for (const length of [14, 110]) for (const gradAngle of [0, 45, 90]) for (const shape of [false, true]) {
      const doc = new Doc(), t = (turn * Math.PI) / 180, look = shape ? {} : { highlight: '#ff2020', hl: { fill: 'linear' as const, colour2: '#c0407c', gradAngle } };
      doc.bulk(() => {
        if (shape) doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 150, y2: 150, filled: true, color: '#ff2020', fill: 'gradient', fill2: '#c0407c', gradAngle } as never);
        const a = doc.addAtom(20, 20, 6, look), b = doc.addAtom(20 + length * Math.cos(t), 20 + length * Math.sin(t), 6, look);
        doc.addBond(a.id, b.id, 1, 'wedge', look);
      });
      const paths = [...itemsToSvg(recordPicture(doc)!.items, { x1: -20, y1: -20, x2: 200, y2: 200 }, true).matchAll(/<path [^>]*>/g)].map((m) => m[0]);
      const bands = paths.filter((p) => p.includes('data-band'));
      expect(bands.length).toBeGreaterThan(20);
      expect(paths.filter((p) => !p.includes('data-band'))).toHaveLength(1);
      expect(paths[paths.length - 1]).toContain('data-ink');
      expect(bands.join('')).not.toContain('data-ink');
      // a file saved as a picture has no marks of the printing
      expect(itemsToSvg(recordPicture(doc)!.items, { x1: 0, y1: 0, x2: 200, y2: 200 })).not.toContain('data-band');
    }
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
