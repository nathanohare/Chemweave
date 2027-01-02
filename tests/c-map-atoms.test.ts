// @vitest-environment jsdom
// Map Atoms on textbook reactions: which bonds it says are made and broken. Each expected answer is what the reaction makes
// and breaks by its mechanism, from the source named beside it. The textbook is Clayden, Greeves and Warren, Organic Chemistry,
// 2nd ed., Oxford, 2012.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { addMolfile } from '../src/io/chem-formats';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { mapAtoms } from '../src/morph/atom-map';
import { buildSteps, planOf, stepSummary } from '../src/morph/clip';
import { resolve } from '../src/morph/mapping';
import { stepPairs } from '../src/morph/step-pairs';
import { respond } from '../src/worker/chem-respond';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
let RDKit: { get_mol(s: string): { set_new_coords(): void; get_molblock(): string; delete(): void } };
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const SYMBOL: Record<number, string> = { 1: 'H', 5: 'B', 6: 'C', 7: 'N', 8: 'O', 15: 'P', 17: 'Cl', 35: 'Br', 50: 'Sn', 53: 'I', 13: 'Al' };

/** The drawing and numbers of the step mapped last. */
let last: { doc: Doc; numbers: Map<number, number> };

/** What Map Atoms says of a step: the bonds made and broken by their elements (with `neighbors`, each atom's number of them too, and = for a double bond), and the product atoms with no partner. */
function mapped(starting: string[], products: string[], neighbors = false): { made: string; broken: string; unmatched: number } {
  const doc = new Doc(), bl = doc.style.bondLength;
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
    };
    starting.forEach(put);
    doc.addArrow({ tail: { x, y: 0 }, head: { x: x + bl * 4, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
    x += bl * 6;
    products.forEach(put);
  });
  const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
  last = { doc, numbers: m.numbers };
  const named = (ids: number[]) => ids.map((id) => { const b = doc.bonds.get(id)!; return [b.a1, b.a2].map((a) => SYMBOL[doc.atoms.get(a)!.z] + (neighbors ? doc.degree(a) : '')).sort().join(neighbors && b.order === 2 ? '=' : '–'); }).sort().join(' ');
  return { made: named(m.made), broken: named(m.broken), unmatched: m.unmatched };
}
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);

describe('Map Atoms where a structure comes apart in its middle', () => {
  it('maps the Cope rearrangement as one C–C bond broken and one made', arial(() => {
    // Clayden, Greeves and Warren: Sigmatropic and electrocyclic reactions: the Cope rearrangement, a [3,3] shift
    expect(mapped(['C=CC(C)C(C)C=C'], ['CC=CCCC=CC'])).toEqual({ made: 'C–C', broken: 'C–C', unmatched: 0 });
  }));

  it('maps a Cope rearrangement with one group on it, and the oxy-Cope, without moving the group', arial(() => {
    // Clayden, Greeves and Warren: Sigmatropic and electrocyclic reactions: the Cope and oxy-Cope rearrangements
    // (the methyl or OH stays on its carbon: the bond made joins two CH2 or CH carbons of the chain, two neighbors each)
    expect(mapped(['C=CC(C)CC=C'], ['CC=CCCC=C'], true)).toEqual({ made: 'C2–C2', broken: 'C2–C3', unmatched: 0 });
    expect(mapped(['C=CC(O)CC=C'], ['O=CCCCC=C'], true)).toEqual({ made: 'C2–C2', broken: 'C2–C3', unmatched: 0 });
  }));

  it('maps the Biginelli reaction with the bonds it makes', arial(() => {
    // the Biginelli reaction. Source: Kappe, J. Org. Chem. 1997, 62, 7201
    expect(mapped(['O=Cc1ccccc1', 'CC(=O)CC(=O)OCC', 'NC(N)=O'], ['CCOC(=O)C1=C(C)NC(=O)NC1c1ccccc1']))
      .toEqual({ made: 'C–C C–N C–N', broken: 'C–O C–O', unmatched: 0 });
  }));

  it('maps a metathesis as whole C=C bonds broken and made, whatever the ends of the chain', arial(() => {
    // Clayden, Greeves and Warren: Organometallic chemistry: alkene metathesis by the Chauvin mechanism
    expect(mapped(['CC=CCCCC=CC'], ['C1=CCCC1', 'CC=CC'], true)).toEqual({ made: 'C2=C2 C2=C2', broken: 'C2=C2 C2=C2', unmatched: 0 });
    expect(mapped(['C=CCCCCC=C'], ['C1=CCCCC1', 'C=C'], true)).toEqual({ made: 'C1=C1 C2=C2', broken: 'C1=C2 C1=C2', unmatched: 0 });
    expect(mapped(['C=CCCC', 'C=CC(=O)OC'], ['CCCC=CC(=O)OC', 'C=C'], true)).toEqual({ made: 'C1=C1 C2=C2', broken: 'C1=C2 C1=C2', unmatched: 0 });
  }));

  it('says a bond is made where atoms of both sides are left over', arial(() => {
    // no source needed: 2 O3 → 3 O2, counted
    expect(mapped(['[O-][O+]=O', '[O-][O+]=O'], ['O=O', 'O=O', 'O=O']).made).toBe('O–O');
  }));

  it('maps a ring-closing metathesis as its two C=C bonds broken, not one C–C bond', arial(() => {
    // Clayden, Greeves and Warren: Organometallic chemistry: alkene metathesis by the Chauvin mechanism
    expect(mapped(['C=CCN(CC=C)C(C)=O'], ['CC(=O)N1CC=CC1', 'C=C'])).toEqual({ made: 'C–C C–C', broken: 'C–C C–C', unmatched: 0 });
    // (and of a diallylmalonate, whose arms are alike in more ways)
    expect(mapped(['CCOC(=O)C(CC=C)(CC=C)C(=O)OCC'], ['CCOC(=O)C1(CC=CC1)C(=O)OCC', 'C=C'], true)).toEqual({ made: 'C1=C1 C2=C2', broken: 'C1=C2 C1=C2', unmatched: 0 });
    expect(animated()).toEqual({ made: 'C1–C1 C2–C2', broken: 'C1–C2 C1–C2' });
  }));

  it('breaks two C=C bonds of a triene, and not the third, whichever atom was drawn first', arial(() => {
    // Clayden, Greeves and Warren: Organometallic chemistry: alkene metathesis by the Chauvin mechanism (the mechanism; no source needed for the trienes: counted from it)
    const two = { made: 'C1=C1 C2=C2', broken: 'C1=C2 C1=C2', unmatched: 0 };
    for (const from of ['C(CCC(C=C)C=C)=C', 'C=CC(C=C)CCC=C', 'C=CCCC(C=C)C=C', 'C(C=C)(C=C)CCC=C']) for (const to of ['C1C(CCC=1)C=C', 'C=CC1CCC=C1']) for (const out of [[to, 'C=C'], ['C=C', to]]) {
      expect(mapped([from], out, true), `${from} ${out}`).toEqual(two);
      expect(animated(), `${from} ${out}`).toEqual({ made: 'C1–C1 C2–C2', broken: 'C1–C2 C1–C2' });
    }
    expect(mapped(['C(CC(C=C)C=C)CC=C'], ['C1C=CC(CC1)C=C', 'C=C'], true)).toEqual(two);
  }));

  it('leaves a Wittig reaction and a Diels–Alder reaction as they were', arial(() => {
    // Clayden, Greeves and Warren: the Wittig reaction
    expect(mapped(['O=Cc1ccccc1', 'C=P(c1ccccc1)(c1ccccc1)c1ccccc1'], ['C=Cc1ccccc1', 'O=P(c1ccccc1)(c1ccccc1)c1ccccc1']))
      .toEqual({ made: 'C–C O–P', broken: 'C–O C–P', unmatched: 0 });
    // Clayden, Greeves and Warren: Pericyclic reactions 1: cycloadditions, the Diels–Alder reaction
    expect(mapped(['C=CC=C', 'C=CC(=O)OC'], ['COC(=O)C1CCC=CC1'])).toEqual({ made: 'C–C C–C', broken: '', unmatched: 0 });
  }));
});

