// @vitest-environment jsdom
//
// Batch 1375: structure chemistry lows (labels and their stereo, labels on metals, shaped rings).
// Drawings are made up here in code. SMILES stereo is read by the OpenSMILES rules (OpenSMILES
// specification 3.9: a centre's @ or @@ by the order its neighbours are written; / and \ round a
// double bond for its E or Z), and structures are compared by the chemistry engine (RDKit), each with
// its SMILES written out by hand, never with the output of the code under test.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom, type Bond } from '../src/model';
import { ACS_1996 } from '../src/style';
import { addNicknames, removeNickname } from '../src/chem/labels';
import { expandInPlace, expandSmiles, expandWithMolblock, inPlaceSmiles, oneBondSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { readScene, sceneToDoc, writeCmlFile, writeKetFile, writeMolFile, writeMrvFile, writeSdfFile } from '../src/io/chem-formats';
import { groupStereoLoss, selectedGroup } from '../src/chem/group-smiles';
import { countElectrons } from '../src/chem/electrons';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { atomWarnings } from '../src/chem/warnings';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { plainMeasure } from '../src/chem/reaction';
import { makeSmart, resizeSmart } from '../src/chem/smart-scheme';
import { fitPasted } from '../src/io/fit-drawing';
import { Deck } from '../src/deck/deck';
import { keyframeDoc } from '../src/deck/canvas-export';
import { drawScheme, SCHEME_DEFAULTS } from '../src/si/scheme-draw';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** The engine's own SMILES for a SMILES or molfile; null when it can't read it. */
const canon = (s: string): string | null => {
  const m = RDKit.get_mol(s);
  if (!m) return null;
  const out = m.get_smiles();
  m.delete();
  return out;
};
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
const named = (nicks: Record<string, string>) => {
  beforeAll(() => { addNicknames(nicks); });
  afterAll(() => { for (const n of Object.keys(nicks)) removeNickname(n); });
};
/** A chlorine with a label on it, by one plain bond. */
function onCl(label: string, group?: string): { doc: Doc; lab: number; cl: number } {
  const doc = new Doc();
  let lab = 0, cl = 0;
  doc.edit('d', () => {
    cl = doc.addAtom(0, 0, 17).id;
    lab = doc.addAtom(20, 0, 6, { label, ...(group ? { group } : {}) }).id;
    doc.addBond(cl, lab, 1, 'solid');
  });
  return { doc, lab, cl };
}

describe('labels with a place of their own grow and shrink with the structure', () => {
  // (no source needed: a drawing made f times as big has everything in it f times as big)
  const own = { dx: 6, dy: -9, size: 8 };
  /** C–C with an R/S label and a number on an atom and an E/Z label on the bond, each placed by hand. */
  const ethane = (doc = new Doc()): { doc: Doc; atom: number; bond: number } => {
    let atom = 0, bond = 0;
    doc.edit('d', () => {
      const a = doc.addAtom(100, 100, 6, { stereoLabel: { text: 'R', ...own }, atomNumber: 4, numberLabel: { ...own } } as Partial<Atom>), b = doc.addAtom(100 + doc.style.bondLength, 100);
      atom = a.id;
      bond = doc.addBond(a.id, b.id, 1, 'solid', { stereoLabel: { text: 'E', ...own } } as Partial<Bond>)!.id;
    });
    return { doc, atom, bond };
  };
  const check = (a: Partial<Atom>, b: Partial<Bond>, k: number) => {
    for (const l of [a.stereoLabel, a.numberLabel, b.stereoLabel] as { dx: number; dy: number; size: number }[]) {
      expect(l.dx).toBeCloseTo(own.dx * k, 6);
      expect(l.dy).toBeCloseTo(own.dy * k, 6);
      expect(l.size).toBeCloseTo(own.size * k, 6);
    }
    // (what each says is kept)
    expect([a.stereoLabel, b.stereoLabel]).toMatchObject([{ text: 'R' }, { text: 'E' }]);
  };

  it('a pasted or resized structure picture takes them along', () => {
    const { doc, atom, bond } = ethane();
    fitPasted(doc, { ...doc.style }, doc.style.bondLength * 2);
    check(doc.atoms.get(atom)!, doc.bonds.get(bond)!, 2);
  });

  it('Scale takes them along, and one Undo puts them back', () => {
    window.requestAnimationFrame = () => 0;
    const { doc, atom, bond } = ethane();
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay); document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    Object.assign(ed, { measure: () => plainMeasure(doc), fullMeasure: () => plainMeasure(doc) });
    ed.selectAll();
    expect(ed.scaleSelection(2)).toBe(true);
    check(doc.atoms.get(atom)!, doc.bonds.get(bond)!, 2);
    doc.undo();
    check(doc.atoms.get(atom)!, doc.bonds.get(bond)!, 1);
  });

  it('a Smart Scheme made bigger takes them along', () => {
    const { doc, atom, bond } = ethane();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('make', () => {
      const p = doc.addCaption({ x: 260, y: 100, runs: [{ text: 'product' }], justify: 'center' });
      const r = doc.addArrow({
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
        tail: { x: 140, y: 100 }, head: { x: 200, y: 100 }, step: { reactants: ['a' + atom], products: ['c' + p.id], above: [], below: [], manual: true },
      });
      id = makeSmart(doc, m, { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set([p.id]), arrows: new Set([r.id]), shapes: new Set() })!;
    });
    const s = doc.shapes.get(id)!;
    doc.edit('resize', () => { expect(resizeSmart(doc, m, id, (s.x2 - s.x1) * 1.5, (s.y2 - s.y1) * 1.5)).toBe(true); });
    check(doc.atoms.get(atom)!, doc.bonds.get(bond)!, 1.5);
  });

  it('a slide made smaller, or made from part of a canvas, takes them along', () => {
    const deck = Deck.blank(new Doc());
    deck.attach();
    const { atom, bond } = ethane(deck.docOf(0));
    deck.setSize({ w: deck.size.w / 2, h: deck.size.h / 2 }, 'fit');
    check(deck.docOf(0).atoms.get(atom)!, deck.docOf(0).bonds.get(bond)!, 0.5);
    const c = ethane();
    const size = { w: 400, h: 300 };
    // (a window half the slide's size fills it: twice as big)
    const slide = keyframeDoc(c.doc, { x1: 0, y1: 0, x2: 200, y2: 150 }, size);
    check([...slide.atoms.values()].find((a) => a.stereoLabel)!, [...slide.bonds.values()][0], 2);
  });

  it('a structure over a scheme\'s arrow in an SI, drawn smaller, takes them along', () => {
    const c = ethane().doc.contents();
    const box = { contents: new Doc().contents(), label: [{ text: 'S' }], yieldText: '' };
    const got = drawScheme([{ ...box, contents: c }], [{ top: [], bottom: [], topStructures: [c], products: [{ ...box, contents: c }] }], { ...SCHEME_DEFAULTS, cond_structure_pct: 50 }, 1000)!;
    const at = got.contents.atoms.filter((a) => a.stereoLabel), on = got.contents.bonds.filter((b) => b.stereoLabel);
    const sizes = at.map((a) => a.stereoLabel!.size).sort((p, q) => p - q);
    expect(sizes).toEqual([4, 8, 8]);
    check(at.find((a) => a.stereoLabel!.size === 4)!, on.find((b) => b.stereoLabel!.size === 4)!, 0.5);
  });
});

