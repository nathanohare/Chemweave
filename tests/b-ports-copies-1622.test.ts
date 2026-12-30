// @vitest-environment jsdom
//
// Room for boxes drawn round structures in a scheme, chiral flags stuck to nothing, elbow connectors, connection points that
// meet, and what a paste and a search say. The structures are ethane, 2-butanol and pyridine. The functions of main.ts are
// taken from its source and run with what they use passed in.

import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import ts from 'typescript';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { addChiralFlag, isChiralFlag } from '../src/chem/chiral-flag';
import { plainMeasure, reactionSteps, schemeItems } from '../src/chem/reaction';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { shapesRound } from '../src/chem/scheme-shapes';
import { Deck } from '../src/deck/deck';
import type { Selection } from '../src/editor/arrange';
import { Editor } from '../src/editor/editor';
import { cdxmlDrawing, insertDrawing, pastedElementListNote } from '../src/io/clipboard';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData } from '../src/io/pptx-write';
import { copiedDrawing } from '../src/io/extract-drawing';
import { Doc, type Arrow, type Shape } from '../src/model';
import { arrowMid, elbowRoute, gluePoint, polylineLength, portNear } from '../src/objects';
import { Renderer } from '../src/render/renderer';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

const LINE = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');

beforeAll(() => {
  window.requestAnimationFrame = () => 0;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  HTMLDialogElement.prototype.show ??= function () { this.open = true; };
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; this.dispatchEvent(new Event('close')); };
  Element.prototype.scrollIntoView ??= function () {};
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 6, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : k === 'canvas' ? document.createElement('canvas') : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
});

/** Ethane to ethane, with a box round each, `wide` past it each way, and a name in the second box. */
function boxed(wide = 25): { doc: Doc; a: number; p: number; r: number; boxes: number[]; name: number } {
  const doc = new Doc(), out = { doc, a: 0, p: 0, r: 0, boxes: [] as number[], name: 0 };
  doc.edit('build', () => {
    const a = doc.addAtom(0, 0), b = doc.addAtom(14.4, 0), p = doc.addAtom(180, 0), q = doc.addAtom(194.4, 0);
    doc.addBond(a.id, b.id); doc.addBond(p.id, q.id);
    out.a = a.id; out.p = p.id;
    out.r = doc.addArrow({ ...LINE, tail: { x: 45, y: 0 }, head: { x: 145, y: 0 } } as Omit<Arrow, 'id'>).id;
    out.boxes = [doc.addShape({ kind: 'rect', x1: -wide, y1: -30, x2: 14.4 + wide, y2: 30 }).id, doc.addShape({ kind: 'rect', x1: 180 - wide, y1: -30, x2: 194.4 + wide, y2: 30 }).id];
    out.name = doc.addCaption({ x: 164, y: 24, runs: [{ text: 'our favorite' }], justify: 'left' }).id;
  });
  return out;
}

describe('a box drawn round a structure in a scheme that is tidied', () => {
  for (const [what, tidy] of [
    ['Clean Up Reaction', (d: Doc) => { const m = plainMeasure(d), plan = planCleanUp(d, m); if (plan) applySchemePlan(d, m, plan); }],
    ['Arrange Scheme', (d: Doc) => { const m = plainMeasure(d), plan = planArrange(d, m, { atoms: new Set(d.atoms.keys()), arrows: new Set(d.arrows.keys()), captions: new Set(d.captions.keys()), shapes: new Set(d.shapes.keys()) }, { kind: 'line' }); if (plan) applyArrange(d, m, plan); }],
  ] as const) for (const wide of [25, 30]) it(`${what} keeps the arrow and boxes ${wide} wider than the structures clear of one another`, () => {
    const { doc, boxes } = boxed(wide);
    tidy(doc);
    const [l, r] = boxes.map((id) => doc.shapes.get(id)!), arrow = [...doc.arrows.values()][0];
    expect(arrow.tail.x).toBeGreaterThan(l.x2);
    expect(arrow.head.x).toBeLessThan(r.x1);
    // (still read as the step, so what is said of the reaction names them)
    const roles = reactionSteps(doc, schemeItems(doc, plainMeasure(doc))).map((s) => [s.roles.reactants.length, s.roles.products.length]);
    expect(roles).toEqual([[1, 1]]);
    // (done again, nothing moves)
    const was = [arrow.tail.x, arrow.head.x, r.x1];
    tidy(doc);
    const again = [...doc.arrows.values()][0];
    expect([again.tail.x, again.head.x, doc.shapes.get(boxes[1])!.x1].map((x) => Math.round(x * 10))).toEqual(was.map((x) => Math.round(x * 10)));
  });
});

