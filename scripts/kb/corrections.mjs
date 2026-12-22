// Corrections to the PubChem records the compound tables are built from (build-compounds.mjs): records
// whose structure is not the named compound's, so its formula and molar mass were wrong too. Each is
// the compound the name and its measured values belong to; `smiles` is null where the name covers
// several isomers. Molar masses are from IUPAC's abridged standard atomic weights (CIAAW, 2021).
// tests/a-kb-1426-outside.test.ts checks every formula, mass and structure against each other.

/** By PubChem CID: the formula, molar mass and structure to store instead. */
export const CORRECTIONS = {
  // an alkynal; NIOSH Pocket Guide 0407: CH3C6H10OH, 114.2, freezing point −58 °F (−50 °C)
  87468080: { formula: 'C7H14O', mw: 114.19, smiles: null }, // Methylcyclohexanol
  15619088: { formula: 'C6H6O4S', mw: 174.17, smiles: null }, // Hydroxybenzenesulfonic acid: benzenesulfonic acid hydrate
  156614055: { formula: 'C6H3Cl5Si', mw: 280.42, smiles: null }, // Trichloro(dichlorophenyl)silane: phenyltrichlorosilane with 2 HCl
  20259910: { formula: 'C15H16', mw: 196.29, smiles: null }, // Isopropylbiphenyl: biphenyl with propane
  56846457: { formula: 'C8H11N', mw: 121.18, smiles: null }, // Xylidine: its six isomers together
  134692469: { formula: 'C6H14O3', mw: 134.17, smiles: null }, // Dipropylene Glycol: two isomers together
  16213126: { formula: 'C6H10O3', mw: 130.14, smiles: null }, // Hydroxypropyl acrylate: acrylic acid with propanediol
  // vernolic acid's anion; the values are the herbicide's, S-propyl dipropylthiocarbamate
  25246088: { formula: 'C10H21NOS', mw: 203.35, smiles: 'CCCSC(=O)N(CCC)CCC' }, // Vernolate
  158115057: { formula: 'HIO4', mw: 191.91, smiles: 'O=I(=O)(=O)O' }, // Periodic acid: three molecules together
  // a hydrogen too few or too many: a radical, a cation, or a metal atom beside the acid
  57426343: { formula: 'C6H18LiNSi2', mw: 167.33, smiles: 'C[Si](C)(C)[N-][Si](C)(C)C.[Li+]' }, // Lithium bis(trimethylsilyl)amide
  6327450: { formula: 'C8H15B', mw: 122.02, smiles: 'B1C2CCCC1CCC2' }, // 9-Borabicyclo[3.3.1]nonane
  9833925: { formula: 'C2H9BS', mw: 75.96, smiles: '[BH3-][S+](C)C' }, // Borane dimethyl sulfide complex
  23712863: { formula: 'C6H16BLi', mw: 105.94, smiles: 'CC[BH-](CC)CC.[Li+]' }, // Lithium triethylborohydride
  6327514: { formula: 'C16H35O3P', mw: 306.43, smiles: 'CCCCC(CC)CO[PH](=O)OCC(CC)CCCC' }, // Bis(2-ethylhexyl) hydrogen phosphite
  6327349: { formula: 'C8H19O3P', mw: 194.21, smiles: 'CCCCO[PH](=O)OCCCC' }, // Dibutyl hydrogen phosphite
  6327654: { formula: 'C4H11O3P', mw: 138.10, smiles: 'CCO[PH](=O)OCC' }, // Diethyl hydrogen phosphite
  6328051: { formula: 'C4H11As', mw: 134.05, smiles: 'CC[AsH]CC' }, // Diethylarsine
  23675242: { formula: 'H2NaO2P', mw: 87.98, smiles: 'O=[PH2][O-].[Na+]' }, // Sodium hypophosphite
  24656: { formula: 'H6NO2P', mw: 83.03, smiles: 'O=[PH2][O-].[NH4+]' }, // Ammonium hypophosphite
  520242: { formula: 'Li3N', mw: 34.83, smiles: '[Li+].[Li+].[Li+].[N-3]' }, // Lithium nitride
  61564: { formula: 'Na2O', mw: 61.98, smiles: '[Na+].[Na+].[O-2]' }, // Sodium monoxide
  24181097: { formula: 'C8H17NaO4S', mw: 232.27, smiles: 'CCCCC(CC)COS(=O)(=O)[O-].[Na+]' }, // Sodium 2-ethylhexyl sulfate
  24181102: { formula: 'CH3NaO3S', mw: 118.08, smiles: 'O=S([O-])CO.[Na+]' }, // Rongalite
};

/** A record with its correction, if it has one. */
export const corrected = (r) => (CORRECTIONS[r.cid] ? { ...r, ...CORRECTIONS[r.cid] } : r);
