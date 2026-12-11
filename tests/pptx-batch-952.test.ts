// @vitest-environment jsdom
//
// PowerPoint files batch (coordinators #952): a ChemDraw object hidden in PowerPoint's Selection
// Pane (hidden="1") with a name of its own keeps both after the structure is changed here and
// saved (it is drawn again, not kept as the file had it), and it is hidden in the slide view,
// with the same Show and Hide as other slide items. Files are built here in code.
import { describe, it, expect, afterEach } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type OleMark } from '../src/model';
import { defaultMaster } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Renderer } from '../src/render/renderer';
import { boxOf } from '../src/objects';
import { pptxOptionsWith } from '../src/io/office-options';
import { embedDrawingOf } from '../src/io/picture-embed';
import { drawingInSvg } from '../src/io/ole-kept';
import { Editor } from '../src/editor/editor';
import { LayersPanel } from '../src/ui/layers-panel';
import { splitSlide } from '../src/deck/split-slide';
import { emptyTable } from '../src/table';
import { bondTo } from '../src/chem/chemgeom';

(globalThis as { Path2D?: unknown }).Path2D ??= class { addPath() {} moveTo() {} lineTo() {} closePath() {} rect() {} arc() {} };
window.requestAnimationFrame = () => 0;
// (a canvas that measures text: 5 px a character)
const noop = () => undefined;
const ctx2d: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx2d;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const drawing: PptxOptions = {
  async picture(doc) {
    const pts = [...doc.atoms.values()];
    if (!pts.length) return null;
    const b = boxOf(pts);
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>', png: PNG, box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } };
  },
  async svgToPng() { return PNG; },
  chemdrawObjects: true,
};

/** A deck with one structure saved as a ChemDraw object, then made hidden and named as PowerPoint's Selection Pane would. */
async function hiddenObjectDeck(): Promise<Uint8Array> {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const L = doc.style.bondLength;
    const a = doc.addAtom(300, 300), b = doc.addAtom(300 + L, 300);
    doc.addBond(a.id, b.id);
  });
  const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, drawing);
  const files = unzipSync(bytes);
  const name = Object.keys(files).find((n) => /^ppt\/slides\/slide1\.xml$/.test(n))!;
  const xml = strFromU8(files[name]);
  // (without our own tags, as an object another program's file has: it comes back as a ChemDraw object to save as one)
  const next = xml.replace(/(<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="\d+") name="[^"]*"/, '$1 name="Reactant" hidden="1"')
    .replace(/(<p:graphicFrame>.*?)<p:nvPr><p:custDataLst>.*?<\/p:custDataLst><\/p:nvPr>/, '$1<p:nvPr/>');
  expect(next).not.toBe(xml);
  files[name] = strToU8(next);
  return zipSync(files);
}

const slideXml = async (deck: Awaited<ReturnType<typeof readPptx>>, doc: Doc): Promise<string> => {
  const bytes = await writePptx({ size: deck.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }], oleKept: deck.oleKept, picKept: deck.picKept }, drawing);
  return strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
};

function reopen(bytes: Uint8Array): { deck: ReturnType<typeof readPptx>; doc: Doc } {
  const deck = readPptx(bytes);
  const doc = new Doc();
  doc.style = { ...deck.master.drawing };
  doc.restoreContents(deck.slides[0].contents);
  return { deck, doc };
}

