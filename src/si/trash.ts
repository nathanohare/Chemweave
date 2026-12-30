// The project's Trash (File ▸ Trash in the SI Project tab): the trash/ folder inside the project,
// shared with Chem SI Assistant. Each deletion is one folder trash/<when>-<id>/ holding the
// deleted files and an entry.json saying what they were and where they came from:
//
//   {"kind": "section" | "compound" | "scheme" | "gp" | "figure" | "table" | "file" |
//            "compound_file" | "scheme_box" | "scheme_file" | "manuscript_file",
//    "name": "…", "item": "<the main file or folder's name>", "deleted_at", "deleted_by",
//    "companions": [other files moved with it], …what each kind needs to be put back}
//
// "pending": true marks a deletion that stopped part-way (a crash); a folder with no entry.json
// is listed as an unfinished deletion. Chemweave lists all of them, restores the kinds it makes,
// and leaves the rest for SI Assistant (its old pasted scheme pictures, the manuscript check's
// files, unfinished deletions), saying so; nothing is ever deleted except by Empty Trash.

import { parsePyJson, dumpPyJson } from './pyjson';
import { newFilename, newId, safeFilename } from './ids';
import { withOwnIds } from './table-ids';
import { tableFile } from './tables';
import { ChangedOutsideError, COMPOUND_FILE, COMPOUNDS_DIR, GP_DIR, PRIVATE_DIR, SCHEME_FILE, SECTION_FILE, SECTIONS_DIR, SiProjectError, TEXT_CONTENT_FILE, TRASH_DIR, compoundsOf, fieldKeys, fieldsOf, putAmong, removedFieldsOf, valuesOf, type Json, type Made, type SiCompound, type SiProject, type SiScheme, type SiSection } from './project';
import { isAppFile } from './folder';
import { editorData, findStep, savedOr, START, syncChildren } from './scheme-edit';
import { fieldDef } from './fields';
import { CAPTION_KEY, leadMarkerKept, storedCaption } from './object-captions';
import { parseMarkup } from './markup';
import { trimEndNewlines } from '../text/space-runs';
import { pushAll } from '../io/min-max';

export interface TrashEntry {
  /** The entry's folder name (trash/<id>). */
  id: string;
  kind: string;
  name: string;
  /** "2026-11-18T09:30:12" ('' when not recorded). */
  deletedAt: string;
  deletedBy: string;
  /** The deletion stopped part-way. */
  pending: boolean;
  info: Json;
}

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const join = (...parts: string[]): string => parts.filter(Boolean).join('/');
/** A plain file or folder name (never a path, such as "../x", from a hand-edited entry.json). */
const safeName = (n: unknown): n is string => typeof n === 'string' && !!n && n !== '.' && n !== '..' && !/[\\/]/.test(n);
const names = (info: Json, key: string): string[] => (Array.isArray(info[key]) ? (info[key] as unknown[]).filter(safeName) : []);
const indexOf = (info: Json, key = 'original_index'): number | null => {
  const n = Number(info[key]);
  return info[key] !== null && info[key] !== '' && Number.isInteger(n) ? n : null;
};
/** Put `x` back in a list among those it stood between when it went to the Trash (`siblings`: their IDs then), or at the number `at` it had, which is all an older Trash item says (null: at the end). */
function putBack<T>(list: T[], x: T, idOf: (x: T) => string, info: Json, at: number | null): void {
  putAmong(list, x, idOf, names(info, 'siblings'), at);
}
/** A file name's extension, with its dot ('' for none, and for a name that only starts with one). */
const extOf = (name: string): string => { const dot = name.lastIndexOf('.'); return dot > 0 ? name.slice(dot) : ''; };
/** `name`, or when a file or folder in `dir` has it, `name` with " (2)" and so on, cut to a length every disk can hold (`others`: as newFilename). */
async function freeName(p: SiProject, dir: string, name: string, others: readonly string[] = []): Promise<string> {
  let pick = name;
  for (let n = 2; await p.folder.exists(join(dir, pick)); n++) { const { stem, ext } = newFilename(name, n, others); pick = stem + ext; }
  return pick;
}
/** Files in a Trash entry that belong to Chemweave or the system, not leftovers to keep. */
const trashIgnored = (name: string): boolean => name === 'entry.json' || name.startsWith('.restored-') || isAppFile(name);

/** Remove a Trash entry after its files were restored by copying, or set only the copied files aside when anything else is left. */
async function dropRestoredTrash(p: SiProject, folder: string, restored: Iterable<string>): Promise<void> {
  const done = new Set(restored);
  const left = (await p.folder.entries(folder, { hidden: true })).filter((e) => !trashIgnored(e.name) && !done.has(e.name));
  if (!left.length) {
    await p.folder.removeTrash(folder).catch(() => {});
    return;
  }
  for (const name of done) await p.setAside(join(folder, name)).catch(() => {});
}

/** Put files of a Trash entry (`items`) back into the folder `dir` they are missing from, under their own names (or `as`), for what is still listed there. Whether any was put back; when the first one's place is taken by another file, none is. */
async function inPlace(p: SiProject, folder: string, items: readonly string[], dir: string, as: readonly string[] = items): Promise<boolean> {
  const moves: [string, string][] = [];
  for (const [i, x] of items.entries()) {
    const from = join(folder, x), to = join(dir, as[i]);
    if (!safeName(x) || !(await p.folder.exists(from))) continue;
    if (!(await p.folder.exists(to))) moves.push([from, to]); else if (!i) return false;
  }
  const done: [string, string][] = [];
  await orBack(p, done, async () => { for (const m of moves) { await p.folder.move(...m); done.push(m); } });
  return moves.length > 0;
}

