// Reactions as text other programs read: reaction SMILES (reactants>agents>products, each side's
// species joined by dots) and MDL RXN files (V2000: a $RXN header, the counts of reactants and
// products, then each species as a $MOL molfile). Agents are what is written over the arrow.

import { sdRecords } from '../io/molfile-3d';

export interface ReactionParts<T> {
  reactants: T[];
  agents: T[];
  products: T[];
}

/** A reaction SMILES at its two arrows: the > of a dative bond, N->[Cu], is a bond's. */
const splitArrows = (t: string): string[] => t.replace(/->/g, '-\u0001').split('>').map((p) => p.replace(/\u0001/g, '>'));
/**
 * A line starting with a CXSMILES, in the way of a pattern's match: the text, the SMILES, what is
 * between the bars, and what comes after the closing bar (nothing, or a list's name); null for any
 * other text. The block ends at its first bar outside $…$ atom labels, whose text may hold one, so a
 * second |…| on the line, another structure's or a remark's, is never part of it. The one place that
 * finds a block: typed and pasted text, reactions and SMILES lists all read it here.
 */
export function cxMatch(text: string): [text: string, smiles: string, extras: string, after: string] | null {
  const head = /^(\S+)\s+\|/.exec(text);
  if (!head) return null;
  const from = head[0].length;
  // (labels are a whole field, from its first $ to a $ before the next comma or the closing bar: a
  // $ anywhere else, a remark's price, is only a character)
  const labels = /\$[^$\n\r\u2028\u2029]*\$(?=[,|])/y;
  let end = text.indexOf('|', from);
  for (let i = from; i < end;) {
    labels.lastIndex = i;
    if (text[i] === '$' && labels.test(text)) { i = labels.lastIndex; if (i > end) end = text.indexOf('|', i); }
    const comma = text.indexOf(',', i);
    if (comma < 0) break;
    i = comma + 1;
  }
  if (end < 0 || /[\n\r\u2028\u2029]/.test(text.slice(from, end))) return null;
  return [text, head[1], text.slice(from, end), text.slice(end + 1)];
}

