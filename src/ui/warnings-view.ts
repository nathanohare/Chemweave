// The Warnings list and its Ignored and Turned Off view, the same wherever warnings are listed (the Canvas's
// Warnings box and panel, and the box on the other ribbons). What each control does is the host's: the same
// host serves Review Warnings (review-warnings.ts).

import { currentId, WARNING_GROUPS, warningGroup, warningType, type WarningGroupName } from '../warnings/types';
import { typesOff, type WarningPlace } from '../warnings/control';
import { showContextMenu } from './context-menu';

/** One warning in a list or a review. */
export interface WarningItem {
  /** The same for the same warning on the same thing, so a review keeps its place. */
  key: string;
  type: string;
  text: string;
  /** Where it is, outside the Canvas (Slide 3, Sheet1!B4). */
  where?: string;
  /** What it is on, for a count of several (2 bonds). */
  noun?: string;
  goTo(): void;
  /** The one change that is certainly what was meant. */
  fix?: { label: string; run(): void };
  /** Other choices only this one has, worked out when they are asked for: a misspelled word's corrections. */
  choices?(): { label: string; title: string; run(): void; /** It is for every one with the same words. */ all?: true }[];
}

export interface WarningsHost {
  /** What the file is: an SI project, or any other. */
  area: 'structure' | 'si';
  items(place: WarningPlace): WarningItem[];
  /** The ones ignored. */
  ignored(): WarningItem[];
  /** The types off for the file. */
  fileOff(): readonly string[] | undefined;
  /** Each of these is one step for Undo. */
  ignore(list: WarningItem[]): void;
  restore(list: WarningItem[]): void;
  /** Ignore one with a reason, which is asked for and kept, where there is a place for it. */
  ignoreBecause?(x: WarningItem): void;
  /** The file can't be changed: nothing in it can be ignored or turned off, only everywhere. */
  readOnly?(): boolean;
  setOffHere(type: string, off: boolean): void;
  /** Everything ignored in the file, and every type off for it. */
  restoreAll(): void;
  setOffEverywhere(type: string, off: boolean): void;
  /** Settings ▸ Warnings. */
  settings(): void;
  review(): void;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const typeName = (id: string): string => warningType(id)?.name ?? 'A warning from a newer version';

/** The same warning in many places is one row. */
export interface WarningGroup { text: string; type: string; where?: string; items: WarningItem[] }

/** The warnings of one type with the same words (and place) together, in the order each was first met. */
export function groupWarnings(list: readonly WarningItem[]): WarningGroup[] {
  const groups = new Map<string, WarningGroup>();
  for (const x of list) {
    const key = `${currentId(x.type)}\n${x.where ?? ''}\n${x.text}`, g = groups.get(key);
    if (g) g.items.push(x);
    else groups.set(key, { text: x.text, type: x.type, where: x.where, items: [x] });
  }
  return [...groups.values()];
}

/** What a file of the host's is called in its commands. */
export const fileWord = (host: Pick<WarningsHost, 'area'>): string => (host.area === 'si' ? 'Project' : 'Document');

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What is hidden, for the line under a list: "3 ignored, 2 types off"; empty when nothing is. */
export function hiddenText(ignored: number, off: number): string {
  return [...(ignored ? [`${ignored} ignored`] : []), ...(off ? [`${plural(off, 'type')} off`] : [])].join(', ');
}

/** The types off for the file, and those off everywhere (each once). An SI project's own page has those turned off while one of its structures was drawn too. */
export function offTypes(host: Pick<WarningsHost, 'area' | 'fileOff'>): { here: string[]; everywhere: string[] } {
  const everywhere = typesOff(host.area).map((t) => t.id);
  const here = [...new Set((host.fileOff() ?? []).map(currentId))].filter((id) => !everywhere.includes(id) && (host.area === 'si' || warningType(id)?.area !== 'si'));
  return { here, everywhere };
}

/** The same for a host now. */
export function hiddenIn(host: WarningsHost): string {
  const off = offTypes(host);
  return hiddenText(host.ignored().length, off.here.length + off.everywhere.length);
}

/** The menu of a warning's other choices (its ⋯ button). */
export function warningMenu(at: HTMLElement, host: WarningsHost, x: WarningItem, about: () => void, count = 1): void {
  const r = at.getBoundingClientRect();
  const alike = () => host.items('list').concat(host.items('review')).filter((y, i, all) => y.type === x.type && all.findIndex((z) => z.key === y.key) === i);
  showContextMenu(r.right - 4, r.bottom + 2, [
    { label: 'Go To', run: () => x.goTo() }, null,
    // (of several in one row, a correction would change only one: they are gone to and corrected one by one)
    ...(x.choices && !host.readOnly?.() ? [...x.choices().filter((c) => count === 1 || c.all), null] : []),
    ...(host.readOnly?.() ? [] : [
      ...(host.ignoreBecause ? [{ label: 'Ignore With a Reason…', title: 'Ignore this one and say why (saved with the file)', run: () => host.ignoreBecause!(x) }] : []),
      { label: 'Ignore All Like This', title: `Ignore every “${typeName(x.type)}” warning here now (saved with the file)`, run: () => host.ignore(alike()) },
      { label: `Turn Off for This ${fileWord(host)}`, title: `Stop showing “${typeName(x.type)}” warnings in this file (saved with it)`, run: () => host.setOffHere(x.type, true) },
    ]),
    { label: 'Turn Off Everywhere', title: `Stop showing “${typeName(x.type)}” warnings in every file. Settings ▸ Warnings turns them on again`, run: () => host.setOffEverywhere(x.type, true) }, null,
    { label: 'About This Warning', run: about },
  ], { run: () => {} });
}

/** The most rows listed. */
const MOST = 100;

/** The list and its other view, drawn into `body`. */
export class WarningsView {
  private hidden = false;
  /** Groups gone to, and the item gone to last in each. */
  private at = new Map<string, number>();
  private about = new Set<string>();
  /** The major groups closed in the list. Text starts closed: it is underlined where it is typed, and can have many. */
  private closed = new Set<WarningGroupName>(['Text']);
  private hint = '';