/** Abbreviations of one's own with R/S or E/Z, each SMILES from the atom it joins by. */
const STEREO: Record<string, string> = {
  // the two 1-phenylethyl groups; (E)- and (Z)-prop-1-enyl; a methylsulfinyl of one hand
  Xpa: '[C@@H](C)c1ccccc1', Xpb: '[C@H](C)c1ccccc1', Xva: '/C=C/C', Xvb: '/C=C\\C', Xso: '[S@](=O)C',
  // a centre with four different groups and no hydrogen; one in a ring; two together (threonine's);
  // menthyl; an alkene beside a centre; a triene
  Xqc: '[C@](C)(F)Br', Xpro: 'N1CCC[C@H]1C(=O)O', Xthr: 'N[C@@H]([C@@H](C)O)C(=O)O',
  Xme: '[C@@H]1C[C@H](C)CC[C@H]1C(C)C', Xvs: '/C=C/[C@@H](C)O', Xtz: '/C=C/C=C\\C=C/C',
};

describe('a label keeps its abbreviation\'s R/S and E/Z in files and for the engine', () => {
  named(STEREO);

  it('the engine and a saved molfile (V2000 and V3000) read a label\'s stereo as its abbreviation\'s', () => {
    for (const [label, g] of Object.entries(STEREO)) for (const [l, smiles] of [[label, `Cl${g}`], [`CH2${label}`, `ClC${g}`], [`O${label}`, `ClO${g}`]]) {
      const { doc } = onCl(l);
      const want = canon(smiles);
      expect([l, engine(doc), canon(writeMolFile(doc).text), canon(writeMolFile(doc, '', { v3000: true }).text)]).toEqual([l, want, want, want]);
    }
  });

  it('two of one abbreviation in a label, and both ends of a label joined, keep their own', () => {
    for (const [label, smiles] of [['CH(Xpa)2', 'ClC([C@@H](C)c1ccccc1)[C@@H](C)c1ccccc1'], ['N(Xpa)2', 'ClN([C@@H](C)c1ccccc1)[C@@H](C)c1ccccc1'], ['XvaXva', 'Cl/C(=C/C)/C=C/C']]) {
      expect([label, engine(onCl(label).doc)]).toEqual([label, canon(smiles)]);
    }
  });

  it('a trans double bond in a label\'s ring, which can\'t be laid out so, is saved as cis or trans, not as cis', () => {
    addNicknames({ Xrc: 'C1=C/CCCCCCCC/1' });
    try {
      // ((E)-1-chlorocyclodecene with its E or Z not given)
      // (no source needed: Xrc's own SMILES, its marks left out)
      expect(engine(onCl('Xrc').doc)).toBe(canon('ClC1=CCCCCCCCC1'));
    } finally { removeNickname('Xrc'); }
  });

  it('each file opened again still shows the label, with the same molecule', () => {
    for (const label of ['Xpa', 'CH2Xvb', 'OXme', 'Xthr']) {
      const { doc } = onCl(label);
      for (const [format, text] of [['mol', writeMolFile(doc).text], ['sdf', writeSdfFile(doc).text], ['mrv', writeMrvFile(doc).text], ['cml', writeCmlFile(doc).text], ['ket', writeKetFile(doc).text]] as const) {
        const back = sceneToDoc(readScene(format, text)!, ACS_1996).doc;
        // (CML has no abbreviations: a label is written out in it)
        expect([format, label, [...back.atoms.values()].map((a) => a.label).filter(Boolean), engine(back)]).toEqual([format, label, format === 'cml' ? [] : [label], engine(doc)]);
      }
    }
  });

  it('a file\'s group with the other hand, or the other double bond, is not taken for the label', () => {
    // (the file written with Xpa as (R), opened where Xpa means the other enantiomer)
    for (const [name, mine, theirs] of [['Xh', STEREO.Xpa, STEREO.Xpb], ['Xz', STEREO.Xva, STEREO.Xvb]]) {
      addNicknames({ [name]: mine });
      const text = writeMolFile(onCl(name).doc).text;
      removeNickname(name);
      addNicknames({ [name]: theirs });
      try {
        const back = sceneToDoc(readScene('mol', text)!, ACS_1996).doc;
        expect([name, [...back.atoms.values()].some((a) => a.label === name), engine(back)]).toEqual([name, false, canon(`Cl${mine}`)]);
      } finally { removeNickname(name); }
    }
  });

  it('a file\'s group that doesn\'t say its R/S or E/Z, or says it another way, is not given the label\'s', () => {
    const open = (text: string, name: string) => {
      const back = sceneToDoc(readScene('mol', text)!, ACS_1996, null, { fromFile: true }).doc;
      return [[...back.atoms.values()].some((a) => a.label === name), engine(back)];
    };
    /** The file with the label meaning `was`, opened where it means `now`. */
    const reopened = (was: string, now: string) => {
      addNicknames({ Xh: was });
      const { text } = writeMolFile(onCl('Xh').doc);
      removeNickname('Xh');
      addNicknames({ Xh: now });
      try { return open(text, 'Xh'); } finally { removeNickname('Xh'); }
    };
    // (no source needed: each group's own SMILES on the Cl)
    expect(reopened('C(C)c1ccccc1', STEREO.Xpa)).toEqual([false, canon('ClC(C)c1ccccc1')]);
    // (a double bond written as cis or trans: BIOVIA CTfile Formats, bond stereo 3)
    expect(reopened('C=CC', STEREO.Xva)).toEqual([false, canon('ClC=CC')]);
    // (the same group untouched is the label)
    expect(reopened(STEREO.Xpa, STEREO.Xpa)).toEqual([true, canon(`Cl${STEREO.Xpa}`)]);
  });

  it('a group whose wedge is on a hydrogen, or whose atoms come in another order, keeps the file\'s R/S and E/Z', () => {
    /** A V2000 molfile (BIOVIA CTfile Formats) with a superatom group: atoms [symbol, x, y], bonds [from, to, order, stereo], all atoms but the first `out` in the group. */
    const file = (atoms: [string, number, number][], bonds: number[][], out: number[], label: string) => {
      const n = (x: number, w = 3) => String(x).padStart(w), f = (x: number) => x.toFixed(4).padStart(10);
      const inside = atoms.map((_, i) => i + 1).filter((i) => !out.includes(i));
      const cross = bonds.findIndex(([a, b]) => out.includes(a) !== out.includes(b)) + 1;
      return ['', '  other', '', `${n(atoms.length)}${n(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
        ...atoms.map(([sym, x, y]) => `${f(x)}${f(y)}${f(0)} ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
        ...bonds.map((b) => b.map((x) => n(x)).join('')),
        'M  STY  1   1 SUP', `M  SAL   1${n(inside.length)}${inside.map((i) => n(i, 4)).join('')}`, `M  SBL   1  1${n(cross, 4)}`, `M  SMT   1 ${label}`, 'M  END', ''].join('\n');
    };
    const open = (text: string) => { const back = sceneToDoc(readScene('mol', text)!, ACS_1996).doc; return engine(back); };
    // 1-phenylethyl with its wedge or hash to a drawn hydrogen: opened as the molecule the engine reads in the file
    const ring: [string, number, number][] = Array.from({ length: 6 }, (_, k) => ['C', 2.6 - Math.cos(k * Math.PI / 3), -Math.sin(k * Math.PI / 3)]);
    for (const up of [1, 6]) {
      const text = file([['Cl', -1, 0], ['C', 0, 0], ['C', 0, 1], ...ring.map(([s, x, y]): [string, number, number] => [s, x, y - 0.6]), ['H', 0, -1]],
        [[1, 2, 1, 0], [2, 3, 1, 0], [2, 4, 1, 0], [4, 5, 2, 0], [5, 6, 1, 0], [6, 7, 2, 0], [7, 8, 1, 0], [8, 9, 2, 0], [9, 4, 1, 0], [2, 10, 1, up]], [1], 'Xpa');
      expect(canon(text)).toMatch(/@/);
      expect([up, open(text)]).toEqual([up, canon(text)]);
    }
    // (E)- and (Z)-prop-1-enyl with the methyl listed first
    for (const y of [0.87, -0.87]) {
      const text = file([['Cl', -1.5, 0.87], ['C', 1, y], ['C', 0.5, 0], ['C', -1, 0]].map(([s, x, v]) => [s, x, v]) as [string, number, number][],
        [[2, 3, 1, 0], [3, 4, 2, 0], [4, 1, 1, 0]], [1], 'Xvb');
      expect([y, open(text)]).toEqual([y, canon(text)]);
    }
  });

  it('a racemic centre inside a label stays racemic when the file is opened and saved again', () => {
    const { doc, lab, cl } = onCl('CH2Xpa');
    doc.edit('flag', () => { addChiralFlag(doc, [cl, lab], 'Racemic'); });
    const back = sceneToDoc(readScene('mol', writeMolFile(doc).text)!, ACS_1996).doc;
    expect(writeMolFile(back).text).toMatch(/MDLV30\/STERAC1 ATOMS=\(1 \d+\)/);
  });

  it('a Rac flag beside the structure makes a label\'s centre racemic in a V3000 file', () => {
    const { doc, lab, cl } = onCl('CH2Xpa');
    doc.edit('flag', () => { addChiralFlag(doc, [cl, lab], 'Racemic'); });
    // (BIOVIA CTfile Formats, V3000 collections: MDLV30/STERACn names the atoms of an and group)
    expect(writeMolFile(doc).text).toMatch(/MDLV30\/STERAC1 ATOMS=\(1 \d+\)/);
  });
});