describe('structures in uneven or very wide boxes in a scheme that is arranged', () => {
  const all = (d: Doc) => ({ atoms: new Set(d.atoms.keys()), arrows: new Set(d.arrows.keys()), captions: new Set(d.captions.keys()), shapes: new Set(d.shapes.keys()) });
  it('line up by the structures, and stay the arrow\'s own', () => {
    for (const [wide, low] of [[25, 45], [45, 30]]) for (const how of ['clean', 'arrange']) {
      const { doc, a, p, boxes } = boxed(wide), m = plainMeasure(doc);
      doc.edit('lower', () => { doc.updateShape(boxes[1], { y2: low }); });
      if (how === 'clean') applySchemePlan(doc, m, planCleanUp(doc, m)!); else applyArrange(doc, m, planArrange(doc, m, all(doc), { kind: 'line' })!);
      expect(doc.atoms.get(a)!.y).toBeCloseTo(doc.atoms.get(p)!.y, 1);
      expect([...doc.arrows.values()][0].tail.y).toBeCloseTo(doc.atoms.get(p)!.y, 1);
      expect(reactionSteps(doc, schemeItems(doc, m)).map((s) => [s.roles.reactants.length, s.roles.products.length]), `${wide} ${how}`).toEqual([[1, 1]]);
    }
  });
});

