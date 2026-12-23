// @vitest-environment jsdom

// Counts and charges over an arrow, charges of ligand labels, N2 on a metal, and copies of part of a drawing
// (coordinators #2080 and #2071), read by the real chemistry engine.
// One describe for each line of changes/c-arrows-2080.md, in its order.

import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { structures } from '../src/cli/ops';
import { textRuns } from '../src/chem/arrow-text';
import { labelNumber } from '../src/chem/compound-numbers';
import { expandLigand } from '../src/chem/expand';
import { bracketsAround } from '../src/objects';
import { savedMolfile, smilesMolfile } from '../src/chem/molfile';
import { hydrogensReadBy } from '../src/chem/ring-views';
import { Editor } from '../src/editor/editor';
import { looksLikeId } from '../src/editor/tied-look';
import { Doc, type Atom, type Bond } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { findIssues } from '../src/text/chemtext';
import { atomWarnings } from '../src/chem/warnings';

type Read = { smiles: string; formula: string };
const read = async (d: Doc) => { const got = (await structures(d)) as unknown as Read[]; return { formula: got.map((s) => s.formula).join(' '), smiles: got.map((s) => s.smiles).join('.') }; };
/** A label on its own, or with a bond to a metal. */
const labelled = (label: string, z: number, more: Partial<Atom> = {}, metal = 0) => { const d = new Doc(); d.edit('label', () => { const a = d.addAtom(0, 0, z, { label, ...more }).id; if (metal) d.addBond(d.addAtom(-14, 0, metal).id, a); }); return d; };

beforeAll(() => {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : noop), set: () => true });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  window.requestAnimationFrame = () => 0;
});

describe('the number after a bracket, before a minus', () => {
  const shown = (text: string) => textRuns(text).map((r) => (r.sub ? `_${r.text}` : r.sup ? `^${r.text}` : r.text)).join('|');
  // (Mn2(CO)10, Co2(CO)8 and the bridged dimers of Rh, Pd and Ti: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997,
  // ch. 21 to 27; the rest are written as examples of how such a formula is typed)
  it('counts a metal dimer', () => {
    for (const [dimer, n] of [['[Rh(cod)(OPh)]', 2], ['[Rh(cod)H]', 4], ['[Mn(CO)5]', 2], ['[Co(CO)4]', 2], ['[Rh(cod)(SPh)]', 2], ['[Rh(cod)Cl]', 2], ['[Pd(OAc)2]', 2], ['[TiCp2Cl]', 2]] as const) {
      expect(shown(`${dimer}${n}- (R)-BINAP`), dimer).toContain(`]|_${n}|-`);
    }
  });
  it('is the charge of an ion', () => {
    for (const ion of ['[Cu(acac)Cl2]2-', '[CuCl2Br]2-', '[Rh2(OAc)4Cl2]2-', '[PtCl2(OAc)2]2-', '[Cp2Ti(CN)Cl]2-', '[Pt(C5H5)Cl3]2-', '[PF4Cl2]2-', '[BF2Cl2]2-', '[Fe(CO)4]2-', '[Cr(CO)5]2-', '[Fe(SEt)2(SPh)2]2-', '[Mo(CO)4(SMe)2]2-', '[Ni(cat)2H2O]2-', '[NbCl3(SMe2)]2-']) expect(shown(ion), ion).toContain(']|^2-');
  });
  it('of 1 after a carbonyl is a charge', () => { expect(shown('[Mn(CO)5]1-')).toContain(']|^1-'); });
  it('is no charge to Chemistry Check either, after a dimer', () => {
    const fixes = (text: string) => findIssues(text, () => ({ pos: 'base' }) as never).flatMap((i) => (i as unknown as { edits: { start: number; pos?: string }[] }).edits).filter((e) => e.pos === 'sup');
    expect(fixes('[Rh(cod)Cl]2- (R)-BINAP')).toEqual([]);
    expect(fixes('[PtCl4]2- in water').length).toBeGreaterThan(0);
  });
});