describe('a hidden, named ChemDraw object edited here (coordinators #952)', () => {
  it('keeps its Selection Pane name and hidden="1" when the structure was changed and saved', async () => {
    const { deck, doc } = reopen(await hiddenObjectDeck());
    // the structure is changed: one atom moved, so the object is drawn again
    doc.edit('Move', () => { const a = [...doc.atoms.values()][0]; doc.updateAtom(a.id, { x: a.x + 20, y: a.y + 15 }); });
    const xml = await slideXml(deck, doc);
    const frame = xml.match(/<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr [^>]*>/)![0];
    expect(frame).toContain('name="Reactant"');
    expect(frame).toContain('hidden="1"');
    // and it reads back the same
    const again = readPptx(await writePptx({ size: deck.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }], oleKept: deck.oleKept, picKept: deck.picKept }, drawing));
    expect([...again.slides[0].contents.atoms].every((a) => a.ole?.hidden === true && a.ole?.name === 'Reactant')).toBe(true);
  });

  it('is saved shown after Show, and Undo brings the hidden back in one step', async () => {
    const { deck, doc } = reopen(await hiddenObjectDeck());
    const set = (hide: boolean) => doc.edit(hide ? 'Hide' : 'Show', () => {
      for (const a of [...doc.atoms.values()]) { const { hidden: _h, ...rest } = a.ole!; doc.updateAtom(a.id, { ole: hide ? { ...rest, hidden: true } : rest }); }
    });
    set(false);
    expect(await slideXml(deck, doc)).not.toMatch(/<p:cNvPr [^>]*hidden="1"/);
    doc.undo();
    expect([...doc.atoms.values()].every((a) => a.ole?.hidden)).toBe(true);
  });

  it('is not drawn in the slide view while hidden, and is drawn once shown', async () => {
    const { doc } = reopen(await hiddenObjectDeck());
    const painted = () => {
      let n = 0;
      const ctx = new Proxy({}, { get: (_t, k) => (k === 'canvas' ? {} : (..._a: unknown[]) => { if (/^(stroke|fill|fillText|strokeText)$/.test(String(k))) n++; }), set: () => true }) as unknown as CanvasRenderingContext2D;
      new Renderer(document.createElement('canvas'), document.createElement('canvas')).drawDocument(ctx, doc);
      return n;
    };
    expect(painted()).toBe(0);
    doc.edit('Show', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { ole: { id: a.ole!.id, prog: a.ole!.prog } }); });
    expect(painted()).toBeGreaterThan(0);
  });
});

const PROG = 'ChemDraw.Document.6.0';
/** The real picture path the app saves with (office-options.ts: recordPicture, so drawn as the renderer draws). */
const real = (chemdraw: boolean): PptxOptions => pptxOptionsWith({ png: async () => PNG, svgToPng: async () => PNG, chemdraw: () => chemdraw });
// (the slide's own frames and pictures, not the picture inside a ChemDraw object, which has id 0)
const frames = (xml: string): string[] => (xml.match(/<p:(?:graphicFrame><p:nvGraphicFramePr|pic><p:nvPicPr)><p:cNvPr [^>]*>/g) ?? []).filter((f) => !/ id="0"/.test(f));

