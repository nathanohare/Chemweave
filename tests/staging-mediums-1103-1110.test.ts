// @vitest-environment jsdom
//
// The high and medium findings from the outside reviews of [B]'s staging PRs #1103, #1065 and
// #1110 (coordinators #1153-#1157): curved-arrow products, labels and reaction files.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { dist } from '../src/geom';
import { plainMeasure } from '../src/chem/reaction';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';

function pushTo(doc: Doc, from: PushEnd, to: PushEnd): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  doc.edit('arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
}

describe('Draw Next Intermediate ▸ a carbene adding to an alkene', () => {
  it('makes both new bonds of the cyclopropane a bond long', () => {
    // methylene adding to propene gives methylcyclopropane (Clayden, Greeves and Warren, Organic
    // Chemistry, 2nd edn, ch. 38: carbenes add to alkenes in one step)
    const doc = new Doc();
    const L = doc.style.bondLength;
    let c: number[] = [], m = 0;
    doc.edit('build', () => {
      c = [[0, 0], [L, 0], [1.5 * L, -0.87 * L]].map(([x, y]) => doc.addAtom(200 + x, 200 + y, 6).id);
      doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1);
      m = doc.addAtom(200 + 0.2 * L, 200 + 2.2 * L, 6).id;
    });
    pushTo(doc, { kind: 'bond', id: doc.bondBetween(c[0], c[1])!.id }, { kind: 'gap', a1: c[0], a2: m });
    pushTo(doc, { kind: 'atom', id: m }, { kind: 'gap', a1: m, a2: c[1] });
    const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
    expect(out).not.toBeNull();
    const len = (a: number, b: number) => { expect(out.bondBetween(a, b)).toBeTruthy(); const p = out.atoms.get(a)!, q = out.atoms.get(b)!; return Math.hypot(p.x - q.x, p.y - q.y) / L; };
    for (const a of [c[0], c[1]]) { expect(len(a, m)).toBeGreaterThan(0.9); expect(len(a, m)).toBeLessThan(1.1); }
  });
});

describe('Draw Next Intermediate ▸ a structure brought alongside with a bold or dashed bond', () => {
  it('keeps its stereocenter: never mirrored, or mirrored with its wedges turned over', () => {
    // the Diels–Alder reaction of buta-1,3-diene and a dienophile with a substituent drawn bold
    // (Clayden, Greeves and Warren, Organic Chemistry, 2nd edn, ch. 34)
    for (const display of ['bold', 'dash', 'wedge'] as const) {
      for (const shift of [-0.6, -0.3, 0, 0.3, 0.6]) {
        const doc = new Doc();
        const L = doc.style.bondLength;
        const corner = (k: number, out = 0) => ({ x: 200 + (L + out) * Math.cos(((90 + 60 * k) * Math.PI) / 180), y: 200 + (L + out) * Math.sin(((90 + 60 * k) * Math.PI) / 180) });
        let c: number[] = [], e: number[] = [], s = 0;
        doc.edit('build', () => {
          c = [0, 1, 2, 3].map((k) => { const p = corner(k); return doc.addAtom(p.x, p.y, 6).id; });
          doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); doc.addBond(c[2], c[3], 2);
          e = [5, 4].map((k) => { const p = corner(k, 1.4 * L); return doc.addAtom(p.x + shift * L, p.y, 6).id; });
          doc.addBond(e[0], e[1], 2);
          const p = doc.atoms.get(e[0])!;
          // (the substituent on the inside, toward the diene, so the plain placement runs into it)
          s = doc.addAtom(p.x - 0.9 * L, p.y + 0.4 * L, 6).id;
          doc.addBond(e[0], s, 1, display);
        });
        const side = (d: { atoms: Map<number, { x: number; y: number }> }) => {
          const a = d.atoms.get(e[0])!, b = d.atoms.get(e[1])!, q = d.atoms.get(s)!;
          return Math.sign((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x));
        };
        const before = side(doc);
        const bond = (a: number, b: number): PushEnd => ({ kind: 'bond', id: doc.bondBetween(a, b)!.id });
        pushTo(doc, bond(c[0], c[1]), bond(c[1], c[2]));
        pushTo(doc, bond(c[2], c[3]), { kind: 'gap', a1: c[3], a2: e[1] });
        pushTo(doc, bond(e[0], e[1]), { kind: 'gap', a1: e[0], a2: c[0] });
        const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())));
        expect(out, `${display} ${shift}`).not.toBeNull();
        // (its configuration: the side the substituent is drawn on, times toward or away from the viewer; a
        // wedge may be mirrored only turned over to a hashed wedge, which keeps it)
        const sense = (d: typeof doc) => { const b = [...d.bonds.values()].find((x) => (x.a1 === e[0] && x.a2 === s) || (x.a1 === s && x.a2 === e[0]))!; return ['wedge', 'bold'].includes(b.display) ? 1 : -1; };
        expect(side(out!) * sense(out!), `${display} ${shift}`).toBe(before * sense(doc));
        // (and a wedged one, mirrored, keeps both new bonds about a bond long)
        if (display === 'wedge') for (const [a, b] of [[c[0], e[0]], [c[3], e[1]]]) expect(dist(out!.atoms.get(a)!, out!.atoms.get(b)!) / L, `${display} ${shift}`).toBeLessThan(1.4);
      }
    }
  });
});

