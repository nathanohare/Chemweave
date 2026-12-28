/**
 * Labels of whole compounds that people write in an order the label reader does not follow, as the spelling it does read.
 * Only for a label with no bond to a structure.
 */

/** An ester's, amide's or acyl halide's half, its O, N or halogen first: Cl, MeO, EtO, Me2N. */
const HALF = /^\((?:(Cl|Br|F)(?:OC|CO)|(MeO|EtO|CH3O|CD3O|C2H5O|iPrO|i-PrO|nPrO|tBuO|t-BuO|nBuO|PhO|BnO)(?:OC|CO)|(H2N|Me2N|Et2N)(?:OC|CO))\)2$/;
/** A phosphinite or phosphonite with its O written last and no brackets, PPh2OMe or PPhOMe2: on its own it is no phosphine oxide. */
const PHOSPHINITE = /^P((?:Ph|Cy|Me|Et|iPr|i-Pr|tBu|t-Bu|nBu|Ar|R))(2?)O(Me|Et|iPr|i-Pr|nPr|tBu|t-Bu|nBu|Ph|Bn|Ar|Cy|CH3|C2H5|C6H5|CH2Ph|SiMe3|TMS|TES|TBS|TIPS)(2?)$/;
/** The groups of an alkali metal's acetylide, NaCCMe. */
const ALKYNYL: Record<string, string> = { Me: 'C', CH3: 'C', Et: 'CC', nBu: 'CCCC', tBu: 'C(C)(C)C', Ph: 'c1ccccc1', C6H5: 'c1ccccc1', TMS: '[Si](C)(C)C', SiMe3: '[Si](C)(C)C', TIPS: '[Si](C(C)C)(C(C)C)C(C)C' };
/** An organic thiocyanate from its N, NCSMe. */
const THIOCYANATE = /^NCS(Me|Et|CH3|C2H5|C3H7|Ph|C6H5|Bn|CH2Ph|iPr|nPr|nBu|tBu|SiMe3|TMS)$/;
/** An organoborate salt with its metal last, PhBF3K. */
const BORATE_SALT = /^([A-Za-z\d(][A-Za-z\d()=-]{0,40}B(?:F3|\(OH\)3))(Li|Na|K|Cs)$/;

/** The same compound as the label reader reads it, (COCl)2 for (ClOC)2; null for any other label. */
export function respelled(label: string): string | null {
  if (label.length > 60) return null;
  const half = HALF.exec(label);
  if (half) return half[1] ? `(CO${half[1]})2` : half[2] ? `(CO2${half[2].slice(0, -1)})2` : `(CON${half[3] === 'H2N' ? 'H2' : `${half[3].slice(0, 2)}2`})2`;
  const phosphorus = PHOSPHINITE.exec(label);
  if (phosphorus && (phosphorus[2] === '2') !== (phosphorus[4] === '2')) {
    const on = phosphorus[3] === 'CH2Ph' ? 'Bn' : phosphorus[3];
    return phosphorus[2] ? `${phosphorus[1]}2PO${on}` : `P${phosphorus[1]}(O${on})2`;
  }
  const sulfur = THIOCYANATE.exec(label);
  // (on silicon it is the isothiocyanate however it is typed, trimethylsilyl isothiocyanate)
  if (sulfur) return /^(?:Si|TMS|TES|TIPS|TBS)/.test(sulfur[1]) ? `SCN${sulfur[1]}` : `${sulfur[1]}SCN`;
  // (a phosphine's tert-butyls, not a platinum with two butyls)
  const amine = /^PtBu2(N(?:Me|Et)2|NH2|NHMe|NHEt|Cl|Br|I|F|OH|Li|Na|K)$/.exec(label) ?? /^(Cl|Br|I|F|Li|Na|K)PtBu2$/.exec(label);
  if (amine) return `tBu2P${amine[1]}`;
  if (label === 'PtBu2SMe') return 'P(tBu)2(SMe)';
  if (/^\((?:MeCO|CH3CO|MeOC)\)2$/.test(label)) return '(COMe)2';
  const sulfonic = /^\(HO3S\)2(CH2|NH)$/.exec(label);
  if (sulfonic) return `${sulfonic[1]}(SO3H)2`;
  return null;
}

/**
 * The ions of a salt that the reader would take for a chain, as SMILES: an acetylide K2C2 or CaC2, a cyanamide Na2CN2 or Ag2CN2 and an
 * alkali metal's sulfide or oxide, K2S, or ethynide, NaC2H. (CaCN2 and MgCN2 are not here: some write a dicyanide so.) Null for any other label.
 */
export function plainSalt(label: string): string | null {
  const m = /^(?:(Li|Na|K|Rb|Cs|Ag|Cu|Tl)2(C2|\(C2\)|CN2|\(CN2\)|NCN|\(NCN\))|(Mg|Ca|Sr|Ba)(C2|\(C2\)|NCN|\(NCN\))|(Li|Na|K|Rb|Cs)2(O|S|Se|Te))$/.exec(label);
  const acetylide = /^(Li|Na|K|Rb|Cs)(?:C2H|CCH|C≡CH|C#CH)$/.exec(label);
  if (acetylide) return `[${acetylide[1]}+].[C-]#C`;
  const alkynyl = /^(Li|Na|K|Rb|Cs)(?:CC|C≡C|C#C|C2)(Me|CH3|Et|nBu|tBu|Ph|C6H5|TMS|SiMe3|TIPS|\1)$/.exec(label);
  if (alkynyl) return alkynyl[2] === alkynyl[1] ? `[${alkynyl[1]}+].[${alkynyl[1]}+].[C-]#[C-]` : `[${alkynyl[1]}+].[C-]#C${ALKYNYL[alkynyl[2]]}`;
  if (!m) return null;
  const metal = m[1] ? `[${m[1]}+].[${m[1]}+]` : m[3] ? `[${m[3]}+2]` : `[${m[5]}+].[${m[5]}+]`;
  const anion = m[6] ? `[${m[6]}-2]` : (m[2] ?? m[4]).includes('N') ? '[N-]=C=[N-]' : '[C-]#[C-]';
  return `${metal}.${anion}`;
}

/** An organotrifluoroborate or -borate salt with its metal last, PhBF3K: the borate, charge typed, and the metal. */
export function borateSalt(label: string): { borate: string; metal: string } | null {
  const m = BORATE_SALT.exec(label);
  return m && { borate: `${m[1]}-`, metal: m[2] };
}

/** Whether a label with no bond is a whole compound in one of these spellings, with no bond of its own to give. */
export const wholeByText = (label: string): boolean => !!(respelled(label) ?? plainSalt(label) ?? borateSalt(label));
