// @vitest-environment jsdom
//
// Haworth sugars read with their own configuration (coordinators #1919): a group's side of the ring
// gives it, and the bold front edge only marks the near side of the ring (IUPAC Nomenclature of
// Carbohydrates, 2-Carb-5.4, Pure Appl. Chem. 1996, 68, 1919; Graphical Representation of
// Stereochemical Configuration, ST-1.9, Pure Appl. Chem. 2006, 78, 1897).
//
// Sources of the structures expected: each compound's IUPAC name (2-Carb rules) read by OPSIN, a
// separate program (J. Chem. Inf. Model. 2011, 51, 739), never this one's reading; and β-D-glucopyranose
// as PubChem CID 64689 lists it. Every drawing is built here.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Doc, type BondDisplay } from '../src/model';
import { TEMPLATES, freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile, molfileToSave, readScene, sceneToDoc, writeCmlFile, writeKetFile, writeMrvFile } from '../src/io/chem-formats';
import { LiveStereo } from '../src/chem/live-stereo';
import { stereoTags } from '../src/chem/stereo';
import { cleanUpOptions } from '../src/chem/cleanup';
import { addExplicitHydrogens, toggleExplicitHydrogens } from '../src/chem/hydrogens';
import { Editor } from '../src/editor/editor';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { placeView, redrawWedges } from '../src/chem/place3d';
import { buildModel } from '../src/chem/model3d-build';
import { haworthRings } from '../src/chem/haworth';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { prepareTurn, sheetTurn, structuresOf, type PerspectiveHost } from '../src/editor/perspective';
import { Resources } from 'openchemlib';
import { buildPose } from '../src/chem/pose3d';
import type { M3 } from '../src/chem/perspective';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore (the vendored OPSIN has no types of its own here)
import { load, parse } from '../src/vendor/opsin/opsin.js';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  if (typeof Resources.registerFromNodejs === 'function') Resources.registerFromNodejs();
  const b = gunzipSync(readFileSync('public/opsin/opsin-data.dat'));
  load(new Int8Array(b.buffer, b.byteOffset, b.length));
}, 60000);

/** The SMILES of a structure, its drawn hydrogens left out. */
const canon = (s: string): string => {
  const m = RDKit.get_mol(s);
  if (!m) throw new Error(`not read: ${s}`);
  // (by its SMILES: taken off a drawing, the wedges would be drawn again)
  const smiles = m.get_smiles(), q = RDKit.get_mol(smiles), h = RDKit.get_mol(q.remove_hs());
  try { return h.get_smiles(); } finally { for (const x of [m, q, h]) x.delete(); }
};
const named = (name: string): string => canon(((JSON.parse(parse(name)) as { smiles?: string }).smiles) ?? '');
const mirrored = (smi: string): string => canon(smi.replace(/@@?/g, (m) => (m === '@' ? '@@' : '@')));
const read = (doc: Doc): string => canon(toMolfile(doc, doc.atoms.keys()).molblock);

function template(id: string): Doc {
  const doc = new Doc();
  doc.bulk(() => placeTemplate(doc, templateById(id)!, freePlacement({ x: 300, y: 300 }, doc.style.bondLength), { noMerge: true }));
  return doc;
}
/** The drawing moved by a function of the page: a rotation, or a mirror image. */
const moved = (doc: Doc, f: (x: number, y: number) => [number, number]) => doc.bulk(() => { for (const a of [...doc.atoms.values()]) { const [x, y] = f(a.x, a.y); doc.updateAtom(a.id, { x, y }); } });
const rotated = (doc: Doc, deg: number) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); moved(doc, (x, y) => [c * x - s * y, s * x + c * y]); };
function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const pm = plainMeasure(doc);
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  ed.setTool('select');
  ed.sel.atoms = new Set(doc.atoms.keys());
  ed.sel.bonds = new Set(doc.bonds.keys());
  return ed;
}

/** A turn about an axis of the page. */
const about = (axis: string, deg: number): M3 => {
  const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
  return axis === 'x' ? [1, 0, 0, 0, c, -s, 0, s, c] : axis === 'y' ? [c, 0, s, 0, 1, 0, -s, 0, c] : [c, -s, 0, s, c, 0, 0, 0, 1];
};
const L = 20;
/** Haworth rings drawn by hand: a pyranose's O5, C1 to C5 and a furanose's O4, C1 to C4, the front edge bold. */
const PLACES = {
  pyranose: [['O', 1, -0.85], ['C', 2, 0], ['C', 1, 0.85], ['C', -1, 0.85], ['C', -2, 0], ['C', -1, -0.85]],
  furanose: [['O', 0, -1], ['C', 1.5, -0.2], ['C', 1, 0.95], ['C', -1, 0.95], ['C', -1.5, -0.2]],
} as const;
type Sub = [place: number, side: 1 | -1, label: 'OH' | 'CH2OH' | 'H'];
/** One ring with its groups (+1 above the ring, -1 below), its middle at (x, y) in bond lengths; the ids of its atoms. */
function ring(doc: Doc, kind: keyof typeof PLACES, subs: Sub[], x = 0, y = 0, looks: BondDisplay[] = ['bold', 'bold', 'bold']): number[] {
  const ids = PLACES[kind].map(([el, px, py]) => doc.addAtom((x + px) * L, (y + py) * L, el === 'O' ? 8 : 6).id);
  ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % ids.length], 1, looks[i - 1] ?? 'solid'));
  for (const [i, side, label] of subs) group(doc, ids[i], side, label);
  return ids;
}
function group(doc: Doc, at: number, side: 1 | -1, label: Sub[2]): number {
  const a = doc.atoms.get(at)!;
  const g = doc.addAtom(a.x, a.y - side * 0.8 * L, label === 'OH' ? 8 : label === 'H' ? 1 : 6, label === 'CH2OH' ? { label } : {});
  doc.addBond(at, g.id, 1);
  return g.id;
}
/** An atom that joins two others. */
const bridge = (doc: Doc, a: number, b: number, x: number, y: number, z = 8): number => { const o = doc.addAtom(x * L, y * L, z).id; doc.addBond(a, o, 1); doc.addBond(o, b, 1); return o; };
const drawn = (f: (doc: Doc) => void): Doc => { const doc = new Doc(); doc.bulk(() => f(doc)); return doc; };
// (from the Fischer projections: OH on the right is below the ring; 2-Carb-5.4)
const GLC: Sub[] = [[2, -1, 'OH'], [3, 1, 'OH'], [4, -1, 'OH'], [5, 1, 'CH2OH']];
const without = (subs: Sub[], place: number) => subs.filter(([i]) => i !== place);

