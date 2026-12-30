// The windows for Review > Restrict Editing and form fields, and for References > Mark Entry,
// Insert Index, Mark Citation and Insert Table of Authorities (see document/protect.ts and
// document/index-toa.ts for what they do to the document).

import type { DocFile } from '../document/doc-file';
import type { TextRun } from '../model';
import { isCovered } from '../table';
import * as rt from '../richtext';
import { paraAt } from '../text/paragraphs';
import { wordEnd, wordStart } from '../text/editing';
import { nextObjectId, objectOffsets, runStyleOf, styleOf, usedObjects, type DocObject, type DocText, type FormType } from '../document/document';
import { sectionAt, sectionsOf } from '../document/sections';
import { decideEverywhere, parseRev } from '../document/revisions';
import { PROTECT_NAMES, PROTECT_REFUSED, passwordOpensAsync, protection, type ProtectKind } from '../document/protect';
import { TOA_CATEGORIES, authorities, categoryName, indexItems, indexSep, markAuthority, markIndex, setAuthority, toaItems, unmark } from '../document/index-toa';
import { insertTitledBlock } from '../document/insert-block';
import { itemsFromText } from '../document/form-items';
import { ask } from './ask';

/** A cell of a table. */
interface Cell { id: number; r: number; c: number }
/** Where a form field is: in the text, in a cell of a table, or in a text box (`box`); `order` is its place among them all: how far into the text, then the row, the column and how far into the cell, and so on into a table in it. */
interface FormPlace { id: number; cell?: Cell; box?: number; at: number; order: number[] }

export interface DocIndexHost {
  file(): DocFile | null;
  flash(msg: string, ms?: number): void;
  focus(): void;
  /** Put an object into the text at the caret, in place of the selection. */
  insertObject(o: DocObject, kind: string): number;
  /** Go into a table's cell, or (none) out of the one typed in. */
  goToCell?(cell: Cell | null): void;
  /** Go into a text box. */
  goToBox?(id: number): void;
}

type FormObject = Extract<DocObject, { kind: 'form' }>;

