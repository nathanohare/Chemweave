// @vitest-environment jsdom
//
// Pictures exported from the Canvas keep the drawing inside (src/io/picture-drawing.ts):
// 1. only what the picture shows goes inside (nothing hidden by the Selection Pane or Layers panel,
//    nothing a frame drawn from data remembers of a hidden label, only the selection for a picture
//    of a selection), on every path that sends a drawing to another program;
// 2. the drawing, its picture and its name are taken before the Save As window opens, from a copy,
//    because the window's drawing is one object that tabs swap their contents into;
// 3. pasting a picture with a drawing inside offers Insert as Picture.
// (main.ts runs the app when imported, so where a check cannot be made any other way its functions are
// checked from their source, and offerInsertAsPicture is run from its source with the app stubbed.)
// The molecule is ethanol (CCO) and the notes are made-up words, not lab data.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { writeCdxml } from '../src/io/cdxml-write';
import { drawingInSvg, svgWithDrawing } from '../src/io/picture-drawing';
import { writeBatchItem } from '../src/io/batch-convert';
import { readPasteEvent, embeddedForWord, isEmpty } from '../src/io/clipboard';
import { embedDrawingOf, snapshotOf, takeForExport } from '../src/io/picture-embed';
import { recordPicture } from '../src/render/picture';
import { drawingInEmf } from '../src/render/emf';
import { readCdxml } from '../src/io/cdxml';
import { extractDrawing } from '../src/io/extract-drawing';
import { withoutHidden } from '../src/live/visible';

const L = ACS_1996.bondLength;
const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The source of one top-level function of a file. */
const fnSource = (head: string, text = main) => { const at = text.indexOf(head); expect(at, head).toBeGreaterThan(-1); return text.slice(at, text.indexOf('\n}\n', at) + 2); };

/** Ethanol with a visible note, a hidden note and a hidden rectangle. */
function drawing(): Doc {
  const d = new Doc();
  d.style = { ...ACS_1996 };
  d.bulk(() => {
    const a = d.addAtom(0, 0), b = d.addAtom(L, 0), c = d.addAtom(2 * L, 0, 8);
    d.addBond(a.id, b.id); d.addBond(b.id, c.id);
    d.addCaption({ x: 0, y: 60, runs: [{ text: 'shown note', size: 10 }] });
    d.addCaption({ x: 0, y: 90, runs: [{ text: 'hidden note', size: 10 }], hidden: true });
    d.addShape({ kind: 'rect', x1: 0, y1: 120, x2: 30, y2: 150, name: 'hidden box', hidden: true } as never);
    d.addShape({ kind: 'rect', x1: 40, y1: 120, x2: 70, y2: 150, name: 'shown box' } as never);
  });
  return d;
}
const hiddenCaption = (d: Doc) => [...d.captions.values()].find((c) => c.hidden)!;

