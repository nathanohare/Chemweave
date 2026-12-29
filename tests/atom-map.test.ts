// @vitest-environment jsdom
import { beforeAll, describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { mapAtoms, applyAtomMap, clearAtomMap, mapColour, MADE_COLOUR, BROKEN_COLOUR } from '../src/morph/atom-map';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { Doc } from '../src/model';
import { readMapping } from '../src/morph/numbers';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);
const load = (stem: string) => readCdxml(readFileSync(`tests/morph/${stem}.cdxml`, 'utf8')).doc;

describe('atom mapping', () => {
  it('maps a step the way the animation pairs it', arial(() => {
    const doc = load('Cation-olefin cyclization');
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(m.steps).toBe(1);
    // 22 atoms before and after (cdxmorph's automatic pairing leaves a methyl group out): every carbon is
    // paired as in the pairing chosen by hand, and the alcohol's oxygen with the ketone's
    expect(Math.max(...m.numbers.values())).toBe(22);
    expect([m.numbers.size, m.unmatched]).toEqual([22 + 22, 0]);
    const [hand] = readMapping(doc, readFileSync('tests/morph/Cation-olefin cyclization.mapping.json', 'utf8'), 1);
    expect(hand.pairs).toHaveLength(21);
    for (const [p, q] of hand.pairs!) expect(m.numbers.get(p)).toBe(m.numbers.get(q));
    const zOf = new Map<number, Set<number>>();
    for (const [id, n] of m.numbers) zOf.set(n, new Set([...(zOf.get(n) ?? []), doc.atoms.get(id)!.z]));
    for (const zs of zOf.values()) expect(zs.size).toBe(1);
  }));

  it('uses the pairs chosen by hand in Animate Reaction', arial(() => {
    const doc = load('Cation-olefin cyclization');
    const [morph] = readMapping(doc, readFileSync('tests/morph/Cation-olefin cyclization.mapping.json', 'utf8'), 1);
    const arrow = [...doc.arrows.keys()][0];
    doc.edit('Pairs', () => doc.updateArrow(arrow, { morph }));
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas), { arrow });
    // cdxmorph check with the saved mapping, which leaves both oxygens (water lost, water added) out: 21 paired, 1 broken, 4 made
    // (all 22 starting atoms have a number, the lost oxygen one of its own)
    expect(m.numbers.size).toBe(22 + 21);
    expect(m.broken.length).toBe(1);
    expect(m.made.length).toBe(4);
    expect(m.unmatched).toBe(1); // 22 atoms made, 21 of them paired: the ketone's oxygen, from the water added
  }));

  it('keeps numbers through a scheme of several steps', arial(() => {
    const doc = load('Hajos-Parrish sequence');
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(m.steps).toBeGreaterThan(1);
    // every number is used once per structure at most
    const perFrag = new Map<string, Set<number>>();
    for (const [id, n] of m.numbers) {
      const key = [...doc.fragmentOf(id)].sort((a, b) => a - b).join(',');
      const s = perFrag.get(key) ?? new Set();
      expect(s.has(n)).toBe(false);
      s.add(n);
      perFrag.set(key, s);
    }
  }));

  it('shows the map as numbers, colours and bond marks, and clears only its own', arial(() => {
    const doc = load('Cation-olefin cyclization');
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    const [first, n] = [...m.numbers][0];
    // an atom number typed by hand stays
    const other = [...m.numbers.keys()][1];
    doc.edit('Number', () => doc.updateAtom(other, { atomNumber: '7a', showNumber: true }));
    let kept = { keptNumbers: 0, keptColours: 0 };
    doc.edit('Map', () => { kept = applyAtomMap(doc, m, { numbers: true, colours: true, bonds: true }); });
    expect(kept.keptNumbers).toBe(1);
    const a = doc.atoms.get(first)!;
    expect(a.mapNo).toBe(n);
    expect(a.atomNumber).toBe(String(n));
    expect(a.highlight).toBe(mapColour(n));
    expect(doc.bonds.get(m.made[0])!.highlight).toBe(MADE_COLOUR);
    expect(doc.bonds.get(m.broken[0])!.highlight).toBe(BROKEN_COLOUR);
    // saved and opened again
    const back = readCdxml(writeCdxml(doc)).doc;
    expect([...back.atoms.values()].filter((x) => x.mapNo).length).toBe(m.numbers.size);
    doc.edit('Clear', () => { clearAtomMap(doc); });
    expect(doc.atoms.get(first)!.mapNo).toBeUndefined();
    expect(doc.atoms.get(first)!.atomNumber).toBeUndefined();
    expect(doc.atoms.get(first)!.highlight).toBeUndefined();
    expect(doc.atoms.get(other)!.atomNumber).toBe('7a');
    expect(doc.bonds.get(m.made[0])!.highlight).toBeUndefined();
  }));

  it('saves the map as ChemDraw\'s own atom map on the step, and reads ChemDraw\'s map', arial(() => {
    const doc = load('Cation-olefin cyclization');
    const [morph] = readMapping(doc, readFileSync('tests/morph/Cation-olefin cyclization.mapping.json', 'utf8'), 1);
    const arrow = [...doc.arrows.keys()][0];
    doc.edit('Pairs', () => doc.updateArrow(arrow, { morph }));
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas), { arrow });
    doc.edit('Map', () => { applyAtomMap(doc, m, { numbers: true, colours: false, bonds: false }); });
    const x = new DOMParser().parseFromString(writeCdxml(doc).replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml');
    const st = x.getElementsByTagName('step')[0];
    const pairs = (st.getAttribute('ReactionStepAtomMap') ?? '').trim().split(/\s+/);
    // a pair for each mapped reactant atom (unmatched atoms have none)
    expect(pairs.length / 2).toBe(21);
    expect(st.getAttribute('ReactionStepAtomMapManual')).toBe(st.getAttribute('ReactionStepAtomMap'));
    // a file mapped in ChemDraw (no numbers of ours): read from the step
    for (const t of [...x.getElementsByTagName('objecttag')]) if (t.getAttribute('Name') === 'Chem Illustrator map') t.parentNode!.removeChild(t);
    const back = readCdxml(new XMLSerializer().serializeToString(x)).doc;
    const mapped = [...back.atoms.values()].filter((a) => a.mapNo);
    expect(mapped.length).toBe(42);
    const byNo = new Map<number, number[]>();
    for (const a of mapped) byNo.set(a.mapNo!, [...(byNo.get(a.mapNo!) ?? []), a.z]);
    for (const zs of byNo.values()) { expect(zs).toHaveLength(2); expect(zs[0]).toBe(zs[1]); }
    // saved again after an edit elsewhere, the step's map is left as ChemDraw wrote it
    const one = [...back.atoms.values()][0];
    back.edit('Move', () => back.moveAtoms(new Set([one.id]), 1, 0));
    const again = new DOMParser().parseFromString(writeCdxml(back).replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml').getElementsByTagName('step')[0];
    expect(again.getAttribute('ReactionStepAtomMap')).toBe(st.getAttribute('ReactionStepAtomMap'));
  }));

  it('writes and reads map numbers in molfiles', () => {
    const d = new Doc();
    d.edit('Draw', () => {
      const a = d.addAtom(0, 0, 6, { mapNo: 3 });
      const b = d.addAtom(14, 0, 8, { mapNo: 12 });
      d.addBond(a.id, b.id, 1);
    });
    expect(toMolfile(d, d.atoms.keys()).molblock).not.toMatch(/ 3  0  0\n/);
    const mb = toMolfile(d, d.atoms.keys(), '', { maps: true }).molblock;
    const lines = mb.split('\n');
    expect(lines[4].slice(60, 63)).toBe('  3');
    expect(lines[5].slice(60, 63)).toBe(' 12');
    const e = new Doc();
    let ids: number[] = [];
    e.edit('Paste', () => { ids = addMolfile(e, mb, 0, 0); });
    expect(ids.map((id) => e.atoms.get(id)!.mapNo)).toEqual([3, 12]);
    expect(e.atoms.get(ids[1])!.atomNumber).toBe('12');
  });
});

