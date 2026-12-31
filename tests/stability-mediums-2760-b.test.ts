// @vitest-environment jsdom
//
// Medium faults of the stability review (coordinators #2760), second part: drags, long arrows, big tables, pictures, animations and
// the namer. Every drawing is made here; the time limits are many times what each takes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { simplifyPath } from '../src/arrow-path';
import { StructureNamer } from '../src/chem/namer';
import { NameReader } from '../src/chem/names';
import { Editor } from '../src/editor/editor';
import { openBytesDialog } from '../src/io/files';
import { Doc, type TableData } from '../src/model';
import { buildSteps, planOf } from '../src/morph/clip';
import { resolve } from '../src/morph/mapping';
import { doubleRing, sceneOf } from '../src/morph/scene';
import { textLineBoxes } from '../src/recognise/scheme-extras';
import { Renderer, withMeasure } from '../src/render/renderer';
import { layoutTable } from '../src/table';
import { arialWidth } from '../src/text-metrics';
import { askEnergy } from '../src/ui/energy-dialog';

const seconds = (f: () => unknown): number => { const t = performance.now(); f(); return (performance.now() - t) / 1000; };
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('a second pointer during a drag', () => {
  /** Two atoms, the first being dragged by the mouse (pointer 1), its button still down. */
  const dragging = (captured: boolean) => {
    document.body.innerHTML = '';
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    overlay.setPointerCapture = () => {};
    overlay.hasPointerCapture = () => captured;
    const doc = new Doc(), r = new Renderer(scene, overlay), ed = new Editor(doc, r, host);
    ed.setTool('select');
    const a = doc.edit('Draw', () => { const one = doc.addAtom(100, 100, 6); doc.addBond(one.id, doc.addAtom(114, 100, 6).id); return one.id; });
    const send = (type: string, pointerId: number, x: number, y: number) => {
      const p = r.toScreen({ x, y });
      overlay.dispatchEvent(new PointerEvent(type, { pointerId, clientX: p.x, clientY: p.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true }));
    };
    send('pointerdown', 1, 100, 100);
    for (let x = 105; x <= 140; x += 5) send('pointermove', 1, x, 130);
    return { doc, a, send, was: { x: 100, y: 100 } };
  };
  it('does nothing while the first still holds', () => {
    const { doc, a, send, was } = dragging(true);
    const at = { ...doc.atoms.get(a)! };
    expect(at.x).not.toBe(was.x);
    send('pointerdown', 2, 300, 300);
    send('pointermove', 2, 340, 340);
    send('pointerup', 2, 340, 340);
    expect(doc.atoms.get(a)).toMatchObject({ x: at.x, y: at.y });
    send('pointerup', 1, 140, 130);
    doc.undo();
    expect(doc.atoms.get(a)).toMatchObject(was);
  });
  it('ends a drag whose own end was never told, so Undo takes it back', () => {
    const { doc, a, send, was } = dragging(false);
    send('pointerdown', 2, 300, 300);
    send('pointerup', 2, 300, 300);
    doc.undo();
    expect(doc.atoms.get(a)).toMatchObject(was);
  });
});

describe('an arrow of thousands of curves', () => {
  it('is simplified in a moment', () => {
    const n = 2000, pts = Array.from({ length: 3 * n + 1 }, (_, i) => ({ x: i / 3, y: 40 * Math.sin(i / 900) }));
    let out: { x: number; y: number }[] | null = null;
    expect(seconds(() => { out = simplifyPath(pts, 1); })).toBeLessThan(2);
    expect(out![0]).toEqual(pts[0]);
    expect(out![out!.length - 1]).toEqual(pts[3 * n]);
    expect(out!.length).toBeLessThan(pts.length / 5);
  }, 120_000);
});

describe('a table of hundreds of thousands of empty cells', () => {
  it('has each kind of empty cell laid out once', () => {
    const cols = 60, rows = 200;
    const t = { cols: Array.from({ length: cols }, () => 40), rows: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => ({ runs: r === 3 && c === 5 ? [{ text: 'yield' }] : [] }))), head: 1, lines: 'grid' } as unknown as TableData;
    const lay = layoutTable(t, 10, (s) => s.length * 5);
    expect(new Set(lay.cells.flat().map((c) => c?.lay)).size).toBeLessThanOrEqual(3);
    expect([lay.cells.length, lay.cells[3][5]!.lay === lay.cells[3][6]!.lay, lay.ys.length]).toEqual([rows, false, rows + 1]);
  });
});

