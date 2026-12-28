// @vitest-environment jsdom
//
// Windows, slides and template pictures: the faults of coordinators batch #2587 (each describe block
// names what was wrong). Textbook structures only.

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** The picture Picture Format loads, let go by hand. */
const picture = vi.hoisted(() => ({ load: null as null | ((v: { naturalWidth: number; naturalHeight: number }) => void), fail: null as null | ((e: Error) => void) }));
vi.mock('../src/render/images', async (orig) => ({
  ...(await orig<typeof import('../src/render/images')>()),
  loadImage: () => new Promise((ok, no) => { picture.load = ok; picture.fail = no; }),
}));

import { ACS_1996, type DocStyle } from '../src/style';
import { Doc, type TextRun } from '../src/model';
import { Deck, defaultMaster, defaultNotesHF } from '../src/deck/deck';
import type { ShowSetup } from '../src/deck/show-setup';
import { openConvertFigureWindow } from '../src/ui/convert-figure-dialog';
import { openReview } from '../src/ui/import-review';
import type { ReadResult } from '../src/recognise/reader';
import type { Checked } from '../src/recognise/check';
import { OutlineView } from '../src/ui/outline-view';
import { editHeaderFooter } from '../src/ui/header-footer-dialog';
import { NameDialog } from '../src/ui/name-dialog';
import { editDrawingStyle } from '../src/ui/style-dialog';
import { setUpShow } from '../src/ui/show-setup-dialog';
import { Player } from '../src/deck/playback';
import { templateIcon } from '../src/ui/template-icons';
import { DashboardUi } from '../src/ui/dashboard-ui';
import { editMedia } from '../src/ui/media-dialog';
import { pictureFormat } from '../src/ui/picture-dialog';
import * as looks from '../src/ui/highlight-looks';
import { libraryHolder } from '../src/ui/library-refs';
import { ReferencesDialog, type RefHolder } from '../src/ui/references-dialog';
import { blankRef } from '../src/document/references';
import { ShowActions } from '../src/ui/show-actions';
import { RichInput } from '../src/ui/rich-input';

const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
const last = <T extends HTMLElement = HTMLDialogElement>(sel = 'dialog') => [...document.querySelectorAll<T>(sel)].at(-1)!;
const button = (d: Element, text: string | RegExp) => [...d.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent === text : text.test(b.textContent ?? '')))!;
const submit = (d: Element) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
const labelled = (d: Element, text: string) => [...d.querySelectorAll('label')].find((l) => l.textContent!.trim().startsWith(text))!.querySelector('input')!;
const change = (e: HTMLElement, v: string) => { (e as HTMLInputElement).value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { if (this.open) { this.open = false; this.dispatchEvent(new Event('close')); } };
  (globalThis as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy({}, { get: () => () => undefined }); } };
  Element.prototype.scrollIntoView ??= () => undefined;
  HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5 }) : () => undefined), set: () => true })) as never;
  (globalThis as { ImageData?: unknown }).ImageData ??= class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
});
beforeEach(() => { document.body.replaceChildren(); });

describe('Convert to Figure pressed before the picture is measured', () => {
  const open = (initial: 'match' | 'default') => {
    let done: (v: unknown) => void = () => undefined;
    const apply = vi.fn();
    openConvertFigureWindow({ measuring: new Promise((r) => { done = r as never; }), style: ACS_1996, initial, apply });
    return { d: last(), done, apply };
  };
  it('waits for the picture\'s style where that is chosen, and then uses it', async () => {
    const { d, done, apply } = open('match');
    const ok = button(d, 'Convert to Figure');
    submit(d);
    expect(apply).not.toHaveBeenCalled();
    expect(ok.disabled).toBe(true);
    expect(ok.title).toMatch(/measured/);
    done({ look: { bondLength: 20, lineWidth: 1, labelSize: 12 }, from: 'read' });
    await tick();
    expect(ok.disabled).toBe(false);
    submit(d);
    expect(apply.mock.calls[0].slice(0, 2)).toMatchObject(['match', { bondLength: 20 }]);
  });
  it('goes on at once with the document\'s style where that is chosen', () => {
    const { d, apply } = open('default');
    submit(d);
    expect(apply.mock.calls[0]).toEqual(['default', null, true]);
  });
  it('says the document\'s style wasn\'t chosen when the picture can\'t be measured', async () => {
    const { d, done, apply } = open('match');
    done(null);
    await tick();
    submit(d);
    expect(apply.mock.calls[0]).toEqual(['default', null, false]);
  });
});

