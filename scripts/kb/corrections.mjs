// Corrections to the PubChem records the compound tables are built from (build-compounds.mjs): records
// whose structure is not the named compound's, so its formula and molar mass were wrong too. Each is
// the compound the name and its measured values belong to; `smiles` is null where the name covers
// several isomers, and all three are for a mixture. Molar masses are from IUPAC's abridged standard atomic weights (CIAAW, 2021).
// tests/a-kb-1426-outside.test.ts checks every formula, mass and structure against each other.

/** By PubChem CID: the formula, molar mass, structure or measured value (null: none) to store instead. */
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
  // organometallics and salts drawn as radicals or bare metal atoms, or with a charge left over
  53627823: { formula: 'C4H9Li', mw: 64.06, smiles: 'CCC[CH2-].[Li+]' }, // n-Butyllithium
  53628101: { formula: 'C4H9Li', mw: 64.06, smiles: 'C[C-](C)C.[Li+]' }, // tert-Butyllithium
  53629015: { formula: 'C6H5Li', mw: 84.05, smiles: '[c-]1ccccc1.[Li+]' }, // Phenyllithium
  101667988: { formula: 'C4H10Zn', mw: 123.50, smiles: 'C[CH2-].C[CH2-].[Zn+2]' }, // Diethylzinc
  11025: { formula: 'C8H12O8Pb', mw: 443.38, smiles: 'CC(=O)[O-].CC(=O)[O-].CC(=O)[O-].CC(=O)[O-].[Pb+4]' }, // Lead tetraacetate
  485454: { formula: 'H24Mo7N6O24', mw: 1163.86, smiles: null }, // Ammonium molybdate anhydrous: (NH4)6Mo7O24, without the tetrahydrate's water
  76958330: { formula: 'C4HCoO4', mw: 171.98, smiles: '[C-]#[O+].[C-]#[O+].[C-]#[O+].[C-]#[O+].[Co+].[H-]' }, // Cobalt hydrocarbonyl, HCo(CO)4
  22731621: { formula: 'ClCu2H3O3', mw: 213.56, smiles: '[Cl-].[Cu+2].[Cu+2].[OH-].[OH-].[OH-]' }, // Copper chloride hydroxide, Cu2Cl(OH)3: its density, 3.76 to 3.78, is atacamite's
  156614043: { formula: 'CH2Cu2O5', mw: 221.11, smiles: 'O=C([O-])[O-].[Cu+2].[Cu+2].[OH-].[OH-]' }, // Copper carbonate hydroxide, Cu2CO3(OH)2
  18346908: { formula: 'Cu2O', mw: 143.09, smiles: '[Cu+].[Cu+].[O-2]' }, // Copper(I) oxide
  14809: { formula: 'O2Zn', mw: 97.38, smiles: '[O-][O-].[Zn+2]' }, // Zinc peroxide: zinc with hydrogen peroxide
  86278622: { formula: 'Fe5H2Na2O24Si8', mw: 935.88, smiles: null }, // Crocidolite, Na2Fe5Si8O22(OH)2
  10219726: { formula: 'C10H10Fe', mw: 186.03, smiles: '[Fe+2].c1cc[cH-]c1.c1cc[cH-]c1' }, // Ferrocene
  26040: { formula: 'C5FeO5', mw: 195.89, smiles: '[C-]#[O+].[C-]#[O+].[C-]#[O+].[C-]#[O+].[C-]#[O+].[Fe]' }, // Iron pentacarbonyl
  // the triple salt that is sold, 2KHSO5·KHSO4·K2SO4 (307.37 for each KHSO5), not KHSO5 alone
  23712892: { formula: 'H3K5O18S4', mw: 614.74, smiles: '[K+].[K+].[K+].[K+].[K+].OOS(=O)(=O)[O-].OOS(=O)(=O)[O-].OS(=O)(=O)[O-].[O-]S(=O)(=O)[O-]' }, // Oxone
  20055408: { formula: 'C14H25N3O4S', mw: 331.43, smiles: 'C[C@@H](NC(=O)[C@@H](N)CC(=O)O)C(=O)NC1C(C)(C)SC1(C)C' }, // Alitame: two molecules with five of water
  // isomers added up: one molecule's formula and mass, and no structure, as the name covers them all
  26374: { formula: 'C9H18', mw: 126.24, smiles: null }, // 1-Propene, trimer: the nonenes
  6435908: { formula: 'C4H8', mw: 56.11, smiles: null }, // Butene, all isomers
  62152: { formula: 'C3H4', mw: 40.06, smiles: null }, // Propyne, mixed with propadiene
  24722: { formula: 'C8H19O3PS2', mw: 258.33, smiles: null }, // Demeton: demeton-O and demeton-S
  24692: { formula: 'C6H15O3PS2', mw: 230.28, smiles: null }, // Metasystox: demeton-O-methyl and demeton-S-methyl
  156614068: { formula: 'C18H24N2O6', mw: 364.40, smiles: null }, // Dinocap: dinitro(octyl)phenyl crotonates
  9920327: { formula: 'C48H72O14', mw: 873.09, smiles: null }, // Abamectin: by its main component, avermectin B1a (at least 80%), as it is sold and dosed
  22833307: { formula: 'C12H24', mw: 168.32, smiles: null }, // Propene tetramer: the dodecenes
  // mixtures of different compounds, a polymer and a mineral of varying composition: no formula or mass of their own
  73422990: { formula: null, mw: null, smiles: null }, // 1,3-Dichloropropene with 1,2-dichloropropane
  24670: { formula: null, mw: null, smiles: null }, // Biphenyl with diphenyl ether
  60202781: { formula: null, mw: null, smiles: null }, // Pyrethrins
  127053480: { formula: null, mw: null, smiles: null }, // Virginiamycin
  56841539: { formula: null, mw: null, smiles: null }, // Aristolochic acids
  16212386: { formula: null, mw: null, smiles: null }, // Polymethylene polyphenyl isocyanate
  61565: { formula: null, mw: null, smiles: null }, // Erionite
  // no record of its own value: 174 °F and 345 °C are not one flash point
  10442: { flash: null }, // 1,3-Propanediol
  25199732: { formula: 'Ni3S2', mw: 240.20, smiles: null }, // Nickel subsulfide: a metallic solid, drawn as NiS beside nickel
  91886646: { formula: 'FeSi2', mw: 112.02, smiles: null }, // Ferrosilicon: an alloy
  24523: { formula: 'D2', mw: 4.03 }, // Deuterium
  // molar masses PubChem gives to three figures
  102446: { mw: 64.06 }, // sec-Butyllithium
  2724049: { mw: 21.98 }, // Methyllithium
  11010: { mw: 95.45 }, // Dimethylzinc
  5352425: { mw: 207.2 }, // Lead
  5284406: { mw: 807.72 }, // Lead acetate (Pb3(AcO)2(OH)4)
  24572: { mw: 347.13 }, // Lead arsenate (PbHAsO4)
  61600: { mw: 291.24 }, // Lead azide (Pb(N3)2)
  24460: { mw: 323.19 }, // Lead Chromate
  9317: { mw: 325.29 }, // Lead diacetate
  519623: { mw: 447.62 }, // Lead Dimethyldithiocarbamate
  14793: { mw: 239.2 }, // Lead dioxide
  24549: { mw: 245.2 }, // Lead fluoride
  14827: { mw: 223.2 }, // Lead monoxide
  24924: { mw: 331.21 }, // Lead nitrate
  61789: { mw: 450.29 }, // Lead styphnate
  24008: { mw: 303.26 }, // Lead sulfate
  33446: { mw: 319.32 }, // Lead thiosulfate
  24009: { mw: 811.54 }, // Phosphoric acid, lead(2+) salt (2:3)
  6511: { mw: 323.45 }, // Tetraethyllead
  6394: { mw: 267.34 }, // Tetramethyllead
};

/** A record with its correction, if it has one. */
export const corrected = (r) => (CORRECTIONS[r.cid] ? { ...r, ...CORRECTIONS[r.cid] } : r);