describe('a hidden ChemDraw object saved with the real picture path (coordinators #952)', () => {
  it('is still in the file after it was changed: its own picture is drawn with all its parts', async () => {
    const { deck, doc } = reopen(await hiddenObjectDeck());
    doc.edit('Move', () => { const a = [...doc.atoms.values()][0]; doc.updateAtom(a.id, { x: a.x + 20, y: a.y + 15 }); });
    const bytes = await writePptx({ size: deck.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }], oleKept: deck.oleKept, picKept: deck.picKept }, real(true));
    const got = frames(strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']));
    expect(got).toHaveLength(1);
    expect(got[0]).toContain('name="Reactant"');
    expect(got[0]).toContain('hidden="1"');
  });

  it('writes the highlight pictures animated on their own hidden with it', async () => {
    const { deck, doc } = reopen(await hiddenObjectDeck());
    const a = [...doc.atoms.values()][0];
    doc.edit('Highlight', () => doc.updateAtom(a.id, { highlight: '#ffff00' }));
    const anims = [{ target: { kind: 'highlight' as const, id: a.id }, effect: 'appear' as const, start: 'click' as const, dur: 0, delay: 0 }];
    const bytes = await writePptx({ size: deck.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '', anims }], oleKept: deck.oleKept, picKept: deck.picKept }, drawing);
    const pics = frames(strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml'])).filter((f) => /name="Highlight/.test(f));
    expect(pics).toHaveLength(1);
    expect(pics[0]).toContain('hidden="1"');
  });

  it('keeps the whole object in its picture\'s own drawing, while copies elsewhere leave it out', async () => {
    const { deck, doc } = reopen(await hiddenObjectDeck());
    const mark = [...doc.atoms.values()][0].ole!;
    // a hidden text of its own in the object, so the picture's drawing is the shown one (embedDrawingOf)
    doc.edit('Move', () => {
      const a = [...doc.atoms.values()][0]; doc.updateAtom(a.id, { x: a.x + 20 });
      doc.addCaption({ x: a.x, y: a.y + 30, runs: [{ text: 'note' }], hidden: true, ole: mark });
    });
    // elsewhere (Copy, Export Picture) the hidden object is not in the picture's drawing
    const shown = embedDrawingOf(doc);
    expect(shown.atoms.size).toBe(0);
    expect(shown.bonds.size).toBe(0);
    const bytes = await writePptx({ size: deck.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }], oleKept: deck.oleKept, picKept: deck.picKept }, drawing);
    const files = unzipSync(bytes);
    const svg = Object.keys(files).filter((n) => /^ppt\/media\/.*\.svg$/.test(n)).map((n) => drawingInSvg(files[n])?.cdxml).find((t) => t);
    expect(svg).toBeTruthy();
    // its two atoms, not the hidden text
    expect(svg!.match(/<n\b/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(svg).not.toContain('note');
  });
});

describe('a structure made plain keeps its Selection Pane name and Hide (coordinators #952)', () => {
  const plainDoc = () => {
    const doc = new Doc();
    const mark: OleMark = { id: 1, prog: PROG, plain: true, name: 'Reactant', hidden: true };
    doc.edit('Draw', () => { const a = doc.addAtom(300, 300, 6, { ole: mark }), b = doc.addAtom(300 + doc.style.bondLength, 300, 6, { ole: mark }); doc.addBond(a.id, b.id); });
    return doc;
  };

  it('saved as a picture (Convert ChemDraw Objects to Pictures): a picture with its name, hidden', async () => {
    const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc: plainDoc(), notes: '' }] }, { ...drawing, chemdrawObjects: false });
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
    expect(xml).not.toContain('<p:graphicFrame>');
    const got = frames(xml);
    expect(got).toHaveLength(1);
    expect(got[0]).toContain('name="Reactant"');
    expect(got[0]).toContain('hidden="1"');
  });

  it('saved as a ChemDraw object by the setting, and read back: a plain structure still named and hidden', async () => {
    const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc: plainDoc(), notes: '' }] }, drawing);
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
    expect(frames(xml)[0]).toMatch(/name="Reactant".*hidden="1"|hidden="1".*name="Reactant"/);
    const atoms = readPptx(bytes).slides[0].contents.atoms;
    expect(atoms.length).toBe(2);
    expect(atoms.every((a) => a.ole?.plain === true && a.ole.hidden === true && a.ole.name === 'Reactant')).toBe(true);
  });
});

let lastEditor: Editor | null = null;
afterEach(() => { if (lastEditor) lastEditor.paused = true; });

/** A slide drawing with a hidden ChemDraw object (two atoms, a text and an arrow) and a shown text beside it. */
function hiddenParts(): Doc {
  const doc = new Doc();
  const mark: OleMark = { id: 1, prog: PROG, hidden: true };
  doc.edit('Draw', () => {
    const a = doc.addAtom(100, 100, 6, { ole: mark }), b = doc.addAtom(100 + doc.style.bondLength, 100, 6, { ole: mark });
    doc.addBond(a.id, b.id);
    doc.addCaption({ x: 100, y: 160, runs: [{ text: 'inside' }], ole: mark });
    doc.addArrow({ tail: { x: 100, y: 220 }, head: { x: 200, y: 220 } } as never);
    const r = [...doc.arrows.values()][0];
    doc.updateArrow(r.id, { ole: mark });
    doc.addCaption({ x: 400, y: 100, runs: [{ text: 'shown' }] });
  });
  return doc;
}