/** The Import Structures window on some pictures, each read and checked when it is let go. */
function review(n = 1, ai = false) {
  const gates: Record<string, () => void> = {};
  const gate = (k: string) => new Promise<void>((r) => { gates[k] = r; });
  const place = vi.fn();
  let slow = false;
  openReview({
    title: 'Import Structures', note: '', tickDoubtful: false,
    found: Array.from({ length: n }, (_, i) => ({ where: `p${i}`, pixels: { width: i + 1, height: 1, data: new Uint8ClampedArray(4 * (i + 1)) } as never })),
    read: async (p) => { await gate(`read${p.width}`); return { kind: 'smiles', smiles: 'C'.repeat(p.width), note: '', ms: 0 }; },
    check: async (r: ReadResult) => {
      if (slow) await gate('check');
      const doc = new Doc();
      doc.edit('b', () => doc.addAtom(0, 0));
      return { doc, smiles: r.kind === 'smiles' ? r.smiles : '?', problems: [], molblock: null } as unknown as Checked;
    },
    typed: (smiles) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
    place,
    ...(ai ? { alt: { name: 'AI', read: async () => { await gate('ai'); return { kind: 'smiles' as const, smiles: 'CN', note: '', ms: 0 }; } } } : {}),
  } as Parameters<typeof openReview>[0]);
  const d = last();
  const row = (i: number) => { const r = d.querySelectorAll('.import-row')[i]; return { tick: r.querySelector<HTMLInputElement>('input[type=checkbox]')!, box: r.querySelector<HTMLInputElement>('.import-smiles')!, out: r.querySelector('.import-result')! }; };
  return { d, gates, place, row, slowChecks: (on: boolean) => { slow = on; }, placeButton: () => button(d, /^Place/) };
}

describe('Import Structures: a SMILES correction cleared again', () => {
  it('and typed again while the reading is checked is taken again', async () => {
    const r = review();
    await tick();
    r.gates.read1();
    await tick();
    change(r.row(0).box, 'CCO');
    await tick();
    r.slowChecks(true);
    change(r.row(0).box, '');
    await tick();
    expect(r.row(0).tick.disabled).toBe(true);
    const old = r.gates.check;
    r.slowChecks(false);
    change(r.row(0).box, 'CCO');
    await tick();
    old();
    await tick();
    expect([r.row(0).tick.checked, r.row(0).box.value]).toEqual([true, 'CCO']);
    r.placeButton().click();
    await tick();
    expect(r.place.mock.calls[0][0][0].checked.smiles).toBe('CCO');
  });
  it('while a new reading is checked takes that reading\'s SMILES, so it is there to place', async () => {
    const r = review(1, true);
    await tick();
    r.gates.read1();
    await tick();
    r.slowChecks(true);
    button(r.d, 'Read with AI').click();
    await tick();
    r.gates.ai();
    await tick();
    change(r.row(0).box, '');
    r.gates.check();
    await tick();
    expect([r.row(0).tick.checked, r.row(0).box.value]).toEqual([true, 'CN']);
    r.slowChecks(false);
    r.placeButton().click();
    await tick();
    expect(r.place.mock.calls[0]?.[0][0].checked.smiles).toBe('CN');
  });
  it('while it is being checked is dropped: neither it nor the reading before it is placed', async () => {
    const r = review();
    await tick();
    r.gates.read1();
    await tick();
    expect(r.row(0).tick.checked).toBe(true);
    r.slowChecks(true);
    change(r.row(0).box, 'CCO');
    await tick();
    r.slowChecks(false);
    change(r.row(0).box, '');
    r.gates.check();
    await tick();
    expect(r.row(0).tick.checked).toBe(false);
    expect(r.row(0).box.value).toBe('');
    expect(r.placeButton().disabled).toBe(true);
    // (the reading is still there to take by hand)
    r.row(0).tick.checked = true;
    r.row(0).tick.dispatchEvent(new Event('change'));
    r.placeButton().click();
    await tick();
    expect(r.place.mock.calls[0][0].map((x: { checked: Checked }) => x.checked.smiles)).toEqual(['C']);
  });
  it('after it was checked goes back to the reading, unticked, and typing it again takes it back', async () => {
    const r = review();
    await tick();
    r.gates.read1();
    await tick();
    change(r.row(0).box, 'CCO');
    await tick();
    expect(r.row(0).tick.checked).toBe(true);
    change(r.row(0).box, '');
    await tick();
    expect(r.row(0).tick.checked).toBe(false);
    // (ticked by hand, it is the reading)
    r.row(0).tick.click();
    r.placeButton().click();
    await tick();
    expect(r.place.mock.calls[0][0].map((x: { checked: Checked }) => x.checked.smiles)).toEqual(['C']);
  });
  it('and typed again is taken again', async () => {
    const r = review();
    await tick();
    r.gates.read1();
    await tick();
    for (const [typed, on] of [['CCO', true], ['', false], ['CCO', true], ['C', true], ['', false], ['C', true]] as const) {
      change(r.row(0).box, typed);
      await tick();
      expect([typed, r.row(0).tick.checked]).toEqual([typed, on]);
    }
  });
  it('on a picture passed over because of it has the picture read', async () => {
    const r = review(2);
    await tick();
    r.slowChecks(true);
    change(r.row(1).box, 'CCO');
    await tick();
    r.slowChecks(false);
    r.gates.read1();
    await tick();
    change(r.row(1).box, '');
    await tick();
    r.gates.read2();
    await tick();
    expect([r.row(1).tick.checked, r.row(1).box.value]).toEqual([true, 'CC']);
  });
  it('unticks a reading whose SMILES is emptied', async () => {
    const r = review();
    await tick();
    r.gates.read1();
    await tick();
    change(r.row(0).box, '');
    expect(r.row(0).tick.checked).toBe(false);
    change(r.row(0).box, 'C');
    await tick();
    expect(r.row(0).tick.checked).toBe(true);
  });
  it('leaves a picture still being read to its reading', async () => {
    const r = review();
    await tick();
    change(r.row(0).box, '');
    r.gates.read1();
    await tick();
    expect([r.row(0).tick.checked, r.row(0).box.value]).toEqual([true, 'C']);
  });
});

