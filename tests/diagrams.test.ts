// @vitest-environment jsdom
//
// SmartArt-style diagrams (Insert ▸ Diagram): shapes and connectors drawn from lines of text inside
// an invisible frame that keeps the text and look, drawn again when either changes or the frame is
// resized, and saved as a group of shapes in PowerPoint and Word files (with words typed into the
// shapes there coming back into the text).

import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape } from '../src/model';
import { POINTS } from '../src/editor/arrange';
import { shapeBox } from '../src/objects';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { fillFrameMembers } from '../src/editor/frames';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, runStyleOf } from '../src/document/document';
import { geoDef, sliceId } from '../src/design/geo';
import {
  cleanDiagram, DIAGRAM_COLOURS, DIAGRAM_LAYOUTS, diagramFrameOf, diagramParts, heldLines, inkOn, newDiagram, parseOutline, putDiagram, refitDiagrams,
  setItemText, textFromShapes, ungroupDiagram, type DiagramData,
} from '../src/design/diagrams';
import { textArea } from '../src/design/geo';
import { layoutText } from '../src/text/layout';
import { arialWidth } from '../src/text-metrics';

function put(d: DiagramData) {
  const doc = new Doc();
  const frame = doc.edit('d', () => putDiagram(doc, POINTS, d, { x: 50, y: 40 }));
  return { doc, frame, s: doc.shapes.get(frame)! };
}

const words = (s: Shape) => s.text?.runs.map((r) => r.text).join('') ?? '';

describe('the text', () => {
  it('makes a tree from Tabs or two spaces, taking out bullets typed in front, and reads [icon] names', () => {
    const items = parseOutline('First\n\tUnder first\n\t\tDeeper\n  Also under first\n\nSecond\n- Third\n[flask] Fourth');
    expect(items.map((x) => x.text)).toEqual(['First', 'Second', 'Third', 'Fourth']);
    expect(items[0].kids.map((x) => x.text)).toEqual(['Under first', 'Also under first']);
    expect(items[0].kids[0].kids[0]).toMatchObject({ text: 'Deeper', depth: 2, n: 3 });
    expect(items[3].icon).toBe('icon:flask');
    // a line's words change, its indent and icon stay
    expect(setItemText('A\n\t[x] B\nC', 2, 'Bee')).toBe('A\n\t[x] Bee\nC');
  });

  it('cleans what a file says, keeping what it can', () => {
    expect(cleanDiagram({ layout: 'cycle', text: 'a', colours: 'nope', accent: 'red', w: -1 })).toMatchObject({ layout: 'cycle', colours: 'accent', accent: '#4472c4', w: 400 });
    expect(cleanDiagram({ text: 1 })).toBeNull();
    // looks: numbered lines of pieces with text; anything else is left out
    expect(cleanDiagram({ layout: 'process', text: 'a', rich: { 0: [{ text: 'a', bold: true, sub: 'yes' }], x: [{ text: 'b' }], 2: [{ bold: true }], 3: 'c' } })!.rich).toEqual({ 0: [{ text: 'a', bold: true }] });
    expect(cleanDiagram({ layout: 'process', text: 'a', rich: [] })!.rich).toBeUndefined();
    expect(inkOn('#4472c4')).toBe('#ffffff');
    expect(inkOn('#dae3f3')).toBe('#000000');
  });
});