/** What each kind is called in the Trash window. */
export const KIND_NAMES: Record<string, string> = {
  section: 'Section', compound: 'Compound', scheme: 'Scheme page', gp: 'General procedure', figure: 'Figure', table: 'Table',
  file: 'Section file', compound_file: 'Compound file', scheme_box: 'Scheme structure', scheme_file: 'Scheme picture',
  manuscript_file: 'Manuscript file', edited_picture: 'Edited picture copy', incomplete: 'Unfinished deletion', loose: 'File',
};

/** Kinds Chemweave puts back; the others are restored in SI Assistant. */
export const RESTORABLE = new Set(['section', 'compound', 'scheme', 'gp', 'figure', 'table', 'file', 'compound_file', 'scheme_box', 'manuscript_file']);

/** Everything in the Trash, newest first. */
export async function listTrash(p: SiProject): Promise<TrashEntry[]> {
  const out: TrashEntry[] = [], loose: TrashEntry[] = [];
  // (a trash folder that is itself a link, to a folder elsewhere, holds no entry of the project's; coordinators #808)
  // (by name in any case: on a disk that doesn't tell case apart, a link named Trash is the trash
  // folder; unless the trash folder is there by its own name, not a link, as on a disk that does)
  const top = await p.folder.entries('');
  const own = top.some((e) => e.name === TRASH_DIR && !e.link);
  if (top.some((e) => e.link && (e.name === TRASH_DIR || (!own && e.name.toLowerCase() === TRASH_DIR.toLowerCase())))) return out;
  for (const e of (await p.folder.entries(TRASH_DIR, { hidden: true })).reverse()) {
    // (a link in the trash, to a folder elsewhere, is no entry of the project's: not read or listed; coordinators #808)
    if (e.link || (e.folder && e.name.startsWith('.'))) continue;
    // (a file put there by hand, a hidden one too: listed after the rest, so that it can be deleted)
    if (!e.folder) {
      // (nor what a Mac or a network drive leaves beside files)
      if (!trashIgnored(e.name) && !e.name.startsWith('._') && !e.name.startsWith('.nfs')) loose.push({ id: e.name, kind: 'loose', name: e.name, deletedAt: '', deletedBy: '', pending: false, info: { item: '' } });
      continue;
    }
    let info: unknown = null;
    const text = await p.folder.readText(join(TRASH_DIR, e.name, 'entry.json')).catch(() => null);
    if (text !== null) { try { info = parsePyJson(text); } catch { info = null; } }
    if (isObj(info)) {
      const pending = !!info.pending;
      const name = info.name === undefined || info.name === null || info.name === '' ? e.name : String(info.name);
      out.push({ id: e.name, kind: typeof info.kind === 'string' ? info.kind : '?', name: pending ? `${name} (deletion did not finish)` : name, deletedAt: str(info.deleted_at), deletedBy: str(info.deleted_by), pending, info });
    } else {
      const inside = (await p.folder.entries(join(TRASH_DIR, e.name), { hidden: true })).map((x) => x.name).filter((n) => !trashIgnored(n));
      if (inside.length) out.push({ id: e.name, kind: 'incomplete', name: `Unfinished deletion: ${inside.join(', ')}`, deletedAt: '', deletedBy: '', pending: false, info: { item: '' } });
    }
  }
  return [...out, ...loose.reverse()];
}

/** Delete everything in the Trash (it can't be undone). */
export async function emptyTrash(p: SiProject): Promise<void> {
  if (p.readOnly) throw new SiProjectError('This SI project is open read-only.');
  await p.folder.removeTrash(TRASH_DIR);
}

/** Delete one item from the Trash for good. */
export async function deleteFromTrash(p: SiProject, id: string): Promise<void> {
  if (p.readOnly) throw new SiProjectError('This SI project is open read-only.');
  if (!safeName(id)) throw new SiProjectError('That item is no longer in the Trash.');
  await p.folder.removeTrash(join(TRASH_DIR, id));
}

const damaged = (folder: string): SiProjectError => new SiProjectError(`This item's metadata in Trash is corrupted, so it cannot be restored automatically. Its files remain in the Trash folder (${folder}).`);

