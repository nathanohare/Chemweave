// @vitest-environment jsdom
//
// Batch 1445: Canvas editor, diagrams and schemes (low findings). Two imports into the Knowledge Base
// saved at the same time both stay kept; a template's preview at a full atom is drawn, into a context
// that records the lines, without the bond ends that placing it leaves out. Tables and drawings are
// built here.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import { parseUserTable, type KbTable } from '../src/kb/tables';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { templateBondEndsLeftOut, templateById, templatePoints, type Placement } from '../src/chem/templates';
import type { Vec } from '../src/geom';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ Knowledge Base imports

describe('two Knowledge Base imports saved at the same time', () => {
  /** A kept list read and written with a wait each way, as a file on disk is. */
  const slowStore = () => {
    let kept: string | null = null;
    const host: KnowledgeBaseHost = {
      flash: () => {},
      readImported: async () => { const got = kept; await tick(5); return got; },
      writeImported: async (json) => { await tick(5); kept = json; },
      pickTable: async () => null,
      copyText: async () => {},
      openUrl: () => {},
      canonical: async () => null,
      layout: { get: () => undefined, set: () => {} },
    };
    return { host, kept: () => (kept ? (JSON.parse(kept) as KbTable[]).map((t) => t.id).sort() : []) };
  };
  type Saver = { saveImported(change: (kept: KbTable[]) => KbTable[]): Promise<boolean> };
  const table = (id: string) => parseUserTable('Solvent\tbp\nwater\t100', id, id)!;

  it('keeps both, in one window', async () => {
    const store = slowStore();
    const kb = new KnowledgeBaseWindow(store.host) as unknown as Saver;
    const a = table('user-a'), b = table('user-b');
    const [okA, okB] = await Promise.all([
      kb.saveImported((kept) => [...kept, a]),
      kb.saveImported((kept) => [...kept, b]),
    ]);
    expect([okA, okB]).toEqual([true, true]);
    expect(store.kept()).toEqual(['user-a', 'user-b']);
  });

  it('keeps both, from two Knowledge Base windows over one kept list', async () => {
    const store = slowStore();
    const one = new KnowledgeBaseWindow(store.host) as unknown as Saver;
    const two = new KnowledgeBaseWindow(store.host) as unknown as Saver;
    await Promise.all([
      one.saveImported((kept) => [...kept, table('user-a')]),
      two.saveImported((kept) => [...kept, table('user-b')]),
    ]);
    expect(store.kept()).toEqual(['user-a', 'user-b']);
  });

  it('takes the browser lock for imported tables where the browser has locks, so other windows wait their turn', async () => {
    const store = slowStore();
    const asked: string[] = [];
    let held = false, overlapped = false;
    vi.stubGlobal('navigator', { ...navigator, locks: { request: async (name: string, job: () => Promise<unknown>) => {
      asked.push(name);
      if (held) overlapped = true;
      held = true;
      try { return await job(); } finally { held = false; }
    } } });
    const kb = new KnowledgeBaseWindow(store.host) as unknown as Saver;
    await Promise.all([kb.saveImported((kept) => [...kept, table('user-a')]), kb.saveImported((kept) => [...kept, table('user-b')])]);
    expect(asked).toEqual(['chemweave-kb-imported', 'chemweave-kb-imported']);
    expect(overlapped).toBe(false);
    expect(store.kept()).toEqual(['user-a', 'user-b']);
  });

  it('goes on saving after a save that failed', async () => {
    const store = slowStore();
    let fail = true;
    const host = { ...store.host, writeImported: async (json: string) => { if (fail) { fail = false; throw new Error('disk full'); } await store.host.writeImported(json); } };
    const kb = new KnowledgeBaseWindow(host) as unknown as Saver;
    const first = kb.saveImported((kept) => [...kept, table('user-a')]);
    const second = kb.saveImported((kept) => [...kept, table('user-b')]);
    await expect(first).rejects.toThrow('disk full');
    expect(await second).toBe(true);
    expect(store.kept()).toEqual(['user-b']);
  });
});

// ------------------------------------------------------------------ template previews

