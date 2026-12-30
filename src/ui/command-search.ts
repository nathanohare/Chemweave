// Search Commands (Alt+Q, or the search box at the top): type a few letters of what you want
// to do and pick it from the list, as in Office's "Tell me" box. It lists every menu command,
// the buttons on the ribbon showing, and the drawing tools, with their keys; then the pages of
// Settings and the sections of the User Guide.

import { hasScripts, plainScripts, scriptsRegExp } from '../text/plain-scripts';

export interface CommandItem {
  /** Unique, e.g. "cmd:save" or "tool:bond-wedge". */
  id: string;
  label: string;
  /** Where it lives: "File menu", "Home tab", "Drawing tools". */
  place: string;
  /** The tip on the place, when it is shortened (a recent file's full path). */
  placeTip?: string;
  /** More words that find it (its tool tip). */
  more?: string;
  key?: string;
  /** Ticked menu options show their tick. */
  checked?: boolean | null;
  /** The command's picture (an SVG drawn for this app), shown beside its name. */
  icon?: string;
  run(): void;
}

/** Commands people reach for most, which win a tie with a rarer command of the same words. */
const COMMON = new Set(['cmd:new', 'cmd:open', 'cmd:save', 'cmd:save-as', 'cmd:print', 'cmd:undo', 'cmd:redo', 'cmd:cut', 'cmd:copy', 'cmd:paste',
  'cmd:select-all', 'cmd:find', 'cmd:clean-up', 'cmd:name-to-structure', 'cmd:export-picture', 'cmd:export-pdf', 'cmd:insert-picture',
  'cmd:insert-table', 'cmd:check-structure', 'cmd:new-slide', 'cmd:hotkeys', 'cmd:preferences']);

