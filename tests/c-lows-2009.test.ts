// @vitest-environment jsdom
//
// Coordinators #2009, #2021, #2070 and #2072: ions typed with another sign, salts of two metal ions, ions beside a metal,
// text beside a box in a scheme, and headings, long words and long headers in Document mode.
// Structures are compared by the chemistry engine (RDKit) with a SMILES written out by hand from the formula; the page
// layouts are worked out from the page's own size and the letters' fixed width (no source needed).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay, type ParaStyle, type TextRun } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { oneBondSmiles } from '../src/chem/expand';
import { countSaltElectrons } from '../src/chem/electrons';
import { captionSpecies, readSpecies, speciesFormula } from '../src/chem/species';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { plainMeasure, schemeItems } from '../src/chem/reaction';
import { shapesRound, textBeside } from '../src/chem/scheme-shapes';
import { newDocument, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocObject, type DocText, type Float, type HeaderFooter } from '../src/document/document';
import { layoutText } from '../src/text/layout';
import { DocLayouter, type DocLayout } from '../src/document/doc-layout';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string | null => {
  const m = RDKit.get_mol(s);
  if (!m) return null;
  const out = m.get_smiles();
  m.delete();
  return out;
};
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
/** A label, on its own or joined to an Fe2+ by `bond`. */
function label(text: string, charge = 0, bond?: BondDisplay) {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => {
    id = doc.addAtom(0, 0, 6, { label: text, ...(charge ? { charge } : {}) }).id;
    if (bond) doc.addBond(doc.addAtom(40, 0, 26, { charge: 2 }).id, id, 1, bond);
  });
  return { doc, id, atom: doc.atoms.get(id)! };
}
const unread = (text: string, charge = 0) => { const { doc, atom } = label(text, charge); return atomWarnings(doc, atom).some((w) => w.includes("can't be read")); };

describe('a cluster or hydride typed with another sign', () => {
  // (ReH9 2−, PtH4 2−, Bi5 3+ and Pb9 4−: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed.)
  it.each(['ReH92⁻', 'ReH92 -', 'ReH92 –', 'ReH92^-', 'PtH42⁻', 'PtH42 −', 'Bi53⁺', 'Bi53 +', 'Bi53 ⁺', 'ReH92 ⁻', 'Bi95⁺', 'Pb94 -'])('%s is left unread, with a warning', (text) => {
    expect(unread(text)).toBe(true);
    expect(readSpecies(text)).toBeNull();
  });

  it('still reads a metal or complex with one digit or a charge set apart', () => {
    expect(readSpecies('Fe3+')!.charge).toBe(3);
    expect(readSpecies('Fe(CN)6 3−')!.charge).toBe(-3);
    // (dimercury(2+), and the clusters Al13⁻ and Au25⁻, that many atoms with one charge)
    expect(readSpecies('Hg22⁺')!.charge).toBe(2);
    for (const [text, q] of [['Al13⁻', -1], ['Au25 −', -1]] as const) expect([readSpecies(text)?.charge, unread(text)], text).toEqual([q, false]);
  });
});

