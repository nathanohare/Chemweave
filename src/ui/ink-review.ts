// Convert Ink with AI (Draw tab): what will be sent to the linked model, then everything it read from
// the ink, each beside the ink it was read from, with its structure checked by the chemistry engine.
// The person corrects what is wrong and ticks what replaces the ink; the rest of the ink stays.

import { aiAsk, aiBase, aiName, isLocalAddress, localOnlyBlock, type AiPrefs } from '../ai/link';
import { logRequest } from '../ai/assistant';
import { arrowInk, arrowLine, boxOfPoints, INK_ARROWS, inkMarks, inkPicture, inkQuestion, readInkAnswer, missedItems, replacedInk, type InkArrow, type InkItem, type InkLine, type InkMark } from '../ai/ink-read';
import { drawThings, type InkThing } from '../ai/ink-draw';
import { checkRead, type Engine } from '../recognise/check';
import { recordPicture, pictureSvg } from '../render/picture';
import { svgDataUrl } from '../io/xml';
import { Doc } from '../model';
import type { DocStyle } from '../style';
import { addInfo } from './info-tip';

export interface InkReviewHost {
  lines: InkLine[];
  prefs: AiPrefs;
  /** The style the structures will be drawn in. */
  style: DocStyle;
  chem: Engine;
  /** Why an item can't go where the ink is (an arrow in a sheet's cells), or null. */
  cannot?(item: InkItem): string | null;
  /** Draws what was chosen in place of the ink, in one step. */
  convert(things: InkThing[], ink: number[]): void;
}

const NOTE = 'Read by the AI model you linked, which can make mistakes: compare each one with your ink. Ones marked ⚠ were unsure and start unchecked. Only the ink of what you check is replaced, in one step that Undo takes back.';

