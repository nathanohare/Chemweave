// The H2 written beside IMes or IPr in a typed complex, with nothing between: the ring hydrogens of the saturated carbene (AuIPrH2Cl,
// SIPr), two hydrides (RuIPrH2(CO)3), or the hydrogens of the ligand after it, water or an amine (PdCl2IMesH2O, PdCl2IMesH2NPh). It is
// decided from the whole ligand written next, by what that ligand is, and a label where two readings fit is left unread, never guessed.

import { ligandByAbbr } from './ligands';

/** What the rest of the program knows of ligands and metals (elements.ts, which this file can't import from in turn). */
export interface LigandNames {
  /** Whether a name is that of a neutral ligand. */
  neutral(name: string): boolean;
}

/** A group of one bond by its abbreviation or a short formula. */
const GROUP_AT = /(?:(?:[inst]|[cn]yclo)?-?(?:Pr|Bu)|Mes|Me|Et|Ph|Cy|Bn|Bz|Ac|Ar|Ad|Dipp|Xyl|[omp]-?Tol|Tol|Np|Piv|Boc|Cbz|Fmoc|Ts|Tf|Ms|Ns|TMS|TES|TBS|TBDMS|TIPS|TBDPS|SiMe3|SiEt3|SiPh3|SitBuMe2|CH3|CF3|CD3|CH2(?:CH3|CF3|Ph|CH=CH2|CMe3|tBu)|CHMe2|CMe3|C2H5|C3H7|C4H9|C6H5|C6F5|C6D5|C6H11|C6H4(?:Me|OMe|CH3|OCH3|NMe2|NO2|CF3|F|Cl|Br))/y;
/** Whether a name is one of those and nothing more. */
const isGroup = (name: string): boolean => { GROUP_AT.lastIndex = 0; return /^(?:R|[Vv]inyl)$/.test(name) || GROUP_AT.exec(name)?.[0] === name; };
/** An allyl by its name, on an N; by itself it is a ligand, π-allyl. */
const ALLYL = /^(?:allyl|Allyl)$/;
/** What a group in brackets starts with where it is written out: its carbon, silicon, germanium, tin or boron, or the S or P of a sulfonyl or phosphoryl. */
const GROUP_START = /^(?:C(?![adelmnorsu](?![a-z])|[NO]$)|\d?-?[A-Z]?[a-z]?-?C\d|Si|Ge|Sn|B(?![a-z])|S\(?=?O|P\(?=?O(?![A-Z(])|P\(O\)|[34]-|[omp]-)/;
/** Anions that are a ligand of their own in brackets, and what an amide, a thiolate or another ligand starts with there. */
const ANION = /^(?:Cl|Br|I|F|H|CN|NC|SCN|NCS|NCO|OCN|N3|O|S|Cp\*?|Cp['′’]|[Aa]llyl|O[A-Z(2].*|O[inst]-?(?:Pr|Bu).*|N(?!i|b|p|d|a|e).*|S(?!i|n|m|c|e|O|\().*)$/;

/** The end of the brackets that open at `at`, or −1. */
function close(text: string, at: number): number {
  let depth = 0;
  for (let i = at; i < text.length; i++) { if (text[i] === '(') depth++; else if (text[i] === ')' && !--depth) return i; }
  return -1;
}

/** What a name in brackets is: a ligand with a bond of its own to the metal, a group that is on the atom before it, or neither for sure. */
function sortOf(name: string, names: LigandNames): 'ligand' | 'group' | null {
  if (isGroup(name)) return 'group';
  if (ligandByAbbr(name) || names.neutral(name) || ANION.test(name)) return 'ligand';
  return GROUP_START.test(name) ? 'group' : null;
}

/** The groups and hydrogens on an N written from `at`, NMe2, N(Me)(Ph), N(H)Ph or NMe2H: how many of each, and where they end. */
function groupsOn(text: string, at: number, names: LigandNames): { groups: number; hydrogens: number; end: number } {
  let groups = 0, hydrogens = 0;
  while (groups + hydrogens < 3) { // bounded: three at most
    let end = at, hydrogen = false;
    if (text[at] === '(') {
      const to = close(text, at), name = to < 0 ? '' : text.slice(at + 1, to);
      hydrogen = name === 'H';
      if (!hydrogen && !ALLYL.test(name) && sortOf(name, names) !== 'group') break;
      end = to + 1;
    } else if (/^H(?![a-z])/.test(text.slice(at, at + 2))) { hydrogen = true; end = at + 1; } else {
      GROUP_AT.lastIndex = at;
      const m = GROUP_AT.exec(text);
      if (!m) break;
      end = at + m[0].length;
    }
    const n = /^[23]?/.exec(text.slice(end))![0], count = Number(n || 1);
    if (hydrogen) hydrogens += count; else groups += count;
    at = end + n.length;
  }
  return { groups, hydrogens, end: at };
}

/** An O with the ligand it starts: a hydroxide, an alkoxide, a carboxylate, a sulfonate or another oxyanion. */
const OXYGEN_LIGAND = /^O(?:[s]|Ac|T[A-Z]|Tf|Ts|Ms|Ns|Bz|Piv|Bs|SO[23]|S\(?=?O|NO2?(?![a-z])|ClO[23]?(?!\d)|BF3|BH|P(?:O|=O|\(=?O\))|H(?![a-z\d])|H2|Me|Et|Ph|Bn|Cy|Ar|Ad|Mes|Dipp|Xyl|Tol|Np|Si|2C(?![a-z])|C(?![a-z])|R(?![a-z])|[inst]?-?(?:Pr|Bu))/;
/** An O with a ligand after it that takes an oxygen as well: OPPh3 and OSMe2 are ligands too. */
const OXIDE_OR_WATER = /^O(?:P(?![a-z])|PR3|[A-Z][A-Za-z\d]*Phos|As|Sb|S(?![a-z])|(?:Ph|Me|Et|Cy|Bu)3P|(?:Me|Et)2S)/;
/**
 * Whether an O is followed by a neutral ligand written whole with its groups first, Ph3P, PhMe2P or Me2S: as many groups as its P, S, N or O
 * takes, and nothing more on that atom. Not the alkoxides or acetates before another ligand, OMe2PMe3 and OAc2PPh3.
 */
function groupsFirst(rest: string, names: LigandNames): boolean {
  const { groups, end } = groupsOn(rest, 1, names), on = /^(?:P|As|Sb|S|Se|Te|N|O)(?=$|[()[\]+\-−⁺⁻²³·•.\d]|Cl|Br|I(?!Pr|Mes)|F)/.exec(rest.slice(end))?.[0];
  if (!on || groups !== (/^(?:P|As|Sb|N)$/.test(on) ? 3 : 2)) return false;
  const at = end + on.length, to = rest[at] === '(' ? close(rest, at) : -1;
  return to < 0 || sortOf(rest.slice(at + 1, to), names) !== 'group';
}
/** An N that starts a nitrile, an isocyanate, a nitrosyl, an azide, an imide with no group, an amide with a hydrogen, or a metal (Ni, Nb, Np, Na, Nd, Ne). */
const NITROGEN_LIGAND = /^N(?:[abdep](?![a-z])|i(?!-?(?:Pr|Bu))|C(?![a-z]|[26][HF]|H[23]|F3|D3)|O(?![a-z])|3|H|\(?=)/;

interface Hydrogens { on: 'ring' | 'next'; text?: string; to?: number }
/**
 * What a rest of a label that follows IMesH2 or IPrH2 says of those hydrogens: `ring` where a whole ligand starts there, `next` where they
 * are its hydrogens (water, an amine, H2S), and null where both fit. `text` is that ligand in brackets of its own, and `to` its end.
 */
function hydrogensOf(rest: string, names: LigandNames): Hydrogens | null {
  if (/^\d/.test(rest)) return { on: 'next' };
  if (rest[0] === 'O') {
    const water = { on: 'next', text: '(H2O)', to: 1 } as const;
    // (the last of the label or its brackets, before a charge or a halide; perchlorate beside water too, OClO4, which has an O too many)
    if (/^O(?:$|[)\]+\-−⁺⁻·•.,]|(?:Cl(?!O[23]?(?!\d))|Br|[IF])(?![a-z]))/.test(rest)) return water;
    if (rest[1] === '(') {
      const to = close(rest, 1), name = rest.slice(2, to), kind = to < 0 ? null : sortOf(name, names);
      const counted = /^\d/.test(rest.slice(to + 1));
      if (kind === 'ligand') return water;
      return kind === 'group' && !counted ? { on: 'ring', text: `(O(${name}))`, to: to + 1 } : null;
    }
    // (a sulfonate with its oxygens in brackets, OS(O)2CF3)
    const sulfonate = /^OS(?:\(=?O\)2|\(=?O\)\(=?O\))/.exec(rest);
    if (sulfonate) {
      GROUP_AT.lastIndex = sulfonate[0].length;
      const group = GROUP_AT.exec(rest)?.[0];
      return group ? { on: 'ring', text: `(${sulfonate[0].replace(/\(=?O\)2|\(=?O\)\(=?O\)/, 'O2')}${group})`, to: sulfonate[0].length + group.length } : null;
    }
    if (OXIDE_OR_WATER.test(rest) && !OXYGEN_LIGAND.test(rest)) return null;
    // (water and a phosphine or sulfide with its groups first, OPh3P, or an alkoxide for each group: not told)
    if (groupsFirst(rest, names)) return null;
    return OXYGEN_LIGAND.test(rest) ? { on: 'ring' } : { on: 'next' };
  }
  if (rest[0] === 'N') {
    if (NITROGEN_LIGAND.test(rest)) return { on: 'ring' };
    const { groups, hydrogens, end } = groupsOn(rest, 1, names), all = groups + hydrogens, own = `(${rest.slice(0, end)})`;
    // (an amide, NMe2 or N(H)Ph, and an amine with all three on it, NMe2Ph or NHMe2)
    if (all === 2 || all === 3) return groups ? { on: 'ring', text: own.replace('(H)', 'H'), to: end } : { on: 'ring' };
    if (all > 3 || hydrogens) return { on: 'ring' };
    // (an amine with one group, H2NPh)
    return groups && /^(?:$|[()[\]+\-−⁺⁻·•.]|Cl|Br|I|F)/.test(rest.slice(end)) ? { on: 'next', text: `(H2${rest.slice(0, end)})`, to: end } : { on: 'next' };
  }
  // (a thiolate or thioether with its groups in brackets, S(Ph) and S(Me)2; what else starts so is not told: a chain, S(CH2)2OMe, thiourea, or a second group beside it, S(Me)Ph)
  if (rest.startsWith('S(')) {
    const to = close(rest, 1), n = to < 0 ? '' : /^\d?/.exec(rest.slice(to + 1))![0];
    const more = to > 0 && !n ? groupsOn(rest, to + 1, names).groups : 0;
    return to > 0 && !more && !/^(?:CH2)+$|^C\(N/.test(rest.slice(2, to)) && (n === '' || n === '2') && sortOf(rest.slice(2, to), names) === 'group' ? { on: 'ring', text: `(${rest.slice(0, to + 1 + n.length)})`, to: to + 1 + n.length } : null;
  }
  if (/^S(?:$|[^A-Za-z(])/.test(rest)) return { on: 'next' };
  return { on: 'ring' };
}

/** The ligand that starts at `at`, right after a carbene with its own hydrogens, in brackets of its own where one of its own would be read as the metal's: O(tBu), S(Ph), OS(O)2CF3. A thiolate or sulfonate that can't be told is marked as not read. */
function bracketed(label: string, at: number, names: LigandNames): { text: string; to: number } | null {
  const rest = label.slice(at);
  if (!/^(?:[ONS]|OS)\(/.test(rest)) return null;
  const next = hydrogensOf(rest, names);
  if (next?.on === 'ring' && next.text) return { text: next.text, to: next.to! };
  return !next && /^O?S/.test(rest) ? { text: UNSURE, to: 0 } : null;
}

/** What may stand right before a carbene's name with no bracket between: a halide, or a metal that seldom has two hydrides, whose H2 is the carbene's: AuClH2IMes and PdH2IMes, but not CH2IMes or RuH2IPr. */
const BEFORE_CARBENE: ReadonlySet<string> = new Set(['F', 'Cl', 'Br', 'I', 'Ni', 'Pd', 'Cu', 'Ag', 'Au']);
/** A methyl or phenyl of a coinage metal, nickel or palladium right before H2IPr, AuMeH2IPr. */
const ALKYL_ON_LATE = /^\[?(?:Ni|Pd|Cu|Ag|Au)(?:Cl|Br|I|F)?(?:Me|Et|Ph|Bn)$/;

/** The valence electrons of the metals that take two hydrides and a carbene. */
const HYDRIDE_METALS: Readonly<Record<string, number>> = { Mn: 7, Re: 7, Fe: 8, Ru: 8, Os: 8, Co: 9, Rh: 9, Ir: 9, Pt: 10 };
/** The charge typed after a complex, or the simple anions after its square brackets. */
const CHARGE_END = /\]?(?:[2-4]?[+\-−⁺⁻]|[²³][+⁺⁻]|\+\+)$/, ANIONS_END = /\][[(]?(?:BF4|PF6|SbF6|AsF6|ClO4|OTf|NO3|Cl|Br|I|BArF|BPh4)[\])]?([23])?$/;
/** The positive charge typed after a complex, 2+ or ²⁺ (not the count of (CO)3+), or that of the anions after it, (PF6)2 (one for a triiodide); 1 where none of 2 or more is told. */
function chargeTyped(label: string): number {
  const typed = /(?:(?:^|[^)])([2-4])|([²³]))[+⁺]$/.exec(label), anions = /(?:Br|I)3$/.test(label) ? null : ANIONS_END.exec(label);
  return typed ? Number(typed[1] ?? (typed[2] === '²' ? 2 : 3)) : anions?.[1] ? Number(anions[1]) : label.endsWith('++') ? 2 : 1;
}

/**
 * What the H2 is in a label of one metal of groups 7 to 10 with one IPr or IMes, H2 beside it, and only neutral ligands in brackets: two hydrides,
 * RuIPrH2(CO)3 or (CO)3RuH2IPr; or the carbene's own (`crowded`) where the metal would have more than 18 electrons with them, as (CO)4FeH2IMes,
 * which is Fe(CO)4(SIMes). One more is let be, a cation's: its charge is often beside the label, and the reading is the same with it typed.
 * Where a charge of 2 or more is typed that leaves it 18 with them, they are iron's, ruthenium's or osmium's hydrides (`ion`), [Ru(bpy)2IPrH2]2+;
 * another metal's could as well have the carbene's, square planar Pt(II) (`unsure`).
 * Null for any other label.
 */
function onlyNeutral(label: string, names: LigandNames): 'hydrides' | 'ion' | 'unsure' | 'crowded' | null {
  const text = label.replace(ANIONS_END, '').replace(CHARGE_END, '').replace(/^\[/, '').replace(/\]$/, '');
  // (the carbene's pair and the two hydrides)
  let at = 0, electrons = 4, metal = false, carbene = false;
  while (at < text.length) { // bounded: each turn moves on by a bracket, the metal or the carbene
    if (text[at] === '(') {
      const to = close(text, at), name = text.slice(at + 1, to), lig = to < 0 ? undefined : ligandByAbbr(name);
      if (to < 0 || !(lig ? lig.x === 0 : names.neutral(name))) return null;
      const count = /^\d?/.exec(text.slice(to + 1))![0];
      electrons += 2 * (lig?.l ?? 1) * Number(count || 1);
      at = to + 1 + count.length;
      continue;
    }
    const m = (metal ? /^(?:H2I(?:Pr|Mes)|I(?:Pr|Mes)H2)(?![a-z\d*])/ : /^(?:Mn|Re|Fe|Ru|Os|Co|Rh|Ir|Pt)(?![a-z])/).exec(text.slice(at, at + 12));
    if (!m || carbene) return null;
    if (metal) carbene = true; else { metal = true; electrons += HYDRIDE_METALS[m[0]]; }
    at += m[0].length;
  }
  return !carbene ? null : electrons <= 19 ? 'hydrides' : electrons !== 18 + chargeTyped(label) ? 'crowded' : /^(?:Fe|Ru|Os)/.test(text.replace(/^(?:\([^()]*(?:\([^()]*\)[^()]*)*\)\d?)+/, '')) ? 'ion' : 'unsure';
}

/**
 * Which likelier reading was taken where the H2 beside IMes or IPr has another that fits too, for Check Structure to say: two hydrides,
 * RuIPrH2(CO)3, or the ring's before an alkoxide, AuIPrH2O(tBu), which could be water beside an alkyl. Null where the text settles it.
 */
export function carbeneReading(label: string, names: LigandNames): 'hydrides' | 'alkoxide' | null {
  if (!/H2I(?:Mes|Pr)|I(?:Mes|Pr)H2/.test(label) || label.length > 1000) return null;
  const neutral = onlyNeutral(label, names);
  if (neutral) return neutral === 'hydrides' || neutral === 'ion' ? 'hydrides' : null;
  for (const m of label.matchAll(/I(?:Mes|Pr)H2(?=O\()/g)) if (hydrogensOf(label.slice(m.index + m[0].length), names)?.on === 'ring') return 'alkoxide';
  return null;
}

/** The mark between a carbene and an H2 that could be its own or the next ligand's: no reader knows a label with it, so it is reported as not read. */
const UNSURE = '?';

/**
 * The saturated carbenes SIMes and SIPr by those names where they are written as IMes and IPr with two hydrogens on the ring, H2IMes and
 * IMesH2, with the ligand after them in brackets of its own where it would run into the next one. Not where the H2 is another atom's:
 * CH2IMes, NH2IPr, IMesH2O; nor two hydrides, RuH2IPr. `again` is a second look at a label already respelled, for IPrH2 only.
 */
export function saturatedCarbene(label: string, names: LigandNames, again = false): string {
  if (!/H2I(?:Mes|Pr)|I(?:Mes|Pr)H2|SI(?:Mes|Pr)[ONS]/.test(label) || label.length > 1000) return label;
  const neutral = onlyNeutral(label, names);
  // (in brackets of its own, so that it is read so where its charge is not beside it)
  if (neutral === 'ion') return label.replace(/H2(I(?:Mes|Pr))|(I(?:Mes|Pr))H2/, (_, a: string, b: string) => (a ? `H2(${a})` : `(${b})H2`));
  if (neutral === 'unsure') return label.replace(/(H2)(I(?:Mes|Pr))|(I(?:Mes|Pr))(H2)/, (_, a, b, c, d) => `${a ?? c}${UNSURE}${b ?? d}`);
  if (neutral) return neutral === 'hydrides' ? label : label.replace(/H2I(Mes|Pr)|I(Mes|Pr)H2/, (_, a: string, b: string) => `SI${a ?? b}`);
  let out = '', from = 0;
  for (const m of label.matchAll(/H2I(Mes|Pr)(?![a-z*])|I(Mes|Pr)H2|SI(?:Mes|Pr)(?=[ONS])/g)) {
    const at = m.index, all = m[0], end = at + all.length;
    if (at < from) continue;
    // (a carbene and its water in one pair of brackets, (IMesH2O), are two ligands)
    if (m[2] && label[at - 1] === '(' && label.startsWith('O)', end) && !/^\d/.test(label.slice(end + 2))) { out += `${label.slice(from, at)}I${m[2]})(H2O)`; from = end + 2; continue; }
    if (all[0] === 'S') {
      // (typed as SIPr: the alkoxide, amide, thiolate or sulfonate right after it in brackets of its own, as after IPrH2)
      const next = bracketed(label, end, names);
      if (next) { out += label.slice(from, end) + next.text; from = end + next.to; }
      continue;
    }
    const beside = /[A-Za-z]{1,2}$/.exec(label.slice(Math.max(0, at - 2), at))?.[0], atom = beside && (/[A-Z][a-z]?$/.exec(beside)?.[0] ?? beside);
    if (m[1]) {
      // (H2IPr: the hydrogens of the atom before it, or a metal's two hydrides)
      const others = atom && !BEFORE_CARBENE.has(atom) && !ALKYL_ON_LATE.test(label.slice(0, at)) && !/I(?:Mes|Pr)$/.test(label.slice(Math.max(0, at - 4), at));
      if (!others && !again) { out += `${label.slice(from, at)}SI${m[1]}`; from = end; }
      // (the thiolate or sulfonate after it as after IPrH2, H2IPrS(Ph))
      const next = !others || again ? bracketed(label, end, names) : null;
      if (next) { out += label.slice(from, end) + next.text; from = end + next.to; continue; }
      // (and a water or amine after it, H2IMesH2O)
      const water = label.startsWith('H2', end) ? hydrogensOf(label.slice(end + 2), names) : null;
      if (water?.on === 'next' && water.text) { out += label.slice(from, end) + water.text; from = end + 2 + water.to!; }
      continue;
    }
    // (an S before it is the saturated carbene's own name, SIMesH2)
    const own = !!atom && /^[CNOPSBH]$/.test(atom) && !/I(?:Mes|Pr)$/.test(label.slice(Math.max(0, at - 4), at)), next = hydrogensOf(label.slice(end), names);
    if (next && (next.on === 'next' ? !next.text : own)) continue;
    out += `${label.slice(from, at)}${next?.on === 'ring' ? 'SI' : 'I'}${m[2]}${next ? next.text ?? '' : `${UNSURE}H2`}`;
    from = end + (next?.to ?? 0);
  }
  return out + label.slice(from);
}

/** A complex ion whose two hydrides beside IPr or IMes are told by its charge, [Ru(bpy)2IPrH2]2+, with the carbene in brackets of its own; null for any other label. */
export const hydrideIon = (label: string, names: LigandNames): string | null => (/^(?:ion|unsure)$/.test(onlyNeutral(label, names) ?? '') ? saturatedCarbene(label, names) : null);