/** Whether one place of a form field comes before another (under 0) or after it. */
const before = (a: readonly number[], b: readonly number[]): number => {
  for (let i = 0; i < a.length && i < b.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
};

export class DocIndexUI {
  private lastRefused = 0;

  constructor(private host: DocIndexHost) {}

  /** A change turned away by the protection: say why (not more than once every few seconds). */
  refused(f: DocFile): void {
    const now = performance.now();
    if (now - this.lastRefused < 4000 || !f.t.protect) return;
    this.lastRefused = now;
    this.host.flash(PROTECT_REFUSED[f.t.protect.edit], 7000);
  }

  // ---------------------------------------------------------------- Restrict Editing

  /**
   * Review > Restrict Editing: protect the document so it can only be read, commented on,
   * changed with changes tracked, or filled in, with a password if wanted; or, when it is
   * protected, stop the protection (with its password).
   */
  async restrictEditing(): Promise<void> {
    const f = this.host.file();
    if (!f) return;
    const p = f.t.protect;
    if (p) {
      const got = await ask('Stop Protection', p.hash ? [{ name: 'pw', label: 'Password', type: 'password', value: '' }] : [], {
        ok: 'Stop Protection',
        note: `This document is protected: ${p.edit === 'readOnly' ? 'it can be read but not changed' : `only ${PROTECT_NAMES[p.edit].toLowerCase()} can be made`}.${p.hash ? ' Type its password to stop the protection.' : ' It has no password.'}`,
      });
      this.host.focus();
      if (!got || this.host.file() !== f) return;
      if ((p.spin ?? 0) > 1_000_000) this.host.flash('Checking the password: this can take a while.', 60000);
      const opens = await passwordOpensAsync(p, got.pw ?? '');
      if (this.host.file() !== f || f.t.protect !== p) return;
      if (!opens) { this.host.flash('That isn\'t the password. The document is still protected.', 6000); return; }
      f.unprotected(() => f.ed.update({ ...f.t, protect: undefined } as DocText, 'Stop Protection'));
      this.host.flash('The document can be changed again.');
      return;
    }
    const got = await ask('Restrict Editing', [
      { name: 'edit', label: 'Allow only this type of editing', value: 'readOnly', options: (Object.keys(PROTECT_NAMES) as ProtectKind[]).map((k) => ({ value: k, label: PROTECT_NAMES[k] })) },
      { name: 'pw', label: 'Password (optional)', type: 'password', value: '', help: 'Needed to stop the protection. Without one, anyone can stop it from here or in Word.' },
      { name: 'pw2', label: 'Type the password again', type: 'password', value: '' },
    ], {
      ok: 'Start Enforcing Protection',
      note: 'As in Word: the document opens for anyone, but can only be changed in the way chosen, here and in Word. This guards against changes by mistake; it does not encrypt the file.',
    });
    this.host.focus();
    if (!got || this.host.file() !== f) return;
    if (got.pw !== got.pw2) { this.host.flash('The passwords don\'t match. The document is not protected.', 6000); return; }
    const edit = got.edit as ProtectKind;
    // (form fields in the text: one deleted is still in the objects until saved, or in the text marked
    // deleted while changes are tracked, and can't be filled in)
    if (edit === 'forms' && ![...usedObjects(decideEverywhere(f.t, true))].some((id) => f.t.objects[id]?.kind === 'form')) {
      this.host.flash('There are no form fields to fill in yet: add them with Review ▸ Text Field, Check Box or Drop-Down first. The document is not protected.', 8000);
      return;
    }
    const prot = protection(edit, got.pw);
    f.ed.update({ ...f.t, protect: prot, ...(edit === 'trackedChanges' ? { track: true } : {}) } as DocText, 'Restrict Editing');
    this.host.flash(`Protected: ${edit === 'readOnly' ? 'no changes can be made' : `only ${PROTECT_NAMES[edit].toLowerCase()} can be made`}${prot.hash ? '' : ' (no password)'}. Review ▸ Restrict Editing stops it.`, 7000);
  }

  // ---------------------------------------------------------------- form fields

  /** Review > Text Field, Check Box or Drop-Down (Word's legacy form fields): set it up and put it at the caret. */
  async insertFormField(type: FormType): Promise<void> {
    const f = this.host.file();
    if (!f) return;
    const o = await this.askForm({ kind: 'form', type }, 'Insert');
    if (!o || this.host.file() !== f) return;
    const was = f.t;
    this.host.insertObject(o, type === 'check' ? 'Insert Check Box' : type === 'drop' ? 'Insert Drop-Down' : 'Insert Text Field');
    // (turned away in a protected document: what was selected stays so)
    if (f.t !== was) f.ed.setCaret(f.ed.end);
  }

  /** A form field's settings: its name, its entry (or ticked, or chosen item), the drop-down's items, and its help text. */
  private async askForm(o: FormObject, ok: string): Promise<FormObject | null> {
    const title = o.type === 'check' ? 'Check Box Form Field' : o.type === 'drop' ? 'Drop-Down Form Field' : 'Text Form Field';
    const got = await ask(title, [
      ...(o.type === 'text' ? [{ name: 'value', label: 'Default text', value: o.value ?? '' }] : []),
      ...(o.type === 'check' ? [{ name: 'checked', label: 'Checked', type: 'checkbox' as const, value: String(!!o.checked) }] : []),
      ...(o.type === 'drop' ? [{ name: 'items', label: 'Items in the list (one per line)', type: 'textarea' as const, value: (o.items ?? []).join('\n'), growRows: true }] : []),
      { name: 'name', label: 'Name (bookmark)', value: o.name ?? '', placeholder: o.type === 'check' ? 'Check1' : o.type === 'drop' ? 'Dropdown1' : 'Text1', help: 'Letters and digits; Word refers to the field by it' },
      { name: 'help', label: 'Help text', value: o.help ?? '', help: 'Shown while the field is filled in' },
    ], { ok, note: 'Form fields are filled in by whoever has the document, also when it is protected for filling in forms (Review ▸ Restrict Editing): click one to fill it in, or press Tab to go to the next.' });
    if (!got) return null;
    const out: FormObject = { kind: 'form', type: o.type };
    const name = got.name.replace(/[^\w]/g, '').slice(0, 20);
    if (name) out.name = name;
    if (got.help.trim()) out.help = got.help.trim();
    if (o.type === 'text' && got.value) out.value = got.value;
    if (o.type === 'check' && got.checked === 'true') out.checked = true;
    if (o.type === 'drop') {
      // (a blank line is a blank entry, as Word's list can have one; the blank lines at the end are only a typed Enter)
      out.items = itemsFromText(got.items, o.items, o.value);
      if (o.value !== undefined && out.items.includes(o.value)) out.value = o.value;
    }
    return out;
  }

  /** Double-click on a form field: fill it in when the document is protected for forms, else change its settings. */
  async formOptions(id: number): Promise<void> {
    const f = this.host.file();
    const o = f?.t.objects[id];
    if (!f || o?.kind !== 'form') return;
    if (f.t.protect) { await this.fill(id); return; }
    const next = await this.askForm(o, 'Apply');
    this.host.focus();
    if (!next || this.host.file() !== f) return;
    f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: next } } as DocText, 'Form Field Options');
  }

  /** Fill in a form field: a check box is ticked or not at once; a text field or drop-down asks. */
  async fill(id: number): Promise<void> {
    const f = this.host.file();
    const o = f?.t.objects[id];
    if (!f || o?.kind !== 'form') return;
    // (only protection for filling in forms lets a field be filled in: under any other, what was typed would be turned away)
    if (f.t.protect && f.t.protect.edit !== 'forms') { this.refused(f); return; }
    // (nor is one that is deleted, or in a table or text box that is)
    if (f.t.protect && this.deletedObjects(f).has(id)) return;
    let next: FormObject | null = null;
    if (o.type === 'check') next = { ...o, checked: !o.checked || undefined };
    else {
      const got = await ask(o.name || (o.type === 'drop' ? 'Choose' : 'Fill In'), [
        o.type === 'drop'
          ? { name: 'value', label: 'Choose', value: o.value ?? o.items?.[0] ?? '', options: (o.items ?? []).map((x) => ({ value: x, label: x })) }
          : { name: 'value', label: 'Entry', value: o.value ?? '' },
      ], { ok: 'Apply', ...(o.help ? { note: o.help } : {}) });
      this.host.focus();
      if (!got || this.host.file() !== f) return;
      // (a drop-down's blank choice stays a choice: '' is kept, where a text field's empty entry is none)
      next = { ...o, value: o.type === 'drop' ? got.value : got.value || undefined };
    }
    const cur = f.t.objects[id];
    if (cur?.kind !== 'form') return;
    f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { ...cur, value: next.value, checked: next.checked } } } as DocText, 'Fill in Form Field');
    const place = this.formPlaces(f).fields.find((x) => x.id === id);
    if (place) this.pick(f, place);
  }

  /** The form fields in the text, its tables' cells, its text boxes and its notes, in order, those deleted with changes tracked left out; and the place in that order of each cell, text box and note, a deleted one's too. */
  private formPlaces(f: DocFile): { fields: FormPlace[]; cells: Map<string, number[]>; deleted: Set<number> } {
    const t = f.t, gone = f.gone, fields: FormPlace[] = [], cells = new Map<string, number[]>(), deleted = new Set<number>(), seen = new Set<number>();
    const walk = (runs: readonly TextRun[], path: number[], off: boolean, cell?: Cell, box?: number): void => {
      let at = 0;
      if (cell) cells.set(`${cell.id}:${cell.r}:${cell.c}`, path);
      else if (box !== undefined) cells.set(String(box), path);
      for (const r of runs) {
        const o = r.obj !== undefined ? t.objects[r.obj] : undefined, out = off || parseRev(r.rev)?.kind === 'del' || !!gone?.(r);
        if (o && out) deleted.add(r.obj!);
        if (o?.kind === 'form') { if (!out) fields.push({ id: r.obj!, ...(cell ? { cell } : {}), ...(box !== undefined ? { box } : {}), at, order: [...path, at] }); }
        // (each table and text box once: a damaged file's can hold itself)
        else if ((o?.kind === 'table' || o?.kind === 'textbox' || o?.kind === 'note') && !seen.has(r.obj!)) {
          seen.add(r.obj!);
          if (o.kind !== 'table') walk(o.runs, [...path, at], out, undefined, r.obj!);
          else o.table.rows.forEach((row, i) => row.forEach((c, k) => { if (!isCovered(o.table, i, k)) walk(c.runs, [...path, at, i, k], out, { id: r.obj!, r: i, c: k }); }));
        }
        at += r.text.length;
      }
    };
    walk(t.runs, [], false);
    return { fields: fields.sort((a, b) => before(a.order, b.order)), cells, deleted };
  }

  /** The objects deleted with changes tracked, or in a table or text box that is. */
  deletedObjects(f: DocFile): Set<number> {
    return this.formPlaces(f).deleted;
  }

  /** Pick a form field on its own, in the text, its cell or its text box. */
  private pick(f: DocFile, x: FormPlace): void {
    if ((x.cell && !this.host.goToCell) || (x.box !== undefined && !this.host.goToBox)) return;
    if (x.box !== undefined) this.host.goToBox?.(x.box);
    else if (x.cell || f.box) this.host.goToCell?.(x.cell ?? null);
    (x.cell || x.box !== undefined ? f.box?.ed : f.ed)?.select(x.at, x.at + 1);
  }

  /** Tab in a document protected for forms: the next form field (Shift: the one before), picked. True when there is one. */
  nextField(back: boolean): boolean {
    const f = this.host.file();
    if (!f) return false;
    const { fields, cells } = this.formPlaces(f);
    if (!fields.length) return false;
    const cell = f.box ? cells.get(f.box.cell ? `${f.box.id}:${f.box.cell.r}:${f.box.cell.c}` : String(f.box.id)) : undefined, ed = f.box && cell ? f.box.ed : f.ed;
    const here = (at: number): number[] => [...(cell ?? []), at];
    const picked = ed.end - ed.start === 1 ? ed.start : -1;
    const next = back ? [...fields].reverse().find((x) => before(x.order, here(ed.start)) < 0) ?? fields[fields.length - 1]
      : fields.find((x) => before(x.order, here(picked >= 0 ? picked : ed.end)) >= (picked >= 0 ? 1 : 0)) ?? fields[0];
    this.pick(f, next);
    return true;
  }

  /** The form field picked on its own (its one character selected), if any. */
  pickedForm(): number | null {
    const f = this.host.file();
    const ed = f?.box ? (f.box.cell || ['textbox', 'note'].includes(f.t.objects[f.box.id]?.kind) ? f.box.ed : null) : f?.ed;
    if (!f || !ed || ed.end - ed.start !== 1) return null;
    const id = rt.sliceRuns(ed.t.runs, ed.start, ed.end)[0]?.obj;
    return id !== undefined && f.t.objects[id]?.kind === 'form' ? id : null;
  }

  // ---------------------------------------------------------------- the index

  /** The selected text, or the word at the caret, with the paragraph it is in. */
  private selection(f: DocFile): { text: string; para: number } {
    const ed = f.ed;
    const text = ed.text;
    let a = ed.start, b = ed.end;
    if (a === b) { a = wordStart(text, a); b = wordEnd(text, b); }
    const shown = rt.plainText(rt.sliceRuns(ed.t.runs, a, b).filter((r) => r.obj === undefined)).replace(/\s+/g, ' ').trim();
    return { text: shown, para: paraAt(text, ed.start) };
  }

  /**
   * References > Mark Entry (Alt+Shift+X): the selected word or phrase (or one typed) as an index
   * entry, or a subentry under one, here or (Mark All) in every paragraph where it comes up; with
   * its page number, in bold or italic if wanted, or a cross-reference instead.
   */
  async markEntry(): Promise<void> {
    const f = this.host.file();
    if (!f) return;
    if (f.box) {
      if (await this.removeCellMarks(f, 'xe')) return;
      this.host.flash('Index entries are marked in the document\'s own text (not in text boxes, table cells or notes). Click outside first.');
      return;
    }
    const { text, para } = this.selection(f);
    const here = f.t.paras[para]?.xe ?? [];
    const got = await ask('Mark Index Entry', [
      { name: 'main', label: 'Main entry', value: text, placeholder: 'Aldol reaction' },
      { name: 'sub', label: 'Subentry', value: '', placeholder: 'asymmetric (optional)' },
      { name: 'kind', label: 'Options', value: 'page', options: [{ value: 'page', label: 'Current page' }, { value: 'see', label: 'Cross-reference' }] },
      { name: 'see', label: 'Cross-reference', value: 'See ', help: 'Shown in place of the page number, for Cross-reference', disabledWhen: (values) => values.kind !== 'see' },
      { name: 'bold', label: 'Page number in bold', type: 'checkbox', value: 'false' },
      { name: 'italic', label: 'Page number in italic', type: 'checkbox', value: 'false' },
      { name: 'all', label: 'Mark All', type: 'checkbox', value: 'false', help: 'Marks every paragraph with the selected text, or the word at the cursor when nothing is selected.' },
      ...(here.length ? [{ name: 'remove', label: 'Remove this paragraph\'s entries instead', type: 'checkbox' as const, value: 'false', help: `Marked here: ${here.map((x) => x.sub ? `${x.main}: ${x.sub}` : x.main).join('; ')}` }] : []),
    ], { ok: 'Mark', note: 'The entry stays with its paragraph. References ▸ Insert Index lists entries A to Z with page numbers and updates automatically.' });
    this.host.focus();
    if (!got || this.host.file() !== f) return;
    if (got.remove === 'true') {
      let t = f.t;
      for (const x of here) t = unmark(t, para, { xe: x });
      // (a protected document can refuse the change: it says so itself, and nothing was done; so below)
      if (!f.ed.update(t, 'Remove Index Entries')) return;
      this.host.flash(`${here.length} index entr${here.length === 1 ? 'y' : 'ies'} removed from this paragraph.`);
      return;
    }
    const main = got.main.trim();
    if (!main) { this.host.flash('Type the main entry: the word or phrase the index lists.'); return; }
    const see = got.kind === 'see' ? got.see.trim() : '';
    if (got.kind === 'see' && (!see || see === 'See')) { this.host.flash('Type the cross-reference: "See Enolates", say.'); return; }
    const m = { main, ...(got.sub.trim() ? { sub: got.sub.trim() } : {}), ...(see ? { see } : {}), ...(got.bold === 'true' ? { bold: true } : {}), ...(got.italic === 'true' ? { italic: true } : {}) };
    const out = markIndex(f.t, para, m, got.all === 'true', text && got.all === 'true' && main.toLowerCase() !== text.toLowerCase() ? text : main);
    if (!out.count) { this.host.flash(got.all === 'true' ? `No paragraph with "${main}" that isn't marked already.` : 'This paragraph has that entry already.'); return; }
    if (!f.ed.update(out.t, 'Mark Index Entry')) return;
    const indexed = [...usedObjects(f.t)].some((id) => f.t.objects[id]?.kind === 'index');
    this.host.flash(`Marked ${out.count === 1 ? 'here' : `in ${out.count} paragraphs`}.${indexed ? '' : ' Insert the index with References ▸ Insert Index.'}`, 6000);
  }

  /**
   * Mark Entry or Mark Citation in a table cell, a text box or a note whose paragraph has index entries or citations (from a Word or
   * RTF file, or a table made from marked text): they are listed, and can be removed, in one step of Undo. New ones are marked in the
   * document's own text. False when the caret is not in such a paragraph (nor in a header or footer, whose marks are not listed).
   */
  private async removeCellMarks(f: DocFile, kind: 'xe' | 'ta'): Promise<boolean> {
    const box = f.box;
    if (!box || box.hf) return false;
    const ed = box.ed;
    const para = paraAt(ed.text, ed.start);
    const ps = ed.t.paras[para];
    const names = kind === 'xe' ? (ps?.xe ?? []).map((x) => (x.sub ? `${x.main}: ${x.sub}` : x.main)) : (ps?.ta ?? []).map((x) => x.short);
    if (!names.length) return false;
    const what = kind === 'xe' ? 'Index Entries' : 'Citations';
    const got = await ask(`Remove ${what}`, [
      { name: 'remove', label: `Remove this paragraph's ${what.toLowerCase()}`, type: 'checkbox', value: 'true', help: `Marked here: ${names.join('; ')}` },
    ], { ok: 'Remove', note: `New ${what.toLowerCase()} are marked in the document's own text, not in table cells, text boxes or notes.` });
    this.host.focus();
    if (!got || got.remove !== 'true' || f.box !== box) return true;
    let t = ed.t as unknown as DocText;
    if (kind === 'xe') for (const x of ps?.xe ?? []) t = unmark(t, para, { xe: x });
    else for (const x of ps?.ta ?? []) t = unmark(t, para, { ta: x.short });
    // (a protected document can refuse the change: it says so itself, and nothing was removed)
    if (!ed.update({ ...ed.t, paras: t.paras }, `Remove ${what}`)) return true;
    this.host.flash(`${names.length} ${kind === 'xe' ? `index entr${names.length === 1 ? 'y' : 'ies'}` : `citation${names.length === 1 ? '' : 's'}`} removed from this paragraph.`);
    return true;
  }

  /** The heading and the object's paragraph after the caret's (or before it), as Insert Table of Contents puts them; gives the object's paragraph (null: a protected document refused it). */
  private insertBlock(f: DocFile, o: DocObject, title: string, kind: string, after = false): number | null {
    const ed = f.ed;
    const id = nextObjectId(f.t);
    if (!ed.update({ ...f.t, objects: { ...f.t.objects, [id]: o } } as DocText, kind)) return null;
    const h = insertTitledBlock(ed, id, title, after);
    return h === null ? null : h + 1;
  }

  private async askIndex(now: Extract<DocObject, { kind: 'index' }>, ok: string): Promise<Extract<DocObject, { kind: 'index' }> | null> {
    const got = await ask('Index', [
      { name: 'cols', label: 'Columns', value: String(now.cols ?? 2), options: ['1', '2', '3', '4'].map((v) => ({ value: v, label: v })) },
      { name: 'right', label: 'Right-align page numbers', type: 'checkbox', value: String(!!now.right), help: 'Uses dots to lead from each entry to its page number.' },
      { name: 'sep', label: 'Separator before page numbers', value: now.sep ?? ', ', help: 'Used when page numbers are not right-aligned.' },
      { name: 'letters', label: 'Show alphabetical headings', type: 'checkbox', value: String(!!now.letters) },
    ], { ok, note: 'Lists entries marked with References ▸ Mark Entry, A to Z, and updates automatically. In Word, right-click ▸ Update Field after editing there.' });
    if (!got) return null;
    const cols = Math.max(1, Math.min(4, Number(got.cols) || 1));
    return { kind: 'index', ...(cols > 1 ? { cols } : {}), ...(got.right === 'true' ? { right: true } : got.sep !== ', ' ? { sep: indexSep({ sep: got.sep }) } : {}), ...(now.between !== undefined ? { between: now.between } : {}), ...(got.letters === 'true' ? { letters: true } : {}) };
  }

  /**
   * References > Insert Index: the entries A to Z with their pages, under an Index heading after
   * the caret's paragraph; in columns, as Word sets it, in a section of its own (continuous
   * section breaks before and after it).
   */
  async insertIndex(): Promise<void> {
    const f = this.host.file();
    if (!f) return;
    if (f.box) { this.host.flash('An index must be placed in the main document text. Click outside the text box or table first.'); return; }
    const o = await this.askIndex({ kind: 'index', cols: 2 }, 'Insert');
    this.host.focus();
    if (!o || this.host.file() !== f) return;
    const para = this.insertBlock(f, o, 'Index', 'Insert index', (o.cols ?? 1) > 1);
    if (para === null) return;
    if ((o.cols ?? 1) > 1) this.setColumns(f, para, o.cols!);
    if (!indexItems(f.t, () => '').length) this.host.flash('The index lists the entries marked with References ▸ Mark Entry (Alt+Shift+X). Mark some and they appear here with their page numbers.', 9000);
  }

  /**
   * The index's columns: its paragraph starts a section of its own (a continuous break) in that
   * many columns, and the paragraph after it goes back to the page as it was.
   */
  private setColumns(f: DocFile, para: number, cols: number): void {
    const t = f.t;
    const secs = sectionsOf(t);
    const here = sectionAt(secs, para);
    const own = here.first === para && t.paras[para]?.section?.kind === 'continuous';
    // the index's paragraph already starts a section of another kind (Next Page, Odd Page...): that
    // section stays as it is, with its header and footer and page numbering, and only its columns change
    const lone = here.first === para && !own && !!t.paras[para]?.section;
    const before = own ? sectionAt(secs, para - 1) : here;
    const paras = t.paras.slice();
    const n = paras.length;
    if (lone) {
      const { cols: was, ...plain } = here.page;
      if (cols <= 1) {
        paras[para] = { ...paras[para], section: { ...paras[para].section!, page: plain } };
        const next = paras[para + 1]?.section;
        if (next?.kind === 'continuous' && Object.keys(next).length === 2 && next.page && JSON.stringify(next.page) === JSON.stringify(plain)) paras[para + 1] = { ...paras[para + 1], section: undefined };
      } else {
        paras[para] = { ...paras[para], section: { ...paras[para].section!, page: { ...here.page, cols } } };
        // (the paragraph after it goes back to the page as it was)
        if (para + 1 < n && !paras[para + 1]?.section) paras[para + 1] = { ...paras[para + 1], section: { kind: 'continuous', page: was === undefined ? plain : here.page } };
      }
    } else if (cols <= 1 && own) {
      // back to one column: the breaks go when the sections round it are alike
      // (a break that also holds the section's own header and footer or page numbering stays, back to the page as it was)
      const { kind: _k, page: _p, ...held } = paras[para].section ?? { kind: 'continuous' };
      paras[para] = { ...paras[para], section: Object.keys(held).length ? { ...paras[para].section!, page: before.page } : undefined };
      const next = paras[para + 1]?.section;
      if (next?.kind === 'continuous' && Object.keys(next).length === 2 && next.page && JSON.stringify(next.page) === JSON.stringify(before.page)) paras[para + 1] = { ...paras[para + 1], section: undefined };
    } else if (cols > 1) {
      // (the section's own header and footer, page numbering and line numbers stay when its columns change)
      paras[para] = { ...paras[para], section: { ...(own ? paras[para].section : {}), kind: 'continuous', page: { ...before.page, cols } } };
      if (para + 1 < n && !paras[para + 1]?.section) paras[para + 1] = { ...paras[para + 1], section: { kind: 'continuous', page: before.page } };
    }
    f.ed.update({ ...t, paras }, null);
  }

  /** Double-click on an index: its columns and how it looks. */
  async indexOptions(id: number): Promise<void> {
    const f = this.host.file();
    const o = f?.t.objects[id];
    if (!f || o?.kind !== 'index') return;
    const next = await this.askIndex(o, 'Apply');
    this.host.focus();
    if (!next || this.host.file() !== f) return;
    f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: next } } as DocText, 'Index Options');
    if ((next.cols ?? 1) !== (o.cols ?? 1)) {
      const at = objectOffsets(f.t.runs).get(id);
      if (at === undefined) return;
      let para = paraAt(f.ed.text, at);
      // a paragraph after it to go back to the page's columns
      if ((next.cols ?? 1) > 1 && para === f.t.paras.length - 1) {
        const end = f.ed.text.length;
        f.ed.replace(end, end, [{ ...runStyleOf(styleOf(f.t, undefined)), text: '\n' }], undefined, null);
        para = paraAt(f.ed.text, at);
      }
      this.setColumns(f, para, next.cols ?? 1);
    }
  }

  // ---------------------------------------------------------------- the table of authorities

  /**
   * References > Mark Citation (Alt+Shift+I): the selected citation for the table of authorities,
   * with its long form (as listed), its short form (which later mentions share) and its category;
   * Mark All marks every paragraph where the short form comes up.
   */
  async markCitation(): Promise<void> {
    const f = this.host.file();
    if (!f) return;
    if (f.box) {
      if (await this.removeCellMarks(f, 'ta')) return;
      this.host.flash('Citations are marked in the document\'s own text (not in text boxes, table cells or notes). Click outside first.');
      return;
    }
    const { text, para } = this.selection(f);
    const known = authorities(f.t);
    const same = known.find((a) => a.short.toLowerCase() === text.toLowerCase() || a.long.toLowerCase() === text.toLowerCase());
    const got = await ask('Mark Citation', [
      { name: 'long', label: 'Long citation (as listed)', value: same?.long ?? text, placeholder: 'Example v. Example' },
      { name: 'short', label: 'Short citation', value: same?.short ?? text, suggestions: known.map((a) => a.short), help: 'Later mentions are marked by it' },
      { name: 'cat', label: 'Category', value: String(same?.cat ?? 1), options: TOA_CATEGORIES.map((c, i) => ({ value: String(i + 1), label: c })) },
      { name: 'all', label: 'Mark All', type: 'checkbox', value: 'false', help: 'Marks every paragraph where the short citation appears.' },
    ], { ok: 'Mark', note: 'References ▸ Insert Table of Authorities lists the citations marked, by category, each with the pages it is cited on.' });
    this.host.focus();
    if (!got || this.host.file() !== f) return;
    const short = got.short.trim() || got.long.trim();
    if (!short) { this.host.flash('Type the citation.'); return; }
    let t = f.t;
    const cat = Number(got.cat) || 1;
    const had = known.find((a) => a.short.toLowerCase() === short.toLowerCase());
    // a citation marked before: its long form and category change where they are kept
    if (had && (got.long.trim() !== had.long || cat !== had.cat)) t = setAuthority(t, had.short, { long: got.long.trim() || undefined, cat });
    const out = markAuthority(t, para, { short, long: got.long.trim(), cat }, got.all === 'true');
    if (!out.count && t === f.t) { this.host.flash('This paragraph has that citation marked already.'); return; }
    if (!f.ed.update(out.t, 'Mark Citation')) return;
    const listed = [...usedObjects(f.t)].some((id) => f.t.objects[id]?.kind === 'toa');
    // nothing newly marked: only the citation's long form or category was changed
    this.host.flash(`${out.count > 1 ? `Marked in ${out.count} paragraphs under` : out.count ? 'Marked under' : 'Updated the citation under'} ${categoryName(cat)}.${listed ? '' : ' Insert the table with References ▸ Insert Table of Authorities.'}`, 6000);
  }

  private async askToa(now: Extract<DocObject, { kind: 'toa' }>, ok: string): Promise<Extract<DocObject, { kind: 'toa' }> | null> {
    const got = await ask('Table of Authorities', [
      { name: 'cat', label: 'Category', value: String(now.cat), options: [{ value: '0', label: 'All' }, ...TOA_CATEGORIES.map((c, i) => ({ value: String(i + 1), label: c }))] },
      { name: 'passim', label: 'Use passim', help: 'Use passim for citations on five pages or more.', type: 'checkbox', value: String(!!now.passim) },
    ], { ok, note: 'Lists citations marked with References ▸ Mark Citation by category, and updates automatically. In Word, right-click ▸ Update Field after editing there.' });
    if (!got) return null;
    return { kind: 'toa', cat: Math.max(0, Number(got.cat) || 0), ...(got.passim === 'true' ? { passim: true } : {}) };
  }

  /** References > Insert Table of Authorities: the marked citations by category, after the caret's paragraph. */
  async insertToa(): Promise<void> {
    const f = this.host.file();
    if (!f) return;
    if (f.box) { this.host.flash('A table of authorities must be placed in the main document text. Click outside the text box or table first.'); return; }
    const o = await this.askToa({ kind: 'toa', cat: 0 }, 'Insert');
    this.host.focus();
    if (!o || this.host.file() !== f) return;
    if (this.insertBlock(f, o, 'Table of Authorities', 'Insert table of authorities') === null) return;
    if (!toaItems(f.t, o.cat, () => '').some((i) => i.level)) this.host.flash('The table lists the citations marked with References ▸ Mark Citation (Alt+Shift+I). Mark some and they appear here with their pages.', 9000);
  }

  /** Double-click on a table of authorities: its category and passim. */
  async toaOptions(id: number): Promise<void> {
    const f = this.host.file();
    const o = f?.t.objects[id];
    if (!f || o?.kind !== 'toa') return;
    const next = await this.askToa(o, 'Apply');
    this.host.focus();
    if (!next || this.host.file() !== f) return;
    f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: next } } as DocText, 'Table of Authorities Options');
  }
}
