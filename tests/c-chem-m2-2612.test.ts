// @vitest-environment jsdom
//
// The sixteen medium findings of the chemistry sweep's second group (chemweavecoordinators #2612):
// labels read wrongly or slowly, what a file keeps of an oxoanion's bond, what Cut takes with a
// frame, the repeat brackets and stereo groups of generic copies, and the π orbitals of a system
// with no plane of its own.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import type { Selection } from '../src/editor/arrange';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { emptyTable } from '../src/table';
import { extractDrawing } from '../src/io/extract-drawing';
import { toMolfile } from '../src/chem/molfile';
import { labelGraph } from '../src/chem/labels';
import { metalFormula } from '../src/chem/elements';
import { bondHapto } from '../src/chem/hapto';
import { rowMolfiles, substituted } from '../src/chem/rgroup';
import { copyVariant, drawCopies } from '../src/chem/markush';
import { bracketsUnsettled } from '../src/chem/bracket-refit';
import { plainMeasure } from '../src/chem/reaction';
import { piSystems } from '../src/chem/pi-system';
import { solutionOf, putPi, redrawPi } from '../src/chem/pi-orbitals';
import { repeatGroups } from '../src/chem/polymer';
import { isPolymer, polymerForm } from '../src/chem/polymer-smiles';
import { leftOutStereo } from '../src/chem/left-out-stereo';
import { addPi, turn } from './orbital-kit';
import { StylePanel } from '../src/ui/style-panel';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
/** A molfile as the one SMILES the chemistry everyone writes has. */
const canon = (molblock: string): string => { const m = RDKit.get_mol(molblock); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** The same for a structure written as SMILES, so a reading can be compared with one written out by hand. */
const fromSmiles = (smiles: string): string => { const m = RDKit.get_mol(smiles); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

/** An editor on a drawing, with the Select tool. */
function editorOn(doc = new Doc()) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  const ed = new Editor(doc, r, host);
  ed.setTool('select');
  return { doc, ed, r };
}

/** A drawing of one atom with this label, with `bonds` bonds drawn on it. */
function drawn(text: string, bonds = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  let id = 0;
  doc.edit('Draw', () => {
    id = doc.addAtom(0, 0, 6, { label: text }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, id);
  });
  return { doc, id };
}
/** What a label stands for, as the chemistry engine writes it. */
const reads = (text: string, bonds = 0): string => { const { doc } = drawn(text, bonds); return canon(toMolfile(doc, doc.atoms.keys()).molblock); };

describe('a label of a metal with its groups spelled before the donor atom', () => {
  it('reads a benzyl after two butyls as a group on the phosphorus', () => {
    // (chlorido[benzyl(di-tert-butyl)phosphane]gold(I): the P carries the groups, and the gold its
    // chloride, as the name has it; IUPAC Red Book 2005, IR-9.2.2 for the name and Table VII for the
    // abbreviations Bn, Bu and tBu)
    expect(reads('ClAuPtBu2Bn')).toBe(fromSmiles('CC(C)(C)P(Cc1ccccc1)C(C)(C)C.[Cl][Au]'));
    expect(reads('ClAuPtBu2Bn')).toBe(reads('ClAu(PtBu2Bn)'));
    expect(reads('ClAuPtBu2(Bn)')).toBe(reads('ClAu(PtBu2Bn)'));
    expect(reads('PdPtBu2Bn')).toBe(reads('Pd(PtBu2Bn)'));
    // (the spellings that were already read as the phosphine still are)
    expect(reads('ClAuPtBu2Me')).toBe(reads('ClAu(PtBu2Me)'));
    expect(reads('ClAuPtBu3')).toBe(reads('ClAu(PtBu3)'));
  });
  it('reads a hydride of platinum with ligands after it as the platinum it names', () => {
    // (butylhydridobis(trimethylphosphane)platinum: the H and the butyl are on the metal, the two
    // phosphanes give it a pair each, and Bu on its own is the unbranched chain, as everywhere else
    // in a label; IUPAC Red Book 2005, IR-9.2.2 for the name and Table VII for Bu and tBu)
    expect(reads('HPtBu(PMe3)2')).toBe(fromSmiles('CCC[CH2][PtH].CP(C)C.CP(C)C'));
    expect(reads('HPtBu(PMe3)2')).toBe(reads('HPt(Bu)(PMe3)2'));
    expect(reads('HPtBu(PMe3)2')).not.toBe(reads('HPt(tBu)(PMe3)2'));
    // (whichever bracket the ligand is in, and an ammonia, a water or a phosphite as well)
    for (const [one, other] of [['HPtBu(NH3)2', 'HPt(Bu)(NH3)2'], ['HPtBu(OH2)2', 'HPt(Bu)(OH2)2'], ['HPtBu(P(OMe)3)2', 'HPt(Bu)(P(OMe)3)2'], ['HPtBu(Cl)(PMe3)2', 'HPt(Bu)(Cl)(PMe3)2']]) expect(reads(one), one).toBe(reads(other));
    // (a phosphide with two groups can sit on the phosphorus: a diphosphane)
    // (an isocyanide and phosphines with fluorinated groups give a pair as well, so they are platinum's: Crabtree, 6th ed., sections 4.1 and 4.2)
    for (const own of ['CNtBu', 'P(C6F5)3', 'PPh2C6F5', 'P(CF3)3', 'P(C6H4OMe)3', 'P(NMe2)3', 'PCl3', 'AsMe3', 'BiPh3', 'PR3', 'CNC6H11', 'CNXyl', 'CNC6H4OMe', 'ICy', 'tBuNC']) expect(reads(`HPtBu(${own})`), own).toBe(reads(`HPt(Bu)(${own})`));
    expect(reads('HPtBu(PPh2)')).toBe(fromSmiles('CC(C)(C)PP(c1ccccc1)c1ccccc1'));
    // (a phosphine whose own groups are all written stays one)
    expect(reads('HPtBu3')).toBe(reads('(HPtBu3)'));
    expect(reads('HPtBu2')).toBe(reads('(HPtBu2)'));
    // (only a ligand that gives a pair of its own stands beside a metal: a group that could sit on
    // the phosphorus leaves the label the phosphine it names, oxide, sulfide and borane among them)
    for (const rest of ['(Ph)(BH3)', '(BH3)', '(O)Ph', '(S)Ph', '(Cl)', '(OEt)', '(NMe2)', '(CH2Ph)']) {
      expect(reads(`HPtBu${rest}`), rest).toBe(reads(`HP(tBu)${rest}`));
    }
    // (and a bracketed group that would give the phosphorus more than it holds leaves the label as
    // it was read before: AuPtBu2(Ph)Cl and AuPtBu2(Me)2 are no four-coordinate phosphines)
    expect(reads('AuPtBu2(Ph)Cl')).not.toBe(reads('Au(PtBu2Ph)Cl'));
    expect(reads('AuPtBu2(Me)2')).not.toBe(reads('Au(PtBu2Me)Me'));
  });
  it('is read quickly when thousands of ethylenes are written on the metal', () => {
    // (before: the label was gone through from its start again for every group in brackets, so four
    // times as many took sixteen times as long; the test asks how the time grows with the label, so
    // it says the same thing on a busy machine as on a quiet one)
    const took = (n: number): number => {
      const at = performance.now();
      metalFormula(`Pt+${'(C2H4)'.repeat(n)}`);
      return Math.max(1, performance.now() - at);
    };
    expect(took(8000) / took(2000)).toBeLessThan(12);
    // (and the ethylenes are still read as ligands of their own, Zeise's salt among them)
    expect(labelGraph('KPtCl3(C2H4)', 0)).not.toBeNull();
    expect(reads('Pt(C2H4)Cl2')).toBe(reads('PtCl2(C2H4)'));
  });
  it('is read quickly when hundreds of halides are written on the metal', () => {
    // (a label is read up to 2000 characters: the longest run of them there is, in a fraction of this on any machine)
    const at = performance.now();
    expect(labelGraph(`Pd${'F'.repeat(1980)}`, 1)?.atoms).toHaveLength(1981);
    expect(performance.now() - at).toBeLessThan(3000);
    // (a carboxylate written inside a label is still read as one)
    expect(reads('PhI(O2CMe)2')).toBe(reads('PhI(OAc)2'));
  });
});

describe('a file made of a drawing with a label that is an ion of its own', () => {
  /** Each coordination bond of the file, as the atom it starts at and its number there, and the metal it ends at. */
  const coordination = (label: string, metals: number[], display: 'solid' | 'dative' = 'solid', files = false, more: { charge?: number } = {}): string[] => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const an = doc.addAtom(20, 0, 6, { label, ...more }).id;
      metals.forEach((z, i) => { doc.addBond(an, doc.addAtom(0, 20 * i, z).id, 1, display); });
    });
    const lines = toMolfile(doc, doc.atoms.keys(), '', files ? { files: true } : {}).molblock.split('\n');
    // (a file keeps the drawing as drawn, in a V3000 block; the engine is given a V2000 one)
    const atoms = files
      ? (lines.map((l) => /^M {2}V30 \d+ ([A-Z][a-z]?) /.exec(l)).filter(Boolean) as RegExpExecArray[]).map((m) => m[1])
      : lines.filter((l) => /^ *-?[\d.]+ +-?[\d.]+ +-?[\d.]+ [A-Z]/.test(l)).map((l) => l.trim().split(/ +/)[3]);
    const found = lines.map((l) => (files ? /^M {2}V30 \d+ 9 (\d+) (\d+)/ : /^ *(\d+) +(\d+) +9 +\d+ *$/).exec(l)).filter(Boolean) as RegExpExecArray[];
    return found.map((c) => `${atoms[Number(c[1]) - 1]}${c[1]}-${atoms[Number(c[2]) - 1]}`);
  };

  it('writes the metal\'s coordination bond from one of the oxygens', () => {
    // (which of the like oxygens has the lower number is the label reader's own business)
    const ends = (x: string) => x.replace(/\d+/, '');
    // (a metal takes a pair from an oxygen of the selenate, sulfate or carbonate, never from the atom
    // they all stand on, which has no pair left to give; Housecroft and Sharpe, Inorganic Chemistry,
    // 5th ed., Pearson 2014, §16.9 and §7.11)
    expect(coordination('SeO4^2-', [29]).map(ends)).toEqual(['O-Cu']);
    expect(coordination('CO3^2-', [20]).map(ends)).toEqual(['O-Ca']);
    // (the charge given with the Charge tool instead of typed, on two metals: an oxygen for each)
    for (const [label, charge] of [['SO4', -2], ['CO3', -2], ['NO3', -1], ['SeO4', -2]] as const) {
      const got = coordination(label, [29, 29], 'solid', false, { charge });
      expect(got.map(ends), label).toEqual(['O-Cu', 'O-Cu']);
      expect(new Set(got).size, label).toBe(2);
    }
    // (and with sodium or calcium, as with the charge typed)
    for (const z of [11, 20]) expect(coordination('SO4', [z, z], 'solid', false, { charge: -2 }).map(ends), String(z)).toEqual(coordination('SO4^2-', [z, z]).map(ends));
    // (an arrow into the ion of a metal, a donor's on the molybdenum of molybdate, ends at that metal)
    const into = new Doc();
    into.edit('Draw', () => { into.addBond(into.addAtom(0, 0, 7).id, into.addAtom(20, 0, 6, { label: 'MoO4^2-' }).id, 1, 'dative'); });
    expect(canon(toMolfile(into, into.atoms.keys(), '', { coordination: true }).molblock)).toBe(fromSmiles('N->[Mo](=O)(=O)([O-])[O-]'));
    // (a line drawn as a coordination bond by hand meets that oxygen too, in the file that keeps it)
    expect(coordination('SeO4^2-', [29], 'dative', true).map(ends)).toEqual(['O-Cu']);
    expect(coordination('SeO4^2-', [29], 'solid', true).map(ends)).toEqual(['O-Cu']);
    // (two metals on one sulfate take a charged oxygen each, never the same one twice)
    const both = coordination('SO4^2-', [11, 11]);
    expect(both.map(ends)).toEqual(['O-Na', 'O-Na']);
    expect(new Set(both).size).toBe(2);
    // (and where the atom they stand on keeps a pair of its own, sulfite's S or phosphite's P, the
    // metal is bonded to it, as it was: the same source, §16.9 and §15.11)
    expect(coordination('SO3^2-', [29])).toEqual(['S1-Cu']);
    expect(coordination('PO3^3-', [28])).toEqual(['P1-Ni']);
  });
});

