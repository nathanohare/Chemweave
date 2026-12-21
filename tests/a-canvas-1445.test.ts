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
  vi.useRealTimers();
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
    // (a change is open from its read until its write is done; two open at once can write over each other)
    let open = 0, overlapped = false;
    const flashes: string[] = [];
    const host: KnowledgeBaseHost = {
      flash: (msg) => { flashes.push(msg); },
      readImported: async () => { if (++open > 1) overlapped = true; const got = kept; await tick(5); return got; },
      writeImported: async (json) => { await tick(5); kept = json; open--; },
      pickTable: async () => null,
      copyText: async () => {},
      openUrl: () => {},
      canonical: async () => null,
      layout: { get: () => undefined, set: () => {} },
    };
    return { host, flashes, overlapped: () => overlapped, kept: () => (kept ? (JSON.parse(kept) as KbTable[]).map((t) => t.id).sort() : []) };
  };
  /** A browser lock shared by every window, as Web Locks is: a request waits until the one before has finished. */
  const queuingLocks = () => {
    const asked: string[] = [];
    let last: Promise<unknown> = Promise.resolve();
    const request = (name: string, job: () => Promise<unknown>) => {
      asked.push(name);
      const mine = last.then(() => job());
      last = mine.catch(() => {});
      return mine;
    };
    return { asked, locks: { request } };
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

  it('keeps both, from two Knowledge Base views in one window over one kept list', async () => {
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
    const lock = queuingLocks();
    vi.stubGlobal('navigator', { ...navigator, locks: lock.locks });
    const kb = new KnowledgeBaseWindow(store.host) as unknown as Saver;
    await Promise.all([kb.saveImported((kept) => [...kept, table('user-a')]), kb.saveImported((kept) => [...kept, table('user-b')])]);
    expect(lock.asked).toEqual(['chemweave-kb-imported', 'chemweave-kb-imported']);
    expect(store.overlapped()).toBe(false);
    expect(store.kept()).toEqual(['user-a', 'user-b']);
  });

  /** Two windows: two copies of the Knowledge Base code, each with its own chain of saves, over one kept list. */
  const twoWindows = async () => {
    vi.resetModules();
    const one = (await import('../src/ui/knowledge-base')).KnowledgeBaseWindow;
    vi.resetModules();
    const two = (await import('../src/ui/knowledge-base')).KnowledgeBaseWindow;
    expect(one).not.toBe(two);
    return [one, two] as const;
  };

  it('keeps both, from two windows that share the browser lock', async () => {
    const store = slowStore();
    const lock = queuingLocks();
    vi.stubGlobal('navigator', { ...navigator, locks: lock.locks });
    const [One, Two] = await twoWindows();
    const one = new One(store.host) as unknown as Saver, two = new Two(store.host) as unknown as Saver;
    const got = await Promise.all([one.saveImported((kept) => [...kept, table('user-a')]), two.saveImported((kept) => [...kept, table('user-b')])]);
    expect(got).toEqual([true, true]);
    expect(store.overlapped()).toBe(false);
    expect(store.kept()).toEqual(['user-a', 'user-b']);
  });

  it('two windows with no browser lock do overlap (so the test above can fail)', async () => {
    const store = slowStore();
    vi.stubGlobal('navigator', { ...navigator, locks: undefined });
    const [One, Two] = await twoWindows();
    const one = new One(store.host) as unknown as Saver, two = new Two(store.host) as unknown as Saver;
    await Promise.all([one.saveImported((kept) => [...kept, table('user-a')]), two.saveImported((kept) => [...kept, table('user-b')])]);
    expect(store.overlapped()).toBe(true);
  });

  it('goes ahead without the lock when the browser refuses it', async () => {
    const store = slowStore();
    vi.stubGlobal('navigator', { ...navigator, locks: { request: () => Promise.reject(new Error('SecurityError')) } });
    const kb = new KnowledgeBaseWindow(store.host) as unknown as Saver;
    expect(await kb.saveImported((kept) => [...kept, table('user-a')])).toBe(true);
    expect(store.kept()).toEqual(['user-a']);
  });

  it('goes ahead without the lock when asking for it throws at once', async () => {
    const store = slowStore();
    vi.stubGlobal('navigator', { ...navigator, locks: { request: () => { throw new TypeError('locks not available'); } } });
    const kb = new KnowledgeBaseWindow(store.host) as unknown as Saver;
    expect(await kb.saveImported((kept) => [...kept, table('user-a')])).toBe(true);
    expect(store.kept()).toEqual(['user-a']);
  });

  it('gives a save that failed under the lock back once, without saving it again', async () => {
    const store = slowStore();
    vi.stubGlobal('navigator', { ...navigator, locks: queuingLocks().locks });
    let writes = 0;
    const host = { ...store.host, writeImported: async () => { writes++; throw new Error('disk full'); } };
    const kb = new KnowledgeBaseWindow(host) as unknown as Saver;
    await expect(kb.saveImported((kept) => [...kept, table('user-a')])).rejects.toThrow('disk full');
    expect(writes).toBe(1);
  });

  it('lets later saves go ahead when the kept list never answers, and says the change was not saved', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = slowStore();
    vi.stubGlobal('navigator', { ...navigator, locks: queuingLocks().locks });
    let stuck = true;
    const host = { ...store.host, readImported: () => (stuck ? (stuck = false, new Promise<string | null>(() => {})) : store.host.readImported()) };
    const kb = new KnowledgeBaseWindow(host) as unknown as Saver;
    const first = kb.saveImported((kept) => [...kept, table('user-a')]);
    const second = kb.saveImported((kept) => [...kept, table('user-b')]);
    await vi.advanceTimersByTimeAsync(16000);
    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(store.kept()).toEqual(['user-b']);
    expect(store.flashes.some((m) => /couldn't be saved/.test(m))).toBe(true);
  });

  it('says a write that takes long is still being saved, waits for it, and saves the next change after it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = slowStore();
    vi.stubGlobal('navigator', { ...navigator, locks: queuingLocks().locks });
    let finish = () => {};
    let first = true;
    const host = {
      ...store.host,
      writeImported: async (json: string) => {
        if (first) { first = false; await new Promise<void>((r) => { finish = r; }); }
        await store.host.writeImported(json);
      },
    };
    const kb = new KnowledgeBaseWindow(host) as unknown as Saver;
    const done: string[] = [];
    const a = kb.saveImported((kept) => [...kept, table('user-a')]).then((ok) => { done.push('a'); return ok; });
    const b = kb.saveImported((kept) => [...kept, table('user-b')]).then((ok) => { done.push('b'); return ok; });
    await vi.advanceTimersByTimeAsync(40000);
    expect(done).toEqual([]);
    expect(store.flashes).toHaveLength(1);
    expect(store.flashes[0]).toMatch(/still being saved/);
    // (a change asked for while it is still going says so at once, rather than wait without a word)
    const c = kb.saveImported((kept) => [...kept, table('user-c')]);
    expect(store.flashes).toHaveLength(2);
    expect(store.flashes[1]).toMatch(/still being saved/);
    finish();
    await vi.advanceTimersByTimeAsync(100);
    expect(await Promise.all([a, b, c])).toEqual([true, true, true]);
    expect(store.overlapped()).toBe(false);
    expect(store.kept()).toEqual(['user-a', 'user-b', 'user-c']);
    // (once it is done, a change says nothing about waiting)
    const d = kb.saveImported((kept) => kept.filter((t) => t.id !== 'user-a'));
    await vi.advanceTimersByTimeAsync(100);
    expect(await d).toBe(true);
    expect(store.flashes).toHaveLength(2);
  });

  it.each(['kept', 'failed'])('says only that the change was not saved when the copy of a damaged file is %s after the wait is over', async (how) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = slowStore();
    let writes = 0;
    const host: KnowledgeBaseHost = {
      ...store.host,
      readImported: async () => '[{"id":"user-a"',
      keepDamaged: async () => { await tick(20000); if (how === 'failed') throw new Error('disk full'); return 'kb/imported-tables.damaged.json'; },
      writeImported: async () => { writes++; },
    };
    const kb = new KnowledgeBaseWindow(host) as unknown as Saver;
    const save = kb.saveImported((kept) => [...kept, table('user-b')]);
    await vi.advanceTimersByTimeAsync(25000);
    expect(await save).toBe(false);
    expect(writes).toBe(0);
    expect(store.flashes).toHaveLength(1);
    expect(store.flashes[0]).toMatch(/the change was not saved/);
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
