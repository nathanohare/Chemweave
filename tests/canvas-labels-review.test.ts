// @vitest-environment jsdom
//
// Labels on the Canvas: arrow text changed in the side panel, Expand Label and Contract Label, and
// Number Compounds.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc, type Arrow, type StepRoles } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { arrowTexts, setSideText } from '../src/chem/arrow-text';
import { expandLigand, expandSmiles, expandWithMolblock, inPlaceSmiles } from '../src/chem/expand';
import { selectedGroup } from '../src/chem/group-smiles';
import { planNumbers, readsAsId } from '../src/chem/compound-numbers';
import { toMolfile } from '../src/chem/molfile';
import { plainText } from '../src/richtext';

vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } unobserve() { /* nor here */ } disconnect() { /* nor here */ } });
window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const layout = (smi: string): string => { const m = RDKit.get_mol(smi); m.set_new_coords(true); try { return m.get_molblock(); } finally { m.delete(); } };
const canon = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
const smilesOf = (doc: Doc, ids: number[] = [...doc.atoms.keys()]): string => { const m = RDKit.get_mol(toMolfile(doc, ids).molblock); try { return m.get_smiles(); } finally { m.delete(); } };

const step = (o: Partial<StepRoles>): StepRoles => ({ manual: false, reactants: [], products: [], above: [], below: [], ...o } as StepRoles);
const addArrow = (doc: Doc, x1: number, x2: number, extra: Partial<Arrow> = {}): Arrow =>
  doc.addArrow({ tail: { x: x1, y: 0 }, head: { x: x2, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, ...extra });

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const pm = plainMeasure(doc);
  // (jsdom has no canvas to measure text on)
  const renderer = Object.assign(new Renderer(scene, overlay), { captionBox: pm.captionBox });
  const ed = new Editor(doc, renderer, host);
  ed.paused = true;
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  return ed;
}
/** Expand Label on one label, as the command does it. */
function expand(ed: Editor, id: number): number {
  const doc = ed.doc;
  ed.sel.atoms = new Set([id]);
  const list = ed.expandableLabels();
  const mols = new Map<number, string>();
  for (const l of list) if (l.smiles) mols.set(l.id, layout(expandSmiles(doc, l.id, l.smiles)));
  return ed.expandLabels(list, mols);
}
/** A chain bond with a label on its end. */
function onMethyl(doc: Doc, label: string, extra = {}) {
  const c = doc.addAtom(0, 0, 6, extra), x = doc.addAtom(doc.style.bondLength, 0, 6, { label, ...extra });
  doc.addBond(c.id, x.id);
  return { c: c.id, x: x.id };
}

describe('arrow text changed in the side panel', () => {
  it('keeps the formatting of the words that stayed', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const { r, c } = doc.edit('a', () => {
      const r = addArrow(doc, 0, 100);
      setSideText(doc, m, r, 'above', 'n-BuLi, THF, −78 °C');
      const c = arrowTexts(doc, m, doc.arrows.get(r.id)!).above[0];
      doc.updateCaption(c.id, { runs: [{ text: 'n', italic: true }, { text: '-BuLi, ' }, { text: 'THF', color: '#ff0000' }, { text: ', −78 °C', bold: true }] });
      return { r, c: c.id };
    });
    doc.edit('t', () => setSideText(doc, m, doc.arrows.get(r.id)!, 'above', 'n-BuLi, THF, −40 °C'));
    expect(doc.captions.get(c)!.runs).toEqual([{ text: 'n', italic: true }, { text: '-BuLi, ' }, { text: 'THF', color: '#ff0000' }, { text: ', −40 °C', bold: true }]);
    // a formula typed in the middle still gets its subscripts, in the look of the text beside it
    doc.edit('t', () => setSideText(doc, m, doc.arrows.get(r.id)!, 'above', 'n-BuLi, K2CO3, THF, −40 °C'));
    const runs = doc.captions.get(c)!.runs;
    expect(plainText(runs)).toBe('n-BuLi, K2CO3, THF, −40 °C');
    expect(runs.filter((x) => x.sub).map((x) => x.text)).toEqual(['2', '3']);
    expect(runs.find((x) => x.text === 'n')!.italic).toBe(true);
    expect(runs.some((x) => x.bold && x.text.includes('40'))).toBe(true);
    doc.undo();
    expect(plainText(doc.captions.get(c)!.runs)).toBe('n-BuLi, THF, −40 °C');
  });
});

