/**
 * Labels of metal complexes typed in an order, or without the brackets, that their two readers (the label reader and the Electron Count)
 * would take apart wrongly, and the same complex as both read it. Only the reading: the drawn text stays as it was typed.
 */

/** The names of the diphosphines with two CH2 between their phosphorus atoms, by the group on them. */
const DIPHOSPHINES: Record<string, string> = { Cy: 'dcpe', Me: 'dmpe', Et: 'depe', iPr: 'dippe', tBu: 'dtbpe' };
/** A diphosphine in brackets: the group first ([1]) or last ([2]) on its first phosphorus, what is between them ([3]) and the group on the second ([4]). */
const CHELATE = /\((?:(Ph|Cy|Me|Et|iPr|tBu)2P|P\(?(Ph|Cy|Me|Et|iPr|tBu)\)?2)(\(C2H4\)|C2H4|CH2|CH2CH2|\(CH2\)[1-6])P\(?(Ph|Cy|Me|Et|iPr|tBu)\)?2\)/g;
/** The diphosphine with this group on both phosphorus atoms, by its name where it has one that both readers know. */
const diphosphine = (group: string, link: string): string => {
  const n = /C2H4|CH2CH2/.test(link) ? 2 : Number(/\d$/.exec(link.slice(3))?.[0] ?? 1);
  const name = group === 'Ph' ? n < 5 && `dpp${'mepb'[n - 1]}` : n === 2 && DIPHOSPHINES[group];
  const own = group === 'tBu' ? '(tBu)' : group;
  return name || `P${own}2${n === 1 ? 'CH2' : `(CH2)${n}`}P${own}2`;
};
/** A diphosphine ([2], its count [3]) before a metal ([4]), alone or in square brackets or after a cyclopentadienyl ([1]), and what is after the metal ([5]). */
const CHELATE_FIRST = /^(\[?(?:Cp\*?)?)(\((?:dpp[mepb]|dcpe|dmpe|depe|dippe|dtbpe|P(?:Ph|Cy|Me|Et|iPr|\(tBu\))2(?:CH2|\(CH2\)\d)P(?:Ph|Cy|Me|Et|iPr|\(tBu\))2)\))([23]?)([A-Z][a-z]?)(?![a-z])(.*)$/;
/** Each spelling, and what it stands for; the first group is all before the metal and the second the metal, a transition metal. */
const TRANSITION: readonly [RegExp, string | ((...m: string[]) => string)][] = [
  // (a cyanide or hydrogen cyanide on each side of the metal or after it, PdNCH; NCCuLi is respelled in label-respell.ts)
  [/^()((?!Th|Pa|U)[A-Z][a-z]?)NCH$/, '$2(NCH)'],
  // (a methyl or trifluoromethyl before a carbonyl, RhMeCO(PPh3)2: no acetyl, which is written COMe)
  [/^(Cp\*?|)([A-Z][a-z]?)(Cl|Br|I|)(Me|CH3|Et|Ph|CF3|Bn|iPr)(2?)CO(?=\((?:P(?:[A-Z(]|[int]-?(?:Pr|Bu))|As[A-Z]|dpp[a-z]|dmpe))/, '$1$2$3($4)$5(CO)'],
  // (a sulfide or oxide of a phosphine with a halide on either side, ClAuSPPh3 or PdSPPh3Cl2)
  [/^((?:(?:Cl|Br|I|F)2?)?)(Cu|Ag|Au|Pd|Pt|Ni|Rh)((?:S|Se|O)P(?:(?:Ph|Me|Et|Cy)3|Ph2Me))((?:(?:Cl|Br|I|F)2?)?)$/, '$2($3)$1$4'],
  // (dioxo complexes with a cyclopentadienyl, an oxide or an alkoxide beside it: CpMoO2OMe and CpMo(O)2(OSiMe3) as MoO2(OMe)(Cp))
  [/^(Cp\*?)(Mo|W)(?:O2|\(O\)2)\(?(O(?:H|Me|CH3|Et|Ph|Bn|Bz|Ac|Tf|SiMe3|SiPh3|TMS|TBS|[int]-?(?:Pr|Bu)))\)?$/, '$2O2($3)($1)'],
  [/^(Cp\*?)(Re|Tc|Mo|W)\(O\)3$/, '$1$2O3'],
  [/^()(Mn)\(O\)3(?=(?:F|Cl)$)/, '$2O3'],
  [/^((?:\((?:PPh3|PMe3|py|THF|bpy|phen|OPPh3|DMF|DMSO)\)\d?){1,2})(Mo|W)\(O\)2((?:\([A-Z][A-Za-z\d]{1,9}\)\d?|Cl2|Br2){1,2})$/, '$2O2$3$1'],
  [/^((?:\((?:PPh3|PMe3|PEt3|PCy3|py|bpy|phen|OPPh3)\)\d?){1,2})(Ru|Os)O2(Cl2|Br2|I2|F2)$/, '$2O2$3$1'],
  // (an ethoxide after a cyclopentadienyl metal, CpMoOC2H5, as CpMoOCH3 is)
  [/^(Cp\*?2?|C5H5|Ind)([A-Z][a-z]?)(OC2H5|OCH2CH3)$/, '$1$2($3)'],
  // (a silyloxide with a halide, a hydrogen or an alkoxide on its silicon, no oxide with a silyl)
  [/^()([A-Z][a-z]?)O(Si(?:Me2|Ph2|Et2)(?:Cl|H|OH|OMe|OEt))$/, '$2(O$3)'],
  [/^()([A-Z][a-z]?)OSiCH3Ph2$/, '$2(OSiPh2(CH3))'],
  // (two acetates or triflates before a metal and its diphosphine, (OAc)2Pd(dppe))
  [/^(\((?:OAc|OTf|O2CCF3)\)2)([A-Z][a-z]?)(\((?:dpp[mepbf]|dcpe|dmpe|depe|dippe|dtbpe|P[^()]{2,5}2?[^\s]{3,18}2)\))$/, '$2$1$3'],
  // (a diphosphine with no brackets of its own, by its name)
  [/^()([A-Z][a-z]?)((?:Cl2|Br2|I2)?)P(Ph|Cy|Me|Et|iPr|tBu)2(\(C2H4\)|C2H4|CH2|CH2CH2|\(CH2\)[1-6])P(Ph|Cy|Me|Et|iPr|tBu)2((?:Cl2|Br2|I2|Me2|\(OAc\)2)?)$/, (all, _f, metal, before, one, link, other, after) => {
    if (one !== other || (before && (after || link === '(C2H4)'))) return all;
    return `${metal}(${diphosphine(one, link)})${before}${after}`;
  }],
  // (acetophenone, acetic acid and benzoic acid as ligands of a metal's halide or acetate)
  [/^((?:Cl\d?|Br\d?)?)([A-Z][a-z]?)([A-Za-z\d()]{0,12})\(OC\((Me|Et|CH3)\)Ph\)/, (all, before, metal, between, alkyl) => (/Cl|Br|I(?![a-z])/.test(before + between) ? `${before}${metal}${between}(O=C(${alkyl})Ph)` : all)],
  [/^(\[?(?:Cl\d?|Br\d?)?)([A-Z][a-z]?)([A-Za-z\d]{0,8}(?:\((?:PPh3|OAc)\)\d?)?)\(HO2C(Me|CH3|Ph)\)/, (_all, before, metal, between, acid) => `${before}${metal}${between}${acid === 'Ph' ? '(O=C(OH)Ph)' : '(HOAc)'}`],
];

/** A metal's carboxylate with no brackets: what is before the metal ([1]), the metal ([2]), one or two groups of one place ([3]), the acid's group ([4]) and what is after it ([5]). */
const CARBOXYLATE_INSIDE = /^(\[?(?:Cp\*?2?|(?:\([A-Za-z\d-]{2,8}\)\d?){1,2})?)([A-Z][a-z]?)((?:Cl|Br|I|H|CH3|Me|Et|Ph|Bn|Np|i-?Pr|[nt]-?Bu){0,2})O2C(Me|CH3|Et|Ph|CF3|t-?Bu|i-?Pr|H)(|Cl|Br|I|\(P.{1,40}|P(?:(?:Ph|Me|Et|Cy|Bu|i-?Pr|[nt]-?Bu)3|Ph2Me|Me2Ph)(?:Cl|Br|I)?|NC(?:Me|Ph)|CN|PPh2Cl|O\((?:Me|SiMe3)\))$/;

/** What is after such a carboxylate, each ligand in brackets of its own. */
const apart = (rest: string): string => {
  const donor = /^(P(?:(?:Ph|Me|Et|Cy|Bu|i-?Pr|[nt]-?Bu)3|Ph2Me|Me2Ph|Ph2Cl)|NC(?:Me|Ph)|CN)(Cl|Br|I|)$/.exec(rest);
  return donor ? `(${donor[1]})${donor[2]}` : rest.replace(/^O\((Me|SiMe3)\)$/, '(O$1)');
};

/** The complex as both readers read it; any other label as it is. `transition`: whether a symbol is a transition metal's. */
export function clearerComplex(label: string, transition: (symbol: string) => boolean): string {
  if (label.length > 60) return label;
  // (a diphosphine in brackets with the groups of either phosphorus first or last, (tBu2PCH2PtBu2), (Ph2PCH2PPh2) or (PtBu2(CH2)3PtBu2): never a platinum with butyls)
  const typed = label, beside = label.replace(CHELATE, '');
  if (beside !== label && (beside.match(/[A-Z][a-z]?/g) ?? []).some(transition)) label = label.replace(CHELATE, (all, a: string | undefined, b: string | undefined, link: string, c: string) => ((a ?? b) === c && (a || c === 'tBu' || /^\[?\(P/.test(typed)) ? `(${diphosphine(c, link)})` : all));
  // (any other in brackets beside something, (PtBu2CH2CH2PPh2)PdCl2 or SnCl2(PtBu2CH2CH2PtBu2), or an amine, (NiPr2CH2CH2NiPr2)PdCl2: no platinum or nickel on a CH2)
  label = label.replace(/([^([]\(|^\[?\((?=[^()]*(?:\([^()]*\)[^()]*)?\)[^)]))(P(?=t)|N(?=i))(tBu|iPr)2(?=C(?:H2|6H4)|\(CH2\))/g, '$1$2($3)2');
  // (and one before its metal, (dtbpe)PdCl2 or (PtBu2CH2PtBu2)Pd(OAc)2, after it, where its ligands are counted)
  const first = CHELATE_FIRST.exec(label);
  if (first && transition(first[4]) && (label !== typed || /^\((?:depe|dippe|dtbpe)\)$/.test(first[2]))) label = `${first[1]}${first[4]}${first[2]}${first[3]}${first[5]}`;
  // (a carbene with two groups after the metal's other ligands, RuCl2(PCy3)2(=CPh2), read beside its metal)
  const carbene = /^(Cp\*?|(?:\([A-Za-z\d]{1,8}\)\d?){1,3}|)([A-Z][a-z]?)([A-Z(].{1,40}?|)\(=(C(?:(?:Ph|Me|Et)2|\(O(?:Me|Et)\)(?:Me|Ph|Et|nBu)|\((?:Me|Ph)\)O(?:Me|Et)))\)(.{0,30})$/.exec(label);
  if (carbene && (carbene[1] || carbene[3]) && transition(carbene[2]) && !carbene[3].includes('=')) return `${carbene[2]}(=${carbene[4]})${carbene[1].startsWith('Cp') ? `(${carbene[1]})` : carbene[1]}${carbene[3]}${carbene[5]}`;
  for (const [form, to] of TRANSITION) {
    const m = form.exec(label);
    if (m && transition(m[2])) return typeof to === 'string' ? label.replace(form, to) : label.replace(form, to as (...a: string[]) => string);
  }
  // (a phosphine alone after it is right as it is typed)
  const acid = CARBOXYLATE_INSIDE.exec(label);
  if (acid && transition(acid[2]) && (acid[3] || (acid[5] && !/^P(?:Ph|Me|Et|Cy)3$/.test(acid[5])))) {
    const groups = acid[3].replace(/H$|Me|CH3|Et|Ph|Bn|Np|i-?Pr|[nt]-?Bu/g, (g) => `(${g.replace('-', '')})`);
    return `${acid[1]}${acid[2]}${groups}(O2C${acid[4].replace('-', '')})${apart(acid[5])}`;
  }
  // (halides before a metal with its rings or its chelate after it, Cl2TiCp2 or Cl2Pddppf)
  const halides = /^((?:Cl|Br|I|F)[2-4]?)([A-Z][a-z]?)(?:(Cp[*′]?)(2?)|(dppf|dppe|dppm|dppp|dppb|dmpe|bpy|phen|cod))$/.exec(label);
  if (halides && transition(halides[2])) return halides[3] ? `${halides[3]}${halides[4]}${halides[2]}${halides[1]}` : `${halides[2]}(${halides[5]})${halides[1]}`;
  // (amides and alkyls of germanium, tin and lead before it, ((Me3Si)2N)2Sn: Sn(N(SiMe3)2)2)
  const heavy = /^\(\((Me|Et|Ph)3Si\)2(N|CH)\)([2-4])(Ge|Sn|Pb)$/.exec(label);
  if (heavy) return `${heavy[4]}(${heavy[2]}(Si${heavy[1]}3)2)${heavy[3]}`;
  // (carboxylates, carbamates and phosphinates before their metal)
  const carbamate = /^\(((?:Me|Et|iPr)2N|NCCH2)CO2\)(2?)(Mg|Zn|Ca|Cu)(Cl|Br|I|)$/.exec(label) ?? /^(NCCH2)CO2()(Mg|Zn|Ca|Cu)(Cl|Br|I|)$/.exec(label);
  if (carbamate) return `${carbamate[3]}(O2C${carbamate[1] === 'NCCH2' ? 'CH2CN' : `N${carbamate[1].slice(0, -1)}`})${carbamate[2]}${carbamate[4]}`;
  const phosphinate = /^\((?:(MeO|EtO)(Ph|Me)|(Ph|Me)H)PO2\)2(Zn|Mg|Ca|Cu|Ni|Co|Mn|Pd)$/.exec(label);
  if (phosphinate) return phosphinate[3] ? `${phosphinate[4]}(O2PH${phosphinate[3]})2` : `${phosphinate[4]}(O2P${phosphinate[2]}(O${phosphinate[1].slice(0, -1)}))2`;
  return label;
}
