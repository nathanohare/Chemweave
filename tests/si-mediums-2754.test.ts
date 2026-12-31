// @vitest-environment jsdom
//
// SI Projects: values, styles, pictures and a shared project's history that were lost or ignored (coordinators #2754).
import { describe, expect, it } from 'vitest';
import { documentPictureSvgToShare } from '../src/io/clipboard';
import { DocBuilder } from '../src/io/doc-build';
import type { DocText } from '../src/document/document';
import { dataUrl } from '../src/render/images';
import { compileSi } from '../src/si/compile-doc';
import { MemoryFolder } from '../src/si/folder';
import { checkAgainstSi, linkTypedIds, renumberPlan, type SiView } from '../src/si/manuscript';
import { HISTORY_FILE, hashOf } from '../src/si/merge/items';
import { SI_STYLES_FILE, styleLooksJson } from '../src/si/si-styles';
import { newCompound, newPlan, parseData, parseRf } from '../src/si/si-import';
import type { PdfPages } from '../src/si/si-import-pdf';
import { pdfSpectra } from '../src/si/si-import-spectra';
import { WorkingCopy } from '../src/si/share/working';
import { openProject } from './review-batch06-helpers';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('a shared project after a crash', () => {
  it('has the replaced files its history names, under the names the history gives them', async () => {
    const kept = new Map<string, Uint8Array>();
    const store = { list: async () => [...kept.keys()], read: async (n: string) => kept.get(n) ?? null, write: async (n: string, b: Uint8Array) => { kept.set(n, b); }, remove: async (n: string) => { kept.delete(n); } };
    const o = { changes: () => 0 }, folder = new MemoryFolder('copy'), old = enc('a picture that was replaced'), name = `chemweave-history/files/${hashOf(old)}`;
    const history = new Map([[HISTORY_FILE, enc(JSON.stringify({ version: 1, blob: hashOf(old) }))], [name, old]]);
    await new WorkingCopy(folder, store, store, 'someone', o).remember(history);
    const left = await WorkingCopy.left(folder, store, store, o);
    expect([...left!.history.keys()].sort()).toEqual([...history.keys()].sort());
    expect(left!.history.get(name)).toEqual(old);
  });
});

describe('Project Settings, Styles', () => {
  const host = { contentsOf: () => null, sizeOf: () => null, facts: async (m: string[]) => m.map(() => null) } as never;
  const looksOf = async (looks: Parameters<typeof styleLooksJson>[0]) => {
    const { f, p } = await openProject();
    f.files.set(SI_STYLES_FILE, enc(styleLooksJson(looks)));
    const { doc } = await compileSi(p, host);
    // each paragraph's style and the sizes and weights of its text
    const out = new Map<string, Set<string>>();
    let para = 0;
    for (const r of doc.runs) for (const [i, part] of r.text.split('\n').entries()) {
      if (i) para++;
      if (!part.trim() || r.obj !== undefined) continue;
      const id = doc.paras[para]?.style ?? '';
      if (/^SI(?:Compound|TocHeading)/.test(id)) out.set(id.replace(/\d$/, ''), (out.get(id.replace(/\d$/, '')) ?? new Set()).add(`${r.size} ${!!r.bold} ${r.italic ? 'italic' : ''}`.trim()));
    }
    return Object.fromEntries([...out].map(([k, v]) => [k, [...v]]));
  };
  it('Compound Title and Contents Heading print as they are set', async () => {
    const plain = await looksOf({});
    expect(plain.SICompound.every((x) => x.startsWith('11 true'))).toBe(true);
    expect(plain.SITocHeading).toEqual(['13 true']);
    const set = await looksOf({ SICompound: { size: 20, bold: false }, SITocHeading: { size: 18, bold: false } });
    expect(set.SICompound.every((x) => x.startsWith('20 false'))).toBe(true);
    expect(set.SITocHeading).toEqual(['18 false']);
  });
});

describe('Import SI', () => {
  const rotation = (text: string) => { const c = newCompound('1', 'x'); parseData(text, c); return c.values.rotation; };
  it('reads a rotation\'s solvent after "in"', () => {
    for (const inside of ['c 1.0 in CHCl3', 'c = 1.0 in CHCl3', 'c 1.0 g/100 mL in CHCl3', 'c 1.0; CHCl3', 'c 1.0, CHCl3']) expect(rotation(`[α]D20 +12.5 (${inside}).`), inside).toMatchObject({ value: '+12.5', c: '1.0', solvent: 'CHCl3' });
    expect(rotation('[α]D20 +12.5 (c 1.0, 1,2-dichloroethane).')).toMatchObject({ solvent: '1,2-dichloroethane' });
  });
  it('takes nothing else in a rotation\'s brackets for its solvent, and keeps it as unread text', () => {
    for (const inside of ['c 1.0, CHCl3; 25 °C', 'c 1.0, CHCl3; 589 nm', 'c 1.0; CHCl3; 20 °C', 'c 1.0, in CHCl3', 'c 1.0 g/100 mL in CHCl3', 'c 1.0 in CHCl3, 20 °C']) expect(rotation(`[α]D +12.5 (${inside}).`), inside).toMatchObject({ value: '+12.5', c: '1.0', solvent: 'CHCl3' });
    for (const said of ['99% ee', 'lit. +13.0', '98:2 er', 'for the (S)-enantiomer']) {
      const c = newCompound('1', 'x');
      parseData(`[α]D20 +12.5 (c 1.0, CHCl3; ${said}).`, c);
      expect(c.values.rotation, said).toMatchObject({ solvent: 'CHCl3' });
      expect(JSON.stringify([c.unrecognised, c.values.ee ?? '']), said).toContain(said);
    }
    expect(rotation('[α]D20 +12.5 (c 1.0 in CH2Cl2 for 96% ee).')).toMatchObject({ solvent: 'CH2Cl2' });
  });
  it('reads an Rf\'s stain after a semicolon', () => {
    expect(parseRf('Rf = 0.35 (20% EtOAc/hexanes; UV)')).toEqual({ value: '0.35', eluent: '20% EtOAc/hexanes', visualization: 'UV' });
    expect(parseRf('Rf = 0.35 (20% EtOAc/hexanes, KMnO4)')).toEqual({ value: '0.35', eluent: '20% EtOAc/hexanes', visualization: 'KMnO4' });
  });
  it('cuts a spectrum that is a picture out whole, however short its page\'s text is', async () => {
    const cuts: number[][] = [], span = { text: '2a 1H NMR', x0: 72, x1: 130, y0: 30, y1: 42, base: 40, size: 10, bold: false, italic: false, font: '' };
    const pdf = { spans: async () => [span], size: async () => [612, 792], cut: async (_n: number, box: number[]) => { cuts.push(box); return { data: new Uint8Array([1]), ext: '.png' }; } } as unknown as PdfPages;
    await pdfSpectra(pdf, { ...newPlan(), compounds: [newCompound('2a', '')] }, [1]);
    expect(cuts).toHaveLength(1);
    expect(cuts[0][0]).toBeLessThan(20);
    expect(cuts[0][2]).toBeGreaterThan(590);
  });
});

