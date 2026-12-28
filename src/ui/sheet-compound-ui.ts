// Data > Data Types > Compound: names (or drawn structures) in cells looked up on PubChem and
// turned into compound cells, each carrying a card of the compound's properties. The card shows
// in the side panel; Insert Data adds a column of FIELDVALUE formulas beside the compounds, and
// Refresh looks the cards up again. Only the name or SMILES is sent to PubChem.

import type { SheetView } from './sheet-view';
import { popupMenu } from './sheet-view';
import type { Sheet } from '../sheet/workbook';
import { hasWildcard } from '../chem/formula';
import { fitsOnSheet, colName, cellName, keyOf, rowOf, colOf, sameRange, inRange, rangesOverlap, SHIFT_OFF_SHEET, type Range } from '../sheet/refs';
import { isError } from '../sheet/values';
import { calculatedIn, cellHoldsContent, mergedAcross } from '../sheet/cell-holds';
import { type CompoundCard, COMPOUND_FIELDS, cardFields } from '../sheet/compound';
import { foundAsText, pubchemCard, PubChemError, type FoundAs } from '../chem/pubchem';
import { followLink } from './links-ui';

export interface CompoundUiHost {
  readonly view: SheetView;
  flash(msg: string, ms?: number): void;
  edit(label: string, fn: (s: Sheet) => void): boolean | void;
  /** A change to the given sheet, showing or not; false when its workbook was closed meanwhile, or an entry in a cell isn't allowed. */
  editSheet(s: Sheet, label: string, fn: (s: Sheet) => void): boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class SheetCompounds {
  private busy = false;
  /** Structures with a wildcard atom (*) the last `targets` left out. */
  private wildcards = 0;

  constructor(private host: CompoundUiHost) {}

  private get view(): SheetView {
    return this.host.view;
  }

  /** The Data Types button's menu. */
  menu(x: number, y: number): void {
    const s = this.view.sheet;
    const card = s?.cell(this.view.sel.active.r, this.view.sel.active.c)?.compound;
    popupMenu(x, y, [
      ['Compound', () => void this.convert(true)],
      ['Compound, without measured properties (faster)', () => void this.convert(false)],
      null,
      ['Insert Data ▸', () => this.insertMenu(x, y), !!card],
      ['Refresh Compound Data', () => void this.refreshCards(), !!card || this.anyIn()],
      ['Convert to Text', () => this.toText(), !!card || this.anyIn()],
    ]);
  }

  private anyIn(): boolean {
    const s = this.view.sheet;
    return !!s && this.view.areas().some((R) => s.keysIn(R).some((k) => !!s.cells.get(k)?.compound));
  }

  /** The cells picked that can be looked up: text, or a drawn structure (by its SMILES). */
  private targets(onlyCards: boolean): { r: number; c: number; q: { name: string } | { smiles: string } | { cid: number }; shown: string; was: unknown; sid?: number }[] {
    const v = this.view, s = v.sheet!;
    const out: ReturnType<SheetCompounds['targets']> = [];
    this.wildcards = 0;
    // (a selection running past the cells in use as far as its last filled cell; nothing on a blank sheet)
    const R = s.chartableIn(v.sel.range);
    if (!R) return out;
    for (const k of this.cellsIn({ ...R, r2: Math.min(R.r2, s.lastRow), c2: Math.min(R.c2, s.lastCol) })) {
      const r = rowOf(k), c = colOf(k);
      const cell = s.cell(r, c);
      if (s.hiddenRows.has(r) || s.hiddenCols.has(c)) continue;
      if (onlyCards) {
        if (cell?.compound) out.push({ r, c, q: { cid: cell.compound.cid }, shown: cell.compound.name, was: undefined });
        continue;
      }
      if (cell?.structure) {
        const m = s.wb.chem?.structure(cell.structure);
        // (a wildcard atom, *, stands for any atom: such a structure is more than one compound, and
        // isn't sent to PubChem)
        if (m && !isError(m) && hasWildcard(m)) this.wildcards++;
        else if (m && !isError(m)) out.push({ r, c, q: { smiles: m.smiles }, shown: s.shownText(r, c) || m.formula, was: undefined, sid: cell.structure.id });
        continue;
      }
      if (s.spillOwner.has(k) || s.effectiveInput(r, c)?.startsWith('=')) continue;
      const val = s.values.get(k);
      if (typeof val === 'string' && val.trim()) out.push({ r, c, q: { name: val.trim() }, shown: val.trim(), was: val });
    }
    return out;
  }

  /**
   * The cells of a block that hold something (a value or a cell of their own), row by row. A block
   * far bigger than what is in use is read from what is in use, not cell by cell.
   */
  private cellsIn(R: Range): number[] {
    const s = this.view.sheet!;
    if (R.r2 < R.r1 || R.c2 < R.c1) return [];
    const used = s.cells.size + s.values.size;
    const all: number[] = [];
    if ((R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1) <= used * 2) {
      for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) all.push(keyOf(r, c));
      return all;
    }
    const keys = new Set<number>();
    for (const k of s.cells.keys()) if (inRange(R, rowOf(k), colOf(k))) keys.add(k);
    for (const k of s.values.keys()) if (inRange(R, rowOf(k), colOf(k))) keys.add(k);
    return [...keys].sort((a, b) => a - b);
  }