const normDashes = (s: string) => s
  // (counter-clockwise or counter clockwise, also while it is being typed: counter-cl, counter cl)
  .replace(/\bcounter[\s\-‐‑–—−]*(?=c)/g, 'counter')
  // (anti-clockwise or anti clockwise, the British way, read as anticlockwise)
  .replace(/\banti[\s\-‐‑–—−]*(?=cl)/g, 'anti')
  .replace(/[…'’]/g, '');
/** The words of a name or a search, with subscripts as plain digits (ch3 finds CH₃). */
const words = (s: string) => normDashes(plainScripts(s.toLowerCase())).split(/[^a-z0-9α-ω+#]+/).filter(Boolean);
/**
 * Words keeping subscript/superscript digits and signs so a script search doesn't fold ² into ₂.
 * A minus sign (−) typed straight after a raised digit or sign is read as a raised ⁻, so O²−
 * keeps its charge; a minus anywhere else still separates words (Cl−, zoom−out).
 */
const rawWords = (s: string) => normDashes(s.toLowerCase()).replace(/([⁰¹²³⁴-⁹⁺⁻])−/g, '$1⁻')
  .split(/[^a-z0-9α-ω+#₀-₉⁰¹²³⁴-⁹⁺₊⁻₋]+/).filter(Boolean);
const stickyStarts = (re: RegExp, s: string) => { re.lastIndex = 0; return re.test(s); };
const stickyEquals = (re: RegExp, s: string) => { re.lastIndex = 0; return re.test(s) && re.lastIndex === s.length; };
/** British spellings typed into the search find the commands, which are spelt the American way. */
const US: [RegExp, string][] = [[/colour/g, 'color'], [/centre/g, 'center'], [/^grey/, 'gray'], [/^anticlockwise$/, 'counterclockwise'], [/^cw$/, 'clockwise'], [/^ccw$/, 'counterclockwise'], [/(behavi|favo|neighb)our/, '$1or'],
  [/^(analy|recogni|organi|customi|optimi|normali|minimi|maximi|summari|visuali|categori|randomi)s(e|ed|es|ing|ation)$/, '$1z$2'], [/^(label|cancel|model)led$/, '$1ed'], [/^maths$/, 'math']];
const american = (w: string) => US.reduce((x, [re, to]) => x.replace(re, to), w);

/**
 * Words from the names commands had before they took their standard names (2026-11), so
 * typing an old name ("Space Evenly", "Hotkeys", "Nickname") still finds the command.
 */
const FORMER_NAMES: [RegExp, string][] = [
  [/^Align (Left|Right|Top|Bottom)$/, 'line up edges'],
  [/^Align (Center|Middle)$/, 'line up centres centers middles across down'],
  [/^Distribute (Horizontally|Vertically)$/, 'space evenly across down'],
  [/^Structure from Name or SMILES/, 'name to structure'],
  [/^Flip Horizontal/, 'flip left to right'],
  [/^Flip Vertical/, 'flip top to bottom'],
  [/Preserve Stereochemistry/, 'keeping configuration'],
  [/^Rotate\b/, 'turn'],
  // (the Edit menu and Arrange toolbox said "Rotate 90° Clockwise/Counterclockwise" until 2026-12)
  [/^Rotate Right 90°$/, 'clockwise'],
  [/^Rotate Left 90°$/, 'counterclockwise'],
  [/3-D Rotation/, 'turn in 3-d'],
  [/Collapse/, 'fold'],
  [/^(Select|Deselect) All$/, 'tick all none'],
  [/Rectangle/, 'box'],
  [/Highlight Style/, 'highlight look'],
  [/^(Detach|Unpin)/, 'unstick untie'],
  [/^Pin to/, 'tie stick'],
  [/^Custom/, 'your own'],
  [/Abbreviation/, 'nickname'],
  [/Keyboard Shortcuts/, 'hotkeys'],
  // C9 (2026-11-22): the New items were "Presentation (Slide Show)", "Document (Text Document)", "Design (Posters…)"
  // (one line each, so "posters" finds Blank Design only; review of F5, R15)
  [/^Blank canvas$/i, 'new canvas chemistry'],
  [/^Blank document$/i, 'new document text'],
  [/^Blank presentation$/i, 'new presentation slide show slideshow'],
  [/^Blank spreadsheet$/i, 'new spreadsheet tables charts dashboards'],
  [/^Blank design$/i, 'new design posters graphical abstracts figures'],
  [/Snap to Objects/, 'toggle object snapping snap objects to grid'],
  [/^Clean Up and Orient Reaction/, 'orienting like the start'],
  [/^(Next|Previous) Pane$/, 'part of the window region'],
  [/^Check Structure$/, 'next warning'],
  [/Chemical Abbreviation Tooltips/, 'group tooltips'],
  [/Show\/Hide Explicit Hydrogens/, 'h atoms hide draw'],
  [/Add Hapto Bond/, 'bond metal to ring'],
  [/Import .*Picture|^Import \d/, 'read'],
  [/^Match Orientation of First/, 'orient like first'],
  [/^Expand Label/, 'expand to structure full'],
  [/^Use System Setting$/, 'as the computer is set'],
  [/Color by Type/, 'kind'],
  [/in Menu Bar$/, 'menu row'],
  [/Header & Footer/, 'header and footer'],
  [/Sort & Filter/, 'sort and filter'],
  [/^Attach File/, 'add a file'],
  [/Type$|Types\b/, 'kind'],
  [/Style|Formatting/, 'look'],
  [/^Smart Scheme…?$/, 'catalytic cycle'],
];

/** Old names of a command now known by `label`, as search words (empty when it kept its name). */
export function formerNames(label: string): string {
  return FORMER_NAMES.filter(([re]) => re.test(label)).map(([, w]) => w).join(' ');
}


/**
 * How well an item matches what was typed: every typed word must start a word of its name,
 * be inside its name, or start a word of where it lives or its tool tip. Names that start with
 * what was typed come first. Null when it doesn't match.
 */
/** What was typed, read once for every item searched (the patterns for its sub- and superscripts made once). */
interface Query {
  words: { raw: string; pre: RegExp | null; any: RegExp | null }[];
  scripts: boolean;
  rawTyped: string;
  typedPre: RegExp | null;
}
let lastQuery: { text: string; q: Query } | null = null;
function readQuery(text: string): Query {
  if (lastQuery?.text === text) return lastQuery.q;
  const qw = rawWords(text).map((raw) => (hasScripts(raw) ? { raw, pre: scriptsRegExp(raw, 'uy', true), any: scriptsRegExp(raw, 'u', true) } : { raw, pre: null, any: null }));
  const rawTyped = text.trim().toLowerCase().replace(/[…'’]/g, '');
  const scripts = hasScripts(rawTyped);
  const q: Query = { words: qw, scripts, rawTyped, typedPre: scripts ? scriptsRegExp(rawTyped, 'uy', true) : null };
  lastQuery = { text, q };
  return q;
}

export function matchScore(item: Pick<CommandItem, 'label' | 'place' | 'more'> & { id?: string }, query: string): number | null {
  const q = readQuery(query);
  if (!q.words.length) return 0;
  const name = words(item.label), joined = plainScripts(item.label.toLowerCase());
  const former = formerNames(item.label);
  const other = [...words(item.place), ...words(item.more ?? ''), ...words(former)];
  const rawJoined = item.label.toLowerCase();
  // (the words as written, sub- and superscripts kept: only for a query that has some)
  let rawName: string[] | null = null, rawOther: string[] | null = null;
  let score = 0;
  for (const { raw, pre, any } of q.words) {
    if (hasScripts(raw)) {
      if (!pre || !any) return null;
      rawName ??= rawWords(item.label);
      rawOther ??= [...rawWords(item.place), ...rawWords(item.more ?? ''), ...rawWords(former)];
      if (rawName.some((n) => stickyEquals(pre, n))) score += 5;
      else if (rawName.some((n) => stickyStarts(pre, n))) score += 4;
      else if (any.test(rawJoined)) score += 2;
      else if (rawOther.some((n) => stickyStarts(pre, n))) score += 1;
      else return null;
    } else {
      const w = american(raw);
      if (name.includes(w)) score += 5;
      else if (name.some((n) => n.startsWith(w))) score += 4;
      else if (joined.includes(w)) score += 2;
      else if (other.some((n) => n.startsWith(w))) score += 1;
      else return null;
    }
  }
  const rawTyped = q.rawTyped;
  if (q.scripts) {
    const pre = q.typedPre;
    const rawLabel = rawJoined.replace(/[…'’]/g, '');
    if (pre) {
      if (stickyEquals(pre, rawLabel)) score += 10;
      else if (stickyStarts(pre, rawLabel)) score += 4;
    }
  } else {
    const typed = plainScripts(rawTyped);
    if (joined.replace(/[…'’]/g, '') === typed) score += 10;
    else if (joined.startsWith(typed)) score += 4;
  }
  // the everyday commands before the rarer ones that share a word ("Copy" before "Copy as InChI")
  if (COMMON.has(item.id ?? '')) score += 2;
  // a command that does it comes before a page of Settings, and that before reading about it
  if (item.id?.startsWith('set:')) score -= 1;
  else if (item.id?.startsWith('guide:')) score -= 3;
  // shorter names are the more likely meaning ("Save" before "Save Workspace As")
  return score - name.length * 0.1;
}

/** The matches, best first; with nothing typed, the ones used lately first and then the rest in order. */
export function searchCommands<T extends Pick<CommandItem, 'id' | 'label' | 'place' | 'more'>>(items: T[], query: string, recent: string[] = [], max = 60): T[] {
  if (!rawWords(query).length) {
    const rank = (t: T) => { const i = recent.indexOf(t.id); return i < 0 ? recent.length : i; };
    return items.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).slice(0, max).map((x) => x.t);
  }
  const scored: { t: T; s: number; i: number }[] = [];
  items.forEach((t, i) => {
    const s = matchScore(t, query);
    if (s !== null) scored.push({ t, s: s + (recent.includes(t.id) ? 1 : 0), i });
  });
  return scored.sort((a, b) => b.s - a.s || a.i - b.i).slice(0, max).map((x) => x.t);
}

/** Drop repeats: the same command in a menu and on the ribbon is listed once (the first). */
export function uniqueCommands<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
}

export class CommandSearch {
  private d: HTMLDialogElement | null = null;
  private input!: HTMLInputElement;
  private list!: HTMLUListElement;
  private items: CommandItem[] = [];
  private shown: CommandItem[] = [];
  private at = 0;
  /** Used lately, newest first (kept while the app is open). */
  private recent: string[] = [];

  constructor(private gather: () => CommandItem[]) {}

  open(): void {
    const d = this.d ?? this.build();
    this.items = this.gather();
    this.input.value = '';
    // (the first row is the one highlighted, not the one that was last time)
    this.at = 0;
    this.draw();
    if (!d.open) d.showModal();
    this.input.focus();
  }

  private build(): HTMLDialogElement {
    const d = (this.d = document.createElement('dialog'));
    d.className = 'command-search';
    d.setAttribute('aria-label', 'Search commands');
    d.innerHTML = `
      <input type="search" placeholder="What would you like to do?" aria-label="Search commands" autocomplete="off" spellcheck="false" />
      <ul role="listbox" aria-label="Commands"></ul>
      <p class="muted small cs-foot">↑ ↓ to choose, Enter to run, Esc to close</p>`;
    this.input = d.querySelector('input')!;
    this.list = d.querySelector('ul')!;
    this.input.addEventListener('input', () => { this.at = 0; this.draw(); });
    d.addEventListener('keydown', (e) => {
      e.stopPropagation();
      // one Esc closes, even with words typed (a search box would otherwise only clear them)
      if (e.key === 'Escape') { e.preventDefault(); d.close(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (this.shown.length) this.at = (this.at + (e.key === 'ArrowDown' ? 1 : -1) + this.shown.length) % this.shown.length;
        this.mark();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.choose(this.at);
      }
    });
    this.list.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLLIElement>('li[data-i]');
      if (li) this.choose(Number(li.dataset.i));
    });
    this.list.addEventListener('pointermove', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLLIElement>('li[data-i]');
      if (li && Number(li.dataset.i) !== this.at) { this.at = Number(li.dataset.i); this.mark(); }
    });
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    document.body.append(d);
    return d;
  }

  /** Gather the items again (more have arrived, such as the User Guide's sections) and show them, if open. */
  refresh(): void {
    if (!this.d?.open) return;
    this.items = this.gather();
    this.draw();
  }

  private draw(): void {
    this.shown = searchCommands(this.items, this.input.value, this.recent, 400);
    this.at = Math.min(this.at, Math.max(0, this.shown.length - 1));
    this.list.replaceChildren(...this.shown.map((c, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.dataset.i = String(i);
      const icon = document.createElement('span');
      icon.className = 'cs-icon';
      icon.setAttribute('aria-hidden', 'true');
      if (c.icon) icon.innerHTML = c.icon;
      const name = document.createElement('span');
      name.className = 'cs-name';
      name.textContent = c.label;
      // (the tick has a place of its own before the names, so they line up)
      const tick = document.createElement('span');
      tick.className = 'cs-tick';
      tick.setAttribute('aria-hidden', 'true');
      if (typeof c.checked === 'boolean') li.setAttribute('aria-checked', String(c.checked));
      const place = document.createElement('span');
      place.className = 'cs-place muted';
      place.textContent = c.place;
      if (c.place) place.title = c.placeTip ?? c.place;
      if (c.placeTip) place.dataset.ownNames = '';
      li.append(tick, icon, name, place);
      if (c.key) {
        const k = document.createElement('kbd');
        k.textContent = c.key;
        li.append(k);
      }
      return li;
    }));
    if (!this.shown.length) {
      const li = document.createElement('li');
      li.className = 'muted cs-none';
      li.textContent = 'No matches. Try another word, or see Edit ▸ Keyboard Shortcuts for the full list.';
      this.list.append(li);
    }
    this.mark();
  }

  private mark(): void {
    this.list.querySelectorAll('li[aria-selected="true"]').forEach((li) => li.setAttribute('aria-selected', 'false'));
    const li = this.list.querySelector<HTMLLIElement>(`li[data-i="${this.at}"]`);
    li?.setAttribute('aria-selected', 'true');
    li?.scrollIntoView({ block: 'nearest' });
  }

  private choose(i: number): void {
    const c = this.shown[i];
    if (!c) return;
    this.recent = [c.id, ...this.recent.filter((r) => r !== c.id)].slice(0, 8);
    this.d!.close();
    c.run();
  }
}
