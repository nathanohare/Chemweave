// @vitest-environment jsdom
//
// Batch 1362: an answer that comes back late (a structure lookup, Crossref, a file search, a check
// of the figure, a row being dragged) never replaces what was done meanwhile.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
vi.mock('../src/ui/ask', () => ({ ask: vi.fn(async () => ({ text: 'ethane' })) }));

import { Doc, type Contents } from '../src/model';
import { newDiagram } from '../src/design/diagrams';
import { askDiagram } from '../src/ui/diagram-dialog';
import { askEnergy } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';
import { editReference } from '../src/ui/references-dialog';
import { blankRef, type Reference } from '../src/document/references';
import { FindInFilesWindow, type FindInFilesHost } from '../src/ui/find-in-files';
import { PreflightPane } from '../src/ui/preflight-pane';
import { LayersPanel } from '../src/ui/layers-panel';
import { findingNow, fixAsItIsNow } from '../src/preflight-fix';
import type { PreflightIssue, PreflightResult } from '../src/preflight';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});
afterEach(() => { document.body.replaceChildren(); });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const submit = (d: HTMLDialogElement) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
const menuItem = (words: string) => [...document.querySelectorAll<HTMLElement>('.popup-menu [role=menuitem], .popup-menu button')].find((b) => b.textContent === words)!;

/** A chain of `n` carbons. */
const chain = (n: number): Contents => {
  const d = new Doc();
  d.edit('Chain', () => {
    let last = d.addAtom(0, 0, 6).id;
    for (let i = 1; i < n; i++) { const a = d.addAtom(14 * i, i % 2 ? 8 : 0, 6).id; d.addBond(last, a, 1); last = a; }
  });
  return d.contents();
};

describe('Diagram: a slow structure lookup', () => {
  const run = async (after: (d: HTMLDialogElement, paste: () => Promise<void>) => Promise<void>) => {
    let found: (c: Contents) => void = () => {};
    let saved: Record<string, Contents> | undefined;
    const pending = askDiagram(newDiagram('process', 'Reactant\nProduct'), {
      preview: () => '', scale: 1, structures: {},
      structureHooks: { edit: async () => null, paste: async () => chain(3), fromText: () => new Promise<Contents>((r) => { found = r; }), thumb: () => {} },
      onSaveStructures: (s) => { saved = s; },
    });
    const d = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    const choose = async (words: string) => {
      d.querySelector<HTMLButtonElement>('.dg-struct-btn')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      menuItem(words).click();
      await tick();
    };
    await choose('From Name or SMILES…');
    await after(d, () => choose('Paste Structure'));
    found(chain(2));
    await tick();
    const note = d.textContent ?? '';
    submit(d);
    await pending;
    return { atoms: saved?.['1']?.atoms.length ?? 0, note };
  };
  it('does not replace a structure pasted meanwhile', async () => {
    const r = await run((_d, paste) => paste());
    expect(r.atoms).toBe(3);
    expect(r.note).toMatch(/not added: a newer change/);
  });
  it('is not put back on an item whose structure was removed meanwhile', async () => {
    const r = await run(async (d, paste) => {
      await paste();
      d.querySelector<HTMLButtonElement>('.dg-struct-btn')!.click();
      menuItem('Remove Structure').click();
    });
    expect(r.atoms).toBe(0);
  });
  it('still goes on the item when nothing changed', async () => {
    expect((await run(async () => {})).atoms).toBe(2);
  });
});

describe('Energy Diagram: a slow structure lookup', () => {
  it('does not replace a structure pasted meanwhile', async () => {
    let found: (c: Contents) => void = () => {};
    const data: EnergyData = {
      quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
      paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 10, drawn: chain(4) }, { label: 'P', g: -5 }] }],
    };
    const structure = { edit: async () => null, paste: async () => chain(3), fromText: () => new Promise<Contents>((r) => { found = r; }), thumb: () => {} };
    const got = askEnergy(data, { w: 300, h: 180 }, undefined, undefined, structure as never);
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    const choose = async (words: string) => {
      d.querySelector<HTMLButtonElement>('[aria-label="Structure for TS"]')!.click();
      menuItem(words).click();
      await tick();
    };
    await choose('From Name or SMILES…');
    await choose('Paste Structure');
    found(chain(2));
    await tick();
    expect(d.querySelector('.energy-import-note')!.textContent).toMatch(/not added: a newer change/);
    submit(d);
    expect((await got)!.paths[0].points[1].drawn?.atoms.length).toBe(3);
  });
});

