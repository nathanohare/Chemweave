// Other programs' data in Office files, kept so that saving a file here doesn't throw it away.
//
// Word, PowerPoint and Excel files carry data that add-ins and templates put there and that
// nothing here reads: custom XML parts (Chem4Word keeps each structure's CML in one, SharePoint
// and templates their fields' data), custom document properties (File > Properties > Custom),
// document variables, and the settings of Office add-ins (their task panes and the values they
// store with the document, in webextensions/). Opening a file collects them as they are, and
// saving writes them back unchanged, so the program that made them still finds them.
//
// Content controls round text (Word's w:sdt, used by Chem4Word, templates and forms) are kept
// by the Word reader and writer themselves: the runs and paragraphs inside carry the control's
// id, and ContentControl here holds its properties as Word wrote them.
//
// Written from the Office Open XML standard (ECMA-376 Part 1: custom XML data, custom file
// properties, content controls; Part 2: packages) and Microsoft's published description of add-in
// settings in documents ([MS-OWEXML]).
//
// The document's properties (File > Info: title, author, when it was made...) and Word's and
// Excel's theme are kept the same way: as the file had them, brought up to date where saving
// changes them, as Office does.

import { strToU8 } from 'fflate';
import { RepeatRoom } from './repeat-room';
import { NS, REL, partKey, partText, kids, xml, type Package, type PackageReader } from './ooxml';
import { PartTooDeep, declaresEntities } from './xml';
import { dataUrl, fromDataUrl } from '../render/images';
import { maxOf } from './min-max';
import { CUSTOM_PROPS_FMTID, W_NS } from './docx-base';
import { reviewAuthor } from '../document/revisions';
import type { KeptSettings } from './docx-settings';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
export const KEPT_REL = {
  customXml: R + 'customXml',
  customXmlProps: R + 'customXmlProps',
  customProps: R + 'custom-properties',
  /** Office add-ins' task panes, and through them each add-in's stored settings. */
  addinPanes: 'http://schemas.microsoft.com/office/2011/relationships/webextensiontaskpanes',
  /** Add-ins in a document without a task pane (content add-ins and the like) hang from the main part. */
  addin: 'http://schemas.microsoft.com/office/2011/relationships/webextension',
};
const ITEM_PROPS_CT = 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml';
const CUSTOM_PROPS_CT = 'application/vnd.openxmlformats-officedocument.custom-properties+xml';

/**
 * A content control's properties as the file had them: w:sdtPr's children but its id, split
 * where the id goes (after its formatting, name and tag, before the rest, as the standard orders
 * them), and w:sdtEndPr's.
 */
export interface ContentControl {
  head: string;
  rest: string;
  end?: string;
}

/**
 * A content control's tag (w:tag's w:val, ECMA-376 part 1, 17.5.2.42), read from its kept
 * properties as XML (whatever the order or spacing of the attributes), or null.
 */
export function controlTag(c: ContentControl | undefined): string | null {
  if (!c?.head.includes('tag')) return null;
  try {
    const doc = new DOMParser().parseFromString(`<x xmlns:w="${W_NS}">${c.head}</x>`, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) return null;
    const tag = doc.getElementsByTagNameNS(W_NS, 'tag')[0];
    return tag?.getAttributeNS(W_NS, 'val') ?? null;
  } catch {
    return null;
  }
}

/** A custom XML part: its XML, and its properties part (the item's id, which data bindings point at, and its schemas). */
export interface KeptXml {
  xml: string;
  props?: string;
}

/** Parts kept whole with their relationships to each other (an add-in's task pane and settings). */
export interface KeptTree {
  /** Where it hangs: from the package ('') or from the main part ('main'), by which relationship. */
  from: '' | 'main';
  type: string;
  path: string;
  /** Each part: XML as text, anything else (a picture) as a data URL. */
  parts: { path: string; xml?: string; data?: string; type?: string }[];
  /** Their relationships, with the ids the parts' XML refers to them by. */
  rels: { from: string; type: string; target: string; external?: boolean; id?: string }[];
}

/**
 * The document's properties as the file had them: docProps/core.xml's (title, creator, created...)
 * by element name, and the ones a person types in docProps/app.xml (Company, Manager...).
 */
export interface KeptProps {
  core: Record<string, string>;
  app: Record<string, string>;
}

