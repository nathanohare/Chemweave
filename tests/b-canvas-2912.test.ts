// @vitest-environment jsdom
//
// Low-severity fixes in the Canvas and on slides: animations of a structure whose first atom is erased, the preview of a template on a
// ring, ions and electrons typed over an arrow, the way a p orbital starts, the bond menu and a picture held in a
// bitmap. The structures (benzene, allene, butadiene) are drawn for their shape alone.
// no source needed: no chemistry values, only how things are drawn, except where a test names its source

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc, fileOrderShown, type Bond, type BondDisplay } from '../src/model';
import type { Vec } from '../src/geom';
import { Deck, WIDE, defaultMaster } from '../src/deck/deck';
import { newAnim } from '../src/deck/animation';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { textRuns } from '../src/chem/arrow-text';
import { pageAngle } from '../src/chem/pi-orbitals';
import { dataUrl, pictureDataUrl } from '../src/render/images';
import { bytesDataUrl } from '../src/sheet/sheet-objects';
import { rasterSize } from '../src/render/image-header';
import { build, polyene, sixRing } from './orbital-kit';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('the animation of a structure', () => {
  /** A deck of one slide with a chain of five carbons (and one more structure), the chain animated by its first atom and a second effect started by a click on it. */
  const chain = () => {
    const d = new Deck(new Doc()), doc = new Doc(), L = doc.style.bondLength;
    const c = doc.edit('Chain', () => {
      const ids = [0, 1, 2, 3, 4].map((i) => doc.addAtom(100 + i * L * 0.866, 100 - (i % 2 ? L / 2 : 0), 6).id);
      for (let i = 1; i < 5; i++) doc.addBond(ids[i - 1], ids[i], 1);
      doc.addAtom(300, 300, 8);
      return ids;
    });
    const on = { kind: 'atom' as const, id: c[0] };
    d.load([d.makeSlide('blank', doc.contents(), '', { anims: [newAnim(on, 'wipe'), { ...newAnim({ kind: 'caption', id: 999 }, 'fade'), trigger: on }] })], { ...WIDE }, defaultMaster());
    d.attach();
    return { d, c, erase: (...ids: number[]) => d.host.edit('Delete', () => { for (const id of ids) d.host.removeAtom(id); }), on: () => (d.slides[0].anims ?? []).map((a) => (a.trigger ?? a.target).id) };
  };
  it('stays on it when the atom it was known by is erased', () => {
    const { d, c, erase, on } = chain();
    expect(on()).toEqual([c[0], c[0]]);
    erase(c[0]);
    expect(on()).toEqual([c[1], c[1]]);
    // (in the same step, for Undo and Redo)
    d.undo();
    expect(on()).toEqual([c[0], c[0]]);
    d.redo();
    expect(on()).toEqual([c[1], c[1]]);
    // (two atoms at once, and the larger part of a chain cut in two)
    const two = chain();
    two.erase(two.c[0], two.c[1]);
    expect(two.on()).toEqual([two.c[2], two.c[2]]);
    const cut = chain();
    cut.d.setAnims([newAnim({ kind: 'atom', id: cut.c[1] }, 'wipe')]);
    cut.erase(cut.c[1]);
    expect(cut.on()).toEqual([cut.c[2]]);
    // (a highlight too, known by one of its atoms)
    const lit = chain();
    lit.d.host.edit('Highlight', () => { for (const id of lit.c.slice(0, 3)) lit.d.host.updateAtom(id, { highlight: '#ffe680' }); });
    lit.d.setAnims([newAnim({ kind: 'highlight', id: lit.c[0] }, 'fade'), newAnim({ kind: 'atom', id: lit.c[0] }, 'wipe')]);
    lit.erase(lit.c[0]);
    expect(lit.on()).toEqual([lit.c[1], lit.c[1]]);
    // (nothing of it left: the animation is one of a deleted thing, as before)
    const all = chain();
    all.erase(...all.c);
    expect(all.on()).toEqual([all.c[0], all.c[0]]);
  });
});