describe('moving a slide’s video', () => {
  it('is one step of Undo without the video being written out as text', () => {
    const d = new Doc(), src = `data:video/mp4;base64,${'A'.repeat(1000)}`;
    const id = d.edit('Insert Video', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 10, y2: 10, src: 'data:image/png;base64,AA==', video: { src, start: 'click', once: true } } as never).id);
    const text = vi.spyOn(JSON, 'stringify');
    d.edit('Move', () => d.updateShape(id, { x1: 5, x2: 15 }));
    const whole = text.mock.results.filter((r) => typeof r.value === 'string' && r.value.includes(src)).length;
    text.mockRestore();
    expect(whole).toBe(0);
    // (a step that changes nothing is still no step)
    d.edit('Move', () => { d.updateShape(id, { x1: 6 }); d.updateShape(id, { x1: 5 }); });
    d.undo();
    expect(d.shapes.get(id)).toMatchObject({ x1: 0, x2: 10 });
  });
});

describe('the lines of text in a speckled picture', () => {
  it('are found in a moment', () => {
    let s = 5;
    const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const marks = Array.from({ length: 30_000 }, () => { const x1 = Math.floor(next() * 6000), y1 = Math.floor(next() * 6000); return { x1, y1, x2: x1 + 2, y2: y1 + 2, n: 9 }; });
    let lines = 0;
    expect(seconds(() => { lines = textLineBoxes({ data: new Uint8ClampedArray(4), width: 1, height: 1 }, marks as never).length; })).toBeLessThan(2);
    expect(lines).toBeGreaterThan(1000);
  }, 120_000);
});

describe('Animate Reaction', () => {
  const none = { getContext: () => null } as unknown as HTMLCanvasElement;
  const measured = (f: () => void) => () => withMeasure((t, s) => arialWidth(t, s), f);
  it('finds the ring of a double bond among atoms all bonded to one another', measured(() => {
    const d = new Doc(), n = 16, ids: number[] = [];
    let first = 0;
    d.bulk(() => {
      for (let i = 0; i < n; i++) ids.push(d.addAtom(60 * Math.cos(i), 60 * Math.sin(i), 6).id);
      ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => { const bond = d.addBond(a, b, i === 0 && b === ids[1] ? 2 : 1); if (i === 0 && b === ids[1]) first = (bond as unknown as { id: number }).id; }));
    });
    const sc = sceneOf(d, ids, new Renderer(none, none)), bond = [...sc.bonds].find(([, b]) => b.order === 2)![0];
    expect(first).toBeGreaterThan(0);
    let ring: string[] | null = null;
    expect(seconds(() => { ring = doubleRing(sc, bond); })).toBeLessThan(1);
    expect(ring).toHaveLength(3);
  }), 120_000);
  /** Two alike chains of `n` atoms and a reaction arrow between them. */
  const twoChains = (n: number) => {
    const d = new Doc(), L = 14.4;
    const chain = (x0: number): number[] => { const ids: number[] = []; for (let i = 0; i < n; i++) { ids.push(d.addAtom(x0 + (i % 60) * L * 0.87, Math.floor(i / 60) * 40 + (i % 2) * 7, i % 9 === 4 ? 8 : 6).id); if (i) d.addBond(ids[i - 1], ids[i]); } return ids; };
    let a: number[] = [], b: number[] = [];
    d.bulk(() => { a = chain(0); b = chain(1200); d.addArrow({ tail: { x: 800, y: 260 }, head: { x: 1150, y: 260 }, kind: 'reaction' } as never); });
    const r = new Renderer(none, none);
    return { d, a, b, r, A: sceneOf(d, a, r), B: sceneOf(d, b, r) };
  };
  it('pairs two structures of 800 atoms along their bonds', measured(() => {
    const { a, b, A, B } = twoChains(800);
    let map = new Map<string, string>();
    expect(seconds(() => { map = resolve({}, A, B).nmap; })).toBeLessThan(20);
    expect(a.every((id, i) => map.get(String(id)) === String(b[i]))).toBe(true);
  }), 120_000);
  it('leaves two structures of 1,200 atoms to be paired by hand, and says so', measured(() => {
    const { d, a, b, r, A, B } = twoChains(1200);
    let pairs = -1;
    expect(seconds(() => { pairs = resolve({ pairs: [[String(a[0]), String(b[0])]] }, A, B).nmap.size; })).toBeLessThan(3);
    // (the rest of the chain outward from the pair chosen by hand; coordinators #2939)
    expect(pairs).toBe(1200);
    const steps = buildSteps(d, planOf(d), r) as { large?: boolean }[];
    expect(steps.map((s) => s.large)).toEqual([true]);
  }), 120_000);
});

