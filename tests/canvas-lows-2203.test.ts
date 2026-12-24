// @vitest-environment jsdom
//
// Coordinators #2203: small faults left on the Canvas. Every drawing is built here.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { toMolfile } from '../src/chem/molfile';
import { textRuns } from '../src/chem/arrow-text';
import { repeatGroups } from '../src/chem/polymer';
import { askedConflicts, planNumbers, numberConflicts, type NumberConflict } from '../src/chem/compound-numbers';
import { plainMeasure } from '../src/chem/reaction';
import { plainText } from '../src/richtext';
import { emptyTable } from '../src/table';
import { fillOf } from '../src/text/html';
import { splitPasteLine } from '../src/ui/energy-dialog';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canonical = (text: string): string => { const m = RDKit.get_mol(text); try { return m.get_smiles(); } finally { m.delete(); } };
const smilesOf = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);

const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
window.requestAnimationFrame = () => 0;

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  return new Editor(doc, new Renderer(scene, overlay), host);
}

describe('Expand Label on a label with a bond at each end', () => {
  /** Ph–[label]–R in a zigzag, R a chain of `tail` atoms (with a wedged methyl on its first where asked). */
  function drawn(label: string, tail: number, wedge = false): { doc: Doc; ed: Editor; id: number } {
    const doc = new Doc(), L = doc.style.bondLength, s = L * Math.sin(Math.PI / 3), h = L / 2;
    let id = 0;
    doc.edit('Draw', () => {
      const ring = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(100 + L * Math.cos((k * 60 + 30) * Math.PI / 180), 100 + L * Math.sin((k * 60 + 30) * Math.PI / 180), 6).id);
      ring.forEach((r, k) => doc.addBond(r, ring[(k + 1) % 6], k % 2 ? 2 : 1));
      const p = doc.atoms.get(ring[0])!;
      id = doc.addAtom(p.x + s, p.y - h, label.startsWith('O') ? 8 : 6, { label }).id;
      doc.addBond(ring[0], id, 1);
      let last = id;
      for (let k = 0; k < tail; k++) {
        const q = doc.atoms.get(last)!, n = doc.addAtom(q.x + s, q.y + (k % 2 ? -h : h), 6).id;
        doc.addBond(last, n, 1);
        if (!k && wedge) { const at = doc.atoms.get(n)!; doc.addBond(n, doc.addAtom(at.x, at.y + L, 6).id, 1, 'wedge'); }
        last = n;
      }
    });
    const ed = editorOf(doc);
    ed.sel = { atoms: new Set([id]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    return { doc, ed, id };
  }
  // (the molecule named by the drawing: benzanilide-type amide, ether, chain; written out by hand from the label's structure)
  const CASES: [string, string][] = [['CONH', 'CCNC(=O)c1ccccc1'], ['NHCO', 'CCC(=O)Nc1ccccc1'], ['(CH2)2', 'CCCCc1ccccc1'], ['CH2CH2CH2', 'CCCCCc1ccccc1'], ['OCH2', 'CCCOc1ccccc1'], ['CO2', 'CCOC(=O)c1ccccc1']];
  for (const [label, smiles] of CASES) it(`draws out ${label} between them`, () => {
    const { doc, ed, id } = drawn(label, 2), before = smilesOf(doc);
    const list = ed.expandableLabels();
    expect(list.map((x) => x.id)).toEqual([id]);
    expect(ed.expandLabels(list, new Map())).toBe(1);
    expect([...doc.atoms.values()].filter((a) => a.label)).toEqual([]);
    expect(smilesOf(doc)).toBe(canonical(smiles));
    expect(smilesOf(doc)).toBe(before);
    // (every bond as long as the others, and no two atoms on each other)
    const L = doc.style.bondLength, at = [...doc.atoms.values()];
    for (const b of doc.bonds.values()) { const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!; expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(L, 3); }
    for (const p of at) for (const q of at) if (p.id < q.id) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(0.6 * L);
    doc.undo();
    expect(doc.atoms.get(id)!.label).toBe(label);
  });
  it('keeps the configuration of the side that moves', () => {
    const { doc, ed } = drawn('CONH', 3, true), before = smilesOf(doc);
    expect(before).toContain('@');
    ed.expandLabels(ed.expandableLabels(), new Map());
    expect(smilesOf(doc)).toBe(before);
  });
  it('leaves a label that a chain would not say the same with: isotopes, a ring, a double bond with an E or Z', () => {
    for (const label of ['CD2CH2', 'CH2CD2', 'OCD2', 'NPhCO', 'CHPhCH2', 'CH=CH', 'N=N', 'CH2CH=CH']) expect([label, drawn(label, 2).ed.expandableLabels()]).toEqual([label, []]);
    // (F-CH=[NCH2]-Et, trans as drawn)
    const { doc, ed, id } = drawn('NCH2', 2), bond = doc.bonds.get(doc.adj.get(id)![0])!;
    doc.edit('Double', () => doc.updateBond(bond.id, { order: 2 }));
    expect(ed.expandableLabels()).toEqual([]);
  });
  it('keeps repeat brackets round all of a unit drawn as one label', () => {
    for (const label of ['CH2CH2', 'CONH', 'OCH2']) for (const tail of [1, 5]) {
      const { doc, ed, id } = drawn(label, tail), a = doc.atoms.get(id)!, L = doc.style.bondLength;
      doc.edit('Brackets', () => {
        doc.addShape({ kind: 'bracket', x1: a.x - 0.45 * L, y1: a.y + L, x2: a.x - 0.45 * L, y2: a.y - L, bracketPair: 1 } as never);
        doc.addShape({ kind: 'bracket', x1: a.x + 0.45 * L, y1: a.y - L, x2: a.x + 0.45 * L, y2: a.y + L, bracketPair: 1, repeat: 'n' } as never);
      });
      expect(repeatGroups(doc)[0].inner).toEqual([id]);
      const had = new Set(doc.atoms.keys());
      ed.expandLabels(ed.expandableLabels(), new Map());
      const made = [...doc.atoms.keys()].filter((x) => !had.has(x)), g = repeatGroups(doc);
      expect(g).toHaveLength(1);
      expect([label, tail, [...g[0].inner].sort((x, y) => x - y)]).toEqual([label, tail, [id, ...made]]);
      expect(g[0].crossing).toHaveLength(2);
    }
  });
  it('leaves one in a ring', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let id = 0;
    doc.edit('Draw', () => {
      const ring = [0, 1, 2, 3, 4].map((k) => doc.addAtom(100 + L * Math.cos(k * 72 * Math.PI / 180), 100 + L * Math.sin(k * 72 * Math.PI / 180), 6, k ? {} : { label: 'CONH' }).id);
      ring.forEach((r, k) => doc.addBond(r, ring[(k + 1) % 5], 1));
      id = ring[0];
    });
    const ed = editorOf(doc);
    ed.sel = { atoms: new Set([id]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    expect(ed.expandableLabels()).toEqual([]);
  });
});

describe('Text over an arrow', () => {
  const marked = (text: string) => textRuns(text).map((r) => (r.sub ? `_${r.text}` : r.sup ? `^${r.text}` : r.text)).join('|');
  // (an ion's charge goes at the upper right: IUPAC Red Book 2005, IR-4.4.2.2)
  it('raises the sign of an ion with a charge of one', () => {
    expect(['[PF6]-', '[Ag(NH3)2]+', '[Bu4N]+[PF6]-', 'NH4+ Cl-', 'NO3-(aq)', 'Na+/K+', 'Me3O+BF4-', 'n-Bu4N+ Br-', 'NH4+Cl-/H2O', '[Bu4N]+[PF6]-.', 'Na+Cl-(s)', 'F- and Cl-', 'BF4- and [PF6]- salts', 'F- source'].map(marked)).toEqual(
      ['[PF|_6|]|^-', '[Ag(NH|_3|)|_2|]|^+', '[Bu|_4|N]|^+|[PF|_6|]|^-', 'NH|_4|^+| Cl|^-', 'NO|_3|^-|(aq)', 'Na|^+|/K|^+', 'Me|_3|O|^+|BF|_4|^-', 'n-Bu|_4|N|^+| Br|^-', 'NH|_4|^+|Cl|^-|/H|_2|O', '[Bu|_4|N]|^+|[PF|_6|]|^-|.', 'Na|^+|Cl|^-|(s)', 'F|^-| and Cl|^-', 'BF|_4|^-| and [PF|_6|]|^-| salts', 'F|^-| source']);
  });
  it('leaves a hyphen, a dash or a plus between reagents on the line', () => {
    expect(['Ph- group', 'K2CO3- then', 'NaH + MeI', '(+)-BINAP', 'step 1-', 'Pd/C- H2', 'Red-Al', 'K2CO3+ MeI', 'H2O2+ NaOH', 'Pd(OAc)2+[nBu4N]Br', 'Et3N+\nMsCl', 'Zn+ AcOH', '4-Cl- and 4-Br-aryl', 'DIBAL-H-', 'H- and C-nucleophiles', '[Pd]- and [Cu]-cat.', '[Pd(0)]- and', '[Pd(0)]+ and', 'F- and Cl-substituted', 'F-, Cl- or Br-aryl', 'OMe- and', '[Pd(PPh3)4]- and [Ni]-catalyzed', '[PPh3]- ligated', 'BF3-\nOEt2'].flatMap(textRuns).filter((r) => r.sup)).toEqual([]);
  });
});

describe('Rows pasted in the Energy Diagram window', () => {
  it('keep a semicolon in a name between quotes', () => {
    expect(splitPasteLine('"TS; anti";12,5')).toEqual(['TS; anti', '12,5']);
    expect(splitPasteLine('"a ""b""; c";"1,5";2')).toEqual(['a "b"; c', '1,5', '2']);
    expect(splitPasteLine('TS;12,5')).toEqual(['TS', '12,5']);
  });
});

describe('Cut of a table', () => {
  it('takes the structures in its cells, as Copy does', () => {
    const doc = new Doc(), ed = editorOf(doc);
    let table = 0, atoms: number[] = [];
    doc.edit('Table', () => {
      table = doc.addShape({ kind: 'table', x1: 50, y1: 50, x2: 250, y2: 150, table: { ...emptyTable(2, 2), cols: [100, 100], rowHeights: [50, 50] } as never }).id;
      atoms = [doc.addAtom(90, 75, 6).id, doc.addAtom(110, 75, 6).id];
      doc.addBond(atoms[0], atoms[1], 1);
    });
    ed.sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([table]) };
    const { took } = ed.cutTargets();
    expect([...took.atoms].sort()).toEqual([...ed.copyTargets(ed.copySelection()).atoms].sort());
    expect([...took.atoms].sort()).toEqual(atoms);
    ed.selectWithNotes(took, null);
    ed.deleteSelection({ asIs: true, whole: true });
    expect([doc.atoms.size, doc.bonds.size, doc.shapes.size]).toEqual([0, 0, 0]);
    doc.undo();
    expect([doc.atoms.size, doc.bonds.size, doc.shapes.size]).toEqual([2, 1, 1]);
  });
});

describe('Number Compounds with a yield over the number', () => {
  it('asks about both, keeps the yield and renumbers the number', async () => {
    const doc = new Doc(), m = plainMeasure(doc);
    const y: number[] = [], n: number[] = [];
    doc.edit('Draw', () => ['95', '94'].forEach((text, i) => {
      doc.addBond(doc.addAtom(i * 100 - 12, 0, 6).id, doc.addAtom(i * 100 + 12, 0, 6).id, 1);
      y.push(doc.addCaption({ x: i * 100, y: 14, runs: [{ text }], justify: 'center' }).id);
      n.push(doc.addCaption({ x: i * 100, y: 28, runs: [{ text: `${3 + i}a` }], justify: 'center' }).id);
    }));
    const plan = (notNumbers: Set<number>) => planNumbers(doc, m, new Set(), { start: 1, notNumbers });
    const asked: string[][] = [];
    const kept = await askedConflicts((k) => numberConflicts(doc, plan(k)), async (list: NumberConflict[]) => { asked.push(list.map((c) => c.from)); return new Set(list.filter((c) => c.maybeYield).map((c) => c.caption)); });
    expect([asked, [...kept!]]).toEqual([[['95', '94'], ['3a', '4a']], y]);
    expect(plan(kept!).labels.map((l) => [l.caption, l.text])).toEqual([[n[0], '1'], [n[1], '2']]);
    // (canceled in the second window: nothing is numbered)
    let round = 0;
    expect(await askedConflicts((k) => numberConflicts(doc, plan(k)), async () => (round++ ? null : new Set(y)))).toBeNull();
    expect([...y, ...n].map((id) => plainText(doc.captions.get(id)!.runs))).toEqual(['95', '94', '3a', '4a']);
  });
});

describe('Number Compounds with a yield over a salt\'s number', () => {
  it('asks about both, keeps the yield and takes the old number out', async () => {
    const doc = new Doc(), m = plainMeasure(doc), text = (x: number, y: number, t: string) => doc.addCaption({ x, y, runs: [{ text: t }], justify: 'center' }).id;
    let y = 0;
    doc.edit('Draw', () => {
      const pair = (x: number, one: Partial<Atom> = {}, grp?: number) => { const a = doc.addAtom(x - 12, 0, 6, { ...one, grp }), b = doc.addAtom(x + 12, 0, 6, { grp }); doc.addBond(a.id, b.id, 1); };
      pair(0, { label: 'NH3', charge: 1 }, 1); pair(60, { label: 'O', charge: -1 }, 1); pair(200);
      y = text(0, 20, '95'); text(0, 34, '3a'); text(200, 14, '94');
    });
    const plan = (notNumbers: Set<number>) => planNumbers(doc, m, new Set(), { start: 1, notNumbers });
    const asked: string[][] = [];
    const kept = await askedConflicts((k) => numberConflicts(doc, plan(k)), async (list: NumberConflict[]) => { asked.push(list.map((c) => c.from)); return new Set(list.filter((c) => c.from === '95').map((c) => c.caption)); });
    expect([asked, [...kept!]]).toEqual([[['95', '94'], ['3a']], [y]]);
    expect(plan(kept!).labels.map((l) => [l.text, l.drop?.map((id) => plainText(doc.captions.get(id)!.runs))])).toEqual([['1', ['3a']], ['2', undefined]]);
  });
});

describe('H-Dot on a bold bond between two ring-fusion carbons', () => {
  it('says that the other end of the bond can take it', () => {
    const doc = new Doc(), ed = editorOf(doc), said: string[] = [];
    let a = 0, b = 0, bond = 0;
    doc.edit('Draw', () => {
      a = doc.addAtom(100, 100, 6).id; b = doc.addAtom(100, 114.4, 6).id;
      bond = doc.addBond(a, b, 1, 'bold')!.id;
      for (const [from, y] of [[a, 93], [b, 121.6]] as const) for (const x of [87.5, 112.5]) doc.addBond(from, doc.addAtom(x, y, 6).id, 1);
    });
    ed.onNotice = (m: string) => { said.push(m); };
    expect([ed.markH(a, 'dot'), said.length]).toEqual([false, 1]);
    expect(said[0]).toContain('at the other end of that bond');
    expect(ed.markH(b, 'dot')).toBe(true);
    // (a wedge has a narrow end, which shows whose it is)
    doc.edit('Wedge', () => { doc.updateAtom(b, { hDot: undefined }); doc.updateBond(bond, { display: 'wedge' }); });
    expect(ed.markH(a, 'dot')).toBe(false);
    expect(said[1]).toContain('three single bonds');
    // (nor could this one with the bond plain: four bonds)
    doc.edit('Bold', () => { doc.updateBond(bond, { display: 'bold' }); doc.addBond(a, doc.addAtom(100, 80, 6).id, 1); });
    expect(ed.markH(a, 'dot')).toBe(false);
    expect(said[2]).toContain('three single bonds');
  });
});

describe('An attachment point on a new bond', () => {
  const placed = (other: boolean) => {
    const doc = new Doc(), ed = editorOf(doc), L = doc.style.bondLength;
    let first = 0;
    doc.edit('Draw', () => {
      const ring = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(100 + L * Math.cos(k * Math.PI / 3), 100 + L * Math.sin(k * Math.PI / 3), 6).id);
      ring.forEach((r, k) => doc.addBond(r, ring[(k + 1) % 6], k % 2 ? 2 : 1));
      first = ring[0];
      if (other) doc.addBond(doc.addAtom(100 + 2 * L, 100, 6).id, doc.addAtom(100 + 3 * L, 100, 6).id, 1);
    });
    const had = new Set(doc.atoms.keys());
    expect(ed.setAttachPoint(first, 'Unspecified')).toBe(true);
    const p = [...doc.atoms.values()].find((x) => !had.has(x.id))!;
    return { p, L, near: Math.min(...[...had].filter((x) => x !== first).map((x) => Math.hypot(doc.atoms.get(x)!.x - p.x, doc.atoms.get(x)!.y - p.y))), long: Math.hypot(doc.atoms.get(first)!.x - p.x, doc.atoms.get(first)!.y - p.y) };
  };
  it('does not land on an atom of another structure', () => {
    const clear = placed(false), full = placed(true);
    // (straight out from the ring where nothing is there)
    expect([clear.p.x, clear.p.y].map(Math.round)).toEqual([Math.round(100 + 2 * clear.L), 100]);
    expect(full.near).toBeGreaterThan(0.45 * full.L);
    expect(full.long).toBeCloseTo(full.L, 5);
  });
});

describe('The fill of a pasted cell', () => {
  // (of two declarations the later counts, and background sets background-color: CSS Backgrounds 3, 2.10; CSS Cascade 4, 6.4.4)
  it('is the last one its style gives, unless one is marked important', () => {
    const td = (style: string) => { const e = document.createElement('td'); e.setAttribute('style', style); return fillOf(e); };
    expect(['background-color:#000000;background:#ffffff', 'background:#ffffff;background-color:#000000', 'background-color:#000000;background:none', 'background-color:#000000 !important;background:#ffffff', 'background-color:#000000;background:notacolor', 'background-color:#000000;background:no-repeat center white'].map(td))
      .toEqual(['pale', 'dark', null, 'dark', 'dark', 'pale']);
  });
});