export interface KeptParts {
  xml?: KeptXml[];
  /** Custom document properties (<property> elements), other than the ones this app writes itself. */
  props?: string[];
  /** Word's document variables (settings' w:docVars), as the element. */
  vars?: string;
  /** Word's ids for the document (settings' w14:docId and w15:docId), kept from save to save. */
  docIds?: { w14?: string; w15?: string };
  /** Word's settings this program doesn't set (settings.xml's compatibility options, m:mathPr...), see docx-settings.ts. */
  settings?: KeptSettings;
  /**
   * Word's styles that aren't styles here (unused ones, such as a journal template's, character,
   * table and list styles nothing uses), each as its w:style element without the w namespace's
   * declaration, written back as they were (ECMA-376 part 1, 17.7.4.17 style); and w:latentStyles
   * (17.7.4.5), which also names Word's built-in styles.
   */
  styles?: { type: string; id: string; xml: string }[];
  latentStyles?: string;
  /**
   * Word's list definitions as the file had them (ECMA-376 part 1, 17.9.1 abstractNum and 17.9.15
   * num, without the w namespace's declaration): written back for the lists not changed here, so
   * their numbers keep their own font, size, tab and restart settings.
   */
  numbering?: { abs: { id: string; xml: string }[]; nums: { id: string; abs: string; xml: string }[] };
  trees?: KeptTree[];
  /**
   * Parts embedded in the text (w:altChunk, 17.17.2.1) that are not shown here (too much to show, or of a kind not
   * read), by the key their stand-in in the text has (CHUNK_FIELD): written back in its place, with their w:altChunkPr.
   */
  chunks?: Record<string, { tree: KeptTree; pr?: string }>;
  docProps?: KeptProps;
  /**
   * The theme part as the file had it (Word and Excel), written back while the theme isn't changed
   * here, so its fonts for each script, effects and the rest are kept. `look` is the theme as read
   * here (to tell whether it was changed).
   */
  theme?: { xml: string; look?: string };
}

const serializer = () => new XMLSerializer();

/** An element as XML text (with the namespaces it uses declared on it). */
export function elementXml(el: Element): string {
  return serializer().serializeToString(el);
}

export interface KeptReadOptions {
  /** The main part (word/document.xml, ppt/presentation.xml, xl/workbook.xml). */
  main: string;
  /** Custom XML parts this app reads itself (its own data): not kept. */
  ours?: (root: Element) => boolean;
  /** Custom properties this app writes itself (Zotero's preferences): not kept. */
  ownProp?: (name: string) => boolean;
  /** Keep the main part's theme (Word and Excel). */
  theme?: boolean;
  /** Other parts hanging from the main part, by relationship type, kept whole with the parts they lead to (Word's building blocks, its list of people). */
  trees?: string[];
  /** Told, with the sentence to show, when one of these parts, damaged or nested too deep, was left out. */
  damaged?: (note: string) => void;
}

/** What is said when such a part is sound but nested past what is read here. */
export const DEEP_KEPT = 'Something in this file that Chemweave only keeps for other programs, such as an add-in\'s settings or the file\'s properties, was nested too deeply to be read and was left out.';
/** Said when an Office file's list of its parts' types ([Content_Types].xml) is damaged or missing. */
export const NO_TYPES_NOTE = 'This file\'s own list of what its parts are was damaged or missing. The parts were read by their names, so something in it may have been left out.';
/** What is said when a damaged part kept for other programs was left out. */
export const DAMAGED_KEPT = 'Something in this file that Chemweave only keeps for other programs, such as an add-in\'s settings or the file\'s properties, was damaged or missing and was left out.';

/** How much of the parts of add-ins may be kept again, for relationships that share them. */
const MOST_KEPT_AGAIN = 100_000;

/** Whether there is room to keep a tree too, its parts and their relationships perhaps kept with others already. */
export function treeFits(room: RepeatRoom, tree: Pick<KeptTree, 'parts' | 'rels'>): boolean {
  const sizes = new Map(tree.parts.map((p) => [partKey(p.path), (p.xml ?? p.data ?? '').length / 50]));
  // (each a record of its own in every copy, however short)
  for (const r of tree.rels) { const from = partKey(r.from); sizes.set(from, (sizes.get(from) ?? 0) + 10 + (r.target.length + r.type.length + (r.id?.length ?? 0)) / 50); }
  return room.mayAll([...sizes.keys()], (k) => sizes.get(k)!);
}

