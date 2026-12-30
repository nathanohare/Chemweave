// @vitest-environment jsdom
//
// Found by the outside reviews of merged work (coordinators #2898, #2899): dative bonds to a metal written last in its label, numbered
// repeats with wavy double bonds, ligands taken without their metal, chair ring bonds, lone isotope ions, and alkylidenes with a count.
// (no source needed for any structure here but where one is given: made-up compounds, each read before and after it is saved, copied or drawn another way)

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { countElectrons, countSummary } from '../src/chem/electrons';
import { savedMolfile, smilesMolfile } from '../src/chem/molfile';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { addMolfile, molfileToSave } from '../src/io/chem-formats';
import { readCml, writeCml } from '../src/io/cml';
import { Doc, type BondDisplay } from '../src/model';

type RDKitMol = { get_smiles(): string; get_molblock(): string; set_new_coords(force: boolean): void; delete(): void };
let RDKit: { get_mol(text: string): RDKitMol | null };
beforeAll(async () => { RDKit = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof RDKit>)(); }, 30000);

const read = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
const smiles = (doc: Doc, ids: Iterable<number> = doc.atoms.keys()): string => read(smilesMolfile(doc, ids).molblock);
const opened = (molblock: string): Doc => { const back = new Doc(); back.bulk(() => addMolfile(back, molblock, 200, 200, { fromFile: true })); return back; };
const again = (doc: Doc): Doc => opened(molfileToSave(doc, [...doc.atoms.keys()]).molblock);
const bracketed = (doc: Doc, x1: number, x2: number, repeat: string): void => {
  doc.addShape({ kind: 'bracket', bracket: 'square', x1, y1: 50, x2: x1, y2: -50 } as never);
  doc.addShape({ kind: 'bracket', bracket: 'square', x1: x2, y1: -50, x2, y2: 50, repeat } as never);
};

describe('a dative bond to a metal written last in its label', () => {
  /** What the coordination bonds of a saved molfile join, as P>Pd. */
  const coordination = (molblock: string): string[] => {
    const sym = new Map([...molblock.matchAll(/^M {2}V30 (\d+) ([A-Z][a-z]?) /gm)].map((m) => [m[1], m[2]]));
    return [...molblock.matchAll(/^M {2}V30 \d+ 9 (\d+) (\d+)/gm)].map((m) => `${sym.get(m[1])}>${sym.get(m[2])}`);
  };
  it('goes to the metal in a molfile when a CDXML file attaches it at the metal’s letter', () => {
    for (const [label, metal, at] of [['ClPd', 'Pd', 2], ['ClAu', 'Au', 2], ['BrMg', 'Mg', 2], ['Cl2Pd', 'Pd', 3], ['ClPd', 'Pd', 0]] as const) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const p = doc.addAtom(0, 0, 15).id, m = doc.addAtom(20, 0, 6, { label }).id;
        for (const [x, y] of [[-10, 17], [-10, -17], [-20, 0]]) doc.addBond(p, doc.addAtom(x, y, 6).id);
        const b = doc.addBond(p, m, 1, 'dative')!;
        if (at) doc.updateBond(b.id, { endAttach: at });
      });
      const xml = writeCdxml(doc);
      if (at) expect(xml).toMatch(new RegExp('EndAttach="' + at + '"'));
      const back = readCdxml(xml).doc;
      expect(coordination(molfileToSave(back, [...back.atoms.keys()]).molblock), `${label} ${at}`).toEqual([`P>${metal}`]);
    }
  });
});

