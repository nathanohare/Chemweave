// @vitest-environment jsdom
//
// Small faults in reading, drawing and editing chemistry (coordinators #2621 and #2281). Each failed before its fix.
// No chemistry value is taken from the code under test: a structure is compared with the SMILES it is drawn from or with the
// same compound written another way, and where a value stands on its own its source is in a comment.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Arrow, type BondDisplay, type StereoInfo } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { atomWarnings } from '../src/chem/warnings';
import { captionReading } from '../src/chem/species';
import { copiedIds, extractDrawing } from '../src/io/extract-drawing';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { bracketsAround } from '../src/objects';
import { timesUnsettled } from '../src/chem/bracket-refit';
import { textRuns } from '../src/chem/arrow-text';
import { flattenSafely, sheetTurn } from '../src/editor/perspective';
import { anglesTurn } from '../src/chem/perspective';
import { addMolfile } from '../src/io/chem-formats';
import { labelsOf } from '../src/chem/scheme-layout';
import { LiveStereo, type StereoJob } from '../src/chem/live-stereo';
import { pairCount } from '../src/chem/lone-pairs';
import { plainMeasure, rolesOf, schemeItems } from '../src/chem/reaction';
import { readScheme } from '../src/chem/scheme-arrange';
import { askStereo, setStereoEngine, stereoReady } from '../src/chem/off-screen-stereo';
import { atomStereoPlace, atomStereoText, setStereoText, stereoTags } from '../src/chem/stereo';
import { stereoLook } from '../src/chem/stereo-look';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { bracketCharge } from '../src/text/charge-digits';
import { drawnOutMolfile, savedMolfile, toMolfile } from '../src/chem/molfile';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const mockCtx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: String(s).length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : noop), set: () => true });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { HTMLCanvasElement.prototype.getContext = (() => mockCtx) as never; RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string => { const m = RDKit.get_mol(s); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
const L = 14.4;

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  return new Editor(doc, new Renderer(scene, overlay), host);
}
/** Atoms round a first one, at these angles (degrees, as the page has them), with their bonds from it. */
function star(center: number, arms: [z: number, deg: number, display?: BondDisplay, extra?: { label?: string; isotope?: number }][]): { doc: Doc; ids: number[] } {
  const doc = new Doc(), ids: number[] = [];
  doc.edit('Draw', () => {
    ids.push(doc.addAtom(100, 100, center).id);
    for (const [z, deg, display, extra] of arms) {
      const a = doc.addAtom(100 + L * Math.cos((deg * Math.PI) / 180), 100 + L * Math.sin((deg * Math.PI) / 180), z, extra ?? {});
      ids.push(a.id);
      doc.addBond(ids[0], a.id, 1, display ?? 'solid');
    }
  });
  return { doc, ids };
}

describe('R/S and E/Z labels a file is written with', () => {
  const shown = (doc: Doc) => { doc.edit('Show', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { showStereo: true }); }); return doc; };
  const bromide = (k = 0) => shown(star(6, [[9, -90], [17, 150], [35, 30, 'wedge'], ...(k ? [[6, 80, 'solid', { isotope: 13 + k }] as [number, number, BondDisplay, { isotope: number }]] : [])]).doc);
  const unread = async (jobs: StereoJob[]) => jobs.map(() => ({ ok: false, atoms: [], bonds: [] }));
  const known = async (jobs: StereoJob[]) => jobs.map(() => ({ ok: true, atoms: [], bonds: [] }));

  it('are said to be left out where the engine cannot read the structure', async () => {
    setStereoEngine(unread);
    expect(await stereoReady([bromide()])).toBe(false);
    // (asked before: the same)
    expect(await stereoReady([bromide()])).toBe(false);
    // (one with a text of its own from its file shows that, and one with no label to show has none to leave out)
    const own = bromide(), c = [...own.atoms.values()][0];
    own.edit('Text', () => { for (const a of [...own.atoms.values()]) own.updateAtom(a.id, { showStereo: a.id === c.id || undefined, ...(a.id === c.id ? { stereoLabel: { text: '(S)', dx: 5, dy: 0, size: 8 } } : {}) }); });
    expect(await stereoReady([own])).toBe(true);
    setStereoEngine(known);
    expect(await stereoReady([bromide()])).toBe(true);
    setStereoEngine(null);
  });
  it('are said to be left out of the drawing in the window too, until it is edited', async () => {
    const doc = bromide();
    let ok = false;
    setStereoEngine(async (jobs) => jobs.map(() => ({ ok, atoms: [], bonds: [] })));
    const live = new LiveStereo(doc, askStereo);
    doc.stereo = live;
    await live.update();
    expect(await stereoReady([doc])).toBe(false);
    // (nor does a copy have them, which keeps the drawing's labels as they are)
    const copy = extractDrawing(doc, null);
    expect(copy.stereo?.settled).not.toBe(false);
    expect(await stereoReady([copy])).toBe(false);
    ok = true;
    doc.edit('F', () => doc.updateAtom([...doc.atoms.keys()][1], { z: 8 }));
    await live.update();
    expect(await stereoReady([doc])).toBe(true);
    setStereoEngine(null);
  });
  it('are all there in a drawing with more structures than answers are kept of', async () => {
    let asked = 0;
    setStereoEngine(async (jobs) => { asked += jobs.length; return known(jobs); });
    const N = 20300, doc = new Doc();
    // (each its own question: another place for its fluorine)
    doc.bulk(() => { for (let k = 0; k < N; k++) { const x = (k % 200) * 100, y = Math.floor(k / 200) * 100, c = doc.addAtom(x, y, 6, { showStereo: true }); doc.addBond(c.id, doc.addAtom(x, y - L - k / 500, 9).id, 1); doc.addBond(c.id, doc.addAtom(x - 12, y + 7, 17).id, 1); doc.addBond(c.id, doc.addAtom(x + 12, y + 7, 35).id, 1, 'wedge'); } });
    expect(await stereoReady([doc])).toBe(true);
    // (and the copy a file is written from has them at once)
    const before = asked, copy = new Doc();
    copy.loadFrom(doc);
    expect(copy.stereo?.settled).toBe(true);
    expect(asked).toBe(before);
    setStereoEngine(null);
  }, 60000);
});

