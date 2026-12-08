// @vitest-environment jsdom
//
// Fixes for batch 820 (B): the Energy Diagram window, Format Background, the accessibility check,
// Preflight, undo names, tooltips and the animation pairing editor. Each test fails on the code
// before its fix.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { askEnergy } from '../src/ui/energy-dialog';
import { changingButton, dialogChanged, watchOutsideClick } from '../src/ui/outside-click';
import { formatBackground } from '../src/ui/background-dialog';
import type { EnergyData } from '../src/design/energy';
import { unzipSync, strFromU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { checkDrawing, setStructureAlt } from '../src/accessibility';
import { restack } from '../src/editor/stacking';
import { commandDef } from '../src/commands/registry';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { itemBox } from '../src/preflight';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const open = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
const submit = (d: HTMLDialogElement) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));

// (made-up energies: placeholders for the window's behavior, not chemistry claims)
const diagram = (labels: string[], quantity = 'ΔG', paths = 1): EnergyData => ({
  quantity, unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
  paths: Array.from({ length: paths }, (_, j) => ({ name: `R${j + 1}`, color: '#000000', points: labels.map((label, i) => ({ label, g: i === 1 ? 10 : -i })) })),
});

describe('the Transition State button in the Energy Diagram window', () => {
  const toggle = async (label: string) => {
    const got = askEnergy(diagram(['SM', label, 'P']), { w: 300, h: 180 });
    await tick();
    const d = open();
    d.querySelectorAll<HTMLElement>('.energy-table tbody [data-l]')[1].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    d.querySelector<HTMLButtonElement>('[data-act=ddagger]')!.click();
    const pressed = d.querySelector('[data-act=ddagger]')!.getAttribute('aria-pressed');
    submit(d);
    return { label: (await got)!.paths[0].points[1].label, pressed };
  };
  it('takes the ‡ out when other text follows it, instead of adding a second one', async () => {
    expect(await toggle('TS‡ (syn)')).toEqual({ label: 'TS (syn)', pressed: 'false' });
  });
  it('still takes out a ‡ at the end and adds one where there is none', async () => {
    expect((await toggle('TS1‡')).label).toBe('TS1');
    expect((await toggle('Int')).label).toBe('Int‡');
  });
});

describe('the Bulk Table delete buttons in the Energy Diagram window', () => {
  const opened = async (paths: number) => {
    void askEnergy(diagram(['SM', 'TS‡', 'Int', 'P'], 'ΔG', paths), { w: 300, h: 180 });
    await tick();
    const d = open();
    watchOutsideClick(d);
    return d;
  };
  it('count as a change, so a click outside the window asks before discarding', async () => {
    const d = await opened(2);
    expect(dialogChanged(d)).toBe(false);
    d.querySelector<HTMLButtonElement>('.energy-table tbody tr td:last-child button')!.click();
    expect(d.querySelectorAll('.energy-table tbody tr')).toHaveLength(3);
    expect(dialogChanged(d)).toBe(true);
  });
  it('count a removed pathway as a change too', async () => {
    const d = await opened(2);
    d.querySelector<HTMLButtonElement>('.energy-table thead th:last-child button')!.click();
    expect(d.querySelectorAll('.energy-table thead [data-p]')).toHaveLength(1);
    expect(dialogChanged(d)).toBe(true);
  });
});

describe('the barrier and span controls in the Energy Diagram window', () => {
  it('name the quantity on the axis, not always ΔG', async () => {
    const got = askEnergy(diagram(['SM', 'TS‡', 'P'], 'ΔH'), { w: 300, h: 180 });
    await tick();
    const d = open();
    const text = () => [d.querySelector('input[name=barrier]')!.closest('label')!.textContent, d.querySelector('input[name=overall]')!.closest('label')!.textContent, d.querySelector('[data-act=span-mode]')!.textContent];
    expect(text()).toEqual(['Max ΔH‡', 'Overall ΔH', '📏 + ΔH Span']);
    const q = d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    q.value = 'E';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    q.dispatchEvent(new Event('change', { bubbles: true }));
    expect(text()).toEqual(['Max E‡', 'Overall E', '📏 + E Span']);
    d.querySelector<HTMLButtonElement>('[data-act=span-mode]')!.click();
    expect(d.querySelector('.energy-stage-banner')!.textContent).toContain('measure E span');
    submit(d);
    await got;
  });
});