describe('layouts', () => {
  it('every layout draws in every colour scheme, inside its box, with all its words, at one size that fits', () => {
    for (const l of DIAGRAM_LAYOUTS) {
      for (const [colours] of DIAGRAM_COLOURS) {
        const d = newDiagram(l.id, null, { colours });
        const { shapes, lines } = diagramParts(d);
        expect(shapes.length, l.id).toBeGreaterThan(0);
        for (const s of shapes) {
          const b = shapeBox(s as Shape);
          expect(b.x1, `${l.id} ${colours}`).toBeGreaterThanOrEqual(-0.5);
          expect(b.y1, `${l.id} ${colours}`).toBeGreaterThanOrEqual(-0.5);
          expect(b.x2, `${l.id} ${colours}`).toBeLessThanOrEqual(d.w + 0.5);
          expect(b.y2, `${l.id} ${colours}`).toBeLessThanOrEqual(d.h + 0.5);
        }
        // every line of the text shows somewhere (but the icon names)
        const shown = shapes.map((s) => words(s as Shape)).join('\n');
        for (const it of l.sample.split('\n')) expect(shown, l.id).toContain(it.trim().replace(/^\[[a-z-]+\]\s*/, '').replace(/[_^]/g, '').slice(0, 4));
        const sizes = new Set(shapes.flatMap((s) => (s.text?.runs ?? []).filter((r) => !r.sub && !r.sup && r.text !== '\n').map((r) => r.size)));
        for (const z of sizes) expect(z!, l.id).toBeGreaterThanOrEqual(4);
        if (l.id === 'cycle') expect(lines.every((x) => x.sweep && x.headStyle === 'full')).toBe(true);
        if (l.id === 'org') expect(lines.every((x) => x.elbow && x.from && x.to)).toBe(true);
      }
    }
  });

  it('gives the item shapes of one diagram one text size (as SmartArt does)', () => {
    const { shapes } = diagramParts(newDiagram('process', 'A\nA much longer step name\nC'));
    const heads = shapes.filter((s) => s.name?.startsWith('Item ')).map((s) => s.text!.runs[0].size);
    expect(new Set(heads).size).toBe(1);
  });

  it('a fixed text size is kept', () => {
    const { shapes } = diagramParts(newDiagram('blocks', 'One\nTwo', { size: 13 }));
    expect(shapes.every((s) => s.text!.runs.every((r) => r.size === 13))).toBe(true);
  });

  it('puts the lines under an item in its shape as bullets, and formulas get subscripts', () => {
    const { shapes } = diagramParts(newDiagram('blocks', 'Reagents\n\tCH2Cl2\n\t\tdry'));
    const s = shapes[0];
    expect(words(s as Shape)).toBe('Reagents\nCH2Cl2\ndry');
    expect(s.text!.paras).toEqual([{}, { list: 'bullet', align: 'left' }, { list: 'bullet', align: 'left', level: 1 }]);
    expect(s.text!.runs.find((r) => r.text === '2')?.sub).toBe(true);
    expect(s.name).toBe('Items 1-3');
    expect(heldLines(s)).toEqual([1, 2, 3]);
  });

  it('draws pyramid layers as trapeziums narrowing upwards (or downwards in a funnel)', () => {
    const up = geoDef(sliceId(0.25)).draw(100, 20).body;
    expect(up[0]).toEqual(['M', 25, 0]);
    const down = geoDef(sliceId(-0.25)).draw(100, 20).body;
    expect(down[2]).toEqual(['L', 75, 20]);
    const { shapes } = diagramParts(newDiagram('pyramid', 'a\nb\nc'));
    expect(shapes[0].geo).toBe(sliceId(0.5));
  });
});