const NAMES: Record<string, string> = {
  'b-glc': 'beta-D-glucopyranose', 'a-glc': 'alpha-D-glucopyranose', 'b-gal': 'beta-D-galactopyranose', 'a-gal': 'alpha-D-galactopyranose',
  'b-man': 'beta-D-mannopyranose', 'a-man': 'alpha-D-mannopyranose',
  'b-glcnac': '2-acetamido-2-deoxy-beta-D-glucopyranose', 'a-glcnac': '2-acetamido-2-deoxy-alpha-D-glucopyranose',
  'b-galnac': '2-acetamido-2-deoxy-beta-D-galactopyranose', 'a-galnac': '2-acetamido-2-deoxy-alpha-D-galactopyranose',
  'b-glca': 'beta-D-glucopyranuronic acid', 'b-xyl': 'beta-D-xylopyranose', 'a-fuc': 'alpha-L-fucopyranose', 'a-rha': 'alpha-L-rhamnopyranose',
  'b-rib': 'beta-D-ribofuranose', 'a-rib': 'alpha-D-ribofuranose', 'b-drib': '2-deoxy-beta-D-ribofuranose', 'a-ara': 'alpha-L-arabinofuranose',
  'b-fru': 'beta-D-fructofuranose', 'a-fru': 'alpha-D-fructofuranose',
  adenosine: 'adenosine', guanosine: 'guanosine', cytidine: 'cytidine', uridine: 'uridine',
  dadenosine: "2'-deoxyadenosine", dguanosine: "2'-deoxyguanosine", dcytidine: "2'-deoxycytidine", thymidine: 'thymidine',
  amp: "adenosine 5'-monophosphate", gmp: "guanosine 5'-monophosphate", cmp: "cytidine 5'-monophosphate", ump: "uridine 5'-monophosphate",
  damp: "2'-deoxyadenosine 5'-monophosphate", dgmp: "2'-deoxyguanosine 5'-monophosphate", dcmp: "2'-deoxycytidine 5'-monophosphate", dtmp: "thymidine 5'-monophosphate",
  adp: "adenosine 5'-diphosphate", atp: "adenosine 5'-triphosphate",
};

describe('a Haworth ring is read by the side of the ring each group is on', () => {
  it('β-D-glucopyranose is PubChem CID 64689, and not β-D-galactopyranose', () => {
    // https://pubchem.ncbi.nlm.nih.gov/compound/64689 (β-D-glucopyranose, PubChem CID 64689)
    expect(read(template('b-glc'))).toBe(canon('C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O'));
    expect(read(template('b-gal'))).not.toBe(read(template('b-glc')));
  });
  it('every sugar and nucleic acid template is the compound its name says', () => {
    const haworths = TEMPLATES.filter((t) => t.bonds.some((b) => b[3] === 'bold') && (t.group === 'sugars' || t.group === 'nucleic')).map((t) => t.id);
    expect(haworths.sort()).toEqual(Object.keys(NAMES).sort());
    const wrong = haworths.filter((id) => read(template(id)) !== named(NAMES[id]));
    expect(wrong).toEqual([]);
  });
  it('turned on the page it is the same compound, and mirrored the other enantiomer', () => {
    for (const id of ['b-glc', 'a-gal', 'a-fuc', 'b-rib', 'a-ara', 'b-fru', 'a-fru', 'thymidine', 'atp']) {
      const want = named(NAMES[id]);
      for (let deg = 15; deg < 360; deg += 15) { const doc = template(id); rotated(doc, deg); expect([id, deg, read(doc)]).toEqual([id, deg, want]); }
      const doc = template(id);
      moved(doc, (x, y) => [-x, y]);
      expect([id, read(doc)]).toEqual([id, mirrored(want)]);
    }
  });
  it('drawn by hand: hydrogens drawn or not, a tapered front edge, an anomer left open', () => {
    const want = named('beta-D-glucopyranose');
    expect(read(drawn((d) => ring(d, 'pyranose', [[1, 1, 'OH'], ...GLC])))).toBe(want);
    expect(read(drawn((d) => ring(d, 'pyranose', [[1, 1, 'OH'], ...GLC, ...([[1, 1, 'OH'], ...GLC] as Sub[]).map(([i, s]): Sub => [i, -s as 1 | -1, 'H'])])))).toBe(want);
    const taper = drawn((d) => {
      const r = ring(d, 'pyranose', [[1, 1, 'OH'], ...GLC], 0, 0, ['wedge', 'bold', 'wedge']);
      const last = d.bondBetween(r[3], r[4])!;
      d.updateBond(last.id, { a1: r[4], a2: r[3] });
    });
    expect(read(taper)).toBe(want);
    const open = drawn((d) => { const r = ring(d, 'pyranose', GLC); const o = group(d, r[1], 1, 'OH'); d.updateBond(d.bondBetween(r[1], o)!.id, { display: 'wavy' }); });
    expect(read(open)).toBe(named('D-glucopyranose'));
  });
});

