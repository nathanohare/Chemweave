// @vitest-environment jsdom
//
// CML, Marvin, RXN and molfiles read and written (coordinators issue 2577).
// Conventions: BIOVIA CTfile Formats 2020 (molfile, RXN file, superatom S-groups, atom lists and
// query bonds); the CML schema (xml-cml.org: x3, y3 and z3, and a bond's order); ChemAxon's Marvin
// Documents format (sgroupRef, sgroupAttachmentPoint, mrvMap).
// L-alanine: PubChem CID 5950, isomeric SMILES C[C@@H](C(=O)O)N.
// Ac is acetyl, COCH3, and Pr propyl, C3H7 (IUPAC Recommendations 2013, P-65.1.7.2 and P-29.3).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { respond } from '../src/worker/chem-respond';
import { flattenScene, molfileToSave, queryNotes, readScene, sceneToDoc, type FScene } from '../src/io/chem-formats';
import { readBatchFile } from '../src/io/batch-convert';
import { readCml, writeCml } from '../src/io/cml';
import { flatten3D } from '../src/io/molfile-3d';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { newDocument } from '../src/document/document';
import { Doc, type Contents } from '../src/model';

// (S)-alanine with its centre at the origin and its H pointing away (-z): seen from +z, N, COOH,
// CH3 run counterclockwise, which is S (CIP). No wedges: the configuration is only in z.
const PLACES: [number, number, number, string][] = [[0, 0, 0, 'C'], [0, 0, -1.09, 'H'], [0, 1.45, 0.5, 'N'], [-1.3, -0.75, 0.5, 'C'], [-2.5, -0.3, 0.6, 'O'], [-1.2, -2.0, 0.4, 'O'], [1.3, -0.75, 0.5, 'C']];
const BONDS: [number, number, number][] = [[1, 2, 1], [1, 3, 1], [1, 4, 1], [4, 5, 2], [4, 6, 1], [1, 7, 1]];
const f10 = (v: number) => v.toFixed(4).padStart(10), i3 = (n: number) => String(n).padStart(3);
const mol = (dx: number) => ['alanine', '  test              3D', '', '  7  6  0  0  0  0  0  0  0  0999 V2000',
  ...PLACES.map(([x, y, z, s]) => `${f10(x + dx)}${f10(y)}${f10(z)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
  ...BONDS.map(([a, b, o]) => `${i3(a)}${i3(b)}${i3(o)}  0`), 'M  END'].join('\n');
const ctab = (dx: number) => ['M  V30 BEGIN CTAB', 'M  V30 COUNTS 7 6 0 0 0', 'M  V30 BEGIN ATOM',
  ...PLACES.map(([x, y, z, s], k) => `M  V30 ${k + 1} ${s} ${x + dx} ${y} ${z} 0`), 'M  V30 END ATOM', 'M  V30 BEGIN BOND',
  ...BONDS.map(([a, b, o], k) => `M  V30 ${k + 1} ${o} ${a} ${b}`), 'M  V30 END BOND', 'M  V30 END CTAB'].join('\n');
const RXN = ['$RXN', '', '  test', '', '  1  1', '$MOL', mol(0), '$MOL', mol(12), ''].join('\n');
const RXN3 = ['$RXN V3000', '', '  test', '', 'M  V30 COUNTS 1 1', 'M  V30 BEGIN REACTANT', ctab(0), 'M  V30 END REACTANT', 'M  V30 BEGIN PRODUCT', ctab(12), 'M  V30 END PRODUCT', 'M  END', ''].join('\n');
const inner = `<atomArray>${PLACES.map(([x, y, z, s], k) => `<atom id="a${k + 1}" elementType="${s}" x3="${x}" y3="${y}" z3="${z}"/>`).join('')}</atomArray><bondArray>${BONDS.map(([a, b, o]) => `<bond atomRefs2="a${a} a${b}" order="${o}"/>`).join('')}</bondArray>`;
const CML = `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1">${inner}</molecule></cml>`;
const MRV = `<cml><MDocument><MChemicalStruct><molecule molID="m1">${inner}</molecule></MChemicalStruct></MDocument></cml>`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
const canon = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };
const smilesOf = (doc: Doc) => canon(canon(molfileToSave(doc, [...doc.atoms.keys()]).molblock));
const flatten = async (molblock: string) => (respond(RDKit, { type: 'flatten3D', id: 1, molblock } as never) as { molblock?: string | null }).molblock ?? null;

beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

describe('3-D structures of RXN, CML and Marvin files', () => {
  const L = 'C[C@@H](C(=O)O)N';
  it('keep their configuration in Batch Convert', async () => {
    const deps = { style: new Doc().style, smilesToMol: async () => null, molToSmiles: async () => null, flatten3D: flatten };
    for (const [file, text, n] of [['l.rxn', RXN, 2], ['l3.rxn', RXN3, 2], ['l.cml', CML, 1], ['l.mrv', MRV, 1]] as const) {
      const { items, flatFailed } = await readBatchFile(file, new TextEncoder().encode(text), deps as never);
      expect([file, smilesOf(items[0].doc), flatFailed]).toEqual([file, canon(Array<string>(n).fill(L).join('.')), 0]);
    }
  });
  it('keep their configuration when the file is opened, and one the engine cannot lay out is said', async () => {
    const said: string[] = [];
    const open = async (name: string, text: string, engine: (m: string) => Promise<string | null>) => {
      const hooks: WorkspaceHooks = {
        leave: () => {}, enter: () => {}, changed: () => {}, flash: (t: string) => { said.push(t); },
        pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
        measure: (t: string, s: number) => t.length * s * 0.5,
        sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
        documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
        flattenMolfile: (m) => flatten3D(m, { flatten3D: engine }),
      };
      const ws = new Workspace(new Doc(), hooks);
      expect(await ws.openBytes(new TextEncoder().encode(text), name, { kind: 'none' })).toBe(true);
      return ws.host;
    };
    expect(smilesOf(await open('l.cml', CML, flatten))).toBe(canon(L));
    const step = await open('l.rxn', RXN, flatten);
    expect(smilesOf(step)).toBe(canon(`${L}.${L}`));
    // (the starting material left of the product, as in the file)
    expect(step.arrows.size).toBe(1);
    expect(said.filter((t) => /laid out flat/.test(t))).toEqual([]);
    await open('l.mrv', MRV, async () => null);
    // (in the one message, which also says what was read)
    expect(said.filter((t) => /laid out flat/.test(t))).toHaveLength(1);
    expect(said[said.length - 1]).toMatch(/Opened l\.mrv.*laid out flat/);
  });
  const flat = async (text: string) => {
    const f = await flattenScene(readScene('cml', text)!, (m) => flatten3D(m, { flatten3D: flatten }));
    return { failed: f.failed, doc: sceneToDoc(f.scene, new Doc().style).doc };
  };
  it('are not turned into their mirror image where the file names Chem4Word', async () => {
    const c4w = 'xmlns:c4w="http://www.chem4word.com/cml"', far = inner.replace(/x3="([^"]+)"/g, (_, x: string) => `x3="${Number(x) + 12}"`).replace(/([" ])a(?=\d)/g, '$1b');
    expect(smilesOf((await flat(CML.replace('<cml ', `<cml ${c4w} `))).doc)).toBe(canon(L));
    expect(smilesOf((await flat(CML.replace('<molecule id="m1">', `<molecule id="m0" ${c4w}>${inner}</molecule><molecule id="m1">`).replace(`<molecule id="m1">${inner}`, `<molecule id="m1">${far}`))).doc)).toBe(canon(`${L}.${L}`));
  });
  it('get room beside one another, at the size of the flat ones', async () => {
    // (hexane along the line of sight, a point on the page, 2 units left of flat methanol)
    const chain = `<atomArray>${[0, 1, 2, 3, 4, 5].map((k) => `<atom id="c${k}" elementType="C" x3="${k % 2 ? 0.8 : 0}" y3="0" z3="${k * 1.25}"/>`).join('')}</atomArray><bondArray>${[0, 1, 2, 3, 4].map((k) => `<bond atomRefs2="c${k} c${k + 1}" order="1"/>`).join('')}</bondArray>`;
    const methanol = '<molecule id="m2"><atomArray><atom id="o1" elementType="C" x2="2.5" y2="0"/><atom id="o2" elementType="O" x2="4.5" y2="0"/></atomArray><bondArray><bond atomRefs2="o1 o2" order="1"/></bondArray></molecule>';
    const { doc } = await flat(`<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1">${chain}</molecule>${methanol}</cml>`);
    const length = (b: { a1: number; a2: number }) => { const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!; return Math.hypot(p.x - q.x, p.y - q.y); };
    for (const b of doc.bonds.values()) expect(length(b)).toBeCloseTo(doc.style.bondLength, 1);
    const all = [...doc.atoms.values()], o = all.find((a) => a.z === 8)!, x = all.filter((a) => a.id < o.id - 1).map((a) => a.x);
    expect(x).toHaveLength(6);
    expect(Math.min(...all.filter((a) => a.id >= o.id - 1).map((a) => a.x)) - Math.max(...x)).toBeGreaterThan(doc.style.bondLength / 2);
  });
  it('with a partial bond stay as they are and are said, not given a full bond', async () => {
    const { failed, doc } = await flat(CML.replace('atomRefs2="a1 a7" order="1"', 'atomRefs2="a1 a7" order="partial01"'));
    expect([failed, [...doc.bonds.values()].filter((b) => b.order === 0.5).length]).toEqual([1, 1]);
  });
  // (2 units a bond, so a flattened one is told by its size: the engine's bonds are 1.5)
  const scene = (body: string, solid = async (m: string) => flatten3D(m, { flatten3D: flatten })) => flattenScene(readScene('mrv', `<cml><MDocument><MChemicalStruct>${body}</MChemicalStruct></MDocument></cml>`)!, solid);
  const zigzag = (ids: string, z: (k: number) => number, x0 = 0) => `<atomArray>${[...ids].map((id, k) => `<atom id="${id}" elementType="C" x3="${x0 + k * 1.3}" y3="${k % 2 ? 0.75 : 0}" z3="${z(k)}"/>`).join('')}</atomArray><bondArray>${[...ids].slice(1).map((id, k) => `<bond atomRefs2="${ids[k]} ${id}" order="1"/>`).join('')}</bondArray>`;
  it('keep a repeat group with its brackets, and say so', async () => {
    const f = await scene(`<molecule molID="m1">${zigzag('abcd', (k) => k * 0.4)}<molecule id="sg1" role="SruSgroup" title="n" connect="ht" atomRefs="b c"/></molecule>`);
    expect([f.failed, f.scene.mols[0].repeats?.map((r) => r.label)]).toEqual([1, ['n']]);
  });
  it('move a repeat group beside them with its brackets', async () => {
    const flatPart = `<molecule molID="m2"><atomArray>${[0, 1, 2, 3].map((k) => `<atom id="p${k}" elementType="C" x2="${3 + k * 1.3}" y2="${k % 2 ? 0.75 : 0}"/>`).join('')}</atomArray><bondArray>${[1, 2, 3].map((k) => `<bond atomRefs2="p${k - 1} p${k}" order="1"/>`).join('')}</bondArray><molecule id="sg1" role="SruSgroup" title="n" connect="ht" atomRefs="p1 p2"/></molecule>`;
    // (hexane along the line of sight is as wide as a flat one only when it is laid out)
    const deep = `<molecule molID="m1"><atomArray>${[...'abcdef'].map((id, k) => `<atom id="${id}" elementType="C" x3="${k % 2 ? 1.8 : 1}" y3="0" z3="${k * 1.25}"/>`).join('')}</atomArray><bondArray>${[...'bcdef'].map((id, k) => `<bond atomRefs2="${'abcdef'[k]} ${id}" order="1"/>`).join('')}</bondArray></molecule>`;
    const was = readScene('mrv', `<cml><MDocument><MChemicalStruct>${deep}${flatPart}</MChemicalStruct></MDocument></cml>`)!.mols[1], now = (await scene(deep + flatPart)).scene.mols[1];
    const by = now.atoms[0].x - was.atoms[0].x;
    expect(by).toBeGreaterThan(0.5);
    now.repeats![0].brackets.forEach((b, k) => { expect(b[0] - was.repeats![0].brackets[k][0]).toBeCloseTo(by, 6); expect(b[2] - was.repeats![0].brackets[k][2]).toBeCloseTo(by, 6); });
  });
  it('are laid out also when they are shallow or hold a contracted group, and flat ones give the size', async () => {
    const asked: string[] = [];
    const seen = async (m: string) => { asked.push(m); return flatten3D(m, { flatten3D: flatten }); };
    expect((await scene(`<molecule molID="m1">${zigzag('abcd', (k) => k * 0.05)}</molecule>`, seen)).failed).toBe(0);
    expect([asked.length, asked[0].split('\n')[1].slice(20, 22)]).toEqual([1, '3D']);
    // (another program's isopropyl under a name of its own: written out as its atoms)
    const group = (z: string) => `<molecule molID="m1"><atomArray><atom id="a1" elementType="O" x3="0" y3="0" z3="0"/><atom id="a2" elementType="R" x3="1.2" y3="0.6" z3="0.5" sgroupRef="sg1"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/></bondArray>`
      + `<molecule id="sg1" role="SuperatomSgroup" title="Tail"><atomArray><atom id="a3" elementType="C" ${z}3="1.2" y3="0.6" ${z === 'x' ? 'z3="2" ' : 'y2="0.6" '}sgroupAttachmentPoint="1"/><atom id="a4" elementType="C" ${z}3="2.4" y3="0" ${z === 'x' ? 'z3="2.6" ' : 'y2="0" '}/></atomArray><bondArray><bond atomRefs2="a3 a4" order="1"/></bondArray></molecule></molecule>`;
    expect(readScene('mrv', `<cml><MDocument><MChemicalStruct>${group('x')}</MChemicalStruct></MDocument></cml>`)!.mols[0].depths?.map((d) => Math.round(d * 10) / 10)).toEqual([0, 0.5, 1.1]);
    expect((await scene(group('x').replace(/x3="(1.2|2.4)" y3="(0.6|0)" z3="2(.6)?"/g, 'x2="$1" y2="$2"'))).failed).toBe(1);
    // (a flat molecule given with z of 0 is the size the others are laid out at)
    const both = await scene(`<molecule molID="m1">${zigzag('abcd', (k) => k * 0.9)}</molecule><molecule molID="m2"><atomArray><atom id="p" elementType="C" x3="20" y3="0" z3="0"/><atom id="q" elementType="O" x3="23" y3="0" z3="0"/></atomArray><bondArray><bond atomRefs2="p q" order="1"/></bondArray></molecule>`);
    const [p, q] = both.scene.mols[0].atoms;
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(3, 1);
  });
  it('are counted one by one in Batch Convert, also in a reaction named .mol', async () => {
    const deps = { style: new Doc().style, smilesToMol: async () => null, molToSmiles: async () => null, flatten3D: async () => null };
    for (const name of ['l.rxn', 'l.mol']) expect([name, (await readBatchFile(name, new TextEncoder().encode(RXN), deps as never)).flatFailed]).toEqual([name, 2]);
  });
  it('leave a flat molecule as it is drawn', async () => {
    const flat = RXN.replace(/^( +-?\d+\.\d{4} +-?\d+\.\d{4}) +-?\d+\.\d{4}/gm, '$1    0.0000');
    const deps = { style: new Doc().style, smilesToMol: async () => null, molToSmiles: async () => null, flatten3D: async () => { throw new Error('asked'); } };
    const { items, flatFailed } = await readBatchFile('l.rxn', new TextEncoder().encode(flat), deps as never);
    expect([items[0].doc.atoms.size, flatFailed]).toEqual([14, 0]);
  });
});

