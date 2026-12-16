// Pictures placed in cells, and Excel's other rich values (IMAGE() results, data types), which
// Excel 365 keeps in a cell as #VALUE! with a pointer (vm, "value metadata") to the rich value
// in xl/richData ([MS-XLSX] 2.3.6.1.3 and 2.3.6.2; ECMA-376 part 1, 18.9 metadata). This
// program shows such a cell as #VALUE!; the rich values' parts are kept whole (see
// kept-parts.ts), and each cell's pointer while the cell is unchanged, so Excel shows the
// picture again in a file saved here.

import { parseNoDoctype } from './xml';
import { kid, kids, partKey, type Package, type PackageReader } from './ooxml';
import { elementXml, readTree, relativeTarget, type KeptTree } from './kept-parts';
import { fromDataUrl } from '../render/images';
import { mainXml } from './xlsx-view';
import type { Sheet, Workbook, Cell } from '../sheet/workbook';

/** The relationships from the workbook to the rich values' parts (kept whole, with the pictures they lead to). */
export const isRichDataRel = (type: string, target: string): boolean =>
  /^xl\/richData\//i.test(target) || /\/relationships\/(?:rd[A-Z]|richValue|richStyles)/.test(type);

/** The value metadata of a workbook: its kinds (metadataType and futureMetadata elements) and each block, by kind name. */
export interface RichMetadata {
  types: { name: string; type: string; future?: string }[];
  /** valueMetadata's blocks: each record's kind (by name) and its index into that kind's list. */
  blocks: [string, number][][];
}

/** A workbook's value metadata (null when it has none, or none this program can keep). */
export function readRichMetadata(pkg: PackageReader, path: string | null): RichMetadata | null {
  let doc: Document | null = null;
  try { doc = path ? pkg.xml(path) : null; } catch { doc = null; }
  const root = doc?.documentElement;
  const values = kid(root, 'valueMetadata');
  if (!root || !values) return null;
  const typeEls = kids(kid(root, 'metadataTypes'), 'metadataType');
  const future = new Map(kids(root, 'futureMetadata').map((f) => [f.getAttribute('name') ?? '', elementXml(f)]));
  const blocks = kids(values, 'bk').map((bk) => kids(bk, 'rc').map((rc): [string, number] => [typeEls[Number(rc.getAttribute('t')) - 1]?.getAttribute('name') ?? '', Number(rc.getAttribute('v') ?? 0)]));
  if (!blocks.length || blocks.some((b) => b.some(([name]) => !name))) return null;
  const used = new Set(blocks.flat().map(([name]) => name));
  const types = typeEls.filter((t) => used.has(t.getAttribute('name') ?? '')).map((t) => {
    const name = t.getAttribute('name') ?? '';
    return { name, type: mainXml(t), ...(future.has(name) ? { future: future.get(name)! } : {}) };
  });
  return { types, blocks };
}

/** The value metadata's parts of a metadata part, after `before` kinds (Excel's dynamic array kind, when written). */
export function richMetadataXml(m: RichMetadata, before: string[]): { types: string[]; future: string; values: string } {
  const index = (name: string) => before.length + m.types.findIndex((t) => t.name === name) + 1;
  return {
    types: m.types.map((t) => t.type),
    future: m.types.map((t) => t.future ?? '').join(''),
    values: `<valueMetadata count="${m.blocks.length}">${m.blocks.map((b) => `<bk>${b.map(([name, v]) => `<rc t="${index(name)}" v="${v}"/>`).join('')}</bk>`).join('')}</valueMetadata>`,
  };
}

/** A workbook's rich values: their parts, and the value metadata cells point into. */
export interface RichValues {
  trees: KeptTree[];
  metadata: RichMetadata;
}

/** A workbook's rich values, kept whole (null when it has none, or they can't be kept). */
export function readRichValues(pkg: PackageReader, wbPath: string, metadataPath: string | null): RichValues | null {
  const trees: KeptTree[] = [];
  for (const r of pkg.rels(wbPath).values()) {
    if (r.external || !isRichDataRel(r.type, r.target)) continue;
    const tree = readTree(pkg, r.target);
    if (tree) trees.push({ from: 'main', type: r.type, path: r.target, ...tree });
  }
  const metadata = trees.length ? readRichMetadata(pkg, metadataPath) : null;
  return metadata ? { trees, metadata } : null;
}