describe('Import Structures: Deselect All while pictures are still being read', () => {
  it('leaves the ones read after it unticked, until they are selected or corrected', async () => {
    const r = review(3);
    await tick();
    r.gates.read1();
    await tick();
    button(r.d, 'Deselect All').click();
    r.gates.read2();
    await tick();
    expect([0, 1].map((i) => r.row(i).tick.checked)).toEqual([false, false]);
    change(r.row(1).box, 'CCO');
    await tick();
    expect(r.row(1).tick.checked).toBe(true);
    button(r.d, 'Select All').click();
    r.gates.read3();
    await tick();
    expect([0, 1, 2].map((i) => r.row(i).tick.checked)).toEqual([true, true, true]);
  });
});

describe('Outline View: a line made a slide of its own', () => {
  it('keeps its formulas', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    const at = d.index, doc = d.docOf(at), body = [...doc.captions.values()].find((c) => c.ph === 'body')!;
    const runs: TextRun[] = [{ text: 'First\nMade from ' }, { text: 'CO2', formula: true }, { text: '\nand ' }, { text: 'H2O', formula: true }];
    doc.edit('fill', () => doc.updateCaption(body.id, { runs }));
    const parent = document.createElement('div');
    document.body.append(parent);
    const v = new OutlineView(parent, { deck: () => d, go: () => undefined, focusSlide: () => undefined });
    v.show(true);
    const box = parent.querySelectorAll<HTMLElement>('.ol-body')[at];
    box.focus();
    const put = (v as unknown as { rows: { body: { setSelectionRange(a: number, b: number): void } }[] }).rows[at].body;
    put.setSelectionRange(8, 8);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    const made = [...d.docOf(at + 1).captions.values()];
    const formulas = (ph: string) => made.find((c) => c.ph === ph)!.runs.filter((r) => r.formula).map((r) => r.text);
    expect(formulas('title')).toEqual(['CO2']);
    expect(formulas('body')).toEqual(['H2O']);
  });
});

