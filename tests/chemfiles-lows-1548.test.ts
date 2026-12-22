// @vitest-environment jsdom
//
// Chemistry files and damaged files (coordinators batches #1520, #1548 and #1549). Every file is
// built here; the chemistry is textbook chemistry.

import { describe, it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { ACS_1996 } from '../src/style';
import { Doc, type Shape } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readRxnFile, sceneToDoc, writeRxnFile, writeSdfFile } from '../src/io/chem-formats';
import { cfbPeek, cfbStreams, writeCfb } from '../src/io/cfb';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf } from '../src/document/document';
import { itemsToEmf, withDrawing } from '../src/render/emf';
import { emfToSvg } from '../src/render/emf-read';
import { VecPath } from '../src/render/vector';
import { dataUrl } from '../src/render/images';
import { readGridName, STILL } from '../src/io/xlsx-relocate';
import { readDocx as readManuscript } from '../src/si/ms-read';
import { readSiDocx } from '../src/si/si-import-read';
import { tableOf } from '../src/si/si-import-text';
import { analyse } from '../src/si/si-import';
import { applyPlan } from '../src/si/si-import-apply';
import { SiProject } from '../src/si/project';
import { MemoryFolder } from '../src/si/folder';
import { ENERGY_DEFAULTS, ENERGY_PRESETS, putEnergy, type EnergyData } from '../src/design/energy';
import { POINTS } from '../src/editor/arrange';
import { pickDrawings } from '../src/ui/import-pick';
import { openReview } from '../src/ui/import-review';
import type { ReadResult } from '../src/recognise/reader';
import type { Checked } from '../src/recognise/check';

const cat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const u32 = (...v: number[]): Uint8Array => {
  const b = new DataView(new ArrayBuffer(v.length * 4));
  v.forEach((x, i) => b.setUint32(i * 4, x >>> 0, true));
  return new Uint8Array(b.buffer);
};

describe('Import Structures from PDF', () => {
  const ticks = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
  /** Two pictures, the first one's own reading on this computer slow, so the second can be asked for by hand meanwhile. */
  const review = (alt: () => Promise<ReadResult>) => {
    HTMLCanvasElement.prototype.getContext = (() => ({ putImageData() {} })) as never;
    (globalThis as { ImageData?: unknown }).ImageData ??= class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    let release: () => void = () => undefined;
    const slow = new Promise<void>((r) => { release = r; });
    const readHere: number[] = [];
    openReview({
      title: 'Import Structures', note: '', tickDoubtful: true,
      found: [1, 2].map((width) => ({ where: `p${width}`, pixels: { width, height: 1, data: new Uint8ClampedArray(4 * width) } as never })),
      read: async (p) => { readHere.push(p.width); if (p.width === 1) await slow; return { kind: 'smiles', smiles: 'C', note: '', ms: 0 }; },
      alt: { name: 'the AI model', read: alt, sends: true },
      check: async (r: ReadResult) => {
        const doc = new Doc();
        doc.edit('b', () => doc.addAtom(0, 0));
        return { doc, smiles: r.kind === 'smiles' ? r.smiles : '?', problems: [], molblock: null } as Checked;
      },
      typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
      place: () => undefined,
    });
    const d = [...document.querySelectorAll('dialog.import-review')].at(-1)!;
    const second = d.querySelectorAll('.import-row')[1];
    return { release, readHere, box: second.querySelector<HTMLInputElement>('.import-smiles')!, ask: [...second.querySelectorAll('button')].find((b) => /^Read with/.test(b.textContent ?? ''))! };
  };

  it('says what the page picker is for behind the "i" beside its title, not on a line of its own', () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    void pickDrawings({ title: 'T', note: 'Click a drawing to check it.', pages: [], found: [], readers: [{ value: 'ai', label: 'AI' }] });
    const d = [...document.querySelectorAll('dialog.import-pick')].at(-1)!;
    expect(d.querySelector('h2 .info-icon')?.getAttribute('aria-label')).toBe('Click a drawing to check it.');
    expect([...d.querySelectorAll('p')].map((p) => p.textContent)).not.toContain('Click a drawing to check it.');
    d.remove();
  });

  it('leaves a picture alone while the reading asked for by hand is still running', async () => {
    let answer: (r: ReadResult) => void = () => undefined;
    const r = review(() => new Promise((ok) => { answer = ok; }));
    await ticks();
    r.ask.click();
    r.release();
    await ticks();
    answer({ kind: 'smiles', smiles: 'CCO', note: '', ms: 0 });
    await ticks();
    // (ethanol, the reading asked for; not the reader's own on this computer)
    expect(r.box.value).toBe('CCO');
    expect(r.readHere).toEqual([1]);
  });

  it('still reads it on this computer when the reading asked for fails', async () => {
    let fail: (e: Error) => void = () => undefined;
    const r = review(() => new Promise((_, no) => { fail = no; }));
    await ticks();
    r.ask.click();
    r.release();
    await ticks();
    fail(new Error('offline'));
    await ticks();
    expect(r.box.value).toBe('C');
    expect(r.readHere).toEqual([1, 2]);
  });
});

