// Clean Up and Smart Scheme leftovers (coordinators #663): Clean Up Options keeps a flip that
// differs only in how a label or bond is styled; Convert to Smart Scheme takes a structure's
// compound number with it when only the structure is selected; a Smart Scheme format with an
// arrow or arrowhead of no length is not read in.
//
// The zigzags are made-up test drawings (methoxy groups on a CH2, as dimethoxymethane, PubChem
// CID 8020); ethane (PubChem CID 6324) stands in for each species of a scheme.

import { describe, expect, it } from 'vitest';
import { Doc, type Atom, type Bond } from '../src/model';
import { cleanUpOptions, groupCleanUpOptions, type CleanUpOption } from '../src/chem/cleanup';
import { nextNumber } from '../src/chem/compound-numbers';
import { interpretArrow, plainMeasure, schemeItems } from '../src/chem/reaction';
import { arrangeSmart, makeSmart, readSmart } from '../src/chem/smart-scheme';
import { cleanFormat } from '../src/chem/smart-format';
import { plainText } from '../src/richtext';

/** X–C–X drawn as a zigzag that looks the same flipped left to right, each end set as given. */
function zigzag(left: Partial<Atom>, right: Partial<Atom>, leftBond: Partial<Bond> = {}, rightBond: Partial<Bond> = {}): { doc: Doc; ids: number[] } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const ids: number[] = [];
  doc.bulk(() => {
    const a = doc.addAtom(100 - (Math.sqrt(3) * L) / 2, 100, 8, { label: 'OMe', ...left });
    const b = doc.addAtom(100, 100 - L / 2);
    const c = doc.addAtom(100 + (Math.sqrt(3) * L) / 2, 100, 8, { label: 'OMe', ...right });
    ids.push(a.id, b.id, c.id);
    const b1 = doc.addBond(a.id, b.id, 1), b2 = doc.addBond(b.id, c.id, 1);
    doc.updateBond(b1.id, leftBond);
    doc.updateBond(b2.id, rightBond);
  });
  return { doc, ids };
}
const flips = (doc: Doc, ids: number[]) => cleanUpOptions(doc, new Set(ids)).map((o) => o.label).filter((l) => /Flipped left to right/.test(l));