describe('a structure with brackets drawn round part of it', () => {
  it('is weighed as the molecule it is where a whole one is drawn inside the brackets', () => {
    const doc = new Doc();
    let meoh: number[] = [];
    doc.edit('Draw', () => {
      let last = -1;
      for (let k = 0; k < 6; k++) { const a = doc.addAtom(20 + 20 * k, 0, 6).id; if (last >= 0) doc.addBond(last, a); last = a; }
      const c = doc.addAtom(60, 40, 6).id, o = doc.addAtom(80, 40, 8).id;
      doc.addBond(c, o);
      meoh = [c, o];
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 50, y1: 60, x2: 50, y2: -30 });
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 110, y1: -30, x2: 110, y2: 60, repeat: 'n' });
    });
    const groups = repeatGroups(doc);
    // (the chain through the brackets is the polymer; the methanol drawn inside them is a molecule of its own)
    expect(isPolymer([...doc.atoms.keys()], groups)).toBe(true);
    expect(isPolymer(meoh, groups)).toBe(false);
    expect(polymerForm(doc, meoh, [], groups)).toBeNull();
  });
});

describe('a table row whose group is drawn, not typed', () => {
  it('keeps a metal held between rings with its rings', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('core', () => {
      const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(14, 0, 6).id, r = doc.addAtom(28, 0, 6, { label: 'R1' }).id;
      doc.addBond(a, b);
      doc.addBond(b, r);
      ids = [a, b, r];
    });
    const rows = rowMolfiles(doc, ids, ['R1'], [{ values: [ferrocenyl()] }]);
    const row = rows[0]!;
    expect(row).not.toBeNull();
    // (the iron is held to every carbon of both rings, so a fragment keeps the rings with it)
    const metal = new Set(row.joins.map(([m]) => m));
    expect(metal.size).toBe(1);
    expect(row.joins.length).toBe(10);
    // (and the same group put in by hand is weighed the same way)
    expect(substituted(doc, ids, { R1: ferrocenyl() }).joins.length).toBe(10);
  });
});