describe('a charged N2 or O2 ligand label in a CDXML file', () => {
  /** The label on palladium by a dative bond, and the orders of the bonds in its own fragment that join two atoms of the element. */
  const inner = (label: string, charge: number) => {
    const d = new Doc();
    d.edit('Draw', () => {
      const pd = d.addAtom(0, 0, 46).id, lab = d.addAtom(30, 0, 6, { label, ...(charge ? { charge } : {}) }).id;
      d.addBond(lab, pd, 1, 'dative');
    });
    const xml = new DOMParser().parseFromString(writeCdxml(d, { name: 't.cdxml' }), 'text/xml');
    const f = xml.querySelector('n > fragment')!;
    const z = label[0] === 'O' ? '8' : '7';
    const same = new Set([...f.querySelectorAll('n')].filter((n) => n.getAttribute('Element') === z).map((n) => n.id || n.getAttribute('id')));
    return {
      orders: [...f.querySelectorAll('b')].filter((b) => same.has(b.getAttribute('B')) && same.has(b.getAttribute('E'))).map((b) => Number(b.getAttribute('Order') ?? 1)),
      atoms: [...f.querySelectorAll('n')].filter((n) => n.getAttribute('Element') === z).map((n) => [Number(n.getAttribute('Charge') ?? 0), n.getAttribute('Radical') ?? '', n.getAttribute('NumHydrogens')]),
    };
  };
  it('is written with its charge, unpaired electron and no hydrogens, not as hydrazine or hydrogen peroxide', () => {
    // (superoxide, dioxide(1−), and peroxide, dioxide(2−): IUPAC Red Book 2005, table IX)
    expect(inner('O2', -1)).toEqual({ orders: [1], atoms: [[-1, '', '0'], [0, 'Doublet', '0']] });
    expect(inner('O2', -2)).toEqual({ orders: [1], atoms: [[-1, '', '0'], [-1, '', '0']] });
    expect(inner('N2', -2)).toEqual({ orders: [2], atoms: [[-1, '', '0'], [-1, '', '0']] });
    expect(inner('N2', 1)).toEqual({ orders: [3], atoms: [[0, '', '0'], [1, 'Doublet', '0']] });
  });
  it('reads back as the same label and charge, and a charge changed after that is written anew', () => {
    const d = new Doc();
    d.edit('Draw', () => { d.addBond(d.addAtom(30, 0, 6, { label: 'O2', charge: -1 }).id, d.addAtom(0, 0, 46).id, 1, 'dative'); });
    const back = readCdxml(writeCdxml(d, { name: 't.cdxml' })).doc;
    const lab = [...back.atoms.values()].find((a) => a.label)!;
    expect([lab.label, lab.charge]).toEqual(['O2', -1]);
    back.edit('Charge', () => { back.updateAtom(lab.id, { charge: -2 }); });
    const xml = writeCdxml(back, { name: 't.cdxml' });
    const frag = xml.slice(xml.indexOf('<fragment', xml.indexOf('<fragment') + 1));
    expect(frag.match(/Charge="-1"/g)).toHaveLength(2);
    expect(xml).not.toContain('Doublet');
  });
  it('is the same species in a MOL file', () => {
    const d = new Doc();
    d.edit('Draw', () => { d.addBond(d.addAtom(30, 0, 6, { label: 'O2', charge: -1 }).id, d.addAtom(0, 0, 46).id, 1, 'dative'); });
    const sdf = writeSdfFile(d).text;
    expect(sdf).toMatch(/ O [^\n]*CHG=-1/);
    expect(sdf).toMatch(/ O [^\n]*RAD=2/);
  });
  it('and without a charge is still O=O and N≡N', () => {
    expect(inner('O2', 0).orders).toEqual([2]);
    expect(inner('N2', 0).orders).toEqual([3]);
  });
});

