// @vitest-environment jsdom
// Faults found on staging after two large merges: the element an inner atom's mass number goes on, the C–O bond Map
// Atoms breaks, R/S labels after a slow engine, lone pairs on a phosphate, steps that share an arrow, joined rings and chromates.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Arrow } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Editor } from '../src/editor/editor';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { mapAtoms } from '../src/morph/atom-map';
import { addMolfile } from '../src/io/chem-formats';
import { toMolfile } from '../src/chem/molfile';
import { labelSpec } from '../src/chem/labels';
import { pairCount } from '../src/chem/lone-pairs';
import { joinBonds } from '../src/chem/join';
import { formulaFromJson } from '../src/chem/formula';
import { retryStereo, setStereoEngine } from '../src/chem/off-screen-stereo';
import type { StereoTags } from '../src/chem/stereo';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const read = (d: Doc) => { const m = RDKit.get_mol(toMolfile(d, d.atoms.keys()).molblock); try { return { smiles: m.get_smiles() as string, formula: formulaFromJson(m.get_json()).formula }; } finally { m.delete(); } };
const canon = (s: string): string => { const m = RDKit.get_mol(s); try { return m.get_smiles(); } finally { m.delete(); } };

describe('a mass number on an inner atom of a ChemDraw group label', () => {
  /** A methyl with the label, whose node says the mass number, and one inner atom that has it. */
  const file = (label: string, element: number, mass: number, marked = 1) => {
    const inner = Array.from({ length: marked }, (_, i) => `<n id="${20 + i}" p="${20 + i} 0" Element="${element}" Isotope="${mass}"/>`).join('');
    return `<?xml version="1.0"?><CDXML><page id="1"><fragment id="2"><n id="3" p="0 0"/><n id="4" p="14 0" NodeType="Fragment" Isotope="${mass}"><fragment id="5"><n id="7" p="14 0"/>${inner}</fragment><t p="14 0"><s font="3" size="10">${label}</s></t></n><b id="11" B="3" E="4"/></fragment></page></CDXML>`;
  };
  it('is on that atom, not on the one the label joins by, here and in a saved file', () => {
    // no source needed: ethanol, chloroethane and ethylamine with the mass number the file writes on that element
    for (const [label, el, mass, want] of [['CH2OH', 8, 18, 'CC[18OH]'], ['CH2Cl', 17, 37, 'CC[37Cl]'], ['CH2NH2', 7, 15, 'CC[15NH2]']] as const) {
      const d = readCdxml(file(label, el, mass)).doc;
      expect(read(d).smiles, label).toBe(canon(want));
      expect(read(readCdxml(writeCdxml(d)).doc).smiles, label).toBe(canon(want));
      const copy = new Doc();
      copy.restoreContents(d.contents());
      expect(read(readCdxml(writeCdxml(copy)).doc).smiles, label).toBe(canon(want));
    }
  });
  it('is drawn before that atom\'s symbol', () => {
    const spec = labelSpec(8, 'CH2OH', 0, 18, 1, 1)!;
    expect([spec.isotope, spec.tokens[spec.isoAt!]?.text]).toEqual([18, 'O']);
  });
  it('is drawn at the label\'s first symbol too, where the label joins by its next atom', () => {
    for (const [label, z, mass, sym] of [['ClCH2', 17, 37, 'Cl'], ['BrCH2', 35, 81, 'Br'], ['FSO2', 9, 18, 'F'], ['HOCH2', 8, 18, 'O']] as const) {
      const spec = labelSpec(z, label, 0, mass, 1, 1)!;
      expect([spec.isotope, spec.tokens[spec.isoAt ?? 0]?.text], label).toEqual([mass, sym]);
      expect(readCdxml(file(label, z, mass)).stats.notes ?? [], label).toEqual([]);
    }
    // no source needed: chloroethane with the mass number the file writes on that element
    expect(read(readCdxml(file('ClCH2', 17, 37)).doc).smiles).toBe(canon('CC[37Cl]'));
  });
  it('is said where it is in an abbreviation, which has no symbol to write it before', () => {
    for (const [label, z, mass] of [['OTs', 16, 34], ['CH2OTMS', 14, 29]] as const) {
      const { doc, stats } = readCdxml(file(label, z, mass));
      expect(stats.notes, label).toEqual([expect.stringContaining('Expand Label')]);
      expect(read(doc).smiles, label).toContain(`[${mass}S`);
    }
  });
  it('is not put on another atom of its element, the one the label joins by', () => {
    const xml = file('CH2CH3', 6, 13).replace('</fragment><t', '<n id="30" NodeType="ExternalConnectionPoint" p="10 0"/><b id="31" B="30" E="7"/><b id="32" B="7" E="20"/></fragment><t');
    const { doc, stats } = readCdxml(xml);
    // no source needed: propane, with no mass number
    expect(read(doc).smiles).toBe(canon('CCC'));
    expect(stats.notes).toHaveLength(1);
    // (the file keeps it, and one on the atom the label joins by is still that atom's)
    expect(writeCdxml(doc)).toContain('Isotope="13"');
    expect(read(readCdxml(xml.replace('B="30" E="7"', 'B="30" E="20"')).doc).smiles).toBe(canon('C[13CH2]C'));
  });
  it('stays when the label is given the same text again, as when a letter is made bold', () => {
    const d = readCdxml(file('CH2OH', 8, 18)).doc, id = [...d.atoms.values()].find((a) => a.label)!.id;
    d.edit('Label', () => (Editor.prototype.applyLabel as (this: object, id: number, text: string) => void).call(Object.assign(Object.create(Editor.prototype) as object, { doc: d }), id, 'CH2OH'));
    // no source needed: ethanol with the file's own mass number
    expect(read(d).smiles).toBe(canon('CC[18OH]'));
  });
  it('leaves the joining atom its lone pairs', () => {
    // no source needed: a sulfide's sulfur has two lone pairs and an amine's nitrogen one, by their valence electrons
    for (const [label, z, mass, n] of [['SCH2CH2OH', 8, 18, 2], ['OCH2CH2NH2', 7, 15, 2], ['NHCH2CH2OH', 8, 18, 1]] as const) {
      const d = readCdxml(file(label, z, mass)).doc;
      expect(pairCount(d, [...d.atoms.values()].find((a) => a.label)!.id), label).toBe(n);
    }
  });
  it('that the label can\'t show is said, and is never put on another element', () => {
    for (const marked of [1, 2]) {
      const { doc, stats } = readCdxml(file('CO2H', 8, 18, marked));
      // no source needed: acetic acid, with no mass number
      expect(read(doc).smiles).toBe(canon('CC(=O)O'));
      expect(stats.notes?.filter((n) => /mass number on one of its inner atoms/.test(n))).toHaveLength(1);
    }
    expect(readCdxml(file('CH2OH', 8, 18)).stats.notes ?? []).toEqual([]);
  });
});

