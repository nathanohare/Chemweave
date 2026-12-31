// @vitest-environment jsdom
//
// The Warnings list, Review Warnings and Settings ▸ Warnings: what each shows and what each choice asks of the
// file. The maintainer's choices for how they look are pinned here: Fix and Ignore on the line and the rest in
// its ⋯ menu; a List and a Review box for every type.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { groupWarnings, hiddenText, WarningsView, type WarningItem, type WarningsHost } from '../src/ui/warnings-view';
import { ReviewWarnings } from '../src/ui/review-warnings';
import { warningsSettingsPage } from '../src/ui/warnings-settings';
import { setWarningSwitches, typeShown, withOffEverywhere, withTypeOff, type WarningSwitches } from '../src/warnings/control';
import { WARNING_TYPES } from '../src/warnings/types';

const MANY = 'structure.too-many-bonds', LONE = 'structure.lone-bond', ON = 'structure.atom-on-atom';
const tick = () => new Promise((r) => setTimeout(r, 5));

/** A file with four warnings, two of them alike. */
function file() {
  const did: string[] = [], hidden = new Set<string>();
  let off: string[] | undefined, switches: WarningSwitches = {}, changed = () => {};
  const items: WarningItem[] = [[1, MANY, 'Carbon has 5 bonds.'], [2, LONE, 'A bond on its own.'], [3, ON, 'Two atoms in one place.'], [4, ON, 'Two atoms in one place.']]
    .map(([n, type, text]) => ({ key: `k${n}`, type: type as string, text: text as string, noun: 'atom', goTo: () => { did.push(`go ${n}`); }, ...(n === 2 ? { fix: { label: 'Change to Line', run: () => { did.push('fix 2'); hidden.add('k2'); changed(); } } } : {}) }));
  const host: WarningsHost = {
    area: 'structure',
    items: (place) => items.filter((x) => !hidden.has(x.key) && typeShown(x.type, place, off)),
    ignored: () => items.filter((x) => hidden.has(x.key) && typeShown(x.type, 'any', off)),
    fileOff: () => off,
    ignore: (list) => { did.push(`ignore ${list.map((x) => x.key)}`); list.forEach((x) => hidden.add(x.key)); changed(); },
    restore: (list) => { did.push(`restore ${list.map((x) => x.key)}`); list.forEach((x) => hidden.delete(x.key)); changed(); },
    setOffHere: (type, on) => { did.push(`here ${type} ${on}`); off = withTypeOff(off, type, on); changed(); },
    restoreAll: () => { did.push('all'); off = undefined; hidden.clear(); changed(); },
    setOffEverywhere: (type, on) => { did.push(`everywhere ${type} ${on}`); switches = withOffEverywhere(switches, type, on); setWarningSwitches(switches); changed(); },
    settings: () => { did.push('settings'); }, review: () => { did.push('review'); },
  };
  return { host, did, onChange: (f: () => void) => { changed = f; } };
}

const $ = (sel: string, at: ParentNode = document) => [...at.querySelectorAll<HTMLElement>(sel)];
const button = (text: string, at: ParentNode = document) => { const b = $('button', at).find((x) => x.textContent!.trim() === text); if (!b) throw new Error(`no ${text}`); return b; };

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
});
afterEach(() => { setWarningSwitches({}); document.body.innerHTML = ''; });

