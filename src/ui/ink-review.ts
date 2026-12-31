// Convert Ink with AI (Draw tab): what will be sent to the linked model, then everything it read from
// the ink, each beside the ink it was read from, with its structure checked by the chemistry engine.
// A double click opens a result in the drawing tools, its ink still beside it, to put right by hand;
// the person ticks what replaces the ink, and the rest of the ink stays.

import { aiAsk, aiBase, aiName, isLocalAddress, localOnlyBlock, type AiPrefs } from '../ai/link';
import { logRequest } from '../ai/assistant';
import { arrowInk, arrowLine, boxOfPoints, INK_ARROWS, inkMarks, inkPicture, inkQuestion, readInkAnswer, missedItems, replacedInk, type InkItem, type InkLine, type InkMark } from '../ai/ink-read';
import { drawThings, drawsSomething, unsureCharges, type InkThing } from '../ai/ink-draw';
import { checkRead, type Engine } from '../recognise/check';
import { canvasPngUrl } from '../render/canvas-url';
import { resultPicture } from './import-review';
import { Doc, type Contents } from '../model';
import type { DocStyle } from '../style';
import { addInfo, withInfo } from './info-tip';
import { ask } from './ask';

export interface InkReviewHost {
  lines: InkLine[];
  prefs: AiPrefs;
  /** The style the structures will be drawn in. */
  style: DocStyle;
  chem: Engine;
  /** Why an item can't go where the ink is (an arrow in a sheet's cells), or null. */
  cannot?(item: InkItem): string | null;
  /** Opens a result (null: nothing yet) in the drawing tools with its ink beside it; gives what it was made into, null when nothing changed, or 'gone' when the page isn't showing any more. */
  edit(contents: Contents | null, title: string, ink: HTMLElement | null): Promise<Contents | null | 'gone'>;
  /** Why results can't be opened in the drawing tools here. */
  noEdit?: string;
  /** Draws what was chosen in place of the ink, in one step; gives why it couldn't (nothing was changed), or null. */
  convert(things: InkThing[], ink: number[]): string | null;
}

const NOTE = 'Read by the AI model you linked, which can make mistakes: compare each one with your ink. Double-click a result to change it with the drawing tools. Ones marked ⚠ need a closer look and start unchecked. Only the ink of what you check is replaced, in one step that Undo takes back.';