describe('a level of theory typed over in ChemDraw', () => {
  const edited = () => {
    const d = new Doc();
    const data = { ...ENERGY_DEFAULTS, ...structuredClone(ENERGY_PRESETS[0].data), w: 200, h: 150, theory: 'B3LYP/6-31G', theoryAuto: true } as EnergyData;
    data.paths[0].points[0].theory = 'B3LYP/6-31G';
    d.edit('E', () => { putEnergy(d, POINTS, data, { x: 0, y: 0 }); });
    const xml = writeCdxml(d, { name: 't.cdxml' });
    const now = xml.replace(/>B3LYP\/6-31G</, '>PBE0/def2-SVP<');
    expect(now).not.toBe(xml);
    const doc = readCdxml(now).doc;
    return [...doc.shapes.values()].find((s: Shape) => s.energy)!.energy!;
  };
  it('is the person\'s own, which a later import leaves', () => {
    expect(edited().theory).toBe('PBE0/def2-SVP');
    expect(edited().theoryAuto).toBeUndefined();
  });
  it('leaves what each species\' own file was calculated with', () => {
    expect(edited().paths[0].points[0].theory).toBe('B3LYP/6-31G');
  });
});

// Methanol, CH3OH, as a V3000 connection table (BIOVIA CTfile Formats), and one with no atoms.
const METHANOL = ['M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 C 0 0 0 0', 'M  V30 2 O 1.299 0.75 0 0', 'M  V30 END ATOM',
  'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 END BOND', 'M  V30 END CTAB'].join('\n');
const NOTHING = 'M  V30 BEGIN CTAB\nM  V30 COUNTS 0 0 0 0 0\nM  V30 END CTAB';
const rxn = (reactants: string[], counts: string) => `$RXN V3000\n\n  test\n\nM  V30 COUNTS ${counts}\nM  V30 BEGIN REACTANT\n${reactants.join('\n')}\nM  V30 END REACTANT\nM  V30 BEGIN PRODUCT\n${METHANOL}\nM  V30 END PRODUCT\nM  END\n`;

describe('RXN files', () => {
  it('names only the unreadable labels of the reaction it holds', () => {
    const d = sceneToDoc(readRxnFile(rxn([METHANOL], '1 1'))!, ACS_1996).doc;
    // (a structure drawn far below the reaction, its label one no program reads)
    d.edit('Beside', () => { d.addBond(d.addAtom(0, 600).id, d.addAtom(14, 600, 6, { label: 'Linker-A' }).id); });
    expect(writeRxnFile(d).unknown).toEqual([]);
    // (an SD file holds every structure: there it is named)
    expect(writeSdfFile(d).unknown).toEqual(['Linker-A']);
  });
  it('opens a V3000 one with an empty structure among its molecules', () => {
    const got = readRxnFile(rxn([METHANOL, NOTHING], '2 1'));
    expect(got?.mols.map((m) => m.role)).toEqual(['reactant', 'product']);
  });
  it('still refuses one with fewer molecules than its counts line names', () => {
    expect(readRxnFile(rxn([METHANOL], '2 1'))).toBeNull();
  });
});