/** Put an item back where it came from (the project is read again). Gives a short message for the person. */
export async function restoreFromTrash(p: SiProject, id: string): Promise<string> {
  if (p.readOnly) throw new SiProjectError('This SI project is open read-only.');
  const entry = (await listTrash(p)).find((e) => e.id === id);
  if (!entry) throw new SiProjectError('That item is no longer in the Trash.');
  const folder = join(TRASH_DIR, entry.id);
  if (!RESTORABLE.has(entry.kind)) {
    throw new SiProjectError(entry.kind === 'incomplete'
      ? `Chemweave cannot determine where these files belong. Move them back manually from the Trash folder (${folder}).`
      : `${KIND_NAMES[entry.kind] ? `This ${KIND_NAMES[entry.kind].toLowerCase()}` : 'This item type'} cannot be restored here. It remains in the Trash folder (${folder}) and can be moved back manually.`);
  }
  const item = entry.info.item;
  if (!safeName(item)) throw damaged(folder);
  const message = await RESTORE[entry.kind](p, entry, folder, item);
  // what was put back has left the entry; the entry goes unless files it didn't describe are left
  const left = (await p.folder.entries(folder, { hidden: true })).filter((e) => !trashIgnored(e.name));
  if (!left.length) await p.folder.removeTrash(folder);
  else if (entry.kind === 'section' || entry.kind === 'scheme') {
    // (its description is set aside, so the Trash shows the rest as an unfinished deletion)
    await p.folder.move(join(folder, 'entry.json'), join(folder, `.restored-${newId('t').slice(2)}`)).catch(() => {});
    return `${message} Some associated files could not be restored because their Trash metadata is corrupted; they remain in Trash (${left.map((e) => e.name).join(', ')}).`;
  } else if (!(await p.folder.exists(join(folder, item)))) {
    // (the item is back but a file deleted with it is not: its description is set aside, so the
    // Trash shows that file as an unfinished deletion to move back by hand, not an item that can't be restored)
    await p.folder.move(join(folder, 'entry.json'), join(folder, `.restored-${newId('t').slice(2)}`)).catch(() => {});
  }
  return message;
}

type Restore = (p: SiProject, e: TrashEntry, folder: string, item: string) => Promise<string>;

async function readTrashedJson(p: SiProject, path: string): Promise<Json> {
  const text = await p.folder.readText(path);
  if (text === null) return {};
  try {
    const v = parsePyJson(text);
    return isObj(v) ? v : {};
  } catch {
    throw new SiProjectError(`Can't restore: ${path} could not be read (it may be damaged). Nothing was restored; repair it, then try again.`);
  }
}

/** Files moved out of the Trash (`moves`: from where, to where) go back there when `save`, which lists them again, fails: the item stays one that can be restored. */
async function orBack<T>(p: SiProject, moves: readonly (readonly [string, string])[], save: () => Promise<T>): Promise<T> {
  try { return await save(); } catch (e) {
    for (const [from, to] of [...moves].reverse()) await p.folder.move(to, from).catch(() => {});
    throw e;
  }
}