describe('Contract Label and Define Abbreviation keep a label\'s stereo', () => {
  named({ ...STEREO, Xrc: 'C1=C/CCCCCCCC/1' });

  it('writes the new group with the R/S and E/Z of the labels in it', () => {
    for (const [label, g] of [...Object.entries(STEREO), ['Xrc', 'C1=C/CCCCCCCC/1']]) {
      const { doc, lab, cl } = onCl(label);
      let ids: number[] = [];
      doc.edit('d', () => {
        doc.removeBond(doc.bondBetween(cl, lab)!.id);
        const c = doc.addAtom(10, 10, 6);
        doc.addBond(cl, c.id, 1, 'solid');
        doc.addBond(c.id, lab, 1, 'solid');
        ids = [c.id, lab];
      });
      const got = selectedGroup(doc, ids);
      expect([label, groupStereoLoss(doc, ids), 'smiles' in got ? canon(`Cl${got.smiles}`) : got.error]).toEqual([label, null, canon(`ClC${g}`)]);
    }
  });

  it('keeps two copies apart, and a group that starts at the label', () => {
    const doc = new Doc();
    let ids: number[] = [], alone: number[] = [];
    doc.edit('d', () => {
      const cl = doc.addAtom(0, 0, 17), n = doc.addAtom(20, 0, 7), p = doc.addAtom(40, 0, 6, { label: 'Xpa' }), q = doc.addAtom(20, 20, 6, { label: 'Xpb' });
      doc.addBond(cl.id, n.id, 1, 'solid'); doc.addBond(n.id, p.id, 1, 'solid'); doc.addBond(n.id, q.id, 1, 'solid');
      ids = [p.id, q.id, n.id];
      const f = doc.addAtom(100, 0, 9), v = doc.addAtom(120, 0, 6, { label: 'Xvb' });
      doc.addBond(v.id, f.id, 1, 'solid');
      alone = [v.id, f.id];
    });
    // (no source needed: the abbreviations' own SMILES, with the atoms drawn beside them written on by hand)
    const two = selectedGroup(doc, ids), one = selectedGroup(doc, alone);
    expect(groupStereoLoss(doc, ids)).toBeNull();
    expect('smiles' in two && canon(`Cl${two.smiles}`)).toBe(canon('ClN([C@@H](C)c1ccccc1)[C@H](C)c1ccccc1'));
    expect(groupStereoLoss(doc, alone)).toBeNull();
    expect('smiles' in one && canon(one.smiles)).toBe(canon('F/C=C\\C'));
  });

  it('keeps the E and Z of labels on both ends of a ring double bond', () => {
    // (a double bond in a ring of up to seven atoms is cis whatever marks are beside it: IUPAC 2013
    // P-93.5.1.4.1, so the marks on both its ends say nothing wrong of it)
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('d', () => {
      const ring = Array.from({ length: 6 }, (_, k) => doc.addAtom(14 * Math.cos(k * Math.PI / 3), 14 * Math.sin(k * Math.PI / 3)).id);
      ring.forEach((a, k) => doc.addBond(a, ring[(k + 1) % 6], k ? 1 : 2, 'solid'));
      const x = doc.addAtom(28, 0, 6, { label: 'Xva' }).id, y = doc.addAtom(14, 24, 6, { label: 'Xva' }).id, cl = doc.addAtom(-28, 0, 17).id;
      doc.addBond(ring[0], x, 1, 'solid'); doc.addBond(ring[1], y, 1, 'solid'); doc.addBond(cl, ring[3], 1, 'solid');
      ids = [...ring, x, y];
    });
    const got = selectedGroup(doc, ids);
    // (no source needed: the abbreviations' own SMILES, with the atoms drawn beside them written on by hand)
    expect([groupStereoLoss(doc, ids), 'smiles' in got && canon(`Cl${got.smiles}`)]).toEqual([null, canon('ClC1CCC(/C=C/C)=C(/C=C/C)C1')]);
  });

  it('still refuses a group whose marks would give a double bond an E or Z it has not', () => {
    // C(Xva)=C(Xva) with its middle double bond drawn crossed: each prop-1-enyl's mark can only go on
    // the middle one's own single bonds, which then says E or Z for it too (OpenSMILES 3.9.4)
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('d', () => {
      const cl = doc.addAtom(0, 0, 17), o = doc.addAtom(20, 0, 8), p = doc.addAtom(40, 0), q = doc.addAtom(60, 0);
      const x = doc.addAtom(40, 20, 6, { label: 'Xva' }), y = doc.addAtom(60, 20, 6, { label: 'Xva' });
      doc.addBond(cl.id, o.id, 1, 'solid'); doc.addBond(o.id, p.id, 1, 'solid'); doc.addBond(p.id, q.id, 2, 'wavy');
      doc.addBond(p.id, x.id, 1, 'solid'); doc.addBond(q.id, y.id, 1, 'solid');
      ids = [o.id, p.id, q.id, x.id, y.id];
    });
    expect(groupStereoLoss(doc, ids)).toMatch(/Xva/);
  });
});