describe('only what the picture shows goes inside it', () => {
  it('leaves hidden notes and shapes out of the drawing kept for a picture, and keeps the rest', () => {
    const d = drawing();
    const part = embedDrawingOf(d);
    expect(part.atoms.size).toBe(3);
    expect([...part.captions.values()].map((c) => c.runs[0].text)).toEqual(['shown note']);
    expect([...part.shapes.values()].map((s) => s.name)).toEqual(['shown box']);
    // (the drawing itself is untouched)
    expect(d.captions.size).toBe(2);
    expect(d.shapes.size).toBe(2);
  });

  it('keeps only the selection for a picture of a selection', () => {
    const d = drawing();
    const shown = [...d.captions.values()].find((c) => !c.hidden)!;
    const part = embedDrawingOf(d, { atoms: new Set(), bonds: new Set(), captions: new Set([shown.id]), arrows: new Set(), shapes: new Set() });
    expect(part.atoms.size).toBe(0);
    expect(part.captions.size).toBe(1);
    expect(part.shapes.size).toBe(0);
  });

  it('keeps the page setup and guides of a whole drawing, as the file would', () => {
    const d = drawing();
    d.page = { w: 612, h: 792, name: 'Letter', grow: true } as never;
    const part = embedDrawingOf(d);
    expect(part.page).toMatchObject({ w: 612, h: 792, name: 'Letter' });
    expect(part.style).toEqual(d.style);
  });

  it('lets go of an arrow glued to a hidden shape and drops a kept ChemDraw object that names a hidden note', () => {
    const d = drawing();
    const box = [...d.shapes.values()].find((s) => s.hidden)!;
    d.bulk(() => {
      d.addArrow({ tail: { x: 0, y: 200 }, head: { x: 50, y: 200 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, from: { shape: box.id, port: 0 } } as never);
    });
    d.kept = [{ xml: '<bracketedgroup/>', refs: { x: `c${hiddenCaption(d).id}` } }, { xml: '<other/>', refs: { x: 'a1' } }];
    const part = embedDrawingOf(d);
    expect([...part.arrows.values()][0].from).toBeUndefined();
    expect(part.kept.map((k) => k.xml)).toEqual(['<other/>']);
  });

  it('drops a kept ChemDraw object that names nothing here, or names a hidden ChemDraw object\'s structure, when something is hidden', () => {
    const d = drawing();
    d.bulk(() => {
      // a second structure (methane), part of a ChemDraw object hidden in PowerPoint's Selection Pane
      const m = d.addAtom(0, 300);
      d.updateAtom(m.id, { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } } as never);
    });
    const ole = [...d.atoms.values()].find((a) => a.ole)!.id;
    d.kept = [{ xml: '<named-nothing/>', refs: {} }, { xml: '<names-hidden-structure/>', refs: { 5: `frag:a${ole}` } }, { xml: '<names-hidden-bond/>', refs: { 6: 'a1', 7: `a${ole}` } }, { xml: '<names-ethanol/>', refs: { 8: 'frag:a1' } }];
    expect(embedDrawingOf(d).kept.map((k) => k.xml)).toEqual(['<names-ethanol/>']);
    // (with nothing hidden, a kept object naming nothing goes along: there is nothing hidden for it to hold)
    const plain = new Doc();
    plain.bulk(() => { plain.addAtom(0, 0); });
    plain.kept = [{ xml: '<named-nothing/>', refs: {} }];
    expect(embedDrawingOf(plain).kept.map((k) => k.xml)).toEqual(['<named-nothing/>']);
  });

  it('leaves out of a picture\'s drawing a ChemDraw property that names a structure hidden there, in a file read from CDXML', () => {
    // a CDXML file with two one-atom structures (methane, a textbook example), each with a ChemDraw property naming it and a
    // caption showing it
    const cdxml = `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">
      <fragment id="10"><n id="11" p="100 100"/></fragment>
      <fragment id="20"><n id="21" p="200 100"/></fragment>
      <t id="30" p="100 130"><s font="3" size="10" face="0">CH4 shown</s></t>
      <t id="40" p="200 130"><s font="3" size="10" face="0">CH4 hidden</s></t>
      <chemicalproperty id="50" ChemicalPropertyDisplayID="30" BasisObjects="10" ChemicalPropertyType="Formula"/>
      <chemicalproperty id="60" ChemicalPropertyDisplayID="40" BasisObjects="20" ChemicalPropertyType="ExactMass"/>
    </page></CDXML>`;
    const d = readCdxml(cdxml).doc;
    expect(d.kept.length).toBe(2);
    // the second structure is part of a ChemDraw object hidden in PowerPoint (its caption shown, so only the atom is hidden)
    const hid = [...d.atoms.values()].find((a) => a.x > 150)!;
    d.bulk(() => d.updateAtom(hid.id, { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } } as never));
    const out = writeCdxml(embedDrawingOf(d), { name: 'Picture.cdxml', own: true });
    expect(out).toContain('ChemicalPropertyType="Formula"');
    expect(out).not.toContain('ExactMass');
  });

  it('drops a kept ChemDraw object whose names all point at things the drawing has not got, when something is hidden', () => {
    const d = drawing();
    // (a property naming atom 99 and caption 98, neither in the drawing: it can't be told apart from hidden content)
    d.kept = [{ xml: '<dangling/>', refs: { 5: 'a99', 6: 'c98' } }, { xml: '<names-ethanol/>', refs: { 8: 'frag:a1', 9: 'a99' } }];
    expect(embedDrawingOf(d).kept.map((k) => k.xml)).toEqual(['<names-ethanol/>']);
  });

  it('leaves out of a picture\'s drawing an id-less ChemDraw property that names a structure hidden there, in a file read from CDXML', () => {
    // as the test above, the hidden structure's property (ChemDraw writes chemicalproperty with an id, but CDXML does not
    // need one) with no id of its own
    const cdxml = `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">
      <fragment id="10"><n id="11" p="100 100"/></fragment>
      <fragment id="20"><n id="21" p="200 100"/></fragment>
      <t id="30" p="100 130"><s font="3" size="10" face="0">CH4 shown</s></t>
      <t id="40" p="200 130"><s font="3" size="10" face="0">CH4 hidden</s></t>
      <chemicalproperty id="50" ChemicalPropertyDisplayID="30" BasisObjects="10" ChemicalPropertyType="Formula"/>
      <chemicalproperty ChemicalPropertyDisplayID="40" BasisObjects="20" ChemicalPropertyType="ExactMass"/>
    </page></CDXML>`;
    const d = readCdxml(cdxml).doc;
    expect(d.kept.length).toBe(2);
    const hid = [...d.atoms.values()].find((a) => a.x > 150)!;
    d.bulk(() => d.updateAtom(hid.id, { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } } as never));
    const out = writeCdxml(embedDrawingOf(d), { name: 'Picture.cdxml', own: true });
    expect(out).toContain('ChemicalPropertyType="Formula"');
    expect(out).not.toContain('ExactMass');
    // (with nothing hidden, the file is written as it was read: both kept)
    const all = writeCdxml(readCdxml(cdxml).doc, { name: 'Picture.cdxml', own: true });
    expect(all).toContain('ExactMass');
  });

  it('takes out of a CDXML file written in place only the id-less ChemDraw property the drawing kept, not a like one inside a structure', () => {
    // as the test above, with an element of the same XML inside the shown structure: this program does not read it as a
    // kept object (it is not on the page or in a group), so it is not the one taken out
    const prop = '<chemicalproperty ChemicalPropertyDisplayID="40" BasisObjects="20" ChemicalPropertyType="ExactMass"/>';
    const cdxml = `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">
      <fragment id="10"><n id="11" p="100 100"/>${prop}</fragment>
      <fragment id="20"><n id="21" p="200 100"/></fragment>
      <t id="40" p="200 130"><s font="3" size="10" face="0">CH4 hidden</s></t>
      ${prop}
    </page></CDXML>`;
    const d = readCdxml(cdxml).doc;
    expect(d.kept.length).toBe(1);
    const hid = [...d.atoms.values()].find((a) => a.x > 150)!;
    d.bulk(() => d.updateAtom(hid.id, { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } } as never));
    const out = new DOMParser().parseFromString(writeCdxml(embedDrawingOf(d), { name: 'Picture.cdxml', own: true }), 'application/xml');
    const props = Array.from(out.getElementsByTagName('chemicalproperty'));
    expect(props.map((e) => e.parentElement?.nodeName)).toEqual(['fragment']);
  });

  it('Copy As CDXML of a selection leaves out a kept ChemDraw object that names a shown atom and a hidden one', () => {
    const d = drawing();
    d.bulk(() => {
      // methane, part of a ChemDraw object hidden in PowerPoint's Selection Pane
      const m = d.addAtom(0, 300);
      d.updateAtom(m.id, { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } } as never);
    });
    const ole = [...d.atoms.values()].find((a) => a.ole)!.id;
    d.kept = [{ xml: '<names-both/>', refs: { 6: 'a1', 7: `a${ole}` } }, { xml: '<names-ethanol/>', refs: { 8: 'frag:a1' } }];
    const sel = { atoms: new Set([1, 2, 3]), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    expect(embedDrawingOf(d, sel).kept.map((k) => k.xml)).toEqual(['<names-ethanol/>']);
    // (the CDXML written of it, as Copy As CDXML of a selection writes it)
    const text = writeCdxml(embedDrawingOf(d, sel), { name: 'Clipboard.cdxml' });
    expect(text).toContain('names-ethanol');
    expect(text).not.toContain('names-both');
  });

  it('forgets a hidden label in a frame drawn from data, in its labels, its data and its member list', () => {
    const d = drawing();
    const hid = hiddenCaption(d), shown = [...d.captions.values()].find((c) => !c.hidden)!;
    d.bulk(() => {
      // an energy diagram's frame (kept as data), holding both notes as its labels
      d.addShape({ kind: 'rect', x1: -10, y1: 40, x2: 100, y2: 110, energy: { levels: [] }, madeLabels: [{ text: 'hidden note', runs: [{ text: 'hidden note' }] }, { text: 'shown note', runs: [{ text: 'shown note' }] }], frame: { atoms: [], captions: [hid.id, shown.id], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } } as never);
      // a plain fitted frame round the structure and the hidden note
      d.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 100, y2: 100, frame: { atoms: [1], captions: [hid.id], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } } as never);
    });
    const part = embedDrawingOf(d);
    const framed = [...part.shapes.values()].filter((s) => s.frame);
    expect(framed).toHaveLength(2);
    const energy = framed.find((s) => s.frame!.captions.includes(shown.id))!;
    expect(energy.energy).toBeUndefined();
    expect(energy.madeLabels).toBeUndefined();
    expect(energy.frame!.captions).toEqual([shown.id]);
    const plain = framed.find((s) => s !== energy)!;
    expect(plain.frame!.captions).toEqual([]);
    expect(plain.frame!.fit).toBe(true);
    // (and nothing of the hidden words is written)
    expect(writeCdxml(part, { own: true })).not.toContain('hidden note');
  });

  it('Copy As CDXML of the whole drawing, of a sheet cell and of a Document\'s drawing, and Live Link\'s read, forget a hidden label in a frame', () => {
    const d = drawing();
    const hid = hiddenCaption(d), shown = [...d.captions.values()].find((c) => !c.hidden)!;
    d.bulk(() => {
      // an energy diagram's frame (kept as data), holding both notes as its labels
      d.addShape({ kind: 'rect', x1: -10, y1: 40, x2: 100, y2: 110, energy: { levels: [] }, madeLabels: [{ text: 'hidden note', runs: [{ text: 'hidden note' }] }, { text: 'shown note', runs: [{ text: 'shown note' }] }], frame: { atoms: [], captions: [hid.id, shown.id], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } } as never);
    });
    // the whole drawing's Copy As CDXML (extractDrawing of the shown drawing), a sheet cell's and a Document's (the shown
    // drawing written whole, as Live Link's read writes it)
    for (const part of [extractDrawing(withoutHidden(d), null), withoutHidden(d)]) {
      const energy = [...part.shapes.values()].find((s) => s.frame)!;
      expect(energy.energy).toBeUndefined();
      expect(energy.madeLabels).toBeUndefined();
      expect(energy.frame!.captions).toEqual([shown.id]);
      const text = writeCdxml(part, { name: 'Clipboard.cdxml' });
      expect(text).not.toContain('hidden note');
      expect(text).toContain('shown note');
    }
    // (the drawing in the window keeps all of it)
    expect([...d.shapes.values()].find((s) => s.frame)!.madeLabels).toHaveLength(2);
  });

  it('keeps the data of a frame whose own shown label has the words of another frame\'s hidden one', () => {
    const d = drawing();
    const hid = hiddenCaption(d);
    d.bulk(() => {
      // an energy diagram holding the hidden note, and a second one, far from it, with its own shown label of the same words
      d.addShape({ kind: 'rect', x1: -10, y1: 40, x2: 100, y2: 110, energy: { levels: [] }, madeLabels: [{ text: 'hidden note', runs: [{ text: 'hidden note' }] }], frame: { atoms: [], captions: [hid.id], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } } as never);
      const own = d.addCaption({ x: 500, y: 60, runs: [{ text: 'hidden note', size: 10 }] });
      d.addShape({ kind: 'rect', x1: 450, y1: 40, x2: 600, y2: 110, energy: { levels: [] }, madeLabels: [{ text: 'hidden note', runs: [{ text: 'hidden note' }] }], frame: { atoms: [], captions: [own.id], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } } as never);
    });
    const part = embedDrawingOf(d, { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set([...d.captions.keys()]), arrows: new Set<number>(), shapes: new Set([...d.shapes.keys()]) });
    const frames = [...part.shapes.values()].filter((s) => s.frame).sort((a, b) => a.x1 - b.x1);
    expect(frames).toHaveLength(2);
    expect(frames[0].energy).toBeUndefined();
    expect(frames[1].energy).toBeDefined();
    expect(frames[1].madeLabels).toHaveLength(1);
  });

  it('takes out of a CDXML file written in place a kept ChemDraw object on its second page that names a hidden structure', () => {
    // as above, a file of two pages, the hidden structure and its property on the second
    const cdxml = `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">
      <fragment id="10"><n id="11" p="100 100"/></fragment>
      <t id="30" p="100 130"><s font="3" size="10" face="0">CH4 shown</s></t>
      <chemicalproperty id="50" ChemicalPropertyDisplayID="30" BasisObjects="10" ChemicalPropertyType="Formula"/>
    </page><page id="2">
      <fragment id="20"><n id="21" p="200 100"/></fragment>
      <t id="40" p="200 130"><s font="3" size="10" face="0">CH4 hidden</s></t>
      <chemicalproperty id="60" ChemicalPropertyDisplayID="40" BasisObjects="20" ChemicalPropertyType="ExactMass"/>
      <chemicalproperty ChemicalPropertyDisplayID="40" BasisObjects="20" ChemicalPropertyType="MolecularWeight"/>
    </page></CDXML>`;
    const d = readCdxml(cdxml).doc;
    expect(d.kept.length).toBe(3);
    const hid = [...d.atoms.values()].find((a) => a.x > 150)!;
    d.bulk(() => d.updateAtom(hid.id, { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } } as never));
    const out = writeCdxml(embedDrawingOf(d), { name: 'Picture.cdxml', own: true });
    expect(out).toContain('ChemicalPropertyType="Formula"');
    expect(out).not.toContain('ExactMass');
    expect(out).not.toContain('MolecularWeight');
  });

  it('Copy As CDXML of a sheet cell or a Document\'s drawing with nothing shown copies nothing and says so', () => {
    // (the commands are in main.ts's command tables, which run the app when imported: checked from their source)
    const bodies = main.split("'copy-cdxml': () => {").slice(1).map((b) => b.slice(0, b.indexOf('\n  },')));
    expect(bodies.length).toBeGreaterThanOrEqual(2);
    for (const b of bodies) {
      if (!b.includes('withoutHidden(d)')) continue;
      expect(b).toMatch(/isEmpty\(shown\)\) \{ flash\(NOTHING_TO_COPY\); return; \}/);
    }
    // (and an empty drawing is one: nothing but a hidden note)
    const d = new Doc();
    d.bulk(() => d.addCaption({ x: 0, y: 0, runs: [{ text: 'hidden note', size: 10 }], hidden: true }));
    expect(isEmpty(withoutHidden(d))).toBe(true);
  });

  it('a Batch Convert SVG keeps no hidden note in the drawing inside it', async () => {
    const svg = await writeBatchItem({ name: 'Ethanol', doc: drawing() } as never, 'svg', 300, true) as string;
    const inside = drawingInSvg(svg);
    expect(inside).not.toBeNull();
    expect(inside).not.toContain('hidden note');
    expect(inside).toContain('shown note');
    expect(svg).not.toContain('hidden note');
  });
});