/** Structures in a row with an arrow at '>'; the bonds broken and made, each as its two elements with a C=O's carbon as "acyl". */
const map = (items: string[]) => withMeasure((t, s) => arialWidth(t, s), () => {
  const doc = new Doc(), bl = doc.style.bondLength, lw = doc.style.lineWidth;
  doc.edit('Draw', () => {
    let x = 0, prev = '>';
    for (const s of items) {
      if (s === '>') { doc.addArrow({ tail: { x, y: 0 }, head: { x: x + bl * 4, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5, lineWidth: lw } as never); x += bl * 5.5; prev = s; continue; }
      if (prev !== '>') doc.addCaption({ x: x - bl * 1.1, y: 4, runs: [{ text: '+' }], justify: 'left' });
      const m = RDKit.get_mol(s);
      m.set_new_coords();
      const got = addMolfile(doc, m.get_molblock(), 0, 0);
      m.delete();
      const xs = got.map((id) => doc.atoms.get(id)!.x), ys = got.map((id) => doc.atoms.get(id)!.y);
      doc.moveAtoms(got, x - Math.min(...xs), -(Math.min(...ys) + Math.max(...ys)) / 2);
      x += Math.max(...xs) - Math.min(...xs) + bl * 2;
      prev = s;
    }
  });
  const name = (id: number) => { const z = doc.atoms.get(id)!.z; return z !== 6 ? (z === 8 ? 'O' : String(z)) : (doc.adj.get(id) ?? []).some((b) => { const q = doc.bonds.get(b)!; return q.order === 2 && doc.atoms.get(q.a1 === id ? q.a2 : q.a1)!.z === 8; }) ? 'acyl' : 'C'; };
  const said = (ids: number[]) => ids.map((b) => { const q = doc.bonds.get(b)!; return [name(q.a1), name(q.a2)].sort().join('–'); });
  const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
  return { broken: said(m.broken), made: said(m.made) };
});

describe('Map Atoms on an ester made or taken apart', () => {
  it('breaks the acyl C–O bond, whichever reactant is drawn first', () => {
    // (acyl-oxygen cleavage: Roberts and Urey, J. Am. Chem. Soc. 1938, 60, 2391)
    const acyl = { broken: ['O–acyl'], made: ['O–acyl'] };
    expect(map(['CCC(=O)O', 'CO', '>', 'CCC(=O)OC', 'O'])).toEqual(acyl);
    expect(map(['CO', 'CCC(=O)O', '>', 'CCC(=O)OC', 'O'])).toEqual(acyl);
    expect(map(['O=C(O)c1ccccc1', 'CO', '>', 'COC(=O)c1ccccc1'])).toEqual(acyl);
    expect(map(['CCC(=O)OC', 'O', '>', 'CCC(=O)O', 'CO'])).toEqual(acyl);
  });
  it('breaks the alcohol\'s C–O bond where that is tertiary', () => {
    // (by way of the tert-butyl cation: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012, ch. 15)
    expect(map(['CC(=O)O', 'CC(C)(C)O', '>', 'CC(=O)OC(C)(C)C', 'O'])).toEqual({ broken: ['C–O'], made: ['C–O'] });
  });
  it('keeps the diol whole in an acetal', () => {
    // (the C=O oxygen leaves as water: the same, ch. 11)
    expect(map(['CC(C)=O', 'OCCO', '>', 'CC1(C)OCCO1', 'O'])).toEqual({ broken: ['O–acyl'], made: ['C–O', 'C–O'] });
  });
});

describe('Map Atoms where the pairing by how an ester is made does not fit', () => {
  it('leaves an acyl group that does not react as it is', () => {
    // no source needed: one ester is cleaved, so one acyl–oxygen bond breaks and one is made, and nothing else changes
    for (const items of [
      ['CC(=O)Nc1ccc(OC(C)=O)cc1', 'CO', '>', 'CC(=O)Nc1ccc(O)cc1', 'COC(C)=O'],
      ['CC(=O)OCc1ccc(OC(C)=O)cc1', 'O', '>', 'CC(=O)OCc1ccc(O)cc1', 'CC(=O)O'],
      ['CC(=O)OCC(COC(C)=O)OC(C)=O', 'O', '>', 'CC(=O)OCC(O)COC(C)=O', 'CC(=O)O'],
      ['CC(=O)OCC(C)OC(C)=O', 'O', '>', 'OCC(C)OC(C)=O', 'CC(=O)O'],
    ]) { const m = map(items); expect([...m.broken, ...m.made].filter((x) => /7|C–C/.test(x)), items[0]).toEqual([]); expect([m.broken.length, m.made.length], items[0]).toEqual([1, 1]); }
  });
  it('breaks the C–O bond of an alkyl tosylate, not its S–O bond', () => {
    // (substitution at the carbon, the tosylate leaving: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012, ch. 15)
    expect(map(['CCCCOS(=O)(=O)c1ccc(C)cc1', 'O', '>', 'CCCCO', 'Cc1ccc(S(=O)(=O)O)cc1'])).toEqual({ broken: ['C–O'], made: ['C–O'] });
  });
});

describe('R/S labels of a drawing outside the window', () => {
  afterEach(() => setStereoEngine(null));
  it('are asked for again after the engine ran out of time once', async () => {
    let calls = 0;
    setStereoEngine(async (jobs) => { calls++; return jobs.map((): StereoTags => (calls === 1 ? { ok: false, atoms: [], bonds: [], retryable: true } : { ok: true, atoms: [[0, 'S']], bonds: [] })); });
    const d = new Doc();
    d.edit('Draw', () => {
      const c = d.addAtom(0, 0, 6, { showStereo: true }).id;
      d.addBond(c, d.addAtom(14, 0, 17).id, 1, 'wedge');
      d.addBond(c, d.addAtom(-7, 12, 6).id);
      d.addBond(c, d.addAtom(-7, -12, 9).id);
    });
    const info = d.stereo as unknown as { ready(): Promise<boolean> };
    expect(await info.ready()).toBe(false);
    expect(await info.ready()).toBe(true);
    expect(calls).toBe(2);
  });
  it('are asked for again on screen when the engine is back, but not for ever', async () => {
    for (const during of [false, true]) {
      let calls = 0;
      // (the engine is replaced while the batch it ran out of time on is still being answered, or after)
      setStereoEngine(async (jobs) => { calls++; if (during) retryStereo(); return jobs.map((): StereoTags => ({ ok: false, atoms: [], bonds: [], retryable: true })); });
      const d = new Doc();
      let c = 0;
      d.edit('Draw', () => {
        c = d.addAtom(0, 0, 6, { showStereo: true }).id;
        d.addBond(c, d.addAtom(14, 0, 17).id, 1, 'wedge');
        d.addBond(c, d.addAtom(-7, 12, 6).id);
        d.addBond(c, d.addAtom(-7, -12, 9).id);
      });
      for (let i = 0; i < 10; i++) { d.stereo!.atom(c); await new Promise((r) => { setTimeout(r); }); if (!during) retryStereo(); }
      expect(calls).toBe(3);
    }
  });
});

describe('the lone pairs of an atom a phosphate label joins by', () => {
  it('leave out a charge that is on the label\'s other oxygens', () => {
    // no source needed: an ester's oxygen has two lone pairs and a phosphorus(V) or arsenic(V) none, by their valence electrons
    const pairs = (label: string, z: number, charge: number) => { const d = new Doc(); let id = 0; d.edit('Draw', () => { id = d.addAtom(14, 0, z, { label, charge }).id; d.addBond(d.addAtom(0, 0, 6).id, id); }); return pairCount(d, id); };
    expect([pairs('OPO3', 8, -2), pairs('OAsO3', 8, -2), pairs('PO3', 15, -2), pairs('AsO3', 33, -2)]).toEqual([2, 2, 0, 0]);
    // (and a charge the label's graph doesn't have is still that atom's)
    expect(pairs('NMe', 7, -1)).toBe(2);
  });
});

describe('an arrow that two ChemDraw steps name', () => {
  it('leaves both when it is made no reaction arrow', () => {
    const ethane = (f: number, x: number) => `<fragment id="${f}"><n id="${f + 1}" p="${x} 100"/><n id="${f + 2}" p="${x + 14.4} 100"/><b id="${f + 3}" B="${f + 1}" E="${f + 2}"/></fragment>`;
    const arrow = (id: number, x: number) => `<arrow id="${id}" ArrowheadHead="Full" ArrowheadType="Solid" Head3D="${x + 50} 100 0" Tail3D="${x} 100 0"/>`;
    const xml = `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1">${ethane(10, 0)}${ethane(20, 100)}${ethane(30, 200)}${ethane(40, 300)}${arrow(60, 30)}${arrow(61, 130)}${arrow(62, 230)}`
      + '<scheme id="70"><step id="71" ReactionStepReactants="10" ReactionStepProducts="20" ReactionStepArrows="60 61"/><step id="72" ReactionStepReactants="20" ReactionStepProducts="30" ReactionStepArrows="61 62"/></scheme></page></CDXML>';
    const d = readCdxml(xml).doc, mid = [...d.arrows.values()].find((r: Arrow) => r.tail.x === 130)!;
    d.edit('Arrow', () => d.updateArrow(mid.id, { step: undefined, kind: 'plain' } as never));
    const named = [...writeCdxml(d).matchAll(/ReactionStepArrows="([^"]*)"/g)].map((m) => m[1]);
    expect(named.sort()).toEqual(['60', '62']);
  });
});

describe('benzene joined onto a five-membered ring', () => {
  /** A ring at x, its bonds' ids; `methyls` on its last two atoms make it the larger, which stays. */
  const ring = (d: Doc, x: number, zs: number[], orders: number[], methyls = false) => {
    const n = zs.length, R = 7.2 / Math.sin(Math.PI / n), at = zs.map((z, i) => d.addAtom(x + R * Math.cos((2 * Math.PI * i) / n), R * Math.sin((2 * Math.PI * i) / n), z).id);
    if (methyls) for (const i of [2, 3]) d.addBond(at[i], d.addAtom(x + 2 * R * Math.cos((2 * Math.PI * i) / n), 2 * R * Math.sin((2 * Math.PI * i) / n)).id);
    return at.map((a, i) => d.addBond(a, at[(i + 1) % n], orders[i]).id);
  };
  it('gives indolizine\'s bonds on a pyrrole\'s N–C bond, whichever bond of the benzene is chosen', () => {
    // no source needed: indolizine is a benzene and a pyrrole ring sharing the N and the carbon beside it (2,3-dimethylindolizine)
    for (let i = 0; i < 6; i++) for (const j of [0, 4]) {
      const d = new Doc();
      d.edit('Join', () => { const p = ring(d, 0, [7, 6, 6, 6, 6], [1, 2, 1, 2, 1], true), b = ring(d, 100, [6, 6, 6, 6, 6, 6], [2, 1, 2, 1, 2, 1]); joinBonds(d, p[j], b[i]); });
      for (const a of d.atoms.values()) expect(d.valenceSum(a.id), `${i} ${j}`).toBeLessThanOrEqual(a.z === 7 ? 3 : 4);
      expect(read(d).formula, `${i} ${j}`).toBe('C10H11N');
      expect(read(d).smiles.match(/n/g), `${i} ${j}`).toHaveLength(1);
    }
  });
  it('leaves no carbon with five bonds where the benzene\'s carbons stay', () => {
    for (const x of [7, 8, 6]) for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) {
      const d = new Doc();
      d.edit('Join', () => { const b = ring(d, 0, [6, 6, 6, 6, 6, 6], [2, 1, 2, 1, 2, 1]), p = ring(d, 100, [x, 6, 6, 6, 6], [1, 2, 1, 2, 1]); joinBonds(d, b[i], p[j]); });
      for (const a of d.atoms.values()) if (a.z === 6) expect(d.valenceSum(a.id), `${x} ${i} ${j}`).toBeLessThanOrEqual(4);
    }
  });
});