describe('linked Haworth rings', () => {
  const maltose = () => drawn((d) => {
    const a = ring(d, 'pyranose', GLC), b = ring(d, 'pyranose', [[1, -1, 'OH'], ...without(GLC, 4)], 6);
    bridge(d, a[1], b[4], 3, 1);
  });
  const lactose = () => drawn((d) => {
    const a = ring(d, 'pyranose', [[2, -1, 'OH'], [3, 1, 'OH'], [4, 1, 'OH'], [5, 1, 'CH2OH']]), b = ring(d, 'pyranose', [[1, 1, 'OH'], ...without(GLC, 4)], 6, -2);
    bridge(d, a[1], b[4], 3, -1);
  });
  const acetonide = () => drawn((d) => {
    const r = ring(d, 'furanose', [[1, 1, 'OH'], [4, 1, 'CH2OH']]);
    const c = d.addAtom(0, 2.4 * L, 6).id;
    bridge(d, r[2], c, 0.8, 1.8); bridge(d, r[3], c, -0.8, 1.8);
    for (const x of [-0.7, 0.7]) d.addBond(c, d.addAtom(x * L, 3.1 * L, 6).id, 1);
  });
  const cases: [string, () => Doc][] = [
    ['alpha-D-glucopyranosyl-(1->4)-alpha-D-glucopyranose', maltose],
    ['beta-D-galactopyranosyl-(1->4)-beta-D-glucopyranose', lactose],
    // (2,3-O-isopropylidene-β-D-ribofuranose, an acetal across two hydroxys)
    ['(3aR,4R,6R,6aR)-6-(hydroxymethyl)-2,2-dimethyltetrahydrofuro[3,4-d][1,3]dioxol-4-ol', acetonide],
  ];
  for (const [name, make] of cases) {
    it(`${name} keeps its molecule turned in 3-D`, () => {
      for (const deg of [20, 100, 200]) {
        const doc = make(), c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
        doc.edit('Turn', () => { sheetTurn(doc, doc.atoms.keys()).apply(doc, [1, 0, 0, 0, c, -s, 0, s, c], true); });
        expect([deg, read(doc)]).toEqual([deg, named(name)]);
      }
    });
    it(`${name} is read as drawn`, () => expect(read(make())).toBe(named(name)));
    it(`${name} keeps its molecule through Flip, Preserve Stereochemistry, and back`, () => {
      for (const axis of ['h', 'v'] as const) {
        const doc = make(), ed = editorOf(doc), looks = () => [...doc.bonds.values()].map((b) => b.display), was = looks();
        ed.flip(axis, true);
        expect([axis, read(doc)]).toEqual([axis, named(name)]);
        ed.flip(axis, true);
        expect([axis, read(doc), looks()]).toEqual([axis, named(name), was]);
      }
    });
  }
});

describe('what else reads a Haworth ring', () => {
  it('the R/S labels: β-D-glucopyranose is (2R,3R,4S,5S,6R)', async () => {
    // (PubChem CID 64689: (2R,3R,4S,5S,6R)-6-(hydroxymethyl)oxane-2,3,4,5-tetrol; oxane C2 is the sugar's C1)
    let r: number[] = [];
    const doc = drawn((d) => { r = ring(d, 'pyranose', [[1, 1, 'OH'], ...GLC]); });
    const live = new LiveStereo(doc, async (jobs) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, 'undecided', j.generic)));
    await live.update();
    expect(r.slice(1).map((id) => live.atom(id))).toEqual(['R', 'R', 'S', 'S', 'R']);
  });
  it('a saved MOL, MRV and KET file, the atoms where they are drawn', () => {
    for (const id of ['b-glc', 'b-gal', 'a-fuc', 'b-fru', 'adenosine']) {
      const doc = template(id), want = named(NAMES[id]);
      let again = 0;
      const mol = molfileToSave(doc, [...doc.atoms.keys()]);
      expect([id, canon(mol.molblock)]).toEqual([id, want]);
      const back = new Doc();
      back.bulk(() => addMolfile(back, mol.molblock, 300, 300));
      expect([id, read(back)]).toEqual([id, want]);
      const box = (d: Doc) => { const as = [...d.atoms.values()]; return (Math.max(...as.map((a) => a.x)) - Math.min(...as.map((a) => a.x))) / (Math.max(...as.map((a) => a.y)) - Math.min(...as.map((a) => a.y))); };
      expect(box(back)).toBeCloseTo(box(doc), 1);
      // (Marvin and Ketcher files, read back here)
      const kinds: ['mrv' | 'ket' | 'cml', string][] = [['mrv', writeMrvFile(doc).text], ['ket', writeKetFile(doc).text], ['cml', writeCmlFile(doc).text]];
      for (const [kind, text] of kinds) {
        expect([id, kind, read(sceneToDoc(readScene(kind, text)!, doc.style).doc)]).toEqual([id, kind, want]);
      }
    }
  });
  it('Clean Up, every option', () => {
    for (const id of ['b-glc', 'b-gal', 'b-rib', 'b-fru', 'thymidine']) {
      const doc = template(id);
      for (const o of cleanUpOptions(doc, new Set(doc.atoms.keys()))) {
        const out = new Doc();
        out.restoreContents(doc.contents());
        out.bulk(() => {
          for (const [k, p] of o.pos) out.updateAtom(k, { x: p.x, y: p.y, ...(o.depth?.has(k) ? { depth: o.depth.get(k) } : {}) });
          for (const [k, display] of o.displays) { const e = o.ends?.get(k); out.updateBond(k, { display, ...(e ? { a1: e[0], a2: e[1] } : {}) }); }
        });
        expect([id, o.label, read(out)]).toEqual([id, o.label, named(NAMES[id])]);
      }
    }
  });
  it('Add Explicit Hydrogens keeps the compound', () => {
    for (const id of Object.keys(NAMES)) {
      const doc = template(id);
      doc.bulk(() => { addExplicitHydrogens(doc, [...doc.atoms.keys()]); });
      expect([id, read(doc)]).toEqual([id, named(NAMES[id])]);
      // (none on top of another atom)
      const all = [...doc.atoms.values()], l = doc.style.bondLength;
      expect([id, all.filter((h) => h.z === 1 && all.some((o) => o !== h && Math.hypot(o.x - h.x, o.y - h.y) < 0.3 * l)).length]).toEqual([id, 0]);
    }
  });
  it('a copy without its drawn hydrogens is the same compound', () => {
    for (const id of Object.keys(NAMES)) {
      const doc = template(id);
      doc.bulk(() => { addExplicitHydrogens(doc, [...doc.atoms.keys()]); });
      expect([id, canon(toMolfile(doc, [...doc.atoms.values()].filter((a) => a.z !== 1).map((a) => a.id)).molblock)]).toEqual([id, named(NAMES[id])]);
    }
  });
});

