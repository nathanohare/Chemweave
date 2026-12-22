// @vitest-environment jsdom
//
// Coordinators batch 1449 (pictures, updates, templates and right-to-left text): every test fails on
// the code before its fix, but the two that say so. That every canvas is asked the same way is checked in canvas-url-1449.test.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/updates', async (orig) => ({ ...(await orig<typeof import('../src/updates')>()), findRelease: vi.fn(), publishedReleases: vi.fn(), appVersion: vi.fn(async () => '1.0.0') }));
vi.mock('../src/deck/slide-view', async (orig) => ({ ...(await orig<typeof import('../src/deck/slide-view')>()), paintSlide: () => {} }));

import { zoomPicture } from '../src/deck/zoom';
import { filmPng, speakerPng } from '../src/deck/media';
import { clearCoverThumbs, coverThumb } from '../src/ui/cover-thumbs';
import { COVER_PAGES } from '../src/document/quick-parts';
import { fxSrcToShare } from '../src/render/picture-fx';
import { Deck } from '../src/deck/deck';
import { loadImage, imageSize, svgSize, imageFor, imageCache, paintTurn } from '../src/render/images';
import { svgDataUrl } from '../src/io/xml';
import { visualText } from '../src/text/bidi';
import { freePlacement, parseOwnTemplates, placeTemplate } from '../src/chem/templates';
import { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { UpdateUI } from '../src/ui/update-ui';
import { findRelease, type Release } from '../src/updates';
import { StylesPane, type StylesPaneHost } from '../src/ui/styles-pane';
import { newDocument, type DocText } from '../src/document/document';
import type { ParaStyle } from '../src/model';
import type * as rt from '../src/richtext';

beforeEach(() => { document.body.replaceChildren(); });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('a canvas the browser won’t make a picture of', () => {
  const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const was = { getContext: proto.getContext, toDataURL: proto.toDataURL };
  let gives: () => string;
  beforeEach(() => {
    const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : () => ctx), set: () => true });
    proto.getContext = () => ctx;
    proto.toDataURL = () => gives();
  });
  afterEach(() => { Object.assign(proto, was); vi.unstubAllGlobals(); });
  const PNG = 'data:image/png;base64,AAAA';
  it('leaves a zoom, a video’s and a sound’s picture and a cover page’s thumbnail without one, never a broken one', () => {
    const deck = Deck.blank(new Doc());
    clearCoverThumbs();
    const cover = COVER_PAGES[0].id;
    gives = () => 'data:,';
    expect(zoomPicture(deck, 0)).toBeNull();
    expect(filmPng()).toBe('');
    expect(speakerPng()).toBe('');
    expect(coverThumb(cover, '#336699')).toBe('');
    // (and it is made again once it can be)
    gives = () => PNG;
    expect(coverThumb(cover, '#336699')).toBe(PNG);
    expect(zoomPicture(deck, 0)?.src).toBe(PNG);
  });
  it('leaves out a picture whose settings hide part of it, rather than a broken one or all of it', async () => {
    vi.stubGlobal('Image', class { width = 4; height = 4; naturalWidth = 4; naturalHeight = 4; onload?: () => void; set src(_s: string) { queueMicrotask(() => this.onload?.()); } });
    const src = 'data:image/png;base64,Y2FudmFzIHVybA==';
    await loadImage(src);
    gives = () => 'data:,';
    expect(fxSrcToShare({ src, px: { w: 4, h: 4 }, fx: { clear: '#ffffff' } })).toBeUndefined();
    gives = () => PNG;
    expect(fxSrcToShare({ src, px: { w: 4, h: 4 }, fx: { clear: '#ffffff' } })).toBe(PNG);
  });
});

describe('an SVG picture’s size', () => {
  it('comes from its root, not from an <svg> written in a comment or DOCTYPE before it', () => {
    const root = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>';
    expect(svgSize(`<?xml version="1.0"?><!-- was <svg width="16" height="16"> --><!DOCTYPE svg [<!ENTITY old '<svg width="8" height="8">'>]>${root}`)).toEqual({ w: 200, h: 100 });
    expect(svgSize(root)).toEqual({ w: 200, h: 100 });
  });
  it('is found when a long comment puts the root past the first 64 KB', () => {
    const svg = new TextEncoder().encode(`<?xml version="1.0"?><!--${' made by a program '.repeat(5000)}--><svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"/>`);
    expect(svg.length).toBeGreaterThan(65536);
    expect(imageSize(svg, 'image/svg+xml')).toEqual({ w: 300, h: 150 });
  });
});

