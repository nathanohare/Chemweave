// @vitest-environment jsdom
//
// One batch of medium fixes: NMR and properties (an imported shift table, the Solvents table, ORCA
// outputs of several jobs), energy diagrams (a drawn species changed by hand) and documents (a
// reference manager's kept text of a reference changed elsewhere).
// Chemistry used: the vapor pressure of water at 20 °C, 2.339 kPa (CRC Handbook of Chemistry and
// Physics, "Vapor Pressure of Water from 0 to 370 °C"), and of heavy water, 0.001999 MPa (Hill,
// MacMillan and Lee, J. Phys. Chem. Ref. Data 1982, 11, 1, Table 4); ethane (C-C), propane
// (C-C-C) and methylamine (C-N) (IUPAC Blue Book, P-21 and P-62); water's shifts in CDCl3, 1H 1.56
// (Fulmer et al., Organometallics 2010, 29, 2176, Table 1).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parseUserTable } from '../src/kb/tables';
import { SOLVENTS_TABLE } from '../src/kb/solvents';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import { readQmOutput } from '../src/chem/qm-output';
import { Doc, type Contents } from '../src/model';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { compareDocuments, combineDocuments } from '../src/document/compare';
import { blankRef, citationTexts, type Reference } from '../src/document/references';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

// ---- Knowledge Base: a pasted table with an unnamed first column --------------------------------

describe('Knowledge Base ▸ Import Table: a table whose first column has no heading', () => {
  // (a copy from a spreadsheet whose row names have no heading: the first line starts with a tab)
  const pasted = '\t1H\t13C\nWater\t1.56\t\nAcetone\t2.17\t30.6\n';

  it('keeps each heading over its own values', () => {
    const t = parseUserTable(pasted, 'Mine', 'user-1')!;
    expect(t.columns.map((c) => c.label)).toEqual(['Column 1', '1H', '13C']);
    expect(t.rows[1]).toMatchObject({ column_1: 'Acetone', '1h': 2.17, '13c': 30.6 });
    expect(t.rows[0]).toMatchObject({ column_1: 'Water', '1h': 1.56, '13c': null });
  });

  it('leaves out a column with no heading and nothing in it (a separator at the end of each line)', () => {
    const t = parseUserTable('Name,1H,\nWater,1.56,\n', 'Mine', 'user-2')!;
    expect(t.columns.map((c) => c.label)).toEqual(['Name', '1H']);
  });

  it('reads the table as pasted in the window, not with its first tab taken off', async () => {
    let kept = '[]';
    const host: KnowledgeBaseHost = {
      flash: () => {}, canonical: async (s) => s, readImported: async () => kept, writeImported: async (j) => { kept = j; },
      pickTable: async () => null, copyText: async () => {}, openUrl: () => {},
    };
    const w = new KnowledgeBaseWindow(host);
    await w.open();
    const done = (w as unknown as { importTable(): Promise<void> }).importTable();
    await tick(5);
    const form = document.querySelector<HTMLFormElement>('dialog.ask form')!;
    form.querySelector<HTMLTextAreaElement>('[data-field=paste] textarea')!.value = pasted;
    form.querySelector<HTMLInputElement>('[data-field=title] input')!.value = 'Mine';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    const [t] = JSON.parse(kept) as { columns: { key: string; label: string }[]; rows: Record<string, unknown>[] }[];
    expect(t.columns.map((c) => c.label)).toEqual(['Column 1', '1H', '13C']);
    // (acetone's 1H shift under 1H, not under the name's heading)
    expect(t.rows[1]['1h']).toBe(2.17);
    expect(t.rows[1]['13c']).toBe(30.6);
    document.querySelector('dialog.kb-window')?.dispatchEvent(new Event('close'));
  }, 60000);
});

// ---- Knowledge Base: the Solvents table's vapor pressures --------------------------------------

describe('the Solvents table\'s vapor pressure of water', () => {
  const vp = (name: string) => SOLVENTS_TABLE.rows.find((r) => String(r.name).toLowerCase() === name)!.vp as number;
  it('is in hPa as its heading says, not the mmHg number', () => {
    // water at 20 °C: 2.339 kPa = 23.39 hPa (CRC Handbook of Chemistry and Physics)
    expect(vp('water')).toBeCloseTo(23.39, 0);
    // heavy water at 20 °C: 0.001999 MPa = 19.99 hPa (J. Phys. Chem. Ref. Data 1982, 11, 1, Table 4)
    expect(vp('deuterium oxide')).toBeCloseTo(19.99, 0);
  });
});

// ---- ORCA: an empty line in the input before $new_job ------------------------------------------