describe('text read as chemistry', () => {
  const reads = (text: string) => { const doc = new Doc(); let id = 0; doc.edit('Text', () => { id = doc.addCaption({ x: 0, y: 0, runs: [{ text }], justify: 'left' }).id; }); return captionReading(doc, doc.captions.get(id)!).species?.charge ?? null; };
  it('takes a counted ion on one line only, as any other species', () => {
    expect(reads('2 Cl−')).toBe(-2);
    expect(reads('2Cl−')).toBe(-2);
    expect(reads('2\u00a0Cl−')).toBe(-2);
    for (const t of ['2\nCl−', '2\tCl−', '2 \n Cl−', '2\u000bCl−', '2\u2028Cl−']) expect(reads(t), JSON.stringify(t)).toBeNull();
  });
  it('raises the charge of an organic dianion and lowers the count of a repeat unit', () => {
    const at = (t: string) => bracketCharge(t, t.length - 1);
    // terephthalate and malonate, two carboxylates each (IUPAC 2013 Recommendations, P-65.6.2), and cyclooctatetraenide (Wayda, Cheng and Mukerji, J. Organomet. Chem. 1987, 330, C17)
    for (const t of ['[C6H4(CO2)2]2-', '[CH2(COO)2]2-', '[C8H8]2-', '[O2CC6H4CO2]2-', '[C6H3Cl(CO2)2]2-', '[C6H3(CO2)2OH]2-']) expect(at(t), t).toBe(1);
    for (const t of ['CH3[CH2]4-', '[CH2CH2O]2-', '[CH2CH(CO2H)]2-', '[CH2CH(CO2)]2-', '[CH(CO2Me)2]2-', '[C8H8]4-', '-[CH2C(CO2)2]2-']) expect(at(t), t).toBe(0);
  });
  it('keeps the coordinates of a CXSMILES with a space before them', () => {
    // ethanol, bent the way no layout has it
    const places = (cx: string) => smilesMolblock(RDKit, cx)!.split('\n').filter((l) => /^M {2}V30 \d+ [CO] /.test(l)).map((l) => l.trim().split(/\s+/).slice(4, 6).map(Number));
    const own = [[0, 0], [0, 2], [0, 4]];
    expect(places('CCO |$A;B;C$,(0,0,;0,2,;0,4,)|')).toEqual(own);
    expect(places('CCO |$A;B;C$; (0,0,;0,2,;0,4,)|')).toEqual(own);
    expect(places('CCO |$A;B;C$, (0,0,;0,2,;0,4,)|')).toEqual(own);
    // (ones with a depth keep it, atoms over one another too)
    expect(places('CCO |(0,0,0;0,0,1.5;0,1.2,2)|')).toEqual([[0, 0], [0, 0], [0, 1.2]]);
    expect(places('CCO |$A;(B);C$|')).not.toEqual(own);
    // (ones that can't be read are laid out)
    for (const cx of ['CCO | (junk)|', 'CCO |$A;B;C$, (0,0,;0,2,)|']) expect(new Set(places(cx).map(String)).size, cx).toBe(3);
  });
});

