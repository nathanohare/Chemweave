// The Knowledge Base's glossary: a one-line meaning for every acronym and abbreviation its tables
// use (data sources, NMR terms, identifiers, common reagents and solvents). Shown as the tooltip on
// any abbreviation in the Knowledge Base, and as a table of its own. Written for this program.

export interface GlossaryEntry {
  /** The abbreviation as it is written (HSDB, NMR, DIPEA). */
  term: string;
  /** What it stands for, written out. */
  full: string;
  /** What it means, in one line (may be empty when the full name says it all). */
  meaning: string;
  /** The kind of term: for grouping and filtering. */
  kind: 'Source' | 'NMR' | 'Identifier' | 'Property' | 'Reagent' | 'Solvent' | 'Lab';
}

export const GLOSSARY: GlossaryEntry[] = [
  // sources
  { term: 'NIOSH', full: 'National Institute for Occupational Safety and Health', meaning: 'The US agency for research on workplace health; publishes the NIOSH Pocket Guide to Chemical Hazards.', kind: 'Source' },
  { term: 'OSHA', full: 'Occupational Safety and Health Administration', meaning: 'The US agency that sets and enforces workplace limits.', kind: 'Source' },
  { term: 'HSDB', full: 'Hazardous Substances Data Bank', meaning: 'A US National Library of Medicine toxicology database, now part of PubChem.', kind: 'Source' },
  { term: 'CAMEO', full: 'CAMEO Chemicals (NOAA)', meaning: 'The US NOAA database of reactivity and response information.', kind: 'Source' },
  // NMR
  { term: 'NMR', full: 'Nuclear magnetic resonance', meaning: '', kind: 'NMR' },
  { term: 'ppm', full: 'Parts per million', meaning: 'One part in a million: the unit of chemical shift (δ), and how much of a gas or vapor is in the air, by volume.', kind: 'NMR' },
  { term: 'J', full: 'Coupling constant', meaning: 'Splitting between lines of a multiplet, in Hz.', kind: 'NMR' },
  { term: 'HDO', full: 'Partly deuterated water', meaning: 'The water peak seen in deuterated solvents.', kind: 'NMR' },
  { term: 's', full: 'Singlet', meaning: '', kind: 'NMR' },
  { term: 'd', full: 'Doublet', meaning: '', kind: 'NMR' },
  { term: 't', full: 'Triplet', meaning: '', kind: 'NMR' },
  { term: 'q', full: 'Quartet', meaning: '', kind: 'NMR' },
  { term: 'quint', full: 'Quintet', meaning: 'Five lines; the residual CHD₂ peak of CD₃ solvents.', kind: 'NMR' },
  { term: 'sept', full: 'Septet', meaning: 'Seven lines; the ¹³C peak of a CD₃ group.', kind: 'NMR' },
  { term: 'm', full: 'Multiplet', meaning: '', kind: 'NMR' },
  { term: 'br', full: 'Broad', meaning: '', kind: 'NMR' },
  { term: 'qNMR', full: 'Quantitative NMR', meaning: 'Purity or amount measured against a weighed internal standard.', kind: 'NMR' },
  // identifiers and properties
  { term: 'CAS', full: 'CAS Registry Number', meaning: 'A compound\'s number from the Chemical Abstracts Service, such as 109-99-9 for THF.', kind: 'Identifier' },
  { term: 'SMILES', full: 'Simplified Molecular Input Line Entry System', meaning: 'A structure written as a line of text.', kind: 'Identifier' },
  { term: 'InChI', full: 'International Chemical Identifier', meaning: 'IUPAC\'s standard text identifier for a structure.', kind: 'Identifier' },
  { term: 'InChIKey', full: 'Hashed InChI', meaning: 'A fixed-length key made from the InChI, for searching.', kind: 'Identifier' },
  { term: 'MW', full: 'Molecular weight', meaning: 'In g/mol.', kind: 'Property' },
  { term: 'mp', full: 'Melting point', meaning: 'In °C.', kind: 'Property' },
  { term: 'bp', full: 'Boiling point', meaning: 'In °C at 1 atm unless a pressure is given.', kind: 'Property' },
  { term: 'nD', full: 'Refractive index', meaning: 'Measured with the sodium D line, at 20 °C unless stated.', kind: 'Property' },
  { term: 'eV', full: 'Electronvolt', meaning: 'An energy unit for single atoms and molecules; 1 eV per particle is 96.485 kJ/mol.', kind: 'Property' },
  { term: 'HSAB', full: 'Hard and soft acids and bases', meaning: 'Pearson\'s rule that hard Lewis acids bind hard bases best and soft acids soft bases.', kind: 'Property' },
  { term: 'logP', full: 'Octanol–water partition coefficient (log)', meaning: 'Higher means more oily; also a guide to skin uptake.', kind: 'Property' },
  { term: 'logS', full: 'Water solubility (log, mol/L)', meaning: '0 is 1 mol/L; −4 is 0.1 mmol/L.', kind: 'Property' },
  { term: 'pKa', full: 'Acid dissociation constant (−log)', meaning: 'Lower is more acidic; depends on the solvent (water, DMSO).', kind: 'Property' },
  { term: 'pKb', full: 'Base dissociation constant (−log)', meaning: 'In water, pKa of the protonated base = 14 − pKb.', kind: 'Property' },
  { term: 'Kow', full: 'Octanol/water partition coefficient', meaning: 'log Kow above 0 means the compound prefers octanol (fats, skin) to water.', kind: 'Property' },
  { term: 'σm', full: 'Hammett sigma, meta', meaning: 'How strongly a group meta to a reaction site pulls (positive) or pushes (negative) electron density, from the ionization of benzoic acids.', kind: 'Property' },
  { term: 'σp', full: 'Hammett sigma, para', meaning: 'The same for a para group, where resonance adds to the field effect: NMe₂ −0.83, NO₂ +0.78.', kind: 'Property' },
  { term: 'ICH Q3C', full: 'International Council for Harmonisation guideline Q3C, Impurities: Residual Solvents', meaning: 'Sorts solvents by how much may remain in a medicine: Class 1 to be avoided, Class 2 limited by toxicity (a ppm limit each), Class 3 low toxicity (up to 0.5%).', kind: 'Solvent' },
  { term: 'Rf', full: 'Retention factor', meaning: 'Distance a spot moves on a TLC plate divided by the solvent front\'s distance.', kind: 'Lab' },
  { term: 'TLC', full: 'Thin-layer chromatography', meaning: '', kind: 'Lab' },
  { term: 'KF', full: 'Karl Fischer titration', meaning: 'Measures water content, often in ppm.', kind: 'Lab' },
  { term: 'm/v', full: 'Mass per volume', meaning: '20% m/v is 20 g per 100 mL.', kind: 'Lab' },
  { term: 'Sure/Seal', full: 'Sure/Seal bottle', meaning: 'A bottle with a crown cap over a septum liner, for taking air-sensitive liquids out by syringe or cannula.', kind: 'Lab' },
  // reagents
  { term: 'DIPEA', full: 'N,N-Diisopropylethylamine (Hünig\'s base)', meaning: '', kind: 'Reagent' },
  { term: 'DMAP', full: '4-(Dimethylamino)pyridine', meaning: '', kind: 'Reagent' },
  { term: 'DBU', full: '1,8-Diazabicyclo[5.4.0]undec-7-ene', meaning: '', kind: 'Reagent' },
  { term: 'LDA', full: 'Lithium diisopropylamide', meaning: '', kind: 'Reagent' },
  { term: 'LiHMDS', full: 'Lithium bis(trimethylsilyl)amide', meaning: '', kind: 'Reagent' },
  { term: 'NaHMDS', full: 'Sodium bis(trimethylsilyl)amide', meaning: '', kind: 'Reagent' },
  { term: 'KHMDS', full: 'Potassium bis(trimethylsilyl)amide', meaning: '', kind: 'Reagent' },
  { term: 'TBAF', full: 'Tetrabutylammonium fluoride', meaning: '', kind: 'Reagent' },
  { term: 'DMP', full: 'Dess–Martin periodinane', meaning: '', kind: 'Reagent' },
  { term: 'IBX', full: '2-Iodoxybenzoic acid', meaning: '', kind: 'Reagent' },
  { term: 'TEMPO', full: '(2,2,6,6-Tetramethylpiperidin-1-yl)oxyl', meaning: '', kind: 'Reagent' },
  { term: 'DDQ', full: '2,3-Dichloro-5,6-dicyano-1,4-benzoquinone', meaning: '', kind: 'Reagent' },
  { term: 'mCPBA', full: '3-Chloroperoxybenzoic acid', meaning: '', kind: 'Reagent' },
  { term: 'NBS', full: 'N-Bromosuccinimide', meaning: '', kind: 'Reagent' },
  { term: 'm-CPBA', full: 'meta-Chloroperoxybenzoic acid', meaning: '', kind: 'Reagent' },
  { term: 'PCC', full: 'Pyridinium chlorochromate', meaning: '', kind: 'Reagent' },
  { term: 'AIBN', full: 'Azobisisobutyronitrile', meaning: 'Radical initiator.', kind: 'Reagent' },
  { term: 'TBAT', full: 'Tetrabutylammonium difluorotriphenylsilicate', meaning: 'Dry, non-hygroscopic fluoride source.', kind: 'Reagent' },
  { term: 'TASF', full: 'Tris(dimethylamino)sulfonium difluorotrimethylsilicate', meaning: 'Dry fluoride source.', kind: 'Reagent' },
  { term: 'TsOH', full: 'p-Toluenesulfonic acid', meaning: '', kind: 'Reagent' },
  { term: 'NCS', full: 'N-Chlorosuccinimide', meaning: '', kind: 'Reagent' },
  { term: 'NIS', full: 'N-Iodosuccinimide', meaning: '', kind: 'Reagent' },
  { term: 'DCC', full: 'N,N\'-Dicyclohexylcarbodiimide', meaning: '', kind: 'Reagent' },
  { term: 'DCU', full: 'N,N\'-Dicyclohexylurea', meaning: 'The by-product of DCC couplings.', kind: 'Reagent' },
  { term: 'EDC', full: '1-Ethyl-3-(3-dimethylaminopropyl)carbodiimide', meaning: '', kind: 'Reagent' },
  { term: 'HATU', full: 'Hexafluorophosphate azabenzotriazole tetramethyl uronium', meaning: 'A peptide coupling reagent.', kind: 'Reagent' },
  { term: 'HOBt', full: '1-Hydroxybenzotriazole', meaning: '', kind: 'Reagent' },
  { term: 'TBSCl', full: 'tert-Butyldimethylsilyl chloride', meaning: '', kind: 'Reagent' },
  { term: 'TMSCl', full: 'Trimethylsilyl chloride', meaning: '', kind: 'Reagent' },
  { term: 'TMSCN', full: 'Trimethylsilyl cyanide', meaning: '', kind: 'Reagent' },
  { term: 'TFA', full: 'Trifluoroacetic acid', meaning: '', kind: 'Reagent' },
  { term: 'TFAA', full: 'Trifluoroacetic anhydride', meaning: '', kind: 'Reagent' },
  { term: 'Tf2O', full: 'Trifluoromethanesulfonic anhydride', meaning: '', kind: 'Reagent' },
  { term: 'TsCl', full: 'p-Toluenesulfonyl chloride', meaning: '', kind: 'Reagent' },
  { term: 'MsCl', full: 'Methanesulfonyl chloride', meaning: '', kind: 'Reagent' },
  { term: 'Boc2O', full: 'Di-tert-butyl dicarbonate', meaning: '', kind: 'Reagent' },
  { term: 'BHT', full: 'Butylated hydroxytoluene', meaning: 'Radical inhibitor added to ethers such as THF.', kind: 'Reagent' },
  { term: 'Ph3PO', full: 'Triphenylphosphine oxide', meaning: 'The by-product of Wittig, Mitsunobu and Appel reactions.', kind: 'Reagent' },
  { term: 'DIAD', full: 'Diisopropyl azodicarboxylate', meaning: '', kind: 'Reagent' },
  { term: 'DEAD', full: 'Diethyl azodicarboxylate', meaning: '', kind: 'Reagent' },
  { term: 'DIBAL', full: 'Diisobutylaluminum hydride', meaning: '', kind: 'Reagent' },
  // solvents
  { term: 'THF', full: 'Tetrahydrofuran', meaning: '', kind: 'Solvent' },
  { term: 'DCM', full: 'Dichloromethane', meaning: '', kind: 'Solvent' },
  { term: 'DMF', full: 'N,N-Dimethylformamide', meaning: '', kind: 'Solvent' },
  { term: 'DMA', full: 'N,N-Dimethylacetamide', meaning: '', kind: 'Solvent' },
  { term: 'DMSO', full: 'Dimethyl sulfoxide', meaning: '', kind: 'Solvent' },
  { term: 'NMP', full: 'N-Methyl-2-pyrrolidone', meaning: '', kind: 'Solvent' },
  { term: 'HMPA', full: 'Hexamethylphosphoramide', meaning: 'A carcinogen; DMPU is the usual substitute.', kind: 'Solvent' },
  { term: 'DMPU', full: 'N,N\'-Dimethylpropyleneurea', meaning: '', kind: 'Solvent' },
  { term: 'DME', full: '1,2-Dimethoxyethane', meaning: '', kind: 'Solvent' },
  { term: 'MTBE', full: 'Methyl tert-butyl ether', meaning: '', kind: 'Solvent' },
  { term: 'CPME', full: 'Cyclopentyl methyl ether', meaning: '', kind: 'Solvent' },
  { term: '2-MeTHF', full: '2-Methyltetrahydrofuran', meaning: '', kind: 'Solvent' },
  { term: 'MeCN', full: 'Acetonitrile', meaning: '', kind: 'Solvent' },
  { term: 'EtOAc', full: 'Ethyl acetate', meaning: '', kind: 'Solvent' },
  { term: 'Et2O', full: 'Diethyl ether', meaning: '', kind: 'Solvent' },
  { term: 'PE', full: 'Petroleum ether', meaning: 'A low-boiling alkane mixture, not an ether.', kind: 'Solvent' },
  { term: 'IPA', full: 'Isopropanol (2-propanol)', meaning: '', kind: 'Solvent' },
  { term: 'HFIP', full: '1,1,1,3,3,3-Hexafluoro-2-propanol', meaning: '', kind: 'Solvent' },
  { term: 'TFE', full: '2,2,2-Trifluoroethanol', meaning: '', kind: 'Solvent' },
  { term: 'TLV', full: 'Threshold Limit Value', meaning: 'ACGIH\'s advised workplace limit for breathing a substance, as an 8-hour average.', kind: 'Property' },
  { term: 'VP', full: 'Vapor pressure', meaning: 'The pressure of the vapor a liquid or a solid stands under: higher evaporates faster and puts more in the air. The unit is in the column heading, and the temperature it was measured at is in that heading\'s tip or in the column beside it; a liquid boils where its vapor pressure reaches the pressure around it, 1 atm (760 mmHg, 1013 hPa) at sea level.', kind: 'Property' },
  { term: 'EROS', full: 'Encyclopedia of Reagents for Organic Synthesis', meaning: 'Wiley\'s reagent encyclopedia; its short summary for each reagent is free to read.', kind: 'Reagent' },
];