describe('a template about to be placed', () => {
  /** How many lines the preview draws with the pyridine template pressed at `on`, and how many the drawing gets. */
  const press = (doc: Doc, on: Vec): { shown: number; made: number } => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    let lines = 0;
    const context = new Proxy({ lineTo: () => { lines++; }, measureText: (t: string) => ({ width: t.length * 6 }) } as Record<string, unknown>, { get: (o, k) => o[k as string] ?? (() => undefined), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), holder = document.createElement('div');
    holder.append(scene, overlay);
    document.body.append(holder);
    overlay.setPointerCapture = () => undefined;
    const renderer = new Renderer(scene, overlay), editor = new Editor(doc, renderer, holder), pos = renderer.toScreen(on);
    editor.setTool('tpl-pyridine');
    const at = { clientX: pos.x, clientY: pos.y, pointerType: 'mouse', bubbles: true };
    overlay.dispatchEvent(new PointerEvent('pointerdown', { ...at, buttons: 1 }));
    const inner = editor as unknown as { drag: object | null; drawPreview(ctx: unknown, d: object): void }, before = new Set(doc.bonds.keys());
    lines = 0;
    inner.drawPreview(context, inner.drag!);
    const shown = lines;
    overlay.dispatchEvent(new PointerEvent('pointerup', at));
    editor.paused = true;
    return { shown, made: [...doc.bonds.values()].filter((b) => !before.has(b.id)).reduce((n, b) => n + b.order, 0) };
  };
  it('shows its double bonds where they will be', () => {
    const { doc, atoms, bonds } = sixRing(), middle = (id: number): Vec => { const b = doc.bonds.get(id)!, p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!; return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; };
    expect(atoms).toHaveLength(6);
    // (on a single bond of a benzene ring: both atoms have their double bond already, so the new ring has two, of five new bonds)
    const { shown, made } = press(doc, middle(bonds[1]));
    expect(made).toBe(7);
    // (and the one line of the bond it shares)
    expect(shown).toBe(made + 1);
    // (on a double bond of the ring, whose second line shows already: one line there too)
    const again = sixRing(), at = again.doc.bonds.get(again.bonds[0])!, p = again.doc.atoms.get(at.a1)!, q = again.doc.atoms.get(at.a2)!;
    document.body.replaceChildren();
    const double = press(again.doc, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    expect(double.shown).toBe(double.made + 1);
  });
});

describe('ions typed over an arrow', () => {
  const said = (text: string) => textRuns(text).map((r) => (r.sup ? `^${r.text}^` : r.sub ? `_${r.text}_` : r.text)).join('');
  it('have their charges raised after a plus, and an electron has its own', () => {
    expect(said('Fe2++Fe3+')).toBe('Fe^2+^+Fe^3+^');
    expect(said('SO42-+Ba2+')).toBe('SO_4_^2-^+Ba^2+^');
    expect(said('Fe3++e-')).toBe('Fe^3+^+e^-^');
    expect(said('2H+ + 2e-')).toBe('2H^+^ + 2e^-^');
    expect(said('Fe2++ Fe3+')).toBe('Fe^2+^+ Fe^3+^');
    expect(said('Ce4++e-→Ce3+')).toBe('Ce^4+^+e^-^→Ce^3+^');
    expect(said('ketone 1e- (2 equiv)')).toBe('ketone 1e- (2 equiv)');
    // (a plus between two reagents, a hyphen and an e in a word stay as they are)
    expect(said('K2CO3+MeI')).toBe('K_2_CO_3_+MeI');
    expect(said('e- and f-orbitals')).toBe('e- and f-orbitals');
    expect(said('the- and')).toBe('the- and');
  });
  it('have them raised before a hyphen that hangs in a list, and before a bracket', () => {
    expect(said('Fe2+- and Fe3+-catalyzed')).toBe('Fe^2+^- and Fe^3+^-catalyzed');
    expect(said('Cu+- or Ag+-mediated')).toBe('Cu^+^- or Ag^+^-mediated');
    expect(said('Cu2+-[Cu+]')).toBe('Cu^2+^-[Cu^+^]');
    expect(said('S2- and S4-linked')).toBe('S2- and S4-linked');
  });
});

describe('a p orbital', () => {
  it('starts level on an allene that runs up the page', () => {
    const upright = (points: [number, number][], orders: (1 | 2 | 3)[]) => {
      const { doc, atoms } = build(points.map(() => ({})), orders.map((o, i) => [i, i + 1, o]));
      doc.edit('Place', () => points.forEach(([x, y], i) => doc.updateAtom(atoms[i], { x, y })));
      return atoms.map((a) => ((pageAngle(doc, a) % 180) + 180) % 180);
    };
    expect(upright([[0, 0], [0, 14], [0, 28]], [2, 2])).toEqual([90, 90, 90]);
    expect(upright([[0, 0], [14, 0], [28, 0]], [2, 2])).toEqual([0, 0, 0]);
    // (benzene with a palladium on it, which is read as no π system: its orbitals stay parallel)
    const ring = sixRing(), L = ring.doc.style.bondLength, c = ring.doc.atoms.get(ring.atoms[1])!;
    ring.doc.edit('Pd', () => ring.doc.addBond(c.id, ring.doc.addAtom(c.x + L, c.y - L / 2, 46).id, 1));
    expect(ring.atoms.map((a) => pageAngle(ring.doc, a))).toEqual([0, 0, 0, 0, 0, 0]);
    // (phenyl isocyanate and phenylketene, whose ring is drawn as benzene's is: only the cumulated part has a way of its own)
    for (const run of [[7, 6, 8], [6, 6, 8]]) {
      const ph = sixRing(), at = ph.doc.atoms.get(ph.atoms[0])!, more: number[] = [];
      ph.doc.edit('Cumulene', () => run.forEach((z, k) => { more.push(ph.doc.addAtom(at.x, at.y - (k + 1) * L, z).id); ph.doc.addBond(k ? more[k - 1] : at.id, more[k], k ? 2 : 1); }));
      expect(ph.atoms.map((a) => pageAngle(ph.doc, a))).toEqual([0, 0, 0, 0, 0, 0]);
      expect(more.map((a) => ((pageAngle(ph.doc, a) % 180) + 180) % 180)).toEqual([90, 90, 90]);
    }
    // (a carbon with single bonds only: up the page)
    expect(upright([[0, 0], [0, 14], [0, 28]], [1, 1])).toEqual([0, 0, 0]);
  });
});

describe('the bond menu', () => {
  const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  it('ticks no bond type for an order kept from the file', () => {
    const line = /const as = \(order: number, display: BondDisplay, label: string\): MenuItem =>\s*(\(\{ cmd: `bond-as:[^\n]*\}\));/.exec(main)![1];
    const as = new Function('fileOrderShown', 'all', 'order', 'display', 'label', ts.transpile(`return ${line}`)) as (shown: typeof fileOrderShown, all: (f: (b: Bond) => boolean) => boolean, order: number, display: BondDisplay, label: string) => { checked: boolean };
    const { doc, bonds } = polyene(2), ticked = () => as(fileOrderShown, (f) => f(doc.bonds.get(bonds[0])!), 2, 'solid', 'Plain').checked;
    expect(ticked()).toBe(true);
    // (drawn as a double bond, and 2.5 in the Style panel)
    doc.edit('File', () => doc.updateBond(bonds[0], { fileOrder: '2.5' }));
    expect(ticked()).toBe(false);
  });
});

describe('a bitmap that holds a JPEG or PNG', () => {
  // (BITMAPINFOHEADER with compression 4, BI_JPEG, or 5, BI_PNG, and no bits per pixel: MS-WMF 2.1.1.7 and 2.2.2.3)
  const held = (own: number[], kind: number, file: boolean): Uint8Array => {
    const at = file ? 14 : 0, out = new Uint8Array(at + 40 + own.length), dv = new DataView(out.buffer);
    if (file) { out.set([0x42, 0x4d]); dv.setUint32(10, 54, true); }
    dv.setUint32(at, 40, true); dv.setInt32(at + 4, 3, true); dv.setInt32(at + 8, 2, true); dv.setUint16(at + 12, 1, true); dv.setUint32(at + 16, kind, true);
    out.set(own, at + 40);
    return out;
  };
  const png = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 3, 0, 0, 0, 2, 8, 2, 0, 0, 0];
  it('is shown as that picture', () => {
    const bytesOf = (url: string | null) => [...atob(url!.split(',')[1])].map((c) => c.charCodeAt(0));
    for (const file of [false, true]) {
      const url = pictureDataUrl(held(png, 5, file), 'image/bmp', 'dib');
      expect(url.startsWith('data:image/png;base64,'), `${file}`).toBe(true);
      expect(bytesOf(url)).toEqual(png);
      expect(bytesDataUrl(held(png, 5, file), 'image1.bmp')).toBe(url);
      expect(rasterSize(held(png, 5, file), 'image/bmp')).toEqual({ w: 3, h: 2 });
    }
    expect(dataUrl(held(png, 5, true), 'image/bmp').startsWith('data:image/png;')).toBe(true);
    expect(pictureDataUrl(held([0xff, 0xd8, 0xff], 4, true), 'image/bmp', undefined).startsWith('data:image/jpeg;')).toBe(true);
    // (one that says so and holds no such picture is left as it is)
    expect(pictureDataUrl(held([1, 2, 3], 4, true), 'image/bmp', undefined).startsWith('data:image/bmp;')).toBe(true);
  });
});
