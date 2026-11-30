// Reactions as text other programs read: reaction SMILES (reactants>agents>products, each side's
// species joined by dots) and MDL RXN files (V2000: a $RXN header, the counts of reactants and
// products, then each species as a $MOL molfile). Agents are what is written over the arrow.

export interface ReactionParts<T> {
  reactants: T[];
  agents: T[];
  products: T[];
}

/** Is this text a reaction SMILES (two '>' and SMILES characters, nothing else)? */
export function isReactionSmiles(text: string): boolean {
  const t = text.trim().replace(/\s+\|.*\|$/, '');
  if (!t || /\s/.test(t)) return false;
  const parts = t.split('>');
  return parts.length === 3 && (parts[0] !== '' || parts[2] !== '') && parts.every((p) => /^[A-Za-z0-9@+\-[\]()=#$%/\\.:*~]*$/.test(p));
}

const SMILES_CHARS = /^[A-Za-z0-9@+\-[\]()=#$%/\\.:*~]+$/;

/**
 * A ChemAxon Extended SMILES (CXSMILES): a SMILES, a space, then extras between bars (enhanced
 * stereo a:, &1:, o1:; coordinates (…); atom labels $…$; radicals ^1:…; S-groups Sg:…). Null for
 * anything else. From ChemAxon's "ChemAxon Extended SMILES and SMARTS" documentation.
 */
export function cxSmiles(text: string): { smiles: string; extras: string } | null {
  const m = /^(\S+)\s+\|(.*)\|$/.exec(text.trim());
  return m && SMILES_CHARS.test(m[1]) && !m[1].includes('>') ? { smiles: m[1], extras: m[2] } : null;
}

/**
 * The CXSMILES extras a drawing has no place for, by name: polymer and other S-groups (Sg, SgD,
 * SgH), link nodes (LN), and atom values and lists that are query features (LO, $_AV:). Enhanced
 * stereo, coordinates, atom labels (R1, aliases), radicals and coordination bonds are kept.
 */
export function cxSmilesLeftOut(extras: string): string[] {
  const out: string[] = [];
  if (/(^|,)Sg[DH]?:/.test(extras)) out.push('S-groups (polymer brackets, data)');
  if (/(^|,)LN:/.test(extras)) out.push('link nodes');
  if (/(^|,)LO:/.test(extras)) out.push('ligand orders');
  if (/\$_AV:/.test(extras)) out.push('atom values');
  return out;
}

/** The species of a reaction SMILES. CXSMILES extensions (|…|) are dropped. */
export function splitReactionSmiles(text: string): ReactionParts<string> {
  const t = text.trim().replace(/\s+\|.*\|$/, '');
  const [r, a, p] = t.split('>');
  const each = (s: string) => s.split('.').filter(Boolean);
  return { reactants: each(r), agents: each(a), products: each(p) };
}

/** The atoms of a SMILES, in the order they are written: bracket atoms, the organic subset and *. */
function smilesAtomCount(smiles: string): number {
  return (smiles.match(/\[[^\]]*\]|Br|Cl|[BCNOPSFI]|[bcnops]|\*/g) ?? []).length;
}

/**
 * A reaction SMILES from each species' SMILES. A species given as CXSMILES with enhanced stereo
 * (C[C@H](N)C(=O)O |&1:1|, as the engine writes one with an and/or group) has its extras moved
 * into one |…| block after the whole reaction, as ChemAxon's CXSMILES has it for reactions: atom
 * indices counted across the reaction in the order written (reactants, agents, products), and each
 * species' and/or groups numbered on, so two species' &1 don't become one group. Extras of any
 * other kind are left out (the engine writes only enhanced stereo here).
 */
export function reactionSmiles(parts: ReactionParts<string>): string {
  let offset = 0;
  const next = { '&': 0, o: 0 };
  // (the fields in the order first met; one a: field for every absolute centre)
  const fields: { name: string; ids: number[] }[] = [];
  const side = (list: string[]) => list.map((t) => {
    const cx = cxSmiles(t);
    const smiles = cx ? cx.smiles : t.trim();
    if (cx) {
      // a:i,j  &n:i,j  on:i,j: a field's name and first index, then its other indices, joined by commas
      const own = new Map<string, string>();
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
  return `${r}>${a}>${p}${fields.length ? ` |${fields.map((x) => `${x.name}:${x.ids.join(',')}`).join(',')}|` : ''}`;
}

/** Is this text an RXN file? */
export const isRxn = (text: string): boolean => text.trimStart().startsWith('$RXN');

const i3 = (n: number) => String(n).padStart(3, ' ');

/** An RXN file (V2000) from molfiles; agents are counted on the counts line as many programs do. */
export function rxnBlock(parts: ReactionParts<string>, name = ''): string {
  const counts = `${i3(parts.reactants.length)}${i3(parts.products.length)}${parts.agents.length ? i3(parts.agents.length) : ''}`;
  const mol = (m: string) => `$MOL\n${m.endsWith('\n') ? m : m + '\n'}`;
  // (line 3: six columns of initials, then the program name in nine; BIOVIA CTfile Formats, RXN header)
  return `$RXN\n${name}\n      Chemweave\n\n${counts}\n` + [...parts.reactants, ...parts.products, ...parts.agents].map(mol).join('');
}

/** The molfiles of an RXN file (V2000), or null when it can't be read. */
export function parseRxn(text: string): ReactionParts<string> | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let i = lines.findIndex((l) => l.startsWith('$RXN'));
  if (i < 0 || lines[i].includes('V3000')) return null;
  const counts = lines[i + 4] ?? '';
  const nr = parseInt(counts.slice(0, 3), 10), np = parseInt(counts.slice(3, 6), 10);
  const na = parseInt(counts.slice(6, 9), 10) || 0;
  if (!Number.isFinite(nr) || !Number.isFinite(np)) return null;
  i += 5;
  const mols: string[] = [];
  while (i < lines.length) {
    if (!lines[i].startsWith('$MOL')) { i++; continue; }
    const start = ++i;
    while (i < lines.length && !lines[i].startsWith('M  END')) i++;
    if (i >= lines.length) return null;
    mols.push(lines.slice(start, i + 1).join('\n') + '\n');
    i++;
  }
  if (mols.length < nr + np) return null;
  return { reactants: mols.slice(0, nr), products: mols.slice(nr, nr + np), agents: mols.slice(nr + np, nr + np + na) };
}