describe('a hidden ChemDraw object can\'t be picked in the slide (coordinators #952)', () => {
  function setup(doc: Doc) {
    document.body.innerHTML = '';
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
    const host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const r = new Renderer(scene, overlay);
    overlay.setPointerCapture = () => {};
    const ed = new Editor(doc, r, host);
    lastEditor = ed;
    ed.setTool('select');
    const ev = (type: string, p: { x: number; y: number }, o: PointerEventInit = {}) => {
      const q = r.toScreen(p);
      overlay.dispatchEvent(new PointerEvent(type, { clientX: q.x, clientY: q.y, bubbles: true, pointerType: 'mouse', ...o }));
    };
    return { ed, ev };
  }

  it('is not under the pointer: its atoms, bond, text and arrow', () => {
    const doc = hiddenParts();
    const { ed } = setup(doc);
    const L = doc.style.bondLength;
    expect(ed.hitTest({ x: 100, y: 100 })).toBeNull();
    expect(ed.hitTest({ x: 100 + L / 2, y: 100 })).toBeNull();
    expect(ed.hitTest({ x: 105, y: 160 })).toBeNull();
    expect(ed.hitTest({ x: 150, y: 220 })).toBeNull();
    // (shown, it is)
    doc.edit('Show', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { ole: { id: 1, prog: PROG } }); });
    expect(ed.hitTest({ x: 100, y: 100 })?.kind).toBe('atom');
  });

  it('is left out of Select All and a drag round everything', () => {
    const doc = hiddenParts();
    const { ed, ev } = setup(doc);
    const shown = [...doc.captions.values()].find((c) => !c.ole)!.id;
    ed.selectAll();
    expect([...ed.sel.atoms, ...ed.sel.bonds, ...ed.sel.arrows]).toEqual([]);
    expect([...ed.sel.captions]).toEqual([shown]);
    ed.selectAll();
    ed.sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    ev('pointermove', { x: 20, y: 20 });
    ev('pointerdown', { x: 20, y: 20 }, { button: 0, buttons: 1 });
    ev('pointermove', { x: 700, y: 400 }, { buttons: 1 });
    ev('pointerup', { x: 700, y: 400 }, { button: 0 });
    expect([...ed.sel.atoms, ...ed.sel.bonds, ...ed.sel.arrows]).toEqual([]);
    expect([...ed.sel.captions]).toEqual([shown]);
  });
});

describe('the Selection Pane shows and hides a ChemDraw object whatever it is made of (coordinators #952)', () => {
  function pane(doc: Doc) {
    const section = document.createElement('section');
    document.body.replaceChildren(section);
    const edits: string[] = [];
    const panel = new LayersPanel(section, {
      select: () => {}, selected: () => [], edit: (label, f) => { edits.push(label); doc.edit(label, f); },
      pick: () => {}, picked: () => ({ shapes: [], captions: [], atoms: [], arrows: [] }),
    });
    panel.show(doc, true);
    panel.refresh();
    const button = (label: string) => [...section.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(label) || b.title === label)!;
    return { section, edits, button, panel };
  }
  const allHidden = (doc: Doc) => [...doc.atoms.values(), ...doc.captions.values(), ...doc.arrows.values()].filter((x) => x.ole).every((x) => x.ole!.hidden);

  it('Show All shows it and Hide All hides it, one step each', () => {
    const doc = hiddenParts();
    const { button, edits, panel } = pane(doc);
    button('Show All').click();
    expect(edits).toEqual(['Show All']);
    expect([...doc.atoms.values(), ...doc.captions.values(), ...doc.arrows.values()].some((x) => x.ole?.hidden)).toBe(false);
    panel.refresh();
    button('Hide All').click();
    expect(allHidden(doc)).toBe(true);
    doc.undo();
    expect([...doc.atoms.values()].some((a) => a.ole?.hidden)).toBe(false);
  });

  it('a hidden object of only text and an arrow is shown again from its text\'s eye', () => {
    const doc = hiddenParts();
    // only text and an arrow: no structure row
    doc.edit('Delete', () => { for (const a of [...doc.atoms.values()]) doc.removeAtom(a.id); });
    const { section, edits } = pane(doc);
    const row = [...section.querySelectorAll<HTMLElement>('.layer')].find((r) => r.textContent?.includes('inside'))!;
    row.querySelector<HTMLButtonElement>('button')!.click();
    expect(edits).toEqual(['Show']);
    expect([...doc.captions.values(), ...doc.arrows.values()].some((x) => x.ole?.hidden)).toBe(false);
  });
});