describe('map number boxes', () => {
  it('boxes only a number that is the atom map number, and keeps the box clear of the atom', async () => {
    const { isMapNumber, mapBox, numberBox } = await import('../src/render/atom-marks');
    const { StereoPlacer } = await import('../src/chem/stereo');
    const { parseSettings } = await import('../src/settings');
    const doc = new Doc();
    let id = 0;
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0);
      const b = doc.addAtom(30, 0);
      doc.addBond(a.id, b.id);
      doc.updateAtom(a.id, { mapNo: 3, atomNumber: '3', showNumber: true });
      id = a.id;
    });
    const a = doc.atoms.get(id)!;
    expect(isMapNumber(a)).toBe(true);
    expect(isMapNumber({ ...a, atomNumber: '7' })).toBe(false);
    const p = new StereoPlacer(doc, arialWidth).number(a);
    const w = arialWidth('3', p.size);
    const box = mapBox(p, w), inner = numberBox(p, w);
    expect(box.x1).toBeLessThan(inner.x1);
    expect(box.y2).toBeGreaterThan(inner.y2);
    expect(box.x2 < a.x || box.x1 > a.x || box.y2 < a.y || box.y1 > a.y).toBe(true);
    expect(parseSettings(JSON.stringify({ mapLook: 'grey' })).mapLook).toBe('grey');
    expect(parseSettings(JSON.stringify({ mapLook: 'bogus' })).mapLook).toBe('grey');
    // the first version's light peach became the starting custom format
    expect(parseSettings(JSON.stringify({ mapLook: 'peach' })).mapLook).toBe('custom');
    expect(parseSettings('{}').mapBox.fill).toBe('#fbdcc2');
    const own = parseSettings(JSON.stringify({ mapBox: { fill: '', pattern: 'dots', border: 'red', borderWidth: 99, shadow: true } })).mapBox;
    expect(own).toMatchObject({ fill: '', pattern: 'dots', border: '#000000', borderWidth: 5, shadow: true, rounded: true });
  });

  // The maintainer, 2026-11-03: the box look is saved with the drawing, so a figure looks the same on any
  // computer; the program's setting is only the default for drawings with none of their own
  it('saves the box look with the drawing, and keeps it on another computer and through a style change', async () => {
    const { docMapLook, mapLookPrefs, ACS_1996 } = await import('../src/style');
    const { applyStyle } = await import('../src/drawing-styles');
    const before = { look: mapLookPrefs.look, custom: { ...mapLookPrefs.custom } };
    try {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const a = doc.addAtom(0, 0), b = doc.addAtom(30, 0);
        doc.addBond(a.id, b.id);
        doc.updateAtom(a.id, { mapNo: 1, atomNumber: '1', showNumber: true });
      });
      const box = { fill: '#c0ffee', pattern: 'dots' as const, patternColor: '#112233', border: '#445566', borderWidth: 1.2, text: '#778899', bold: true, shadow: true, rounded: false };
      doc.edit('Map Number Format', () => doc.setStyle({ ...doc.style, mapLook: 'custom', mapBox: box }));
      const xml = writeCdxml(doc);
      // another computer, whose own default is the gray outline
      mapLookPrefs.look = 'grey';
      mapLookPrefs.custom = { ...before.custom };
      const back = readCdxml(xml).doc;
      expect(docMapLook(back.style)).toEqual({ look: 'custom', custom: box });
      back.edit('Drawing style', () => applyStyle(back, { ...ACS_1996 }, 'restyle'));
      expect(docMapLook(back.style)).toEqual({ look: 'custom', custom: box });
      // a drawing with map numbers saves the look it shows (here the default), so it is fixed from then on
      const plain = readCdxml(writeCdxml(new Doc())).doc;
      expect(plain.style.mapLook).toBeUndefined();
      const d2 = readCdxml(xml.replace(/<objecttag[^>]*Chem Illustrator map numbers[^>]*\/>/, '')).doc;
      expect(d2.style.mapLook).toBeUndefined();
      expect(docMapLook(d2.style).look).toBe('grey');
      mapLookPrefs.look = 'tint';
      expect(readCdxml(writeCdxml(d2)).doc.style.mapLook).toBe('tint');
    } finally {
      mapLookPrefs.look = before.look;
      mapLookPrefs.custom = before.custom;
    }
  });
});

