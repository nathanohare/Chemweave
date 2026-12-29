// Document mode's link to an SI project (References ▸ Compounds and SI): link a manuscript to its
// SI, put in the SI's compound IDs and its labels and pages ("Table S1", "S6") as SI fields that
// follow the SI, turn compound numbers typed in bold into SI fields, bring them up to date, and
// check the manuscript against the SI. The SI itself (compiling it, its pages) comes from the app
// (SiAccess); the document side is si/manuscript.ts.

import { macKeys } from './mac-keys';
import { pathKey, samePath } from '../io/same-path';
import type { DocFile } from '../document/doc-file';
import type { DocObject, DocText, SiLink } from '../document/document';
import type { TextRun } from '../model';
import type { TextLayout } from '../text/layout';
import type { TextEditing } from '../text/editing';
import type { RunStyle } from '../richtext';
import { COMPOUND, compoundStandIns, flatRuns, objectsInText } from '../document/document';
import { allHf, hfObjectIds } from '../document/hf-bodies';
import { checkAgainstSi, mentionCounts, compoundNumbers, isCompoundNumber, linkNumber, linkTypedIds, manuscriptIds, nextLetter, numberKey, renumberClashes, renumberPlan, siField, updateSiFields, useSiValue, type SiFinding, type SiView } from '../si/manuscript';
import { ask, askChoice } from './ask';
import { shownPath } from './confirm';

/** What the app gives documents of SI projects. */
export interface SiAccess {
  /** The SI projects open in tabs. */
  open(): SiLink[];
  /** Pick another SI project's folder (the desktop app); null when cancelled or not possible here. */
  pick(): Promise<SiLink | null>;
  /** The SI as compiled now (its compounds, labels, pages and data); null when it can't be read (with why, flashed). */
  view(link: SiLink): Promise<SiView | null>;
  /** Show a compound's page in its SI project's tab (opening the project when it isn't open). */
  openCompound(link: SiLink, key: string): void;
  /** Show the SI project's tab. */
  openProject(link: SiLink): void;
  /** Give SI compounds these IDs (as Manual IDs), all of them or none; how many were changed, or null when the SI can't be changed (read-only, or with why, shown). */
  renumber(link: SiLink, ids: { key: string; to: string }[]): Promise<number | null>;
  /** Read the SI project again from its folder when it isn't open in a tab (it may have been changed in Chem SI Assistant). */
  reread?(link: SiLink): Promise<void>;
  /** When the SI project is open in a tab: done once what was last typed there is in it. */
  saved?(link: SiLink): Promise<void>;
}

export interface DocSiHost {
  file(): DocFile | null;
  /** Where typing goes now (the table cell typed into, or the body). */
  ed(): TextEditing;
  insertObject(o: DocObject, kind?: string, look?: Partial<RunStyle>): number;
  flash(msg: string, ms?: number): void;
  focus(): void;
  si(): SiAccess | null;
  /** Show the side panel, where the Linked SI panel is. */
  reveal?(): void;
  /** Stop typing into the table cell or text box (what was typed stays), before the document is changed under it. */
  stopBox?(): void;
  /** In a table cell: its typing starts again from here, so what was typed so far is the document's step of Undo. */
  cellAgain?(): void;
  /** The document changed under a cell, box, note or header typed into: its typing starts again from the text as it is now. */
  typingAgain?(): void;
}

/**
 * The number a new compound number at the caret would get: the compound numbers shown (`shown`)
 * before it, in the order numbering counts them (each table's cells, and each text box's text,
 * just after its place in the text, as flatRuns has them), plus one. `box`: the table cell or text
 * box typed into, with the text typed there so far and the caret in it. `gone`: text the markup view
 * leaves out.
 */
export function newNumberAt(t: Pick<DocText, 'runs' | 'objects'>, shown: ReadonlySet<number>, caret: number, box: { id: number; cell?: { r: number; c: number }; runs: readonly TextRun[]; caret: number } | null = null, gone?: (r: TextRun) => boolean): number {
  let before = 0;
  const seen = new Set<number>();
  // (true once the caret is reached)
  const walk = (runs: readonly TextRun[], stop: number | null): boolean => {
    let pos = 0;
    for (const r of runs) {
      if (stop !== null && pos >= stop) return true;
      if (gone?.(r)) { pos += r.text.length; continue; }
      if (r.obj !== undefined && shown.has(r.obj)) before++;
      const o = r.obj !== undefined ? t.objects[r.obj] : undefined;
      if (o && !seen.has(r.obj!)) {
        if (o.kind === 'table') {
          seen.add(r.obj!);
          for (let ri = 0; ri < o.table.rows.length; ri++) {
            for (let ci = 0; ci < o.table.rows[ri].length; ci++) {
              if (box?.cell && box.id === r.obj && box.cell.r === ri && box.cell.c === ci) { walk(box.runs, box.caret); return true; }
              if (walk(o.table.rows[ri][ci].runs, null)) return true;
            }
          }
        } else if (o.kind === 'textbox' || o.kind === 'note') {
          seen.add(r.obj!);
          if (box && !box.cell && box.id === r.obj) { walk(box.runs, box.caret); return true; }
          if (walk(o.runs, null)) return true;
        }
      }
      pos += r.text.length;
    }
    return false;
  };
  walk(t.runs, box ? null : caret);
  return before + 1;
}