/** Everything another program left in the file that this app doesn't read; undefined when there is none. */
export function readKeptParts(pkg: PackageReader, opts: KeptReadOptions): KeptParts | undefined {
  const out: KeptParts = {};
  // custom XML parts, in the order the main part lists them (any it doesn't list after)
  // (each part once, however its name is written)
  const items = new Map<string, string>();
  const add = (path: string) => { const key = partKey(path); if (!items.has(key)) items.set(key, path); };
  for (const r of pkg.rels(opts.main).values()) if (r.type === KEPT_REL.customXml && !r.external) add(r.target);
  for (const name of pkg.names()) if (/^customXml\/item\d+\.xml$/i.test(name)) add(name);
  let hurt = false, deep = false;
  // (`why`: what was thrown, where a part could not be read)
  const damaged = (why?: unknown) => { if (why instanceof PartTooDeep) deep = true; else hurt = true; };
  const xmlParts: KeptXml[] = [];
  for (const path of items.values()) {
    const text = pkg.text(path);
    if (text === null) continue;
    let root: Element | null = null;
    try { root = pkg.xml(path)?.documentElement ?? null; } catch (e) { damaged(e); }
    // (ink's parts hang by the same relationship as custom XML: kept with it, a line of ink erased here would stay in the file)
    if (!root || root.namespaceURI === NS.inkml || opts.ours?.(root)) continue;
    if (declaresEntities(text)) { damaged(); continue; }
    const propsPath = pkg.relOfType(path, KEPT_REL.customXmlProps);
    const whole = !propsPath || pkg.bytes(propsPath) === null || readableXml(pkg, propsPath);
    if (!whole) damaged();
    const props = propsPath && whole ? pkg.text(propsPath) : null;
    xmlParts.push({ xml: text, ...(props ? { props } : {}) });
  }
  if (xmlParts.length) out.xml = xmlParts;
  // custom document properties
  const propsPath = pkg.relOfType('', KEPT_REL.customProps);
  let propsRoot: Element | null = null;
  try { propsRoot = propsPath ? pkg.xml(propsPath)?.documentElement ?? null : null; } catch (e) { damaged(e); }
  const props = kids(propsRoot, 'property').filter((p) => !opts.ownProp?.(p.getAttribute('name') ?? '')).map(elementXml);
  if (props.length) out.props = props;
  // add-ins' task panes and settings, from the package and from the main part
  const trees: KeptTree[] = [];
  // (each such part has one relationship to it; the parts it leads to may be shared, but a file that names one part a great many times is a damaged one)
  const again = new RepeatRoom(MOST_KEPT_AGAIN), had = new Set<string>();
  for (const [from, part] of [['', ''], ['main', opts.main]] as const) {
    for (const r of pkg.rels(part).values()) {
      if (r.external || (r.type !== KEPT_REL.addinPanes && r.type !== KEPT_REL.addin && !(from === 'main' && opts.trees?.includes(r.type)))) continue;
      const key = `${from} ${r.type} ${partKey(r.target)}`;
      if (had.has(key)) continue;
      had.add(key);
      const tree = readTree(pkg, r.target, false, damaged);
      // (one that is not in the file is as lost as a damaged one; Word's font list is said where it is read)
      if (!tree) { if (!pkg.has(r.target) && !r.type.endsWith('/fontTable')) damaged(); continue; }
      if (treeFits(again, tree)) trees.push({ from, type: r.type, path: r.target, ...tree });
      // (past the limit nothing more is read)
      else { damaged(); break; }
    }
  }
  if (trees.length) out.trees = trees;
  const docProps = readDocProps(pkg, damaged);
  if (docProps) out.docProps = docProps;
  if (opts.theme) {
    // (a theme with pictures of its own, which would need their parts too, is made afresh)
    const path = pkg.relOfType(opts.main, REL.theme);
    let ok = false;
    try { ok = !!path && !!pkg.xml(path) && !pkg.rels(path).size; } catch (e) { damaged(e); }
    const text = ok && path ? pkg.text(path) : null;
    if (text && declaresEntities(text)) damaged();
    else if (text) out.theme = { xml: text };
  }
  if (hurt) opts.damaged?.(DAMAGED_KEPT);
  if (deep) opts.damaged?.(DEEP_KEPT);
  return Object.keys(out).length ? out : undefined;
}