describe('labels on a metal by lines that can\'t be read one at a time', () => {
  /** Pt (and Pd, for a second line with `two`) with a label joined by a line per attach character (undefined: none given). */
  const onMetals = (label: string, attach: (number | undefined)[], two = false) => {
    const doc = new Doc();
    let pt = 0, pd = 0, lab = 0;
    doc.edit('d', () => {
      pt = doc.addAtom(0, 0, 78).id;
      pd = two ? doc.addAtom(40, 0, 46).id : pt;
      lab = doc.addAtom(20, 0, 6, { label }).id;
      attach.forEach((at, i) => doc.addBond(i ? pd : pt, lab, 1, 'solid', at === undefined ? {} : { endAttach: at }));
    });
    const lx = (m: number) => { const c = countElectrons(doc, m).find((x) => x.metal === m)!; return [c.l, c.x]; };
    const a = doc.atoms.get(lab)!;
    return { doc, lab, count: lx(pt), count2: lx(pd), file: canon(writeMolFile(doc).text), engine: engine(doc), warn: atomWarnings(doc, a), tip: labelTip(label, labelTipBonds(doc, a), undefined, labelTipJoins(doc, a))?.smiles };
  };

  // 2-aminoethyl as a C,N-chelate, or bridging: the carbon's own bond (X) and the N's lone pair (L)
  // (Crabtree, The Organometallic Chemistry of the Transition Metals, 6th ed., ch. 2 and 4)
  it('joins two lines drawn at the N of H2NCH2CH2 as the N\'s lone pair and the carbon\'s bond', () => {
    for (const label of ['H2NCH2CH2', 'H2N(CH2)2']) {
      const chelate = onMetals(label, [1, 2]);
      const want = canon('[NH2]1->[Pt][CH2]C1');
      expect([label, chelate.engine, chelate.file, chelate.count, chelate.warn]).toEqual([label, want, want, [1, 1], []]);
      const bridge = onMetals(label, [1, 2], true);
      expect([label, bridge.file, bridge.count, bridge.count2]).toEqual([label, canon('[Pt]<-[NH2]C[CH2][Pd]'), [1, 0], [0, 1]]);
      expect(canon(bridge.tip!)).toBe(canon('*<-[NH2]C[CH2]*'));
    }
  });

  // A bridging cyanide is μ-cyanido-κC:κN (IUPAC Red Book 2005, IR-9.2.5): the C's bond to one metal
  // (X) and the N's lone pair to the other (L); cyanomethyl the same by its CH2 and its N.
  it('joins two lines to CN, NC or NCCH2 as the carbon\'s bond and the nitrile N\'s lone pair', () => {
    for (const [label, attach, want, pt, pd] of [
      ['CN', [undefined, 1], '[Pt]C#N->[Pd]', [0, 1], [1, 0]], ['NC', [undefined, undefined], '[Pt]C#N->[Pd]', [0, 1], [1, 0]],
      ['NCCH2', [undefined, 1], '[Pt]CC#N->[Pd]', [0, 1], [1, 0]], ['NCCH2', [1, undefined], '[Pd]CC#N->[Pt]', [1, 0], [0, 1]],
    ] as const) {
      const got = onMetals(label, [...attach], true);
      expect([label, got.file, got.engine, got.count, got.count2, got.warn]).toEqual([label, canon(want), canon(want), pt, pd, []]);
    }
  });

  // Benzylamine, benzyl alcohol, ethanol and benzyl methyl sulfide are whole molecules that bind a metal
  // by the N, O or S lone pair, L ligands (Crabtree, as above, section 2.2); a saturated carbon has none.
  it('gives the N, O or S lone pair of a whole-molecule label wherever the line is drawn', () => {
    for (const [label, at, want] of [
      ['H2NCH2Ph', 3, '[Pt]<-[NH2]Cc1ccccc1'], ['H2NCH2Ph', 5, '[Pt]<-[NH2]Cc1ccccc1'], ['PhCH2OH', undefined, '[Pt]<-[OH]Cc1ccccc1'],
      ['MeCH2OH', 4, '[Pt]<-[OH]CC'], ['PhCH2SMe', undefined, '[Pt]<-S(C)Cc1ccccc1'],
    ] as const) {
      const got = onMetals(label, [at]);
      expect([label, at, got.file, got.engine, got.count, got.warn]).toEqual([label, at, canon(want), canon(want), [1, 0], []]);
      expect([label, canon(got.tip!)]).toEqual([label, canon(want.replace('[Pt]', '*'))]);
    }
    // Acetone, an amide and a nitrile bind by the O or N of the C=O or C≡N (Crabtree, as above)
    for (const [label, at, want] of [
      ['CH3COCH3', undefined, '[Pt]<-O=C(C)C'], ['HCONMe2', undefined, '[Pt]<-O=CN(C)C'], ['CH3CO2H', 1, '[Pt]<-O=C(C)O'], ['PhCH2CN', undefined, '[Pt]<-N#CCc1ccccc1'],
    ] as const) expect([label, onMetals(label, [at]).file, onMetals(label, [at]).count]).toEqual([label, canon(want), [1, 0]]);
    // (a group, not a molecule, keeps its own bond: hydroxymethyl and methoxy are X ligands)
    expect(onMetals('HOCH2', [undefined]).count).toEqual([0, 1]);
    expect(onMetals('OMe', [undefined]).count).toEqual([0, 1]);
  });

  // Carboxylates, acyls, alkynyls, alkenyls and sulfonyls written carbon first are X ligands
  // with a bond of their own (Crabtree, as above, sections 2.2 and 3.1; acetato, IUPAC Red Book 2005,
  // IR-9.2.2.3), never the acid, aldehyde, alkyne or alcohol by a lone pair. Each SMILES written by hand.
  it('leaves a group written carbon first its own bond, on any metal', () => {
    for (const [label, at, g] of [
      ['CH3CO2', undefined, 'OC(C)=O'], ['CH3COO', undefined, 'OC(C)=O'], ['CH3C(O)O', undefined, 'OC(C)=O'], ['CF3CO2', undefined, 'OC(=O)C(F)(F)F'],
      ['tBuCO2', undefined, 'OC(=O)C(C)(C)C'], ['CH3CH2CO2', 1, 'OC(=O)CC'], ['HCO2', undefined, 'OC=O'], ['HCOO', undefined, 'OC=O'],
      ['PhCO2', undefined, 'OC(=O)c1ccccc1'], ['PhCOO', undefined, 'OC(=O)c1ccccc1'], ['C6H5CO2', undefined, 'OC(=O)c1ccccc1'],
      ['PhCO', undefined, 'C(=O)c1ccccc1'], ['CH3CO', 3, 'C(C)=O'], ['CH3SO2', 3, 'S(=O)(=O)C'],
      ['HOCH2C#C', 7, 'C#CCO'], ['HOC(Me)2C#C', 10, 'C#CC(C)(C)O'], ['H2NCH2C#C', 8, 'C#CCN'], ['HOCH2CH=C', 8, undefined],
      ['OAc', undefined, 'OC(C)=O'], ['MeCO2', undefined, 'OC(C)=O'], ['HOCH2', undefined, 'CO'], ['CH2=CH', 4, 'C=C'], ['SiMe3', undefined, '[Si](C)(C)C'],
    ] as const) for (const [z, m] of [[78, 'Pt'], [46, 'Pd'], [26, 'Fe'], [29, 'Cu'], [22, 'Ti'], [50, 'Sn']] as const) {
      const doc = new Doc();
      let metal = 0;
      doc.edit('d', () => {
        metal = doc.addAtom(0, 0, z).id;
        const l = doc.addAtom(20, 0, 6, { label });
        doc.addBond(metal, l.id, 1, 'solid', at === undefined ? {} : { endAttach: at });
      });
      const c = countElectrons(doc, metal).find((x) => x.metal === metal)!;
      expect([label, m, c.l, c.x]).toEqual([label, m, 0, 1]);
      // (a tin atom with one bond has hydrogens of its own, by the app's rule)
      if (g && z !== 50) expect([label, m, canon(writeMolFile(doc).text)]).toEqual([label, m, canon(`[${m}]${g}`)]);
    }
  });

  it('leaves two metals on the N of N(CN)2, or on the two carbons of CH2CHCN, where they are drawn', () => {
    // (no source needed: the bonds as drawn; a bridging amido N shares one bond and gives one pair)
    expect(onMetals('N(CN)2', [undefined, undefined], true).file).toBe(canon('[Pd]N(C#N)(C#N)->[Pt]'));
    expect(onMetals('CH2CHCN', [undefined, 3], true).file).toBe(canon('[Pt]CC([Pd])C#N'));
  });

  it('Expand Label draws a whole-molecule label out from the atom that gives the pair', () => {
    for (const [label, at, want] of [['PhCH2OH', undefined, '[Pt]<-[OH]Cc1ccccc1'], ['H2NCH2Ph', 3, '[Pt]<-[NH2]Cc1ccccc1'], ['PhCH2SMe', undefined, '[Pt]<-S(C)Cc1ccccc1'], ['CH3COCH3', undefined, '[Pt]<-O=C(C)C']] as const) {
      const { doc, lab } = onMetals(label, [at]);
      const m = RDKit.get_mol(expandSmiles(doc, lab, oneBondSmiles(doc, doc.atoms.get(lab)!)!));
      const mb = m.get_molblock();
      m.delete();
      doc.edit('Expand Label', () => { expandWithMolblock(doc, lab, mb); });
      expect([label, canon(writeMolFile(doc).text)]).toEqual([label, canon(want)]);
    }
    // (a label bridging two metals by two of its atoms is left as it is, not drawn with both on its first)
    const { doc, lab } = onMetals('CN', [undefined, 1], true);
    expect(inPlaceSmiles(doc, doc.atoms.get(lab)!)).toBeNull();
  });
});