describe('Expand Label', () => {
  // (S makes 2, 4 or 6 bonds and P 3 or 5: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 12 and 15)
  it('draws out SO2, S(O) and P(O)Ph between two groups', () => {
    for (const [label, want] of [
      ['SO2', 'CS(C)(=O)=O'], // dimethyl sulfone, PubChem CID 6213
      ['S(O)', 'CS(C)=O'], // dimethyl sulfoxide, PubChem CID 679
      ['P(O)Ph', 'CP(C)(=O)c1ccccc1'], // dimethylphenylphosphine oxide: phosphorus(V), five bonds
    ]) {
      const doc = new Doc();
      const x = doc.edit('a', () => {
        const { x } = onMethyl(doc, label);
        doc.addBond(x, doc.addAtom(2 * doc.style.bondLength, 0).id);
        return x;
      });
      expect(expand(editorOf(doc), x), label).toBe(1);
      expect(smilesOf(doc), label).toBe(canon(want));
    }
  });

  it('is not offered where the bonds would leave a hydrogen the label does not write', () => {
    const doc = new Doc();
    const x = doc.edit('a', () => {
      const { x } = onMethyl(doc, 'SMe');
      doc.addBond(x, doc.addAtom(2 * doc.style.bondLength, 0).id);
      return x;
    });
    expect(inPlaceSmiles(doc, doc.atoms.get(x)!)).toBeNull();
  });

  it('keeps the compound number, step role and frame of a structure that is only a label', () => {
    for (const label of ['BINAP', 'DMAP']) {
      const doc = new Doc();
      const ed = editorOf(doc);
      const { x, cap, r, f } = doc.edit('a', () => {
        const x = doc.addAtom(50, -20, 6, { label }).id;
        const cap = doc.addCaption({ x: 50, y: 0, runs: [{ text: '3' }], justify: 'center', attach: { atoms: [x], side: 'below', gap: 4, shift: 0, role: 'label' } }).id;
        const r = addArrow(doc, 0, 100, { step: step({ manual: true, above: ['a' + x] }) }).id;
        const f = doc.addShape({ kind: 'rect', x1: 0, y1: -40, x2: 100, y2: 10, frame: { atoms: [x], captions: [cap], arrows: [], shapes: [], padX: 2, padY: 2, fit: false } }).id;
        return { x, cap, r, f };
      });
      expect(expand(ed, x), label).toBe(1);
      expect(doc.atoms.has(x)).toBe(false);
      expect(doc.captions.get(cap)?.attach?.atoms.length, label).toBe(doc.atoms.size);
      const above = doc.arrows.get(r)!.step!.above;
      expect(above).toHaveLength(1);
      expect(doc.atoms.has(Number(above[0].slice(1)))).toBe(true);
      expect(new Set(doc.shapes.get(f)!.frame!.atoms)).toEqual(new Set(doc.atoms.keys()));
      doc.undo();
      expect(doc.captions.get(cap)!.attach!.atoms).toEqual([x]);
      expect(doc.arrows.get(r)!.step!.above).toEqual(['a' + x]);
    }
  });

  it('keeps the drawn atoms in the group the label was in, nested groups and name included', () => {
    const place = { grp: 5, grpPath: [5, 7], grpName: 'Salt' };
    const inGroup = (doc: Doc) => [...doc.atoms.values()].every((a) => a.grp === 5 && JSON.stringify(a.grpPath) === '[5,7]' && a.grpName === 'Salt');
    // a label on one bond, one on two bonds, a ligand on a metal and a ligand on its own
    const make: [string, (doc: Doc) => number][] = [
      ['OMe', (doc) => onMethyl(doc, 'OMe', place).x],
      ['NMe', (doc) => { const { x } = onMethyl(doc, 'NMe', place); doc.addBond(x, doc.addAtom(2 * doc.style.bondLength, 0, 6, place).id); return x; }],
      ['PPh3', (doc) => { const m = doc.addAtom(0, 0, 46, place), x = doc.addAtom(30, 0, 6, { label: 'PPh3', ...place }); doc.addBond(m.id, x.id); return x.id; }],
      ['BINAP', (doc) => doc.addAtom(0, 0, 6, { label: 'BINAP', ...place }).id],
    ];
    for (const [label, build] of make) {
      const doc = new Doc();
      const x = doc.edit('a', () => build(doc)), n = doc.atoms.size;
      expect(expand(editorOf(doc), x), label).toBe(1);
      expect(doc.atoms.size).toBeGreaterThan(n);
      expect(inGroup(doc), label).toBe(true);
    }
  });

  it('draws a colored ligand on a metal in the label\'s color, the metal in its own', () => {
    const doc = new Doc();
    const { pd, ids } = doc.edit('a', () => {
      const pd = doc.addAtom(0, 0, 46), x = doc.addAtom(30, 0, 6, { label: 'PPh3', color: '#ff0000' });
      doc.addBond(pd.id, x.id);
      return { pd: pd.id, ids: expandLigand(doc, x.id)! };
    });
    const added = ids.filter((id) => id !== pd);
    expect(added.length).toBeGreaterThan(3);
    for (const id of added) expect(doc.atoms.get(id)!.color).toBe('#ff0000');
    expect(doc.atoms.get(pd)!.color).toBeUndefined();
  });

  it('keeps the charge of a ligand label, on its own or on a metal', () => {
    const doc = new Doc();
    const ids = doc.edit('a', () => expandLigand(doc, doc.addAtom(0, 0, 6, { label: 'acac', charge: -1 }).id)!);
    // acetylacetonate, C5H7O2 with one - charge, PubChem CID 5460482
    expect(smilesOf(doc, ids)).toBe(canon('CC(=O)/C=C(/C)[O-]'));
    const on = new Doc();
    const put = on.edit('b', () => {
      const pd = on.addAtom(0, 0, 46), x = on.addAtom(30, 0, 6, { label: 'PPh3', charge: 1 });
      on.addBond(pd.id, x.id);
      return expandLigand(on, x.id)!;
    });
    expect(put.reduce((q, id) => q + on.atoms.get(id)!.charge, 0)).toBe(1);
    expect(put.filter((id) => on.atoms.get(id)!.charge).map((id) => on.atoms.get(id)!.z)).toEqual([15]);
  });

  it('keeps the wedge, dative arrow, direction and color of the bond from a ligand to its metal', () => {
    for (const display of ['wedge', 'hashWedge', 'dative', 'bold'] as const) for (const fromMetal of [true, false]) for (const label of ['PPh3', 'CO']) {
      const doc = new Doc();
      const { m, ids } = doc.edit('a', () => {
        const m = doc.addAtom(0, 0, 46).id, x = doc.addAtom(30, 0, 6, { label }).id;
        doc.addBond(fromMetal ? m : x, fromMetal ? x : m, 1, display, { color: '#0000ff' });
        return { m, ids: expandLigand(doc, x)! };
      });
      const b = doc.bonds.get(doc.adj.get(m)![0])!;
      expect([b.display, b.color, b.a1 === m], `${label} ${display}`).toEqual([display, '#0000ff', fromMetal]);
      expect(ids).toContain(fromMetal ? b.a2 : b.a1);
      expect(doc.adj.get(m)).toHaveLength(1);
    }
  });

  it('names each ion of a salt drawn out from one label in the reaction step', () => {
    const doc = new Doc();
    const { r } = doc.edit('a', () => {
      const x = doc.addAtom(50, -20, 6, { label: 'KOtBu' }).id;
      const r = addArrow(doc, 0, 100, { step: step({ manual: true, above: ['a' + x] }) }).id;
      expandWithMolblock(doc, x, layout('[K+].CC(C)(C)[O-]')); // potassium tert-butoxide, PubChem CID 23665647
      return { r };
    });
    const refs = doc.arrows.get(r)!.step!.above.map((s) => Number(s.slice(1)));
    expect(refs).toHaveLength(2);
    expect(doc.fragmentOf(refs[0]).has(refs[1])).toBe(false);
  });
});

