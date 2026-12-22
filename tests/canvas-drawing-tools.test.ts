// @vitest-environment jsdom
//
// Everything Canvas can draw has a tool on one of the Drawing Tools fly-outs. Attachment points,
// H-Dot and H-Dash, and several bond, arrow, bracket and symbol styles could be pasted or read from
// a file, and set in the Side Panel or a right-click menu, but had no tool to draw them with.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Doc, type Atom, type Shape } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor, TOOLS, type Hit } from '../src/editor/editor';
import { bondStylesFor } from '../src/editor/bond-styles';
import { canMarkH } from '../src/chem/hydrogens';
import { ICONS } from '../src/icons';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxToCdxml, cdxmlToCdx } from '../src/io/cdx';

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
let calls: string[] = [];
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => { calls.push(String(k)); return { addColorStop: noop }; }
    : (...a: unknown[]) => { calls.push(`${String(k)}:${a.map((x) => (typeof x === 'number' ? x.toFixed(1) : typeof x === 'string' ? x : '')).join(',')}`); }),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as unknown as { Path2D: unknown }).Path2D ??= class { moveTo = noop; lineTo = noop; arc = noop; quadraticCurveTo = noop; bezierCurveTo = noop; closePath = noop; rect = noop; ellipse = noop; addPath = noop; };

let last: Editor | null = null;
afterEach(() => { if (last) last.paused = true; });

function setup() {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const doc = new Doc();
  const r = new Renderer(scene, overlay);
  const ed = new Editor(doc, r, host);
  last = ed;
  const said: string[] = [];
  ed.onNotice = (t) => { said.push(t); };
  /** Click with a tool, as letting go of the button without moving does. */
  const click = (tool: string, hit: Hit, p = { x: 0, y: 0 }) => {
    ed.setTool(tool);
    const at = hit?.kind === 'atom' ? doc.atoms.get(hit.id)! : p;
    (ed as unknown as { click(d: object, p: object): void }).click({ hit, start: { x: at.x, y: at.y }, path: [], alt: false, shift: false, ctrl: false, button: 0 }, { x: at.x, y: at.y });
  };
  return { doc, ed, r, said, click };
}

/** Decalin: two cyclohexane rings sharing the bond between atoms f1 (above) and f2 (below). */
function decalin(doc: Doc) {
  return doc.edit('Draw', () => {
    const L = 14.4, h = L * Math.cos(Math.PI / 6);
    const add = (x: number, y: number) => doc.addAtom(100 + x, 100 + y).id;
    const f1 = add(0, -L / 2), f2 = add(0, L / 2);
    const side = (s: number) => [add(s * h, -L), add(s * 2 * h, -L / 2), add(s * 2 * h, L / 2), add(s * h, L)];
    const right = side(1), left = side(-1);
    for (const ring of [right, left]) [f1, ...ring, f2].forEach((id, i, all) => { if (i) doc.addBond(all[i - 1], id); });
    doc.addBond(f1, f2);
    return { f1, f2, right, left };
  });
}

const atom = (id: number): Hit => ({ kind: 'atom', id });
const attached = (doc: Doc) => [...doc.atoms.values()].filter((a) => a.attach);
const again = (doc: Doc) => readCdxml(writeCdxml(doc)).doc;
const viaCdx = (doc: Doc) => readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(doc)))).doc;

