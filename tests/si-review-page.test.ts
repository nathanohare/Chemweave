// @vitest-environment jsdom
// The Review tab on the page of a shared SI project: the Reviewing Pane, the marks and the ribbon.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiProject } from '../src/si/project';
import type { Reviewed } from '../src/si/share/session';
import { SiMode } from '../src/ui/si-mode';
import { C, C2 } from './si-merge-helpers';
import { settle } from './si-share-cloud';
import { two, type Program } from './si-share-program';

const tick = (ms = 60): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const $ = <T extends HTMLElement = HTMLElement>(s: string): T | null => document.querySelector<T>(s);
const texts = (s: string): string[] => [...document.querySelectorAll(s)].map((x) => (x.textContent ?? '').replace(/\s+/g, ' ').trim());
beforeEach(() => { localStorage.clear(); localStorage.setItem('si.livePreview', 'off'); });
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

/** The page of `at`'s program, as main.ts shows it. */
async function page(at: Program) {
  document.body.innerHTML = '<div id="work"></div>';
  const flashes: string[] = [];
  const host: Record<string, unknown> = { contentsOf: () => null, pictureOf: () => '', analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null, flash: (t: string) => { flashes.push(t); } };
  const m = new SiMode(new Proxy(host, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
  const show = (pick: unknown = { kind: 'project' }): void => m.show({ id: 1, mode: 'si', name: 'x', si: at.project, sheetState: { pick } } as never);
  // (a page fills in what it can when it is first shown)
  for (const id of [C, C2]) { show({ kind: 'compound', id }); await tick(150); }
  show();
  let touched = 0;
  const run = async (f: () => Promise<Reviewed>): Promise<Reviewed> => { const got = await f(); if (got.isIn) touched++; return got; };
  const share = async (p: SiProject = at.project): Promise<void> => { at.live.show(m.screenOf(p, () => false)); await m.showShared(p, at.live, run); };
  await tick(100);
  const cmd = async (c: string): Promise<void> => { await (m as unknown as { run(c: string): Promise<void> }).run(c); await tick(); };
  return { m, flashes, share, cmd, show, touched: () => touched, undo: async (redo = false) => { await m.undo(redo); await tick(); } };
}
/** Both typed a yield of C (a conflict), and B one of C2 (an update); A's page has it all. */
async function changed() {
  const t = await two(), { a, b, cloud } = t, at = await page(a);
  await at.share();
  await a.set(C, '94'); await b.set(C, '91'); await b.set(C2, '83');
  await a.live.save(); settle(cloud); await b.live.save(); settle(cloud); await a.live.save(); at.m.reviewNow(a.project); await tick();
  return { ...t, page: at };
}
const press = async (scope: string, text: string): Promise<void> => { const b = [...document.querySelectorAll<HTMLButtonElement>(`${scope} button`)].find((x) => x.textContent === text); if (!b) throw new Error(`no ${text} in ${scope}: ${texts(scope).join(' | ')}`); expect(b.disabled).toBe(false); b.click(); await tick(150); };
const tabs = (): string[] => texts('.si-review-tabs button');
const news = (): string[] => texts('.si-news');
const isOff = (c: string): boolean => $<HTMLButtonElement>(`[data-si="${c}"]`)!.disabled;

describe('the Review tab', () => {
  it('is there only while the project is shared', async () => {
    const { a } = await two(), at = await page(a);
    const seen = (): unknown[] => [[...document.querySelectorAll<HTMLElement>('[data-si-shared]')].map((g) => g.hidden), $('.si-review')?.hidden ?? true];
    expect(seen()).toEqual([[true, true], true]);
    await at.share();
    expect(seen()).toEqual([[false, false], false]);
    expect([tabs(), news(), isOff('review-accept'), isOff('review-next')]).toEqual([['Conflicts (0)', 'Updates (0)', 'Reviewed (0)'], [], true, true]);
    await at.m.showShared(a.project, null);
    expect(seen()).toEqual([[true, true], true]);
  });

  it('lists conflicts and updates, counts them in the tree, and marks the fields on the page', async () => {
    const { page: at } = await changed();
    expect([tabs(), news().sort()]).toEqual([['Conflicts (1)', 'Updates (1)', 'Reviewed (0)'], ['1', '1']]);
    expect(texts('.si-review-card .si-review-v')).toEqual([expect.stringContaining('94'), expect.stringContaining('91')]);
    at.show({ kind: 'compound', id: C }); await tick();
    expect(texts('.si-field[data-key="yield"].si-review-c .si-review-mark')).toEqual([expect.stringMatching(/^B.*91/)]);
    at.show({ kind: 'compound', id: C2 }); await tick();
    expect(texts('.si-field[data-key="yield"].si-review-u .si-review-mark')).toEqual([expect.stringMatching(/^B/)]);
    const d = $<HTMLSelectElement>('[data-si-review="display"]')!, pick = async (v: string): Promise<number[]> => { d.value = v; d.dispatchEvent(new Event('change', { bubbles: true })); await tick(); return [document.querySelectorAll('.si-review-mark').length, document.querySelectorAll('.si-review-u').length]; };
    expect([await pick('simple'), await pick('none'), await pick('all')]).toEqual([[0, 1], [0, 0], [1, 1]]);
  });

  it('accepts a conflict from its card; Undo opens it again and Redo accepts it again', async () => {
    const { a, page: at } = await changed();
    at.show({ kind: 'compound', id: C }); await tick();
    await press('.si-review-card', 'Accept');
    expect([a.get(C), tabs(), at.touched()]).toEqual(['91', ['Conflicts (0)', 'Updates (1)', 'Reviewed (1)'], 1]);
    await at.undo();
    expect([a.get(C), tabs(), at.flashes]).toEqual(['94', ['Conflicts (1)', 'Updates (1)', 'Reviewed (0)'], ['Undid Accept.']]);
    await at.undo(true);
    expect([a.get(C), tabs()[0]]).toEqual(['91', 'Conflicts (0)']);
  });

  it('waits for what is being typed or coming in, instead of telling the person to click again', async () => {
    const { a, page: at } = await changed();
    at.show({ kind: 'compound', id: C }); await tick();
    const waits: number[] = [];
    (at.m as unknown as { review: { rest: (ms: number) => Promise<void> } }).review.rest = async (ms) => { waits.push(ms); };
    // (the working copy can't take it yet: twice, as while a table is being typed in)
    const live = a.live as unknown as { review: (...x: never[]) => Promise<Reviewed> }, was = live.review.bind(live);
    let n = 0;
    live.review = async (...x: never[]) => (n++ < 2 ? { isIn: false, isChanged: false, made: [], left: [], stuck: [], missing: [], problems: [{ what: 'later', where: '' }] } : was(...x));
    await press('.si-review-card', 'Accept');
    expect([waits, a.get(C), at.flashes]).toEqual([[100, 200], '91', []]);
  });

  it('rejects an update from its mark on the page, with Undo; Accept only marks it as seen', async () => {
    const { a, page: at } = await changed(), was = (await two()).a.get(C2);
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-mark', 'Reject');
    expect([a.get(C2), tabs()[1]]).toEqual([was, 'Updates (0)']);
    await at.undo();
    expect([a.get(C2), tabs()[1]]).toEqual(['83', 'Updates (1)']);
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-mark', 'Accept');
    // (and it goes on to the conflict)
    expect([a.get(C2), tabs(), (at.m as unknown as { pick: unknown }).pick]).toEqual(['83', ['Conflicts (1)', 'Updates (0)', 'Reviewed (1)'], { kind: 'compound', id: C }]);
    await at.undo();
    expect([a.get(C2), tabs()[1]]).toEqual(['83', 'Updates (1)']);
  });

  it('goes to the next with Accept, and does all shown as one step', async () => {
    const { a, page: at } = await changed();
    await at.cmd('review-next');
    expect((at.m as unknown as { pick: unknown }).pick).toEqual({ kind: 'compound', id: C });
    await at.cmd('review-reject');
    expect([a.get(C), tabs(), (at.m as unknown as { pick: unknown }).pick]).toEqual(['94', ['Conflicts (0)', 'Updates (1)', 'Reviewed (1)'], { kind: 'compound', id: C2 }]);
    await at.undo();
    await at.cmd('review-accept-all');
    expect([a.get(C), tabs()]).toEqual(['91', ['Conflicts (0)', 'Updates (0)', 'Reviewed (2)']]);
    await at.undo();
    expect([a.get(C), tabs()]).toEqual(['94', ['Conflicts (1)', 'Updates (1)', 'Reviewed (0)']]);
  });

  it('sends the comment given with a decision, and Reopen opens it for everyone', async () => {
    const { a, b, cloud, page: at } = await changed();
    await press('.si-review-card', 'Add Comment');
    const t = $<HTMLTextAreaElement>('.si-review-why')!;
    t.value = 'Weighed <b>again</b>'; t.dispatchEvent(new Event('input', { bubbles: true }));
    await press('.si-review-card', 'Accept with Comment');
    expect(at.flashes).toEqual([]);
    await press('.si-review-tabs', 'Reviewed (1)');
    expect(texts('.si-review-card')).toEqual([expect.stringContaining('A: Weighed <b>again</b>')]);
    await a.live.save(); settle(cloud); await b.live.save(); settle(cloud);
    expect(b.live.session.state.conflicts.map((c) => [c.state, c.decisions.map((d) => d.note)])).toEqual([[expect.not.stringMatching(/^open$/), ['Weighed <b>again</b>']]]);
    await press('.si-review-card', 'Reopen');
    expect([a.get(C), tabs()[0]]).toEqual(['94', 'Conflicts (1)']);
  });

  it('remembers on this computer what was seen', async () => {
    const { a, page: at } = await changed();
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-mark', 'Accept');
    const next = await page(a); await next.share();
    expect(tabs().slice(0, 2)).toEqual(['Conflicts (1)', 'Updates (0)']);
  });

  it('keeps one count for each person, not one for each card, once all updates were seen', async () => {
    const { a, page: at } = await changed(), key = `chemweave-si-seen:${a.live.session.historyId}`;
    const kept = (): { base: Record<string, number>; cards: Record<string, unknown> } => JSON.parse(localStorage.getItem(key)!) as never;
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-mark', 'Accept');
    expect(Object.keys(kept().cards)).toHaveLength(1);
    // (what another window saw that has not come in here yet stays)
    localStorage.setItem(key, JSON.stringify({ base: { ...kept().base, 'other.1': 7 }, cards: { ...kept().cards, x: { 'other.2': 3 } } }));
    const next = await page(a); await next.share();
    expect(Object.keys(kept().cards)).toEqual(['x']);
    expect(kept().base['other.1']).toBe(7);
    expect(tabs().slice(0, 2)).toEqual(['Conflicts (1)', 'Updates (0)']);
  });

  it('says which change a comment sent with Accept was written on', async () => {
    const { a, page: at } = await changed();
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-tabs', 'Updates (1)'); await press('.si-review-card', 'Add Comment');
    const t = $<HTMLTextAreaElement>('.si-review-why')!;
    t.value = 'Checked against the log'; t.dispatchEvent(new Event('input', { bubbles: true }));
    await press('.si-review-card', 'Accept with Comment');
    const note = a.live.session.state.entries.at(-1)!.note!;
    // (the change it was written about: everyone has it on the card that shows that change, and on no other of the field)
    expect([note.text, a.live.session.state.entries.some((e) => e.id === note.on)]).toEqual(['Checked against the log', true]);
  });

  it('takes back a comment’s Accept, and goes on to the step before it', async () => {
    const { a, page: at } = await changed();
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-tabs', 'Updates (1)'); await press('.si-review-card', 'Add Comment');
    const t = $<HTMLTextAreaElement>('.si-review-why')!;
    t.value = 'Good'; t.dispatchEvent(new Event('input', { bubbles: true }));
    await press('.si-review-card', 'Accept with Comment');
    expect(a.live.session.state.entries.at(-1)!.note?.text).toBe('Good');
    await at.undo();
    expect([tabs()[1], at.flashes.at(-1)]).toEqual(['Updates (1)', 'Undid Accept.']);
    // (the yield typed before)
    await at.undo();
    expect(a.get(C)).not.toBe('94');
  });

  it('says once that a decision can’t be undone, and then undoes the change before it', async () => {
    const { a, b, cloud, page: at } = await changed();
    await press('.si-review-card', 'Accept');
    await a.live.save(); settle(cloud); await b.live.save();
    await b.set(C, '77'); await b.live.save(); settle(cloud); await a.live.save(); await tick(150);
    expect(a.get(C)).toBe('77');
    await at.undo();
    expect([a.get(C), at.flashes.at(-1)]).toEqual(['77', expect.stringContaining('changed again since')]);
    const n = at.flashes.length;
    await at.undo();
    expect(at.flashes.slice(n).join()).not.toContain('What was decided');
  });

  it('forgets how to undo decisions once the project is saved as another file, and keeps what was seen', async () => {
    const { a, page: at } = await changed();
    await press('.si-review-card', 'Accept');
    const kept = a.live;
    void at.m.showShared(a.project, null);
    Object.defineProperty(kept.session, 'historyId', { value: 'another', configurable: true });
    await at.share();
    expect(tabs().slice(0, 2)).toEqual(['Conflicts (0)', 'Updates (1)']);
    const n = a.live.session.state.entries.length;
    await at.undo();
    expect([at.flashes.at(-1)?.includes('Undid Accept'), a.live.session.state.entries.length]).toEqual([false, n]);
  });

  it('changes nothing in a project that is read-only', async () => {
    const { a, page: at } = await changed();
    a.project.readOnly = true; at.m.reviewNow(a.project);
    expect([isOff('review-accept'), isOff('review-accept-all'), [...document.querySelectorAll<HTMLButtonElement>('.si-review-acts button')].every((x) => x.disabled)]).toEqual([true, true, true]);
  });
});

describe('comments, marks and the width of the Reviewing Pane', () => {
  it('keeps a comment being written when someone else decides that card, on the card under Reviewed', async () => {
    const { a, b, cloud, page: at } = await changed();
    await press('.si-review-card', 'Add Comment');
    const t = $<HTMLTextAreaElement>('.si-review-why')!;
    t.value = 'Weighed again'; t.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    // (the other person settles the conflict, so the card this comment is on is decided)
    const [c] = b.live.session.state.conflicts.filter((x) => x.state === 'open');
    await b.live.review([{ decide: c.id, choice: 'accept' }]);
    await b.live.save(); settle(cloud); await a.live.save(); settle(cloud);
    at.m.reviewNow(a.project); await tick(150);
    expect(tabs()[0]).toBe('Conflicts (0)');
    expect($<HTMLTextAreaElement>('.si-review-why')?.value).toBe('Weighed again');
    expect([...document.querySelectorAll('.si-review-tabs button')].find((x) => x.getAttribute('aria-selected') === 'true')?.textContent).toContain('Reviewed');
    // (and it can be sent from there, and the other person sees it on that card)
    await press('.si-review-card', 'Comment');
    expect(texts('.si-review-card')).toEqual([expect.stringContaining('Weighed again')]);
    // (nor is the pane held on Reviewed: the other tabs can be opened again)
    await press('.si-review-tabs', tabs()[1]);
    expect([...document.querySelectorAll('.si-review-tabs button')].find((x) => x.getAttribute('aria-selected') === 'true')?.textContent).toContain('Updates');
  });

  it('puts a comment on a card whose old version was put back, and leaves what another window saw', async () => {
    const { a, page: at } = await changed();
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-mark', 'Reject');
    await press('.si-review-tabs', 'Reviewed (1)');
    await press('.si-review-card', 'Add Comment');
    const t = $<HTMLTextAreaElement>('.si-review-why')!;
    t.value = 'Put back on purpose'; t.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    await press('.si-review-card', 'Comment');
    expect(texts('.si-review-card')).toEqual([expect.stringContaining('Put back on purpose')]);
    // (Undo takes the decision back and leaves what another window of the same project marked as seen)
    const key = `chemweave-si-seen:${a.live.session.historyId}`;
    const mine = JSON.parse(localStorage.getItem(key)!) as { base: Record<string, number> };
    localStorage.setItem(key, JSON.stringify({ base: { ...mine.base, 'other.1': 7 }, cards: {} }));
    await press('.si-review-tabs', tabs()[0]);
    at.show({ kind: 'compound', id: C }); await tick();
    await press('.si-review-card', 'Accept');
    await at.undo();
    expect(tabs()[0]).toBe('Conflicts (1)');
    expect((JSON.parse(localStorage.getItem(key)!) as { base: Record<string, number> }).base['other.1']).toBe(7);
  });

  it('puts a comment on a card that was decided, for everyone, without changing the project', async () => {
    const { a, b, cloud, page: at } = await changed();
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-mark', 'Accept');
    await press('.si-review-tabs', 'Reviewed (1)');
    await press('.si-review-card', 'Add Comment');
    const t = $<HTMLTextAreaElement>('.si-review-why')!;
    t.value = 'Checked the trace'; t.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    await press('.si-review-card', 'Comment');
    expect(texts('.si-review-card')).toEqual([expect.stringContaining('Checked the trace')]);
    await a.live.save(); settle(cloud); await b.live.save(); settle(cloud);
    expect(b.live.session.state.entries.some((e) => e.note?.text === 'Checked the trace')).toBe(true);
  });

  it('leaves the box a comment is being written in where it is, so nothing of the page is undone', async () => {
    const { page: at } = await changed();
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-mark', 'Accept');
    await press('.si-review-tabs', 'Reviewed (1)');
    await press('.si-review-card', 'Add Comment');
    const t = $<HTMLTextAreaElement>('.si-review-why')!;
    t.focus(); t.value = 'Looked at the trace'; t.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    // (the same box, still the one being typed in: the pane is not made again under it)
    expect($('.si-review-why')).toBe(t);
    expect(document.activeElement).toBe(t);
    // (the button alone changes: the comment can be sent now)
    expect([...document.querySelectorAll<HTMLButtonElement>('.si-review-card button')].find((x) => x.textContent === 'Comment')?.disabled).toBe(false);
  });

  it('keeps a comment being written on an open card when the other person changes that field again', async () => {
    const { a, b, cloud, page: at } = await changed();
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-tabs', tabs()[1]);
    await press('.si-review-card', 'Add Comment');
    const t = $<HTMLTextAreaElement>('.si-review-why')!;
    t.value = 'Which run is this?'; t.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    // (the other person saves once more on that very field, so the card has a change more than it had)
    await b.set(C2, '85'); await b.live.save(); settle(cloud); await a.live.save(); at.m.reviewNow(a.project); await tick(150);
    expect($<HTMLTextAreaElement>('.si-review-why')?.value).toBe('Which run is this?');
  });

  it('keeps a comment being written on the card it was started on, and not on a later change of the same field', async () => {
    const { a, b, cloud, page: at } = await changed();
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-mark', 'Accept');
    // (the same field is changed again by the other person, so there is a card of its own for it under Updates)
    await b.set(C2, '85'); await b.live.save(); settle(cloud); await a.live.save(); at.m.reviewNow(a.project); await tick(150);
    await press('.si-review-tabs', 'Reviewed (1)');
    await press('.si-review-card', 'Add Comment');
    expect($('.si-review-why')).not.toBe(null);
    await press('.si-review-tabs', tabs()[1]);
    expect($('.si-review-why')).toBe(null);
    expect(texts('.si-review-card').join(' ')).toContain('Add Comment');
  });

  it('leaves the marks another window made after a decision, when that decision is undone', async () => {
    const { a, page: at } = await changed();
    at.show({ kind: 'compound', id: C }); await tick();
    await press('.si-review-card', 'Accept');
    const key = `chemweave-si-seen:${a.live.session.historyId}`;
    // (another window of the same project marked something as seen after the decision was made here)
    const mine = JSON.parse(localStorage.getItem(key)!) as { base: Record<string, number>; cards: Record<string, number> };
    localStorage.setItem(key, JSON.stringify({ ...mine, base: { ...mine.base, 'other.1': 7 } }));
    await at.undo();
    expect(tabs()[0]).toBe('Conflicts (1)');
    expect((JSON.parse(localStorage.getItem(key)!) as { base: Record<string, number> }).base['other.1']).toBe(7);
  });

  it('keeps the marks of the projects opened most recently only, and not another window\u2019s', async () => {
    for (let i = 0; i < 60; i++) localStorage.setItem(`chemweave-si-seen:old-${i}`, JSON.stringify({ base: {}, cards: {}, at: i }));
    const { a, page: at } = await changed();
    const key = `chemweave-si-seen:${a.live.session.historyId}`;
    // (another window of the same project marked an update as seen while this one was open)
    const mine = JSON.parse(localStorage.getItem(key)!) as { base: Record<string, number> };
    localStorage.setItem(key, JSON.stringify({ base: { ...mine.base, 'other.1': 7 }, cards: {} }));
    at.show({ kind: 'compound', id: C2 }); await tick();
    await press('.si-review-mark', 'Accept');
    const now = JSON.parse(localStorage.getItem(key)!) as { base: Record<string, number>; at: number };
    expect(now.base['other.1']).toBe(7);
    expect(typeof now.at).toBe('number');
    const kept = Object.keys(localStorage).filter((k) => k.startsWith('chemweave-si-seen:'));
    expect(kept.length).toBeLessThanOrEqual(50);
    expect(kept).toContain(key);
  });

  it('moves the pane’s edge with the arrow keys as well, for someone who uses no mouse', async () => {
    await changed();
    const g = $('.si-review-grip')!, pane = $('.si-review')!;
    expect([g.tabIndex, g.getAttribute('role')]).toEqual([0, 'separator']);
    const press = (key: string): void => { g.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };
    Object.defineProperty(pane, 'getBoundingClientRect', { value: () => ({ right: 1000, left: 680, top: 0, bottom: 500, width: 320, height: 500 }), configurable: true });
    press('ArrowLeft');
    expect([pane.style.getPropertyValue('--si-review-w'), localStorage.getItem('si.reviewWidth')]).toEqual(['336px', '336']);
    press('ArrowRight'); press('ArrowRight');
    expect(pane.style.getPropertyValue('--si-review-w')).toBe('304px');
    press('PageUp');
    expect(pane.style.getPropertyValue('--si-review-w')).toBe('368px');
    // (Home gives it the usual width again, End as much as there is room for)
    press('Home');
    expect([pane.style.getPropertyValue('--si-review-w'), localStorage.getItem('si.reviewWidth')]).toEqual(['', '']);
    press('End');
    expect(parseFloat(pane.style.getPropertyValue('--si-review-w'))).toBe(Math.round(window.innerWidth * 0.4));
  });

  it('has an edge that drags the pane wider, and a double-click for the usual width', async () => {
    await changed();
    const g = $('.si-review-grip')!;
    expect([g.getAttribute('role'), g.getAttribute('aria-orientation')]).toEqual(['separator', 'vertical']);
    const pane = $('.si-review')!;
    Object.defineProperty(pane, 'getBoundingClientRect', { value: () => ({ right: 1000, left: 680, top: 0, bottom: 500, width: 320, height: 500 }), configurable: true });
    g.setPointerCapture = () => undefined;
    g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }));
    g.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 600, pointerId: 1 }));
    g.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 600, pointerId: 1 }));
    expect(pane.style.getPropertyValue('--si-review-w')).toBe('400px');
    expect(localStorage.getItem('si.reviewWidth')).toBe('400');
    g.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect([pane.style.getPropertyValue('--si-review-w'), localStorage.getItem('si.reviewWidth')]).toEqual(['', '']);
  });
});
