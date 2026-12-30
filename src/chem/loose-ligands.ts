// Complexes typed with no brackets round a ligand whose own formula ends in the letters or digits that its count follows,
// CoNH363+ or ClTiOR3: written as the label reader takes them, or known for labels that could be two compounds.

import { GROUP_LIKE, elementNumber, groupNumber, isMetal } from './elements';

/** Water, ammonia or acetonitrile straight on a metal, a digit or two and the sign of a cation. */
const SOLVATED = /^([A-Z][a-z]?)(NH3|OH2|H2O|MeCN|NCMe|CH3CN|NCCH3)([2-9])([2-4]?)(\+)$/;
/** The same with its charge raised, CrOH26³⁺ or CrOH2³⁺: the digits on the line count the ligands, or are the water's own. */
const RAISED = /^([A-Z][a-z]?)(NH3|OH2|H2O|MeCN|NCMe|CH3CN|NCCH3|P(?:Ph|Me|Et|Cy|[int]-?(?:Pr|Bu))3)([2-9]?)([²³⁴]?⁺)$/;
/** An alkoxide, aryloxide or thiolate of an open R or Ar, with its count, after a metal, boron or silicon and its halides and alkyls. */
const OPEN = /^((?:(?:Cl|Br|I|F|Me|Et|Ph|Bn|Cp\*?)(?![a-z])\d?){0,2})([A-Z][a-z]?)((?:(?:Cl|Br|I|F)(?![a-z])\d?){0,2}|(?:\([A-Za-z\d-]{1,20}\)\d?){1,3})([OS])(R|Ar)(\d?)(?=$|[+\-−(]|(?:Cl|Br|I|F)(?![a-z]))/;
/** How many halides, alkyls, rings and other groups with a bond of their own a part of a label has, Cl2, CpCl or (OAc); a neutral ligand, (PPh3)2 or (THF), is none. */
const groupsIn = (text: string): number => [...text.matchAll(/\((?:Cl|Br|I|F|H|Me|Et|Ph|Bn|Cp\*?|OAc|OH|OMe|OEt|OPh|OtBu|OR|SR|CN|SCN|NCS|NO3|OTf|TFA|acac|NMe2|NEt2)\)(\d?)|\([^()]*\)\d?|(?:Cl|Br|I|F|Me|Et|Ph|Bn|Cp\*?)(?![a-z])(\d?)/g)].reduce((t, m) => t + (m[1] === undefined && m[2] === undefined ? 0 : Number(m[1] || m[2] || 1)), 0);
/** Metals whose cation has one charge: the digit after one ligand and before a + counts the ligands (Li(OH2)4+ too). */
const ONE_PLUS: ReadonlySet<string> = new Set(['Ag', 'Au', 'Li', 'Na', 'K', 'Rb', 'Cs']);
const COUNTED_PHOSPHINE = /^((?:(?:Cl|Br|I|F)(?![a-z])\d?){0,2})([A-Z][a-z]?)((?:(?:Cl|Br|I|F)(?![a-z])\d?){0,2})(P(?:Ph|Me|Et|Cy|[int]-?(?:Pr|Bu))3)([2-6])(?=$|\+$|[A-Z(])/;
const COUNTED_NITRILE = /^((?:(?:Cl|Br|I|F)(?![a-z])\d?){0,2}[A-Z][a-z]?(?:(?:Cl|Br|I|F)(?![a-z])\d?){0,2}(?:\(P[A-Za-z]{2,4}3\)\d?)?)(MeCN|CH3CN)([2-6])(?=$|\(|(?:Cl|Br|I)\d?$|(?:ClO4|BF4|PF6|SbF6|AsF6|OTf|NTf2)\d?$)/;
/** Ammines with their count and then halides, PtNH32Cl2 and CoNH36Cl3. */
const COUNTED_AMMINE = /^([A-Z][a-z]?)NH3([2-6])(?=(?:Cl|Br|I)\d?$)/;

/** Cu(ClO4)(MeCN)4 and Cu(MeCN)4(ClO4); Pd(MeCN)4BF42; and PdCl2PF6−. */
const ANION_THEN_NITRILES = /^(Cu|Ag)(?:\((ClO4|BF4|PF6|SbF6|AsF6|OTf|NTf2)\)|(ClO4|BF4|PF6|SbF6|AsF6|OTf|NTf2))(\((?:MeCN|NCMe|CH3CN|NCCH3|PhCN|NCPh|NCBn)\)4)$/, NITRILES_THEN_ANION = /^((?:Cu|Ag)\((?:MeCN|NCMe|CH3CN|NCCH3|PhCN|NCPh|NCBn)\)4)\((ClO4|BF4|PF6|SbF6|AsF6|OTf|NTf2)\)$/;
const TWO_ANIONS = /^([A-Z][a-z]?(?:\([A-Za-z\d]{2,8}\)\d)?)(ClO4|BF4|PF6|SbF6|AsF6|OTf|NTf2)2(?=$|\()/, BESIDE = /^([A-Z][a-z]?(?=[A-Z(])(?:[A-Z][a-z]?\*?\d?|\([A-Za-z\d-]{1,20}\)\d?){1,8})(ClO4|BF4|PF6|SbF6|AsF6|OTf|NTf2)([-−])$/;
/** A metalate of carbonyls or alkenes with its alkali metal last, CpFe(CO)2Na, and Zeise's salt with no brackets. */
const ALKALI_LAST = /^(Cp\*?)?([A-Z][a-z]?)((?:(?:Cl|Br|I|F)(?![a-z])\d?)?)((?:\((?:CO|C2H4|CH2=?CH2|H2C=CH2|cod|COD|nbd|NBD)\)\d?|C2H4)+)(Li|Na|K|Rb|Cs)(\d?)$/;
const ZEISE = /^((?:Li|Na|K|Rb|Cs)(?:Pt|Pd)(?:Cl|Br)3)(?:C2H4|\(CH2CH2\))$/;

const metalNamed = (symbol: string): boolean => !GROUP_LIKE.has(symbol) && isMetal(elementNumber(symbol) ?? 0);
/** A metal of groups 3 to 12, or a lanthanide or actinide (which have no group number of their own). */
const transition = (symbol: string): boolean => { const g = groupNumber(elementNumber(symbol) ?? 0) ?? 3; return metalNamed(symbol) && g >= 3 && g <= 12; };

/**
 * Where the charge of a cation starts whose one ligand is written with no brackets and its count and charge run together: the 3+ of CrOH263+ and
 * CoNH363+; null when its digit counts the ligands of silver, gold or copper(I), AgNH32+ and AuPPh32+; undefined for any other formula.
 */
export function looseChargeAt(formula: string): number | null | undefined {
  const m = SOLVATED.exec(formula);
  if (m && metalNamed(m[1])) return m[4] ? formula.length - 2 : ONE_PLUS.has(m[1]) || (m[1] === 'Cu' && Number(m[3]) > 2) ? null : undefined;
  const phosphine = formula.endsWith('+') ? COUNTED_PHOSPHINE.exec(formula) : null;
  return phosphine && ONE_PLUS.has(phosphine[2]) && phosphine[0].length === formula.length - 1 ? null : undefined;
}
/** Whether a formula is a metal with one water and a charge of two or more, CrOH23+: the water's hydrogens, not two hydroxides'. */
export const aquaIon = (formula: string): string | null => { const m = SOLVATED.exec(formula); return m && m[2] === 'OH2' && !m[4] ? looseLigands(formula) : null; };

/** A cation with its charge raised and its one ligand with no brackets, CuNH32⁺ or CrOH2³⁺, with the ligand in them: the digits on the line are its count. Any other label as it is. */
export function raisedCount(label: string): string {
  const raised = label.length < 20 ? RAISED.exec(label) : null;
  if (!raised || !metalNamed(raised[1])) return label;
  const [, metal, ligand, count, charge] = raised, q = Number({ '²': 2, '³': 3, '⁴': 4 }[charge[0]] ?? 1);
  // (CrOH2³⁺ has the 2 that is the water's own: two hydroxides where the metal can have them, Zr(OH)2²⁺)
  return (ligand === 'OH2' ? count || overUsual(metal, q + 2) : count) ? `${metal}(${ligand})${count}${charge}` : label;
}

/** The label with each such ligand in brackets, or as it is. */
export function looseLigands(label: string): string {
  if (label.length > 120) return label;
  const t = label;
  // (the count and the charge run together: Cr(OH2)63+; one digit after a ligand of silver or gold is its count, and Cu(MeCN)4+'s too)
  const raised = raisedCount(t);
  if (raised !== t) return raised;
  const solvated = SOLVATED.exec(t);
  if (solvated && metalNamed(solvated[1])) {
    const [, metal, ligand, first, second, sign] = solvated;
    if (second) return `${metal}(${ligand})${first}${second}${sign}`;
    if (ONE_PLUS.has(metal) || (metal === 'Cu' && Number(first) > 2)) return `${metal}(${ligand})${first}${sign}`;
    if (ligand === 'OH2' && Number(first) < 5 && overUsual(metal, Number(first) + 2)) return `${metal}(${ligand})${sign.repeat(Number(first))}`;
  }
  const open = OPEN.exec(t);
  if (open && !/[01]/.test(open[6])) {
    const [whole, before, centre, after, el, group, count] = open, metal = metalNamed(centre), n = Number(count || 1), others = groupsIn(`${before}${after}${t.slice(whole.length)}`), full = others + n;
    // (O on a metal with nothing before it, TiOR4, is read by the metal's usual state. The digit counts the groups only where the metal has places for them:
    // NaSR2, ClMgOR2 and Bu3SnOR2 are of one group, R2. Boron, silicon and germanium need a full set, and not two that could be one and a bond, Me2SiOR2)
    const places = centre === 'B' ? 3 : centre === 'Si' || centre === 'Ge' ? 4 : 0, bare = !before && !after;
    if (metal ? (el === 'S' || (before && n > 1)) && !(n > 1 && overUsual(centre, full)) : !!places && !after && !/Cp/.test(before) && (full === places ? bare || n > 2 : bare && full === places - 1)) return `${before}${centre}${after}(${el}${group})${count}${t.slice(whole.length)}`;
  }
  let s = phosphorusGroups(t);
  // (ethylene with deuterium or fluorine written with its double bond, by the names it is read by)
  if (/=C/.test(s)) s = s.replace(/\((?:CD2=CD2|D2C=CD2)\)/g, '(C2D4)').replace(/\((?:CF2=CF2|F2C=CF2)\)/g, '(C2F4)');
  // (Cu(ClO4)(MeCN)4: four nitriles fill copper(I) and silver(I), so the anion is beside the cation, as when it is written last)
  s = s.replace(ANION_THEN_NITRILES, (_, m: string, a: string | undefined, b: string | undefined, l: string) => `${m}${l}${a ?? b}`)
    .replace(NITRILES_THEN_ANION, '$1$2');
  // (the carboxylates of a dimer with no brackets, Rh2OAc4, or before its metals, (OAc)4Rh2)
  s = s.replace(/^(Cr|Mo|W|Ru|Os|Rh|Cu|Pd|Pt)2(OAc|OPiv|OBz|TFA)4(?=$|\()/, '$12($2)4').replace(/^\((OAc|AcO|OPiv|OBz|TFA)\)4(Cr|Mo|W|Ru|Os|Rh|Cu|Pd|Pt)2(?=$|\()/, (_, x: string, m: string) => `${m}2(${x === 'AcO' ? 'OAc' : x})4`);
  // (a phosphine's count run into its own, PdPPh32Cl2)
  s = s.replace(COUNTED_PHOSPHINE, (w, before: string, metal: string, more: string, ligand: string, n: string, _at: number, all: string) => (transition(metal) && (!all.endsWith('+') || ONE_PLUS.has(metal) || all.length > w.length + 1) ? `${before}${metal}${more}(${ligand})${n}` : w));
  // (acetonitriles with a count, CuMeCN4: no methyl with four cyanides; two or three with nothing else but copper or silver are left, PtMeCN3 with a 2− is a methyl's)
  s = s.replace(COUNTED_NITRILE, (w, before: string, ligand: string, n: string, _at: number, all: string) => ((Number(n) > 3 || all.length > w.length || !/^(?!Cu|Ag|Au)[A-Z][a-z]?$/.test(before)) && transition(/^(?:(?:Cl|Br|I|F)(?![a-z])\d?)*([A-Z][a-z]?)/.exec(before)?.[1] ?? '') ? `${before}(${ligand})${n}` : w));
  s = s.replace(COUNTED_AMMINE, (w, metal: string, n: string) => (transition(metal) ? `${metal}(NH3)${n}` : w));
  // (two of an anion with no brackets, Pd(MeCN)4BF42)
  s = s.replace(TWO_ANIONS, (w, m: string, a: string) => (transition(/^[A-Z][a-z]?/.exec(m)![0]) ? `${m}(${a})2` : w));
  // (and one with its charge after a metal and its ligands, PdCl2PF6− or Pd(PPh3)ClPF6−: an ion beside the metal, not a ligand)
  s = s.replace(BESIDE, (w, m: string, a: string, q: string) => (transition(/^[A-Z][a-z]?/.exec(m)![0]) ? `${m}(${a})${q}` : w));
  // (the salt of a carbonyl or alkene metalate with its alkali metal last, CpFe(CO)2Na, or before the ring: the cation first, then the metal)
  const last = ALKALI_LAST.exec(s);
  const first = last ? null : /^(Li|Na|K|Rb|Cs)(?:\((?=[^)]*\)\d?\)$))?\(?(Cp\*?)\)?([A-Z][a-z]?)(\(CO\)\d?)\)?$/.exec(s);
  const [ring, metal, halides, ligands, cation, times] = last ? last.slice(1) : first ? [first[2], first[3], '', first[4], first[1], ''] : [];
  if (metal && transition(metal)) return `${cation}${times}${metal}${ring ? `(${ring})` : ''}${halides}${ligands.replace(/(^|\)\d?)((?:C2H4)+)/g, (_, b: string, run: string) => b + '(C2H4)'.repeat(run.length / 4)).replace(/\((?:CH2=?CH2|H2C=CH2)\)/g, '(C2H4)')}`;
  // (ethylene last in such a salt with no brackets, KPtCl3C2H4)
  const zeise = ZEISE.exec(s);
  if (zeise) return `${zeise[1]}(C2H4)`;
  return s;
}

const THIO_AFTER = /(^|\()(?:P((?:Ph|Me|Et|Cy|Bn|[int]-?(?:Pr|Bu)|Pr|Bu)2)|((?:Ph|Me|Et|Cy|Bn|[int]-?(?:Pr|Bu)|Pr|Bu)2)P)S(Ph|Me|Et|Cy|Bn|[int]-?(?:Pr|Bu)|Pr|Bu)(?=$|\))/g;
/** A phosphinothioite written with its S last, PPh2SMe, as P(SMe)Ph2, as an oxygen there is read; and a PtBu2 with an aryl in brackets, PtBu2(o-Tol), a phosphine and no platinum. */
function phosphorusGroups(label: string): string {
  if (!/P[A-Zint]/.test(label)) return label;
  return label.replace(THIO_AFTER, (_, open: string, last: string | undefined, first: string, one: string) => { const two = last ?? first; return `${open}P(${/Pr|Bu/.test(one) ? `S(${one})` : `S${one}`})${/^[int]/.test(two) ? `(${two.slice(0, -1)})2` : two}`; })
    .replace(/(\(?)PtBu2(\([omp]-(?:Tol|An|Anis|tolyl|anisyl)\))(?!\d)(\)?)/g, (w, open: string, aryl: string, close: string, at: number, all: string) => {
      if (open && close) return `(P(tBu)2${aryl})`;
      return !open && !close && (at === 0 || at + w.length === all.length) ? (at ? `(P(tBu)2${aryl})` : `P(tBu)2${aryl}`) : w;
    });
}

/** Two metals that four carboxylates bridge (or two of the double one, esp), with a ligand at each end or none, Rh2(OAc)4(H2O)2. */
const PADDLEWHEEL = /^(Cr|Mo|W|Fe|Co|Ni|Cu|Zn|Ru|Os|Rh|Pd|Pt)2\((OAc|OPiv|OBz|TFA|esp|O2C(?!l)[A-Za-z][A-Za-z\d-]{0,12}|OCO[A-Z][A-Za-z\d-]{0,12}|OC\(O\)[A-Z][A-Za-z\d-]{0,12})\)([24])(?:(\((?:H2O|OH2|MeOH|EtOH|MeCN|NCMe|CH3CN|NCCH3|py|THF|NEt3|PPh3|PMe3|PCy3|DMSO|DMF|CO)\))(2?)|(Cl|Br|I))?$/;
/** Metals of such a dimer with a bond between them (Cotton, Murillo and Walton, below, chs. 3, 4, 9 and 12), which copper(II), zinc and the like have not. */
export const BONDED_PAIRS: ReadonlySet<string> = new Set(['Cr', 'Mo', 'W', 'Ru', 'Os', 'Rh']);
/**
 * The two halves of a dimer whose metals share four carboxylates, Rh(OAc)2(H2O) twice for Rh2(OAc)4(H2O)2: each metal is held by an oxygen of all
 * four (F. A. Cotton, C. A. Murillo and R. A. Walton, Multiple Bonds between Metal Atoms, 3rd ed., Springer, 2005, ch. 1). Null for any other label.
 */
export function paddlewheelHalves(label: string): [string, string] | null {
  const m = label.length > 60 ? null : PADDLEWHEEL.exec(label);
  if (!m || (m[2] === 'esp') !== (m[3] === '2')) return null;
  const half = `${m[1]}(${m[2]})${m[2] === 'esp' ? '' : '2'}`, end = m[4] ?? m[6] ?? '';
  return [half + end, m[5] ? half + end : half];
}

/** The most halides a metal's neutral chloride, bromide or iodide has (N. N. Greenwood and A. Earnshaw, Chemistry of the Elements, 2nd ed., 1997, the halides of each group); a metal left out isn't checked. */
const MOST_HALIDES: Record<string, number> = {
  Be: 2, Mg: 2, Ca: 2, Sr: 2, Ba: 2, Al: 3, Ga: 3, In: 3, Tl: 3, Sn: 4, Pb: 4, Bi: 3, Sc: 3, Y: 3, La: 3, Ti: 4, Zr: 4, Hf: 4, V: 4, Nb: 5, Ta: 5,
  Cr: 4, Mo: 6, W: 6, Mn: 3, Re: 6, Fe: 3, Co: 3, Ni: 2, Cu: 2, Zn: 2, Rh: 3, Pd: 2, Ag: 1, Cd: 2, Os: 5, Ir: 4, Pt: 4, Au: 3, Hg: 2,
};
/** Whether a metal would be in a higher state than its halides have (or vanadium's fluoride); never for one that isn't listed. */
const overUsual = (metal: string, state: number): boolean => state > (metal === 'V' ? 5 : MOST_HALIDES[metal] ?? (/^(?:Li|Na|K|Rb|Cs)$/.test(metal) ? 1 : Infinity));
const ONLY_HALIDES = /^((?:(?:Cl|Br|I)\d{0,2}|\((?:Cl|Br|I)\)\d{0,2}){0,4})([A-Z][a-z]?)((?:(?:Cl|Br|I)\d{0,2}|\((?:Cl|Br|I)\)\d{0,2}){0,4})$/;
/** Whether a label is one metal with more chlorides, bromides or iodides than a neutral compound of it has, CuCl4 or AlCl4: an ion whose charge is missing. */
export function lacksCharge(label: string): boolean {
  if (label.length > 40) return false;
  const m = ONLY_HALIDES.exec(label);
  const most = m && MOST_HALIDES[m[2]];
  return !!most && [...(m[1] + m[3]).matchAll(/[A-Z][a-z]?\)?(\d*)/g)].reduce((t, x) => t + Number(x[1] || 1), 0) > most;
}

/**
 * Whether a label could be two compounds, or none, and is left unread: copper with two ligands, or one and a charge of two (CuNH32+); alkoxides on a phosphorus, or an oxide
 * (POR3); an alkene in brackets that a metal's reading would take a hydrogen from; an alkali metal's thiocyanate with a charge.
 */
export function twoCompounds(label: string): boolean {
  if (label.length > 200 || raisedCount(label) !== label) return false;
  label = label.replace(/⁺$/, '+');
  const solvated = SOLVATED.exec(label);
  if (solvated && !solvated[4] && solvated[2] !== 'OH2' && solvated[2] !== 'H2O' && metalNamed(solvated[1]) && looseLigands(label) === label) return true;
  // (CuPPh32+: two phosphines on a cation, or one on a dication)
  const phosphine = !label.endsWith('+') ? null : COUNTED_PHOSPHINE.exec(label);
  if (phosphine && phosphine[0].length === label.length - 1 && looseLigands(label) === label) return true;
  // (a neutral salt of four nitriles with a charge)
  if (label.endsWith('+') && ANION_THEN_NITRILES.test(label.slice(0, -1))) return true;
  // (two thiolates, or alkoxides before a halide, more than the metal has places for, PdClSR2 or MeAlOR2Cl: a sulfide or an ether on it, a group R², or a slip)
  const open = OPEN.exec(label);
  if (open && open[6] === '2' && (open[1] || open[3]) && metalNamed(open[2])) {
    const rest = label.slice(open[0].length);
    if (overUsual(open[2], groupsIn(`${open[1]}${open[3]}${rest}`) + 2) && (rest ? /^(?:Cl|Br|I|F)$/.test(rest) : open[4] === 'S' && transition(open[2]))) return true;
  }
  if (/^PO(?:R|Ar)[23]$/.test(label)) return true;
  if (/^(?:Li|Na|K|Rb|Cs)(?:SCN|NCS|CN)[23]\+$/.test(label)) return true;
  return /C2HD|C2H\dD|=/.test(label) && [...label.matchAll(/[A-Z][a-z]?/g)].some(([x]) => transition(x)) && (/\((?:C2H[1-3]D[1-3]?|C2HD3)\)/.test(label) || oddAlkene(label));
}
const ENDS = /^((?:(?:H|D|F|Cl|Br|Me|Et|Pr|Bu|Ph|R|Ar|CH3|C2H5|C6H5)2?){0,2})C((?:(?:H|D|F|Cl|Br|Me|Et|Pr|Bu|Ph|CN|R|Ar|OMe|OEt|CH3|C2H5|C6H5|CO2Me|CO2Et)2?){0,2})$/;
/** Whether an end of a double bond has two groups, CHMe, CH2, PhCH or CHC6H5. */
const fullEnd = (end: string): boolean => {
  const m = ENDS.exec(end);
  return !!m && [...(m[1] + m[2]).matchAll(/(?:H|D|F|Cl|Br|Me|Et|Pr|Bu|Ph|CN|OMe|OEt|CH3|C2H5|C6H5|CO2Me|CO2Et|R|Ar)(2?)/g)].reduce((t, x) => t + Number(x[1] || 1), 0) === 2;
};
/**
 * An alkene in brackets, written with its double bond, on a metal, whose carbons are full, (CH2=CHMe): read as a group joined by a carbon it is short of a
 * hydrogen. One with no hydrogen on an end, (CF2=CHF), is read whole.
 */
const oddAlkene = (label: string): boolean => [...label.matchAll(/\(([A-Za-z\d]{2,8})=([A-Za-z\d]{2,8})\)/g)].some(([, a, b]) =>
  fullEnd(a) && fullEnd(b) && !['CH2=CH2', 'H2C=CH2'].includes(`${a}=${b}`) && !/^(?:C(?:D|F|Cl)2|CFCl|CClF|(?:D|F|Cl)2C)$/.test(a));