interface Row { item: InkItem; tick: HTMLInputElement; el: HTMLElement; out: HTMLElement; notes: HTMLElement; thing: InkThing | null; /** Counts each check, so a late one is ignored. */ gen: number; busy: boolean }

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
  d.append(title, status, list, el('p', { className: 'ask-buttons' }, all, none, el('span', { className: 'grow' }), cancel, go));
  let rows: Row[] | null = null, asked = 0;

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
    const png = [false, true].map((numbered) => inkPicture(marks, { numbered })?.toDataURL('image/png').split(',')[1] ?? '');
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

  /** What a row holds now, drawn on its own and checked; ticked when it is sure (or `tickIt`: corrected by hand). */
  async function check(row: Row, tickIt = false): Promise<void> {
    const gen = ++row.gen, { item } = row, its = marksOf(item), problems: string[] = [];
    row.busy = true;
    counted();
    const box = boxOfPoints(its.flatMap((m) => m.lines.map((l) => l.pts)));
    let thing: InkThing | null = null;
    if (item.kind === 'structure') {
      const got = await checkRead({ kind: 'smiles', smiles: item.smiles, note: '', ms: 0 }, h.style, h.chem).catch((e) => String(e));
      if (gen !== row.gen) return;
      if (typeof got === 'string') problems.push(got);
      else { problems.push(...got.problems); if (got.smiles !== null) thing = { item, box, molblock: got.molblock }; }
    } else if (item.kind === 'arrow') {
      const own = arrowInk(item, rows!.map((r) => r.item), marks), line = arrowLine(own ?? its.flatMap((m) => m.lines), item);
      if (line) thing = { item, box, line }; else problems.push('Its ink is too small to be an arrow.');
      if (line && !own) problems.push('Drawn too close to something else to tell its line apart: check where it goes.');
      else if (line && (item.arrow === 'curved' || item.arrow === 'fishhook')) problems.push('Structures are drawn afresh, so check which atoms and bonds it runs between.');
    }
    else if (item.kind === 'text' && item.text.trim()) thing = { item, box };
    const cannot = thing ? h.cannot?.(item) ?? null : null;
    if (cannot) { problems.push(cannot); thing = null; }
    // (what was written over is settled; an arrow has more to it than the one box changed)
    const settled = tickIt && item.kind !== 'arrow';
    if (rows!.some((r) => r !== row && r.item.kind === 'structure' && item.kind === 'structure' && r.item.marks.some((n) => item.marks.includes(n)))) problems.push('Read from the same ink as another structure: choose one.');
    if (!item.sure && item.kind !== 'other' && !settled) problems.push(item.note ? `The AI model is unsure: ${item.note}` : 'The AI model is unsure of this one.');
    else if (item.note && !settled) problems.push('The AI model says: ' + item.note);
    row.busy = false;
    row.thing = thing;
    const pic = thing ? picture(thing, h.style) : null;
    row.out.replaceChildren(pic ?? (item.kind === 'other' ? 'Stays as ink' : 'Not converted'));
    row.notes.replaceChildren(...problems.map((p) => el('div', { className: 'import-problem', textContent: '⚠ ' + p })));
    row.el.classList.toggle('doubtful', problems.length > 0 && item.kind !== 'other');
    row.tick.disabled = !thing;
    row.tick.checked = !!thing && (tickIt || (item.sure && !problems.length));
    counted();
  }

  function counted(): void {
    if (!rows) return;
    const n = rows.filter((r) => r.tick.checked).length, waiting = rows.some((r) => r.busy);
    go.textContent = `Replace ${count(n, 'Item')}`;
    go.disabled = !n || waiting;
    go.title = waiting ? 'Waiting for a structure to be checked' : n ? '' : 'Check what should replace its ink';
  }

  function show(items: InkItem[], { stray, cut }: { stray: number; cut: boolean }): void {
    rows = items.map((item, i) => {
      const tick = el('input', { type: 'checkbox', title: 'Replace its ink' }), ink = inkPicture(marksOf(item), { most: 480 });
      tick.setAttribute('aria-label', `Replace the ink of item ${i + 1}`);
      if (ink) { ink.className = 'import-picture'; ink.setAttribute('role', 'img'); ink.setAttribute('aria-label', `The ink of item ${i + 1}`); }
      const notes = el('div', { className: 'import-notes', role: 'status' }), side = el('div', { className: 'import-side' }), out = el('div', { className: 'import-result', textContent: 'Checking…' });
      const row: Row = { item, tick, el: el('div', { className: 'import-row' }, tick, ink ?? '', out, side), out, notes, thing: null, gen: 0, busy: false };
      const field = (name: string, value: string, set: (v: string) => void, cls = '') => {
        const box = el('input', { type: 'text', className: cls, value, placeholder: name, spellcheck: false, title: name });
        box.setAttribute('aria-label', name);
        box.addEventListener('change', () => { set(box.value.trim()); void check(row, true); });
        return box;
      };
      if (item.kind === 'structure') side.append(el('div', { className: 'import-where', textContent: 'Structure' }), field('SMILES', item.smiles, (v) => { item.smiles = v; }, 'import-smiles'));
      else if (item.kind === 'text') side.append(el('div', { className: 'import-where', textContent: 'Text' }), field('Text', item.text, (v) => { item.text = v; }));
      else if (item.kind === 'arrow') {
        const kind = el('select', { title: 'Kind of arrow' }, ...Object.entries(INK_ARROWS).map(([v, name]) => new Option(name, v, false, v === item.arrow)));
        kind.setAttribute('aria-label', 'Kind of arrow');
        kind.addEventListener('change', () => { item.arrow = kind.value as InkArrow; void check(row, true); });
        const flip = el('button', { type: 'button', textContent: '⇄', title: 'Reverse Direction' });
        flip.setAttribute('aria-label', 'Reverse Direction');
        flip.addEventListener('click', () => { item.flip = !item.flip; void check(row, true); });
        side.append(el('div', { className: 'import-kind' }, kind, flip), field('Text above', item.above, (v) => { item.above = v; }), field('Text below', item.below, (v) => { item.below = v; }));
      } else side.append(el('div', { className: 'import-where', textContent: 'Not Read' }));
      side.append(notes);
      tick.disabled = true;
      tick.addEventListener('change', counted);
      return row;
    });
    list.replaceChildren(...rows.map((r) => r.el));
    all.hidden = none.hidden = false;
    const unsure = rows.filter((r) => r.item.kind !== 'other' && !r.item.sure).length;
    status.textContent = `${who} read ${count(items.filter((i) => i.kind !== 'other').length, 'item')}.${unsure ? ` ${unsure} marked ⚠ need a closer look.` : ''}${stray ? ` ${count(stray, 'more item')} matched none of the ink and ${stray === 1 ? 'was' : 'were'} left out.` : ''}${cut ? ' The answer was cut off, so more may be missing.' : ''}`;
    // (Send, which had the focus, waits for the checks)
    list.tabIndex = -1;
    list.focus();
    for (const r of rows) void check(r);
  }

  const ticks = (on: boolean) => { for (const r of rows ?? []) r.tick.checked = on && !r.tick.disabled; counted(); };
  all.addEventListener('click', () => ticks(true));
  none.addEventListener('click', () => ticks(false));
  cancel.addEventListener('click', () => d.close());
  go.addEventListener('click', () => {
    if (!rows) { void send(); return; }
    const chosen = rows.filter((r) => r.tick.checked && r.thing);
    d.close();
    h.convert(chosen.map((r) => r.thing!), replacedInk(chosen.map((r) => r.item), rows.map((r) => r.item), marks));
  });
  before();
  document.body.append(d);
  d.showModal();
  go.focus();
  return new Promise((done) => d.addEventListener('close', () => { asked++; d.remove(); done(); }));
}

/** One thing as it will be drawn. */
function picture(t: InkThing, style: DocStyle): HTMLElement | null {
  const doc = new Doc();
  doc.style = { ...style };
  doc.edit('Read', () => { drawThings(doc, [t]); });
  const pic = recordPicture(doc, 4);
  return pic && el('img', { className: 'import-structure', alt: t.item.kind === 'structure' ? t.item.smiles : t.item.kind === 'text' ? t.item.text : t.item.kind === 'arrow' ? INK_ARROWS[t.item.arrow] : '', src: svgDataUrl(pictureSvg(pic)) });
}