/** A ferrocenyl drawn as a group: iron between two circled five-rings, with an attachment point on one ring. */
function ferrocenyl(): { drawing: ReturnType<Doc['contents']> } {
  const d = new Doc();
  d.edit('Draw', () => {
    const fe = d.addAtom(0, 0, 26).id;
    let first: number[] = [];
    for (const dy of [-30, 30]) {
      const ring: number[] = [];
      for (let i = 0; i < 5; i++) { const t = ((-90 + i * 72) * Math.PI) / 180; ring.push(d.addAtom(Math.cos(t) * 12, Math.sin(t) * 5 + dy, 6).id); }
      for (let i = 0; i < 5; i++) d.addBond(ring[i], ring[(i + 1) % 5], 1.5, 'solid', { circle: true });
      bondHapto(d, fe, ring);
      if (!first.length) first = ring;
    }
    d.addBond(first[0], d.addAtom(0, -48, 0, { attach: 'Star' }).id);
  });
  return { drawing: d.contents() };
}

describe('the copies Expand Generic Structure draws', () => {
  it('gives each copy of a racemic center a stereo group of its own', () => {
    const v = new Doc();
    v.edit('core', () => {
      const c = v.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } }).id;
      for (const [x, y, z] of [[14, 0, 6], [-14, 0, 8], [0, 14, 17]] as const) v.addBond(c, v.addAtom(x, y, z).id, 1);
    });
    const doc = new Doc();
    doc.edit('copies', () => { copyVariant(doc, v, 0, 0); copyVariant(doc, v, 100, 0); });
    const groups = [...doc.atoms.values()].flatMap((a) => (a.enhStereo ? [`${a.enhStereo.type}${a.enhStereo.group}`] : []));
    // (two copies of one racemate are two mixtures, not one group holding both centers)
    expect(new Set(groups).size).toBe(2);
    expect(groups.sort()).toEqual(['and1', 'and2']);
  });

  it('says to check the repeat brackets where a copy\'s could not be put round its own atoms', () => {
    /** A chain of six carbons with repeat brackets round the middle two. */
    const source = () => {
      const doc = new Doc();
      const ids = doc.edit('Draw', () => {
        const at: number[] = [];
        let last = -1;
        for (let k = 0; k < 6; k++) { const a = doc.addAtom(20 * k, 0, 6).id; if (last >= 0) doc.addBond(last, a); at.push(a); last = a; }
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 30, y1: 20, x2: 30, y2: -20 });
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 70, y1: -20, x2: 70, y2: 20, repeat: 'n' });
        return at;
      });
      return { doc, ids };
    };
    /** The same chain as the variant draws it: as it was, or with the two atoms the brackets were round thrown to opposite corners. */
    const variant = (thrown: boolean) => {
      const v = new Doc();
      v.edit('Draw', () => {
        const xy = thrown ? [[0, 0], [20, 0], [-80, 60], [200, -60], [80, 0], [100, 0]] : [[0, 0], [20, 0], [40, 0], [60, 0], [80, 0], [100, 0]];
        let last = -1;
        for (let k = 0; k < 6; k++) { const a = v.addAtom(xy[k][0], xy[k][1], 6).id; if (last >= 0) v.addBond(last, a); last = a; }
      });
      return v;
    };
    for (const thrown of [false, true]) {
      const { doc, ids } = source(), m = plainMeasure(doc);
      doc.edit('Expand Generic Structure', () => { drawCopies(doc, ids, [variant(thrown)], { right: 200, top: 0 }, () => m); });
      // (the copy whose brackets no place keeps is said to be unsettled, so the command says to check them)
      expect(bracketsUnsettled(doc), thrown ? 'thrown apart' : 'as it was').toBe(thrown);
    }
  });
});

