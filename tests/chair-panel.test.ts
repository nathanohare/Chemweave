// @vitest-environment jsdom
//
// The Chairs tab: which ring it goes by, what it asks and keeps, and what it adds to the drawing. No
// energies are expected here. Which group each compound's better chair has axial follows from the published
// A-values (Cl 0.51 and Schneider and Hoppen, J. Org. Chem. 1978, 43, 3866, 10.1021/jo00414a017; CH3 1.74,
// Booth and Everett, J. Chem. Soc., Chem. Commun. 1976, 278, 10.1039/c39760000278). Locants follow the
// alphabetical order of the substituents' names (IUPAC 2013 recommendations P-31.1.4.3.4, 10.1039/9781849733069).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { addMolfile } from '../src/io/chem-formats';
import { toMolfile } from '../src/chem/molfile';
import { chairRings, chairWork, isAxial, labelPieces, readChair, type ChairRing } from '../src/chem/chair-energy';
import { structureAsChair, chairsDrawing } from '../src/chem/chair-insert';
import { parseChairPrefs, type ChairPrefs } from '../src/chem/chair-prefs';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { ChairPanel, type ChairPanelHooks } from '../src/ui/chair-panel';
import type { Measure } from '../src/editor/arrange';

// a measure that says each letter is 6 wide
const measure = { captionBox: (c: { x: number; y: number; runs: { text: string }[]; justify?: string }) => { const w = 6 * c.runs.reduce((s, r) => s + r.text.length, 0), x = c.justify === 'center' ? c.x - w / 2 : c.x; return { x1: x, y1: c.y - 8, x2: x + w, y2: c.y + 2 }; } } as unknown as Measure;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

function drawn(smi: string, doc = new Doc(), x = 200): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  doc.bulk(() => addMolfile(doc, m.get_molblock(), x, 200));
  m.delete();
  return doc;
}
const canon = (smi: string): string => { const m = RDKit.get_mol(smi), s = m.get_smiles(); m.delete(); return s; };
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, new Set(doc.atoms.keys())).molblock), s = m.get_smiles(); m.delete(); return s; };
function chair(doc: Doc, relation?: 'cis' | 'trans'): ChairRing {
  const got = readChair(doc, chairRings(doc, new Set(doc.atoms.keys()))[0], relation);
  if ('why' in got) throw new Error(got.why);
  return got.chair;
}
const axialIds = (r: ChairRing, c: number) => r.groups.filter((g) => isAxial(c, g.pos, g.up)).map((g) => g.id).sort((p, q) => p - q);
/** Both chairs can be drawn, each with the axial groups it should have, and they are this compound. */
function bothDraw(doc: Doc, r: ChairRing, smi: string): void {
  for (const c of [0, 1]) {
    const out = structureAsChair(doc, r, c);
    expect(out, `${smi} chair ${c}`).not.toBeNull();
    const back = readChair(out!, r.atoms);
    if (!('chair' in back)) throw new Error(back.why);
    expect(axialIds(back.chair, back.chair.drawn!), `${smi} chair ${c}`).toEqual(axialIds(r, c));
    // (a chair has to show one hand of a center the drawing leaves open)
    const plain = (x: string) => (smi.includes('@') ? x : x.replace(/\[C@+H?\]/g, 'C'));
    expect(canon(plain(smilesOf(out!))), `${smi} chair ${c}`).toBe(canon(smi));
  }
  expect(chairsDrawing(doc, r, [0, 1], measure)).not.toBeNull();
}

