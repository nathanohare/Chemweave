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
    expect(decodeURIComponent(url.slice(url.indexOf(',') + 1))).toBe(svg.replace('\uD800', '\uFFFD'));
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
});