describe('Clean Up Options: flips that differ only in style', () => {
  it('drops a flip that is the same picture', () => {
    const { doc, ids } = zigzag({}, {});
    expect(flips(doc, ids)).toEqual([]);
  });
  const cases: [string, Partial<Atom>, Partial<Atom>, Partial<Bond>?, Partial<Bond>?][] = [
    ['a label run the other way', { just: 'left' }, { just: 'right' }],
    ['a stacked label', { stacked: 'down' }, {}],
    ['a centred label', { centred: true }, {}],
    ['a bold label', { face: 1 }, {}],
    ['a label in another font', { font: 'Courier New' }, {}],
    ['a label at another size', { s: 1.5 }, {}],
    ['a label with a raised character', { labelMarks: '=^=' }, {}],
    ['a charge left to a circled symbol', { charge: -1, hideCharge: true }, { charge: -1 }],
    ['a shown R/S label', { showStereo: true, stereoLabel: { text: '(R)', dx: 0, dy: 0, size: 8 } }, {}],
    ['an R group with its number raised', { label: 'R1', supDigits: true }, { label: 'R1', supDigits: false }],
    ['an R/S label typed by hand', { stereoLabel: { text: '(R)', dx: 0, dy: 0, size: 8, manual: true } }, {}],
    ['a colored bond', {}, {}, { color: '#FF0000' }],
    ['a wider bond', {}, {}, { s: 2 }],
    ['a highlighted bond', {}, {}, { highlight: '#FFFF00' }],
  ];
  for (const [what, left, right, lb, rb] of cases) {
    it(`keeps a flip that swaps ${what} with a plain one`, () => {
      const { doc, ids } = zigzag(left, right, lb, rb);
      expect(flips(doc, ids)).toEqual(['Flipped left to right']);
    });
  }
  // an O drawn from its element, with no text label (dimethyl ether's O at each end of HO–CH2–OH)
  const plainO: [string, Partial<Atom>, Partial<Atom>][] = [
    ['a bold O', { label: null, face: 1 }, { label: null }],
    ['an O run the other way', { label: null, just: 'left' }, { label: null, just: 'right' }],
    ['a stacked O', { label: null, stacked: 'down' }, { label: null }],
  ];
  for (const [what, left, right] of plainO) {
    it(`keeps a flip that swaps ${what} with a plain one, with no text label`, () => {
      const { doc, ids } = zigzag(left, right);
      expect(flips(doc, ids)).toEqual(['Flipped left to right']);
    });
  }
  const unseen: [string, Partial<Atom>, Partial<Atom>, Partial<Bond>?, Partial<Bond>?][] = [
    ['a circled-charge mark on an atom with no charge', { hideCharge: true }, {}],
    ['a second-line style on a single bond', {}, {}, { line2: 'dash' }],
  ];
  for (const [what, left, right, lb, rb] of unseen) {
    it(`drops a flip that differs only in ${what}, which isn't drawn`, () => {
      const { doc, ids } = zigzag(left, right, lb, rb);
      expect(flips(doc, ids)).toEqual([]);
    });
  }

  it('keeps a flip that swaps inherited bold with explicitly plain', () => {
    const { doc, ids } = zigzag({}, { face: 0 });
    doc.style = { ...doc.style, labelFace: 1 };
    expect(flips(doc, ids)).toEqual(['Flipped left to right']);
  });

  it('drops a flip when inherited and explicit fonts match', () => {
    const { doc, ids } = zigzag({}, { font: 'Lato' });
    doc.style = { ...doc.style, labelFont: 'Lato' };
    expect(flips(doc, ids)).toEqual([]);
  });

  const highlight = '#FFFF00';
  const stereoLabel = { text: '(X)', dx: 0, dy: 0, size: 8, manual: true };
  const details: [string, Partial<Atom>, Partial<Atom>, Partial<Bond>?, Partial<Bond>?][] = [
    ['atom highlight size', { highlight }, { highlight, hl: { size: 2 } }],
    ['atom highlight shadow', { highlight }, { highlight, hl: { shadow: true } }],
    ['bond highlight size', {}, {}, { highlight }, { highlight, hl: { size: 2 } }],
    ['atom stereo label size', { stereoLabel }, { stereoLabel: { ...stereoLabel, size: 10 } }],
    ['atom stereo label offset', { stereoLabel }, { stereoLabel: { ...stereoLabel, dx: 3, dy: 4 } }],
    ['bond stereo label size', {}, {}, { stereoLabel }, { stereoLabel: { ...stereoLabel, size: 10 } }],
    ['bond stereo label offset', {}, {}, { stereoLabel }, { stereoLabel: { ...stereoLabel, dx: 3, dy: 4 } }],
  ];
  for (const [what, left, right, lb, rb] of details) {
    it(`keeps a flip that changes ${what}`, () => {
      const { doc, ids } = zigzag(left, right, lb, rb);
      expect(flips(doc, ids)).toEqual(['Flipped left to right']);
    });
  }

  it('keeps a flip that changes the width of a bold ring bond', () => {
    // Cyclohexane (PubChem CID 8078, https://pubchem.ncbi.nlm.nih.gov/compound/8078).
    const doc = new Doc();
    const ids = doc.edit('Draw', () => {
      const L = doc.style.bondLength;
      const atoms = Array.from({ length: 6 }, (_, i) => {
        const angle = i * Math.PI / 3;
        return doc.addAtom(100 + L * Math.cos(angle), 100 + L * Math.sin(angle)).id;
      });
      for (let i = 0; i < atoms.length; i++) {
        doc.addBond(atoms[i], atoms[(i + 1) % atoms.length], 1, 'bold', i === 0 ? { boldWidth: 4 } : {});
      }
      return atoms;
    });
    expect(flips(doc, ids)).toEqual(['Flipped left to right']);
  });
});

