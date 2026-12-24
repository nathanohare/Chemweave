// @vitest-environment jsdom

// Ions with raised characters and typed charges in ChemDraw and Word files, a contracted AlCl3, figures flipped in Word on the
// command line, an oval with a damaged box, and text on a dark gradient (coordinators #2209). Structures are made up here in
// code; each charge and hydrogen count is the one the label says, so none needs a source.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { FIGURE_TOOLS } from '../src/cli/figure-tools';
import { countElectrons } from '../src/chem/electrons';
import { Doc, isMetalAtom, type Contents } from '../src/model';
import { metalZ } from '../src/chem/given-pairs';
import { compareDrawings, drawingObjects } from '../src/cli/compare';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { toMolfile } from '../src/chem/molfile';
import { selectedGroup } from '../src/chem/group-smiles';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { writeCml } from '../src/io/cml';
import { parseHtmlTable } from '../src/io/table-clip';
import { htmlToRich } from '../src/text/html';
import { describe as account, writeAll, writeDrawing, type Drawing } from '../src/cli/ops';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smiles = (molblock: string): string | null => {
  const m = RDKit.get_mol(molblock);
  try { return m?.get_smiles() ?? null; } finally { m?.delete(); }
};
const engine = (d: Doc) => smiles(toMolfile(d, [...d.atoms.keys()]).molblock);
const canon = (s: string) => smiles(s);

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : String(k).startsWith('create') ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
function editorOn(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

/** A label typed on its own, or on a carbon, as the editor types it. */
function typed(label: string, bonded = false): Doc {
  const d = new Doc();
  let id = 0;
  d.edit('p', () => { id = d.addAtom(50, 50, 6).id; if (bonded) d.addBond(d.addAtom(64.4, 50, 6).id, id, 1); });
  const ed = editorOn(d) as unknown as { applyLabel(id: number, label: string): void };
  d.edit('type', () => ed.applyLabel(id, label));
  return d;
}

describe('an ion typed with raised and lowered characters, in a ChemDraw XML file', () => {
  it.each([['Cl⁻', 17, 0, -1], ['Na⁺', 11, 0, 1], ['Ca²⁺', 20, 0, 2], ['NH₄⁺', 7, 4, 1], ['OH⁻', 8, 1, -1], ['H⁺', 1, 0, 1], ['O²⁻', 8, 0, -2], ['H₃O⁺', 8, 3, 1]] as const)('%s is that element with its charge, and opens as that ion', (label, z, h, charge) => {
    const d = typed(label), xml = writeCdxml(d);
    const n = /<n [^>]*>/.exec(xml)![0];
    expect(n).toContain(` Element="${z}" NumHydrogens="${h}" Charge="${charge}"`);
    expect(n).not.toContain('Unspecified');
    const back = readCdxml(xml).doc;
    expect(engine(back)).toBe(engine(d));
    expect([...back.atoms.values()].map((a) => [a.z, a.charge])).toEqual([[z, charge]]);
  });
  it('one with no hydrogens gains none when it is opened again', () => {
    for (const label of ['O⁻', 'S⁻']) {
      const d = typed(label);
      expect(engine(readCdxml(writeCdxml(d)).doc), label).toBe(canon(label === 'O⁻' ? '[O-]' : '[S-]'));
    }
  });
});

describe('a raised charge on an abbreviation', () => {
  // (Ar is an aryl group, tests/decisions/466-ar-is-aryl.test.ts; Ts, Np, Pr and Ac are abbreviations here too)
  it('makes no argon or tennessine of it, in either file', () => {
    for (const label of ['Ar⁺', 'Ts⁻', 'Np⁺', 'Pr⁺', 'Ac⁻', 'Cl²⁻']) {
      expect(writeCdxml(typed(label)), label).not.toMatch(/<n [^>]*Element="(?:17|18|59|89|93|117)"/);
      expect(writeCml(typed(label).contents() as Contents, 'g'), label).not.toContain('formalCharge');
    }
    expect(writeCdxml(typed('Pr³⁺'))).toMatch(/<n [^>]*Element="59" NumHydrogens="0" Charge="3"/);
  });
});

describe('a charge typed in a label, in the Chem4Word structure of a Word file', () => {
  const atom = (label: string, bonded = false) => /<cml:atom [^>]*>/.exec(writeCml(typed(label, bonded).contents() as Contents, 'g'))![0].replace(/ (?:id|x2|y2)="[^"]*"/g, '');
  it('is the atom\'s formalCharge', () => {
    for (const label of ['Cl−', 'Cl-', 'Cl⁻']) expect(atom(label), label).toBe('<cml:atom elementType="Cl" formalCharge="-1" hydrogenCount="0"/>');
    expect(atom('NH4+')).toBe('<cml:atom elementType="N" formalCharge="1" hydrogenCount="4"/>');
    expect(atom('Ca²⁺')).toBe('<cml:atom elementType="Ca" formalCharge="2"/>');
    expect(atom('O−', true)).toBe('<cml:atom elementType="O" formalCharge="-1" hydrogenCount="0"/>');
    // (an OH or NH2 on the rest with a −: an alkoxide and an amide)
    expect(atom('OH−', true)).toBe('<cml:atom elementType="O" formalCharge="-1" hydrogenCount="0"/>');
    expect(atom('NH2−', true)).toBe('<cml:atom elementType="N" formalCharge="-1" hydrogenCount="1"/>');
    for (const bonded of [false, true]) expect(atom('NH3+', bonded)).toBe('<cml:atom elementType="N" formalCharge="1" hydrogenCount="3"/>');
  });
  it('stays in the label of a group, and an atom with none has none', () => {
    // (nor a methyl's, a D's with its mass, or a Cl2−, which is no one atom)
    for (const label of ['Me−', 'D+', 'T+', 'Cl2−', 'H2+', 'Ph+']) expect(atom(label), label).not.toContain('formalCharge');
    expect(atom('BF4−')).toBe('<cml:atom elementType="BF4−"/>');
    expect(atom('NH2', true)).toBe('<cml:atom elementType="N" hydrogenCount="2"/>');
  });
});

describe('Contract Label on a Lewis acid on its donor', () => {
  /** An ether's oxygen on MCl3 (M aluminum or gallium), its four atoms contracted to `name`. */
  const contracted = (z: number, name: string): Doc => {
    const d = new Doc(), ids: number[] = [];
    d.edit('p', () => {
      const m = d.addAtom(0, 0, z).id, o = d.addAtom(-14, 0, 8).id;
      ids.push(m);
      d.addBond(o, m, 1);
      for (const y of [10, -10]) d.addBond(o, d.addAtom(-20, y, 6).id, 1);
      for (const [x, y] of [[14, 10], [14, -10], [0, 14]]) { const cl = d.addAtom(x, y, 17).id; d.addBond(m, cl, 1); ids.push(cl); }
    });
    expect(selectedGroup(d, ids)).not.toHaveProperty('error');
    const ed = editorOn(d);
    ed.sel.atoms = new Set(ids);
    expect(ed.contractLabel(name)).toBeNull();
    expect(d.atoms.size).toBe(4);
    return d;
  };
  it('keeps the structure readable, whatever the label is called', () => {
    // (the ate form the engine reads an ether's adduct in, O⁺–Al⁻)
    for (const [z, name] of [[13, 'AlCl3'], [13, 'LewisAcid'], [31, 'GaCl3']] as const) expect(engine(contracted(z, name)), name).toBe(canon(`C[O+](C)[${z === 13 ? 'Al' : 'Ga'}-](Cl)(Cl)Cl`));
  });
});

describe('a contracted group with a metal in it', () => {
  const atomOf = (label: string, group: string) => { const d = new Doc(); let id = 0; d.edit('p', () => { id = d.addAtom(0, 0, 6).id; d.updateAtom(id, { label, group }); }); return d.atoms.get(id)!; };
  it('is a metal by the atom it is bonded by, and by its name as before', () => {
    for (const [label, group, z] of [['PdCl2', 'Cl[Pd]Cl', 46], ['LiNMe2', 'N(C)(C)[Li]', 3], ['Lewis', '[Al](Cl)(Cl)Cl', 13]] as const) {
      expect(isMetalAtom(atomOf(label, group)), label).toBe(true);
      expect(metalZ(atomOf(label, group)), label).toBe(z);
    }
    expect(isMetalAtom(atomOf('Lewis', 'CC'))).toBe(false);
  });
  it('gets no electron count from its name, which need not say what is on the metal', () => {
    const d = new Doc();
    let pd = 0;
    d.edit('p', () => {
      pd = d.addAtom(0, 0, 46).id;
      const c = d.addAtom(-14, 0, 6).id, br = d.addAtom(14, 0, 35).id;
      d.addBond(c, pd, 1); d.addBond(pd, br, 1);
    });
    const ed = editorOn(d);
    ed.sel.atoms = new Set([pd, [...d.atoms.values()].find((a) => a.z === 35)!.id]);
    expect(countElectrons(d, pd)).toHaveLength(1);
    expect(ed.contractLabel('PdL2')).toBeNull();
    expect(countElectrons(d, [...d.atoms.keys()][0])).toEqual([]);
    // (a file's contracted group whose name is not among the abbreviations)
    const f = new Doc();
    let own = 0;
    f.edit('p', () => { own = f.addAtom(0, 0, 6).id; f.updateAtom(own, { label: 'PdCl2', group: 'Cl[Pd]Cl' }); f.addBond(own, f.addAtom(14, 0, 15).id, 1); });
    expect(countElectrons(f, own)).toEqual([]);
  });
});

describe('a figure flipped in Word, written by the command line', () => {
  /** Bromochlorofluoromethane, its fluorine on a wedge. */
  const chiral = (): Doc => {
    const d = new Doc();
    d.edit('p', () => { const c = d.addAtom(0, 0).id; for (const [x, y, z, w] of [[20, 0, 9, 'wedge'], [-10, 17, 17, 'solid'], [-10, -17, 35, 'solid']] as const) d.addBond(c, d.addAtom(x, y, z).id, 1, w); });
    return d;
  };
  const of = (t: Drawing['figureTransform']): Drawing => ({ name: 'a', doc: chiral(), ...(t ? { figureTransform: t } : {}) });
  // (no source needed: the two enantiomers' SMILES differ in @ and @@ alone, OpenSMILES section 3.8)
  const other = (s: string) => (s.includes('@@') ? s.replace('@@', '@') : s.replace('@', '@@'));
  const read = async (d: Drawing) => (await account(d)).structures[0].smiles!;
  it('is the enantiomer Word shows, in files and in what is said of it', async () => {
    const plain = await read(of(undefined));
    expect(plain).toMatch(/@/);
    const mol = async (d: Drawing) => smiles(String((await writeDrawing(d, 'mol')).data))!;
    const drawn = await mol(of(undefined));
    for (const flip of [{ flipH: true }, { flipV: true }, { flipV: true, rot: 90 }]) {
      expect(await read(of(flip)), JSON.stringify(flip)).toBe(other(plain));
      expect(await mol(of(flip))).toBe(other(drawn));
      expect(String((await writeAll([of(flip), of(flip)], 'smi')).data)).toContain(other(plain));
      expect(engine(readCdxml(String((await writeDrawing(of(flip), 'cdxml')).data)).doc)).toBe(other(drawn));
    }
    expect(await read(of({ flipH: true, flipV: true }))).toBe(plain);
  });
  it('is the same to the tools that list and compare objects', async () => {
    for (const flip of [{ flipH: true }, { flipV: true }]) {
      const d = of(flip), shown = (await account(d)).structures[0].smiles;
      expect(JSON.stringify(await drawingObjects(d))).toContain(`"smiles":${JSON.stringify(shown)}`);
      const doc = readCdxml(String((await writeDrawing(d, 'cdxml')).data)).doc;
      const { rows } = await compareDrawings(d, { name: 'b', doc });
      expect(rows.flatMap((x) => x.reasons ?? []).filter((x) => !x.startsWith('figureRotation'))).toEqual([]);
    }
  });
  it('keeps its turn under a full one', async () => {
    expect(JSON.stringify(await drawingObjects(of({ flipV: true, rot: 270 })))).toContain('"figureRotation":90');
  });
  it('is turned over without what is added to it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'flip-')), from = join(dir, 'a.docx'), to = join(dir, 'b.cdxml');
    try {
      const parts = unzipSync((await writeDrawing(of(undefined), 'docx')).data as Uint8Array), main = 'word/document.xml';
      const xml = strFromU8(parts[main]);
      expect(xml).toContain('<a:xfrm>');
      writeFileSync(from, zipSync({ ...parts, [main]: strToU8(xml.replaceAll('<a:xfrm>', '<a:xfrm flipH="1">')) }));
      await FIGURE_TOOLS.find((t) => t.name === 'add_figure')!.run({ type: 'energy', input: from, output: to, preview: false, settings: {} });
      const { doc } = readCdxml(readFileSync(to, 'utf8'));
      const xs = [...doc.atoms.values()].map((a) => a.x), shapes = [...doc.shapes.values()];
      expect(shapes.length).toBeGreaterThan(0);
      expect(engine(doc)).toBe(other(await engine(chiral())!));
      expect(Math.min(...shapes.map((x) => x.x1))).toBeGreaterThan(Math.min(...xs));
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('says only what it still leaves out', async () => {
    const notes = async (t: Drawing['figureTransform']) => (await writeDrawing(of(t), 'mol')).notes;
    expect(await notes({ flipH: true })).toEqual([]);
    expect((await notes({ flipV: true })).join()).toContain('rotated by 180°');
    expect((await notes({ flipH: true, scale: 0.5 })).join()).toContain('scaled to 50%; it is written here without that');
  });
});

describe('an oval with a damaged box in a ChemDraw file', () => {
  const file = (box: string) => `<?xml version="1.0"?><CDXML><page id="1"><graphic id="5" GraphicType="Oval" BoundingBox="${box}" Center3D="100 100 0" MajorAxisEnd3D="130 100 0" MinorAxisEnd3D="100 120 0"/></page></CDXML>`;
  it('is saved with a sound one', () => {
    for (const box of ['nan nan 100 100', '1e30 a 3 4', '1e30 100 100 100', '130 100', '']) expect(writeCdxml(readCdxml(file(box)).doc), box).toContain('BoundingBox="70.00 80.00 130.00 120.00"');
    expect(writeCdxml(readCdxml(file('130 100 100 100')).doc)).toContain('BoundingBox="130 100 100 100"');
  });
});

describe('pale text on a dark gradient, pasted', () => {
  const cell = (style: string) => `<table><tr><td style="${style}"><span style="color:#ffffff">Yield</span></td></tr></table>`;
  const color = (style: string) => htmlToRich(`<p>Before</p>${cell(style)}`)!.runs.find((r) => r.text.includes('Yield'))!.color;
  it('takes the usual color', () => {
    for (const style of ['background-image:linear-gradient(#1f3864,#203864)', 'background:linear-gradient(90deg,#000000,#ffffff)', 'background:linear-gradient(#000,#fff)']) expect(color(style), style).toBeUndefined();
    expect(JSON.stringify(parseHtmlTable(cell('background-image:linear-gradient(#1f3864,#203864)')))).not.toContain('#ffffff');
  });
  it('keeps its color on a pale one, or a picture', () => {
    for (const style of ['background-image:linear-gradient(#fff,#eee)', 'background-image:url(x.png)']) expect(color(style), style).toBe('#ffffff');
  });
});
