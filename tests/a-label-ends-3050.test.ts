// @vitest-environment jsdom
//
// A label between two bonds (CO2 of an ester, CONH of an amide) meets the bond on its left with the left end of its text, so a command that puts the
// other bond on the left must show the label turned round (O2C, HNOC): left as it was, the ester was its reverse, another molecule. Every command that
// moves atoms is run over such labels and the drawing compared with itself before.
// no source needed: each drawing is compared with itself before the command.

import { restyleAlkyl } from '../src/text/alkyl-restyle';
import { describe, expect, it } from 'vitest';
import { drawingOfMany, structures } from '../src/cli/ops';
import { Editor } from '../src/editor/editor';
import { mirrorX, snapshot, transform } from '../src/editor/arrange';
import { Doc, type Atom, type Contents } from '../src/model';
import { atomPlacements, freePlacement, parseOwnTemplates, placeTemplate, templateFromAtoms } from '../src/chem/templates';
import { endLetters, groupText, labelBridge, leftOnPage } from '../src/chem/diatomic-bridge';
import { atomWarnings } from '../src/chem/warnings';
import { arrowStart } from '../src/chem/label-sides';
import { mergeAtom } from '../src/chem/join';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { cdxmlDrawing, copiedDrawing, insertDrawing, pastedElementListNote, ownDrawing } from '../src/io/clipboard';
import { readAsIn, speciesLeft, structuresLeft, withDrawnOut, withoutLeftOut } from '../src/io/extract-drawing';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf } from '../src/document/document';
import { Deck } from '../src/deck/deck';
import { smilesMolfile, toMolfile } from '../src/chem/molfile';
import { bracketsAround } from '../src/objects';
import { expandNumbered, repeatGroups } from '../src/chem/polymer';
import { withGroups } from '../src/chem/rgroup';
import { buildVariant, genericSites } from '../src/chem/markush';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { pushArrow, pushPins } from '../src/chem/mechanism';
import { alignLabels, labelAlignPatch } from '../src/chem/label-align';
import { expandBetween } from '../src/chem/expand-bridge';
import { INNER_ISOTOPE_NOTE, readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { addMolfile, molfileToSave } from '../src/io/chem-formats';
import { readCml, writeCml } from '../src/io/cml';
import { structureDoc } from '../src/sheet/structure-doc';
import { plainMeasure } from '../src/chem/reaction';
import { Renderer } from '../src/render/renderer';

(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
window.requestAnimationFrame = () => 0;
HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;

function editorOf(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.setTool('select');
  ed.selectAll();
  return ed;
}
const inchi = async (doc: Doc) => (await structures(doc)).map((x) => x.inchi).join('\n');
const allOf = (doc: Doc) => ({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });

const CHAIN = 'FCCCCC', RING = 'FC1CCCCC1', BESIDE = 'FCCC1CCCCC1';
/** A drawing with the label typed on its third or fourth atom, a fluorine at one side so that its two ends are told apart. */
async function made(label: string, smiles = CHAIN): Promise<{ doc: Doc; id: number }> {
  const { doc } = await drawingOfMany([{ text: smiles, kind: 'smiles' }]), id = [...doc.atoms.keys()][smiles === RING ? 3 : 2];
  doc.edit('Label', () => doc.updateAtom(id, { label }));
  return { doc, id };
}

/** A label set to run to the left, and read so, as the released version's Label Alignment had it: each bond at the end it is then on the side of. */
function runLeft(doc: Doc, id: number, more: Partial<Atom> = {}): void {
  doc.bulk(() => { doc.updateAtom(id, { just: 'left', ...more }); for (const bid of doc.adj.get(id)!) doc.updateBond(bid, { beginEnd: undefined, endEnd: undefined }); });
}

// (the last ones are typed from their other end, as they read the same turned round or are never shown so)
const reopened = (doc: Doc) => { const d = readCdxml(writeCdxml(doc)).doc; return { doc: d, id: [...d.atoms.values()].find((a) => a.label)!.id }; };

const LABELS = ['CO2', 'CONH', 'CH(OH)CH2', 'SO2NH', 'OCH2', 'CONMe', 'COO', 'C(O)NH', 'OCO', 'CH=N', '(CH2)2O', 'C(=O)O', 'CH2CO', 'CH=CHO', 'P(=O)(SMe)OP(=S)(OMe)'];

/** Clean Up pressed `n` times on a structure left untidy, which steps through its other ways round. */
const clean = (ed: Editor, n: number) => {
  const end = [...ed.doc.atoms.values()][0];
  ed.doc.edit('Move', () => ed.doc.updateAtom(end.id, { x: end.x + 4, y: end.y + 3 }));
  ed.selectAll();
  for (let k = 0; k < n; k++) ed.cleanUp();
};
const COMMANDS: [string, (ed: Editor, id: number) => unknown][] = [
  ['Rotate 180°', (ed) => ed.rotateBy(180)],
  ['Rotate by 37° around', (ed) => { for (let k = 0; k < 6; k++) ed.rotateBy(37); }],
  ['Flip Horizontal', (ed) => ed.flip('h')],
  ['Flip Vertical', (ed) => ed.flip('v')],
  ['Flip Horizontal, Keeping Configuration', (ed) => ed.flip('h', true)],
  ['Rotate in Perspective', async (ed) => { await ed.turnSelectionBy(0, 180, 0, false); }],
  ['3-D Rotation', async (ed) => { await ed.turnSelectionBy(30, 160, 20, true); }],
  ['Orient Like', (ed) => ed.reorient([{ atoms: [...ed.doc.atoms.keys()], f: (p) => ({ x: -p.x, y: -p.y }), mirror: false }])],
  ['Clean Up pressed again and again', (ed) => clean(ed, 4)],
  ['Clean Up after a rotation', (ed) => { ed.rotateBy(60); clean(ed, 1); }],
  ['Clean Up Reaction', (ed) => { ed.rotateBy(180); ed.cleanUpReaction(); }],
  ['Align and scale', (ed) => { ed.align('right'); ed.scaleSelection(1.5); ed.nudge(4, 9); }],
  ['Chair and back', (ed) => { for (const step of ['chair', 'flip', 'cw', 'boat', 'flat'] as const) { ed.selectAll(); ed.ringStep(step); } }],
  ['dragging an end across', (ed, id) => { const o = ed.doc.neighbors(id)[0], a = ed.doc.atoms.get(id)!; ed.doc.edit('Move', () => ed.doc.updateAtom(o.id, { x: 2.4 * a.x - 1.4 * o.x, y: 2 * a.y - o.y + 3 })); }],
];

describe('a label between two bonds through the commands that move atoms', () => {
  for (const [name, run] of COMMANDS) it(`${name} keeps the molecule`, async () => {
    const wrong: string[] = [];
    for (const label of LABELS) for (const smiles of name.startsWith('Chair') ? [RING, BESIDE] : [CHAIN, RING]) {
      const { doc, id } = await made(label, smiles), ed = editorOf(doc), was = await inchi(doc), steps = doc.topStep;
      await run(ed, id);
      if (await inchi(doc) !== was) wrong.push(`${label} in ${smiles}`);
      // (and as saved and opened again, and undone)
      if (await inchi(readCdxml(writeCdxml(doc)).doc) !== was) wrong.push(`${label} in ${smiles}, saved`);
      while (doc.topStep !== steps) doc.undo();
      if (doc.atoms.get(id)!.label !== label || await inchi(doc) !== was) wrong.push(`${label} in ${smiles}, undone`);
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('keeps a label with a double bond in it, in a ring drawn as a chair and walked round', async () => {
    for (const label of ['CH=CHCH2', 'CH2CH=CH']) {
      const { doc } = await made(label, RING), ed = editorOf(doc), was = await inchi(doc);
      for (const step of ['chair', 'cw', 'cw', 'ccw', 'flip', 'boat', 'flat'] as const) {
        ed.selectAll();
        ed.ringStep(step);
        expect(await inchi(doc), `${label} ${step}`).toBe(was);
      }
    }
  }, 60_000);

  it('shows the label turned round, and as it was after a second flip', async () => {
    const { doc, id } = await made('CO2'), ed = editorOf(doc);
    ed.flip('h');
    expect([doc.atoms.get(id)!.label, doc.atoms.get(id)!.just]).toEqual(['CO2', 'left']);
    ed.flip('h');
    expect(doc.atoms.get(id)!.just).toBe('auto');
  });

  it('keeps it as atoms beside the label are joined to others, or the label is given another bond', async () => {
    for (const label of LABELS) {
      for (const side of [0, 1]) {
        // (the atom beside the label joined to one drawn on the label's other side, a carbon too, so the molecule is the same one)
        const { doc, id } = await made(label), was = await inchi(doc), a = doc.atoms.get(id)!, beside = doc.neighbors(id)[side];
        let far = 0;
        doc.edit('Atom', () => { far = doc.addAtom(2.4 * a.x - 1.4 * beside.x, a.y + 30).id; });
        doc.edit('Join', () => mergeAtom(doc, far, beside.id));
        expect(await inchi(doc), `${label} joined`).toBe(was);
      }
    }
    const { doc, id } = await made('CO2'), second = labelBridge(doc, doc.atoms.get(id))!.second, a = doc.atoms.get(id)!;
    doc.edit('Bond', () => doc.addBond(id, doc.addAtom(a.x + 14, a.y - 1, 46).id, 1, 'dative'));
    expect(labelBridge(doc, doc.atoms.get(id))!.second).toBe(second);
  });

  it('leaves a label on the page alone when a template is put down beside it', async () => {
    for (const side of [0, 1]) for (const angle of [0, 2, Math.PI]) {
      const { doc, id } = await made('CONH'), { doc: acid, id: on } = await made('CO2H', 'CCC');
      const t = templateFromAtoms(acid, acid.atoms.keys(), 'Example', 'own-2')!, at = doc.neighbors(id)[side], second = labelBridge(doc, doc.atoms.get(id))!.second;
      expect(acid.atoms.get(on)!.label).toBe('CO2H');
      doc.edit('Template', () => placeTemplate(doc, t, { origin: at, scale: 14.4, angle, mirror: false }, { existing: new Map([[0, at.id]]) }));
      expect([labelBridge(doc, doc.atoms.get(id))!.second, doc.atoms.get(id)!.just]).toEqual([second, 'auto']);
    }
  });

  it('keeps it turned round when Label Alignment is set to Auto', async () => {
    const { doc, id } = await made('CO2'), was = await inchi(doc);
    editorOf(doc).flip('h');
    doc.edit('Label Alignment', () => doc.updateAtom(id, labelAlignPatch(doc, doc.atoms.get(id)!, 'auto')));
    expect(await inchi(doc)).toBe(was);
  });

  it('opens a label with brackets, saved running to the left, as it was typed', async () => {
    for (const label of ['CH(OH)CH2', 'C(O)NH', 'CH(CH3)O', 'P(t-Bu)2']) {
      const { doc, id } = await made(label);
      runLeft(doc, id);
      const again = readCdxml(writeCdxml(doc)).doc;
      expect([...again.atoms.values()].map((a) => a.label).filter(Boolean)).toContain(label);
      expect(await inchi(again), label).toBe(await inchi(doc));
    }
  });

  it('stays the same molecule whichever way Label Alignment lines it up, and says so where it can not', async () => {
    for (const label of LABELS) for (const flip of [false, true]) {
      const { doc, id } = await made(label), was = await inchi(doc);
      if (flip) editorOf(doc).flip('h');
      for (const v of ['left', 'right', 'center', 'right', 'auto', 'left'] as const) {
        doc.edit('Label Alignment', () => alignLabels(doc, [doc.atoms.get(id)!], v));
        expect(await inchi(doc), `${label} ${v}`).toBe(was);
      }
      // (and where the change comes some other way, with no look at the label)
      for (const just of ['left', 'right'] as const) { doc.edit('Label Alignment', () => doc.updateAtom(id, { just })); expect(await inchi(doc), `${label} ${just}`).toBe(was); }
    }
    const { doc, id } = await made('CONH'), ed = editorOf(doc), said: string[] = [];
    ed.say = (m) => said.push(m);
    ed.clearSelection(); ed.sel.atoms.add(id);
    ed.formatText({ kind: 'align', j: 'right' });
    expect(said.join()).toContain('CONH keeps its alignment');
    // (one at the end of a chain is lined up as it always was)
    const end = await made('CO2Me', 'CCC');
    expect(end.doc.edit('Label Alignment', () => alignLabels(end.doc, [end.doc.atoms.get(end.id)!], 'right'))).toBeNull();
    expect(end.doc.atoms.get(end.id)!.just).toBe('left');
  });

  it('leaves alone a label typed over by hand', async () => {
    const { doc: typed, id: at } = await made('CO2');
    typed.edit('Label', () => { typed.updateAtom(at, { label: 'CONH' }); for (const a of [...typed.atoms.values()]) typed.updateAtom(a.id, { x: -a.x }); });
    expect([typed.atoms.get(at)!.label, typed.atoms.get(at)!.just]).toEqual(['CONH', 'auto']);
  });

  it('keeps it in a picture of a drawing shown flipped, and in a saved template placed turned or flipped', async () => {
    for (const label of LABELS) {
      const { doc } = await made(label), was = await inchi(doc);
      const copy = new Doc();
      copy.restoreContents(doc.contents());
      copy.bulk(() => transform(copy, snapshot(copy, allOf(copy), plainMeasure(copy)), mirrorX(0), true));
      expect(await inchi(copy), `${label} picture`).toBe(was);
      for (const turned of [0, 180]) {
        if (turned) editorOf(doc).rotateBy(turned);
        const t = templateFromAtoms(doc, doc.atoms.keys(), 'Example', 'own-1')!;
        for (const [angle, mirror] of [[0, false], [Math.PI, false], [0, true], [2, true]] as const) {
          const page = new Doc();
          page.edit('Template', () => placeTemplate(page, t, { origin: { x: 100, y: 100 }, scale: 14.4, angle, mirror }));
          expect(await inchi(page), `${label} template saved at ${turned}, placed at ${angle}${mirror ? ' flipped' : ''}`).toBe(was);
        }
      }
    }
  }, 60_000);

  it('keeps what a metal is bonded to, with a label typed from its other end', async () => {
    const wrong: string[] = [];
    for (const label of ['C(=O)NH', 'C(=O)O', 'OCO', 'NHCH=N', 'CH=NO', 'C(=NH)NH', 'CONH', 'C(O)NH']) for (const ch of [undefined, ...[...label].flatMap((c, k) => (/[NO]/.test(c) ? [k] : []))]) {
      const { doc, id } = await made(label), a = doc.atoms.get(id)!;
      const bond = doc.edit('Bond', () => doc.addBond(id, doc.addAtom(a.x + 1, a.y - 20, 46).id, 1, 'dative', ch === undefined ? {} : { beginAttach: ch }).id);
      const from = () => groupText(labelBridge(doc, doc.atoms.get(id))!.graph, -1, arrowStart(doc, doc.bonds.get(bond)!), 0);
      const was = [from(), await inchi(doc)];
      editorOf(doc).rotateBy(180);
      if (from() !== was[0] || await inchi(doc) !== was[1]) wrong.push(`${label} from ${ch}: ${doc.atoms.get(id)!.label} from ${doc.bonds.get(bond)!.beginAttach}`);
    }
    expect(wrong).toEqual([]);
  });

  /** The molecules drawn, without the metals, which are written apart from what gives them a lone pair. */
  const bare = async (doc: Doc): Promise<string> => (await structures(doc)).flatMap((x) => x.smiles!.split('.')).filter((x) => x !== '[Pd]').join('.');
  /** How many bonds each metal's donor atom is from the end of the label on the fluorine's side. */
  const donors = (doc: Doc, id: number): number[] => {
    const link = labelBridge(doc, doc.atoms.get(id))!, side = (bid: number) => { const b = doc.bonds.get(bid)!, far = b.a1 === id ? b.a2 : b.a1; return reaches(doc, far, id); };
    const own = doc.adj.get(id)!.filter((bid) => doc.bonds.get(bid)!.display !== 'dative'), ofF = own.find(side)!, dist = new Map([[ofF === link.second ? link.at : 0, 0]]);
    for (const [k, d] of dist) for (const b of link.graph.bonds) { const to = b.a === k ? b.b : b.b === k ? b.a : -1; if (to >= 0 && !dist.has(to)) dist.set(to, d + 1); }
    return doc.adj.get(id)!.filter((bid) => doc.bonds.get(bid)!.display === 'dative').map((bid) => dist.get(arrowStart(doc, doc.bonds.get(bid)!))!);
  };
  /** Whether the fluorine is on this side of the label. */
  const reaches = (doc: Doc, from: number, without: number): boolean => {
    const seen = new Set([without, from]);
    for (const x of seen) if (x !== without) { if (doc.atoms.get(x)!.z === 9) return true; for (const n of doc.neighbors(x)) seen.add(n.id); }
    return false;
  };
  const metal = (doc: Doc, id: number, dx: number, dy: number, ch?: number) => doc.edit('Bond', () => { const a = doc.atoms.get(id)!; doc.addBond(id, doc.addAtom(a.x + dx, a.y + dy, 46).id, 1, 'dative', ch === undefined ? {} : { beginAttach: ch }); });

  it('stays as it is when a metal is drawn to it, on either side', async () => {
    for (const label of ['NHCH2', 'OCH2', 'CH2NH', 'NHCO', 'CONH', 'NHNH', 'CH2NHCH2']) for (const smiles of [CHAIN, 'CCCCCF']) for (const [dx, dy] of [[0, 14], [3, 14], [-3, -14], [14, 3]]) {
      const { doc, id } = await made(label, smiles), was = await bare(doc);
      metal(doc, id, dx, dy);
      expect(await bare(doc), `${label} in ${smiles}, metal at ${dx}, ${dy}`).toBe(was);
    }
  });

  it('keeps a metal on an inner N, and two metals on NHNH, where they are', async () => {
    for (const [label, chars] of [['CH2NHCH2CH2NHCH2', [3]], ['CH2NHCH2CH2NHCH2', [11]], ['NHNH', [0, 2]], ['NHCH2CH2NH', [0]]] as [string, number[]][]) for (const step of ['h', 'v', '180'] as const) {
      const { doc, id } = await made(label), plain = await bare(doc);
      chars.forEach((ch, k) => metal(doc, id, k ? 5 : -5, 14, ch));
      const was = donors(doc, id), ed = editorOf(doc);
      if (step === '180') ed.rotateBy(180); else ed.flip(step);
      expect(donors(doc, id), `${label} ${chars} ${step}`).toEqual(was);
      expect(await bare(doc), `${label} ${chars} ${step}`).toBe(plain);
    }
  });

  it('keeps it as both of its neighbors are joined to other atoms', async () => {
    for (const label of ['CO2', 'CONH', 'OCH2', 'CH(OH)CH2']) for (const flip of [false, true]) {
      const { doc, id } = await made(label, 'CCC'), [left, mid, right] = [...doc.atoms.values()];
      expect(mid.id === id || right.id === id).toBe(true);
      doc.edit('Label', () => { doc.updateAtom(id, { label: null }); doc.updateAtom(mid.id, { label }); });
      // (a fluorine and a chlorine on the other side of where each neighbor is, joined to it)
      doc.edit('Mark', () => { doc.updateAtom(left.id, { z: 9 }); doc.updateAtom(right.id, { z: 17 }); });
      const was = await inchi(doc), d = flip ? -1 : 1;
      const [p, q] = doc.edit('Atoms', () => [doc.addAtom(mid.x + d * 14, mid.y + 5, 9).id, doc.addAtom(mid.x - d * 14, mid.y + 5, 17).id]);
      doc.edit('Join', () => { mergeAtom(doc, p, left.id); mergeAtom(doc, q, right.id); });
      expect(await inchi(doc), `${label} ${flip}`).toBe(was);
    }
  });

  it('keeps a mass number on a centered C2H4 as it is rotated', async () => {
    const { doc, id } = await made('C2H4');
    doc.edit('Isotope', () => doc.updateAtom(id, { isotope: 13, ...labelAlignPatch(doc, doc.atoms.get(id)!, 'center') }));
    const was = await inchi(doc);
    for (const deg of [180, 90, 90]) { editorOf(doc).rotateBy(deg); expect(await inchi(doc), `${deg}`).toBe(was); }
  });

  it('leaves each bond at the character it is drawn to, by hand and as it goes from a single to a triple bond and back', async () => {
    for (const side of [0, 1]) {
      const { doc, id } = await made('CONH'), bonds = [...doc.adj.get(id)!], second = labelBridge(doc, doc.atoms.get(id))!.second, drawn = await inchi(doc);
      // (each drawn to the end it is not on the side of)
      doc.edit('Bond', () => { for (const bid of bonds) doc.updateBond(bid, { [doc.bonds.get(bid)!.a1 === id ? 'beginAttach' : 'endAttach']: bid === second ? 0 : 2 }); });
      const was = await inchi(doc);
      expect(was).not.toBe(drawn);
      for (const order of [2, 3, 1]) doc.edit('Bond', () => doc.updateBond(bonds[side], { order }));
      expect(await inchi(doc)).toBe(was);
    }
  });

  it('types a label from its other end with the hydrogens after their atom', async () => {
    const { doc, id } = await made('CH=NNH'), was = await inchi(doc);
    editorOf(doc).rotateBy(180);
    expect(doc.atoms.get(id)!.label).toBe('NHN=CH');
    expect(await inchi(doc)).toBe(was);
  });
});

describe('a label in a structure that is put together turned', () => {
  const way = (deg: number, r = 14.4) => ({ x: r * Math.cos((deg * Math.PI) / 180), y: r * Math.sin((deg * Math.PI) / 180) });
  let seen = 0;
  const ofSmiles = async (smiles: string) => inchi((await drawingOfMany([{ text: smiles, kind: 'smiles' }])).doc);

  it('keeps the molecule of a drawn R group, whichever way its bond points', async () => {
    // no source needed: each SMILES is the same structure written out
    for (const [label, smiles] of [['CO2', 'ClC(=O)OCF'], ['CONH', 'ClC(=O)NCF'], ['OCH2', 'ClOCCF']]) for (const inner of [false, true]) {
      const drawing = new Doc();
      drawing.edit('draw', () => {
        const at = [0, 1, 2, 3, 4].map((k) => ({ x: k * 14.4, y: k % 2 ? 3 : 0 })), n = inner ? 1 : 0;
        const ids = [drawing.addAtom(at[0].x, at[0].y, 0, { attach: 'Wavy' }).id, ...(inner ? [drawing.addAtom(at[1].x, at[1].y, 6).id] : []), drawing.addAtom(at[1 + n].x, at[1 + n].y, 6, { label }).id, drawing.addAtom(at[2 + n].x, at[2 + n].y, 6, { label: 'CH2F' }).id];
        for (let k = 1; k < ids.length; k++) drawing.addBond(ids[k - 1], ids[k]);
      });
      const want = await ofSmiles(inner ? smiles.replace('Cl', 'ClC') : smiles);
      for (const deg of [0, 90, 135, 180, 225, 300]) {
        const doc = new Doc();
        doc.edit('core', () => { const r = doc.addAtom(way(deg).x, way(deg).y, 6, { label: 'R1' }); doc.addBond(doc.addAtom(0, 0, 17).id, r.id); });
        const value = { drawing: drawing.contents() };
        expect(await inchi(withGroups(doc, doc.atoms.keys(), { R1: value })), `${label} at ${deg}`).toBe(want);
        expect(await inchi(buildVariant(doc, doc.atoms.keys(), genericSites(doc, doc.atoms.keys()), [value])), `${label} at ${deg}, Expand Generic Structure`).toBe(want);
      }
    }
  });

  it('keeps the molecule of a group at each place of a variable attachment', async () => {
    const doc = new Doc();
    let ring: number[] = [];
    doc.edit('draw', () => {
      ring = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(way(60 * k).x, way(60 * k).y).id);
      ring.forEach((a, k) => doc.addBond(a, ring[(k + 1) % 6], k % 2 ? 1 : 2));
      doc.addBond(ring[0], doc.addAtom(28.8, 0, 17).id);
      const ids = [doc.addAtom(0, 0, 0, { multi: ring.slice(1), variable: true, ringOf: ring }).id, doc.addAtom(-20, -20).id, doc.addAtom(-34, -18, 6, { label: 'CO2' }).id, doc.addAtom(-48, -22).id];
      for (let k = 1; k < 4; k++) doc.addBond(ids[k - 1], ids[k]);
    });
    const sites = genericSites(doc, doc.atoms.keys());
    // no source needed: the same structures written out, ortho, meta, para, meta and ortho
    const [o, m, p] = await Promise.all(['COC(=O)Cc1ccccc1Cl', 'COC(=O)Cc1cccc(Cl)c1', 'COC(=O)Cc1ccc(Cl)cc1'].map(ofSmiles));
    const got = [];
    for (const at of ring.slice(1)) got.push(await inchi(buildVariant(doc, doc.atoms.keys(), sites, [String(at)])));
    expect(got).toEqual([o, m, p, m, o]);
  });

  it('has each unit of a numbered repeat group the same way round, wherever the chain goes on', async () => {
    // no source needed: the chains written out, each label one way round or the other as the drawing has it
    const want = { CO2: ['FCC(=O)OCC(=O)OCl', 'FCOC(=O)COC(=O)Cl'], CONH: ['FCC(=O)NCC(=O)NCl', 'FCNC(=O)CNC(=O)Cl'] };
    for (const label of ['CO2', 'CONH'] as const) for (const deg of [0, 40, 60, 80, 280, 300, 320]) {
      const doc = new Doc(), on = way(deg);
      doc.edit('draw', () => {
        const at = [{ x: -14.4, y: 3 }, { x: 0, y: 0 }, { x: 14.4, y: 3 }, { x: 14.4 + on.x, y: 3 + on.y }], ids = at.map((p, i) => doc.addAtom(p.x, p.y, [9, 6, 6, 17][i], i === 2 ? { label } : {}).id);
        for (let i = 1; i < 4; i++) doc.addBond(ids[i - 1], ids[i]);
        const [l, r] = bracketsAround({ x1: -7, y1: -6, x2: 14.4 + on.x / 2, y2: 9 }, 'square');
        doc.addShape({ ...l, bracketPair: 1 }); doc.addShape({ ...r, repeat: '2', bracketPair: 1 });
      });
      const out = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))?.doc;
      if (!out || out.atoms.size === doc.atoms.size) continue;
      const a = [...doc.atoms.values()].find((x) => x.label)!, link = labelBridge(doc, a)!, last = doc.bonds.get(link.second)!, ends = [last.a1, last.a2].map((id) => doc.atoms.get(id)!.z);
      expect(await inchi(out), `${label} ${deg}`).toBe(await ofSmiles(want[label][ends.includes(17) ? 0 : 1]));
      seen++;
    }
    expect(seen).toBeGreaterThan(5);
  });

  it('keeps the molecule of an amine that Draw Next Intermediate turns to meet a carbocation', async () => {
    // no source needed: the ammonium ions written out, the amine being one ester or its reverse by the way it is drawn
    const ions = { ester: await ofSmiles('C[NH+](C(CCCC)CCCC)CC(=O)OCF'), reverse: await ofSmiles('C[NH+](C(CCCC)CCCC)COC(=O)CF') };
    for (const deg of [0, 60, 120, 180, 240, 300]) for (const from of [90, 270]) {
      const doc = new Doc(), far = way(from, 60);
      let ends = { n: 0, c: 0 };
      doc.edit('draw', () => {
        const turned = (x: number, y: number, z = 6, more = {}) => { const u = way(deg, 1); return doc.addAtom(far.x + x * u.x - y * u.y, far.y + x * u.y + y * u.x, z, more).id; };
        const c = doc.addAtom(0, 0, 6, { charge: 1 }).id, n = turned(0, 0, 7), ch2 = turned(14, 4), co2 = turned(28, 0, 6, { label: 'CO2' });
        // (the larger of the two, so that the amine is the one brought to it)
        for (const s of [120, 240]) for (let k = 1, last = c; k < 5; k++) { const p = way(from + s, 14.4 * k), q = doc.addAtom(p.x, p.y + (k % 2 ? 4 : 0)).id; doc.addBond(last, q); last = q; }
        doc.addBond(n, turned(-10, 10)); doc.addBond(n, ch2); doc.addBond(ch2, co2); doc.addBond(co2, turned(42, 5, 6, { label: 'CH2F' }));
        ends = { n, c };
      });
      // no source needed: only which of the two esters above the drawing shows
      const amine = (await structures(doc)).map((x) => x.smiles).join(), want = amine.includes('C(=O)OCF') ? ions.ester : ions.reverse;
      const arrow = pushArrow(doc, plainMeasure(doc), { kind: 'atom', id: ends.n }, { kind: 'atom', id: ends.c })!;
      doc.edit('arrow', () => doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5, tail: arrow.tail, head: arrow.head, sweep: arrow.sweep, ...(arrow.bez ? { bez: arrow.bez } : {}), pin: pushPins(doc, arrow) }));
      const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
      expect(await inchi(out), `${deg} ${from}`).toBe(want);
    }
  });
});