describe('groups that differ in what a formula leaves out', () => {
  it('as typed labels, isotopes in another place, chains that branch far out and E or Z too', () => {
    const relabel = (one: string, two: string) => { const d = drawn('C[C@H]1CC[C@@H](C)CC1'), [p, q] = chair(d).groups; d.edit('x', () => { d.updateAtom(p.id, { label: one }); d.updateAtom(q.id, { label: two }); }); return chairWork(chair(d)).equal; };
    expect([relabel('CD3', 'CH3'), relabel('OD', 'OH'), relabel('C8H17', 'C9H19')]).toEqual([false, false, false]);
    expect([relabel('CD3', 'CD3'), relabel('OMe', 'OMe')]).toEqual([true, true]);
    for (const smi of ['[2H]C([2H])C[C@H]1CC[C@@H](C([2H])([2H])C)CC1', 'CCCCCCCCCC[C@H]1CC[C@@H](CCCCCCCC(C)C)CC1', 'C/C=C/[C@H]1CC[C@@H](/C=C\\C)CC1']) expect(chairWork(chair(drawn(smi))).equal, smi).toBe(false);
    expect(chairWork(chair(drawn('c1ccccc1[C@H]1CC[C@@H](c2ccccc2)CC1'))).equal).toBe(true);
  });
  it('are read again when a wedge is added inside one', () => {
    const t = panel(drawn('CCC(C)[C@H]1CC[C@@H](C(C)CC)CC1')), d = t.h.doc;
    expect(t.el.textContent).toContain('equal energy');
    const g = chair(d).groups[0], bond = [...d.adj.get(g.id)!].find((b) => { const x = d.bonds.get(b)!; return x.a1 !== g.at && x.a2 !== g.at; })!, e = d.bonds.get(bond)!;
    d.edit('x', () => d.updateBond(bond, { a1: g.id, a2: e.a1 === g.id ? e.a2 : e.a1, display: 'wedge' }));
    t.p.refresh();
    expect(t.el.textContent).not.toContain('have equal energy');
  });
  it('never make the two chairs equal', () => {
    // (cis-1,4 with an octyl and a nonyl; two sec-butyl groups of the same hand on cis-1,2 carbons, whose chairs are not mirror images)
    for (const smi of ['CCCCCCCC[C@H]1CC[C@@H](CCCCCCCCC)CC1', 'CC[C@@H](C)[C@H]1CCCC[C@H]1[C@H](C)CC', '[2H]C([2H])([2H])[C@H]1CC[C@@H](C)CC1']) expect(chairWork(chair(drawn(smi))).equal, smi).toBe(false);
    for (const smi of ['CCCCCCCC[C@H]1CC[C@@H](CCCCCCCC)CC1', 'C[C@H]1CC[C@@H](C)CC1']) expect(chairWork(chair(drawn(smi))).equal, smi).toBe(true);
  });
  it('keep a CD3 and a CH3 on one carbon on their own sides', () => {
    const smi = '[2H]C([2H])([2H])[C@]1(C)CC[C@H](Cl)CC1', doc = drawn(smi);
    bothDraw(doc, chair(doc), smi);
  });
});