describe('a plain structure saved as a picture and opened again (coordinators #952)', () => {
  it('keeps its Selection Pane name and Hide on its atoms, and is saved hidden again', async () => {
    const doc = new Doc();
    const mark: OleMark = { id: 1, prog: PROG, plain: true, name: 'Reactant', hidden: true };
    doc.edit('Draw', () => { const a = doc.addAtom(300, 300, 6, { ole: mark }), b = doc.addAtom(300 + doc.style.bondLength, 300, 6, { ole: mark }); doc.addBond(a.id, b.id); });
    const opts = { ...drawing, chemdrawObjects: false };
    const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
    expect(frames(strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']))[0]).toMatch(/<p:cNvPr [^>]*name="Reactant"[^>]*hidden="1"/);
    const { deck, doc: back } = reopen(bytes);
    expect(back.atoms.size).toBe(2);
    expect([...back.atoms.values()].every((a) => a.ole?.plain === true && a.ole.hidden === true && a.ole.name === 'Reactant')).toBe(true);
    // saved again (changed, so drawn again): still named and hidden
    back.edit('Move', () => { const a = [...back.atoms.values()][0]; back.updateAtom(a.id, { x: a.x + 10 }); });
    const again = await writePptx({ size: deck.size, master: defaultMaster(), slides: [{ layout: 'blank', doc: back, notes: '' }], picKept: deck.picKept }, opts);
    const got = frames(strFromU8(unzipSync(again)['ppt/slides/slide1.xml']));
    expect(got).toHaveLength(1);
    expect(got[0]).toMatch(/<p:cNvPr [^>]*name="Reactant"[^>]*hidden="1"/);
  });

  it('leaves a picture with a name PowerPoint made up unmarked', async () => {
    const doc = new Doc();
    doc.edit('Draw', () => { const a = doc.addAtom(300, 300), b = doc.addAtom(300 + doc.style.bondLength, 300); doc.addBond(a.id, b.id); });
    const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, { ...drawing, chemdrawObjects: false });
    expect([...reopen(bytes).doc.atoms.values()].some((a) => a.ole)).toBe(false);
  });
});

describe('a plain structure is split up for PowerPoint as any structure is (coordinators #952)', () => {
  const plain = (id: number, more: Partial<OleMark> = {}): OleMark => ({ id, prog: PROG, plain: true, name: 'Reactant', ...more });
  const chain = (doc: Doc, x: number, y: number, ole?: OleMark) => {
    const a = doc.addAtom(x, y, 6, ole ? { ole } : {}), b = doc.addAtom(x + doc.style.bondLength, y, 6, ole ? { ole } : {});
    doc.addBond(a.id, b.id);
    return [a, b];
  };

  it('groups with the text beside it, and copies sharing its mark are pictures of their own', () => {
    const doc = new Doc();
    const m = plain(1);
    doc.bulk(() => {
      chain(doc, 100, 100, m);
      doc.addCaption({ x: 100, y: 100 + doc.style.bondLength * 0.6, runs: [{ text: '1' }], justify: 'left' });
      chain(doc, 600, 400, m);
    });
    const parts = splitSlide(doc);
    expect(parts.drawings).toHaveLength(2);
    expect(parts.drawings.find((s) => s.atoms.size && s.captions.size)).toBeTruthy();
    // (each keeps the name for its own picture)
    expect(parts.drawings.every((s) => parts.chemdraw.get(s)?.name === 'Reactant')).toBe(true);
  });

  it('leaves its pictures, tables and joined arrows to PowerPoint', () => {
    const doc = new Doc();
    const m = plain(1);
    doc.bulk(() => {
      const [a, b] = chain(doc, 100, 100, m);
      doc.addShape({ kind: 'picture', x1: 120, y1: 120, x2: 160, y2: 160, src: 'data:image/png;base64,AA==', ole: m } as never);
      doc.addArrow({ tail: { x: 100, y: 200 }, head: { x: 200, y: 200 }, from: { kind: 'atom', id: a.id }, to: { kind: 'atom', id: b.id }, ole: m } as never);
    });
    const parts = splitSlide(doc);
    expect(parts.pictures).toHaveLength(1);
    expect(parts.connectors).toHaveLength(1);
    expect(parts.drawings).toHaveLength(1);
    expect(parts.drawings[0].shapes.size + parts.drawings[0].arrows.size).toBe(0);
  });

  it('hidden, stays apart from what is shown beside it, so hiding its picture hides nothing else', () => {
    const doc = new Doc();
    doc.bulk(() => {
      chain(doc, 100, 100, plain(1, { hidden: true }));
      chain(doc, 100, 100 + doc.style.bondLength * 0.8);
    });
    const parts = splitSlide(doc);
    expect(parts.drawings).toHaveLength(2);
    expect(parts.drawings.filter((s) => parts.chemdraw.get(s)?.hidden)).toHaveLength(1);
  });
});

describe('hidden ChemDraw objects and the selection (coordinators #952)', () => {
  function setup(doc: Doc) {
    document.body.innerHTML = '';
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
    const host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    lastEditor = ed;
    ed.setTool('select');
    return ed;
  }

  it('a hidden object is not among what touches a place (the figure preflight) and its charge sign is not under the pointer', () => {
    const doc = hiddenParts();
    const a = [...doc.atoms.values()][0];
    doc.edit('Charge', () => doc.updateAtom(a.id, { charge: 1 }));
    const ed = setup(doc);
    const t = ed.touching([{ x1: 0, y1: 0, x2: 800, y2: 600 }]);
    expect([...t.atoms, ...t.arrows]).toEqual([]);
    expect([...t.captions].map((id) => doc.captions.get(id)!.ole)).toEqual([undefined]);
    const box = ed.r.chargeBox(doc, doc.atoms.get(a.id)!)!;
    const at = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
    const sign = (ed as unknown as { chargeSignAt(p: { x: number; y: number }): number | null }).chargeSignAt.bind(ed);
    expect(sign(at)).toBeNull();
    doc.edit('Show', () => { for (const x of [...doc.atoms.values()]) doc.updateAtom(x.id, { ole: { id: 1, prog: PROG } }); });
    expect(sign(at)).toBe(a.id);
  });

  it('Tab (Next Structure) passes over a hidden object\'s structure, so Delete after it leaves the object', () => {
    const doc = hiddenParts();
    // a shown structure beside the hidden object
    doc.edit('Draw', () => { const a = doc.addAtom(400, 300), b = doc.addAtom(400 + doc.style.bondLength, 300); doc.addBond(a.id, b.id); });
    const ed = setup(doc);
    const hidden = new Set([...doc.atoms.values()].filter((a) => a.ole?.hidden).map((a) => a.id));
    for (let i = 0; i < 3; i++) {
      expect(ed.selectNextStructure(1)).toBe(true);
      expect([...ed.sel.atoms].some((id) => hidden.has(id))).toBe(false);
    }
    ed.deleteSelection();
    expect([...hidden].every((id) => doc.atoms.has(id))).toBe(true);
  });

  it.each(['Tab', 'Space'])('%s from a keyboard highlight on an atom hidden since selects none of the hidden object', (key) => {
    const doc = hiddenParts();
    const ed = setup(doc);
    const hidden = [...doc.atoms.values()].filter((a) => a.ole?.hidden).map((a) => a.id);
    // (the drawing has the keys: the pointer is over it)
    Object.assign(ed as unknown as object, { keyHot: { kind: 'atom', id: hidden[0] }, pointerInside: true });
    (ed as unknown as { onKey(e: KeyboardEvent): void }).onKey(new KeyboardEvent('keydown', { key: key === 'Space' ? ' ' : key, code: key, cancelable: true }));
    expect([...ed.sel.atoms].filter((id) => hidden.includes(id))).toEqual([]);
    ed.deleteSelection();
    expect(hidden.every((id) => doc.atoms.has(id))).toBe(true);
  });

  it('a bond drawn to where a hidden object\'s atom is makes an atom of its own, not a bond to the hidden atom', () => {
    const doc = hiddenParts();
    const target = [...doc.atoms.values()].find((a) => a.ole?.hidden)!;
    const bonds = (doc.adj.get(target.id) ?? []).length;
    doc.edit('Draw', () => {
      const from = doc.addAtom(target.x, target.y + doc.style.bondLength);
      const to = bondTo(doc, from, { x: target.x + 1, y: target.y });
      expect(to.id).not.toBe(target.id);
    });
    expect((doc.adj.get(target.id) ?? []).length).toBe(bonds);
  });

  it('an atom dragged onto where a hidden object\'s atom is doesn\'t become one with it', () => {
    const doc = hiddenParts();
    const target = [...doc.atoms.values()].find((a) => a.ole?.hidden)!;
    let mine = 0;
    doc.edit('Draw', () => { mine = doc.addAtom(target.x, target.y + 3 * doc.style.bondLength).id; });
    const ed = setup(doc);
    ed.sel.atoms.add(mine);
    const join = (ed as unknown as { joinTarget(id: number, at: { x: number; y: number }): { id: number } | null }).joinTarget.bind(ed);
    expect(join(mine, { x: target.x + 1, y: target.y })).toBeNull();
    doc.edit('Show', () => { for (const x of [...doc.atoms.values()]) if (x.ole) doc.updateAtom(x.id, { ole: { id: 1, prog: PROG } }); });
    expect(join(mine, { x: target.x + 1, y: target.y })?.id).toBe(target.id);
  });

  it('hiding it from the Selection Pane takes it out of the selection, so Delete leaves it', () => {
    const doc = hiddenParts();
    doc.edit('Show', () => {
      for (const x of [...doc.atoms.values()]) doc.updateAtom(x.id, { ole: { id: 1, prog: PROG } });
      for (const x of [...doc.captions.values()]) if (x.ole) doc.updateCaption(x.id, { ole: { id: 1, prog: PROG } });
      for (const x of [...doc.arrows.values()]) doc.updateArrow(x.id, { ole: { id: 1, prog: PROG } });
    });
    const ed = setup(doc);
    ed.selectAll();
    expect(ed.sel.atoms.size).toBe(2);
    const section = document.createElement('section');
    document.body.append(section);
    // (the hooks as the app gives them: main.ts)
    const panel = new LayersPanel(section, {
      select: () => {}, selected: () => [], edit: (label, f) => { doc.edit(label, f); ed.dropHiddenFromSelection(); ed.changed(); },
      pick: () => {}, picked: () => ({ shapes: [], captions: [], atoms: [], arrows: [] }),
    });
    panel.show(doc, true);
    panel.refresh();
    [...section.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Hide All')!.click();
    expect([...ed.sel.atoms, ...ed.sel.bonds, ...ed.sel.arrows, ...ed.sel.captions]).toEqual([]);
    ed.deleteSelection();
    expect(doc.atoms.size).toBe(2);
    expect(doc.arrows.size).toBe(1);
  });
});

describe('a hidden ChemDraw object made only of text (outside review of the Selection Pane)', () => {
  /** A slide with a ChemDraw object that is only a text, and its marks as `mark` and the text's own Hide give them. */
  const textOnly = (mark: OleMark, hidden?: boolean) => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addCaption({ x: 200, y: 200, runs: [{ text: 'inside' }], ole: mark, ...(hidden ? { hidden } : {}) }); });
    return doc;
  };
  const saved = async (doc: Doc) => frames(strFromU8(unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, real(true)))['ppt/slides/slide1.xml']));

  it('is still in the saved file after Hide All, hidden', async () => {
    const doc = textOnly({ id: 1, prog: PROG });
    const section = document.createElement('section');
    document.body.replaceChildren(section);
    const panel = new LayersPanel(section, {
      select: () => {}, selected: () => [], edit: (label, f) => doc.edit(label, f),
      pick: () => {}, picked: () => ({ shapes: [], captions: [], atoms: [], arrows: [] }),
    });
    panel.show(doc, true);
    panel.refresh();
    [...section.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Hide All')!.click();
    expect([...doc.captions.values()][0].ole?.hidden).toBe(true);
    const got = await saved(doc);
    expect(got).toHaveLength(1);
    expect(got[0]).toContain('hidden="1"');
  });

  it('hidden as a whole while its text also carries a Hide of its own, is still in the saved file, hidden', async () => {
    const got = await saved(textOnly({ id: 1, prog: PROG, hidden: true }, true));
    expect(got).toHaveLength(1);
    expect(got[0]).toContain('hidden="1"');
  });

  it('opened hidden from PowerPoint, is still in the file when saved again', async () => {
    const files = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc: textOnly({ id: 1, prog: PROG }), notes: '' }] }, real(true)));
    const xml = strFromU8(files['ppt/slides/slide1.xml']);
    // hidden in PowerPoint's Selection Pane (ECMA-376 Part 1, 19.3.1.12 cNvPr hidden)
    const next = xml.replace(/(<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="\d+")/, '$1 hidden="1"');
    expect(next).not.toBe(xml);
    files['ppt/slides/slide1.xml'] = strToU8(next);
    const { doc } = reopen(zipSync(files));
    const cap = [...doc.captions.values()].find((c) => c.ole)!;
    expect(cap.ole?.hidden).toBe(true);
    expect(cap.hidden).toBeFalsy();
    const got = await saved(doc);
    expect(got).toHaveLength(1);
    expect(got[0]).toContain('hidden="1"');
  });
});