describe('the Warnings list', () => {
  function list() {
    const f = file(), body = document.body.appendChild(document.createElement('div')), view = new WarningsView(f.host);
    f.onChange(() => view.draw(body));
    view.draw(body);
    return { ...f, body };
  }

  it('puts the same problem in one row, in the order first met', () => {
    expect(groupWarnings(file().host.items('list')).map((g) => g.items.map((x) => x.key))).toEqual([['k1'], ['k2'], ['k3', 'k4']]);
    const { body, did } = list();
    const rows = $('.warn-list li', body);
    expect(rows.map((r) => $('.w-act button', r).map((b) => b.textContent))).toEqual([['Ignore', '⋯'], ['Change to Line', 'Ignore', '⋯'], ['Ignore All', '⋯']]);
    for (let i = 0; i < 3; i++) $('.w-text', body)[2].click();
    expect(did).toEqual(['go 3', 'go 4', 'go 3']);
  });

  it('says how many are hidden, and brings each back from there', () => {
    const { body, did } = list();
    expect($('[data-a="hidden"]', body)).toHaveLength(0);
    button('Ignore All', body).click();
    button('⋯', body).click();
    button('Turn Off for This Document').click();
    button('⋯', body).click();
    button('Turn Off Everywhere').click();
    expect(did).toEqual(['ignore k3,k4', `here ${MANY} true`, `everywhere ${LONE} true`]);
    // (nothing left, but not because there is nothing wrong)
    expect($('.warn-list', body)).toHaveLength(0);
    expect(body.textContent).toContain('No problems listed.');
    button('2 ignored, 2 types off', body).click();
    expect($('h4', body).map((h) => h.textContent)).toEqual(['Ignored in This Document', 'Off for This Document', 'Off Everywhere']);
    expect(body.textContent).toContain('2 atoms');
    button('Restore', body).click();
    button('Turn On', body).click();
    button('Turn On', body).click();
    expect(body.textContent).toContain('Nothing is ignored or turned off.');
    button('‹ Back', body).click();
    expect($('.warn-list li', body)).toHaveLength(3);
  });

  it('counts in words', () => {
    expect([[0, 0], [1, 0], [0, 1], [3, 2]].map(([a, b]) => hiddenText(a, b))).toEqual(['', '1 ignored', '1 type off', '3 ignored, 2 types off']);
  });

  it('shows the words of a warning as text', () => {
    const f = file(), body = document.createElement('div');
    f.host.items = () => [{ key: 'x', type: MANY, text: '<img src=x onerror=alert(1)>', where: '<b>1</b>', goTo: () => {} }];
    new WarningsView(f.host).draw(body);
    expect($('img, .w-text b', body)).toHaveLength(0);
  });
});

describe('Review Warnings', () => {
  function review() {
    const f = file(), r = new ReviewWarnings();
    f.onChange(() => r.refresh());
    r.start(f.host);
    return { ...f, r, title: () => $('.review-warnings')[0].textContent!.match(/\d+ of \d+/)?.[0], press: async (t: string) => { button(t, $('.review-warnings')[0]).click(); await tick(); } };
  }

  it('goes through them one at a time, and ends when none are left', async () => {
    const { did, title, press, r } = review();
    expect([did, title()]).toEqual([['go 1'], '1 of 4']);
    await press('Ignore');
    expect([did.slice(1), title()]).toEqual([['ignore k1', 'go 2'], '1 of 3']);
    await press('Next ›');
    expect(title()).toBe('2 of 3');
    await press('‹ Previous');
    await press('Change to Line');
    expect(title()).toBe('1 of 2');
    await press('Ignore All Like This');
    expect(did.slice(-1)).toEqual(['ignore k3,k4']);
    expect($('.review-warnings')[0].textContent).toContain('Review complete');
    await press('Close');
    expect(r.open).toBe(false);
  });

  it('moves the view only for its own buttons, not when a warning goes because of what is drawn meanwhile', async () => {
    const { did, title, press, host, r } = review();
    host.ignore([host.items('review')[0]]);
    await tick();
    expect([did, title()]).toEqual([['go 1', 'ignore k1'], '1 of 3']);
    await press('Ignore');
    expect(did.slice(2)).toEqual(['ignore k2', 'go 3']);
    host.restore([{ key: 'k1' } as WarningItem]);
    r.refresh();
    await tick();
    expect(did.filter((x) => x.startsWith('go'))).toHaveLength(2);
  });

  it('stops only on the types chosen for a review, whatever is listed', async () => {
    setWarningSwitches({ [ON]: { review: false }, [LONE]: { list: false } });
    const { host, title } = review();
    expect(title()).toBe('1 of 2');
    expect(host.items('list').map((x) => x.key)).toEqual(['k1', 'k3', 'k4']);
    expect(host.items('review').map((x) => x.key)).toEqual(['k1', 'k2']);
  });

  it('changes nothing in a file that can\'t be changed', () => {
    const f = file();
    f.host.readOnly = () => true;
    new ReviewWarnings().start(f.host);
    const on = $('.review-warnings [data-a]').filter((b) => !(b as HTMLButtonElement).disabled).map((b) => b.dataset.a);
    expect(on).toEqual(expect.arrayContaining(['everywhere', 'next', 'types']));
    for (const a of ['ignore', 'all', 'here']) expect(on).not.toContain(a);
  });
});