const RESTORE: Record<string, Restore> = {
  async section(p, e, folder, item) {
    const all = [item, ...names(e.info, 'companions')];
    const present: string[] = [];
    for (const n of all) if (await p.folder.exists(join(folder, n))) present.push(n);
    if (!present.length) throw new SiProjectError('This Trash item is empty: there is nothing to restore.');
    for (const n of present) if (await p.folder.exists(join(SECTIONS_DIR, n))) throw new SiProjectError(`Can't restore: ${n} is already in the project.`);
    for (const n of present) await readTrashedJson(p, join(folder, n, SECTION_FILE));
    await p.checkSavedFormat();
    const moves: [string, string][] = [];
    await orBack(p, moves, async () => { for (const n of present) { const move: [string, string] = [join(folder, n), join(SECTIONS_DIR, n)]; await p.folder.move(...move); moves.push(move); } });
    const sid = str(e.info.section_id) || item.split('_')[0];
    const tree = isObj(e.info.tree) ? e.info.tree : { id: sid };
    const anchored = str(e.info.anchored_to);
    if (anchored && p.compounds.some((c) => c.id === anchored)) {
      await p.reload();
      return `Restored X-ray structure “${e.name}” under its compound.`;
    }
    let asKept = async (): Promise<void> => {};
    if (anchored) {
      // its compound is gone: it goes in the tree
      const path = join(SECTIONS_DIR, item, SECTION_FILE);
      await orBack(p, moves, async () => {
        const data = await readTrashedJson(p, path), raw = await p.folder.readBytes(path);
        data.anchored = false;
        const loose = dumpPyJson(data);
        // (what another program saved in it since stays)
        if (raw) asKept = async () => {
          if ((await p.folder.readText(path)) === loose) { await p.folder.writeBytes(path, raw); return; }
          const now = await readTrashedJson(p, path);
          if (now.anchored === false) { now.anchored = true; await p.folder.writeText(path, dumpPyJson(now)); }
          await p.tookOff(path, raw);
        };
        await p.folder.writeText(path, loose);
      });
    }
    const note = await orBack(p, moves, async () => {
      try { return await p.restoreTreeNode(tree, str(e.info.parent_id) || null, indexOf(e.info), names(e.info, 'siblings')); } catch (err) {
        // (it goes back to the Trash as it was there: still under its compound)
        await asKept().catch(() => {});
        throw err;
      }
    });
    const subs = present.length - 1;
    return `Restored section “${e.name}”${subs ? ` with ${subs} sub-section${subs > 1 ? 's' : ''}` : ''}.${note}`;
  },

  async compound(p, e, folder, item) {
    const s = p.dataSections.find((x) => x.id === str(e.info.section_id));
    if (!s) throw new SiProjectError(`The Data section “${str(e.info.section_name) || '?'}” this compound belonged to no longer exists. Restore that section first.`);
    const dest = join(s.folder, COMPOUNDS_DIR, item);
    if (await p.folder.exists(dest)) throw new SiProjectError(`Can't restore: ${item} is already there.`);
    const data = await readTrashedJson(p, join(folder, item, COMPOUND_FILE));
    const cid = str(data.id) || str(e.info.compound_id) || item.split('_')[0];
    await p.folder.move(join(folder, item), dest);
    const k = s.items.find((x) => x.kind === 'scheme' && x.id === str(e.info.scheme_id));
    // (its place was one on its scheme page: with the page gone, it says nothing about the section)
    const pageGone = !!str(e.info.scheme_id) && !k;
    const at = pageGone ? null : indexOf(e.info);
    if (k && k.kind === 'scheme') {
      const order = Array.isArray(k.data.children) ? (k.data.children as unknown[]).filter((x): x is string => typeof x === 'string' && x !== cid) : [];
      putBack(order, cid, (x) => x, e.info, at);
      await orBack(p, [[join(folder, item), dest]], () => p.saveOrder(k, order));
    } else {
      const order = s.items.map((x) => x.id).filter((x) => x !== cid);
      if (pageGone) order.push(cid); else putBack(order, cid, (x) => x, e.info, at);
      await orBack(p, [[join(folder, item), dest]], () => p.saveOrder(s, order));
    }
    await p.reload();
    if (k && k.kind === 'scheme') {
      const now = p.schemes.find((x) => x.id === k.id);
      if (now && editorData(now).steps.length) {
        const order = [...now.children];
        syncChildren(now);
        // (the compound is back already: it is not reported as still in the Trash over this; the order shown is the one saved)
        await p.saveScheme(now).catch((err: unknown) => { now.children.length = 0;
          pushAll(now.children, order);
          if (!(err instanceof ChangedOutsideError)) return;
          p.asking(err);
          // (another program's order is in the file: those it lists as it has them, then the rest)
          const theirs = Array.isArray(now.data.children) ? now.data.children as unknown[] : [], place = (x: { id: string }) => { const i = theirs.indexOf(x.id); return i < 0 ? theirs.length : i; };
          now.children.sort((a, b) => place(a) - place(b));
        });
      }
    }
    return `Restored compound “${e.name}” to “${s.name}”.${pageGone ? ` Its scheme page is ${p.schemes.some((x) => x.id === str(e.info.scheme_id)) ? 'in another section now' : 'gone'}, so it is at the end of the section.` : ''}`;
  },

  async scheme(p, e, folder, item) {
    const s = p.dataSections.find((x) => x.id === str(e.info.section_id));
    if (!s) throw new SiProjectError(`The Data section “${str(e.info.section_name) || '?'}” this scheme belonged to no longer exists. Restore that section first.`);
    const base = join(s.folder, COMPOUNDS_DIR);
    // (the page itself may be back already, when only some of its compounds stayed in the Trash)
    const page = s.items.find((x): x is SiScheme => x.kind === 'scheme' && x.folder === join(base, item));
    const back = !!page && !(await p.folder.exists(join(folder, item)));
    const moving = back ? [] : [item];
    for (const n of names(e.info, 'children')) if (await p.folder.exists(join(folder, n))) moving.push(n);
    for (const n of moving) if (await p.folder.exists(join(base, n))) throw new SiProjectError(`Can't restore: ${n} is already there.`);
    const data = await readTrashedJson(p, join(back ? base : folder, item, SCHEME_FILE));
    const kid = str(data.id) || str(e.info.scheme_id) || item.split('_')[0];
    const order = s.items.map((x) => x.id).filter((x) => back || x !== kid);
    const at = indexOf(e.info);
    if (!back) putBack(order, kid, (x) => x, e.info, at);
    // (the compounds of a page that is back go where they were among those that stayed: their numbers go by that order)
    const ids = new Map<string, string>(back ? page.children.map((c) => [c.folder.slice(c.folder.lastIndexOf('/') + 1), c.id]) : []);
    if (back) for (const n of moving) ids.set(n, str((await readTrashedJson(p, join(folder, n, COMPOUND_FILE))).id) || n.split('_')[0]);
    const moves: [string, string][] = [];
    await orBack(p, moves, async () => {
      for (const n of moving) { const move: [string, string] = [join(folder, n), join(base, n)]; await p.folder.move(...move); moves.push(move); }
      if (!back) { await p.saveOrder(s, order); return; }
      const had = Array.isArray(page.data.children) ? (page.data.children as unknown[]).filter((x): x is string => typeof x === 'string') : [];
      const was = names(e.info, 'children').map((n) => ids.get(n)).filter((x) => x !== undefined), next = [...had];
      for (const n of moving) {
        const id = ids.get(n)!, at = was.indexOf(id);
        if (next.includes(id)) continue;
        const before = was.slice(0, at).reverse().find((x) => next.includes(x)), after = was.slice(at + 1).find((x) => next.includes(x));
        next.splice(before !== undefined ? next.indexOf(before) + 1 : after !== undefined ? next.indexOf(after) : next.length, 0, id);
      }
      await p.saveOrder(page, next);
    });
    await p.reload();
    return `Restored scheme “${e.name}” to “${s.name}”.`;
  },

  async gp(p, e, folder, item) {
    const s = p.dataSections.find((x) => x.id === str(e.info.section_id));
    if (!s) throw new SiProjectError(`The section this general procedure belonged to no longer exists. Its text is still in the Trash folder (${folder}).`);
    if (!(await p.folder.exists(join(folder, item)))) throw new SiProjectError('This Trash item is empty: there is nothing to restore.');
    const gp: Json = isObj(e.info.gp) ? { ...e.info.gp } : {};
    // (still listed, as its deletion could not finish: only its text is missing)
    if (str(gp.id) && p.generalProcedures(s).some((x) => x.id === gp.id) && (await inPlace(p, folder, [item], join(s.folder, GP_DIR), [`${safeFilename(str(gp.id))}.txt`]))) return `Restored “${str(gp.name) || e.name}” to “${s.name}”.`;
    if (!str(gp.id) || p.generalProcedure(str(gp.id))) gp.id = newId('gp');
    if (!str(gp.name)) gp.name = e.name;
    const text = join(s.folder, GP_DIR, `${safeFilename(str(gp.id))}.txt`);
    await p.folder.move(join(folder, item), text);
    await orBack(p, [[join(folder, item), text]], () => p.changeSection(s, ['general_procedures'], () => {
      if (!Array.isArray(s.data.general_procedures)) s.data.general_procedures = [];
      const list = s.data.general_procedures as Json[];
      putBack(list, gp, (x) => str(x.id), e.info, indexOf(e.info, 'index'));
    }));
    return `Restored “${str(gp.name)}” to “${s.name}”.`;
  },

  async figure(p, e, folder, item) { return restoreObject(p, e, folder, item, 'figure'); },
  async table(p, e, folder, item) { return restoreObject(p, e, folder, item, 'table'); },

  async file(p, e, folder, item) {
    const s = p.sections.find((x) => x.id === str(e.info.section_id)) ?? [...p.anchored.values()].flat().find((x) => x.id === str(e.info.section_id));
    if (!s) throw new SiProjectError(`The section this file belonged to no longer exists. The file is still in the Trash folder (${folder}).`);
    const bytes = await p.folder.readBytes(join(folder, item));
    if (!bytes) throw new SiProjectError('This Trash item is empty: there is nothing to restore.');
    // (the section's current file goes to the Trash, as a newly chosen one does)
    await p.attachSectionFile(s, item, bytes);
    await dropRestoredTrash(p, folder, [item]);
    return `Restored ${item} to “${s.name}”.`;
  },

  async compound_file(p, e, folder, item) {
    const c = p.compounds.find((x) => x.id === str(e.info.compound_id));
    if (!c) throw new SiProjectError(`The compound this file belonged to no longer exists. The file is still in the Trash folder (${folder}).`);
    const key = str(e.info.field_key);
    if (!key) throw damaged(folder);
    if (key === 'structure') {
      if (await p.folder.exists(join(c.folder, 'structure.mol'))) throw new SiProjectError('This compound already has a structure. Clear it first, then restore the old one.');
      const mol = await p.folder.readText(join(folder, item));
      if (!mol) throw new SiProjectError('This Trash item is empty: there is nothing to restore.');
      await p.setStructure(c, mol);
      await dropRestoredTrash(p, folder, [item]);
      return `Restored the structure of “${e.name}”.`;
    }
    // (still listed, as its deletion could not finish: only the file is missing, or an original beside it)
    const isListed = (l: unknown): boolean => Array.isArray(l) && (l as unknown[]).some((x) => isObj(x) && x.file === item);
    const [on, sub] = key === 'hrms_reports' ? ['hrms', 'hrms'] : [key, key === 'private_files' ? PRIVATE_DIR : fieldDef(fieldsOf(c).find((x) => x.key === key) ?? removedFieldsOf(c).find((x) => x.key === key) ?? { key })?.subdir];
    if (sub && isListed(key === 'hrms_reports' ? p.hrmsValue(c).reports : valuesOf(c)[key]) && (await inPlace(p, folder, [item, ...names(e.info, 'companions')], join(c.folder, sub)))) {
      const back = !fieldKeys(c).includes(on);
      if (back) await p.addField(c, removedFieldsOf(c).find((x) => x.key === on) ?? { key: on });
      return `Restored ${item} to “${str(e.info.compound_name) || 'the compound'}”${back ? ', and restored its field to the page' : ''}.`;
    }
    if (key === 'hrms_reports') {
      // an HRMS report file (§13n.3): back into hrms/ and onto the HRMS field's list (Found is filled again when the page opens)
      const pick = await freeName(p, join(c.folder, 'hrms'), item);
      await p.folder.move(join(folder, item), join(c.folder, 'hrms', pick));
      const kept = isObj(e.info.item_values) ? { ...e.info.item_values } : {};
      // (an HRMS field off the page comes back with its report, which would be hidden otherwise)
      const back = !fieldKeys(c).includes('hrms');
      await orBack(p, [[join(folder, item), join(c.folder, 'hrms', pick)]], () => p.changeCompound(c, ['hrms'], () => {
        const value = p.hrmsValue(c);
        const list = Array.isArray(value.reports) ? (value.reports as Json[]) : (value.reports = []) as Json[];
        list.push({ kind: 'file', ...kept, file: pick });
      }, { key: 'hrms' }));
      return `Restored ${pick} to “${str(e.info.compound_name) || 'the compound'}”${back ? ', and restored its HRMS field to the page' : ''}.`;
    }
    if (key === 'private_files') {
      // a stored file or folder: back into private/ and onto the field's list, with its note
      const pick = await freeName(p, join(c.folder, PRIVATE_DIR), item);
      await p.folder.move(join(folder, item), join(c.folder, PRIVATE_DIR, pick));
      const back = !fieldKeys(c).includes('private_files');
      const kept = isObj(e.info.item_values) ? { ...e.info.item_values } : {};
      await orBack(p, [[join(folder, item), join(c.folder, PRIVATE_DIR, pick)]], () => p.changeCompound(c, ['private_files'], () => listed(c, 'private_files', { kind: 'file', note: '', ...kept, file: pick }), { key: 'private_files' }));
      return `Restored ${pick} to “${str(e.info.compound_name) || 'the compound'}”${back ? ', and restored its Stored Files field to the page' : ''}.`;
    }
    // (a field taken off the page on purpose comes back with its file, a custom one with its name and kind)
    const entry = fieldsOf(c).find((x) => x.key === key) ?? removedFieldsOf(c).find((x) => x.key === key);
    const def = fieldDef(entry ?? { key });
    if (!def || !def.subdir) throw new SiProjectError(`Files for this field cannot be restored here. The file remains in the Trash folder (${folder}) and can be moved back manually.`);
    const companions = names(e.info, 'companions');
    const pick = await freeName(p, join(c.folder, def.subdir), item, companions.map(extOf));
    await p.folder.move(join(folder, item), join(c.folder, def.subdir, pick));
    const moves: [string, string][] = [[join(folder, item), join(c.folder, def.subdir, pick)]];
    const newStem = pick.slice(0, pick.length - extOf(item).length);
    // the companions (the original a spectrum was converted from) beside it, each under a name no
    // file there has; the entry's "original" follows its new name
    const renamed = new Map<string, string>();
    const stuck: string[] = [];
    for (const other of companions) {
      if (!(await p.folder.exists(join(folder, other)))) continue;
      // (its own name first, which keeps it with the spectrum; one cut to fit only when the disk can't hold that)
      const beside = newStem + extOf(other), cut = newFilename(beside);
      const put = async (name: string): Promise<string> => {
        const to = await freeName(p, join(c.folder, def.subdir!), name);
        await p.folder.move(join(folder, other), join(c.folder, def.subdir!, to));
        moves.push([join(folder, other), join(c.folder, def.subdir!, to)]);
        return to;
      };
      try {
        const to = await put(beside).catch((e: unknown) => { if (cut.stem + cut.ext === beside) throw e; return put(cut.stem + cut.ext); });
        renamed.set(other, to);
      } catch {
        stuck.push(other);
      }
    }
    const kept: Json = isObj(e.info.item_values) ? { ...e.info.item_values } : {};
    if (typeof kept.original === 'string' && kept.original) {
      const was = kept.original;
      if (renamed.has(was)) kept.original = renamed.get(was)!;
      else if (companions.includes(was)) delete kept.original;   // (not put back beside it)
    }
    const back = !fieldKeys(c).includes(def.key);
    await orBack(p, moves, () => p.changeCompound(c, [key], () => listed(c, key, { ...kept, file: pick }), entry ?? { key }));
    const left = stuck.length ? ` ${stuck.join(', ')} could not be restored alongside it; ${stuck.length === 1 ? 'it remains' : 'they remain'} in Trash (${folder}) and can be moved back manually.` : '';
    return `Restored ${pick} to “${str(e.info.compound_name) || 'the compound'}”${back ? `, and restored its ${def.label} field to the page` : ''}.${left}`;
  },

  async manuscript_file(p, _e, folder, item) {
    // a file of the manuscript check: back into manuscript/ (a name now taken gets " (2)")
    const pick = await freeName(p, 'manuscript', item);
    await p.folder.move(join(folder, item), join('manuscript', pick));
    return `Restored ${pick} to the manuscript check.`;
  },

  async scheme_box(p, e, folder) {
    const k = p.schemes.find((x) => x.id === str(e.info.scheme_id));
    if (!k) throw new SiProjectError(`The scheme page this structure belonged to no longer exists. Its files are still in the Trash folder (${folder}).`);
    const box: Json = isObj(e.info.box) ? structuredClone(e.info.box) : {};
    box.id = newId('b');
    delete box.picture; delete box.structure;
    const files = isObj(e.info.files) ? e.info.files : {}, moves: [string, string][] = [];
    const move = async (from: string, to: string): Promise<void> => { await p.folder.move(from, to); moves.push([from, to]); };
    // (one that can't be moved: those before it go back)
    await orBack(p, moves, async () => { for (const key of ['picture', 'structure'] as const) {
      const name = files[key];
      if (!safeName(name) || !(await p.folder.exists(join(folder, name)))) continue;
      const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
      let pick = `${box.id}${ext}`;
      for (let n = 2; await p.folder.exists(join(k.folder, 'editor', pick)); n++) pick = `${box.id} (${n})${ext}`;
      await move(join(folder, name), join(k.folder, 'editor', pick));
      box[key] = `editor/${pick}`;
      if (key === 'picture') {
        const stem = name.slice(0, name.lastIndexOf('.'));
        for (const o of ['.emf', '.pdf', '.cdxml']) if (o !== ext && (await p.folder.exists(join(folder, stem + o)))) await move(join(folder, stem + o), join(k.folder, 'editor', pick.slice(0, -ext.length) + o)).catch(() => {});
      }
    } });
    const ed = editorData(k);
    const where = str(e.info.where) || START, steps = [...ed.steps];
    if (where === START) ed.starting.push(box);
    else {
      const st = findStep(k, where);
      if (st) st.products.push(box);
      else {
        if (!ed.steps.length) ed.steps.push({ id: newId('st'), top: '', bottom: '', products: [] });
        ed.steps[ed.steps.length - 1].products.push(box);
      }
    }
    // (not saved: not in the scheme shown either, to go in with its next change)
    await orBack(p, moves, () => savedOr(p, k, () => {
      for (const l of [ed.starting, ...ed.steps.map((st) => st.products)]) if (l.includes(box)) l.splice(l.indexOf(box), 1);
      if (ed.steps.length > steps.length && !steps.length && !ed.steps[0].products.length) ed.steps.pop();
    }));
    return `Restored a structure of the scheme “${str(k.data.name)}”.`;
  },
};