/** The commands that put a compound number, a caption or an SI field in, and what each puts in. */
const HEADERLESS = new Map([['compound-number', 'A compound number'], ['si-compound', 'A compound number'], ['si-reference', 'An SI reference'], ['insert-caption', 'A caption']]);

/**
 * Why a compound number, a caption or an SI field can't go where typing goes now: null when it can, undefined
 * for another command. They are numbered and brought up to date in the document's text only, so
 * one in a header or footer (or in the cell of a table or a text box there) would show nothing.
 */
export function whyNotInHeader(cmd: string, f: DocFile | null): string | null | undefined {
  const what = HEADERLESS.get(cmd);
  if (what === undefined) return undefined;
  const b = f?.box;
  const inHeader = !!b && (!!b.hf || hfObjectIds(allHf(f!.t), f!.t.objects).includes(b.id));
  return inHeader ? `${what} can’t go in a header or footer. Double-click the document’s text, then insert it there.` : null;
}

const short = (s: string, n = 48): string => (s.length > n ? s.slice(0, n - 2).trimEnd() + '…' : s);

/**
 * The SI projects documents may read without being asked: those linked or read at the person's
 * command in this session, and those open in tabs. A document opened from a file names its SI
 * project's path itself (any folder, a network share too), so that is not read just because the
 * document was opened, as Word doesn't update a document's links to other files without asking:
 * a command (Update from SI, SI Compound, the panel's Read SI) reads it.
 */
const allowedSi = new Set<string>();

/** May the linked SI at this path be read without the person asking? */
export function siReadAllowed(link: SiLink, si: SiAccess): boolean {
  // (by the path as the file system reads it: C:\SI\a.chemsi and c:/si/a.chemsi are one project; outside review of #1295)
  return allowedSi.has(pathKey(link.path)) || si.open().some((l) => samePath(l.path, link.path));
}

/** The person asked for the SI at this path to be read (or linked it): it is read from now on. */
export function allowSiRead(path: string): void {
  allowedSi.add(pathKey(path));
}

export class DocSiUI {
  /** The last check's findings (for Use SI Value). */
  findings: SiFinding[] = [];

  /** Documents already told that their linked SI is read only when asked. */
  private told = new WeakSet<DocFile>();

  constructor(private host: DocSiHost) {}

  private get f(): DocFile | null { return this.host.file(); }

  /** The linked SI, as compiled now; with a message when there is none (unless `quiet`). `fresh`: read again from its folder first, when it isn't open in a tab. */
  private async view(fresh = false, quiet = false): Promise<{ link: SiLink; view: SiView } | null> {
    const f = this.f, si = this.host.si();
    const link = f?.t.siLink;
    if (!f || !si) { if (!quiet) this.host.flash('SI projects open in the desktop app.'); return null; }
    if (!link) { if (!quiet) this.host.flash('Link this document to its SI project first: References ▸ Linked SI.', 6000); return null; }
    // (read only when asked for, or once it has been: see allowedSi)
    if (!siReadAllowed(link, si)) {
      if (quiet) {
        if (!this.told.has(f)) { this.told.add(f); this.host.flash(`This document links to the SI project at ${short(link.path, 60)}. It is read when you ask: References ▸ Update from SI.`, 8000); }
        return null;
      }
      if (!await this.mayRead(link)) return null;
    }
    // (asked for now: with what was typed last in the SI project's own tab, which may still be on its way into it)
    if (fresh) { await si.saved?.(link).catch(() => {}); await si.reread?.(link).catch(() => {}); }
    const view = await si.view(link);
    return view ? { link, view } : null;
  }