describe('Expand Text', () => {
  it('puts the drawn atoms in the text\'s step, frame and group', async () => {
    // (loaded here, so the other tests in this file run without it)
    const path = '../src/chem/take-place';
    const { joinGroupOf, nameInPlaceOf } = await import(/* @vite-ignore */ path) as typeof import('../src/chem/take-place');
    const doc = new Doc();
    doc.edit('a', () => {
      const c = doc.addCaption({ x: 50, y: -10, runs: [{ text: 'DMAP' }], justify: 'center', grp: 3, grpName: 'Reagents' });
      const r = addArrow(doc, 0, 100, { step: step({ manual: true, above: ['c' + c.id] }) });
      const f = doc.addShape({ kind: 'rect', x1: 0, y1: -40, x2: 100, y2: 10, frame: { atoms: [], captions: [c.id], arrows: [], shapes: [], padX: 2, padY: 2, fit: false } });
      const a = doc.addAtom(50, -10), b = doc.addAtom(60, -10);
      doc.addBond(a.id, b.id);
      joinGroupOf(doc, c, [a.id, b.id]);
      nameInPlaceOf(doc, 'c' + c.id, [a.id, b.id]);
      doc.removeCaption(c.id);
      expect(doc.arrows.get(r.id)!.step!.above).toEqual(['a' + a.id]);
      expect(doc.shapes.get(f.id)!.frame).toMatchObject({ atoms: [a.id, b.id], captions: [] });
      expect(doc.atoms.get(b.id)).toMatchObject({ grp: 3, grpName: 'Reagents' });
    });
    // (the command itself is in main.ts, which runs the whole program: that it does this for each text it draws out)
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    expect(main).toContain("joinGroupOf(doc, was, ids); nameInPlaceOf(doc, 'c' + d.id, ids);");
  });
});

