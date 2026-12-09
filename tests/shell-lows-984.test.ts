// @vitest-environment jsdom
//
// Batch 984, app shell low-severity fixes: Cut in a browser that won't take the copy, Cut while the
// selection changes, the chemistry engine down for Look Up and the Analysis panel, and more (each
// describe says which).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { copyDrawing, forgetCopy } from '../src/io/clipboard';

// (new in this batch, so loaded when a test runs: a file that can't be found fails that test, not the whole file)
const cutGuard = (): Promise<typeof import('../src/editor/cut-guard')> => import(/* @vite-ignore */ ['..', 'src', 'editor', 'cut-guard'].join('/'));

const FAILED = 'The chemistry engine could not load. Restart Chemweave to try again.';

/** Two carbons and a bond: enough of a drawing to copy. */
function ethane(): { d: Doc; a: number; b: number } {
  const d = new Doc();
  let a = 0, b = 0;
  d.edit('Draw', () => { a = d.addAtom(100, 100).id; b = d.addAtom(112.5, 92.8).id; d.addBond(a, b); });
  return { d, a, b };
}
const sel = (atoms: number[]) => ({ atoms: new Set(atoms), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });

describe('Cut ▸ the copy the browser would not take', () => {
  const nav = navigator as unknown as { clipboard?: unknown };
  const realClip = nav.clipboard;
  const g = globalThis as unknown as { ClipboardItem?: unknown; Path2D?: unknown };
  const realItem = g.ClipboardItem, realPath = g.Path2D;
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
  const realCtx = proto.getContext;
  afterEach(() => {
    forgetCopy();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
    g.ClipboardItem = realItem; g.Path2D = realPath; proto.getContext = realCtx;
  });
  function browser(takes: boolean): void {
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => { if (!takes) throw new Error('NotAllowedError'); } } });
    const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : () => ctx), set: () => true });
    proto.getContext = () => ctx;
    g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  }

  it('says the clipboard did not take it, and Cut keeps the drawing', async () => {
    const { copyDrawingTold } = await import('../src/io/clipboard');
    const { copyForCut, CUT_KEPT_TEXT } = await cutGuard();
    browser(false);
    const { d, a } = ethane();
    const got = await copyForCut(d, sel([a]), () => copyDrawingTold(d, sel([a])));
    expect(got.kept).toBe('not-on-clipboard');
    expect(CUT_KEPT_TEXT['not-on-clipboard']).toMatch(/left in place/);
    // (Copy alone still says what it did)
    expect(await copyDrawing(d, null)).toMatch(/would not take the picture/);
  });

  it('lets Cut delete when the clipboard took it', async () => {
    const { copyDrawingTold } = await import('../src/io/clipboard');
    const { copyForCut } = await cutGuard();
    browser(true);
    const { d, a } = ethane();
    expect((await copyDrawingTold(d, sel([a]))).onClipboard).toBe(true);
    expect((await copyForCut(d, sel([a]), () => copyDrawingTold(d, sel([a])))).kept).toBeNull();
  });
});

describe('Cut ▸ the selection changed while it was copied', () => {
  const copied = { message: 'Copied.', onClipboard: true };

  it('keeps it when an object being cut moved during the copy', async () => {
    const { copyForCut } = await cutGuard();
    const { d, a } = ethane();
    const got = await copyForCut(d, sel([a]), async () => { d.edit('Move', () => d.updateAtom(a, { x: 140 })); return copied; });
    expect(got.kept).toBe('changed');
  });

  it('still cuts when only something else changed, or nothing did', async () => {
    const { copyForCut } = await cutGuard();
    const { d, a, b } = ethane();
    expect((await copyForCut(d, sel([a]), async () => { d.edit('Move', () => d.updateAtom(b, { x: 140 })); return copied; })).kept).toBeNull();
    expect((await copyForCut(d, sel([a]), async () => copied)).kept).toBeNull();
  });
});

