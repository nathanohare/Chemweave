// Editing a scheme page's reaction scheme (SI Assistant's scheme editor, SPEC §13n.4), in the
// same scheme.json SI Assistant reads and writes:
//
//   "editor": {"starting": [box…], "steps": [{"id", "top", "bottom", "top_align"?, "bottom_align"?,
//              "products": [box…]}], "inline": {"s-…": {"structure": "editor/s-….mol", …}},
//              "layout": {…its own settings, only those that differ from the project's}}
//   box = {"id": "b-…", "compound"?: "c-…" (a compound page of the scheme: its structure is the
//          compound's), "structure"?: "editor/b-….mol", "picture"?: …, "label"?: "S1" or "@{c-…}",
//          "label_dx"/"label_dy" (pt), "yield"?: typed (absent = the compound's)}
//
// A box's structure drawn here is kept as a MOL file (SI Assistant draws it the same way); a
// picture pasted in SI Assistant is left as it is until a structure is drawn over it, when it
// goes to the Trash. Removed boxes go to the Trash as SI Assistant's "scheme_box" items, which
// it restores into their step. The scheme's compounds are kept in the order of their boxes.

import { bareName, ChangedOutsideError, isFileName, SCHEME_FILE, type Json, type SiCompound, type SiProject, type SiScheme, valuesOf } from './project';

const valuesOfCompound = (c: SiCompound): Json => (isObj(c.data.values) ? c.data.values : (c.data.values = {}));
import { newId } from './ids';
import { cloneJson } from './pyjson';
import { parseMarkup, STRUCT } from './markup';
import { SCHEME_DEFAULTS, schemeLayout, type SchemeLayout } from './scheme-draw';
import { pushAll } from '../io/min-max';

export const START = 'start';
const FILES_DIR = 'editor';
/** SI Assistant's own built-in size of structures in the conditions (Chemweave's is 70 %). */
const SI_ASSISTANT_COND_PCT = 60;

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'string' ? v : String(v));
const join = (...parts: string[]): string => parts.filter(Boolean).join('/');

export interface Step { id: string; top: string; bottom: string; top_align?: string; bottom_align?: string; products: Json[] }

/** The editor's part of scheme.json, made (empty) when there is none and tidied as SI Assistant tidies it. */
export function editorData(k: SiScheme): { starting: Json[]; steps: Step[]; inline: Json; layout?: Json } & Json {
  let d = k.data.editor;
  if (!isObj(d)) d = k.data.editor = {};
  const data = d as Json;
  if (!Array.isArray(data.starting)) data.starting = [];
  if (!Array.isArray(data.steps)) data.steps = [];
  if (!isObj(data.inline)) data.inline = {};
  const box = (b: unknown): boolean => {
    if (!isObj(b)) return false;
    if (typeof b.id !== 'string' || !b.id) b.id = newId('b');
    for (const key of ['label', 'yield']) if (key in b && typeof b[key] !== 'string') b[key] = text(b[key]);
    for (const key of ['picture', 'structure', 'compound']) if (key in b && typeof b[key] !== 'string') delete b[key];
    return true;
  };
  const starting = data.starting as unknown[];
  starting.splice(0, starting.length, ...starting.filter(box));
  const steps = (data.steps as unknown[]).filter(isObj);
  for (const st of steps) {
    if (typeof st.id !== 'string' || !st.id) st.id = newId('st');
    if (Array.isArray(st.products)) { const ps = st.products as unknown[]; ps.splice(0, ps.length, ...ps.filter(box)); } else st.products = [];
    st.top = text(st.top);
    st.bottom = text(st.bottom);
  }
  (data.steps as unknown[]).splice(0, (data.steps as unknown[]).length, ...steps);
  return data as ReturnType<typeof editorData>;
}

/** Every box, left to right: [box, where] (where is START or its step's id). */
export function allBoxes(k: SiScheme): [Json, string][] {
  const d = editorData(k);
  return [...d.starting.map((b): [Json, string] => [b, START]), ...d.steps.flatMap((st) => st.products.map((b): [Json, string] => [b, st.id]))];
}