describe('a group drawn level with the ring', () => {
  it('says no side, and the rest of the ring is read', () => {
    // β-D-glucopyranose with its anomeric OH (C1) straight out to the right: the anomer isn't told
    const doc = template('b-glc');
    const [c1, oh] = (() => { for (const a of doc.atoms.values()) if (a.z === 6 && doc.neighbors(a.id).filter((n) => n.z === 8).length === 2) return [a, doc.neighbors(a.id).find((n) => n.z === 8 && doc.degree(n.id) === 1)!]; throw new Error('no C1'); })();
    doc.bulk(() => { doc.updateAtom(oh.id, { x: c1.x + doc.style.bondLength, y: c1.y }); });
    expect(read(doc)).toBe(named('D-glucopyranose'));
  });
});

describe('a sugar turned in 3-D is the same compound', () => {
  for (const axis of ['x', 'y', 'z']) it(`about ${axis}, from every template, and turned again from there`, { timeout: 30000 }, () => {
    const wrong: string[] = [];
    for (const id of Object.keys(NAMES)) for (const deg of [10, 45, 80, 130, 180, 250, 340]) {
      const doc = template(id), want = named(NAMES[id]);
      let again = 0;
      doc.edit('Turn', () => { const t = sheetTurn(doc, doc.atoms.keys()); const left = t.apply(doc, about(axis, deg), true); if (left) wrong.push(`${id} ${deg}: ${left} not shown`); });
      if (read(doc) !== want) wrong.push(`${id} ${deg}`);
      doc.edit('Turn', () => { again = sheetTurn(doc, doc.atoms.keys()).apply(doc, about('y', 25), true); });
      // (a centre that can't be drawn from there is told: the editor goes back to the last angle where all could)
      if (!again && read(doc) !== want) wrong.push(`${id} ${deg} again: ${read(doc)} for ${want}`);
    }
    expect(wrong).toEqual([]);
  });
  it('with its hydrogens drawn', { timeout: 30000 }, () => {
    const wrong: string[] = [];
    let told = 0;
    for (const id of ['b-glc', 'a-gal', 'b-xyl', 'b-rib', 'b-fru', 'adenosine']) for (const axis of ['x', 'y']) for (let deg = 5; deg < 360; deg += 10) {
      const doc = template(id);
      doc.bulk(() => { addExplicitHydrogens(doc, [...doc.atoms.keys()]); });
      let left = 0;
      doc.edit('Turn', () => { left = sheetTurn(doc, doc.atoms.keys()).apply(doc, about(axis, deg), true); });
      // (where two bonds lie one over the other a centre can't be drawn: it is told, and the editor goes back to the last angle where all could)
      if (left) told++;
      else if (read(doc) !== named(NAMES[id])) wrong.push(`${id} ${axis}${deg} ${read(doc)}`);
    }
    expect(wrong).toEqual([]);
    expect(told).toBeLessThan(6 * 2 * 36 / 6);
  });
  it('its 3-D shape, turned', async () => {
    const host: PerspectiveHost = { pose: async (mb, cues, len) => buildPose(mb, cues, len), smiles: async (mb) => canon(mb) };
    for (const id of ['b-glc', 'a-gal', 'b-rib', 'adenosine']) for (const deg of [0, 40, 150]) {
      const doc = template(id), prep = await prepareTurn(doc, structuresOf(doc, doc.atoms.keys()), true, host);
      expect([id, prep.notes]).toEqual([id, []]);
      doc.edit('Turn', () => { prep.turn.apply(doc, about('x', deg), true); });
      expect([id, deg, read(doc), [...doc.bonds.values()].some((b) => b.display === 'bold')]).toEqual([id, deg, named(NAMES[id]), false]);
    }
  }, 30000);
  it('brought back to where it was, it is drawn as it was', () => {
    const doc = template('b-glc'), look = () => [...doc.bonds.values()].map((b) => [b.display, b.a1, b.a2]), was = look(), turn = sheetTurn(doc, doc.atoms.keys());
    doc.edit('Turn', () => { turn.apply(doc, about('x', 40)); expect([...doc.bonds.values()].some((b) => b.display === 'bold')).toBe(false); turn.apply(doc, about('x', 0)); });
    expect(look()).toEqual(was);
    expect(read(doc)).toBe(named(NAMES['b-glc']));
  });
});