describe('Look Up and the Analysis panel ▸ the chemistry engine down', () => {
  it('Find CAS RN and Look Up on PubChem say why the engine failed, or that it is loading', async () => {
    const { lookUpProblem } = await import('../src/chem/engine-down');
    expect(lookUpProblem({ ready: false, error: FAILED }, null)).toBe(FAILED);
    expect(lookUpProblem({ ready: false }, null)).toBe('The chemistry engine is still loading; try again in a moment.');
    expect(lookUpProblem({ ready: true }, null)).toMatch(/Couldn't read that structure/);
    expect(lookUpProblem({ ready: true }, { partial: true, smiles: 'C*' })).toMatch(/undefined/);
    expect(lookUpProblem({ ready: true }, { smiles: 'CCO' })).toBeNull();
  });

  it('the Analysis panel says why the engine failed, and nothing while it loads', async () => {
    const { analysisDownText } = await import('../src/chem/engine-down');
    expect(analysisDownText({ ready: false, error: FAILED })).toBe(FAILED);
    expect(analysisDownText({ ready: false })).toBeNull();
    expect(analysisDownText({ ready: true })).toBeNull();
  });
});

describe('Knowledge Base structure search ▸ a set the worker could not make', () => {
  it('is not searched again as the set it deleted: the next search asks for the set again', async () => {
    const { respond } = await import('../src/worker/chem-respond');
    let fail = false;
    class Lib {
      gone = false;
      constructor() { if (fail) throw new Error('out of memory'); }
      add_smiles() { return 0; }
      get_matches() { if (this.gone) throw new Error('deleted'); return '[0]'; }
      delete() { this.gone = true; }
    }
    const mol = { is_valid: () => true, get_smiles: () => 'C', delete: () => {} };
    const RDKit = { SubstructLibrary: Lib, get_mol: () => mol, get_qmol: () => mol };
    const ask = (mols?: string[]) => respond(RDKit, { type: 'substructureIn', id: 1, name: 'kb-984', query: 'C', ...(mols ? { mols } : {}) });
    expect(ask(['CCO'])).toMatchObject({ results: [0] });
    fail = true;
    expect(() => ask(['CCN'])).toThrow();
    fail = false;
    expect(ask()).toMatchObject({ missing: true });
    // (sent again, it is made and searched)
    expect(ask(['CCN'])).toMatchObject({ results: [0] });
  });
});

describe('Read Structure from Picture ▸ how sure it is of an atom it read as <unk>', () => {
  it('goes by that one token, not five tokens for the five letters of <unk>', async () => {
    const { graphFrom } = await import('../src/recognise/molscribe');
    const v = { itos: ['<pad>', '<sos>', '<eos>', '<unk>', '<mask>', 'C', 'l', 'O'], offset: 8, maxx: 64, maxy: 64, special: 5, layers: 6, heads: 8, dk: 32, maxLen: 480, size: 384 };
    const x = (f: number) => 8 + Math.round(f * 63), y = (f: number) => 8 + 64 + Math.round(f * 63);
    // C (x y) <unk> (x y) <eos>: sure of the <unk> (0.9), not of the C before it (0.1)
    const seq = [5, x(0), y(0), 3, x(1), y(1), 2];
    const scores = [Math.log(0.1), 0, 0, Math.log(0.9), 0, 0, 0];
    const run = { edges: async (_h: Float32Array, k: number) => new Float32Array(k * k * 7) };
    const g = await graphFrom(run, v, { seq, scores, hidden: new Float32Array(seq.length), dim: 1 });
    expect(g.symbols).toEqual(['C', '<unk>']);
    expect(g.atomScores[0]).toBeCloseTo(0.1, 6);
    expect(g.atomScores[1]).toBeCloseTo(0.9, 6);
  });
});

describe('Control-click on a Mac ▸ row and icon drags', () => {
  const realPlatform = Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform');
  afterEach(() => { if (realPlatform) Object.defineProperty(Navigator.prototype, 'platform', realPlatform); });
  const press = (ctrlKey: boolean) => {
    const grip = document.createElement('span');
    const e = { button: 0, ctrlKey, metaKey: false, clientX: 0, clientY: 0, pointerId: 1, currentTarget: grip, preventDefault: vi.fn() };
    return e;
  };

  it('a Control-click starts no drag of a row (Settings ▸ Analysis) or an icon (Customize Toolboxes), but a click does', async () => {
    Object.defineProperty(Navigator.prototype, 'platform', { configurable: true, get: () => 'MacIntel' });
    const { dragRow } = await import('../src/ui/row-drag');
    const { dragTile } = await import('../src/ui/tile-drag');
    const list = document.createElement('div');
    const row = document.createElement('div');
    list.append(row);
    const ctrl = press(true);
    dragRow(ctrl as never, row, () => [row], () => {});
    expect(ctrl.preventDefault).not.toHaveBeenCalled();
    const plain = press(false);
    dragRow(plain as never, row, () => [row], () => {});
    expect(plain.preventDefault).toHaveBeenCalled();
    window.dispatchEvent(new Event('pointerup'));
    // an icon: nothing follows the pointer, so a later move moves nothing and no listener is left
    const add = vi.spyOn(window, 'addEventListener');
    dragTile(press(true) as never, { grid: list, layer: document.body, from: 0, el: row } as never);
    expect(add).not.toHaveBeenCalled();
    dragTile(press(false) as never, { grid: list, layer: document.body, from: 0, el: row } as never);
    expect(add).toHaveBeenCalled();
    add.mockRestore();
  });
});

describe('Option buttons ▸ arrow keys and one tab stop', () => {
  /** Three role="radio" buttons in a group, the second chosen. */
  function group(dir?: string): { g: HTMLElement; bs: HTMLButtonElement[]; picked: string[] } {
    const g = document.createElement('div');
    if (dir) g.setAttribute('dir', dir);
    const picked: string[] = [];
    const bs = ['a', 'b', 'c'].map((k, i) => {
      const b = document.createElement('button');
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(i === 1));
      b.addEventListener('click', () => { picked.push(k); for (const x of bs) x.setAttribute('aria-checked', String(x === b)); });
      g.append(b);
      return b;
    });
    document.body.append(g);
    return { g, bs, picked };
  }
  const key = (el: HTMLElement, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  afterEach(() => { document.body.replaceChildren(); });

  it('the Guides toolbox’s Snapping buttons: Right picks the next, and Tab stops on the one picked', async () => {
    const { buildGuidesToolbox } = await import('../src/ui/guides-toolbox');
    const body = document.createElement('div');
    document.body.append(body);
    const labels: string[] = [];
    let guides: unknown = null;
    buildGuidesToolbox(body, false, { get: () => guides as never, set: (g, l) => { guides = g; labels.push(l); }, preview: () => {}, centre: () => ({ x: 0, y: 0 }), units: () => 'cm' });
    const radios = [...body.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.length).toBeGreaterThan(1);
    key(radios[0], 'ArrowRight');
    expect(labels).toContain('Guide Snapping');
    expect(document.activeElement).toBe(radios[1]);
  });

  it('a group: arrows choose and move, wrapping, and only the chosen button is a tab stop', async () => {
    const { radioGroup } = await import('../src/ui/radio-keys');
    const { g, bs, picked } = group();
    radioGroup(g);
    expect(bs.map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
    key(bs[1], 'ArrowDown');
    key(bs[2], 'ArrowRight');
    expect(picked).toEqual(['c', 'a']);
    expect(document.activeElement).toBe(bs[0]);
    await new Promise((r) => setTimeout(r, 0));
    expect(bs.map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    // (other keys, and arrows with Ctrl, are left alone)
    key(bs[0], 'Enter');
    expect(picked).toEqual(['c', 'a']);
  });

  it('right to left, Left goes to the next and Right to the previous', async () => {
    const { radioGroup } = await import('../src/ui/radio-keys');
    const { g, bs, picked } = group('rtl');
    radioGroup(g);
    key(bs[1], 'ArrowLeft');
    expect(picked).toEqual(['c']);
    key(bs[2], 'ArrowRight');
    expect(picked).toEqual(['c', 'b']);
  });

  it('left to right, Left still goes to the previous (radioArrowKeys)', async () => {
    const { radioArrowKeys } = await import('../src/ui/radio-keys');
    const { g, bs, picked } = group();
    radioArrowKeys(g, () => bs);
    key(bs[1], 'ArrowLeft');
    expect(picked).toEqual(['a']);
  });

  it('right to left with radioArrowKeys too (the d-Orbital Splitting window’s Spin buttons)', async () => {
    const { radioArrowKeys } = await import('../src/ui/radio-keys');
    const { g, bs, picked } = group('rtl');
    radioArrowKeys(g, () => bs);
    key(bs[1], 'ArrowLeft');
    expect(picked).toEqual(['c']);
  });
});

describe('Send Feedback ▸ an iPad asking for desktop websites', () => {
  it('is named iOS, as an iPad that says so is, though it describes itself as a Mac', async () => {
    const { computerName } = await import('../src/feedback');
    const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
    expect(computerName(ua, 5)).toBe('iOS');
    // (a Mac, with no touch screen, is still macOS)
    expect(computerName(ua, 0)).toBe('macOS');
    expect(computerName(ua)).toBe('macOS');
  });
});

describe('Customize Toolboxes and Customize the Ribbon ▸ no more than the settings keep', () => {
  it('makes no 101st fly-out of your own (one past 100 was lost at the next start), and says why', async () => {
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    proto.showModal = proto.show = function (this: HTMLDialogElement) { this.open = true; };
    const { ToolboxEditor } = await import('../src/ui/toolbox-editor');
    const { defaultToolboxes, parseToolboxes, MAX_OWN_FLYOUTS } = await import('../src/ui/toolboxes');
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `fly-${i}`, title: `Fly-out ${i + 1}` }));
    let st = { ...defaultToolboxes(), ownFlyouts: many(MAX_OWN_FLYOUTS) };
    const ed = new ToolboxEditor({
      get: () => st, set: (s) => { st = s as typeof st; }, catalogue: () => [], describe: (key) => ({ key, label: key }),
      title: (id) => id, given: () => ['cmd:a'], palette: () => ({ title: 'Rings' }), flyGrid: () => ({ cols: 3, rows: 1, cells: [null, null, null] }), newPlace: () => ({ x: 0, y: 0 }),
    });
    ed.open('structure');
    await new Promise((r) => setTimeout(r, 0));
    const newFlyout = (ed as unknown as { newFlyout(at: number | null): void }).newFlyout.bind(ed);
    newFlyout(null);
    expect(st.ownFlyouts.length).toBe(MAX_OWN_FLYOUTS);
    expect(document.body.textContent).toContain('the most there can be');
    // (one fewer: it is made, and kept when the settings are read again)
    st = { ...st, ownFlyouts: many(MAX_OWN_FLYOUTS - 1) };
    newFlyout(null);
    expect(st.ownFlyouts.length).toBe(MAX_OWN_FLYOUTS);
    expect(parseToolboxes(JSON.parse(JSON.stringify(st))).ownFlyouts?.length).toBe(MAX_OWN_FLYOUTS);
    document.querySelectorAll('dialog').forEach((d) => d.remove());
  });

  it('a group of your own on the ribbon takes no command past what the settings keep', async () => {
    const { OWN_GROUP_MAX, ownGroupRoom, parseRibbons } = await import('../src/ui/ribbon-custom');
    const items = Array.from({ length: OWN_GROUP_MAX }, (_, i) => `cmd:c${i}`);
    expect(ownGroupRoom(items)).toBe(false);
    expect(ownGroupRoom(items.slice(1))).toBe(true);
    const read = parseRibbons({ doc: { own: { mine: { title: 'Mine', items } } } });
    expect(read.doc?.own?.mine.items.length).toBe(OWN_GROUP_MAX);
  });
});

