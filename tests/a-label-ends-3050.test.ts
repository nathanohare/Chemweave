// @vitest-environment jsdom
//
// A label between two bonds (CO2 of an ester, CONH of an amide) meets the bond on its left with the left end of its text, so a command that puts the
// other bond on the left must show the label turned round (O2C, HNOC): left as it was, the ester was its reverse, another molecule. Every command that
// moves atoms is run over such labels and the drawing compared with itself before.
// no source needed: each drawing is compared with itself before the command.

import { describe, expect, it } from 'vitest';
import { drawingOfMany, structures } from '../src/cli/ops';
import { Editor } from '../src/editor/editor';
import { mirrorX, snapshot, transform } from '../src/editor/arrange';
import { Doc } from '../src/model';
import { placeTemplate, templateFromAtoms } from '../src/chem/templates';
import { labelBridge } from '../src/chem/diatomic-bridge';
import { mergeAtom } from '../src/chem/join';
import { labelAlignPatch } from '../src/chem/label-align';
import { readCdxml } from '../src/io/cdxml';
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

// (the last ones are typed from their other end, as they read the same turned round or are never shown so)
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
      doc.edit('Label Alignment', () => doc.updateAtom(id, { just: 'left' }));
      const again = readCdxml(writeCdxml(doc)).doc;
      expect([...again.atoms.values()].map((a) => a.label).filter(Boolean)).toContain(label);
      expect(await inchi(again), label).toBe(await inchi(doc));
    }
  });

  it('leaves alone a label turned round or typed over by hand, and one between two bonds that stay', async () => {
    const { doc, id } = await made('CO2'), was = await inchi(doc);
    // (Label Alignment says which way the person wants it read)
    doc.edit('Label Alignment', () => doc.updateAtom(id, { just: 'left' }));
    expect(await inchi(doc)).not.toBe(was);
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
});