describe('a carbon that shows its own hydrogen', () => {
  /** A stereocenter of a methyl, a fluorine and a chlorine, with the fourth place its hydrogen's. */
  const center = (mark: 'dot' | 'dash') => {
    const { doc, ed } = editorOn();
    const c = doc.edit('Draw', () => {
      const at = doc.addAtom(0, 0, 6, { hDot: mark }).id;
      for (const [x, y, z] of [[14, 0, 6], [-14, 0, 9], [0, 14, 17]] as const) doc.addBond(at, doc.addAtom(x, y, z).id, 1);
      return at;
    });
    return { doc, ed, c };
  };
  const written = (doc: Doc): string => canon(toMolfile(doc, doc.atoms.keys()).molblock);

  it('keeps the H-Dot the carbon was given', () => {
    for (const mark of ['dot', 'dash'] as const) {
      const { doc, c } = center(mark);
      const shown = written(doc);
      // (1-chloro-1-fluoroethane, whose carbon is a stereocenter: the mark says which way its
      // hydrogen points; IUPAC Blue Book 2013, P-91.2 for what a center needs)
      expect(shown, mark).toMatch(/@/);
      doc.edit('Show Carbon', () => doc.updateAtom(c, { showCarbon: true }));
      // (the mark is kept, and the file keeps the configuration while the hydrogen is written out)
      expect(doc.atoms.get(c)!.hDot, mark).toBe(mark);
      expect(written(doc), mark).toBe(shown);
      doc.edit('Hide Carbon', () => doc.updateAtom(c, { showCarbon: undefined }));
      expect(doc.atoms.get(c)!.hDot, mark).toBe(mark);
      expect(written(doc), mark).toBe(shown);
    }
  });

  it('takes the mark off where the carbon no longer has that one hydrogen', () => {
    // (a fourth bond, or an element with no hydrogen to mark, leaves nothing for the mark to say,
    // whether the carbon writes its hydrogen or not)
    for (const change of ['bond', 'element'] as const) {
      const { doc, c } = center('dot');
      doc.edit('Show Carbon', () => doc.updateAtom(c, { showCarbon: true }));
      doc.edit(change, () => { if (change === 'bond') doc.addBond(c, doc.addAtom(0, -14, 6).id, 1); else doc.updateAtom(c, { z: 7 }); });
      expect(doc.atoms.get(c)!.hDot, change).toBeUndefined();
    }
  });

  it('switches the mark for the other one, rather than taking it off', () => {
    const { doc, ed, c } = center('dot');
    doc.edit('Show Carbon', () => doc.updateAtom(c, { showCarbon: true }));
    ed.markH(c, 'dash');
    expect(doc.atoms.get(c)!.hDot).toBe('dash');
    // (and the same mark again takes it off, as it does on any other carbon)
    ed.markH(c, 'dash');
    expect(doc.atoms.get(c)!.hDot).toBeUndefined();
  });
});