export function findBox(k: SiScheme, id: string): { box: Json; list: Json[]; where: string } | null {
  const d = editorData(k);
  const i = d.starting.findIndex((b) => b.id === id);
  if (i >= 0) return { box: d.starting[i], list: d.starting, where: START };
  for (const st of d.steps) {
    const j = st.products.findIndex((b) => b.id === id);
    if (j >= 0) return { box: st.products[j], list: st.products, where: st.id };
  }
  return null;
}

export function findStep(k: SiScheme, id: string): Step | null { return editorData(k).steps.find((s) => s.id === id) ?? null; }

/** The compound page a box shows (one of the scheme's), or null. */
export function boxCompound(k: SiScheme, box: Json): SiCompound | null {
  const cid = text(box.compound);
  return cid ? k.children.find((c) => c.id === cid) ?? null : null;
}

/** A box's structure as a MOL file ('' for none): its compound's, else its own. */
export async function boxMol(p: SiProject, k: SiScheme, box: Json): Promise<string> {
  const c = boxCompound(k, box);
  if (c) return p.hasStructure(c) ? p.readStructure(c) : '';
  const rel = text(box.structure);
  return rel ? (await p.folder.readText(join(k.folder, rel))) ?? '' : '';
}

/** A structure in the conditions as a MOL file ('' when it has none, e.g. only a pasted picture). */
export async function inlineMol(p: SiProject, k: SiScheme, sid: string): Promise<string> {
  const e = editorData(k).inline[sid];
  const rel = isObj(e) ? text(e.structure) : '';
  return rel ? (await p.folder.readText(join(k.folder, rel))) ?? '' : '';
}

/** The structures (@struct{s-…}) in a conditions text, in order. */
export function inlineIds(markup: string): string[] {
  return parseMarkup(markup).flatMap((para) => para.runs.filter((r) => r.ref?.startsWith(STRUCT)).map((r) => r.ref!.slice(STRUCT.length)));
}

/** The scheme's compounds in the order of their boxes (compounds without a box after them). */
export function syncChildren(k: SiScheme): void {
  const order = allBoxes(k).map(([b]) => text(b.compound)).filter((id) => id && k.children.some((c) => c.id === id));
  const linked = order.map((id) => k.children.find((c) => c.id === id)!);
  k.children.splice(0, k.children.length, ...linked, ...k.children.filter((c) => !order.includes(c.id)));
}

// ---------------------------------------------------------------- changes

export async function addBox(p: SiProject, k: SiScheme, where: string, index?: number): Promise<Json> {
  const list = where === START ? editorData(k).starting : findStep(k, where)?.products;
  if (!list) throw new Error('That step is no longer in the scheme.');
  const box: Json = { id: newId('b') };
  list.splice(index === undefined ? list.length : Math.max(0, Math.min(index, list.length)), 0, box);
  await savedOr(p, k, () => { if (list.includes(box)) list.splice(list.indexOf(box), 1); });
  return box;
}

/** A new step (an arrow with empty conditions and one empty product) at the end, or at `index`. */
export async function addStep(p: SiProject, k: SiScheme, index?: number): Promise<Step> {
  const steps = editorData(k).steps;
  const st: Step = { id: newId('st'), top: '', bottom: '', products: [{ id: newId('b') }] };
  steps.splice(index === undefined ? steps.length : Math.max(0, Math.min(index, steps.length)), 0, st);
  await savedOr(p, k, () => { if (steps.includes(st)) steps.splice(steps.indexOf(st), 1); });
  return st;
}

/** Two boxes or steps changed places, and the scheme's compounds with them; back again when that can't be saved. */
async function swapped<T>(p: SiProject, k: SiScheme, list: T[], i: number, j: number): Promise<void> {
  const [a, b] = [list[i], list[j]], swap = (): void => { [list[i], list[j]] = [list[j], list[i]]; syncChildren(k); };
  swap();
  // (another program can have put a box or step in before them meanwhile: they are found where they are now)
  await savedOr(p, k, () => {
    const [x, y] = [list.indexOf(a), list.indexOf(b)];
    if (x >= 0 && y >= 0 && (y < x) === (i < j)) { [list[x], list[y]] = [b, a]; syncChildren(k); }
  });
}

/** Move a box left (-1) or right (+1) among its neighbours; false when it can't go further. */
export async function moveBox(p: SiProject, k: SiScheme, id: string, delta: number): Promise<boolean> {
  const f = findBox(k, id);
  if (!f) return false;
  const i = f.list.indexOf(f.box), j = i + delta;
  if (j < 0 || j >= f.list.length) return false;
  await swapped(p, k, f.list, i, j);
  return true;
}