describe('a salt of two metal ions with a charge of its own', () => {
  // (tris(oxalato)diferrate(II), the anion of the layered [Fe2(C2O4)3]2− networks; formulas are textbook)
  const OX = '[O-]C(=O)C(=O)[O-]', SULFATE = '[O-]S(=O)(=O)[O-]';
  it.each([
    ['Fe2(C2O4)32-', 0, `[Fe+2].[Fe+2].${OX}.${OX}.${OX}`], ['[Fe2(C2O4)3]2-', 0, `[Fe+2].[Fe+2].${OX}.${OX}.${OX}`],
    ['Mn2(SO4)32-', 0, `[Mn+2].[Mn+2].${SULFATE}.${SULFATE}.${SULFATE}`], ['Fe2(SO4)3', -2, `[Fe+2].[Fe+2].${SULFATE}.${SULFATE}.${SULFATE}`],
    ['Fe2(C2O4)3', -1, `[Fe+2].[Fe+3].${OX}.${OX}.${OX}`], ['Fe2(C2O4)3', 0, `[Fe+3].[Fe+3].${OX}.${OX}.${OX}`],
  ])('reads %s (%i) as its ions', (text, charge, smiles) => {
    const { doc, atom } = label(text, charge);
    expect(engine(doc)).toBe(canon(smiles));
    expect(atomWarnings(doc, atom)).toEqual([]);
  });

  it('reads it in a text box too', () => {
    const sp = readSpecies('Fe2(C2O4)32-')!;
    expect([speciesFormula(sp), sp.charge]).toEqual(['C6Fe2O12 2−', -2]);
  });

  it('says so of a charge the metal cannot have', () => {
    for (const text of ['Al2(SO4)32+', 'Al2(SO4)33-', 'Zn2(CO3)32+']) { expect(unread(text), text).toBe(true); expect(readSpecies(text), text).toBeNull(); }
    expect(unread('Al2(SO4)3', 2)).toBe(true);
  });

  it('keeps a complex with a bond between its metals as it was', () => {
    // (tetrasulfatodimolybdate(II) and tetracarbonatodichromate(II), with a quadruple Mo–Mo or Cr–Cr bond: Greenwood and Earnshaw, ch. 23)
    for (const text of ['Mo2(SO4)44-', 'Cr2(CO3)44-']) expect(engine(label(text).doc)!.split('.'), text).toHaveLength(1);
  });

  it('knows the charge of each anion a label can have in brackets, as the list of ions has it', () => {
    for (const [name, q] of Object.entries({ SO4: 2, SO3: 2, S2O3: 2, S2O8: 2, CO3: 2, C2O4: 2, CrO4: 2, Cr2O7: 2, SeO4: 2, MoO4: 2, WO4: 2, HPO4: 2, PO4: 3, AsO4: 3, P2O7: 4, SiO4: 4 })) {
      expect(readSpecies(`${name} ${q}-`)?.charge, name).toBe(-q);
      // (three of the anion with two Al3+ have the charge 6 − 3q; one more or less is no aluminum ion)
      expect(unread(`Al2(${name})3`, 6 - 3 * q || 1), name).toBe(6 - 3 * q === 0);
    }
  });
});

describe('an ion beside a metal ion, on an ionic or hydrogen bond', () => {
  const IONS: [string, number, string][] = [
    // (textbook oxoanions)
    ['SO4', -2, '[O-]S(=O)(=O)[O-]'], ['NO3', -1, '[O-][N+](=O)[O-]'], ['CO3', -2, '[O-]C(=O)[O-]'], ['C2O4', -2, '[O-]C(=O)C(=O)[O-]'], ['PO4', -3, '[O-]P(=O)([O-])[O-]'],
  ];
  it.each(IONS)('reads %s %i as on its own', (text, charge, smiles) => {
    for (const bond of ['ionic', 'hydrogen'] as const) {
      const { doc, id, atom } = label(text, charge, bond);
      expect(engine(doc)).toBe(canon(`[Fe+2].${smiles}`));
      expect(atomWarnings(doc, atom)).toEqual([]);
      const tip = labelTip(text, labelTipBonds(doc, atom), undefined, undefined, charge)!;
      expect(canon(tip.smiles)).toBe(canon(smiles));
      expect(canon(oneBondSmiles(doc, doc.atoms.get(id)!)!)).toBe(canon(smiles));
      if (bond === 'ionic') expect(countSaltElectrons(doc, doc.atoms.keys()).map((c) => [c.oxidation, c.dn])).toEqual([[2, 6]]);
    }
  });

  it('reads one with its charge typed so too, with any minus sign, in files as in the drawing', () => {
    for (const text of ['SO42-', 'SO42–', 'SO4 2−', 'SO4²⁻']) for (const bond of ['ionic', 'hydrogen'] as const) {
      const { doc, atom } = label(text, 0, bond), sulfate = canon('[Fe+2].[O-]S(=O)(=O)[O-]'); // (textbook)
      expect([engine(doc), engine(readCdxml(writeCdxml(doc)).doc)], text).toEqual([sulfate, sulfate]);
      expect(atomWarnings(doc, atom), text).toEqual([]);
    }
    // (superoxide, table IX of the IUPAC Red Book 2005; and a neutral NO there takes the hydrogen it did)
    // (O2- itself is an oxide: the maintainer's decision, #1753)
    const { doc, atom } = label('O2⁻', 0, 'ionic');
    expect(engine(doc)).toBe(canon('[Fe+2].[O][O-]'));
    expect(canon(oneBondSmiles(doc, atom)!)).toBe(canon('[O][O-]'));
  });

  it('keeps it in a ChemDraw XML file', () => {
    const { doc } = label('SO4', -2, 'ionic');
    const back = readCdxml(writeCdxml(doc)).doc;
    // (no source needed: the sulfate drawn above, read back)
    expect(engine(back)).toBe(canon('[Fe+2].[O-]S(=O)(=O)[O-]'));
  });
});