describe('in a drawing', () => {
  it('keeps the shapes in a frame that holds the text, and picks the whole diagram first', () => {
    const { doc, frame, s } = put(newDiagram('process', 'A\nB\nC'));
    expect(s.diagram?.text).toBe('A\nB\nC');
    expect(s.lineWidth).toBe(0);
    expect(s.frame!.shapes.length).toBe(5); // three boxes and two arrows between
    for (const id of s.frame!.shapes) expect(diagramFrameOf(doc, 'shape', id)).toBe(frame);
  });

  it('draws again to fill its frame when the frame is resized by hand', () => {
    const { doc, frame, s } = put(newDiagram('blocks', 'A\nB'));
    const before = s.frame!.shapes.map((id) => shapeBox(doc.shapes.get(id)!));
    doc.beforeCommit = (b) => refitDiagrams(doc, b, POINTS);
    doc.edit('Resize', () => doc.updateShape(frame, { x2: s.x2 + 200 }));
    const after = doc.shapes.get(frame)!;
    expect(after.diagram!.w).toBeGreaterThan(s.diagram!.w + 150);
    const now = after.frame!.shapes.map((id) => shapeBox(doc.shapes.get(id)!));
    expect(now[1].x2).toBeGreaterThan(before[1].x2 + 150);
  });

  it('takes words typed into one of its shapes into its text', () => {
    const { doc, frame, s } = put(newDiagram('blocks', 'A\n\tsub\nB'));
    doc.beforeCommit = (b) => refitDiagrams(doc, b, POINTS);
    const box = doc.shapes.get(s.frame!.shapes[1])!;
    expect(box.name).toBe('Item 3');
    doc.edit('Type', () => doc.updateShape(box.id, { text: { runs: [{ text: 'Bravo' }] } }));
    expect(doc.shapes.get(frame)!.diagram!.text).toBe('A\n\tsub\nBravo');
  });

  it('Convert to Shapes leaves plain shapes', () => {
    const { doc, frame } = put(newDiagram('process', 'A\nB'));
    let ids: number[] = [];
    doc.edit('Convert', () => { ids = ungroupDiagram(doc, frame); });
    expect(doc.shapes.has(frame)).toBe(false);
    expect(ids.length).toBe(3);
    expect([...doc.shapes.values()].some((x) => x.diagram)).toBe(false);
  });

  it('comes back from a ChemDraw file with its text, round its shapes', () => {
    const { doc } = put(newDiagram('cycle', 'One\nTwo\nThree'));
    const back = readCdxml(writeCdxml(doc, { name: 't.cdxml' })).doc;
    fillFrameMembers(back);
    const f = [...back.shapes.values()].find((x) => x.diagram)!;
    expect(f.diagram!.layout).toBe('cycle');
    expect(f.frame!.shapes.length).toBe(3);
  });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const pptxOpts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const u8 = (s: string): Uint8Array => { const b = strToU8(s); const o = new Uint8Array(b.length); o.set(b); return o; };

/** A zip with one of its text files changed. */
function edit(bytes: Uint8Array, path: RegExp, f: (x: string) => string): Uint8Array {
  const files = unzipSync(bytes);
  const out: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) out[k] = path.test(k) ? u8(f(strFromU8(v))) : (() => { const o = new Uint8Array(v.length); o.set(v); return o; })();
  return zipSync(out);
}

describe('PowerPoint', () => {
  it('saves a diagram as one group of shapes and connectors, and opens it as a diagram again', async () => {
    const { doc } = put(newDiagram('org', 'Boss\n\tLeft\n\tRight'));
    const file = await writeDeck(doc);
    const slide = strFromU8(unzipSync(file)['ppt/slides/slide1.xml']);
    expect(slide.match(/<p:grpSp>/g)?.length).toBe(1);
    expect(slide).toContain('name="Diagram');
    const group = slide.slice(slide.indexOf('<p:grpSp>'), slide.indexOf('</p:grpSp>'));
    // the boxes, and the elbow lines as PowerPoint's bent connectors stuck to them, never drawn
    // as paths (laptop bench pp-diagram: PowerPoint "repaired" connectors drawn as paths by
    // deleting everything on the slide)
    expect(group.match(/<p:sp>/g)?.length).toBe(3);
    expect(group.match(/<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="\d+" name="Elbow Connector \d+"\/><p:cNvCxnSpPr><a:stCxn /g)?.length).toBe(2);
    expect(group).not.toMatch(/<p:cxnSp>(?:(?!<\/p:cxnSp>).)*custGeom/);
    const back = readPptx(file);
    const d = new Doc();
    d.restoreContents(back.slides[0].contents);
    const f = [...d.shapes.values()].find((x) => x.diagram)!;
    expect(f.diagram!.text).toBe('Boss\n\tLeft\n\tRight');
    expect(f.frame!.shapes.length).toBe(3);
    expect(f.frame!.arrows.length).toBe(2);
    // the connectors stay stuck to the boxes
    for (const id of f.frame!.arrows) expect(f.frame!.shapes).toContain(d.arrows.get(id)!.to!.shape);
    expect(textFromShapes(d, f)).toBe(f.diagram!.text);
  });

  // review R03: the looks typed in the Diagram window come back from a .pptx
  it('keeps the looks typed in the Diagram window through a .pptx', async () => {
    const rich = { 1: [{ text: 'CH' }, { text: '2', sub: true }, { text: 'Cl' }, { text: '2', sub: true }, { text: ' wash', bold: true }] };
    const { doc } = put({ ...newDiagram('process', 'Mix\nCH2Cl2 wash'), rich });
    const back = readPptx(await writeDeck(doc));
    const f = back.slides[0].contents.shapes.find((x) => x.diagram)!;
    expect(f.diagram!.rich).toEqual(rich);
  });

  it('takes words changed in PowerPoint into the text', async () => {
    const { doc } = put(newDiagram('process', 'Mix\nHeat'));
    const file = edit(await writeDeck(doc), /slide1\.xml$/, (x) => x.replace('>Heat<', '>Reflux<'));
    const back = readPptx(file);
    const f = back.slides[0].contents.shapes.find((x) => x.diagram)!;
    expect(f.diagram!.text).toBe('Mix\nReflux');
  });

  it('draws a curved arrow as a curve', async () => {
    const { doc } = put(newDiagram('cycle', 'A\nB\nC'));
    const slide = strFromU8(unzipSync(await writeDeck(doc))['ppt/slides/slide1.xml']);
    expect(slide.match(/name="Curved Arrow/g)?.length).toBe(3);
    // and comes back as the same curved arrow
    const back = readPptx(await writeDeck(doc)).slides[0].contents;
    const before = [...doc.arrows.values()][0], after = back.arrows.find((x) => x.sweep)!;
    expect(after.sweep).toBeCloseTo(before.sweep, 6);
    expect(after.tail.x).toBeCloseTo(before.tail.x, 0);
    expect(after.head.y).toBeCloseTo(before.head.y, 0);
  });
});

/** A one-slide deck holding the drawing, as a .pptx file. */
async function writeDeck(doc: Doc, opts: PptxOptions = pptxOpts): Promise<Uint8Array> {
  const { Deck } = await import('../src/deck/deck');
  const host = new Doc();
  const deck = Deck.blank(host);
  return writePptx({ slides: [{ layout: 'blank', doc, notes: '' }], size: deck.size, master: deck.master }, opts);
}

describe('Word', () => {
  const deps: DocxDeps = {
    async picture(c) {
      const d = new Doc();
      d.restoreContents(c);
      const b = d.bounds()!;
      return { png: PNG, w: b.x2 - b.x1, h: b.y2 - b.y1, x: b.x1, y: b.y1 };
    },
    async svgToPng() { return PNG; },
  };
  const docWith = (d: DiagramData) => {
    const x = new Doc();
    x.edit('d', () => putDiagram(x, POINTS, d, { x: 0, y: 0 }));
    const t = newDocument();
    const n = runStyleOf(t.styles.Normal);
    return { ...t, objects: { 1: { kind: 'drawing' as const, contents: x.contents() } }, runs: [objectRun(1, n)] };
  };

  it('saves a diagram as a group of Word shapes, with the picture for older Words', async () => {
    const body = strFromU8(unzipSync(await writeDocx(docWith(newDiagram('process', 'Mix\nHeat')), deps))['word/document.xml']);
    expect(body).toContain('<mc:Choice Requires="wpg">');
    expect(body).toContain('<wpg:wgp>');
    expect(body.match(/<wps:wsp>/g)?.length).toBe(3);
    expect(body).toContain('<w:t xml:space="preserve">Heat</w:t>');
    expect(body).toContain('<mc:Fallback><w:drawing>');
    expect(new DOMParser().parseFromString(body, 'application/xml').getElementsByTagName('parsererror').length).toBe(0);
  });

  it('opens it as the diagram again, with words changed in Word (even once Word has replaced the picture)', async () => {
    const file = edit(await writeDocx(docWith(newDiagram('process', 'Mix\nHeat')), deps), /word\/document\.xml$/, (x) =>
      x.replace('>Heat<', '>Reflux<').replace(/<mc:Fallback>.*?<\/mc:Fallback>/, '<mc:Fallback><w:pict/></mc:Fallback>'));
    const { doc } = await readDocx(file);
    const o = Object.values(doc.objects).find((x) => x.kind === 'drawing');
    expect(o?.kind).toBe('drawing');
    const f = o!.kind === 'drawing' ? o!.contents.shapes.find((x) => x.diagram) : undefined;
    expect(f?.diagram?.text).toBe('Mix\nReflux');
    // drawn again with the new words
    expect(o!.kind === 'drawing' && o!.contents.shapes.some((x) => words(x) === 'Reflux')).toBe(true);
  });

  it('opens it as the diagram again after its Alt Text was changed in Word (#757)', async () => {
    const file = edit(await writeDocx(docWith(newDiagram('process', 'Mix\nHeat')), deps), /word\/document\.xml$/, (x) =>
      x.replace(/(<wp:docPr [^>]*?)( descr="[^"]*")?(\/>)/g, '$1 descr="Two steps of the work-up"$3').replace(/<mc:Fallback>.*?<\/mc:Fallback>/, '<mc:Fallback><w:pict/></mc:Fallback>'));
    const { doc } = await readDocx(file);
    const o = Object.values(doc.objects).find((x) => x.kind === 'drawing');
    expect(o?.kind).toBe('drawing');
    expect(o!.kind === 'drawing' ? o!.contents.shapes.find((x) => x.diagram)?.diagram?.text : undefined).toBe('Mix\nHeat');
    expect(o!.kind === 'drawing' ? o!.alt : undefined).toBe('Two steps of the work-up');
  });

  it('takes a group whose shapes have the names written but were moved in Word, and whose Alt Text was changed, as Word\'s', async () => {
    // shape names are generic (Rectangle 1), so they alone don't make it this diagram
    const file = edit(await writeDocx(docWith(newDiagram('process', 'Mix\nHeat')), deps), /word\/document\.xml$/, (x) =>
      x.replace(/(<wp:docPr [^>]*?)( descr="[^"]*")?(\/>)/g, '$1 descr="Changed"$3').replace(/(<wps:wsp>.*?<a:off x=")(\d+)/, (_, a: string, n: string) => `${a}${Number(n) + 91440}`));
    const { doc } = await readDocx(file);
    expect(Object.values(doc.objects).some((x) => x.kind === 'drawing' && x.contents.shapes.some((s) => s.diagram))).toBe(false);
  });

  it('takes a group with the names and places written but other words, and other Alt Text, as Word\'s (another document\'s diagram)', async () => {
    const file = edit(await writeDocx(docWith(newDiagram('process', 'Mix\nHeat')), deps), /word\/document\.xml$/, (x) =>
      x.replace(/(<wp:docPr [^>]*?)( descr="[^"]*")?(\/>)/g, '$1 descr="Changed"$3').replace(/>Mix</, '>Stir<'));
    const { doc } = await readDocx(file);
    expect(Object.values(doc.objects).some((x) => x.kind === 'drawing' && x.contents.shapes.some((s) => s.diagram))).toBe(false);
  });

  it('still takes a group whose shapes were changed in Word, and whose Alt Text was too, as Word\'s (#757)', async () => {
    // a shape taken out of the group in Word: not the diagram as written
    const file = edit(await writeDocx(docWith(newDiagram('process', 'Mix\nHeat')), deps), /word\/document\.xml$/, (x) =>
      x.replace(/(<wp:docPr [^>]*?)( descr="[^"]*")?(\/>)/g, '$1 descr="Changed"$3').replace(/<wps:wsp>.*?<\/wps:wsp>/, ''));
    const { doc } = await readDocx(file);
    expect(Object.values(doc.objects).some((x) => x.kind === 'drawing' && x.contents.shapes.some((s) => s.diagram))).toBe(false);
  });
});

describe('Word: a diagram changed in Word with its names, places and words kept', () => {
  const deps: DocxDeps = {
    async picture(c) {
      const d = new Doc();
      d.restoreContents(c);
      const b = d.bounds()!;
      return { png: PNG, w: b.x2 - b.x1, h: b.y2 - b.y1, x: b.x1, y: b.y1 };
    },
    async svgToPng() { return PNG; },
  };
  const written = async () => {
    const x = new Doc();
    x.edit('d', () => putDiagram(x, POINTS, newDiagram('process', 'Mix\nHeat'), { x: 0, y: 0 }));
    const t = newDocument();
    const n = runStyleOf(t.styles.Normal);
    return writeDocx({ ...t, objects: { 1: { kind: 'drawing' as const, contents: x.contents() } }, runs: [objectRun(1, n)] }, deps);
  };
  /** Whether the file opens with the diagram as written (not as Word's shapes). */
  const ours = async (f: (x: string) => string) => {
    const file = edit(await written(), /word\/document\.xml$/, (x) => f(x.replace(/<mc:Fallback>.*?<\/mc:Fallback>/, '<mc:Fallback><w:pict/></mc:Fallback>')));
    const { doc } = await readDocx(file);
    return Object.values(doc.objects).some((x) => x.kind === 'drawing' && x.contents.shapes.some((s) => s.diagram));
  };
  // (the first shape's own properties, ECMA-376 Part 1, 20.1.2.2.35 spPr: its geometry, fill and outline)
  const firstSpPr = (x: string, f: (sp: string) => string) => x.replace(/<wps:spPr>.*?<\/wps:spPr>/, (sp) => { const now = f(sp); expect(now).not.toBe(sp); return now; });

  it('is the diagram while nothing in it was changed', async () => {
    expect(await ours((x) => x)).toBe(true);
  });

  it('is Word\'s when a shape\'s fill was changed there', async () => {
    expect(await ours((x) => firstSpPr(x, (sp) => sp.replace(/(<a:solidFill>.*?val=")[^"]*/, '$1FF0000')))).toBe(false);
  });

  it('is Word\'s when a shape\'s outline was changed there', async () => {
    expect(await ours((x) => firstSpPr(x, (sp) => sp.replace(/<a:ln w="\d+"/, '<a:ln w="50800"')))).toBe(false);
  });

  it('is Word\'s when a shape\'s geometry was changed there', async () => {
    expect(await ours((x) => firstSpPr(x, (sp) => sp.replace(/<a:prstGeom prst="[^"]*"/, '<a:prstGeom prst="ellipse"')))).toBe(false);
  });

  it('is Word\'s when a shape was added to its group there, whatever its alt text says', async () => {
    // (a copy of the group's second shape, an arrow, given a name and id of its own, as Word's Copy and Paste into a group does)
    expect(await ours((x) => x.replace(/(<wps:wsp><wps:cNvPr id="2"[^>]*>.*?<\/wps:wsp>)/, (sp) => sp + sp.replace(/<wps:cNvPr id="2" name="[^"]*"/, '<wps:cNvPr id="9" name="Right arrow 9"')))).toBe(false);
  });

  // what Word does to a shape's own properties when it saves the file, without changing how it looks
  // (ECMA-376 Part 1: 20.1.9.5 avLst may be left out when empty; 20.1.8.52 round is a line join;
  // 20.1.8.38 headEnd and 20.1.8.57 tailEnd default to type none; 20.1.2.3.32 srgbClr val is hex
  // either case; 20.1.2.2.24 ln's cap, cmpd and algn; an empty element may be written self-closing)
  it.each([
    ['drops the empty adjust lists', (x: string) => x.replace(/<a:avLst><\/a:avLst>/g, '')],
    ['writes the empty adjust lists self-closing', (x: string) => x.replace(/<a:avLst><\/a:avLst>/g, '<a:avLst/>')],
    ['drops the line joins', (x: string) => x.replace(/<a:round\/>/g, '')],
    ['changes the line joins', (x: string) => x.replace(/<a:round\/>/g, '<a:miter lim="800000"/>')],
    ['adds line ends of no kind', (x: string) => x.replace(/<\/a:ln>/g, '<a:headEnd/><a:tailEnd type="none" w="med" len="med"/></a:ln>')],
    ['writes the colors in lower case', (x: string) => x.replace(/<a:srgbClr val="([0-9A-F]{6})"/g, (_m, v: string) => `<a:srgbClr val="${v.toLowerCase()}"`)],
    ['adds the line\'s cap, compound and alignment', (x: string) => x.replace(/<a:ln w="(\d+)">/g, '<a:ln w="$1" cap="flat" cmpd="sng" algn="ctr">')],
    ['gives a hidden line a width', (x: string) => x.replace(/<a:ln><a:noFill\/><\/a:ln>/g, '<a:ln w="9525"><a:noFill/></a:ln>')],
    ['writes a solid dash', (x: string) => x.replace(/<a:round\/>/g, '<a:prstDash val="solid"/><a:round/>')],
  ])('is still the diagram when Word %s', async (_what, f) => {
    expect(await ours((x) => { const now = f(x); expect(now).not.toBe(x); return now; })).toBe(true);
  });

  it('is Word\'s when a shape\'s outline was made a double line there', async () => {
    // (ECMA-376 Part 1, 20.1.10.15 ST_CompoundLine: dbl, two lines of equal width)
    expect(await ours((x) => firstSpPr(x, (sp) => sp.replace(/<a:ln w="(\d+)"/, '<a:ln w="$1" cmpd="dbl"')))).toBe(false);
  });

  it('is Word\'s when a shape\'s outline was dashed there', async () => {
    expect(await ours((x) => firstSpPr(x, (sp) => sp.replace(/<a:round\/>/, '<a:prstDash val="dash"/><a:round/>')))).toBe(false);
  });

  it('is Word\'s when a shape\'s outline color was changed there, written in lower case', async () => {
    expect(await ours((x) => firstSpPr(x, (sp) => sp.replace(/(<a:ln[^>]*><a:solidFill><a:srgbClr val=")[^"]*/, '$1ff0000')))).toBe(false);
  });

  it('opens as Word\'s shapes, with their words and the new fill, when a shape\'s fill was changed there', async () => {
    const file = edit(await written(), /word\/document\.xml$/, (x) => firstSpPr(x.replace(/<mc:Fallback>.*?<\/mc:Fallback>/, '<mc:Fallback><w:pict/></mc:Fallback>'), (sp) => sp.replace(/(<a:solidFill>.*?val=")[^"]*/, '$1FF0000')));
    const { doc, warnings } = await readDocx(file);
    const boxes = Object.values(doc.objects).filter((o) => o.kind === 'textbox');
    const text = (o: (typeof boxes)[number]) => (o.kind === 'textbox' ? o.runs.map((r) => r.text).join('') : '');
    // the two steps typed above, each in a shape of its own, the first in the red it was given
    expect(boxes.map(text).filter(Boolean)).toEqual(['Mix', 'Heat']);
    expect(boxes.find((o) => text(o) === 'Mix')).toMatchObject({ fill: '#ff0000' });
    expect(boxes.find((o) => text(o) === 'Heat')).not.toMatchObject({ fill: '#ff0000' });
    // grouped together, as they were in Word
    const groups = new Set(boxes.map((o) => o.float?.group));
    expect(groups.size).toBe(1);
    expect([...groups][0]).toBeTypeOf('number');
    expect(warnings.some((w) => w.includes('diagrams were changed in Word'))).toBe(true);
    expect(warnings.some((w) => w.includes('drawn shapes were left out'))).toBe(false);
  });

  it('is Word\'s when a picture was added to its group there', async () => {
    // a picture in a group (ECMA-376 Part 1, 20.2.2.5 pic; [MS-ODRAWXML] 2.4 wgp holds pic:pic)
    const pic = '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="99" name="Picture 99"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip/></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="91440" cy="91440"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>';
    expect(await ours((x) => x.replace('</wpg:wgp>', `${pic}</wpg:wgp>`))).toBe(false);
  });
});

describe('text sized to fit where it is drawn', () => {
  it("every layout's words fit the text area the drawing lays them out in (a wrapped bullet is not hidden under the next bar)", () => {
    const bad: string[] = [];
    for (const l of DIAGRAM_LAYOUTS) {
      for (const scale of [1, 0.75]) {
        const { doc, frame } = put(newDiagram(l.id, null, {}, scale));
        for (const s of doc.shapes.values()) {
          if (s.id === frame || !s.text || s.geo === undefined) continue;
          const a = textArea(geoDef(s.geo), Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.max(s.x1, s.x2), Math.max(s.y1, s.y2));
          const lay = layoutText({ runs: s.text.runs, paras: s.text.paras, justify: s.textAlign ?? 'center', wrap: Math.max(4, a.x2 - a.x1) }, 10, (t, size, _f, style) => arialWidth(t, size, /bold/.test(style)));
          if (lay.box.y2 - lay.box.y1 > a.y2 - a.y1 + 0.5) bad.push(`${l.id} at ${scale}: "${words(s)}"`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('Word: a diagram with connectors changed in Word', () => {
  const deps: DocxDeps = {
    async picture(c) {
      const d = new Doc();
      d.restoreContents(c);
      const b = d.bounds()!;
      return { png: PNG, w: b.x2 - b.x1, h: b.y2 - b.y1, x: b.x1, y: b.y1 };
    },
    async svgToPng() { return PNG; },
  };
  // an org chart (elbow connectors) and a cycle (curved arrows), each with a shape's fill changed in Word
  it.each([['org', 'Lab\n\tSynthesis\n\tAnalysis'], ['cycle', 'Plan\nRun\nReview']] as const)('opens a changed %s diagram with every connector as an arrow, none left out', async (layout, words) => {
    const x = new Doc();
    x.edit('d', () => putDiagram(x, POINTS, newDiagram(layout, words), { x: 0, y: 0 }));
    const lines = x.contents().arrows.length;
    expect(lines).toBeGreaterThan(1);
    const t = newDocument();
    const n = runStyleOf(t.styles.Normal);
    const file = await writeDocx({ ...t, objects: { 1: { kind: 'drawing' as const, contents: x.contents() } }, runs: [objectRun(1, n)] }, deps);
    const changed = edit(file, /word\/document\.xml$/, (s) => s.replace(/<mc:Fallback>.*?<\/mc:Fallback>/, '<mc:Fallback><w:pict/></mc:Fallback>').replace(/(<wps:spPr>.*?<a:solidFill>.*?val=")[^"]*/, '$1FF0000'));
    const { doc, warnings } = await readDocx(changed);
    const arrows = Object.values(doc.objects).filter((o) => o.kind === 'drawing' && o.contents.arrows.length === 1);
    expect(arrows).toHaveLength(lines);
    expect(warnings.some((w) => w.includes('diagrams were changed in Word'))).toBe(true);
    expect(warnings.some((w) => w.includes('drawn shapes were left out'))).toBe(false);
  });
});