describe('Header and Footer: text of several lines', () => {
  const FOOTER = 'Example Lab\nExample University';
  it('is kept when something else is changed', async () => {
    const m = { ...defaultMaster(), footer: FOOTER, notesHF: { ...defaultNotesHF(), header: 'A\r\nB', footer: 'C\nD' } };
    const got = editHeaderFooter(m, { layout: 'title-content' }, 1);
    labelled(last(), 'Slide number').click();
    submit(last());
    const r = (await got)!;
    expect(r.master.footer).toBe(FOOTER);
    expect([r.master.notesHF!.header, r.master.notesHF!.footer]).toEqual(['A\r\nB', 'C\nD']);
  });
  it('can be changed line by line', async () => {
    const got = editHeaderFooter({ ...defaultMaster(), footer: FOOTER }, { layout: 'title-content' }, 1);
    const box = last<HTMLTextAreaElement>('textarea');
    expect(box.value).toBe(FOOTER);
    change(box, 'Example Lab\nAnother line');
    submit(last());
    expect((await got)!.master.footer).toBe('Example Lab\nAnother line');
  });
});

describe('Structure from Name: the name changed while it is being read', () => {
  it('keeps the window open for the new name, and the old one is not inserted', async () => {
    const asked: { name: string; done: () => void; closed: () => boolean }[] = [];
    const inserted: string[] = [];
    new NameDialog((name, closed) => new Promise((r) => { asked.push({ name, closed, done: () => { if (!closed()) inserted.push(name); r(null); } }); }), () => false).open();
    const d = last(), input = d.querySelector('textarea')!;
    input.value = 'toluene';
    submit(d);
    await tick();
    input.value = 'benzene';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    asked[0].done();
    await tick();
    expect(inserted).toEqual([]);
    expect(d.isConnected).toBe(true);
    expect(input.value).toBe('benzene');
    submit(d);
    await tick();
    asked[1].done();
    await tick();
    expect(inserted).toEqual(['benzene']);
    expect(d.isConnected).toBe(false);
  });
  it('takes the new name at once, without waiting for the old one', async () => {
    const convert = vi.fn(() => new Promise<null>(() => undefined));
    new NameDialog(convert as never, () => false).open();
    const d = last(), input = d.querySelector('textarea')!;
    input.value = 'toluene';
    submit(d);
    input.value = 'benzene';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    submit(d);
    expect(convert.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['toluene', 'benzene']);
  });
});

describe('Drawing Style: scheme settings the style sets itself', () => {
  const SCHEME = { textAlign: 'center', textAlignBelow: null, textAlignResults: null, listLeft: true, fit: false } as const;
  const edit = async (scheme: DocStyle['scheme'], how: (d: Element) => void) => {
    const got = editDrawingStyle({ current: { ...ACS_1996, scheme }, own: [], kindPlural: 'canvases', where: 'this canvas', isDefault: false, hasStructures: false });
    how(last());
    submit(last());
    return (await got)!.style.scheme;
  };
  const bond = (d: Element) => change([...d.querySelectorAll('.md-row')].find((r) => r.textContent!.trim().startsWith('Bond length'))!.querySelector('input')!, '20');
  it('stay set where Settings says the same, when something else is changed', async () => {
    const { schemePrefs } = await import('../src/chem/scheme-layout');
    const same = { ...SCHEME, textAlign: schemePrefs.textAlign, fit: schemePrefs.fit };
    expect(await edit(same, bond)).toEqual(same);
  });
  it('are not added to a style that sets none', async () => {
    expect(await edit(undefined, bond)).toBeUndefined();
  });
});

describe('Set Up Show: From the first slide to the last', () => {
  const run = async (s: ShowSetup | undefined, how: (d: Element) => void = () => undefined) => { const got = setUpShow(s, [], 5); how(last()); submit(last()); return (await got)!; };
  it('stays a range when another option is changed', async () => {
    const got = await run({ type: 'speaker', from: 1, to: 5 }, (d) => { labelled(d, 'Show without animation').click(); });
    expect(got).toMatchObject({ from: 1, to: 5, noAnimation: true });
  });
  it('and All stays All', async () => {
    const got = await run({ type: 'speaker' });
    expect([got.from, got.to]).toEqual([undefined, undefined]);
  });
});