const BY_TERM = new Map(GLOSSARY.map((g) => [g.term.toLowerCase(), g]));

/** The glossary entry for a term (any case), or null. */
export function glossaryEntry(term: string): GlossaryEntry | null {
  return BY_TERM.get(term.trim().toLowerCase()) ?? null;
}

/** The tooltip for a term: "HSDB: Hazardous Substances Data Bank. A US National Library…", or null. */
export function glossaryTip(term: string): string | null {
  const g = glossaryEntry(term);
  if (!g) return null;
  return g.meaning ? `${g.term}: ${g.full}. ${g.meaning}` : `${g.term}: ${g.full}`;
}

/** Terms explained only when they are the whole text (one-letter NMR terms, "J", "bp"): never matched inside other text. */
const WHOLE_ONLY = new Set(['s', 'd', 't', 'q', 'm', 'br', 'j', 'mp', 'bp', 'pe', 'kf']);
/** Of those, the NMR terms, which are always lower case: S is sulfur and Br bromine. */
const LOWER_CASE_ONLY = new Set(['s', 'd', 't', 'q', 'm', 'br']);

/**
 * The glossary's own terms by their first character, longest first (2-MeTHF, σp, ICH Q3C, m/v and
 * Sure/Seal too, which are no plain run of letters).
 */