interface Row { item: InkItem; tick: HTMLInputElement; el: HTMLElement; out: HTMLElement; notes: HTMLElement; thing: InkThing | null; edit: HTMLButtonElement; /** Changed by hand: what it was made into. */ made?: Contents; /** Counts each check, so a late one is ignored. */ gen: number; busy: boolean; /** Marked for a closer look. */ doubt?: boolean; /** Deselect All was pressed while it was being checked. */ off?: boolean }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Opens the window; the promise ends when it has closed. */
export function openInkReview(h: InkReviewHost): Promise<void> {
  const marks = inkMarks(h.lines), who = aiName(h.prefs), local = isLocalAddress(aiBase(h.prefs));
  const d = el('dialog', { className: 'ask import-review ink-review' });
  // (what was read is not lost to a click beside the window)
  d.dataset.outsideClick = 'keep';
  const title = el('h2', { textContent: 'Convert Ink with AI' });
  addInfo(title, NOTE);
  const status = el('p', { className: 'muted import-status' });
  status.setAttribute('role', 'status');
  const list = el('div', { className: 'import-list' });
  const cancel = el('button', { type: 'button', textContent: 'Cancel' });
  const go = el('button', { type: 'button', className: 'primary', textContent: 'Send' });
  const all = el('button', { type: 'button', textContent: 'Select All', hidden: true });
  const none = el('button', { type: 'button', textContent: 'Deselect All', hidden: true });
  // (shown while a structure is checked and another read from the same ink isn't: that one can be a second reading of it, or a second structure drawn close to it, and only the person can tell)
  const shared = el('input', { type: 'checkbox' }), sharedRow = el('label', { className: 'ask-row ask-check', hidden: true }, shared, withInfo(el('span', { textContent: 'Remove shared ink' }), 'For ink that a checked and an unchecked structure were both read from. On: it goes with the checked one. Off: it stays on the page.'));
  d.append(title, status, list, sharedRow, el('p', { className: 'ask-buttons' }, all, none, el('span', { className: 'grow' }), cancel, go));
  let over = () => {};
  const closed = new Promise<void>((done) => { over = () => { asked++; d.remove(); done(); }; });
  // (it closes for a moment too while a result is being changed)
  d.addEventListener('close', () => { if (!editing && !d.open) over(); });
  /** Cancel or Esc: what was drawn by hand isn't thrown away without asking. */
  async function leave(): Promise<void> {
    if (asking) return;
    if (rows?.some((r) => r.made)) {
      asking = true;
      const ok = await ask('Discard Changes?', [], { ok: 'Discard', note: 'The results you changed will be lost. Your ink stays as it is.' });
      asking = false;
      if (!ok) return;
    }
    d.close();
  }
  // (a second Esc, pressed out of habit after the one that left the drawing area, isn't meant for the window)
  const esc = (e: Event) => { e.preventDefault(); if (Date.now() - back >= 800) void leave(); };
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') esc(e); });
  d.addEventListener('cancel', esc);
  /** Why what was chosen couldn't go in, said beside the count until it is tried again. */
  let failed = '';
  let rows: Row[] | null = null, asked = 0, editing = false, asking = false, say = () => {}, back = 0;

  /** Before anything is sent: the picture that would be, and where to. */
  function before(problem = ''): void {
    const blocked = localOnlyBlock(h.prefs);
    status.textContent = `Will send: a picture of the selected ink (${count(h.lines.length, 'line')}), to ${who}${local ? ' on this computer' : ', over the internet'}. Nothing else on the page is sent.`;
    const pic = inkPicture(marks);
    if (pic) { pic.className = 'ink-sent'; pic.setAttribute('role', 'img'); pic.setAttribute('aria-label', 'The selected ink, as it will be sent'); }
    list.replaceChildren(...(pic ? [pic] : []), ...[blocked ?? '', problem].filter(Boolean).map((t) => el('div', { className: 'import-problem', textContent: '⚠ ' + t })));
    go.textContent = problem ? 'Send Again' : 'Send';
    go.disabled = !!blocked;
    go.title = blocked ?? '';
  }

  async function send(): Promise<void> {
    const png = [false, true].map((numbered) => { const c = inkPicture(marks, { numbered }); return (c && canvasPngUrl(c))?.split(',')[1] ?? ''; });
    if (png.some((p) => !p)) { before('The ink could not be made into a picture.'); return; }
    const q = inkQuestion(png[0], png[1]), mine = ++asked;
    logRequest({ time: Date.now(), service: who, local, sent: 'a picture of the selected ink, plain and with its marks numbered', text: q.text, images: 2 });
    status.textContent = `${who} is reading the ink…`;
    go.disabled = true;
    try {
      const answer = await aiAsk(h.prefs, q), items = readInkAnswer(answer, marks);
      if (mine !== asked) return;
      if (!items) before('The AI model\'s answer could not be used. Try again, or link a model that reads pictures.');
      else show(items, missedItems(answer, marks));
    } catch (e) {
      if (mine === asked) before(e instanceof Error ? e.message : String(e));
    }
  }

  const marksOf = (item: InkItem): InkMark[] => marks.filter((m) => item.marks.includes(m.n));

  /** What a row holds now, drawn on its own and checked; ticked when it is sure or was changed by hand. */
  async function check(row: Row): Promise<void> {
    const gen = ++row.gen, { item } = row, its = marksOf(item), problems: string[] = [];
    row.busy = true;
    row.off = false;
    failed = '';
    counted();
    const box = boxOfPoints(its.flatMap((m) => m.lines.map((l) => l.pts)));
    let thing: InkThing | null = null;
    const made = row.made;
    if (made) {
      const own = item.kind === 'arrow' ? arrowInk(item, rows!.map((r) => r.item), marks) : null, line = item.kind === 'arrow' ? arrowLine(own ?? its.flatMap((m) => m.lines), item) : null;
      if (Object.values(made).some((l) => Array.isArray(l) && l.length)) thing = { item, box, contents: made, ...(line ? { line } : {}) };
      else problems.push('Nothing is drawn.');
      if (thing && item.kind === 'arrow') problems.push(...arrowDoubts(item, !!own));
    } else if (item.kind === 'structure') {
      const got = await checkRead({ kind: 'smiles', smiles: item.smiles, note: '', ms: 0 }, h.style, h.chem).catch((e) => String(e));
      if (gen !== row.gen) return;
      if (typeof got === 'string') problems.push(got);
      else { problems.push(...got.problems); if (got.smiles !== null) thing = { item, box, molblock: got.molblock }; }
    } else if (item.kind === 'arrow') {
      const own = arrowInk(item, rows!.map((r) => r.item), marks), line = arrowLine(own ?? its.flatMap((m) => m.lines), item);
      if (line) thing = { item, box, line }; else problems.push('Its ink is too small to be an arrow.');
      if (line) problems.push(...arrowDoubts(item, !!own));
    }
    else if (item.kind === 'text' && item.text.trim()) thing = { item, box };
    const cannot = thing ? h.cannot?.(item) ?? null : null;
    if (cannot) { problems.push(cannot); thing = null; }
    if (rows!.some((r) => r !== row && sameInk(r.item, item))) problems.push('Read from the same ink as another structure: check the right one, or both if the ink shows both.');
    if (item.kind === 'text' && rows!.some((r) => r !== row && r.item.kind === 'text' && r.item.marks.some((n) => item.marks.includes(n)))) problems.push('Read from the same ink as another text: check that they are not the same words twice.');
    if (thing && item.kind === 'text' && !made && rows!.some((r) => r.item.kind === 'structure' && r.item.marks.some((n) => item.marks.includes(n)))) problems.push('Written against a structure, so it may be drawn over it: check where it goes.');
    if (!item.sure && item.kind !== 'other' && !made) problems.push(item.note ? `The AI model is unsure: ${item.note}` : 'The AI model is unsure of this one.');
    else if (item.note && !made) problems.push('The AI model says: ' + item.note);
    const charges = made ? '' : unsureCharges(item);
    if (charges) problems.push(charges);
    row.doubt = problems.length > 0 && (item.kind !== 'other' || !!made);
    row.busy = false;
    row.thing = thing;
    const pic = thing ? picture(thing, h.style) : null;
    row.out.replaceChildren(pic ?? (item.kind === 'other' && !made ? 'Not read: stays as ink' : 'Not converted'));
    // (what can't go where the ink is has nothing to change)
    row.edit.disabled = !!(cannot ?? h.noEdit);
    row.edit.textContent = pic || cannot ? 'Edit' : 'Draw';
    row.edit.setAttribute('aria-label', `${row.edit.textContent} item ${rows!.indexOf(row) + 1}`);
    row.edit.title = cannot ?? h.noEdit ?? (pic ? 'Change it with the drawing tools, beside your ink (or double-click it)' : 'Draw it yourself, beside your ink');
    row.notes.replaceChildren(...problems.map((p) => el('div', { className: 'import-problem', textContent: '⚠ ' + p })));
    row.el.classList.toggle('doubtful', row.doubt);
    row.tick.disabled = !thing;
    row.tick.checked = !!thing && !row.off && (!!made || (item.sure && !problems.length));
    counted();
    say();
  }

  /** Opens a row's result in the drawing tools; the window waits, out of the way, until that is applied or canceled. */
  async function change(row: Row, n: number): Promise<void> {
    if (editing || row.busy) return;
    editing = true;
    const top = list.scrollTop, ink = inkPicture(marksOf(row.item), { most: 900 });
    if (ink) { ink.setAttribute('role', 'img'); ink.setAttribute('aria-label', `The ink of item ${n}`); }
    d.close();
    settle();
    let got: Contents | null | 'gone' = null;
    try { got = await h.edit(row.made ?? (row.thing ? drawnAlone(row.thing, h.style).contents() : null), `Item ${n}`, ink); } catch (e) { console.error('The result could not be opened:', e); }
    editing = false;
    if (got === 'gone') { over(); return; }
    d.showModal();
    back = Date.now();
    list.scrollTop = top;
    row.edit.focus();
    if (got) { row.made = got; say(); await check(row); }
  }

  /** The unchecked structures read from some of a row's ink. */
  const twinsLeft = (row: Row): InkItem[] => rows!.filter((r) => r !== row && !r.tick.checked && sameInk(r.item, row.item)).map((r) => r.item);

  function counted(): void {
    if (!rows) return;
    const n = rows.filter((r) => r.tick.checked).length, waiting = rows.some((r) => r.busy);
    go.textContent = `Replace ${count(n, 'Item')}`;
    sharedRow.hidden = !rows.some((r) => r.tick.checked && twinsLeft(r).length);
    go.disabled = !n || waiting;
    go.title = waiting ? 'Waiting for a structure to be checked' : n ? '' : 'Check what should replace its ink';
  }

  function show(items: InkItem[], { stray, cut }: { stray: number; cut: boolean }): void {
    rows = items.map((item, i) => {
      const tick = el('input', { type: 'checkbox', title: 'Replace its ink' }), ink = inkPicture(marksOf(item), { most: 480 });
      tick.setAttribute('aria-label', `Replace the ink of item ${i + 1}`);
      if (ink) { ink.className = 'import-picture'; ink.setAttribute('role', 'img'); ink.setAttribute('aria-label', `The ink of item ${i + 1}`); }
      const notes = el('div', { className: 'import-notes', role: 'status' }), out = el('div', { className: 'import-result', textContent: 'Checking…' });
      const edit = el('button', { type: 'button', textContent: 'Edit', disabled: true });
      const row: Row = { item, tick, el: el('div', { className: 'import-row' }, tick, ink ?? '', out, edit, notes), out, notes, edit, thing: null, gen: 0, busy: false };
      edit.addEventListener('click', () => void change(row, i + 1));
      out.addEventListener('dblclick', () => { if (!edit.disabled) void change(row, i + 1); });
      tick.disabled = true;
      tick.addEventListener('change', counted);
      return row;
    });
    list.replaceChildren(...rows.map((r) => r.el));
    all.hidden = none.hidden = false;
    const read = `${who} read ${count(items.filter((i) => i.kind !== 'other').length, 'item')}.`, left = `${stray ? ` ${count(stray, 'more item')} matched none of the ink and ${stray === 1 ? 'was' : 'were'} left out.` : ''}${cut ? ' The answer was cut off, so more may be missing.' : ''}`;
    say = () => { const n = rows!.filter((r) => r.item.kind !== 'other' && r.doubt).length; status.textContent = `${failed ? failed + ' ' : ''}${read}${n ? ` ${n} marked ⚠ ${n === 1 ? 'needs' : 'need'} a closer look.` : ''}${left}`; };
    say();
    // (Send, which had the focus, waits for the checks)
    list.tabIndex = -1;
    list.focus();
    for (const r of rows) void check(r);
  }

  const ticks = (on: boolean) => { 
    for (const r of rows ?? []) {
      // (of two structures read from the same ink one is likely wrong: the one checked stays, else the first is; both only by hand)
      const twin = on && !r.tick.checked && rows!.some((o) => o !== r && o.tick.checked && sameInk(o.item, r.item));
      r.tick.checked = on && !r.tick.disabled && !twin;
      r.off = !on;
    }
    counted();
  };
  all.addEventListener('click', () => ticks(true));
  none.addEventListener('click', () => ticks(false));
  cancel.addEventListener('click', () => void leave());
  go.addEventListener('click', () => {
    if (!rows) { void send(); return; }
    const ticked = rows.filter((r) => r.tick.checked && r.thing), chosen = ticked.filter((r) => drawsSomething(r.thing!, h.style));
    const gone = new Set(shared.checked && !sharedRow.hidden ? chosen.flatMap(twinsLeft) : []);
    // (the window stays open with what was read when it can't go in)
    const why = !chosen.length && ticked.length ? 'Nothing would be drawn for what is checked, so the ink was left as it was.' : h.convert(chosen.map((r) => r.thing!), replacedInk(chosen.map((r) => r.item), rows.map((r) => r.item).filter((i) => !gone.has(i)), marks));
    failed = why ?? '';
    if (why) say(); else d.close();
  });
  before();
  document.body.append(d);
  d.showModal();
  go.focus();
  return closed;
}