const contents = (atoms: object[], bonds: object[]) => ({
  atoms: atoms.map((a, k) => ({ id: k + 1, z: 6, label: null, charge: 0, isotope: 0, just: 'auto', ...a })),
  bonds: bonds.map((b, k) => ({ id: k + 1, order: 1, display: 'solid', dpos: 'auto', ...b })), captions: [], arrows: [], shapes: [],
} as unknown as Contents);

describe('Chem4Word structures in Word files', () => {
  it('an acetyl or propyl label is no actinium or praseodymium', () => {
    for (const [label, type] of [['Ac', 'COCH3'], ['Pr', 'CH2CH2CH3']]) {
      const cml = writeCml(contents([{ x: 0, y: 0 }, { x: 14, y: 0, z: 8 }, { x: 28, y: 0, label }], [{ a1: 1, a2: 2 }, { a1: 2, a2: 3 }]), 'g');
      expect(cml).toContain(`elementType="${type}"`);
      expect(cml).not.toContain(`elementType="${label}"`);
      const back = readCml(cml)!.atoms[2];
      expect([back.z, back.label]).toEqual([6, label]);
      // (File ▸ Open of the same CML)
      const opened = [...sceneToDoc(readScene('cml', cml)!, new Doc().style).doc.atoms.values()];
      expect(opened.some((a) => a.label === label && a.z === 6)).toBe(true);
    }
  });
  it('the element itself stays the element', () => {
    const cml = writeCml(contents([{ x: 0, y: 0, z: 59 }], []), 'g');
    expect(cml).toContain('elementType="Pr"');
    expect(readCml(cml)!.atoms[0].z).toBe(59);
  });
  // 4- and 5-methylimidazole are tautomers: PubChem CID 13195, 4-methyl-1H-imidazole
  const imidazole = (nh: number) => {
    const at = (k: number, r = 14) => ({ x: r * Math.cos((k * 72 * Math.PI) / 180), y: r * Math.sin((k * 72 * Math.PI) / 180) });
    const n = (k: number) => ({ ...at(k), z: 7, ...(k === nh ? { label: 'NH' } : {}) });
    return contents([n(0), at(1), n(2), at(3), at(4), at(3, 28)], [0, 1, 2, 3, 4].map((k) => ({ a1: k + 1, a2: ((k + 1) % 5) + 1, order: 1.5 })).concat([{ a1: 4, a2: 6, order: 1 }]));
  };
  it('a metal ion typed as Ac, Pr or Np with its charge beside it is the ion', () => {
    for (const label of ['Ac', 'Pr', 'Np']) {
      const cml = writeCml(contents([{ x: 0, y: 0, label, charge: 3 }], []), 'g');
      expect([label, cml.includes(`elementType="${label}"`), cml.includes('c4w:label')]).toEqual([label, true, false]);
    }
  });
  it('a chlorine typed on a carbon is still chlorine', () => {
    expect(writeCml(contents([{ x: 0, y: 0 }, { x: 14, y: 0, label: 'Cl' }], [{ a1: 1, a2: 2 }]), 'g')).toContain('elementType="Cl"');
  });
  it('an aromatic structure left as it was keeps its name', () => {
    const name = '<cml:name id="m1.n1" dictRef="chem4word:Synonym">kept</cml:name><cml:atomArray>';
    // (with no counts in the file, a pyridinium's, and a hydrogen drawn on the nitrogen)
    const plain = imidazole(0), cation = imidazole(0), drawn = imidazole(9);
    Object.assign(cation.atoms[0], { charge: 1 });
    drawn.atoms.push({ ...drawn.atoms[0], id: 7, z: 1, x: 28, y: 0 }); drawn.bonds.push({ ...drawn.bonds[5], id: 7, a1: 1, a2: 7 });
    for (const [c, edit] of [[plain, (t: string) => t.replace(/ hydrogenCount="\d+"/g, '')], [cation, (t: string) => t], [drawn, (t: string) => t.replace(/(elementType="N"[^>]*?)( hydrogenCount="\d+")?\/>/, '$1 hydrogenCount="1"/>')]] as const) {
      expect(writeCml(c, 'g', edit(writeCml(c, 'g')).replace('<cml:atomArray>', name))).toContain('>kept<');
    }
    // (spinMultiplicity 1 on every atom, as another program writes it, is no radical)
    const single = writeCml(plain, 'g').replace(/ hydrogenCount="\d+"/g, '').replace(/<cml:atom /g, '<cml:atom spinMultiplicity="1" ');
    expect(writeCml(plain, 'g', single.replace('<cml:atomArray>', name))).toContain('>kept<');
    const aryl = (label: string) => contents([{ x: 0, y: 0 }, { x: 14, y: 0, label }], [{ a1: 1, a2: 2 }]);
    expect(writeCml({ ...aryl('Ar'), atoms: [{ ...aryl('Ar').atoms[1], label: null, z: 18 }], bonds: [] }, 'g', writeCml({ ...aryl('Ar'), atoms: [aryl('Ar').atoms[1]], bonds: [] }, 'g').replace('<cml:atomArray>', name))).not.toContain('>kept<');
    expect(writeCml(aryl('R'), 'g', writeCml(aryl('Ar'), 'g').replace('<cml:atomArray>', name))).not.toContain('>kept<');
  });
  it('another tautomer of an aromatic ring does not keep the name', () => {
    const named = writeCml(imidazole(0), 'g').replace('<cml:atomArray>', '<cml:name id="m1.n1" dictRef="chem4word:Synonym">4-methyl-1H-imidazole</cml:name><cml:atomArray>');
    expect(writeCml(imidazole(0), 'g', named)).toContain('4-methyl-1H-imidazole');
    expect(writeCml(imidazole(2), 'g', named)).not.toContain('4-methyl-1H-imidazole');
  });
});