describe('Map Atoms where only C–O bonds break', () => {
  it('takes the acyl groups off a fat, and leaves the glycerol its carbons', arial(() => {
    // Clayden, Greeves and Warren: Nucleophilic substitution at the carbonyl group: transesterification
    expect(mapped(['CC(=O)OCC(OC(C)=O)COC(C)=O', 'CO', 'CO', 'CO'], ['COC(C)=O', 'COC(C)=O', 'COC(C)=O', 'OCC(O)CO']))
      .toEqual({ made: 'C–O C–O C–O', broken: 'C–O C–O C–O', unmatched: 0 });
  }));

  it('opens both acetonides at the acetal carbons', arial(() => {
    // Clayden, Greeves and Warren: Nucleophilic substitution at C=O with loss of carbonyl oxygen: acetal hydrolysis
    expect(mapped(['CC1(C)OCC(C2COC(C)(C)O2)O1', 'O', 'O'], ['OCC(O)C(O)CO', 'CC(C)=O', 'CC(C)=O']))
      .toEqual({ made: 'C–O C–O', broken: 'C–O C–O C–O C–O', unmatched: 0 });
  }));

  it('marks the H–H bond that a hydrogenation uses up', arial(() => {
    // Clayden, Greeves and Warren: Reduction: catalytic hydrogenation
    expect(mapped(['C=CCC', '[H][H]'], ['CCCC'])).toEqual({ made: '', broken: 'H–H', unmatched: 0 });
  }));
});

describe('a part that the products leave out', () => {
  it('has only the bond that held it marked as broken', arial(() => {
    // Clayden, Greeves and Warren: protecting groups: Boc off an amine; and the Stille coupling
    expect(mapped(['CC(C)(C)OC(=O)NCc1ccccc1'], ['NCc1ccccc1']).broken, 'Boc').toBe('C–N');
    expect(mapped(['C=C[Sn](C)(C)C', 'Ic1ccccc1'], ['C=Cc1ccccc1']).broken, 'Stille').toBe('C–I C–Sn');
  }));

  it('has no bond marked inside a base that is not in the products', arial(() => {
    // Clayden, Greeves and Warren: nucleophilic substitution: an ether from a phenoxide and a bromide
    expect(mapped(['CCCCBr', 'Oc1ccccc1', 'CCN(CC)CC'], ['CCCCOc1ccccc1'])).toEqual({ made: 'C–O', broken: 'Br–C', unmatched: 0 });
  }));
});

describe('hydrogen gas and deuterium gas', () => {
  it('pasted as SMILES are drawn with their bond, not with both atoms on one spot', () => {
    for (const smiles of ['[H][H]', '[2H][2H]', '[2H][H]']) {
      const r = respond(RDKit, { type: 'smilesToMol', id: 1, smiles }) as { molblock: string };
      const doc = new Doc();
      doc.bulk(() => addMolfile(doc, r.molblock, 0, 0));
      const [a, b] = [...doc.atoms.values()];
      expect(doc.bonds.size, smiles).toBe(1);
      expect(Math.hypot(a.x - b.x, a.y - b.y), smiles).toBeGreaterThan(0.5 * doc.style.bondLength);
      const flat = respond(RDKit, { type: 'flatten3D', id: 2, molblock: r.molblock }) as { molblock: string | null };
      expect(flat.molblock ?? '', smiles).not.toContain('nan');
      const laid = respond(RDKit, { type: 'layouts', id: 3, molblock: r.molblock }) as { coords: [number, number][][] };
      expect(laid.coords.length, smiles).toBeGreaterThan(0);
      for (const way of laid.coords) expect(Math.hypot(way[0][0] - way[1][0], way[0][1] - way[1][1]), smiles).toBeGreaterThan(0.5);
    }
  });
});