/**
 * What each rich value of a workbook is, by its cells' pointer (vm, from 1): a picture placed in
 * the cell or an IMAGE() result ('picture'), an error Excel 365 has more to say about than the
 * #VALUE! it writes in the cell, such as #SPILL! or #CALC! ('error'), or something else, such as a
 * data type ('other'). The way there: the value metadata's record, the rich value it names
 * (futureMetadata's rvb), and that value's structure (rdrichvalue.xml's s, rdrichvaluestructure.xml's t).
 * Unknown pointers are 'other'.
 */
export function richValueKinds(pkg: PackageReader, wbPath: string, metadataPath: string | null): (vm: number) => 'picture' | 'error' | 'other' {
  const read = (path: string | null | undefined) => {
    try { return path ? pkg.xml(path)?.documentElement ?? null : null; } catch { return null; }
  };
  const meta = read(metadataPath);
  const types = kids(kid(meta, 'metadataTypes'), 'metadataType').map((t) => t.getAttribute('name') ?? '');
  const rvb = new Map(kids(meta, 'futureMetadata').map((f) => [f.getAttribute('name') ?? '', kids(f, 'bk').map((bk) => {
    const at = bk.getElementsByTagNameNS(RD_NS, 'rvb')[0]?.getAttribute('i');
    return at === null || at === undefined ? -1 : Number(at);
  })]));
  const records = kids(kid(meta, 'valueMetadata'), 'bk').map((bk) => kid(bk, 'rc'));
  const target = (type: string) => [...pkg.rels(wbPath).values()].find((r) => !r.external && r.type.endsWith(type))?.target;
  const values = kids(read(target('/rdRichValue')), 'rv').map((rv) => Number(rv.getAttribute('s') ?? -1));
  const structures = kids(read(target('/rdRichValueStructure')), 's').map((s) => s.getAttribute('t') ?? '');
  return (vm) => {
    const rc = records[vm - 1];
    const name = types[Number(rc?.getAttribute('t') ?? 0) - 1];
    const i = name ? rvb.get(name)?.[Number(rc?.getAttribute('v') ?? -1)] : undefined;
    const t = i !== undefined && i >= 0 ? structures[values[i]] : undefined;
    return t === '_localImage' || t === '_webimage' ? 'picture' : t === '_error' ? 'error' : 'other';
  };
}

const RD_NS = 'http://schemas.microsoft.com/office/spreadsheetml/2017/richdata';

/**
 * Write the rich values' parts back, related from the workbook. A picture whose name a part
 * of this file already has (xl/media/image1.png) is given another.
 */
export function writeRichParts(pkg: Package, trees: KeptTree[], main: string): void {
  const moved = new Map<string, string>();
  // (a relationship may spell a part in another case than the part is listed by)
  const listed = new Map(trees.flatMap((t) => t.parts).map((p) => [partKey(p.path), p.path]));
  const at = (path: string) => moved.get(listed.get(partKey(path)) ?? path) ?? listed.get(partKey(path)) ?? path;
  for (const tree of trees) for (const p of tree.parts) {
    let path = p.path;
    const dot = path.lastIndexOf('.') > path.lastIndexOf('/') ? path.lastIndexOf('.') : path.length;
    for (let n = 2; pkg.has(path); n++) path = `${p.path.slice(0, dot)}_${n}${p.path.slice(dot)}`;
    if (path !== p.path) moved.set(p.path, path);
    pkg.add(path, p.xml ?? fromDataUrl(p.data ?? 'data:application/octet-stream,').bytes, p.type);
  }
  for (const tree of trees) {
    // (with the ids the parts' XML refers to them by: richValueRel.xml's rel r:id, ECMA-376 part 2, 9.3)
    for (const r of tree.rels) {
      if (r.external) pkg.relate(at(r.from), r.type, r.target, true, r.id);
      else if (listed.has(partKey(r.target))) pkg.relate(at(r.from), r.type, relativeTarget(at(r.from), at(r.target)), false, r.id);
    }
    pkg.relate(main, tree.type, relativeTarget(main, at(tree.path)));
  }
}

/** Each cell's pointer to its rich value (vm), by the cell it belongs to: an edited cell is a new one, and has none. */
const pointers = new WeakMap<Cell, number>();

/**
 * And by the place each was read at: a cell only formatted since (Format Cells, Bold, a fill) is a
 * new cell holding the same, and keeps its picture (coordinators #772).
 */
const placed = new WeakMap<Sheet, Map<number, { cell: Cell; vm: number }>>();

/** After a file is read: the cells that pointed at rich values, by sheet and cell key. */
export function keepPointers(book: Workbook, found: Map<Sheet, Map<number, number>>): void {
  for (const [s, list] of found) for (const [k, vm] of list) {
    const cell = s.cells.get(k);
    if (!cell || !book.sheets.includes(s)) continue;
    pointers.set(cell, vm);
    let at = placed.get(s);
    if (!at) placed.set(s, (at = new Map()));
    at.set(k, { cell, vm });
  }
}

