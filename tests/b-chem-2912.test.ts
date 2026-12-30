// @vitest-environment jsdom
//
// Small chemistry fixes: marks left behind by a table row, cycles kept as drawn, π orbitals beside a hydrogen bond, arrows onto a metal's
// carbanion, reactions of Chem4Word files, charges in numbered repeat groups and rows of pasted SD records.

import { describe, expect, it } from 'vitest';
import { Doc, type Entity, type Shape, type TableData } from '../src/model';
import { planNumbers, structureKeys } from '../src/chem/compound-numbers';
import { counterionPartner } from '../src/chem/counterion';
import { placesOn } from '../src/chem/cycle-path';
import { pushArrow, pushPins } from '../src/chem/mechanism';
import { putOrbital } from '../src/chem/orbitals';
import { piSystems } from '../src/chem/pi-system';
import { makePin } from '../src/chem/pins';
import { readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { resonanceOf } from '../src/chem/resonance';
import { fillRings } from '../src/chem/ring-fill';
import { refitTableFigures } from '../src/editor/table-figs';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { addMolfileRow } from '../src/io/sd-paste';
import { bracketsAround } from '../src/objects';
import { deleteRow, emptyTable, layoutTable } from '../src/table';
import { arialWidth } from '../src/text-metrics';

const layoutOf = (t: TableData) => layoutTable(t, 10, (s, size) => arialWidth(s, size));
/** The look of an electron-pushing arrow. */
const PUSH = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as const;

describe('small chemistry fixes', () => {
  it('a deleted table row takes the lone pairs, dots, signs and orbitals of its structures with it', () => {
    const d = new Doc(), t = emptyTable(2, 1, 10), lay = layoutOf(t);
    let table = 0;
    d.edit('Table', () => { table = d.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id; });
    const change = (f: () => void) => d.edit('Change', () => {
      f();
      refitTableFigures(d, new Map((d as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before), plainMeasure(d), layoutOf);
    });
    const marked = (y: number) => {
      const x = lay.width / 2, a = d.addAtom(x, y, 8).id;
      for (const symbol of ['LonePair', 'Electron', 'CirclePlus']) d.addShape({ kind: 'symbol', symbol, x1: x - 2, y1: y - 8, x2: x + 2, y2: y - 6, pin: makePin(d, 'atom', [a], { x, y: y - 7 }) ?? undefined } as Omit<Shape, 'id'>);
      const b = d.addAtom(x + d.style.bondLength, y, 6).id;
      d.addBond(a, b, 1);
      const p = pushArrow(d, plainMeasure(d), { kind: 'bond', id: d.bondBetween(a, b)!.id }, { kind: 'atom', id: a })!;
      d.addArrow({ ...PUSH, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(d, p) });
      putOrbital(d, { kind: 'p' } as Parameters<typeof putOrbital>[1], { x, y }, a);
      return [a, b];
    };
    let kept: number[] = [];
    change(() => { kept = marked((lay.ys[0] + lay.ys[1]) / 2); marked((lay.ys[1] + lay.ys[2]) / 2); });
    const all = d.shapes.size - 1, before = d.contentsKey;
    change(() => d.updateShape(table, { table: deleteRow(d.shapes.get(table)!.table!, 1) }));
    // (the row above keeps its own)
    expect([...d.atoms.keys()]).toEqual(kept);
    expect([...d.arrows.values()].every((r) => kept.includes(r.pin!.tail!.ref[0]))).toBe(true);
    expect(d.arrows.size).toBe(1);
    expect(d.shapes.size - 1).toBe(all / 2);
    expect([...d.shapes.values()].every((s) => s.id === table || kept.includes(s.pin?.ref[0] ?? -1))).toBe(true);
    d.undo();
    expect(d.arrows.size).toBe(2);
    expect(d.shapes.size - 1).toBe(all);
    expect(d.contentsKey).toBe(before);
  });

  it('Clean Up Cycle keeps more species in place where their steps go as much one way round as the other', () => {
    const e = { c: { x: 0, y: 0 }, rx: 100, ry: 100 }, rad = Math.PI / 180;
    const at = (ts: number[]) => placesOn(e, ts.map((t) => ({ x: 100 * Math.cos(t * rad), y: 100 * Math.sin(t * rad) }))).map((q) => (Math.round(Math.atan2(q.y, q.x) / rad) + 360) % 360);
    // (the last two change places, the other two stay)
    expect(at([0, 45, 225, 90])).toEqual([0, 45, 90, 225]);
    expect(at([0, 90, 135, 45])).toEqual([0, 135, 90, 45]);
    // (the first two the wrong way round: the rest say which way it goes, and it is kept)
    expect(at([60, 0, 120, 180, 240, 300])).toEqual([60, 120, 180, 240, 300, 0]);
    // (in order already, either way round: as they are)
    expect(at([0, 90, 200, 280])).toEqual([0, 90, 200, 280]);
    expect(at([0, 280, 200, 90])).toEqual([0, 280, 200, 90]);
  });

  it('π orbitals say nothing of a group in another molecule across a hydrogen bond', () => {
    const d = new Doc();
    let c = 0, o = 0, ph = 0;
    d.edit('Draw', () => { c = d.addAtom(0, 0, 6).id; o = d.addAtom(14, 0, 8).id; ph = d.addAtom(40, 0, 6, { label: 'Ph' }).id; d.addBond(c, o, 2); d.addBond(o, ph, 1, 'hydrogen'); });
    const folded = (id: number) => { const got = piSystems(d, [c, id]); return typeof got === 'string' ? got : got[0].folded; };
    expect(folded(o)).toBeUndefined();
    // (nor do its resonance structures)
    const forms = resonanceOf(d, [c, o]);
    expect(typeof forms === 'string' ? forms : forms.notes.join()).not.toMatch(/folded|Expand/);
    // (one bonded to it still does)
    d.edit('Bond', () => { const s = d.addAtom(-14, 0, 6, { label: 'Ph' }); d.addBond(c, s.id, 1); });
    expect(folded(o)).toBe('Ph');
  });

  it('an arrow onto a carbanion on a metal, whose pair stays, is past an octet', () => {
    const d = new Doc(), L = d.style.bondLength, m = plainMeasure(d);
    let li = 0, c = 0, br = 0;
    d.edit('Draw', () => { li = d.addAtom(0, 0, 3).id; c = d.addAtom(L, 0, 6, { charge: -1 }).id; br = d.addAtom(3 * L, 0, 35, { charge: -1 }).id; d.addBond(li, c, 1); });
    const says = () => {
      const p = pushArrow(d, m, { kind: 'atom', id: br }, { kind: 'atom', id: c })!;
      d.edit('Arrow', () => { d.addArrow({ ...PUSH, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(d, p) }); });
      const got = readPushes(d, m, [...d.arrows.values()]).issues.filter((i) => i.level === 'error').map((i) => i.text);
      d.undo();
      return got;
    };
    expect(says().join()).toMatch(/4 bonds \(counting its 2 H\) and a lone pair: more than an octet/);
    // (a carbon that keeps two pairs)
    d.edit('Charge', () => d.updateAtom(c, { charge: -2 }));
    expect(says().join()).toMatch(/2 lone pairs: more than an octet/);
    // (methyllithium's carbon with no charge has no such pair: five bonds as before; a carbenium's room is let be)
    d.edit('Charge', () => d.updateAtom(c, { charge: 0 }));
    expect(says().join()).toMatch(/5 bonds/);
    d.edit('Charge', () => d.updateAtom(c, { charge: 1 }));
    expect(says()).toEqual([]);
  });

  it('an ylide on a metal, whose C− is the pair of its bond to the metal, is not', () => {
    // Pd–CH2−–P+ with the bond to phosphorus or to palladium pushed onto the carbon, and Pd–CH2=P with its π bond
    for (const [charge, order] of [[-1, 1], [0, 2]]) for (const from of ['P', 'Pd']) {
      const d = new Doc(), L = d.style.bondLength, m = plainMeasure(d), ends: Record<string, number> = {};
      let c = 0;
      d.edit('Draw', () => {
        c = d.addAtom(0, 0, 6, { charge }).id;
        ends.Pd = d.addBond(d.addAtom(-L, 0, 46).id, c, 1).id;
        const p = d.addAtom(L, 0, 15, { charge: -charge }).id;
        ends.P = d.addBond(c, p, order).id;
        for (const [x, y] of [[2, 0], [1.5, 1], [1.5, -1]]) d.addBond(p, d.addAtom(x * L, y * L, 6).id, 1);
        for (const y of [L, -L]) d.addBond(c, d.addAtom(0, y, 1).id, 1);
      });
      const p = pushArrow(d, m, { kind: 'bond', id: ends[from] }, { kind: 'atom', id: c })!;
      d.edit('Arrow', () => { d.addArrow({ ...PUSH, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(d, p) }); });
      expect(readPushes(d, m, [...d.arrows.values()]).issues.filter((i) => /octet/.test(i.text)), `${from} ${charge}`).toEqual([]);
    }
  });

  it('the agents of a Chem4Word reaction with no arrow stand over the arrow', () => {
    const mol = (id: string, el: string) => `<molecule id="${id}"><atomArray><atom id="${id}a" elementType="${el}" x2="0" y2="0"/><atom id="${id}b" elementType="C" x2="20" y2="0"/></atomArray><bondArray><bond atomRefs2="${id}a ${id}b" order="S"/></bondArray></molecule>`;
    const file = (ns: string) => `<cml xmlns="http://www.xml-cml.org/schema"${ns}><reaction><reactantList><reactant>${mol('m1', 'O')}</reactant></reactantList><spectatorList><spectator>${mol('m2', 'N')}</spectator></spectatorList><productList><product>${mol('m3', 'S')}</product></productList></reaction></cml>`;
    for (const ns of ['', ' xmlns:c4w="http://www.chem4word.com/cml"']) {
      const scene = readScene('cml', file(ns))!;
      expect(!!scene.yDown).toBe(!!ns);
      const d = sceneToDoc(scene, new Doc().style).doc, y = (z: number) => [...d.atoms.values()].find((a) => a.z === z)!.y;
      expect(y(7)).toBeLessThan([...d.arrows.values()][0].tail.y);
      expect(y(8)).toBeCloseTo(y(16), 6);
    }
  });

  it('a charge in a numbered repeat group counts as many times as the group says when a salt is paired or numbered', () => {
    // CH3–[CH2–NH2⁺]2–CH3 with one chloride grouped: one more is needed
    const d = new Doc();
    let ion = 0;
    const cl: number[] = [];
    d.edit('Draw', () => {
      const a = [0, 1, 2, 3].map((i) => d.addAtom(100 + i * 12.47, i % 2 ? 92.8 : 100, i === 2 ? 7 : 6, { grp: 1, ...(i === 2 ? { charge: 1 } : {}) }));
      for (let i = 0; i < 3; i++) d.addBond(a[i].id, a[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 106, y1: 84, x2: 131, y2: 108 }, 'square');
      d.addShape({ ...l, grp: 1 }); d.addShape({ ...r, grp: 1, repeat: '2' });
      cl.push(d.addAtom(120, 130, 17, { charge: -1, grp: 1 }).id);
      ion = d.addCaption({ x: 145, y: 110, runs: [{ t: 'Cl⁻' }] } as Parameters<Doc['addCaption']>[0]).id;
    });
    const partner = () => counterionPartner(d, ion, -1, () => ({ x1: 143, y1: 102, x2: 157, y2: 112 }), () => -1);
    expect(partner()?.atoms.length).toBeGreaterThan(0);
    // (one typed inside the brackets is there for each unit: balanced already)
    d.edit('Inside', () => { d.removeAtom(cl.pop()!); d.addCaption({ x: 120, y: 98, grp: 1, runs: [{ t: 'Cl⁻' }] } as Parameters<Doc['addCaption']>[0]); });
    const at = new Map([...d.captions.keys()].map((id) => [id, id === ion ? { x1: 143, y1: 102, x2: 157, y2: 112 } : { x1: 114, y1: 90, x2: 124, y2: 98 }]));
    expect(counterionPartner(d, ion, -1, (id) => at.get(id)!, () => -1)).toBeNull();
    d.undo();
    // (with the second chloride drawn too, it is balanced: no partner, and one compound to number, not three)
    d.edit('Second', () => { d.removeCaption(ion); cl.push(d.addAtom(105, 130, 17, { charge: -1, grp: 1 }).id); });
    const plan = planNumbers(d, plainMeasure(d), new Set(), { start: 1 } as Parameters<typeof planNumbers>[3]);
    expect(plan.labels.length).toBe(1);
    // (and with the second one typed)
    d.edit('Typed', () => { d.removeAtom(cl.pop()!); d.addCaption({ x: 100, y: 134, grp: 1, runs: [{ text: 'Cl⁻' }] }); });
    expect(planNumbers(d, plainMeasure(d), new Set(), { start: 1 } as Parameters<typeof planNumbers>[3]).labels.length).toBe(1);
  });

  it('an ion typed inside the brackets of a numbered repeat group is there for each unit in the key of its salt', async () => {
    // CH3–[CH2–NH2⁺]2–CH3 with a chloride inside the brackets, or 2 Cl⁻ outside them: the same salt; not the one with a single chloride
    const key = async (text: string, x: number, y: number) => {
      const d = new Doc();
      d.edit('Draw', () => {
        const a = [0, 1, 2, 3].map((i) => d.addAtom(100 + i * 12.47, i % 2 ? 92.8 : 100, i === 2 ? 7 : 6, { grp: 1, ...(i === 2 ? { charge: 1 } : {}) }));
        for (let i = 0; i < 3; i++) d.addBond(a[i].id, a[i + 1].id, 1);
        const [l, r] = bracketsAround({ x1: 106, y1: 76, x2: 131, y2: 108 }, 'square');
        d.addShape({ ...l, grp: 1 }); d.addShape({ ...r, grp: 1, repeat: '2' });
        d.addCaption({ x, y, grp: 1, runs: [{ text }] });
      });
      // (each molfile as itself, its ions apart: the keys are what is compared)
      const analyze = async (mols: { molblock: string }[]) => ({ results: mols.map(({ molblock }) => { const n = Number(molblock.split('\n')[3].slice(0, 3)), cl = (molblock.match(/ Cl /g) ?? []).length; return { smiles: cl ? Array(cl).fill('[Cl-]').join('.') : `C${n}` }; }) });
      return [...(await structureKeys(d, d.fragments(), analyze as Parameters<typeof structureKeys>[2])).values()][0];
    };
    const inside = await key('Cl⁻', 113, 86);
    expect(inside.match(/Cl/g)).toHaveLength(2);
    expect(inside).toBe(await key('2 Cl⁻', 113, 134));
    expect((await key('Cl⁻', 113, 134)).match(/Cl/g)).toHaveLength(1);
  });

  it('pasted SD records keep their gap from each other\'s repeat brackets', () => {
    // Propane's middle CH2 in brackets, n = 5 (BIOVIA CTfile Formats: M  STY, SAL, SBL, SMT, SDI), with brackets far out from it
    const rec = ['p', '  test', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
      ...[[0, 0], [1.3, 0.75], [2.6, 0]].map(([x, y]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`),
      '  1  2  1  0', '  2  3  1  0', 'M  STY  1   1 GEN', 'M  SAL   1  3   1   2   3', 'M  SDI   1  4   -4.0000   -1.0000   -4.0000    2.0000', 'M  SDI   1  4    7.0000    2.0000    7.0000   -1.0000', 'M  END'].join('\n');
    const srus = rec.replace('GEN', 'SRU').replace('M  SDI   1  4   -4', 'M  SMT   1 n\nM  SDI   1  4   -4');
    const d = new Doc(), shapes: number[] = [];
    let ids: number[] = [];
    d.edit('Paste', () => { ids = addMolfileRow(d, [srus, srus], 0, 0, { shapes }); });
    expect(shapes.length).toBe(4);
    const xs = (list: number[]) => list.flatMap((id) => { const s = d.shapes.get(id)!; return [s.x1, s.x2]; });
    expect(ids.length).toBe(6);
    expect(Math.min(...xs(shapes.slice(2))) - Math.max(...xs(shapes.slice(0, 2)))).toBeGreaterThanOrEqual(2 * d.style.bondLength);
  });

  it('Fill Rings compares only rings that share an atom', () => {
    const d = new Doc();
    d.edit('Draw', () => {
      for (let k = 0; k < 3000; k++) { const x = (k % 60) * 60, y = Math.floor(k / 60) * 60, a = Array.from({ length: 6 }, (_, i) => d.addAtom(x + 14 * Math.cos(i * Math.PI / 3), y + 14 * Math.sin(i * Math.PI / 3), 6).id); a.forEach((id, i) => d.addBond(id, a[(i + 1) % 6], 1)); }
    });
    let looked = 0;
    const has = Set.prototype.has;
    Set.prototype.has = function (x: unknown) { looked++; return has.call(this, x); };
    try { d.edit('Fill', () => { expect(fillRings(d, []).length).toBe(3000); }); } finally { Set.prototype.has = has; }
    // (every two rings compared asks 9 million times for each of the six atoms)
    expect(looked).toBeLessThan(5_000_000);
  });
});