describe('an ion on its own typed with a raised charge or an en dash', () => {
  it('is the same ion in a ChemDraw XML file', () => {
    // (textbook ions)
    for (const text of ['SO4²⁻', 'SO42–', 'CO3²⁻', 'PO43–', 'SO42⁻', 'SO4²-', 'PO43⁻', 'Fe2(C2O4)32⁻']) {
      const doc = new Doc();
      doc.bulk(() => { doc.addAtom(0, 0, 16, { label: text }); });
      const back = readCdxml(writeCdxml(doc)).doc;
      expect(engine(back), text).toBe(engine(doc));
      expect(engine(doc), text).not.toMatch(/\*/);
      const beside = label(text, 0, 'ionic').doc;
      expect(engine(readCdxml(writeCdxml(beside)).doc), text).toBe(engine(beside));
    }
  });
  it('is read with only its sign raised as with all of it so', () => {
    // (sulfate and phosphate; two Fe2+ with three oxalates; and superoxide and the Al13 cluster, whose digits count atoms)
    for (const [text, q] of [['SO42⁻', -2], ['PO43⁻', -3], ['Fe2(C2O4)32⁻', -2], ['[Fe(CN)6]3⁻', -3], ['O2⁻', -1], ['Al13⁻', -1], ['NO3⁻', -1], ['BF4⁻', -1], ['NH4⁺', 1]] as const) expect(readSpecies(text)?.charge, text).toBe(q);
  });
  it('gives a metal its electron count beside it', () => {
    // (iron(II) has six d electrons)
    for (const text of ['SO42-', 'SO4²⁻', 'SO42⁻', 'SO42–']) {
      const { doc, atom } = label(text, 0, 'ionic');
      expect(countSaltElectrons(doc, [...doc.atoms.keys()]).map((c) => c.dn), text).toEqual([6]);
      expect(labelTip(text, labelTipBonds(doc, atom), undefined, undefined, 0), text).not.toBeNull();
    }
  });
  it('is not made another ion where its charge is wrong', () => {
    // (phosphate is 3−, PO4(3−), IUPAC Red Book 2005, Table IX: PO4 2− has no structure, in a file either)
    const { doc, atom } = label('PO42−');
    expect(atomWarnings(doc, atom)).not.toEqual([]);
    expect(engine(readCdxml(writeCdxml(doc)).doc)).not.toBe(canon('[O-]P(=O)([O-])[O-]'));
  });
});

describe('a text box with a number before its ion', () => {
  const read = (text: string, chem?: boolean) => {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = doc.addCaption({ x: 0, y: 0, runs: [{ text }], justify: 'left', ...(chem !== undefined ? { chem } : {}) }).id; });
    const sp = captionSpecies(doc, doc.captions.get(id)!);
    return sp && [speciesFormula(sp), sp.charge];
  };
  it('counts that many of the ion', () => {
    expect(read('2 Cl−')).toEqual(['Cl2 2−', -2]);
    expect(read('2Cl-')).toEqual(['Cl2 2−', -2]);
    expect(read('3 Na+')).toEqual(['Na3 3+', 3]);
    expect(read('2 NO3−')).toEqual(['N2O6 2−', -2]);
  });

  it('leaves other text as text', () => {
    for (const text of ['2 H2O', '2 h', '1 Cl−', '12 Cl−', '2C+', '2a−', '2 BF4', '3 Å']) expect(read(text), text).toBeNull();
    expect(read('2 Cl−', false)).toBeNull();
  });
});