describe('Expand Label shows only the E or Z the group gives', () => {
  named({ Xos: '/C=C(/C)C(C)=C/C', Xva: '/C=C/C', Xun: 'C=CC=CC' });
  const expand = (doc: Doc, lab: number) => {
    const m = RDKit.get_mol(expandSmiles(doc, lab, oneBondSmiles(doc, doc.atoms.get(lab)!)!));
    const mb = m.get_molblock();
    m.delete();
    doc.edit('Expand Label', () => { expandWithMolblock(doc, lab, mb); });
    return [...doc.bonds.values()].filter((b) => b.order === 2);
  };

  it('draws a double bond marked on one side only crossed, not as E or Z', () => {
    const { doc, lab } = onCl('Xos');
    expect(expand(doc, lab).map((b) => b.display).sort()).toEqual(['solid', 'wavy']);
    // (the marked one keeps its E or Z, the other has none)
    // (no source needed: Xos's own SMILES on the Cl, without the mark that says nothing)
    expect(engine(doc)).toBe(canon('Cl/C=C(/C)C(C)=CC'));
    // (a group with no marks at all is drawn as it was)
    const plain = onCl('Xun');
    expect(expand(plain.doc, plain.lab).every((b) => b.display === 'solid')).toBe(true);
  });

  it('draws a double bond crossed when its E or Z could not be given to the engine', () => {
    // (marks that clash are left out of the SMILES, so the engine's drawing holds no E or Z: here its
    // drawing of the same group with no marks)
    const { doc, lab } = onCl('Xva');
    const m = RDKit.get_mol('*C=CC');
    const mb = m.get_molblock();
    m.delete();
    doc.edit('Expand Label', () => { expandWithMolblock(doc, lab, mb); });
    expect([...doc.bonds.values()].filter((b) => b.order === 2).map((b) => b.display)).toEqual(['wavy']);
    // (no source needed: the unmarked SMILES the engine was given, on the Cl)
    expect(engine(doc)).toBe(canon('ClC=CC'));
  });

  it('draws a label with two bonds the same way', () => {
    const doc = new Doc();
    let n = 0;
    doc.edit('d', () => {
      const p = doc.addAtom(0, 0), q = doc.addAtom(40, 0);
      n = doc.addAtom(20, 10, 7, { label: 'NXos' }).id;
      doc.addBond(p.id, n, 1, 'solid'); doc.addBond(n, q.id, 1, 'solid');
    });
    const m = RDKit.get_mol(inPlaceSmiles(doc, doc.atoms.get(n)!)!.replace(/N/, '[N]'));
    const mb = m.get_molblock();
    m.delete();
    doc.edit('Expand Label', () => { expandInPlace(doc, n, mb); });
    expect([...doc.bonds.values()].filter((b) => b.order === 2).map((b) => b.display).sort()).toEqual(['solid', 'wavy']);
  });
});