const picture = { async picture() { return { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', png: new Uint8Array([1]), box: { x1: 0, y1: 0, x2: 9, y2: 9 }, w: 9, h: 9 }; }, async svgToPng() { return new Uint8Array([1]); }, async smiles() { return null; } };
/** The ways to save a drawing and open it again. */
const WAYS: [string, (doc: Doc) => Doc | Promise<Doc>][] = [
  ['CDXML', (doc) => readCdxml(writeCdxml(doc)).doc],
  ['CDX', (doc) => readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(doc)))).doc],
  ['copy and paste', (doc) => { const page = new Doc(); insertDrawing(page, ownDrawing(writeCdxml(doc)), { x: 50, y: 70 }); return page; }],
  ['PowerPoint', async (doc) => {
    const blank = Deck.blank(new Doc()), out = new Doc();
    const bytes = await writePptx({ size: blank.size, master: blank.master, slides: [{ layout: 'blank', doc, notes: '' }] } as unknown as Parameters<typeof writePptx>[0], picture as unknown as PptxOptions);
    out.restoreContents(readPptx(bytes).slides[0].contents);
    return out;
  }],
  ['Word', async (doc) => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal), out = new Doc();
    const bytes = await writeDocx({ ...d, runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'drawing', contents: doc.contents() } } }, picture as unknown as DocxDeps);
    const back = Object.values((await readDocx(bytes)).doc.objects).find((o) => o.kind === 'drawing') as { contents: Contents };
    out.restoreContents(back.contents);
    return out;
  }],
];