describe('chairs put on the drawing', () => {
  it('have one group on the side its projection shows it, however the ring lies on the page', () => {
    for (const smi of ['CC1CCCCC1', 'C1CCCCC1C', 'CC(C)(C)C1CCCCC1']) for (const turn of [0, 1, 2.5]) for (const flip of [1, -1]) {
      const doc = drawn(smi);
      doc.edit('x', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { x: flip * a.x * Math.cos(turn) - a.y * Math.sin(turn), y: flip * a.x * Math.sin(turn) + a.y * Math.cos(turn) }); });
      const r = chair(doc), [g] = r.groups;
      for (const c of [0, 1]) { const out = structureAsChair(doc, r, c)!; expect(out.atoms.get(g.id)!.y < out.atoms.get(g.at)!.y, `${smi} ${turn} ${flip} ${c}`).toBe(g.up); }
    }
  });
  it('are the two chairs of cyclohexane itself, not one of them twice', () => {
    const doc = drawn('C1CCCCC1'), r = chair(doc);
    const low = [0, 1].map((c) => { const out = structureAsChair(doc, r, c)!, back = readChair(out, r.atoms); if (!('chair' in back)) throw new Error(back.why); return isAxial(back.chair.drawn!, back.chair.atoms.indexOf(r.atoms[0]), true); });
    expect(low[0]).not.toBe(low[1]);
    // (no source needed: chair 0 is by definition the one whose bond up from place 0 is axial)
    expect(low[0]).toBe(isAxial(0, 0, true));
  });
  it('are the cis or trans compound the reader said, where the drawing shows neither', () => {
    for (const [flat, cis, trans] of [
      ['CC1CCC(C)CC1', 'C[C@H]1CC[C@@H](C)CC1', 'C[C@H]1CC[C@H](C)CC1'],
      ['CC1CCC(O)CC1', 'C[C@H]1CC[C@@H](O)CC1', 'C[C@H]1CC[C@H](O)CC1'],
    ]) for (const shape of ['flat', 'chair', 'chair-flip'] as const) {
      const doc = drawn(flat), vr = viewRingOf(doc, doc.atoms.keys());
      if (shape !== 'flat' && 'ring' in vr) doc.edit('x', () => stepRing(doc, vr.ring, shape));
      if (!chair(doc).unknown) continue;
      bothDraw(doc, chair(doc, 'cis'), cis);
      bothDraw(doc, chair(doc, 'trans'), trans);
    }
  });

  it('work with two like groups on one carbon', () => {
    for (const smi of ['CC1CCCCC1(C)C', 'CC1CCCC(C)(C)C1', 'CC1CCC(C)(C)CC1', 'CC1(C)CCCC(O)C1', 'CC1(C)CCCCC1(C)C', 'CC1(C)CCCC[C@H]1O']) {
      const doc = drawn(smi);
      bothDraw(doc, chair(doc), smi);
      const vr = viewRingOf(doc, doc.atoms.keys());
      if ('ring' in vr) doc.edit('x', () => stepRing(doc, vr.ring, 'chair'));
      bothDraw(doc, chair(doc), smi);
    }
  });

  it('are redrawn from a chair drawn by hand or turned on the page', () => {
    for (const smi of ['CC1CCCCC1', 'C[C@H]1CC[C@H](C)CC1', 'C[C@@H]1CCCC[C@H]1Cl']) for (const turn of [0, 35, 80, 140]) for (const s of ['chair', 'chair-flip'] as const) {
      const doc = drawn(smi), vr = viewRingOf(doc, doc.atoms.keys());
      if (!('ring' in vr)) throw new Error(vr.why);
      doc.edit('x', () => {
        stepRing(doc, vr.ring, s);
        // (each group's bond a little off, then the whole turned)
        for (const sub of vr.ring.subs) { const a = doc.atoms.get(sub.at)!, b = doc.atoms.get(sub.first)!, t = 0.3; doc.updateAtom(b.id, { x: a.x + (b.x - a.x) * Math.cos(t) - (b.y - a.y) * Math.sin(t), y: a.y + (b.x - a.x) * Math.sin(t) + (b.y - a.y) * Math.cos(t) }); }
        const t = (turn * Math.PI) / 180;
        for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { x: a.x * Math.cos(t) - a.y * Math.sin(t), y: a.x * Math.sin(t) + a.y * Math.cos(t) });
      });
      const r = chair(doc);
      if (!r.unknown) for (const c of [0, 1]) {
        const out = structureAsChair(doc, r, c), back = out && readChair(out, r.atoms);
        expect(back && 'chair' in back && axialIds(back.chair, back.chair.drawn!), `${smi} ${s} ${turn}`).toEqual(axialIds(r, c));
      }
    }
  });

  it('keep a bond to the middle of a ring on the copy of that ring', () => {
    const doc = drawn('CC1CCCCC1'), me = chair(doc).groups[0].id;
    doc.edit('x', () => {
      const cp = [0, 1, 2, 3, 4].map((i) => doc.addAtom(400 + 12 * Math.cos(i * 1.2566), 200 + 12 * Math.sin(i * 1.2566), 6).id);
      cp.forEach((a, i) => doc.addBond(a, cp[(i + 1) % 5], i % 2 ? 2 : 1));
      const link = doc.addAtom(360, 200, 26).id, mid = doc.addAtom(400, 200, 6, { multi: cp }).id;
      doc.addBond(me, link, 1);
      doc.addBond(link, mid, 1);
    });
    const got = chairsDrawing(doc, chair(doc), [0, 1], measure)!;
    const points = [...got.doc.atoms.values()].filter((a) => a.multi);
    expect(points).toHaveLength(2);
    for (const p of points) { expect(p.multi).toHaveLength(5); for (const id of p.multi!) expect(got.doc.atoms.get(id)?.z).toBe(6); }
    expect(points[0].multi!.some((id) => points[1].multi!.includes(id))).toBe(false);
  });
});