const TERMS_BY_START = new Map<string, string[]>();
for (const { term } of [...GLOSSARY].sort((a, b) => b.term.length - a.term.length)) {
  const t = term.toLowerCase();
  if (!WHOLE_ONLY.has(t)) TERMS_BY_START.set(t[0], [...(TERMS_BY_START.get(t[0]) ?? []), t]);
}
const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Solvents with no entry of their own, before the hyphen of a pair ("MeOH-DCM", "n-heptane-EtOAc"), and the reagents sold as solutions, "TBAF-THF". */
const UNEXPLAINED_SOLVENT = /(?:^|[^\p{L}\p{N}-])(?:MeOH|EtOH|(?:i|n)-?PrOH|t-?BuOH|H2O|water|(?:(?:n|c|i|cyclo|iso|methylcyclo)-?)?(?:hexanes?|heptanes?|pentanes?)|iso-?octane|TBAF|BH3|(?:(?:[nst]|sec|tert)-?)?BuLi|MeLi|PhLi|LDA|(?:Li|Na|K)HMDS|DIBAL|(?:Me|Et|Ph)MgBr|toluene|benzene|dioxane|acetone|CH2Cl2|CHCl3|DCE)$/iu;

/** The glossary term written at `at` as a word of its own, or null. */
function termAt(text: string, at: number, paired = false): string | null {
  const terms = TERMS_BY_START.get(text[at].toLowerCase());
  if (!terms || (at > 0 && WORD_CHAR.test(text[at - 1]))) return null;
  // (after a hyphen, only behind a locant or a solvent's own name: the THF of "2-THF" and the DMF of "DCM-DMF", not of "N-DMF")
  const solvents = paired || (at > 1 && text[at - 1] === '-' && UNEXPLAINED_SOLVENT.test(text.slice(Math.max(0, at - 20), at - 1)));
  if (at > 1 && !solvents && text[at - 1] === '-' && /\p{L}[A-Za-z0-9]{0,20}$/u.test(text.slice(Math.max(0, at - 22), at - 1))) return null;
  // (σp⁺ is another constant than σp, typed "σp+" or "sigma p-" as well)
  return terms.find((t) => text.slice(at, at + t.length).toLowerCase() === t && !/[\p{L}\p{N}⁺⁻]/u.test(text[at + t.length] ?? '')
    && !(/^(?:σ|sigma)/.test(t) && /^[+−-](?![\p{L}\p{N}])/u.test(text.slice(at + t.length, at + t.length + 2)))) ?? null;
}