describe('a label between two bonds, saved and opened again', () => {
  /** What a label can have that a file says with it: characters styled by hand, a mass number, an atom number, a metal, a wedge, Label Alignment. */
  const WITH: [string, (doc: Doc, id: number) => void][] = [
    ['nothing more', () => {}],
    ['an italic letter', (doc, id) => doc.updateAtom(id, { labelMarks: '/'.padEnd(doc.atoms.get(id)!.label!.length, '.') })],
    ['lowered numbers', (doc, id) => doc.updateAtom(id, { labelMarks: [...doc.atoms.get(id)!.label!].map((c) => (/\d/.test(c) ? '_' : '.')).join('') })],
    ['a mass number', (doc, id) => doc.updateAtom(id, { isotope: 13 })],
    ['an atom number', (doc, id) => doc.updateAtom(id, { mapNo: 4 })],
    ['Label Alignment Center', (doc, id) => doc.updateAtom(id, labelAlignPatch(doc, doc.atoms.get(id)!, 'center'))],
    ['Label Alignment Right', (doc, id) => doc.updateAtom(id, labelAlignPatch(doc, doc.atoms.get(id)!, 'right'))],
  ];
  /** The molecule, and the atoms beside the one with an atom number. */
  const all = async (doc: Doc) => {
    const ids = [...doc.atoms.keys()], [, , , counts, ...lines] = toMolfile(doc, ids, '', { maps: true } as never).molblock.split('\n'), n = Number(counts.slice(0, 3));
    const mapped = lines.slice(0, n).findIndex((l) => Number(l.slice(60, 63)) === 4);
    const beside = lines.slice(n, n + Number(counts.slice(3, 6))).map((l) => [Number(l.slice(0, 3)) - 1, Number(l.slice(3, 6)) - 1]).filter((b) => b.includes(mapped)).map((b) => lines[b[0] === mapped ? b[1] : b[0]].slice(31, 34).trim());
    return `${await inchi(doc)} ${beside.sort().join()}`;
  };
  for (const [way, save] of WAYS) it(`${way}: stays the same molecule, rotated or flipped and saved again and again`, async () => {
    const wrong: string[] = [];
    for (const label of LABELS) for (const [what, set] of WITH) {
      const { doc, id } = await made(label);
      doc.edit('Label', () => set(doc, id));
      const was = await all(doc);
      let now = doc;
      for (const step of ['none', '180', 'h', '90', '90'] as const) {
        const ed = editorOf(now);
        if (step === 'h') ed.flip('h'); else if (step !== 'none') ed.rotateBy(Number(step));
        now = await save(now);
        if (await all(now) !== was) { wrong.push(`${label} with ${what}, ${step}`); break; }
      }
    }
    expect(wrong).toEqual([]);
  }, 300_000);

  it('keeps what Label Alignment made of it as it is saved and opened, changed and saved again', async () => {
    const wrong: string[] = [];
    for (const label of LABELS) for (const [way, save] of WAYS.slice(0, 3)) for (const v of ['left', 'right'] as const) {
      const { doc, id } = await made(label), file = await save(doc), at = [...file.atoms.values()].find((a) => a.label)!.id;
      for (const [d, k] of [[doc, id], [file, at]] as const) {
        d.edit('Label Alignment', () => d.updateAtom(k, labelAlignPatch(d, d.atoms.get(k)!, v)));
        const want = await inchi(d), once = await save(d);
        if (await inchi(once) !== want || await inchi(await save(once)) !== want) wrong.push(`${label} ${v} ${way}${d === file ? ', opened' : ''}`);
        // (a version before this one tells which atom each bond meets by the text alone)
        editorOf(once).rotateBy(180);
        if (await inchi(await save(once)) !== want) wrong.push(`${label} ${v} ${way}, rotated`);
      }
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  /** Which atom inside a label each of its bonds meets in a file, as the element and what is on it. */
  const innerEnds = (file: string): string[] => {
    const f = new DOMParser().parseFromString(file, 'application/xml').querySelector('n > fragment')!, kids = [...f.children], nodes = kids.filter((k) => k.nodeName === 'n'), lines = kids.filter((k) => k.nodeName === 'b');
    const z = (id: string | null) => nodes.find((n) => n.getAttribute('id') === id)?.getAttribute('Element') ?? '6', isPoint = (id: string | null) => nodes.find((n) => n.getAttribute('id') === id)?.getAttribute('NodeType') === 'ExternalConnectionPoint';
    const others = (id: string | null) => lines.filter((b) => [b.getAttribute('B'), b.getAttribute('E')].includes(id)).map((b) => (b.getAttribute('B') === id ? b.getAttribute('E') : b.getAttribute('B')));
    return nodes.filter((n) => isPoint(n.getAttribute('id'))).map((n) => { const [k] = others(n.getAttribute('id')); return `${z(k)}:${others(k).filter((o) => !isPoint(o)).map(z).sort().join()}`; });
  };

  it('has the atoms inside a label in the file joined as its text says, for other programs', async () => {
    for (const label of ['CO2', 'CONH', 'SO2NH', 'OCH2', 'CH(OH)CH2', 'CH2CO']) {
      const { doc, id } = await made(label), drawn = innerEnds(writeCdxml(doc)), file = readCdxml(writeCdxml(doc)).doc, at = [...file.atoms.values()].find((a) => a.label)!.id;
      editorOf(file).rotateBy(180);
      expect(innerEnds(writeCdxml(file)), `${label} rotated`).toEqual(drawn);
      // (each bond drawn to the other end's letter by hand)
      const [first, last] = endLetters(file.atoms.get(at)!.label!), now = [...file.adj.get(at)!], onLeft = leftOnPage(file, file.atoms.get(at)!);
      file.edit('Bond', () => { for (const bid of now) file.updateBond(bid, { [file.bonds.get(bid)!.a1 === at ? 'beginAttach' : 'endAttach']: bid === onLeft ? last : first }); });
      const turned = innerEnds(writeCdxml(file));
      expect(turned, `${label} turned`).toEqual([...drawn].reverse());
      // (as in the same drawing written afresh, which has nothing of the old file)
      const fresh = new Doc();
      fresh.restoreContents(file.contents());
      expect(innerEnds(writeCdxml(fresh)), `${label} afresh`).toEqual(turned);
      expect(id).toBeGreaterThan(0);
    }
  });

  it('has them so when a wedge beside the label is reversed', async () => {
    for (const label of ['CO2', 'CONH', 'CH(OH)CH2']) for (const side of [0, 1]) {
      const { doc } = await made(label), points = (d: Doc) => [...innerEnds(writeCdxml(d))].join(' ');
      for (const d of [doc, readCdxml(writeCdxml(doc)).doc]) {
        const was = points(d), id = [...d.atoms.values()].find((a) => a.label)!.id, b = d.bonds.get([...d.adj.get(id)!][side])!;
        d.edit('Wedge', () => d.updateBond(b.id, { display: 'wedge' }));
        expect(points(d), `${label} ${side}`).toBe(was);
        d.edit('Wedge', () => d.updateBond(b.id, { a1: b.a2, a2: b.a1 }));
        expect(points(d), `${label} ${side} reversed`).toBe(was);
      }
    }
  });

  /** A file as an earlier version wrote it: the label as typed though it runs left, and no tag saying so. */
  const earlier = (doc: Doc, label: string, face = 96): string => {
    const file = writeCdxml(doc).replace(/<objecttag[^>]*label (?:direction|ends)[^>]*?(?:\/>|>\s*<\/objecttag>)/g, ''), t = /(<fragment[^>]*>(?:(?!<\/fragment>)[\s\S])*<\/fragment>\s*<t [^>]*>)([\s\S]*?)(<\/t>)/.exec(file)!;
    return file.replace(t[0], `${t[1]}<s font="3" size="10" face="${face}">${label}</s>${t[3]}`);
  };

  it('opens a label with brackets that an earlier version saved as typed, its neighbor moved since, and says so', async () => {
    for (const label of ['CH(OH)CH2', 'C(O)NH', 'CH(Ph)CH2', 'N(Ph)CO']) {
      const { doc, id } = await made(label);
      runLeft(doc, id);
      const was = await inchi(doc), b = doc.bonds.get(doc.adj.get(id)![0])!, n = doc.atoms.get(b.a1 === id ? b.a2 : b.a1)!;
      // (the atoms inside the label say where the neighbor was)
      const moved = earlier(doc, label).replace(/<n id="(\d+)" p="[^"]*/g, (all, k) => (Number(k) === n.id ? `<n id="${k}" p="${n.x + 1} ${n.y + 4}` : all)), read = readCdxml(moved);
      expect(await inchi(read.doc), label).toBe(was);
      expect(read.stats.notes?.join(' '), label).toContain(`“${label}”`);
      // (saved here, it says by itself how it reads)
      const changed = read.doc;
      changed.edit('Move', () => { const a = [...changed.atoms.values()].find((x) => x.label)!; changed.updateAtom(a.id, { x: a.x + 1 }); });
      const again = readCdxml(writeCdxml(changed));
      expect(await inchi(again.doc), label).toBe(was);
      expect(again.stats.notes ?? [], label).toEqual([]);
    }
  });

  it('keeps a styled label of an older file, and says nothing of it once saved, as the drawing style is changed', async () => {
    for (const label of ['CH(OH)CH2', 'C(O)NH', 'CONH']) for (const styled of [false, true]) {
      const { doc, id } = await made(label);
      runLeft(doc, id, styled ? { labelMarks: '/'.padEnd(label.length, '.') } : {});
      const was = await inchi(doc), file = readCdxml(earlier(doc, label, styled ? 2 : 96)).doc, opened = await inchi(file);
      if (label !== 'CONH') expect(opened, label).toBe(was);
      file.edit('Style', () => file.setStyle({ ...file.style, labelSize: 14 }));
      const again = readCdxml(writeCdxml(file));
      expect(await inchi(again.doc), `${label} ${styled}`).toBe(opened);
      expect(again.stats.notes ?? [], `${label} ${styled}`).toEqual([]);
    }
  });

  it('opens a styled label at the end of a chain that an earlier version saved as typed, as it was shown', async () => {
    for (const label of ['OC(O)Me', 'CO2Me', 'C(O)OMe', 'NHC(O)Me']) {
      const { doc } = await drawingOfMany([{ text: 'CCC', kind: 'smiles' }]), id = [...doc.atoms.values()].sort((p, q) => q.x - p.x)[0].id;
      // (told to run back over the chain it is at the end of)
      runLeft(doc, id, { label, labelMarks: '/'.repeat(label.length) });
      const was = await inchi(doc);
      expect(await inchi(readCdxml(earlier(doc, label, 2)).doc), label).toBe(was);
      expect(await inchi(readCdxml(writeCdxml(doc)).doc), label).toBe(was);
    }
  });

  it('opens a label between neighbors one above the other as it was saved, whichever way its places are rounded', async () => {
    for (const label of ['CONH', 'CHMeO', 'CO2']) for (const dx of [0.02, 0.022, 0.024, 0.025, 0.026, 0.028, 0.03].flatMap((x) => [x, -x])) {
      const { doc, id } = await made(label), a = doc.atoms.get(id)!, [p, q] = doc.neighbors(id);
      doc.edit('Move', () => { doc.updateAtom(p.id, { x: a.x - 7 + dx, y: a.y + 12.5 }); doc.updateAtom(q.id, { x: a.x - 7, y: a.y - 12.5 }); });
      const was = await inchi(doc);
      for (const [way, save] of WAYS.slice(0, 3)) expect(await inchi(await save(await save(doc))), `${label} ${dx} ${way}`).toBe(was);
    }
  });

  it('keeps a mass number on a stacked C2H4 with a metal as it is rotated and saved', async () => {
    const { doc, id } = await made('C2H4'), a = doc.atoms.get(id)!;
    doc.edit('Isotope', () => doc.updateAtom(id, { isotope: 13, ...labelAlignPatch(doc, a, 'center') }));
    doc.edit('Bond', () => doc.addBond(id, doc.addAtom(a.x + 3, a.y + 14, 46).id, 1, 'dative'));
    const was = await inchi(doc);
    editorOf(doc).rotateBy(180);
    for (const [way, save] of WAYS.slice(0, 3)) expect(await inchi(await save(doc)), way).toBe(was);
  });

  it('opens a label with like ends that an earlier version saved as typed as it was shown', async () => {
    for (const label of ['CH2CH(OH)CH2CH2', 'CH2C(O)CH2CH2']) {
      const { doc, id } = await made(label);
      runLeft(doc, id);
      const file = writeCdxml(doc).replace(/<objecttag[^>]*label (?:direction|ends)[^>]*?(?:\/>|>\s*<\/objecttag>)/g, ''), t = /(<fragment[^>]*>(?:(?!<\/fragment>)[\s\S])*<\/fragment>\s*<t [^>]*>)([\s\S]*?)(<\/t>)/.exec(file)!;
      const old = file.replace(t[0], `${t[1]}<s font="3" size="10" face="96">${label}</s>${t[3]}`);
      expect(old).not.toBe(file);
      expect(await inchi(readCdxml(old).doc), label).toBe(await inchi(doc));
    }
  });

  it('keeps a centered label of a file the same molecule, flipped or rotated and saved', async () => {
    for (const label of ['CO2', 'CONH', 'SO2NH', 'OCH2', 'CH(OH)CH2']) for (const step of ['h', '180'] as const) {
      const { doc, id } = await made(label);
      const file = readCdxml(writeCdxml(doc).replace(/<t [^>]*LabelAlignment[^>]*>/g, (t) => t.replace(/ (?:LabelJustification|LabelAlignment|Justification)="\w+"/g, '').replace('<t ', '<t LabelJustification="Center" LabelAlignment="Center" Justification="Center" ')).replace(/ LabelDisplay="\w+"/, '')).doc;
      const a = [...file.atoms.values()].find((x) => x.label)!;
      expect(a.centred).toBe(true);
      const was = await inchi(file);
      if (step === 'h') editorOf(file).flip('h'); else editorOf(file).rotateBy(180);
      expect(await inchi(file), `${label} ${step}`).toBe(was);
      for (const [way, save] of WAYS.slice(0, 3)) expect(await inchi(await save(await save(file))), `${label} ${step} ${way}`).toBe(was);
      expect(id).toBeGreaterThan(0);
    }
  });

  it('copies an amide, and makes a template of it, without the atom its hydrogen bond is to', async () => {
    for (const label of ['CONH', 'CO2', 'SO2NH', 'CH(OH)CH2']) for (const side of [-1, 1]) for (const up of [-1, 1]) {
      // (the label typed with the hydrogen bond there, which it runs by)
      const { doc, id } = await made('C'), a = doc.atoms.get(id)!, part = [...doc.atoms.keys()];
      let other = 0;
      doc.edit('Hydrogen bond', () => { other = doc.addAtom(a.x + side * 14, a.y + up * 8, 8).id; doc.addBond(id, other, 1, 'hydrogen'); });
      doc.edit('Label', () => doc.updateAtom(id, { label }));
      // (the drawing's own, without the water the hydrogen bond is to)
      const want = (await inchi(doc)).replace('.H2O', '').replace(';1H2', '').replace(/;(?=\/|$)/g, '');
      const sel = { atoms: new Set(part), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
      for (const bid of doc.bonds.keys()) if (doc.bonds.get(bid)!.display !== 'hydrogen') sel.bonds.add(bid);
      expect(await inchi(copiedDrawing(doc, sel)), `${label} copied`).toBe(want);
      const page = new Doc(), t = templateFromAtoms(doc, part, 'Example', 'own-9')!;
      page.edit('Template', () => placeTemplate(page, t, { origin: { x: 100, y: 100 }, scale: 14.4, angle: 0, mirror: false }));
      expect(await inchi(page), `${label} template`).toBe(want);
    }
  });

  it('keeps a mass number in (CH2)2 and (CH2)3, and a metal on one N of NHNH, at the same end', async () => {
    for (const label of ['(CH2)2', '(CH2)3', 'NHNH']) for (const step of ['h', 'v', '180'] as const) {
      const { doc, id } = await made(label), a = doc.atoms.get(id)!;
      doc.edit('Label', () => {
        if (label !== 'NHNH') { doc.updateAtom(id, { isotope: 13 }); return; }
        doc.addBond(id, doc.addAtom(a.x + 3, a.y - 14, 46).id, 1, 'dative');
      });
      const was = await inchi(doc), ed = editorOf(doc);
      if (step === '180') ed.rotateBy(180); else ed.flip(step);
      expect(await inchi(doc), `${label} ${step}`).toBe(was);
      for (const [way, save] of WAYS.slice(0, 3)) expect(await inchi(await save(doc)), `${label} ${step} ${way}`).toBe(was);
    }
  });

  it('is the same molecule in a Chem4Word structure, rotated or flipped', async () => {
    for (const label of LABELS) {
      const { doc } = await made(label), was = await inchi(doc);
      editorOf(doc).flip('h');
      expect(await inchi(structureDoc(readCml(writeCml(doc.contents(), 'example'))!, doc.style)), label).toBe(was);
    }
  });

  it('opens a label with brackets that an earlier version saved as typed, and not as drawn, as it was shown', async () => {
    for (const label of ['CH(OH)CH2', 'C(O)NH', 'CH(Ph)CH2', 'N(Ph)CO']) {
      const { doc, id } = await made(label);
      runLeft(doc, id);
      const file = writeCdxml(doc), t = /(<fragment[^>]*>(?:(?!<\/fragment>)[\s\S])*<\/fragment>\s*<t [^>]*>)([\s\S]*?)(<\/t>)/.exec(file)!;
      const old = file.replace(t[0], `${t[1]}<s font="3" size="10" face="96">${label}</s>${t[3]}`);
      expect(old).not.toBe(file);
      expect(await inchi(readCdxml(old).doc), label).toBe(await inchi(doc));
    }
  });

  it('stays so as it is centered and set to run by its bonds again', async () => {
    for (const label of LABELS) {
      const { doc, id } = await made(label), was = await inchi(doc);
      editorOf(doc).flip('h');
      for (const v of ['center', 'auto', 'center'] as const) {
        doc.edit('Label Alignment', () => doc.updateAtom(id, labelAlignPatch(doc, doc.atoms.get(id)!, v)));
        expect(await inchi(doc), `${label} ${v}`).toBe(was);
      }
    }
  });

  it('keeps R and S as it is rotated, and its mass number on its atom', async () => {
    for (const label of ['CHMeO', 'CH(OH)CH2', 'CHFCH2', 'CH2CH(OH)', 'CHDCH2', 'C(CN)HO', 'CHBrCH=CH']) for (const side of [0, 1]) {
      const { doc, id } = await made(label), b = doc.bonds.get([...doc.adj.get(id)!][side])!;
      doc.edit('Wedge', () => { doc.removeBond(b.id); doc.addBond(id, b.a1 === id ? b.a2 : b.a1, 1, 'wedge'); });
      const was = await inchi(doc);
      for (const deg of [180, 90, 90]) { editorOf(doc).rotateBy(deg); expect(await inchi(doc), `${label} ${side}`).toBe(was); }
    }
    const { doc, id } = await made('CH2CH2');
    doc.edit('Isotope', () => doc.updateAtom(id, { isotope: 13 }));
    const was = await inchi(doc);
    editorOf(doc).rotateBy(180);
    expect(await inchi(doc)).toBe(was);
  });

  it('comes out of a template centered, and with a variable attachment, as it was drawn', async () => {
    for (const label of LABELS) {
      const { doc, id } = await made(label), was = await inchi(doc);
      doc.edit('Label Alignment', () => doc.updateAtom(id, labelAlignPatch(doc, doc.atoms.get(id)!, 'center')));
      const t = templateFromAtoms(doc, doc.atoms.keys(), 'Example', 'own-3')!;
      for (const angle of [0, 1, Math.PI]) {
        const page = new Doc();
        page.edit('Template', () => placeTemplate(page, t, { origin: { x: 100, y: 100 }, scale: 14.4, angle, mirror: false }));
        expect(await inchi(page), `${label} at ${angle}`).toBe(was);
      }
    }
    const doc = new Doc();
    doc.edit('draw', () => {
      const ring = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(14.4 * Math.cos(k * Math.PI / 3), 14.4 * Math.sin(k * Math.PI / 3)).id);
      ring.forEach((a, k) => doc.addBond(a, ring[(k + 1) % 6], k % 2 ? 1 : 2));
      const ids = [doc.addAtom(0, 0, 0, { multi: ring, variable: true, ringOf: ring }).id, doc.addAtom(-25, -3, 6, { label: 'CO2' }).id, doc.addAtom(-39, 2).id];
      doc.addBond(ids[0], ids[1]); doc.addBond(ids[1], ids[2]);
    });
    const meets = (d: Doc) => { const a = [...d.atoms.values()].find((x) => x.label === 'CO2')!, b = d.bonds.get(labelBridge(d, a)!.second)!; return !!d.atoms.get(b.a1 === a.id ? b.a2 : b.a1)!.multi; };
    const t = templateFromAtoms(doc, doc.atoms.keys(), 'Example', 'own-4')!;
    for (const angle of [0, 1.5, Math.PI, 4]) {
      const page = new Doc();
      page.edit('Template', () => placeTemplate(page, t, { origin: { x: 100, y: 100 }, scale: 14.4, angle, mirror: false }));
      expect(meets(page), `variable attachment at ${angle}`).toBe(meets(doc));
    }
  });
});

describe('a label between two bonds, changed before and after it is turned round', () => {
  const typeIn = (ed: Editor, id: number, text: string) => {
    ed.editLabel(id);
    const box = document.querySelector('.label-input')!, had = box.textContent;
    box.textContent = text;
    box.dispatchEvent(new Event('input'));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    return had;
  };

  it('keeps it in a drawing just opened as the atom beside it is dragged onto one on its other side', async () => {
    for (const label of LABELS) for (const side of [0, 1]) {
      const { doc, id } = reopened((await made(label)).doc), a = doc.atoms.get(id)!, beside = doc.neighbors(id)[side];
      let far = 0;
      doc.bulk(() => { far = doc.addAtom(2.4 * a.x - 1.4 * beside.x, a.y + 30).id; });
      doc.begin('Move');
      const t = doc.atoms.get(far)!;
      doc.updateAtom(beside.id, { x: t.x, y: t.y });
      mergeAtom(doc, far, beside.id);
      doc.commit();
      expect(await inchi(doc), `${label} ${side}`).toBe(await inchi((await made(label)).doc));
    }
  });

  it('reads a label typed over one turned round as it is typed, and runs it by its bonds', async () => {
    for (const [label, next] of [['CO2', 'CONH'], ['CONH', 'CO2'], ['OCH2', 'CONH']]) for (const first of ['', next]) {
      const { doc, id } = await made(label), ed = editorOf(doc);
      ed.flip('h');
      const right = doc.neighbors(id).sort((p, q) => q.x - p.x)[0].id;
      // (cleared first, or not)
      if (!first) typeIn(ed, id, '');
      typeIn(ed, id, next);
      const a = doc.atoms.get(id)!, left = doc.bonds.get(leftOnPage(doc, a)!)!;
      expect([a.label, a.just], `${next} over ${label}`).toEqual([next, 'auto']);
      expect([left.a1, left.a2]).not.toContain(right);
      expect(labelBridge(doc, a)!.left).toBe(left.id);
    }
  });

  it('gives the label box what the page shows, so that typing it the other way round reverses it', async () => {
    const { doc, id } = await made('CONH'), ed = editorOf(doc), was = await inchi(doc);
    ed.flip('h');
    expect(typeIn(ed, id, 'HNOC')).toBe('HNOC');
    expect([doc.atoms.get(id)!.label, await inchi(doc)]).toEqual(['CONH', was]);
    typeIn(ed, id, 'CONH');
    expect(await inchi(doc)).not.toBe(was);
    // (one drawn so from the start is the same molecule)
    const other = await made('CONH');
    other.doc.edit('Label', () => other.doc.updateAtom(other.id, { label: 'NHCO' }));
    expect(await inchi(doc)).toBe(await inchi(other.doc));
  });

  it('is reversed by typing it the other way round at each place of a ring too', async () => {
    for (const [label, other] of [['CO2', 'O2C'], ['CONH', 'HNOC'], ['OCH2', 'H2CO']]) for (const at of [2, 3, 5, 6]) {
      const { doc } = await drawingOfMany([{ text: RING, kind: 'smiles' }]), ed = editorOf(doc), id = [...doc.atoms.keys()][at];
      typeIn(ed, id, label);
      const was = await inchi(doc), box = typeIn(ed, id, '')!;
      doc.undo();
      const typed = box === label ? other : label;
      typeIn(ed, id, typed);
      const now = await inchi(doc), name = `${label} ${at}`;
      expect(now, name).not.toBe(was);
      expect(typeIn(ed, id, box), `${name} shown`).toBe(typed);
      expect(await inchi(doc), `${name} back`).toBe(was);
    }
  });

  it('is given again by Repeat Label as it was typed, once only its style was changed in the label box', async () => {
    const { doc, id } = await made('CONH'), ed = editorOf(doc);
    ed.flip('h');
    styleIn(ed, id, ['i']);
    expect(ed.lastLabel).toMatchObject({ text: 'CONH' });
  });

  it('runs by the bond it has left once the other is erased', async () => {
    for (const label of ['CO2', 'CONH', 'OCH2']) for (const side of [0, 1]) {
      const { doc, id } = await made(label), ed = editorOf(doc);
      ed.flip('h');
      expect(doc.atoms.get(id)!.just).toBe('left');
      doc.edit('Erase', () => doc.removeBond([...doc.adj.get(id)!][side]));
      expect(doc.atoms.get(id)!.just, `${label} ${side}`).toBe('auto');
    }
  });

  it('keeps it when a charge, a radical or a dative bond is there only while it is rotated', async () => {
    for (const label of ['CONH', 'CO2', 'OCH2', 'CH(OH)CH2']) for (const from of ['drawn', 'opened']) {
      const steps: [string, (d: Doc, id: number) => void, (d: Doc, id: number) => void][] = [
        ['charge', (d, id) => d.updateAtom(id, { charge: 1 }), (d, id) => d.updateAtom(id, { charge: 0 })],
        ['radical', (d, id) => d.updateAtom(id, { radical: 'doublet' }), (d, id) => d.updateAtom(id, { radical: undefined })],
        ['dative', (d, id) => d.updateBond([...d.adj.get(id)!][0], { display: 'dative' }), (d, id) => d.updateBond([...d.adj.get(id)!][0], { display: 'plain' })],
      ];
      for (const [name, on, off] of steps) {
        const first = await made(label), { doc, id } = from === 'drawn' ? first : reopened(first.doc), was = await inchi(doc);
        doc.edit('On', () => on(doc, id));
        editorOf(doc).rotateBy(180);
        // (saved and opened while it is so, too)
        const saved = reopened(doc);
        for (const d of name === 'dative' ? [{ doc, id }] : [{ doc, id }, saved]) {
          d.doc.edit('Off', () => off(d.doc, d.id));
          expect(await inchi(d.doc), `${label} ${name} ${from}`).toBe(was);
          expect(await inchi(reopened(d.doc).doc), `${label} ${name} ${from}, saved`).toBe(was);
        }
      }
    }
  });

  it('opens a file of an earlier version, its label between neighbors one above the other, as that version did, and says where its atoms inside differ', async () => {
    for (const label of ['CO2', 'CONH', 'OCH2']) for (const dx of [0.02, -0.02]) {
      const { doc, id } = await made(label), a = doc.atoms.get(id)!, [p, q] = doc.neighbors(id);
      doc.bulk(() => { doc.updateAtom(p.id, { x: a.x - 7 + dx, y: a.y + 12.5 }); doc.updateAtom(q.id, { x: a.x - 7, y: a.y - 12.5 }); for (const bid of doc.adj.get(id)!) doc.updateBond(bid, { beginEnd: undefined, endEnd: undefined }); });
      const was = await inchi(doc), file = writeCdxml(doc).replace(/<objecttag[^>]*label (?:direction|ends)[^>]*?(?:\/>|>\s*<\/objecttag>)/g, '');
      const points = [...file.matchAll(/<n id="(\d+)" p="([^"]*)" NodeType="ExternalConnectionPoint" ExternalConnectionNum="(\d)"\/?>/g)];
      expect(points.length).toBe(2);
      const swap = (s: string, x: string, y: string) => s.replaceAll(x, '@').replaceAll(y, x).replaceAll('@', y);
      // (its points numbered in another order than its bonds are in, each where its neighbor is)
      const renumbered = swap(file, 'ExternalConnectionNum="1"', 'ExternalConnectionNum="2"'), one = readCdxml(renumbered);
      expect([await inchi(one.doc), one.stats.notes ?? []], `${label} ${dx} numbered otherwise`).toEqual([was, []]);
      // (its atoms inside from before the structure was flipped there)
      const stale = readCdxml(swap(file, `p="${points[0][2]}" NodeType="E`, `p="${points[1][2]}" NodeType="E`));
      expect(await inchi(stale.doc), `${label} ${dx} out of date`).toBe(was);
      expect(stale.stats.notes?.join(' '), label).toContain(`“${label}”`);
    }
  });

  it('says so when Auto would reverse it too, with its counts lowered', async () => {
    const { doc, id } = await made('CO2');
    editorOf(doc).flip('h');
    for (const v of ['auto', 'left'] as const) expect(doc.edit('Label Alignment', () => alignLabels(doc, [doc.atoms.get(id)!], v))).toMatch(/^CO₂ keeps its alignment/);
    expect(doc.edit('Label Alignment', () => alignLabels(doc, [doc.atoms.get(id)!], 'right'))).toBeNull();
  });

  /** Press keys in the label box with all of its text selected, then close it. */
  const styleIn = (ed: Editor, id: number, keys: string[]) => {
    ed.editLabel(id);
    const box = document.querySelector('.label-input')!;
    for (const key of keys) {
      const r = document.createRange();
      r.selectNodeContents(box);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(r);
      box.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true }));
    }
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  };

  it('stays the same molecule as it is made bold or italic in its label box, shown turned round or not', async () => {
    for (const label of LABELS) for (const way of ['h', '', 'opened']) {
      const first = await made(label), was = await inchi(first.doc);
      if (way) editorOf(first.doc).flip('h');
      const { doc, id } = way === 'opened' ? reopened(first.doc) : first, ed = editorOf(doc), text = doc.atoms.get(id)!.label;
      for (const keys of [['i'], ['b', 'u'], ['i']]) {
        styleIn(ed, id, keys);
        expect([doc.atoms.get(id)!.label, await inchi(doc), await inchi(reopened(doc).doc)], `${label} ${way} ${keys}`).toEqual([text, was, was]);
      }
      expect([...doc.atoms.get(id)!.labelMarks!].every((m) => m === doc.atoms.get(id)!.labelMarks![0]), label).toBe(true);
    }
  }, 60_000);

  it('stays plain in a file once its italics are taken off, shown turned round', async () => {
    const first = await made('CO2');
    first.doc.edit('Italic', () => first.doc.updateAtom(first.id, { labelMarks: '/'.repeat(3) }));
    const { doc, id } = reopened(first.doc), ed = editorOf(doc), was = await inchi(doc);
    styleIn(ed, id, ['i']);
    ed.flip('h');
    const again = readCdxml(writeCdxml(doc));
    expect([[...again.doc.atoms.values()].find((a) => a.label)!.labelMarks, await inchi(again.doc), again.stats.notes ?? []]).toEqual([undefined, was, []]);
  });

  it('puts the style on the characters it was picked for, in a label shown turned round', async () => {
    const { doc, id } = await made('CONH'), ed = editorOf(doc);
    ed.flip('h');
    ed.editLabel(id);
    const box = document.querySelector('.label-input')!, r = document.createRange();
    // (the HN of HNOC)
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let text = walk.nextNode()!, left = 2;
    r.setStart(text, 0);
    for (; left > text.textContent!.length; text = walk.nextNode()!) left -= text.textContent!.length;
    r.setEnd(text, left);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', ctrlKey: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const { label, labelMarks: m } = doc.atoms.get(id)!;
    expect([label, m![0] === m![1], m![2] === m![3], m![0] === m![2]]).toEqual(['CONH', true, true, false]);
  });

  it('keeps it when saved with a charge or a radical, its neighbors one above the other', async () => {
    for (const label of ['CONH', 'CO2', 'OCH2', 'CH(OH)CH2']) for (const on of [{ charge: 1 }, { radical: 'doublet' as const }]) for (const dx of [0.02, 0.022, 0.024, 0.025, 0.026, 0.028, 0.03].flatMap((x) => [x, -x])) {
      const { doc, id } = await made(label), a = doc.atoms.get(id)!, [p, q] = doc.neighbors(id);
      doc.edit('Move', () => { doc.updateAtom(p.id, { x: a.x - 7 + dx, y: a.y + 12.5 }); doc.updateAtom(q.id, { x: a.x - 7, y: a.y - 12.5 }); });
      const was = await inchi(doc);
      doc.edit('On', () => doc.updateAtom(id, on));
      editorOf(doc).rotateBy(180);
      for (const [way, save] of WAYS.slice(0, 2)) {
        const d = await save(await save(doc)), x = [...d.atoms.values()].find((y) => y.label)!.id;
        d.edit('Off', () => d.updateAtom(x, { charge: 0, radical: undefined }));
        expect(await inchi(d), `${label} ${JSON.stringify(on)} ${dx} ${way}`).toBe(was);
      }
    }
  }, 60_000);

  /** How many bonds a label has in a file, and how many connection points for them. */
  const points = (file: string) => { const x = new DOMParser().parseFromString(file, 'application/xml'), inner = x.querySelector('n > fragment')!, id = inner.parentElement!.getAttribute('id'); return [[...x.querySelectorAll('b')].filter((b) => b.getAttribute('B') === id || b.getAttribute('E') === id).length, inner.querySelectorAll('n[NodeType="ExternalConnectionPoint"]').length]; };

  it('has a connection point for a metal drawn to it after it was opened, or joined to it', async () => {
    for (const label of ['CONH', 'CO2', 'SO2NH', 'CH(OH)CH2']) for (const flip of [false, true]) for (const how of ['bond', 'join', 'joined in the file']) {
      const first = (await made(label)).doc;
      if (flip) editorOf(first).flip('h');
      if (how === 'joined in the file') { const x = [...first.atoms.values()].find((a) => a.label)!, pd = first.edit('Metal', () => first.addAtom(x.x + 3, x.y + 16, 46).id), c = first.edit('Metal', () => first.addAtom(x.x + 20, x.y + 26, 17).id); first.edit('Bond', () => { first.addBond(x.id, pd, 1, 'dative'); first.addBond(pd, c, 1); }); }
      const { doc, id } = reopened(first), a = doc.atoms.get(id)!;
      if (how === 'joined in the file') { const pd = [...doc.atoms.values()].find((x) => x.z === 46)!.id; let other = 0; doc.edit('Metal', () => { other = doc.addAtom(a.x - 30, a.y + 40, 46).id; doc.addBond(other, doc.addAtom(a.x - 44, a.y + 40, 17).id, 1); }); doc.edit('Join', () => mergeAtom(doc, pd, other)); } else if (how === 'bond') doc.edit('Bond', () => doc.addBond(id, doc.addAtom(a.x + 3, a.y + 16, 46).id, 1, 'dative'));
      else {
        // (an atom with a dative bond, joined into the label)
        let from = 0;
        doc.edit('Metal', () => { from = doc.addAtom(a.x + 1, a.y + 1, 7).id; doc.addBond(from, doc.addAtom(a.x + 3, a.y + 16, 46).id, 1, 'dative'); });
        doc.edit('Join', () => mergeAtom(doc, id, from));
      }
      const now = await inchi(doc), file = writeCdxml(doc), [bonds, n] = points(file);
      expect(n, `${label} ${flip} ${how}`).toBe(bonds);
      const again = readCdxml(file);
      expect([await inchi(again.doc), again.stats.notes ?? []], `${label} ${flip} ${how}`).toEqual([now, []]);
    }
  });

  it('opens a label an earlier version saved as typed, with a metal and no connection point for it, as it was shown, and another program\'s styled one it saved', async () => {
    const plain = (file: string) => file.replace(/<objecttag[^>]*label (?:direction|ends)[^>]*?(?:\/>|>\s*<\/objecttag>)/g, '');
    /** The label's text written as typed, the look of its characters kept. */
    const asTyped = (file: string, label: string, face: number) => { const t = /(<\/fragment>\s*<t [^>]*>)([\s\S]*?)(<\/t>)/.exec(file)!; return file.replace(t[0], `${t[1]}<s font="3" size="10" face="${face}">${label}</s>${t[3]}`); };
    for (const label of ['CH(OH)CH2', 'C(O)NH']) {
      const { doc, id } = await made(label), a = doc.atoms.get(id)!;
      runLeft(doc, id);
      doc.bulk(() => doc.addBond(id, doc.addAtom(a.x - 4, a.y + 16, 46).id, 1, 'dative'));
      const was = await inchi(doc), file = asTyped(plain(writeCdxml(doc)), label, 96), x = new DOMParser().parseFromString(file, 'application/xml');
      const inner = x.querySelector('n > fragment')!, last = [...inner.querySelectorAll('n[NodeType="ExternalConnectionPoint"]')].at(-1)!, at = last.getAttribute('id');
      for (const e of [last, ...[...inner.querySelectorAll('b')].filter((b) => b.getAttribute('B') === at || b.getAttribute('E') === at)]) e.remove();
      expect(await inchi(readCdxml(new XMLSerializer().serializeToString(x)).doc), label).toBe(was);
    }
    for (const label of ['CONH', 'OCH2']) {
      const { doc, id } = await made(label);
      runLeft(doc, id);
      const was = await inchi(doc), file = asTyped(plain(writeCdxml(doc)), label, 98).replace(/CreationProgram="[^"]*"/, 'CreationProgram="Another Program"');
      const got = readCdxml(file);
      expect(await inchi(got.doc), label).toBe(was);
    }
  });
});