describe('what the ring is read as', () => {
  it('R1 and R2 are different groups, with no A-value; R1 and R1 are alike', () => {
    const doc = drawn('C[C@H]1CC[C@@H](C)CC1'), [a, b] = chair(doc).groups;
    const label = (p: string, q: string) => { doc.edit('x', () => { doc.updateAtom(a.id, { label: p }); doc.updateAtom(b.id, { label: q }); }); return chairWork(chair(doc)); };
    const two = label('R1', 'R2');
    expect([two.equal, two.diff, two.missing, two.confidence]).toEqual([false, null, ['R1', 'R2'], 'low']);
    expect(label('R1', 'R1').equal).toBe(true);
  });

  it('numbers the carbons in the alphabetical order of the groups’ names', () => {
    for (const [smi, first] of [['CC1CCCCC1Cl', 'Cl'], ['CC1CCCCC1I', 'I'], ['CC1CCCC(F)C1', 'F'], ['CC1CCCCC1C(C)(C)C', 'tBu'], ['CC1CCCCC1C(C)C', 'iPr'], ['CC1CCCC(Br)C1', 'Br'], ['ClC1CCCCC1C(=O)OCC', 'CO2Et']]) {
      expect(chair(drawn(smi)).groups.find((g) => g.loc === 1)!.label, smi).toBe(first);
    }
  });

  it('a radical in the ring has no chairs to compare, and tert-butyl’s published values are close enough for high confidence', () => {
    expect(() => chair(drawn('C[CH]1CCCCC1'))).not.toThrow();
    expect(() => chair(drawn('[CH]1CCCCC1C'))).toThrow(/radical/);
    expect(chairWork(chair(drawn('CC(C)(C)C1CCCCC1'))).confidence).toBe('high');
  });
});

/** A panel on a drawing, with what it told the program. */
function panel(first: Doc, own: Partial<ChairPrefs> = {}) {
  const h = { doc: first as Doc, sel: new Set<number>(), last: null as number | null, bond: null as [number, number] | null, told: 0, drawing: true, put: [] as string[] };
  const prefs = parseChairPrefs({ open: true, ...own }), el = document.createElement('section');
  document.body.replaceChildren(el);
  const hooks: ChairPanelHooks = {
    doc: () => h.doc, drawing: () => h.drawing, selected: () => h.sel, last: () => h.last, prefs, save: () => undefined, told: () => { h.told++; }, rs: () => undefined,
    insert: (_r, what) => { h.put.push(what); }, paint: () => undefined, bond: () => h.bond, newman: () => undefined, front: () => undefined,
  };
  const p = new ChairPanel(el, hooks);
  p.refresh();
  const at = <T extends HTMLElement>(k: string) => el.querySelector<T>(`[data-at="${k}"]`);
  const set = (k: string, v: string | boolean) => { const x = at<HTMLInputElement>(k)!; if (typeof v === 'boolean') x.checked = v; else x.value = v; x.dispatchEvent(new Event('change', { bubbles: true })); };
  const captions = () => [...el.querySelectorAll('figcaption')].map((x) => x.textContent);
  return { p, h, el, at, set, captions, all: () => new Set(h.doc.atoms.keys()) };
}

describe('the ring it goes by', () => {
  it('the only one, with nothing selected', () => {
    const t = panel(drawn('CC1CCCCC1'));
    expect(t.el.querySelectorAll('.chairs-card')).toHaveLength(2);
  });
  it('one in any of the structures selected, and one there are chairs for before one there are none for', () => {
    const t = panel(drawn('CC1CCCCC1', drawn('CC(=O)O'), 500));
    t.h.sel = t.all();
    t.p.refresh();
    expect(t.el.querySelectorAll('.chairs-card')).toHaveLength(2);
    expect(panel(drawn('C1CCNCC1C1CCCCC1')).el.querySelectorAll('.chairs-card')).toHaveLength(2);
    expect(chairRings(drawn('CC1CCCCC1.OC1CCCCC1'), new Set([...Array(40).keys()]))).toHaveLength(2);
  });
  it('the one of the structure whose line in Analysis was clicked', () => {
    const doc = drawn('CC1CCCCC1.ClC1CCCCC1'), t = panel(doc), cl = [...doc.atoms.values()].find((a) => a.z === 17)!;
    t.p.show(doc.fragmentOf(cl.id));
    expect(t.el.querySelector('.chairs-t')!.textContent).toContain('Cl axial');
  });
});

