// The review screen File > Import > From PDF and From Picture share: each picture found, beside
// the structure read from it, its SMILES and anything to look at closely. Ticked ones are placed.
// Reading happens while the window is open, one picture after another; a structure can be read
// again with the person's AI model (when linked), or its SMILES typed in.

import { addInfo } from './info-tip';
import type { ReadResult } from '../recognise/reader';
import type { Checked } from '../recognise/check';
import { shrinkTo, type Pixels } from '../recognise/picture';
import { unpacked, type KeptPicture } from './kept-pictures';
import { recordPicture, pictureSvg } from '../render/picture';
import type { Doc } from '../model';
import { svgDataUrl } from '../io/xml';
import { canvasPngUrl } from '../render/canvas-url';

export interface FoundPicture {
  /** Where it was found: "Page 3", or the file's name. */
  where: string;
  /** Its pixels, or packed as a PNG where there are many (pictureKeeper). */
  pixels: KeptPicture;
  /** For a PDF: the page it is on (from 1), and where on that page (in the page picture's pixels). */
  page?: number;
  box?: { x: number; y: number; w: number; h: number };
}

export interface ReviewOptions {
  title: string;
  note: string;
  found: FoundPicture[];
  read: (p: Pixels) => Promise<ReadResult>;
  /** The other reader (the linked AI model, or the one on this computer), and its name; absent when there's none. */
  alt?: { name: string; read: (p: Pixels) => Promise<ReadResult>; sends: boolean };
  check: (r: ReadResult) => Promise<Checked>;
  /** SMILES typed in, as a result. */
  typed: (smiles: string) => ReadResult;
  /** Tick doubtful ones too (a single picture); a PDF's are left for the person to tick. */
  tickDoubtful: boolean;
  /** Put aside pictures that turn out not to be structures (a PDF's charts, tables and arrows), with a button to show them. */
  hideJunk?: boolean;
  place: (chosen: { result: ReadResult; checked: Checked }[]) => void;
}

interface Row {
  found: FoundPicture;
  result?: ReadResult;
  checked?: Checked;
  el: HTMLElement;
  tick: HTMLInputElement;
  out: HTMLElement;
  smiles: HTMLInputElement;
  notes: HTMLElement;
  aiButton?: HTMLButtonElement;
  /** Counts each new reading or typed correction, so a late answer to an older one is ignored. */
  gen: number;
  /** The newest reading or typed correction that has finished (or failed): when it is below `gen`, one is still running and the row's result is the older one. */
  settled?: number;
  /** The picture's own reading, once asked for (not after it failed). */
  first?: Promise<ReadResult>;
  /** A SMILES was typed for it: the background reading leaves it alone. */
  typed?: boolean;
  /** The reading asked for with the row's own button, while it runs: the background reading waits for it rather than taking its place. */
  asked?: Promise<void>;
  /** The check of a typed correction still running (Place waits for it), and the text it checks. */
  pending?: Promise<void>;
  typedText?: string;
  /** The last correction typed couldn't be read: Place leaves the window open for it. */
  failed?: boolean;
  /** The `gen` of the last check of what the box says (not of a reading of the picture). */
  correction?: number;
  /** What the picture itself was last read as, kept under a correction. */
  reading?: ReadResult;
  /** The SMILES box was emptied: what it said is given up, so the row was unticked (its picture stays, to tick again by hand). */
  emptied?: boolean;
  /** Deselect All was pressed while the row was still being read: it isn't ticked when the reading arrives. */
  held?: boolean;
}

export function pixelsCanvas(p: Pixels): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = p.width;
  c.height = p.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  return c;
}

/** The picture as a PNG, base64 (for an AI model). An error when the browser can't make one, so an empty picture is never sent. */
export function pixelsPng(p: Pixels): string {
  const url = canvasPngUrl(pixelsCanvas(p));
  if (!url) throw new Error('This picture could not be prepared for the AI model (it may be too large)');
  return url.split(',')[1];
}