/** Move a step left (-1) or right (+1). */
export async function moveStep(p: SiProject, k: SiScheme, id: string, delta: number): Promise<boolean> {
  const steps = editorData(k).steps;
  const i = steps.findIndex((s) => s.id === id), j = i + delta;
  if (i < 0 || j < 0 || j >= steps.length) return false;
  await swapped(p, k, steps, i, j);
  return true;
}

/** The box's own files that are in the folder: picture (and its pasted original beside it), structure. */
async function ownFiles(p: SiProject, k: SiScheme, box: Json): Promise<{ picture: string[]; structure: string[] }> {
  const out = { picture: [] as string[], structure: [] as string[] };
  // (never a folder or scheme.json itself, which a hand-edited or damaged box can name)
  const named = (rel: string): string => (isFileName(rel) && bareName(rel.trim().toLowerCase()) !== SCHEME_FILE ? rel : '');
  const pic = named(text(box.picture));
  if (pic && (await p.folder.exists(join(k.folder, pic)))) {
    out.picture.push(join(k.folder, pic));
    const stem = join(k.folder, pic).replace(/\.[^./]+$/, '');
    for (const ext of ['.emf', '.cdxml', '.pdf']) {
      const o = stem + ext;
      if (o !== join(k.folder, pic) && (await p.folder.exists(o))) out.picture.push(o);
    }
  }
  const st = named(text(box.structure));
  if (st && (await p.folder.exists(join(k.folder, st)))) out.structure.push(join(k.folder, st));
  return out;
}

const PICTURE_KEYS = ['picture_source', 'image_bond_pt', 'image_bond_override'];

/**
 * Files a box no longer shows (a picture drawn over, or its own files from before it showed a
 * compound) go to the Trash, never deleted: as a "scheme_box" item, which either program puts
 * back as a box of its own in the same step, so the old structure can be had again.
 */
async function trashSuperseded(p: SiProject, k: SiScheme, box: Json, own: { picture: string[]; structure: string[] }): Promise<string | null> {
  const files = [...own.picture, ...own.structure];
  if (!files.length) return null;
  const base = (f: string): string => f.slice(f.lastIndexOf('/') + 1);
  const kept: Json = {};
  const old: Json = { id: text(box.id) };
  if (own.picture.length) {
    kept.picture = base(own.picture[0]);
    old.picture = text(box.picture);
    for (const key of PICTURE_KEYS) if (key in box) old[key] = box[key];
  }
  if (own.structure.length) { kept.structure = base(own.structure[0]); old.structure = text(box.structure); }
  const where = findBox(k, text(box.id))?.where ?? START;
  return p.trashFiles(files, 'scheme_box', `earlier structure from scheme “${text(k.data.name)}”`, { scheme_id: k.id, scheme_name: text(k.data.name), where, box: old, files: kept });
}

/**
 * Take a box out of the scheme: its own files go to the Trash (one item SI Assistant restores into
 * its step), once the scheme is saved without it; a compound it showed stays a compound of the page.
 * With `after`, nothing is saved: the files are left for the caller to trash once it has saved.
 */
export async function removeBox(p: SiProject, k: SiScheme, id: string, after?: (() => Promise<void>)[]): Promise<void> {
  const f = findBox(k, id);
  if (!f) return;
  const own = await ownFiles(p, k, f.box);
  const files = [...own.picture, ...own.structure];
  const later = after ?? [];
  if (files.length) {
    const kept: Json = {};
    if (own.picture.length) kept.picture = own.picture[0].slice(own.picture[0].lastIndexOf('/') + 1);
    if (own.structure.length) kept.structure = own.structure[0].slice(own.structure[0].lastIndexOf('/') + 1);
    const box = Object.fromEntries(Object.entries(f.box).filter(([key]) => key !== 'compound'));
    const where = f.where;
    later.push(async () => { await p.trashFiles(files, 'scheme_box', `structure from scheme “${text(k.data.name)}”`, { scheme_id: k.id, scheme_name: text(k.data.name), where, box, files: kept }); });
  }
  const before = after ? null : cloneJson(k.data.editor);
  f.list.splice(f.list.indexOf(f.box), 1);
  syncChildren(k);
  if (after) return;
  await saveOrPutBack(p, k, before);
  await runAfter(p, later);
}