const CORE_NS = {
  cp: 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties',
  dc: 'http://purl.org/dc/elements/1.1/',
  dcterms: 'http://purl.org/dc/terms/',
};
/** The core properties (ECMA-376 Part 2 §8.3.2) with their namespaces' prefixes, in the order Office writes them. */
const CORE_PROPS: [keyof typeof CORE_NS, string][] = [
  ['dc', 'title'], ['dc', 'subject'], ['dc', 'creator'], ['cp', 'keywords'], ['dc', 'description'], ['cp', 'lastModifiedBy'],
  ['cp', 'revision'], ['cp', 'lastPrinted'], ['dcterms', 'created'], ['dcterms', 'modified'], ['cp', 'category'],
  ['cp', 'contentStatus'], ['dc', 'language'], ['dc', 'identifier'], ['cp', 'version'],
];
/** The extended properties a person types in (File > Properties); the rest are counts made afresh on each save. */
const APP_KEPT = ['Template', 'Manager', 'Company', 'HyperlinkBase'];

/** The file's document properties (null when it has none). `damaged`: called for a part of them that can't be read. */
function readDocProps(pkg: PackageReader, damaged: (why?: unknown) => void): KeptProps | null {
  const root = (type: string): Element | null => {
    const path = pkg.relOfType('', type);
    try { return path ? pkg.xml(path)?.documentElement ?? null : null; } catch (e) { damaged(e); return null; }
  };
  const core: Record<string, string> = {}, app: Record<string, string> = {};
  for (const el of kids(root(REL.coreProps))) {
    const v = el.textContent ?? '';
    if (v.trim() && CORE_PROPS.some(([pre, name]) => name === el.localName && CORE_NS[pre] === el.namespaceURI)) core[el.localName] = v;
  }
  for (const el of kids(root(REL.extendedProps))) {
    const v = el.textContent ?? '';
    if (v.trim() && APP_KEPT.includes(el.localName)) app[el.localName] = v;
  }
  return Object.keys(core).length || Object.keys(app).length ? { core, app } : null;
}

/** The entries that have a value (a value or null), so that undefined ones keep what the file had. */
const defined = (o: Record<string, string | null | undefined> = {}) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined));

const PROPS_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export interface CorePropsOptions {
  /** Properties set here (by element name): a value, or null to leave one out. Those not named (or undefined) are kept from the file. */
  set?: Record<string, string | null | undefined>;
  /** What a file with no properties of its own (a new one) starts with. */
  fresh?: Record<string, string>;
  /** Who is saving: the name changes are made under here (left out when there is none). */
  by?: string;
  /** The time of the save (now). */
  now?: string;
  /**
   * No creation or modification time: for a part made afresh from what it shows on every save (a
   * chart's data workbook), so that the same chart saves the same bytes.
   */
  undated?: boolean;
}

/**
 * docProps/core.xml for a save: the file's own properties kept, as Office keeps them, with the
 * ones set here put in, and what Office brings up to date on each save: when the file was
 * modified, who modified it and its revision number. A file with no creation date is made now,
 * and a new file's author is whoever saves it.
 */
export function corePropsXml(kept: KeptProps | undefined, opts: CorePropsOptions = {}): string {
  const now = opts.now ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const by = (opts.by ?? reviewAuthor()).trim();
  const v: Record<string, string | null | undefined> = { ...(kept ? kept.core : opts.fresh), ...defined(opts.set) };
  const rev = kept?.core.revision?.trim();
  if (rev && /^\d{1,9}$/.test(rev)) v.revision = String(Number(rev) + 1);
  v.lastModifiedBy = by || null;
  // a new file is made by whoever saves it first, as in Office
  if (!kept && by && !v.creator) v.creator = by;
  if (opts.undated) { delete v.created; delete v.modified; } else {
    v.created = v.created || now;
    v.modified = now;
  }
  const body = CORE_PROPS.map(([pre, name]) => {
    const val = v[name];
    if (!val) return '';
    const type = pre === 'dcterms' ? ' xsi:type="dcterms:W3CDTF"' : '';
    return `<${pre}:${name}${type}>${xml(val)}</${pre}:${name}>`;
  }).join('');
  return `${PROPS_HEAD}<cp:coreProperties xmlns:cp="${CORE_NS.cp}" xmlns:dc="${CORE_NS.dc}" xmlns:dcterms="${CORE_NS.dcterms}" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${body}</cp:coreProperties>`;
}

/**
 * docProps/app.xml for a save: this app's name and `counts` (the program's own elements, such as
 * Slides), with the properties a person types in (Company, Manager...) kept from the file; `set`
 * (a value, or null to leave one out; undefined keeps the file's) wins over the file's.
 */