describe('text beside a box in a scheme', () => {
  function beside(text: string, x: number, y: number, other: { x: number; y: number }) {
    const doc = new Doc(), ids: number[] = [];
    let words = 0;
    const ethane = (px: number, py: number) => { const a = doc.addAtom(px - 7, py, 6), b = doc.addAtom(px + 7, py, 6); doc.addBond(a.id, b.id, 1); return a.id; };
    doc.edit('Draw', () => {
      ethane(7, 0);
      doc.addArrow({ tail: { x: 30, y: 0 }, head: { x: 90, y: 0 }, kind: 'reaction', sweep: 0 } as never);
      ids.push(ethane(127, 9));
      doc.addShape({ kind: 'rect', x1: 114, y1: -6, x2: 140, y2: 24 });
      ethane(other.x, other.y);
      words = doc.addCaption({ x, y, runs: [{ text }], justify: 'left' }).id;
    });
    const m = plainMeasure(doc), items = schemeItems(doc, m);
    return [...textBeside(doc, items, shapesRound(doc, items))].some(([ref, l]) => ref === `a${ids[0]}` && l.includes(words));
  }

  it('leaves a long name nearer another structure where it is', () => {
    expect(beside('cyclohexane', 145, 12, { x: 400, y: 200 })).toBe(true);
    expect(beside('cyclohexane', 147, 12, { x: 165, y: 0 })).toBe(false);
  });

  it('takes a ‡ or a charge at its corner, also under another structure', () => {
    for (const text of ['‡', '2+', '−', '++', '−−', '+2', '−2']) expect(beside(text, 142, -1, { x: 150, y: -25 }), text).toBe(true);
    expect(beside('2', 142, -1, { x: 150, y: -25 })).toBe(false);
  });
});

const measure = (t: string, size: number) => t.length * size * 0.5;
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const picture = (w: number, h: number, extra: object = {}): DocObject => ({ kind: 'picture', data: PIC, mime: 'image/png', w, h, ...extra }) as never;

/** A paragraph: its text (`#5` in it stands for object 5) and its settings. */
type P = [string, Partial<ParaStyle>?];
const many = (n: number, extra: Partial<ParaStyle> = {}): P[] => Array.from({ length: n }, () => ['line', extra]);
const PLAIN = { spaceBefore: 0, spaceAfter: 0, line: 1 };