/** Save the scheme page; when it can't be, its boxes are put back as they were (`before`) and the error given. */
async function saveOrPutBack(p: SiProject, k: SiScheme, before: unknown): Promise<void> {
  try {
    await p.saveScheme(k);
  } catch (e) {
    // (refused over another program's change: what is in memory is that program's now)
    if (!(e instanceof ChangedOutsideError)) k.data.editor = before as Json;
    syncChildren(k);
    throw e;
  }
}

/** Take a step (its arrow, conditions and products) out of the scheme: its boxes' files go to the Trash once it is saved. */
export async function removeStep(p: SiProject, k: SiScheme, id: string): Promise<void> {
  const st = findStep(k, id);
  if (!st) return;
  const before = cloneJson(k.data.editor);
  const after: (() => Promise<void>)[] = [];
  for (const b of [...st.products]) await removeBox(p, k, text(b.id), after);
  const steps = editorData(k).steps;
  steps.splice(steps.indexOf(st), 1);
  await saveOrPutBack(p, k, before);
  await runAfter(p, after);
}

/** A free name in the scheme's editor/ folder for `stem` with `ext`, clear of pictures of the same name. */
async function freePath(p: SiProject, k: SiScheme, stem: string, ext: string): Promise<string> {
  for (let n = 1; ; n++) {
    const name = n === 1 ? stem : `${stem} (${n})`;
    const taken = await Promise.all([ext, '.svg', '.png', '.jpg', '.emf', '.pdf', '.cdxml'].map((e) => p.folder.exists(join(k.folder, FILES_DIR, name + e))));
    if (!taken.some(Boolean)) return `${FILES_DIR}/${name}${ext}`;
  }
}

/**
 * A structure drawn for a box (a MOL file). A box showing a compound changes the compound's
 * structure (one source of truth); otherwise the box's own structure is written, and a picture
 * pasted for it in SI Assistant goes to the Trash (it no longer matches). With `was`, the
 * structure as it was opened, one another program changed since is not written over.
 */
export async function setBoxStructure(p: SiProject, k: SiScheme, id: string, molblock: string, was?: string): Promise<void> {
  const f = findBox(k, id);
  if (!f) return;
  const c = boxCompound(k, f.box);
  if (c) { await p.setStructure(c, molblock, was); return; }
  const own = await ownFiles(p, k, f.box);
  // (the structure is written first: when it can't be, the box keeps its picture, on disk and here)
  const rel = own.structure.length ? text(f.box.structure) : await freePath(p, k, text(f.box.id), '.mol');
  const shownAt = text(f.box.structure);
  if (was !== undefined && shownAt) p.checkStructure(join(k.folder, shownAt), own.structure.length ? await p.folder.readText(join(k.folder, shownAt)) : null, molblock, was);
  const had = { ...f.box }, earlier = await earlierFile(p, join(k.folder, rel), molblock);
  let entry: string | null = null;
  await p.folder.writeText(join(k.folder, rel), stored(molblock));
  try {
    entry = await trashSuperseded(p, k, f.box, { picture: own.picture, structure: [] });
  } catch (e) {
    // (the picture couldn't go to the Trash: the box keeps it, and the MOL file made for it now becomes
    // its structure, so no file is left that nothing names; drawing again writes over that file)
    if (!own.structure.length) { f.box.structure = rel; await p.saveScheme(k).catch((err: unknown) => { if (err instanceof ChangedOutsideError) p.asking(err); }); }
    throw e;
  }
  for (const key of ['picture', ...PICTURE_KEYS]) delete f.box[key];
  f.box.structure = rel;
  // (not saved: the box has its picture or its earlier drawing again, here and in the folder)
  await savedOr(p, k, () => {
    for (const key of ['structure', 'picture', ...PICTURE_KEYS]) if (key in had) f.box[key] = had[key]; else delete f.box[key];
  }, async (e) => {
    if (entry && own.picture.length) await p.untrashOrSay(entry, own.picture[0], own.picture.slice(1), e);
    await earlier();
  });
  p.structureSaved(join(k.folder, rel));
}

/** A MOL file's text as it is stored: with a line end. */
const stored = (molblock: string): string => (molblock.endsWith('\n') ? molblock : `${molblock}\n`);