/** A file's entry put at the end of a compound's list of them. */
function listed(c: SiCompound, key: string, entry: Json): void {
  const values = valuesOf(c), list = values[key];
  if (Array.isArray(list)) list.push(entry); else values[key] = [entry];
}

/** A section's file as it is now (null: it can't be read). */
const savedSection = async (p: SiProject, s: SiSection): Promise<unknown> => p.folder.readText(join(s.folder, SECTION_FILE)).then((t) => (t ? parsePyJson(t) : null)).catch(() => null);

/** The IDs that figures and tables of the project have: those placed in its texts, and those listed, also in General Information (not of `but`). */
async function idsUsed(p: SiProject, but: SiSection | null = null): Promise<Set<string>> {
  const out = new Set<string>();
  const front = await p.folder.readText('front/front.json').then((t) => (t ? parsePyJson(t) : null)).catch(() => null);
  // (as they are in the files too: another program may have added one)
  const saved = await Promise.all(p.sections.filter((x) => x !== but).map((x) => savedSection(p, x)));
  for (const data of [...p.sections.filter((x) => x !== but).map((x) => x.data), ...saved, front]) if (isObj(data) && isObj(data.figures)) for (const k of Object.keys(data.figures)) out.add(k);
  for (const read of [...p.sections.map((x) => () => p.readSectionText(x)), () => p.readFrontText('general')]) {
    for (const m of ((await read().catch(() => '')).match(/!\s?(?:figure|table)\s{0,5}\{[^{}\n]*\}/gi) ?? [])) out.add(m.slice(m.indexOf('{') + 1, -1).trim());
  }
  return out;
}