describe('attachment points put on one atom', () => {
  it('gives the hydrogens back whatever order they are taken off in', () => {
    for (const order of ['first', 'last'] as const) {
      const { doc, ed } = editorOn();
      const n = doc.edit('Draw', () => {
        const c = doc.addAtom(100, 100, 6).id, x = doc.addAtom(120, 100, 7, { label: 'NH3+', charge: 1 }).id;
        doc.addBond(c, x);
        return x;
      });
      ed.setAttachPoint(n, 'Star');
      ed.setAttachPoint(n, 'Star');
      const points = [...doc.atoms.values()].filter((a) => a.attach).map((a) => a.id);
      expect(points, order).toHaveLength(2);
      for (const id of order === 'first' ? points : [...points].reverse()) ed.setAttachPoint(id, null, true);
      expect(doc.atoms.get(n)!.label, order).toBe('NH3+');
    }
  });

  it('gives the hydrogen back again after an Undo of taking a point off', () => {
    const { doc, ed } = editorOn();
    const n = doc.edit('Draw', () => {
      const c = doc.addAtom(100, 100, 6).id, x = doc.addAtom(120, 100, 7, { label: 'NH3+', charge: 1 }).id;
      doc.addBond(c, x);
      return x;
    });
    const point = () => [...doc.atoms.values()].find((a) => a.attach)!.id;
    ed.setAttachPoint(n, 'Star');
    ed.setAttachPoint(point(), null, true);
    expect(doc.atoms.get(n)!.label).toBe('NH3+');
    doc.undo();
    // (the point is back, and taking it off again gives the hydrogen back as before)
    expect(doc.atoms.get(n)!.label).toBe('NH2+');
    ed.setAttachPoint(point(), null, true);
    expect(doc.atoms.get(n)!.label).toBe('NH3+');
  });
});