describe('Fill in from Crossref', () => {
  const crossref: Reference = { ...blankRef('article', 'x'), title: 'Title found', year: '2020', journal: 'J. Found', authors: ['Doe, Jane'], doi: '10.1000/xyz123' };
  const open = (start: Partial<Reference> = {}) => {
    let answer: (r: Reference) => void = () => {};
    const got = editReference({ ...blankRef('article', 'a'), doi: '10.1000/xyz123', ...start }, 'Edit Reference', 'acs', () => new Promise((r) => { answer = r; }));
    const d = document.querySelector<HTMLDialogElement>('dialog')!;
    const box = (label: string) => [...d.querySelectorAll<HTMLElement>('.ref-row')].find((l) => l.querySelector('span')!.textContent === label)!.querySelector<HTMLInputElement>('input, textarea')!;
    [...d.querySelectorAll('button')].find((b) => b.textContent === 'Fill in from Crossref')!.click();
    return { d, box, got, answer: async () => { answer(crossref); await tick(); } };
  };
  it('keeps what was typed in a box while it was asked, and fills the others', async () => {
    const w = open();
    w.box('Title').value = 'My own title';
    await w.answer();
    expect(w.box('Title').value).toBe('My own title');
    expect(w.box('Year').value).toBe('2020');
    expect(w.box('Authors').value).toBe('Doe, Jane');
    expect(w.d.textContent).toContain('except what you typed meanwhile');
  });
  it('fills nothing in when the DOI was changed to another paper meanwhile', async () => {
    const w = open();
    w.box('DOI').value = '10.1000/other';
    await w.answer();
    expect(w.box('Title').value).toBe('');
    expect(w.box('DOI').value).toBe('10.1000/other');
    expect(w.d.textContent).toContain('nothing was filled in');
  });
});

describe('Find Structure in Files', () => {
  it('leaves the file clicked during the search selected when it ends', async () => {
    let now = 1_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 200));
    let clicked = false;
    const opened: string[] = [];
    const host: FindInFilesHost = {
      flash: () => {}, pickFolder: async () => '/f',
      listFolder: async () => ({ files: [0, 1, 2, 3].map((i) => ({ path: `/f/file${i}.cdxml`, size: 10, modified: 1000 + i })), complete: true }),
      selected: async () => 'nothing selected', toSmiles: async (t) => t,
      deps: {
        read: async (p) => new TextEncoder().encode(p),
        found: async () => {
          const rows = [...document.querySelectorAll<HTMLTableRowElement>('.find-table tbody tr')].filter((r) => r.dataset.n !== undefined);
          if (!clicked && rows.length === 2) { clicked = true; rows[1].click(); }
          return [{ spot: { kind: 'drawing' as const }, atoms: [1], molblock: 'CCO' }];
        },
        smiles: async (m) => m, contains: async (_q, s) => s.map(() => true),
      },
      index: { read: async () => ({ version: 1, files: {} }) as never, write: async () => {} },
      open: async (h) => { opened.push(h.path); },
      lastFolder: { get: () => '/f', set: () => {} },
    };
    const w = new FindInFilesWindow(host);
    await w.open();
    const q = document.querySelector<HTMLInputElement>('input[aria-label=Structure]')!;
    q.value = 'CCO';
    await w.search();
    clock.mockRestore();
    expect(clicked).toBe(true);
    [...document.querySelectorAll<HTMLButtonElement>('.refs-buttons button')].find((b) => b.textContent === 'Open')!.click();
    await tick();
    expect(opened).toEqual(['/f/file1.cdxml']);
  });
});