describe('a label between two atoms', () => {
  it('has as many lone pairs with a hydrogen or ionic bond as without', () => {
    // (an ether's oxygen has two)
    for (const display of [null, 'hydrogen', 'ionic'] as const) {
      const doc = new Doc();
      let o = 0;
      doc.edit('Draw', () => {
        o = doc.addAtom(20, 0, 6, { label: 'OCH2' }).id;
        doc.addBond(doc.addAtom(0, 0).id, o); doc.addBond(o, doc.addAtom(50, 0).id);
        if (display) doc.addBond(o, doc.addAtom(20, 20, 7).id, 1, display);
      });
      expect(pairCount(doc, o), String(display)).toBe(2);
    }
    // (and OMe on a metal, the same with a hydrogen bond to it as without)
    const [bare, held] = [false, true].map((bonded) => {
      const doc = new Doc();
      let o = 0;
      doc.edit('Draw', () => { o = doc.addAtom(20, 0, 8, { label: 'OMe' }).id; doc.addBond(doc.addAtom(0, 0, 26).id, o); if (bonded) doc.addBond(o, doc.addAtom(20, 20, 7).id, 1, 'hydrogen'); });
      return pairCount(doc, o);
    });
    expect(held).toBe(bare);
  });
  it('reads N2O on a metal as one ligand, whichever way its arrow is drawn', () => {
    const on = (from: 'metal' | 'ligand') => {
      const doc = new Doc();
      let fe = 0;
      doc.edit('Draw', () => { fe = doc.addAtom(0, 0, 26).id; const n = doc.addAtom(20, 0, 6, { label: 'N2' }).id, o = doc.addAtom(40, 0, 8).id; doc.addBond(from === 'metal' ? fe : n, from === 'metal' ? n : fe, 1, 'dative'); doc.addBond(n, o, 2); });
      const n2 = [...doc.atoms.values()].find((a) => a.label)!;
      return { count: countElectrons(doc, fe).map((m) => [m.electrons, m.oxidation, m.ligands.map((l) => [l.l, l.x, l.z])]), warned: atomWarnings(doc, n2) };
    };
    // (N2O gives a metal its end nitrogen's pair, L: [Ru(NH3)5(N2O)]2+, J. Chem. Soc. D 1970, 819)
    expect(on('metal')).toEqual(on('ligand'));
    expect(on('metal').count[0][2]).toEqual([[1, 0, 0]]);
  });
  it('says so when Expand Label puts its atoms in empty repeat brackets', () => {
    const drawn = (away: number, end = false) => {
      const doc = new Doc();
      let id = 0;
      doc.edit('Draw', () => {
        id = doc.addAtom(0, 0, 6, { label: end ? 'C4H9' : '(CH2)4' }).id;
        doc.addBond(doc.addAtom(-L, 0, 9).id, id); if (!end) doc.addBond(id, doc.addAtom(L, 0, 17).id);
        for (const s of bracketsAround({ x1: 4, y1: away - 16, x2: 11, y2: away + 16 }, 'square', { pad: 0 } as never)) doc.addShape(s);
        const [, right] = [...doc.shapes.values()];
        doc.updateShape(right.id, { repeat: '3' });
      });
      const m = RDKit.get_mol('*CCCC'), block: string = m.get_new_coords(true);
      m.delete();
      const was = timesUnsettled();
      expect(editorOf(doc).expandLabels([{ id, template: !end }], new Map(end ? [[id, block]] : []))).toBe(1);
      return timesUnsettled() > was;
    };
    expect(drawn(0)).toBe(true);
    expect(drawn(300)).toBe(false);
    expect(drawn(0, true)).toBe(true);
    expect(drawn(300, true)).toBe(false);
  });
});