describe('Template pictures', () => {
  const said = (t: object) => { const x = document.createElement('div'); x.innerHTML = templateIcon({ id: 't', name: 't', group: 'own', attach: 0, ...t } as never, 80); return [...x.querySelectorAll('text')].map((e) => e.textContent).join('|'); };
  it('give the O of an amine oxide drawn with an arrow no hydrogens', () => {
    // no source needed: trimethylamine N-oxide is (CH3)3N+–O−, its O bonded to N alone with no hydrogen
    expect(said({ atoms: [[0, 0, 'N'], [1, 0, 'O'], [-1, 0, 'C'], [0, 1, 'C'], [0, -1, 'C']], bonds: [[0, 1, 1, 'dative'], [0, 2, 1], [0, 3, 1], [0, 4, 1]] })).toBe('N|O');
  });
  it('keep the hydrogens of water giving its pair to a metal, and of ammonia to boron', () => {
    // no source needed: H2O→M and H3N→BF3 are Lewis adducts of whole molecules
    expect(said({ atoms: [[0, 0, 'O'], [1, 0, 'Zn']], bonds: [[0, 1, 1, 'dative']] })).toMatch(/H.*2/);
    expect(said({ atoms: [[0, 0, 'N'], [1, 0, 'B'], [2, 0, 'F'], [1, 1, 'F'], [1, -1, 'F']], bonds: [[0, 1, 1, 'dative'], [1, 2, 1], [1, 3, 1], [1, 4, 1]] })).toMatch(/H.*3/);
  });
  it('give the oxygens of a carboxylate bonded through its middle no hydrogens', () => {
    // no source needed: acetate, CH3CO2−, has no hydrogen on oxygen
    const s = said({ atoms: [[0, 0, 'O'], [0.87, 0.5, 'C'], [1.74, 0, 'O'], [0.87, 1.5, 'C'], [0.87, -1.2, 'Zn']], bonds: [[0, 1, 1], [1, 2, 2], [1, 3, 1]], hapto: [[4, [0, 1, 2]]] });
    expect(s.split('|').sort()).toEqual(['O', 'O', 'Zn']);
  });
  it('give the O of an amine oxide written in a label with two nitrogens no hydrogens where the arrow is attached to one', () => {
    // no source needed: an N-oxide's O is bonded to N alone with no hydrogen
    const of = (joins?: [number, number, number][]) => said({ atoms: [[0, 0, 'C', 0, 'Me2NCH2NMe2'], [0, 1.5, 'O']], bonds: [[0, 1, 1, 'dative']], ...(joins ? { joins } : {}) });
    expect(of([[0, 3, 0]])).toMatch(/\|O$/);
  });
  it('aim a bond at the letter of a label it meets, as the drawing does', () => {
    // no source needed: only where a line is drawn is checked
    const t = { atoms: [[0, 0, 'N', 0, 'NH2CH2CH2'], [0, 2, 'C']], bonds: [[0, 1, 1]] };
    const from = (joins?: [number, number, number][]) => {
      const x = document.createElement('div');
      x.innerHTML = templateIcon({ id: 't', name: 't', group: 'own', attach: 0, ...t, ...(joins ? { joins } : {}) } as never, 200, 30);
      const l = x.querySelector('line')!;
      // (its upper end, at the label)
      return Number(Number(l.getAttribute('y1')) < Number(l.getAttribute('y2')) ? l.getAttribute('x1') : l.getAttribute('x2'));
    };
    // (the last C of the label is its seventh character, counted from 0: 6)
    expect(from([[0, 6, 0]])).toBeGreaterThan(from() + 20);
  });
});

describe('Dashboard: Drill Up on a treemap in the chart panel', () => {
  it('takes its filter off the other tiles too', () => {
    const tile = { id: 1, kind: 'chart', x: 0, y: 0, w: 4, h: 4, chart: { kind: 'treemap', path: ['a', 'b'], x: {}, y: {}, series: [] }, pick: [{ level: 0, value: 'a' }, { level: 1, value: 'b' }] };
    const update = vi.fn();
    const charts: { target: { set(c: unknown, l: string): void } | null } = { target: null };
    const ui = new DashboardUi({ view: { sheet: { dashboard: { tiles: [tile] } }, wb: { sheets: [] }, dash: { update } }, charts, flash: () => undefined } as never);
    ui.bindChart(1);
    const { path: _path, ...whole } = tile.chart;
    charts.target!.set(whole, 'Drill Up');
    expect(update.mock.calls[0][1]).toHaveProperty('pick', undefined);
    update.mockClear();
    charts.target!.set({ ...tile.chart, path: ['a'] }, 'Drill Up');
    expect(update.mock.calls[0][1].pick).toEqual([{ level: 0, value: 'a' }]);
    update.mockClear();
    charts.target!.set({ ...tile.chart, background: 'none' }, 'Chart Background');
    expect('pick' in update.mock.calls[0][1]).toBe(false);
  });
});