describe('a ligand\'s label with 2−', () => {
  it('is read with one − on each donor, as it is once expanded', async () => {
    // no source needed: the neutral ligand's formula less two hydrogens (salen C16H16N2O2, BINOL C20H14O2, catechol C6H6O2, oxalic acid C2H2O4)
    for (const [label, z, metal, formula] of [['salen', 8, 78, 'C16H14N2O2Pt 2−'], ['BINOL', 8, 22, 'C20H12O2Ti 2−'], ['BINOL', 8, 0, 'C20H12O2 2−'], ['cat', 8, 0, 'C6H4O2 2−'], ['ox', 8, 78, 'C2O4Pt 2−']] as const) {
      const d = labelled(label, z, { charge: -2 }, metal), got = await read(d);
      expect(got.formula, label).toBe(formula);
      expect(got.smiles.match(/\[O-\]/g), label).toHaveLength(2);
      d.edit('Expand', () => { expandLigand(d, [...d.atoms.values()].find((a) => a.label)!.id); });
      expect((await read(d)).formula, label).toBe(formula);
    }
  });
});

describe('N2 between a metal and a double bond', () => {
  it('has no hydrogens, whichever way its bond is drawn', async () => {
    // (diazomethane CH2N2 and dinitrogen monoxide N2O as ligands: Greenwood and Earnshaw, ch. 11)
    const on = (z: number, more: Partial<Bond>, fromMetal: boolean) => { const d = new Doc(); d.edit('N2', () => { const m = d.addAtom(0, 0, 26).id, n = d.addAtom(14, 0, 7, { label: 'N2' }).id; d.addBond(...((fromMetal ? [m, n] : [n, m]) as [number, number]), 1, more.display ?? 'solid'); d.addBond(n, d.addAtom(28, 0, z).id, 2); }); return d; };
    for (const [z, formula] of [[6, 'CH2FeN2'], [7, 'FeHN3'], [8, 'FeN2O']] as const) {
      for (const [display, fromMetal] of [['solid', false], ['dative', false], ['dative', true], ['ionic', false]] as const) expect((await read(on(z, { display }, fromMetal))).formula, `${z} ${display} ${fromMetal}`).toBe(formula);
    }
  });
  it('is named for what it is in Check Structure', async () => {
    const d = new Doc();
    d.edit('N2O', () => { const m = d.addAtom(0, 0, 26).id, n = d.addAtom(14, 0, 7, { label: 'N2' }).id; d.addBond(m, n); d.addBond(n, d.addAtom(28, 0, 8).id, 2); });
    expect(atomWarnings(d, [...d.atoms.values()].find((a) => a.label)!).join()).toMatch(/dinitrogen monoxide/);
  });
});

describe('an SO3 at the end of a chain on a metal', () => {
  it('is a sulfonic acid, not the metal\'s sulfite', async () => {
    // no source needed: the formulas typed, with the acid's hydrogen
    for (const [label, formula] of [['Cu(CH2)3SO3', 'C3H7CuO3S'], ['Cu(C6H4)SO3', 'C6H5CuO3S'], ['Pd(CF2)4SO3', 'C4HF8O3PdS'], ['Cu(OCH2CH2)SO3', 'C2H5CuO4S']] as const) expect((await read(labelled(label, 29))).formula, label).toBe(formula);
    for (const [label, formula] of [['Fe(OH)SO3', 'FeHO4S'], ['Pd(bpy)SO3', 'C10H8N2O3PdS'], ['Pt(O2)SO4', 'O6PtS'], ['Fe(CO2)SO3', 'CFeO5S'], ['Ti(O2)CO3', 'CO5Ti']] as const) expect((await read(labelled(label, 26))).formula, label).toBe(formula);
  });
});

describe('a formula under a structure', () => {
  it('is not a compound number', () => {
    for (const t of ['CF4', 'CO2', ' NH3 ', 'PF6', 'CCl4', 'C6H6', 'CH2Cl2', 'AlCl3']) expect(labelNumber(t), t).toBeNull();
    for (const [t, n] of [['4', 4], ['2a', 2], ['S4', 4], ['N2', 2], ['TS2', 2], ['(±)-5', 5]] as const) expect(labelNumber(t), t).toBe(n);
  });
  it('does not take the look of a compound ID', () => {
    for (const t of ['OF2', 'IF5', 'IF7', 'WF6', 'BF4', 'PF6', 'NH4', 'SO4']) expect(looksLikeId(t), t).toBe(false);
    for (const t of ['S4', 'D2', 'TS2', 'I2', '12a']) expect(looksLikeId(t), t).toBe(true);
  });
});