/** What puts a MOL file about to be written over with `next` back as it was, or removes it when it was not there; one that another program wrote since stays. */
async function earlierFile(p: SiProject, path: string, next: string): Promise<() => Promise<void>> {
  const had = (await p.folder.exists(path)) ? await p.folder.readText(path) : null;
  return async () => {
    try { if ((await p.folder.readText(path)) === stored(next)) await (had === null ? p.folder.remove(path) : p.folder.writeText(path, had)); } catch { /* (the reason was said already) */ }
  };
}

/** Save the scheme; when that fails, what was changed is put back (`back`), so typing it again is a change to save, and so are the files changed with it (`files`). */
export async function savedOr(p: SiProject, k: SiScheme, back: () => void, files?: (e: unknown) => Promise<void>): Promise<void> {
  try { await p.saveScheme(k); } catch (e) {
    // (refused over another program's change: what is in memory is that program's now)
    if (!(e instanceof ChangedOutsideError)) back();
    await files?.(e);
    throw e;
  }
}

/** A box's ID label (typed, or a mention "@{c-…}"), its yield (null: automatic) or the label's offset (pt). */
export async function setBoxValues(p: SiProject, k: SiScheme, id: string, change: { label?: string; yield?: string | null; label_dx?: number; label_dy?: number }): Promise<void> {
  const f = findBox(k, id);
  if (!f) return;
  const was = { ...f.box };
  if (change.label !== undefined) { if (change.label.trim()) f.box.label = change.label.trim(); else delete f.box.label; }
  if (change.yield !== undefined) { if (change.yield === null) delete f.box.yield; else f.box.yield = change.yield.trim(); }
  for (const key of ['label_dx', 'label_dy'] as const) {
    const v = change[key];
    if (v === undefined) continue;
    const n = Math.max(-200, Math.min(200, Math.round(v * 10) / 10));
    if (n) f.box[key] = n; else delete f.box[key];
  }
  const now = { ...f.box };
  await savedOr(p, k, () => {
    // (only what this change set, and nothing changed again since)
    for (const key of ['label', 'yield', 'label_dx', 'label_dy']) if (now[key] !== was[key] && f.box[key] === now[key]) { if (key in was) f.box[key] = was[key]; else delete f.box[key]; }
  });
}

/** Give a scheme its name in the tree ('' = "Scheme"). */
export async function renameScheme(p: SiProject, k: SiScheme, typed: string): Promise<void> {
  const was = k.data.name, name = typed.trim() || 'Scheme';
  k.data.name = name;
  await savedOr(p, k, () => { if (k.data.name === name) k.data.name = was; });
}

/** The conditions above ('top') or under ('bottom') a step's arrow (SI markup). */
export async function setConditions(p: SiProject, k: SiScheme, stepId: string, which: 'top' | 'bottom', markup: string): Promise<void> {
  const st = findStep(k, stepId);
  if (!st || st[which] === markup) return;
  const was = st[which];
  st[which] = markup;
  await savedOr(p, k, () => { if (st[which] === markup) st[which] = was; });
}

/** A step's own alignment of its conditions ('' = the scheme's Layout). */
export async function setConditionsAlign(p: SiProject, k: SiScheme, stepId: string, which: 'top' | 'bottom', align: '' | 'left' | 'center' | 'right'): Promise<void> {
  const st = findStep(k, stepId);
  if (!st) return;
  const key = `${which}_align` as const;
  const was = st[key], now = align || undefined;
  if (now) st[key] = now; else delete st[key];
  await savedOr(p, k, () => { if (st[key] === now) { if (was) st[key] = was; else delete st[key]; } });
}

/**
 * A structure for the conditions (a MOL file), put in with the conditions that show it: both are
 * saved at once, so another program's change to the conditions refuses both. `textWith`: the
 * conditions with the structure `sid` in them (@struct{s-…}). When it can't be saved the structure
 * and its file go again, unless `kept` says that text typed meanwhile, saved later, shows it. Its id.
 */