describe('the editable drawing keeps hidden things, the picture does not', () => {
  // (text is measured on a canvas, which jsdom lacks: a stand-in that gives each letter a width)
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
  const realContext = proto.getContext;
  beforeAll(() => {
    const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : () => ctx), set: () => true });
    proto.getContext = () => ctx;
  });
  afterAll(() => { proto.getContext = realContext; });
  it('the drawing sent back to Word keeps hidden notes as data, and the picture Word shows holds none', async () => {
    const d = drawing();
    const full = writeCdxml(d, { own: true });
    const got = await embeddedForWord(d, full);
    // (the object's data, which a double-click opens again: the whole drawing, as saved)
    expect(got.cdxml).toBe(full);
    expect(got.cdxml).toContain('hidden note');
    // (the metafile's own copy of the drawing is a picture file's: only what is shown)
    const inEmf = drawingInEmf(got.picture);
    expect(inEmf).not.toBeNull();
    expect(inEmf).toContain('shown note');
    expect(inEmf).not.toContain('hidden note');
  });
  it('Ctrl+C keeps the whole drawing in Embed Source, ChemDraw\'s copy and the private formats, and only what is shown in the metafile', () => {
    const src = fnSource('export async function copyDrawing(', readFileSync(join(__dirname, '..', 'src/io/clipboard.ts'), 'utf8').replace(/\r\n/g, '\n'));
    expect(src).toContain('embedDrawingOf(doc, sel)');
    // (what is shown is read before the copy waits for its pictures, so a change made meanwhile is not in it)
    expect(src).toContain('const hiddenOut = !isEmpty(part) && holdsHidden(doc) ? embedDrawingOf(doc, sel) : null;');
    expect(src.indexOf('const hiddenOut =')).toBeLessThan(src.indexOf('await fxDrawingReady(part, true)'));
    expect(src).toContain('const shownPart = hiddenOut ?? part;');
    expect(src).toContain('withDrawing(plainEmf, shownOwn)');
    expect(src).toContain("['Embed Source', enc.encode(own)]");
    expect(src).toContain('const cdxml = hasPictures(part) ? writeCdxml(part,');
    expect(src).toContain('[OWN_FORMAT, enc.encode(own)]');
    expect(src).toContain('[NATIVE_FORMAT, enc.encode(native)]');
  });
  it('a Word object\'s CDX and a table cell\'s CDXML keep the whole drawing, and a Slides file\'s SVG holds only what is shown', () => {
    const pptx = readFileSync(join(__dirname, '..', 'src/io/pptx-write.ts'), 'utf8');
    const job = fnSource('private async drawingJob(', pptx);
    expect(job).toContain('const part = shownOle(extractDrawing(d, sel, without));');
    expect(job).toContain('svgWithDrawing(pic.svg, shownCdxml, box)');
    expect(job).toContain('[TAG.cdxml]: cdxml');
    expect(main).toContain("writeCdxml(drawing, { name: 'picture.cdxml'");
    // (the app's Word options are built in src/io/office-options.ts, shared with the command line)
    expect(readFileSync(join(__dirname, '..', 'src/io/office-options.ts'), 'utf8')).toContain('cdxmlToCdx(writeCdxml(structureDoc(contents, style), {');
  });
});