describe('a wavy double bond that crosses a numbered bracket', () => {
  /** CH3–CH=[CH–CH(Cl)–CH]3=CH–CH3, or without the CH(Cl), its crossing double bonds wavy or not, each drawn from either end. */
  const chain = (chlorine: boolean, wavy: [boolean, boolean], turned: [boolean, boolean]): Doc => {
    const doc = new Doc(), n = chlorine ? 7 : 6, last = n - 2;
    doc.edit('Draw', () => {
      const at = Array.from({ length: n }, (_, i) => doc.addAtom(i * 17, (i % 2) * 10, 6).id);
      for (let i = 1; i < n; i++) {
        const k = i === 2 ? 0 : i === last ? 1 : -1, t = k >= 0 && turned[k];
        doc.addBond(at[t ? i : i - 1], at[t ? i - 1 : i], k >= 0 ? 2 : 1, k >= 0 && wavy[k] ? 'wavy' : 'solid');
      }
      if (chlorine) doc.addBond(at[3], doc.addAtom(51, 30, 17).id, 1, 'wedge');
      bracketed(doc, 25.5, (last - 0.5) * 17, '3');
    });
    return doc;
  };
  const both = [[false, false], [true, false], [false, true], [true, true]] as [boolean, boolean][];
  it('keeps the stereocenter of every unit, whichever end it is drawn from', () => {
    for (const wavy of both) for (const turned of both) expect(smiles(chain(true, wavy, turned)).match(/\[C@@?H\]/g), `${wavy} ${turned}`).toHaveLength(3);
  });
  it('stays the wavy bond, with no single bond made wavy, when a molfile is saved and opened', () => {
    for (const chlorine of [true, false]) for (const wavy of both) for (const turned of both) {
      const doc = chain(chlorine, wavy, turned), back = again(doc), looks = (d: Doc) => [...d.bonds.values()].filter((b) => b.display !== 'solid').map((b) => `${b.order} ${b.display}`).sort();
      expect(looks(back), `${chlorine} ${wavy} ${turned}`).toEqual(looks(doc));
      expect(smiles(back), `${chlorine} ${wavy} ${turned}`).toBe(smiles(doc));
    }
  });
});