describe('Convert to Smart Scheme with only the structures selected', () => {
  it.each([['1', '2'], ['S1', 'S2'], ['B', 'C'], ['iv', 'v']])('takes compound IDs %s and %s into the scheme', (left, right) => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    const made = doc.edit('Draw', () => {
      const species = [left, right].map((text, i) => {
        const x = i * 10 * L;
        const a = doc.addAtom(x, 0), b = doc.addAtom(x + L, 0);
        doc.addBond(a.id, b.id);
        const c = doc.addCaption({ x: x + L / 2, y: 0.9 * L, runs: [{ text }], justify: 'center' });
        return { atoms: [a.id, b.id], caption: c.id };
      });
      const r = doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, tail: { x: 2.5 * L, y: 0 }, head: { x: 8.5 * L, y: 0 } });
      return { species, arrow: r.id };
    });
    const sel = { atoms: new Set(made.species.flatMap((s) => s.atoms)), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set([made.arrow]), shapes: new Set<number>() };
    for (const b of doc.bonds.values()) sel.bonds.add(b.id);
    let id: number | null = null;
    doc.edit('Convert to Smart Scheme', () => { id = makeSmart(doc, m, sel); });
    expect(id).not.toBeNull();
    const frame = doc.shapes.get(id!)!.frame!;
    expect(frame.captions.map((c) => plainText(doc.captions.get(c)!.runs)).sort()).toEqual([left, right]);
  });

  it('leaves a short condition with its unselected arrow during conversion and arrangement', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    const { atoms, condition, nearby, arrow } = doc.edit('Draw', () => {
      const atoms = [0, 10 * L].flatMap((x) => {
        const a = doc.addAtom(x, 0), b = doc.addAtom(x + L, 0);
        doc.addBond(a.id, b.id);
        return [a.id, b.id];
      });
      const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
      const condition = doc.addCaption({ x: L / 2, y: 1.25 * L, runs: [{ text: '2h' }], justify: 'center' });
      const nearby = doc.addArrow({ ...look, tail: { x: -2 * L, y: 2.5 * L }, head: { x: 2 * L, y: 2.5 * L } });
      const arrow = doc.addArrow({ ...look, tail: { x: 2.5 * L, y: 0 }, head: { x: 8.5 * L, y: 0 } });
      return { atoms, condition, nearby, arrow };
    });

    expect(interpretArrow(nearby, schemeItems(doc, m), L).above).toContain(`c${condition.id}`);
    const sel = { atoms: new Set(atoms), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set([arrow.id]), shapes: new Set<number>() };
    const id = doc.edit('Convert to Smart Scheme', () => makeSmart(doc, m, sel));
    expect(id).not.toBeNull();
    expect(doc.shapes.get(id!)!.frame!.captions).not.toContain(condition.id);
    expect(readSmart(doc, m, id!)!.slots.flatMap((s) => s.labels.map((l) => l.caption))).not.toContain(condition.id);
    doc.edit('Arrange Smart Scheme', () => { expect(arrangeSmart(doc, m, id!, { layout: 'down' })).toBe(true); });
    expect(doc.captions.get(condition.id)).toMatchObject({ x: condition.x, y: condition.y });
  });

  it('still counts a compound number an arrow below could read as its text everywhere else', () => {
    // "1" just under A, and a reaction arrow a little below it: Convert to Smart Scheme leaves the
    // caption with that arrow, but the next free compound number still counts it as A's number
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    const { one, nearby } = doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0), b = doc.addAtom(L, 0);
      doc.addBond(a.id, b.id);
      const one = doc.addCaption({ x: L / 2, y: 1.25 * L, runs: [{ text: '1' }], justify: 'center' });
      const nearby = doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, tail: { x: -2 * L, y: 2.5 * L }, head: { x: 2 * L, y: 2.5 * L } });
      return { one, nearby };
    });
    expect(interpretArrow(nearby, schemeItems(doc, m), L).above).toContain(`c${one.id}`);
    expect(nextNumber(doc, m)).toBe(2);
  });

  it.each(['rt', 'THF', 'Boc', 'DMF'])('leaves a word such as %s under a structure out of the scheme', (word) => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    const made = doc.edit('Draw', () => {
      const atoms = [0, 1].flatMap((i) => {
        const x = i * 10 * L;
        const a = doc.addAtom(x, 0), b = doc.addAtom(x + L, 0);
        doc.addBond(a.id, b.id);
        return [a.id, b.id];
      });
      const c = doc.addCaption({ x: L / 2, y: 0.9 * L, runs: [{ text: word }], justify: 'center' });
      const r = doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, tail: { x: 2.5 * L, y: 0 }, head: { x: 8.5 * L, y: 0 } });
      return { atoms, caption: c.id, arrow: r.id };
    });
    const sel = { atoms: new Set(made.atoms), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set([made.arrow]), shapes: new Set<number>() };
    const id = doc.edit('Convert to Smart Scheme', () => makeSmart(doc, m, sel));
    expect(id).not.toBeNull();
    expect(doc.shapes.get(id!)!.frame!.captions).not.toContain(made.caption);
  });

  it('leaves out a short condition beside an arrow that has no roles stored', () => {
    // A over B with a downward arrow; "Δ" beside the arrow sits just under A, inside its width
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    const made = doc.edit('Draw', () => {
      const atoms = [0, 1].flatMap((i) => {
        const y = i * 8 * L;
        const a = doc.addAtom(0, y), b = doc.addAtom(L, y);
        doc.addBond(a.id, b.id);
        return [a.id, b.id];
      });
      const heat = doc.addCaption({ x: 0.7 * L, y: 1.1 * L, runs: [{ text: 'Δ' }], justify: 'center' });
      const r = doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, tail: { x: L / 2, y: 1.5 * L }, head: { x: L / 2, y: 6.5 * L } });
      return { atoms, arrow: r.id, heat: heat.id };
    });
    const sel = { atoms: new Set(made.atoms), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set([made.arrow]), shapes: new Set<number>() };
    let id: number | null = null;
    doc.edit('Convert to Smart Scheme', () => { id = makeSmart(doc, m, sel); });
    expect(id).not.toBeNull();
    expect(doc.shapes.get(id!)!.frame!.captions).not.toContain(made.heat);
  });

  it('leaves out a short caption that is already a step\'s conditions', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    const made = doc.edit('Draw', () => {
      const species = [0, 1].map((i) => {
        const x = i * 10 * L;
        const a = doc.addAtom(x, 0), b = doc.addAtom(x + L, 0);
        doc.addBond(a.id, b.id);
        return [a.id, b.id];
      });
      // "THF" sits just under the first structure, but the step names it as its condition below
      const thf = doc.addCaption({ x: L / 2, y: 0.9 * L, runs: [{ text: 'THF' }], justify: 'center' });
      const r = doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, tail: { x: 2.5 * L, y: 0 }, head: { x: 8.5 * L, y: 0 },
        step: { reactants: [], products: [], above: [], below: ['c' + thf.id], manual: true } });
      return { atoms: species.flat(), arrow: r.id, thf: thf.id };
    });
    const sel = { atoms: new Set(made.atoms), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set([made.arrow]), shapes: new Set<number>() };
    let id: number | null = null;
    doc.edit('Convert to Smart Scheme', () => { id = makeSmart(doc, m, sel); });
    expect(id).not.toBeNull();
    expect(doc.shapes.get(id!)!.frame!.captions).not.toContain(made.thf);
  });
});