describe('an isocyanide label on a carbon', () => {
  // An isocyanide R–N≡C is a whole molecule (IUPAC Gold Book, isocyanides: "the isomer HN+≡C− of
  // hydrocyanic acid and its hydrocarbyl derivatives RNC"): its terminal C⁻ has three bonds and a lone pair.
  it('is flagged as having too many bonds, and not on a metal', () => {
    for (const label of ['MeNC', 'tBuNC', 'CNPh']) {
      const doc = new Doc();
      let on = 0, metal = 0;
      doc.edit('d', () => {
        const c = doc.addAtom(0, 0), l = doc.addAtom(20, 0, 6, { label });
        doc.addBond(c.id, l.id, 1, 'solid');
        const pt = doc.addAtom(0, 50, 78), k = doc.addAtom(20, 50, 6, { label });
        doc.addBond(pt.id, k.id, 1, 'solid');
        on = l.id; metal = k.id;
      });
      expect([label, atomWarnings(doc, doc.atoms.get(on)!)]).toEqual([label, [`C in “${label}” has 4 bonds (max 3)`]]);
      expect([label, atomWarnings(doc, doc.atoms.get(metal)!)]).toEqual([label, []]);
    }
  });
});

describe('a ring sulfoximine or sulfilimine drawn as a chair or boat', () => {
  it('keeps its configuration through each view, and flat again', () => {
    for (const s of ['(=O)(=N)', '(=N)(=O)', '(=N)', '(=O)(=NC)']) for (const at of ['@', '@@']) for (const smiles of [`C[C@H]1CC[S${at}]${s}CC1`, `C[C@@H]1CCC[S${at}]${s}C1`]) {
      const m = RDKit.get_mol(smiles);
      const mb = m.get_molblock();
      m.delete();
      const { doc } = sceneToDoc(readScene('mol', mb)!, ACS_1996);
      const ring = [...doc.atoms.keys()].filter((id) => [...doc.adj.get(id)!].some((b) => doc.ringThroughBond(b, 6, () => true)));
      // (the N=C's own E or Z, which an imine N of sulfur doesn't hold, left aside)
      const centres = (t: string | null) => t?.replace(/[/\\]/g, '');
      const want = centres(canon(mb));
      expect(want).toMatch(/@/);
      const seen: string[] = [];
      for (let k = 0; k < 4; k++) {
        const vr = viewRingOf(doc, ring);
        if (!('ring' in vr)) throw new Error(vr.why);
        doc.edit('ring', () => { seen.push(stepRing(doc, vr.ring, 'next')); });
        expect([smiles, seen, centres(engine(doc))]).toEqual([smiles, seen, want]);
      }
    }
  });
});