describe('Electron Count of a contracted ligand', () => {
  it('takes one named Cp for that ligand only when it has its double bonds', () => {
    const hapto = (smi: string) => {
      const doc = new Doc(), m = RDKit.get_mol(smi);
      let fe = 0;
      doc.edit('Draw', () => { fe = doc.addAtom(0, 0, 26, { charge: 2 }).id; const cp = doc.addAtom(20, 0, 6, { label: 'Cp', group: smi } as never).id; doc.addBond(fe, cp); });
      m.delete();
      return countElectrons(doc, fe)[0].ligands.map((l) => [l.l, l.x]);
    };
    // (cyclopentadienide is L2X, an alkyl X: Green, J. Organomet. Chem. 1995, 500, 127)
    expect(hapto('[CH-]1C=CC=C1')).toEqual([[2, 1]]);
    expect(hapto('[CH2-]CCCC')).toEqual([[0, 1]]);
    expect(hapto('[CH-]1CCCC1')).toEqual([[0, 1]]);
    for (const smi of ['[CH2-]CC=CC', '[CH2-]C=CC=C', '[CH-]1C=CCC1', '[CH-]1CC=CC1']) expect(hapto(smi), smi).toEqual([[0, 1]]);
  });
});

describe('stereocenters and hydrogens', () => {
  it('copies the D of a center that has an H too', () => {
    for (const wedge of [1, 2, 3, 4]) for (const turn of [0, 90, 180, 270]) for (const label of ['D', null]) {
      const arms: [number, number, string?][] = [[9, 0], [17, 90], [1, 180], [1, 270]];
      const { doc, ids } = star(6, arms.map(([z, deg], k) => [z, deg + turn, k + 1 === wedge ? 'wedge' : 'solid', k === 3 ? (label ? { label } : { isotope: 2 }) : {}]));
      const whole = canon(toMolfile(doc, doc.atoms.keys()).molblock), but = ids.filter((id) => id !== ids[4]);
      expect(whole, `${wedge} ${turn}`).toMatch(/@.*|@/);
      expect(canon(toMolfile(doc, but).molblock), `${wedge} ${turn}`).toBe(whole);
      expect(copiedIds(doc, { atoms: new Set(but), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }).atoms.has(ids[4])).toBe(true);
    }
  });
  it('leaves a hydride on the metal that stays when its other atom is cut', () => {
    const { doc, ids } = star(14, [[9, 0], [17, 120], [35, 240], [1, 300, 'wedge']]);
    let pt = 0;
    doc.edit('Pt', () => { const h = doc.atoms.get(ids[4])!; pt = doc.addAtom(h.x + 10, h.y - 10, 78).id; doc.addBond(h.id, pt); });
    const ed = editorOf(doc);
    ed.sel = { ...ed.sel, atoms: new Set(ids.slice(0, 4)) };
    const cut = ed.cutTargets();
    expect(cut.took.atoms.has(ids[4])).toBe(false);
    // (the copy still has it: the wedge is on its bond)
    expect(copiedIds(doc, cut.took).atoms.has(ids[4])).toBe(true);
    // (and one on nothing else goes with it)
    doc.edit('Pt', () => doc.removeAtom(pt));
    expect(ed.cutTargets().took.atoms.has(ids[4])).toBe(true);
    // (as does one with only a hydrogen bond to what stays)
    doc.edit('O', () => { const h = doc.atoms.get(ids[4])!; doc.addBond(h.id, doc.addAtom(h.x + 10, h.y - 10, 8).id, 1, 'hydrogen'); });
    expect(ed.cutTargets().took.atoms.has(ids[4])).toBe(true);
  });
  it('leaves a hydrogen bonded to nothing out of a copy of the repeat unit beside it', () => {
    const doc = new Doc(), chain: number[] = [];
    let h = 0, own = 0;
    doc.edit('Draw', () => {
      for (let k = 0; k < 4; k++) { chain.push(doc.addAtom(k * 12.5, k % 2 ? 7.2 : 0).id); if (k) doc.addBond(chain[k - 1], chain[k]); }
      h = doc.addAtom(18, -10, 1).id;
      own = doc.addAtom(12.5, 12, 1).id; doc.addBond(chain[1], own);
      for (const s of bracketsAround({ x1: 6, y1: -14, x2: 31, y2: 14 }, 'square', { pad: 0 } as never)) doc.addShape(s);
      doc.updateShape([...doc.shapes.keys()][1], { repeat: '3' });
    });
    const got = copiedIds(doc, { atoms: new Set(chain), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
    expect(got.atoms.has(h)).toBe(false);
    // (with its brackets, and the hydrogen that is bonded to it)
    expect([got.shapes.size, got.atoms.has(own)]).toEqual([2, true]);
    // (a molfile of the chain has the repeat unit three times: C1 and C4 with C2 and C3 between them, eight carbons)
    const carbons = (ids: number[]) => (savedMolfile(doc, ids, '').molblock.match(/^.{30} C  /gm) ?? []).length;
    expect(carbons([...chain, own])).toBe(8);
    const out = drawnOutMolfile(doc, [...chain, own]);
    expect([out.repeatLeft, (out.molblock.match(/ C  /g) ?? []).length]).toEqual([undefined, 8]);
    const ed = editorOf(doc);
    ed.sel = { ...ed.sel, atoms: new Set(chain) };
    const { took } = ed.cutTargets();
    expect([took.atoms.has(h), took.shapes.size]).toEqual([false, 2]);
  });
  it('flattens a turned alkene whose end CH2 has one hydrogen drawn', () => {
    // 1-fluoroethene, seen nearly edge-on
    const turned = (hydrogens: number, z = 6, charge = 0) => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const flat = Math.cos((89 * Math.PI) / 180), at = (x: number, y: number, el: number) => doc.addAtom(x, y * flat, el, { depth: y * Math.sin((89 * Math.PI) / 180) }).id;
        const a = at(0, 0, 6), b = at(L, 0, z);
        if (charge) doc.updateAtom(b, { charge });
        doc.addBond(a, b, 2);
        doc.addBond(a, at(-7, 12, 9)); doc.addBond(a, at(-7, -12, 1));
        if (hydrogens) doc.addBond(b, at(L + 7, 12, 1));
        if (hydrogens > 1) doc.addBond(b, at(L + 7, -12, 1));
      });
      let kept = -1;
      doc.edit('Flatten', () => { ({ kept } = flattenSafely(doc, [[...doc.atoms.keys()]])); });
      return kept;
    };
    expect([0, 1, 2].map((n) => turned(n))).toEqual([0, 0, 0]);
    // (an imine's N–H has an E and a Z)
    expect(turned(1, 7)).toBe(1);
    // (the NH2 of an iminium ion has none)
    expect(turned(1, 7, 1)).toBe(0);
  });
  it('asks again before Flatten changes a structure selected anew, or much later', () => {
    const run = (between: (ed: Editor) => void) => {
      // (L-alanine, seen from its edge)
      const doc = new Doc(), m = RDKit.get_mol('C[C@H](N)C(=O)O'), block: string = m.get_new_coords(true);
      m.delete();
      doc.edit('Paste', () => { addMolfile(doc, block, 200, 200); });
      doc.edit('Turn', () => { sheetTurn(doc, doc.atoms.keys()).apply(doc, anglesTurn(90, 0, 0), true); });
      const ids = [...doc.atoms.keys()];
      const ed = editorOf(doc);
      const pick = () => { ed.sel = { atoms: new Set(ids), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }; };
      pick();
      ed.flattenSelection();
      const deep = () => [...doc.atoms.values()].some((a) => a.depth !== undefined);
      if (!deep()) return 'flattened at first';
      between(ed);
      if (!ed.sel.atoms.size) pick();
      ed.flattenSelection();
      return deep() ? 'asked again' : 'flattened';
    };
    expect(run(() => undefined)).toBe('flattened');
    expect(run((ed) => { ed.sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }; })).toBe('asked again');
    const now = vi.spyOn(Date, 'now'), t = Date.now();
    expect(run(() => now.mockReturnValue(t + 60000))).toBe('asked again');
    now.mockRestore();
  });
  it('keeps a stereo label where it is through typing and clearing', () => {
    for (const parens of [true, false]) {
      stereoLook.parens = parens;
      const { doc, ids } = star(6, [[9, -90], [17, 150], [35, 30, 'wedge']]);
      doc.edit('Show', () => doc.updateAtom(ids[0], { showStereo: true, stereoLabel: { text: '', dx: 12, dy: 4, size: 8 } }));
      const info: StereoInfo = { atom: () => 'R', bond: () => null, asFirst: () => true };
      doc.stereo = info;
      const measure = (t: string) => t.length * 5, x = () => { const a = doc.atoms.get(ids[0])!; return atomStereoPlace(doc, a, atomStereoText(a, doc.stereo)!, measure).x; };
      const was = x();
      for (const typed of [['S'], ['S'], ['(S)'], ['R*'], ['(1S)'], ['abs-config'], ['S', '(S)'], ['(S)', 'S', 'rac']]) {
        for (const t of typed) doc.edit('Type', () => setStereoText(doc, 'a', ids[0], t, measure));
        doc.edit('Clear', () => setStereoText(doc, 'a', ids[0], '', measure));
        expect(x(), `${parens} ${typed}`).toBeCloseTo(was, 6);
      }
    }
    stereoLook.parens = true;
  });
});