describe('cis or trans', () => {
  const doc = () => drawn('CC1CCC(C)CC1');
  it('is asked, can be changed, and holds whichever atom is selected', () => {
    const t = panel(doc());
    t.at('trans')!.click();
    expect(t.at<HTMLSelectElement>('relation')!.value).toBe('trans');
    for (const id of t.all()) { t.h.sel = new Set([id]); t.p.refresh(); expect(t.at('relation'), String(id)).not.toBeNull(); }
    t.set('relation', 'cis');
    expect(t.el.textContent).toContain('equal energy');
    expect(t.h.told).toBe(2);
  });
  it('is asked again of another drawing, and of another compound on the same atoms', () => {
    const t = panel(doc());
    t.at('trans')!.click();
    const was = t.h.doc;
    t.h.doc = drawn('CC1CCC(O)CC1');
    t.p.refresh();
    expect(t.at('trans')).not.toBeNull();
    t.h.doc = was;
    t.p.refresh();
    expect(t.at('trans')).toBeNull();
    was.edit('x', () => was.updateAtom(chair(was).groups[0].id, { z: 17 }));
    t.p.refresh();
    expect(t.at('trans')).not.toBeNull();
  });
});

describe('the projections', () => {
  it('an axial cost shows its group with the ring, though the carbon beside it has a group too', () => {
    const t = panel(drawn('C[C@@H]1CCCC[C@H]1C'));
    for (const n of [0, 1]) for (let again = 0; again < 2; again++) {
      t.at(`see${n}`)!.click();
      const says = t.captions();
      expect(says.every((x) => /CH3\/C\d|C\d\/CH3/.test(x!)), says.join()).toBe(true);
      expect(says.map((x) => /gauche|anti/.exec(x!)![0]).sort()).toEqual(['anti', 'gauche']);
    }
  });
  it('look down a bond selected again', () => {
    const d = drawn('C[C@@H]1CCCC[C@H]1C'), r = chair(d), t = panel(d);
    const on: [number, number] = [r.atoms[r.loc.indexOf(3)], r.atoms[r.loc.indexOf(4)]];
    const seen = () => t.at<HTMLSelectElement>('bond')!.selectedOptions[0].textContent;
    t.h.bond = on;
    t.p.refresh();
    expect(seen()).toBe('C3 → C4');
    t.at('see0')!.click();
    t.h.bond = null;
    t.p.refresh();
    t.h.bond = on;
    t.p.refresh();
    expect(seen()).toBe('C3 → C4');
  });
});

it('Reverse Direction looks down the same bond from its other end, with the same two groups', () => {
  const t = panel(drawn('C[C@@H]1CCCC[C@H]1C')), way = () => t.at<HTMLSelectElement>('bond')!.selectedOptions[0].textContent;
  t.at('see2')!.click();
  const [was, says] = [way(), t.captions()];
  t.at('swap')!.click();
  expect([was, way()]).toEqual(['C1 → C2', 'C2 → C1']);
  expect(t.captions()).toEqual(says);
  t.at('swap')!.click();
  expect(way()).toBe('C1 → C2');
});

describe('Reverse Direction', () => {
  it('keeps a 1,3-diaxial pair with Whole Ring', () => {
    // (cis-1,3: both methyls axial in one chair; the two gem-dimethyls 1,3 to each other: a pair in both)
    for (const [smi, pairs] of [['C[C@H]1C[C@@H](Cl)CCC1', 1], ['CC1(C)CC(C)(C)CCC1', 2]] as const) {
      const t = panel(drawn(smi)), row = [...t.el.querySelectorAll('tr')].findIndex((x) => /diaxial/.test(x.textContent!)) - 1;
      t.at(`see${row}`)!.click();
      const was = t.captions();
      expect(was.filter((x) => /1,3-diaxial/.test(x!)).length, smi).toBe(pairs);
      t.at('swap')!.click();
      expect(t.captions().map((x) => x!.replace('back', 'front')), smi).toEqual(was);
    }
  });
  it('with Whole Ring ticked by hand, finds the pair at whichever end it is', () => {
    const t = panel(drawn('C[C@H]1C[C@@H](Cl)CCC1')), r = chair(t.h.doc!), at = (n: number) => r.loc.indexOf(n);
    t.at('newman')!.click();
    const bond = t.at<HTMLSelectElement>('bond')!;
    bond.value = `${at(6)},${at(1)}`;
    bond.dispatchEvent(new Event('change', { bubbles: true }));
    t.set('whole', true);
    expect(t.captions().join()).toMatch(/1,3-diaxial/);
  });
  it('keeps the answers in Practice, and the next click of an axial cost still shows its other bond', () => {
    const t = panel(drawn('C[C@@H]1CCCC[C@H]1C')), way = () => t.at<HTMLSelectElement>('bond')!.selectedOptions[0].textContent;
    t.at('see0')!.click();
    t.at('swap')!.click();
    expect(way()).toBe('C6 → C1');
    t.at('see0')!.click();
    expect(way()).toBe('C1 → C2');
    t.set('practice', true);
    t.at('say0gauche')!.click();
    const says = t.captions()[0]!;
    expect(says).toMatch(/Correct|Not quite/);
    t.at('swap')!.click();
    expect(t.captions()[0]).toMatch(/Correct|Not quite/);
  });
});