describe('the H-Dot and H-Dash tools', () => {
  it('mark a ring-fusion carbon, change to the other, and take the mark off, one undo step each', () => {
    const { doc, click } = setup();
    const { f1 } = decalin(doc);
    click('sym-hdot', atom(f1));
    expect(doc.atoms.get(f1)!.hDot).toBe('dot');
    click('sym-hdash', atom(f1));
    expect(doc.atoms.get(f1)!.hDot).toBe('dash');
    click('sym-hdash', atom(f1));
    expect(doc.atoms.get(f1)!.hDot).toBeUndefined();
    doc.undo();
    expect(doc.atoms.get(f1)!.hDot).toBe('dash');
    doc.undo();
    doc.undo();
    expect(doc.atoms.get(f1)!.hDot).toBeUndefined();
  });

  it('say why, and change nothing, on a carbon that has no one hydrogen to mark', () => {
    const { doc, click, said } = setup();
    const { f1, right } = decalin(doc);
    const steps = doc.topStep;
    click('sym-hdot', atom(right[1]));
    click('sym-hdot', null);
    expect(said).toHaveLength(2);
    expect(doc.topStep).toBe(steps);
    // a fusion carbon with a double bond, or a methyl on it, has no hydrogen
    doc.edit('Draw', () => { doc.addBond(f1, doc.addAtom(100, 70).id); });
    expect(canMarkH(doc, f1)).toBe(false);
  });

  it('refuse a carbon with an H drawn, or a wedge starting at it, and take off a mark left on one', () => {
    const { doc, click, said } = setup();
    const { f1, f2, right } = decalin(doc);
    doc.edit('Draw', () => { doc.addBond(right[1], doc.addAtom(140, 80, 1).id); });
    expect(canMarkH(doc, right[1])).toBe(false);
    click('sym-hdot', atom(f1));
    const own = doc.bondBetween(f1, right[0])!;
    doc.edit('Wedge', () => doc.updateBond(own.id, { a1: f1, a2: right[0], display: 'wedge' }));
    expect(canMarkH(doc, f1)).toBe(false);
    expect(canMarkH(doc, f2)).toBe(true);
    // (the wedge took the mark with it; one there all the same, as a file may have it, comes off with a click)
    expect(doc.atoms.get(f1)!.hDot).toBeUndefined();
    doc.edit('Draw', () => doc.updateAtom(f1, { hDot: 'dot' }));
    expect(doc.atoms.get(f1)!.hDot).toBe('dot');
    click('sym-hdash', atom(f1));
    expect(doc.atoms.get(f1)!.hDot).toBeUndefined();
    click('sym-hdash', atom(f1));
    expect(doc.atoms.get(f1)!.hDot).toBeUndefined();
    expect(said).toHaveLength(1);
  });

  it('mark a ring carbon with a substituent too, not only a ring fusion', () => {
    const { doc, click } = setup();
    const { right } = decalin(doc);
    doc.edit('Draw', () => { doc.addBond(right[1], doc.addAtom(140, 80, 8).id); });
    click('sym-hdash', atom(right[1]));
    expect(doc.atoms.get(right[1])!.hDot).toBe('dash');
  });

  it('keep their marks through CDXML and CDX', () => {
    const { doc, click } = setup();
    const { f1, f2 } = decalin(doc);
    click('sym-hdot', atom(f1));
    click('sym-hdash', atom(f2));
    for (const d of [again(doc), viaCdx(doc)]) expect([...d.atoms.values()].map((a) => a.hDot).filter(Boolean).sort()).toEqual(['dash', 'dot']);
  });
});