export async function insertInlineStructure(p: SiProject, k: SiScheme, stepId: string, which: 'top' | 'bottom', molblock: string, textWith: (sid: string) => string, kept: () => boolean = () => false): Promise<string> {
  const sid = newId('s'), rel = await freePath(p, k, sid, '.mol');
  await p.folder.writeText(join(k.folder, rel), stored(molblock));
  try {
    const st = findStep(k, stepId);
    if (!st) throw new Error('its arrow is no longer in the scheme.');
    const was = st[which], markup = textWith(sid);
    editorData(k).inline[sid] = { structure: rel };
    st[which] = markup;
    await savedOr(p, k, () => { if (st[which] === markup) st[which] = was; });
    return sid;
  } catch (e) {
    if (!kept()) {
      delete editorData(k).inline[sid];
      await p.folder.remove(join(k.folder, rel)).catch(() => {});
      if (!kept()) throw e;
      // (typed while the file was taken off: the text shows it after all)
      await p.folder.writeText(join(k.folder, rel), stored(molblock)).catch(() => {});
    }
    editorData(k).inline[sid] = { structure: rel };
    throw e;
  }
}

/** A structure in the conditions drawn again (a MOL file). */
export async function setInlineStructure(p: SiProject, k: SiScheme, sid: string, molblock: string): Promise<void> {
  const inl = editorData(k).inline;
  const had = isObj(inl[sid]), e = had ? (inl[sid] as Json) : {};
  const was = text(e.structure), rel = was || (await freePath(p, k, sid, '.mol')), earlier = await earlierFile(p, join(k.folder, rel), molblock);
  await p.folder.writeText(join(k.folder, rel), stored(molblock));
  e.structure = rel;
  inl[sid] = e;
  await savedOr(p, k, () => { if (!had) delete inl[sid]; else if (!was) delete e.structure; }, earlier);
}

/** A box shows one of the scheme's compound pages (which has no box yet). */
export async function linkCompound(p: SiProject, k: SiScheme, id: string, compoundId: string): Promise<void> {
  const f = findBox(k, id);
  const c = k.children.find((x) => x.id === compoundId);
  if (!f || !c) return;
  if (allBoxes(k).some(([b]) => b.compound === compoundId)) throw new Error('That compound is already shown by another box.');
  // a compound with no structure takes the box's
  const mol = p.hasStructure(c) ? '' : await ownMol(p, k, f.box);
  // (the structure first: a scheme never shows a compound whose structure is not there; a link that can't be saved leaves the compound as it was)
  const undrawn = mol ? await drawnFirst(p, c, mol) : undefined;
  // (one that another program took off the scheme's list is on it again)
  const unlist = p.listAgain(k.children, compoundId), hide = showCompound(k, f.box, compoundId);
  await savedOr(p, k, () => { hide(); unlist(); }, undrawn);
}

/** Gives a compound without one its structure, and what takes it out again; one that can't be saved is taken out at once. */
async function drawnFirst(p: SiProject, c: SiCompound, mol: string): Promise<() => Promise<void>> {
  const values = valuesOf(c), was = isObj(values.structure) ? { ...(values.structure as Json) } : undefined;
  const out = async (save = true): Promise<void> => { await p.dropStructure(c, was, save).catch(() => { /* (the reason was said already) */ }); };
  // (refused, its file was not saved: nor is it now, which would replace what another program has there)
  try { await p.setStructure(c, mol); } catch (e) { await out(false); throw e; }
  return () => out();
}

/** The structure of a box's own as a MOL file ('' for none). */
async function ownMol(p: SiProject, k: SiScheme, box: Json): Promise<string> {
  const own = text(box.structure);
  return own ? (await p.folder.readText(join(k.folder, own))) ?? '' : '';
}

/** A box given its compound, whose ID is its label then; what puts it, and the order of the scheme's compounds, back as they were. */
function showCompound(k: SiScheme, box: Json, id: string): () => void {
  const was = { ...box }, order = [...k.children];
  box.compound = id;
  delete box.label;
  syncChildren(k);
  return () => {
    for (const key of ['compound', 'label']) if (key in was) box[key] = was[key]; else delete box[key];
    k.children.length = 0;
    pushAll(k.children, order);
  };
}

/** A box becomes a compound: a new compound page of the scheme (an ID, a data page) takes its structure. */
export async function markAsCompound(p: SiProject, k: SiScheme, id: string, name = ''): Promise<SiCompound | null> {
  const f = findBox(k, id);
  if (!f) return null;
  const linked = boxCompound(k, f.box);
  if (linked) return linked;
  let at = 0;
  for (const [b] of allBoxes(k)) { if (b.id === id) break; if (boxCompound(k, b)) at++; }
  // (saved at once: when it can't be, no page without its box is left)
  return p.addSchemeCompound(k, at, name, await ownMol(p, k, f.box), (c) => showCompound(k, f.box, c.id));
}