/** Do two cells hold the same (whatever their formatting)? */
function sameHeld(a: Cell, b: Cell): boolean {
  return a.input === b.input && a.structure === b.structure && a.link === b.link && a.compound === b.compound
    && JSON.stringify(a.runs ?? null) === JSON.stringify(b.runs ?? null) && JSON.stringify(a.array ?? null) === JSON.stringify(b.array ?? null);
}

/**
 * A cell's pointer to its rich value, while the cell is as it was read, or (given its sheet and key)
 * still holds what the cell read there held, only formatted differently.
 */
export const pointerOf = (cell: Cell | undefined, sheet?: Sheet, key?: number): number | undefined => {
  if (!cell) return undefined;
  const own = pointers.get(cell);
  if (own !== undefined || !sheet || key === undefined) return own;
  const was = placed.get(sheet)?.get(key);
  // (not when the cell read there is still in the sheet somewhere else: it moved, and took its picture)
  return was && sameHeld(was.cell, cell) && !stillIn(sheet, was.cell) ? was.vm : undefined;
};

/** Is this very cell still in the sheet (anywhere)? */
function stillIn(sheet: Sheet, cell: Cell): boolean {
  for (const c of sheet.cells.values()) if (c === cell) return true;
  return false;
}

const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/**
 * A workbook's rich values cut down to the ones its cells still point at (the pictures deleted
 * here don't ride along in the file): the value metadata's records, their entries in each kind's
 * list, the rich values, the pictures' places in richValueRel.xml and the media they lead to, all
 * numbered afresh. `map` gives each kept pointer's new number (vm). Null when every value is still
 * used, or when the rich values have a shape this program doesn't follow (nested values, web
 * images…): they are then all kept, as they were.
 */