// Review 2026-11-03: a starting material that falls apart into several products was mapped onto
// one of them only (the rest left without numbers, bonds made and broken miscounted), and a big
// step froze the program for seconds (7 s for 120 atoms each side, 22 s for 390 atoms).
describe('mapping steps that split up, and big steps', () => {
  let RDKit: { get_mol(s: string): { set_new_coords(): void; get_molblock(): string; delete(): void } };
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
  /** Starting materials, an arrow and the products in a row, joined by + signs, laid out by RDKit. */
  const reaction = (starting: string[], products: string[]) => {
    const doc = new Doc();
    const bl = doc.style.bondLength;
    const ids = { r: [] as number[][], p: [] as number[][] };
    doc.edit('Draw', () => {
      let x = 0;
      const put = (smiles: string, i: number) => {
        if (i) doc.addCaption({ x: x - bl * 1.1, y: 4, runs: [{ text: '+' }], justify: 'left' });
        const m = RDKit.get_mol(smiles);
        m.set_new_coords();
        const got = addMolfile(doc, m.get_molblock(), 0, 0);
        m.delete();
        const xs = got.map((id) => doc.atoms.get(id)!.x), ys = got.map((id) => doc.atoms.get(id)!.y);
        doc.moveAtoms(got, x - Math.min(...xs), -(Math.min(...ys) + Math.max(...ys)) / 2);
        x += Math.max(...xs) - Math.min(...xs) + bl * 2;
        return got;
      };
      starting.forEach((s, i) => ids.r.push(put(s, i)));
      const lw = doc.style.lineWidth;
      doc.addArrow({ tail: { x, y: 0 }, head: { x: x + bl * 4, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
      x += bl * 5.5;
      products.forEach((s, i) => ids.p.push(put(s, i)));
    });
    return { doc, ids };
  };
  /** Structures and arrows ('>') in a row, '+' signs between structures on one side; the atoms of each structure. */
  const scheme = (items: string[]) => {
    const doc = new Doc();
    const bl = doc.style.bondLength, lw = doc.style.lineWidth;
    const out: number[][] = [];
    doc.edit('Draw', () => {
      let x = 0, prev = '>';
      for (const s of items) {
        if (s === '>') {
          doc.addArrow({ tail: { x, y: 0 }, head: { x: x + bl * 4, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
          x += bl * 5.5;
        } else {
          if (prev !== '>') doc.addCaption({ x: x - bl * 1.1, y: 4, runs: [{ text: '+' }], justify: 'left' });
          const m = RDKit.get_mol(s);
          m.set_new_coords();
          const got = addMolfile(doc, m.get_molblock(), 0, 0);
          m.delete();
          const xs = got.map((id) => doc.atoms.get(id)!.x), ys = got.map((id) => doc.atoms.get(id)!.y);
          doc.moveAtoms(got, x - Math.min(...xs), -(Math.min(...ys) + Math.max(...ys)) / 2);
          x += Math.max(...xs) - Math.min(...xs) + bl * 2;
          out.push(got);
        }
        prev = s;
      }
    });
    return { doc, mols: out };
  };

  // A step mapped on its own was numbered from 1 again, so its starting material (the product of the
  // step before) lost the numbers it shared with that step, and the new numbers clashed with them.
  it('maps one step again without renumbering what the step before gave it', arial(() => {
    // textbook ester chemistry: ethanol + acetyl chloride -> ethyl acetate, then ethyl acetate +
    // water -> ethanol + acetic acid (ester formation from an acid chloride and ester hydrolysis:
    // Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford, 2012)
    const { doc, mols } = scheme(['CCO', 'CC(=O)Cl', '>', 'CCOC(C)=O', 'O', '>', 'CCO', 'CC(=O)O']);
    const [etoh, acCl, ester, water, etoh2, acoh] = mols;
    const r = new Renderer(noCanvas, noCanvas);
    const all = mapAtoms(doc, r);
    expect(all.steps).toBe(2);
    doc.edit('Map', () => { applyAtomMap(doc, all, { numbers: false, colours: false, bonds: false }); });
    const before = new Map([...doc.atoms.values()].map((a) => [a.id, a.mapNo]));
    const top = Math.max(...[...etoh, ...acCl].map((id) => before.get(id)!));
    const arrows = [...doc.arrows.keys()].sort((a, b) => doc.arrows.get(a)!.tail.x - doc.arrows.get(b)!.tail.x);
    const one = mapAtoms(doc, r, { arrow: arrows[1] });
    doc.edit('Map', () => { applyAtomMap(doc, one, { numbers: false, colours: false, bonds: false }); });
    // the ester keeps the numbers the first step gave it, and so do the first step's starting materials
    for (const id of [...etoh, ...acCl, ...ester]) expect(doc.atoms.get(id)!.mapNo, `atom ${id}`).toBe(before.get(id));
    // water's oxygen is new: the next free number, not one the first step already uses
    expect(doc.atoms.get(water[0])!.mapNo).toBe(top + 1);
    // the products carry only the ester's and water's numbers
    const given = new Set([...ester, ...water].map((id) => doc.atoms.get(id)!.mapNo));
    for (const id of [...etoh2, ...acoh]) expect(given.has(doc.atoms.get(id)!.mapNo)).toBe(true);
    // and the pairing itself (atoms in SMILES order: ester C C O C(C) =O, ethanol C C O, acid C C =O O):
    // the ethyl carbons go to ethanol, the acyl carbon and its methyl to acetic acid
    const no = (id: number) => doc.atoms.get(id)!.mapNo;
    expect([no(etoh2[0]), no(etoh2[1])]).toEqual([no(ester[0]), no(ester[1])]);
    expect([no(acoh[0]), no(acoh[1])]).toEqual([no(ester[4]), no(ester[3])]);
    // the three oxygens (the ester's two and water's) go to the three product oxygens, as mapping
    // every step paired them (counting bonds made and broken can't tell acyl-oxygen cleavage from
    // alkyl-oxygen cleavage: each breaks one bond and makes one)
    const oxygens = [etoh2[2], acoh[2], acoh[3]];
    expect(new Set(oxygens.map(no))).toEqual(new Set([ester[2], ester[5], water[0]].map(no)));
    expect(oxygens.map(no)).toEqual(oxygens.map((id) => before.get(id)));
  }));

  // A product atom the step's map leaves without a partner lost its number when the step was mapped
  // again (the next step still pairs by it), and new numbers didn't count numbers left on the
  // products, so a number could be given twice.
  it('maps one step again keeping a product atom\'s number the map leaves alone, and giving no number twice', arial(() => {
    // ethyl acetate -> ethanol + acetic acid, with the water not drawn: the acid's OH oxygen has no
    // partner (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford, 2012)
    const { doc, mols } = scheme(['CCOC(C)=O', '>', 'CCO', 'CC(=O)O']);
    const [ester, , acoh] = mols;
    const r = new Renderer(noCanvas, noCanvas);
    const arrow = [...doc.arrows.keys()][0];
    // numbers as an earlier map left them: the ester's from the step before, and 30 on the
    // products' oxygens (the step after pairs by it)
    const [etoh] = mols.slice(1);
    const oxygens = [etoh[2], acoh[2], acoh[3]];
    doc.edit('Numbers', () => {
      ester.forEach((id, i) => doc.updateAtom(id, { mapNo: i + 1 }));
      for (const id of oxygens) doc.updateAtom(id, { mapNo: 30 });
    });
    const one = mapAtoms(doc, r, { arrow });
    expect(one.unmatched).toBe(1);
    doc.edit('Map', () => { applyAtomMap(doc, one, { numbers: false, colours: false, bonds: false }); });
    const no = (id: number) => doc.atoms.get(id)!.mapNo;
    expect(ester.map(no)).toEqual([1, 2, 3, 4, 5, 6]);
    // the oxygen with no partner keeps its 30; the other two get the ester oxygens' numbers
    expect(oxygens.map(no).sort((a, b) => a! - b!)).toEqual([3, 6, 30]);
    // each number at most once in each structure
    for (const m of mols) { const ns = m.map(no).filter(Boolean); expect(new Set(ns).size, String(ns)).toBe(ns.length); }

    // a new starting material now: its number comes after every number in the drawing, the 30 included
    const two = scheme(['CCOC(C)=O', 'O', '>', 'CCO', 'CC(=O)O']);
    const [e2, w2, , a2] = two.mols;
    two.doc.edit('Numbers', () => {
      e2.forEach((id, i) => two.doc.updateAtom(id, { mapNo: i + 1 }));
      two.doc.updateAtom(a2[0], { mapNo: 30 });
    });
    const m2 = mapAtoms(two.doc, r, { arrow: [...two.doc.arrows.keys()][0] });
    expect(m2.numbers.get(w2[0])).toBe(31);
  }));

  // A big structure whose rarest element leaves (a lone Cl replaced) was seeded only from that
  // element, which the products don't have, so none of its atoms were mapped.
  it('maps a big structure whose rarest element leaves', arial(() => {
    // an SN2 substitution of a long-chain alkyl chloride by hydroxide (Clayden, Greeves and Warren,
    // Organic Chemistry, 2nd ed., Oxford, 2012): 150 carbons, so the step counts as big
    const { doc, ids } = reaction(['C'.repeat(150) + 'Cl'], ['C'.repeat(150) + 'O']);
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    // only the new oxygen has no starting-material atom
    expect(m.unmatched).toBe(1);
    expect(ids.p[0].filter((id) => !m.numbers.has(id)).length).toBe(1);
  }), 30000);

  it('maps every product of a Boc removal, an ester hydrolysis and a retro-Diels–Alder', arial(() => {
    for (const [starting, products, made, broken] of [
      [['CC(C)(C)OC(=O)NCc1ccccc1'], ['NCc1ccccc1', 'O=C=O', 'C=C(C)C'], 0, 2],
      [['CC(=O)OC1CCC(OC(C)=O)CC1', 'O'], ['OC1CCC(OC(C)=O)CC1', 'CC(=O)O'], 1, 1],
      [['C1=CCCCC1'], ['C=CC=C', 'C=C'], 0, 2],
    ] as [string[], string[], number, number][]) {
      const { doc, ids } = reaction(starting, products);
      const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
      expect(m.unmatched, products.join(' + ')).toBe(0);
      for (const p of ids.p) for (const id of p) expect(m.numbers.has(id)).toBe(true);
      expect([m.made.length, m.broken.length], products.join(' + ')).toEqual([made, broken]);
    }
    // the acetate's carbonyl oxygen goes with the acetic acid, the water's oxygen too (acyl–O cleavage)
    const { doc, ids } = reaction(['CC(=O)OC1CCC(OC(C)=O)CC1', 'O'], ['OC1CCC(OC(C)=O)CC1', 'CC(=O)O']);
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    const water = m.numbers.get(ids.r[1][0]);
    expect(ids.p[1].map((id) => m.numbers.get(id))).toContain(water);
  }));

  it('maps a big step in well under a second', arial(() => {
    const { doc } = reaction(['C'.repeat(60), 'C'.repeat(60)], ['C'.repeat(120)]);
    const t0 = performance.now();
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(performance.now() - t0).toBeLessThan(1000);
    expect([m.unmatched, m.made.length, m.broken.length]).toEqual([0, 1, 0]);
    const ring = 'c1ccc(cc1)'.repeat(16);
    const big = reaction([ring + 'C', ring + 'Br'], [ring + 'C' + ring]);
    const t1 = performance.now();
    const n = mapAtoms(big.doc, new Renderer(noCanvas, noCanvas));
    expect(performance.now() - t1).toBeLessThan(2500);
    expect(n.unmatched).toBe(0);
  }), 30000);
});

describe('Map Atoms with a structure redrawn across an equivalency sign', () => {
  // Ethanol (CH3CH2OH) drawn twice with an equivalency sign between, then oxidized to ethanal
  // (CH3CHO), the textbook primary-alcohol oxidation (Clayden, Organic Chemistry, 2nd ed., ch. 23):
  // three heavy atoms on each side, so three map numbers.
  it('gives the redrawn copy the numbers of the one it redraws, not new ones', arial(() => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const left: number[] = [], right: number[] = [], prod: number[] = [];
    doc.edit('Draw', () => {
      const chain = (x0: number, dir: number, out: number[], double = false) => {
        [6, 6, 8].forEach((z, i) => out.push(doc.addAtom(x0 + dir * i * L * 0.87, i % 2 ? -L / 2 : 0, z).id));
        doc.addBond(out[0], out[1]); doc.addBond(out[1], out[2], double ? 2 : 1);
      };
      chain(0, 1, left);
      doc.addShape({ kind: 'line', x1: 36, y1: -6, x2: 46, y2: -6 } as never);
      doc.addShape({ kind: 'line', x1: 36, y1: -2, x2: 46, y2: -2 } as never);
      chain(82, -1, right);
      doc.addArrow({ tail: { x: 95, y: -5 }, head: { x: 160, y: -5 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as never);
      chain(175, 1, prod, true);
    });
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(m.steps).toBe(1);
    expect(Math.max(...m.numbers.values())).toBe(3);
    // the copy before the sign has the same three numbers as the one at the arrow
    expect(new Set(left.map((id) => m.numbers.get(id)))).toEqual(new Set([1, 2, 3]));
    expect(new Set(right.map((id) => m.numbers.get(id)))).toEqual(new Set([1, 2, 3]));
    // nothing of the redrawn copy counts as a bond broken
    expect(m.broken.filter((b) => left.includes(doc.bonds.get(b)!.a1) || left.includes(doc.bonds.get(b)!.a2))).toEqual([]);
  }));

  /** Atoms in a zigzag row from x0 (`dir` 1 to the right, -1 to the left), bonded in turn with the bond orders given. */
  const chainOf = (doc: Doc, x0: number, dir: number, zs: number[], orders: number[] = []) => {
    const L = doc.style.bondLength;
    const ids = zs.map((z, i) => doc.addAtom(x0 + dir * i * L * 0.87, i % 2 ? -L / 2 : 0, z).id);
    for (let i = 1; i < ids.length; i++) doc.addBond(ids[i - 1], ids[i], orders[i - 1] ?? 1);
    return ids;
  };
  const sign = (doc: Doc, x1: number, x2: number) => {
    doc.addShape({ kind: 'line', x1, y1: -6, x2, y2: -6 } as never);
    doc.addShape({ kind: 'line', x1, y1: -2, x2, y2: -2 } as never);
  };
  const arrowAt = (doc: Doc, x1: number, x2: number) =>
    doc.addArrow({ tail: { x: x1, y: -5 }, head: { x: x2, y: -5 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as never);

  // But-3-en-1-ol oxidized to but-3-enal (Clayden ch. 23), a slide saved for the redrawn copy that has no place in it:
  // the lines of the animation don't change which molecule it is.
  it('takes a copy with a saved slide that no longer fits as the same molecule', arial(() => {
    const doc = new Doc();
    let left: number[] = [], right: number[] = [];
    doc.edit('Draw', () => {
      left = chainOf(doc, 0, 1, [6, 6, 6, 6, 8], [2, 1, 1, 1]);
      sign(doc, 62, 72);
      right = chainOf(doc, 134, -1, [6, 6, 6, 6, 8], [2, 1, 1, 1]);
      arrowAt(doc, 147, 212);
      chainOf(doc, 227, 1, [6, 6, 6, 6, 8], [2, 1, 1, 2]);
      doc.updateAtom(right[0], { turnMorph: { slides: [[[left[0], left[1]], [left[2], left[3]]]] } });
    });
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(new Set(left.map((id) => m.numbers.get(id)))).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(new Set(right.map((id) => m.numbers.get(id)))).toEqual(new Set([1, 2, 3, 4, 5]));
  }));

  // Review of the fix above: with the usual space around the sign, the far copy was still taken as
  // more starting material (the same ethanol to ethanal oxidation, Clayden ch. 23).
  it('gives the copy its numbers with space around the sign too', arial(() => {
    const doc = new Doc();
    let left: number[] = [], right: number[] = [];
    doc.edit('Draw', () => {
      left = chainOf(doc, 0, 1, [6, 6, 8]);
      sign(doc, 48, 58);
      right = chainOf(doc, 106, -1, [6, 6, 8]);
      arrowAt(doc, 119, 184);
      chainOf(doc, 199, 1, [6, 6, 8], [1, 2]);
    });
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(m.steps).toBe(1);
    expect(Math.max(...m.numbers.values())).toBe(3);
    expect(new Set(left.map((id) => m.numbers.get(id)))).toEqual(new Set([1, 2, 3]));
    expect(new Set(right.map((id) => m.numbers.get(id)))).toEqual(new Set([1, 2, 3]));
    expect(m.unmatched).toBe(0);
  }));

  // Review of the fix above: a second starting material beside a redrawn one was taken as a copy of
  // it. Methylamine and ethanal give N-ethylidenemethylamine (CH3CH=NCH3) and water, the textbook
  // imine formation (Clayden, Organic Chemistry, 2nd ed., ch. 11): every product atom comes from a
  // starting material, the C and N of methylamine keep their own numbers.
  it('keeps a second starting material beside a redrawn one as a starting material', arial(() => {
    const doc = new Doc();
    let amine: number[] = [], ald: number[] = [], copy: number[] = [], prod: number[] = [];
    doc.edit('Draw', () => {
      amine = chainOf(doc, 0, 1, [6, 7]);
      doc.addCaption({ x: 22, y: 4, runs: [{ text: '+' }], justify: 'left' });
      ald = chainOf(doc, 36, 1, [6, 6, 8], [1, 2]);
      sign(doc, 72, 82);
      copy = chainOf(doc, 118, -1, [6, 6, 8], [1, 2]);
      arrowAt(doc, 131, 196);
      prod = chainOf(doc, 211, 1, [6, 6, 7, 6], [1, 2, 1]);
    });
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(m.steps).toBe(1);
    expect(m.unmatched).toBe(0);
    // methylamine's carbon and nitrogen have numbers of their own, which the product's N and N-methyl carry
    const [c, n] = amine.map((id) => m.numbers.get(id));
    expect(c).toBeDefined(); expect(n).toBeDefined();
    expect(new Set([c, n]).size).toBe(2);
    expect(m.numbers.get(prod[2])).toBe(n);
    expect(m.numbers.get(prod[3])).toBe(c);
    // and the ethanal drawn twice has one set of numbers, none of them methylamine's
    expect(new Set(ald.map((id) => m.numbers.get(id)))).toEqual(new Set(copy.map((id) => m.numbers.get(id))));
    for (const id of ald) expect([c, n]).not.toContain(m.numbers.get(id));
  }));

  // Review of the fix above: a pairing chosen by hand in Animate Reaction for the step across the
  // sign was not used for the map. Acetone ((CH3)2C=O) drawn twice, then reduced to propan-2-ol,
  // the textbook ketone reduction by sodium borohydride (Clayden, Organic Chemistry, 2nd ed., ch. 6);
  // its two methyl groups are alike, so only the hand pairing says which is which.
  it('pairs the redrawn copy as chosen by hand for the step across the sign', arial(() => {
    for (const crossed of [false, true]) {
      const doc = new Doc();
      const L = doc.style.bondLength;
      const acetone = (x: number, z = 8) => {
        const c = doc.addAtom(x, 0, 6).id, o = doc.addAtom(x, -L, z).id;
        const a = doc.addAtom(x - 0.87 * L, L / 2, 6).id, b = doc.addAtom(x + 0.87 * L, L / 2, 6).id;
        doc.addBond(c, o, 2); doc.addBond(c, a); doc.addBond(c, b);
        return { c, o, a, b };
      };
      let left!: ReturnType<typeof acetone>, copy!: ReturnType<typeof acetone>;
      doc.edit('Draw', () => {
        left = acetone(13);
        sign(doc, 36, 46);
        copy = acetone(70);
        arrowAt(doc, 95, 160);
        acetone(188);
      });
      const pairs: [number, number][] = [[left.c, copy.c], [left.a, crossed ? copy.b : copy.a]];
      doc.edit('Pairing', () => doc.updateAtom(copy.c, { turnMorph: { pairs } }));
      const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
      expect(m.numbers.get(left.a)).toBeDefined();
      expect(m.numbers.get(left.a)).toBe(m.numbers.get(crossed ? copy.b : copy.a));
      expect(m.numbers.get(left.b)).toBe(m.numbers.get(crossed ? copy.a : copy.b));
    }
  }));

  // Outside review: with a sign on its side, every starting material is a step of its own, and the
  // first of two equivalents (A + A = A′) was taken as one more redrawing, so half the product had no
  // numbers. Two ethanal give 3-hydroxybutanal, the textbook aldol addition (Clayden, Organic
  // Chemistry, 2nd ed., ch. 26): six heavy atoms, three from each ethanal.
  it('keeps a second equivalent, joined by a + sign, as a starting material', arial(() => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let first: number[] = [], second: number[] = [], copy: number[] = [], prod: number[] = [];
    doc.edit('Draw', () => {
      first = chainOf(doc, 0, 1, [6, 6, 8], [1, 2]);
      doc.addCaption({ x: 34, y: 4, runs: [{ text: '+' }], justify: 'left' });
      second = chainOf(doc, 48, 1, [6, 6, 8], [1, 2]);
      sign(doc, 84, 94);
      copy = chainOf(doc, 130, -1, [6, 6, 8], [1, 2]);
      arrowAt(doc, 143, 208);
      prod = chainOf(doc, 223, 1, [6, 6, 6, 6, 8], [1, 1, 1, 2]);
      const oh = doc.addAtom(223 + 0.87 * L, -1.5 * L, 8).id;
      doc.addBond(prod[1], oh);
      prod.push(oh);
    });
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(m.steps).toBe(1);
    expect(m.unmatched).toBe(0);
    expect(Math.max(...m.numbers.values())).toBe(6);
    // the copy has the numbers of the ethanal it redraws; the first ethanal has three of its own
    const own = new Set(first.map((id) => m.numbers.get(id)));
    expect(new Set(second.map((id) => m.numbers.get(id)))).toEqual(new Set(copy.map((id) => m.numbers.get(id))));
    expect(own.size).toBe(3);
    for (const id of copy) expect(own).not.toContain(m.numbers.get(id));
  }));

  // Outside review: the redrawing check paired atoms by bonds and labels only, so a different
  // molecule with the same skeleton across the sign (butane beside but-1-ene, all carbons) took the
  // other's numbers. But-1-ene is hydrogenated to butane (Clayden, Organic Chemistry, 2nd ed.,
  // ch. 23); the butane drawn before the sign is not but-1-ene redrawn, so it keeps numbers of its own.
  it('does not take a molecule with other bond orders across the sign as a redrawing', arial(() => {
    const doc = new Doc();
    let alkane: number[] = [], alkene: number[] = [];
    doc.edit('Draw', () => {
      alkane = chainOf(doc, 0, 1, [6, 6, 6, 6]);
      sign(doc, 48, 58);
      alkene = chainOf(doc, 106, -1, [6, 6, 6, 6], [2, 1, 1]);
      arrowAt(doc, 119, 184);
      chainOf(doc, 199, 1, [6, 6, 6, 6]);
    });
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(m.steps).toBe(1);
    const theirs = new Set(alkene.map((id) => m.numbers.get(id)));
    for (const id of alkane) if (m.numbers.has(id)) expect(theirs).not.toContain(m.numbers.get(id));
    expect(new Set(alkane.map((id) => m.numbers.get(id)))).not.toEqual(theirs);
  }));
});