  /** Turn the cells picked into compounds (a header, a word over the names that PubChem doesn't know, is left as it is). */
  async convert(measured: boolean, onlyCards = false): Promise<void> {
    if (this.busy) { this.host.flash('Still looking up the last compounds…'); return; }
    const s = this.view.sheet;
    if (!s || s.dashboard) return;
    const list = this.targets(onlyCards);
    const wildNote = this.wildcards ? ` ${this.wildcards === 1 ? 'A structure with a wildcard atom (*) was' : `${this.wildcards} structures with a wildcard atom (*) were`} not looked up: a * stands for any atom, so it is not one compound.` : '';
    if (!list.length && wildNote) { this.host.flash(wildNote.trim(), 8000); return; }
    if (!list.length) { this.host.flash(onlyCards ? 'Select cells holding compounds first.' : 'Select cells with names (Aspirin, DMAP, THF), CAS numbers or drawn structures first.', 6000); return; }
    this.busy = true;
    const found: { r: number; c: number; card: CompoundCard; shown: string; was: unknown; sid?: number; drawn?: boolean }[] = [];
    const missed: string[] = [];
    /** Racemates and relative configurations PubChem has only as the enantiomer drawn. */
    let drawn = 0;
    /** Why the lookup stopped partway, and how many it left (empty when it reached the end). */
    let stopped = '';
    try {
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        this.host.flash(`Looking up ${list.length > 1 ? `${i + 1} of ${list.length}` : t.shown} on PubChem…`, 60000);
        // a card looked up again keeps its measured fields if it had them
        const want = onlyCards ? measured || COMPOUND_FIELDS.some((f) => f.slow && s.cell(t.r, t.c)?.compound?.fields[f.name] !== undefined) : measured;
        let card: CompoundCard | null;
        const said = { as: undefined as FoundAs | undefined };
        try {
          card = await pubchemCard(t.q, want, undefined, (as) => { said.as = as; });
        } catch (e) {
          const left = list.length - i;
          stopped = `${e instanceof PubChemError ? e.message : 'Could not reach PubChem.'}${list.length > 1 ? ` ${left} of ${list.length} cells ${left === 1 ? 'was' : 'were'} not looked up.` : ''}`;
          if (!found.length) { this.host.flash(stopped, 8000); return; }
          break;
        }
        if (card) found.push({ ...t, card: { ...card, name: t.shown, ...(said.as === 'drawn' ? { as: said.as } : {}) }, drawn: said.as === 'drawn' });
        else missed.push(t.shown);
      }
    } finally {
      this.busy = false;
    }
    if (!found.length) {
      this.host.flash(`PubChem found no match for ${missed.length === 1 ? missed[0] : `any of these: ${missed.slice(0, 4).join(', ')}${missed.length > 4 ? '…' : ''}`}.${wildNote}`, 8000);
      return;
    }
    // into the sheet looked up from, even when another tab or sheet shows by now
    let made = 0;
    const wrote = this.host.editSheet(s, onlyCards ? 'Refresh Compound Data' : 'Compound Data Type', (sh) => {
      for (const f of found) {
        const cell = sh.cell(f.r, f.c);
        const k = keyOf(f.r, f.c);
        // skip a cell changed while the look-ups ran (a name as it was typed, spaces and all; a
        // drawing replaced by another; a card that is no longer there, or no longer this compound,
        // when it was a refresh)
        if (onlyCards ? cell?.compound?.cid !== f.card.cid
          : f.sid !== undefined ? cell?.structure?.id !== f.sid
            : cell?.structure || sh.spillOwner.has(k) || sh.effectiveInput(f.r, f.c)?.startsWith('=') || sh.values.get(k) !== f.was) continue;
        // (a refresh asks by the card's number, which says nothing of the structure it was found for)
        sh.setCompound(f.r, f.c, onlyCards && cell?.compound?.as === 'drawn' ? { ...f.card, as: 'drawn' } : f.card);
        made++;
        if (f.drawn) drawn++;
      }
    });
    if (!wrote) return;
    if (!made) { this.host.flash('The cells changed during the PubChem lookup, so they were left unchanged. Try again.' + (stopped && ` ${stopped}`), stopped ? 9000 : 6000); return; }
    const drawnNote = !drawn ? '' : list.length === 1 ? ` ${foundAsText('drawn')}` : ` ${drawn} ${drawn === 1 ? 'is a racemate or has a relative configuration' : 'are racemates or have relative configurations'}: ${drawn === 1 ? 'its record is' : 'their records are'} of the enantiomer drawn.`;
    const header = missed.length === 1 && list[0].shown === missed[0];
    this.host.flash(`${onlyCards ? 'Refreshed' : 'Converted'} ${made} compound${made > 1 ? 's' : ''}.${stopped && ` ${stopped}`}${missed.length && !header ? ` No PubChem match for: ${missed.slice(0, 4).join(', ')}${missed.length > 4 ? '…' : '.'}` : ''} ${made === 1 ? 'Its card is' : 'Their cards are'} in the side panel; Insert Data adds a property column.${wildNote}${drawnNote}`, (missed.length && !header) || wildNote || drawnNote || stopped ? 9000 : 5000);
  }

  refreshCards(): Promise<void> {
    return this.convert(false, true);
  }

  /** Make compound cells plain text again (their names stay). */
  toText(): void {
    const v = this.view, s = v.sheet!;
    const keys = v.areas().flatMap((R) => s.keysIn(R)).filter((k) => !!s.cells.get(k)?.compound);
    if (!keys.length) return;
    this.host.edit('Convert to Text', (sh) => { for (const k of keys) sh.setCompound(rowOf(k), colOf(k), undefined); });
  }

  /** Insert Data: pick a field of the active cell's card. */
  insertMenu(x: number, y: number): void {
    const s = this.view.sheet;
    const card = s?.cell(this.view.sel.active.r, this.view.sel.active.c)?.compound;
    if (!card) { this.host.flash('Click a compound cell first (Data ▸ Data Types ▸ Compound).'); return; }
    popupMenu(x, y, cardFields(card).filter(([n]) => n !== 'Name').map(([n]) => [n, () => this.insertData(n)] as [string, () => void]));
  }

  /**
   * A column of a field beside the compounds around the active cell: a FIELDVALUE formula in each
   * row, headed with the field's name. A table grows to take it in.
   */
  insertData(field: string): void {
    const v = this.view, s = v.sheet!;
    const { r, c } = v.sel.active;
    if (!s.cell(r, c)?.compound) { this.host.flash('Click a compound cell first.'); return; }
    let r1 = r, r2 = r;
    while (r1 > 0 && s.cell(r1 - 1, c)?.compound) r1--;
    while (s.cell(r2 + 1, c)?.compound) r2++;
    const table = s.tableAt(r, c);
    const region = table?.range ?? s.currentRegion(r, c);
    const col = region.c2 + 1;
    if (!fitsOnSheet({ r1, c1: col, r2, c2: col })) { this.host.flash(SHIFT_OFF_SHEET, 8000); return; }
    // (a title merged over this column and the next is no heading of this one: a table's own must be unmerged first)
    const title = !table && mergedAcross(s, col, r1 - 1, r1 - 1);
    const head = r1 > 0 && !title && !s.cell(r1 - 1, c)?.compound && (table ? table.range.r1 === r1 - 1 : typeof s.values.get(keyOf(r1 - 1, c)) === 'string') ? r1 - 1 : -1;
    // the cells the column takes: a table's whole height, as the table grows over them, and any compounds below it
    const grows = !!table && table.range.c2 === col - 1;
    const top = head >= 0 ? head : r1;
    const area = { r1: grows ? Math.min(top, table.range.r1) : top, c1: col, r2: grows ? Math.max(r2, table.range.r2) : r2, c2: col };
    // (a merged block over the compounds and the new column: a column put in would widen it, its heading or a value in a covered cell)
    if (mergedAcross(s, col, area.r1, area.r2)) { this.host.flash('A merged cell beside the compounds is in the way. Unmerge it, then insert the data.', 8000); return; }
    // (content, results with nothing typed in their cells, which a formula put there would write over or block,
    // and the cells an array that is blocked now would fill)
    const used = s.keysIn(area).some((k) => cellHoldsContent(s.cells.get(k))) || calculatedIn(s, area)
      || [...s.spillWanted.values(), ...s.dataTables.map((t) => t.ref), ...s.pivots.flatMap((p) => p.last ?? [])].some((R) => rangesOverlap(R, area))
      // (a table grown over merged cells or another table is one Excel can't open: a column is put in there too)
      || s.merges.some((m) => rangesOverlap(m, area)) || (grows && s.tables.some((t) => rangesOverlap(t.range, area)));
    // (a data table's results are worked out from the column just left of them: one put in between would part them)
    if (used && s.dataTables.some((t) => t.ref.c1 <= col && t.ref.c2 >= col)) { this.host.flash('A data table (What-If Analysis) is in the way. Move the compounds or the data table, then insert the data.', 8000); return; }
    if (used && s.insertLosesData('col', col, 1)) { this.host.flash(SHIFT_OFF_SHEET, 8000); return; }
    if (this.host.edit(`Insert ${field}`, (sh) => {
      if (used) sh.insertCols(col, 1);
      if (head >= 0) sh.setInput(head, col, field);
      for (let row = r1; row <= r2; row++) sh.setInput(row, col, `=FIELDVALUE(${cellName(row, c)},"${field.replace(/"/g, '""')}")`);
      const t = table && sh.tables.find((x) => x.id === table.id);
      if (t && t.range.c2 === col - 1) {
        const R = { ...t.range, c2: col };
        sh.setTables(sh.tables.map((x) => (x.id === t.id ? { ...x, range: R } : x)));
        if (sh.filter && sameRange(sh.filter.range, t.range)) sh.setFilter({ ...sh.filter, range: R });
      }
    }) === false) return;
    this.host.flash(`Added ${field} in column ${colName(col)}.`, 3000);
  }

  /** The card, for the side panel. */
  card(card: CompoundCard, r: number, c: number): HTMLElement[] {
    const box = el('div', 'cp-compound');
    const h = el('p', 'cp-compound-title');
    h.append(el('strong', undefined, card.name));
    if (card.fields.Name && card.fields.Name !== card.name) h.append(document.createTextNode(` (PubChem: ${card.fields.Name})`));
    box.append(h);
    if (card.as === 'drawn') box.append(el('p', 'warn small', foundAsText(card.as)));
    const t = el('table', 'cp-compound-fields');
    for (const [name, value] of cardFields(card)) {
      if (name === 'Name' || name === 'PubChem page') continue;
      const tr = el('tr');
      const add = el('button', 'cp-add', '+');
      add.type = 'button';
      add.title = `Insert Data: a column of ${name} beside the compounds`;
      add.setAttribute('aria-label', `Insert ${name}`);
      add.addEventListener('click', () => { this.view.selectCell(r, c); this.insertData(name); });
      const td = el('td');
      td.append(add);
      tr.append(el('th', undefined, name), el('td', 'cp-val', typeof value === 'number' ? String(value) : value), td);
      t.append(tr);
    }
    box.append(t);
    const row = el('div', 'cp-buttons');
    const btn = (label: string, fn: () => void, title: string) => { const b = el('button', undefined, label); b.type = 'button'; b.title = title; b.addEventListener('click', fn); row.append(b); };
    btn('Open on PubChem', () => void followLink(String(card.fields['PubChem page'] ?? `https://pubchem.ncbi.nlm.nih.gov/compound/${card.cid}`)), 'The compound\'s page on PubChem, in the browser');
    btn('Refresh', () => { this.view.selectCell(r, c); void this.refreshCards(); }, 'Look the card up on PubChem again');
    btn('Convert to Text', () => { this.view.selectCell(r, c); this.toText(); }, 'Keep the name, without the card');
    box.append(row);
    if (card.looked) box.append(el('p', 'muted', `From PubChem (CID ${card.cid}), ${new Date(card.looked).toLocaleDateString()}. In a formula: =FIELDVALUE(${cellName(r, c)},"Molecular weight").`));
    return [box];
  }
}