export function appPropsXml(kept: KeptProps | undefined, counts = '', set: Record<string, string | null | undefined> = {}): string {
  const v: Record<string, string | null | undefined> = { ...kept?.app, ...defined(set) };
  const tag = (k: string) => (v[k] ? `<${k}>${xml(v[k]!)}</${k}>` : '');
  return `${PROPS_HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">` +
    `${tag('Template')}<Application>Chemweave</Application>${counts}${APP_KEPT.slice(1).map(tag).join('')}</Properties>`;
}

/** Whether a part's bytes are text that is written back as the same bytes (but for a byte order mark, and UTF-16 as UTF-8). */
function isText(b: Uint8Array): boolean {
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return partText(b).trimStart().startsWith('<');
  const from = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0;
  const again = strToU8(partText(from ? b.subarray(from) : b));
  return again.length === b.length - from && again.every((x, i) => x === b[i + from]);
}

/**
 * Whether a part can be read as XML, here and in Office (one only nested too deep for this app is whole, and is
 * kept; one that declares entities is not, used or not: written back, Office would refuse the file).
 */
function readableXml(pkg: PackageReader, path: string): boolean {
  if (declaresEntities(pkg.text(path) ?? '')) return false;
  // (by how it is refused, never by words in the message: that has the part's name in it, which the file chose)
  try { return !!pkg.xml(path); } catch (e) { return e instanceof PartTooDeep; }
}

/** Whether a part's text has one of these ids in quotes, gone through once however many there are. */
function quotesAny(text: string, ids: ReadonlySet<string>): boolean {
  const longest = maxOf([...ids].map((x) => x.length));
  for (const quote of ['"', "'"]) {
    for (let at = text.indexOf(quote); at >= 0;) {
      const next = text.indexOf(quote, at + 1);
      if (next < 0) break;
      if (next - at - 1 <= longest && ids.has(text.slice(at + 1, next))) return true;
      at = next;
    }
  }
  return false;
}

/** What parts of a package hold as the trees of parts keep it (their XML or their data), by the part, and whether their XML can be read. */
const treeContents = new WeakMap<PackageReader, Map<string, { isXml: boolean; xml?: string; data?: string; sound?: boolean }>>();

/** A part and the XML parts it leads to, with their relationships; null when the part isn't there. `raw`: every part
 * as its very bytes, whatever its name and type say (a part another program put there to open itself).
 * With `damaged`, told of each XML part that can't be read as XML: it is left out, with its
 * relationship (written back, Word would refuse the file); so is the whole tree when the part it hangs from names it.
 */
export function readTree(pkg: PackageReader, start: string, raw = false, damaged?: (path: string) => void): Pick<KeptTree, 'parts' | 'rels'> | null {
  const parts: KeptTree['parts'] = [];
  const rels: KeptTree['rels'] = [];
  const seen = new Set<string>();
  const broken = new Set<string>();
  let named = false;
  // (a part several trees lead to, a picture charts share, is made into text once for all of them)
  let made = treeContents.get(pkg);
  if (!made) treeContents.set(pkg, (made = new Map()));
  /** Reads a part; false for a damaged one, left out. */
  const visit = (path: string): boolean => {
    if (seen.has(partKey(path))) return !broken.has(partKey(path));
    seen.add(partKey(path));
    const bytes = pkg.bytes(path);
    if (!bytes) return true;
    const type = pkg.contentType(path);
    // (its name or type can say XML of a part that isn't: Microsoft's Open XML SDK gives an embedded .docx the type of its main part)
    const asXml = !raw && (/\.xml$/i.test(path) || /xml$/i.test(type ?? '')), key = `${raw ? 'raw' : ''} ${partKey(path)}`;
    let content = made.get(key);
    if (!content) {
      const isXml = asXml && isText(bytes);
      made.set(key, (content = { isXml, ...(isXml ? { xml: pkg.text(path) ?? '' } : { data: dataUrl(bytes, raw ? 'application/octet-stream' : type ?? 'application/octet-stream') }) }));
    }
    const { isXml, sound: _sound, ...held } = content;
    // (one named .xml that isn't even text is damaged too)
    if ((isXml || (!raw && /\.xml$/i.test(path))) && damaged && !(content.sound ??= readableXml(pkg, path))) {
      broken.add(partKey(path));
      damaged(path);
      return false;
    }
    parts.push({ path, ...held, ...(type ? { type } : {}) });
    // (XML in another encoding is kept as its bytes, and still leads to its parts)
    if (!asXml && !raw) return true;
    const lost = new Set<string>();
    for (const [id, r] of pkg.rels(path)) {
      rels.push({ from: path, type: r.type, target: r.target, ...(r.external ? { external: true } : {}), ...(id ? { id } : {}) });
      if (r.external || visit(r.target)) continue;
      rels.pop();
      if (id) lost.add(id);
    }
    // (read once for all of them)
    if (lost.size && asXml && !named) named = quotesAny(content.xml ?? pkg.text(path) ?? '', lost);
    return true;
  };
  visit(start);
  if (named) return null;
  return parts.length ? { parts, rels } : null;
}