/** A figure or table goes back at the end of its section's text (under its own ID when that is free). */
async function restoreObject(p: SiProject, e: TrashEntry, folder: string, item: string, kind: 'figure' | 'table'): Promise<string> {
  const s = p.sections.find((x) => x.id === str(e.info.owner));
  if (!s) throw new SiProjectError(`Cannot restore this ${kind} to “${str(e.info.owner_name) || '?'}” (it may have been deleted or belong to the General Information text block). The file remains in the Trash folder (${folder}) and can be moved back manually.`);
  // (as its section's file lists it now, where that can be read: another program may have taken it out, or given it another picture)
  const file = kind === 'figure' ? await savedSection(p, s) : null, figures = isObj(file) ? file.figures : s.data.figures;
  const kept = kind === 'figure' && isObj(figures) && Object.hasOwn(figures, str(e.info.object_id)) ? figures[str(e.info.object_id)] : null;
  const shown = isObj(kept) ? str(kept.file) : '', there = !!shown && (await p.folder.exists(join(s.folder, shown)));
  const here = await p.folder.exists(join(folder, item)), images = shown.slice(0, shown.lastIndexOf('/') + 1);
  // (the figure came back when it could not be deleted, and only its picture, its drawing or its original stayed here: put back under its own name)
  const lost = here && !there && shown === images + item && !/(?:^|\/)\.{0,2}\//.test(images), text = here ? await p.readSectionText(s) : '';
  const own = lost && parseMarkup(text).some((q) => q.figure === e.info.object_id);
  // (or its line in the text could not be put back either: it goes in again, under the ID its mentions and its place in the layout are by)
  const again = lost && !own && /^[^\s{}](?:[^{}\r\n]*[^\s{}])?$/.test(str(e.info.object_id)) && !(await idsUsed(p, s)).has(str(e.info.object_id));
  const align = str(e.info.align), body = trimEndNewlines(text);
  const withLine = (id: string): string => `${body ? body + '\n' : ''}${align === 'left' || align === 'right' ? `!align{${align}} ` : ''}!${kind}{${id}}`;
  if (!here || own || again) {
    const beside = new Set([...(lost ? [item] : []), ...names(e.info, 'companions'), ...names(e.info, 'edited_files')]), moves: [string, string][] = [];
    if (there || lost) for (const n of beside) if (await p.folder.exists(join(folder, n))) moves.push([join(folder, n), join(s.folder, images + n)]);
    if (!moves.length) throw new SiProjectError('This Trash item is empty: there is nothing to restore.');
    for (const [, to] of moves) if (await p.folder.exists(to)) throw new SiProjectError(`Can't restore: ${to} is already there.`);
    const done: [string, string][] = [];
    await orBack(p, done, async () => { for (const move of moves) { await p.folder.move(...move); done.push(move); }
      // (an older project's caption, which stood on its line in the text: kept with the figure now)
      const caption = str(e.info.caption);
      const id = str(e.info.object_id), path = join(s.folder, SECTION_FILE), lead = leadMarkerKept(caption), had = await p.folder.readBytes(path);
      const captioned = again && !!caption && storedCaption(kept) === null;
      if (captioned) await p.setFigureEntry(s, id, (now) => Object.assign(now ?? {}, { [CAPTION_KEY]: lead }));
      try { if (again) await p.writeSectionText(s, withLine(id), [text]); } catch (err) {
        // (the caption is off the figure again: the next try, or its line when it is put back by hand, brings it)
        if (captioned && (await p.objectCaption(s, 'figure', id)) === lead && (await p.savedQuietly(path, () => p.setFigureEntry(s, id, (now) => { if (now?.[CAPTION_KEY] === lead) delete now[CAPTION_KEY]; return now ?? {}; })))) await p.tookOff(path, had);
        throw err;
      }
    });
    return again ? `Restored the figure at the end of “${s.name}”.` : `Restored the files of the figure in “${s.name}”.`;
  }
  const used = await idsUsed(p);
  let id = str(e.info.object_id);
  const lines = text.split('\n');
  const inText = !!id && lines.some((l) => { const [q] = parseMarkup(l); return (kind === 'table' ? q?.table : q?.figure) === id; });
  // (a figure listed there whose picture is missing, or still syncing, is another one's: it isn't written over)
  const hasFile = kind === 'figure' ? !!kept : !!id && (await p.folder.exists(await tableFile(p.folder, s.folder, id)));
  const refill = inText && !hasFile;
  // (nor one whose table's file is there, though no text shows it: it would be written over)
  if (!refill && (!id || used.has(id) || hasFile)) id = newId(kind === 'figure' ? 'f' : 't');
  const restored = [item], made: Made = [];
  const withIt = withLine(id);
  let entry: Json | null = null;
  const content = join(s.folder, TEXT_CONTENT_FILE), raw = await p.folder.readBytes(content);
  // (nothing of it stays in the section when it can't all be saved: the next try would add it again. The Trash keeps its files until then)
  try {
    if (kind === 'figure') {
      const ext = item.slice(item.lastIndexOf('.'));
      const stem = item.slice(0, item.length - ext.length);
      const others: Record<string, Uint8Array> = {};
      // (a cropped or rotated picture: shown so again; an older project's edited copy has its original put back beside it)
      const edited = new Set(names(e.info, 'edited_files'));
      for (const o of names(e.info, 'companions')) { if (edited.has(o)) continue; const b = await p.folder.readBytes(join(folder, o)); if (b) { others[o.slice(o.lastIndexOf('.') + 1)] = b; restored.push(o); } }
      const bytes = await p.folder.readBytes(join(folder, item));
      if (!bytes) throw new SiProjectError(`The picture ${item} in the Trash folder could not be read, so nothing was restored. Try again when no other program is using it.`);
      const path = await p.addSectionPicture(s, stem + ext, bytes, others, made);
      let editRec: Record<string, unknown> | null = null;
      const orig = str(e.info.edited_original);
      if (orig && edited.has(orig) && isObj(e.info.edited)) {
        const bytes = await p.folder.readBytes(join(folder, orig));
        if (bytes) {
          restored.push(orig);
          const ost = orig.replace(/\.[^.]+$/, '');
          const oothers: Record<string, Uint8Array> = {};
          for (const o of edited) if (o !== orig && o.startsWith(ost + '.')) { const b = await p.folder.readBytes(join(folder, o)); if (b) { oothers[o.slice(o.lastIndexOf('.') + 1)] = b; restored.push(o); } }
          const opath = await p.addSectionPicture(s, orig, bytes, oothers, made);
          editRec = { ...e.info.edited, original: opath, copy: path };
        }
      } else if (!orig && isObj(e.info.edited)) editRec = { ...e.info.edited, original: path };
      entry = { file: path, ...(str(e.info.label) ? { label: str(e.info.label) } : {}), ...(e.info.width ? { width: e.info.width } : {}), ...(editRec ? { chemweave_picture: editRec } : {}), ...(str(e.info.caption) ? { [CAPTION_KEY]: leadMarkerKept(str(e.info.caption)) } : {}) };
    } else {
      const table = withOwnIds(await readTrashedJson(p, join(folder, item)));
      table.id = id;
      // (an older project's caption, on its line in the text when it was deleted: kept with the table now)
      if (storedCaption(table) === null && str(e.info.caption)) table[CAPTION_KEY] = leadMarkerKept(str(e.info.caption));
      await p.writeMadeTable(s, table, made);
    }
    // (not over what another program wrote in it while the files were copied)
    if (!refill) await p.writeSectionText(s, withIt, [text]);
    if (entry) await p.setFigureEntry(s, id, entry);
  } catch (err) {
    if (!refill && (await p.readSectionText(s).catch(() => null)) === withIt) await (raw ? p.folder.writeBytes(content, raw) : p.writeSectionText(s, text)).catch(() => {});
    await p.removeMade(made);
    throw err;
  }
  await dropRestoredTrash(p, folder, restored);
  if (refill) return `Restored the ${kind} in “${s.name}”.`;
  return `Restored the ${kind} at the end of “${s.name}”.`;
}

/** Compounds a section held (to say what deleting it takes with it). */
export function compoundsUnder(p: SiProject, sectionId: string): number {
  const s = p.sections.find((x) => x.id === sectionId);
  return s ? p.subtree(s).reduce((n, x) => n + (x.type === 'data' ? compoundsOf(x).length : 0), 0) : 0;
}