describe('a namer that never answers', () => {
  /** Workers that start and then say nothing. */
  const silent = (): { type: string }[][] => {
    const made: { type: string }[][] = [];
    vi.stubGlobal('Worker', class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onerror = null;
      posted: { type: string }[] = [];
      constructor() { made.push(this.posted); }
      postMessage(m: { type: string }) { this.posted.push(m); if (m.type === 'init') queueMicrotask(() => this.onmessage?.({ data: { type: 'ready', ms: 1 } })); }
      terminate() {}
    });
    return made;
  };
  it('is given up with the reason, and the next name starts it afresh', async () => {
    vi.useFakeTimers();
    const made = silent(), n = new StructureNamer('py/', 'wheel/');
    let said = '';
    void n.propose({ atoms: [], bonds: [] } as never).catch((e: Error) => { said = e.message; });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(said).toContain('stopped answering');
    void n.propose({ atoms: [], bonds: [] } as never).catch(noop);
    await vi.advanceTimersByTimeAsync(10);
    expect(made).toHaveLength(2);
  });
  it('and so is the name reader', async () => {
    vi.useFakeTimers();
    silent();
    let said: { ok: boolean; message?: string } | null = null;
    void new NameReader('data/').read('ethanol').then((r) => { said = r as never; });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(said).toMatchObject({ ok: false, failed: true });
  });
});

describe('the Energy Diagram table', () => {
  it('takes the first 500 lines of a long paste, and says so', async () => {
    void askEnergy({
      quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
      paths: [{ name: 'R1', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 1 }] }],
    } as never, { w: 300, h: 180 });
    await new Promise((r) => setTimeout(r));
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => Array.from({ length: 1200 }, (_, i) => i % 40).join('\n') } });
    d.querySelector('.energy-table tbody tr [data-g]')!.dispatchEvent(e);
    expect(d.querySelector('.energy-import-note')!.textContent).toContain('500');
  }, 60_000);
});

describe('a file or picture too large to keep', () => {
  const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  /** A function of main.ts made runnable, with the constants above it, and with what it uses from the rest of the app passed in. */
  const runnable = (name: string, constants: string[], deps: Record<string, unknown>): ((...a: unknown[]) => Promise<void>) => {
    const at = main.indexOf(`async function ${name}(`), body = main.slice(at, main.indexOf('\n}\n', at) + 2);
    const made = constants.map((c) => main.split('\n').find((l) => l.startsWith(`const ${c} = `) && l.endsWith(';')) ?? '').join('\n');
    const js = ts.transpileModule(`${made}\n${body}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as never;
  };
  it('is refused by Remove White Background with its size', async () => {
    const said: string[] = [];
    const run = runnable('removeWhite', ['MOST_CLEARED'], {
      sameDrawing: () => ({ left: () => false }), ask: async () => ({ which: 'edges', tol: '24' }), doc: { shapes: new Map([[1, { src: 'x' }]]) },
      loadImage: async () => ({ naturalWidth: 20_000, naturalHeight: 20_000 }), showError: async (t: string) => { said.push(t); }, flash: noop,
    });
    await run([1]);
    expect(said.join()).toContain('20,000 × 20,000 pixels');
  });
  it('is refused as a video before it is copied', async () => {
    const said: string[] = [], copied: number[] = [];
    let most = NaN;
    const run = runnable('insertMedia', ['MOST_KEPT', 'tooLarge'], {
      AUDIO_TYPES: {}, VIDEO_TYPES: { mp4: 'video/mp4' }, sameDrawing: () => ({ left: () => true }), openBytesDialog: async (...a: unknown[]) => { most = Number(a[4]); return { name: 'talk.mp4', bytes: { length: 400 * 2 ** 20 }, ...(most < 400 * 2 ** 20 ? { tooLarge: true } : {}) }; },
      mediaMime: () => ({ mime: 'video/mp4' }), flash: noop, showError: async (t: string) => { said.push(t); }, dataUrl: () => { copied.push(1); return ''; }, probeVideo: async () => null, filmPng: () => '',
    });
    await run(false);
    expect([said.length, copied.length]).toEqual([1, 0]);
    expect(said[0]).toContain('over 350 MB');
  });
  it('is not read when it is picked', async () => {
    const read: number[] = [];
    vi.stubGlobal('showOpenFilePicker', async () => [{ getFile: async () => ({ name: 'talk.mp4', size: 400 * 2 ** 20, lastModified: 0, arrayBuffer: async () => { read.push(1); return new ArrayBuffer(8); } }) }]);
    const got = await openBytesDialog('Videos', [], ['mp4'], [], 350 * 2 ** 20);
    expect([got?.name, got?.tooLarge, read.length]).toEqual(['talk.mp4', true, 0]);
    expect((await openBytesDialog('Videos', [], ['mp4']))?.bytes.length).toBe(8);
  });
});