/** What was read, as a review window shows it (also Convert Ink with AI's); null when nothing is drawn. */
export function resultPicture(doc: Doc, alt: string): HTMLImageElement | null {
  const pic = recordPicture(doc, 4);
  return pic && el('img', { className: 'import-structure', alt, draggable: false, src: svgDataUrl(pictureSvg(pic)) });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

export function openReview(o: ReviewOptions): void {
  const d = el('dialog', { className: 'ask import-review' });
  const status = el('p', { className: 'muted import-status' });
  status.setAttribute('role', 'status');
  const list = el('div', { className: 'import-list' });
  const place = el('button', { type: 'button', className: 'primary', textContent: 'Place' });
  const cancel = el('button', { type: 'button', textContent: 'Cancel' });
  const sends = o.alt?.sends ? 'Sends the pictures to the AI model you linked (Edit ▸ Settings ▸ AI and Online)' : 'Reads them on this computer';
  const aiAll = o.alt ? el('button', { type: 'button', textContent: `Read Doubtful Ones with ${o.alt.name}`, title: sends }) : null;
  const all = el('button', { type: 'button', textContent: 'Select All' });
  const none = el('button', { type: 'button', textContent: 'Deselect All' });
  const showJunk = el('input', { type: 'checkbox' });
  const junkLabel = el('label', { className: 'import-junk', hidden: true }, showJunk, ' ');
  const junkText = el('span');
  junkLabel.append(junkText);
  const junkCount = () => {
    const n = list.querySelectorAll('.import-row.junk').length;
    junkLabel.hidden = n === 0;
    junkText.textContent = `Show ${n} ${n === 1 ? 'picture' : 'pictures'} that don't look like structures`;
  };
  showJunk.addEventListener('change', () => { for (const r of list.querySelectorAll<HTMLElement>('.import-row.junk')) r.hidden = !showJunk.checked; count(); });
  const title = el('h2', { textContent: o.title });
  addInfo(title, o.note);
  d.append(title, status, list, junkLabel,
    el('p', { className: 'ask-buttons' }, all, none, ...(aiAll ? [aiAll] : []), el('span', { className: 'grow' }), cancel, place));

  const urls: string[] = [];
  /** A picture as the row shows it, at most 150 pixels tall: not its whole size, which can be 2,000 pixels a side. */
  const shownPicture = (p: KeptPicture): HTMLElement => {
    if (!(p instanceof Blob)) return pixelsCanvas(shrinkTo(p, 800));
    const url = URL.createObjectURL(p);
    urls.push(url);
    return el('img', { alt: '', draggable: false, loading: 'lazy', src: url });
  };
  let closed = false;
  const over = () => { closed = true; d.remove(); for (const u of urls.splice(0)) URL.revokeObjectURL(u); };
  const close = () => { if (d.open) d.close(); over(); };
  const rows: Row[] = o.found.map((found) => {
    const img = shownPicture(found.pixels);
    img.className = 'import-picture';
    const tick = el('input', { type: 'checkbox', title: 'Place this structure' });
    tick.disabled = true;
    const out = el('div', { className: 'import-result', textContent: 'Waiting…' });
    const smiles = el('input', { type: 'text', className: 'import-smiles', placeholder: 'SMILES', spellcheck: false, title: 'Type a correction as SMILES' });
    smiles.setAttribute('aria-label', 'SMILES');
    const notes = el('div', { className: 'import-notes' });
    const row: Row = { found, el: el('div', { className: 'import-row' }), tick, out, smiles, notes, gen: 0 };
    const side = el('div', { className: 'import-side' }, el('div', { className: 'import-where', textContent: found.where }), smiles, notes);
    if (o.alt) {
      row.aiButton = el('button', { type: 'button', textContent: `Read with ${o.alt.name}`, title: sends });
      row.aiButton.addEventListener('click', () => { row.held = false; row.asked = readRow(row, o.alt!.read); });
      side.append(row.aiButton);
    }
    row.el.append(tick, img, out, side);
    tick.addEventListener('change', count);
    smiles.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      // (Enter after a reading that failed or read nothing: the SMILES the box still shows is the
      // person's to check again, so it is checked, unlike on Place, where it isn't a new correction)
      if ((!row.checked || row.checked.smiles === null) && !busy(row) && row.typedText === row.smiles.value.trim()) row.typedText = undefined;
      commit(row);
    });
    // (a correction typed and left, without Enter, counts too: on leaving the box, and before Place)
    smiles.addEventListener('change', () => commit(row));
    list.append(row.el);
    return row;
  });

  /** Check a SMILES typed in a row's box, if it is new. */
  function commit(row: Row): void {
    const t = row.smiles.value.trim();
    if (!t) { giveUp(row); return; }
    if (t === row.checked?.smiles) {
      // (the SMILES shown, typed again after the box was emptied: the row is taken as before)
      if (row.emptied) { row.emptied = false; if (!row.tick.disabled) row.tick.checked = true; count(); }
      // (the reading shown put back while a correction is still being checked: that check is
      // dropped, and the reading shown again, so Place never takes the correction given up)
      if (row.pending && row.typedText !== undefined && row.typedText !== t && row.result) {
        row.typedText = undefined;
        row.failed = false;
        row.typed = row.result !== row.reading;
        const back = ++row.gen;
        row.correction = back;
        const p = show(row, row.result, row.tick.checked, back).catch(() => undefined);
        row.pending = p;
        void p.finally(() => { if (row.pending === p) row.pending = undefined; });
      }
      return;
    }
    if (t === row.typedText) return;
    row.typed = true;
    row.typedText = t;
    row.failed = false;
    row.emptied = false;
    row.held = false;
    const gen = ++row.gen;
    row.correction = gen;
    const p = show(row, o.typed(t), true, gen).then(() => {
      // (read as nothing: a failed correction too)
      if (!closed && row.gen === gen && (!row.checked || row.checked.smiles === null)) {
        row.failed = true;
      }
    }, (e) => {
      if (!closed && row.gen === gen) {
        // (the reading before it is no longer what the box says: it isn't kept, so it can't be ticked again and placed)
        failed(row, e);
        row.failed = true;
        count();
      }
    });
    row.pending = p;
    void p.finally(() => { if (row.pending === p) row.pending = undefined; });
  }

  /**
   * The SMILES box was emptied: the structure it gave is no longer wanted. A correction, checked or still being
   * checked, is dropped, and the picture's own reading is shown again unticked, to tick by hand (one not read
   * yet is read now). A reading whose SMILES was emptied is unticked.
   */
  function giveUp(row: Row): void {
    const correcting = row.correction === row.gen && busy(row);
    // (still being read: the reading says what the row holds, and fills the box)
    if (busy(row) && !correcting) return;
    const corrected = correcting || row.failed || !!row.typed || (!!row.result && row.result !== row.reading);
    // (nothing the box gave, or done already: a row ticked by hand since stays ticked)
    if (!corrected && (row.emptied || !row.checked?.smiles)) return;
    if (correcting && row.emptied) return;
    row.typedText = undefined;
    row.failed = false;
    row.emptied = true;
    row.tick.checked = false;
    if (!corrected) { count(); return; }
    row.typed = false;
    if (!row.reading) {
      // (what the correction gave is given up now, so it can't be placed if the picture can't be read)
      row.result = undefined;
      row.checked = undefined;
      row.tick.disabled = true;
      row.pending = undefined;
      row.asked = readRow(row, o.read);
      return;
    }
    // (what it held is given up, so the same SMILES typed again is a new correction, and nothing can be ticked meanwhile)
    row.result = undefined;
    row.checked = undefined;
    row.tick.disabled = true;
    const gen = ++row.gen;
    row.correction = gen;
    // (null: the box stays empty)
    const p = show(row, row.reading, false, gen, null).then(() => {
      if (closed || row.gen !== gen || !row.emptied) return;
      row.tick.checked = false;
      count();
    });
    row.pending = p;
    void p.finally(() => { if (row.pending === p) row.pending = undefined; });
  }

  /** The ticked pictures the person can see (a hidden one isn't placed). */
  const ticked = () => rows.filter((r) => r.tick.checked && !r.el.hidden);

  /** A re-check or re-read is running for the row: what it holds is the previous structure (Place waits for it). */
  const busy = (r: Row) => (r.settled ?? 0) < r.gen;

  function count(): void {
    const n = ticked().length;
    place.textContent = n === 1 ? 'Place 1 Structure' : `Place ${n} Structures`;
    const waiting = ticked().some(busy);
    place.disabled = n === 0 || waiting;
    // (why it can't be pressed, in its tooltip: S15)
    place.title = waiting ? 'Waiting for a structure to finish being read or checked' : '';
  }

  /**
   * A reading or check that failed: the row no longer holds a structure, so Place never places the one it showed
   * before the new reading or correction (which the person meant to replace), and it is unticked.
   */
  function failed(row: Row, e: unknown): void {
    row.result = undefined;
    row.checked = undefined;
    row.tick.checked = false;
    row.tick.disabled = true;
    row.out.textContent = 'Not read';
    row.notes.textContent = '⚠ ' + (e instanceof Error ? e.message : String(e));
    row.el.classList.remove('doubtful');
  }

  /** `boxThen`: what the box said when the reading or check began (typing more since is kept, not overwritten); null leaves the box as it is. */
  async function show(row: Row, result: ReadResult, tickIt: boolean, gen: number, boxThen: string | null = row.smiles.value): Promise<void> {
    row.out.textContent = 'Checking…';
    count();
    let checked: Awaited<ReturnType<typeof o.check>>;
    try { checked = await o.check(result); } catch (e) {
      if (!closed && row.gen === gen) failed(row, e);
      return;
    } finally { if (row.gen === gen) { row.settled = gen; if (!closed) count(); } }
    if (closed || row.gen !== gen) return;
    row.result = result;
    row.checked = checked;
    row.out.textContent = '';
    const pic = checked.doc.atoms.size ? resultPicture(checked.doc, checked.smiles ?? 'Structure read') : null;
    if (pic) row.out.append(pic);
    else row.out.textContent = 'Nothing read';
    // (and a reading of nothing leaves the box as it is: a correction that couldn't be read stays, to correct)
    // (one emptied while a reading was checked takes the reading's: only what is typed is kept)
    if (boxThen !== null && (row.smiles.value === boxThen || !row.smiles.value.trim()) && checked.smiles !== null) row.smiles.value = checked.smiles;
    row.notes.textContent = '';
    for (const p of checked.problems) row.notes.append(el('div', { className: 'import-problem', textContent: '⚠ ' + p }));
    row.el.classList.toggle('doubtful', checked.problems.length > 0);
    const usable = checked.doc.atoms.size > 0 && checked.smiles !== null;
    row.tick.disabled = !checked.doc.atoms.size;
    row.tick.checked = usable && !row.held && (tickIt || o.tickDoubtful || checked.problems.length === 0);
    // fewer than three atoms, or a reading the reader itself barely believes: not a structure
    const junk = !!o.hideJunk && !tickIt && (checked.doc.atoms.size < 3 || (result.kind === 'graph' && result.graph.confidence < 0.25));
    row.el.classList.toggle('junk', junk);
    row.el.hidden = junk && !showJunk.checked;
    if (junk) row.tick.checked = false;
    junkCount();
    count();
  }

  /** The picture's own reading, asked for once: again while it is still coming (a correction typed and cleared meanwhile) it is the same one, and only a failed one is started afresh. */
  function firstRead(row: Row): Promise<ReadResult> {
    row.first ??= unpacked(row.found.pixels).then(o.read).catch((e) => { row.first = undefined; throw e; });
    return row.first;
  }

  async function readRow(row: Row, read: (p: Pixels) => Promise<ReadResult>): Promise<void> {
    row.out.textContent = 'Reading…';
    if (row.aiButton) row.aiButton.disabled = true;
    // The previous reading is not a new correction if this read fails or finds nothing.
    // Keep the box editable, including while the new reading is being checked.
    const boxThen = row.smiles.value;
    row.typedText = boxThen.trim();
    row.failed = false;
    row.emptied = false;
    const gen = ++row.gen;
    count();
    try {
      const r = await (read === o.read ? firstRead(row) : unpacked(row.found.pixels).then(read));
      if (!closed && row.gen === gen) {
        // (a box emptied while it was read holds no typing to keep: it takes the new reading's SMILES)
        const blank = !row.smiles.value.trim();
        row.reading = r;
        await show(row, r, read === o.alt?.read, gen, blank ? row.smiles.value : boxThen);
        // (a reading asked for after a SMILES was typed replaces it: the row is no longer the person's own)
        if (row.gen === gen && row.result === r) {
          row.typed = false;
          if (row.checked?.smiles !== null) row.typedText = undefined;
        }
      }
    } catch (e) {
      if (!closed && row.gen === gen) failed(row, e);
    } finally {
      if (row.gen === gen) { row.settled = gen; if (!closed) count(); }
      if (row.aiButton) row.aiButton.disabled = false;
    }
  }

  place.addEventListener('click', async () => {
    // corrections still being typed or checked are placed as typed, not the reading before them
    const typing = rows.filter((r) => !r.el.hidden);
    // (again after each wait, for typing done while the checks ran: what the boxes say at the end is placed)
    for (let round = 0; round < 10; round++) {
      for (const r of typing) commit(r);
      const waiting = typing.map((r) => r.pending).filter((p): p is Promise<void> => !!p);
      if (!waiting.length) break;
      place.disabled = true;
      await Promise.all(waiting);
      if (closed) return;
    }
    // a correction that couldn't be read stays in front of the person instead of the old reading
    // going in, whether it was checked on leaving the box or here (the row keeps the failure, so a
    // check the box's change event started before this click counts too)
    // (once: a second Place goes ahead with the rows still ticked, the failed one left out)
    const failedRows = typing.filter((r) => r.failed);
    if (failedRows.length) { for (const r of failedRows) r.failed = false; count(); return; }
    const chosen = ticked().filter((r) => r.result && r.checked && !busy(r)).map((r) => ({ result: r.result!, checked: r.checked! }));
    close();
    if (chosen.length) o.place(chosen);
  });
  cancel.addEventListener('click', close);
  d.addEventListener('close', over);
  all.addEventListener('click', () => { for (const r of rows) { r.held = false; if (!r.tick.disabled && !r.el.hidden) r.tick.checked = true; } count(); });
  none.addEventListener('click', () => { for (const r of rows) { r.held = true; r.tick.checked = false; } count(); });
  aiAll?.addEventListener('click', async () => {
    aiAll.disabled = true;
    for (const r of rows) if (r.checked?.problems.length && !r.typed && !busy(r)) r.held = false;
    for (const r of rows) if (!closed && r.checked && r.checked.problems.length && !r.typed && !busy(r)) await readRow(r, o.alt!.read);
    aiAll.disabled = false;
  });
  count();
  document.body.append(d);
  d.showModal();

  void (async () => {
    let i = 0;
    // (a picture the person is already having read with its own button is left to that reading, and
    // read here only when it fails: started now, this one would take its place)
    const asked: Row[] = [];
    for (const row of rows) {
      if (closed) return;
      status.textContent = `Reading ${++i} of ${rows.length}…`;
      if (busy(row)) { if (!row.typed) asked.push(row); } else if (!row.result && !row.typed) await readRow(row, o.read);
    }
    for (const row of asked) {
      await row.asked;
      if (closed) return;
      if (!row.result && !row.typed && !busy(row)) await readRow(row, o.read);
    }
    if (!closed) {
      const doubtful = rows.filter((r) => r.checked?.problems.length).length;
      status.textContent = `Read ${rows.length} ${rows.length === 1 ? 'picture' : 'pictures'}.` + (doubtful ? ` ${doubtful} marked ⚠ need a closer look.` : '');
    }
  })();
}
