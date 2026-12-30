// @vitest-environment jsdom
//
// ChemDraw files, the command line, Chem4Word structures and Structure from Picture: what each lost,
// left unsaid or read wrongly (coordinators #1645, #1627, #1628, #1629). Every file is built here.
//
// Outside facts used:
// - CDXML's attributes (a fragment's children, a curve's ArrowheadCenterSize in percent of the line width,
//   FillType): the CDX/CDXML format specification published with ChemDraw, cambridgesoft.com/services/documentation/sdk/chemdraw/cdx.
// - An unread letter of a SMILES: OpenSMILES 3.1 lists the atoms written without brackets; R is not one.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Doc, type Arrow, type TableData } from '../src/model';
import { emptyTable } from '../src/table';
import { readCdxml } from '../src/io/cdxml';
import { grayBoxNote, writeCdxml } from '../src/io/cdxml-write';
import { cdxToCdxml, cdxmlToCdx } from '../src/io/cdx';
import { writeBatchItem } from '../src/io/batch-convert';
import { compareDrawings } from '../src/cli/compare';
import { addFigure } from '../src/cli/figures';
import { captionTexts, structures } from '../src/cli/ops';
import * as mcp from '../src/cli/mcp';
import { run } from '../src/cli/main';
import { defaultMaster, WIDE } from '../src/deck/deck';
import { readCml, writeCml } from '../src/io/cml';
import { sameDonorAtoms } from '../src/chem/ligand-bonding';
import { repeatGroups } from '../src/chem/polymer';
import { readPlaced } from '../src/recognise/to-drawing';
import { parseSequence, type ReadGraph, type Vocab } from '../src/recognise/molscribe';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { editDrawingStyle } from '../src/ui/style-dialog';
import { STYLE_PRESETS } from '../src/drawing-styles';

// (the fonts' files can't be loaded in every checkout, and nothing here draws with them)
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'chemweave-1645-'));
  (HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
  (HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; };
  window.requestAnimationFrame = () => 0;
});
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

const put = (name: string, data: string | Uint8Array) => { const p = join(dir, name); writeFileSync(p, data); return p; };
const cdxml = (inner: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.4"><page id="1" BoundingBox="0 0 500 500">${inner}</page></CDXML>`;
const ETHANE = '<fragment id="2"><n id="10" p="100 100"/><n id="11" p="114 100"/><b id="12" B="10" E="11"/></fragment>';
const call = async (name: string, args: Record<string, unknown>) => {
  const r = await mcp.answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, 'test') as any;
  return { error: !!r.result?.isError || !!r.error, text: r.result?.content?.filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n') ?? '' };
};
const shapeDoc = (s: Record<string, unknown>) => { const d = new Doc(); d.edit('Shape', () => { d.addShape({ x1: 20, y1: 20, x2: 120, y2: 80, ...s } as never); }); return d; };
const one = (d: Doc) => [...d.shapes.values()][0];
/** The drawing saved as CDXML and as CDX, each opened again. */
const both = (d: Doc) => [readCdxml(writeCdxml(d)).doc, readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(d, { cdx: true })))).doc];

