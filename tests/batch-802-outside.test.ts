// @vitest-environment jsdom
// Coordinators batch #802: fixes for the outside review of its pull request.
// - Molfile syntax: BIOVIA CTfile Formats (2020); bond stereo 3 is "cis or trans (either)".
// - Expected molecules from their names (IUPAC 2013 recommendations): 1-chloro-2-fluoroethane FCCCl;
//   2-methylbut-2-ene CC=C(C)C, whose double bond has no E or Z (two methyls on one end).
// - CDX SDK, Bond_Order: ChemDraw's orders include 2.5.
// Drawings and files are made up here in code; molfiles are read with RDKit (an independent reader).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { adoptSaved } from '../src/io/document-file';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canon = (text: string): string => { const m = RDKit.get_mol(text); try { return m.get_smiles(); } finally { m.delete(); } };
const L = 30;
const cdxml = (body: string, more = '') => `<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.40" LabelSize="10"><page id="9"><fragment id="8">${body}</fragment>${more}</page></CDXML>`;

describe('CDXML saved in place after Undo and another paste', () => {
  it('the second paste\'s bracketed group is written', () => {
    const { doc } = readCdxml(cdxml('<n id="1" p="100 100"/><n id="2" p="120 100"/><b id="3" B="1" E="2"/>', '<bracketedgroup id="20" BracketedObjectIDs="1 2"/>'));
    const [a1, a2] = [...doc.atoms.keys()];
    doc.edit('Paste', () => doc.addKept([{ xml: '<bracketedgroup id="7" BracketedObjectIDs="5"/>', refs: { 5: `a${a1}` } }]));
    adoptSaved(doc, writeCdxml(doc));
    doc.undo();
    doc.edit('Paste', () => doc.addKept([{ xml: '<bracketedgroup id="8" BracketedObjectIDs="6"/>', refs: { 6: `a${a2}` } }]));
    expect(doc.kept).toHaveLength(2);
    // (the file's own, the first paste's as saved, and this one)
    expect(writeCdxml(doc).match(/<bracketedgroup/g)).toHaveLength(3);
  });
});

describe('CDXML: a bond of order 2.5 made triple, then double', () => {
  it('is saved as a double bond', () => {
    const { doc } = readCdxml(cdxml('<n id="1" p="100 100"/><n id="2" p="120 100"/><b id="3" B="1" E="2" Order="2.5"/>'));
    const [b] = [...doc.bonds.values()];
    expect(b.order).toBe(2);
    doc.edit('Triple', () => doc.updateBond(b.id, { order: 3 }));
    doc.edit('Double', () => doc.updateBond(b.id, { order: 2 }));
    const out = writeCdxml(doc);
    expect(out).not.toMatch(/Order="2\.5"/);
    expect(out).toMatch(/<b [^>]*Order="2"/);
  });
});

describe('CDXML: a table whose cells the file lists out of order', () => {
  it('keeps each picture in its own cell when the table is edited', () => {
    const page = (x: number, y: number, inner: string) => `<page BoundingBox="${x} ${y} ${x + 50} ${y + 15}">${inner}<border LineWidth="0" Side="left"/></page>`;
    const words = (t: string) => `<t p="4 10"><s font="3" size="10" face="0">${t}</s></t>`;
    // (the right-hand cell, with the picture, listed first)
    const x = `<?xml version="1.0"?><CDXML LineWidth="0.6" CaptionSize="10"><fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><page>
      <table BoundingBox="100 100 200 115">${page(150, 100, `${words('picture')}<embeddedobject id="77" BoundingBox="155 102 165 112"/>`)}${page(100, 100, words('entry'))}</table></page></CDXML>`;
    const { doc } = readCdxml(x);
    const s = [...doc.shapes.values()].find((v) => v.table)!;
    const table = structuredClone(s.table!);
    table.rows[0][0].runs = [{ text: 'run' }];
    doc.edit('Edit Table', () => doc.updateShape(s.id, { table }));
    const out = new DOMParser().parseFromString(writeCdxml(doc), 'application/xml');
    const cell = out.getElementsByTagName('embeddedobject')[0]?.parentElement;
    expect(cell?.getAttribute('BoundingBox')?.split(/\s+/).map(Number)[0]).toBeCloseTo(150);
  });
});

describe('molfile: a label with its group kept from the file, bonded at two atoms', () => {
  it('F-CH2CH2-Cl with the group CC: the Cl goes to the carbon its bond meets', () => {
    const d = new Doc();
    d.bulk(() => {
      const f = d.addAtom(0, 0, 9), c = d.addAtom(L, 0, 6), cl = d.addAtom(2 * L, 0, 17);
      d.updateAtom(c.id, { label: 'CH2CH2', group: 'CC' });
      d.addBond(f.id, c.id);
      d.addBond(c.id, cl.id, 1, 'solid', { beginAttach: 3 });
    });
    expect(canon(toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock)).toBe(canon('FCCCl'));
  });
});

describe('molfile: a double bond inside a label with two of the same group on one end', () => {
  it('CH=CMe2 written as CH=C(CH3)2 on a carbon is a plain double bond, not "either"', () => {
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(L, 0, 6); d.updateAtom(b.id, { label: 'CH=C(CH3)2' }); d.addBond(a.id, b.id); });
    const mb = toMolfile(d, new Set(d.atoms.keys())).molblock;
    expect(canon(mb)).toBe(canon('CC=C(C)C'));
    expect(mb).not.toMatch(/^ +\d+ +\d+ +2 +3$/m);
    // (CH=CHCH3 still is: its ends differ)
    const e = new Doc();
    e.bulk(() => { const a = e.addAtom(0, 0, 6), b = e.addAtom(L, 0, 6); e.updateAtom(b.id, { label: 'CH=CHCH3' }); e.addBond(a.id, b.id); });
    expect(toMolfile(e, new Set(e.atoms.keys())).molblock).toMatch(/^ +\d+ +\d+ +2 +3$/m);
  });
});