/** Is this text a reaction SMILES (two '>' and SMILES characters, nothing else)? */
export function isReactionSmiles(text: string): boolean {
  // (CXSMILES extras, " |…|", taken off the end)
  const cx = cxMatch(text.trim());
  if (cx?.[3]) return false;
  const t = cx ? cx[1] : text.trim();
  if (!t) return false;
  const parts = splitArrows(t).map((p) => p.replace(/->|<-/g, '-'));
  return parts.length === 3 && (parts[0] !== '' || parts[2] !== '') && parts.every((p) => /^[A-Za-z0-9@+\-[\]()=#$%/\\.:*~]*$/.test(p));
}

const SMILES_CHARS = /^[A-Za-z0-9@+\-[\]()=#$%/\\.:*~]+$/;

/**
 * A ChemAxon Extended SMILES (CXSMILES): a SMILES, a space, then extras between bars (enhanced
 * stereo a:, &1:, o1:; coordinates (…); atom labels $…$; radicals ^1:…; S-groups Sg:…). Null for
 * anything else. From ChemAxon's "ChemAxon Extended SMILES and SMARTS" documentation.
 */
export function cxSmiles(text: string): { smiles: string; extras: string } | null {
  const m = cxMatch(text.trim());
  // (a dative bond, N->[Cu] or [Cu]<-N, is a bond, not a reaction's arrow)
  const plain = m && !m[3] ? m[1].replace(/->|<-/g, '-') : '';
  return m && SMILES_CHARS.test(plain) && !plain.includes('>') ? { smiles: m[1], extras: m[2] } : null;
}

/**
 * For each species of a reaction CXSMILES split by splitReactionSmiles, its and/or groups as its
 * molfile numbers them (`atoms`: the molfile's atoms in order, each with its element and its
 * group; the engine numbers each molecule's groups from 1) to the group's number in the reaction
 * ("and1" → 2 for |&2:…|), so the species of one paste share a group only where the reaction does.
 * The CXSMILES counts every atom written, an explicit [H] too, but the engine drops most explicit
 * hydrogens from its molfile, so atoms are matched by their place among the atoms other than
 * hydrogen (a hydrogen is never a stereocentre); outside review of #1078. Every group the molfile
 * has gets a number: one the reaction doesn't name is given a number of its own, after all the
 * reaction's, never its local number, which may be another group's in the reaction.
 */
export function reactionGroupNames(species: readonly string[], atoms: readonly (readonly ({ sym?: string; enh?: { type: string; group?: number } } | undefined)[])[]): Map<string, number>[] {
  const top = { and: 0, or: 0 };
  const maps = species.map((t, k) => {
    const local = new Map<string, number>();
    const cx = cxSmiles(t);
    if (!cx) return local;
    // the molfile's atoms other than hydrogen, in order, and which of the SMILES atoms are hydrogens
    const heavy = (atoms[k] ?? []).filter((a) => a?.sym !== 'H');
    const rank: number[] = [];
    let n = 0;
    for (const tok of smilesAtoms(cx.smiles)) rank.push(/^\[\d*H(?![a-z])/.test(tok) ? -1 : n++);
    let cur: { type: 'and' | 'or'; n: number } | null = null;
    for (const tok of cx.extras.split(',')) {
      const f = /^(a|&\d+|o\d+):(\d+)$/.exec(tok);
      let at: number;
      if (f) { cur = f[1] === 'a' ? null : { type: f[1][0] === '&' ? 'and' : 'or', n: +f[1].slice(1) }; at = +f[2]; }
      else if (/^\d+$/.test(tok)) at = +tok;
      else { cur = null; continue; }
      if (!cur) continue;
      top[cur.type] = Math.max(top[cur.type], cur.n);
      const r = rank[at];
      const e = r === undefined || r < 0 ? undefined : heavy[r]?.enh;
      if (e && e.type === cur.type) local.set(cur.type + (e.group ?? 1), cur.n);
    }
    return local;
  });
  // (a group of the molfile's that no atom of the reaction's groups led to)
  maps.forEach((local, k) => {
    for (const a of atoms[k] ?? []) {
      const e = a?.enh;
      if (!e || (e.type !== 'and' && e.type !== 'or')) continue;
      const key = e.type + (e.group ?? 1);
      if (!local.has(key)) local.set(key, ++top[e.type]);
    }
  });
  return maps;
}

/** A field that a semicolon can come before: one with a name of ChemAxon's (its text may have others: Sg:n:3,4:a;b:ht), coordinates or $ labels. */
const CX_AFTER_SEMICOLON = /^;*\s*(?:(?:Sg|SgD|SgH|atomProp|ctu|[ctmrfus]|rb|[wW][UD]?|LN|LO|LP|lp|[CH]|RG|LOG|a|[&o]\d+|\^\d):|r(?=$|[,;])|[($])/;

/** A CXSMILES field that starts with a name and a colon (Sg:, &1:, atomProp:). */
const CX_NAMED = /^[A-Za-z&^][\w&^]*:/;

/**
 * The fields of a CXSMILES block (what is between the bars), each as written. A comma inside
 * coordinates (…) or atom labels and values $…$ doesn't end a field, and an index list after a comma
 * (&1:1,7; Sg:n:3,4::ht) stays with the field it belongs to: a new field starts with a name, never
 * a digit (ChemAxon, "ChemAxon Extended SMILES and SMARTS"). Nor does a comma in the text of an atom
 * property or of S-group data (atomProp:0.note.a,b; SgD::note:hello, world) before a piece with no
 * name and colon of its own. A $ or ( never closed is read as though it weren't there: split at
 * every comma.
 */
export function cxFields(extras: string): string[] {
  let parts: string[] = [];
  let depth = 0, dollar = false, cur = '';
  // (whether the field being read holds a text of its own, which may have a semicolon in it)
  let text = false, start = true;
  for (let i = 0; i < extras.length; i++) {
    const ch = extras[i];
    if (start) { const name = CX_NAMED.exec(extras.slice(i, i + 40).trimStart()); if (name) text = /^(?:atomProp|SgD):/.test(name[0]); else if (/^\s*[($]/.test(extras.slice(i, i + 4))) text = false; start = false; }
    if (ch === '$') dollar = !dollar;
    else if (!dollar && ch === '(') depth++;
    else if (!dollar && ch === ')') depth = Math.max(0, depth - 1);
    // (some programs part two fields with a semicolon)
    const ends = !depth && !dollar && (ch === ',' || (ch === ';' && !text && CX_AFTER_SEMICOLON.test(extras.slice(i + 1, i + 40))));
    if (ends && ch === ';' && !cur.trim()) { start = true; continue; }
    if (ends) { parts.push(cur); cur = ''; start = true; } else cur += ch;
  }
  parts.push(cur);
  // (a $ or ( left open, text cut short or mistyped: split at every comma instead, so the fields
  // after it, LO: or Sg:, are still found by their names)
  if (depth || dollar) parts = extras.split(',');
  const fields: string[] = [];
  for (const t of parts.map((x) => x.trim())) {
    if (!t) continue;
    const last = fields[fields.length - 1];
    if (last !== undefined && (/^\d/.test(t) || (/^(?:atomProp|SgD):/.test(last) && !/^[($]/.test(t) && !CX_NAMED.test(t)))) fields[fields.length - 1] += ',' + t;
    else fields.push(t);
  }
  return fields;
}

/**
 * A CXSMILES as the chemistry engine reads it, with a comma between two fields a semicolon parts: at one the engine drops the field after
 * it, or takes it for part of the last. Any other text (a plain SMILES, a molfile) is as it was.
 */
export function cxForEngine(text: string): string {
  const cx = text.includes(';') ? cxSmiles(text) : null;
  return cx?.extras.includes(';') ? `${cx.smiles} |${cxFields(cx.extras).join(',')}|` : text;
}

/** A CXSMILES field's name: "(" for coordinates, "$" for atom labels, "$_AV" for atom values, else what is before its first colon (Sg, LN, m, &1). */
export const cxFieldName = (f: string): string => (f.startsWith('(') ? '(' : f.startsWith('$_AV:') ? '$_AV' : f.startsWith('$') ? '$' : /^[^:]*/.exec(f)![0]);

/** A field's name for a note, a long one shortened, so a pasted text can't fill the note. */
const shortName = (n: string) => (n.length > 20 ? `${n.slice(0, 20)}…` : n);

/** A CXSMILES field in words, by its name (ChemAxon's field list), for saying what was left out. */
export function cxFieldWords(name: string): string {
  if (/^Sg[DH]?$/.test(name)) return 'S-groups (polymer brackets, data)';
  const known: Record<string, string> = {
    'LN': 'link nodes', 'LO': 'ligand orders', '$_AV': 'atom values', 'atomProp': 'atom properties', '(': 'coordinates', '$': 'atom labels',
    'm': 'multicenter or variable attachment bonds', 'C': 'coordination bonds', 'H': 'hydrogen bonds', 'f': 'fragment groups',
    'r': 'relative stereo', 'a': 'stereo groups', 'c': 'double-bond stereo', 't': 'double-bond stereo', 'ctu': 'double-bond stereo',
    'w': 'wavy bonds', 'wU': 'wedge bonds', 'wD': 'wedge bonds', 'rb': 'query features', 'u': 'query features', 's': 'query features',
  };
  if (known[name]) return known[name];
  if (/^[&o]\d+$/.test(name)) return 'stereo groups';
  if (/^\^\d+$/.test(name)) return 'radicals';
  return `"${shortName(name)}"`;
}

/**
 * The CXSMILES extras a drawing has no place for, by name: polymer and other S-groups (Sg, SgD,
 * SgH), link nodes (LN), and atom values and lists that are query features (LO, $_AV:). Enhanced
 * stereo, coordinates, atom labels (R1, aliases), radicals, coordination bonds and multicenter bonds
 * (m:, a hapto bond to a ring, read as one) are kept. Atom properties (atomProp) and any field the
 * chemistry engine's reader doesn't know (CX_KNOWN) are left out too. Read field by field (cxFields), so a name
 * inside coordinates or a label is not taken for a field.
 */
export function cxSmilesLeftOut(extras: string): string[] {
  const fields = cxFields(extras), names = new Set(fields.map(cxFieldName));
  const out: string[] = [];
  if ([...names].some((n) => /^Sg[DH]?$/.test(n))) out.push('S-groups (polymer brackets, data)');
  if (names.has('LN')) out.push('link nodes');
  if (names.has('LO')) out.push('ligand orders');
  if (names.has('$_AV')) out.push('atom values');
  if (names.has('atomProp')) out.push('atom properties');
  // (a field the chemistry engine's CXSMILES reader doesn't know is left out too: named, so it is seen)
  const unread = [...new Set(fields.filter((f) => CX_NAMED.test(f)).map(cxFieldName))].filter((n) => !CX_KNOWN.test(n));
  if (unread.length) out.push(`${unread.length > 1 ? 'fields' : 'field'} ${unread.slice(0, 3).map(shortName).join(', ')}${unread.length > 3 ? ' and more' : ''}`);
  return out;
}

/**
 * The CXSMILES field names the chemistry engine's reader knows (RDKit's CXSMILES support, after the
 * ChemAxon CXSMILES documentation): enhanced stereo (a, &n, on, r), radicals (^n), coordination and
 * hydrogen bonds (C, H), wedges and double-bond marks (wU, wD, w, c, t, ctu), variable attachments
 * (m), S-groups (Sg, SgD, SgH), link nodes (LN), ligand orders (LO), fragment groups (f), R-group
 * definitions (RG) and atom properties (atomProp).
 */
const CX_KNOWN = /^(?:a|&\d+|o\d+|r|\^\d|C|H|wU|wD|w|c|t|ctu|m|Sg|SgD|SgH|LN|LO|f|RG|atomProp)$/;

/** A SMILES from an AI model without the spaces it may have round the dots of a salt ("[NH4+] .[Cl-]"): the engine reads one only up to its first space. */
export function closedSmiles(text: string): string {
  const t = text.trim(), at = t.indexOf('|'), smiles = at < 0 ? t : t.slice(0, at);
  return smiles.replace(/\s*\.\s+|\s+\./g, '.') + (at < 0 ? '' : t.slice(at));
}
/** What stands after a SMILES's first space, which the engine doesn't read ('' for nothing, or a CXSMILES's |…|). */
export const afterSmiles = (text: string): string => /^\S+\s+([^|\s][\s\S]*)$/.exec(text.trim())?.[1] ?? '';

/**
 * What a SMILES or CXSMILES typed or pasted has that a drawing leaves out, as a sentence ("Its CXSMILES
 * link nodes were left out, ..."); empty when nothing is. Every path that draws a SMILES says it, as
 * pasting one does. An SD file's text put where one structure goes has its first record drawn: the
 * others are said here too, so each of those paths says them. `before`: said before it is drawn (the
 * Assistant's card), as what will be left out.
 */
export function cxLeftOutNote(text: string, before = false): string {
  if (text.includes('$$$$')) {
    const n = sdRecords(text.replace(/\r\n?/g, '\n')).filter((r) => r.includes('M  END')).length;
    return n > 1 ? `Only the first of ${n.toLocaleString('en-US')} structures ${before ? 'will be' : 'was'} used.` : '';
  }
  const cx = cxSmiles(text.trim());
  const out = cx ? cxSmilesLeftOut(cx.extras) : [];
  const one = out.length === 1 && out[0].startsWith('field ');
  if (before) return out.length ? `Its CXSMILES ${out.join(', ')} will be left out, as a drawing cannot show ${one ? 'it' : 'them'}.` : '';
  return out.length ? `Its CXSMILES ${out.join(', ')} ${one ? 'was' : 'were'} left out, as a drawing cannot show ${one ? 'it' : 'them'}, so check that the structure drawn is the one meant.` : '';
}

/**
 * The species of a reaction SMILES. A CXSMILES block after the reaction (|…|) has its enhanced
 * stereo (a:, &n:, on:, with atom indices counted across the reaction in the order written:
 * reactants, agents, products) given back to each species, which then reads as its own CXSMILES
 * (C[C@H](N)C(=O)O |&1:1|): the inverse of reactionSmiles. Each and/or group keeps the name it has
 * in the reaction, so a group spanning two species (|&1:1,7|) is still one group when the species
 * are pasted together (reactionGroupNames; outside review of #976). Fields with no place in one
 * species (fragment groups f:, coordinates, labels…) are left out, and named in `leftOut` when it
 * is given.
 */
export function splitReactionSmiles(text: string, leftOut?: string[]): ReactionParts<string> {
  const cx = cxMatch(text.trim()), m = cx?.[3] ? null : cx;
  const [r, a, p] = splitArrows(m ? m[1] : text.trim());
  const each = (s: string | undefined) => (s ?? '').split('.').filter(Boolean);
  const parts = { reactants: each(r), agents: each(a), products: each(p) };
  if (!m) return parts;
  // where each species' atoms start, counted across the reaction
  const all = [...parts.reactants, ...parts.agents, ...parts.products];
  const starts: number[] = [];
  let total = 0;
  for (const x of all) { starts.push(total); total += smilesAtomCount(x); }
  const speciesOf = (i: number) => { let k = -1; while (k + 1 < starts.length && starts[k + 1] <= i) k++; return k; };
  // each species' fields, in the order first met: the group names of the reaction and local atom indices
  const own: { name: string; ids: number[] }[][] = all.map(() => []);
  const unmapped = new Set<string>();
  const add = (name: string, i: number) => {
    const k = speciesOf(i);
    if (k < 0 || i >= total) { unmapped.add('stereo groups'); return; }
    let f = own[k].find((x) => x.name === name);
    if (!f) own[k].push(f = { name, ids: [] });
    f.ids.push(i - starts[k]);
  };
  // a:i,j  &n:i,j  on:i,j: a field's name and its indices, joined by commas; any other field (a
  // multicenter bond m:, whose ring and metal are species of their own here, coordinates, labels) is named
  for (const fld of cxFields(m[2])) {
    const f = /^(a|&\d+|o\d+):(\d+(?:,\d+)*)$/.exec(fld);
    if (f) { for (const i of f[2].split(',')) add(f[1], +i); continue; }
    unmapped.add(cxFieldWords(cxFieldName(fld)));
  }
  let k = 0;
  const back = (xs: string[]) => xs.map((x) => { const fs = own[k++]; return fs.length ? `${x} |${fs.map((f) => `${f.name}:${f.ids.join(',')}`).join(',')}|` : x; });
  if (leftOut) leftOut.push(...unmapped);
  return { reactants: back(parts.reactants), agents: back(parts.agents), products: back(parts.products) };
}

/** The atoms of a SMILES, in the order they are written: bracket atoms, the organic subset and *. */
export function smilesAtoms(smiles: string): string[] {
  return smiles.match(/\[[^\][]*\]|Br|Cl|[BCNOPSFI]|[bcnops]|\*/g) ?? [];
}

function smilesAtomCount(smiles: string): number {
  return smilesAtoms(smiles).length;
}

/**
 * A CXSMILES the engine wrote for a molfile, with its and/or groups named as the molfile names them
 * (MDLV30/STERAC3 → &3) rather than numbered from 1 in the order the SMILES meets them, so that
 * species written one at a time keep the drawing's groups (a group spanning two species is one
 * group in their reaction; outside review of #1078). `withCoords` is the same CXSMILES with its
 * coordinates, (x,y,z;…), which say which of the molfile's atoms each SMILES atom is. The CXSMILES
 * as it was when it has no and/or groups; null when a group's atom can't be matched (two atoms at one
 * place), so the caller numbers the reaction's groups species by species instead, never mixing the
 * two ways of naming them (review of #1078).
 */
export function groupsAsInMolblock(cx: string, withCoords: string, molblock: string): string | null {
  const plain = cxSmiles(cx), coords = cxSmiles(withCoords);
  if (!plain || !/(^|,)[&o]\d+:/.test(plain.extras)) return cx;
  if (!coords || plain.smiles !== coords.smiles) return null;
  const c = /^\(([^)]*)\)/.exec(coords.extras);
  if (!c) return null;
  const at = c[1].split(';').map((t) => t.split(',').map((v) => parseFloat(v) || 0));
  // the molfile's V3000 atoms and its and/or collections (a line ending in "-" goes on to the next)
  const v30Raw = molblock.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.startsWith('M  V30 '));
  const indent = v30Indent(v30Raw);
  const v30 = v30Raw
    // (spaces after a "-" don't stop it going on, as v30Indent has it)
    .map((l) => l.trimEnd())
    .reduce<string[]>((out, l) => { if (out.length && out[out.length - 1].endsWith('-')) out[out.length - 1] = out[out.length - 1].slice(0, -1) + v30Continued(l, indent); else out.push(l.slice(7)); return out; }, [])
    .map((l) => l.trim());
  const xy: [number, number][] = [];
  const name = new Map<number, string>();
  let inAtoms = false;
  for (const l of v30) {
    if (l === 'BEGIN ATOM') { inAtoms = true; continue; }
    if (l === 'END ATOM') { inAtoms = false; continue; }
    if (inAtoms) { const f = l.trim().split(/\s+/); xy[+f[0] - 1] = [parseFloat(f[2]) || 0, parseFloat(f[3]) || 0]; continue; }
    const g = /^MDLV30\/STE(RAC|REL)(\d+) ATOMS=\(\d+((?: \d+)*)\)/.exec(l);
    if (g) for (const k of g[3].trim().split(/\s+/)) name.set(+k - 1, (g[1] === 'RAC' ? '&' : 'o') + g[2]);
  }
  // each SMILES atom's molfile atom: the nearest one, nearer than a quarter of the closest two of
  // the molfile's atoms are to each other, so the match is the only one; the engine writes fewer
  // decimals far from the origin (two at about 1,400), which this allows (review of #1078)
  const pts = xy.filter(Boolean);
  let gap = Infinity;
  for (let k = 0; k < pts.length; k++) for (let j = k + 1; j < pts.length; j++) gap = Math.min(gap, Math.hypot(pts[k][0] - pts[j][0], pts[k][1] - pts[j][1]));
  const within = gap === Infinity ? 0.5 : gap / 4;
  const molAtom = (i: number): number => {
    const p = at[i];
    if (!p || !(within > 0)) return -1;
    let best = -1, d = within;
    xy.forEach((q, k) => { if (!q) return; const e = Math.hypot(q[0] - p[0], q[1] - p[1]); if (e < d) { d = e; best = k; } });
    return best;
  };
  const renamed = new Map<string, string>();
  let field: string | null = null;
  for (const tok of plain.extras.split(',')) {
    const f = /^(a|&\d+|o\d+):(\d+)$/.exec(tok);
    let i: number;
    if (f) { field = f[1]; i = +f[2]; } else if (field && /^\d+$/.test(tok)) i = +tok; else { field = null; continue; }
    if (field === 'a' || renamed.has(field)) continue;
    const n = name.get(molAtom(i));
    if (!n || n[0] !== field[0]) return null;
    renamed.set(field, n);
  }
  return `${plain.smiles} |${plain.extras.replace(/(^|,)(&\d+|o\d+):/g, (_m, lead: string, g: string) => `${lead}${renamed.get(g) ?? g}:`)}|`;
}

/**
 * One species' SMILES for a reaction, where whose naming its and/or groups follow has to be said:
 * `own` means they are numbered as that species' own (a polymer written on its own), not as the
 * drawing names them across the reaction.
 */
export interface SpeciesSmiles {
  smiles: string;
  own?: boolean;
}

/**
 * A reaction SMILES from each species' SMILES. A species given as CXSMILES with enhanced stereo
 * (C[C@H](N)C(=O)O |&1:1|, as the engine writes one with an and/or group) has its extras moved
 * into one |…| block after the whole reaction, as ChemAxon's CXSMILES has it for reactions: atom
 * indices counted across the reaction in the order written (reactants, agents, products), and each
 * species' and/or groups numbered on, so two species' &1 don't become one group (with `shared`,
 * the same name in two species is one group). A polymer's repeat groups (Sg:n:1,2:n:ht) are kept too, their
 * atoms counted on. Extras of any other kind are left out (the engine writes only enhanced stereo here).
 */
export function reactionSmiles(parts: ReactionParts<string | SpeciesSmiles>, shared = false): string {
  let offset = 0;
  const next = { '&': 0, o: 0 };
  // (`shared`: the species' groups are named across the reaction already, as the drawing names
  // them (groupsAsInMolblock), so the same name in two species is one group, numbered once)
  const across = new Map<string, string>();
  // (the fields in the order first met; one a: field for every absolute centre)
  const fields: { name: string; ids: number[] }[] = [], units: string[] = [];
  const side = (list: (string | SpeciesSmiles)[]) => list.map((e) => {
    const t = typeof e === 'string' ? e : e.smiles;
    // (this one's groups are numbered as its own, so they are renamed whatever the others do: a
    // polymer written on its own no longer takes the whole reaction's groups apart)
    const itsOwn = typeof e !== 'string' && !!e.own;
    const cx = cxSmiles(t);
    const smiles = cx ? cx.smiles : t.trim();
    if (cx) {
      for (const [, atoms, label] of cx.extras.matchAll(/(?:^|,)Sg:n:(\d{1,6}(?:,\d{1,6}){0,5000}):([\w-]{1,24}):ht(?=,|$)/g)) units.push(`Sg:n:${atoms.split(',').map((i) => +i + offset).join(',')}:${label}:ht`);
      // a:i,j  &n:i,j  on:i,j: a field's name and first index, then its other indices, joined by commas
      const own = shared && !itsOwn ? across : new Map<string, string>();
      let cur: number[] | null = null;
      for (const tok of cx.extras.split(',')) {
        const f = /^(a|&\d+|o\d+):(\d+)$/.exec(tok);
        if (f) {
          let name = 'a';
          if (f[1] !== 'a') {
            const kind = f[1][0] as '&' | 'o';
            if (!own.has(f[1])) own.set(f[1], `${kind}${++next[kind]}`);
            name = own.get(f[1])!;
          }
          let field = fields.find((x) => x.name === name);
          if (!field) fields.push(field = { name, ids: [] });
          cur = field.ids;
          cur.push(+f[2] + offset);
        } else if (cur && /^\d+$/.test(tok)) cur.push(+tok + offset);
        else cur = null;
      }
    }
    offset += smilesAtomCount(smiles);
    return smiles;
  }).join('.');
  const r = side(parts.reactants), a = side(parts.agents), p = side(parts.products);
  return `${r}>${a}>${p}${fields.length || units.length ? ` |${[...fields.map((x) => `${x.name}:${x.ids.join(',')}`), ...units].join(',')}|` : ''}`;
}

/** Is this text an RXN file? */
export const isRxn = (text: string): boolean => text.trimStart().startsWith('$RXN');

const i3 = (n: number) => String(n).padStart(3, ' ');
/** The most molecules the counts line of a V2000 RXN file can give for one part of a reaction. */
const MAX_RXN_COUNT = 999;

/** An RXN file (V2000) from molfiles; agents are counted on the counts line as many programs do. */
export function rxnBlock(parts: ReactionParts<string>, name = ''): string {
  // (the counts line has three columns for each number: a larger count would write over its neighbor and read back as another reaction)
  if (Math.max(parts.reactants.length, parts.products.length, parts.agents.length) > MAX_RXN_COUNT) throw new Error(`An RXN file holds at most ${MAX_RXN_COUNT} molecules in each part of a reaction.`);
  const counts = `${i3(parts.reactants.length)}${i3(parts.products.length)}${parts.agents.length ? i3(parts.agents.length) : ''}`;
  const mol = (m: string) => `$MOL\n${m.endsWith('\n') ? m : m + '\n'}`;
  // (line 3: six columns of initials, then the program name in nine; BIOVIA CTfile Formats, RXN header)
  return `$RXN\n${name}\n      Chemweave\n\n${counts}\n` + [...parts.reactants, ...parts.products, ...parts.agents].map(mol).join('');
}

const BEGIN_CTAB = 'M  V30 BEGIN CTAB', END_CTAB = 'M  V30 END CTAB';

/** Does this molfile hold a V3000 connection table? */
export const isV3000Molfile = (molblock: string): boolean => (molblock.split('\n')[3] ?? '').includes('V3000');

/**
 * An RXN V3000 file from V3000 molfiles (BIOVIA CTfile Formats, "Rxnfile format V3000"): after the
 * `$RXN V3000` header and the counts line, each part's connection tables stand one after another
 * between `BEGIN REACTANT` and `END REACTANT` (and PRODUCT, AGENT). Unlike V2000 it can hold what
 * V2000 can't, the enhanced stereo collections (MDLV30/STERACn, MDLV30/STERELn) among them.
 */
export function rxnBlockV3000(parts: ReactionParts<string>, name = ''): string {
  const ctab = (m: string): string[] => {
    const lines = m.replace(/\r\n?/g, '\n').split('\n');
    const from = lines.findIndex((l) => l.startsWith(BEGIN_CTAB)), to = lines.findIndex((l) => l.startsWith(END_CTAB));
    if (!isV3000Molfile(m) || from < 0 || to < from) throw new Error('An RXN V3000 file is made of V3000 molfiles.');
    return lines.slice(from, to + 1);
  };
  const block = (tag: string, ms: string[]) => (ms.length ? [`M  V30 BEGIN ${tag}`, ...ms.flatMap(ctab), `M  V30 END ${tag}`] : []);
  return ['$RXN V3000', name, '      Chemweave', '',
    `M  V30 COUNTS ${parts.reactants.length} ${parts.products.length}${parts.agents.length ? ` ${parts.agents.length}` : ''}`,
    ...block('REACTANT', parts.reactants), ...block('PRODUCT', parts.products), ...block('AGENT', parts.agents), 'M  END', ''].join('\n');
}

/**
 * Whether an RXN file was written by Chemweave (its program line, the third, as rxnBlock and rxnBlockV3000 write
 * it): only then are its species' and/or stereo groups numbered across the reaction, a group spanning two species
 * one group. Another program's numbers each species' groups from 1 on their own, as a molfile does.
 */
export function rxnWrittenHere(text: string): boolean {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const at = lines.findIndex((l) => l.trimStart().startsWith('$RXN'));
  return at >= 0 && lines[at + 2]?.trim() === 'Chemweave';
}

/** A V3000 line's text after "M  V30" (any spaces after it allowed), or null for a line that isn't one. */
export const v30Line = (l: string): string | null => (l.startsWith('M  V30 ') ? l.slice(7).trimStart() : null);
/**
 * The spaces every line of a V3000 block has after "M  V30 " (0 for one written as BIOVIA CTfile
 * Formats gives it; a writer that indents gives every line more), its continuation lines not counted.
 */
export function v30Indent(lines: readonly string[]): number {
  let least = Infinity, cont = false;
  for (const l of lines) {
    if (!l.startsWith('M  V30 ')) { cont = false; continue; }
    if (!cont) least = Math.min(least, l.length - 7 - l.slice(7).trimStart().length);
    // (spaces after the "-" don't stop it going on, as the molfile reader has it)
    cont = l.trimEnd().endsWith('-');
  }
  return Number.isFinite(least) ? least : 0;
}
/**
 * A continuation line's text after "M  V30 ", without the block's indent (v30Indent): a value
 * wrapped there (CHG=- then "M  V30   1") joins up whole, while a space the wrap left at its start
 * (past the indent) is kept.
 */
export const v30Continued = (l: string, indent: number): string => {
  const t = l.slice(7);
  return indent && t.startsWith(' '.repeat(indent)) ? t.slice(indent) : t;
};
/** A V3000 keyword line's words, one space apart ("BEGIN REACTANT"). */
export const v30Words = (l: string): string | null => v30Line(l)?.trim().split(/\s+/).join(' ') ?? null;

/**
 * The molfiles (V3000) of an RXN V3000 file, or null when it can't be read (BIOVIA CTfile Formats,
 * V3000 Rxnfile: the `$RXN V3000` line, the reaction's name, the program line and a comment, then on
 * the fifth line the counts, `M  V30 COUNTS` with the reactants, products and agents; each part's
 * connection tables between `M  V30 BEGIN REACTANT` and `M  V30 END REACTANT`, and so on).
 */
function parseRxnV3000(lines: string[], at: number): ReactionParts<string> | null {
  const counts = v30Words(lines[at + 4] ?? '');
  if (!counts?.startsWith('COUNTS ')) return null;
  const n = counts.slice('COUNTS '.length).split(' ').map((x) => parseInt(x, 10));
  // (no agent count: any agents are kept, as readRxnFile has it)
  if (n.length < 2 || n.slice(0, 3).some((x) => !Number.isFinite(x) || x < 0)) return null;
  const parts: ReactionParts<string> = { reactants: [], products: [], agents: [] };
  const ours = lines[at + 2]?.trim() === 'Chemweave';
  const blocks: Record<string, string[]> = { REACTANT: parts.reactants, PRODUCT: parts.products, AGENT: parts.agents };
  let into: string[] | null = null;
  for (let i = at + 5; i < lines.length && !RD_RECORD.test(lines[i]); i++) {
    const w = v30Words(lines[i]);
    if (w === null) continue;
    const [verb, what] = w.split(' ');
    if (verb === 'BEGIN' && Object.hasOwn(blocks, what)) into = blocks[what];
    else if (verb === 'END' && Object.hasOwn(blocks, what)) into = null;
    else if (into && w === 'BEGIN CTAB') {
      let j = i;
      while (j < lines.length && v30Words(lines[j]) !== 'END CTAB') j++;
      if (j >= lines.length) return null;
      // (each line as "M  V30 " and its text, so the molfile reader takes lines written with more
      // spaces; a continuation line after "-" without only the block's indent, so a space the wrap
      // left at its start is kept)
      const block = lines.slice(i, j + 1);
      const indent = v30Indent(block);
      const ctab = block.map((l, k, arr) => {
        const prev = k > 0 ? arr[k - 1] : '';
        if (l.startsWith('M  V30 ') && prev.startsWith('M  V30 ') && prev.trimEnd().endsWith('-')) return 'M  V30 ' + v30Continued(l, indent);
        const t = v30Line(l);
        return t === null ? l : 'M  V30 ' + t;
      });
      // (the program line Chemweave's own, as its reader takes its own molfiles, only for a file it wrote; left blank
      // for another program's)
      into.push(['', ours ? '  Chemweave' : '', '', '  0  0  0     0  0            999 V3000', ...ctab, 'M  END', ''].join('\n'));
      i = j;
    }
  }
  // (every species the counts line names: a file cut short is not read as a smaller reaction)
  if (parts.reactants.length !== n[0] || parts.products.length !== n[1] || (n[2] !== undefined && parts.agents.length !== n[2])) return null;
  return parts;
}

/**
 * The fixed-width molecule counts of a V2000 RXN file. The agent count is optional: `na` is null when it
 * is blank or not a number, and the molecules past the reactants and products are then the agents.
 */
export function rxnV2000Counts(counts: string): { nr: number; np: number; na: number | null } | null {
  const nr = parseInt(counts.slice(0, 3), 10), np = parseInt(counts.slice(3, 6), 10);
  const agents = parseInt(counts.slice(6, 9), 10);
  const na = Number.isFinite(agents) ? agents : null;
  if (!Number.isFinite(nr) || !Number.isFinite(np) || nr < 0 || np < 0 || (na ?? 0) < 0) return null;
  return { nr, np, na };
}

/** Where the next record of an RD file starts (a reaction, or a field of data): the lines from here on are not this reaction's molecules. */
export const RD_RECORD = /^\s*\$(?:RXN|RFMT|MFMT|DTYPE)\b/;

/** The molfiles of an RXN file (V2000, or V3000 as rxnBlockV3000 writes it), or null when it can't be read. */
export function parseRxn(text: string): ReactionParts<string> | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let i = lines.findIndex((l) => l.trimStart().startsWith('$RXN'));
  if (i < 0) return null;
  if (lines[i].includes('V3000')) return parseRxnV3000(lines, i);
  const counts = rxnV2000Counts(lines[i + 4] ?? '');
  if (!counts) return null;
  const { nr, np, na } = counts;
  i += 5;
  const mols: string[] = [];
  while (i < lines.length && !RD_RECORD.test(lines[i])) {
    if (!lines[i].startsWith('$MOL')) { i++; continue; }
    const start = ++i;
    // (past its title, program and comment lines and its counts: a title can say M  END)
    i += 4;
    while (i < lines.length && !lines[i].startsWith('M  END')) i++;
    if (i >= lines.length) return null;
    mols.push(lines.slice(start, i + 1).join('\n') + '\n');
    i++;
  }
  // (every species the counts line names, agents too, and none besides: a file cut short is not read as a
  // smaller reaction, nor a molecule left out without a word, as the V3000 reader has it)
  if (mols.length < nr + np + (na ?? 0) || (na !== null && mols.length > nr + np + na)) return null;
  return { reactants: mols.slice(0, nr), products: mols.slice(nr, nr + np), agents: mols.slice(nr + np) };
}

/**
 * The and/or stereo groups of an RXN V3000 file by the numbers they would keep, given each species'
 * atoms: none where two species number their groups on their own (another program's file), as the
 * same number is then two groups and they are always renumbered.
 */
export function reactionFileGroups(text: string, species: readonly (readonly { enh?: { type: string; group?: number } }[])[]): { type: 'and' | 'or'; group: number }[] {
  if (!/^\s*\$RXN V3000/.test(text)) return [];
  const each = species.map((atoms) => atoms.flatMap(({ enh }) => (enh?.group !== undefined && (enh.type === 'and' || enh.type === 'or') ? [{ type: enh.type as 'and' | 'or', group: enh.group }] : [])));
  return rxnWrittenHere(text) || each.filter((g) => g.length).length < 2 ? each.flat() : [];
}
