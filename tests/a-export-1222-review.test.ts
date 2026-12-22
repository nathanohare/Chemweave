// Exported pictures, PDFs and copies: the review's repairs of the fixes in a-export-1222.test.ts and
// a-export-1449.test.ts. Every test fails on the code before its repair. Files and drawings are built here.
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/updates', async (orig) => ({ ...(await orig<typeof import('../src/updates')>()), findRelease: vi.fn(), publishedReleases: vi.fn(), appVersion: vi.fn(async () => '1.0.0') }));

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { strToU8 } from 'fflate';
import { Doc, type Shape, type TextRun } from '../src/model';
import { Deck } from '../src/deck/deck';
import { recordSlide } from '../src/deck/slide-view';
import { newDocument, paraFromStyle, type DocObject, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { recordPages } from '../src/document/doc-paint';
import { documentMeasure } from '../src/text/font-measure';
import { svgDataUrl } from '../src/io/xml';
import { fxDrawingLoading, unreadFills } from '../src/render/fx-ready';
import { imageFor, svgSize } from '../src/render/images';
import { recordPicture } from '../src/render/picture';
import { fxCanvas, fxSrc } from '../src/render/picture-fx';
import { cropPagesForSvg, itemsToSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';
import { parseOwnTemplates, templateGroupOf } from '../src/chem/templates';
import { buildSteps, planOf, DEFAULT_TIMING } from '../src/morph/clip';
import { SchemeClip } from '../src/morph/scheme-clip';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { pixelsPng } from '../src/ui/import-review';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { StylesPane, type StylesPaneHost } from '../src/ui/styles-pane';
import { UpdateUI } from '../src/ui/update-ui';
import { findRelease, type Release } from '../src/updates';

// (not imported by name: the code before the fix has no such file, and the other tests here must still load on it)
const { LeftOutPictures } = (Object.values(import.meta.glob<typeof import('../src/render/left-out')>('../src/render/left-out.ts', { eager: true }))[0] ?? {}) as typeof import('../src/render/left-out');
const { deckPictures } = (Object.values(import.meta.glob<typeof import('../src/deck/deck-pictures')>('../src/deck/deck-pictures.ts', { eager: true }))[0] ?? {}) as typeof import('../src/deck/deck-pictures');

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
let n = 0;
const photo = () => `data:image/png;base64,${btoa(`review ${n++}`)}`;
const drawing = (o: object) => { const d = new Doc(); d.edit('add', () => d.addShape({ x1: 0, y1: 0, x2: 40, y2: 20, ...o } as never)); return d; };
const hidden = { clear: '#ffffff' } as Shape['fx'];

function siExample(): MemoryFolder {
  const root = join(__dirname, 'fixtures', 'si-example'), f = new MemoryFolder('si-example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(root);
  return f;
}

const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
const was = { getContext: proto.getContext, toDataURL: proto.toDataURL };
let gives = 'data:image/png;base64,AAAA';
/** The browser's pictures: loaded at once, unless `load` is off. */
let load = true;
beforeEach(() => {
  gives = 'data:image/png;base64,AAAA'; load = true;
  vi.stubGlobal('Image', class { naturalWidth = 4; naturalHeight = 4; width = 4; height = 4; onload?: () => void; set src(_s: string) { if (load) this.onload?.(); } });
  vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5 }) : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : () => ctx), set: () => true });
  proto.getContext = () => ctx;
  proto.toDataURL = () => gives;
});
afterEach(() => { Object.assign(proto, was); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('a picture shape with no picture of its own', () => {
  it('is nothing to wait for when a drawing is copied', () => {
    expect(fxDrawingLoading(drawing({ kind: 'picture', fx: { bright: 20 } }))).toBe(false);
    expect(fxDrawingLoading(drawing({ kind: 'picture' }), true)).toBe(false);
  });
});

describe('a picture with effects the browser won’t make', () => {
  it('is no picture when they hide part of it, and its own data when they only change its colors', () => {
    const src = photo();
    imageFor(src);
    gives = 'data:,';
    expect(fxSrc({ src, fx: hidden })).toBeUndefined();
    expect(fxSrc({ src, fx: { bright: 20 } as Shape['fx'] })).toBe(src);
    proto.getContext = () => null;
    expect(fxSrc({ src: photo(), fx: hidden })).toBeUndefined();
  });
  it('is worked out again at other proportions only when its shape’s corners depend on them', () => {
    const src = photo();
    const at = (shape: string, w: number) => fxCanvas({ src, x1: 0, y1: 0, x2: w, y2: 100, fx: { shape } as Shape['fx'] });
    expect(at('ellipse', 100)).not.toBeNull();
    expect(at('ellipse', 180)).toBe(at('ellipse', 100));
    expect(at('triangle', 180)).toBe(at('triangle', 100));
    expect(at('roundRect', 180)).not.toBe(at('roundRect', 100));
  });
  it('is not sent empty to an AI model', () => {
    const p = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as never;
    expect(pixelsPng(p)).toBe('AAAA');
    gives = 'data:,';
    expect(() => pixelsPng(p)).toThrow('could not be prepared for the AI model');
  });
});

describe('how many pictures were left out', () => {
  it('does not count a rectangle’s picture fill, which is drawn from its own data', () => {
    load = false;
    const rect = drawing({ kind: 'geo', geo: 'rect', picFill: { src: photo() } }), oval = drawing({ kind: 'geo', geo: 'ellipse', picFill: { src: photo() } });
    expect(recordPicture(rect)!.items.some((i) => i.kind === 'image')).toBe(true);
    expect(unreadFills(rect)).toBe(0);
    expect(recordPicture(oval)?.missed).toBe(1);
    expect(unreadFills(oval)).toBe(1);
  });
  it('is one for a layout’s picture, however many slides show it, and one more for a slide’s own', () => {
    load = false;
    const deck = Deck.blank(new Doc());
    deck.master = { ...deck.master, items: drawing({ kind: 'picture', src: photo(), fx: hidden }).contents() };
    const own = drawing({ kind: 'picture', src: photo(), fx: hidden });
    const lost = new LeftOutPictures();
    let each = 0;
    for (const d of [new Doc(), own, new Doc()]) recordSlide(deck.page(0), d, undefined, (k, which) => { each += k; lost.page(which); });
    expect(each).toBe(4);
    expect(lost.count).toBe(2);
    // (two of one picture on a page are two)
    const twice = new LeftOutPictures(), p = { src: 'a', x: 0, y: 0, w: 5, h: 5 };
    twice.page([p, p]); twice.page([p]); twice.page([{ ...p, x: 9 }]);
    expect(twice.count).toBe(3);
  });
  it('is one for a cropped picture in the same place on every page', async () => {
    const item = { kind: 'image', src: photo(), x: 5, y: 5, w: 10, h: 10, px: { w: 4, h: 4 }, crop: { l: 0.1, t: 0, r: 0, b: 0 } } as unknown as Item;
    expect(await cropPagesForSvg([{ items: [item] }, { items: [{ ...item }] }], async () => null)).toBe(1);
    // (a Document's pages go on down one long sheet)
    expect(await cropPagesForSvg([{ items: [item], origin: { x: 0, y: 0 } }, { items: [{ ...item, y: 805 } as Item], origin: { x: 0, y: 800 } }], async () => null)).toBe(1);
  });
  it('is one for a picture in a Document’s header, however many pages it is on', () => {
    load = false;
    const d = newDocument(), look = { font: 'Calibri', size: 11 }, para = paraFromStyle(d.styles.Normal, {});
    const t: DocText = {
      ...d, runs: [{ ...look, text: Array(120).fill('Text.').join('\n') }] as TextRun[], paras: Array(120).fill(para),
      objects: { 1: { kind: 'picture', src: photo(), w: 40, h: 20, px: { w: 4, h: 4 }, fx: hidden } as DocObject },
      hf: { ...d.hf, bodies: { header: { runs: [{ ...look, obj: 1, text: '￼' }], paras: [para] } } } as DocText['hf'],
    };
    const lay = new DocLayouter({ measure: documentMeasure((s: string, size: number) => s.length * size * 0.5), drawingSize: () => ({ w: 1, h: 1 }) }).layout(t);
    expect(lay.pages.length).toBeGreaterThan(2);
    let k = 0;
    recordPages(t, lay, () => null, (x) => { k += x; });
    expect(k).toBe(1);
  });
});

describe('the pictures a slide’s export waits for', () => {
  it('are only those whose data is in the file', () => {
    const deck = Deck.blank(new Doc()), inside = photo();
    const away = 'blob:picture';
    deck.master = { ...deck.master, logo: { src: away } as never, items: { ...drawing({ kind: 'picture', src: away }).contents() } };
    deck.docOf(0).edit('add', () => { for (const src of [inside, away]) deck.docOf(0).addShape({ kind: 'geo', geo: 'ellipse', x1: 0, y1: 0, x2: 9, y2: 9, picFill: { src } } as never); });
    expect(deckPictures(deck, [0]).map((p) => p.src)).toEqual([inside]);
  });
});

describe('text with a control character', () => {
  // (XML 1.0, section 2.2, Char, and section 4.1, Legal Character: neither the character nor a number naming it)
  const reads = (svg: string) => !new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror');
  it('leaves an exported or copied SVG readable', () => {
    const text = { kind: 'text', text: 'Benz\u0001ene\u000b', x: 1, y: 9, size: 10, family: 'Arial', bold: false, italic: false, color: '#000000', widths: Array(9).fill(5) } as unknown as Item;
    const svg = itemsToSvg([text], { x1: 0, y1: 0, x2: 50, y2: 20 });
    expect(reads(svg)).toBe(true);
    expect(svg).toContain('Benzene');
  });
  it('written as a number leaves an SVG picture readable, and other numbers alone', () => {
    const got = (s: string) => decodeURIComponent(svgDataUrl(`<svg xmlns="http://www.w3.org/2000/svg"><text>${s}</text></svg>`).split(',')[1]);
    expect(reads(got('a&#1;b&#x1F;c&#xFFFF;&#xD800;'))).toBe(true);
    expect(got('&#945;&#x2082;&#10;')).toContain('>&#945;&#x2082;&#10;<');
  });
});

describe('an SVG picture’s size', () => {
  it('is read from a root with a ">" in one of its attributes', () => {
    expect(svgSize('<svg xmlns="http://www.w3.org/2000/svg" aria-label="A > B" data-x=\'>\' width="200" height="100"/>')).toEqual({ w: 200, h: 100 });
  });
});

describe('a template of your own whose settings were edited by hand', () => {
  const group = (grp: string) => templateGroupOf(parseOwnTemplates([{ id: 't', name: 'T', atoms: [[0, 0, 'C'], [1, 0, 'C', 0, 'OMe', { grp }]], bonds: [[0, 1, 1]] }])[0].atoms[1][5]);
  it('reads its label as typed when a branch or ring of the structure kept with it isn’t closed', () => {
    for (const bad of ['C(C', 'C)C', 'C(C))(C', 'C1CC', 'C%12CC']) expect(group(bad), bad).toBeUndefined();
    for (const good of ['*OC', '*C(C)(C)C', '*c1ccccc1', '*C%12CC%12', '*[13CH3]']) expect(group(good), good).toBe(good);
  });
});

describe('a newer version found while an update downloads', () => {
  it('can still be had when the first one is tried again and fails again', async () => {
    let fail!: () => void;
    const r = (version: string): Release => ({ version, notes: '', install: () => new Promise<void>((_ok, no) => { fail = () => no(new Error('the network went away')); }) });
    const u = new UpdateUI({ unkept: () => [], skipped: () => null, skip: () => {}, channel: () => 'latest', openPage: () => {}, closing: async () => {} });
    vi.mocked(findRelease).mockResolvedValue(r('9.9.9'));
    await u.quietCheck();
    const card = document.querySelector<HTMLElement>('.update-box')!;
    const press = (label: string) => { const b = [...card.querySelectorAll('button')].find((x) => x.textContent === label); expect(b, label).toBeDefined(); b!.click(); };
    press('Install and Restart');
    await tick();
    vi.mocked(findRelease).mockResolvedValue(r('9.9.10'));
    await u.quietCheck();
    fail();
    await tick();
    press('Install and Restart');
    await tick();
    expect(card.textContent).toContain('Version 9.9.10 is out too: it will be offered after this one is installed.');
    fail();
    await tick();
    press('Get Version 9.9.10');
    expect(document.querySelector('.update-box')!.textContent).toContain('9.9.10');
  });
});

describe('Styles pane: a character style taken off with the caret just outside the word', () => {
  it('is no longer the one Delete and Modify act on, but stays so while the text is as it was', () => {
    const t0 = newDocument();
    const compound = { id: 'Compound', name: 'Compound', custom: true, italic: true };
    let t: DocText = { ...t0, runs: [{ text: 'word' } as TextRun], charStyles: { Compound: compound as never } };
    const host = {
      // (the caret never shows the style: it stands just past the word)
      doc: () => ({ t, para: { style: 'Normal' } as never, look: {} as never, at: '4:4' }),
      applyPara: vi.fn(), applyChar: vi.fn((id: string | null) => { t = { ...t, runs: [{ text: 'word', ...(id ? { cstyle: id } : {}) } as TextRun] }; pane.refresh(); }), newStyle: vi.fn(), modify: vi.fn(), remove: vi.fn(), focus: vi.fn(),
    } satisfies StylesPaneHost;
    const pane: StylesPane = new StylesPane(host);
    document.body.append(pane['box'].el);
    pane.toggle();
    [...document.querySelectorAll<HTMLButtonElement>('.sp-item')].find((b) => b.querySelector('.sp-name')!.textContent === 'Compound')!.click();
    const del = [...document.querySelectorAll<HTMLButtonElement>('.sp-buttons button')].find((b) => b.textContent === 'Delete')!;
    pane.refresh();
    expect(del.disabled).toBe(false);
    // (the style itself changed, with Modify: still the one picked)
    t = { ...t, charStyles: { Compound: { ...compound, bold: true } as never } };
    pane.refresh();
    expect(del.disabled).toBe(false);
    // Home ▸ Clear Formatting
    t = { ...t, runs: [{ text: 'word' } as TextRun] };
    pane.refresh();
    expect(del.disabled).toBe(true);
  });
});

describe('the Spectra page of a compound', () => {
  async function open(o: { contentsOf?: () => never } = {}, remembered?: { project: SiProject }) {
    const project = remembered?.project ?? await SiProject.open(siExample());
    const compound = project.compounds[0], f = project.folder as MemoryFolder;
    if (!remembered) {
      (compound.data.values as Json).spectra = [{ file: 'a.pdf', type: '1H' }, { file: 'b.pdf', type: '13C' }];
      for (const x of ['a.pdf', 'b.pdf']) f.files.set(`${compound.folder}/spectra/${x}`, strToU8(`%PDF ${x}`));
    }
    if (o.contentsOf) Object.assign(project, { hasStructure: () => true, readStructure: async () => 'mol' });
    const waiting: (() => void)[] = [], said: string[] = [];
    const page = new SiSpectraPage({
      project, compound, section: null, flash: (m: string) => { said.push(m); }, idOf: () => '1', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: () => new Promise((ok) => { waiting.push(() => ok([{ src: photo(), w: 792, h: 612, failed: undefined }])); }),
      contentBox: async () => null, inkMap: async () => null, act: async (g: () => Promise<unknown>) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {}, ...o,
    } as never);
    document.body.replaceChildren(page.el);
    await tick(20);
    const next = async () => { waiting.shift()?.(); await tick(20); };
    return { page, project, compound, said, next, on: () => page.el.querySelector('.si-spectra-item.on .si-spectra-file')?.textContent };
  }
  it('stops saying that it is reading when the reading fails, and says so', async () => {
    const s = await open({ contentsOf: () => { throw new Error('the structure is damaged'); } });
    expect(s.said).toEqual(['Not all of the spectra could be read: the structure is damaged']);
    expect(s.page.el.textContent).not.toContain('Reading');
    expect(s.page.el.querySelector('.si-spectra-list')!.textContent).toBe('The spectra could not be read.');
  });
  it('goes to the one shown last time when it is read, but not while the first is being used', async () => {
    const first = await open();
    await first.next(); await first.next();
    [...first.page.el.querySelectorAll<HTMLButtonElement>('.si-spectra-item')][1].click();
    expect(first.on()).toBe('b.pdf');
    for (const used of [false, true]) {
      // (read again: the pages kept are forgotten with a new fingerprint)
      const f = first.project.folder as MemoryFolder;
      for (const x of ['a.pdf', 'b.pdf']) f.files.set(`${first.compound.folder}/spectra/${x}`, strToU8(`%PDF ${x} ${used}`));
      const s = await open({}, first);
      await s.next();
      expect(s.on()).toBe('a.pdf');
      if (used) s.page.el.querySelector('.si-spectra-stage')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await s.next();
      expect(s.on()).toBe(used ? 'a.pdf' : 'b.pdf');
    }
  });
});

describe('Animate Reaction: a by-product of a reagent drawn over the arrow', () => {
  it('is drawn as formed by its step, though the next step takes nothing from it', () => withMeasure((t, s) => arialWidth(t, s), () => {
    // ethanol → chloroethane + SO₂ with SOCl₂ over the arrow, then chloroethane → propanenitrile
    const doc = new Doc(), L = doc.style.bondLength;
    const at = (x: number, y: number, z = 6) => doc.addAtom(x * L, y * L, z).id;
    const arrow = (x: number) => doc.addArrow({ tail: { x: x * L, y: 0 }, head: { x: (x + 4) * L, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2 });
    let so2 = 0;
    const build = (reagent: boolean) => doc.edit('build', () => {
      const a = [at(0, 0), at(0.87, 0.5), at(1.73, 0, 8)]; doc.addBond(a[0], a[1]); doc.addBond(a[1], a[2]);
      arrow(3);
      if (reagent) { const r = [at(5, -1.5, 16), at(5, -2.5, 8), at(4.13, -1, 17), at(5.87, -1, 17)]; doc.addBond(r[0], r[1], 2); doc.addBond(r[0], r[2]); doc.addBond(r[0], r[3]); }
      const b = [at(9, 0), at(9.87, 0.5), at(10.73, 0, 17)]; doc.addBond(b[0], b[1]); doc.addBond(b[1], b[2]);
      doc.addCaption({ x: 12.1 * L, y: 4, runs: [{ text: '+' }], justify: 'left' });
      const s = [at(13.5, 0, 8), at(14.37, 0.5, 16), at(15.23, 0, 8)]; so2 = doc.addBond(s[0], s[1], 2)!.id; doc.addBond(s[1], s[2], 2);
      arrow(17);
      const d = [at(23, 0), at(23.87, 0.5), at(24.73, 0), at(25.6, -0.5, 7)]; doc.addBond(d[0], d[1]); doc.addBond(d[1], d[2]); doc.addBond(d[2], d[3], 3);
    });
    const none = { getContext: () => null } as unknown as HTMLCanvasElement, ren = new Renderer(none, none);
    build(true);
    const plan = planOf(doc);
    expect(plan.groups).toHaveLength(3);
    expect(plan.still).toHaveLength(4);
    const clip = new SchemeClip(doc, plan, buildSteps(doc, plan, ren), { ...DEFAULT_TIMING }, ren);
    expect(clip.changes[0].forming.map((c) => c.id)).toContain(so2);
    // (with nothing drawn over the arrow it can come from, it is a new reagent)
    doc.edit('Delete', () => { for (const a of plan.still!) doc.removeAtom(a); });
    const plain = planOf(doc);
    expect(new SchemeClip(doc, plain, buildSteps(doc, plain, ren), { ...DEFAULT_TIMING }, ren).changes[0].forming.map((c) => c.id)).not.toContain(so2);
  }));
});