describe('a box round a structure that a tidied scheme leaves room for', () => {
  const all = (d: Doc) => ({ atoms: new Set(d.atoms.keys()), arrows: new Set(d.arrows.keys()), captions: new Set(d.captions.keys()), shapes: new Set(d.shapes.keys()) });
  const ethane = (d: Doc, x: number, y: number, side: number, up = side, tall = 0): void => {
    const a = d.addAtom(x, y - tall / 2), b = d.addAtom(x + (tall ? 0 : 14.4), y + tall / 2);
    d.addBond(a.id, b.id);
    if (side) d.addShape({ kind: 'rect', x1: x - side, y1: y - tall / 2 - up, x2: x + (tall ? 0 : 14.4) + side, y2: y + tall / 2 + up });
  };
  const steps = (d: Doc) => reactionSteps(d, schemeItems(d, plainMeasure(d))).map((s) => [s.roles.reactants.length, s.roles.above.length + s.roles.below.length, s.roles.products.length]);
  const clean = (d: Doc) => { const m = plainMeasure(d), plan = planCleanUp(d, m); if (plan) applySchemePlan(d, m, plan); };
  it('keeps the structures of a diagonal arrow its own', () => {
    for (const wide of [20, 25, 30, 60]) {
      const doc = new Doc();
      doc.edit('build', () => { ethane(doc, 0, 0, wide); ethane(doc, 130, 130, wide); doc.addArrow({ ...LINE, tail: { x: 38, y: 32 }, head: { x: 106, y: 100 } } as Omit<Arrow, 'id'>); });
      expect(steps(doc), `${wide} before`).toEqual([[1, 0, 1]]);
      clean(doc);
      expect(steps(doc), `${wide}`).toEqual([[1, 0, 1]]);
      // (the same without the roles stored with the arrow)
      doc.bulk(() => { for (const r of doc.arrows.values()) doc.updateArrow(r.id, { step: undefined }); });
      expect(steps(doc), `${wide} read again`).toEqual([[1, 0, 1]]);
    }
  });
  it('keeps a boxed structure over or under the arrow one of its conditions, however often it is tidied', () => {
    for (const low of [5, 15, 20]) for (const side of [1, -1]) for (const n of low > 5 ? [1] : [1, 2]) {
      const doc = new Doc();
      doc.edit('build', () => { ethane(doc, 0, 0, 0); ethane(doc, 180, 0, 0); ethane(doc, 88, -21 * side, low); if (n > 1) ethane(doc, 88, -38 * side, 0); doc.addArrow({ ...LINE, tail: { x: 30, y: 0 }, head: { x: 165, y: 0 } } as Omit<Arrow, 'id'>); });
      expect(steps(doc), `${low} before`).toEqual([[1, n, 1]]);
      for (let k = 0; k < 3; k++) { clean(doc); expect(steps(doc), `${low} ${side} time ${k + 1}`).toEqual([[1, n, 1]]); }
    }
  });
  it('leaves the rows of Arrange Scheme near enough that each goes on from the one above', () => {
    for (const up of [20, 31, 50]) {
      const doc = new Doc(), m = plainMeasure(doc);
      doc.edit('build', () => { for (let k = 0; k < 3; k++) { ethane(doc, 150 * k, 0, 10, up, 14.4); if (k) doc.addArrow({ ...LINE, tail: { x: 150 * k - 125, y: 0 }, head: { x: 150 * k - 25, y: 0 } } as Omit<Arrow, 'id'>); } });
      expect(steps(doc)).toEqual([[1, 0, 1], [1, 0, 1]]);
      applyArrange(doc, m, planArrange(doc, m, all(doc), { kind: 'rows', perRow: 1 })!);
      doc.bulk(() => { for (const r of doc.arrows.values()) doc.updateArrow(r.id, { step: undefined }); });
      expect(steps(doc), `${up}`).toEqual([[1, 0, 1], [1, 0, 1]]);
    }
  });
  it('keeps every step of a cycle and of a scheme down the page', () => {
    for (const kind of ['cycle', 'down'] as const) {
      const doc = new Doc(), m = plainMeasure(doc);
      doc.edit('build', () => { for (let k = 0; k < 4; k++) { ethane(doc, 150 * k, 0, 40); if (k) doc.addArrow({ ...LINE, tail: { x: 150 * k - 90, y: 0 }, head: { x: 150 * k - 45, y: 0 } } as Omit<Arrow, 'id'>); } });
      applyArrange(doc, m, planArrange(doc, m, all(doc), { kind })!);
      expect(steps(doc).filter((s) => s[0] === 1 && s[2] === 1).length, kind).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('a name written inside a box round a structure', () => {
  it('goes where the box goes', () => {
    const { doc, boxes, name } = boxed(), gap = (): number => doc.captions.get(name)!.x - doc.shapes.get(boxes[1])!.x1;
    const was = gap(), at = doc.shapes.get(boxes[1])!.x1, m = plainMeasure(doc);
    applySchemePlan(doc, m, planCleanUp(doc, m)!);
    expect(Math.abs(doc.shapes.get(boxes[1])!.x1 - at)).toBeGreaterThan(1);
    expect(gap()).toBeCloseTo(was, 5);
  });
});

describe('an elbow connector\'s middle', () => {
  it('is on its line, so a box it goes round is still the structure\'s own', () => {
    const doc = new Doc();
    doc.edit('build', () => {
      doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(14.4, 0).id);
      doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 24, y2: 10 });
      // (from left of the box to right of it, by way of underneath)
      const s = doc.addShape({ kind: 'rect', x1: -60, y1: -20, x2: -40, y2: 0 }), t = doc.addShape({ kind: 'rect', x1: 54, y1: 0, x2: 74, y2: 20 });
      doc.addArrow({ ...LINE, elbow: true, tail: gluePoint(s, 2), head: gluePoint(t, 2), from: { shape: s.id, port: 2 }, to: { shape: t.id, port: 2 } } as Omit<Arrow, 'id'>);
    });
    const r = [...doc.arrows.values()][0], mid = arrowMid(r), route = elbowRoute(r);
    // half way along the route, on one of its legs
    const k = route.findIndex((p, i) => i > 0 && Math.abs(Math.hypot(mid.x - route[i - 1].x, mid.y - route[i - 1].y) + Math.hypot(mid.x - p.x, mid.y - p.y) - Math.hypot(p.x - route[i - 1].x, p.y - route[i - 1].y)) < 1e-6);
    expect(k).toBeGreaterThan(0);
    expect(polylineLength([...route.slice(0, k), mid])).toBeCloseTo(polylineLength(route) / 2, 6);
    expect([...shapesRound(doc, schemeItems(doc, plainMeasure(doc))).values()].flat()).toHaveLength(1);
  });
});

describe('a chiral flag drawn beside a structure and stuck to nothing', () => {
  const NONE = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
  function flagged(): { doc: Doc; ed: Editor; ids: number[]; flag: number } {
    const doc = new Doc(), ids: number[] = [];
    let flag = 0;
    doc.edit('build', () => {
      const [a, b, c, d, o] = [[100, 100], [112, 107], [124, 100], [136, 107], [112, 121]].map(([x, y], i) => doc.addAtom(x, y, i === 4 ? 8 : 6).id);
      ids.push(a, b, c, d, o);
      doc.addBond(a, b); doc.addBond(b, c); doc.addBond(c, d); doc.addBond(b, o, 1, 'wedge');
      flag = addChiralFlag(doc, ids, 'Absolute')!;
    });
    // (as a drawing opened with it loose: an edit would stick it)
    doc.bulk(() => { doc.updateShape(flag, { pin: undefined }); });
    const canvas = document.createElement('canvas');
    const ed = new Editor(doc, new Renderer(canvas, document.createElement('canvas')), document.createElement('div'));
    return { doc, ed, ids, flag };
  }
  it('goes with the whole structure in Copy, Cut and Delete, and stays when a part goes', () => {
    const { doc, ed, ids, flag } = flagged(), all = { ...NONE(), atoms: new Set(ids), bonds: new Set(doc.bonds.keys()) };
    expect(isChiralFlag(doc.shapes.get(flag)!) && !doc.shapes.get(flag)!.pin).toBe(true);
    expect([...ed.copyTargets(all).shapes]).toEqual([flag]);
    expect(ed.copyTargets({ ...NONE(), atoms: new Set(ids.slice(0, 3)) }).shapes.size).toBe(0);
    ed.sel = { ...NONE(), atoms: new Set([ids[3]]) };
    ed.deleteSelection();
    expect(doc.shapes.has(flag)).toBe(true);
    ed.sel = { ...NONE(), atoms: new Set(ids.filter((id) => doc.atoms.has(id))), bonds: new Set(doc.bonds.keys()) };
    expect([...ed.cutTargets().took.shapes]).toEqual([flag]);
    ed.deleteSelection();
    expect([doc.atoms.size, doc.shapes.size]).toEqual([0, 0]);
    doc.undo();
    expect(doc.shapes.has(flag)).toBe(true);
  });
  it('is the copy\'s own when the copy is put over the original, as Ctrl+drag does', () => {
    const { doc, ids, flag } = flagged(), old = new Set(ids);
    const part = copiedDrawing(doc, { ...NONE(), atoms: new Set(ids), bonds: new Set(doc.bonds.keys()), shapes: new Set([flag]) }), pb = part.bounds()!;
    insertDrawing(doc, part, { x: (pb.x1 + pb.x2) / 2, y: (pb.y1 + pb.y2) / 2 }, 'Copy');
    const copy = [...doc.shapes.values()].find((s) => isChiralFlag(s) && s.id !== flag)!;
    expect(copy.pin?.ref.some((id) => old.has(id))).toBe(false);
  });
  it('is not taken from a structure beside it that stays', () => {
    const { doc, ed, ids, flag } = flagged();
    let far: number[] = [];
    doc.edit('more', () => { const a = doc.addAtom(100, 300), b = doc.addAtom(114, 300); doc.addBond(a.id, b.id); far = [a.id, b.id]; });
    ed.sel = { ...NONE(), atoms: new Set(far) };
    ed.deleteSelection();
    expect(doc.shapes.has(flag)).toBe(true);
    expect(ids.every((id) => doc.atoms.has(id))).toBe(true);
  });
});

describe('a ChemDraw structure pasted in the Energy Diagram window', () => {
  it('says how its element list was read', async () => {
    const at = main.indexOf('const structureHooksIn = '), code = main.slice(at, main.indexOf('\n});\n', at) + 5), said: string[] = [];
    // (ethane with an element list for one atom, CDXML as Revvity documents it: n NodeType="ElementList")
    const doc = cdxmlDrawing('<?xml version="1.0"?><CDXML><page><fragment id="1"><n id="2" p="10 10"/><n id="3" p="24 10" NodeType="ElementList" ElementList="7 8"><t p="24 10"><s>[N,O]</s></t></n><b B="2" E="3"/></fragment></page></CDXML>');
    const deps: Record<string, unknown> = { topModalWindow: () => null, nativeClipboard: false, readWebMenu: async () => ({ kind: 'drawing', doc }), isEmpty: (d: Doc) => !d.atoms.size, fitPasted: () => {}, pastedElementListNote, noteOnTop: (t: string) => { said.push(t); } };
    const hooks = new Function(...Object.keys(deps), `${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}; return structureHooksIn(() => ({}));`)(...Object.values(deps)) as { paste(): Promise<{ atoms: unknown[] }> };
    expect((await hooks.paste()).atoms).toHaveLength(2);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/element list/i);
  });
});

describe('a table removed from the Knowledge Base during a structure search', () => {
  it('looks for the structure in a table imported in another window meanwhile', async () => {
    const table = (id: string, title: string): object => ({ id, title, about: '', columns: [{ key: 'name', label: 'Name' }, { key: 'smiles', label: 'SMILES' }], rows: [{ name: 'pyridine', smiles: 'c1ccncc1' }], sources: [], personal: true });
    const asked: (readonly string[])[] = [];
    let kept = [table('user-1', 'Mine')];
    const host: KnowledgeBaseHost = {
      flash: () => {}, readImported: async () => JSON.stringify(kept), writeImported: async (t: string) => { kept = JSON.parse(t) as object[]; }, pickTable: async () => null, copyText: async () => {}, openUrl: () => {},
      canonical: async (s: string) => s, contains: async (_q: string, all: readonly string[]) => { asked.push(all); return []; },
    } as KnowledgeBaseHost;
    const kb = new KnowledgeBaseWindow(host), wait = async (ok: () => boolean): Promise<void> => { for (let i = 0; i < 500 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); };
    await kb.open('c1ccncc1');
    const count = (title: string): string | undefined => [...document.querySelectorAll('.kb-tab')].find((b) => b.firstChild!.textContent === title)?.lastChild!.textContent ?? undefined;
    await wait(() => count('Mine') === '1' && asked.length === 1);
    [...document.querySelectorAll<HTMLElement>('.kb-tab')].find((b) => b.firstChild!.textContent === 'Mine')!.click();
    kept = [...kept, table('user-2', 'Theirs'), { ...table('user-3', 'Others'), rows: [{ name: 'a long pyridine', smiles: 'CCCCCCCCCCCCCCCCCCCCCCCCCc1ccncc1' }] }];
    [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Remove Table…')!.click();
    await wait(() => !!document.querySelector('dialog:not(.kb-window) button'));
    [...document.querySelectorAll<HTMLElement>('dialog:not(.kb-window) button')].find((b) => b.textContent === 'Remove')!.click();
    await wait(() => asked.length > 1);
    // (no source needed: a made-up row put in the table, only looked up again as typed here)
    expect(asked[1]).toContain('CCCCCCCCCCCCCCCCCCCCCCCCCc1ccncc1');
    kb.close();
  }, 30000);
});

describe('two shapes whose connection points meet but for rounding', () => {
  it('stick a connector to the one in front', () => {
    const front = { id: 2, kind: 'rect', x1: 0, y1: 0, x2: 20, y2: 20 } as Shape, back = { id: 1, kind: 'rect', x1: 20.000000001, y1: 0, x2: 40, y2: 20 } as Shape;
    expect(portNear([front, back], { x: 22, y: 10 }, 9)?.shape).toBe(2);
    // (nearer by more than that, the one behind)
    expect(portNear([front, { ...back, x1: 20.5 } as Shape], { x: 22, y: 10 }, 9)?.shape).toBe(1);
  });
});

describe('a slide saved before elbow connectors followed their shapes\' turns', () => {
  it('opens with the connector\'s ends where they were', async () => {
    // a square turned a quarter clockwise, its top side facing right, and an elbow from that side
    const saved = async (rot: number): Promise<Record<string, Uint8Array>> => {
      const doc = new Doc();
      doc.bulk(() => {
        const s = doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 140, y2: 140, ...(rot ? { rot } : {}) });
        doc.addArrow({ ...LINE, elbow: true, tail: { x: 140, y: 120 }, head: { x: 220, y: 180 }, from: { shape: s.id, port: 0 } } as Omit<Arrow, 'id'>);
      });
      const data: DeckData = { size: { w: 960, h: 540 }, master: Deck.design(new Doc(), { w: 960, h: 540 }).master, slides: [{ id: 1, layout: 'blank', doc, notes: '' }] };
      return unzipSync(await writePptx(data, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } }));
    };
    // (the old file: the turned shape, with the connector as written when its line left it as if it were upright, and no turn kept)
    const at = 'ppt/slides/slide1.xml', line = /<p:(cxnSp|sp)><p:nv(?:Cxn)?SpPr><p:cNvPr id="3".*?<\/p:\1>/s;
    const parts = await saved(90), was = await saved(0), old = line.exec(strFromU8(was[at]))![0], now = strFromU8(parts[at]);
    const tag = `ppt/tags/${/Id="rId3"[^>]*Target="\.\.\/tags\/([^"]+)"/.exec(strFromU8(was['ppt/slides/_rels/slide1.xml.rels']))![1]}`;
    expect(old).not.toBe(line.exec(now)![0]);
    expect(strFromU8(was[tag])).not.toBe(strFromU8(parts[tag]));
    parts[tag] = was[tag];
    parts[at] = strToU8(now.replace(line, () => old));
    const back = readPptx(zipSync(parts)).slides[0].contents.arrows[0];
    expect([back.tail.x, back.tail.y, back.head.x, back.head.y].map(Math.round)).toEqual([140, 120, 220, 180]);
  });
});