describe('Ring Shape on a Haworth sugar', () => {
  it('a chair, a flipped chair, a boat or a flat ring is the same compound, with no bold bond left', () => {
    const wrong: string[] = [];
    for (const id of Object.keys(NAMES)) for (const step of ['chair', 'chair-flip', 'boat', 'flat', 'next', 'flip', 'cw'] as const) for (const deg of [0, 180]) {
      const doc = template(id);
      rotated(doc, deg);
      const got = viewRingOf(doc, doc.atoms.keys());
      if ('why' in got) continue;
      doc.edit('Ring Shape', () => { stepRing(doc, got.ring, step); });
      if (read(doc) !== named(NAMES[id]) || [...doc.bonds.values()].some((b) => b.display === 'bold')) wrong.push(`${id} ${step} ${deg}: ${read(doc)}`);
    }
    expect(wrong).toEqual([]);
  });
});

/** Ring Shape on the ring through `at`. */
const shape = (doc: Doc, at: Iterable<number>, step: Parameters<typeof stepRing>[2]) => {
  const got = viewRingOf(doc, at);
  if ('why' in got) throw new Error(got.why);
  doc.edit('Ring Shape', () => { stepRing(doc, got.ring, step); });
};
const STEPS = ['chair', 'chair-flip', 'boat', 'flat'] as const;