describe('schemes', () => {
  it('gives a long caption to the structure it is under, not one beside it that reaches lower', () => {
    const owner = (lower: number) => {
      const doc = new Doc();
      let a = 0;
      doc.edit('Draw', () => {
        a = doc.addAtom(0, 0).id; doc.addBond(a, doc.addAtom(30, 0).id);
        const b = doc.addAtom(80, lower).id; doc.addBond(b, doc.addAtom(110, lower).id);
        doc.addCaption({ x: -70, y: 20, runs: [{ text: 'rac-2-amino-3-phenylpropanoic acid' }], justify: 'left' });
      });
      const [item] = [...labelsOf(schemeItems(doc, plainMeasure(doc)), new Set(), doc, L, true).keys()];
      return item?.atoms.includes(a) ? 'under' : item ? 'beside' : 'none';
    };
    for (const lower of [0, 2, 5]) expect(owner(lower), String(lower)).toBe('under');
    // (a very long one far off to the side, just at the edge of reach, is nobody's)
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(30, 0).id); doc.addCaption({ x: 20, y: 26, runs: [{ text: `rac-2-amino-3-${'phenyl'.repeat(100)}propanoic acid` }], justify: 'left' }); });
    expect(labelsOf(schemeItems(doc, plainMeasure(doc)), new Set(), doc, L, true).size).toBe(0);
  });

  /** A and what follows an arrow whose product was deleted: `later` a step from there on. */
  function scheme(sweep: number, plus: boolean, next: 'reactant' | 'product' | 'none' | 'both') {
    const doc = new Doc(), at: Record<string, number> = {};
    let arrow = 0, sign = 0;
    doc.edit('Draw', () => {
      for (const [k, x] of Object.entries({ a: 0, b: 120, c: plus ? 170 : 260 })) { at[k] = doc.addAtom(x, 0).id; doc.addBond(at[k], doc.addAtom(x + 14, 0).id); }
      if (plus) sign = doc.addCaption({ x: 149, y: 4, runs: [{ text: '+' }], justify: 'left' }).id;
      const arr = (x1: number, x2: number, step: NonNullable<Arrow['step']>, s: number) => doc.addArrow({ tail: { x: x1, y: 0 }, head: { x: x2, y: 0 }, headStyle: 'full', tailStyle: 'none', ...(s ? { sweep: s } : {}), step } as never).id;
      arrow = arr(30, 105, { reactants: [`a${at.a}`], products: [], above: [], below: [] }, sweep);
      if (next === 'both') arr(200, 300, { reactants: [`a${at.b}`, `a${at.c}`], products: [], above: [], below: [] }, 0);
      else if (next !== 'none') arr(next === 'reactant' ? 150 : 40, next === 'reactant' ? 245 : 104, { reactants: next === 'reactant' ? [`a${at.b}`] : [], products: next === 'reactant' ? [`a${at.c}`] : [`a${at.b}`], above: [], below: [] }, 0);
    });
    const items = schemeItems(doc, plainMeasure(doc));
    return { doc, at, sign, roles: rolesOf(doc.arrows.get(arrow)!, items, L, doc) };
  }
  it('takes the intermediate the next step starts from as the product of a curved arrow', () => {
    for (const sweep of [0, 40]) { const { at, roles } = scheme(sweep, false, 'reactant'); expect(roles.products, String(sweep)).toEqual([`a${at.b}`]); }
    // (but not what another step makes)
    expect(scheme(40, false, 'product').roles.products).toEqual([]);
  });
  it('keeps the + sign between the products a curved arrow takes up', () => {
    for (const sweep of [0, 40]) {
      const { doc, at, sign, roles } = scheme(sweep, true, 'none');
      expect([roles.products, roles.plusses], String(sweep)).toEqual([[`a${at.b}`, `a${at.c}`], [`c${sign}`]]);
      // (both used by the next step)
      const both = scheme(sweep, true, 'both');
      expect([both.roles.products, both.roles.plusses], String(sweep)).toEqual([[`a${both.at.b}`, `a${both.at.c}`], [`c${both.sign}`]]);
      const none = { atoms: new Set<number>(), captions: new Set<number>(), shapes: new Set<number>(), arrows: new Set<number>() };
      const shape = readScheme(doc, plainMeasure(doc), none as never), node = shape.nodes.find((n) => n.items.some((i) => i.atoms.includes(at.b)))!;
      expect(node.items.some((i) => i.caption === sign), String(sweep)).toBe(true);
    }
  });
});

describe('hyphens in arrow text', () => {
  it('leaves the hyphen of a list of substituents on the line, and still raises the sign of the ions', () => {
    const raised = (t: string) => textRuns(t).filter((r) => r.sup).map((r) => r.text).join('|');
    expect(raised('NO2- and CF3-substituted arenes')).toBe('');
    expect(raised('NH2-, NO2- or Cl-substituted')).toBe('');
    expect(raised('CH3CO2- and CF3-substituted')).toBe('');
    // (nitrite, amide and acetate are ions: IUPAC Red Book 2005, Table IX)
    expect(raised('NO2- and Cl-')).toBe('-|-');
    expect(raised('NO2-, H2O')).toBe('-');
    expect(raised('CH3CO2- and H2O')).toBe('-');
    for (const t of ['NO2- and 18-crown-6', 'NO2-, MeCN-H2O', 'NH2-, 2-MeTHF', 'HCO2-, Pd-C', 'NO2-, Pd-C, benzene', 'NO2-, Pd-C, toluene']) expect(raised(t), t).toBe('-');
    expect(raised('NO2− and CF3-substituted')).toBe('−');
  });
});