describe('a template\'s preview at a full atom', () => {
  /** An editor on a canvas whose lines are recorded, with the sawhorse tool pressed (with Alt) on atom `on`. */
  const pressSawhorse = (doc: Doc, on: Vec) => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const lines: [Vec, Vec][] = [];
    let at: Vec = { x: 0, y: 0 };
    const context = {
      beginPath: () => {}, closePath: () => {}, stroke: () => {}, fill: () => {}, save: () => {}, restore: () => {}, setLineDash: () => {},
      arc: () => {}, fillText: () => {}, fillRect: () => {}, strokeRect: () => {}, rect: () => {},
      moveTo: (x: number, y: number) => { at = { x, y }; },
      lineTo: (x: number, y: number) => { lines.push([at, { x, y }]); at = { x, y }; },
      measureText: (text: string) => ({ width: text.length * 6 }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
    const holder = document.createElement('div');
    holder.append(scene, overlay);
    document.body.append(holder);
    overlay.setPointerCapture = () => {};
    const renderer = new Renderer(scene, overlay);
    const editor = new Editor(doc, renderer, holder);
    // (with Alt, the sawhorse's join atom goes on the atom itself, not on a new bond from it)
    editor.setTool('tpl-sawhorse-staggered');
    const pos = renderer.toScreen(on);
    overlay.dispatchEvent(new PointerEvent('pointerdown', { clientX: pos.x, clientY: pos.y, pointerType: 'mouse', bubbles: true, buttons: 1, altKey: true }));
    const inner = editor as unknown as { drag: { tpl?: { choices: { pl: Placement }[]; index: number } } | null; drawPreview(ctx: CanvasRenderingContext2D, d: object): void };
    expect(inner.drag).not.toBeNull();
    lines.length = 0;
    inner.drawPreview(context as unknown as CanvasRenderingContext2D, inner.drag!);
    const pick = inner.drag!.tpl!;
    const pl = pick.choices[pick.index].pl;
    editor.paused = true;
    document.body.replaceChildren();
    return { lines, pl };
  };

  it('is drawn without the bond ends placing it leaves out, as the drawing gets them', () => {
    const t = templateById('sawhorse-staggered')!;
    const lone = (d: Doc) => d.edit('a', () => d.addAtom(200, 200, 6));
    // where the sawhorse's front carbon (template atom 0, bonded to its join atom) lands, put on a lone C
    const first = new Doc();
    const c0 = lone(first);
    const { lines: plain, pl } = pressSawhorse(first, c0);
    expect(plain.length).toBe(t.bonds.length);
    const front = templatePoints(t, pl)[0];

    // a neutral amine N with three bonds is full (Clayden, Greeves & Warren, Organic Chemistry, 2nd ed., 2012,
    // ch. 4): an N with two bonds of its own at the front carbon's place gets the bonds to the join atom and the
    // back carbon, and the sawhorse's two plain bond ends on its front carbon have no room there
    const doc = new Doc();
    const c = lone(doc);
    const L = doc.style.bondLength;
    doc.edit('n', () => {
      const n = doc.addAtom(front.x, front.y, 7);
      const away = { x: front.x - c.x, y: front.y - c.y }, k = L / Math.hypot(away.x, away.y);
      const m1 = doc.addAtom(front.x + away.x * k, front.y + away.y * k + L / 2, 6), m2 = doc.addAtom(front.x + away.x * k, front.y + away.y * k - L / 2, 6);
      doc.addBond(n.id, m1.id); doc.addBond(n.id, m2.id);
    });
    const { lines, pl: placed } = pressSawhorse(doc, c);
    const pts = templatePoints(t, placed);
    expect(Math.hypot(pts[0].x - front.x, pts[0].y - front.y)).toBeLessThan(0.5);
    const out = templateBondEndsLeftOut(doc, t, placed, { existing: new Map([[t.attach, c.id]]), noMerge: false });
    expect(out.size).toBe(2);
    // (each bond one line, as the sawhorse has only single bonds; none to the bond ends left out)
    expect(t.bonds.every(([, , order]) => order === 1)).toBe(true);
    expect(lines.length).toBe(t.bonds.length - out.size);
    const near = (p: Vec, q: Vec) => Math.hypot(p.x - q.x, p.y - q.y) < 0.5;
    for (const k of out) expect(lines.some(([a, b]) => near(a, pts[k]) || near(b, pts[k]))).toBe(false);
  });
});
