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

describe('a near-total crop made a PNG', () => {
  it('keeps at least one pixel inside the picture, not one just past its edge', async () => {
    const { cropPixels } = await import('../src/render/images');
    // (100 pixels wide, 99.6% cut from the left and 0.3% from the right: 0.1% kept, as cropKeeps allows)
    const px = cropPixels(100, 100, { l: 0.996, t: 0, r: 0.003, b: 0 });
    expect(px.sx + px.w).toBeLessThanOrEqual(100);
    expect(px.w).toBeGreaterThanOrEqual(1);
    expect(px.sx).toBe(99);
    // (an ordinary crop is as before)
    expect(cropPixels(200, 100, { l: 0.25, t: 0.1, r: 0.25, b: 0.1 })).toEqual({ sx: 50, sy: 10, w: 100, h: 80 });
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