describe('CML and Marvin files opened', () => {
  it('a bond order written 2.0 or 3.0 is a double or triple bond', () => {
    const orders = ['1.0', '2.0', '3.0', '2', 'D', '1.50', 'partial12', 'partial23'].map((o) => {
      const s = readScene('cml', `<cml xmlns="http://www.xml-cml.org/schema"><molecule><atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1" y2="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="${o}"/></bondArray></molecule></cml>`)!;
      return s.mols[0].bonds[0].order;
    });
    expect(orders).toEqual([1, 2, 3, 2, 2, 1.5, 1.5, 2]);
  });
  it('a contracted Marvin group with a bond at each end says that its isotopes and map numbers are left out', () => {
    const file = (more: string) => `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray><atom id="a1" elementType="N" x2="0" y2="0"/><atom id="a2" elementType="R" x2="1.5" y2="0" sgroupRef="sg1"/><atom id="a3" elementType="O" x2="3" y2="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/><bond atomRefs2="a2 a3" order="1"/></bondArray>`
      + `<molecule id="sg1" role="SuperatomSgroup" title="CH2CH2"><atomArray><atom id="a4" elementType="C" x2="1" y2="0" sgroupAttachmentPoint="1"${more}/><atom id="a5" elementType="C" x2="2" y2="0" sgroupAttachmentPoint="2"/></atomArray><bondArray><bond atomRefs2="a4 a5" order="1"/></bondArray></molecule></molecule></MChemicalStruct></MDocument></cml>`;
    expect(queryNotes(readScene('mrv', file(''))!)).toEqual([]);
    for (const more of [' isotope="13"', ' mrvMap="4"', ' spinMultiplicity="2"']) expect(queryNotes(readScene('mrv', file(more))!).join()).toMatch(/1 contracted group .*isotopes/);
  });
  it('a group with a bond at each end that holds a query stays drawn out, and the query is said', () => {
    const file = (atom: string, order: number, props: string[]) => ['', '  test              2D', '', '  4  3  0  0  0  0  0  0  0  0999 V2000',
      ...['N', atom, 'C', 'O'].map((s, k) => `${f10(k * 1.5)}${f10(0)}${f10(0)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
      '  1  2  1  0', `  2  3${i3(order)}  0`, '  3  4  1  0', ...props,
      'M  STY  1   1 SUP', 'M  SAL   1  2   2   3', 'M  SBL   1  2   1   3', 'M  SMT   1 CH2CH2', 'M  END', ''].join('\n');
    expect(readScene('mol', file('C', 1, []))!.mols[0].atoms).toHaveLength(3);
    for (const [a, o, p] of [['L', 1, ['M  ALS   2  2 F C   N   ']], ['C', 8, []], ['C', 1, ['M  RBC  1   2   2']]] as const) {
      const s = readScene('mol', file(a, o, [...p]))!;
      expect([p, o, s.mols[0].atoms.length]).toEqual([p, o, 4]);
      expect(queryNotes(s)).toHaveLength(1);
    }
  });
  it('a damaged 3-D file with many crossed double bonds is opened in good time', async () => {
    // 1,500 atoms with thirty bonds each to others far along, and each with two more at the end of a crossed double bond, which is in no ring
    const core = 1500, atoms = Array.from({ length: core * 3 }, (_, i) => ({ sym: 'C', x: i, y: i % 7 })), bonds = [];
    for (let i = 0; i < core; i++) {
      for (let k = 1; k <= 15; k++) bonds.push({ a: i, b: (i + k * k * 37) % core, order: 1 });
      for (let k = 0; k < 2; k++) bonds.push({ a: core + i * 2 + k, b: i, order: 2, stereo: 'wavy' });
    }
    const scene = { mols: [{ atoms, bonds, depths: atoms.map((_, i) => i % 5) }], arrows: [], pluses: [], texts: [] } as never as FScene;
    const from = performance.now();
    await flattenScene(scene, async (molblock) => ({ molblock, flattened: false, failed: true }) as never);
    expect(performance.now() - from).toBeLessThan(12_000); // budget: about 1 s here, and 17 s without the limit
  }, 200_000);
});