describe('Toolboxes ▸ an emptied fly-out of a palette the app no longer has', () => {
  it('goes when the settings are read, while one emptied on purpose for a palette still there stays', async () => {
    const { defaultToolboxes, withoutGoneItems } = await import('../src/ui/toolboxes');
    const st = { ...defaultToolboxes(), flyouts: { gone: [], rings: [] as string[], arrows: ['arrow'] } };
    const out = withoutGoneItems(st, () => true, () => true, (id) => id !== 'gone');
    expect(out.flyouts).toEqual({ rings: [], arrows: ['arrow'] });
  });
});

describe('Spreadsheet and Document menus ▸ ticks found by an escaped command name', () => {
  it('a command name with a quote or backslash neither throws nor ticks another item; menu items only', async () => {
    const { tickMenuItems } = await import('../src/ui/escape');
    const root = document.createElement('div');
    root.innerHTML = '<div role="menuitemcheckbox" data-cmd="print-gridlines"></div><button data-cmd="print-gridlines"></button><div role="menuitemradio" data-cmd=\'a"b\\c\'></div>';
    expect(() => tickMenuItems(root, { 'print-gridlines': true, 'a"b\\c': true, '"]': true })).not.toThrow();
    const [item, button, odd] = [...root.children];
    expect(item.getAttribute('aria-checked')).toBe('true');
    expect(button.hasAttribute('aria-checked')).toBe(false);
    expect(odd.getAttribute('aria-checked')).toBe('true');
  });
});