describe('the drawing and the picture are taken before the Save As window opens', () => {
  const measure = undefined;
  it('a tab brought to the front while the window is open changes neither the drawing inside nor the picture', () => {
    const d = drawing();
    const taken = takeForExport(d, { keep: true, cdxmlName: 'Ethanol.cdxml', margin: 4, measure });
    const before = recordPicture(taken.snap, 4)!;
    // (the window's drawing is one object that tabs swap their contents into: here another drawing comes in)
    const other = new Doc();
    other.style = { ...ACS_1996 };
    other.bulk(() => { other.addAtom(0, 0); other.addCaption({ x: 0, y: 0, runs: [{ text: 'other tab', size: 10 }] }); });
    d.restoreContents(other.contents());
    expect(taken.inside).toContain('shown note');
    expect(taken.inside).not.toContain('other tab');
    expect(taken.snap.atoms.size).toBe(3);
    expect(recordPicture(taken.snap, 4)!.box).toEqual(before.box);
    expect(taken.pic!.box).toEqual(before.box);
  });
  it('a copy of the drawing is its own: changing the drawing afterwards does not change it', () => {
    const d = drawing();
    const snap = snapshotOf(d);
    d.bulk(() => { for (const id of [...d.atoms.keys()]) { for (const b of [...d.bonds.keys()]) d.removeBond(b); d.removeAtom(id); } });
    expect(snap.atoms.size).toBe(3);
    expect(snap.bonds.size).toBe(2);
  });
  it('leaves the drawing out when it holds a cropped picture, but not when that picture is hidden', () => {
    const withPicture = (hidden: boolean) => {
      const d = drawing();
      d.bulk(() => { d.addShape({ kind: 'picture', x1: 0, y1: 160, x2: 40, y2: 200, src: 'data:image/png;base64,AAAA', crop: { l: 0.1, t: 0, r: 0, b: 0 }, ...(hidden ? { hidden: true } : {}) } as never); });
      return d;
    };
    const cropped = takeForExport(withPicture(false), { keep: true, cdxmlName: 'a.cdxml', margin: 4, measure });
    expect(cropped.inside).toBeNull();
    expect(cropped.note).toContain('cropped picture');
    const hidden = takeForExport(withPicture(true), { keep: true, cdxmlName: 'a.cdxml', margin: 4, measure });
    expect(hidden.inside).toContain('shown note');
    expect(hidden.note).toBe('');
  });
  it('nothing is written when the drawing is not to be kept inside', () => {
    expect(takeForExport(drawing(), { keep: false, cdxmlName: 'a.cdxml', margin: 4, measure }).inside).toBeNull();
  });
  it('Export Picture and Export PDF take their copy through takeForExport and keep no live drawing after the window', () => {
    for (const head of ['async function exportPicture(', 'async function exportPdf(']) {
      const src = fnSource(head);
      const at = src.indexOf('await saveFileDialog(');
      expect(src, head).toContain('takeForExport(doc,');
      expect(src.indexOf('takeForExport(doc,'), head).toBeLessThan(at);
      // (the name too: the tab's name is read before the window)
      expect(src.slice(at), head).not.toMatch(/\btab\.name\b/);
      expect(src.slice(at), head).not.toMatch(/\bdoc\b/);
    }
  });
  it('Export Picture paints the bitmap after the window from the copy, and records a slide or design before it', () => {
    const src = fnSource('async function exportPicture(');
    const at = src.indexOf('await saveFileDialog(');
    expect(src.slice(at)).toContain('png(bitmapScale(');
    expect(src.slice(0, at)).not.toContain('png(bitmapScale(');
    expect(src.slice(0, at)).toContain('const recorded = ');
    expect(src.slice(0, at)).toContain('snapshotOf(at.doc)');
  });
  it('Copy as SVG writes the drawing before it waits for the picture', () => {
    const src = fnSource('async function copySvgOfSelection(');
    expect(src.indexOf('embedDrawingOf(doc, sel)')).toBeGreaterThan(-1);
    expect(src.indexOf('embedDrawingOf(doc, sel)')).toBeLessThan(src.indexOf('await drawingSvgToShare('));
    expect(src).not.toContain('drawn');
  });
});