describe('ChemDraw files', () => {
  it('say when a nickname, comment or tag has characters a CDX file can\'t hold', () => {
    const file = (name: string) => cdxml(`<fragment id="2"><n id="10" p="100 100"/><n id="11" p="114 100" NodeType="Nickname"><t id="13" p="114 104"><s font="3" size="10">Me</s></t><objecttag TagType="String" Name="note" Value="${name}"/></n><b id="12" B="10" E="11"/></fragment>`);
    const notes: string[] = [];
    cdxmlToCdx(file('\u4e2d\u6587'), notes);
    expect(notes.join(' ')).toMatch(/a nickname, comment or tag has characters a CDX file can't hold/);
    const none: string[] = [];
    cdxmlToCdx(file('plain'), none);
    // (the file's own name is nothing drawn)
    cdxmlToCdx(writeCdxml(readCdxml(file('plain')).doc, { cdx: true, name: '\u03b1-pinene.cdx' }), none);
    expect(none).toEqual([]);
  });

  it('read a text and an arrow inside a structure\'s fragment, and name what is left out', () => {
    const inside = '<t id="20" p="150 100"><s font="3" size="10">reflux</s></t><arrow id="21" ArrowheadHead="Full" ArrowheadType="Solid" HeadSize="1000" ArrowheadCenterSize="875" ArrowheadWidth="250" Head3D="260 100 0" Tail3D="200 100 0"/><tlcplate id="22"/>';
    const { doc, stats } = readCdxml(cdxml(ETHANE.replace('</fragment>', `${inside}</fragment>`)));
    expect([...doc.captions.values()].map((c) => c.runs.map((r) => r.text).join(''))).toEqual(['reflux']);
    expect(doc.arrows.size).toBe(1);
    expect(stats.skipped).toMatchObject({ tlcplate: 1 });
  });

  it('keep the notch of a curved arrow\'s head drawn in ChemDraw', () => {
    const curve = '<curve id="20" CurveType="8" ArrowheadType="Solid" ArrowheadHead="Full" HeadSize="1000" ArrowheadCenterSize="500" ArrowheadWidth="250" CurvePoints="100 100 100 100 120 60 160 60 180 100 180 100"/>';
    const d = readCdxml(cdxml(curve)).doc;
    expect([...d.arrows.values()].map((a) => a.headCenter)).toEqual([0.5]);
    for (const back of both(d)) expect([...back.arrows.values()][0].headCenter).toBeCloseTo(0.5, 2);
    // (a file saved before the notch was written on the curve too keeps the one in its tag)
    const own = new Doc();
    own.edit('Arrow', () => { const { id: _id, ...a } = [...d.arrows.values()][0]; own.addArrow(a as never); });
    const old = writeCdxml(own).replace('&quot;center&quot;:true', '&quot;was&quot;:true').replace(/ArrowheadCenterSize="\d+"/, 'ArrowheadCenterSize="875"');
    expect(old).toContain('&quot;was&quot;');
    expect([...readCdxml(old).doc.arrows.values()][0].headCenter).toBeCloseTo(0.5, 2);
  });

  it('keep how see-through a rectangle with a plain fill is', () => {
    for (const back of both(shapeDoc({ kind: 'rect', filled: true, fillColor: '#3366cc', transparency: 0.4 }))) expect(one(back)).toMatchObject({ filled: true, transparency: 0.4 });
  });

  it('a design shape whose outline was deleted in ChemDraw stays without one', () => {
    const xml = writeCdxml(shapeDoc({ kind: 'geo', geo: 'roundRect', filled: true, fillColor: '#3366cc', color: '#aa0000', lineWidth: 2 }));
    const dom = new DOMParser().parseFromString(xml, 'application/xml');
    // (what ChemDraw leaves when the outline is picked and deleted: the group without that curve)
    const outline = [...dom.getElementsByTagName('curve')].filter((c) => (c.getAttribute('FillType') ?? 'None') === 'None' && !(Number(c.getAttribute('CurveType') ?? 0) & (128 | 256)));
    expect(outline).toHaveLength(1);
    outline[0].remove();
    const back = one(readCdxml(new XMLSerializer().serializeToString(dom)).doc);
    expect(back).toMatchObject({ kind: 'geo', filled: true, lineWidth: 0 });
  });
});

describe('the command line', () => {
  const table = (more: Partial<TableData> = {}, change: (t: TableData) => void = () => {}) => {
    const t: TableData = { ...emptyTable(2, 2, 10), ...more };
    t.rows[0][0] = { ...t.rows[0][0], runs: [{ text: 'entry' }] };
    change(t);
    return shapeDoc({ kind: 'table', table: t });
  };
  const status = async (a: Doc, b: Doc) => (await compareDrawings({ name: 'a', doc: a }, { name: 'b', doc: b })).rows.map((r) => r.status);

  it('compares a table\'s alignment, line width, text size and title\'s formatting', async () => {
    expect(await status(table(), table())).toEqual(['same']);
    expect(await status(table(), table({}, (t) => { t.align = ['right', 'left']; }))).toEqual(['changed']);
    expect(await status(table(), table({ size: 14 }))).toEqual(['changed']);
    // (a cell hidden under a merged one shows nothing, whatever it says)
    const merged = (t: TableData) => { t.rows[0][0].span = 2; };
    expect(await status(table({}, merged), table({}, (t) => { merged(t); t.rows[0][1].align = 'left'; }))).toEqual(['same']);
    expect(await status(table(), table({ lineW: 3 }))).toEqual(['changed']);
    expect(await status(table({ title: [{ text: 'Yields' }] }), table({ title: [{ text: 'Yields', bold: true }] }))).toEqual(['changed']);
  });
  it('tells a bar typed in a cell from the edge of a cell', async () => {
    const a = table({}, (t) => { t.rows[0][0].runs = [{ text: 'a | b' }]; t.rows[0][1].runs = [{ text: 'c' }]; });
    const b = table({}, (t) => { t.rows[0][0].runs = [{ text: 'a' }]; t.rows[0][1].runs = [{ text: 'b | c' }]; });
    expect(await status(a, b)).toEqual(['changed']);
  });

  it('compares the look of arrows in a plain frame, not only their directions', async () => {
    const framed = (more: Partial<Arrow>) => {
      const d = new Doc();
      d.edit('Frame', () => {
        const id = d.addArrow({ tail: { x: 30, y: 50 }, head: { x: 90, y: 50 }, ...more } as never).id;
        d.addShape({ kind: 'rect', x1: 20, y1: 20, x2: 120, y2: 80, frame: { atoms: [], captions: [], arrows: [id], shapes: [], padX: 4, padY: 4, fit: true } } as never);
      });
      return d;
    };
    const frameOf = async (b: Doc) => (await compareDrawings({ name: 'a', doc: framed({}) }, { name: 'b', doc: b })).rows.filter((r) => r.status !== 'same');
    expect(await frameOf(framed({}))).toEqual([]);
    expect((await frameOf(framed({ headType: 'hollow' }))).length).toBeGreaterThan(0);
    // (bent, the other way too; a straight one stored as a curve is straight)
    expect((await frameOf(framed({ sweep: 1.5 }))).length).toBeGreaterThan(0);
    expect((await compareDrawings({ name: 'a', doc: framed({ sweep: 1.5 }) }, { name: 'b', doc: framed({ sweep: -1.5 }) })).rows.map((r) => r.status)).toContain('changed');
    expect(await frameOf(framed({ bez: [{ x: 1 / 3, y: 0 }, { x: 2 / 3, y: 0 }] }))).toEqual([]);
  });

  it('Convert names the empty slides', async () => {
    const { writePptx } = await import('../src/io/pptx-write');
    const { pptxOptionsWith } = await import('../src/io/office-options');
    const png = async () => new Uint8Array([137, 80, 78, 71]);
    const data = await writePptx({ size: WIDE, master: defaultMaster(), slides: [readCdxml(cdxml(ETHANE)).doc, new Doc()].map((doc) => ({ layout: 'blank', doc, notes: '' })) }, pptxOptionsWith({ png, svgToPng: png, chemdraw: () => false }));
    const err: string[] = [], e = process.stderr.write, o = process.stdout.write;
    (process.stderr as any).write = (s: string | Uint8Array) => { err.push(String(s)); return true; };
    (process.stdout as any).write = () => true;
    try { await run(['convert', put('talk.pptx', data), '--to', 'cdxml', '--out-dir', dir]); } finally { process.stderr.write = e; process.stdout.write = o; }
    expect(err.join('')).toContain('slide 2 is empty');
  }, 60_000);

  it('MCP tools take true and false given as text, and refuse other words', async () => {
    const from = put('in.cdxml', cdxml(ETHANE)), to = put('out.smi', 'kept');
    expect((await call('convert_file', { input: from, output: to, overwrite: 'maybe' })).text).toMatch(/must be true or false/);
    expect((await call('convert_file', { input: from, output: to, overwrite: 'false' })).error).toBe(true);
    expect((await call('convert_file', { input: from, output: to, overwrite: 'True' })).error).toBe(false);
  }, 60_000);

  it('MCP tools say that they take numbers given as text', async () => {
    const r = await mcp.answer({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }, 'test') as any;
    const read = r.result.tools.find((t: any) => t.name === 'read_drawing').inputSchema.properties;
    expect(read.offset.type).toEqual(['integer', 'string']);
    expect(read.limit.type).toEqual(['integer', 'string']);
  });

  it('the text list has the lane names of a TLC plate and a chart\'s titles', async () => {
    const d = new Doc();
    await addFigure(d, 'tlc', { lanes: [{ label: 'crude', spots: [0.4] }, { label: 'co-spot', spots: [0.4] }] });
    expect(captionTexts(d)).toEqual(expect.arrayContaining(['crude', 'co-spot']));
    const c = new Doc();
    await addFigure(c, 'chart', { type: 'column', title: 'Yield by ligand' });
    expect(captionTexts(c)).toEqual(expect.arrayContaining(['Yield by ligand', 'Yield (%)']));
    // (a damaged chart loses its own text only)
    delete (one(c).chart!.chart as { x?: unknown }).x;
    expect(captionTexts(c)).toContain('Yield by ligand');
  });
});

describe('Batch Convert', () => {
  it('says when an SVG picture could not go into a ChemDraw file', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>';
    const doc = shapeDoc({ kind: 'picture', src: `data:image/svg+xml;base64,${btoa(svg)}` });
    // (the test page has no canvas, so no PNG of the picture can be made)
    for (const format of ['cdxml', 'cdx'] as const) {
      const notes: string[] = [];
      await writeBatchItem({ name: 'x', doc } as never, format, 300, false, undefined, notes);
      expect(notes, format).toEqual([grayBoxNote(1)]);
    }
  }, 30_000);
});

