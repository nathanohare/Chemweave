/**
 * Labels of metal complexes typed in an order, or without the brackets, that their two readers (the label reader and the Electron Count)
 * would take apart wrongly, and the same complex as both read it. Only the reading: the drawn text stays as it was typed.
 */

/** The names of the diphosphines with two CH2 between their phosphorus atoms, by the group on them. */
const DIPHOSPHINES: Record<string, string> = { Cy: 'dcpe', Me: 'dmpe', Et: 'depe', iPr: 'dippe', tBu: 'dtbpe' };
/** An acid's anion written with its hydrogen or group last, as a metal's ligand, by the spelling both readers know: CO3H as HCO3, SO4Me as OSO3Me, SO3NH2 as OSO2NH2. */
const anionLast = (acid: string): string => (acid === 'CO3H' ? 'HCO3' : acid === 'SO4H' ? 'HSO4' : acid.startsWith('SO4') ? `OSO3${acid.slice(3)}` : /^SO3N(?!a)/.test(acid) ? `OSO2${acid.slice(3).replace(/\((Me|Et|Ph)\)/, '$1')}` : acid);
/** A metal's pyridines in brackets: py2 as (py)2. */
const pyridines = (py: string): string => py && `(py)${py.slice(2)}`;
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
const CHELATE_FIRST = /^(\[?(?:Cp\*?)?)(\((?:dpp[mepb]|dcpe|dmpe|depe|dippe|dtbpe|[PN](?:Ph|Cy|Me|Et|Bn|\(?[int](?:Pr|Bu)\)?)2(?:(?:CH2){1,4}|\(CH2\)\d|C6H4|\(C6H4\))(?:[PN](?:Ph|Cy|Me|Et|Bn|\(?[int](?:Pr|Bu)\)?)2|NH2|S(?:Me|Et|Ph)))\))([23]?)([A-Z][a-z]?)(?![a-z])(.*)$/;
/** Each spelling, and what it stands for; the first group is all before the metal and the second the metal, a transition metal. */
const TRANSITION: readonly [RegExp, string | ((...m: string[]) => string)][] = [
  // (a nitride with a halide after it and no brackets, MoNCl3 or ReNCl2(PPh3)2: no nitrogen chloride beside the metal)
  // (with a ring before it, Cp*MoNCl2, or one halide and other ligands, ReNCl(PPh3)2, too)
  [/^(Cp\*?2?|)(V|Nb|Ta|Cr|Mo|W|Tc|Re|Ru|Os)N(?=(?:Cl|Br|I|F)(?:\d|\(|$))/, '$1$2(N)'],
  // (alkoxides before an imide, (tBuO)3VNtBu: after it, on the metal by their oxygens)
  [/^()\((?:tBu|iPr|Me|Et|Ph)O\)[2-4](V|Nb|Ta|Cr|Mo|W|Re)N(?:[inst]-?Bu|[in]-?Pr|Ar|Ph|Ad|Mes|Cy|Dipp)$/, (all) => { const [, r, n, metal, imide] = /^\((\w+)O\)(\d)([A-Z][a-z]?)N(.+)$/.exec(all)!; return `${metal}(N${imide})(O${r})${n}`; }],
  // (an imide on a metal with no H of its own: before one with a ring, (tBuN)IrCp*, or with no brackets, (Et2N)3TaNtBu and TaNtBu(NEt2)3)
  [/^\(([inst]-?Bu|[in]-?Pr|Ar|Ph|Ad|Mes|Cy|Dipp)N\)(Co|Rh|Ir)(Cp\*?)$/, '$3$2(N$1)'],
  [/^((?:Cp\*?2?)?|(?:\((?:[^()]|\([^()]{1,8}\)){1,16}\)\d?){1,2})(Ti|Zr|Hf|V|Nb|Ta|Cr|Mo|W|Re|Fe|Ru|Os|Co|Rh|Ir)((?:Cl|Br|I)\d?|)N([inst]-?Bu|[in]-?Pr|Ar|Ph|Ad|Mes|Cy|Dipp)(?=$|\(|Cl|Br|I(?![a-z]))/, '$1$2(N$4)$3'],
  // (with oxides, OsO3NtBu, on a metal that has them)
  [/^()(V|Cr|Mo|W|Re|Ru|Os)(O[23])N([inst]-?Bu|[in]-?Pr|Ar|Ph|Ad|Mes|Cy|Dipp)$/, '$2(N$4)$3'],
  // (nickel's, after its phosphines, (PMe3)2NiNPh, or before them, where a chelate is moved to)
  [/^((?:\((?:P[^()]{2,8}|dtbpe|dippe|dcpe|bpy|phen)\)2?)|)(Ni)((?:\((?:dtbpe|dippe|dcpe)\))?)N(Me|tBu|Ar|Ph|Ad|Mes|Dipp)$/, (_all, before, metal, after, group) => (before || after ? `${before}${metal}${after}(N${group})` : _all)],
  // (an acyl with no brackets before a ligand in them, PdCOMe(PPh3)Cl: the ligand is the metal's)
  [/^()(Pd|Pt|Ni|Rh|Ir|Co|Mn|Re|Fe|Ru|Os)CO(Me|CH3|Et|Ph|tBu|iPr)(?=\((?:P[A-Z(]|PCy|dpp[a-z]|dmpe|bpy|py|phen|CO))/, '$2(CO$3)'],
  // (and before a phosphine and a halide with none, PdCOMePPh3Cl)
  [/^()(Pd|Pt|Ni|Rh|Ir)CO(Me|CH3|Et|Ph|tBu|iPr)(P(?:Ph|Me|Et|Cy|tBu|iPr)3)(Cl|Br|I|OAc|OTf)$/, '$2(CO$3)($4)$5'],
  // (two acetates after an alkyl, a silyl or an amine with no brackets, PdNEt3OAc2: no ethyl acetate or acetic anhydride)
  [/^()(Pd|Pt|Ni|Rh|Ir|Ru|Cu|Zn|Hg)(CH2Ph|N(?:Me|Et)3|Si(?:Me|Et|Ph)3)OAc2$/, '$2($3)(OAc)2'],
  // (an acetate, a phosphine and a halide with no brackets, PdOAcPPh3Cl: the halide is no phosphorus's)
  [/^()(Pd|Pt|Ni|Rh|Ir|Ru|Cu|Ag|Au)(OAc|OCOMe)(P(?:Ph|Me|Et|Cy|tBu|iPr)3)(Cl|Br|I)$/, '$2(OAc)($4)$5'],
  // (a hydrogen cyanide after a halide or before its metal, PdCl2NCH and HCNPd)
  // (the same halide on both sides counted together, Cl2PdCl2NCMe: PdCl4(NCMe))
  [/^((?:Cl|Br|I)2?|)(Pd|Pt|Ni|Rh|Ir|Ru|Cu|Ag|Au)((?:Cl|Br|I)\d?|)NC(H|Me|CH3|Ph|Et|tBu)$/, (_all, before, metal, after, group) => `${metal}${before && before.replace(/\d/, '') === after.replace(/\d/, '') ? `${before.replace(/\d/, '')}${Number(/\d/.exec(before)?.[0] ?? 1) + Number(/\d/.exec(after)?.[0] ?? 1)}` : before && after ? `(${before})(${after})` : before + after}(NC${group})`],
  // (acetophenone before its metal's halide, (OC(Me)Ph)PdCl2)
  [/^\(OC\((Me|Et|CH3)\)Ph\)([A-Z][a-z]?)((?:Cl|Br|I)\d?)$/, '$2$3(O=C($1)Ph)'],
  [/^HCN()(Pd|Pt|Ni|Rh|Ir|Cu|Ag|Au)((?:Cl|Br|I)\d?|)$/, '$2(NCH)$3'],
  [/^(?:NC|CN)()(Pd|Pt|Ni)CN$/, '$2(CN)2'],
  // (alkyls after a dioxide, CpMoO2Me2: on the metal, not an ether)
  [/^(Cp\*?)(Mo|W|Re|Tc)O2\(?(Me|Et|Ph|Bn|nBu)\)?([2-4])$/, '$2O2($3)$4($1)'],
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
  [/^(Cp\*?2?|C5H5|Ind|)([A-Z][a-z]?)(OC2H5|OCH2CH3|OC3H7|OC4H9|OC5H11|OC6H5|SC2H5|SCH2CH3|SC3H7|SC4H9|SC6H5)$/, '$1$2($3)'],
  // (a silyloxide with a halide, a hydrogen or an alkoxide on its silicon, no oxide with a silyl)
  [/^(Cp\*?2?|)([A-Z][a-z]?)O(Si(?:(?:Me2|Ph2|Et2)(?:Cl|Br|F|H|OH|OMe|OEt)|(?:Cl|F|Br)3|\((?:OMe|OEt)\)3))$/, '$1$2(O$3)'],
  [/^()([A-Z][a-z]?)OSiCH3Ph2$/, '$2(OSiPh2(CH3))'],
  // (two acetates or triflates before a metal and its diphosphine, (OAc)2Pd(dppe))
  [/^(\((?:OAc|OTf|O2CCF3)\)2)([A-Z][a-z]?)(\((?:dpp[mepbf]|dcpe|dmpe|depe|dippe|dtbpe|P[^()]{2,5}2?[^\s]{3,18}2)\))$/, '$2$1$3'],
  // (a diphosphine with no brackets of its own, by its name)
  [/^()([A-Z][a-z]?)((?:Cl2|Br2|I2)?)P(Ph|Cy|Me|Et|iPr|tBu)2(\(C2H4\)|C2H4|CH2|CH2CH2|\(CH2\)[1-6])P(Ph|Cy|Me|Et|iPr|tBu)2((?:Cl2|Br2|I2|Me2|\(OAc\)2)?)$/, (all, _f, metal, before, one, link, other, after) => {
    if (one !== other || (before && (after || link === '(C2H4)'))) return all;
    return `${metal}(${diphosphine(one, link)})${before}${after}`;
  }],
  // (acids' anions with their hydrogen, group or sodium last, CuSO4H, PdSO3NHMe and CuSO3Na, after pyridines too, Pdpy2SO3Me; and a sulfite after a ring or diene, RuCpSO3)
  [/^()([A-Z][a-z]?)((?:py[2-4]?)?)(CO3H|SO3H|SO4(?:H|Me|Et|Ph|Bn|tBu|iPr|nBu)|SO3(?:Na|K|Li)|SO3N(?:H2|H(?:Me|Et|Ph|\((?:Me|Et|Ph)\))|Me2|Et2))$/, (_all, _f, metal, py, acid) => `${metal}${pyridines(py)}(${anionLast(acid)})`],
  [/^()([A-Z][a-z]?)(py[2-4]?)((?:O?SO[23]|O)(?:Me|Et|Ph|CF3|Tol)|OTf|OMs|OTs|OAc)$/, (_all, _f, metal, py, acid) => `${metal}${pyridines(py)}(${acid})`],
  [/^()([A-Z][a-z]?)(Cp\*?|COD|cod|NBD|nbd)SO3$/, '$2($3)(SO3)'],
  // (acetophenone, acetic acid and benzoic acid as ligands of a metal's halide or acetate)
  [/^((?:Cl\d?|Br\d?)?)([A-Z][a-z]?)([A-Za-z\d()]{0,12})\(OC\((Me|Et|CH3)\)Ph\)/, (all, before, metal, between, alkyl) => (/Cl|Br|I(?![a-z])/.test(before + between) ? `${before}${metal}${between}(O=C(${alkyl})Ph)` : all)],
  [/^(\[?(?:Cl\d?|Br\d?)?)([A-Z][a-z]?)([A-Za-z\d]{0,8}(?:\((?:PPh3|OAc)\)\d?)?)\(HO2C(Me|CH3|Ph)\)/, (_all, before, metal, between, acid) => `${before}${metal}${between}${acid === 'Ph' ? '(O=C(OH)Ph)' : '(HOAc)'}`],
];

/** A metal's carboxylate with no brackets: what is before the metal ([1]), the metal ([2]), one or two groups of one place ([3]), the acid's group ([4]) and what is after it ([5]). */
const CARBOXYLATE_INSIDE = /^(\[?(?:Cp\*?2?|(?:\([A-Za-z\d-]{2,8}\)\d?){1,2})?)([A-Z][a-z]?)((?:Cl|Br|I|H|CH3|Me|Et|Ph|Bn|Np|i-?Pr|[nt]-?Bu){0,2})O2C(Me|CH3|Et|Ph|CF3|t-?Bu|i-?Pr|H)(|Cl|Br|I|py|bpy|phen|\(P.{1,40}|P(?:(?:Ph|Me|Et|Cy|Bu|i-?Pr|[nt]-?Bu)3|Ph2Me|Me2Ph)(?:Cl|Br|I)?|NC(?:Me|Ph)|CN|PPh2Cl|O\((?:Me|SiMe3)\))$/;

/** What is after such a carboxylate, each ligand in brackets of its own. */
const apart = (rest: string): string => {
  const donor = /^(P(?:(?:Ph|Me|Et|Cy|Bu|i-?Pr|[nt]-?Bu)3|Ph2Me|Me2Ph|Ph2Cl)|NC(?:Me|Ph)|CN|py|bpy|phen)(Cl|Br|I|)$/.exec(rest);
  return donor ? `(${donor[1]})${donor[2]}` : rest.replace(/^O\((Me|SiMe3)\)$/, '(O$1)');
};

/** Main-group metals that take acids' anions. */
const MAIN = /^(?:Mg|Ca|Sr|Ba|Al|Zn|Cd|Hg|Sn|Pb|Bi|Ga|In|Tl)$/;
/** A label without its brackets, what they hold and the counts after them. */
const outsideBrackets = (label: string): string => {
  let depth = 0, out = '';
  for (let i = 0; i < label.length; i++) {
    if (label[i] === '(') depth++;
    else if (label[i] === ')') { depth--; if (!depth && /\d/.test(label[i + 1] ?? '')) i++; }
    else if (!depth) out += label[i];
  }
  return out;
};
/** Whether a place in a label is inside another pair of brackets. */
const inBrackets = (label: string, at: number): boolean => { let depth = 0; for (let i = 0; i < at; i++) depth += label[i] === '(' ? 1 : label[i] === ')' ? -1 : 0; return depth > 0; };

/** An arene on a metal by the name both readers know. */
const areneName = (name: string): string => (/^(?:C6H6|PhH|benzene)$/.test(name) ? 'η6-benzene' : /^(?:C6H3Me3|mesitylene)$/.test(name) ? 'η6-mesitylene' : name === 'C6Me6' ? 'η6-hexamethylbenzene' : 'η6-toluene');

/** The complex as both readers read it; any other label as it is. `transition`: whether a symbol is a transition metal's. */
export function clearerComplex(label: string, transition: (symbol: string) => boolean): string {
  // (Rf is a perfluoroalkyl group, not rutherfordium)
  if (label.length > 60 || label.includes('Rf')) return label;
  // (glyme in capitals, a ligand, NiCl2(GLYME): no yttrium)
  label = label.replace('(GLYME)', '(glyme)').replace('(Glyme)', '(glyme)');
  // (the same anions already in brackets, Cu(SO4Me)2, (CO3H)2Cu or (PPh3)2Pd(SO4Me)2, on a metal with nothing else but halides and rings outside its brackets)
  const outside = label.includes('(') ? outsideBrackets(label) : '', boxed = /^(?:Cp\*?2?)?([A-Z][a-z]?)(?:(?:Cl|Br|I|F)\d?)?$/.exec(outside);
  if (boxed && (transition(boxed[1]) || MAIN.test(boxed[1]))) label = label.replace(/\((CO3H|SO4(?:Me|Et|Ph|Bn|tBu|iPr|nBu)|SO3N(?:H2|H(?:Me|Et|Ph)|Me2|Et2))\)/g, (all, acid: string, at: number) => (inBrackets(label, at) ? all : `(${anionLast(acid)})`));
  // (such an anion before its metal, (HCO3)2Cu)
  const acidFirst = /^\((HCO3|HSO4|OSO3(?:Me|Et|Ph|Bn|tBu|iPr|nBu)|OSO2N[A-Za-z\d]{1,5})\)(2?)([A-Z][a-z]?)$/.exec(label);
  // (a dithiocarbamate or xanthate written from its group, Zn(Et2NCS2)2 or (Et2NCS2)2Zn: on the metal by its sulfurs)
  const thio = /^(?:([A-Z][a-z]?)\((Me|Et|iPr|nPr|Pr|Bn|Bu|nBu|Ph|Cy)2NCS2\)([234]?)|\((Me|Et|iPr|nPr|Pr|Bn|Bu|nBu|Ph|Cy)2NCS2\)([234]?)([A-Z][a-z]?))$/.exec(label), carrier = thio && (thio[1] ?? thio[6]);
  if (thio && carrier && (transition(carrier) || MAIN.test(carrier))) return `${carrier}(S2CN${thio[2] ?? thio[4]}2)${thio[3] ?? thio[5]}`;
  if (boxed && acidFirst) return `${acidFirst[3]}(${acidFirst[1]})${acidFirst[2]}`;
  // (phosphines with brackets of their own before the metal, (P(C6H5)3)2PdCl2: after it, as Pd(P(C6H5)3)2Cl2)
  const phosphine = /^\((P(?:\((?:[^()]|\([^()]{1,12}\)){2,24}\)3|(?:Ph|Me|Et|Cy)2\([^()]{2,24}\)))\)([2-4]?)([A-Z][a-z]?)((?:Cl|Br|I|F|Me|H)?\d?)$/.exec(label);
  if (phosphine && transition(phosphine[3])) return `${phosphine[3]}(${phosphine[1]})${phosphine[2]}${phosphine[4]}`;
  // (a diphosphine in brackets with the groups of either phosphorus first or last, (tBu2PCH2PtBu2), (Ph2PCH2PPh2) or (PtBu2(CH2)3PtBu2): never a platinum with butyls)
  const typed = label, beside = label.replace(CHELATE, '');
  if (beside !== label && (beside.match(/[A-Z][a-z]?/g) ?? []).some(transition)) label = label.replace(CHELATE, (all, a: string | undefined, b: string | undefined, link: string, c: string) => ((a ?? b) === c && (a || c === 'tBu' || /^\[?\(P/.test(typed)) ? `(${diphosphine(c, link)})` : all));
  // (any other in brackets beside something, (PtBu2CH2CH2PPh2)PdCl2 or SnCl2(PtBu2CH2CH2PtBu2), or an amine, (NiPr2CH2CH2NiPr2)PdCl2: no platinum or nickel on a CH2)
  label = label.replace(/([^([]\(|^\[?\((?=[^()]*(?:\([^()]*\)[^()]*)?\)[^)]))(P(?=t)|N(?=i))(tBu|iPr)2(?:(?=C(?:H2|6H4)|\((?:CH2|C6H4)\))|\(?C([2-4])H([468])\)?(?=[NPAS]))/g, (all, open: string, atom: string, group: string, carbons: string | undefined, hydrogens: string | undefined) => (carbons && Number(hydrogens) !== 2 * Number(carbons) ? all : `${open}${atom}(${group})2${carbons ? `(CH2)${carbons}` : ''}`));
  // (and one whose first donor has its groups before it, Pd(Cy2PCH2CH2PPh2)Cl2 or Pd(Me2NCH2CH2PPh2)Cl2: two groups on that donor, not a chain on it. Not one that ends in a charged donor, Al(Me2NCH2CH2O)3)
  label = label.replace(/([^([]\(|^\[?\((?=[^()]*(?:\([^()]*\)[^()]*)?\)[^)]))(tBu|iPr|nPr|nBu|Cy|Ph|Me|Et|Bn)2([PN])(?=(?:(?:CH2){1,4}|C[2-4]H[468]|C6H4|\((?:CH2\)\d?|C[2-4]H[468]\)|C6H4\)))(?:[PN]\(?(?:[int]?Pr|[int]?Bu|Cy|Ph|Me|Et|Bn|H)\)?2|S(?:Me|Et|Ph|tBu|iPr))\))/g, (_all, open: string, group: string, atom: string) => `${open}${atom}${/^[int]/.test(group) ? `(${group})` : group}2`);
  // (its ethylene with no brackets of its own, which would be a ligand's: Pd(PPh2(C2H4)NMe2)Cl2)
  label = label.replace(/(\([PN](?:Ph|Cy|Me|Et|Bn|\([int](?:Pr|Bu)\))2)\((C2H4|C3H6)\)(?=(?:[PN]\(?(?:[int]?Pr|[int]?Bu|Cy|Ph|Me|Et|Bn|H)\)?2|S(?:Me|Et|Ph|tBu|iPr))\))/g, '$1$2');
  // (and one before its metal, (dtbpe)PdCl2 or (PtBu2CH2PtBu2)Pd(OAc)2, after it, where its ligands are counted)
  const first = CHELATE_FIRST.exec(label);
  if (first && transition(first[4]) && (label !== typed || /^\((?:depe|dippe|dtbpe)\)$/.test(first[2]))) label = `${first[1]}${first[4]}${first[2]}${first[3]}${first[5]}`;
  // (a carbene with two groups after the metal's other ligands, RuCl2(PCy3)2(=CPh2), read beside its metal, and so are two, W(CO)4(=C(OMe)Ph)2)
  const carbene = /^(Cp\*?|(?:\([A-Za-z\d]{1,8}\)\d?){1,3}|)([A-Z][a-z]?)([A-Z(].{1,40}?|)\(=(C(?:(?:Ph|Me|Et)2|\(O(?:Me|Et)\)(?:Me|Ph|Et|nBu)|\((?:Me|Ph)\)O(?:Me|Et)))\)([2-4]?)(.{0,30})$/.exec(label);
  if (carbene && (carbene[1] || carbene[3]) && transition(carbene[2]) && !carbene[3].includes('=')) return `${carbene[2]}(=${carbene[4]})${carbene[5]}${carbene[1].startsWith('Cp') ? `(${carbene[1]})` : carbene[1]}${carbene[3]}${carbene[6]}`;
  // (pyridine after a zinc halide with no brackets, ClZnpy)
  const pyridine = /^(Cl|Br|I)(Zn|Mg|Cd|Hg)py$/.exec(label);
  if (pyridine) return `${pyridine[2]}${pyridine[1]}(py)`;
  // (an alkylidene before a metal's ring, (CHMe)CpFe(CO)2: after it, on the metal)
  const ylidene = /^\((CH2|CHMe|CHPh|CHEt|CMe2|CPh2)\)(Cp\*?(?:Fe|Ru|Os|Mn|Re|Mo|W))(?=\()/.exec(label);
  if (ylidene) return `${ylidene[2]}(=${ylidene[1]})${label.slice(ylidene[0].length)}`;
  // (two halves of a dimer, [RuCl2(C6H6)]2: each as it is read)
  const halves = /^(?:\[(.{8,40})\]|\((.{8,40})\))2$/.exec(label), half = halves && (halves[1] ?? halves[2]);
  if (half && /C6|benzene|toluene|mesitylene|Ph/.test(half)) { const read = clearerComplex(half, transition); if (read !== half && read.includes('η6')) return `[${read}]2`; }
  // (and with round brackets as with square ones, (RuCl2(p-cymene))2, not two metals bonded to each other)
  if (half && label[0] === '(' && /^(?:(?:Ru|Os)(?:Cl|Br|I)2\(p-cymene\)|\(p-cymene\)(?:Ru|Os)(?:Cl|Br|I)2)$/.test(half)) return `[${half}]2`;
  // (an arene by its name or its formula in brackets, Cr(C6H6)(CO)3 or (C6H5Me)Cr(CO)3, by the name both readers know, after the metal)
  const arene = /^((?:\(CO\)3)?)\((C6H6|PhH|benzene|C6Me6|C6H5(?:Me|CH3)|PhMe|toluene|C6H3Me3|mesitylene)\)((?:\(CO\)3)?)(Cr|Mo|W|Mn|Re|Ru|Fe)(.*)$/.exec(label)
    ?? /^()()((?:\(CO\)3)?)(Cr|Mo|W|Mn|Re|Ru|Os|Fe|Rh|Ir)((?:\(CO\)3|(?:Cl|Br|I)2|\(P(?:Ph|Me|Cy)3\))?\((?:C6H6|PhH|benzene|C6H5(?:Me|CH3)|PhMe|toluene|C6H3Me3|mesitylene|C6Me6)\).*)$/.exec(label);
  if (arene) {
    const rest = arene[5].replace(/\((C6H6|PhH|benzene|C6H5(?:Me|CH3)|PhMe|toluene|C6H3Me3|mesitylene|C6Me6)\)/g, (_all, name: string) => `(${areneName(name)})`);
    return `${arene[4]}${arene[2] ? `(${areneName(arene[2])})` : ''}${arene[1]}${arene[3]}${rest}`;
  }
  // (and two arenes before it, (C6H6)2Cr)
  const sandwich = /^\((C6H6|PhH|benzene|C6H5(?:Me|CH3)|PhMe|toluene|C6H3Me3|mesitylene|C6Me6)\)2(Cr|Mo|W)$/.exec(label);
  if (sandwich) return `${sandwich[2]}(${areneName(sandwich[1])})2`;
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
  // (amides and alkyls of a metal before it, ((Me3Si)2N)2Sn or ((Me3Si)2N)2Mg: Sn(N(SiMe3)2)2)
  const heavy = /^\(\((Me|Et|Ph)3Si\)2(N|CH)\)([2-4]?)([A-Z][a-z]?)$/.exec(label);
  // (one amide on a metal of two bonds or more, germanium or magnesium, leaves room for hydrogens, which is flagged as it is typed)
  if (heavy && (heavy[3] || heavy[4] === 'Tl' || transition(heavy[4])) && heavy[4] !== 'Pr' && (/^(?:Ge|Sn|Pb|Mg|Ca|Sr|Ba|Al|Ga|In|Tl|Bi|La|Ce|Nd|Sm|Eu|Gd|Tb|Dy|Ho|Er|Tm|Yb|Lu|Th|U)$/.test(heavy[4]) || transition(heavy[4]))) return `${heavy[4]}(${heavy[2]}(Si${heavy[1]}3)2)${heavy[3]}`;
  // (carboxylates, carbamates and phosphinates before their metal)
  const carbamate = /^\(((?:Me|Et|iPr)2N|NCCH2)CO2\)(2?)(Mg|Zn|Ca|Cu)(Cl|Br|I|)$/.exec(label) ?? /^(NCCH2)CO2()(Mg|Zn|Ca|Cu)(Cl|Br|I|)$/.exec(label);
  if (carbamate) return `${carbamate[3]}(O2C${carbamate[1] === 'NCCH2' ? 'CH2CN' : `N${carbamate[1].slice(0, -1)}`})${carbamate[2]}${carbamate[4]}`;
  const phosphinate = /^\((?:(MeO|EtO)(Ph|Me)|(Ph|Me)H)PO2\)2(Zn|Mg|Ca|Cu|Ni|Co|Mn|Pd)$/.exec(label);
  if (phosphinate) return phosphinate[3] ? `${phosphinate[4]}(O2PH${phosphinate[3]})2` : `${phosphinate[4]}(O2P${phosphinate[2]}(O${phosphinate[1].slice(0, -1)}))2`;
  return label;
}