/** Two structures read from some of the same ink. */
const sameInk = (a: InkItem, b: InkItem): boolean => a.kind === 'structure' && b.kind === 'structure' && a.marks.some((n) => b.marks.includes(n));

/** Why to look at where an arrow goes; `own`: its lines could be told from what is near them. */
const arrowDoubts = (item: InkItem & { kind: 'arrow' }, own: boolean): string[] => (!own ? ['Drawn too close to something else to tell its line apart: check where it goes.']
  : item.arrow === 'curved' || item.arrow === 'fishhook' ? ['Structures are drawn afresh, so check which atoms and bonds it runs between.'] : []);

/** The second click of a double-click on Edit isn't a press on the drawing area that opened under it. */
function settle(): void {
  const stop = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); }, kinds = ['pointerdown', 'mousedown', 'dblclick'];
  for (const k of kinds) window.addEventListener(k, stop, true);
  setTimeout(() => { for (const k of kinds) window.removeEventListener(k, stop, true); }, 400);
}

/** What a drawing holds, in words, for a screen reader. */
function inWords(c: Contents): string {
  const n = c.atoms.length, words = c.captions.map((x) => x.runs.map((r) => r.text).join('')).filter(Boolean);
  return ['Changed by you', n ? count(n, 'atom') : '', c.arrows.length ? count(c.arrows.length, 'arrow') : '', ...words].filter(Boolean).join(', ');
}

/** One thing drawn by itself, where its ink is. */
function drawnAlone(t: InkThing, style: DocStyle): Doc {
  const doc = new Doc();
  doc.style = { ...style };
  doc.edit('Read', () => { drawThings(doc, [t]); });
  return doc;
}

/** One thing as it will be drawn. */
function picture(t: InkThing, style: DocStyle): HTMLElement | null {
  const { item } = t;
  const alt = t.contents ? inWords(t.contents) : item.kind === 'structure' ? item.smiles : item.kind === 'text' ? item.text : item.kind === 'arrow' ? [INK_ARROWS[item.arrow], item.above, item.below].filter(Boolean).join(', ') : '';
  return resultPicture(drawnAlone(t, style), alt);
}
