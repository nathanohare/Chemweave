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
    expect(vp('water')).toBeCloseTo(23.39, 1);
    // heavy water at 20 °C: 0.001999 MPa = 19.99 hPa (J. Phys. Chem. Ref. Data 1982, 11, 1, Table 4)
    expect(vp('deuterium oxide')).toBeCloseTo(19.99, 1);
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

describe('an energy diagram species changed by hand: what is not its own stays, and harder shapes', () => {
  const L = 14.4;
  const energy = (paths: EnergyData['paths']): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths });
  /** A structure of atoms [x, y, Z] and bonds [i, j] between them, as drawn for a species. */
  const mol = (atoms: [number, number, number][], bonds: [number, number][]): Contents => {
    const t = new Doc();
    t.edit('d', () => { const ids = atoms.map(([x, y, z]) => t.addAtom(x, y, z).id); for (const [i, j] of bonds) t.addBond(ids[i], ids[j], 1); });
    return t.contents();
  };
  const setUp = (points: EnergyData['paths'][number]['points']) => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const frame = doc.edit('e', () => putEnergy(doc, m, energy([{ name: '', color: '#000000', points }]), { x: 100, y: 100 }));
    const redraw = () => doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
    const stored = (k = 0) => doc.shapes.get(frame)!.energy!.paths[0].points[k].drawn!;
    /** The atoms drawn now for the structure whose atoms include `id`. */
    const piece = (id: number) => [...doc.fragmentOf(id)].map((x) => doc.atoms.get(x)!);
    /** A structure put on the diagram by hand: atoms [dx, dy, Z] from (x, y) and bonds. */
    const byHand = (x: number, y: number, atoms: [number, number, number][], bonds: [number, number][]) => {
      const ids = doc.edit('hand', () => { const ids = atoms.map(([dx, dy, z]) => doc.addAtom(x + dx, y + dy, z).id); for (const [i, j] of bonds) doc.addBond(ids[i], ids[j], 1); return ids; });
      doc.edit('in', () => { const f = doc.shapes.get(frame)!.frame!; doc.updateShape(frame, { frame: { ...f, atoms: [...f.atoms, ids[0]] } }); });
      return ids;
    };
    return { doc, frame, redraw, stored, piece, byHand };
  };
  // methanol C-O (IUPAC Blue Book P-63.1.2), water H2O drawn as O alone, ethanol C-C-O, propylamine C-C-C-N
  // (P-62.2.1), cyclohexane and piperidine (P-22.2.1, P-31.1.4.2.4), ethane C-C and methylamine C-N (P-21, P-62)

  it('a species deleted by hand leaves a structure put on above it as it is (methanol under a C-C-C-N chain)', () => {
    const { doc, redraw, stored, byHand } = setUp([{ label: 'SM', g: 0, drawn: mol([[0, 0, 6], [26, 0, 8]], [[0, 1]]) }, { label: 'P', g: -5 }]);
    const drawnIds = [...doc.atoms.keys()];
    const c = doc.atoms.get(drawnIds.find((x) => doc.atoms.get(x)!.z === 6)!)!;
    // the chain 2.7 bond lengths above, its first carbons in line with the species' carbon
    const chain = byHand(c.x - 52, c.y - 2.7 * L, [[0, 0, 6], [26, 0, 6], [52, 0, 6], [78, 0, 7]], [[0, 1], [1, 2], [2, 3]]);
    doc.edit('del', () => { for (const x of drawnIds) doc.removeAtom(x); });
    redraw();
    expect(chain.every((x) => doc.atoms.has(x))).toBe(true);
    expect(chain.map((x) => doc.atoms.get(x)!.z)).toEqual([6, 6, 6, 7]);
    expect(stored().atoms.map((a) => a.z).sort()).toEqual([6, 8]);
  });

  it('a one-atom species changed by hand doesn\'t take a structure put on above it (water made S, ethanol above)', () => {
    const { doc, redraw, stored, byHand } = setUp([{ label: 'SM', g: 0, drawn: mol([[0, 0, 8]], []) }, { label: 'P', g: -5 }]);
    const o = [...doc.atoms.values()][0];
    const eth = byHand(o.x - 52, o.y - 2.7 * L, [[0, 0, 6], [26, 0, 6], [52, 0, 8]], [[0, 1], [1, 2]]);
    doc.edit('S', () => doc.updateAtom(o.id, { z: 16 }));
    redraw();
    expect(eth.every((x) => doc.atoms.has(x))).toBe(true);
    expect(eth.map((x) => doc.atoms.get(x)!.z)).toEqual([6, 6, 8]);
    expect(stored().atoms.map((a) => a.z)).toEqual([8]);
  });

  it('a ring with an element changed: drawn once, as changed (cyclohexane made piperidine)', () => {
    const ring = mol([0, 1, 2, 3, 4, 5].map((i) => [26 * Math.cos((i * Math.PI) / 3), 26 * Math.sin((i * Math.PI) / 3), 6] as [number, number, number]), [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]]);
    const { doc, redraw, stored } = setUp([{ label: 'SM', g: 0, drawn: ring }, { label: 'P', g: -5 }]);
    doc.edit('N', () => doc.updateAtom([...doc.atoms.keys()][2], { z: 7 }));
    for (let i = 0; i < 2; i++) {
      redraw();
      expect(doc.atoms.size, `redraw ${i + 1}`).toBe(6);
      expect(doc.bonds.size, `redraw ${i + 1}`).toBe(6);
    }
    expect(stored().atoms.map((a) => a.z).sort()).toEqual([6, 6, 6, 6, 6, 7]);
    expect(stored().bonds.length).toBe(6);
  });

  it('a branched structure with a branch deleted: drawn once, without it (isobutane made propane)', () => {
    const iso = mol([[0, 0, 6], [26, 0, 6], [52, 0, 6], [26, -26, 6]], [[0, 1], [1, 2], [1, 3]]);
    const { doc, redraw, stored } = setUp([{ label: 'SM', g: 0, drawn: iso }, { label: 'P', g: -5 }]);
    const top = [...doc.atoms.values()].reduce((p, q) => (q.y < p.y ? q : p));
    doc.edit('del', () => doc.removeAtom(top.id));
    redraw();
    expect(doc.atoms.size).toBe(3);
    expect(doc.bonds.size).toBe(2);
    expect(stored().atoms.length).toBe(3);
  });

  it('two species with the same structure, one changed by hand: each drawn once, only that one changed', () => {
    const { doc, redraw, stored } = setUp([{ label: 'SM', g: 0, drawn: mol([[0, 0, 6], [26, 0, 6]], [[0, 1]]) }, { label: 'P', g: -5, drawn: mol([[0, 0, 6], [26, 0, 6]], [[0, 1]]) }]);
    // the right-hand carbon of the second (rightmost) copy made nitrogen
    const right = [...doc.atoms.values()].reduce((p, q) => (q.x > p.x ? q : p));
    doc.edit('N', () => doc.updateAtom(right.id, { z: 7 }));
    for (let i = 0; i < 2; i++) {
      redraw();
      expect(doc.atoms.size, `redraw ${i + 1}`).toBe(4);
      expect([...doc.atoms.values()].filter((a) => a.z === 7).length, `redraw ${i + 1}`).toBe(1);
    }
    expect(stored(0).atoms.map((a) => a.z)).toEqual([6, 6]);
    expect(stored(1).atoms.map((a) => a.z).sort()).toEqual([6, 7]);
  });

  it('a species of two molecules, one moved by hand: drawn once, the moved one where it was moved (ethane and methanol)', () => {
    const two = mol([[0, 0, 6], [26, 0, 6], [80, 0, 6], [106, 0, 8]], [[0, 1], [2, 3]]);
    const { doc, redraw, stored, piece } = setUp([{ label: 'SM', g: 0, drawn: two }, { label: 'P', g: -5 }]);
    const o = [...doc.atoms.values()].find((a) => a.z === 8)!;
    const cc = [...doc.atoms.values()].reduce((p, q) => (q.x < p.x ? q : p));
    const moved = piece(o.id);
    doc.edit('move', () => { for (const a of moved) doc.updateAtom(a.id, { x: a.x + 10, y: a.y + 12 }); });
    const gap = () => { const now = [...doc.atoms.values()]; const o2 = now.find((a) => a.z === 8)!, c2 = now.reduce((p, q) => (q.x < p.x ? q : p)); return { x: o2.x - c2.x, y: o2.y - c2.y }; };
    const was = { x: o.x + 10 - cc.x, y: o.y + 12 - cc.y };
    for (let i = 0; i < 2; i++) {
      redraw();
      expect(doc.atoms.size, `redraw ${i + 1}`).toBe(4);
      expect(gap().x, `redraw ${i + 1}`).toBeCloseTo(was.x, 6);
      expect(gap().y, `redraw ${i + 1}`).toBeCloseTo(was.y, 6);
    }
    expect(stored().atoms.length).toBe(4);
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
