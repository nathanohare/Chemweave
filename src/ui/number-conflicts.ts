// Before Number Compounds replaces a text that may not be a compound's number (95, a yield without its %): a window
// that lists each one with its structure and the number suggested for it, to accept or reject (the maintainer's
// answer, 2026-12-23, coordinators #1754).

import type { NumberConflict } from '../chem/compound-numbers';
import { ask } from './ask';
import { svgNode } from './svg-node';

/** The most structures drawn in the window: past it, the rows have their texts only. */
const MOST_PICTURES = 60;

/**
 * Ask which of these texts Number Compounds may replace. Gives the captions to leave as they are, or null when the
 * window was closed (nothing is numbered). `picture`: a structure with the text under it, as SVG.
 */
export async function askNumberConflicts(conflicts: readonly NumberConflict[], picture: (c: NumberConflict) => string | null): Promise<Set<number> | null> {
  const box = document.createElement('div');
  box.className = 'number-conflicts';
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const text of ['Replace', 'Structure', 'Current Text', 'New Number']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = text;
    head.append(th);
  }
  const body = table.createTBody();
  const boxes = conflicts.map((c, i) => {
    const row = body.insertRow();
    const tick = document.createElement('input');
    tick.type = 'checkbox';
    tick.checked = !c.maybeYield;
    tick.setAttribute('aria-label', c.to ? `Replace ${c.from} with ${c.to}` : `Remove ${c.from}`);
    row.insertCell().append(tick);
    const shown = i < MOST_PICTURES ? picture(c) : null, svg = shown ? svgNode(shown) : null;
    row.insertCell().append(...(svg ? [svg] : []));
    row.insertCell().textContent = c.from;
    row.insertCell().textContent = c.to || 'Removed';
    // (a click anywhere on the row, as on a check box's own label)
    row.addEventListener('click', (e) => { if (e.target !== tick) tick.checked = !tick.checked; });
    return tick;
  });
  const all = document.createElement('div');
  all.className = 'number-conflicts-all';
  for (const [text, on] of [['Replace All', true], ['Keep All', false]] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', () => { for (const t of boxes) t.checked = on; });
    all.append(b);
  }
  const say = document.createElement('p');
  say.textContent = conflicts.length === 1 ? 'This text under a structure may not be a compound number.' : 'These texts under structures may not be compound numbers.';
  const scroll = document.createElement('div');
  scroll.className = 'number-conflicts-list';
  scroll.append(table);
  box.append(say, scroll, ...(conflicts.length > 1 ? [all] : []));
  const got = await ask('Replace These Texts?', [], { ok: 'Number', body: box, note: 'A text that is kept stays where it is, and its structure gets a number of its own. A new number that is the same as a text kept is skipped, so the ones after it move on by one. Plain numbers from 10 to 100 that aren’t bold may be yields, so they start as kept.' });
  return got && new Set(conflicts.filter((_, i) => !boxes[i].checked).map((c) => c.caption));
}