/**
 * Text cut into pieces, each known abbreviation a piece with its tooltip: for showing a header or
 * cell with the abbreviations explained on hover. Short words that are ordinary English or NMR
 * letters (s, d, m, bp) are explained only when they are the whole text.
 */
export function explainPieces(text: string): { text: string; tip?: string }[] {
  const whole = text.trim();
  if (WHOLE_ONLY.has(whole.toLowerCase())) {
    const tip = LOWER_CASE_ONLY.has(whole.toLowerCase()) && whole !== whole.toLowerCase() ? null : glossaryTip(whole);
    return [tip ? { text, tip } : { text }];
  }
  const out: { text: string; tip?: string }[] = [];
  let last = 0, solvent = '';
  for (let i = 0; i < text.length; i++) {
    // (the solvent a hyphen before this place joins to it; DMF-DMA and DMA-DMA are one reagent, an acetal, and no pair)
    const pair = solvent && last === i - 1 && text[last] === '-' && !(/^dm[fa]$/.test(solvent) && /^dma(?![a-z])/i.test(text.slice(i, i + 4)));
    const term = termAt(text, i, !!pair);
    if (term === null) continue;
    // with its deuterium after it the whole word is taken (DMSO-d6), explained by the part before; not with
    // another word, as in a solvent pair (DCM-MeOH, THF-H2O), whose first part alone the tooltip is about
    const end = i + term.length + (/^-d\d{0,2}(?![A-Za-z0-9])/i.exec(text.slice(i + term.length, i + term.length + 5))?.[0].length ?? 0);
    if (i > last) out.push({ text: text.slice(last, i) });
    out.push({ text: text.slice(i, end), tip: glossaryTip(term)! });
    last = end;
    solvent = glossaryEntry(term)!.kind === 'Solvent' ? term : '';
    i = end - 1;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}