describe('a compound file whose streams share one long chain', () => {
  /** `n` streams, each entry pointing at the first one's sectors with its own size when `share`. */
  const file = (n: number, size: number, share: boolean): Uint8Array => {
    const b = writeCfb(Array.from({ length: n }, (_, i): [string, Uint8Array] => [`S${i}`, new Uint8Array(i ? 4096 : size).fill(65)]));
    if (!share) return b;
    // the directory's stream entries ([MS-CFB] 2.6.1: type at 66, start sector at 116, size at 120)
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const dir = (dv.getUint32(0x30, true) + 1) * 512;
    const at = Array.from({ length: n + 1 }, (_, i) => dir + 128 * i).filter((o) => b[o + 66] === 2);
    const first = at.find((o) => dv.getUint32(o + 120, true) === size)!;
    for (const o of at) { dv.setUint32(o + 116, dv.getUint32(first + 116, true), true); dv.setUint32(o + 120, size, true); }
    return b;
  };
  it('is refused, rather than copied into many times its own size', () => {
    const b = file(40, 400_000, true);
    expect(() => cfbStreams(b)).toThrow(/^This file is damaged: its contents are longer than the file\.$/);
  });
  it('and quickly when that chain is all past the file\'s end', () => {
    // (a file of 4096-byte sectors whose sector table chains sectors that are not in the file, and a
    // directory of streams that all start there: walked to the end for each, it took seconds)
    const S = 4096, FATS = 40, DIRS = 4, per = S / 4;
    const b = new Uint8Array((1 + FATS + DIRS) * S), dv = new DataView(b.buffer);
    b.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    dv.setUint16(0x1e, 12, true); dv.setUint16(0x20, 6, true);
    dv.setUint32(0x30, FATS, true); dv.setUint32(0x38, 4096, true); dv.setUint32(0x3c, 0xfffffffe, true); dv.setUint32(0x44, 0xfffffffe, true);
    for (let i = 0; i < 109; i++) dv.setUint32(0x4c + 4 * i, i < FATS ? i : 0xffffffff, true);
    for (let i = 0; i < FATS * per; i++) dv.setUint32(S + 4 * i, i >= FATS && i < FATS + DIRS - 1 ? i + 1 : i < FATS + DIRS ? 0xfffffffe : i + 1, true);
    for (let i = 0; i < DIRS * S / 128; i++) {
      const at = (1 + FATS) * S + 128 * i;
      dv.setUint16(at, 65 + (i % 26), true); dv.setUint16(at + 2, 200 + i, true); dv.setUint16(at + 64, 6, true);
      b[at + 66] = i ? 2 : 5;
      for (const o of [68, 72, 76]) dv.setUint32(at + o, 0xffffffff, true);
      dv.setUint32(at + 116, FATS + DIRS, true); dv.setUint32(at + 120, 0x7fffffff, true);
    }
    const t = performance.now();
    expect([...cfbStreams(b).values()].every((s) => !s.length)).toBe(true);
    expect(performance.now() - t).toBeLessThan(500);
  });
  it('reads a sound one, and a look at a stream\'s start is not longer than the stream', () => {
    expect([...cfbStreams(file(40, 400_000, false)).values()].map((s) => s.length).sort((a, b) => b - a).slice(0, 2)).toEqual([400_000, 4096]);
    expect(cfbPeek(file(2, 5000, false), { S1: 9000 }).get('S1')!.length).toBe(4096);
  });
});

describe('a Word file with a picture whose drawing is damaged', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
  it('opens, the picture kept as a picture', async () => {
    const p = new VecPath();
    p.moveTo(10, 10); p.lineTo(40, 10);
    const emf = withDrawing(itemsToEmf([{ kind: 'path', segs: p.segs, stroke: { color: '#000000', width: 0.6, cap: 'round', join: 'round' } }], { x1: 0, y1: 0, x2: 60, y2: 20 }), 'not a drawing <');
    const d = newDocument();
    d.objects = { 1: { kind: 'picture', src: dataUrl(emf, 'image/x-emf'), w: 60, h: 20, px: { w: 80, h: 27 } } };
    d.runs = [objectRun(1, runStyleOf(d.styles.Normal))];
    d.paras = [paraFromStyle(d.styles.Normal, {})];
    const { doc } = await readDocx(await writeDocx(d, deps), { cdxml: (text) => readCdxml(text).doc.contents(), drawingSize: () => ({ w: 75, h: 20 }) });
    expect(Object.values(doc.objects).map((o) => o.kind)).toEqual(['picture']);
  });
});

describe('the hidden name that says where a workbook\'s cells were', () => {
  it('is split in one pass, however long a damaged file makes it', () => {
    const grid = { cols: [0], rows: [4] };
    const t = performance.now();
    expect(readGridName(','.repeat(80_000), grid as never)).toBe(STILL);
    // (looking to the end at each comma took seconds; one pass takes a few milliseconds)
    expect(performance.now() - t).toBeLessThan(1000);
  });
  it('still keeps a comma inside a quoted sheet name', () => {
    const m = readGridName("'Run 1, it''s A'!$B:$B,'Run 1, it''s A'!$7:$7", { cols: [0], rows: [4] } as never);
    expect(m.colListed?.(0)).toBe(1);
    expect(m.rowListed?.(4)).toBe(6);
  });
});