describe('the Remove button of a gradient stop in Format Background', () => {
  it('counts as a change, so a click outside the window asks before discarding', async () => {
    const got = formatBackground({
      current: { kind: 'gradient', shape: 'linear', angle: 90, stops: [{ pos: 0, color: '#ffffff' }, { pos: 0.5, color: '#888888' }, { pos: 1, color: '#000000' }] },
      own: true, hideGraphics: false, count: 1, textColour: '#000000', preview: () => {}, aspect: 16 / 9, pickPicture: async () => null,
    });
    const d = document.querySelector<HTMLDialogElement>('dialog.bg-dialog')!;
    const remove = [...d.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.title === 'Remove this stop');
    expect(remove).toHaveLength(3);
    expect(remove.every(changingButton)).toBe(true);
    [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Cancel')!.click();
    expect(await got).toBeNull();
  });
});

describe('Check Accessibility on a slide whose title overlaps a picture', () => {
  const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
  it('stops warning about reading order once the picture is brought to the front, as its fix says, and the title is then saved first', async () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const title = [...host.captions.values()].find((c) => c.ph === 'title')!;
    let pic = 0;
    host.edit('Fill', () => {
      host.updateCaption(title.id, { runs: [{ text: 'Results' }] });
      pic = host.addShape({ kind: 'picture', x1: title.x, y1: title.y - 10, x2: title.x + 100, y2: title.y + 20, src: DOT, px: { w: 1, h: 1 }, alt: 'A picture' }).id;
    });
    const rules = () => checkDrawing(host, { slide: 0, slideTitle: true }).map((i) => i.rule);
    const save = async () => strFromU8(unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })) }, opts))['ppt/slides/slide1.xml']);
    expect(rules()).toContain('reading-order');
    host.edit('Bring to Front', () => restack(host, { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([pic]) }, 'front'));
    expect(rules()).not.toContain('reading-order');
    const xml = await save();
    expect(xml.indexOf('<a:t>Results</a:t>')).toBeLessThan(xml.indexOf('<p:pic>'));
  });
});

describe('tooltips of commands that are chosen again to turn them off', () => {
  it('Mark as Detour says how to put the keyframe back without "click again to undo"', () => {
    const t = commandDef('keyframe-detour')!.title!;
    expect(t).not.toMatch(/click/i);
    expect(t).toMatch(/Restore to Route/);
  });
  it('no button tooltip in the ribbons says "click again" (S28: the tooltip describes the command)', () => {
    for (const f of ['src/ui/font-group.ts', 'src/ui/si-mode.ts']) expect(readFileSync(f, 'utf8')).not.toMatch(/title="[^"]*click again/i);
    expect(readFileSync('src/main.ts', 'utf8')).not.toMatch(/compareBtn\.title = '[^']*click again/i);
    expect(readFileSync('src/ui/energy-dialog.ts', 'utf8')).not.toMatch(/title="Click two states/);
  });
});

describe('undo names', () => {
  it('Alt Text on a structure is undone as "Alt Text" (Title Case, S70)', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6).id; });
    setStructureAlt(doc, id, 'Methane');
    expect(doc.undoLabel).toBe('Alt Text');
  });
  it('written as one text in the code are all in Title Case', () => {
    const SMALL = new Set(['a', 'an', 'the', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'as', 'by', 'from', 'with', 'at', 'into', 'onto']);
    // (scratch drawings that are never undone: an R group or polymer expanded, a format favorite's sample)
    const SCRATCH = new Set(['r', 'expand', 'look']);
    const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const f = join(dir, n); return statSync(f).isDirectory() ? files(f) : f.endsWith('.ts') ? [f] : []; });
    const bad: string[] = [];
    for (const f of files('src')) {
      for (const m of readFileSync(f, 'utf8').matchAll(/\.edit\('([^'\\]*)'\s*,/g)) {
        if (SCRATCH.has(m[1])) continue;
        if (m[1].split(' ').some((w, i) => /^[a-z]/.test(w) && !(i > 0 && SMALL.has(w)))) bad.push(`${f}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('where Preflight says a piece of text or a picture is', () => {
  const text = { kind: 'text' as const, text: 'Energy', x: 100, y: 200, size: 10, family: 'Arial', bold: false, italic: false, color: '#000000', widths: [40] };
  it('is the box of turned text as turned (an axis title reading upwards), not as if it were level', () => {
    const b = itemBox({ ...text, angle: 90 })!;
    // reading upwards from (100, 200): 40 wide up the page, 8 above the baseline to the left and 2.5 below it to the right
    expect(b.x1).toBeCloseTo(92);
    expect(b.x2).toBeCloseTo(102.5);
    expect(b.y1).toBeCloseTo(160);
    expect(b.y2).toBeCloseTo(200);
  });
  it('is the box of a turned picture as turned', () => {
    const b = itemBox({ kind: 'image', src: 'x.png', x: 0, y: 0, w: 40, h: 20, rot: 90 })!;
    expect([b.x1, b.y1, b.x2, b.y2].map((v) => Math.round(v * 1000) / 1000)).toEqual([10, -10, 30, 30]);
  });
  it('is unchanged for level text', () => {
    expect(itemBox(text)).toEqual({ x1: 100, y1: 192, x2: 140, y2: 202.5 });
  });
});