describe('Map Atoms where an oxygen changes partners', () => {
  it('keeps the oxygen of an alcohol with its own carbon as it opens an epoxide', arial(() => {
    // Clayden, Greeves and Warren: Nucleophilic substitution at saturated carbon: an epoxide is opened by a nucleophile, which makes one
    // C–O bond as one of the epoxide's breaks: at the less substituted carbon with base, at the more substituted one with acid
    expect(mapped(['CC1CO1', 'CO'], ['COCC(C)O'], true)).toEqual({ made: 'C2–O2', broken: 'C2–O2', unmatched: 0 });
    expect(mapped(['CC1(C)CO1', 'CO'], ['COC(C)(C)CO'], true)).toEqual({ made: 'C4–O2', broken: 'C4–O2', unmatched: 0 });
    expect(mapped(['CC1(C)CO1', 'CCO'], ['CCOC(C)(C)CO'], true)).toEqual({ made: 'C4–O2', broken: 'C4–O2', unmatched: 0 });
    expect(mapped(['C1CCC2OC2C1', 'CO'], ['COC1CCCCC1O'], true)).toEqual({ made: 'C3–O2', broken: 'C3–O2', unmatched: 0 });
  }));

  it('keeps the hydrogens of each carbon where as many bonds would change', arial(() => {
    // Clayden, Greeves and Warren: Nucleophilic substitution at saturated carbon: isopropanol keeps its C–O bond, so its oxygen is the ether's
    for (const from of [['CC(C)O', 'CC1CO1'], ['CC1CO1', 'CC(C)O']]) {
      mapped(from, ['CC(O)COC(C)C']);
      const { doc, numbers } = last, oxygens = [...doc.atoms.values()].filter((a) => a.z === 8), alcohol = oxygens.find((a) => doc.degree(a.id) === 1)!;
      expect(numbers.get(oxygens[oxygens.length - 1].id)).toBe(numbers.get(alcohol.id));
    }
    // (an acetyl group and an epoxide move to the next oxygen; the one at the end of the chain stays. Sources: Fischer and Payne, as below)
    expect(mapped(['OCC(OC(C)=O)C(C)O'], ['OCC(O)C(C)OC(C)=O'], true)).toEqual({ made: 'C3–O2', broken: 'C3–O2', unmatched: 0 });
    expect(mapped(['OCC(O)C1OC1C'], ['OCC1OC1C(C)O'], true)).toEqual({ made: 'C3–O2', broken: 'C3–O2', unmatched: 0 });
  }));

  it('still breaks the bonds to the acyl carbons of a fat as it is saponified, in whatever order it is drawn', arial(() => {
    // Clayden, Greeves and Warren: Nucleophilic substitution at the carbonyl group: hydroxide adds to the C=O, so glycerol keeps its oxygens
    // (the carbons of the bonds broken: an acyl carbon and an acetate's have three neighbors each, glycerol's middle one too, its ends two)
    for (const [from, to] of [
      [['CC(=O)OCC(OC(C)=O)COC(C)=O', '[OH-]', '[OH-]', '[OH-]'], ['CC(=O)[O-]', 'CC(=O)[O-]', 'OCC(O)CO', 'CC(=O)[O-]']],
      [['O', 'O', 'O', 'CC(=O)OCC(OC(C)=O)COC(C)=O'], ['OCC(O)CO', 'CC(=O)O', 'CC(=O)O', 'CC(=O)O']],
    ]) {
      const got = mapped(from, to, true);
      expect(got.broken).not.toContain('C2');
      expect(got.made).not.toContain('C2');
    }
  }));

  it('moves an acyl group, or an epoxide, to the next oxygen and leaves the carbon chain whole', arial(() => {
    // acyl migration in a glyceride. Source: Fischer, Ber. Dtsch. Chem. Ges. 1920, 53, 1621
    expect(mapped(['CC(=O)OCC(O)CO'], ['CC(=O)OC(CO)CO'])).toEqual({ made: 'C–O', broken: 'C–O', unmatched: 0 });
    expect(mapped(['CC(=O)OC(CO)CO'], ['CC(=O)OCC(O)CO'])).toEqual({ made: 'C–O', broken: 'C–O', unmatched: 0 });
    // the Payne rearrangement of a 2,3-epoxy alcohol. Source: Payne, J. Org. Chem. 1962, 27, 3819
    expect(mapped(['OCC1OC1C'], ['CC(O)C1CO1'])).toEqual({ made: 'C–O', broken: 'C–O', unmatched: 0 });
  }));
});

/** The bonds Animate Reaction breaks and makes in the step mapped last, as `mapped` names them with their neighbors. */
function animated(): { made: string; broken: string } {
  const { doc } = last, step = stepSummary(buildSteps(doc, planOf(doc), new Renderer(noCanvas, noCanvas))[0]);
  const named = (l: [string, string][]) => l.map((b) => b.map((k) => SYMBOL[doc.atoms.get(Number(k))!.z] + doc.degree(Number(k))).sort().join('–')).sort().join(' ');
  return { made: named(step.forming), broken: named(step.breaking) };
}

describe('Map Atoms where an ester comes apart or is made at more than one place', () => {
  it('breaks the bonds to the acyl carbons of a diester, and keeps the oxygens of the alcohols', arial(() => {
    // the acyl–oxygen bond breaks. Source: Roberts and Urey, J. Am. Chem. Soc. 1938, 60, 2391 (an acyl carbon has three neighbors, a methyl one)
    const acyl = { made: 'C3–O1 C3–O1', broken: 'C3–O2 C3–O2', unmatched: 0 };
    expect(mapped(['COC(=O)CC(=O)OC', 'O', 'O'], ['OC(=O)CC(=O)O', 'CO', 'CO'], true)).toEqual(acyl);
    expect(mapped(['COC(=O)CC(=O)OC', '[OH-]', '[OH-]'], ['[O-]C(=O)CC(=O)[O-]', 'CO', 'CO'], true)).toEqual(acyl);
    expect(mapped(['COC(=O)c1ccc(cc1)C(=O)OC', 'O', 'O'], ['OC(=O)c1ccc(cc1)C(=O)O', 'CO', 'CO'], true)).toEqual(acyl);
    // (but a tert-butyl group leaves as its cation: Clayden, Greeves and Warren, the chapter on protecting groups)
    expect(mapped(['CC(C)(C)OC(=O)CC(=O)OC(C)(C)C', 'O', 'O'], ['OC(=O)CC(=O)O', 'CC(C)(C)O', 'CC(C)(C)O'], true)).toEqual({ made: 'C4–O1 C4–O1', broken: 'C4–O2 C4–O2', unmatched: 0 });
  }));

  it('makes three methyl esters of a fat, each with a whole chain of its own', arial(() => {
    // Clayden, Greeves and Warren: Nucleophilic substitution at the carbonyl group: transesterification of a fat with methanol (biodiesel)
    const three = { made: 'C3–O2 C3–O2 C3–O2', broken: 'C3–O2 C3–O2 C3–O2', unmatched: 0 };
    for (const chain of ['CCC', 'CCCCC']) {
      expect(mapped([`${chain}C(=O)OCC(OC(=O)${chain})COC(=O)${chain}`, 'CO', 'CO', 'CO'], [`${chain}C(=O)OC`, `${chain}C(=O)OC`, `${chain}C(=O)OC`, 'OCC(O)CO'], true), chain).toEqual(three);
    }
  }));

  it('keeps ethylene glycol whole as it makes a diester of dimethyl terephthalate', arial(() => {
    // the first step of making poly(ethylene terephthalate), a transesterification: Clayden, Greeves and Warren, the chapter on polymers
    expect(mapped(['COC(=O)c1ccc(cc1)C(=O)OC', 'OCCO', 'OCCO'], ['OCCOC(=O)c1ccc(cc1)C(=O)OCCO', 'CO', 'CO'], true)).toEqual({ made: 'C3–O2 C3–O2', broken: 'C3–O2 C3–O2', unmatched: 0 });
  }));

  it('keeps the C=O oxygen of an ester that is reduced to an alcohol', arial(() => {
    // Clayden, Greeves and Warren: Chemoselectivity: LiAlH4 takes an ester to the alcohol, whose oxygen is that of the C=O as the alkoxide leaves
    expect(mapped(['COC(=O)c1ccccc1'], ['OCc1ccccc1'], true)).toEqual({ made: '', broken: 'C3–O2', unmatched: 0 });
  }));
});