describe('an ORCA output whose input has an empty line before $new_job', () => {
  const coords = (atoms: string[]) => ['---------------------------------', 'CARTESIAN COORDINATES (ANGSTROEM)', '---------------------------------', ...atoms, ''];
  // (water's geometry, no source needed: any geometry; energies made up, no source needed: what is read, not a result)
  const H2O = ['  O      0.000000    0.000000    0.117000', '  H      0.000000    0.757000   -0.469000', '  H      0.000000   -0.757000   -0.469000'];
  const banner = (n: number) => ['', '                         $$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$', `                                         JOB NUMBER  ${n}`, '                         $$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$$', ''];
  const text = [
    '                                 * O   R   C   A *',
    '================================================================================',
    '                                       INPUT FILE',
    '================================================================================',
    '|  1> ! B3LYP D3BJ def2-SVP Opt Freq',
    '|  2> * xyz 0 1',
    '|  3> O 0 0 0',
    '|  4> *',
    '|  5> ',
    '|  6> $new_job',
    '|  7> ! DLPNO-CCSD(T) def2-TZVP def2-TZVP/C',
    '|  8> * xyz 0 1',
    '|  9> O 0 0 0',
    '| 10> *',
    '|                                  ****END OF INPUT****',
    ...coords(H2O),
    'FINAL SINGLE POINT ENERGY       -76.400000000',
    'Total Enthalpy                    ...    -76.380000 Eh',
    'Final Gibbs free energy         ...    -76.390000 Eh',
    ...banner(2),
    ...coords(H2O),
    'FINAL SINGLE POINT ENERGY       -76.330000000',
    '                             ****ORCA TERMINATED NORMALLY****',
  ].join('\n');

  it('reads the two jobs on their own: the last job\'s energy at its level, the free energy from the frequency job', () => {
    const r = readQmOutput(text, 'h2o.out')!;
    expect(r.scf).toBeCloseTo(-76.33, 6);
    expect(r.free).toBeCloseTo(-76.33 + (-76.39 - -76.4), 9);
    expect(r.theory).toBe('DLPNO-CCSD(T)/def2-TZVP//B3LYP-D3(BJ)/def2-SVP');
  });
});

// ---- Energy diagrams: a drawn species changed by hand ------------------------------------------

describe('an energy diagram species changed by hand beyond its bonds', () => {
  const energy = (paths: EnergyData['paths']): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths });
  /** A chain of carbons 26 apart (ethane, propane …), as drawn for a species. */
  const chain = (n: number): Contents => {
    const t = new Doc();
    t.edit('d', () => { let prev = -1; for (let i = 0; i < n; i++) { const a = t.addAtom(26 * i, 0, 6); if (prev >= 0) t.addBond(prev, a.id, 1); prev = a.id; } });
    return t.contents();
  };
  const drawn = (n: number) => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const d = energy([{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn: chain(n) }, { label: 'P', g: -5 }] }]);
    const frame = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
    const redraw = () => doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
    const stored = () => doc.shapes.get(frame)!.energy!.paths[0].points[0].drawn!;
    const atoms = () => [...doc.atoms.values()].sort((p, q) => p.x - q.x);
    return { doc, frame, redraw, stored, atoms };
  };

  it('an element changed: drawn once, as changed (methylamine), through redraws', () => {
    const { doc, redraw, stored, atoms } = drawn(2);
    doc.edit('N', () => doc.updateAtom(atoms()[1].id, { z: 7 }));
    for (let i = 0; i < 3; i++) {
      redraw();
      expect(atoms().map((a) => a.z), `redraw ${i + 1}`).toEqual([6, 7]);
      expect(doc.bonds.size, `redraw ${i + 1}`).toBe(1);
    }
    expect(stored().atoms.map((a) => a.z).sort()).toEqual([6, 7]);
  });

  it('an atom moved a little: drawn once, where it was moved', () => {
    const { doc, redraw, stored, atoms } = drawn(3);
    const end = atoms()[2];
    const dx = end.x - atoms()[0].x;
    doc.edit('nudge', () => doc.updateAtom(end.id, { x: end.x + 0.5, y: end.y + 0.25 }));
    redraw();
    expect(atoms().length).toBe(3);
    expect(atoms()[2].x - atoms()[0].x).toBeCloseTo(dx + 0.5, 6);
    expect(atoms()[2].y - atoms()[0].y).toBeCloseTo(0.25, 6);
    expect(doc.bonds.size).toBe(2);
    expect(stored().atoms.length).toBe(3);
  });

  it('an atom added: drawn once, with it (ethane made propane)', () => {
    const { doc, redraw, stored, atoms } = drawn(2);
    const last = atoms()[1];
    doc.edit('add', () => { const a = doc.addAtom(last.x + 26, last.y, 6); doc.addBond(last.id, a.id, 1); });
    for (let i = 0; i < 2; i++) {
      redraw();
      expect(atoms().length, `redraw ${i + 1}`).toBe(3);
      expect(doc.bonds.size, `redraw ${i + 1}`).toBe(2);
    }
    expect(stored().atoms.length).toBe(3);
    expect(stored().bonds.length).toBe(2);
  });

  it('an atom deleted: drawn once, without it (propane made ethane)', () => {
    const { doc, redraw, stored, atoms } = drawn(3);
    doc.edit('del', () => doc.removeAtom(atoms()[2].id));
    for (let i = 0; i < 2; i++) {
      redraw();
      expect(atoms().length, `redraw ${i + 1}`).toBe(2);
      expect(doc.bonds.size, `redraw ${i + 1}`).toBe(1);
    }
    expect(stored().atoms.length).toBe(2);
  });

  it('a bond deleted, splitting it in two: drawn once, as split', () => {
    const { doc, redraw, stored, atoms } = drawn(2);
    doc.edit('cut', () => doc.removeBond([...doc.bonds.keys()][0]));
    redraw();
    expect(atoms().length).toBe(2);
    expect(doc.bonds.size).toBe(0);
    expect(stored().bonds.length).toBe(0);
  });

  it('is one step of Undo', () => {
    const { doc, redraw, atoms } = drawn(2);
    doc.edit('N', () => doc.updateAtom(atoms()[1].id, { z: 7 }));
    const before = JSON.stringify([[...doc.atoms.values()], [...doc.shapes.values()].map((s) => s.energy)]);
    redraw();
    doc.undo();
    expect(JSON.stringify([[...doc.atoms.values()], [...doc.shapes.values()].map((s) => s.energy)])).toBe(before);
  });

  it('keeps a different structure put on the diagram by hand away from the species', () => {
    const { doc, frame, redraw, atoms } = drawn(2);
    const copy = doc.edit('copy', () => { const a = doc.addAtom(400, 300, 6), b = doc.addAtom(426, 300, 7); doc.addBond(a.id, b.id, 1); return [a.id, b.id]; });
    doc.edit('in', () => { const f = doc.shapes.get(frame)!.frame!; doc.updateShape(frame, { frame: { ...f, atoms: [...f.atoms, copy[0]] } }); });
    doc.edit('N', () => doc.updateAtom(atoms()[1].id, { z: 7 }));
    redraw();
    expect(copy.every((c) => doc.atoms.has(c))).toBe(true);
    expect(doc.atoms.size).toBe(4);
  });
});