describe('Cut on a plain frame drawn round a table', () => {
  it('leaves the structures in the table\'s cells where the table is', () => {
    const { doc, ed, r } = editorOn();
    const t = emptyTable(2, 2, 10);
    const lay = r.tableLayout(t);
    let tid = 0, frame = 0, ids: number[] = [];
    doc.edit('build', () => {
      tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      const cx = (lay.xs[1] + lay.xs[2]) / 2, cy = (lay.ys[1] + lay.ys[2]) / 2;
      const a = doc.addAtom(cx - 7, cy, 6).id, b = doc.addAtom(cx + 7, cy, 6).id;
      doc.addBond(a, b, 1);
      ids = [a, b];
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: lay.width + 10, y2: lay.height + 10, frame: { atoms: [], captions: [], arrows: [], shapes: [tid], padX: 4, padY: 4, fit: false } }).id;
    });
    ed.sel = { ...sel(), shapes: new Set([frame]) };
    const { took } = ed.cutTargets();
    // (the table stays, so the structures in its cells stay with it)
    expect(took.shapes.has(tid)).toBe(false);
    for (const id of ids) expect(took.atoms.has(id)).toBe(false);
    // (nor is an empty copy of the table put on the clipboard, though a plain copy takes it with its structures)
    const cut = extractDrawing(doc, { ...took, exact: true });
    expect([...cut.shapes.keys()]).toEqual([frame]);
    expect(cut.shapes.get(frame)!.frame!.shapes).toEqual([]);
    expect(extractDrawing(doc, ed.copyTargets(ed.copySelection())).shapes.has(tid)).toBe(true);
    // (and the cut itself, which takes what was copied: main.ts cutSelection)
    ed.selectWithNotes(took, ed.selectionNotes());
    ed.deleteSelection({ asIs: true, whole: true });
    expect(doc.shapes.has(frame), 'the frame goes').toBe(false);
    expect(doc.shapes.has(tid), 'the table stays').toBe(true);
    for (const id of ids) expect(doc.atoms.has(id), 'the structure in the cell stays').toBe(true);
  });
});