describe('pasting a picture with a drawing inside', () => {
  const inside = writeCdxml(drawing(), { name: 'Ethanol.cdxml', own: true });
  const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', inside);
  const bytes = new TextEncoder().encode(svg);
  const event = () => ({ clipboardData: { getData: () => '', types: ['Files'], files: [{ type: 'image/svg+xml', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }] } }) as unknown as ClipboardEvent;

  it('gives the drawing, with the picture kept for Insert as Picture', async () => {
    const got = await readPasteEvent(event());
    expect(got.kind).toBe('drawing');
    if (got.kind !== 'drawing') return;
    expect(got.doc.atoms.size).toBe(3);
    expect(got.picture?.mime).toBe('image/svg+xml');
    expect(new TextDecoder().decode(got.picture!.bytes)).toBe(svg);
  });
  it('offers no picture for one that holds no drawing (a picture of something copied here)', () => {
    const clip = readFileSync(join(__dirname, '..', 'src/io/clipboard.ts'), 'utf8');
    const own = clip.split('\n').find((l) => l.includes('await isOwnPicture(bytes, mime)'))!;
    expect(own).toContain("kind: 'drawing'");
    expect(own).not.toContain('picture');
  });

  const functions = () => ['function historyMark(', 'function stepsSinceMark(', 'function offerInsertAsPicture('].map((h) => fnSource(h)).join('\n');
  /** The offer run against a made-up history (each step an object), the paste making `made` steps. */
  function setUp(made: number, deckLength?: number) {
    const steps: object[] = [{}, {}];
    let contents = {};
    const doc = {
      get topStep() { return steps[steps.length - 1]; }, get contentsKey() { return contents; },
      stepsSince: (t: object | undefined) => { const i = steps.lastIndexOf(t as object); return i < 0 ? -1 : steps.length - 1 - i; },
    };
    const state = { mode: 'drawing', deckLength, undone: 0, placed: [] as unknown[][], message: '', toast: null as null | (() => void) };
    const deps = {
      doc,
      flash: (m: string, _ms?: number, action?: { run: () => void }) => { state.message = m; if (action) state.toast = action.run; },
      undo: () => { state.undone++; steps.pop(); if (state.deckLength !== undefined) state.deckLength--; },
      placePicture: (...a: unknown[]) => { state.placed.push(a); },
      deckNow: () => (state.deckLength === undefined ? null : { historyLength: state.deckLength }),
      siActive: () => state.mode === 'si',
      sheetActive: () => state.mode === 'sheet',
      docActive: () => state.mode === 'document',
    };
    const js = ts.transpileModule(functions(), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const run = new Function(...Object.keys(deps), `${js}; return { historyMark, offerInsertAsPicture };`)(...Object.values(deps)) as { historyMark: () => unknown; offerInsertAsPicture: (p: unknown, at: unknown, mark: unknown, note?: string) => void };
    const mark = run.historyMark();
    for (let i = 0; i < made; i++) steps.push({});
    if (state.deckLength !== undefined) state.deckLength += made;
    run.offerInsertAsPicture({ mime: 'image/png', bytes: new Uint8Array([1]) }, { x: 5, y: 6 }, mark, 'Renumbered.');
    return { steps, state, swap: () => { contents = {}; } };
  }

  for (const made of [1, 2, 5]) {
    it(`takes back exactly the ${made} step${made > 1 ? 's' : ''} the paste made and places the picture where the drawing went`, () => {
      const { steps, state } = setUp(made);
      expect(state.message).toBe('Renumbered. Pasted the drawing kept inside the picture, ready to edit.');
      state.toast!();
      expect(state.undone).toBe(made);
      expect(steps).toHaveLength(2);
      expect(state.placed).toEqual([[new Uint8Array([1]), 'image/png', { x: 5, y: 6 }]]);
    });
  }
  it('offers nothing when the paste made no step', () => {
    const { state } = setUp(0);
    expect(state.toast).toBeNull();
  });
  it('does nothing when something else has been done since the paste, or another tab is in front', () => {
    const a = setUp(2);
    a.steps.push({});
    a.state.toast!();
    expect(a.state.undone).toBe(0);
    expect(a.state.placed).toHaveLength(0);
    const b = setUp(2);
    b.swap();
    b.state.toast!();
    expect(b.state.undone).toBe(0);
    for (const mode of ['document', 'sheet', 'si']) {
      const c = setUp(2);
      c.state.mode = mode;
      c.state.toast!();
      expect(c.state.undone).toBe(0);
    }
  });
  it('works in a presentation, whose slides share one history', () => {
    const { state } = setUp(3, 10);
    state.toast!();
    expect(state.undone).toBe(3);
    expect(state.placed).toHaveLength(1);
  });
  it('pasteFrom offers it only while this tab is in front, at the point the drawing went, and Insert Picture and drops share it', () => {
    const src = fnSource('async function pasteFrom(');
    expect(src).toContain('if (got.picture && !here.left()) offerInsertAsPicture(got.picture, point, before, said);');
    expect(src).toContain('said = [done.note, done.listNote].filter(Boolean).join(\' \');');
    expect(src).toContain('said = await keepPasteInside(false, false, said);');
    expect(src.indexOf('await keepPasteInside(')).toBeLessThan(src.indexOf('offerInsertAsPicture('));
    const inside = fnSource('async function placeDrawingInside(');
    expect(inside).toContain('picture: { mime, bytes }');
    expect(inside).not.toContain('flash(');
  });
});