describe('Chem4Word structures', () => {
  it('keep that a chair\'s group was placed with no face given', () => {
    const d = new Doc();
    const id = d.edit('Draw', () => { const a = d.addAtom(0, 0).id, b = d.addAtom(14, 0).id, c = d.addAtom(21, 12).id; d.addBond(b, c, 2); return d.addBond(a, b, 1, 'solid', { faceGuessed: true }).id; });
    expect(d.bonds.get(id)!.faceGuessed).toBe(true);
    const xml = writeCml({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] } as never, 'one');
    const back = readCml(xml)!;
    expect(back.bonds.map((b) => !!b.faceGuessed).sort()).toEqual([false, true]);
  });
});

describe('ligands, polymers and variable attachments', () => {
  it('acac and OAc drawn as their anions have the same donor atoms as their names', () => {
    expect(sameDonorAtoms({ label: 'acac', group: '[O-]C(C)=CC(C)=O' })).toBe(true);
    expect(sameDonorAtoms({ label: 'OAc', group: '[O-]C(C)=O' })).toBe(true);
    // (acac shares one bond: a group with two O⁻ is another ligand)
    expect(sameDonorAtoms({ label: 'acac', group: '[O-]C(C)=CC(C)[O-]' })).toBe(false);
  });

  it('a counterion inside a polymer\'s brackets counts in its unit', async () => {
    // CH3–[NH2⁺ Cl⁻]n–CH3, all one group, weighed by the chemistry engine itself. The unit's atoms, counted by
    // hand from the drawing: N, 2 H and Cl; the ends are the two CH3
    const doc = new Doc();
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0), n = doc.addAtom(14, 0, 7, { charge: 1 }), b = doc.addAtom(28, 0), cl = doc.addAtom(14, 8, 17, { charge: -1 });
      doc.addBond(a.id, n.id); doc.addBond(n.id, b.id);
      for (const x of [a, n, b, cl]) doc.updateAtom(x.id, { grp: 1 });
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 7, y1: 14, x2: 7, y2: -10 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 21, y1: -10, x2: 21, y2: 14, repeat: 'n' } as never);
    });
    expect(repeatGroups(doc).map((g) => g.inner.length)).toEqual([2]);
    const [s] = await structures(doc);
    expect(s.formula).toBe('C2H6(ClH2N)n');
  }, 120_000);

  it('the eraser and Delete on a new variable attachment\'s bond keep the atom it was dragged from', () => {
    const noop = () => undefined;
    const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : noop), set: () => true });
    (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
    for (const how of ['eraser', 'menu'] as const) {
      const doc = new Doc(), L = doc.style.bondLength, ring: number[] = [];
      const lone = doc.edit('Draw', () => {
        for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + L * Math.cos(i * Math.PI / 3), 200 + L * Math.sin(i * Math.PI / 3)).id);
        for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1);
        return doc.addAtom(100, 260).id;
      });
      const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
      host.append(scene, overlay);
      document.body.append(host);
      const ed = new Editor(doc, new Renderer(scene, overlay), host);
      ed.paused = true;
      doc.edit('Add Variable Attachment', () => (ed as any).dragVariable({ start: { x: 100, y: 260 }, last: { x: 200, y: 200 } }, { x: 200, y: 200 }));
      const bond = [...doc.adj.get(lone)!][0];
      if (how === 'eraser') doc.edit('Erase', () => (ed as any).erase({ kind: 'bond', id: bond })); else ed.bondKey(bond, 'delete');
      expect(doc.atoms.has(lone), how).toBe(true);
      expect([...doc.atoms.values()].some((a) => a.multi), how).toBe(false);
      doc.undo();
      expect(doc.bonds.has(bond), how).toBe(true);
    }
  });
});

