// Settings ▸ Warnings: every type of warning by category, each with whether it is listed (and marked on the
// drawing) and whether a review stops on it. Both off turns it off everywhere.

import { switchOn, withSwitch, type WarningPlace, type WarningSwitches } from '../warnings/control';
import { warningCategories } from '../warnings/types';
import { showDialog } from './dialog-host';
import { addInfo } from './info-tip';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const AREA = { structure: 'Structure', si: 'SI' };

/** The page. Resolves once it is saved or closed. */
export function warningsSettingsPage(host: { switches(): WarningSwitches; apply(s: WarningSwitches): void }): Promise<void> {
  const cats = warningCategories();
  const d = document.createElement('dialog');
  d.className = 'ask warnings-settings';
  d.setAttribute('aria-label', 'Warnings settings');
  const box = (name: string, id: string, place: WarningPlace, on: boolean) => `<td><input type="checkbox" data-id="${id}" data-place="${place}" aria-label="${esc(name)}: ${place === 'list' ? 'List' : 'Review'}"${on ? ' checked' : ''}></td>`;
  d.innerHTML = '<form method="dialog" class="ask-form"><h2>Warnings</h2><div class="wt-top"><input type="search" placeholder="Find a warning" aria-label="Find a warning">'
    + `<select data-no-dirty aria-label="Category"><option value="">All Categories</option>${cats.map((c, i) => `<option value="${i}">${AREA[c.area]}: ${esc(c.name)}</option>`).join('')}</select></div>`
    + '<table class="wt-table"><thead><tr><th scope="col">Type</th><th scope="col" data-col="list">List</th><th scope="col" data-col="review">Review</th></tr></thead>'
    + cats.map((c, i) => `<tbody data-cat="${i}"><tr class="wt-cat"><th scope="rowgroup">${AREA[c.area]}: ${esc(c.name)}</th>${(['list', 'review'] as const).map((p) => `<td><input type="checkbox" data-no-dirty data-all="${p}" aria-label="All of ${esc(c.name)}: ${p === 'list' ? 'List' : 'Review'}"></td>`).join('')}</tr>`
      + c.types.map((t) => `<tr class="ask-row" data-type="${t.id}" data-words="${esc(`${t.why} ${c.name}`)}"><td><span>${esc(t.name)}</span></td>${box(t.name, t.id, 'list', switchOn(t.id, 'list', host.switches()))}${box(t.name, t.id, 'review', switchOn(t.id, 'review', host.switches()))}</tr>`).join('') + '</tbody>').join('')
    + '</table><p class="muted wt-none" hidden>No warnings match.</p><p class="ask-buttons"><button type="button" data-a="cancel">Cancel</button><button type="submit" class="primary">Save</button></p></form>';
  const form = d.querySelector('form')!, find = form.querySelector<HTMLInputElement>('input[type=search]')!, pick = form.querySelector('select')!;
  addInfo(form.querySelector('[data-col="list"]'), 'Shows in the Warnings list and is marked on the drawing. A type with both boxes clear is off everywhere.');
  addInfo(form.querySelector('[data-col="review"]'), 'Review Warnings stops on it.');
  for (const c of cats) for (const t of c.types) addInfo(form.querySelector(`[data-type="${t.id}"] td`), t.why);

  const boxes = (at: ParentNode, place: string) => [...at.querySelectorAll<HTMLInputElement>(`input[data-place="${place}"]`)];
  /** A category's own box: all, none, or some of those showing. */
  const sums = () => {
    for (const all of form.querySelectorAll<HTMLInputElement>('[data-all]')) {
      const list = boxes(all.closest('tbody')!, all.dataset.all!).filter((b) => !b.closest('tr')!.hidden), on = list.filter((b) => b.checked).length;
      all.checked = on > 0 && on === list.length;
      all.indeterminate = on > 0 && on < list.length;
    }
  };
  const filter = () => {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    let any = false;
    for (const body of form.querySelectorAll('tbody')) {
      let some = false;
      for (const row of body.querySelectorAll<HTMLElement>('[data-type]')) {
        const hay = `${row.querySelector('span')!.textContent} ${row.dataset.words}`.toLowerCase();
        row.hidden = !words.every((w) => hay.includes(w));
        some ||= !row.hidden;
      }
      body.hidden = !some || (pick.value !== '' && pick.value !== body.dataset.cat);
      any ||= !body.hidden;
    }
    form.querySelector<HTMLElement>('.wt-none')!.hidden = any;
    sums();
  };
  find.addEventListener('input', filter);
  // (Enter in the search box is no Save)
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  pick.addEventListener('change', filter);
  form.addEventListener('change', (e) => {
    const all = (e.target as HTMLElement).closest<HTMLInputElement>('[data-all]');
    if (all) for (const b of boxes(all.closest('tbody')!, all.dataset.all!)) if (!b.closest('tr')!.hidden) b.checked = all.checked;
    sums();
  });
  sums();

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