export function pruneRichValues(rich: RichValues, used: Set<number>): { rich: RichValues; map: Map<number, number> } | null {
  const total = rich.metadata.blocks.length;
  // (a record of a kind with no entry in the metadata's list is not one to follow)
  if (rich.metadata.blocks.some((b) => b.some(([name]) => !rich.metadata.types.some((t) => t.name === name)))) return null;
  const vms = [...used].filter((vm) => Number.isInteger(vm) && vm >= 1 && vm <= total).sort((a, b) => a - b);
  if (vms.length === total) return null;
  const known = /\/(?:rdRichValue|rdRichValueStructure|richValueRel|rdRichValueTypes|richStyles)$/;
  if (rich.trees.some((t) => !known.test(t.type))) return null;
  const find = (type: string) => rich.trees.find((t) => t.type.endsWith(type));
  const parse = (text: string | undefined): Document | null => {
    try {
      // (DOCTYPE cut out: a kept part's entities are never expanded; review of PR #1085)
      const doc = text ? parseNoDoctype(text) : null;
      return doc && !doc.getElementsByTagName('parsererror').length ? doc : null;
    } catch { return null; }
  };
  const partOf = (tree: ReturnType<typeof find>) => tree?.parts.find((p) => p.path === tree.path);
  const valueTree = find('/rdRichValue'), structTree = find('/rdRichValueStructure'), relTree = find('/richValueRel');
  const rvDoc = parse(partOf(valueTree)?.xml), stDoc = parse(partOf(structTree)?.xml), relDoc = parse(partOf(relTree)?.xml);
  if (!rvDoc || !stDoc || !valueTree) return null;
  const map = new Map(vms.map((vm, i) => [vm, i + 1]));
  const blocks = vms.map((vm) => rich.metadata.blocks[vm - 1]);

  // each kind's list: the entries still used, renumbered
  const usedV = new Map<string, Set<number>>();
  for (const [name, v] of blocks.flat()) {
    const set = usedV.get(name) ?? new Set<number>();
    set.add(v);
    usedV.set(name, set);
  }
  // (a kind the list of can't be followed leaves its values' use unknown: everything is kept)
  if (rich.metadata.types.some((t) => !t.future)) return null;
  const keptV = new Map<string, Map<number, number>>();
  for (const [name, set] of usedV) keptV.set(name, new Map([...set].sort((a, b) => a - b).map((v, i) => [v, i])));
  const futures = new Map<string, Document>();
  const keptRv = new Set<number>();
  for (const t of rich.metadata.types) {
    const list = keptV.get(t.name);
    // (a kind no block uses any more is left out, with its list)
    if (!list) continue;
    const doc = parse(t.future);
    if (!doc) return null;
    let bad = false;
    kids(doc.documentElement, 'bk').forEach((bk, i) => {
      if (!list.has(i)) { bk.parentNode?.removeChild(bk); return; }
      for (const rvb of Array.from(bk.getElementsByTagNameNS(RD_NS, 'rvb'))) {
        const at = rvb.getAttribute('i');
        // (a missing index would read as the first value)
        if (at === null || at.trim() === '') bad = true; else keptRv.add(Number(at));
      }
    });
    if (bad) return null;
    futures.set(t.name, doc);
  }
  if ([...keptRv].some((i) => !Number.isInteger(i) || i < 0)) return null;
  const rvOrder = [...keptRv].sort((a, b) => a - b);
  const rvNew = new Map(rvOrder.map((i, n) => [i, n]));
  for (const doc of futures.values()) {
    for (const rvb of Array.from(doc.getElementsByTagNameNS(RD_NS, 'rvb'))) rvb.setAttribute('i', String(rvNew.get(Number(rvb.getAttribute('i')))));
    doc.documentElement.setAttribute('count', String(kids(doc.documentElement, 'bk').length));
  }

  // the rich values still used, and the pictures they lead to
  const structures = kids(stDoc.documentElement, 's').map((s) => kids(s, 'k').map((k) => [k.getAttribute('n') ?? '', k.getAttribute('t') ?? ''] as [string, string]));
  const values = kids(rvDoc.documentElement, 'rv');
  const keptRel = new Set<number>();
  for (const i of rvOrder) {
    const rv = values[i];
    const sAt = rv?.getAttribute('s');
    const keys = rv && sAt !== null && sAt !== undefined && sAt.trim() !== '' ? structures[Number(sAt)] : undefined;
    if (!keys) return null;
    if (keys.some(([, t]) => t === 'r')) return null;
    const vs = kids(rv, 'v');
    keys.forEach(([n], j) => { if (n.startsWith('_rvRel:') && vs[j]) keptRel.add(Number(vs[j].textContent)); });
  }
  if ([...keptRel].some((i) => !Number.isInteger(i) || i < 0)) return null;
  const relNew = new Map([...keptRel].sort((a, b) => a - b).map((i, n) => [i, n]));
  values.forEach((rv, i) => { if (!keptRv.has(i)) rv.parentNode?.removeChild(rv); });
  for (const i of rvOrder) {
    const rv = values[i];
    const keys = structures[Number(rv.getAttribute('s'))];
    const vs = kids(rv, 'v');
    keys.forEach(([n], j) => { if (n.startsWith('_rvRel:') && vs[j]) vs[j].textContent = String(relNew.get(Number(vs[j].textContent))); });
  }
  rvDoc.documentElement.setAttribute('count', String(rvOrder.length));
  const keptIds = new Set<string>();
  if (relDoc) kids(relDoc.documentElement, 'rel').forEach((rel, i) => {
    if (keptRel.has(i)) keptIds.add(rel.getAttributeNS(R_NS, 'id') ?? ''); else rel.parentNode?.removeChild(rel);
  });
  else if (keptRel.size) return null;

  const head = (xml: string | undefined, doc: Document) => (/^\s*<\?xml/.test(xml ?? '') ? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' : '') + elementXml(doc.documentElement);
  const trees = rich.trees.map((tree): KeptTree => {
    const parts = tree.parts.map((p) => {
      if (tree === valueTree && p.path === tree.path) return { ...p, xml: head(p.xml, rvDoc) };
      if (tree === relTree && p.path === tree.path && relDoc) return { ...p, xml: head(p.xml, relDoc) };
      return p;
    });
    // a picture whose place is gone leaves with its relationship
    const rels = tree.rels.filter((r) => !(tree === relTree && relDoc && r.from === tree.path && r.id && !keptIds.has(r.id)));
    const reach = new Set<string>([tree.path]);
    for (let grew = true; grew;) {
      grew = false;
      for (const r of rels) if (!r.external && reach.has(r.from) && !reach.has(r.target)) { reach.add(r.target); grew = true; }
    }
    return { ...tree, parts: parts.filter((p) => reach.has(p.path)), rels: rels.filter((r) => reach.has(r.from)) };
  });
  const types = rich.metadata.types.filter((t) => futures.has(t.name)).map((t) => ({ ...t, future: elementXml(futures.get(t.name)!.documentElement) }));
  const remapped = blocks.map((b) => b.map(([name, v]): [string, number] => [name, keptV.get(name)!.get(v)!]));
  return { rich: { trees, metadata: { types, blocks: remapped } }, map };
}