it.each([true, false])('pointing at a row, or at one carbon in it, shows those carbons’ numbers on both chairs (Atom Numbers: %s)', (numbers) => {
  const t = panel(drawn('C[C@@H]1CCCC[C@H]1C'), { numbers });
  const point = (el: Element, on: boolean) => el.dispatchEvent(new Event(on ? 'pointerover' : 'pointerout', { bubbles: true }));
  const lit = () => [...t.el.querySelectorAll('.cc-n.lit')].map((x) => x.textContent);
  const both = t.at('see2')!.closest('tr')!, one = both.querySelectorAll('.chairs-c')[1];
  expect(lit()).toEqual([]);
  point(both, true);
  expect(lit()).toEqual(['C1', 'C2', 'C1', 'C2']);
  point(both, false);
  point(one, true);
  expect(lit()).toEqual(['C2', 'C2']);
  point(one, false);
  expect(lit()).toEqual([]);
});

it('a value typed as 0 stays in the chair it is for', () => {
  const t = panel(drawn('CC1CCCCC1')), boxes = () => t.el.querySelectorAll('input[data-key]').length, box = t.el.querySelector<HTMLInputElement>('input[data-key]')!;
  expect(boxes()).toBe(1);
  box.value = '0';
  box.dispatchEvent(new Event('change', { bubbles: true }));
  expect(boxes()).toBe(1);
});

it('the wide window is out of sight on a tab with no drawing, and comes back', () => {
  const t = panel(drawn('CC1CCCCC1')), box = () => document.querySelector<HTMLElement>('.chair-float')!;
  t.at('expand')!.click();
  expect(box().hidden).toBe(false);
  const go = (on: boolean) => { t.h.drawing = on; t.p.refresh(); };
  go(false);
  expect(box().hidden).toBe(true);
  t.p.open();
  expect(box().hidden).toBe(true);
  go(true);
  expect(box().hidden).toBe(false);
  t.p.close();
});

it('a charge is raised and a t- is italic', () => {
  expect(labelPieces('CO2−')).toEqual([{ text: 'CO' }, { text: '2', sub: true }, { text: '−', sup: true }]);
  expect(labelPieces('t-Bu')).toEqual([{ text: 't', italic: true }, { text: '-Bu' }]);
});

describe('Practice', () => {
  it('stays on when the wide window goes back to the Side Panel', () => {
    const t = panel(drawn('CC1CCCCC1'));
    t.set('practice', true);
    t.at('expand')!.click();
    t.p.expand(false);
    expect([t.p.summary(t.all()), t.at<HTMLInputElement>('practice')!.checked]).toEqual(['Practice', true]);
  });
  it('keeps the answer back from Analysis and Insert until one is chosen', () => {
    const t = panel(drawn('CC1CCCCC1')), says = () => t.p.summary(t.all());
    expect(says()).toMatch(/95%/);
    t.set('practice', true);
    expect([says(), t.h.told]).toEqual(['Practice', 1]);
    t.at('insert')!.click();
    const off = [...document.querySelectorAll<HTMLButtonElement>('.context-menu button, .popup-menu button')].filter((b) => b.disabled || b.getAttribute('aria-disabled') === 'true').map((b) => b.textContent);
    expect(off.join()).toMatch(/Energies.*More Stable/);
    t.at('guess0')!.click();
    expect(says()).toMatch(/95%/);
    t.set('practice', true);
    t.p.close();
    expect(says()).toMatch(/95%/);
  });
});

it('Analysis says when a sum is of low confidence, and the table follows a label', () => {
  const t = panel(drawn('C[C@H]1CC[C@@](C)(O)CC1'));
  expect(t.p.summary(t.all())).toMatch(/low confidence/);
  const me = drawn('CC1CCCCC1'), u = panel(me);
  me.edit('x', () => me.updateAtom(chair(me).groups[0].id, { label: 'Me' }));
  u.p.refresh();
  expect(u.el.querySelector('.chairs-t')!.textContent).toContain('C1 Me axial');
});
