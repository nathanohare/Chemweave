// @vitest-environment jsdom
//
// Coordinators batch 1369 (PDF, EMF, SVG and picture export, and other low findings): brackets in
// right-to-left text (the bidirectional algorithm's rule N0), a near-total crop of a picture made a
// PNG, an SVG picture of text with a lone surrogate half, a kept ChemDraw object that names a
// structure of several ions, a saved template's contracted label, and what a CML file's save
// message says it keeps.
//
// The bracket cases follow the Unicode Bidirectional Algorithm (UAX #9, revision 48, rule N0 and
// its examples in 3.3.5): no chemistry. The structures are textbook ones (sodium chloride as two
// ions, isobutyl as a contracted label's group).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { visualText } from '../src/text/bidi';
import { layoutText } from '../src/text/layout';
import { drawLayout } from '../src/text/draw';
import { VectorContext } from '../src/render/vector';
import { itemsToSvg } from '../src/render/svg';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { holdsRef } from '../src/io/extract-drawing';
import { parseOwnTemplates, placeTemplate, freePlacement, templateFromAtoms } from '../src/chem/templates';
import { writeCmlFile } from '../src/io/chem-formats';

const seen = (text: string, rtl: boolean) => visualText(text, [...text].map(() => 1), rtl).text;

describe('right-to-left text: a pair of brackets takes one direction (UAX #9 rule N0)', () => {
  it('shows "(abc)" inside a right-to-left piece as one pair of brackets, the number after it in its place', () => {
    // (logical: Hebrew, space, (abc), space, 12.5%; the brackets take the paragraph's direction, as
    // a letter before the pair runs that way, so they are mirrored and the pair reads "(abc)" on screen)
    expect(seen('שלום (abc) 12.5%', true)).toBe('12.5% (abc) םולש');
  });
  it('takes the left-to-right side for a pair after left-to-right text, in a right-to-left piece', () => {
    // (N0 c.1: the strong type inside is L, opposite to the paragraph, and so is the text before the pair)
    expect(seen('a (b) שלום', true)).toBe('םולש a (b)');
  });
  it('leaves left-to-right pieces and pairs with nothing strong inside as they were', () => {
    expect(seen('abc (שלום) def', false)).toBe('abc (םולש) def');
    expect(seen('שלום (12)', true)).toBe('(12) םולש');
  });
});