describe('a square planar complex drawn with its charges apart', () => {
  it('tells cis from trans, as the neutral drawing does', () => {
    /** cis or trans PtCl2(NH3)2, with the charges apart or on nobody. */
    const marks = (cis: boolean, apart: boolean): string => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const m = doc.addAtom(0, 0, 78, apart ? { charge: -2 } : {}).id;
        const at = [[20, 0], [-20, 0], [0, 20], [0, -20]] as const;
        (cis ? ['Cl', 'Cl', 'N', 'N'] : ['Cl', 'N', 'Cl', 'N']).forEach((k, i) => {
          const a = doc.addAtom(at[i][0], at[i][1], k === 'Cl' ? 17 : 7, k === 'N' ? (apart ? { charge: 1, label: 'NH3+' } : { label: 'NH3' }) : {}).id;
          doc.addBond(m, a, 1, 'solid');
        });
      });
      return leftOutStereo(toMolfile(doc, doc.atoms.keys()).molblock);
    };
    // (cisplatin and transplatin are different compounds: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, section 27.3.4)
    expect(marks(true, true)).not.toBe('');
    expect(marks(true, true)).not.toBe(marks(false, true));
    // (drawn either way, the same pair of compounds comes out with the same marks)
    expect(marks(true, true)).toBe(marks(true, false));
    expect(marks(false, true)).toBe(marks(false, false));
  });

  it('tells cis from trans when nitro ligands are beside the charge on the metal', () => {
    /** cis or trans [M(NO2)2Cl2] with `charge` on the metal and each nitro group drawn out. */
    const marks = (z: number, charge: number, cis: boolean): string => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const m = doc.addAtom(0, 0, z, { charge }).id;
        const at = [[20, 0], [-20, 0], [0, 20], [0, -20]] as const;
        (cis ? ['Cl', 'N', 'N', 'Cl'] : ['Cl', 'Cl', 'N', 'N']).forEach((k, i) => {
          const [x, y] = at[i], a = doc.addAtom(x, y, k === 'Cl' ? 17 : 7, k === 'N' ? { charge: 1 } : {}).id;
          doc.addBond(m, a, 1, 'solid');
          if (k !== 'N') return;
          doc.addBond(a, doc.addAtom(x * 1.5 + y * 0.8, y * 1.5 + x * 0.8, 8).id, 2);
          doc.addBond(a, doc.addAtom(x * 1.5 - y * 0.8, y * 1.5 - x * 0.8, 8, { charge: -1 }).id, 1);
        });
      });
      return leftOutStereo(toMolfile(doc, doc.atoms.keys()).molblock);
    };
    // (platinum(II), palladium(II) and gold(III) are square planar, and each nitrite and chloride brings one −:
    // Housecroft and Sharpe, Inorganic Chemistry, 5th ed., Pearson 2014, sections 22.11 and 22.12)
    for (const [z, charge] of [[78, -2], [46, -2], [79, -1]] as const) {
      expect(marks(z, charge, true), String(z)).not.toBe('');
      expect(marks(z, charge, true), String(z)).not.toBe(marks(z, charge, false));
    }
  });

  it('counts a ligand once when its O or S has the plus', () => {
    const marks = (label: string, z: number, cis: boolean): string => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const m = doc.addAtom(0, 0, 78, { charge: -2 }).id;
        const at = [[20, 0], [-20, 0], [0, 20], [0, -20]] as const;
        (cis ? ['Cl', 'Cl', 'L', 'L'] : ['Cl', 'L', 'Cl', 'L']).forEach((k, i) => {
          doc.addBond(m, doc.addAtom(at[i][0], at[i][1], k === 'Cl' ? 17 : z, k === 'L' ? { charge: 1, label } : {}).id, 1, 'solid');
        });
      });
      return leftOutStereo(toMolfile(doc, doc.atoms.keys()).molblock);
    };
    // (cis- and trans-PtCl2(SMe2)2 are different compounds, as cisplatin and transplatin are: Greenwood and Earnshaw,
    // Chemistry of the Elements, 2nd ed., 1997, section 27.3.4)
    for (const [label, z] of [['OH2', 8], ['SMe2', 16]] as const) {
      expect(marks(label, z, true), label).not.toBe('');
      expect(marks(label, z, true), label).not.toBe(marks(label, z, false));
    }
  });

  it('tells cis from trans for a cation whose ligands all give a pair', () => {
    /** cis or trans [Pt(NH3)2(NH2Me)2]2+, with every pair drawn as a pair of charges. */
    const marks = (cis: boolean): string => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        // (four pairs given to a platinum(II): the metal's own charge drawn apart is 2 − 4)
        const m = doc.addAtom(0, 0, 78, { charge: -2 }).id;
        const at = [[20, 0], [-20, 0], [0, 20], [0, -20]] as const;
        (cis ? ['NH3+', 'NH3+', 'NH2Me+', 'NH2Me+'] : ['NH3+', 'NH2Me+', 'NH3+', 'NH2Me+']).forEach((label, i) => {
          doc.addBond(m, doc.addAtom(at[i][0], at[i][1], 7, { charge: 1, label }).id, 1, 'solid');
        });
      });
      return leftOutStereo(toMolfile(doc, doc.atoms.keys()).molblock);
    };
    // (a square planar platinum(II) whatever its charge: Housecroft and Sharpe, Inorganic Chemistry,
    // 5th ed., Pearson 2014, §20.11)
    expect(marks(true)).not.toBe('');
    expect(marks(true)).not.toBe(marks(false));
  });
});

describe('a point of attachment taken off after another was undone', () => {
  it('gives back the H-Dot the carbon had when that point was put on it', () => {
    const { doc, ed } = editorOn();
    let id = 0;
    doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6).id; for (const [x, y] of [[20, 0], [-10, 17], [-10, -17]]) doc.addBond(id, doc.addAtom(x, y, 6).id, 1); });
    const mark = (hDot: 'dot' | 'dash') => doc.edit('H', () => doc.updateAtom(id, { hDot }));
    const point = () => { ed.setAttachPoint(id, 'Wavy'); return [...doc.atoms.values()].find((a) => a.attach)!.id; };
    mark('dot');
    const a = point();
    ed.setAttachPoint(a, null, true);
    expect(doc.atoms.get(id)!.hDot).toBe('dot');
    mark('dash');
    point();
    // (back to where the first point is on the carbon)
    doc.undo(); doc.undo(); doc.undo();
    expect(doc.atoms.get(a)?.attach).toBe('Wavy');
    ed.setAttachPoint(a, null, true);
    expect(doc.atoms.get(id)!.hDot).toBe('dot');
  });
});

