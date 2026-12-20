// @vitest-environment jsdom
//
// Batch 1424: Canvas editor, diagrams and schemes (low findings). Drawings, templates, crystal atom lists,
// schemes and Energy Diagram windows are built here; each test fails on the code before its fix. Energies
// in the windows are made-up numbers for the drawing, not chemistry.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { Doc, PARTIAL } from '../src/model';
import { freePlacement, placeTemplate, templateBondEndsLeftOut, templateById, type Template } from '../src/chem/templates';
import { templateIcon } from '../src/ui/template-icons';
import { formulaOf } from '../src/ui/crystal-dialog';
import { mirrorRule } from '../src/chem/stereo';
import { plainMeasure } from '../src/chem/reaction';
import { holderToSlotText, makeSmart, readSmart, setStepStructure, setStepText, slotToHolder, stepHolderToText, stepToHolder } from '../src/chem/smart-scheme';
import { plainText } from '../src/richtext';
import { withLeftUnits } from '../src/ui/analysis-panel';
import { unitMissText, type RepeatGroup } from '../src/chem/polymer';
import type { FragmentResult } from '../src/worker/chem-worker';
import { askEnergy, noValueMark } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';
import type { Selection } from '../src/editor/arrange';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});
afterEach(() => {
  for (const d of document.querySelectorAll('dialog')) d.remove();
  document.body.replaceChildren();
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

// ------------------------------------------------------------------ template previews and icons

describe('a template\'s preview at a full atom', () => {
  it('leaves out the bond ends that placing it leaves out, as the drawing gets them', () => {
    // a neutral amine N with three bonds is full (Clayden, Greeves & Warren, Organic Chemistry, 2nd ed., 2012,
    // ch. 4): a sawhorse's three bond ends on its front carbon, put on an N with two bonds and the sawhorse's
    // own central bond, have no room there
    const t = templateById('sawhorse-staggered')!;
    const doc = new Doc();
    const n = doc.edit('a', () => {
      const nn = doc.addAtom(0, 0, 7), m1 = doc.addAtom(-14, 0, 6), m2 = doc.addAtom(0, -14, 6);
      doc.addBond(nn.id, m1.id); doc.addBond(nn.id, m2.id);
      return nn.id;
    });
    const pl = freePlacement({ x: 0, y: 0 }, 14);
    const opts = { existing: new Map([[0, n]]), noMerge: true };
    const out = templateBondEndsLeftOut(doc, t, pl, opts);
    expect([...out].sort()).toEqual([2, 3, 4]);
    const before = doc.atoms.size;
    doc.edit('p', () => placeTemplate(doc, t, pl, opts));
    // (the template's 8 atoms, one of them the N already there, less the three left out)
    expect(doc.atoms.size - before).toBe(8 - 1 - out.size);
  });
  it('is drawn without them in the editor', () => {
    const src = readFileSync(join(__dirname, '..', 'src/editor/editor.ts'), 'utf8');
    const at = src.indexOf("} else if (t.kind === 'template') {\n      const tp = templateById(t.id);");
    expect(at).toBeGreaterThan(-1);
    const preview = src.slice(at, src.indexOf('ctx.stroke();', at));
    expect(preview).toContain('templateBondEndsLeftOut(doc, tp, place.pl');
    expect(preview).toMatch(/bonds\(shown\.map\(/);
  });
});

describe('a saved template\'s picture', () => {
  /** Decalin (two fused cyclohexanes) with its two fusion carbons, 0 and 1, marked by H-Dot or H-Dash. */
  const decalin = (h0: 'dot' | 'dash', h1: 'dot' | 'dash'): Template => {
    const s = Math.sqrt(3) / 2;
    const ring = (sgn: number): [number, number][] => [[sgn * s, 0.5], [sgn * 2 * s, 0], [sgn * 2 * s, -1], [sgn * s, -1.5]];
    const pts: [number, number][] = [[0, 0], [0, -1], ...ring(1), ...ring(-1)];
    return {
      id: 'own-decalin', name: 'Decalin', group: 'own', attach: 0,
      atoms: pts.map(([x, y], i) => [x, y, 'C', 0, '', i === 0 ? { hd: h0 } : i === 1 ? { hd: h1 } : undefined] as Template['atoms'][number]),
      bonds: [[0, 1, 1], [0, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 1, 1], [0, 6, 1], [6, 7, 1], [7, 8, 1], [8, 9, 1], [9, 1, 1]],
    };
  };
  it('draws the H-Dot and H-Dash, so cis- and trans-decalin tell apart', () => {
    // cis-decalin has its two fusion hydrogens on one face, trans-decalin on opposite faces (Eliel & Wilen,
    // Stereochemistry of Organic Compounds, 1994, ch. 11): H-Dot and H-Dot, or H-Dot and H-Dash (IUPAC 2006 ST-1.11)
    const cis = templateIcon(decalin('dot', 'dot')), trans = templateIcon(decalin('dot', 'dash'));
    expect(cis).not.toBe(trans);
    expect((cis.match(/<circle /g) ?? []).length).toBe(2);
    expect((trans.match(/<circle /g) ?? []).length).toBe(1);
    expect((trans.match(/<rect /g) ?? []).length).toBe(2);
  });
  it('shows an atom\'s enhanced stereo, &1', () => {
    // (an AND group, written &1 beside its atom: BIOVIA CTfile, enhanced stereochemistry, STERAC1)
    const t: Template = {
      id: 'own-row', name: 'Row', group: 'own', attach: 0,
      atoms: [[-1, 0, 'C'], [0, 0, 'C', 0, '', { es: { type: 'and', group: 1 } }], [1, 0, 'C'], [0, 1, 'C']],
      bonds: [[1, 0, 1], [1, 2, 1], [1, 3, 1, 'wedge']],
    };
    expect(templateIcon(t)).toContain('>&amp;1</text>');
  });
  it('shows no enhanced stereo Chemweave doesn\'t read (a settings file edited by hand), nor one on an attachment point', () => {
    const row = (es: unknown, stubs?: number[]): Template => ({
      id: 'own-row', name: 'Row', group: 'own', attach: 0, ...(stubs ? { stubs } : {}),
      atoms: [[-1, 0, 'C', 0, '', { es } as never], [0, 0, 'C'], [1, 0, 'C'], [0, 1, 'C']],
      bonds: [[1, 0, 1], [1, 2, 1], [1, 3, 1, 'wedge']],
    });
    // (a group is a whole number from 1: BIOVIA CTfile, enhanced stereochemistry, STERAC1 and up)
    for (const es of [{ type: 'and', group: 0 }, { type: 'and', group: Number.NaN }, { type: 'or', group: 'x' }]) {
      expect(templateIcon(row(es))).not.toMatch(/>(?:&amp;|or)[^<]*<\/text>/);
    }
    expect(templateIcon(row({ type: 'and', group: 2 }))).toContain('>&amp;2</text>');
    expect(templateIcon(row({ type: 'and', group: 2 }, [0]))).not.toContain('>&amp;2</text>');
  });
});

// ------------------------------------------------------------------ Clean Up and mirror images

describe('a mirror image of a drawing with a hydrogen or ionic bond closing a "ring"', () => {
  it('turns a plain bold bond over as it would with no hydrogen bond there', () => {
    // HO-CH2-CH2-O-H···O: a hydrogen bond is no bond that holds the molecule together, so it closes no ring
    // (IUPAC Gold Book, hydrogen bond); the chemistry engine gets no such bond (molfile.ts)
    const make = (hBond: boolean) => {
      const doc = new Doc();
      const b = doc.edit('d', () => {
        const c1 = doc.addAtom(0, 0, 6), c2 = doc.addAtom(14, 0, 6), o3 = doc.addAtom(21, 12, 8), h4 = doc.addAtom(14, 24, 1), o5 = doc.addAtom(-7, 12, 8);
        const bold = doc.addBond(c1.id, c2.id, 1, 'bold');
        doc.addBond(c2.id, o3.id); doc.addBond(o3.id, h4.id); doc.addBond(c1.id, o5.id);
        if (hBond) doc.addBond(h4.id, o5.id, 1, 'hydrogen');
        return bold;
      });
      return mirrorRule(doc)(b);
    };
    expect(make(true)).toBe(make(false));
    // (and an ionic bond, as for a hydrogen bond)
    const doc = new Doc();
    const b = doc.edit('d', () => {
      const c1 = doc.addAtom(0, 0, 6), c2 = doc.addAtom(14, 0, 6), o3 = doc.addAtom(21, 12, 8), na = doc.addAtom(7, 24, 11), o5 = doc.addAtom(-7, 12, 8);
      const bold = doc.addBond(c1.id, c2.id, 1, 'bold');
      doc.addBond(c2.id, o3.id); doc.addBond(c1.id, o5.id); doc.addBond(o3.id, na.id, 1, 'ionic'); doc.addBond(na.id, o5.id, 1, 'ionic');
      return bold;
    });
    expect(mirrorRule(doc)(b)).toBe(make(false));
  });

  it('keeps the bold front edge of a transition-state chair closed by partial bonds', () => {
    // the chair transition state of a Cope rearrangement of 1,5-hexadiene: six carbons in a ring, two of its
    // bonds partial (the one forming and the one breaking; Clayden, Greeves and Warren, Organic Chemistry,
    // 2nd ed., ch. 35). Its bold front edge is a ring's in perspective, with no stereocentre: it stays bold
    const doc = new Doc();
    const b = doc.edit('d', () => {
      const c = [[0, 0], [14, 6], [28, 0], [28, -14], [14, -20], [0, -14]].map(([x, y]) => doc.addAtom(x, y, 6));
      const bold = doc.addBond(c[0].id, c[1].id, 1, 'bold');
      doc.addBond(c[1].id, c[2].id, PARTIAL); doc.addBond(c[2].id, c[3].id); doc.addBond(c[3].id, c[4].id);
      doc.addBond(c[4].id, c[5].id, PARTIAL); doc.addBond(c[5].id, c[0].id);
      return bold;
    });
    expect(mirrorRule(doc)(b)).toBe('bold');
  });
});

// ------------------------------------------------------------------ crystal formulas

describe('a crystal molecule\'s formula with a site shared three ways', () => {
  it('keeps the atom when each share rounds to none (40/30/30)', () => {
    // a phenyl ring with five H and a site 40% Cl, 30% Br, 30% I: one atom on the site (CIF core dictionary,
    // _atom_site_occupancy: the fraction of the atom type present at this site), so C6H5X, written with the
    // element that holds most of it, chlorobenzene C6H5Cl (PubChem CID 7964)
    const ring = Array.from({ length: 6 }, (_, k) => ({ el: 'C', xyz: [1.39 * Math.cos(k * Math.PI / 3), 1.39 * Math.sin(k * Math.PI / 3), 0] }));
    const hs = ring.slice(1).map((a) => ({ el: 'H', xyz: a.xyz.map((v) => v * 1.78) }));
    const x = [3.2, 0, 0];
    const notes: string[] = [];
    expect(formulaOf([...ring, ...hs, { el: 'Br', occ: 0.3, xyz: x }, { el: 'Cl', occ: 0.4, xyz: x }, { el: 'I', occ: 0.3, xyz: x }], notes)).toBe('C6H5Cl');
    expect(notes.join(' ')).toMatch(/A site shared by Br, Cl and I counts as one atom/);
  });
  it('says how atoms of sites shared alike are given out: by the shares added up over the sites', () => {
    // three sites on a benzene ring each half Cl and half Br (CIF _atom_site_occupancy 0.5): one atom each, three
    // in all, the shares adding up to 1.5 Cl and 1.5 Br; whole atoms only, so two of one and one of the other,
    // C6H3 with three halogens (on an even split the one listed first, Cl, drawn there)
    const ring = Array.from({ length: 6 }, (_, k) => ({ el: 'C', xyz: [1.39 * Math.cos(k * Math.PI / 3), 1.39 * Math.sin(k * Math.PI / 3), 0] }));
    const hs = [1, 3, 5].map((k) => ({ el: 'H', xyz: ring[k].xyz.map((v) => v * 1.78) }));
    const xs = [0, 2, 4].map((k) => ring[k].xyz.map((v) => v * 2.3));
    const notes: string[] = [];
    const f = formulaOf([...ring, ...hs, ...xs.flatMap((xyz) => [{ el: 'Cl', occ: 0.5, xyz }, { el: 'Br', occ: 0.5, xyz }])], notes);
    expect(f).toBe('C6H3BrCl2');
    expect(notes.join(' ')).toMatch(/Sites shared by Cl and Br count as one atom each in the formula: the atoms go to the elements by their shares added up over those sites/);
  });
});

// ------------------------------------------------------------------ Smart Schemes

describe('Smart Scheme steps naming one box or structure', () => {
  const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
  /** The scheme A → B → C made into a Smart Scheme. */
  const abc = () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const s = sel();
    const c: Record<string, number> = {};
    let id = 0, r1 = 0, r2 = 0;
    doc.edit('make', () => {
      const cap = (t: string, x: number) => { const k = doc.addCaption({ x, y: 0, runs: [{ text: t }], justify: 'center' }); s.captions.add(k.id); return k.id; };
      c.A = cap('A', 0); c.B = cap('B', 120); c.C = cap('C', 240);
      r1 = doc.addArrow({ ...look, tail: { x: 30, y: 0 }, head: { x: 90, y: 0 }, step: { reactants: ['c' + c.A], products: ['c' + c.B], above: [], below: [], manual: true } }).id;
      r2 = doc.addArrow({ ...look, tail: { x: 150, y: 0 }, head: { x: 210, y: 0 }, step: { reactants: ['c' + c.B], products: ['c' + c.C], above: [], below: [], manual: true } }).id;
      s.arrows.add(r1); s.arrows.add(r2);
      id = makeSmart(doc, m, s)!;
    });
    const step = (r: number) => doc.arrows.get(r)!.step!;
    /** A step outside the scheme, from a caption below to the scheme's A, with `above` as its conditions. */
    const outside = (above: string[]) => {
      let r = 0;
      doc.edit('outside', () => {
        const q = doc.addCaption({ x: 0, y: 300, runs: [{ text: 'Q' }], justify: 'center' });
        r = doc.addArrow({ ...look, tail: { x: 0, y: 280 }, head: { x: 0, y: 30 }, step: { reactants: ['c' + q.id], products: ['c' + c.A], above, below: [], manual: true } }).id;
      });
      return r;
    };
    return { doc, m, id, c, r1, r2, step, outside };
  };

  it('a step outside the scheme whose conditions name a species box turned back into text names the text', () => {
    const { doc, m, id, c, step, outside } = abc();
    const k = readSmart(doc, m, id)!.slots.findIndex((sl) => sl.caption === c.C);
    let box = 0, cap = 0;
    doc.edit('box', () => { box = slotToHolder(doc, m, id, k)!; });
    const outer = outside(['s' + box]);
    doc.edit('text', () => { cap = holderToSlotText(doc, m, id, k)!; });
    expect(doc.shapes.has(box)).toBe(false);
    expect(step(outer).above).toEqual(['c' + cap]);
  });

  it('a step\'s reagent box filled with a structure is the structure in every other step that named the box', () => {
    const { doc, m, id, r1, r2, step, outside } = abc();
    let box = 0, atom = 0;
    doc.edit('text', () => { expect(setStepText(doc, m, id, 0, 'above', 'X')).toBe(true); });
    doc.edit('box', () => { box = stepToHolder(doc, m, id, 0, 'above')!; });
    expect(box).toBeGreaterThan(0);
    // (the second step and a step outside the scheme name the same box)
    doc.edit('share', () => doc.updateArrow(r2, { step: { ...step(r2), above: ['s' + box] } }));
    const outer = outside(['s' + box]);
    doc.edit('fill', () => { atom = doc.addAtom(60, -40, 8).id; expect(setStepStructure(doc, m, id, 0, 'above', [atom])).toBe(true); });
    expect(doc.shapes.has(box)).toBe(false);
    expect(step(r1).above).toEqual(['a' + atom]);
    expect(step(r2).above).toEqual(['a' + atom]);
    expect(step(outer).above).toEqual(['a' + atom]);
  });

  it('a step\'s reagent box or structure made text again is that text, or nothing, in every other step that named it', () => {
    const { doc, m, id, r2, step, outside } = abc();
    let box = 0;
    doc.edit('text', () => { expect(setStepText(doc, m, id, 0, 'above', 'X')).toBe(true); });
    doc.edit('box', () => { box = stepToHolder(doc, m, id, 0, 'above')!; });
    doc.edit('share', () => doc.updateArrow(r2, { step: { ...step(r2), above: ['s' + box] } }));
    const outer = outside(['s' + box]);
    doc.edit('back', () => { expect(stepHolderToText(doc, m, id, 0, 'above')).toBe(true); });
    const named = step(outer).above;
    expect(named).toHaveLength(1);
    expect(plainText(doc.captions.get(Number(named[0].slice(1)))!.runs)).toBe('X');
    expect(step(r2).above).toEqual(named);
    // (a structure no other step names made text again: its atoms go)
    const u = abc();
    let lone = 0;
    u.doc.edit('fill', () => { lone = u.doc.addAtom(60, -40, 8).id; expect(setStepStructure(u.doc, u.m, u.id, 0, 'above', [lone])).toBe(true); });
    u.doc.edit('back', () => { expect(stepHolderToText(u.doc, u.m, u.id, 0, 'above')).toBe(true); });
    expect(u.doc.atoms.has(lone)).toBe(false);
  });

  it('a step\'s structure that other steps name too, made text again, stays for them', () => {
    const t = abc();
    let atom = 0;
    t.doc.edit('fill', () => { atom = t.doc.addAtom(60, -40, 8).id; expect(setStepStructure(t.doc, t.m, t.id, 0, 'above', [atom])).toBe(true); });
    t.doc.edit('share', () => t.doc.updateArrow(t.r2, { step: { ...t.step(t.r2), above: ['a' + atom] } }));
    const out2 = t.outside(['a' + atom]);
    t.doc.edit('back', () => { expect(stepHolderToText(t.doc, t.m, t.id, 0, 'above')).toBe(true); });
    expect(t.doc.atoms.has(atom)).toBe(true);
    expect(t.step(t.r1).above).toEqual([]);
    expect(t.step(t.r2).above).toEqual(['a' + atom]);
    expect(t.step(out2).above).toEqual(['a' + atom]);
  });

  it('a step\'s conditions text that another step names too stays that step\'s text when this step is given a structure', () => {
    const { doc, m, id, r1, r2, step, outside } = abc();
    let atom = 0;
    doc.edit('text', () => { expect(setStepText(doc, m, id, 0, 'above', 'THF')).toBe(true); });
    const thf = step(r1).above[0];
    expect(thf).toMatch(/^c/);
    doc.edit('share', () => doc.updateArrow(r2, { step: { ...step(r2), above: [thf] } }));
    const outer = outside([thf]);
    doc.edit('fill', () => { atom = doc.addAtom(60, -40, 8).id; expect(setStepStructure(doc, m, id, 0, 'above', [atom])).toBe(true); });
    expect(step(r1).above).toEqual(['a' + atom]);
    expect(step(r2).above).toEqual([thf]);
    expect(step(outer).above).toEqual([thf]);
    expect(plainText(doc.captions.get(Number(thf.slice(1)))!.runs)).toBe('THF');
  });
});

// ------------------------------------------------------------------ the Analysis panel's repeat groups

describe('the Analysis panel with a repeat group whose unit isn\'t weighed', () => {
  // (a made-up engine answer: the panel's own sentence is what is tested, not the numbers)
  const r = { formula: 'C3H8', exact: 44, mw: 44, charge: 0, smiles: 'CCC', props: { counts: { C: 3, H: 8 } } } as unknown as FragmentResult;
  /** Propane, its middle carbon in brackets with a count of 3, the brackets crossing both its bonds. */
  const propane = () => {
    const doc = new Doc();
    const ids = doc.edit('d', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14, 0, 6), c = doc.addAtom(28, 0, 6);
      const ab = doc.addBond(a.id, b.id), bc = doc.addBond(b.id, c.id);
      return { a: a.id, b: b.id, c: c.id, ab: ab.id, bc: bc.id };
    });
    const g = { text: '3', count: 3, inner: [ids.b], crossing: [{ bond: ids.ab, inner: ids.b, outer: ids.a }, { bond: ids.bc, inner: ids.b, outer: ids.c }], spines: [], poly: [] } as unknown as RepeatGroup;
    return { doc, g, ex: { molblock: '', map: [ids.a, ids.b, ids.c], left: [g] } };
  };
  it('says the chemistry engine gave no answer when it didn\'t, not that the brackets are wrong', async () => {
    const { doc, g, ex } = propane();
    for (const answer of [async () => null, async () => { throw new Error('stopped'); }]) {
      const w = await withLeftUnits(doc, [g], ex, r, answer);
      expect(w!.r.error).toBe(unitMissText('engine', true));
      expect(w!.r.error).toMatch(/chemistry engine didn't weigh.*Try again\.$/);
    }
  });
  it('says the chemistry engine couldn\'t cut the unit out when it answered so, without asking to try again', async () => {
    const { doc, g, ex } = propane();
    const w = await withLeftUnits(doc, [g], ex, r, async () => ({ error: 'can\'t cut' }));
    expect(w!.r.error).toBe(unitMissText('engineError', true));
    expect(w!.r.error).toMatch(/chemistry engine couldn't cut out the unit/);
    expect(w!.r.error).not.toMatch(/Try again/);
  });
  it('says a hapto bond crosses the brackets when one does', async () => {
    const { doc, g, ex } = propane();
    const w = await withLeftUnits(doc, [g], { ...ex, joins: [[1, 2]] }, r, async () => []);
    expect(w!.r.error).toMatch(/hapto bond/);
  });
  it('says no bond crosses the brackets when none does', async () => {
    const { doc, g, ex } = propane();
    const lone = { ...g, crossing: [] } as RepeatGroup;
    const w = await withLeftUnits(doc, [lone], { ...ex, left: [lone] }, r, async () => []);
    expect(w!.r.error).toMatch(/no bond crossing its brackets/);
  });
});

// ------------------------------------------------------------------ Energy Diagram window

// (each opens the whole window, slow on a busy machine)
describe('Energy Diagram window', { timeout: 30000 }, () => {
  const diagram = (unit: string): EnergyData => ({
    quantity: 'ΔG', unit, style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
    paths: [{ name: 'R1', color: '#000000', points: ['SM', 'TS', 'P'].map((label, i) => ({ label, g: i === 1 ? 10 : -i })) }],
  });
  const openDialog = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
  const submit = (d: HTMLDialogElement) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  const cells = (d: HTMLDialogElement, j = 0) => [...d.querySelectorAll<HTMLInputElement>(`.energy-table tbody input[data-g="${j}"]`)];
  const type = (c: HTMLInputElement, v: string) => { c.value = v; c.dispatchEvent(new Event('input', { bubbles: true })); };

  it('draws at once, with no note, when a cell is marked as having no value ("-", "n/a")', async () => {
    for (const t of ['-', '—', '−', 'n/a', 'N/A', 'n.d.']) expect(noValueMark(t)).toBe(true);
    for (const t of ['-5', 'n', '12..5']) expect(noValueMark(t)).toBe(false);
    const got = askEnergy(diagram('kcal/mol'), { w: 300, h: 180 });
    await tick();
    const d = openDialog();
    type(cells(d)[1], '-');
    type(cells(d)[2], 'n/a');
    submit(d);
    const out = await got;
    expect(out).not.toBeNull();
    expect(out!.paths[0].points.map((p) => p.g)).toEqual([0, null, null]);
  });

  it('takes a row pasted with a cell marked as having no value as energies across the pathways', async () => {
    const editing: EnergyData = {
      ...diagram('kcal/mol'),
      paths: ['A', 'B', 'C'].map((name, k) => ({ name, color: ['#000000', '#c00000', '#2f5597'][k], points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 5 }] })),
    };
    const got = askEnergy(editing, { w: 300, h: 180 });
    await tick();
    const d = openDialog();
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { getData: () => '12.5\t-\t3.1\n' } });
    cells(d, 0)[1].dispatchEvent(ev);
    submit(d);
    const out = (await got)!;
    expect(out.paths.map((p) => [p.points[1].label, p.points[1].g])).toEqual([['TS', 12.5], ['TS', null], ['TS', 3.1]]);
  });

  it('two energies typed with a unit that come out the same in another unit each keep their own when the unit changes back', async () => {
    const got = askEnergy(diagram('kcal/mol'), { w: 300, h: 180 });
    await tick();
    const d = openDialog();
    // 1 kcal = 4.184 kJ exactly (the thermochemical calorie); in eV both are 0.0433641 to six figures, as
    // 1 eV = 96.485 kJ/mol (CODATA 2018: e × N_A), but they are two values
    type(cells(d)[0], '4.1840001 kJ/mol');
    type(cells(d)[1], '4.1840002 kJ/mol');
    const unit = d.querySelector<HTMLSelectElement>('select[name=unit]')!;
    unit.value = 'eV';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    expect(cells(d)[0].value).toBe(cells(d)[1].value);
    unit.value = 'kJ/mol';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    expect(cells(d)[0].value).toBe('4.1840001 kJ/mol');
    expect(cells(d)[1].value).toBe('4.1840002 kJ/mol');
    submit(d);
    await got;
  });

  describe('an energy a change of unit wrote, changed again by hand', () => {
    // 1 eV = 96.485 33 kJ/mol (CODATA 2018: e × N_A), so 1 eV is 96.4853 kJ/mol to six figures
    const start = async (first = '52 kJ/mol') => {
      const got = askEnergy(diagram('kcal/mol'), { w: 300, h: 180 });
      await tick();
      const d = openDialog();
      type(cells(d)[0], first);
      const unit = d.querySelector<HTMLSelectElement>('select[name=unit]')!;
      const to = (u: string) => { unit.value = u; unit.dispatchEvent(new Event('change', { bubbles: true })); };
      to('eV');
      expect(cells(d)[0].value).toMatch(/ eV$/);
      return { got, d, to };
    };
    const done = async (t: { got: Promise<unknown>; d: HTMLDialogElement }) => { submit(t.d); await t.got; };

    it('in the inspector, converts what is typed there, not the value first typed', async () => {
      const t = await start();
      const box = t.d.querySelector<HTMLInputElement>('input[name=sel-energy]')!;
      box.value = '1 eV';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      t.to('kJ/mol');
      expect(cells(t.d)[0].value).toBe('96.4853 kJ/mol');
      await done(t);
    });

    it('in the table with the same text, converts that text, not the value first typed', async () => {
      // (a value with more figures than a change of unit writes, so the text it wrote is not the same value)
      const t = await start('4.1840001 kJ/mol');
      const shown = cells(t.d)[0].value;
      type(cells(t.d)[0], shown);
      t.to('kJ/mol');
      const v = cells(t.d)[0].value;
      expect(v).not.toBe('4.1840001 kJ/mol');
      expect(parseFloat(v)).toBeCloseTo(parseFloat(shown) * 96.48533, 4);
      await done(t);
    });

    it('by a paste, converts what was pasted', async () => {
      const t = await start();
      const ev = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'clipboardData', { value: { getData: () => '1 eV\n2 eV' } });
      cells(t.d)[0].dispatchEvent(ev);
      t.to('kJ/mol');
      expect(cells(t.d)[0].value).toBe('96.4853 kJ/mol');
      await done(t);
    });

    it('by a nudge of its level in the picture, keeps the nudged value', async () => {
      const t = await start();
      const handle = t.d.querySelector<SVGElement>('[role=slider]');
      expect(handle).not.toBeNull();
      handle!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      const nudged = cells(t.d)[0].value;
      expect(nudged).not.toMatch(/eV/);
      t.to('kJ/mol');
      expect(cells(t.d)[0].value).toBe(nudged);
      await done(t);
    });
  });

  /** Gaussian files whose text is held back until `release` is called, as files being read. */
  const slowFiles = () => {
    const geomBlock = [
      '                         Standard orientation:',
      ' ---------------------------------------------------------------------',
      ' Center     Atomic      Atomic             Coordinates (Angstroms)',
      ' Number     Number       Type             X           Y           Z',
      ' ---------------------------------------------------------------------',
      '      1          8           0        0.000000    0.000000    0.117000',
      '      2          1           0        0.000000    0.757000   -0.469000',
      '      3          1           0        0.000000   -0.757000   -0.469000',
      ' ---------------------------------------------------------------------',
    ].join('\n');
    const gLog = (scf: number) => [
      ' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.',
      ' ----------------------------------------------------------------------', ' #p b3lyp/6-31g(d)',
      ' ----------------------------------------------------------------------',
      geomBlock, ` SCF Done:  E(RB3LYP) =  ${scf.toFixed(7)}     A.U. after    9 cycles`,
      ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    const file = (name: string, text: string) => { const f = new File([text], name); Object.defineProperty(f, 'text', { value: async () => { await held; return text; } }); return f; };
    return { release: () => release(), file, gLog };
  };

  describe('files read for a pathway while pathways are taken out of the table', () => {
    const three = (): EnergyData => ({
      quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 2, axis: true, barrier: false, w: 300, h: 180,
      paths: [
        { name: 'A', color: '#000000', points: [{ label: 'x', g: 0 }, { label: 'y', g: 1 }] },
        { name: 'B', color: '#cc0000', points: [{ label: 'u', g: 0 }, { label: 'v', g: 2 }] },
        { name: 'C', color: '#0000cc', points: [{ label: 's', g: 0 }, { label: 't', g: 3 }] },
      ],
    });
    /** Files picked for pathway B; `meanwhile` runs while they are read. */
    const readForB = async (meanwhile: (d: HTMLDialogElement) => void) => {
      const { release, file, gLog } = slowFiles();
      const got = askEnergy(three(), { w: 300, h: 180 });
      await tick();
      const d = openDialog();
      d.querySelector<HTMLElement>('[data-l="1"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [file('1_sm.log', gLog(-76.50)), file('2_p.log', gLog(-76.49))] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await tick();
      meanwhile(d);
      release();
      for (let i = 0; i < 5; i++) await tick();
      const note = d.querySelector<HTMLElement>('.energy-import-note')!.textContent ?? '';
      submit(d);
      return { out: (await got)!, note };
    };
    const remove = (d: HTMLDialogElement, j: number) => {
      d.querySelector<HTMLElement>(`[data-l="${j}"]`)!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      d.querySelector<HTMLButtonElement>('.energy-path-del')!.click();
    };

    it('go to that pathway when one before it is taken away', async () => {
      const { out } = await readForB((d) => remove(d, 0));
      expect(out.paths.map((p) => p.name)).toEqual(['B', 'C']);
      expect(out.paths[0].points.map((p) => p.eh)).toEqual([-76.5, -76.49]);
      expect(out.paths[1].points.map((p) => [p.label, p.g])).toEqual([['s', 0], ['t', 3]]);
    });

    it('go nowhere, with a note, when that pathway is taken away', async () => {
      const { out, note } = await readForB((d) => remove(d, 1));
      expect(out.paths.map((p) => p.name)).toEqual(['A', 'C']);
      expect(out.paths.flatMap((p) => p.points.map((q) => q.eh))).toEqual([undefined, undefined, undefined, undefined]);
      expect(note).toMatch(/Not added: the pathway these files were read for was taken out of the table/);
    });
  });

  it('puts files read for a pathway in that pathway, even when another is clicked while they are read', async () => {
    const { release, file, gLog } = slowFiles();
    const editing: EnergyData = {
      quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 2, axis: true, barrier: false, w: 300, h: 180,
      paths: [
        { name: 'A', color: '#000000', points: [{ label: 'x', g: 0 }, { label: 'y', g: 1 }] },
        { name: 'B', color: '#cc0000', points: [{ label: 'u', g: 0 }, { label: 'v', g: 2 }] },
      ],
    };
    const got = askEnergy(editing, { w: 300, h: 180 });
    await tick();
    const d = openDialog();
    d.querySelector<HTMLElement>('[data-l="0"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [file('1_sm.log', gLog(-76.50)), file('2_p.log', gLog(-76.49))] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    // (pathway B clicked while the files are read)
    d.querySelector<HTMLElement>('[data-l="1"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    release();
    for (let i = 0; i < 5; i++) await tick();
    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points.map((p) => p.eh)).toEqual([-76.5, -76.49]);
    expect(out.paths[1].points.map((p) => [p.label, p.g])).toEqual([['u', 0], ['v', 2]]);
  });
});