describe('a salt of a metal\'s oxo ion typed as its formula', () => {
  it('has no hydrogens the formula doesn\'t write', () => {
    // no source needed: each formula is the label itself, in Hill order
    const want: Record<string, string> = { MgCrO4: 'CrMgO4', BaFeO4: 'BaFeO4', ZnCrO4: 'CrO4Zn', Ag2CrO4: 'Ag2CrO4', PbCrO4: 'CrO4Pb', CaWO4: 'CaO4W', PbMoO4: 'MoO4Pb', BaMnO4: 'BaMnO4', BiVO4: 'BiO4V', DyVO4: 'DyO4V', SnWO4: 'O4SnW', AgReO4: 'AgO4Re', KReO4: 'KO4Re', NaTcO4: 'NaO4Tc', BaCr2O7: 'BaCr2O7' };
    for (const [label, formula] of Object.entries(want)) {
      const d = new Doc();
      d.edit('Draw', () => { d.addAtom(0, 0, 6, { label }); });
      expect(read(d).formula, label).toBe(formula);
    }
  });
  it('is the metal ions and the ion', () => {
    const smiles = (label: string) => { const d = new Doc(); d.edit('Draw', () => { d.addAtom(0, 0, 6, { label }); }); return read(d).smiles; };
    // Source: (chromate, [O-][Cr](=O)(=O)[O-]) N. N. Greenwood and A. Earnshaw, Chemistry of the Elements, 2nd ed., 1997, chapter 23)
    expect(smiles('Ag2CrO4')).toBe(canon('[Ag+].[Ag+].[O-][Cr](=O)(=O)[O-]'));
    expect(smiles('BaCrO4')).toBe(canon('[Ba+2].[O-][Cr](=O)(=O)[O-]'));
  });
});