describe('Smart Scheme format read from a file', () => {
  it('leaves out an arrow or arrowhead of no length, keeping one with a length', () => {
    expect(cleanFormat({ headLength: 0, arrowLength: 0, structGap: 0 })).toEqual({ structGap: 0 });
    expect(cleanFormat({ headLength: 6, arrowLength: 40 })).toEqual({ headLength: 6, arrowLength: 40 });
  });
});

describe('Clean Up Options with several structures', () => {
  /** A made-up option: one atom (id) at x, with this label. */
  const opt = (id: number, x: number, label: string): CleanUpOption => ({ pos: new Map([[id, { x, y: 0 }], [id + 1, { x: x + 10, y: 0 }]]), displays: new Map(), label });

  it('keeps each structure\'s other layouts, the others staying at their best fit', () => {
    const first = [opt(1, 0, 'Best fit'), opt(1, 100, 'Layout 2'), opt(1, 200, 'Layout 3'), opt(1, 300, 'Flipped left to right')];
    const second = [opt(10, 0, 'Best fit'), opt(10, 500, 'Layout 3')];
    const rows = groupCleanUpOptions([first, second]);
    expect(rows.map((r) => r[0].label)).toEqual(['Best fit', 'Layout 2', 'Layout 3', 'Flipped left to right']);
    // Layout 2: the second structure has none, so it stays as its best fit (a copy of it)
    expect(rows[1][0]).toBe(first[1]);
    expect(rows[1][1].pos.get(10)).toEqual({ x: 0, y: 0 });
    expect(rows[1][1].pos).not.toBe(second[0].pos);
    // Layout 3: each structure's own
    expect(rows[2]).toEqual([first[2], second[1]]);
    // the flip: the second structure's best fit flipped too (mirrored about its centre, x = 5)
    expect(rows[3][1].pos.get(10)!.x).toBeCloseTo(10);
  });
});