describe('Hide and Lock ▸ a figure with structures drawn in it', () => {
  // (an energy diagram's frame holding a structure drawn in it, ethanol C–C–O)
  const figure = (patch: { hidden?: boolean; locked?: boolean }) => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('m', () => {
      const c1 = doc.addAtom(0, 0, 6).id, c2 = doc.addAtom(20, 0, 6).id, o = doc.addAtom(30, 17, 8).id;
      doc.addBond(c1, c2, 1); doc.addBond(c2, o, 1);
      ids = [c1, c2, o];
      doc.addAtom(200, 200, 6);
      doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 50, y2: 30, energy: {} as never, ...patch, frame: { atoms: [c1], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    return { doc, ids };
  };
  it('hidden takes its structures with it: not drawn, sent or exported', async () => {
    const { figureHeld } = await import('../src/editor/frames');
    const { withoutHidden } = await import('../src/live/visible');
    const { doc, ids } = figure({ hidden: true });
    expect([...(figureHeld(doc).hidden.atoms ?? [])].sort()).toEqual([...ids].sort());
    const out = withoutHidden(doc);
    expect(ids.some((id) => out.atoms.has(id))).toBe(false);
    expect(out.bonds.size).toBe(0);
    expect(out.atoms.size).toBe(1);
  });
  it('locked lets clicks pass through its structures', async () => {
    const { figureHeld } = await import('../src/editor/frames');
    const { doc, ids } = figure({ locked: true });
    const held = figureHeld(doc);
    expect([...(held.locked.atoms ?? [])].sort()).toEqual([...ids].sort());
    expect(held.hidden.atoms?.size ?? 0).toBe(0);
    // (worked out again once the figure is unlocked)
    const frame = [...doc.shapes.values()].find((x) => x.frame)!;
    doc.edit('Unlock', () => doc.updateShape(frame.id, { locked: false }));
    expect(figureHeld(doc).locked.atoms?.size ?? 0).toBe(0);
  });
});

describe('Labels ▸ a dative bond and a charged group read from a file', () => {
  it('the tooltip of PPh3 on a dative bond to a metal gives PPh3 its own formula, with no extra hydrogen', async () => {
    const { labelTip, labelTipBonds } = await import('../src/chem/label-tip');
    // triphenylphosphine, C18H15P (PubChem CID 11776)
    const doc = new Doc();
    const p = doc.edit('d', () => {
      const pd = doc.addAtom(0, 0, 46);
      const p = doc.addAtom(15, 0, 15, { label: 'PPh3' });
      doc.addBond(p.id, pd.id, 1, 'dative');
      return doc.atoms.get(p.id)!;
    });
    expect(labelTip('PPh3', labelTipBonds(doc, p))!.formula).toBe('C18H15P');
  });
  it('a contracted label with a charged group, BF4−, is charged once after a CDXML round trip through ChemDraw', async () => {
    const { groupGraph } = await import('../src/chem/group-smiles');
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const { readCdxml } = await import('../src/io/cdxml');
    // tetrafluoroborate, BF4−, charge −1 (PubChem CID 26255), as Contract Label keeps it: the charge in the group
    const doc = new Doc();
    doc.edit('d', () => doc.addAtom(0, 0, 5, { label: 'BF4', group: '[B-](F)(F)(F)F' }));
    // (saved again with its charge on the inner fragment's B atom, as ChemDraw keeps a label's charge)
    const text = writeCdxml(doc).replace(/(<n id="\d+" p="[^"]*" Element="5")\/>/, '$1 Charge="-1"/>');
    expect(text).toContain('Charge="-1"');
    const back = readCdxml(text).doc;
    const a = [...back.atoms.values()].find((x) => x.group)!;
    expect(a).toBeTruthy();
    const g = groupGraph(back, new Set([a.id]), a.id)!;
    expect(g.atoms.reduce((q, m) => q + (m.charge ?? 0), 0) + 0).toBe(-1);
    // (and a group whose charge is only the label's, a carboxylate, keeps it: Contract Label's own)
    const d2 = new Doc();
    const c = d2.edit('d', () => d2.addAtom(0, 0, 6, { label: 'CO2', group: 'C(=O)[O-]' }).id);
    expect(groupGraph(d2, new Set([c]), c)!.atoms.map((m) => m.charge ?? 0)).toEqual([0, 0, -1]);
  });
});

describe('RXN V3000 files from another program', () => {
  // ammonia to ammonium, NH3 + H+ → NH4+ (textbook); the product's atom line wrapped mid-line, its charge on the
  // next line (BIOVIA CTfile Formats, V3000: a line ending in "-" goes on to the next, the text joined as written)
  const RXN = [
    '$RXN V3000', '', '  OtherProgram', '',
    'M  V30 COUNTS 1 1',
    'M  V30 BEGIN REACTANT', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 1 0 0 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 N 0 0 0 0', 'M  V30 END ATOM', 'M  V30 END CTAB', 'M  V30 END REACTANT',
    'M  V30 BEGIN PRODUCT', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 1 0 0 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 N 0 0 0 0-', 'M  V30  CHG=1', 'M  V30 END ATOM', 'M  V30 END CTAB', 'M  V30 END PRODUCT',
    'M  END', '',
  ].join('\n');
  it('keeps the space that starts a wrapped line, so a charge on it is read', async () => {
    const { parseRxn } = await import('../src/chem/reaction-io');
    const { readMolfile } = await import('../src/io/chem-formats');
    const parts = parseRxn(RXN)!;
    expect(readMolfile(parts.products[0])!.atoms[0].charge).toBe(1);
  });
  it('does not name Chemweave as the program that wrote its molecules', async () => {
    const { parseRxn } = await import('../src/chem/reaction-io');
    const parts = parseRxn(RXN)!;
    expect(parts.reactants[0].split('\n')[1]).not.toContain('Chemweave');
  });
});

describe('RXN V3000 files ▸ read back', () => {
  it('one Chemweave wrote keeps its program line on its molecules, so they are read as its own', async () => {
    const { parseRxn, rxnBlockV3000, rxnWrittenHere } = await import('../src/chem/reaction-io');
    const mol = ['', '  Chemweave', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 1 0 0 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 C 0 0 0 0', 'M  V30 END ATOM', 'M  V30 END CTAB', 'M  END', ''].join('\n');
    const text = rxnBlockV3000({ reactants: [mol], products: [mol], agents: [] });
    expect(parseRxn(text)!.reactants[0].split('\n')[1]).toBe('  Chemweave');
    // (and with spaces before $RXN, as a paste may bring them)
    expect(rxnWrittenHere('  ' + text)).toBe(true);
  });
  it('an unquoted LABEL ending in "-", the next atom line written with more spaces, is not joined to it', async () => {
    const { readMolfile } = await import('../src/io/chem-formats');
    // (BIOVIA CTfile Formats, V3000: a line ending in "-" goes on to the next; LABEL=Cl- written unquoted)
    const mb = ['', '', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 0 0 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 C 0 0 0 0 LABEL=Cl-', 'M  V30  2 Cl 1 0 0 0', 'M  V30 END ATOM', 'M  V30 END CTAB', 'M  END', ''].join('\n');
    expect(readMolfile(mb)?.atoms.length).toBe(2);
  });
});

describe('Paste ▸ an RXN V3000 file from another program with and/or stereo groups', () => {
  it('is told apart from one Chemweave wrote, whose groups are numbered across the reaction', async () => {
    const m = await import(/* @vite-ignore */ ['..', 'src', 'chem', 'reaction-io'].join('/')) as { rxnWrittenHere?: (t: string) => boolean; rxnBlockV3000: (p: { reactants: string[]; products: string[]; agents: string[] }) => string };
    expect(typeof m.rxnWrittenHere).toBe('function');
    expect(m.rxnWrittenHere!(m.rxnBlockV3000({ reactants: [], products: [], agents: [] }))).toBe(true);
    expect(m.rxnWrittenHere!('$RXN V3000\n\n  OtherProgram\n\nM  V30 COUNTS 0 0\nM  END\n')).toBe(false);
  });
});

describe('Newman Projection ▸ a charged group written out', () => {
  it('keeps its charge: the ammonium group of an ethylammonium ion is NH3+', async () => {
    const { groupLabel } = await import('../src/chem/newman');
    // ethylammonium, CH3CH2NH3+ (PubChem CID 11723), H atoms drawn
    const atoms = [{ z: 6, charge: 0 }, { z: 6, charge: 0 }, { z: 7, charge: 1 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }];
    const bonds = [{ a: 0, b: 1, order: 1 }, { a: 1, b: 2, order: 1 }, { a: 2, b: 3, order: 1 }, { a: 2, b: 4, order: 1 }, { a: 2, b: 5, order: 1 }];
    expect(groupLabel({ atoms, bonds }, 2, 1)).toBe('NH3+');
    // (a charge of two written with a raised 2, so it isn't read as part of the H count)
    expect(groupLabel({ atoms: atoms.map((a, i) => (i === 2 ? { z: 7, charge: 2 } : a)), bonds }, 2, 1)).toBe('NH3²+');
  });
});

describe('Copy Reaction as RXN ▸ the drawing edited while the engine reads it', () => {
  it('writes the V3000 molfile of each species before waiting on the engine, not from the drawing as it is after', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('src/main.ts', 'utf8');
    const at = src.indexOf('async function stepSpecies(');
    const body = src.slice(at, src.indexOf('\n}\n', at));
    expect(body.indexOf('await chem.analyze')).toBeGreaterThan(0);
    // (no molfile written from `doc` once the engine has been waited on, as a function called later would)
    expect(/molblockV3000: \(\) => toMolfile\(doc/.test(body)).toBe(false);
  });
});

describe('Outside review of the fixes ▸ a contracted label with its own charge as well', () => {
  it('keeps the charge the label is given on top of its group after a CDXML round trip', async () => {
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const { readCdxml } = await import('../src/io/cdxml');
    // tetrafluoroborate, BF4−, charge −1 (PubChem CID 26255), given a further −1 of its own (a made-up
    // case: the label's charge and its group's are added, as Contract Label keeps them apart)
    const doc = new Doc();
    doc.edit('d', () => doc.addAtom(0, 0, 5, { label: 'BF4', group: '[B-](F)(F)(F)F', charge: -1 }));
    const text = writeCdxml(doc);
    expect(text).toMatch(/Charge="-1"/);
    const a = [...readCdxml(text).doc.atoms.values()].find((x) => x.group)!;
    expect(a.charge ?? 0).toBe(-1);
  });
});

describe('Outside review of the fixes ▸ a hidden figure with nothing picked', () => {
  const hidden = () => {
    const doc = new Doc();
    let ids: number[] = [], cap = 0, out = 0;
    doc.edit('m', () => {
      const c1 = doc.addAtom(0, 0, 6).id, c2 = doc.addAtom(20, 0, 6).id;
      doc.addBond(c1, c2, 1);
      ids = [c1, c2];
      out = doc.addAtom(200, 200, 8).id;
      // (water, H2O, written as text in the figure)
      cap = doc.addCaption({ x: 10, y: 10, runs: [{ text: 'H2O' }], justify: 'left' } as never).id;
      doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 50, y2: 30, energy: {} as never, hidden: true, frame: { atoms: [c1], captions: [cap], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    return { doc, ids, cap, out };
  };
  it('Copy As and Export take every structure but the hidden figure', async () => {
    const m = await import('../src/editor/frames') as { drawnAtomIds?: (d: Doc) => number[] };
    const { doc, out } = hidden();
    expect(typeof m.drawnAtomIds).toBe('function');
    expect(m.drawnAtomIds!(doc)).toEqual([out]);
    // (nor a ChemDraw object hidden in PowerPoint)
    doc.edit('m', () => doc.updateAtom(out, { ole: { hidden: true } as never }));
    expect(m.drawnAtomIds!(doc)).toEqual([]);
  });
  it('the text of the hidden figure is not read as a species', async () => {
    const { captionReading } = await import('../src/chem/species');
    const { doc, cap } = hidden();
    expect(captionReading(doc, doc.captions.get(cap)!).species).toBeNull();
    // (the same text outside a hidden figure is read as water)
    const d2 = new Doc();
    const c2 = d2.edit('m', () => d2.addCaption({ x: 10, y: 10, runs: [{ text: 'H2O' }], justify: 'left' } as never).id);
    expect(captionReading(d2, d2.captions.get(c2)!).species).not.toBeNull();
  });
});

describe('Outside review of the fixes ▸ a Newman projection group charged inside its label', () => {
  it('keeps the group, with its charge, as SMILES the label stands for', async () => {
    const m = await import('../src/chem/newman') as { chargedGroupSmiles?: (mol: unknown, a: number, from: number) => string | undefined; groupLabel: (mol: unknown, a: number, from: number) => string };
    const { atomLabelGraph } = await import('../src/chem/labels');
    // N-methylethylammonium, CH3CH2NH2+CH3: an N with four bonds is N+ (IUPAC 2013 Recommendations,
    // P-73.1.1, ammonium cations); H atoms drawn
    const atoms = [{ z: 6, charge: 0 }, { z: 6, charge: 0 }, { z: 7, charge: 1 }, { z: 6, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }];
    const bonds = [[0, 1], [1, 2], [2, 3], [1, 4], [1, 5], [2, 6], [2, 7], [3, 8], [3, 9], [3, 10]].map(([a, b]) => ({ a, b, order: 1 }));
    const mol = { atoms, bonds };
    expect(m.groupLabel(mol, 1, 0)).toBe('CH2NH2+CH3');
    expect(typeof m.chargedGroupSmiles).toBe('function');
    const g = atomLabelGraph({ label: m.groupLabel(mol, 1, 0), group: m.chargedGroupSmiles!(mol, 1, 0) })!;
    expect(g.atoms.map((x) => [x.z, x.charge ?? 0])).toEqual([[6, 0], [7, 1], [6, 0]]);
    // (a charge of two: [NH3+2])
    const two = { atoms: [{ z: 6, charge: 0 }, { z: 7, charge: 2 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }], bonds: [[0, 1], [1, 2], [1, 3], [1, 4]].map(([a, b]) => ({ a, b, order: 1 })) };
    expect(atomLabelGraph({ group: m.chargedGroupSmiles!(two, 1, 0) })!.atoms.map((x) => x.charge ?? 0)).toEqual([2]);
    // (a branched one: the trimethylammonium group, NMe3+, N with four bonds, as above)
    const tma = { atoms: [{ z: 6, charge: 0 }, { z: 7, charge: 1 }, { z: 6, charge: 0 }, { z: 6, charge: 0 }, { z: 6, charge: 0 }], bonds: [[0, 1], [1, 2], [1, 3], [1, 4]].map(([a, b]) => ({ a, b, order: 1 })) };
    expect(atomLabelGraph({ group: m.chargedGroupSmiles!(tma, 1, 0) })!.atoms.map((x) => [x.z, x.charge ?? 0])).toEqual([[7, 1], [6, 0], [6, 0], [6, 0]]);
    // (an uncharged group needs none)
    expect(m.chargedGroupSmiles!({ atoms: atoms.map((a) => ({ ...a, charge: 0 })), bonds }, 1, 0)).toBeUndefined();
  });
});

describe('Outside review of the fixes ▸ Draw Next Intermediate with a structure drawn in perspective', () => {
  it('turns its depths over when it mirrors it, so its stereocenter is kept', () => {
    // the Diels–Alder reaction of buta-1,3-diene and a dienophile whose substituent is drawn toward the
    // reader by depth, as a 3-D template places it (Clayden, Greeves and Warren, Organic Chemistry, 2nd edn, ch. 34)
    let mirrored = 0;
    for (const shift of [-0.6, -0.3, 0, 0.3, 0.6]) {
      const doc = new Doc();
      const L = doc.style.bondLength;
      const corner = (k: number, out = 0) => ({ x: 200 + (L + out) * Math.cos(((90 + 60 * k) * Math.PI) / 180), y: 200 + (L + out) * Math.sin(((90 + 60 * k) * Math.PI) / 180) });
      let c: number[] = [], e: number[] = [], s = 0;
      doc.edit('build', () => {
        c = [0, 1, 2, 3].map((k) => { const p = corner(k); return doc.addAtom(p.x, p.y, 6).id; });
        doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); doc.addBond(c[2], c[3], 2);
        e = [5, 4].map((k) => { const p = corner(k, 1.4 * L); return doc.addAtom(p.x + shift * L, p.y, 6, { depth: 0 }).id; });
        doc.addBond(e[0], e[1], 2);
        const p = doc.atoms.get(e[0])!;
        s = doc.addAtom(p.x - 0.9 * L, p.y + 0.4 * L, 6, { depth: 0.5 * L }).id;
        doc.addBond(e[0], s, 1);
      });
      const side = (d: { atoms: Map<number, { x: number; y: number }> }) => {
        const a = d.atoms.get(e[0])!, b = d.atoms.get(e[1])!, q = d.atoms.get(s)!;
        return Math.sign((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x));
      };
      const depth = (d: typeof doc) => Math.sign(d.atoms.get(s)!.depth! - d.atoms.get(e[0])!.depth!);
      const before = side(doc) * depth(doc);
      const bond = (a: number, b: number): PushEnd => ({ kind: 'bond', id: doc.bondBetween(a, b)!.id });
      pushTo(doc, bond(c[0], c[1]), bond(c[1], c[2]));
      pushTo(doc, bond(c[2], c[3]), { kind: 'gap', a1: c[3], a2: e[1] });
      pushTo(doc, bond(e[0], e[1]), { kind: 'gap', a1: e[0], a2: c[0] });
      const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())));
      expect(out, `${shift}`).not.toBeNull();
      if (side(out!) !== side(doc)) mirrored++;
      expect(side(out!) * depth(out!), `${shift}`).toBe(before);
    }
    expect(mirrored).toBeGreaterThan(0);
  });
});

describe('Outside review of the fixes ▸ an RXN file pasted with spaces before it', () => {
  it('is read', async () => {
    const { parseRxn, rxnBlockV3000 } = await import('../src/chem/reaction-io');
    const mol = ['', '  Chemweave', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 1 0 0 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 C 0 0 0 0', 'M  V30 END ATOM', 'M  V30 END CTAB', 'M  END', ''].join('\n');
    expect(parseRxn('  ' + rxnBlockV3000({ reactants: [mol], products: [mol], agents: [] }))?.reactants.length).toBe(1);
    // (and opened as a file)
    const { readRxnFile } = await import('../src/io/chem-formats');
    expect(readRxnFile('  ' + rxnBlockV3000({ reactants: [mol], products: [mol], agents: [] }))).toBeTruthy();
  });
});