describe('Contract Label', () => {
  it('refuses a ring a metal holds through its middle when only the ring is selected', () => {
    const doc = new Doc();
    const { ring, mid } = doc.edit('a', () => {
      const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(15 * Math.cos((i * Math.PI) / 3), 15 * Math.sin((i * Math.PI) / 3)).id);
      ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % 6], i % 2 ? 1 : 2));
      const mid = doc.addAtom(0, 0, 6, { multi: ring }).id;
      return { ring, mid };
    });
    // (with nothing on the point the ring stands on its own, and can be a label)
    expect('error' in selectedGroup(doc, ring)).toBe(false);
    doc.edit('b', () => { const cr = doc.addAtom(0, 40, 24); doc.addBond(mid, cr.id); });
    expect(selectedGroup(doc, ring)).toHaveProperty('error');
  });
});

describe('Number Compounds', () => {
  /** A two-carbon structure round (x, 0), and a caption under it. */
  const mol = (doc: Doc, x: number): number => { const a = doc.addAtom(x - 6, 0), b = doc.addAtom(x + 6, 0); doc.addBond(a.id, b.id); return a.id; };
  const under = (doc: Doc, x: number, text: string, y = 14) => doc.addCaption({ x, y, runs: [{ text }], justify: 'center' }).id;

  it('gives a selected structure an ID that no structure outside the selection has', () => {
    const doc = new Doc();
    const ids = doc.edit('a', () => ['a', 'b', 'c'].map((t, i) => { const a = mol(doc, i * 60); under(doc, i * 60, t); return a; }).concat(mol(doc, 180), mol(doc, 240)));
    const plan = (keyOf?: (atoms: number[]) => string | undefined) => planNumbers(doc, plainMeasure(doc), new Set([ids[3], ids[4]]), { start: 1, style: 'lower', keyOf }).labels.map((l) => l.text);
    expect(plan()).toEqual(['d', 'e']);
    // the same structure as b, outside the selection, shares its ID
    expect(plan((atoms) => (atoms.includes(ids[3]) || atoms.includes(ids[1]) ? 'same' : String(atoms[0])))).toEqual(['b', 'd']);
  });

  it('gives a cation and the counterion grouped with it one number', () => {
    const doc = new Doc();
    const { n, cl, other } = doc.edit('a', () => {
      const n = doc.addAtom(0, 0, 7, { charge: 1, grp: 1 });
      for (const [x, y] of [[12, 0], [-12, 0], [0, 12], [0, -12]]) doc.addBond(n.id, doc.addAtom(x, y, 6, { grp: 1 }).id);
      const cl = doc.addAtom(30, 0, 17, { charge: -1, grp: 1 });
      return { n: n.id, cl: cl.id, other: mol(doc, 90) };
    });
    const m = plainMeasure(doc);
    const all = planNumbers(doc, m, new Set(), { start: 1 }).labels;
    expect(all.map((l) => l.text)).toEqual(['1', '2']);
    expect(all[0].item.atoms).toContain(n);
    expect(all[1].item.atoms).toContain(other);
    // the counterion alone selected numbers its salt
    expect(planNumbers(doc, m, new Set([cl]), { start: 1 }).labels[0].item.atoms).toContain(n);
    // two salts of one cation are not the same compound
    const keys: string[] = [];
    planNumbers(doc, m, new Set(), { start: 1, keyOf: (atoms) => { keys.push(String(atoms.length)); return String(atoms.length); } });
    expect(keys).toContain('1');
    // ungrouped, each ion has its own
    doc.edit('b', () => { for (const a of [...doc.atoms.values()]) if (a.grp) doc.updateAtom(a.id, { grp: undefined }); });
    expect(planNumbers(doc, m, new Set(), { start: 1 }).labels).toHaveLength(3);
  });

  it('gives like-charged compounds in one group a number each, and a scheme\'s cation and anion too', () => {
    let doc = new Doc();
    const ion = (x: number, z: number, charge: number, grpPath: number[]) => doc.addAtom(x, 0, z, { charge, grp: grpPath[0], ...(grpPath.length > 1 ? { grpPath } : {}) }).id;
    const count = () => planNumbers(doc, plainMeasure(doc), new Set(), { start: 1 }).labels.length;
    // three cations and a neutral compound, all in one group
    doc.edit('a', () => { ion(0, 7, 1, [1]); ion(60, 7, 1, [1]); ion(120, 15, 1, [1]); const n = mol(doc, 180); for (const a of doc.fragmentOf(n)) doc.updateAtom(a, { grp: 1 }); });
    expect(count()).toBe(4);
    // a cation and one bromide more: two of them can't be one salt with three cations
    doc.edit('b', () => { ion(240, 35, -1, [1]); });
    expect(count()).toBe(5);
    // two salts, each a group of its own within one group
    doc = new Doc();
    doc.edit('c', () => { ion(0, 7, 1, [1, 2]); ion(20, 17, -1, [1, 2]); ion(100, 7, 1, [1, 3]); ion(120, 35, -1, [1, 3]); });
    expect(count()).toBe(2);
    // sodium sulfate's ions (2 Na+, one 2− ion) are one salt
    doc = new Doc();
    doc.edit('d', () => { ion(0, 11, 1, [1]); ion(20, 16, -2, [1]); ion(40, 11, 1, [1]); });
    expect(count()).toBe(1);
    // a cation and an anion that react, grouped with their arrow, are two compounds
    doc = new Doc();
    doc.edit('e', () => {
      ion(0, 7, 1, [1]); ion(40, 17, -1, [1]);
      doc.addArrow({ tail: { x: 70, y: 0 }, head: { x: 130, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5, grp: 1 });
    });
    expect(count()).toBe(2);
  });

  it('leaves a bare yield, time or concentration, and tells them from the drawing\'s own IDs', () => {
    const after = (texts: string[], opts: { start: number; letters?: boolean } = { start: 1 }): string[] => {
      const doc = new Doc();
      const ed = editorOf(doc);
      const caps = doc.edit('a', () => texts.map((t, i) => { const a = doc.addAtom(i * 200 - 30, 0), b = doc.addAtom(i * 200 + 30, 0); doc.addBond(a.id, b.id); return under(doc, i * 200, t); })) as unknown as number[];
      ed.numberCompounds(opts);
      return caps.map((id) => plainText(doc.captions.get(id)!.runs));
    };
    for (const t of ['95', '2h', '12h', '30s', '1M', '2eq', 'O', 'M']) expect(after([t, 'rt']), t).toEqual([t, 'rt']);
    // IDs of a series, 2h among them
    expect(after(['2a', '2g', '2h'])).toEqual(['1', '2', '3']);
    expect(after(['45', '46', '47'])).toEqual(['1', '2', '3']);
    expect(after(['a', 'b', 'c'])).toEqual(['1', '2', '3']);
    expect(after(['(1)', 'cis-2'])).toEqual(['1', '2']);
  });

  it('leaves a yield under a structure and puts the number below it', () => {
    const doc = new Doc();
    const ed = editorOf(doc);
    const { caps } = doc.edit('a', () => { mol(doc, 0); mol(doc, 200); mol(doc, 400); return { caps: [under(doc, 0, '95%'), under(doc, 200, 'rt'), under(doc, 400, '7')] }; });
    expect(ed.numberCompounds({ start: 1 })).toBe(3);
    expect(caps.map((id) => plainText(doc.captions.get(id)!.runs))).toEqual(['95%', 'rt', '3']);
    const m = plainMeasure(doc);
    const made = [...doc.captions.values()].filter((c) => !caps.includes(c.id));
    expect(made.map((c) => plainText(c.runs))).toEqual(['1', '2']);
    expect(m.captionBox(made[0]).y1).toBeGreaterThan(m.captionBox(doc.captions.get(caps[0])!).y2);
    doc.undo();
    expect(doc.captions.size).toBe(3);
    expect(plainText(doc.captions.get(caps[2])!.runs)).toBe('7');
  });

  it('tells an ID from a short condition', () => {
    for (const t of ['1', '2a', '12ab', "3'", '(±)-4', 'rac-5', 'cis-4', '(R,R,S)-3', '(6)', 'S1', 'SI-2', 'L3', 'a', 'B', 'iv', 'XII']) expect(readsAsId(t), t).toBe(true);
    for (const t of ['95%', 'rt', '2 h', 'H2', 'N2', 'CO2', 'NH3', 'Me', '0 °C', '3 equiv', '−78 °C', 'mm', '']) expect(readsAsId(t), t).toBe(false);
    expect(readsAsId('cmpd 7 b', 'cmpd ', ' b')).toBe(true);
  });
});

describe('Expand Label at a label with two different groups', () => {
  it('counts the wedges it made plain, on one bond, between two and at one end of a chain, and none at a label it says nothing of', () => {
    const counted = (label: string, bonds: 1 | 2, display: 'wedge' | 'hashWedge' | 'hollowWedge' | 'bold' | 'dash' | 'solid' = 'wedge', straight = false): (number | undefined)[] => {
      const doc = new Doc(), L = doc.style.bondLength;
      const id = doc.edit('d', () => {
        const a = doc.addAtom(0, 0, 6, { label }).id, l = doc.addAtom(-L * 0.87, L / 2, 6).id;
        doc.addBond(l, doc.addAtom(-L * 1.73, 0, 8).id);
        doc.addBond(a, l, 1, display);
        if (bonds === 2) { const r = doc.addAtom(L * 0.87, straight ? -L / 2 : L / 2, 6).id; doc.addBond(a, r); doc.addBond(r, doc.addAtom(L * 1.73, 0, 7).id); }
        return a;
      });
      const ed = editorOf(doc);
      ed.sel.atoms = new Set([id]);
      const list = ed.expandableLabels(), mols = new Map<number, string>();
      for (const x of list) if (x.smiles) mols.set(x.id, layout(expandSmiles(doc, x.id, x.smiles)));
      return [ed.expandLabels(list, mols), ed.wedgesMadePlain];
    };
    expect([counted('CHMeEt', 1), counted('CMe(OH)', 2), counted('CMe(OH)CH2', 2)]).toEqual([[1, 1], [1, 1], [1, 1]]);
    expect([counted('CMe(OH)CH2', 2, 'solid'), counted('CMe2', 2), counted('CHMeCH2', 2)]).toEqual([[1, 0], [1, 0], [1, 0]]);
    // (and one of any kind on a straight line, which leaves its group no side)
    for (const kind of ['wedge', 'hashWedge', 'hollowWedge', 'bold', 'dash'] as const) expect(counted('CHOH', 2, kind, true), kind).toEqual([1, 1]);
    expect(counted('CHOH', 2, 'hashWedge')).toEqual([1, 0]);
  });
});