function textOf(d: DocText, ps: P[]): { runs: TextRun[]; paras: ParaStyle[] } {
  const s = d.styles.Normal, look = runStyleOf(s);
  const runs: TextRun[] = [];
  ps.forEach(([text], i) => {
    for (const part of text.split(/(#\d+)/)) {
      if (/^#\d+$/.test(part)) runs.push({ ...look, text: OBJECT_CHAR, obj: Number(part.slice(1)) });
      else if (part) runs.push({ ...look, text: part });
    }
    if (i < ps.length - 1) runs.push({ ...look, text: '\n' });
  });
  return { runs, paras: ps.map(([, extra]) => ({ ...paraFromStyle(s, {}), ...PLAIN, ...extra })) };
}

/** A document 240 points wide between its margins, 300 high, with no space between paragraphs. */
function docOf(ps: P[], objects: Record<number, DocObject> = {}, page: Partial<DocText['page']> = {}): DocText {
  const d = newDocument();
  return { ...d, ...textOf(d, ps), objects, page: { ...d.page, w: 340, h: 400, left: 50, right: 50, top: 50, bottom: 50, header: 20, footer: 20, ...page } };
}
const note = (text: string, end = false): DocObject => ({ kind: 'note', runs: [{ text }], ...(end ? { end: true } : {}) }) as DocObject;
/** A table of one column, each row a cell's text. */
const table = (rows: string[]): DocObject => {
  const d = newDocument();
  return { kind: 'table', table: { cols: [200], rows: rows.map((r) => [{ runs: textOf(d, [[r]]).runs, paras: [{ ...PLAIN }] }]) } } as never;
};
const pageOf = (lay: DocLayout, para: number) => lay.paraTops[para].page;
const pagesOf = (lay: DocLayout, para: number) => lay.text.lines.flatMap((l, i) => (l.para === para ? [lay.pages.findIndex((p) => i >= p.first && i < p.end)] : []));
const PAGE_LINES = (() => layouter().layout(docOf(many(100))).pages[0].end)();
const float = (extra: Partial<Float>): Float => ({ x: 0, y: 0, wrap: 'square', ...extra }) as Float;

/** Pages with headings and pictures, notes and space of many sizes, always the same ones. */
function pages(count: number, seen: (doc: DocText, above: number, heads: number, alone: DocText) => void): void {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648), ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  for (let k = 0; k < count; k++) {
    const objects: Record<number, DocObject> = {};
    let id = 1;
    const one = (own: Partial<ParaStyle>): P => {
      const e: Partial<ParaStyle> = { ...own };
      let text = words(ri(1, 14));
      if (rnd() < 0.4) { objects[id] = note(words(ri(3, 60))); text += `#${id++}`; }
      if (rnd() < 0.5) e.spaceBefore = ri(0, 60);
      if (rnd() < 0.3) e.spaceAfter = ri(0, 30);
      if (rnd() < 0.5) { objects[id] = picture(ri(40, 200), ri(20, 150), { float: float({ x: ri(0, 1) * 100, y: ri(0, 30), wrap: rnd() < 0.5 ? 'square' : 'topBottom' }) }); text = `#${id++}${text}`; }
      if (rnd() < 0.2) e.keepLines = true;
      return [text, e];
    };
    const heads = Array.from({ length: ri(1, 3) }, () => one({ keepNext: true })), group = [...heads, one({})], above = ri(3, PAGE_LINES + 3);
    seen(docOf([...many(above), ...group, ['e']], objects), above, heads.length, docOf([['x'], [group[0][0], { ...group[0][1], pageBreak: true }], ...group.slice(1), ['e']], objects));
  }
}

describe('Keep with Next beside a floating picture, a footnote or space', () => {
  /** The pages of the headings' lines and of the first line after them. */
  const kept = (lay: DocLayout, at: number, heads: number) => new Set([...Array.from({ length: heads }, (_, i) => pagesOf(lay, at + i)).flat(), pagesOf(lay, at + heads)[0]]);
  it('keeps the headings on the page of the text after them, wherever one page can hold them', () => {
    let checked = 0;
    pages(1200, (doc, above, heads, alone) => {
      if (kept(layouter().layout(alone), 1, heads).size > 1) return;
      checked++;
      expect(kept(layouter().layout(doc), above, heads).size, JSON.stringify(doc.paras.slice(above))).toBe(1);
    });
    expect(checked).toBeGreaterThan(700);
  }, 30000);

  it('does so too in a text that ends with a section in columns or on a shorter page', () => {
    for (const page of [{ cols: 2 }, { h: 160 }]) {
      let checked = 0;
      pages(300, (doc, above, heads, alone) => {
        if (kept(layouter().layout(alone), 1, heads).size > 1) return;
        checked++;
        const last = doc.paras.length - 1, paras = doc.paras.map((p, i) => (i === last ? { ...p, section: { kind: 'nextPage' as const, page: { ...doc.page, ...page } } } : p));
        expect(kept(layouter().layout({ ...doc, paras }), above, heads).size, JSON.stringify(doc.paras.slice(above))).toBe(1);
      });
      expect(checked).toBeGreaterThan(150);
    }
  }, 30000);

  it('does so too in columns: a heading whose picture takes the text after it to the next column goes there with it', () => {
    const heading = `#1${words(14)}`, objects = { 1: picture(92, 76, { float: float({ x: 100, y: 4, wrap: 'topBottom' }) }) };
    const lay = layouter().layout(docOf([...many(14), [heading, { keepNext: true, keepLines: true }], ['word', { spaceBefore: 52 }], ...many(150)], objects, { cols: 2, w: 616 }));
    const at = (para: number) => lay.text.lines.flatMap((l, i) => (l.para === para ? [`${lay.pages.findIndex((p) => i >= p.first && i < p.end)} ${l.band?.[0]}`] : []));
    expect(new Set([...at(14), ...at(15)])).toEqual(new Set(['0 326']));
  });

  it('leaves a heading over a section of two columns on the same page where it is', () => {
    const start = newDocument(), section = { kind: 'continuous', page: { ...start.page, w: 616, h: 400, left: 40, right: 40, top: 40, bottom: 40, cols: 2 }, hf: start.hf } as never;
    const objects = { 1: picture(60, 60, { float: float({ x: 0, y: 0 }) }) };
    const t = docOf([...many(5), ['#1Heading', { keepNext: true }], ['word', { section }], ...many(3)], objects, { w: 616 });
    const l = layouter(), once = vi.spyOn(l as unknown as { layoutOnce: () => DocLayout }, 'layoutOnce'), lay = l.layout(t);
    expect(lay.text.lines.some((x) => x.band)).toBe(true);
    expect(pagesOf(lay, 5)).toEqual(pagesOf(lay, 0));
    expect(once).toHaveBeenCalledTimes(1);
  });

  it('leaves a long heading whose last lines are with the text after it as it was', () => {
    const lay = layouter().layout(docOf([[`${words(23)}#1`], [`#2${words(29)}`, { keepNext: true }], [words(23)], [words(28)]], { 1: note(words(22)), 2: picture(180, 160, { float: float({ x: 0, y: 1, wrap: 'topBottom' }) }) }));
    expect(lay.pages).toHaveLength(2);
    const heading = pagesOf(lay, 1);
    expect(heading[heading.length - 1]).toBe(pagesOf(lay, 2)[0]);
  });

  it('keeps a heading with the subheading below it that a picture floats from', () => {
    const lay = layouter().layout(docOf([[words(15), { keepNext: true }], [`#1${words(15)}#2`, { keepNext: true, spaceBefore: 37 }], [`${words(2)}#3`]], { 1: picture(127, 127, { float: float({ x: 0, y: 33 }) }), 2: note(words(18)), 3: note(words(29)) }));
    expect(new Set([0, 1, 2].flatMap((p) => pagesOf(lay, p)))).toEqual(new Set([0]));
  });

  it('lays a page out no more than once where nothing can bring a heading to its text', () => {
    const l = layouter(), once = vi.spyOn(l as unknown as { layoutOnce: () => DocLayout }, 'layoutOnce');
    // (a picture almost as tall as the page floats from the text: no room for the heading above it)
    l.layout(docOf([...many(40), ['Heading', { keepNext: true, spaceBefore: 12 }], [`#1${words(5)}`], ...many(40)], { 1: picture(100, 290, { float: float({}) }) }));
    expect(once).toHaveBeenCalledTimes(1);
  });
});

describe('a word longer than the line', () => {
  const long = 'x'.repeat(70);
  const inside = (lay: { lines: { x: number; width: number; start: number; end: number }[] }, x2: number) => { for (const l of lay.lines) expect(l.x + l.width).toBeLessThanOrEqual(x2 + 0.01); return lay.lines.length; };
  it('goes on on the next line in the text, beside a picture and in a header', () => {
    expect(inside(layouter().layout(docOf([[long]])).text, 290)).toBe(2);
    const objects = { 5: picture(100, 60, { float: float({}) }) };
    const d = docOf([[`#5${long}`]], objects), body = layouter().layout(d).text;
    expect(inside(body, 290)).toBe(4);
    // (from the first line on, beside the picture)
    expect(body.lines[0].width).toBeGreaterThan(100);
    const t = docOf([['line']], objects);
    const lay = layouter().layout({ ...t, hf: { ...t.hf, numbers: 'none', bodies: { header: textOf(t, [[`#5${long}`]]) } } as HeaderFooter });
    expect(inside(lay.hfs[0].whole, 290)).toBe(4);
  });

  it('starts on a line of its own after other words, and keeps a letter with its accent', () => {
    const lay = layouter().layout(docOf([[`ab ${long}`]])).text;
    expect(lay.lines.map((l) => l.start)).toEqual([0, 3, lay.lines[2].start]);
    const accents = layouter().layout(docOf([['e\u0301'.repeat(60)]])).text;
    expect(accents.lines.length).toBeGreaterThan(1);
    for (const l of accents.lines) expect(l.start % 2).toBe(0);
  });

  it('hyphenates one once, not again for each line it is cut to', () => {
    let asked = 0;
    const points = () => { asked++; return []; };
    const lay = layoutText({ runs: [{ text: 'K'.repeat(2000) }], justify: 'left', wrap: 240, boxes: true, hyphenate: { points, zone: 0, limit: 0, caps: true } }, 10, measure);
    expect(lay.lines.length).toBeGreaterThan(30);
    expect(asked).toBeLessThan(3);
  });

  it('is quick for a very long one', () => {
    const t0 = performance.now();
    expect(layouter().layout(docOf([['y'.repeat(200000)]])).text.lines.length).toBeGreaterThan(4000);
    expect(performance.now() - t0).toBeLessThan(4000);
  });
});

describe('many sections with long headers of their own', () => {
  it('lays each paragraph out without writing its header out', () => {
    const t = docOf([]), header = textOf(t, [[words(3)]]);
    let read = 0;
    const runs = new Proxy(header.runs, { get: (o, k, r) => { if (k === 'toJSON') read++; return Reflect.get(o, k, r) as unknown; } });
    const doc = docOf(many(30, { section: { kind: 'nextPage', hf: { ...t.hf, bodies: { header: { ...header, runs } } } } } as never));
    layouter().layout(doc);
    // (once for the header on each page, laid out by itself, and none for the page's own text)
    expect(read).toBeLessThanOrEqual(0);
  });
});