/** The target of a relationship from one part to another, relative to the first ("../customXml/item2.xml"). */
export function relativeTarget(from: string, to: string): string {
  const a = from.split('/').slice(0, -1), b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

export interface KeptWriteOptions {
  main: string;
  /** The number of the first custom XML part to write (customXml/itemN.xml), after the app's own. */
  firstItem: number;
  /** Custom properties the app writes itself, as [name, value] (Zotero's preferences), put first. */
  ownProps?: [string, string][];
  /** Custom XML parts to write in place of the kept ones (by index), such as Chem4Word's CML redrawn here. */
  replaceXml?: Map<number, string>;
  /** Kept custom XML parts to leave out (by index), such as the CML of a Chem4Word structure deleted here: with their properties and relationships. */
  dropXml?: Set<number>;
}

/** Write kept parts back into a package being saved. */
export function writeKeptParts(pkg: Package, kept: KeptParts | undefined, opts: KeptWriteOptions): void {
  let n = opts.firstItem - 1;
  kept?.xml?.forEach((x, i) => {
    if (opts.dropXml?.has(i)) return;
    n++;
    const path = `customXml/item${n}.xml`;
    pkg.add(path, opts.replaceXml?.get(i) ?? x.xml);
    pkg.relate(opts.main, KEPT_REL.customXml, relativeTarget(opts.main, path));
    if (x.props) {
      pkg.add(`customXml/itemProps${n}.xml`, x.props, ITEM_PROPS_CT);
      pkg.relate(path, KEPT_REL.customXmlProps, `itemProps${n}.xml`);
    }
  });
  // custom properties: the app's own first, then the kept ones, numbered afresh
  const own = opts.ownProps ?? [];
  const keptProps = kept?.props ?? [];
  if (own.length || keptProps.length) {
    let pid = 2;
    const body = own.map(([name, value]) => `<property fmtid="${CUSTOM_PROPS_FMTID}" pid="${pid++}" name="${xml(name)}"><vt:lpwstr>${xml(value)}</vt:lpwstr></property>`)
      .concat(keptProps.map((p) => p.replace(/\spid="\d+"/, ` pid="${pid++}"`)));
    pkg.relate('', KEPT_REL.customProps, 'docProps/custom.xml');
    pkg.add('docProps/custom.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">${body.join('')}</Properties>`, CUSTOM_PROPS_CT);
  }
  for (const tree of kept?.trees ?? []) writeTree(pkg, tree, opts.main);
}

/** Write a kept part and the parts it leads to, and relate it from where it hangs: the relationship's id (null when its path is taken). */
export function writeTree(pkg: Package, tree: KeptTree, main: string): string | null {
  if (pkg.has(tree.path)) return null;
  // a part whose name the saved file already uses (a picture in word/media) goes under a name of its own
  const at = new Map<string, string>();
  const taken = new Set<string>();
  // (a relationship may spell a part in another case than the part is listed by)
  const placed = (path: string) => at.get(path) ?? at.get(byKey.get(partKey(path)) ?? '');
  const byKey = new Map(tree.parts.map((p) => [partKey(p.path), p.path]));
  for (const p of tree.parts) {
    let path = p.path;
    for (let n = 1; pkg.has(path) || taken.has(partKey(path)); n++) path = p.path.replace(/(\.[^./]*)?$/, (ext) => `_kept${n}${ext}`);
    at.set(p.path, path);
    taken.add(partKey(path));
  }
  for (const p of tree.parts) pkg.add(at.get(p.path)!, p.xml ?? fromDataUrl(p.data ?? 'data:application/octet-stream,').bytes, p.type);
  // (with the ids the parts' XML refers to them by)
  for (const r of tree.rels) {
    const from = placed(r.from) ?? r.from;
    if (r.external) pkg.relate(from, r.type, r.target, true, r.id);
    else if (placed(r.target)) pkg.relate(from, r.type, relativeTarget(from, placed(r.target)!), false, r.id);
  }
  const from = tree.from === 'main' ? main : '';
  return pkg.relate(from, tree.type, from ? relativeTarget(from, tree.path) : tree.path);
}