describe('an SVG picture of text with a control character in it', () => {
  it('is one the browser can read', () => {
    const url = svgDataUrl('<svg xmlns="http://www.w3.org/2000/svg"><text>a\u0001b\uffffc\td</text></svg>');
    const text = decodeURIComponent(url.slice(url.indexOf(',') + 1));
    // (what XML 1.0 allows, section 2.2: Char)
    expect([...text].every((c) => { const n = c.codePointAt(0)!; return n === 9 || n === 10 || n === 13 || (n >= 0x20 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) || n >= 0x10000; })).toBe(true);
    expect(text).toContain('a\ufffdb\ufffdc\td');
  });
});

describe('brackets in right-to-left text', () => {
  it('face the way they are read, every pair the Unicode standard lists', () => {
    // pairs from the Unicode Character Database, BidiBrackets.txt 16.0.0 (one of each block, and the two that
    // don't close with the next character: U+298D with U+2990, U+298F with U+298E)
    const pairs = [[0x28, 0x29], [0x5b, 0x5d], [0x7b, 0x7d], [0x0f3a, 0x0f3b], [0x169b, 0x169c], [0x2045, 0x2046], [0x2308, 0x2309], [0x230a, 0x230b], [0x2768, 0x2769], [0x27e6, 0x27e7], [0x2983, 0x2984], [0x298b, 0x298c], [0x298d, 0x2990], [0x298f, 0x298e], [0x2997, 0x2998], [0x29fc, 0x29fd], [0x2e22, 0x2e23], [0x3016, 0x3017], [0xfe59, 0xfe5a], [0xff08, 0xff09], [0xff3b, 0xff3d], [0xff5f, 0xff60], [0xff62, 0xff63]];
    for (const [a, b] of pairs) {
      const [open, close] = [String.fromCodePoint(a), String.fromCodePoint(b)];
      // read from the right: alef, opening, bet, closing; each bracket drawn as its mirror image (UAX #9, rule L4)
      expect(visualText(`א${open}ב${close}`, [1, 1, 1, 1], true).text, a.toString(16)).toBe(`${open}ב${close}א`);
    }
  });
});

describe('a template of your own whose settings were edited by hand', () => {
  const placed = (grp: unknown) => {
    const [t] = parseOwnTemplates([{ id: 't', name: 'T', atoms: [[0, 0, 'C'], [1, 0, 'C', 0, 'OMe', { grp }]], bonds: [[0, 1, 1]] }]);
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('place', () => { ids = placeTemplate(doc, t, freePlacement({ x: 0, y: 0 }, 14.4)); });
    return doc.atoms.get(ids[1])!;
  };
  it('reads its label as typed when the structure kept with it can’t be read', () => {
    expect(placed('xyz').label).toBe('OMe');
    expect(placed('xyz').group).toBeUndefined();
    expect(placed('Me').group).toBeUndefined();
    // (one that can be is kept)
    expect(placed('*OC').group).toBe('*OC');
  });
});

describe('a newer version found while an update downloads', () => {
  const ui = () => new UpdateUI({ unkept: () => [], skipped: () => null, skip: () => {}, channel: () => 'latest', openPage: () => {}, closing: async () => {} });
  it('is said on the download’s card, and can be had when the download fails', async () => {
    let fail!: () => void;
    const r = (version: string): Release => ({ version, notes: '', install: (progress) => new Promise<void>((_ok, no) => { progress(0.5); fail = () => no(new Error('the network went away')); }) });
    vi.mocked(findRelease).mockResolvedValue(r('9.9.9'));
    const u = ui();
    await u.quietCheck();
    const card = document.querySelector<HTMLElement>('.update-box')!;
    [...card.querySelectorAll('button')].find((b) => b.textContent === 'Install and Restart')!.click();
    await tick();
    // (the same version found again is nothing to say)
    await u.quietCheck();
    expect(card.textContent).not.toContain('is out too');
    vi.mocked(findRelease).mockResolvedValue(r('9.9.10'));
    await u.quietCheck();
    expect(document.querySelectorAll('.update-box')).toHaveLength(1);
    expect(card.isConnected).toBe(true);
    expect(card.textContent).toContain('Version 9.9.10 is out too: it will be offered after this one is installed.');
    fail();
    await tick();
    const get = [...card.querySelectorAll('button')].find((b) => b.textContent === 'Get Version 9.9.10')!;
    get.click();
    expect(document.querySelectorAll('.update-box')).toHaveLength(1);
    expect(document.querySelector('.update-box')!.textContent).toContain('9.9.10');
  });
});