describe('Manuscript Check and Renumber SI', () => {
  it('read the compound numbers of a text box', () => {
    const b = new DocBuilder();
    b.text('A figure. ', {});
    b.object({ kind: 'textbox', runs: [{ text: 'Alcohol ' }, { text: '9z', bold: true }], w: 100, float: { wrap: 'square', x: 0, y: 0 } } as never, {});
    b.endPara({});
    const t: DocText = b.finish({});
    const view: SiView = { title: 'SI', targets: [{ key: 'k', kind: 'compound', label: '2a', caption: '', mark: '' }], pages: new Map(), data: new Map([['k', {}]]) };
    const at = Number(Object.keys(t.objects)[0]), box = t.objects[at] as Extract<DocText['objects'][number], { kind: 'textbox' }>;
    // (a number field in the box, linked to an SI compound, that shows `text`)
    const linked = (key: string, text: string) => ({ ...t, objects: { ...t.objects, [at]: { ...box, runs: [{ text: '\uFFFC', obj: 90, bold: true }] }, 90: { kind: 'si', what: 'id', key, text } } }) as unknown as DocText;
    expect(checkAgainstSi(t, view).some((f) => f.id === '9z' && f.si === 'not in the SI')).toBe(true);
    expect(renumberPlan(linked('k', '1a'), view)).toEqual([{ key: 'k', from: '2a', to: '1a' }]);
  });
  const view: SiView = { title: 'SI', targets: [{ key: 'k', kind: 'compound', label: '2a', caption: '', mark: '' }], pages: new Map(), data: new Map([['k', {}]]) };
  it('leave the volumes of references in notes and text boxes alone', () => {
    const b = new DocBuilder();
    b.text('A sentence.', {});
    b.object({ kind: 'note', runs: [{ text: 'Chem. Commun., 2019, ' }, { text: '55', bold: true }, { text: ', 1234.' }] } as never, {});
    b.endPara({});
    b.text('References', {});
    b.endPara({});
    b.object({ kind: 'textbox', runs: [{ text: '12', bold: true }], w: 100, float: { wrap: 'square', x: 0, y: 0 } } as never, {});
    b.endPara({});
    const t = b.finish({});
    expect(checkAgainstSi(t, view)).toEqual([]);
    expect(linkTypedIds(t, view).made).toBe(0);
  });
  it('are made fields with those of the text, so Renumber SI finds one number', () => {
    const b = new DocBuilder();
    b.text('Alcohol ', {});
    b.text('2a', { bold: true });
    b.object({ kind: 'textbox', runs: [{ text: 'See ' }, { text: '2a', bold: true }], w: 100, float: { wrap: 'square', x: 0, y: 0 } } as never, {});
    b.endPara({});
    const { t, made } = linkTypedIds(b.finish({}), view);
    expect(made).toBe(2);
    expect(checkAgainstSi(t, view).map((f) => f.id)).toEqual(['1a']);
    expect(renumberPlan(t, view)).toEqual([{ key: 'k', from: '2a', to: '1a' }]);
  });
});

describe('Copy as SVG of an EMF picture in a document', () => {
  it('holds a picture other programs can show, or says it was left out', async () => {
    // (MS-EMF: a header for 1000 by 500 pixels, a line from 0, 0 to 900, 400, and the end)
    const ints = (...v: number[]): Uint8Array => new Uint8Array(new Int32Array(v).buffer);
    const emf = new Uint8Array([ints(1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000), ints(27, 16, 0, 0), ints(54, 16, 900, 400), ints(14, 20, 0, 16, 20)].flatMap((x) => [...x]));
    const got = await documentPictureSvgToShare({ kind: 'picture', src: dataUrl(emf, 'image/x-emf'), w: 100, h: 50 });
    expect(got!.missed).toBe(0);
    expect(got!.svg).toMatch(/^<svg [^>]*width="100pt" height="50pt"/);
    expect(got!.svg).not.toContain('x-emf');
    expect(await documentPictureSvgToShare({ kind: 'picture', src: dataUrl(new Uint8Array([1, 2, 3]), 'image/x-emf'), w: 100, h: 50 })).toEqual({ svg: '', missed: 1 });
  });
});
