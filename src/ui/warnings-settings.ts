// Settings ▸ Warnings: every type of warning in a few major groups, closed at first, each group with its
// categories. Each type has whether it is listed (and marked on the drawing) and whether a review stops on it.
// Both off turns it off everywhere.

import { switchOn, withSwitch, type WarningPlace, type WarningSwitches } from '../warnings/control';
import { warningGroups } from '../warnings/types';
import { showDialog } from './dialog-host';
import { addInfo } from './info-tip';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const COLUMNS = ['list', 'review'] as const;
const COLUMN = { list: 'List', review: 'Review' };

/** The page. Resolves once it is saved or closed. */
export function warningsSettingsPage(host: { switches(): WarningSwitches; apply(s: WarningSwitches): void }): Promise<void> {
  const groups = warningGroups();
  const d = document.createElement('dialog');
  d.className = 'ask warnings-settings';
  d.setAttribute('aria-label', 'Warnings settings');
  const box = (name: string, id: string, place: WarningPlace, on: boolean) => `<td><input type="checkbox" data-id="${id}" data-place="${place}" aria-label="${esc(name)}: ${COLUMN[place]}"${on ? ' checked' : ''}></td>`;
  /** A group's or a category's own row: a button that opens it, how many types it has, and a box for all of them. */
  const head = (cls: string, name: string, n: number, what: string) => `<tr class="${cls}"><th scope="row"><button type="button" class="wt-open" aria-expanded="false"><span class="wt-chev" aria-hidden="true">▸</span>${esc(name)} <span class="muted">${n}</span></button></th>`
    + `${COLUMNS.map((p) => `<td><input type="checkbox" data-no-dirty data-all="${p}" aria-label="All of ${esc(what)}: ${COLUMN[p]}"></td>`).join('')}</tr>`;
  d.innerHTML = '<form method="dialog" class="ask-form"><h2>Warnings</h2><div class="wt-top"><input type="search" placeholder="Find a warning" aria-label="Find a warning"></div>'
    + '<table class="wt-table"><thead><tr><th scope="col">Type</th><th scope="col" data-col="list">List</th><th scope="col" data-col="review">Review</th></tr></thead>'
    + groups.map((g) => `<tbody data-group="${g.name}">${head('wt-group', g.name, g.categories.reduce((n, c) => n + c.types.length, 0), g.name)}</tbody>`
      + g.categories.map((c) => `<tbody data-in="${g.name}">${head('wt-cat', c.name, c.types.length, `${g.name}, ${c.name}`)}`
        + c.types.map((t) => `<tr class="ask-row" data-type="${t.id}" data-words="${esc(`${t.why} ${c.name} ${g.name}`)}"><td><span>${esc(t.name)}</span></td>${COLUMNS.map((p) => box(t.name, t.id, p, switchOn(t.id, p, host.switches()))).join('')}</tr>`).join('') + '</tbody>').join('')).join('')
    + '</table><p class="muted wt-none" hidden>No warnings match.</p><p class="ask-buttons"><button type="button" data-a="cancel">Cancel</button><button type="submit" class="primary">Save</button></p></form>';
  const form = d.querySelector('form')!, find = form.querySelector<HTMLInputElement>('input[type=search]')!;
  addInfo(form.querySelector('[data-col="list"]'), 'Shows in the Warnings list, and is marked on the drawing. Misspelled words and chemical formatting are underlined as you type, as in Settings ▸ Typing and Proofing. A type with both boxes clear is off everywhere.');
  addInfo(form.querySelector('[data-col="review"]'), 'Review Warnings stops on it. For text, so does Review ▸ Spelling & Grammar in a document.');
  for (const g of groups) for (const c of g.categories) for (const t of c.types) addInfo(form.querySelector(`[data-type="${t.id}"] td`), t.why);

  const bodies = [...form.querySelectorAll('tbody')], catsOf = (group: string) => bodies.filter((b) => b.dataset.in === group);
  /** The rows of types a group's or a category's box is for: those the search finds. */
  const under = (all: HTMLElement): HTMLElement[] => {
    const body = all.closest('tbody')!;
    return (body.dataset.group ? catsOf(body.dataset.group) : [body]).flatMap((b) => [...b.querySelectorAll<HTMLElement>('[data-type]')]).filter((r) => !('miss' in r.dataset));
  };
  const boxes = (all: HTMLInputElement) => under(all).map((r) => r.querySelector<HTMLInputElement>(`input[data-place="${all.dataset.all}"]`)!);
  /** A group's or category's own box: all, none, or some of its types. */
  const sums = () => {
    for (const all of form.querySelectorAll<HTMLInputElement>('[data-all]')) {
      const list = boxes(all), on = list.filter((b) => b.checked).length;
      all.checked = on > 0 && on === list.length;
      all.indeterminate = on > 0 && on < list.length;
    }
  };
  const isOpen = (body: HTMLElement) => body.querySelector('.wt-open')!.getAttribute('aria-expanded') === 'true';
  const setOpen = (body: HTMLElement, open: boolean) => {
    body.querySelector('.wt-open')!.setAttribute('aria-expanded', String(open));
    body.querySelector('.wt-chev')!.textContent = open ? '▾' : '▸';
  };
  /** What is open shows, of what the search finds. */
  const show = () => {
    for (const g of bodies.filter((b) => b.dataset.group)) {
      const cats = catsOf(g.dataset.group!);
      let some = false;
      for (const c of cats) {
        const rows = [...c.querySelectorAll<HTMLElement>('[data-type]')], any = rows.some((r) => !('miss' in r.dataset));
        for (const r of rows) r.hidden = 'miss' in r.dataset || !isOpen(c);
        c.hidden = !any || !isOpen(g);
        some ||= any;
      }
      g.hidden = !some;
    }
    form.querySelector<HTMLElement>('.wt-none')!.hidden = bodies.some((b) => !b.hidden);
    sums();
  };
  /** What was open before a search, which opens everything it finds. */
  let before: HTMLElement[] | null = null;
  const search = () => {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    for (const row of form.querySelectorAll<HTMLElement>('[data-type]')) {
      const hay = `${row.querySelector('span')!.textContent} ${row.dataset.words}`.toLowerCase();
      if (words.every((w) => hay.includes(w))) delete row.dataset.miss; else row.dataset.miss = '';
    }
    if (words.length) { before ??= bodies.filter(isOpen); for (const b of bodies) setOpen(b, true); }
    else if (before) { for (const b of bodies) setOpen(b, before.includes(b)); before = null; }
    show();
  };
  find.addEventListener('input', search);
  // (Enter in the search box is no Save)
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  form.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('.wt-open');
    if (!b) return;
    const body = b.closest('tbody')!;
    setOpen(body, !isOpen(body));
    show();
  });
  form.addEventListener('change', (e) => {
    const all = (e.target as HTMLElement).closest<HTMLInputElement>('[data-all]');
    if (all) for (const b of boxes(all)) b.checked = all.checked;
    sums();
  });
  show();

  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => { if (done) return; done = true; d.close(); d.remove(); resolve(); };
    form.querySelector('[data-a="cancel"]')!.addEventListener('click', finish);
    d.addEventListener('cancel', (e) => { e.preventDefault(); finish(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      // (types this version doesn't know, a newer one's, keep what they are set to)
      let next = host.switches();
      for (const b of form.querySelectorAll<HTMLInputElement>('input[data-place]')) next = withSwitch(next, b.dataset.id!, { [b.dataset.place!]: b.checked });
      host.apply(next);
      finish();
    });
    showDialog(d);
  });
}