/** A box stops showing its compound (the compound page stays; the box keeps a copy of its structure and picture). */
export async function unlinkBox(p: SiProject, k: SiScheme, id: string): Promise<void> {
  const f = findBox(k, id);
  const c = f ? boxCompound(k, f.box) : null;
  if (!f || !c) return;
  // (the box's own files from before go to the Trash only once the scheme is saved without them;
  // when it can't be, the box shows the compound again, its copies put aside)
  const before = cloneJson(k.data.editor);
  const after: (() => Promise<void>)[] = [];
  const copies = await takeCompoundFiles(p, k, f.box, c, after);
  syncChildren(k);
  try {
    await p.saveScheme(k);
  } catch (e) {
    if (!(e instanceof ChangedOutsideError)) k.data.editor = before;
    syncChildren(k);
    for (const x of copies) await p.setAside(x).catch(() => {});
    throw e;
  }
  await runAfter(p, after);
}

/** Send what `takeCompoundFiles` left for later to the Trash (a file that can't go stays in the scheme's folder, unused: said, SiProject.leftUndone). */
export async function runAfter(p: SiProject, after: (() => Promise<void>)[]): Promise<void> {
  let left = 0;
  for (const f of after) await f().catch(() => { left++; });
  if (left) p.leftUndone.push(`The change was made, but the old files of ${left === 1 ? 'one structure' : `${left} structures`} of the scheme could not be moved to the Trash. They stay in the scheme’s folder (editor), unused. A file is probably open in another program or being synced.`);
}

const PICTURE_ORIGINALS = ['.emf', '.pdf', '.cdxml'];

/**
 * A copy of the compound's structure and picture becomes the box's own, and the box no longer
 * shows the compound (the scheme still shows the same structure). The box's own files from
 * before go to the Trash (they were hidden while it showed the compound). Gives the files written.
 */
export async function takeCompoundFiles(p: SiProject, k: SiScheme, box: Json, c: SiCompound, after?: (() => Promise<void>)[]): Promise<string[]> {
  const written: string[] = [];
  const old = await ownFiles(p, k, box);
  const id = text(box.id) || 'box';
  const next: Json = {};
  if (p.hasStructure(c)) {
    const rel = await freePath(p, k, id, '.mol');
    await p.folder.writeText(join(k.folder, rel), await p.readStructure(c));
    written.push(join(k.folder, rel));
    next.structure = rel;
  }
  const v = valuesOfCompound(c).structure;
  const pic = isObj(v) ? text(v.image_override) : '';
  const bytes = pic ? await p.folder.readBytes(join(c.folder, pic)) : null;
  if (pic && bytes) {
    const ext = (/\.[^./]+$/.exec(pic)?.[0] ?? '.png').toLowerCase();
    const rel = await freePath(p, k, id, ext);
    await p.folder.writeBytes(join(k.folder, rel), bytes);
    written.push(join(k.folder, rel));
    next.picture = rel;
    const stem = pic.replace(/\.[^./]+$/, '');
    for (const e of PICTURE_ORIGINALS) {
      if (e === ext) continue;
      const original = await p.folder.readBytes(join(c.folder, stem + e));
      if (!original) continue;
      const to = join(k.folder, rel.replace(/\.[^./]+$/, e));
      await p.folder.writeBytes(to, original);
      written.push(to);
    }
  }
  // (`after`: the caller sends them to the Trash itself, once what it is doing can no longer fail)
  if (after) { const was = { ...box }; after.push(async () => { await trashSuperseded(p, k, was, old); }); } else await trashSuperseded(p, k, box, old);
  delete box.compound;
  delete box.structure;
  delete box.picture;
  Object.assign(box, next);
  return written;
}

/**
 * A compound leaves this scheme page (moved out, or deleted): each box that showed it keeps a copy
 * of its structure and picture. Saves the scheme unless `save` is false. The boxes' own files from
 * before go to the Trash after that save, or (given `after`) are left there for the caller to send
 * once all it does has been saved.
 */
