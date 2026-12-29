// @vitest-environment jsdom
//
// Chemistry files, and pictures and web pages kept in Office files (coordinators #2578): what a record, a structure or a page
// loses or gains by being read another way than it was written. Every file is made here.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { zlibSync } from 'fflate';
import { Doc, type Atom, type Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { molProps } from '../src/chem/props';
import { structureMolfile } from '../src/sheet/structure-doc';
import { sameMolecule } from '../src/io/same-molecule';
import { flatten3D, is3D, sdRecords } from '../src/io/molfile-3d';
import { pastedRecords } from '../src/io/sd-paste';
import { readSdf, sdfText } from '../src/io/sheet-files';
import { Workbook } from '../src/sheet/workbook';
import { browserVersionKey } from '../src/keep/version-handles';
import { chunkText } from '../src/io/alt-chunk';
import { drawingInPdf } from '../src/io/picture-drawing';
import { pngLookHash } from '../src/io/png-hash';
import { Package } from '../src/io/ooxml';
import { measuredReports } from '../src/library/saved-reports';
import { differentIsomers, leftOutStereo } from '../src/chem/left-out-stereo';
import { compoundsBySmiles, emptyLibrary } from '../src/library/library';
import { addStructures } from '../src/ui/compound-library';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** A V2000 molfile of atoms at x, y, z and bonds (from, to, order, stereo), counted from 1. */
const v2000 = (atoms: [number, number, number, string][], bonds: [number, number, number, number?][], code = '3D') => {
  const n = (v: number, w = 3) => String(v).padStart(w), f = (v: number) => v.toFixed(4).padStart(10);
  return ['made here', `  Example 0101260000${code}`, '', `${n(atoms.length)}${n(bonds.length)}  0  0  1  0  0  0  0  0999 V2000`,
    ...atoms.map(([x, y, z, el]) => `${f(x)}${f(y)}${f(z)} ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o, s = 0]) => `${n(a)}${n(b)}${n(o)}${n(s)}`), 'M  END', ''].join('\n');
};
/** Bromochlorofluoromethane at x, in space or flat with a wedge. */
const flatAtoms = (x: number): [number, number, number, string][] => [[x, 0, 0, 'C'], [x + 1, 0, 0, 'Br'], [x - 0.5, 0.87, 0, 'Cl'], [x - 0.5, -0.87, 0, 'F']];
const solidAtoms = (x: number): [number, number, number, string][] => [[x, 0, 0.3, 'C'], [x + 1, 0, -0.3, 'Br'], [x - 0.5, 0.87, -0.3, 'Cl'], [x - 0.5, -0.87, -0.3, 'F']];

describe('a molecule in space beside one drawn flat with a wedge', () => {
  const both = v2000([...solidAtoms(0), ...flatAtoms(6)], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [5, 6, 1, 1], [5, 7, 1], [5, 8, 1]]);
  it('is known to be 3-D, and said not to be laid out flat rather than losing its stereocenter with no word', async () => {
    expect(is3D(v2000(solidAtoms(0), [[1, 2, 1], [1, 3, 1], [1, 4, 1]]))).toBe(true);
    expect(is3D(both)).toBe(true);
    expect(await flatten3D(both, { flatten3D: async () => 'not asked' })).toEqual({ molblock: both, flattened: false, failed: true });
  });
  it('and a drawing with wedges, or two of them, is still flat', () => {
    expect(is3D(v2000(flatAtoms(0), [[1, 2, 1, 1], [1, 3, 1], [1, 4, 1]]))).toBe(false);
    expect(is3D(v2000([...flatAtoms(0), ...flatAtoms(6)], [[1, 2, 1, 1], [1, 3, 1], [1, 4, 1], [5, 6, 1, 6], [5, 7, 1], [5, 8, 1]]))).toBe(false);
  });
});

describe('cis and trans isomers whose ligands differ only in an isotope or a charge', () => {
  const X = [[-14, -14], [14, -14], [14, 14], [-14, 14]];
  // (platinum with four ligands of one atom, in order round it)
  const complex = (ligands: Partial<Atom>[], turn = 0): Contents => {
    const d = new Doc();
    d.begin('Draw');
    const add = (x: number, y: number, a: Partial<Atom>) => { const at = d.addAtom(x, y); d.updateAtom(at.id, a); return at.id; };
    const m = add(0, 0, { z: 78 });
    ligands.forEach((l, i) => { const [x, y] = X[i]; d.addBond(m, add(x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), l), 1, 'solid'); });
    d.commit();
    return JSON.parse(JSON.stringify({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] })) as Contents;
  };
  const smiles = (c: Contents): string => (molProps(RDKit, structureMolfile(c, ACS_1996).molblock!) as { smiles: string }).smiles;
  // IUPAC Red Book 2005, IR-9.3.3.3: like ligands next to each other (cis) or opposite (trans)
  it.each([['nitrogen-15', { z: 7 }, { z: 7, isotope: 15 }], ['an oxide', { z: 8 }, { z: 8, charge: -1 }]] as [string, Partial<Atom>, Partial<Atom>][])('%s', (_n, a, b) => {
    const cis = complex([a, a, b, b]), trans = complex([a, b, a, b]);
    expect(smiles(cis)).toBe(smiles(trans));
    expect(sameMolecule(cis, trans, smiles(cis))).toBe(false);
    expect(sameMolecule(cis, complex([a, a, b, b], 0.6), smiles(cis))).toBe(true);
  });
});

const ETHANOL = (() => { const d = new Doc(); d.begin('Draw'); const [a, b, c] = [d.addAtom(0, 0), d.addAtom(17, 10), d.addAtom(34, 0)]; d.updateAtom(c.id, { z: 8 }); d.addBond(a.id, b.id, 1, 'solid'); d.addBond(b.id, c.id, 1, 'solid'); d.commit(); return JSON.parse(JSON.stringify(d.contents())) as Contents; })();
/** A sheet of ethanol in each row, with these headers and cells beside it, saved as an SD file and opened again. */
const reopened = (heads: string[], rows: string[][]) => {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('Type', () => {
    ['Structure', ...heads].forEach((h, c) => s.setInput(0, c, h));
    rows.forEach((row, r) => { s.setStructure(r + 1, 0, ETHANOL); row.forEach((v, c) => { if (v) s.setInput(r + 1, c + 1, v); }); });
  });
  const text = sdfText(s, ACS_1996), back = readSdf(text, 'Sheet').book.sheets[0];
  return { text, cells: [heads, ...rows].map((row, r) => row.map((_, c) => back.shownText(r, c + 1))), cols: back.lastCol };
};

describe('SD files saved from a sheet and opened again', () => {
  it('a name of more than 80 characters comes back whole', () => {
    const long = `${'a long name '.repeat(9)}end`;
    const { text, cells, cols } = reopened(['Name', 'Yield'], [[long, '5'], ['ethanol', '7']]);
    expect(cells).toEqual([['Name', 'Yield'], [long, '5'], ['ethanol', '7']]);
    expect(cols).toBe(2);
    // (the title line keeps to the 80 characters CTfile Formats allows)
    expect(text.split('\n')[0]).toHaveLength(80);
  });
  it('so is one beside a column headed Full Name, or with a character of two places across the 80th, or starting $$$$', () => {
    const long = `${'a long name '.repeat(9)}end`;
    const rows = [[long, 'its own', '5'], ['ethanol', 'another', '7']];
    expect(reopened(['Name', 'Full Name', 'Yield'], rows).cells).toEqual([['Name', 'Full Name', 'Yield'], ...rows]);
    const wide = `${'x'.repeat(79)}\u{1d6fc}-form`, dollars = `$$$$${'x'.repeat(76)}`;
    const { cells, cols, text } = reopened(['Name', 'Yield'], [[wide, '5'], [dollars, '6'], [long, '7']]);
    expect([cells.map((r) => r[0]), cols]).toEqual([['Name', wide, dollars, long], 2]);
    expect(/[\ud800-\udbff](?![\udc00-\udfff])/.test(text)).toBe(false);
  });
  it('and one beside a column headed Full Name whose own names are cut the same', () => {
    const long = `${'a long name '.repeat(9)}end`, other = `${long}, purified`;
    expect(reopened(['Name', 'Full Name'], [[long, other], ['ethanol', '']]).cells).toEqual([['Name', 'Full Name'], [long, other], ['ethanol', '']]);
  });
  it('a value stays in its own one of two columns with the same header, the first empty', () => {
    const rows = [['a1', 'x', 'a2'], ['', 'y', 'b2'], ['c1', 'z', '']];
    expect(reopened(['A', 'B', 'A'], rows).cells.slice(1).map((r) => [r[0], r[1], r[2]].sort())).toEqual([['a1', 'a2', 'x'], ['', 'b2', 'y'], ['', 'c1', 'z']]);
    const { cells } = reopened(['A', 'A'], [['a1', 'a2'], ['', 'b2'], ['c1', '']]);
    expect(cells).toEqual([['A', 'A'], ['a1', 'a2'], ['', 'b2'], ['c1', '']]);
  });
  it('an SD file with old Mac line ends (CR alone) is read to its last record', () => {
    const { text } = reopened(['Name'], [['one'], ['two'], ['three']]);
    const mac = text.replace(/\n/g, '\r');
    expect(sdRecords(mac)).toHaveLength(3);
    expect(sdRecords(mac).map((r) => r.split('\r')[0])).toEqual(['one', 'two', 'three']);
    expect(pastedRecords(mac)).toMatchObject({ skipped: 0, more: 0 });
    expect(pastedRecords(mac).records).toHaveLength(3);
  });
});

describe('Version History where the browser refuses to store a file’s key', () => {
  const handle = (folder: string) => ({ name: 'results.cdxml', folder, isSameEntry: async (o: { folder: string }) => o.folder === folder }) as never;
  it.each(['put', 'all'])('two files of one name never share a history (%s fails)', async (what) => {
    const kept = [{ key: 'browser:results.cdxml', handle: handle('A') }];
    const no = async () => { throw new Error('refused'); };
    const store = { all: async () => kept, put: async () => {}, [what]: no } as never;
    const b = handle('B'), key = await browserVersionKey(b, 'results.cdxml', store);
    expect(key).not.toBe('browser:results.cdxml');
    // (the same one for as long as the page is open)
    expect(await browserVersionKey(b, 'results.cdxml', store)).toBe(key);
  });
  it('and one refusal that passes leaves the versions where they are found after the page is closed', async () => {
    const kept = [{ key: 'browser:results.cdxml', handle: handle('A') }];
    let refuse = true;
    const store = { all: async () => { if (refuse) throw new Error('refused'); return kept; }, put: async (key: string, h: never) => { kept.push({ key, handle: h }); } } as never;
    const b = handle('B'), key = await browserVersionKey(b, 'results.cdxml', store);
    expect(await browserVersionKey(b, 'results.cdxml', store, true)).toBe(key);
    refuse = false;
    expect(await browserVersionKey(b, 'results.cdxml', store)).toBe(key);
    // (another handle to the same file, as the browser gives after the page is opened again)
    expect(await browserVersionKey(handle('B'), 'results.cdxml', store)).toBe(key);
  });
  it('and looking lists none that may be another’s', async () => {
    const no = async () => { throw new Error('refused'); };
    expect(await browserVersionKey(handle('C'), 'results.cdxml', { all: no, put: no } as never, true)).toBeNull();
  });
});

describe('a web page in one file (MHTML) embedded in a Word file', () => {
  it('keeps the text after its boundary’s letters inside a line', () => {
    // (a boundary is a line of its own: RFC 2046, 5.1.1)
    const page = '<html><body><p>The mark --part is text here.</p><p>After it.</p></body></html>';
    const mht = `MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="part"\r\n\r\n--part\r\nContent-Type: text/html; charset="utf-8"\r\n\r\n${page}\r\n--part--\r\n`;
    const got = chunkText(new TextEncoder().encode(mht), () => { throw new Error('no Word file'); }, () => {});
    expect(got?.runs.map((r) => r.text).join('')).toContain('After it.');
  });
});

describe('a drawing attached to a PDF', () => {
  const CDXML = '<?xml version="1.0"?><!DOCTYPE CDXML SYSTEM "x"><CDXML><page><fragment><n id="1" p="0 0"/></fragment></page></CDXML>';
  /** A PDF with the drawing attached, its names written as given. */
  const pdf = (ef: string, filter: string) => {
    const packed = zlibSync(new TextEncoder().encode(CDXML)), latin = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
    const objects = ['<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(a.cdxml) 3 0 R] >> >> >>', '<< /Type /Pages /Kids [] /Count 0 >>', `<< /Type /Filespec /F (a.cdxml) /${ef} << /F 4 0 R >> >>`, `<< /Type /EmbeddedFile /Filter /${filter} /Length ${packed.length} >>\nstream\n${latin(packed)}\nendstream`];
    let out = '%PDF-1.7\n';
    const at = objects.map((o, i) => { const here = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return here; });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Uint8Array.from(out, (c) => c.charCodeAt(0));
  };
  // (a name may have any letter as # and its code in hex: ISO 32000-1, 7.3.5)
  it.each([['EF', 'FlateDecode'], ['E#46', 'FlateDecode'], ['EF', 'Fl#61teDecode']])('is found where its names are written /%s and /%s', (ef, filter) => {
    expect(drawingInPdf(pdf(ef, filter))).toBe(CDXML);
  });
});

describe('the look of a PNG that marks one shade or color as clear', () => {
  /** A 16 by 16 PNG, its left half of the color marked clear (black) and its right half white, or all white. */
  const png = (type: 0 | 2, clear: boolean) => {
    const ch = type ? 3 : 1, raw = new Uint8Array(16 * (16 * ch + 1)).map((_, i) => { const x = i % (16 * ch + 1); return x === 0 || x > 8 * ch ? (x === 0 ? 0 : 255) : 0; });
    const chunk = (name: string, data: Uint8Array) => { const out = new Uint8Array(12 + data.length); new DataView(out.buffer).setUint32(0, data.length); out.set([...name].map((c) => c.charCodeAt(0)), 4); out.set(data, 8); return out; };
    const head = new Uint8Array(13), dv = new DataView(head.buffer);
    dv.setUint32(0, 16); dv.setUint32(4, 16); head.set([8, type, 0, 0, 0], 8);
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), ...(clear ? [chunk('tRNS', new Uint8Array(2 * ch))] : []), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array(0))];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };
  // (the PNG specification, 11.3.2.1 tRNS: pixels of that shade are fully clear, so the page shows through)
  it.each([0, 2] as const)('color type %s', (type) => {
    expect(pngLookHash(png(type, true))).not.toBe(pngLookHash(png(type, false)));
  });
});

describe('measured NMR reports kept with a compound that is in the library twice', () => {
  it('are found with either entry', () => {
    const lib = addStructures(emptyLibrary(), [{ molfile: '', smiles: 'CCO', formula: '', mw: 0, label: '1' }], '', 1).lib;
    const one = lib.compounds[0], report = (text: string, saved: number) => ({ id: `s${saved}`, kind: 'measured', text, saved }) as never;
    const twice = { ...lib, compounds: [{ ...one, spectra: [report('older', 1)] }, { ...one, id: 'other', spectra: [report('newer', 2)] }] };
    expect(measuredReports({ now: twice, unreadWhy: '' }, 'CCO')).toEqual(['newer', 'older']);
  });
});

describe('compounds of the library with one SMILES, looked up with a drawing that shows no isomer', () => {
  it('do not lend it the data of two isomers as one compound\'s', () => {
    // cis- and trans-diamminedichloroplatinum(II) (IUPAC Red Book 2005, IR-9.3.3.3)
    const plat = (els: string[]) => v2000([[0, 0, 0, 'Pt'], [0, 1.5, 0, els[0]], [1.5, 0, 0, els[1]], [0, -1.5, 0, els[2]], [-1.5, 0, 0, els[3]]], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1]], '2D');
    const smiles = 'N[Pt](N)(Cl)Cl', one = addStructures(emptyLibrary(), [{ molfile: '', smiles, formula: '', mw: 0, label: '1' }], '', 1).lib;
    const compounds = ['', plat(['N', 'N', 'Cl', 'Cl']), plat(['N', 'Cl', 'N', 'Cl'])].map((molfile, i) => ({ ...one.compounds[0], id: `c${i}`, molfile }));
    const lib = { ...one, compounds };
    expect(compoundsBySmiles(lib, smiles).map((c) => c.id)).toEqual(['c0']);
    expect(compoundsBySmiles(lib, smiles, compounds[1].molfile).map((c) => c.id)).toContain('c1');
    expect(compoundsBySmiles(lib, smiles, compounds[1].molfile).map((c) => c.id)).not.toContain('c2');
    expect(compoundsBySmiles({ ...lib, compounds: compounds.slice(0, 2) }, smiles).map((c) => c.id)).toEqual(['c0', 'c1']);
  });
});

describe('which of cis and trans a platinum complex is drawn as', () => {
  // no source needed: only whether the two drawings are told apart is asked (cis and trans: IUPAC Red Book 2005, IR-9.3.3.3)
  type A = [number, number, number, string];
  const PLACES = [[0, 1.5], [1.5, 0], [0, -1.5], [-1.5, 0]];
  /** Platinum with these ligands in order round it: Cl, or a donor atom with two groups farther out, bonded to it by `order` and given `more`. */
  const complex = (ligands: string[], donor: string, group: string, order: [number, number], charge = '') => {
    const atoms: A[] = [[0, 0, 0, 'Pt']], bonds: [number, number, number][] = [], charged: string[] = [];
    ligands.forEach((l, i) => {
      const [x, y] = PLACES[i];
      atoms.push([x, y, 0, l === 'Cl' ? 'Cl' : donor]);
      const at = atoms.length;
      bonds.push([1, at, 1]);
      if (l === 'Cl') return;
      [1, -1].forEach((side, k) => { atoms.push([x * 1.7 + side * y * 0.6, y * 1.7 + side * x * 0.6, 0, k ? group : 'C']); bonds.push([at, atoms.length, order[k]]); });
      if (charge) { atoms.push([x * 2, y * 2, 0, 'C']); bonds.push([at, atoms.length, 1]); charged.push(`${String(at).padStart(4)}   1`, `${String(at + 2).padStart(4)}  -1`); }
    });
    const mol = v2000(atoms, bonds, '2D');
    return charged.length ? mol.replace('M  END', `M  CHG${String(charged.length).padStart(3)}${charged.join('')}\nM  END`) : mol;
  };
  it('a sulfoxide drawn S⁺–O⁻', () => {
    const cis = leftOutStereo(complex(['L', 'L', 'Cl', 'Cl'], 'S', 'O', [1, 1], 'yes')), trans = leftOutStereo(complex(['L', 'Cl', 'L', 'Cl'], 'S', 'O', [1, 1], 'yes'));
    expect([cis, trans]).not.toContain('');
    expect(differentIsomers(cis, trans)).toBe(true);
  });
  it('a sulfur with two aromatic bonds of its own', () => {
    const cis = leftOutStereo(complex(['L', 'L', 'Cl', 'Cl'], 'S', 'C', [4, 4])), trans = leftOutStereo(complex(['L', 'Cl', 'L', 'Cl'], 'S', 'C', [4, 4]));
    expect([cis, trans]).not.toContain('');
    expect(differentIsomers(cis, trans)).toBe(true);
  });
});

describe('a workbook with a link of its own in very many cells', () => {
  it('relates them in time that grows with their number, each once', () => {
    const p = new Package(), from = 'xl/worksheets/sheet1.xml', t0 = performance.now();
    const ids = Array.from({ length: 60000 }, (_, i) => p.relate(from, 'link', `https://example.com/${i}`, true));
    expect(new Set(ids).size).toBe(60000);
    expect(p.relate(from, 'link', 'https://example.com/7', true)).toBe(ids[7]);
    expect(performance.now() - t0).toBeLessThan(2500);
  });
});
