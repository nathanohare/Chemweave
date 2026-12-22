// @vitest-environment jsdom
//
// Fixes for batch 820 (B): the Energy Diagram window, Format Background, the accessibility check,
// Preflight, undo names, tooltips and the animation pairing editor. Each test fails on the code
// before its fix.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
// (every frame the pairing editor draws, to see where its preview puts the atoms)
const framed = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('../src/morph/frame', async (orig) => {
  const real = await orig<typeof import('../src/morph/frame')>();
  return { ...real, frame: (...args: Parameters<typeof real.frame>) => { framed.calls.push(args); return real.frame(...args); } };
});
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
import { planOf, buildSteps, savedMorph, setTurnMorph } from '../src/morph/clip';
import { atomNumbers } from '../src/morph/numbers';
import type { FrameOptions } from '../src/morph/frame';
import type { MScene } from '../src/morph/scene';
import type { Mapping } from '../src/morph/mapping';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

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
  it('say which row or pathway they remove to a screen reader', async () => {
    const d = await opened(2);
    const label = (sel: string) => d.querySelector<HTMLButtonElement>(sel)!.getAttribute('aria-label');
    expect(label('.energy-table tbody tr td:last-child button')).toMatch(/^Remove .+ 1$/);
    expect(label('.energy-table thead th:last-child button')).toMatch(/^Remove .+ 2$/);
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
    // the ribbons and menus of every mode, the tools' tooltips, and the dashboard's filter buttons
    // (help on clicking a node of a chart, which is not a button, may say "click")
    const bad: string[] = [];
    for (const f of ['index.html', 'src/main.ts', 'src/ui/toolbar.ts', 'src/ui/dashboard-ui.ts']) {
      const s = readFileSync(f, 'utf8');
      const tips = [
        ...s.matchAll(/title="([^"]*)"/g), ...s.matchAll(/\btitle: '((?:[^'\\]|\\.)*)'/g), ...s.matchAll(/\.title = [`']((?:[^`'\\]|\\.)*)[`']/g),
        ...s.matchAll(/titleTool\([^,]+,[^,]+,\s*`([^`]*)`/g), ...s.matchAll(/addInfo\(filterBy[^,]*,\s*'((?:[^'\\]|\\.)*)'/g),
      ];
      for (const m of tips) if (/click (it |one )?again/i.test(m[1])) bad.push(`${f}: ${m[1]}`);
    }
    expect(bad).toEqual([]);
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
    // (Excel's own name for the command, hyphen and all)
    const OFFICE = new Set(['Pick From Drop-down List', 'Multi-level Category Labels']);
    // the calls that take an undo name, and where: doc.edit('…', …), a sheet's editSheet(s, '…', …), a
    // document's ed.update(t, '…'), insertObject(o, '…'), setTable(id, t, '…'), the Style panel's
    // set('…', …) and so on; anywhere in src, or (for names this short) only in src/ui
    const CALLS = /(?:\.|\b)(edit|editSheet|insertObject|insertDrawing|replaceObject|replaceChart|change|setTable|update|setLook|record|setThread|replaceSelection|setSection|changeSec|setRefs|setGroup|setComments|patch|patchSeries|setSettings)\(/g;
    const UI_CALLS = /(?:\bthis\.(add|set|style)|(?<![.\w])(set))\(/g;
    const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const f = join(dir, n); return statSync(f).isDirectory() ? files(f) : f.endsWith('.ts') ? [f] : []; });
    /** The top-level arguments of the call whose '(' is at `i` (skipping strings, comments and regular expressions). */
    const args = (s: string, i: number): string[] => {
      const out: string[] = [];
      let depth = 0, start = i + 1;
      for (let k = i + 1; k < s.length; k++) {
        const c = s[k];
        if (c === '/' && s[k + 1] === '/') { while (k < s.length && s[k] !== '\n') k++; continue; }
        if (c === '/' && s[k + 1] === '*') { k = s.indexOf('*/', k + 2) + 1; continue; }
        if (c === '/' && /[(,=:[!&|?{};]\s*$/.test(s.slice(Math.max(0, k - 20), k))) {
          for (k++; k < s.length && s[k] !== '/'; k++) { if (s[k] === '\\') k++; else if (s[k] === '[') { while (k < s.length && s[k] !== ']') { if (s[k] === '\\') k++; k++; } } }
          continue;
        }
        if (c === '\'' || c === '"' || c === '`') { for (k++; k < s.length && s[k] !== c; k++) if (s[k] === '\\') k++; continue; }
        if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) { if (depth === 0) { out.push(s.slice(start, k)); return out; } depth--; }
        else if (c === ',' && depth === 0) { out.push(s.slice(start, k)); start = k + 1; }
      }
      return out;
    };
    /** The names an argument gives: a text, a `text ${…}` (its own words), or each text of a ? : choice. */
    const names = (a: string): string[] => {
      const t = a.trim();
      const one = /^'([^'\\]*)'$/.exec(t) ?? /^`([^`\\]*)`$/.exec(t);
      if (one) return [one[1].replace(/\$\{[^}]*\}/g, 'X')];
      let flat = '', d = 0;
      for (let k = 0; k < t.length; k++) {
        const c = t[k];
        if (c === '\'') { let e = k + 1; while (e < t.length && t[e] !== '\'') { if (t[e] === '\\') e++; e++; } if (d === 0) flat += t.slice(k, e + 1); k = e; continue; }
        if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (d === 0) flat += c;
      }
      return flat.includes('?') ? [...flat.matchAll(/[?:]\s*'([^'\\]*)'/g)].map((m) => m[1]) : [];
    };
    const titled = (l: string) => !l.split(' ').some((w, i) => (/^[a-z]/.test(w) && !(i > 0 && SMALL.has(w))) || /-[a-z]/.test(w));
    const bad: string[] = [];
    for (const f of files('src')) {
      const s = readFileSync(f, 'utf8');
      const calls = [...s.matchAll(CALLS), ...(f.startsWith(join('src', 'ui')) ? s.matchAll(UI_CALLS) : [])];
      for (const m of calls) {
        for (const a of args(s, m.index! + m[0].length - 1)) {
          for (const l of names(a)) {
            // (a name starts with a capital: a lower-case text is a key, as in v === 'single' ? …)
            if (SCRATCH.has(l) || OFFICE.has(l) || !/^[A-Z]/.test(l)) continue;
            if (!titled(l)) bad.push(`${f}: ${l}`);
          }
        }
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

// ---------------------------------------------------------------- the pairing editor (Animate Reaction)

/**
 * Propan-1-ol (textbook) drawn twice, the second copy turned over, with an equivalency sign between
 * them; with `solid`, each atom keeps a 3-D place, so the step turns in 3-D. Atoms made and deleted
 * first, so atom ids differ from the numbers shown.
 */
function turnScheme(solid = false) {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const left: number[] = [], right: number[] = [];
  doc.edit('Draw', () => {
    for (let k = 0; k < 10; k++) doc.removeAtom(doc.addAtom(-500, -500, 6).id);
    const chain = (x0: number, dir: number, out: number[]) => {
      [6, 6, 8].forEach((z, i) => {
        const x = x0 + dir * i * L * 0.87, y = i % 2 ? -L / 2 : 0;
        const a = doc.addAtom(x, y, z);
        if (solid) doc.updateAtom(a.id, { xyz: [x, y, i === 1 ? L / 3 : 0] });
        out.push(a.id);
      });
      doc.addBond(out[0], out[1]); doc.addBond(out[1], out[2]);
    };
    chain(0, 1, left);
    chain(200, -1, right);
    doc.addShape({ kind: 'line', x1: 90, y1: -6, x2: 110, y2: -6 } as never);
    doc.addShape({ kind: 'line', x1: 90, y1: 0, x2: 110, y2: 0 } as never);
  });
  return { doc, left, right };
}
const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = <T>(f: () => T) => withMeasure((t, z) => arialWidth(t, z), f);
const hooksFor = (doc: Doc) => ({
  doc: () => doc, renderer: () => new Renderer(noCanvas, noCanvas), selectedAtoms: () => new Set<number>(),
  setMorph: () => { throw new Error('no arrow'); }, name: () => 'scheme', flash: () => undefined, onSlide: () => false, slide: () => null, putOnSlide: () => undefined,
});
const buttonNamed = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!;

describe('the pairing editor of Animate Reaction', () => {
  it('names atoms by their numbers, not internal ids, when a pairing does not fit', () => arial(() => {
    const { doc, left, right } = turnScheme();
    const num = atomNumbers(doc);
    expect(num.get(right[0])).not.toBe(String(right[0]));
    const [step] = buildSteps(doc, planOf(doc), new Renderer(noCanvas, noCanvas), [{ pairs: [[left[0], right[0]], [left[1], right[0]]] }]);
    expect(step.error).toContain(`Product atom ${num.get(right[0])} is paired with both ${num.get(left[0])} and ${num.get(left[1])}`);
  }));

  it('says to drop the shift or change the pairing (not to unpair an atom) when the pairing keeps the bond that shifts', () => arial(() => {
    const { doc, left } = turnScheme();
    const [step] = buildSteps(doc, planOf(doc), new Renderer(noCanvas, noCanvas), [{ shifts: [[left[0], left[1], left[2]]] }]);
    expect(step.error).toContain('keeps that bond in the product');
    expect(step.error).toContain('Drop the shift');
    expect(step.error).not.toMatch(/Unpair/i);
  }));

  it('says so, and saves nothing, when a group shift names an atom of the product', () => arial(() => {
    const { doc, left, right } = turnScheme();
    doc.edit('Animation Pairing', () => setTurnMorph(doc, planOf(doc).groups[1], { pairs: [[left[0], right[0]]] }));
    const num = atomNumbers(doc);
    const dlg = new AnimateDialog(hooksFor(doc));
    dlg.open();
    buttonNamed('Edit Pairing…').click();
    const shiftIn = document.querySelector<HTMLInputElement>('input[aria-label="Group shifts"]')!;
    shiftIn.value = `${num.get(left[0])}-${num.get(left[1])}>${num.get(right[2])}`;
    shiftIn.dispatchEvent(new Event('change'));
    const err = document.querySelector('.animate-pair-canvases')!.parentElement!.querySelector('.animate-error')!;
    expect(err.textContent).toContain(`atom ${num.get(right[2])} is not in the starting structure`);
    buttonNamed('Save Pairing').click();
    expect(savedMorph(doc, planOf(doc), 0)).toEqual({ pairs: [[left[0], right[0]]] });
    dlg.close();
  }));

  it('on a turn measured in 3-D, shows each atom landing on its new partner once the pairing is changed', () => arial(() => {
    const { doc, left, right } = turnScheme(true);
    // a pairing by hand that is not the automatic one: the chain paired end to end the other way
    doc.edit('Animation Pairing', () => setTurnMorph(doc, planOf(doc).groups[1], { pairs: [[left[0], right[2]], [left[1], right[1]], [left[2], right[0]]], exact: true }));
    const dlg = new AnimateDialog(hooksFor(doc));
    dlg.open();
    const steps = (dlg as unknown as { steps: { turn?: unknown }[] }).steps;
    expect(steps[0].turn).toBeTruthy();
    buttonNamed('Edit Pairing…').click();
    framed.calls = [];
    buttonNamed('Clear My Pairs').click();
    // the product as the preview draws it (t = 1), with the pairing it now has
    const last = framed.calls.filter((c) => c[3] === 1).pop()! as [MScene, MScene, Mapping, number, FrameOptions];
    const [, B, map, , opt] = last;
    expect(map.nmap.get(String(left[0]))).toBe(String(right[0]));
    const at = opt.place!(1).pos;
    for (const [a, b] of map.nmap) {
      const p = at.get(a)!, q = B.nodes.get(b)!.p;
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(1e-6);
    }
    dlg.close();
  }));
});