describe('the π orbitals of a system with no plane of its own', () => {
  /** Ethylene, as two carbons with a double bond; `depth`: how far its ends are turned out of the page. */
  function ethylene(depth = 0): { doc: Doc; atoms: number[] } {
    const doc = new Doc();
    const atoms = doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(14, 0, 6).id;
      doc.addBond(a, b, 2);
      if (depth) { doc.updateAtom(a, { depth: -depth }); doc.updateAtom(b, { depth }); }
      return [a, b];
    });
    return { doc, atoms };
  }
  const put = (doc: Doc, atoms: number[], side: boolean): void => {
    const got = piSystems(doc, atoms);
    if (typeof got === 'string') throw new Error(got);
    doc.edit('π Molecular Orbitals', () => { putPi(doc, got[0], { look: 'shaded', size: 12, level: 0, side }); });
  };
  const parts = (doc: Doc) => [...doc.shapes.values()].filter((s) => s.orb?.kind === 'pi');
  const ups = (doc: Doc): number[][] => [...new Set(parts(doc).map((s) => JSON.stringify(s.orb!.up)).filter((u) => u !== 'undefined'))].map((u) => JSON.parse(u) as number[]);

  it('stands the lobes up the page in a side view however the drawing is tilted', () => {
    const flat = ethylene();
    put(flat.doc, flat.atoms, true);
    const [up] = ups(flat.doc);
    for (const depth of [0.3, 1, 3]) {
      const tilted = ethylene(depth);
      put(tilted.doc, tilted.atoms, true);
      // (the lobes are square to the bond on the page, as they are on the flat drawing, never along it)
      expect(ups(tilted.doc), `depth ${depth}`).toEqual([up]);
    }
  });

  it('works out which way the orbitals point again when it is shown at its true angle', () => {
    for (const degrees of [50, 90, 120]) {
      const { doc, atoms } = ethylene();
      put(doc, atoms, true);
      // (the whole drawing turned in space, as Rotate in 3D turns it)
      turn(doc, [0, 1, 0], degrees);
      doc.edit('True Angle', () => { redrawPi(doc, parts(doc), { side: false }); });
      const [up] = ups(doc);
      const a = doc.atoms.get(atoms[0])!, b = doc.atoms.get(atoms[1])!;
      const bond = [b.x - a.x, b.y - a.y, (b.depth ?? 0) - (a.depth ?? 0)];
      const len = Math.hypot(...bond), u = bond.map((v) => v / len);
      // (square to the bond, and the side of it that faces the reader: not the axis the side view left,
      // which says nothing about where the p orbitals point once the drawing has been turned)
      expect(Math.abs(up[0] * u[0] + up[1] * u[1] + up[2] * u[2]), `${degrees}°`).toBeLessThan(0.02);
      // (and the lobe drawn solid faces the reader, except where the bond itself is drawn almost
      // straight at them, which leaves every side of it as near)
      if (Math.abs(u[2]) < 0.9) expect(up[2], `${degrees}°`).toBeGreaterThan(0.05);
    }
  });

  it('keeps a blended surface up the page when a tilted molecule is moved', () => {
    const doc = new Doc();
    let ids: number[] = [];
    // (drawn up the page, so its lobes point across it)
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6, { depth: -3 }).id, b = doc.addAtom(0, 14, 6, { depth: 3 }).id;
      doc.addBond(a, b, 2);
      ids = [a, b];
    });
    addPi(doc, ids, { side: true, style: 'mo' });
    const was = ups(doc);
    doc.edit('Move', () => { for (const id of ids) doc.updateAtom(id, { x: doc.atoms.get(id)!.x + 30 }); });
    expect(ups(doc)).toEqual(was);
    expect(Math.abs(was[0][0])).toBeGreaterThan(0.99);
  });

  it('says that a group written as a label leaves its π bonds out', () => {
    const { doc } = editorOn();
    let ids: number[] = [];
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(14, 0, 6).id, c = doc.addAtom(28, 8, 6).id, d = doc.addAtom(42, 8, 6).id;
      doc.addBond(a, b, 2);
      doc.addBond(b, c, 1);
      doc.addBond(c, d, 2);
      doc.addBond(d, doc.addAtom(56, 0, 6, { label: 'CO2Me' }).id, 1);
      ids = [a, b, c, d];
    });
    const s = solutionOf(doc, { atoms: ids, settings: {} } as never);
    expect(s!.system.folded).toBe('CO2Me');
    // (and the words the Style panel puts in front of the reader, where there were none at all)
    const shapes = new Set(addPi(doc, ids));
    const sec = document.createElement('section'), body = document.createElement('div');
    sec.appendChild(body);
    document.body.appendChild(sec);
    const panel = new StylePanel(sec, body, doc, () => ({ ...sel(), shapes }), () => {});
    panel.orbital = { edit: () => {}, restyle: () => {} };
    panel.pi = { restyle: () => {}, tilt: () => {}, mark: () => {} };
    panel.refresh();
    const warnings = [...body.querySelectorAll('.mo-warning')].map((w) => w.textContent ?? '');
    expect(warnings.join(' ')).toContain('CO2Me');
    expect(warnings.join(' ')).toContain('Expand Label');
  });
});
