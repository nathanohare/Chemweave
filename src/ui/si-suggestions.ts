// Review Suggestions: every value Chemweave read but wasn't sure of (si/suggestions.ts), one at a time
// with the original lines it came from, or one kind together. Also the chip beside a field's empty box.
// Nothing here is filled in until the person accepts or types it.

import type { MolFacts } from '../si/chem';
import { hrmsTolerance } from '../si/checks';
import { fieldDef, sameAdduct } from '../si/fields';
import { readingChecks, type Check } from '../si/hrms-evidence';
import { localIso, fieldKeys, valuesOf, type SiCompound, type SiProject } from '../si/project';
import { accepted, rejected, reopened, suggestedParts, suggestionOf, withTyped, type Reading, type Suggestion } from '../si/suggestions';
import { addInfo } from './info-tip';

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
function button(text: string, title: string, run: () => void, cls = 'si-btn'): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  b.title = title;
  // (the second click of a double-click is on what the first one brought there)
  b.addEventListener('click', (e) => { if (e.detail < 2) run(); });
  return b;
}
const icon = (path: string): string => `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const DASH = icon('<path d="M4 8h8"/>'), YES = icon('<path d="M2.5 8.5l3.5 4 7.5-9"/>'), NO = icon('<path d="M3.5 3.5l9 9m0-9l-9 9"/>'), PEN = icon('<path d="M3 13l1-3.5L11.5 2 14 4.5 6.5 12z" stroke-width="1.4"/>');
function iconButton(svg: string, title: string, run: () => void, cls: string): HTMLButtonElement {
  const b = button('', title, run, `si-sug-ib ${cls}`);
  b.innerHTML = svg;
  b.setAttribute('aria-label', title);
  return b;
}

/** Where a suggestion is: a box of a field on a compound's page. */
export interface Place { compound: string; field: string; part: string }
const keyOf = (x: Place): string => `${x.compound}/${x.field}/${x.part}`;
interface Entry extends Place { c: SiCompound; value: Json; s: Suggestion }

/** What a suggestion is about: "HRMS Adduct". */
function kindOf(x: Pick<Place, 'field' | 'part'>): string {
  const def = fieldDef({ key: x.field }), part = def?.parts?.find((p) => p.key === x.part);
  return [def?.label ?? x.field, part?.label ?? ''].filter(Boolean).join(' ');
}

/** What a field's value becomes, or null when what was decided on isn't there any more (decided, typed or read anew meanwhile). */
type Next = (value: Json) => Json | null;
/** One box decided. */
export interface Decision { c: SiCompound; field: string; part: string; next: Next }

/** What the SI page does for its suggestions. */
export interface SuggestionHost {
  project(): SiProject | null;
  idOf(c: SiCompound): string;
  nameOf(c: SiCompound): string;
  factsOf(c: SiCompound): MolFacts | null;
  /** The structure's picture as SVG, as the compound's page shows it ('' when it has none). */
  drawing(c: SiCompound): string;
  /** A picture of the original lines, kept until the project is closed: an address for it. */
  lines(x: Place): string | undefined;
  /** Save decisions as one step of Undo. */
  decide(list: Decision[], label: string): Promise<void>;
  open(c: SiCompound, field: string): void;
  undo(): void;
  redraw(): void;
  flash(text: string): void;
}

const fieldValue = (c: SiCompound, field: string): Json => { const v = valuesOf(c)[field]; return isObj(v) ? v : {}; };
const isOpen = (x: Entry): boolean => !x.s.rejected;

/** Every suggestion of a project, in its compounds' order; rejected ones only with `withRejected`. */
export function suggestionsOf(p: SiProject, withRejected = false): (Entry)[] {
  // (a field taken off its page keeps its value, and has nothing to decide)
  return p.compounds.flatMap((c) => fieldKeys(c).flatMap((field) => suggestedParts(valuesOf(c)[field]).flatMap((part) => {
    const value = fieldValue(c, field), s = suggestionOf(value, part);
    return s && (withRejected || !s.rejected) ? [{ compound: c.id, field, part, c, value, s }] : [];
  })));
}

/** `to`, for a value whose suggestion is still `s`: a click or key press that comes late changes nothing else. */
const still = (s: Suggestion, part: string, to: (v: Json) => Json): Next => (v) => { const at = suggestionOf(v, part); return at && JSON.stringify(at) === JSON.stringify(s) ? to(v) : null; };
const take = (s: Suggestion, r: Reading, part: string): Next => still(s, part, (v) => accepted(v, part, r));
const typed = (s: Suggestion, text: string, part: string): Next => still(s, part, (v) => withTyped(v, part, text, part === 'adduct' ? sameAdduct : undefined));
const no = (s: Suggestion, p: SiProject, part: string): Next => still(s, part, (v) => rejected(v, part, p.byName, localIso(new Date())));
const again = (s: Suggestion, part: string): Next => still(s, part, (v) => reopened(v, part));

/** The line of a box for a value typed in place of the readings. */
function editor(kind: string, from: string, save: (text: string) => void, cancel: () => void): HTMLElement {
  const box = el('span', 'si-sug-edit'), input = el('input');
  input.value = from;
  input.setAttribute('aria-label', `Value for ${kind}`);
  const go = (): void => { const t = input.value.trim(); if (t) save(t); else input.focus(); };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
  });
  box.append(input, button('Save', 'Save this value (Enter)', go, 'si-btn si-sug-main'), button('Cancel', 'Keep the suggestion (Esc)', cancel));
  requestAnimationFrame(() => { if (input.isConnected) { input.focus(); input.select(); } });
  return box;
}

/** Beside a field's empty box: what was read, why it isn't certain, and Accept, Reject, Edit. Null when there is none. */
export function suggestionChip(host: SuggestionHost, c: SiCompound, field: string, part: string, review: (at: Place) => void): HTMLElement | null {
  const p = host.project(), value = fieldValue(c, field), s = suggestionOf(value, part);
  if (!p || !s) return null;
  const kind = kindOf({ field, part }), chip = el('span', 'si-sug-chip');
  chip.dataset.part = part;
  const decide = (next: Next, label: string): void => void host.decide([{ c, field, part, next }], label);
  if (s.rejected) {
    chip.classList.add('is-rejected');
    chip.title = `The suggestion was rejected${s.rejected.by ? ` by ${s.rejected.by}` : ''}, so the box stays empty and nothing is assumed.`;
    chip.append(el('span', 'si-sug-why', 'Left blank'));
    if (!p.readOnly) chip.append(button('Decide Again', 'Show the suggestion again', () => decide(again(s, part), 'Decide Again'), 'si-link'));
    return chip;
  }
  const draw = (isEditing: boolean): void => {
    chip.replaceChildren();
    if (isEditing) {
      chip.append(editor(kind, s.readings[0]?.set[part] ?? '', (t) => decide(typed(s, t, part), 'Edit Suggestion'), () => draw(false)));
      return;
    }
    s.readings.forEach((r, i) => {
      if (i) chip.append(el('span', 'si-sug-why', 'or'));
      if (s.readings.length === 1 || p.readOnly) chip.append(el('b', '', `${r.label}?`));
      else chip.append(button(r.label, `Accept this reading${r.note ? `: ${r.note}` : ''}`, () => decide(take(s, r, part), 'Accept Suggestion')));
    });
    chip.append(el('span', 'si-sug-why', s.why));
    if (!p.readOnly) {
      if (s.readings.length === 1) chip.append(iconButton(YES, 'Accept', () => decide(take(s, s.readings[0], part), 'Accept Suggestion'), 'is-yes'));
      chip.append(iconButton(NO, s.readings.length > 1 ? 'Reject all: leave the box blank' : 'Reject: leave the box blank', () => decide(no(s, p, part), 'Reject Suggestion'), 'is-no'),
        iconButton(PEN, 'Edit: type the value', () => draw(true), ''));
    }
    chip.append(button('Review', 'See the original lines in Review Suggestions', () => review({ compound: c.id, field, part }), 'si-link'));
  };
  draw(false);
  // (in the field's label: a click on the chip isn't one on the box)
  chip.addEventListener('click', (e) => { if (!(e.target as Element).closest('input')) e.preventDefault(); });
  return chip;
}

/** The Review Suggestions page. One for each window; what it remembers is of one project. */
export class SuggestionsPage {
  constructor(private readonly host: SuggestionHost) {}
  private of: SiProject | null = null;
  /** The one shown, and the kind shown together (none: one at a time). */
  private at = '';
  private together = '';
  private isEditing = false;
  /** Decided while the page is used: they stay listed, as what they became. */
  private readonly done = new Map<string, Place>();
  /** Being saved: decided already, so the next key press is for the next one. */
  private readonly saving = new Set<string>();
  private isTodo(e: { x: Entry | null }): e is { x: Entry } { return !!e.x && isOpen(e.x) && !this.saving.has(keyOf(e.x)); }

  /** Show one suggestion the next time the page is drawn. */
  show(x: Place): void { this.keep(); this.at = keyOf(x); this.together = ''; this.isEditing = false; }
  /** The page is opened anew: what was decided before isn't listed again. */
  fresh(): void { this.done.clear(); this.at = ''; this.together = ''; this.isEditing = false; }

  private keep(): void { const p = this.host.project(); if (p !== this.of) { this.of = p; this.fresh(); } }

  /** Those to decide and those decided here, by kind, in the order of the project. */
  private entries(p: SiProject): { x: Entry | null; place: Place; c: SiCompound }[] {
    const open = new Map(suggestionsOf(p, true).filter((x) => isOpen(x) || this.done.has(keyOf(x))).map((x) => [keyOf(x), x]));
    const of = new Map<string, { x: Entry | null; place: Place }[]>();
    const put = (x: Entry | null, { compound, field, part }: Place): void => { const had = of.get(compound), e = { x, place: { compound, field, part } }; if (had) had.push(e); else of.set(compound, [e]); };
    for (const x of open.values()) put(x, x);
    for (const [k, place] of this.done) if (!open.has(k)) put(null, place);
    const kinds = new Map<string, { x: Entry | null; place: Place; c: SiCompound }[]>();
    for (const c of p.compounds) for (const e of of.get(c.id) ?? []) { const k = kindOf(e.place), had = kinds.get(k); if (had) had.push({ ...e, c }); else kinds.set(k, [{ ...e, c }]); }
    return [...kinds.values()].flat();
  }

  draw(out: HTMLElement): void {
    const p = this.host.project();
    if (!p) return;
    this.keep();
    const list = this.entries(p), todo = list.filter((e) => this.isTodo(e));
    const card = el('div', 'si-card si-sug'), head = el('div', 'si-card-head');
    const h = el('h2', 'si-title', 'Review Suggestions');
    addInfo(h, 'Values Chemweave read but wasn’t sure of. Each one stays blank, in the project and in what you export, until you accept it or type a value. Keys: A accepts, 1 to 9 choose a reading, R rejects, E edits, the up and down arrows move, and Ctrl+Z undoes.');
    head.append(h);
    if (list.length) head.append(el('span', 'muted si-sug-count', `${list.length - todo.length} of ${list.length} decided`));
    card.append(head);
    out.append(card);
    if (!list.length) { card.append(el('p', 'muted si-note', 'Nothing to review. Values that Import SI isn’t sure of are listed here.')); return; }
    if (!list.some((e) => keyOf(e.place) === this.at)) this.at = keyOf((todo[0] ?? list[0]).place);
    if (this.together && !list.some((e) => kindOf(e.place) === this.together)) this.together = '';
    const now = list.find((e) => keyOf(e.place) === this.at)!;
    const body = el('div', 'si-sug-body');
    body.tabIndex = -1;
    body.append(this.list(list));
    if (this.together) body.append(this.group(p, list.filter((e) => kindOf(e.place) === this.together)));
    else body.append(this.original(now), this.decision(p, list, now));
    body.addEventListener('keydown', (e) => this.key(e, p, list, now));
    card.append(body);
    requestAnimationFrame(() => {
      // (the keys work at once; a box being typed in keeps them)
      if (body.isConnected && !this.isEditing && (document.activeElement === document.body || !document.activeElement || out.contains(document.activeElement))) body.focus({ preventScroll: true });
      const on = body.querySelector<HTMLElement>('.si-sug-item.on'), box = on?.closest<HTMLElement>('.si-sug-list');
      if (on && box && (on.offsetTop < box.scrollTop || on.offsetTop + on.offsetHeight > box.scrollTop + box.clientHeight)) box.scrollTop = on.offsetTop - box.clientHeight / 2;
    });
  }

  private again(): void { this.host.redraw(); }
  private go(list: { place: Place }[], by: number): void {
    const i = list.findIndex((e) => keyOf(e.place) === this.at);
    this.at = keyOf(list[(i + by + list.length) % list.length].place);
    this.isEditing = false;
    this.again();
  }

  private async decide(list: { x: Entry | null; place: Place }[], which: Decision[], label: string): Promise<void> {
    const keys = which.map((d) => keyOf({ compound: d.c.id, field: d.field, part: d.part }));
    for (const d of which) { const place = { compound: d.c.id, field: d.field, part: d.part }; this.done.set(keyOf(place), place); }
    this.isEditing = false;
    // on to the next one not decided, after the last of these first
    const from = list.findIndex((e) => keyOf(e.place) === keys[keys.length - 1]);
    const next = [...list.slice(from + 1), ...list.slice(0, from)].find((e) => this.isTodo(e) && !keys.includes(keyOf(e.place)));
    if (next && !this.together) this.at = keyOf(next.place);
    for (const k of keys) this.saving.add(k);
    this.again();
    try { await this.host.decide(which, label); } finally { for (const k of keys) this.saving.delete(k); this.again(); }
    const p = this.host.project();
    if (!next && p && !suggestionsOf(p).length) this.host.flash('Every suggestion is decided.');
  }
  private one(x: Entry, next: Next): Decision { return { c: x.c, field: x.field, part: x.part, next }; }

  private key(e: KeyboardEvent, p: SiProject, list: { x: Entry | null; place: Place }[], now: { x: Entry | null }): void {
    if (e.ctrlKey || e.metaKey || e.altKey || this.together || (e.target as Element).closest('input, select, textarea, [contenteditable="true"]')) return;
    const k = e.key.toLowerCase(), x = this.isTodo(now) && !p.readOnly ? now.x : null;
    const did = (f: () => void): void => { e.preventDefault(); e.stopPropagation(); f(); };
    if (k === 'arrowdown') did(() => this.go(list, 1));
    else if (k === 'arrowup') did(() => this.go(list, -1));
    else if (!x || e.repeat) return;
    else if (k === 'a' && x.s.readings.length === 1) did(() => void this.decide(list, [this.one(x, take(x.s, x.s.readings[0], x.part))], 'Accept Suggestion'));
    else if (/^[1-9]$/.test(k) && x.s.readings[Number(k) - 1]) did(() => void this.decide(list, [this.one(x, take(x.s, x.s.readings[Number(k) - 1], x.part))], 'Accept Suggestion'));
    else if (k === 'r') did(() => void this.decide(list, [this.one(x, no(x.s, p, x.part))], 'Reject Suggestion'));
    else if (k === 'e') did(() => { this.isEditing = true; this.again(); });
  }

  /** What a decided box became. */
  private became(c: SiCompound, place: Place): string {
    if (this.saving.has(keyOf(place))) return '…';
    const v = fieldValue(c, place.field)[place.part], text = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
    return text || 'left blank';
  }

  private list(list: { x: Entry | null; place: Place; c: SiCompound }[]): HTMLElement {
    const box = el('div', 'si-sug-list');
    let kind = '';
    for (const e of list) {
      const k = kindOf(e.place), key = keyOf(e.place);
      if (k !== kind) {
        kind = k;
        const h = el('div', 'si-sug-kind', k), n = list.filter((y) => kindOf(y.place) === k && this.isTodo(y) && y.x.s.readings.length === 1).length;
        if (n > 1 && this.together !== k) h.append(button('Show Together', `See these ${n} with their original lines, and accept them at once`, () => { this.together = k; this.isEditing = false; this.again(); }, 'si-link'));
        box.append(h);
      }
      const isDone = !this.isTodo(e), row = button('', this.host.nameOf(e.c), () => { this.at = key; this.together = ''; this.isEditing = false; this.again(); }, `si-sug-item${key === this.at && !this.together ? ' on' : ''}${isDone ? ' done' : ''}`);
      const n = e.x?.s.readings.length ?? 0;
      row.append(el('b', '', this.host.idOf(e.c)), el('span', '', isDone ? this.became(e.c, e.place) : n > 1 ? `${n} readings` : e.x!.s.readings[0]?.label ?? 'not read'));
      if (isDone) { const t = el('i', 'si-sug-tick'); t.innerHTML = YES; row.append(t); }
      if (key === this.at && !this.together) row.setAttribute('aria-current', 'true');
      box.append(row);
    }
    return box;
  }

  /** The original text, the part the value was read from marked. */
  private text(s: Suggestion, cls = 'si-sug-text'): HTMLElement {
    const box = el('div', cls), t = s.source?.text ?? '', mark = s.source?.mark ?? '', i = mark ? t.indexOf(mark) : -1;
    if (i < 0) box.textContent = t; else box.append(t.slice(0, i), el('mark', '', mark), t.slice(i + mark.length));
    return box;
  }

  private original(e: { x: Entry | null; place: Place; c: SiCompound }): HTMLElement {
    const box = el('div', 'si-sug-source'), src = e.x?.s.source, c = e.c;
    const head = el('div', 'si-sug-bar');
    head.append(el('b', '', 'Original'));
    if (src) {
      head.append(el('span', 'muted', [src.file, src.page ? `page ${src.page}` : ''].filter(Boolean).join(', ')));
      const paper = this.text(e.x!.s), url = this.host.lines(e.place);
      if (url) { const img = el('img', 'si-sug-lines'); img.src = url; img.alt = 'The original lines, as in the PDF'; paper.prepend(img); }
      box.append(head, paper);
    } else box.append(head, el('p', 'muted si-note', 'The original lines are shown while a value isn’t decided. Undo, or emptying the box, brings them back.'));
    const svg = this.host.drawing(c), facts = this.host.factsOf(c)?.info;
    const page = el('div', 'si-sug-mol');
    if (svg) { const pic = el('div', 'si-sug-pic'); pic.innerHTML = svg; page.append(pic); }
    const about = el('div', 'si-sug-about');
    about.append(el('b', '', svg ? 'Structure on the page' : 'No structure on the page'));
    if (facts) about.append(el('div', 'muted', facts.formula.replace(/\d/g, (d) => String.fromCharCode(0x2080 + Number(d)))));
    about.append(button('Open Compound', 'Open the compound at this field', () => this.host.open(c, e.place.field), 'si-link'));
    page.append(about);
    box.append(page);
    return box;
  }

  private checks(x: Entry): Check[] {
    return x.field === 'hrms' && x.part === 'adduct' ? readingChecks(this.host.factsOf(x.c), x.value, x.s.readings, hrmsTolerance(this.host.project()?.settings ?? {})) : [];
  }

  private decision(p: SiProject, list: { x: Entry | null; place: Place; c: SiCompound }[], e: { x: Entry | null; place: Place; c: SiCompound }): HTMLElement {
    const box = el('div', 'si-sug-decide'), { x, c } = e, kind = kindOf(e.place);
    const top = el('div');
    top.append(el('div', 'muted', `${this.host.idOf(c)} ${this.host.nameOf(c)}`.trim()), el('b', 'si-sug-what', kind));
    box.append(top);
    const withKey = (b: HTMLButtonElement, k: string): HTMLButtonElement => { b.append(' ', el('kbd', '', k)); return b; };
    if (x && this.isTodo(e)) {
      top.append(el('div', 'si-sug-why', x.s.why));
      const one = x.s.readings.length === 1;
      x.s.readings.forEach((r, i) => {
        const b = button('', 'Accept this reading', () => void this.decide(list, [this.one(x, take(x.s, r, x.part))], 'Accept Suggestion'), 'si-sug-reading'), t = el('span');
        b.disabled = p.readOnly;
        t.append(el('b', '', r.label), ...(r.note ? [el('small', '', r.note)] : []));
        b.append(el('kbd', '', one ? 'A' : String(i + 1)), t);
        box.append(b);
      });
      const checks = this.checks(x);
      if (checks.length) {
        const ul = el('ul', 'si-sug-checks');
        for (const k of checks) { const li = el('li', k.isFor ? 'is-yes' : k.isFor === false ? 'is-no' : 'muted'); li.innerHTML = k.isFor ? YES : k.isFor === false ? NO : DASH; li.append(el('span', '', k.text)); ul.append(li); }
        box.append(ul);
      }
      if (this.isEditing && !p.readOnly) box.append(editor(kind, x.s.readings[0]?.set[x.part] ?? '', (t) => void this.decide(list, [this.one(x, typed(x.s, t, x.part))], 'Edit Suggestion'), () => { this.isEditing = false; this.again(); }));
      else if (!p.readOnly) {
        const acts = el('div', 'si-sug-acts');
        if (one) acts.append(withKey(button('Accept', 'Fill in this value', () => void this.decide(list, [this.one(x, take(x.s, x.s.readings[0], x.part))], 'Accept Suggestion'), 'si-btn si-sug-main si-sug-wide'), 'A'));
        acts.append(withKey(button(x.s.readings.length > 1 ? 'Reject All' : x.s.readings.length ? 'Reject' : 'Leave Blank', 'Leave the box blank', () => void this.decide(list, [this.one(x, no(x.s, p, x.part))], 'Reject Suggestion')), 'R'),
          withKey(button(x.s.readings.length ? 'Edit' : 'Type a Value', 'Type the value yourself', () => { this.isEditing = true; this.again(); }), 'E'));
        box.append(acts);
      }
    } else {
      const text = this.became(c, e.place), done = el('div', 'si-sug-done', x?.s.rejected ? 'Rejected: left blank' : text);
      box.append(done);
      if (x?.s.rejected && !p.readOnly) done.append(button('Decide Again', 'Show the suggestion again', () => void this.host.decide([this.one(x, again(x.s, x.part))], 'Decide Again').then(() => this.again()), 'si-link'));
    }
    const foot = el('div', 'si-sug-foot');
    foot.append(button('‹ Previous', 'Previous (Up arrow)', () => this.go(list, -1)), button('Next ›', 'Next (Down arrow)', () => this.go(list, 1)));
    if (!p.readOnly) { const u = button('Undo', 'Undo (Ctrl+Z)', () => this.host.undo()); u.disabled = !this.done.size; foot.append(u); }
    box.append(foot);
    return box;
  }

  /** One kind together: each with its original line, and Accept All for those with a single reading. */
  private group(p: SiProject, list: { x: Entry | null; place: Place; c: SiCompound }[]): HTMLElement {
    const box = el('div', 'si-sug-group'), head = el('div', 'si-sug-bar');
    // (one that the structure or the mass speaks against is left to be decided by itself)
    const open = list.flatMap((e) => (this.isTodo(e) && e.x.s.readings.length === 1 && !e.x.s.doubtful && !this.checks(e.x).some((k) => k.isFor === false) ? [e.x] : []));
    const all = button(`Accept All (${open.length})`, 'Accept every value listed here with a single reading that nothing speaks against, as one step of Undo', () => void this.decide(list, open.map((x) => this.one(x, take(x.s, x.s.readings[0], x.part))), 'Accept All Suggestions'), 'si-btn si-sug-main');
    all.disabled = p.readOnly || !open.length;
    head.append(el('b', 'si-sug-what', this.together), button('One at a Time', 'Go through them one at a time', () => { this.together = ''; this.again(); }), all);
    box.append(head);
    for (const e of list) {
      const row = el('div', 'si-sug-row'), { x } = e;
      row.append(el('b', '', this.host.idOf(e.c)));
      if (!x || !this.isTodo(e)) { row.append(el('span', 'muted', 'Decided'), el('b', '', this.became(e.c, e.place)), el('span')); box.append(row); continue; }
      const acts = el('span', 'si-sug-row-acts'), one = x.s.readings.length === 1;
      if (one && !p.readOnly) acts.append(iconButton(YES, 'Accept', () => void this.decide(list, [this.one(x, take(x.s, x.s.readings[0], x.part))], 'Accept Suggestion'), 'is-yes'), iconButton(NO, 'Reject: leave the box blank', () => void this.decide(list, [this.one(x, no(x.s, p, x.part))], 'Reject Suggestion'), 'is-no'));
      else acts.append(button('Review', 'Open this one', () => { this.at = keyOf(x); this.together = ''; this.again(); }, 'si-link'));
      const reads = el('span');
      reads.append(el('b', '', one ? x.s.readings[0].label : x.s.readings.length ? `${x.s.readings.length} readings` : 'not read'));
      if (one && x.s.readings[0].note) reads.append(el('small', 'muted', x.s.readings[0].note));
      reads.append(el('small', 'muted', x.s.why));
      for (const k of one ? this.checks(x) : []) if (k.isFor === false) reads.append(el('small', 'is-no', k.text));
      row.append(this.text(x.s, 'si-sug-line'), reads, acts);
      box.append(row);
    }
    return box;
  }
}