describe('a stereocentre copied with its bond to H Shift+clicked out', () => {
  it('keeps the text under it', () => {
    const doc = new Doc(), scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay); document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    let ch = 0, h = 0, cap = 0;
    doc.edit('CHFClBr', () => {
      const c = doc.addAtom(0, 0, 6).id;
      for (const [x, y, z] of [[14, 0, 9], [-14, 0, 17], [0, 14, 35]]) doc.addBond(c, doc.addAtom(x, y, z).id);
      h = doc.addAtom(0, -14, 1).id;
      ch = doc.addBond(c, h, 1, 'wedge').id;
      cap = doc.addCaption({ x: 0, y: 40, runs: [{ text: '1' }], attach: { atoms: [...doc.atoms.keys()], side: 'below', gap: 4, shift: 0, role: 'label' } } as never).id;
    });
    const heavy = new Set([...doc.atoms.keys()].filter((id) => id !== h)), bonds = new Set([...doc.bonds.keys()].filter((id) => id !== ch));
    const took = ed.copyTargets({ atoms: heavy, bonds, captions: new Set(), arrows: new Set(), shapes: new Set(), leftOut: new Set([ch]) });
    expect(took.atoms.has(h)).toBe(true);
    expect(took.captions.has(cap)).toBe(true);
  });
});

describe('a hydride between two metals, left out of the atoms exported', () => {
  it('is written once', () => {
    const d = new Doc();
    let hs: number[] = [];
    d.edit('Fe2H2', () => {
      const a = d.addAtom(0, 0, 26).id, b = d.addAtom(20, 0, 26).id;
      for (const [m, x] of [[a, -14], [b, 34]] as const) for (const [y, z] of [[10, 17], [-10, 35]] as const) d.addBond(m, d.addAtom(x, y, z).id);
      hs = [[10, 10], [10, -10]].map(([x, y]) => d.addAtom(x, y, 1).id);
      d.addBond(a, hs[0], 1, 'wedge'); d.addBond(b, hs[0], 1, 'wedge'); d.addBond(a, hs[1], 1, 'hash'); d.addBond(b, hs[1], 1, 'hash');
    });
    const got = hydrogensReadBy(d, new Set([...d.atoms.keys()].filter((id) => !hs.includes(id))));
    expect(got.length).toBeGreaterThan(0);
    expect(new Set(got).size).toBe(got.length);
  });
});

describe('a repeat group exported without a hydrogen drawn in it', () => {
  it('is still written with all its units', () => {
    const d = new Doc();
    let h = 0;
    d.edit('CH3-[CHF]3-CH3', () => {
      const a = [0, 1, 2].map((i) => d.addAtom(300 + i * 14, 100).id);
      d.addBond(a[0], a[1]); d.addBond(a[1], a[2]);
      d.addBond(a[1], d.addAtom(314, 114, 9).id);
      h = d.addAtom(314, 86, 1).id; d.addBond(a[1], h);
      const [l, r] = bracketsAround({ x1: 307, y1: 80, x2: 321, y2: 120 }, 'square');
      d.addShape(l); d.addShape({ ...r, repeat: '3' });
    });
    const heavy = [...d.atoms.keys()].filter((id) => id !== h);
    // no source needed: three CHF between two CH3, 5 C and 3 F
    const count = (mol: string, el: string) => mol.split('\n').filter((l) => { const f = l.trim().split(/\s+/); return f.length > 9 && f[3] === el; }).length;
    for (const ex of [savedMolfile(d, heavy, ''), smilesMolfile(d, heavy)]) {
      expect([count(ex.molblock, 'C'), count(ex.molblock, 'F')]).toEqual([5, 3]);
      expect(ex.repeatLeft).toBeUndefined();
    }
  });
});

describe('Expand Label on a Cp', () => {
  it('gives the middle of the ring with its atoms, for the new selection', () => {
    const d = labelled('Cp', 6, {}, 26);
    let ids: number[] | null = null;
    d.edit('Expand', () => { ids = expandLigand(d, [...d.atoms.values()].find((a) => a.label)!.id); });
    const middle = [...d.atoms.values()].find((a) => a.multi)!;
    expect(ids).toContain(middle.id);
  });
});