describe('metafiles inside metafiles', () => {
  /** An EMF+ record ([MS-EMFPLUS] 2.3): type, flags, size, data size, then its data (padded to 4 bytes). */
  const rec = (type: number, flags: number, d: Uint8Array) => cat(new Uint8Array([type & 255, type >> 8, flags & 255, flags >> 8]), u32(12 + Math.ceil(d.length / 4) * 4, d.length), d, new Uint8Array((4 - (d.length % 4)) % 4));
  const f = (...v: number[]) => new Uint8Array(new Float32Array(v).buffer);
  /** A 1000 × 500 pixel EMF whose only drawing is an EMF+ picture object, drawn once. */
  const holding = (image: Uint8Array): Uint8Array => {
    const plus = cat(rec(0x4008, 0x0501, image), rec(0x401a, 1, cat(u32(0, 2), f(0, 0, 2, 1, 0, 0, 1000, 500))), rec(0x4002, 0, new Uint8Array(0)));
    return cat(u32(1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000),
      u32(70, 16 + plus.length, 4 + plus.length, 0x2b464d45), plus, u32(14, 20, 0, 16, 20));
  };
  const nested = (deep: number): Uint8Array => {
    // (a 2 × 1 pixel 32-bit ARGB bitmap, inside `deep` metafiles)
    let b = holding(cat(u32(0xdbc01002, 1, 2, 1, 8, 0x0026200a, 0), new Uint8Array([0, 0, 255, 255, 255, 0, 0, 255])));
    for (let i = 0; i < deep; i++) b = holding(cat(u32(0xdbc01002, 2, 3, b.length), b));
    return b;
  };
  it('are drawn a few deep, and no deeper', () => {
    for (const deep of [0, 1, 3]) expect(emfToSvg(nested(deep))?.svg, String(deep)).toContain('<image');
    expect(emfToSvg(nested(12))).toBeNull();
  });
});

describe('a Word table cell that says it spans a huge number of columns', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  // (large enough to show, small enough that reading it unheld does not take the test's memory)
  const SPAN = 200_000;
  const cell = (text: string, span = '') => `<w:tc><w:tcPr>${span}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
  const word = zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:tbl><w:tr>${cell('Entry', `<w:gridSpan w:val="${SPAN}"/>`)}${cell('Yield')}</w:tr></w:tbl><w:p/></w:body></w:document>`),
  });
  it('counts as the 63 a Word table can have in Import SI', () => {
    const r = readSiDocx('made.docx', word);
    expect(r.paras.filter((p) => p.cell).map((p) => p.cell!.slice(2, 4))).toEqual([[0, 63], [63, 1]]);
  });
  it('and a row of such cells makes a table no wider than its cells need', () => {
    const many = zipSync({ 'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:tbl><w:tr>${cell('A', `<w:gridSpan w:val="${SPAN}"/>`).repeat(100)}</w:tr><w:tr>${cell('B')}</w:tr></w:tbl><w:p/></w:body></w:document>`) });
    // (the first cell's 63 columns, then one for each of the other 99)
    expect(tableOf(readSiDocx('made.docx', many).paras.filter((p) => p.cell)).columns).toHaveLength(162);
  });
  it('says so when a table had to be cut to its first rows', async () => {
    const para = (r: number, c: number) => ({ ...readSiDocx('made.docx', word).paras.find((p) => p.cell)!, cell: [1, r, c, 1, ''] }) as never;
    const cut = tableOf([para(0, 999_999), para(4, 0)]);
    expect([cut.rows.length, cut.cut]).toEqual([1, true]);
    const plan = analyse(readSiDocx('made.docx', word).paras);
    const tables = plan.sections.flatMap((s) => [...s.figures.values()]).filter((f) => f.table);
    expect(tables).toHaveLength(1);
    tables[0].table = { ...(tables[0].table as object), cut: true };
    const project = await SiProject.create(new MemoryFolder('P'), 'P');
    expect((await applyPlan(project, plan, 'made.docx')).notes).toContain('Tables with more than a million cells were cut to their first rows.');
  });
  it('and in the Manuscript Check', () => {
    // (a yield under its title: both stand after the 63 columns a row can span)
    const row = (a: string, span: number, b: string) => `<w:tr>${cell(a)}${cell('', `<w:gridSpan w:val="${span}"/>`)}${cell(b)}</w:tr>`;
    const table = zipSync({ 'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:tbl>${row('Product', SPAN, 'Yield (%)')}${row('3a', 62, '88')}</w:tbl><w:p/></w:body></w:document>`) });
    expect(readManuscript('made.docx', table).records).toMatchObject([{ id: '3a', yield: '88' }]);
  });
});