describe('Playback: Hide During Show with When Clicked On', () => {
  const open = (m: object) => { const got = editMedia({ src: 'data:audio/mpeg;base64,AAAA', audio: true, ...m } as never); const d = last(); return { got, d, hide: labelled(d, 'Hide During Show'), start: [...d.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'click'))! }; };
  it('starts a sound by itself once its loudspeaker is hidden, as nothing is left to click', async () => {
    const { got, d, hide, start } = open({ start: 'click' });
    hide.click();
    expect(start.value).toBe('auto');
    button(d, 'Apply').click();
    const m = (await got)!;
    expect([m.hide, m.start]).toEqual([true, undefined]);
  });
  it('starts one saved with both by itself', async () => {
    const { got, d } = open({ hide: true, start: 'click' });
    button(d, 'Apply').click();
    const m = (await got)!;
    expect([m.hide, m.start]).toEqual([true, undefined]);
  });
  it('shows the loudspeaker once a click is to start it', async () => {
    const { got, d, hide, start } = open({ hide: true });
    change(start, 'click');
    expect(hide.checked).toBe(false);
    button(d, 'Apply').click();
    const m = (await got)!;
    expect([m.hide, m.start]).toEqual([undefined, 'click']);
  });
});

describe('A sound saved with its icon hidden and to start when clicked', () => {
  it('starts by itself in the show', () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const shown = (hide: boolean) => {
      play.mockClear();
      const deck = new Deck(), host = document.createElement('div'), canvas = document.createElement('canvas');
      deck.addSlide('blank', 0);
      deck.docOf(0).edit('s', () => { deck.docOf(0).addShape({ kind: 'picture', x1: 10, y1: 10, x2: 40, y2: 40, src: '', video: { src: 'a.mp3', audio: true, start: 'click', ...(hide ? { hide } : {}) } } as never); });
      host.append(canvas);
      document.body.append(host);
      const p = new Player(canvas, deck);
      p.resize(960, 540, 1);
      p.show(0);
      p.paint();
      return play.mock.calls.length > 0;
    };
    try { expect([shown(true), shown(false)]).toEqual([true, false]); } finally { play.mockRestore(); }
  });
});

describe('Picture Format applied before the picture has loaded', () => {
  const ratioOf = (d: Element) => [...d.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'own'))!;
  it('still crops to the proportions chosen', async () => {
    const got = pictureFormat({ src: 'p.png', w: 200, h: 100 });
    change(ratioOf(last()), '1');
    submit(last());
    // (the window waits for it, so nothing else is changed meanwhile)
    expect(document.querySelector('dialog')).not.toBeNull();
    picture.load!({ naturalWidth: 400, naturalHeight: 200 });
    expect(await got).toMatchObject({ ratio: 1, aspect: 1, crop: { l: 0.25, t: 0, r: 0.25, b: 0 } });
    expect(document.querySelector('dialog')).toBeNull();
  });
  it('changes nothing when Cancel is pressed while it waits', async () => {
    const got = pictureFormat({ src: 'p.png', w: 200, h: 100 });
    change(ratioOf(last()), '1');
    submit(last());
    last().dispatchEvent(new Event('close'));
    picture.load!({ naturalWidth: 400, naturalHeight: 200 });
    expect(await got).toBeNull();
  });
  it('and its other settings go in when it can\'t be read', async () => {
    const got = pictureFormat({ src: 'p.png', w: 200, h: 100 });
    change(ratioOf(last()), '1');
    submit(last());
    picture.fail!(new Error('no'));
    expect(await got).toEqual({ fx: undefined, ratio: 1 });
  });
});