describe('Styles pane: a character style taken off with Clear Formatting', () => {
  it('is no longer the one Delete and Modify act on', () => {
    const t0 = newDocument();
    const t: DocText = { ...t0, charStyles: { Compound: { id: 'Compound', name: 'Compound', custom: true, italic: true } as never } };
    const look: rt.RunStyle = {} as rt.RunStyle;
    const host = {
      doc: () => ({ t, para: { style: 'Normal' } as ParaStyle, look, at: '3:3' }),
      applyPara: vi.fn(), applyChar: vi.fn((id: string | null) => { if (id) look.cstyle = id; }), newStyle: vi.fn(), modify: vi.fn(), remove: vi.fn(), focus: vi.fn(),
    } satisfies StylesPaneHost;
    const pane = new StylesPane(host);
    document.body.append(pane['box'].el);
    pane.toggle();
    [...document.querySelectorAll<HTMLButtonElement>('.sp-item')].find((b) => b.querySelector('.sp-name')!.textContent === 'Compound')!.click();
    pane.refresh();
    const del = [...document.querySelectorAll<HTMLButtonElement>('.sp-buttons button')].find((b) => b.textContent === 'Delete')!;
    expect(del.disabled).toBe(false);
    // Home ▸ Clear Formatting: the caret hasn't moved, and the text has no character style now
    delete look.cstyle;
    pane.refresh();
    expect(del.disabled).toBe(true);
  });
});

describe('checked, and right before too', () => {
  it('a kept ChemDraw object that names a structure still does after a save, with one of its atoms deleted', () => {
    const cdxml = `<?xml version="1.0" encoding="UTF-8"?><CDXML BondLength="14.4"><page id="1"><fragment id="10"><n id="11" p="100 100"/><n id="12" p="114.4 100"/><n id="13" p="128.8 100" Element="8" NumHydrogens="1"/><b id="14" B="11" E="12"/><b id="15" B="12" E="13"/></fragment><t id="16" p="100 130"><s font="3" size="10">Ethanol</s></t><chemicalproperty id="20" ChemicalPropertyDisplayID="16" ChemicalPropertyIsActive="yes" BasisObjects="10" ChemicalPropertyType="ChemicalName"/></page></CDXML>`;
    const first = readCdxml(cdxml).doc;
    const structureRef = (d: Doc) => Object.values(d.kept[0]?.refs ?? {}).find((r) => r.startsWith('frag:'));
    expect(first.kept).toHaveLength(1);
    expect(structureRef(first)).toMatch(/^frag:a\d+-a\d+$/);
    // one end atom deleted: two are left, and the property still names their structure, not one atom of it
    first.edit('Delete', () => first.removeAtom(Math.max(...first.atoms.keys())));
    // (written new, as a copy is, not over the file read)
    first.source = null;
    const out = writeCdxml(first);
    const x = new DOMParser().parseFromString(out.replace(/<!DOCTYPE[^>]*>/, ''), 'application/xml');
    const prop = x.querySelector('chemicalproperty')!;
    expect(prop).not.toBeNull();
    const named = [...x.querySelectorAll('fragment')].find((f) => f.getAttribute('id') === prop.getAttribute('BasisObjects'));
    expect(named?.querySelectorAll('n')).toHaveLength(2);
    // and a second time through, it is read as naming both atoms
    const again = readCdxml(out).doc;
    expect(again.atoms.size).toBe(2);
    expect(structureRef(again)).toBe(`frag:${[...again.atoms.keys()].sort((a, b) => a - b).map((a) => `a${a}`).join('-')}`);
  });
  it('pictures asked for together are all kept to the end, past the limit of what is kept', () => {
    const keep = imageCache.keepChars;
    const asked: string[] = [];
    vi.stubGlobal('Image', class { onload?: () => void; set src(s: string) { asked.push(s); this.onload?.(); } });
    try {
      imageCache.keepChars = 100;
      paintTurn();
      const srcs = [1, 2, 3, 4].map((n) => `data:image/png;base64,${'A'.repeat(60)}${n}`);
      srcs.forEach((s) => imageFor(s));
      expect(srcs.map((s) => !!imageFor(s))).toEqual([true, true, true, true]);
      expect(asked).toHaveLength(4);
    } finally { imageCache.keepChars = keep; vi.unstubAllGlobals(); }
  });
});