  /**
   * The first read of an SI project a document brought with it: asked, with where it is (the
   * document names the place, which could be anywhere: another computer's share too). True when
   * it may be read.
   */
  async mayRead(link: SiLink): Promise<boolean> {
    const si = this.host.si();
    if (!si) return false;
    if (siReadAllowed(link, si)) return true;
    const pick = await askChoice('Read Linked SI', `This document links to the SI project at\n\n${shownPath(link.path)}\n\nRead it? Read SI projects only from places you trust.`,
      [{ value: 'yes', label: 'Read SI', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
    this.host.focus();
    if (pick !== 'yes') return false;
    allowSiRead(link.path);
    return true;
  }

  /** References ▸ Linked SI: link to an open SI project or another one, open it, bring fields up to date, or unlink. */
  async linkMenu(): Promise<void> {
    const f = this.f, si = this.host.si();
    if (!f || !si) { this.host.flash('SI projects open in the desktop app.'); return; }
    const cur = f.t.siLink;
    const open = si.open();
    const options = [
      // (with where it is: the place came with the document, and could be another computer's share)
      ...(cur ? [{ value: 'keep', label: `${cur.title ? `${short(cur.title)}, ${short(cur.path)}` : short(cur.path)} (linked now)` }] : []),
      ...open.filter((l) => l.path !== cur?.path).map((l) => ({ value: 'open:' + l.path, label: short(l.title || l.path) })),
      { value: 'other', label: 'Other SI Project…' },
      ...(cur ? [{ value: 'unlink', label: 'Unlink (SI fields keep their text)' }] : []),
    ];
    const got = await ask('Linked SI', [
      { name: 'which', label: 'SI project', value: options[0].value, options },
      { name: 'typed', label: 'Make bold compound numbers Compound Numbers', value: 'true', type: 'checkbox', help: 'Compound numbers typed in bold (2a, 3) become Compound Number fields, numbered by first mention, and those that are the SI’s compounds are linked to them. A number typed out of order changes; you are told which. Numbers after Table, Figure or entry are left alone.' },
    ], { ok: cur ? 'OK' : 'Link', note: 'The manuscript’s compound numbers lead: Renumber SI gives the SI’s compounds the manuscript’s IDs. Labels (Table S1) and pages (S6) come from the SI and follow it. Ctrl+click a compound number to open it in the SI.' });
    this.host.focus();
    if (!got || this.f !== f) return;
    let link: SiLink | null = cur ?? null;
    if (got.which === 'unlink') {
      // (a protected document can refuse the change: it says so itself, and nothing was done; so below)
      if (!f.ed.update({ ...f.t, siLink: undefined } as DocText, 'Unlink SI')) return;
      this.host.flash('Unlinked from the SI. SI fields keep the text they show.');
      return;
    }
    if (got.which === 'other') link = await si.pick();
    else if (got.which.startsWith('open:')) link = open.find((l) => 'open:' + l.path === got.which) ?? null;
    if (!link || this.f !== f) return;
    // the link the document brought is asked about first, as Update from SI does; one picked here is the person's own
    if (got.which === 'keep') { if (!(await this.mayRead(link)) || this.f !== f) return; }
    else allowSiRead(link.path);
    const linkedNow = link.path !== cur?.path || link.title !== cur?.title;
    if (linkedNow && !f.ed.update({ ...f.t, siLink: link } as DocText, 'Link SI')) return;
    const linkedAs = f.t;
    if (!cur) this.host.reveal?.();
    // (what the link brings in is one step of Undo with the link, as the Make Compound Numbers window says)
    await this.update(got.typed === 'true', true, false, linkedNow ? linkedAs : undefined);
  }

  /**
   * Bring the SI fields up to date from the SI (and, with `typed`, make bold compound numbers
   * Compound Number fields, after showing which). `quiet`: the document was only shown again, so
   * nothing is said unless something points at what the SI no longer has.
   */
  async update(typed = false, say = false, quiet = false, linked?: DocText): Promise<void> {
    const f = this.f, path = f?.t.siLink?.path;
    const got = await this.view(say, quiet);
    // (unlinked, or linked to another SI, while this one was read or the question was open: nothing to bring up to date)
    const linkedStill = () => this.f === f && f?.t.siLink?.path === path;
    if (!got || !f || !linkedStill()) return;
    let t = f.t, made = 0, changed: { from: string; to: string }[] = [];
    if (typed) {
      const r = linkTypedIds(t, got.view, f.gone);
      if (r.made) {
        // what will become compound numbers, shown first: a bold number that isn't a compound can be left out by cancelling
        const shown = [...new Set(r.typed)];
        const pick = await askChoice('Make Compound Numbers',
          `${r.made} bold number${r.made === 1 ? '' : 's'} will become Compound Number fields:\n\n${short(shown.join(', '), 600)}${r.changed.length ? `\n\nNumbered by first mention, these change: ${r.changed.map((x) => `${x.from} → ${x.to}`).join(', ')}` : ''}`,
          [{ value: 'yes', label: 'Make Compound Numbers', primary: true }, { value: 'no', label: 'Leave as Typed' }], 'no',
          'Numbers after Table, Figure, or entry, amounts (1.5 equiv, 3 h), headings, and the reference list are skipped. If a listed number is not a compound, choose Leave as Typed, remove bold formatting, and try again. Undo restores everything.');
        this.host.focus();
        if (!linkedStill()) return;
        // (the document may have been typed into meanwhile: worked out again from it as it is now)
        if (pick === 'yes') ({ t, made, changed } = linkTypedIds(f.t, got.view, f.gone)); else t = f.t;
      }
    }
    const up = updateSiFields(t, got.view);
    const before = f.t;
    // (`linked`: the text the link was just made in; what it brings in joins that step, unless the text was typed in since: that step is the typing's)
    if (up.t !== f.t && !f.ed.update(up.t, linked && f.t === linked ? null : made ? 'Make Compound Numbers' : 'Update from SI')) return;
    // (a cell, box or note typed into has its own copy of its text: it starts again from the text with the numbers and labels in it)
    if (up.t !== before) this.host.typingAgain?.();
    if (!say && !up.missing.length) return;
    const parts = [made ? `${made} compound number${made === 1 ? '' : 's'} made` : '', changed.length ? `renumbered by first mention: ${changed.map((x) => `${x.from}→${x.to}`).join(', ')}` : '', up.changed ? `${up.changed} SI label${up.changed === 1 ? '' : 's'} updated` : '', up.missing.length ? `${up.missing.length} point${up.missing.length === 1 ? 's' : ''} at something no longer in the SI` : ''].filter(Boolean);
    this.host.flash(`Linked to “${short(got.link.title, 40)}”${parts.length ? ': ' + parts.join('; ') : ': up to date'}.`, 8000);
  }

  /** Whether `cmd` can't run as a header or footer is typed into, said (the ribbon's button is greyed; the Linked SI panel's isn't). */
  private refused(cmd: string): boolean {
    const why = whyNotInHeader(cmd, this.f);
    if (why) this.host.flash(why, 7000);
    return !!why;
  }

  /**
   * References ▸ SI Compound: a compound number for one of the SI's compounds. One the manuscript
   * has numbered already is mentioned again; else it gets a new number (by first mention) or the
   * next letter of a number (2d after 2a–2c), and the number learns which SI compound it is.
   */
  async insertCompound(): Promise<void> {
    if (this.refused('si-compound')) return;
    const f = this.f;
    const got = await this.view();
    if (!got || !f || this.f !== f) return;
    const compounds = got.view.targets.filter((x) => x.kind === 'compound');
    if (!compounds.length) { this.host.flash('The SI has no compounds yet.'); return; }
    const have = manuscriptIds(f.t, got.view, f.gone);
    const pick = await ask('SI Compound', [{
      name: 'key', label: 'Compound', value: compounds[0].key,
      options: compounds.map((c) => ({ value: c.key, label: `${have.has(c.key) ? `${[...have.get(c.key)!].join(', ')} here` : `${c.label} in the SI`}  ${short(c.caption, 56)}` })),
    }], { ok: 'Next', note: 'The manuscript’s compound numbers lead. A compound numbered here already is mentioned again; a new one gets a number or the next letter of one. Renumber SI then gives the SI the manuscript’s IDs.' });
    this.host.focus();
    const target = compounds.find((c) => c.key === pick?.key);
    if (!target || this.f !== f) return;
    const nums = compoundNumbers(f.t, f.gone);
    // numbered already: that number and its letter again
    for (const n of nums) {
      const letter = Object.entries(n.si).find(([, k]) => k === target.key)?.[0];
      if (letter === undefined) continue;
      this.mention(n.seq, letter, target.key, false);
      return;
    }
    const at = this.newNumberAt();
    const choice = await ask(`Number ${target.label}`, [{
      name: 'as', label: 'Number it', value: 'new',
      options: [{ value: 'new', label: `A new compound number (${at})` }, ...nums.map((n) => ({ value: String(n.seq), label: `A letter of ${n.number} (${n.number}${nextLetter(f.t, n.seq, got.view)})` }))],
    }], { ok: 'Insert', note: 'Numbers follow the order compounds are first mentioned in. A series (2a, 2b, 2c) is one number with letters.' });
    this.host.focus();
    if (!choice || this.f !== f) return;
    if (choice.as === 'new') {
      const ed = this.host.ed();
      const style = ed.typingStyle();
      this.host.insertObject({ kind: 'seq', name: COMPOUND, si: { '': target.key } }, 'Insert Compound Number', { bold: true });
      // (in a table cell the number starts the cell's typing again, with a new editor)
      this.host.ed().setStyle({ bold: style.bold });
      return;
    }
    const seq = Number(choice.as);
    this.mention(seq, nextLetter(f.t, seq, got.view), target.key, true);
  }

  /** The number a new compound number at the caret would get. */
  private newNumberAt(): number {
    const f = this.f!;
    const gone = f.gone;
    // (a number deleted while mentions of it are left counts where the first of them is)
    const standIns = compoundStandIns(f.t, objectsInText(flatRuns(f.t, false, gone)));
    const shown = new Set(compoundNumbers(f.t, gone).map((n) => standIns.get(n.seq) ?? n.seq));
    // (in a table cell or a text box: its own text, with its own caret; a header or footer counts as before)
    const b = f.box && !f.box.hf ? f.box : null;
    return newNumberAt(f.t, shown, f.ed.start, b ? { id: b.id, cell: b.cell, runs: b.ed.t.runs, caret: b.ed.start } : null, gone);
  }

  /** A mention of compound number `seq` with `letters` after it (linking that letter to `key` when `link`). */
  private mention(seq: number, letters: string, key: string, link: boolean): void {
    const f = this.f!;
    // the link, the number and its letter are one step of Undo
    f.ed.together(() => {
      if (link) f.ed.update(linkNumber(f.t, seq, letters, key), 'Link Compound Number');
      const style = this.host.ed().typingStyle();
      this.host.insertObject({ kind: 'ref', target: seq }, 'Insert Compound Number', { bold: true });
      // (the editor typed into after it: in a table cell, putting the number in starts the cell's typing again with a new one)
      const ed = this.host.ed();
      if (letters) {
        ed.setStyle({ bold: true });
        ed.type(letters);
        // (and again after the letter: typed into the cell's own Undo, the first Undo would take back
        // only the letter, and the next drop the step with the number in it)
        this.host.cellAgain?.();
      }
      this.host.ed().setStyle({ bold: style.bold });
    });
  }

  /** References ▸ Renumber SI: the SI's compounds given the manuscript's IDs (as Manual IDs). */
  async renumberSi(): Promise<void> {
    const f = this.f, si = this.host.si();
    const got = await this.view(true);
    if (!got || !f || !si || this.f !== f) return;
    const gone = f.gone;
    const plan = renumberPlan(f.t, got.view, gone);
    const clash = [...manuscriptIds(f.t, got.view, gone)].filter(([, ids]) => ids.size > 1);
    if (!plan.length) { this.host.flash(clash.length ? `Nothing to change, but ${clash.length} SI compound${clash.length === 1 ? ' has' : 's have'} two IDs here: see Check Against SI.` : 'The SI’s IDs already match the manuscript.', 6000); return; }
    // IDs two SI compounds would share afterwards (a compound the manuscript doesn't mention keeps its ID): said first, never stopped
    const twice = renumberClashes(plan, got.view);
    const warn = twice.length
      ? `\n\n⚠ ${twice.length === 1 ? 'One ID' : `${twice.length} IDs`} would then be used twice in the SI:\n${twice.slice(0, 12).map((x) => `${x.id}: ${x.compounds.map((c) => (c.renumbered ? `${c.was || 'ID?'} (renumbered)` : `${c.was}${c.caption ? ' ' + short(c.caption, 30) : ''} (not renumbered)`)).join(' and ')}`).join('\n')}${twice.length > 12 ? '\n…' : ''}\nMention the other compounds in the manuscript, or give them other IDs in the SI afterward.`
      : '';
    const sure = await askChoice('Renumber SI', `Give ${plan.length} SI compound${plan.length === 1 ? '' : 's'} the manuscript’s ID${plan.length === 1 ? '' : 's'}?\n\n${plan.map((x) => `${x.from || 'ID?'} → ${x.to}`).join('\n')}${warn}`,
      [{ value: 'yes', label: twice.length ? 'Renumber SI Anyway' : 'Renumber SI', primary: true }, { value: 'no', label: 'Cancel' }], 'no',
      'Each becomes the compound’s Manual ID in the SI project. The ID table remains unchanged; clear a Manual ID on the compound’s page to revert to it.');
    this.host.focus();
    if (sure !== 'yes' || this.f !== f) return;
    const n = await si.renumber(got.link, plan);
    if (n === null) return;
    this.host.flash(`${n} SI compound${n === 1 ? '' : 's'} renumbered.`, 5000);
    // (another document shown meanwhile brings its own SI fields up to date, not this one's)
    if (this.f === f) await this.update();
  }

  /** References ▸ SI Reference: a table's, figure's or scheme's label in the SI, or the SI page it or a compound is on. */
  async insertReference(): Promise<void> {
    if (this.refused('si-reference')) return;
    const f0 = this.f;
    const got = await this.view();
    if (!got || this.f !== f0) return;
    const targets = got.view.targets;
    const labelled = targets.filter((x) => x.kind !== 'compound');
    const options = [
      ...labelled.map((x) => ({ value: x.key, label: `${x.label}${x.caption ? '. ' + short(x.caption, 50) : ''}` })),
      ...targets.filter((x) => x.kind === 'compound').map((x) => ({ value: x.key, label: `Compound ${x.label}  ${short(x.caption, 50)}` })),
    ];
    if (!options.length) { this.host.flash('The SI has nothing to refer to yet.'); return; }
    const pick = await ask('SI Reference', [
      { name: 'key', label: 'Refer to', value: options[0].value, options },
      { name: 'what', label: 'Insert', value: 'label', options: [{ value: 'label', label: 'Its label (Table S1)' }, { value: 'page', label: 'Its SI page (S6)' }, { value: 'both', label: 'Label and page (Table S1, page S6)' }] },
    ], { ok: 'Insert', note: 'Labels and pages come from the SI as compiled now, and follow it when it changes. A compound’s label is its ID.' });
    this.host.focus();
    const target = targets.find((x) => x.key === pick?.key);
    // (another document shown while the window was open: the fields made from this one's SI are not put into it)
    if (!target || !pick || this.f !== f0) return;
    if (pick.what === 'page' && !got.view.pages.has(target.key)) { this.host.flash(`${target.label} isn’t printed in the SI yet, so it has no page.`); return; }
    if (pick.what === 'page') { this.host.insertObject(siField('page', target, got.view), 'Insert SI Reference'); return; }
    const f = f0;
    if (!f) return;
    const bold = target.kind === 'compound';
    // the label, ", page " and the page are one step of Undo, and the typing after them is as before (a compound's ID is bold, the text after it not)
    f.ed.together(() => {
      const style = this.host.ed().typingStyle();
      this.host.insertObject(siField(bold ? 'id' : 'label', target, got.view), 'Insert SI Reference', bold ? { bold: true } : {});
      // (the editor typed into after it: in a table cell, putting the field in starts the cell's typing again with a new one)
      if (bold) this.host.ed().setStyle({ bold: style.bold });
      if (pick.what === 'both' && got.view.pages.has(target.key)) {
        this.host.ed().type(', page ');
        this.host.cellAgain?.();
        this.host.insertObject(siField('page', target, got.view), 'Insert SI Reference');
      }
    });
  }

  /** References ▸ Check Against SI: the findings, with the SI's value offered for a table's. */
  async check(): Promise<SiFinding[] | null> {
    const f = this.f;
    const got = await this.view(true);
    if (!got || !f || this.f !== f) return null;
    this.findings = checkAgainstSi(f.t, got.view, f.gone);
    return this.findings;
  }

  /** A finding's value replaced by the SI's (a yield in a table). */
  useSiValue(x: SiFinding): boolean {
    const f = this.f;
    if (!f) return false;
    // (a cell being typed into is finished first: its editor holds the cell's text, and would write it back over the SI's value)
    if (f.box) this.host.stopBox?.();
    const t = useSiValue(f.t, x);
    if (!t) return false;
    return f.ed.update(t, 'Use SI Value');
  }

  /** The check shown in a window (until the panel it belongs in is built): problems, then notes. */
  async showCheck(): Promise<void> {
    const f = this.f;
    const found = await this.check();
    if (!found || this.f !== f) return;
    const problems = found.filter((x) => x.level === 'problem');
    const notes = found.filter((x) => x.level === 'note');
    const fixable = problems.filter((x) => x.at);
    const line = (x: SiFinding): string => `${x.where ? x.where + ': ' : ''}${x.message}`;
    if (!found.length) { this.host.flash('The manuscript agrees with the SI.', 5000); return; }
    const pick = await askChoice('Check Against SI',
      `${problems.length} problem${problems.length === 1 ? '' : 's'}, ${notes.length} note${notes.length === 1 ? '' : 's'}.\n\n${[...problems, ...notes].map((x) => (x.level === 'problem' ? '⚠ ' : '• ') + line(x)).join('\n')}`,
      fixable.length ? [{ value: 'fix', label: `Use SI Values (${fixable.length})`, primary: true }, { value: 'close', label: 'Close' }] : [{ value: 'close', label: 'Close', primary: true }], 'close',
      'Compounds the manuscript gives values for must be in the SI, with the same yield, ee and dr. Values in sentences are notes only.');
    this.host.focus();
    // (the places found are this document's: not another one's shown while the window was open)
    if (this.f !== f) return;
    // (all the values replaced are one step of Undo)
    if (pick === 'fix') {
      let n = 0;
      // (from the last place in a cell to the first, so a value of another length doesn't move the places still to come)
      const last = [...fixable].sort((a, b) => (a.at?.table ?? 0) - (b.at?.table ?? 0) || (a.at?.row ?? 0) - (b.at?.row ?? 0) || (a.at?.col ?? 0) - (b.at?.col ?? 0) || (b.at?.start ?? 0) - (a.at?.start ?? 0));
      if (this.f?.box) this.host.stopBox?.();
      this.f?.ed.together(() => { for (const x of last) if (this.useSiValue(x)) n++; });
      const left = last.length - n;
      // (nothing said over the message of a protected document that refused it)
      if (n || !f?.t.protect) this.host.flash(`${n} value${n === 1 ? '' : 's'} replaced by the SI’s.${left ? ` ${left} left as ${left === 1 ? 'it was' : 'they were'}: the table changed after it was checked.` : ''}`);
    }
  }

  /** The SI field, or compound number linked to an SI compound, under a point (its object id), from the laid-out text. */
  static fieldAt(lay: TextLayout, t: DocText, x: number, y: number, gone?: DocFile['gone']): number | null {
    if (!t.siLink) return null;
    for (const l of lay.lines) {
      if (y < l.y - l.ascent || y > l.y + l.descent) continue;
      for (const g of l.pieces) {
        if (g.obj === undefined || x < g.x || x > g.x + g.w) continue;
        if (t.objects[g.obj]?.kind === 'si') return g.obj;
        return isCompoundNumber(t, g.obj) && numberKey(t, g.obj, gone) ? g.obj : null;
      }
    }
    return null;
  }

  /** Ctrl+click on an SI field or a linked compound number: its compound's page (or the project) in the SI. */
  follow(id: number): void {
    const f = this.f, si = this.host.si();
    const o = f?.t.objects[id];
    const link = f?.t.siLink;
    if (!f || !o) return;
    if (!si || !link) { this.host.flash('This document isn’t linked to its SI project (References ▸ Linked SI).'); return; }
    // (a link the document brought: asked first, with where it is)
    if (!siReadAllowed(link, si)) { void this.mayRead(link).then((ok) => { if (ok && this.f === f) this.follow(id); }); return; }
    const num = o.kind !== 'si' ? numberKey(f.t, id, f.gone) : null;
    if (num) si.openCompound(link, num.key);
    else if (o.kind === 'si' && o.what === 'id') si.openCompound(link, o.key);
    else si.openProject(link);
  }

  /** The tooltip of an SI field or a linked compound number. */
  tip(id: number): string {
    const f = this.f;
    const o = f?.t.objects[id];
    if (!f || !o) return '';
    const num = o.kind !== 'si' ? numberKey(f.t, id, f.gone) : null;
    if (num) return macKeys(`Compound ${num.id}, linked to the SI. Ctrl+click to open it in the SI.`);
    if (o.kind !== 'si') return '';
    const what = o.what === 'id' ? `Compound ${o.text} in the SI` : o.what === 'page' ? `Page ${o.text} of the SI` : `${o.text} in the SI`;
    return macKeys(`${what}. Ctrl+click to open it in the SI.`);
  }
}

// ---------------------------------------------------------------- the Linked SI panel (layout A)

/** One row of the panel: an SI compound the manuscript mentions, or a compound the SI doesn't have. */
/** A yield as printed, with its % sign. */
const pc = (v: string, what: string): string => (what === 'yield' && /^\d+(\.\d+)?$/.test(v.trim()) ? v.trim() + '%' : v);
/**
 * The Use SI Value button's label: what it writes in `t`'s cell, which keeps its own form ("85" in a
 * cell that holds a bare number), else the SI's value as the panel shows it (a yield's % added only
 * to a bare number: "85%" or "quant." stay as they are).
 */
export const useSiLabel = (x: { si: string; what: string }, t?: DocText): string => `Use ${(t && writtenBy(t, x as SiFinding)) ?? pc(x.si, x.what)} Here`;

/** Said when the table is no longer as it was checked, so a value is not put in what may be another compound's row. */
const SI_MOVED = 'Not replaced: the table changed after it was checked. Check the values again.';

/** The value Use SI Value puts in the finding's place (undefined when it can't). */
function writtenBy(t: DocText, x: SiFinding): string | undefined {
  const at = x.at, next = useSiValue(t, x);
  if (!at || !next) return undefined;
  const textIn = (d: DocText): string => {
    const o = d.objects[at.table!];
    return o?.kind === 'table' ? o.table.rows[at.row!][at.col!].runs.map((r) => r.text).join('') : '';
  };
  const after = textIn(next);
  return after.slice(at.start, after.length - (textIn(t).length - at.end));
}

/** A finding in a few words, for a row of the panel. */
function shortFinding(x: SiFinding): string {
  if (x.what === 'yield' || x.what === 'ee' || x.what === 'dr') return `${x.what === 'yield' ? '' : x.what + ' '}${x.manuscript} here, ${pc(x.si, x.what)} in SI`;
  if (x.what === 'id') return `${x.si} in the SI`;
  return x.message;
}

interface PanelRow { key: string; /** The SI key of a compound taken out of the SI. */ gone?: string; id: string; name: string; state: 'ok' | 'note' | 'warn' | 'missing'; text: string; findings: SiFinding[] }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

const button = (label: string, title: string, run: () => void, primary = false): HTMLButtonElement => {
  const b = el('button', primary ? 'msi-btn primary' : 'msi-btn', label);
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', run);
  return b;
};

/**
 * The side panel's Linked SI section: the SI project, how the manuscript agrees with it, each
 * compound the manuscript mentions (agrees, differs, not in the SI), and for the one picked, what
 * differs with the fixes (Use SI Value, Renumber SI, Open in SI).
 */
export class DocSiPanel {
  private picked = '';
  private seq = 0;
  private timer = 0;
  private pictures = new Map<string, string>();

  constructor(private sec: HTMLElement, private body: HTMLElement, private ui: DocSiUI, private host: DocSiHost & { picture(link: SiLink, key: string): Promise<string | null> }) {}

  /** Show the panel for the document now shown (hidden when it isn't linked). Soon after `soon` ms, to let typing finish. */
  refresh(soon = 0): void {
    clearTimeout(this.timer);
    if (soon) { this.timer = window.setTimeout(() => void this.draw(), soon); return; }
    void this.draw();
  }

  private async draw(): Promise<void> {
    const f = this.host.file(), si = this.host.si();
    const link = f?.t.siLink;
    if (!f || !si || !link) { this.sec.hidden = true; return; }
    this.sec.hidden = false;
    const seq = ++this.seq;
    // a link the document came with is read only when the person asks (see allowedSi)
    if (!siReadAllowed(link, si)) {
      const p = el('p', 'muted', `Linked to the SI project at ${short(link.path, 80)}, not read yet. `);
      p.append(button('Read SI', 'Read the linked SI project and bring the SI fields up to date', () => { void this.ui.mayRead(link).then((ok) => (ok && this.host.file() === f ? this.ui.update(false, false, true) : undefined)).then(() => this.refresh()); }));
      this.body.replaceChildren(p);
      return;
    }
    const view = await si.view(link);
    if (seq !== this.seq || this.host.file() !== f) return;
    if (!view) { this.body.replaceChildren(el('p', 'muted', `The SI project “${short(link.title || link.path)}” can’t be read here. Open it (File ▸ Open SI Project…) and it links again.`)); return; }
    const t = f.t, gone = f.gone;
    const findings = checkAgainstSi(t, view, gone);
    this.ui.findings = findings;
    const counts = mentionCounts(t, view, gone);
    const ids = manuscriptIds(t, view, gone);
    const rows: PanelRow[] = [];
    for (const c of view.targets.filter((x) => x.kind === 'compound')) {
      if (!ids.has(c.key)) continue;
      const all = findings.filter((x) => x.key === c.key);
      const mine = all.filter((x) => x.level === 'problem');
      const first = mine[0] ?? all[0];
      const id = [...ids.get(c.key)!].join(', ');
      rows.push({ key: c.key, id, name: c.caption, state: mine.length ? 'warn' : all.length ? 'note' : 'ok', text: first ? shortFinding(first) : `mentioned ${counts.get(c.key) ?? 0}×`, findings: all });
    }
    for (const x of findings.filter((y) => !y.key && y.what === 'compound')) rows.push({ key: '', id: x.id, name: '', state: x.level === 'problem' ? 'missing' : 'note', text: x.level === 'problem' ? 'Has values; not in the SI' : 'Not in the SI', findings: [x] });
    // (a number whose compound was taken out of the SI: it is no compound of the view, so none of the rows above)
    const inSi = new Set(view.targets.map((x) => x.key));
    for (const x of findings.filter((y) => y.key && y.what === 'field' && !inSi.has(y.key))) rows.push({ key: '', gone: x.key, id: x.id, name: '', state: 'missing', text: 'No longer in the SI', findings: [x] });
    rows.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    const unmentioned = view.targets.filter((x) => x.kind === 'compound' && !ids.has(x.key)).map((x) => x.label);
    const plan = renumberPlan(t, view, gone);

    // the project
    const head = el('div', 'msi-proj');
    const who = el('div', 'msi-proj-name');
    who.append(el('b', '', short(view.title, 60)), el('div', 'muted', `SI project · ${view.targets.filter((x) => x.kind === 'compound').length} compounds${view.pages.size ? ` · ${new Set(view.pages.values()).size} pages` : ''}`));
    head.append(who, button('Open', 'Show the SI project', () => si.openProject(link)));
    // the summary
    const ok = rows.filter((r) => r.state === 'ok').length, warn = rows.filter((r) => r.state === 'warn').length, miss = rows.filter((r) => r.state === 'missing').length, notes = rows.filter((r) => r.state === 'note').length;
    const sum = el('div', 'msi-sum');
    sum.append(el('span', 'msi-chip ok', `✓ ${ok} agree`));
    if (warn) sum.append(el('span', 'msi-chip warn', `⚠ ${warn} differ${warn === 1 ? 's' : ''}`));
    if (miss) sum.append(el('span', 'msi-chip bad', `⚠ ${miss} not in SI`));
    if (notes) sum.append(el('span', 'msi-chip note', `${notes} note${notes === 1 ? '' : 's'}`));
    // the compounds
    const list = el('div', 'msi-list');
    const pickOf = (r: PanelRow): string => r.key || (r.gone ? `gone:${r.gone}` : r.id);
    if (!this.picked || !rows.some((r) => pickOf(r) === this.picked)) {
      const first = rows.find((r) => r.state === 'warn' || r.state === 'missing') ?? rows.find((r) => r.state === 'note');
      this.picked = first ? pickOf(first) : '';
    }
    for (const r of rows) {
      const row = el('div', `msi-row ${r.state}${r.key ? '' : ' nokey'}${pickOf(r) === this.picked ? ' sel' : ''}`);
      row.title = `${r.id}${r.name ? ' · ' + r.name : ''}${r.key ? '\nDouble-click to open it in the SI' : ''}`;
      const pic = el('span', 'msi-pic');
      if (r.key) void this.picture(link, r.key, pic); else pic.textContent = '?';
      const st = el('span', `msi-st ${r.state}`, r.state === 'ok' ? '✓' : r.state === 'note' ? '•' : '⚠');
      row.append(pic, el('b', 'msi-id', r.id), el('span', 'msi-text', r.text), st);
      row.addEventListener('click', () => { this.picked = pickOf(r); this.refresh(); });
      row.addEventListener('dblclick', () => { if (r.key) si.openCompound(link, r.key); });
      list.append(row);
    }
    if (!rows.length) list.append(el('p', 'muted msi-empty', 'No compound numbers yet. References ▸ SI Compound puts in a compound of the SI; Linked SI turns bold numbers typed into compound numbers.'));
    // what differs for the compound picked, with its fixes
    const fix = el('div', 'msi-fix');
    const cur = rows.find((r) => pickOf(r) === this.picked);
    if (cur && cur.state !== 'ok') {
      for (const x of cur.findings) {
        const box = el('div', 'msi-finding');
        box.append(el('div', 'muted', `${cur.id}${x.where ? ' · ' + x.where : ''}`), el('div', '', x.message));
        const btns = el('div', 'msi-btns');
        // (not offered for a value that can't be put in: the button would do nothing)
        if (x.at && writtenBy(f.t, x) !== undefined) btns.append(button(useSiLabel(x, f.t), 'Put the SI’s value in the manuscript', () => {
          // (the panel still shows the document before while the next one's SI is read)
          if (this.host.file() !== f) { this.refresh(); return; }
          if (!this.ui.useSiValue(x)) this.host.flash(SI_MOVED, 5000);
          this.refresh();
        }));
        if (x.what === 'id') btns.append(button('Renumber SI', 'Give the SI’s compounds the manuscript’s IDs', () => void this.ui.renumberSi().then(() => this.refresh())));
        if (x.key && inSi.has(x.key)) btns.append(button('Open in SI', 'Show the compound’s page in the SI', () => si.openCompound(link, x.key)));
        if (btns.childElementCount) box.append(btns);
        fix.append(box);
      }
    }
    // the rest
    const foot = el('div', 'msi-foot');
    foot.append(el('div', 'muted', unmentioned.length ? `SI compounds not mentioned: ${unmentioned.join(', ')}` : 'Every SI compound is mentioned.'));
    const fb = el('div', 'msi-btns');
    fb.append(button('SI Compound…', 'Put in a compound number for one of the SI’s compounds', () => void this.ui.insertCompound()));
    if (plan.length) fb.append(button(`Renumber SI (${plan.length})`, 'Give the SI’s compounds the manuscript’s IDs (as Manual IDs)', () => void this.ui.renumberSi().then(() => this.refresh()), true));
    foot.append(fb);
    this.body.replaceChildren(head, sum, list, ...(fix.childElementCount ? [fix] : []), foot);
  }

  private async picture(link: SiLink, key: string, into: HTMLElement): Promise<void> {
    // (one asked for before the SI changed is not kept for after it)
    const k = link.path + '|' + key, pictures = this.pictures;
    let svg = pictures.get(k);
    if (svg === undefined) {
      svg = (await this.host.picture(link, key).catch(() => null)) ?? '';
      pictures.set(k, svg);
    }
    if (svg) into.innerHTML = svg;
  }

  /** The SI changed: structures may have too. */
  forget(): void { this.pictures = new Map(); }
}