describe('Animate Reaction breaks and makes the bonds Map Atoms does', () => {
  // (the sources beside the same reactions above)
  const same = (from: string[], to: string[]) => { const { made, broken } = mapped(from, to, true); expect(animated(), `${from} > ${to}`).toEqual({ made: made.replace(/=/g, '–'), broken: broken.replace(/=/g, '–') }); };
  it('for an epoxide opened by an alcohol', arial(() => {
    same(['CC1(C)CO1', 'CO'], ['COC(C)(C)CO']);
    same(['CC1(C)CO1', 'CCO'], ['CCOC(C)(C)CO']);
  }));
  it('and keeps them when a double bond is moved by hand in Edit Pairing', arial(() => {
    // (the Cope rearrangement: a C=C line goes to the bond beside it, which is double in the product)
    mapped(['C=CC(C)C(C)C=C'], ['CC=CCCC=CC']);
    const { doc } = last, { A, B, map } = buildSteps(doc, planOf(doc), new Renderer(noCanvas, noCanvas))[0];
    const double = [...A.bonds.values()].filter((b) => b.order === 2);
    expect(double).toHaveLength(2);
    for (const { b, e } of double) {
      const next = [b, e].flatMap((at) => A.nbr.get(at)!.filter((x) => x !== b && x !== e).map((x) => [at, x] as [string, string]))[0];
      const moved = resolve({ slides: [[[b, e], next]] }, A, B, false, doc);
      expect([...moved.nmap].sort()).toEqual([...map.nmap].sort());
    }
  }));
  it('for rearrangements, a metathesis and the Biginelli reaction', arial(() => {
    same(['C=CC(C)C(C)C=C'], ['CC=CCCC=CC']);
    same(['C=CC(O)CC=C'], ['O=CCCCC=C']);
    same(['CC=CCCCC=CC'], ['C1=CCCC1', 'CC=CC']);
    same(['O=Cc1ccccc1', 'CC(=O)CC(=O)OCC', 'NC(N)=O'], ['CCOC(=O)C1=C(C)NC(=O)NC1c1ccccc1']);
  }));
  it('for a diester with water and a fat with methanol', arial(() => {
    same(['COC(=O)CC(=O)OC', 'O', 'O'], ['OC(=O)CC(=O)O', 'CO', 'CO']);
    same(['CCCC(=O)OCC(OC(=O)CCC)COC(=O)CCC', 'CO', 'CO', 'CO'], ['CCCC(=O)OC', 'CCCC(=O)OC', 'CCCC(=O)OC', 'OCC(O)CO']);
  }));
  it('for a fat with long chains', arial(() => {
    const chain = 'C'.repeat(15);
    same([`${chain}C(=O)OCC(OC(=O)${chain})COC(=O)${chain}`, 'CO', 'CO', 'CO'], [`${chain}C(=O)OC`, `${chain}C(=O)OC`, `${chain}C(=O)OC`, 'OCC(O)CO']);
  }));
  it('with a pair set by hand that is the one it would find', arial(() => {
    mapped(['COC(=O)CC(=O)OC', 'O', 'O'], ['OC(=O)CC(=O)O', 'CO', 'CO'], true);
    const { doc } = last, plan = planOf(doc), middle = [...doc.atoms.values()].filter((a) => a.z === 6 && doc.degree(a.id) === 2).map((a) => a.id);
    expect(middle).toHaveLength(2);
    const step = stepSummary(buildSteps(doc, plan, new Renderer(noCanvas, noCanvas), [{ pairs: [[String(middle[0]), String(middle[1])]] }] as never)[0]);
    expect(step.unpairedStart).toEqual([]);
    expect(step.breaking.map((b) => b.map((k) => doc.degree(Number(k))).sort())).toEqual([[2, 3], [2, 3]]);
  }));
});

describe('Map Atoms goes by the isotopes and labels drawn', () => {
  it('takes an ¹⁸O for an ¹⁸O, whichever bond that breaks', arial(() => {
    // (no source needed: drawn input, the labeled oxygen of one side is the labeled one of the other)
    expect(mapped(['CC(=O)OCC', '[18OH2]'], ['CC(=O)O', 'CC[18OH]'], true)).toEqual({ made: 'C2–O1', broken: 'C2–O2', unmatched: 0 });
    expect(mapped(['O=C1CCO1', '[18OH2]'], ['OC(=O)CC[18OH]'], true)).toEqual({ made: 'C2–O1', broken: 'C2–O2', unmatched: 0 });
    expect(mapped(['CC(=O)OC', '[18OH2]'], ['CC(=O)[18OH]', 'CO'], true)).toEqual({ made: 'C3–O1', broken: 'C3–O2', unmatched: 0 });
  }));
  it('leaves the S–O bond of a tosylate whole as hydroxide takes its carbon', arial(() => {
    // Clayden, Greeves and Warren: Nucleophilic substitution at saturated carbon: a tosylate leaves with its oxygen; the acetate breaks at its acyl carbon
    expect(mapped(['CC(=O)OCCOS(=O)(=O)c1ccc(C)cc1', '[OH-]', '[OH-]'], ['CC(=O)[O-]', 'OCCO', '[O-]S(=O)(=O)c1ccc(C)cc1'], true))
      .toEqual({ made: 'C2–O1 C3–O1', broken: 'C2–O2 C3–O2', unmatched: 0 });
  }));
});

/** What `mapped` says with the C–O bonds named by what the carbon is: the C=O carbon (acyl) or not (alkyl). */
function side(from: string[], to: string[]): { made: string[]; broken: string[] } {
  const star = (ids: number[]) => ids.map((id) => {
    const { doc } = last, b = doc.bonds.get(id)!, c = doc.atoms.get(b.a1)!.z === 6 ? b.a1 : b.a2;
    return doc.neighbors(c).some((o) => o.z === 8 && doc.bondBetween(c, o.id)!.order === 2) ? 'acyl' : 'alkyl';
  }).sort();
  mapped(from, to);
  const m = mapAtoms(last.doc, new Renderer(noCanvas, noCanvas));
  return { made: star(m.made), broken: star(m.broken) };
}