  constructor(private host: WarningsHost, private o: { none?: string; went?(k: number, n: number, text: string): void } = {}) {}

  /** `hint`: said under the list. */
  draw(body: HTMLElement, hint = this.hint): void {
    this.hint = hint;
    const focused = body.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : null;
    const back = focused && { a: focused.a, i: Number(focused.i) };
    if (this.hidden) this.drawHidden(body); else this.drawList(body);
    // (the keys stay where they were in the list: on the row that took the place of one ignored)
    if (back?.a) {
      const same = [...body.querySelectorAll<HTMLElement>(`[data-a="${back.a}"]`)];
      (same.find((b) => Number(b.dataset.i) === back.i) ?? same[Math.min(back.i || 0, same.length - 1)] ?? body.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    }
  }

  private drawList(body: HTMLElement): void {
    const { host } = this, list = host.items('list'), groups = groupWarnings(list), hidden = hiddenIn(host);
    const review = host.items('review').length;
    const row = (g: WarningGroup, i: number) => {
      const n = g.items.length, fix = n === 1 ? g.items[0].fix : undefined, open = this.about.has(`${g.type}\n${g.text}`);
      return `<li><button class="w-text" data-a="go" data-i="${i}" title="${n > 1 ? 'Show them one by one' : 'Go to it'}">${g.where ? `<span class="w-where">${esc(g.where)}</span> ` : ''}${n > 1 ? `<b class="w-count">${n}×</b> ` : ''}${esc(g.text)}</button>`
        + `<span class="w-act">${fix ? `<button data-a="fix" data-i="${i}">${esc(fix.label)}</button>` : ''}`
        + `<button data-a="ignore" data-i="${i}" title="Stop flagging ${n > 1 ? 'these' : 'this one'} until ${n > 1 ? 'they change' : 'it changes'} (saved with the file)">${n > 1 ? 'Ignore All' : 'Ignore'}</button>`
        + `<button class="w-more" data-a="more" data-i="${i}" title="More choices" aria-label="More choices" aria-haspopup="menu">⋯</button></span>`
        + (open ? `<p class="w-about">${esc(warningType(g.type)?.why ?? '')}</p>` : '') + '</li>';
    };
    // (by major group, where more than one has something; the first MOST rows of each)
    const parts = WARNING_GROUPS.map((name) => ({ name, at: groups.map((g, i) => ({ g, i })).filter(({ g }) => { const t = warningType(g.type); return (t ? warningGroup(t) : 'Structures') === name; }) })).filter((p) => p.at.length);
    const rows = parts.map(({ name, at }) => {
      const open = parts.length === 1 || !this.closed.has(name), n = at.reduce((k, { g }) => k + g.items.length, 0);
      return (parts.length > 1 ? `<button class="w-group" data-a="group" data-i="${WARNING_GROUPS.indexOf(name)}" aria-expanded="${open}"><span class="w-chev" aria-hidden="true">${open ? '▾' : '▸'}</span>${name} <span class="muted">${n}</span></button>` : '')
        + (open ? `<ul class="warn-list">${at.slice(0, MOST).map(({ g, i }) => row(g, i)).join('')}</ul>${at.length > MOST ? `<p class="muted small">and ${at.length - MOST} more</p>` : ''}` : '');
    }).join('');
    body.innerHTML = (rows || `<p class="muted">${esc(this.o.none ?? (hidden ? 'No problems listed.' : 'No problems found.'))}</p>`)
      + (this.hint && parts.some((p) => p.name === 'Structures') ? `<p class="muted small">${esc(this.hint)}</p>` : '')
      + (hidden || review ? `<div class="w-foot">${hidden ? `<button class="link" data-a="hidden" title="See them, and bring them back">${hidden}</button>` : ''}`
        + (review ? `<button class="primary" data-a="review" title="Go through the ${plural(review, 'warning')} a review includes, one at a time">Review${review !== list.length ? ` (${review})` : ''}</button>` : '') + '</div>' : '');
    this.wire(body, (a, i, b) => {
      const g = groups[i];
      if (a === 'hidden') { this.hidden = true; this.draw(body); }
      else if (a === 'group') { const name = WARNING_GROUPS[i]; if (!this.closed.delete(name)) this.closed.add(name); this.draw(body); }
      else if (a === 'review') host.review();
      else if (a === 'go') this.go(g);
      else if (a === 'fix') g.items[0].fix?.run();
      else if (a === 'ignore') host.ignore(g.items);
      else if (a === 'more') warningMenu(b, host, g.items[0], () => { const k = `${g.type}\n${g.text}`; if (!this.about.delete(k)) this.about.add(k); this.draw(body); }, g.items.length);
    });
  }

  private go(g: WarningGroup): void {
    const key = `${g.type}\n${g.where ?? ''}\n${g.text}`, k = (this.at.get(key) ?? -1) + 1, n = g.items.length;
    this.at.set(key, k % n);
    g.items[k % n].goTo();
    if (n > 1) this.o.went?.(k % n + 1, n, g.text);
  }

  private drawHidden(body: HTMLElement): void {
    const { host } = this, groups = groupWarnings(host.ignored()), off = offTypes(host);
    const many = (g: WarningGroup) => (g.items[0].noun ? plural(g.items.length, g.items[0].noun) : g.items.length > 1 ? `${g.items.length}×` : '');
    const part = (title: string, rows: string) => (rows ? `<h4>${title}</h4><ul class="warn-list">${rows}</ul>` : '');
    const types = (list: string[], a: string) => list.map((id, i) => `<li><span>${esc(typeName(id))}</span><span class="w-act"><button data-a="${a}" data-i="${i}">Turn On</button></span></li>`).join('');
    body.innerHTML = '<div class="w-head"><b>Ignored and Turned Off</b><button data-a="back" title="Back to the warnings">‹ Back</button></div>'
      + part(`Ignored in This ${fileWord(host)}`, groups.slice(0, MOST).map((g, i) => `<li><span>${g.where ? `<span class="w-where">${esc(g.where)}</span> ` : ''}${esc(g.text)} <span class="muted">${many(g)}</span></span><span class="w-act"><button data-a="restore" data-i="${i}">Restore</button></span></li>`).join(''))
      + part(`Off for This ${fileWord(host)}`, types(off.here, 'here'))
      + part('Off Everywhere', types(off.everywhere, 'everywhere'))
      + (groups.length + off.here.length + off.everywhere.length ? '' : '<p class="muted">Nothing is ignored or turned off.</p>')
      + `<div class="w-foot"><button class="link" data-a="settings">Warnings Settings</button>${groups.length + off.here.length ? `<button data-a="all">Restore All in This ${fileWord(host)}</button>` : ''}</div>`;
    this.wire(body, (a, i) => {
      if (a === 'back') { this.hidden = false; this.draw(body); }
      else if (a === 'restore') host.restore(groups[i].items);
      else if (a === 'here') host.setOffHere(off.here[i], false);
      else if (a === 'everywhere') host.setOffEverywhere(off.everywhere[i], false);
      else if (a === 'settings') host.settings();
      else if (a === 'all') host.restoreAll();
    });
  }

  private wire(body: HTMLElement, run: (a: string, i: number, b: HTMLElement) => void): void {
    for (const b of body.querySelectorAll<HTMLElement>('[data-a]')) b.addEventListener('click', () => run(b.dataset.a!, Number(b.dataset.i ?? 0), b));
  }
}