// ---- Documents: Compare and Combine with a reference changed in one copy -----------------------

describe('Compare and Combine: a reference manager\'s kept text of a reference the other copy changed', () => {
  const ref = (over: Partial<Reference> = {}): Reference => ({ ...blankRef(), id: 'r-a', authors: ['Researcher, A.'], title: 'An example article', journal: 'J. Example', year: '2020', doi: '10.1000/example1', live: { app: 'zotero', id: '1', uris: ['http://zotero.org/users/1/items/ABCD1234'] }, ...over });
  /** A sentence citing r-a, with the citation's text as Zotero last set it for the 2020 paper. */
  const doc = (words: string, r: Reference): DocText => ({
    ...newDocument(),
    runs: [{ text: words }, objectRun(1), { text: '.' }], paras: [{}],
    objects: { 1: { kind: 'cite', refs: ['r-a'], live: { app: 'zotero', code: 'ITEM CSL_CITATION {}', text: '(Researcher 2020)', for: 'r-a' } } } as Record<number, DocObject>,
    references: [r],
  } as DocText);
  const shown = (t: DocText) => [...citationTexts(t).values()];

  it('Compare: the original\'s citation brought over shows the revised copy\'s details, not Zotero\'s text of the old', () => {
    // (the revised copy corrected the year; its sentence is new, so the original's citation comes over as deleted)
    const original = doc('An old sentence ', ref());
    const revised = { ...doc('A new sentence ', ref({ year: '2021', live: undefined })), objects: {}, runs: [{ text: 'A new sentence.' }] } as DocText;
    const { doc: out } = compareDocuments(original, revised, { author: 'Researcher' });
    expect(out.references!.map((r) => r.year)).toEqual(['2021']);
    expect(shown(out)).not.toContain('(Researcher 2020)');
  });

  it('Combine: the revised copy\'s citation brought over shows the original\'s details', () => {
    const original = { ...doc('', ref({ year: '2021', live: undefined })), objects: {}, runs: [{ text: 'Kept.' }] } as DocText;
    const revised = doc('Kept. Added ', ref());
    const { doc: out } = combineDocuments(original, revised, { author: 'Researcher' });
    expect(out.references!.map((r) => r.year)).toEqual(['2021']);
    expect(shown(out)).not.toContain('(Researcher 2020)');
  });

  it('Compare keeps Zotero\'s text where the two copies have the reference alike', () => {
    const original = doc('An old sentence ', ref());
    const revised = { ...doc('', ref()), objects: {}, runs: [{ text: 'A new sentence.' }] } as DocText;
    const { doc: out } = compareDocuments(original, revised, { author: 'Researcher' });
    expect(shown(out)).toContain('(Researcher 2020)');
  });
});