describe('Map Atoms says which C–O bond of an ester breaks by what is drawn', () => {
  it('breaks the acyl bond where the products leave out the alcohol', arial(() => {
    // hydroxide adds to the C=O. Source: Roberts and Urey, J. Am. Chem. Soc. 1938, 60, 2391
    const one = { made: ['acyl'], broken: ['acyl'] };
    expect(side(['CC(=O)OC', '[OH-]'], ['CC(=O)[O-]'])).toEqual(one);
    expect(side(['O', 'CCOC(=O)c1ccccc1'], ['OC(=O)c1ccccc1'])).toEqual(one);
    // (and with methanol, the ethanol left out)
    expect(side(['CC(=O)OCC', 'CO'], ['CC(=O)OC'])).toEqual(one);
    expect(side(['COC(=O)CC(=O)OC', 'O', 'O'], ['OC(=O)CC(=O)O'])).toEqual({ made: ['acyl', 'acyl'], broken: ['acyl', 'acyl'] });
  }));

  it('leaves the metathesis of an unsaturated ester as it was found', arial(() => {
    // Clayden, Greeves and Warren: Organometallic chemistry: alkene metathesis by the Chauvin mechanism
    expect(mapped(['CC=CC', 'C=CC(=O)OC'], ['CC=CC(=O)OC', 'C=CC'], true)).toEqual({ made: 'C1=C2 C2=C2', broken: 'C1=C2 C2=C2', unmatched: 0 });
  }));

  it('breaks the acyl bonds of a fat where the products leave out the glycerol', arial(() => {
    // Clayden, Greeves and Warren: Nucleophilic substitution at the carbonyl group: transesterification of a fat with methanol (biodiesel)
    expect(mapped(['CCCC(=O)OCC(OC(=O)CCC)COC(=O)CCC', 'CO', 'CO', 'CO'], ['CCCC(=O)OC', 'CCCC(=O)OC', 'CCCC(=O)OC'], true))
      .toEqual({ made: 'C3–O2 C3–O2 C3–O2', broken: 'C3–O2 C3–O2 C3–O2', unmatched: 0 });
  }));

  it('breaks the acyl bonds of a diacetate with a mirror plane, whichever end is paired with which', arial(() => {
    // (the lipase desymmetrization of cis-3,5-diacetoxycyclopentene. Source: Deardorff, Matthews, McMeekin and Craney, Tetrahedron Lett. 1986, 27, 1255)
    const one = { made: ['acyl'], broken: ['acyl'] }, two = { made: ['acyl', 'acyl'], broken: ['acyl', 'acyl'] };
    expect(side(['CC(=O)O[C@@H]1C=C[C@H](OC(C)=O)C1', 'O'], ['CC(=O)O[C@@H]1C=C[C@H](O)C1', 'CC(=O)O'])).toEqual(one);
    expect(side(['CC(=O)O[C@@H]1CCCC[C@@H]1OC(C)=O', 'O', 'O'], ['O[C@@H]1CCCC[C@@H]1O', 'CC(=O)O', 'CC(=O)O'])).toEqual(two);
  }));
});

describe('Animate Reaction where fewer bonds are not the answer', () => {
  it('breaks the acyl bond of an ester with the alcohol left out, as Map Atoms does', arial(() => {
    // Source: Roberts and Urey, J. Am. Chem. Soc. 1938, 60, 2391 (the methyl and its oxygen leave too)
    mapped(['CC(=O)OC', '[OH-]'], ['CC(=O)[O-]']);
    expect(animated()).toEqual({ made: 'C3–O1', broken: 'C1–O2 C3–O2' });
  }));

  it('uses each starting material though its by-product is not drawn', arial(() => {
    // Clayden, Greeves and Warren: Nucleophilic substitution at the carbonyl group: an anhydride, or an activated ester, with an alcohol or amine
    for (const [from, to, made] of [[['CC(=O)OC(C)=O', 'CCO'], 'CCOC(C)=O', 'C3–O2'], [['CC(=O)Oc1ccccc1', 'CCO'], 'CCOC(C)=O', 'C3–O2'], [['CC(=O)ON1C(=O)CCC1=O', 'NCC'], 'CCNC(C)=O', 'C3–N2']] as const) {
      mapped([...from], [to]);
      expect(animated().made, from.join(' + ')).toBe(made);
    }
    // (and the ester's methyl group leaves with its oxygen: the two new ones are the organolithium's, Clayden: Grignard and organolithium reagents with esters)
    mapped(['COC(=O)c1ccccc1', 'C[Li]', 'C[Li]'], ['CC(C)(O)c1ccccc1'], true);
    const broken = mapAtoms(last.doc, new Renderer(noCanvas, noCanvas)).broken.map((id) => last.doc.bonds.get(id)!).map((b) => [b.a1, b.a2].map((a) => last.doc.atoms.get(a)!.z).sort((a, c) => a - c).join('–')).sort();
    expect(broken).toEqual(['3–6', '3–6', '6–8']);
    // (an acyl group stays whole, the same chapter: no bond between the C=O carbon and its methyl group breaks)
    mapped(['CC(=O)OCCC', 'CC[Li]', 'CC[Li]'], ['CCC(C)(O)CC']);
    expect(animated().broken).not.toContain('C1–C3');
  }));

  it('opens a β-lactone at the bond it did before, and not always at the acyl one', arial(() => {
    // water opens β-butyrolactone at the alkyl carbon, with inversion. Source: Olson and Miller, J. Am. Chem. Soc. 1938, 60, 2687
    mapped(['C[C@@H]1CC(=O)O1', 'O'], ['C[C@H](O)CC(=O)O']);
    const { doc } = last, [b] = stepSummary(buildSteps(doc, planOf(doc), new Renderer(noCanvas, noCanvas))[0]).breaking, c = b.map(Number).find((k) => doc.atoms.get(k)!.z === 6)!;
    expect(doc.neighbors(c).filter((a) => a.z === 6)).toHaveLength(2);
  }));

  it('makes two C=C bonds of two in a metathesis, and moves no methyl group', arial(() => {
    // Clayden, Greeves and Warren: Organometallic chemistry: alkene metathesis by the Chauvin mechanism
    mapped(['C=CC', 'C=CC'], ['CC=CC', 'C=C']);
    expect(animated()).toEqual({ made: 'C1–C1 C2–C2', broken: 'C1–C2 C1–C2' });
  }));

  it('leaves no atom without its partner to change fewer bonds', arial(() => {
    // (no source needed: three methyl groups become three methanes, counted)
    mapped(['C[Al](C)C', 'O', 'O', 'O'], ['C', 'C', 'C', 'O[Al](O)O']);
    const step = stepSummary(buildSteps(last.doc, planOf(last.doc), new Renderer(noCanvas, noCanvas))[0]);
    expect([step.unpairedStart.length, step.unpairedProduct.length]).toEqual([0, 0]);
  }));

  it('gives Reverse Direction the pairing that a saved double-bond move has its place in', arial(() => {
    // (no source needed: both are the same step's pairing, whichever it is)
    mapped(['C=CC(C)C(C)C=C'], ['CC=CCCC=CC']);
    const { doc } = last, arrow = [...doc.arrows.keys()][0], r = new Renderer(noCanvas, noCanvas), plan = planOf(doc);
    const start = [...doc.atoms.keys()].slice(0, 8), doubles = [...doc.bonds.values()].filter((b) => b.order === 2 && start.includes(b.a1));
    let tried = 0;
    for (const b of doubles) for (const u of [b.a1, b.a2]) for (const v of doc.neighbors(u).map((a) => a.id)) {
      if (v === b.a1 || v === b.a2) continue;
      const slides = [[[b.a1, b.a2], [u, v]]] as [[number, number], [number, number]][];
      doc.edit('Move', () => { doc.arrows.get(arrow)!.morph = { slides } as never; });
      const step = buildSteps(doc, plan, r)[0];
      if (step.error) continue;
      tried++;
      expect([...stepPairs(doc, arrow, r)].map(([x, y]) => `${x}>${y}`).sort()).toEqual([...step.map.nmap].map(([x, y]) => `${x}>${y}`).sort());
    }
    expect(tried).toBeGreaterThan(0);
  }));
});