describe('right-to-left text laid out in lines: a pair of brackets takes one direction (UAX #9 rule N0)', () => {
  // (every character 5 pt wide at size 10)
  const measure = (t: string, size: number) => [...t].length * size * 0.5;
  const lay = (text: string, rtl: boolean) =>
    layoutText({ runs: [{ text, font: 'Arial', size: 10 }], paras: [{ rtl, align: 'left' } as never], justify: 'left', wrap: 200 } as never, 10, measure);
  /** The line as an SVG export shows it: each text's letters as seen (a right-to-left one's inside U+202D ... U+202C), left to right. */
  const svgLine = (text: string, rtl: boolean) => {
    const v = new VectorContext();
    drawLayout(v as never, lay(text, rtl), 0, 20);
    const svg = itemsToSvg(v.items, { x1: 0, y1: 0, x2: 200, y2: 40 });
    const texts = [...svg.matchAll(/<text x="([\d.]+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({ x: +m[1], t: m[2].replace(/[\u202D\u202C]/g, '') }));
    return texts.sort((a, b) => a.x - b.x).map((m) => m.t).join('');
  };
  it('shows "(abc)" in a Hebrew paragraph as one pair of brackets in an SVG (and PDF) export', () => {
    // (the same as UAX #9 gives the whole paragraph: visualText above)
    expect(svgLine('שלום (abc) 12.5%', true)).toBe('12.5% (abc) םולש');
    expect(svgLine('a (b) שלום', true)).toBe('םולש a (b)');
    expect(svgLine('שלום (12)', true)).toBe('(12) םולש');
    expect(svgLine('abc (שלום) def', false)).toBe('abc (םולש) def');
  });
  it('pairs brackets in different runs of one line', () => {
    const l = layoutText({ runs: [{ text: 'שלום (', font: 'Arial', size: 10 }, { text: 'abc', font: 'Arial', size: 10, bold: true }, { text: ') 12.5%', font: 'Arial', size: 10 }], paras: [{ rtl: true, align: 'left' } as never], justify: 'left', wrap: 200 } as never, 10, measure);
    const pieces = [...l.lines[0].pieces].filter((g) => !g.hidden).sort((a, b) => a.x - b.x);
    expect(pieces.map((g) => (g.rtl ? visualText(g.text, [...g.text].map(() => 1), true).text : g.text)).join('')).toBe('12.5% (abc) םולש');
  });
  it('orders a number after a bracketed right-to-left phrase as the whole paragraph does (W7 before N0, once)', () => {
    // (UAX #9: W7 runs before N0, so the brackets given a direction by N0 don't make the digits after them left to right)
    for (const t of ['A (אב) 12 גד', 'x [שלום] 7 עד', 'A (אב) 12 גד (ab) 3']) expect(svgLine(t, false), t).toBe(seen(t, false));
  });
  it('pairs a bracket on one line with its partner on the next, as UAX #9 pairs them over the paragraph', () => {
    // (wrapped at 60 pt, twelve characters a line: "שלום (abc" then "def) 12"; the whole paragraph's pair takes the paragraph's side)
    const text = 'שלום (abc def) 12';
    const l = layoutText({ runs: [{ text, font: 'Arial', size: 10 }], paras: [{ rtl: true, align: 'left' } as never], justify: 'left', wrap: 60 } as never, 10, measure);
    expect(l.lines.length).toBeGreaterThan(1);
    // (each bracket's piece goes the way N0 gives the pair over the whole paragraph: right to left, the paragraph's, as "abc" is L and the text before is R)
    const brackets = l.lines.flatMap((ln) => ln.pieces.filter((g) => /[()]/.test(g.text)));
    expect(brackets.map((g) => g.dir)).toEqual(brackets.map(() => 'R'));
  });
});

describe('a near-total crop made a PNG', () => {
  it('keeps at least one pixel inside the picture, not one just past its edge', async () => {
    const { cropToPng } = await import('../src/render/images');
    // (a 100 × 100 picture, read and drawn by stand-ins for the browser's bitmap and canvas, which record what is drawn)
    const drawn: number[][] = [];
    const g = globalThis as unknown as Record<string, unknown>;
    const had = { cib: g.createImageBitmap, oc: g.OffscreenCanvas };
    g.createImageBitmap = async () => ({ width: 100, height: 100, close() {} });
    g.OffscreenCanvas = class { constructor(public width: number, public height: number) {} getContext() { return { setTransform() {}, drawImage: (...a: unknown[]) => drawn.push(a.slice(1, 5) as number[]) }; } async convertToBlob() { return { arrayBuffer: async () => new ArrayBuffer(1) }; } };
    try {
      // (99.6% cut from the left and 0.3% from the right: 0.1% kept, as cropKeeps allows)
      expect(await cropToPng(new Uint8Array([0]), 'image/png', { l: 0.996, t: 0, r: 0.003, b: 0 })).not.toBeNull();
      const [sx, , w] = drawn[0];
      expect(sx + w).toBeLessThanOrEqual(100);
      expect(w).toBeGreaterThanOrEqual(1);
      // (an ordinary crop is as before)
      await cropToPng(new Uint8Array([0]), 'image/png', { l: 0.25, t: 0.1, r: 0.25, b: 0.1 });
      expect(drawn[1]).toEqual([25, 10, 50, 80]);
    } finally {
      g.createImageBitmap = had.cib;
      g.OffscreenCanvas = had.oc;
    }
  });
});

describe('an SVG picture of text with a lone surrogate half', () => {
  it('makes a data: address (encodeURIComponent alone throws), the half shown as U+FFFD', async () => {
    const { svgDataUrl } = await import('../src/io/xml');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>a\uD800b</text></svg>';
    expect(() => encodeURIComponent(svg)).toThrow();
    const url = svgDataUrl(svg);
    expect(decodeURIComponent(url.slice(url.indexOf(',') + 1))).toBe('<svg xmlns="http://www.w3.org/2000/svg"><text>a\uFFFDb</text></svg>');
  });
  it('is how every picture of a drawing becomes an address for an image in the app', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['src/main.ts', 'src/ui/import-review.ts', 'src/ui/smart-gallery.ts', 'src/ui/si-xray.ts', 'src/ui/nmr-spectrum.ts', 'src/ui/si-import-dialog.ts']) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/svg\+xml;charset=utf-8,['`]? ?\+? ?\$?\{?encodeURIComponent\(/);
      expect(text, f).toContain('svgDataUrl(');
    }
  });
});