describe('Check Figure for Journal: the drawing edited since the check', () => {
  const issue = (want: number, over: Partial<PreflightIssue> = {}): PreflightIssue => ({ rule: 'width', level: 'warning', title: `x${want}`, fix: 'fit', want, ...over });
  const result = (...issues: PreflightIssue[]) => ({ issues }) as PreflightResult;
  it('a fix is worked out from the figure as it is now', () => {
    const applied: number[] = [];
    const now = [issue(0.5)];
    expect(fixAsItIsNow(issue(0.1), (i) => { applied.push(i.want!); now.length = 0; return true; }, () => result(...now))).toBe('done');
    expect(applied).toEqual([0.5]);
  });
  it('nothing is changed when the problem is already gone', () => {
    const applied: number[] = [];
    expect(fixAsItIsNow(issue(0.1), (i) => { applied.push(i.want!); return true; }, () => result())).toBe('gone');
    expect(fixAsItIsNow(issue(0.1), () => false, () => result(issue(0.2)))).toBe('stuck');
    expect(applied).toEqual([]);
    expect(findingNow(issue(0.1), result(issue(1, { rule: 'text-min', fix: 'text' })))).toBeUndefined();
  });
  it('another caption that is too small is not taken for the one put right by hand', () => {
    const at = (x: number) => ({ x1: x, y1: 0, x2: x + 20, y2: 10 });
    const small = (rule: 'text-min' | 'text-usual', ...xs: number[]) => issue(8, { rule, level: rule === 'text-min' ? 'error' : 'warning', fix: 'text', where: xs.map(at), sizes: xs.map(() => 4) });
    const applied: PreflightIssue[] = [];
    const apply = (i: PreflightIssue) => { applied.push(i); return true; };
    expect(fixAsItIsNow(small('text-min', 0), apply, () => result(small('text-usual', 100)))).toBe('gone');
    expect(fixAsItIsNow(small('text-min', 0), apply, () => result(small('text-min', 100)))).toBe('gone');
    expect(applied).toEqual([]);
    // (one of two put right: the other of the same finding is still its)
    const left = small('text-min', 100);
    expect(findingNow(small('text-min', 0, 100), result(left))).toBe(left);
  });
  it('a figure that can\'t be checked now is not taken for one without the problem', () => {
    const applied: number[] = [];
    expect(fixAsItIsNow(issue(0.1), (i) => { applied.push(i.want!); return true; }, () => null)).toBe('unchecked');
    expect(applied).toEqual([]);
    let there = true;
    const sent: number[] = [];
    const pane = new PreflightPane({
      figure: () => (there ? { items: [], box: { x1: 0, y1: 0, x2: 100, y2: 200 } } : null),
      select: () => {}, fix: () => false, styleFor: () => undefined, useStyle: () => {}, open: () => {},
      exportFor: (r) => { sent.push(r.w); }, whose: () => 'tab',
    });
    pane.show();
    there = false;
    [...document.querySelectorAll<HTMLButtonElement>('.preflight-pane .pf-buttons .primary')].pop()!.click();
    expect(sent).toEqual([]);
    expect([...document.querySelectorAll('.preflight-pane .a11y-summary')].pop()!.textContent).toBe('No figure to check.');
  });
  it('Export uses the figure as it is now, not as it was checked', () => {
    let w = 3000;
    const sent: number[] = [];
    const pane = new PreflightPane({
      figure: () => ({ items: [], box: { x1: 0, y1: 0, x2: w, y2: 200 } }),
      select: () => {}, fix: () => false, styleFor: () => undefined, useStyle: () => {}, open: () => {},
      exportFor: (r) => { sent.push(r.w); }, whose: () => 'tab',
    });
    pane.show();
    w = 100;
    document.querySelector<HTMLButtonElement>('.preflight-pane .pf-buttons .primary')!.click();
    expect(sent).toEqual([100]);
  });
});

describe('Selection Pane: a row dropped after another slide came up', () => {
  const pointer = (type: string, y: number) => new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY: y });
  const setup = () => {
    const three = (): Doc => {
      const doc = new Doc();
      doc.edit('s', () => { for (const [name, z] of [['a', 1], ['b', 2], ['c', 3]] as const) doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, z, name } as never); });
      return doc;
    };
    const doc = three(), other = three();
    const edits: string[] = [];
    const section = document.createElement('div');
    document.body.append(section);
    const panel = new LayersPanel(section, { select: () => {}, selected: () => [], edit: (label, f) => { edits.push(label); doc.edit(label, f); } });
    panel.show(doc, false);
    panel.refresh();
    [...section.querySelectorAll<HTMLElement>('.layer')].forEach((r, i) => {
      r.getBoundingClientRect = () => ({ top: i * 20, height: 20, bottom: i * 20 + 20, left: 0, right: 100, width: 100, x: 0, y: i * 20, toJSON() {} }) as DOMRect;
    });
    const drag = (meanwhile: () => void) => {
      section.querySelector<HTMLElement>('.layer-grip')!.dispatchEvent(pointer('pointerdown', 10));
      window.dispatchEvent(pointer('pointermove', 55));
      meanwhile();
      window.dispatchEvent(pointer('pointerup', 55));
    };
    return { doc, other, edits, drag };
  };
  it('changes nothing on that slide', () => {
    const { doc, other, edits, drag } = setup();
    drag(() => doc.swap(other)); // (as a slide deck brings up another slide)
    expect(edits).toEqual([]);
    expect([...doc.shapes.values()].map((s) => s.z)).toEqual([1, 2, 3]);
  });
  it('changes nothing once one of the objects is gone', () => {
    const { doc, edits, drag } = setup();
    drag(() => doc.edit('Delete', () => doc.removeShape([...doc.shapes.keys()][0])));
    expect(edits).toEqual([]);
  });
  it('keeps an order changed from the keyboard during the drag', () => {
    const { doc, edits, drag } = setup();
    const ids = [...doc.shapes.keys()];
    drag(() => doc.edit('Bring to Front', () => doc.updateShape(ids[0], { z: 9 })));
    expect(edits).toEqual([]);
    expect(ids.map((id) => doc.shapes.get(id)!.z)).toEqual([9, 2, 3]);
  });
  it('still reorders the slide it began on', () => {
    const { edits, drag } = setup();
    drag(() => {});
    expect(edits).toEqual(['Reorder']);
  });
});