export async function compoundLeaving(p: SiProject, k: SiScheme, compoundId: string, save = true, given?: (() => Promise<void>)[]): Promise<string[]> {
  if (!isObj(k.data.editor)) return [];  // (a scheme from before the scheme editor: no boxes)
  const boxes = allBoxes(k).map(([b]) => b).filter((b) => text(b.compound) === compoundId);
  const c = k.children.find((x) => x.id === compoundId) ?? null;
  const written: string[] = [];
  const after = given ?? [];
  for (const b of boxes) {
    if (c) pushAll(written, await takeCompoundFiles(p, k, b, c, after));
    else delete b.compound;
  }
  if (boxes.length && save) await p.saveScheme(k);
  if (!given) await runAfter(p, after);
  return written;
}

/** A scheme page made from a compound page (Change to Reaction Scheme…): an empty starting material, one step, and the compound as its product. */
export function startWithCompound(k: SiScheme, c: SiCompound): void {
  const data = editorData(k);
  data.starting = [{ id: newId('b') }];
  data.steps = [{ id: newId('st'), top: '', bottom: '', products: [{ id: newId('b'), compound: c.id }] }];
  k.data.mode = 'editor';
}

// ---------------------------------------------------------------- layout

/** The layout a scheme prints with (its own over the project's over the built-in ones). */
export function layoutOf(p: SiProject, k: SiScheme): SchemeLayout {
  return schemeLayout(isObj(p.settings.schemes) ? p.settings.schemes : null, isObj(editorData(k).layout) ? editorData(k).layout : null);
}

/** The project's defaults (Project Settings ▸ Schemes). */
export function projectLayout(p: SiProject): SchemeLayout {
  return schemeLayout(isObj(p.settings.schemes) ? p.settings.schemes : null, null);
}

function differences(values: Partial<SchemeLayout>, base: SchemeLayout): Json {
  const clean = schemeLayout(null, values as Json);
  const out: Json = {};
  for (const key of Object.keys(values) as (keyof SchemeLayout)[]) if (clean[key] !== base[key]) out[key] = clean[key];
  return out;
}

/** A scheme's own layout (only what differs from the project's defaults). */
export async function setSchemeLayout(p: SiProject, k: SiScheme, values: Partial<SchemeLayout>): Promise<void> {
  const diff = differences(values, projectLayout(p));
  const d = editorData(k), was = d.layout;
  if (Object.keys(diff).length) d.layout = diff; else delete d.layout;
  const now = d.layout;
  await savedOr(p, k, () => { if (d.layout === now) { if (was) d.layout = was; else delete d.layout; } });
}

/**
 * The project's scheme defaults (only what differs from the built-in ones). The size of
 * structures in the conditions is always written when it isn't SI Assistant's own (60 %), so
 * both programs print it alike.
 */
export function storeProjectLayout(p: SiProject, values: Partial<SchemeLayout>): void {
  const diff = differences(values, SCHEME_DEFAULTS);
  const pct = schemeLayout(null, values as Json).cond_structure_pct;
  if (pct !== SI_ASSISTANT_COND_PCT) diff.cond_structure_pct = pct;
  if (Object.keys(diff).length) p.settings.schemes = diff; else delete p.settings.schemes;
}
/** storeProjectLayout, saved. */
export async function setProjectLayout(p: SiProject, values: Partial<SchemeLayout>): Promise<void> {
  const held = (): Json => (isObj(p.settings.schemes) ? (p.settings.schemes as Json) : {});
  const was = p.settings.schemes === undefined ? undefined : { ...held() };
  storeProjectLayout(p, values);
  const mine = { ...held() };
  try { await p.saveSettings(); } catch (e) {
    // (setting by setting: another program's change to one of the others, taken in before the save failed, stays)
    if (!(e instanceof ChangedOutsideError)) {
      const now = { ...held() }, same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
      for (const key of new Set([...Object.keys(was ?? {}), ...Object.keys(mine)])) {
        if (same(mine[key], was?.[key]) || !same(now[key], mine[key])) continue;
        if (was && Object.hasOwn(was, key)) now[key] = was[key]; else delete now[key];
      }
      if (was === undefined && !Object.keys(now).length) delete p.settings.schemes; else p.settings.schemes = now;
    }
    throw e;
  }
}
