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
import { atomPlacements, parseOwnTemplates, placeTemplate, templateFromAtoms } from '../src/chem/templates';
import { endLetters, groupText, labelBridge, leftOnPage } from '../src/chem/diatomic-bridge';
import { atomWarnings } from '../src/chem/warnings';
import { arrowStart } from '../src/chem/label-sides';
import { mergeAtom } from '../src/chem/join';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { cdxmlDrawing, copiedDrawing, insertDrawing, pastedElementListNote, ownDrawing } from '../src/io/clipboard';
import { structuresLeft, withoutLeftOut } from '../src/io/extract-drawing';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf } from '../src/document/document';
import { Deck } from '../src/deck/deck';
import { toMolfile } from '../src/chem/molfile';
import { bracketsAround } from '../src/objects';
import { expandNumbered, repeatGroups } from '../src/chem/polymer';
import { withGroups } from '../src/chem/rgroup';
import { buildVariant, genericSites } from '../src/chem/markush';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { pushArrow, pushPins } from '../src/chem/mechanism';
import { alignLabels, labelAlignPatch } from '../src/chem/label-align';
import { expandBetween } from '../src/chem/expand-bridge';
import { INNER_ISOTOPE_NOTE, readCdxml } from '../src/io/cdxml';
import { typedAsShown } from '../src/io/label-turn';
import { writeCdxml } from '../src/io/cdxml-write';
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

const LABELS = ['CO2', 'CONH', 'CH(OH)CH2', 'SO2NH', 'OCH2', 'CONMe', 'COO', 'C(O)NH', 'OCO', 'CH=N', '(CH2)2O', 'C(=O)O', 'CH2CO', 'CH=CHO'];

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

import { appendFileSync } from 'node:fs';
const out = (x: string) => appendFileSync('/tmp/ring.txt', x + '\n');
describe('x', () => {
  const typeIn = (ed: Editor, id: number, text: string) => {
    ed.editLabel(id);
    const box = document.querySelector('.label-input')!, had = box.textContent;
    box.textContent = text;
    box.dispatchEvent(new Event('input'));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    return had;
  };
  it('ring', async () => {
    for (const label of ['CO2', 'CONH', 'OCH2']) for (const k of [0, 1, 2, 3, 4, 5]) {
      const { doc } = await drawingOfMany([{ text: 'FC1CCCCC1', kind: 'smiles' }]), id = [...doc.atoms.keys()][k + 1]; if (k === 0) continue;
      const ed = editorOf(doc); typeIn(ed, id, label);
      const a = inchi(doc), A = doc.atoms.get(id)!, box1 = typedAsShown(doc, A)?.text ?? A.label!, w = await a, turned = [...label].join('') === box1 ? (label === 'CO2' ? 'O2C' : label === 'CONH' ? 'HNOC' : 'H2CO') : label;
      typeIn(ed, id, turned); const B = doc.atoms.get(id)!, box2 = typedAsShown(doc, B)?.text ?? B.label!;
      out(`${label} at ${k} (${Math.round(A.x - [...doc.atoms.values()].reduce((p, q) => p + q.x, 0) / doc.atoms.size)},${Math.round(A.y - [...doc.atoms.values()].reduce((p, q) => p + q.y, 0) / doc.atoms.size)}): box ${box1}, typed ${turned} -> box ${box2} label ${B.label} reversed ${w !== await inchi(doc)}`);
    }
  });
});