describe('Structure from Picture', () => {
  it('does not check a wedge against a SMILES that lost an atom', () => {
    const v: Vocab = { itos: ['<pad>', '<sos>', '<eos>', '<unk>', '<mask>', 'C', 'R', 'O'], offset: 8, maxx: 64, maxy: 64, special: 5, layers: 6, heads: 8, dk: 32, maxLen: 480, size: 384 };
    expect(parseSequence(v, [5, 6, 5, 2]).smilesAtomCount).toBe(3);
    // the SMILES reader finds five atoms; a decoder that wrote five gave four of them places, and one that
    // wrote six lost one in the reading, so which is which isn't known
    const graph = (count: number): ReadGraph => ({
      smiles: 'CC[C@H](Cl)Br', symbols: ['C', '[C@H]', 'Cl', 'Br'], coords: [[0, -1], [0, 0], [-1, 1], [1, 1]],
      edges: [[0, 6, 0, 0], [5, 0, 1, 1], [0, 1, 0, 0], [0, 1, 0, 0]], atomScores: [1, 1, 1, 1], confidence: 1, smilesAtoms: [1, 2, 3, 4], smilesAtomCount: count,
    });
    expect(readPlaced(graph(5)).problems).toEqual([]);
    expect(readPlaced(graph(6)).problems.join(' ')).toMatch(/could not be checked/);
  });
});

describe('File ▸ Drawing Style', () => {
  it('has its help behind an "i", not as lines in the window', () => {
    document.body.replaceChildren();
    void editDrawingStyle({ current: { ...STYLE_PRESETS[0].style }, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: true, note: 'A note on what this does.' });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.style-dialog')!;
    expect([...dlg.querySelectorAll('.muted')].map((e) => e.textContent).filter((t) => /A note on|left blank|blank uses/.test(t ?? ''))).toEqual([]);
    expect(dlg.querySelectorAll('summary .info-icon').length).toBe(1);
    const applying = [...dlg.querySelectorAll('h3')].find((h) => h.textContent!.startsWith('When you apply it'))!;
    expect(applying.querySelector<HTMLElement>('.info-icon')?.dataset.tip).toContain('A note on');
  });
});