describe('a label whose bonds or spelling change', () => {
  const step = (doc: Doc, f: () => void) => doc.edit('Step', f);
  it('keeps its ends as Alkyl Group Style spells iPr another way', async () => {
    for (const label of ['CH(iPr)O', 'CHtBuCH2', 'CON(iPr)']) for (const look of ['dash', 'both'] as const) for (const opened of [false, true]) {
      const first = await made(label);
      editorOf(first.doc).flip('h');
      const { doc, id } = opened ? reopened(first.doc) : first, was = await inchi(doc);
      restyleAlkyl(doc, look, true);
      expect(doc.atoms.get(id)!.label, label).toContain('-');
      expect(await inchi(doc), `${label} ${look} ${opened}`).toBe(was);
      expect(await inchi(readCdxml(writeCdxml(doc)).doc), `${label} ${look} ${opened} saved`).toBe(was);
    }
  });

  it('keeps its one neighbor at the atom it is on as a second bond is drawn, on either side', async () => {
    // no source needed: the same drawing with the new bond on the other side, where the label reads as typed
    for (const label of ['CO2', 'CONH', 'OCH2', 'NHCO']) {
      const out: string[] = [];
      for (const side of [1, -1]) {
        const { doc } = await drawingOfMany([{ text: 'CCCC', kind: 'smiles' }]), ids = [...doc.atoms.keys()], id = ids[3];
        // (the chain on the label's left, then on its right)
        step(doc, () => { const s = doc.atoms.get(id)!.x > doc.atoms.get(ids[2])!.x ? side : -side; for (const k of ids) { const a = doc.atoms.get(k)!; doc.updateAtom(k, { x: a.x * s }); } });
        step(doc, () => doc.updateAtom(id, { label }));
        const a = doc.atoms.get(id)!, n = doc.atoms.get(ids[2])!;
        step(doc, () => { const c = doc.addAtom(2 * a.x - n.x, n.y, 17); doc.addBond(id, c.id, 1); });
        out.push(await inchi(doc));
      }
      expect(out[1], label).toBe(out[0]);
    }
  });

  it('keeps its ends with a third bond on it for a while', async () => {
    for (const label of ['CO2', 'CONH']) for (const turn of ['flip', 'right', 'look', 'save']) for (const opened of [false, true]) {
      const first = await made(turn === 'look' ? 'CON(iPr)' : label);
      let { doc, id } = opened ? reopened(first.doc) : first, bid = 0;
      const was = await inchi(doc);
      step(doc, () => { const a = doc.atoms.get(id)!, c = doc.addAtom(a.x, a.y + 20, 17); bid = doc.addBond(id, c.id, 1).id; });
      if (turn === 'right') step(doc, () => doc.updateAtom(id, { just: 'left' })); else editorOf(doc).flip('h');
      if (turn === 'look') restyleAlkyl(doc, 'dash', true);
      if (turn === 'save') { ({ doc, id } = reopened(doc)); bid = doc.adj.get(id)!.find((x) => { const b = doc.bonds.get(x)!; return [b.a1, b.a2].some((k) => doc.atoms.get(k)!.z === 17); })!; }
      step(doc, () => { const b = doc.bonds.get(bid)!; doc.removeAtom(b.a1 === id ? b.a2 : b.a1); });
      expect(await inchi(doc), `${label} ${turn} ${opened}`).toBe(was);
    }
  });

  // What is left of CCC–label–CF once one side is erased. no source needed: the same structures written out, hydrogens in place of the bond (an ester without its
  // acyl carbon's group is a formate, IUPAC Blue Book 2013, P-65.6.3.2.1)
  const LEFT: [label: string, leftErased: string, rightErased: string][] = [
    ['CO2', 'O=COCF', 'CCCC(=O)O'], ['O2C', 'OC(=O)CF', 'CCCOC=O'], ['CONH', 'O=CNCF', 'CCCC(=O)N'], ['HNOC', 'NC(=O)CF', 'CCCNC=O'], ['OCH2', 'OCCF', 'CCCOC'],
    ['SO2NH', 'O=[SH](=O)NCF', 'CCCS(=O)(=O)N'], ['COCH2', 'O=CCCF', 'CCCC(=O)C'], ['CH=N', 'C=NCF', 'CCCC=N'], ['CH=CHO', 'C=COCF', 'CCCC=CO'], ['CH2CH2', 'CCCF', 'CCCCC'],
  ];
  /** The label with its chain on the left and CH2F on the right. */
  const between = (label: string) => made(label);
  const byX = (doc: Doc, id: number) => doc.neighbors(id).sort((p, q) => p.x - q.x);
  const only = async (smiles: string) => inchi((await drawingOfMany([{ text: smiles, kind: 'smiles' }])).doc);
  const piece = async (doc: Doc, id: number) => { const ids = doc.fragmentOf(id); return inchi(copiedDrawing(doc, { ...allOf(doc), atoms: new Set(ids), bonds: new Set([...doc.bonds.values()].filter((b) => ids.has(b.a1)).map((b) => b.id)) })); };

  it('is what is left of the molecule once one side of it is erased, drawn out where its text would say another', async () => {
    for (const [label, ...left] of LEFT) for (const side of [0, 1]) for (const turned of [false, true]) for (const opened of [false, true]) for (const what of ['atom', 'bond']) {
      const first = await between(label), at = (doc: Doc, id: number) => byX(doc, id)[turned ? 1 - side : side];
      if (turned) editorOf(first.doc).flip('h');
      const { doc, id } = opened ? reopened(first.doc) : first, name = `${label} ${side} ${turned} ${opened} ${what}`, was = await inchi(doc), text = doc.atoms.get(id)!.label, far = at(doc, id);
      step(doc, () => { if (what === 'atom') doc.removeAtom(far.id); else doc.removeBond(doc.bondBetween(id, far.id)!.id); });
      const want = await only(left[side]);
      // (an enol's double bond, turned round so that its text starts at the O: the label says neither E nor Z, and atoms drawn would, so it warns)
      if (label === 'CH=CHO' && side && turned) { expect(atomWarnings(doc, doc.atoms.get(id)!).join(), name).toContain('lost the bond'); continue; }
      expect(await piece(doc, id), name).toBe(want);
      // (in every program, this one's released versions too, which know nothing of its ends)
      const file = writeCdxml(doc).replace(/<objecttag[^>]*Name="Chem Illustrator label ends"[^>]*\/>/g, '');
      expect((await inchi(readCdxml(file).doc)).split('\n'), `${name} saved`).toContain(want);
      // (nothing on anything else)
      const all = [...doc.atoms.values()];
      for (const p of all) for (const q of all) if (p.id < q.id) expect(Math.hypot(p.x - q.x, p.y - q.y), name).toBeGreaterThan(0.4 * doc.style.bondLength);
      doc.undo();
      expect(await inchi(doc), `${name} undone`).toBe(was);
      expect(doc.atoms.get(id)!.label, name).toBe(text);
    }
  }, 120_000);

  it('has its mass number on the same atom once drawn out', async () => {
    for (const [label, smiles] of [['CO2', 'O=[13CH]OCF'], ['CONH', 'O=[13CH]NCF'], ['OCH2', '[18OH]CCF']]) for (const opened of [false, true]) {
      const first = await between(label);
      step(first.doc, () => first.doc.updateAtom(first.id, label === 'OCH2' ? { z: 8, isotope: 18 } : { isotope: 13 }));
      const { doc, id } = opened ? reopened(first.doc) : first;
      step(doc, () => doc.removeAtom(byX(doc, id)[0].id));
      expect(await piece(doc, id), `${label} ${opened}`).toBe(await only(smiles));
    }
  });

  it('is the same again once the side at its last atom is erased and drawn anew', async () => {
    for (const label of ['CO2', 'CONH', 'OCH2', 'NHCO']) for (const state of ['drawn', 'flipped', 'opened', 'saved']) {
      const first = await between(label);
      if (state === 'flipped') editorOf(first.doc).flip('h');
      let { doc, id } = state === 'opened' ? reopened(first.doc) : first;
      const was = await inchi(doc), out = byX(doc, id)[state === 'flipped' ? 0 : 1], f = [...doc.atoms.values()].find((a) => a.z === 9)!, at = { x: out.x, y: out.y }, on = { x: f.x, y: f.y };
      step(doc, () => { doc.removeAtom(out.id); doc.removeAtom(f.id); });
      expect(doc.atoms.get(id)!.label, label).toBe(label);
      if (state === 'saved') ({ doc, id } = reopened(doc));
      step(doc, () => { const c = doc.addAtom(at.x, at.y, 6), x = doc.addAtom(on.x, on.y, 9); doc.addBond(c.id, id, 1); doc.addBond(c.id, x.id, 1); });
      expect(await inchi(doc), `${label} ${state}`).toBe(was);
    }
  });

  it('warns of one that lost a side and can\'t be drawn out, until it is typed again', async () => {
    for (const label of ['CD2O', 'NPhCO']) for (const side of [0, 1]) {
      const { doc, id } = await between(label), says = () => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
      expect(says(), label).not.toContain('lost the bond');
      step(doc, () => doc.removeAtom(byX(doc, id)[side].id));
      if (side) { expect(says(), label).not.toContain('lost the bond'); continue; }
      expect(says(), label).toContain('lost the bond');
      const again = reopened(doc);
      expect(atomWarnings(again.doc, again.doc.atoms.get(again.id)!).join(' '), `${label} opened`).toContain('lost the bond');
      step(doc, () => doc.updateAtom(id, { label: 'OMe' }));
      expect(says(), label).not.toContain('lost the bond');
    }
  });

  it('warns too with a hydrogen or dative bond, a charge or a double bond left on it', async () => {
    const MORE: [string, string, (doc: Doc, id: number) => void][] = [
      ['a hydrogen bond', 'CONH', (doc, id) => { const a = doc.atoms.get(id)!, o = doc.addAtom(a.x, a.y + 14, 8); doc.addBond(id, o.id, 1, 'hydrogen'); }],
      ['a dative bond', 'NHCH2', (doc, id) => { const a = doc.atoms.get(id)!, m = doc.addAtom(a.x, a.y + 14, 30); doc.addBond(id, m.id, 1, 'dative'); }],
      ['a charge', 'OCH2', (doc, id) => doc.updateAtom(id, { charge: 1 })],
      ['a double bond', 'NHCH', (doc, id) => doc.updateBond(doc.bondBetween(id, byX(doc, id)[1].id)!.id, { order: 2 })],
    ];
    for (const [what, label, more] of MORE) for (const side of [0, 1]) {
      const { doc, id } = await between(label), far = byX(doc, id)[side];
      step(doc, () => more(doc, id));
      step(doc, () => doc.removeAtom(far.id));
      const says = atomWarnings(doc, doc.atoms.get(id)!).join(' ');
      if (side) expect(says, `${label} ${what}`).not.toContain('lost the bond'); else expect(says, `${label} ${what}`).toContain('lost the bond');
    }
  });

  it('counts whole where a bond beside it is clicked out of the selection', async () => {
    // no source needed: the two parts written out
    for (const [label, left] of [['CO2', 'O=COCF'], ['CONH', 'O=CNCF']]) {
      const { doc, id } = await between(label), gone = doc.bondBetween(id, byX(doc, id)[0].id)!.id, sel = allOf(doc);
      sel.bonds.delete(gone);
      const from = withoutLeftOut(doc, { ...sel, leftOut: new Set([gone]) }), parts = structuresLeft(doc, from, [new Set(doc.atoms.keys())], sel.atoms);
      const got = await Promise.all(parts.map((p) => inchi(copiedDrawing(from, { ...allOf(from), atoms: p, bonds: new Set([...from.bonds.values()].filter((b) => p.has(b.a1) && p.has(b.a2)).map((b) => b.id)) }))));
      expect(got.sort(), label).toEqual([await only('CCC'), await only(left)].sort());
      // (and in Copy As ▸ SMILES and Molfile)
      const mol = molfileToSave(from, withDrawnOut(doc, from, [...doc.atoms.keys()])).molblock, all = new Doc();
      all.edit('read', () => addMolfile(all, mol, 0, 0));
      expect((await inchi(all)).split('\n').sort(), `${label} molfile`).toEqual([await only('CCC'), await only(left)].sort());
    }
    // (in a ring, which the bond doesn't cut in two)
    const { doc, id } = await between('CO2'), [l, r] = byX(doc, id);
    doc.edit('ring', () => { const ends = [l, r].map((x) => [...doc.fragmentOf(x.id)].find((y) => y !== id && y !== x.id && doc.adj.get(y)!.length === 1 && doc.neighbors(y).some((n) => n.id === x.id)) ?? x.id); doc.addBond(ends[0], ends[1], 1); });
    const gone = doc.bondBetween(id, l.id)!.id, sel = allOf(doc);
    sel.bonds.delete(gone);
    const from = withoutLeftOut(doc, { ...sel, leftOut: new Set([gone]) }), parts = structuresLeft(doc, from, [new Set(doc.atoms.keys())], sel.atoms);
    expect(parts.map((p) => p.size)).toEqual([from.atoms.size]);
    expect(from.atoms.size).toBeGreaterThan(doc.atoms.size);
  });

  it('is taken with any part of its structure as what that part is with the label drawn out, by every command that takes part of one', async () => {
    // no source needed: compared with the same drawing with its labels drawn out as atoms, whose same atoms are taken
    const plain = async (doc: Doc) => (await inchi(doc)).split('\n').map((x) => x.replace(/\/b.*/, '')).sort().join('\n');
    const fromMol = (mol: string) => { const d = new Doc(); d.edit('read', () => addMolfile(d, mol, 0, 0)); return plain(d); };
    const mols = async (list: string[]) => (await Promise.all(list.map(fromMol))).sort().join('\n');
    const wrong: string[] = [];
    for (const labels of [['CO2'], ['CONH'], ['OCH2', 'CO2']]) {
      const { doc } = await drawingOfMany([{ text: 'FCCCCCC'.slice(0, 4 + labels.length), kind: 'smiles' }]), ids = [...doc.atoms.keys()], own = labels.map((_, k) => ids[2 + k]);
      step(doc, () => labels.forEach((label, k) => doc.updateAtom(own[k], { label })));
      const full = new Doc(), made = new Map<number, number[]>();
      full.loadFrom(doc);
      step(full, () => { for (const id of own) made.set(id, expandBetween(full, id)); });
      const inFull = (x: number) => made.get(x) ?? [x], bondIn = (d: Doc, ps: number[], qs: number[]) => [...d.bonds.values()].find((b) => (ps.includes(b.a1) && qs.includes(b.a2)) || (ps.includes(b.a2) && qs.includes(b.a1)))!.id;
      const taken = async (d: Doc, atoms: Set<number>, out: number | undefined) => {
        const leftOut = new Set(out === undefined ? [] : [out]), bonds = new Set([...d.bonds.values()].filter((b) => atoms.has(b.a1) && atoms.has(b.a2) && b.id !== out).map((b) => b.id));
        const sel = { ...allOf(d), atoms, bonds, ...(leftOut.size ? { leftOut } : {}) }, copy = copiedDrawing(d, sel), from = withoutLeftOut(d, sel), all = withDrawnOut(d, from, [...atoms]), whole = new Set(d.atoms.keys());
        const erased = new Doc(), template = templateFromAtoms(d, atoms, 'Example', 'own-9')!, placed = new Doc();
        erased.loadFrom(d);
        step(erased, () => { if (out !== undefined) erased.removeBond(out); for (const x of whole) if (!atoms.has(x)) erased.removeAtom(x); });
        step(placed, () => placeTemplate(placed, template, freePlacement({ x: 100, y: 100 }, 20)));
        const clip = readAsIn(d, copy, leftOut).doc;
        return {
          Copy: await plain(copy), 'the text beside a copy': await fromMol(toMolfile(clip, clip.atoms.keys()).molblock),
          'Copy As SMILES': await fromMol(smilesMolfile(from, all, []).molblock), 'Copy As Molfile': await fromMol(molfileToSave(from, all).molblock),
          'structures of the selection': await mols(structuresLeft(d, from, [whole], atoms).map((x) => toMolfile(from, x).molblock)),
          'species of a step': await mols(speciesLeft(d, from, [...whole], atoms).filter((x) => x.atoms.length).map((x) => toMolfile(x.from, x.atoms).molblock)),
          Erase: await plain(erased), 'Save as Template': out === undefined ? await plain(placed) : '',
        };
      };
      for (let i = 0; i < ids.length; i++) for (let j = i; j < ids.length; j++) for (let k = i; k <= j + 1; k++) {
        // (`k`: the bond before that atom clicked out of the selection; none for the first time round)
        const atoms = ids.slice(i, j + 1), cut = k > i ? k : undefined;
        if (cut !== undefined && cut >= ids.length) continue;
        // (a label left on its own is what its text says)
        if (own.some((id) => { const at = ids.indexOf(id); return at >= i && at <= j && !(at > i && cut !== at) && !(at < j && cut !== at + 1); })) continue;
        const out = cut === undefined ? undefined : [ids[cut - 1], ids[cut]];
        const got = await taken(doc, new Set(atoms), out && bondIn(doc, [out[0]], [out[1]])), want = await taken(full, new Set(atoms.flatMap(inFull)), out && bondIn(full, inFull(out[0]), inFull(out[1])));
        for (const [name, x] of Object.entries(want)) if (got[name as keyof typeof got] !== x) wrong.push(`${labels} ${i}-${j} without ${cut}: ${name}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('is copied with one side as what it is there, from a drawing just opened too', async () => {
    for (const [label, ...left] of LEFT) for (const side of [0, 1]) for (const opened of [false, true]) {
      const first = await between(label), { doc, id } = opened ? reopened(first.doc) : first, gone = doc.bondBetween(id, byX(doc, id)[side].id)!, sel = allOf(doc), was = await inchi(doc);
      const ids = new Set([id]);
      // bounded: each atom is put in once
      for (const x of ids) for (const b of doc.adj.get(x)!) if (b !== gone.id) { const y = doc.bonds.get(b)!; ids.add(y.a1).add(y.a2); }
      const copy = copiedDrawing(doc, { ...sel, atoms: ids, bonds: new Set([...sel.bonds].filter((b) => b !== gone.id && ids.has(doc.bonds.get(b)!.a1))) });
      expect(await inchi(copy), `${label} ${side} ${opened}`).toBe(await only(left[side]));
      expect(await inchi(doc), label).toBe(was);
    }
  });

  it('joins where it did in the drawing a template was made from, and the right way round', async () => {
    for (const label of ['CONH', 'CO2', 'O2C', 'OCH2']) for (const side of [0, 1]) for (const saved of [false, true]) for (const angle of [0, Math.PI / 2, Math.PI]) {
      // (the group and the methyl past it, put in place of the one on its other side)
      const { doc } = await drawingOfMany([{ text: 'CCC', kind: 'smiles' }]), ids = [...doc.atoms.keys()], id = ids[1];
      step(doc, () => doc.updateAtom(id, { label }));
      const was = await inchi(doc), kept = byX(doc, id)[side];
      let t = templateFromAtoms(doc, [id, kept.id], 'Example', 'own-9')!;
      if (saved) [t] = parseOwnTemplates(JSON.parse(JSON.stringify([t])));
      const page = new Doc();
      let on = 0;
      step(page, () => { on = page.addAtom(0, 0, 6).id; });
      step(page, () => placeTemplate(page, t, { origin: { x: 30 * Math.cos(angle), y: 30 * Math.sin(angle) }, scale: 14.4, angle, mirror: false }, { bondFrom: on }));
      expect(await inchi(page), `${label} ${side} ${saved} ${angle}`).toBe(was);
    }
  });

  it('keeps R and S as the atom on its other side is erased, or left out of a copy, by where that was', async () => {
    // no source needed: the same erased from the drawing with the label drawn out
    const wedged = (label: string, [p, q, r, f]: string[], side: number, wedge: string) => `<CDXML><page><fragment id="8"><n id="1" p="${p}"/><n id="2" p="${q}" NodeType="Fragment"><t><s>${label}</s></t></n><n id="3" p="${r}"/><n id="6" p="${f}" Element="9"/>`
      + `<b id="4" B="2" E="1"${side ? ` Display="${wedge}"` : ''}/><b id="5" B="2" E="3"${side ? '' : ` Display="${wedge}"`}/><b id="7" B="3" E="6"/></fragment></page></CDXML>`;
    const PLACES = [['100 100', '120 110', '140 100', '160 110'], ['100 110', '120 100', '140 110', '160 100'], ['100 110', '110 127', '130 127', '140 110']];
    let chiral = 0;
    for (const label of ['CH2CH(OH)', 'CH(OH)CH2', 'CHCl', 'CH2CHCl']) for (const places of PLACES) for (const side of [0, 1]) for (const wedge of ['WedgeBegin', 'WedgedHashBegin']) {
      const file = wedged(label, places, side, wedge), name = `${label} ${places[1]} ${side} ${wedge}`, { doc } = readCdxml(file), { doc: drawn } = readCdxml(file);
      const sorted = (d: Doc) => [...d.atoms.values()].sort((a, b) => a.x - b.x).map((a) => a.id), ids = sorted(doc), lose = side ? ids.slice(2) : ids.slice(0, 1);
      const was = await inchi(doc), [, mid] = sorted(drawn), gone = side ? sorted(drawn).slice(2) : sorted(drawn).slice(0, 1);
      step(drawn, () => { expandBetween(drawn, mid); });
      expect(await inchi(drawn), name).toBe(was);
      step(drawn, () => { for (const id of gone) drawn.removeAtom(id); });
      const want = await inchi(drawn), keep = new Set(ids.filter((id) => !lose.includes(id)));
      if (/\/t/.test(want)) chiral++;
      const copy = copiedDrawing(doc, { ...allOf(doc), atoms: keep, bonds: new Set([...doc.bonds.values()].filter((b) => keep.has(b.a1) && keep.has(b.a2)).map((b) => b.id)) });
      expect(await inchi(copy), `${name} copied`).toBe(want);
      step(doc, () => { for (const id of lose) doc.removeAtom(id); });
      expect(await inchi(doc), `${name} erased`).toBe(want);
    }
    expect(chiral).toBeGreaterThan(8);
  });

  it('has its mass number on the same of two like atoms as one side is erased', async () => {
    // no source needed: the two parts written out
    for (const [label, mass, ...left] of [['NHNH', { z: 7, isotope: 15 }, '[15NH2]NCF', 'CCC[15NH]N'], ['CH2CH2', { isotope: 13 }, '[13CH3]CCF', 'CCC[13CH2]C']] as const) for (const side of [0, 1]) for (const opened of [false, true]) {
      const first = await between(label);
      step(first.doc, () => first.doc.updateAtom(first.id, mass));
      const { doc, id } = opened ? reopened(first.doc) : first;
      step(doc, () => doc.removeAtom(byX(doc, id)[side].id));
      expect(await piece(doc, id), `${label} ${side} ${opened}`).toBe(await only(left[side]));
    }
  });

  it('joins at its last atom as the one label of a template put on a structure, on either side', async () => {
    // no source needed: each written out
    const pair = async (): Promise<{ doc: Doc; at: Atom[] }> => { const { doc } = await drawingOfMany([{ text: 'CC', kind: 'smiles' }]); return { doc, at: [...doc.atoms.values()].sort((a, b) => a.x - b.x) }; };
    for (const [label, want] of [['CONH', 'CCNC(C)=O'], ['CO2', 'CCOC(C)=O'], ['NHCO', 'CCC(=O)NC'], ['OCH2', 'CCCOC']]) for (const on of [0, 1]) for (const dir of [{ x: on ? 1 : -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]) for (const k of [0, 1]) {
      const own = await pair(), page = await pair();
      step(own.doc, () => own.doc.updateAtom(own.at[0].id, { label }));
      const t = templateFromAtoms(own.doc, own.doc.atoms.keys(), 'Example', 'own-9')!, pl = atomPlacements(t, page.at[on], dir, own.doc.style.bondLength, true)[k];
      step(page.doc, () => placeTemplate(page.doc, t, pl, { bondFrom: page.at[on].id }));
      expect(await inchi(page.doc), `${label} ${on} ${JSON.stringify(dir)} ${k}`).toBe(await only(want));
    }
  });

  it('says so where a file has a mass number only inside it', () => {
    const file = (label: string, mass: string) => `<CDXML><page><fragment id="8"><n id="1" p="100 100"/><n id="2" p="120 110" NodeType="Fragment"><fragment id="20"><n id="21" p="118 110" NumHydrogens="1"/><n id="22" p="124 110" Element="7"${mass}/><n id="23" p="100 100" NodeType="ExternalConnectionPoint"/>`
      + `<n id="24" p="140 100" NodeType="ExternalConnectionPoint"/><b id="25" B="21" E="22" Order="2"/><b id="26" B="23" E="21"/><b id="27" B="22" E="24"/></fragment><t><s>${label}</s></t></n><n id="3" p="140 100"/><b id="4" B="1" E="2"/><b id="5" B="2" E="3"/></fragment></page></CDXML>`;
    expect(readCdxml(file('CH=N', ' Isotope="15"')).stats.otherNotes).toContain(INNER_ISOTOPE_NOTE);
    expect(readCdxml(file('CH=N', '')).stats.otherNotes ?? []).not.toContain(INNER_ISOTOPE_NOTE);
  });

  it('keeps an isotope a file has inside it that its text doesn\'t say', async () => {
    // (CH=N is typed from its other end, N=CH, where it is flipped)
    for (const label of ['CONH', 'CO2', 'SO2NH', 'CH=N', 'CH=NNH']) for (const turn of ['nudge', 'flip']) {
      const [first, mass] = label.startsWith('CH') ? [/(<fragment[^>]*>(?:(?!<fragment)[\s\S])*?<n [^>]*Element="7")/, 15] : [/(<fragment[^>]*>(?:(?!<fragment)[\s\S])*?<n [^>]*Element="8")/, 18];
      const { doc } = await between(label), file = writeCdxml(doc), marked = file.replace(first, `$1 Isotope="${mass}"`);
      expect(marked).not.toBe(file);
      const d = readCdxml(marked).doc;
      if (turn === 'flip') editorOf(d).flip('h'); else step(d, () => { for (const a of [...d.atoms.values()]) d.updateAtom(a.id, { x: a.x + 3 }); });
      const now = writeCdxml(d);
      expect(now, `${label} ${turn}`).toContain(`Isotope="${mass}"`);
      expect(pastedElementListNote(cdxmlDrawing(marked)), `${label} pasted`).toContain(INNER_ISOTOPE_NOTE);
      expect(readCdxml(now).stats.notes ?? [], `${label} ${turn}`).toEqual([INNER_ISOTOPE_NOTE]);
    }
  });

  it('says on a paste too that the atoms inside it don\'t match its text', async () => {
    const { doc } = await between('CONH'), file = writeCdxml(doc);
    // (the two bonds of the label in each other's place inside it)
    const inner = /<fragment[^>]*>((?:(?!<fragment)[\s\S])*?)<\/fragment>/g, m = [...file.matchAll(inner)].find((x) => x[1].includes('ExternalConnectionPoint'))!;
    const points = [...m[1].matchAll(/<n id="(\d+)"[^>]*ExternalConnectionPoint/g)].map((x) => x[1]), [p, q] = points;
    const other = m[0].replace(/(<b [^>]*)/g, (b) => b.replace(/"(\d+)"/g, (x, k) => (k === p ? `"${q}"` : k === q ? `"${p}"` : x)));
    expect(other).not.toBe(m[0]);
    const pasted = cdxmlDrawing(file.replace(m[0], other));
    expect(pastedElementListNote(pasted)).toContain('“CONH”');
    expect(pastedElementListNote(cdxmlDrawing(file))).toBe('');
  });

  it('reads the page where an earlier version moved the neighbors and kept what the file said of its ends', async () => {
    const { doc, id } = await made('CONH');
    step(doc, () => { const [p, q] = doc.neighbors(id), a = doc.atoms.get(id)!; doc.updateAtom(p.id, { x: a.x, y: a.y - 20 }); doc.updateAtom(q.id, { x: a.x, y: a.y + 20 }); });
    const xml = writeCdxml(doc), bare = (x: string) => x.replace(/<objecttag[^>]*label ends[^>]*\/>/g, ''), { doc: back } = readCdxml(xml);
    expect(xml).toContain('Chem Illustrator label ends');
    expect(await inchi(back)).toBe(await inchi(doc));
    const c = [...back.atoms.values()].find((a) => a.label)!, [p, q] = back.neighbors(c.id).map((n) => `p="${n.x.toFixed(2)} ${n.y.toFixed(2)}"`);
    const swapped = xml.replaceAll(p, '#').replaceAll(q, p).replaceAll('#', q);
    expect(swapped).not.toBe(xml);
    expect(await inchi(readCdxml(swapped).doc)).toBe(await inchi(readCdxml(bare(swapped)).doc));
  });
});