describe('Highlight styles of your own', () => {
  const L = looks as typeof looks & { withLook?: unknown };
  const names = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Style ${i}`, style: {} }));
  it('are saved only as many as are kept', () => {
    expect(typeof L.withLook).toBe('function');
    expect(looks.withLook(names(looks.MAX_LOOKS), { name: 'One more', style: {} })).toBeNull();
    // (one of the same name is replaced, and one fewer leaves room)
    expect(looks.withLook(names(looks.MAX_LOOKS), { name: 'Style 3', style: { smooth: true } })).toHaveLength(looks.MAX_LOOKS);
    expect(looks.parseLooks(looks.withLook(names(looks.MAX_LOOKS - 1), { name: 'One more', style: {} }))).toHaveLength(looks.MAX_LOOKS);
  });
  it('with a long name saved beside one alike as far as it is kept replace nothing', () => {
    const one = looks.withLook([], { name: `${'y'.repeat(73)} ${'y'.repeat(20)}1`, style: {} })!, two = looks.withLook(one, { name: `${'y'.repeat(73)} ${'y'.repeat(20)}2`, style: {} })!;
    expect(two.map((l) => l.name)).toEqual([one[0].name, `${'y'.repeat(73)} (2)`]);
  });
  it('with long names alike at first stay apart', () => {
    const long = 'x'.repeat(90);
    const got = looks.parseLooks([{ name: `${long}1`, style: {} }, { name: `${long}2`, style: {} }]).map((l) => l.name);
    expect(got).toHaveLength(2);
    expect(new Set(got).size).toBe(2);
    expect(Math.max(...got.map((n) => n.length))).toBeLessThanOrEqual(80);
  });
});

describe('References: a library with many references selected', () => {
  it('looks through the library once, not once for each', () => {
    let reads = 0;
    const all = Array.from({ length: 400 }, (_, i) => new Proxy({ ...blankRef('article', `r${i}`), tags: [], collections: [] }, { get: (t, k) => { if (k === 'id') reads++; return Reflect.get(t, k); } }));
    const lib = { now: { references: all, collections: [], compounds: [] }, problem: '', onChange: () => () => undefined, on: () => () => undefined };
    const panel = libraryHolder(lib as never, { files: () => [], flash: () => undefined } as never).panel!({ picked: () => all, select: () => undefined, refresh: () => undefined, flash: () => undefined } as never);
    reads = 0;
    panel.update();
    expect(reads).toBeLessThan(all.length * 10);
  });
});

describe('References: a file imported while another list is chosen', () => {
  it('goes to the list it was imported for', async () => {
    const lists: Record<string, ReturnType<typeof blankRef>[]> = { 1: [], 2: [{ ...blankRef('article', 'b'), title: 'B' }] };
    const holder = (key: string) => ({ key, name: key, kind: 'Document', refs: () => lists[key], setRefs: (_l: string, r: never[]) => { lists[key] = r; }, citeStyle: () => 'acs', citeOptions: () => undefined, setStyle: () => undefined, uses: () => new Map(), useText: () => '', deleteNote: () => '' }) as unknown as RefHolder;
    const both = [holder('1'), holder('2')];
    let give: (f: { name: string; text: string }) => void = () => undefined;
    const w = new ReferencesDialog({ holders: () => both, current: () => '1', flash: () => undefined, pickFile: () => new Promise((r) => { give = r; }) });
    void w.open();
    button(last(), 'Import BibTeX / RIS…').click();
    document.querySelector<HTMLElement>('tr[data-id="b"]')!.click();
    give({ name: 'refs.bib', text: '@article{k, author = {Doe, Jane}, title = {New}, year = 2020}' });
    await tick();
    expect([lists[1].map((r) => r.title), lists[2].map((r) => r.title)]).toEqual([['New'], ['B']]);
  });
});

describe('Slide show: Previous out of a slide zoom', () => {
  const actions = () => {
    const deck = { slides: Array.from({ length: 30 }, (_, i) => ({ id: i + 1 })) };
    const player: { i: number; zoom: ReturnType<typeof vi.fn>; after(i: number): number; beforeNextSlide?: () => boolean; first: number; last: number; slidePlace: object } = { i: 1, zoom: vi.fn(), after: (i) => i + 1, first: 0, last: 29, slidePlace: {} };
    const a = new ShowActions(deck as never, player as never, document.createElement('canvas'), { go: () => undefined, zoomed: () => undefined } as never);
    // (the show notes each change of slide, a zoom's own while it is made)
    player.zoom.mockImplementation((i: number) => { player.i = i; a.noteSlide(i); });
    return { a, player, to: (i: number) => { player.i = i; a.noteSlide(i); } };
  };
  const rect = { x1: 0, y1: 0, x2: 10, y2: 10 };
  it('forgets the way back, so the next slide follows', () => {
    const { a, player, to } = actions();
    a.follow('#slide=5', { back: true, to: '#slide=7', rect });
    to(3);
    to(2);
    expect(player.beforeNextSlide!()).toBe(false);
  });
  it('keeps the outer ways back when only the innermost is left', () => {
    const { a, player, to } = actions();
    a.follow('#slide=5', { back: true, to: '#slide=7', rect });
    to(5);
    a.follow('#slide=21', { back: true, to: '#slide=22', rect });
    to(20);
    a.follow('#slide=25', { back: true, to: '#slide=26', rect });
    to(24);
    // (Previous out of the innermost, to the slide it started from and on to its zoom's end)
    to(20);
    to(21);
    expect(player.beforeNextSlide!()).toBe(true);
    to(5);
    to(6);
    expect(player.beforeNextSlide!()).toBe(true);
    expect(player.i).toBe(1);
  });
  it('keeps both ways back of a zoom inside a zoom', () => {
    const { a, player, to } = actions();
    a.follow('#slide=5', { back: true, to: '#slide=7', rect });
    to(5);
    a.follow('#slide=21', { back: true, to: '#slide=22', rect });
    to(21);
    expect(player.beforeNextSlide!()).toBe(true);
    expect(player.i).toBe(5);
    to(6);
    expect(player.beforeNextSlide!()).toBe(true);
    expect(player.i).toBe(1);
  });
});

describe('Speaker notes: bullets on many lines', () => {
  type Edits = { at: number; remove: number; insert: string }[];
  const box = (text: string) => { const el = document.createElement('div'); document.body.append(el); const r = new RichInput(el as never); r.setText(text, [...text].map((_, i) => (i % 3 ? {} : { bold: true }))); return r; };
  const looksOf = (r: RichInput) => (r as unknown as { looks: object[] }).looks;
  /** The edits put in one by one, from the end back. */
  const plainly = (text: string, had: object[], edits: Edits) => {
    let t = text, l = had;
    for (const e of [...edits].sort((a, b) => b.at - a.at)) {
      const like = l[e.at - 1] ?? l[e.at + e.remove] ?? {};
      t = t.slice(0, e.at) + e.insert + t.slice(e.at + e.remove);
      l = [...l.slice(0, e.at), ...Array.from({ length: e.insert.length }, () => ({ ...like })), ...l.slice(e.at + e.remove)];
    }
    return { t, l };
  };
  it.each([
    [[{ at: 0, remove: 0, insert: '• ' }, { at: 4, remove: 1, insert: '- ' }, { at: 9, remove: 0, insert: '!' }]],
    [[{ at: 6, remove: 2, insert: '' }, { at: 2, remove: 0, insert: 'ab' }, { at: 2, remove: 0, insert: 'cd' }]],
  ] as [Edits][])('give the text and looks they gave one by one: %j', (edits) => {
    const r = box('one\ntwo\nthree'), want = plainly('one\ntwo\nthree', looksOf(r), edits);
    r.setRangeTexts(edits);
    expect([r.value, looksOf(r)]).toEqual([want.t, want.l]);
  });
  it('do not copy the whole text for each line', () => {
    const r = box('ab\n'.repeat(2000));
    let copied = 0;
    const slice = Array.prototype.slice, size = looksOf(r).length;
    Array.prototype.slice = function (this: unknown[], ...a: []) { const out = slice.apply(this, a); copied += out.length; return out; };
    try { r.setRangeTexts(Array.from({ length: 2000 }, (_, i) => ({ at: i * 3, remove: 0, insert: '• ' }))); } finally { Array.prototype.slice = slice; }
    expect(copied).toBeLessThan(size * 20);
    expect(r.value.startsWith('• ab\n• ab\n')).toBe(true);
  });
});
