// @vitest-environment jsdom
//
// Small faults of shared SI projects and of typing on SI Project's pages. The projects, reports and names are made
// up; no chemistry values are checked.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Problem } from '../src/si/share/session';
import { Reviewer } from '../src/si/share/review';
import { type Json, valuesOf } from '../src/si/project';
import * as schemeEdit from '../src/si/scheme-edit';
import { markIds } from '../src/si/table-ids';
import { deleteColumn, deleteRow, tableIds } from '../src/si/tables';
import { SiRichBox } from '../src/ui/si-rich';
import { SiSchemePage } from '../src/ui/si-scheme';
import { sharedWords, type Said } from '../src/ui/si-share';
import * as spell from '../src/ui/si-spell';
import { browserParts, inside } from './c-si-helpers';
import { makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';
import { settle } from './si-share-cloud';
import { two, type Program } from './si-share-program';

beforeAll(browserParts);
beforeEach(() => { document.body.replaceChildren(); localStorage.clear(); });

describe('a shared SI project', () => {
  it('tells the value where a deleted row and column met, also when someone else deleted one of them too', async () => {
    const t = await two(), at = (p: Program): string => `${p.project.section('s-c1aa3466').folder}/tables/t-1ece4eb2.json`;
    const change = async (p: Program, f: (o: never) => void): Promise<void> => {
      const o = JSON.parse((await p.folder.readText(at(p)))!) as never;
      tableIds(o); f(o); markIds(o);
      await p.folder.writeText(at(p), JSON.stringify(o, null, 2) + '\n');
    };
    await change(t.b, (o) => { deleteRow(o, 3); deleteColumn(o, 5); });
    await change(t.a, (o) => { deleteColumn(o, 5); });
    for (let i = 0; i < 3; i++) for (const p of [t.b, t.a]) { await p.live.save(); settle(t.cloud); }
    const s = t.a.live.session, cards = new Reviewer(s.state, s.who, { compound: () => null, isMine: (e) => e.who === s.who }).open({ base: {}, cards: {} });
    const old = cards.flatMap((c) => (c.type === 'update' ? c.parts.map((x) => x.old?.text ?? '') : []));
    expect(old).toContain('3 | NaBH4 (1.5) | EtOH | 0 °C | 30 min | 90');
  });

  it('does not tell a value of a column that was put back and deleted before the row was', async () => {
    const t = await two(), at = `${t.b.project.section('s-c1aa3466').folder}/tables/t-1ece4eb2.json`, first = (await t.b.folder.readText(at))!;
    const save = async (): Promise<void> => { for (const p of [t.b, t.a]) { await p.live.save(); settle(t.cloud); } };
    const change = async (f: (o: never) => void): Promise<void> => {
      const o = JSON.parse((await t.b.folder.readText(at))!) as never;
      tableIds(o); f(o); markIds(o);
      await t.b.folder.writeText(at, JSON.stringify(o, null, 2) + '\n');
      await save();
    };
    await change((o) => { deleteRow(o, 3); deleteColumn(o, 5); });
    await t.b.folder.writeText(at, first); await save();
    await change((o) => { deleteColumn(o, 5); });
    await change((o) => { deleteRow(o, 3); });
    await save();
    const s = t.a.live.session, cards = new Reviewer(s.state, s.who, { compound: () => null, isMine: (e) => e.who === s.who }).open({ base: {}, cards: {} });
    const old = cards.flatMap((c) => (c.type === 'update' ? c.parts.map((x) => x.old?.text ?? '') : []));
    expect(old.filter((x) => x.startsWith('3 | NaBH4'))).toEqual(['3 | NaBH4 (1.5) | EtOH | 0 °C | 30 min']);
  });

  it('no longer says that a change file can’t be read once only a picture of it has not arrived', () => {
    const where = 'B 1 (LAPTOP).chemchanges', look = (problem: Partial<Problem> | null, was: Said[]) => sharedWords({ isChanged: false, brought: [], missing: [], problems: problem ? [{ ...problem, where }] : [] } as never, 'My SI.chemsi', was, false);
    const first = look({ what: 'damaged' }, []);
    expect(first.shown).toHaveLength(1);
    expect(look({ what: 'later' }, first.shown).shown).toHaveLength(1);
    expect(look({ what: 'later', isWaiting: true }, first.shown)).toMatchObject({ shown: [], gone: [first.shown[0].text] });
  });
});

describe('typing on SI Project’s pages', () => {
  const typed = async (before: Json[], now: Json[], at: number, removed = -1): Promise<unknown[]> => {
    const { p } = await openProject(), c = p.compounds[0], mode = makeMode(), body = document.createElement('div');
    show(mode, tabOf(p));
    await tick(20);
    await p.setValue(c, 'nmr', before);
    inside(mode).nmrEditor(body, c);
    const boxes = (inside(mode).boxes as unknown as { el: HTMLElement; commit(): void }[]).slice(-before.length);
    if (removed >= 0) {
      // (the page is not drawn again yet)
      inside(mode).act = async (f) => { await (f as () => Promise<void>)(); };
      [...body.querySelectorAll<HTMLButtonElement>('.si-nmr button')].filter((b) => /remove|delete/i.test(`${b.title}${b.getAttribute('aria-label')}`))[removed].click();
      await tick(20);
      expect((valuesOf(c).nmr as Json[]).map((r) => r.text)).toEqual(now.map((r) => r.text));
    } else await p.setValue(c, 'nmr', now);
    boxes[at].el.textContent = 'typed'; boxes[at].commit();
    await tick(40);
    return (valuesOf(c).nmr as Json[]).map((r) => r.text);
  };
  const same: Json = { nucleus: '1H', text: 'one' }, other: Json = { nucleus: '13C', text: 'zero' };
  it('in an NMR report changes that one when another program took one out and put in one that says the same', async () => {
    expect(await typed([other, same], [same, { ...same, id: 'n-9', label: 'major' }], 1)).toEqual(['typed', 'one']);
  });
  it('in the first of two equal NMR reports changes that one right after one before it was removed', async () => {
    expect(await typed([other, same, same], [same, same], 1, 0)).toEqual(['typed', 'one']);
    expect(await typed([other, same, same], [same, same], 2, 0)).toEqual(['one', 'typed']);
  });

  it('in one of two equal NMR reports changes that one after another program put one in or took one out before them', async () => {
    for (const [before, now, at, then] of [
      [[same, same], [other, same, same], 0, ['zero', 'typed', 'one']], [[same, same], [other, same, same], 1, ['zero', 'one', 'typed']],
      [[other, same, same], [same, same], 1, ['typed', 'one']], [[other, same, same], [same, same], 2, ['one', 'typed']],
    ] as const) expect(await typed([...before], [...now], at)).toEqual(then);
    // (its own text was changed there: the other one, which was not, is left)
    expect((await typed([same, same], [{ ...same, text: 'theirs' }, same], 0)).at(1)).toBe('one');
  });

  /** A box in which the formula at the end of the paragraph `at` was just formatted, as Chromium does it. */
  const formatted = (box: HTMLElement, at: number): void => {
    document.execCommand = ((cmd: string, _ui?: boolean, value = '') => {
      const r = getSelection()!.getRangeAt(0), t = document.createElement('template');
      r.deleteContents();
      if (cmd === 'insertText') t.content.append(value); else t.innerHTML = value;
      r.insertNode(t.content);
      return true;
    }) as never;
    box.contentEditable = 'true';
    document.body.append(box);
    const t = box.childNodes[at].firstChild!;
    getSelection()!.collapse(t, t.textContent!.length);
    spell.formatTyped(box, ' ');
    expect((box.childNodes[at] as HTMLElement).innerHTML).toContain('<sub>4</sub>');
  };
  // (no source needed: how sulfuric acid is written)
  const ACID = 'H<sub>2</sub>SO<sub>4</sub>';
  it('leaves an ordinary space after a formula, also in a paragraph that then reads as another one does', () => {
    const box = document.createElement('div');
    box.innerHTML = `<div>H2SO4 </div><div>${ACID}\u00a0was</div>`;
    formatted(box, 0);
    box.firstChild!.lastChild!.textContent = '\u00a0was';
    expect((box.firstChild as HTMLElement).innerHTML).toBe((box.lastChild as HTMLElement).innerHTML);
    box.dispatchEvent(new Event('input'));
    expect([...box.childNodes].map((n) => n.textContent)).toEqual(['H2SO4 was', 'H2SO4\u00a0was']);
  });
  it('leaves the non-breaking space of a first line that is in several pieces', () => {
    const box = document.createElement('div');
    box.innerHTML = `${ACID}<div>H2SO4 </div>`;
    box.insertBefore(document.createTextNode('\u00a0so'), box.lastChild);
    box.insertBefore(document.createTextNode('lution'), box.lastChild);
    formatted(box, box.childNodes.length - 1);
    box.lastChild!.lastChild!.textContent += 'was';
    box.dispatchEvent(new Event('input'));
    expect(box.textContent).toBe('H2SO4\u00a0solutionH2SO4 was');
  });
  it('leaves the non-breaking space of a text that was shown again meanwhile', async () => {
    const rich = new SiRichBox('H2SO4 \nEnd', { label: (r: string) => r, changed: () => {} } as never, true), box = rich.el;
    document.body.append(box);
    const lines = (): string[] => [...box.childNodes].map((n) => n.textContent ?? '');
    formatted(box, 0);
    rich.set('H_{2}SO_{4}\u00a0solution\nEnd');
    expect(lines()[0]).toBe('H2SO4\u00a0solution');
    box.lastChild!.firstChild!.textContent += 's';
    box.dispatchEvent(new Event('input'));
    expect(lines()).toEqual(['H2SO4\u00a0solution', 'Ends']);
    // (nor when typed in the same line)
    box.firstChild!.lastChild!.textContent += 's';
    box.dispatchEvent(new Event('input'));
    expect(lines()).toEqual(['H2SO4\u00a0solutions', 'Ends']);
  });
  it('leaves the non-breaking space after a formula when a compound’s ID changes elsewhere', () => {
    let id = '1a';
    const rich = new SiRichBox('H2SO4 \nH_{2}SO_{4}\u00a0solution @{c-1}\nEnd', { label: () => id, changed: () => {} } as never, true), box = rich.el;
    formatted(box, 0);
    expect(box.childNodes[1].textContent).toBe('H2SO4\u00a0solution 1a');
    id = '2b'; rich.relabel();
    box.lastChild!.firstChild!.textContent += 's';
    box.dispatchEvent(new Event('input'));
    expect(box.childNodes[1].textContent).toBe('H2SO4\u00a0solution 2b');
  });
});

it('the insertion point goes back beside a compound’s number at the end of the text', () => {
  const box = document.body.appendChild(document.createElement('div'));
  box.innerHTML = 'Cu <span class="si-ref" contenteditable="false" data-ref="c-1">1a</span>';
  const r = document.createRange();
  r.selectNodeContents(box); r.collapse(false);
  const s = getSelection()!; s.removeAllRanges(); s.addRange(r);
  const place = spell.caretIn(box)!;
  expect(place).not.toBeNull();
  s.removeAllRanges();
  spell.putCaret(box, place);
  expect([s.anchorNode === box, s.anchorOffset]).toEqual([true, 2]);
});

it('Align leaves the box that was clicked while it was being saved selected', async () => {
  const { p, j } = await openProject(), scheme = p.schemes.find((k) => schemeEdit.editorData(k).steps.length)!;
  const x = new SiSchemePage({
    project: p, scheme, flash: () => {}, label: (r: string) => r, mentionable: () => [], contentsOf: () => null, molfileOf: () => ({ molblock: 'mol\n' }), pictureOf: () => null, drawingSvg: () => null, editStructure: () => {},
    readClipboard: async () => ({}), idOf: () => '1', chosen: () => {}, redraw: () => {}, openCompound: () => {}, step: (l: string, f: () => Promise<unknown>) => tick(5).then(() => j.step(l, f)),
  } as never);
  document.body.append(x.el);
  await x.paint();
  // (jsdom can't put the cursor in a box that is typed in)
  const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) { this.dispatchEvent(new FocusEvent('focus')); });
  const step = schemeEdit.editorData(scheme).steps[0], box = { kind: 'box' as const, id: String(step.products[0].id), where: step.id };
  for (const isClicked of [true, false]) {
    x.picked = { kind: 'step', id: step.id, which: 'top' };
    const done = x.command('align', isClicked ? 'left' : 'right');
    await tick();
    if (isClicked) x.picked = box;
    await done; await tick(40);
    expect(x.picked).toMatchObject(isClicked ? box : { kind: 'step', id: step.id, which: 'top' });
  }
  // (the insertion point too, where the page is drawn again meanwhile)
  const conds = () => (x as never as { conds: Map<string, { el: HTMLElement }> }).conds.get(`${step.id}:top`)!.el;
  const text = document.createTreeWalker(conds(), NodeFilter.SHOW_TEXT).nextNode() as Text;
  getSelection()!.collapse(text, 1);
  x.picked = { kind: 'step', id: step.id, which: 'top' };
  await x.command('align', 'center'); await tick(40);
  expect(getSelection()!.anchorNode).not.toBe(text);
  expect([conds().contains(getSelection()!.anchorNode), getSelection()!.anchorOffset]).toEqual([true, 1]);
  await x.command('align', 'right');
  focus.mockRestore();
  expect(step.top_align ?? schemeEdit.editorData(scheme).steps[0].top_align).toBe('right');
});