describe('a ligand written without its metal', () => {
  it('has no count of the brackets round the whole complex', () => {
    for (const [z, alone] of [[15, 'CP(C)C'], [7, 'CN(C)C']] as const) for (const repeat of ['2', 'n']) for (const joined of ['dative', 'solid'] as const) {
      const doc = new Doc(), own: number[] = [];
      doc.edit('Draw', () => {
        const pd = doc.addAtom(0, 0, 46).id, p = doc.addAtom(20, 0, z).id;
        own.push(p);
        for (const [x, y] of [[37, 10], [37, -10], [20, 20]]) { const c = doc.addAtom(x, y, 6).id; own.push(c); doc.addBond(p, c); }
        for (const y of [-17, 17]) doc.addBond(pd, doc.addAtom(-10, y, 17).id);
        doc.addBond(p, pd, 1, joined);
        bracketed(doc, -40, 60, repeat);
      });
      expect(savedMolfile(doc, own, '').molblock, `${z} ${repeat} ${joined}`).not.toMatch(/SRU|MUL/);
      expect(smilesMolfile(doc, own).repeatLeft ?? false, `${z} ${repeat} ${joined}`).toBe(false);
      expect(smiles(doc, own)).toBe(alone);
      // (the complex keeps it)
      expect(savedMolfile(doc, [...doc.atoms.keys()], '').molblock).toMatch(/SRU|MUL/);
    }
  });
  it('keeps the shape that a wedge or hash on the bond to the metal gives its phosphorus', () => {
    /** P(CH3)(C2H5)F on a metal, turned by `deg`, with its one mark on the bond to the metal or on that to the F. */
    const phosphine = (metal: number, joined: BondDisplay, mark: BondDisplay, deg: number): { doc: Doc; own: number[] } => {
      const doc = new Doc(), own: number[] = [], c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
      doc.edit('Draw', () => {
        const put = (x: number, y: number, z: number) => doc.addAtom(x * c - y * s, x * s + y * c, z).id;
        const m = put(20, 0, metal), p = put(0, 0, 15), me = put(0, 17, 6), et = put(-17, 0, 6), end = put(-25, 14, 6), f = put(0, -17, 9);
        own.push(p, me, et, end, f);
        doc.addBond(p, me); doc.addBond(p, et); doc.addBond(et, end); doc.addBond(p, f);
        for (const y of [-17, 17]) doc.addBond(m, put(37, y, 17));
        doc.updateBond(doc.addBond(p, m, 1, joined)!.id, { display: mark });
      });
      return { doc, own };
    };
    for (const metal of [46, 13]) for (const joined of ['dative', 'solid'] as const) for (const deg of [0, 90, 200]) {
      const say = (mark: BondDisplay) => { const { doc, own } = phosphine(metal, joined, mark, deg); return [smiles(doc, own), smiles(opened(savedMolfile(doc, own, '').molblock)), smiles(doc)]; };
      // (no source needed: C2H5 first, then CH3, F and the metal go round one way, and so, with the metal's place empty, do CH3 and F after it)
      const [up, upFile, upWhole] = say('wedge'), [down, downFile, downWhole] = say('hashWedge');
      expect([up, upFile], `${metal} ${joined} ${deg}`).toEqual(['CC[P@@](C)F', 'CC[P@@](C)F']);
      expect([down, downFile], `${metal} ${joined} ${deg}`).toEqual(['CC[P@](C)F', 'CC[P@](C)F']);
      expect(upWhole).toMatch(/^CC\[P@@/);
      expect(downWhole).toMatch(/^CC\[P@[^@]/);
    }
  });
});

describe('a bold, hashed or dashed bond drawn on a chair’s ring', () => {
  it('takes the place of the wavy bond the chair drew at that atom, as a wedge does', () => {
    for (const given of ['CC1CCCCC1=O', 'C[C@H]1CCCP(=O)(C)C1']) for (const display of ['bold', 'hash', 'dash', 'wedge'] as const) for (const which of [0, 1]) {
      const m = RDKit.get_mol(given)!, doc = new Doc();
      m.set_new_coords(true);
      const block = m.get_molblock();
      m.delete();
      doc.bulk(() => addMolfile(doc, block, 200, 200));
      const turn = (s: RingStep) => { const r = viewRingOf(doc, doc.atoms.keys()); if ('why' in r) throw new Error(r.why); doc.edit('Turn', () => stepRing(doc, r.ring, s)); };
      turn('chair');
      const at = [...doc.bonds.values()].find((b) => b.display === 'wavy')!.a1, bonds = () => [...doc.adj.get(at)!].map((id) => doc.bonds.get(id)!), none = smiles(doc);
      const ring = bonds().filter((b) => doc.ringThroughBond(b.id))[which].id, says = `${given} ${display} ${which}`;
      doc.edit('Style', () => { const b = doc.bonds.get(ring)!; doc.updateBond(ring, { display, a1: at, a2: b.a1 === at ? b.a2 : b.a1 }); });
      const said = smiles(doc);
      expect(said, says).not.toBe(none);
      expect(bonds().map((b) => b.display), says).not.toContain('wavy');
      for (const s of ['chair-flip', 'flat'] as RingStep[]) { turn(s); expect(smiles(doc), `${says} ${s}`).toBe(said); doc.undo(); }
      // (plain again: not known again, and one undo brings the wavy bond back)
      doc.edit('Plain', () => doc.updateBond(ring, { display: 'solid' }));
      expect(smiles(doc), says).toBe(none);
      doc.undo(); doc.undo();
      expect(bonds().map((b) => b.display), says).toContain('wavy');
    }
  });
});

describe('an isotope’s ion on its own', () => {
  it('has no hydrogens after it is pasted as SMILES, saved as a molfile or as CML', () => {
    // (no source needed: a bare atom, written as SMILES has it)
    for (const ion of ['[18O+2]', '[15N+2]', '[119Sn+2]', '[O+2]', '[13C+]']) {
      const m = RDKit.get_mol(ion)!, doc = opened(m.get_molblock()), cml = new Doc();
      m.delete();
      cml.restoreContents(readCml(writeCml(doc.contents(), 'x'))!);
      expect([doc, again(doc), cml, readCdxml(writeCdxml(doc)).doc].map((d) => smiles(d)), ion).toEqual([ion, ion, ion, ion]);
    }
  });
  it('keeps the hydrogens that a label with no count of its own from a file has', () => {
    // (no source needed: ammonium and hydronium, the valence rule's hydrogens on N⁺ and O⁺)
    for (const [z, ion] of [[7, '[NH4+]'], [8, '[OH3+]']] as const) {
      const doc = new Doc();
      doc.edit('Draw', () => { doc.addAtom(0, 0, z, { charge: 1 }); });
      expect(smiles(doc)).toBe(ion);
      expect(smiles(again(doc))).toBe(ion);
    }
  });
});

describe('alkylidenes and chains with a count', () => {
  const labelled = (label: string): { doc: Doc; id: number } => { const doc = new Doc(); let id = 0; doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label }).id; }); return { doc, id }; };
  const count = (label: string): string[] => { const { doc, id } = labelled(label); return countElectrons(doc, id).map(countSummary); };
  it('counts two alkylidenes on a metal as X2 each', () => {
    // A Schrock alkylidene is an X2 ligand (Crabtree, The Organometallic Chemistry of the Transition Metals, 6th ed., 2014, ch. 2 and 11): W with two and two Cl is W(VI), d0
    for (const label of ['W(CHtBu)2Cl2', 'WCl2(CHtBu)2', 'Cl2W(CHtBu)2', '[W(CHtBu)2Cl2]', 'W(=CHtBu)2Cl2']) expect(count(label), label).toEqual(['W(VI), d⁰, 12 electrons · MX₆']);
    expect(count('Pd(CHPh)2')).toEqual(['Pd(IV), d⁶, 14 electrons · MX₄']);
    // (and one as before)
    expect(count('RuCl2(CHPh)(PCy3)2')).toEqual(['Ru(IV), d⁴, 16 electrons · ML₂X₄']);
  });
  it('reads counted CHMe groups with one group after them, PtCl(CHMe)2Ph, as a chain', () => {
    const want = (metal: string, end: string) => read(`C[CH]([${metal}][Cl])C(C)${end}`);
    // (no source needed: the chain as the label spells it, Cl–Pt–CH(CH3)–CH(CH3)–C6H5)
    for (const metal of ['Pt', 'W', 'Ru', 'Pd']) expect(smiles(labelled(`${metal}Cl(CHMe)2Ph`).doc), metal).toBe(want(metal, 'c1ccccc1'));
    expect(smiles(labelled('Ph(CHMe)2PtCl').doc)).toBe(want('Pt', 'c1ccccc1'));
    expect(smiles(labelled('PtCl(CHMe)2CH2Ph').doc)).toBe(want('Pt', 'Cc1ccccc1'));
    expect(smiles(labelled('PtCl(CHMe)2OMe').doc)).toBe(want('Pt', 'OC'));
    expect(count('PtCl(CHMe)2Ph')).toEqual(['Pt(II), d⁸, 12 electrons · MX₂']);
  });
  it('still reads two alkylidenes where what follows is on the metal, or the = is written', () => {
    for (const label of ['W(CHtBu)2Me2', 'W(CHtBu)2Cl2', 'W(CHtBu)2(CO)4', 'W(CHPh)2C5H5', 'WCl(=CHMe)2Ph']) expect(smiles(labelled(label).doc).match(/=\[W\]|\[W\]=|\[W\]\([^=]*=|=\[CH\]/g)?.length ?? 0, label).toBeGreaterThan(1);
    // (the Ph with a ligand after it could be the chain's or the metal's: not read)
    expect(smiles(labelled('PtCl(CHMe)2Ph(PMe3)').doc)).toBe('*');
  });
});