describe('Names and text cut short ▸ never between the two halves of an emoji', () => {
  /** A name of `n` letters, then an emoji (two UTF-16 units) across the cut. */
  const across = (n: number) => 'a'.repeat(n - 1) + '🧪' + 'tail';
  /** Whether text ends with half an emoji. */
  const torn = (s: string) => /[\uD800-\uDBFF]$/.test(s);

  it('toolbox, fly-out and ribbon group names, palettes and Lab Calculator names read from the settings', async () => {
    const { parseToolboxes, withNewBox, withTitle } = await import('../src/ui/toolboxes');
    const { parseRibbons } = await import('../src/ui/ribbon-custom');
    const { parsePalettes } = await import('../src/palettes');
    const { parseAnalysisPrefs } = await import('../src/chem/analysis-prefs');
    const tb = parseToolboxes({ own: [{ id: 'own-a', title: across(60) }], titles: { main: across(60) }, ownFlyouts: [{ id: 'fly-a', title: across(60) }] });
    expect(torn(tb.own![0].title)).toBe(false);
    expect(torn(tb.titles!.main)).toBe(false);
    expect(torn(tb.ownFlyouts![0].title)).toBe(false);
    const made = withNewBox(tb, across(60));
    expect(torn(made.state.own!.at(-1)!.title)).toBe(false);
    expect(torn(withTitle(made.state, made.id, across(60)).own!.at(-1)!.title)).toBe(false);
    const rb = parseRibbons({ doc: { own: { mine: { title: across(40), items: [] } }, groupNames: { 'g:font': across(40) } } });
    expect(torn(rb.doc!.own!.mine.title)).toBe(false);
    expect(torn(rb.doc!.groupNames!['g:font'])).toBe(false);
    expect(torn(parsePalettes([{ name: across(60), colors: ['#ff0000'] }])[0].name)).toBe(false);
    const ap = parseAnalysisPrefs({ calcs: [{ id: '1', name: across(40) }], descriptors: [{ key: 'mw', on: true, label: across(40) }] });
    expect(torn(ap.calcs[0].name)).toBe(false);
    expect(torn(ap.descriptors.find((d) => d.key === 'mw')!.label)).toBe(false);
    // (a name that fits is kept whole)
    expect(parsePalettes([{ name: 'Lab blues', colors: ['#0000ff'] }])[0].name).toBe('Lab blues');
  });

  it('the Error Console’s entries and the Assistant’s text to send', async () => {
    const { Diagnostics } = await import('../src/diagnostics');
    const { cappedText } = await import('../src/ai/assistant');
    const d = new Diagnostics({ store: null } as never);
    const e = d.record('error', across(2000), across(4000));
    expect(torn(e.message)).toBe(false);
    expect(torn(e.detail!)).toBe(false);
    expect(torn(cappedText('the selected text', across(20), 20).text)).toBe(false);
  });
});