describe('Map Atoms on metatheses of more than one pair of C=C bonds, or with one product', () => {
  // Source for each: Clayden, Greeves and Warren: Organometallic chemistry: alkene metathesis by the Chauvin mechanism, which breaks and makes whole
  // C=C bonds and leaves every carbon its hydrogens; for the enynes, Diver and Giessert, Chem. Rev. 2004, 104, 1317
  it('maps two metatheses drawn as one step as four C=C bonds broken and four made', arial(() => {
    const four = { made: 'C1=C1 C1=C1 C2=C2 C2=C2', broken: 'C1=C2 C1=C2 C1=C2 C1=C2', unmatched: 0 };
    expect(mapped(['C=CCC(CC=C)(CC=C)CC=C'], ['C1C=CCC12CC=CC2', 'C=C', 'C=C'], true)).toEqual(four);
    expect(animated()).toEqual({ made: 'C1–C1 C1–C1 C2–C2 C2–C2', broken: 'C1–C2 C1–C2 C1–C2 C1–C2' });
    expect(mapped(['C=CCN(CC=C)C(=O)CCC(=O)N(CC=C)CC=C'], ['C1C=CCN1C(=O)CCC(=O)N1CC=CC1', 'C=C', 'C=C'], true)).toEqual(four);
  }));

  it('maps an enyne metathesis as one C=C bond broken and two made', arial(() => {
    expect(mapped(['C=CCCCC#C'], ['C=CC1=CCCC1'], true)).toEqual({ made: 'C1=C2 C2=C3', broken: 'C1=C2', unmatched: 0 });
    expect(animated()).toEqual({ made: 'C1–C2 C2–C3', broken: 'C1–C2' });
    // (with ethylene the C≡C stays as the single bond between the two new C=C, so a methyl group on it stays one)
    expect(mapped(['CC#Cc1ccccc1', 'C=C'], ['C=C(C)C(=C)c1ccccc1'], true)).toEqual({ made: 'C1=C3 C1=C3', broken: 'C1=C1', unmatched: 0 });
    expect(animated()).toEqual({ made: 'C1–C3 C1–C3', broken: 'C1–C1' });
  }));

  it('maps a ring opened and another closed as two C=C bonds broken and two made', arial(() => {
    expect(mapped(['C1=CCC1CCC=C'], ['C=CCC1C=CCC1'], true)).toEqual({ made: 'C1=C2 C2=C2', broken: 'C1=C2 C2=C2', unmatched: 0 });
  }));

  it('maps an alkene or alkyne with itself as two C=C or C≡C bonds, not as an OH or an ester group that moves', arial(() => {
    for (const [two, products] of [['CC=CCO', ['CC=CC', 'OCC=CCO']], ['CCCCCCCCC=CCCCCCCCC(=O)OC', ['CCCCCCCCC=CCCCCCCCC', 'COC(=O)CCCCCCCC=CCCCCCCCC(=O)OC']]] as const) {
      expect(mapped([two, two], [...products], true)).toEqual({ made: 'C2=C2 C2=C2', broken: 'C2=C2 C2=C2', unmatched: 0 });
      expect(animated()).toEqual({ made: 'C2–C2 C2–C2', broken: 'C2–C2 C2–C2' });
    }
    expect(mapped(['CC#CCOC(C)=O', 'CC#CCOC(C)=O'], ['CC#CC', 'CC(=O)OCC#CCOC(C)=O'], true)).toEqual({ made: 'C2–C2 C2–C2', broken: 'C2–C2 C2–C2', unmatched: 0 });
    // (an acetyl group that goes from one allylic alcohol to another is still that: Clayden, the chapter on substitution at the carbonyl group)
    expect(mapped(['CC=CCOC(C)=O', 'OCC=Cc1ccccc1'], ['CC(=O)OCC=Cc1ccccc1', 'CC=CCO'], true)).toEqual({ made: 'C3–O2', broken: 'C3–O2', unmatched: 0 });
    expect(mapped(['CC=CCOC(C)=O', 'C=CCO'], ['C=CCOC(C)=O'], true)).toMatchObject({ made: 'C3–O2', broken: 'C3–O2' });
  }));

  it('maps one whose other product is left out, one that opens or closes a ring of the molecule, and one beside a benzene ring or a bridging O', arial(() => {
    const two = { made: 'C2=C2', broken: 'C2=C2 C2=C2' };
    expect(mapped(['CC=CCO', 'CC=CCO'], ['OCC=CCO'], true)).toMatchObject(two);
    // (ring-rearrangement metathesis: no Cope rearrangement gives these products)
    expect(mapped(['C1=CC(CC=C)C1'], ['C=CC1CC=CC1'], true)).toEqual({ made: 'C1=C2 C2=C2', broken: 'C1=C2 C2=C2', unmatched: 0 });
    expect(mapped(['C1=CC2C(CCC=C)CC1O2'], ['C=CC1CC2CCC=CC2O1'], true)).toEqual({ made: 'C1=C2 C2=C2', broken: 'C1=C2 C2=C2', unmatched: 0 });
    expect(mapped(['C=CCCCC=C', 'C=Cc1ccccc1', 'C=Cc1ccccc1'], ['c1ccccc1C=CCCCC=Cc1ccccc1', 'C=C', 'C=C'], true)).toEqual({ made: 'C1=C1 C1=C1 C2=C2 C2=C2', broken: 'C1=C2 C1=C2 C1=C2 C1=C2', unmatched: 0 });
  }));

  it('maps one whose larger product is left out, and of an E and a Z alkene the one whose C=C bond stays as drawn', arial(() => {
    // (the ethenolysis of methyl oleate, drawn with its 1-decene only)
    expect(mapped(['CCCCCCCC/C=C\\CCCCCCCC(=O)OC', 'C=C'], ['C=CCCCCCCCC'], true)).toMatchObject({ made: 'C1=C2', unmatched: 0 });
    for (const [one, other] of [['/', '\\'], ['\\', '/']]) {
      const from = [`C/C=C${one}CCC=C`, `C/C=C${other}CCC=C`, 'C=CC(=O)OC'];
      expect(mapped(from, [`C/C=C${other}CCC=CC(=O)OC`, 'C=C', from[0]], true)).toMatchObject({ made: 'C1=C1 C2=C2', broken: 'C1=C2 C1=C2', unmatched: 0 });
      // (the first molecule drawn is the last one drawn)
      const numbers = [...last.doc.atoms.keys()].map((id) => last.numbers.get(id));
      expect(numbers.slice(-7).sort(), one).toEqual(numbers.slice(0, 7).sort());
    }
  }));

  it('leaves the C=C bonds of aromatic rings out of it, of five atoms and fused ones too', arial(() => {
    const two = { made: 'C1=C1 C1=C1 C2=C2 C2=C2', broken: 'C1=C2 C1=C2 C1=C2 C1=C2', unmatched: 0 };
    expect(mapped(['CC(C)(C)OC(=O)n1cccc1C=C', 'C=Cc1cccs1', 'C=CCCCC=C'], ['CC(C)(C)OC(=O)n1cccc1C=CCCCC=Cc1cccs1', 'C=C', 'C=C'], true)).toEqual(two);
    expect(mapped(['C=Cc1ccc2cc3ccccc3cc2c1', 'C=Cc1cc2ccccc2o1', 'C=CCCCC=C'], ['c1ccc2cc3cc(C=CCCCC=Cc4cc5ccccc5o4)ccc3cc2c1', 'C=C', 'C=C'], true)).toEqual(two);
    // (cyclopentadiene's are alkenes)
    expect(mapped(['C1=CCC=C1', 'C=C'], ['C=CCC=CC=C'], true)).toMatchObject({ unmatched: 0 });
  }));

  it('looks at the exchanges of a long peptide for a short time only', { timeout: 30_000 }, arial(() => {
    // (every C=O of a peptide may go to every N of it: each way was looked at, for 23 s)
    const peptide = (end: string) => `N${'CC(=O)N'.repeat(49)}CC(=O)${end}`, before = performance.now();
    expect(mapped([peptide('OC'), 'OCC=C'], [peptide('OCC=C'), 'CO'], true)).toEqual({ made: 'C3–O2', broken: 'C3–O2', unmatched: 0 });
    // (and a metathesis at its end is still found)
    expect(mapped([peptide('OCC=C'), 'C=CC(=O)OC'], [peptide('OCC=CC(=O)OC'), 'C=C'], true)).toEqual({ made: 'C1=C1 C2=C2', broken: 'C1=C2 C1=C2', unmatched: 0 });
    expect(performance.now() - before).toBeLessThan(10_000); // budget: 0.5 s alone, 10 s on a busy machine
  }));

  it('opens an epoxide with an alcohol as before where each has a C=C', arial(() => {
    // Clayden, Greeves and Warren: the chapter on nucleophilic substitution at saturated carbon: the alcohol keeps its own C–O bond, and a base opens the epoxide at its less substituted carbon
    expect(mapped(['C=CCC1CO1', 'OCC=C'], ['C=CCC(O)COCC=C'], true)).toEqual({ made: 'C2–O2', broken: 'C2–O2', unmatched: 0 });
  }));

  it('leaves the Cope rearrangement, its ring form and the vinylcyclopropane rearrangement as they were', arial(() => {
    // Clayden, Greeves and Warren: Sigmatropic and electrocyclic reactions; Hudlicky and Reed, Angew. Chem. Int. Ed. 2010, 49, 4864
    expect(mapped(['C=CC(C)C(C)C=C'], ['CC=CCCC=CC'], true)).toEqual({ made: 'C2–C2', broken: 'C3–C3', unmatched: 0 });
    expect(mapped(['C=CC1CC1C=C'], ['C1=CCC=CCC1'], true)).toEqual({ made: 'C2–C2', broken: 'C3–C3', unmatched: 0 });
    expect(mapped(['C=CC1CC1'], ['C1=CCCC1'], true)).toEqual({ made: 'C2–C2', broken: 'C2–C3', unmatched: 0 });
  }));
});