describe('the attachment point tools', () => {
  const KINDS = [['attach-point-wavy', 'Wavy'], ['attach-point-star', 'Star'], ['attach-point-numbered', 'Unspecified'], ['attach-point-bead', 'PolymerBead']] as const;

  it.each(KINDS)('%s puts its point on a new bond from a ring carbon, takes it off again, and saves it', (tool, kind) => {
    const { doc, click } = setup();
    const { right } = decalin(doc);
    const n = doc.atoms.size;
    click(tool, atom(right[1]));
    expect(doc.atoms.size).toBe(n + 1);
    const [p] = attached(doc);
    expect(p.attach).toBe(kind);
    for (const d of [again(doc), viaCdx(doc)]) expect(attached(d).map((a) => [a.attach, a.attachNum])).toEqual([[kind, p.attachNum]]);
    click(tool, atom(p.id));
    expect(attached(doc)).toEqual([]);
    expect(doc.atoms.size).toBe(n);
    doc.undo();
    doc.undo();
    expect(doc.atoms.size).toBe(n);
  });

  it('keep an O or N that has a hydrogen, bonding the point to it, and never leave a point with no bond', () => {
    const { doc, click } = setup();
    const { right } = decalin(doc);
    const o = doc.edit('Draw', () => { const a = doc.addAtom(140, 80, 8); doc.addBond(right[1], a.id); return a.id; });
    click('attach-point-wavy', atom(o));
    expect(doc.atoms.get(o)!.z).toBe(8);
    expect(doc.neighbors(attached(doc)[0].id).map((a) => a.id)).toEqual([o]);
    const alone = doc.edit('Draw', () => doc.addAtom(300, 300).id);
    click('attach-point-wavy', atom(alone));
    for (const a of attached(doc)) expect(doc.degree(a.id)).toBe(1);
  });

  it('take the place of a label with no hydrogen to give up, and add no bond an atom has no room for', () => {
    for (const [label, z, keeps] of [['OMe', 8, false], ['NMe2', 7, false], ['NO2', 7, false], ['OH', 8, true], ['NHBoc', 7, true]] as const) {
      const { doc, click } = setup();
      const { right } = decalin(doc);
      const x = doc.edit('Draw', () => { const a = doc.addAtom(140, 80, z, { label }); doc.addBond(right[1], a.id); return a.id; });
      click('attach-point-star', atom(x));
      expect(attached(doc).map((a) => a.id === x), label).toEqual([!keeps]);
      expect(doc.degree(x), label).toBe(keeps ? 2 : 1);
      if (keeps) { click('attach-point-star', atom(x)); expect(doc.degree(x), `${label}, clicked again`).toBe(2); }
    }
    const { doc, click, said } = setup();
    const { right } = decalin(doc);
    for (let i = 0; i < 4; i++) click('attach-point-star', atom(right[1]));
    expect(attached(doc)).toHaveLength(2);
    expect(said.at(-1)).toMatch(/no hydrogen/);
  });

  it('number a file\'s plain diamond, and take a mark off the carbon whose hydrogen the point replaces', () => {
    const { doc, click } = setup();
    const { f1, right } = decalin(doc);
    click('sym-hdot', atom(f1));
    click('attach-point-numbered', atom(f1));
    expect(doc.atoms.get(f1)!.hDot).toBeUndefined();
    const [p] = attached(doc);
    doc.edit('Draw', () => doc.updateAtom(p.id, { attachNum: undefined }));
    click('attach-point-numbered', atom(p.id));
    expect(attached(doc)[0].attachNum).toBe(1);
    expect(right.length).toBe(4);
  });

  it('draws a polymer bead and a diamond with no number, which were left out', () => {
    for (const attach of ['PolymerBead', 'Unspecified', 'Diamond']) {
      const { doc, r } = setup();
      const draw = (kind: string | undefined) => {
        doc.edit('Draw', () => { for (const a of [...doc.atoms.keys()]) doc.removeAtom(a); const c = doc.addAtom(100, 100); doc.addBond(c.id, doc.addAtom(114, 100, kind ? 0 : 6, kind ? { attach: kind } : {}).id); });
        calls = [];
        r.drawDocument(ctx as CanvasRenderingContext2D, doc);
        return calls.filter((c) => /^(arc|fill|moveTo)/.test(c)).length;
      };
      expect(draw(attach), attach).toBeGreaterThan(draw(undefined));
    }
  });
});

describe('the plain charge signs', () => {
  const shapes = (doc: Doc) => [...doc.shapes.values()].map((s: Shape) => s.symbol);
  it('a plain sign charges its atom as a circled one does, and one of each cancels', () => {
    const { doc, click } = setup();
    const { right } = decalin(doc);
    click('sym-plain-plus', atom(right[1]));
    expect(doc.atoms.get(right[1])).toMatchObject({ charge: 1, hideCharge: true } as Partial<Atom>);
    expect(shapes(doc)).toEqual(['Plus']);
    expect(shapes(again(doc))).toEqual(['Plus']);
    expect([...again(doc).atoms.values()].map((a) => a.charge).filter(Boolean)).toEqual([1]);
    click('sym-plain-minus', atom(right[1]));
    expect(doc.atoms.get(right[1])!.charge).toBe(0);
    expect(shapes(doc)).toEqual([]);
  });
});

describe('the double and aromatic bond tools', () => {
  it('make a bond their own kind, and Double Bond makes any of them plain again', () => {
    const { doc, click } = setup();
    const { right } = decalin(doc);
    const b = doc.bondBetween(right[1], right[2])!;
    const as = (tool: string) => { click(tool, { kind: 'bond', id: b.id }, { x: 120, y: 100 }); const { order, display, line2 } = doc.bonds.get(b.id)!; return [order, display, line2]; };
    expect(as('bond-double-hash')).toEqual([2, 'solid', 'hash']);
    doc.edit('Bold', () => doc.updateBond(b.id, { display: 'bold' }));
    expect(as('bond-double')).toEqual([2, 'solid', undefined]);
    expect(as('bond-either')).toEqual([2, 'wavy', undefined]);
    expect(as('bond-double')).toEqual([2, 'solid', undefined]);
    expect(as('bond-aromatic')).toEqual([1.5, 'solid', undefined]);
    expect(as('bond-aromatic')).toEqual([1, 'solid', undefined]);
    expect(as('bond-either')).toEqual([2, 'wavy', undefined]);
    expect(as('bond-either')).toEqual([2, 'solid', undefined]);
  });
});