describe('Recover Unsaved Work ▸ a session whose list of tabs can’t be read', () => {
  const day = 86_400_000;
  const setUp = (list: string | null) => {
    const now = 100 * day;
    return import('../src/keep/store').then(({ memoryStore }) => {
      const store = memoryStore(() => now - day);
      void store.put('recovery/old-1/tab-3.cdxml', new TextEncoder().encode('work'));
      void store.put('recovery/old-1/tab-5.xlsx', new TextEncoder().encode('cells'));
      if (list !== null) void store.put('recovery/old-1/session.json', new TextEncoder().encode(list));
      return { store, now };
    });
  };

  it('is offered, made up from the copies in its folder, and its unreadable list is never written over', async () => {
    const { Recovery } = await import('../src/keep/recovery');
    const { store, now } = await setUp('{"half written');
    const r = new Recovery(store, 'me', () => now);
    r.oneCopy = true;
    const [s] = await r.leftOver(7);
    expect(s.tabs.map((t) => [t.name, t.file])).toEqual([['Recovered 1.cdxml', 'tab-3.cdxml'], ['Recovered 2.xlsx', 'tab-5.xlsx']]);
    expect(new TextDecoder().decode((await r.read(s.session, s.tabs[0].file))!)).toBe('work');
    await r.markOffered(s);
    await r.forget(s, ['tab-3.cdxml']);
    expect(new TextDecoder().decode(store.files.get('recovery/old-1/session.json')!.data)).toBe('{"half written');
    expect(store.files.has('recovery/old-1/tab-5.xlsx')).toBe(true);
  });

  it('with no list at all, gets one once it has been offered', async () => {
    const { Recovery, parseSession } = await import('../src/keep/recovery');
    const { store, now } = await setUp(null);
    const r = new Recovery(store, 'me', () => now);
    r.oneCopy = true;
    const [s] = await r.leftOver(7);
    await r.markOffered(s);
    const kept = parseSession(new TextDecoder().decode(store.files.get('recovery/old-1/session.json')!.data));
    expect(kept?.offered).toBe(true);
    expect(kept?.tabs.length).toBe(2);
  });
});