describe('a hidden ChemDraw object converted to pictures (outside review of the Selection Pane)', () => {
  it('saves its pictures and tables hidden, as the rest of it', async () => {
    const doc = new Doc();
    const mark: OleMark = { id: 1, prog: PROG, plain: true, name: 'Reactant', hidden: true };
    const png = 'data:image/png;base64,' + btoa(String.fromCharCode(...PNG));
    doc.edit('Draw', () => {
      const a = doc.addAtom(300, 300, 6, { ole: mark }), b = doc.addAtom(300 + doc.style.bondLength, 300, 6, { ole: mark });
      doc.addBond(a.id, b.id);
      doc.addShape({ kind: 'picture', x1: 500, y1: 100, x2: 560, y2: 160, src: png, ole: mark } as never);
      doc.addShape({ kind: 'table', x1: 100, y1: 400, x2: 300, y2: 460, table: emptyTable(2, 2, 10), ole: mark } as never);
    });
    const parts = splitSlide(doc);
    expect(parts.pictures.every((p) => p.hidden)).toBe(true);
    expect(parts.tables.every((p) => p.hidden)).toBe(true);
    const xml = strFromU8(unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, { ...drawing, chemdrawObjects: false }))['ppt/slides/slide1.xml']);
    const got = frames(xml);
    expect(got).toHaveLength(3);
    for (const f of got) expect(f).toContain('hidden="1"');
  });
});