describe('a kept ChemDraw object naming a structure of several ions', () => {
  const file = (body: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.40"><page id="1" BoundingBox="0 0 540 720">${body}</page></CDXML>`;
  // sodium chloride drawn as one fragment of two ions, with a calculated name beside it
  const body = '<fragment id="2"><n id="3" p="100 100" Element="11" Charge="1"/><n id="4" p="130 100" Element="17" Charge="-1"/></fragment>'
    + '<t id="6" p="100 130"><s font="3" size="10" face="0">sodium chloride</s></t>'
    + '<chemicalproperty id="7" ChemicalPropertyDisplayID="6" ChemicalPropertyIsActive="yes" BasisObjects="2" ChemicalPropertyType="ChemicalName"/>';
  const read = () => { const d = readCdxml(file(body)).doc; d.source = null; return d; };
  const fragRefOf = (d: Doc) => Object.values(d.kept[0].refs).find((r) => r.startsWith('frag:'))!;

  it('still names the structure when its first atom is deleted, and is written back', () => {
    const d = read();
    const na = [...d.atoms.values()].find((a) => a.z === 11)!;
    d.edit('Delete', () => d.removeAtom(na.id));
    expect(holdsRef(d, fragRefOf(d))).toBe(true);
    const x = new DOMParser().parseFromString(writeCdxml(d), 'application/xml');
    const cp = [...x.getElementsByTagName('chemicalproperty')];
    expect(cp).toHaveLength(1);
    expect(cp[0].getAttribute('BasisObjects')).toBe(x.getElementsByTagName('fragment')[0].getAttribute('id'));
  });
  it('names nothing once every atom of the structure is gone', () => {
    const d = read();
    const ref = fragRefOf(d);
    d.edit('Delete', () => { for (const id of [...d.atoms.keys()]) d.removeAtom(id); });
    expect(holdsRef(d, ref)).toBe(false);
  });
  it('names every ion\'s structure when the drawing is written afresh, each ion its own fragment', () => {
    const d = read();
    const x = new DOMParser().parseFromString(writeCdxml(d), 'application/xml');
    const frags = [...x.getElementsByTagName('fragment')].map((f) => f.getAttribute('id'));
    expect(frags).toHaveLength(2);
    const cp = [...x.getElementsByTagName('chemicalproperty')];
    expect(cp).toHaveLength(1);
    expect(cp[0].getAttribute('BasisObjects')!.split(' ').sort()).toEqual([...frags].sort());
  });
  it('keeps each object\'s reference short for a large structure named by many objects, and still finds it', () => {
    // (a chain of 2000 carbons with 50 calculated properties naming it: each reference names the atoms as a span)
    const ns = Array.from({ length: 2000 }, (_, i) => `<n id="${10 + i}" p="${i * 14} 100"/>`).join('');
    const bs = Array.from({ length: 1999 }, (_, i) => `<b id="${3000 + i}" B="${10 + i}" E="${11 + i}"/>`).join('');
    const props = Array.from({ length: 50 }, (_, i) => `<chemicalproperty id="${6000 + i}" ChemicalPropertyIsActive="yes" BasisObjects="2" ChemicalPropertyType="ChemicalName"/>`).join('');
    const d = readCdxml(file(`<fragment id="2">${ns}${bs}</fragment>${props}`)).doc;
    expect(d.kept).toHaveLength(50);
    for (const k of d.kept) for (const r of Object.values(k.refs)) expect(r.length).toBeLessThan(40);
    const first = Math.min(...d.atoms.keys());
    d.edit('Delete', () => d.removeAtom(first));
    expect(d.kept.every((k) => Object.values(k.refs).some((r) => holdsRef(d, r)))).toBe(true);
  });
  it('reads a damaged reference naming a vast span of atoms without going through each one', () => {
    const d = new Doc();
    d.edit('Draw', () => { d.addAtom(0, 0, 6); });
    const t = performance.now();
    expect(holdsRef(d, 'frag:a5-a999999999')).toBe(false);
    expect(holdsRef(d, `frag:a0-a999999999`)).toBe(true);
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe('a saved template with a contracted label', () => {
  it('keeps the group the label stands for, so it means the same when placed', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    const ids: number[] = [];
    d.edit('Draw', () => {
      const c = d.addAtom(0, 0, 6);
      // (an isobutyl group, CH2CH(CH3)2, contracted to a made-up label of the person's: its group is kept as SMILES;
      // no source needed: the label's stored text, compared with itself, not a chemistry answer)
      const x = d.addAtom(14.4, 0, 6, { label: 'Xq', group: 'CC(C)C' });
      d.addBond(c.id, x.id, 1);
      ids.push(c.id, x.id);
    });
    const t = templateFromAtoms(d, ids, 'Mine', 'own-1')!;
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([t])));
    const target = new Doc();
    target.edit('Place', () => placeTemplate(target, back, freePlacement({ x: 100, y: 100 }, 14.4)));
    const placed = [...target.atoms.values()].find((a) => a.label === 'Xq')!;
    // (no source needed: the group the label was given above, compared with itself)
    expect(placed.group).toBe('CC(C)C');
  });
});

describe('the CML save message', () => {
  it('says what a CML file keeps: no text boxes or arrows, which writeCmlFile leaves out', async () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    d.edit('Draw', () => {
      const a = d.addAtom(0, 0, 6), b = d.addAtom(14.4, 0, 8);
      d.addBond(a.id, b.id, 1);
      d.addCaption({ x: 0, y: 40, runs: [{ text: 'a note' }] });
    });
    expect(writeCmlFile(d).text).not.toContain('a note');
    const { exchangeKeeps } = await import('../src/workspace');
    const { CML } = await import('../src/io/files');
    const kept = exchangeKeeps(CML);
    expect(kept).not.toMatch(/text|arrow/);
    expect(kept).toContain('structures');
  });
});

describe('right-to-left text: the angle brackets U+2329 and U+232A', () => {
  it('pair with each other and with their canonical equivalents U+3008 and U+3009 (UAX #9 BD16), and are mirrored', () => {
    // (BidiBrackets.txt lists 2329/232A as a pair; UnicodeData.txt gives them the decompositions 3008/3009)
    expect(seen('שלום \u2329abc\u232A 12', true)).toBe('12 \u2329abc\u232A םולש');
    // (each mirrored to its own pair's other half: U+3009 seen as U+3008, U+2329 as U+232A)
    expect(seen('שלום \u2329abc\u3009 12', true)).toBe('12 \u3008abc\u232A םולש');
  });
});

describe('the ways a saved template with contracted labels is offered', () => {
  it('tells apart two turns whose labels stand for different groups (Atom.group kept in the template)', async () => {
    const { drawnSignature, distinctChoices } = await import('../src/chem/template-choices');
    // (two "R" labels at either end, one an isobutyl group and one a methyl group, as SMILES: textbook groups)
    const t = {
      id: 'own-r', name: 'R row', group: 'own', attach: 0,
      atoms: [[-1, 0, 'C', 0, 'R', { grp: 'CC(C)C*' }], [0, 0, 'C', 0], [1, 0, 'C', 0, 'R', { grp: 'C*' }]],
      bonds: [[0, 1, 1], [1, 2, 1]],
    } as never;
    const way = (angle: number) => ({ origin: { x: 50, y: 50 }, scale: 14, angle, mirror: false });
    expect(drawnSignature(t, way(0))).not.toBe(drawnSignature(t, way(Math.PI)));
    const choices = [0, Math.PI].map((a) => ({ pl: way(a), existing: new Map<number, number>() }));
    expect(distinctChoices(new Doc(), t, choices, false)).toHaveLength(2);
  });
  it('offers a template from a damaged settings file whose label group is not text, as placing reads it', async () => {
    const { drawnSignature, moleculeSignature } = await import('../src/chem/template-choices');
    const t = {
      id: 'own-bad', name: 'Bad', group: 'own', attach: 0,
      atoms: [[0, 0, 'C', 0], [1, 0, 'C', 0, 'R', { grp: { toString: null } }]],
      bonds: [[0, 1, 1]],
    } as never;
    const pl = { origin: { x: 50, y: 50 }, scale: 14, angle: 0, mirror: false };
    expect(() => drawnSignature(t, pl)).not.toThrow();
    expect(() => moleculeSignature(new Doc(), t, { pl, existing: new Map<number, number>() })).not.toThrow();
  });
});