describe('Settings ▸ Warnings', () => {
  const box = (id: string, place: string) => $(`input[data-id="${id}"][data-place="${place}"]`)[0] as HTMLInputElement;
  it('has a List and a Review box for every type, and saves only what was changed', async () => {
    let saved: WarningSwitches | null = null;
    const done = warningsSettingsPage({ switches: () => ({ 'structure.of-a-newer-version': { list: false } }), apply: (s) => { saved = s; } });
    expect($('input[data-place]')).toHaveLength(WARNING_TYPES.length * 2);
    box(LONE, 'list').click();
    box(MANY, 'review').click();
    $('form')[0].dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    expect(saved).toEqual({ 'structure.of-a-newer-version': { list: false }, [LONE]: { list: false }, [MANY]: { review: false } });
  });

  it('finds a type by its name or why it appears, and a category\'s box changes only those showing', () => {
    void warningsSettingsPage({ switches: () => ({}), apply: () => {} });
    const find = $('input[type=search]')[0] as HTMLInputElement;
    find.value = 'yield';
    find.dispatchEvent(new Event('input'));
    const showing = $('[data-type]').filter((r) => !r.hidden && !r.closest('tbody')!.hidden).map((r) => r.dataset.type);
    expect(showing).toContain('si.yield');
    expect(showing).not.toContain(MANY);
    const all = $('tbody').find((b) => b.querySelector('[data-type="si.yield"]'))!.querySelector<HTMLInputElement>('[data-all="list"]')!;
    all.click();
    expect(box('si.yield', 'list').checked).toBe(false);
    expect(box(MANY, 'list').checked).toBe(true);
    find.value = 'no such words';
    find.dispatchEvent(new Event('input'));
    expect($('.wt-none')[0].hidden).toBe(false);
    $('[data-a="cancel"]')[0].click();
  });

  it('shows a few major groups at first, and what is under one when it is opened', () => {
    void warningsSettingsPage({ switches: () => ({}), apply: () => {} });
    const shown = () => $('tbody tr').filter((r) => !r.hidden && !r.closest('tbody')!.hidden).map((r) => r.querySelector('.wt-open, td span')!.textContent!.replace(/^[▸▾]/, '').replace(/ \d+$/, ''));
    const open = (name: string) => $('.wt-open').find((b) => b.textContent!.includes(name))!.click();
    expect(shown()).toEqual(['Structures', 'Text', 'SI Data', 'SI Document']);
    open('Text');
    expect(shown()).toEqual(['Structures', 'Text', 'Spelling and Grammar', 'Chemical Formatting', 'SI Data', 'SI Document']);
    open('Chemical Formatting');
    expect(shown()).toContain('Formula without subscripts');
    expect(shown()).not.toContain('Misspelled word');
    open('Text');
    expect(shown()).toHaveLength(4);
    $('[data-a="cancel"]')[0].click();
  });

  it('a major group has one box for all its types, and shows when only some are on', async () => {
    let saved: WarningSwitches | null = null;
    const done = warningsSettingsPage({ switches: () => ({}), apply: (s) => { saved = s; } });
    const all = $('tbody[data-group="Text"] [data-all="review"]')[0] as HTMLInputElement, solvent = () => $('[data-type="si.solvent-peak"]')[0];
    expect([all.checked, all.indeterminate]).toEqual([true, false]);
    // (two of the SI types are not listed unless the person turns them on)
    expect(($('tbody[data-group="SI Data"] [data-all="list"]')[0] as HTMLInputElement).indeterminate).toBe(true);
    expect(solvent().closest('tbody')!.hidden).toBe(true);
    all.click();
    expect(box('text.formula', 'review').checked).toBe(false);
    expect(box(MANY, 'review').checked).toBe(true);
    box('text.formula', 'review').click();
    expect([all.checked, all.indeterminate]).toEqual([false, true]);
    $('form')[0].dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    expect(Object.keys(saved!)).toHaveLength(10);
    expect(saved!['text.misspelled']).toEqual({ review: false });
  });
});