describe('Ring Shape beside or on an unusual Haworth ring', () => {
  it('one ring of maltose, or a cyclohexyl on glucose, leaves the other sugar as it was, saved and opened too', () => {
    const wrong: string[] = [];
    const check = (what: string, doc: Doc, want: string) => {
      if (read(doc) !== want) wrong.push(what);
      if (read(readCdxml(writeCdxml(doc)).doc) !== want) wrong.push(`${what}, saved`);
    };
    for (const step of STEPS) for (const which of [0, 1]) {
      let rings: number[][] = [];
      const doc = drawn((d) => {
        rings = [ring(d, 'pyranose', GLC), ring(d, 'pyranose', [[1, -1, 'OH'], ...without(GLC, 4)], 6)];
        bridge(d, rings[0][1], rings[1][4], 3, 1);
      });
      const want = named('alpha-D-glucopyranosyl-(1->4)-alpha-D-glucopyranose');
      shape(doc, rings[which], step);
      check(`maltose ${which} ${step}`, doc, want);
      // (and the other ring after it)
      shape(doc, rings[1 - which], 'chair');
      check(`maltose ${which} ${step}, then the other`, doc, want);
    }
    for (const step of STEPS) {
      let hexyl: number[] = [];
      const doc = drawn((d) => {
        const r = ring(d, 'pyranose', GLC);
        hexyl = [0, 1, 2, 3, 4, 5].map((k) => d.addAtom((5 - Math.cos(k * Math.PI / 3)) * L, (-1.5 + Math.sin(k * Math.PI / 3)) * L, 6).id);
        hexyl.forEach((id, i) => d.addBond(id, hexyl[(i + 1) % 6], 1));
        bridge(d, r[1], hexyl[0], 2.2, -1.2);
      });
      shape(doc, hexyl, step);
      check(`cyclohexyl ${step}`, doc, named('cyclohexyl beta-D-glucopyranoside'));
    }
    expect(wrong).toEqual([]);
  });
  it('a level or wavy group, or an atom with none, gets no configuration and no bold bond', () => {
    const wrong: string[] = [];
    const level = (d: Doc, at: number, dx: number) => { const a = d.atoms.get(at)!, o = d.addAtom(a.x + dx * L, a.y, 8); d.addBond(at, o.id, 1); return o.id; };
    const cases: [string, string, (d: Doc) => number[]][] = [
      ['level C1', 'D-glucopyranose', (d) => { const r = ring(d, 'pyranose', GLC); level(d, r[1], 1); return r; }],
      ['wavy C1', 'D-glucopyranose', (d) => { const r = ring(d, 'pyranose', GLC); d.updateBond(d.bondBetween(r[1], group(d, r[1], 1, 'OH'))!.id, { display: 'wavy' }); return r; }],
      ['2,3-dideoxy', '2,3-dideoxy-beta-D-erythro-hexopyranose', (d) => ring(d, 'pyranose', [[1, 1, 'OH'], ...GLC.slice(2)])],
    ];
    for (const [name, want, make] of cases) for (const step of STEPS) {
      let r: number[] = [];
      const doc = drawn((d) => { r = make(d); });
      if (read(doc) !== named(want)) wrong.push(`${name} as drawn`);
      shape(doc, r, step);
      if (read(doc) !== named(want)) wrong.push(`${name} ${step}: ${read(doc)}`);
      if ([...doc.bonds.values()].some((b) => b.display === 'bold')) wrong.push(`${name} ${step}: bold`);
    }
    // (C2 and C3 drawn level: no configuration there)
    for (const place of [2, 3]) for (const step of STEPS) {
      let r: number[] = [];
      const doc = drawn((d) => { r = ring(d, 'pyranose', [[1, 1, 'OH'], ...without(GLC, place)]); level(d, r[place], place === 2 ? 0.8 : -0.8); });
      const was = read(doc);
      shape(doc, r, step);
      if (read(doc) !== was || [...doc.bonds.values()].some((b) => b.display === 'bold')) wrong.push(`level C${place} ${step}: ${read(doc)}, was ${was}`);
    }
    expect(wrong).toEqual([]);
  });
  it('after a turn in 3-D, its hydrogens drawn or not', { timeout: 30000 }, () => {
    const wrong: string[] = [];
    for (const id of ['b-glc', 'a-glc', 'b-gal', 'a-man', 'b-xyl']) for (const hs of [false, true]) for (const axis of ['x', 'y'] as const) for (const deg of [20, 45, 70, 110, 160, 220, 300]) for (const step of STEPS) {
      const doc = template(id);
      if (hs) doc.edit('H', () => { addExplicitHydrogens(doc, doc.atoms.keys()); });
      const r = [...haworthRings(doc, new Set(doc.atoms.keys()))[0].ring];
      let left = 0;
      doc.edit('Turn', () => { left = sheetTurn(doc, doc.atoms.keys()).apply(doc, about(axis, deg), true); });
      // (a view that can't show a center is taken back by the editor)
      if (left) continue;
      shape(doc, r, step);
      if (read(doc) !== named(NAMES[id])) wrong.push(`${id}${hs ? ' H' : ''} ${axis} ${deg} ${step}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('a Haworth sugar turned in 3-D, then changed', () => {
  const mul = (p: M3, q: M3) => p.map((_, k) => [0, 1, 2].reduce((t, j) => t + p[3 * Math.floor(k / 3) + j] * q[3 * j + (k % 3)], 0)) as M3;
  it('Ring Shape gives no configuration that was not drawn', async () => {
    const host: PerspectiveHost = { pose: async (mb, cues, len) => buildPose(mb, cues, len), smiles: async (mb) => canon(mb) };
    // C1 drawn level: D-glucopyranose, its anomer not said
    for (const step of STEPS) for (const [x, y] of [[25, 20], [40, 0], [-30, 35]]) {
      let r: number[] = [];
      const doc = drawn((d) => { r = ring(d, 'pyranose', GLC); const a = d.atoms.get(r[1])!; d.addBond(r[1], d.addAtom(a.x + L, a.y, 8).id, 1); });
      const { turn } = await prepareTurn(doc, structuresOf(doc, doc.atoms.keys()), true, host);
      let left = 0;
      doc.edit('Turn', () => { left = turn.apply(doc, mul(about('x', x), about('y', y)), true); });
      expect([step, x, left, read(doc)]).toEqual([step, x, 0, named('D-glucopyranose')]);
      shape(doc, r, step);
      expect([step, x, read(doc)]).toEqual([step, x, named('D-glucopyranose')]);
    }
    // glucose drawn flat with no wedge at all
    const flat = drawn((d) => {
      const r = [0, 1, 2, 3, 4, 5].map((k) => d.addAtom(Math.cos(k * Math.PI / 3) * L, Math.sin(k * Math.PI / 3) * L, k ? 6 : 8).id);
      r.forEach((id, i) => d.addBond(id, r[(i + 1) % 6], 1));
      for (let k = 1; k < 6; k++) d.addBond(r[k], d.addAtom(2 * Math.cos(k * Math.PI / 3) * L, 2 * Math.sin(k * Math.PI / 3) * L, k === 5 ? 6 : 8, k === 5 ? { label: 'CH2OH' } : {}).id, 1);
    });
    const was = read(flat), { turn } = await prepareTurn(flat, structuresOf(flat, flat.atoms.keys()), true, host);
    flat.edit('Turn', () => { turn.apply(flat, mul(about('x', 25), about('y', 20)), true); });
    shape(flat, [...flat.atoms.keys()].slice(0, 6), 'chair');
    expect(read(flat)).toBe(was);
  }, 60000);
  it('Ring Shape keeps a wedge turned over since', () => {
    // (the anomeric wedge the other way: the other anomer, by name)
    let shown = 0;
    for (const [id, other] of [['b-glc', 'a-glc'], ['b-gal', 'a-gal']]) for (const [axis, deg] of [['x', 30], ['y', 25], ['y', 205], ['y', 230]] as const) for (const step of STEPS) {
      const doc = template(id), r = [...haworthRings(doc, new Set(doc.atoms.keys()))[0].ring];
      let left = 0;
      doc.edit('Turn', () => { left = sheetTurn(doc, doc.atoms.keys()).apply(doc, about(axis, deg), true); });
      if (left) continue;
      shown++;
      const o = r.find((x) => doc.atoms.get(x)!.z === 8)!, c1 = doc.neighbors(o).find((a) => doc.neighbors(a.id).filter((n) => n.z === 8).length === 2)!.id;
      const b = doc.adj.get(c1)!.map((x) => doc.bonds.get(x)!).find((x) => x.a1 === c1 && (x.display === 'wedge' || x.display === 'hashWedge'))!;
      doc.edit('Wedge', () => { doc.updateBond(b.id, { display: b.display === 'wedge' ? 'hashWedge' : 'wedge' }); });
      expect([id, 'turned over', read(doc)]).toEqual([id, 'turned over', named(NAMES[other])]);
      shape(doc, r, step);
      expect([id, step, read(doc)]).toEqual([id, step, named(NAMES[other])]);
    }
    expect(shown).toBeGreaterThanOrEqual(4 * STEPS.length);
  });
  it('Ring Shape keeps C5 when its CH2OH bond has a wedge drawn from the far end', () => {
    for (const display of ['wedge', 'hashWedge'] as const) for (const step of STEPS) {
      const doc = template('b-glc'), r = [...haworthRings(doc, new Set(doc.atoms.keys()))[0].ring];
      const b = [...doc.bonds.values()].find((x) => doc.atoms.get(x.a2)!.label === 'CH2OH' || doc.atoms.get(x.a1)!.label === 'CH2OH')!;
      const [far, near] = doc.atoms.get(b.a2)!.label === 'CH2OH' ? [b.a2, b.a1] : [b.a1, b.a2];
      doc.edit('Wedge', () => { doc.updateBond(b.id, { display, a1: far, a2: near }); });
      expect([display, step, 'before', read(doc)]).toEqual([display, step, 'before', named(NAMES['b-glc'])]);
      shape(doc, r, step);
      expect([display, step, read(doc)]).toEqual([display, step, named(NAMES['b-glc'])]);
    }
  });
  it('hiding and showing hydrogens again after a turn', () => {
    const wrong: string[] = [];
    let shown = 0;
    for (const id of ['b-glc', 'a-glc', 'a-gal', 'b-rib', 'b-fru', 'adenosine']) for (const deg of [...Array.from({ length: 17 }, (_, i) => 3 + 21 * i), 91, 154]) {
      const doc = template(id), all = () => [...doc.atoms.keys()];
      doc.edit('H', () => { addExplicitHydrogens(doc, all()); });
      let left = 0;
      doc.edit('Turn', () => { left = sheetTurn(doc, doc.atoms.keys()).apply(doc, about('y', deg), true); });
      if (left) continue;
      shown++;
      if (read(doc) !== named(NAMES[id])) wrong.push(`${id} ${deg} turned`);
      doc.edit('Hide', () => { toggleExplicitHydrogens(doc, all()); });
      if (read(doc) !== named(NAMES[id])) wrong.push(`${id} ${deg} hidden`);
      doc.edit('Show', () => { addExplicitHydrogens(doc, all()); });
      if (read(doc) !== named(NAMES[id])) wrong.push(`${id} ${deg} shown again`);
    }
    expect(wrong).toEqual([]);
    expect(shown).toBeGreaterThanOrEqual(40);
  });
  it('a maltose with one ring a chair or a boat and its hydrogens drawn', () => {
    const wrong: string[] = [], want = named('alpha-D-glucopyranosyl-(1->4)-alpha-D-glucopyranose');
    let shown = 0;
    for (const step of ['chair', 'chair-flip', 'boat'] as const) for (const which of [0, 1]) for (const deg of [15, 40, 75, 110, 160]) {
      let rings: number[][] = [];
      const doc = drawn((d) => {
        rings = [ring(d, 'pyranose', GLC), ring(d, 'pyranose', [[1, -1, 'OH'], ...without(GLC, 4)], 6)];
        bridge(d, rings[0][1], rings[1][4], 3, 1);
      });
      shape(doc, rings[which], step);
      doc.edit('H', () => { addExplicitHydrogens(doc, [...doc.atoms.keys()]); });
      const was = read(doc);
      let left = 0;
      doc.edit('Turn', () => { left = sheetTurn(doc, doc.atoms.keys()).apply(doc, about('x', deg), true); });
      if (left || was !== want) { if (was !== want) wrong.push(`${step} ${which}: before the turn`); continue; }
      shown++;
      if (read(doc) !== want) wrong.push(`${step} ${which} ${deg}`);
    }
    expect(wrong).toEqual([]);
    expect(shown).toBeGreaterThanOrEqual(15);
  });
  it('a turn that lays one bond over another says so', () => {
    const wrong: string[] = [];
    for (const id of ['a-glc', 'b-gal', 'a-man', 'b-rib']) for (const deg of [24, 25, 92, 94, 205, 272, 274]) {
      const doc = template(id);
      let left = 0;
      doc.edit('Turn', () => { left = sheetTurn(doc, doc.atoms.keys()).apply(doc, about('y', deg), true); });
      if (!left && read(doc) !== named(NAMES[id])) wrong.push(`${id} ${deg}`);
    }
    expect(wrong).toEqual([]);
  });
  it('hiding its hydrogens keeps the compound', () => {
    const wrong: string[] = [];
    for (const id of ['b-glc', 'b-rib', 'b-fru', 'a-ara', 'adenosine']) for (const axis of ['x', 'y'] as const) for (const deg of [20, 45, 70, 110, 220]) {
      const doc = template(id);
      doc.bulk(() => { addExplicitHydrogens(doc, [...doc.atoms.keys()]); });
      let left = 0;
      doc.edit('Turn', () => { left = sheetTurn(doc, doc.atoms.keys()).apply(doc, about(axis, deg), true); });
      if (left) continue;
      doc.edit('Hide', () => { toggleExplicitHydrogens(doc, doc.atoms.keys()); });
      if (read(doc) !== named(NAMES[id])) wrong.push(`${id} ${axis} ${deg}: ${[...doc.atoms.values()].filter((a) => a.z === 1).length} H`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('3-D Model, Place on Page', () => {
  it('keeps a chair or a boat sugar the compound it was', () => {
    let shown = 0;
    for (const step of ['chair', 'boat'] as const) for (const id of ['b-glc', 'a-gal', 'b-man']) {
      const ex = toMolfile(template(id), template(id).atoms.keys()), model = buildModel(ex.molblock, 2, 1)!, at = model.conformers[0].xyz;
      for (const [a, b] of [[0, 0], [1.1, 0.4], [2.6, -1.2], [-0.7, 2.2]]) {
        const view = model.atoms.map((_, i): [number, number, number] => {
          const [x, y, z] = [at[3 * i], -at[3 * i + 1], -at[3 * i + 2]], x2 = x * Math.cos(b) + z * Math.sin(b), z2 = z * Math.cos(b) - x * Math.sin(b);
          return [x2, y * Math.cos(a) - z2 * Math.sin(a), y * Math.sin(a) + z2 * Math.cos(a)];
        });
        const doc = template(id), map = toMolfile(doc, doc.atoms.keys()).map;
        shape(doc, doc.atoms.keys(), step);
        let unshown = 0;
        doc.bulk(() => ({ unshown } = placeView(doc, map, view)));
        if (unshown) continue;
        expect([step, id, a, read(doc)]).toEqual([step, id, a, named(NAMES[id])]);
        shown++;
      }
    }
    expect(shown).toBeGreaterThanOrEqual(12);
  }, 60000);
  it('keeps the compound and has no bold edge left', { timeout: 60000 }, () => {
    const wrong: string[] = [];
    let shown = 0;
    for (const id of ['b-glc', 'a-gal', 'b-rib']) {
      const ex = toMolfile(template(id), template(id).atoms.keys()), model = buildModel(ex.molblock, 2, 1)!, at = model.conformers[0].xyz;
      for (const [a, b] of [[0, 0], [1.1, 0.4], [2.6, -1.2], [-0.7, 2.2]]) {
        const view = model.atoms.map((_, i): [number, number, number] => {
          const [x, y, z] = [at[3 * i], -at[3 * i + 1], -at[3 * i + 2]], x2 = x * Math.cos(b) + z * Math.sin(b), z2 = z * Math.cos(b) - x * Math.sin(b);
          return [x2, y * Math.cos(a) - z2 * Math.sin(a), y * Math.sin(a) + z2 * Math.cos(a)];
        });
        const doc = template(id), map = toMolfile(doc, doc.atoms.keys()).map;
        let unshown = 0;
        doc.bulk(() => ({ unshown } = placeView(doc, map, view)));
        if ([...doc.bonds.values()].some((x) => x.display === 'bold')) wrong.push(`${id} ${a}: bold`);
        if (unshown) continue;
        if (read(doc) === named(NAMES[id])) shown++; else wrong.push(`${id} ${a}: ${read(doc)}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(shown).toBeGreaterThanOrEqual(9);
  });
});

describe('unusual Haworth drawings', () => {
  it('a wedge from the group\'s own atom says nothing of the ring atom', () => {
    const doc = template('b-glc'), c6 = [...doc.atoms.values()].find((a) => a.label === 'CH2OH')!;
    const b = doc.bonds.get(doc.adj.get(c6.id)![0])!, ring = b.a1 === c6.id ? b.a2 : b.a1;
    doc.bulk(() => { doc.updateBond(b.id, { display: 'wedge', a1: c6.id, a2: ring }); });
    expect(read(doc)).toBe(named(NAMES['b-glc']));
  });
  it('a tapered front edge turned and brought back is drawn as it was', () => {
    const doc = template('b-glc');
    const heavy = [...doc.bonds.values()].filter((b) => b.display === 'bold'), mid = heavy.find((b) => heavy.every((o) => o === b || [o.a1, o.a2].some((x) => x === b.a1 || x === b.a2)))!;
    doc.bulk(() => { for (const b of heavy) if (b !== mid) { const wide = b.a1 === mid.a1 || b.a1 === mid.a2 ? b.a1 : b.a2; doc.updateBond(b.id, { display: 'wedge', a1: wide === b.a1 ? b.a2 : b.a1, a2: wide }); } });
    const turn = sheetTurn(doc, doc.atoms.keys());
    doc.edit('Turn', () => { turn.apply(doc, [1, 0, 0, 0, 0.8, -0.6, 0, 0.6, 0.8]); turn.apply(doc, [1, 0, 0, 0, 1, 0, 0, 0, 1], true); });
    expect(read(doc)).toBe(named(NAMES['b-glc']));
  });
});

describe('a crowded stereocenter shown by its hydrogen', () => {
  it('has the hydrogen on the side that reads as the center lies', () => {
    // β-D-glucopyranose's atoms (the 4-OH and CH₂OH's side seen nearly edge-on), x, y and depth: C4 has no bond free for a wedge
    const doc = new Doc(), at: [number, number, number, number, string?][] = [
      [14.4, 0, -29.6, 8], [28.8, 7.4, -0.8, 6], [14.4, 14.1, 31.4, 6], [-14.4, 14.4, 29.7, 6], [-28.8, 7.1, 0.9, 6], [-14.4, 0.3, -31.3, 6],
      [28.8, -6.8, -3.3, 8, 'OH'], [14.4, 28.3, 33.9, 8, 'OH'], [-14.4, 3.8, 27.8, 8, 'OH'], [-28.8, 21.3, 3.4, 8, 'OH'], [-14.4, -13.8, -33.8, 6, 'CH2OH'],
    ];
    let ids: number[] = [], left = -1;
    doc.bulk(() => {
      ids = at.map(([x, y, depth, z, label]) => doc.addAtom(x, y, z, { depth, ...(label ? { label } : {}) }).id);
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [1, 6], [2, 7], [3, 8], [4, 9], [5, 10]]) doc.addBond(ids[a], ids[b], 1);
      // (its neighbors take the ring bonds, and C4 is left with none of its own)
      redrawWedges(doc, new Set([1, 2, 3, 5].map((k) => ids[k])), new Set(ids));
      left = redrawWedges(doc, new Set([ids[4]]), new Set([ids[4]]), (c) => { const a = doc.atoms.get(c)!; return [a.x, a.y - 14.2, (a.depth ?? 0) - 2.5]; });
    });
    expect([left, [...doc.atoms.values()].filter((a) => a.z === 1).length]).toEqual([0, 1]);
    expect(read(doc)).toBe(named(NAMES['b-glc']));
  });
});

describe('other drawings with bold bonds are read as before', () => {
  it('a ring drawn flat on the page, its bold bonds read as bonds toward the reader', () => {
    // cis- and trans-cyclohexane-1,2-diol have a bold bond each here: a regular hexagon is no Haworth ring
    const doc = drawn((d) => {
      const ids = [0, 1, 2, 3, 4, 5].map((k) => d.addAtom(L * Math.cos(k * Math.PI / 3), L * Math.sin(k * Math.PI / 3), 6).id);
      ids.forEach((id, i) => d.addBond(id, ids[(i + 1) % 6], 1));
      for (const [k, look] of [[0, 'bold'], [1, 'solid']] as const) { const o = d.addAtom(2 * L * Math.cos(k * Math.PI / 3), 2 * L * Math.sin(k * Math.PI / 3), 8); d.addBond(ids[k], o.id, 1, look); }
    });
    expect(read(doc)).toMatch(/@/);
  });
});