/** What the atom of the starting materials at `at` (in SMILES order) is in the products of the step mapped last: its element with those of its neighbors, and = before a double bond. */
function becomes(at: number): string {
  const { doc, numbers } = last, id = [...doc.atoms.keys()][at], to = [...numbers].find(([k, n]) => k !== id && n === numbers.get(id))![0];
  const around = [...doc.bonds.values()].filter((b) => b.a1 === to || b.a2 === to).map((b) => (b.order === 2 ? '=' : '') + SYMBOL[doc.atoms.get(b.a1 === to ? b.a2 : b.a1)!.z]);
  return `${SYMBOL[doc.atoms.get(to)!.z]}(${around.sort().join(' ')})`;
}

/** Animate Reaction pairs the first atoms of the starting materials of the step mapped last as Map Atoms does, those that left with a by-product among them. */
function alike(atoms: number): void {
  const { doc, numbers } = last, pairs = buildSteps(doc, planOf(doc), new Renderer(noCanvas, noCanvas))[0].map.nmap;
  for (const a of [...doc.atoms.keys()].slice(0, atoms)) expect([a, numbers.get(Number(pairs.get(String(a))))]).toEqual([a, numbers.get(a)]);
}

describe('Map Atoms on rearrangements that counting bonds cannot decide', () => {
  it('turns the allyl group round in a Claisen, Overman, Carroll or [2,3] Wittig rearrangement', arial(() => {
    // The carbon that leaves the heteroatom ends up in the new C=C, its far end in the new bond. Clayden, Greeves and Warren: Sigmatropic and electrocyclic
    // reactions; the Overman rearrangement: Overman, J. Am. Chem. Soc. 1974, 96, 597; the Carroll: Carroll, J. Chem. Soc. 1940, 704
    for (const [start, product, left, far] of [
      ['C=CCOc1ccccc1', ['C=CCc1ccccc1O'], 2, 0], ['C=COCC=C', ['O=CCCC=C'], 3, 5], ['ClC(Cl)(Cl)C(=N)OCC=C', ['ClC(Cl)(Cl)C(=O)NCC=C'], 7, 9],
      ['CC(=O)CC(=O)OCC=C', ['CC(=O)CCC=C', 'O=C=O'], 7, 9], ['C=CCOCc1ccccc1', ['C=CCC(O)c1ccccc1'], 2, 0]] as const) {
      const m = mapped([start], [...product]);
      expect([start, m.unmatched, becomes(left)]).toEqual([start, 0, 'C(=C)']);
      expect([start, becomes(far)]).toEqual([start, start.startsWith('ClC') ? 'C(C N)' : 'C(C C)']);
    }
    mapped(['C=CCOc1ccccc1'], ['C=CCc1ccccc1O']);
    alike(3);
  }));

  it('moves the same end of an allyl group from one carbon to the next, or to an N', arial(() => {
    // Clayden, Greeves and Warren: the chapter on rearrangements: the group that moves in the Curtius, Hofmann, Beckmann and pinacol rearrangements keeps its own carbon at the bond
    for (const [start, products] of [['C=CCC(=O)N=[N+]=[N-]', ['C=CCN=C=O', 'N#N']], ['C=CCC(C)=NO', ['C=CCNC(C)=O']], ['C=CCC(=O)C=[N+]=[N-]', ['C=CCCC(=O)O', 'N#N']]] as const) {
      mapped([start, ...(start.endsWith('C=[N+]=[N-]') ? ['O'] : [])], [...products]);
      expect([start, becomes(0)]).toEqual([start, 'C(=C)']);
    }
  }));

  it('moves the group beside the C=O in the Wolff rearrangement, and leaves the C=O its oxygen', arial(() => {
    // Clayden, Greeves and Warren: the chapter on radicals and carbenes: the Wolff rearrangement (Arndt–Eistert)
    for (const [with_, product] of [['O', 'OC(=O)Cc1ccccc1'], ['CO', 'COC(=O)Cc1ccccc1'], ['NC', 'CNC(=O)Cc1ccccc1']] as const) {
      expect(mapped(['[N-]=[N+]=CC(=O)c1ccccc1', with_], [product, 'N#N']).unmatched).toBe(0);
      expect([product, becomes(2), becomes(4)]).toEqual([product, 'C(C C)', 'O(=C)']);
      alike(11 + with_.length);
    }
  }));

  it('keeps to the mechanism with N2 or CO2 left out, ammonia, labeled atoms and two of one kind', arial(() => {
    // (the same chapters) 1-diazo-2-butanone: the ethyl group moves, the C=O's carbon becomes the acid's
    for (const products of [['CCCC(=O)O', 'N#N'], ['CCCC(=O)O']]) {
      mapped(['CCC(=O)C=[N+]=[N-]', 'O'], products);
      expect([products.length, becomes(0), becomes(1), becomes(4), becomes(3)]).toEqual([products.length, 'C(C)', 'C(C C)', 'C(C C)', 'O(=C)']);
      alike(5);
    }
    for (const [start, product, atoms] of [['CCC(=O)C=[N+]=[N-]', 'CCCC(=O)OC', 7], ['CCC(=O)C(C)=[N+]=[N-]', 'CCC(C)C(=O)OC', 8], ['CC(=[N+]=[N-])C(=O)c1ccccc1', 'COC(=O)C(C)c1ccccc1', 12]] as const) {
      mapped([start, 'CO'], [product, 'N#N']);
      alike(atoms + 2);
    }
    // an allyl carbonate that loses CO2 is no [3,3] shift
    mapped(['C=CCOC(=O)Oc1ccccc1'], ['C=CCOc1ccccc1', 'O=C=O']);
    expect(becomes(2)).toBe('C(C O)');
    // the Carroll rearrangement with its CO2 not drawn: the allyl group's far carbon joins the CH2 between the two C=O
    mapped(['CC(=O)CC(=O)OCC=C'], ['CC(=O)CCC=C']);
    expect([becomes(3), becomes(9), becomes(7)]).toEqual(['C(C C)', 'C(C C)', 'C(=C)']);
    // ammonia's nitrogen, not one of the N2, in the amide
    mapped(['[N-]=[N+]=CC(=O)c1ccccc1', 'N'], ['NC(=O)Cc1ccccc1', 'N#N']);
    expect([becomes(11), becomes(2)]).toEqual(['N(C)', 'C(C C)']);
    // a 13C stays itself
    mapped(['C=C[13CH2]OCc1ccccc1'], ['C=C[13CH2]C(O)c1ccccc1']);
    expect(becomes(2)).toBe('C(C C)');
    // both ends of a bis(diazo ketone)
    mapped(['[N-]=[N+]=CC(=O)CCCCC(=O)C=[N+]=[N-]', 'O', 'O'], ['OC(=O)CCCCCCC(=O)O', 'N#N', 'N#N']);
    expect([3, 9].map(becomes)).toEqual(['C(=O C O)', 'C(=O C O)']);
  }));

  it('puts the nitrogen on the carbon of the C=O in the Fischer indole synthesis', arial(() => {
    // Clayden, Greeves and Warren: the chapter on the synthesis of aromatic heterocycles: the Fischer indole synthesis. (Carbon 9 of the two starting materials is cyclohexanone's C=O)
    for (const ring of ['O=C1CCCCC1', 'O=C1CCCC1']) {
      expect(mapped(['NNc1ccccc1', ring], [ring.length > 9 ? 'C1CCc2[nH]c3ccccc3c2C1' : 'C1Cc2[nH]c3ccccc3c2C1', 'N', 'O']).unmatched).toBe(0);
      expect([ring, /N/.test(becomes(9))]).toEqual([ring, true]);
    }
    expect(mapped(['C1CCCCC1=NNc1ccccc1'], ['C1CCc2[nH]c3ccccc3c2C1', 'N']).unmatched).toBe(0);
    expect(/N/.test(becomes(5))).toBe(true);
    // (2-butanone's, which has the same groups on either side: 2,3-dimethylindole)
    mapped(['NNc1ccccc1', 'CCC(C)=O'], ['Cc1[nH]c2ccccc2c1C', 'N', 'O']);
    expect(/N/.test(becomes(10))).toBe(true);
    alike(13);
    // (a carbon that loses a halogen takes the N: the Hantzsch pyrrole synthesis, the same chapter)
    mapped(['O=CCCl', 'CC(N)=CC(=O)OCC'], ['CCOC(=O)c1cc[nH]c1C', 'O', 'Cl']);
    expect([/N/.test(becomes(1)), /N/.test(becomes(2))]).toEqual([false, true]);
  }));
});