describe('what Canvas can draw', () => {
  // the fly-outs' tools, as src/main.ts lists them (the app itself can't start in a test)
  const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8');
  const palettes = main.slice(main.indexOf('const ARROWS: PaletteDef'), main.indexOf('const HAPTO_TOOLS'));
  const onFlyouts = new Set([...palettes.matchAll(/\{ name: '([\w-]+)'/g)].map((m) => m[1]));
  const tools = Object.entries(TOOLS).filter(([name]) => onFlyouts.has(name) || name === 'bond-single').map(([, t]) => t);

  it('puts every drawing tool there is on a fly-out, with a picture', () => {
    const elsewhere = /^(select|lasso|eraser|element|fragment|perspective|newman|chain|text|ring-|tpl-|ink-|connector|geo:|bond-single$)/;
    for (const name of Object.keys(TOOLS)) {
      if (elsewhere.test(name)) continue;
      expect(onFlyouts.has(name), `${name} is on no fly-out`).toBe(true);
      expect(ICONS[name], `${name} has no icon`).toBeTruthy();
    }
    for (const name of onFlyouts) expect(TOOLS[name], `${name} does nothing`).toBeTruthy();
  });

  it('has a tool for each style of single bond, and each of double bond not a ring\'s in perspective', () => {
    const has = (order: number, display: string) => tools.some((t) => t.kind === 'bond' && t.order === order && t.display === display);
    for (const [v] of bondStylesFor(1)) expect(has(1, v), `single ${v}`).toBe(true);
    // (wedged and bold double bonds are what turning a ring in perspective makes; a double bond dashed as a whole is on the right-click menu)
    for (const [v] of bondStylesFor(2)) if (!['wedge', 'hashWedge', 'dash', 'bold'].includes(v)) expect(has(2, v), `double ${v}`).toBe(true);
    for (const line2 of ['dash', 'bold', 'hash']) expect(tools.some((t) => t.kind === 'bond' && t.order === 2 && t.line2 === line2), line2).toBe(true);
    for (const o of [0.5, 1.5, 3, 4]) expect(tools.some((t) => t.kind === 'bond' && t.order === o), `order ${o}`).toBe(true);
  });

  it('has a tool for each symbol, attachment point and hydrogen mark a ChemDraw file can hold', () => {
    const cdx = readFileSync(join(__dirname, '..', 'src', 'io', 'cdx.ts'), 'utf8');
    const values = (prop: string) => [...cdx.slice(cdx.indexOf(`  ${prop}: {`)).split('list(')[1].split(')')[0].matchAll(/'(\w+)'/g)].map((m) => m[1]);
    const kinds = values('ExternalConnectionType'), symbols = values('SymbolType');
    expect(kinds.length).toBe(5);
    expect(symbols.length).toBeGreaterThan(12);
    // (a diamond is the numbered one; Unspecified is drawn as one)
    for (const k of kinds) expect(tools.some((t) => t.kind === 'attach' && t.attach === (k === 'Unspecified' || k === 'Diamond' ? 'Numbered' : k)), k).toBe(true);
    // (chiral flags are Chemistry ▸ Chiral Flag's; the daggers are text)
    const text: Record<string, string> = { Dagger: '†', DoubleDagger: '‡' };
    for (const k of symbols) {
      if (k === 'LonePairBar') continue; // a lone pair's "Drawn as" choice in the Side Panel
      if (['Racemic', 'Absolute', 'Relative'].includes(k)) continue;
      expect(tools.some((t) => (text[k] ? t.kind === 'mark' && t.text === text[k] : t.kind === 'symbol' && t.symbol === k)), k).toBe(true);
    }
    for (const m of ['dot', 'dash']) expect(tools.some((t) => t.kind === 'hdot' && t.mark === m), m).toBe(true);
  });

  it('has a tool for each bracket, whole and by halves', () => {
    for (const bracket of ['square', 'round', 'curly']) for (const form of [undefined, 'left', 'right'])
      expect(tools.some((t) => t.kind === 'bracket' && t.bracket === bracket && t.form === form), `${bracket} ${form}`).toBe(true);
  });
});
