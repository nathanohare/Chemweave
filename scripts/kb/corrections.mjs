// Corrections to the PubChem records the compound tables are built from (build-compounds.mjs): records
// whose structure is not the named compound's, so its formula and molar mass were wrong too. Each is
// the compound the name and its measured values belong to; `smiles` is null where the name covers
// several isomers, and all three are for a mixture; `name` says which form the record holds. Molar masses are from IUPAC's abridged standard atomic weights (CIAAW, 2021).
// tests/a-kb-1426-outside.test.ts checks every formula, mass and structure against each other.

/** By PubChem CID: the formula, molar mass, structure or measured value (null: none) to store instead. */
export const CORRECTIONS = {
  // an alkynal; NIOSH Pocket Guide 0407: CH3C6H10OH, 114.2, freezing point −58 °F (−50 °C)
  87468080: { formula: 'C7H14O', mw: 114.19, smiles: null }, // Methylcyclohexanol
  15619088: { formula: 'C6H6O4S', mw: 174.17, smiles: null }, // Hydroxybenzenesulfonic acid: benzenesulfonic acid hydrate
  156614055: { formula: 'C6H3Cl5Si', mw: 280.42, smiles: null, vp: null }, // Trichloro(dichlorophenyl)silane: phenyltrichlorosilane with 2 HCl; 70 mmHg at 25 °C, and it boils at 260 °C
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
  485454: { formula: 'H24Mo7N6O24', mw: 1163.86, smiles: null, mp: null, density: null }, // Ammonium molybdate anhydrous: (NH4)6Mo7O24, without the tetrahydrate's water, melting point and density
  76958330: { formula: 'C4HCoO4', mw: 171.98, smiles: '[C-]#[O+].[C-]#[O+].[C-]#[O+].[C-]#[O+].[Co+].[H-]' }, // Cobalt hydrocarbonyl, HCo(CO)4
  22731621: { formula: 'ClCu2H3O3', mw: 213.56, smiles: '[Cl-].[Cu+2].[Cu+2].[OH-].[OH-].[OH-]' }, // Copper chloride hydroxide, Cu2Cl(OH)3: its density, 3.76 to 3.78, is atacamite's
  156614043: { formula: 'CH2Cu2O5', mw: 221.11, smiles: 'O=C([O-])[O-].[Cu+2].[Cu+2].[OH-].[OH-]' }, // Copper carbonate hydroxide, Cu2CO3(OH)2
  18346908: { formula: 'Cu2O', mw: 143.09, smiles: '[Cu+].[Cu+].[O-2]' }, // Copper(I) oxide
  14809: { formula: 'O2Zn', mw: 97.38, smiles: '[O-][O-].[Zn+2]' }, // Zinc peroxide: zinc with hydrogen peroxide
  10219726: { formula: 'C10H10Fe', mw: 186.03, smiles: '[Fe+2].c1cc[cH-]c1.c1cc[cH-]c1' }, // Ferrocene
  26040: { formula: 'C5FeO5', mw: 195.89, smiles: '[C-]#[O+].[C-]#[O+].[C-]#[O+].[C-]#[O+].[C-]#[O+].[Fe]' }, // Iron pentacarbonyl
  // the triple salt that is sold, 2KHSO5·KHSO4·K2SO4 (307.37 for each KHSO5), not KHSO5 alone
  // (its own PubChem record, potassium caroate: the name led to the one of KHSO5)
  23712892: { cid: 15793144, formula: 'H3K5O18S4', mw: 614.74, smiles: '[K+].[K+].[K+].[K+].[K+].OOS(=O)(=O)[O-].OOS(=O)(=O)[O-].OS(=O)(=O)[O-].[O-]S(=O)(=O)[O-]' }, // Oxone
  20055408: { formula: 'C14H25N3O4S', mw: 331.43, smiles: 'C[C@@H](NC(=O)[C@@H](N)CC(=O)O)C(=O)NC1C(C)(C)SC1(C)C' }, // Alitame: two molecules with five of water
  // isomers added up: one molecule's formula and mass, and no structure, as the name covers them all
  26374: { formula: 'C9H18', mw: 126.24, smiles: null }, // 1-Propene, trimer: the nonenes
  6435908: { formula: 'C4H8', mw: 56.11, smiles: null }, // Butene, all isomers
  62152: { formula: 'C3H4', mw: 40.06, smiles: null }, // Propyne, mixed with propadiene
  24722: { formula: 'C8H19O3PS2', mw: 258.33, smiles: null }, // Demeton: demeton-O and demeton-S
  24692: { formula: 'C6H15O3PS2', mw: 230.28, smiles: null }, // Metasystox: demeton-O-methyl and demeton-S-methyl
  156614068: { formula: 'C18H24N2O6', mw: 364.40, smiles: null }, // Dinocap: dinitro(octyl)phenyl crotonates
  9920327: { name: 'Abamectin (component B1a)', formula: 'C48H72O14', mw: 873.09, smiles: null }, // Abamectin: by its main component, avermectin B1a (at least 80%), as it is sold and dosed
  // mixtures of different compounds, a polymer, minerals and an alloy of varying composition: no formula or mass of their own
  73422990: { formula: null, mw: null, smiles: null }, // 1,3-Dichloropropene with 1,2-dichloropropane
  24670: { formula: null, mw: null, smiles: null }, // Biphenyl with diphenyl ether
  60202781: { formula: null, mw: null, smiles: null }, // Pyrethrins
  127053480: { formula: null, mw: null, smiles: null }, // Virginiamycin
  56841539: { formula: null, mw: null, smiles: null }, // Aristolochic acids
  16212386: { formula: null, mw: null, smiles: null }, // Polymethylene polyphenyl isocyanate
  86278622: { formula: null, mw: null, smiles: null }, // Crocidolite
  91886646: { formula: null, mw: null, smiles: null }, // Ferrosilicon: 15 to 90% silicon
  61565: { formula: null, mw: null, smiles: null }, // Erionite
  25199732: { formula: 'Ni3S2', mw: 240.20, smiles: null }, // Nickel subsulfide: a metallic solid, drawn as NiS beside nickel
  24523: { formula: 'D2', mw: 4.03 }, // Deuterium
  // the form the record holds, said in its name: these are the ones sold, so the masses stay
  516881: { name: 'Potassium dihydrogen arsenate', mw: 180.03 }, // Potassium arsenate, which K3AsO4 is called too
  53393272: { name: 'Potassium osmate dihydrate', mw: 368.45 }, // K2OsO4·2H2O
  23689119: { name: 'Monosodium glutamate monohydrate', density: null }, // (the density is no density)
  73415808: { name: 'Antimony potassium tartrate trihydrate' },
  38078: { name: 'Glyphosate isopropylammonium (Roundup)', smiles: 'CC(C)[NH3+].O=C([O-])CNCP(=O)(O)O' }, // the salt; Roundup is its solution
  14817: { name: 'Phosphorus pentasulfide (P4S10)', mw: 444.50, also: 'P2S5' },
  8071: { name: '1,2-Dimethoxyethane (ethylene glycol dimethyl ether)' }, // in the table under both names before
  // another compound's formula
  73415800: { formula: 'CaO3Si', mw: 116.16, smiles: 'O=[Si]([O-])[O-].[Ca+2]' }, // Calcium silicate: the values are CaSiO3's; the record was Ca(H3SiO4)2
  25247: { formula: 'Hg2N2O6', mw: 525.19, smiles: 'O=[N+]([O-])[O-].O=[N+]([O-])[O-].[Hg+][Hg+]' }, // Mercurous nitrate, half of it before
  24180708: { formula: 'Cl2H12O7Zr', mw: 286.21, smiles: 'O.O.O.O.O.O.[Cl-].[Cl-].[O-2].[Zr+4]' }, // Zirconium oxychloride hexahydrate: with 2 HCl before
  // mercury(I) is Hg–Hg, and these salts are ionic: a structure search finds the right form
  24829: { smiles: '[Br-].[Br-].[Hg+][Hg+]' }, // Mercurous bromide
  24545: { mw: 497.24, smiles: 'O=S(=O)([O-])[O-].[Hg+][Hg+]' }, // Mercurous sulfate
  24956: { mw: 472.08, smiles: '[Cl-].[Cl-].[Hg+][Hg+]' }, // Mercury chloride (Hg2Cl2)
  16683011: { smiles: '[Hg+][Hg+].[O-2]' }, // Mercury oxide (Hg2O)
  46846327: { smiles: 'c1cc[nH+]cc1.O=[Cr](=O)([O-])Cl' }, // Pyridinium chlorochromate
  159879: { smiles: 'c1cc[nH+]cc1.c1cc[nH+]cc1.O=[Cr](=O)([O-])O[Cr](=O)(=O)[O-]' }, // Pyridinium dichromate
  // several isomers under one name: the formula and mass are theirs, the structure was one of them
  638011: { mw: 152.24, smiles: null }, // Citral: geranial and neral
  5363265: { mw: 280.45, smiles: null }, // Gossyplure: the Z,Z and Z,E isomers
  6537506: { mw: 801.38, smiles: null }, // Octabromodiphenyl ethers
  36159: { mw: 564.69, smiles: null }, // Pentabromodiphenyl ethers
  67296: { smiles: null }, // Nonylphenol
  524223: { mw: 231.50, smiles: null }, // Trichloronaphthalene
  114878: { smiles: null }, // Pentachloronaphthalene
  11028658: { smiles: null }, // Hexabromodiphenyl oxide
  3032840: { smiles: null }, // Octabromobiphenyl
  25484: { smiles: null }, // Dipropylene glycol monomethyl ether
  // mixtures and materials of varying composition, which had one component's or a model's formula and mass
  23938: { formula: null, mw: null, smiles: null, bp: null, mp: null, density: null }, // Palladium on carbon: by its loading; the values were the metal's
  172866199: { formula: null, mw: null, smiles: null }, // Carbon Black: C72H26O7S, a model of elemental carbon
  14421: { formula: null, mw: null, smiles: null }, // Aflatoxins
  3014024: { formula: null, mw: null, smiles: null }, // Benzalkonium chloride: C8 to C18 chains
  121494065: { formula: null, mw: null, smiles: null }, // Calcium polysulfide
  6537497: { formula: null, mw: null, smiles: null }, // Chlorinated paraffins
  71586776: { formula: null, mw: null, smiles: null }, // Copper naphthenate
  3467: { formula: null, mw: null, smiles: null }, // Gentamicin: C1, C1a and C2
  131842327: { formula: null, mw: null, smiles: null }, // Mica-group minerals
  121596494: { formula: null, mw: null, smiles: null, density: { text: '0.05-0.3 (expanded)', source: 'NIOSH' } }, // Perlite, expanded: NIOSH gives the crude mineral's 2.2-2.4 before it
  5284469: { formula: null, mw: null, smiles: null }, // Toxaphene
  131633415: { formula: null, mw: null, smiles: null }, // Amosite asbestos
  3086051: { formula: null, mw: null, smiles: null }, // Bacillomycin
  6433563: { formula: null, mw: null, smiles: null }, // Taxine
  20715017: { formula: null, mw: null, smiles: null }, // Iron sorbitex
  31339: { formula: null, mw: null, smiles: null }, // Sucrose acetate isobutyrate
  // a value of another compound, or of another form
  46893156: { name: 'Emamectin (component B1a)', mw: 886.13, vp: null, mp: null, density: null }, // Emamectin: the benzoate's
  117971: { mp: null, flash: null }, // 1,5-Diisopropylnaphthalene: the 2,6 isomer's
  11192: { mw: 183.47, density: null }, // Zinc acetate: zinc sulfide's
  // values no compound can have together, or another isomer's: the right one where a United States
  // government source gives it, else none
  783: { mp: { text: '-259.16 °C', source: 'HSDB' }, bp: { text: '-252.762 °C', source: 'HSDB' } }, // Hydrogen: each was given as the other
  62695: { bp: null, mp: null, vp: null }, // trans-2-Butene: the cis isomer's (NIST Chemistry WebBook: it boils at 274.2 K and melts at 167.6 K)
  23973: { mp: { text: '610 °F', source: 'NIOSH' } }, // Cadmium: "32.0691 °C", a decimal point out of place
  24273: { mw: 192.74, bp: { text: '309.2 °F', source: 'CAMEO' } }, // Vanadium tetrachloride: "1518 °C"
  8016: { bp: { text: '316 °F at 760 mmHg (NTP, 1992)', source: 'CAMEO' } }, // 2-(Methylamino)ethanol: "1559.24 °C"
  3893: { bp: { text: '437 °F at 100 mmHg (NTP, 1992)', source: 'CAMEO' } }, // Lauric acid: "91.4 °C"
  5371562: { bp: { text: '257 °F at 0.0005 mmHg (EPA, 1998)', source: 'CAMEO' } }, // Monocrotophos: "125 °C @ 760 MM HG", the same temperature
  3672772: { vp: null, bp: { text: 'Decomposes', source: 'NIOSH' } }, // Methyl ethyl ketone peroxide: "19 °C"; the vapor pressure was of its mixture with lactose; 118 °C is where NIOSH says it decomposes, not where it boils
  12695: { vp: { text: '5.8 atm', source: 'NIOSH' } }, // Hexafluoroacetone, a gas: "5.0 mm Hg"
  6028: { bp: { text: '164 °C (3.0 kPa)', source: 'HSDB' } }, // 2,3,4,6-Tetrachlorophenol: "64 °C", below its melting point; NTP Chemical Repository: 164 °C at 23 mmHg
  643820: { density: { text: '0.8756 g/cu cm at 20 °C', source: 'HSDB' }, vp: { text: '3.0X10-2 mm Hg at 25 °C (extrapolated)', source: 'HSDB' } }, // Nerol: "3.0X01-2 mm Hg" and "9.8756"; Sigma-Aldrich W277002: 0.876 g/mL at 25 °C
  7321: { bp: null }, // 2,4-Dinitroaniline: "56.7 °C", and it melts at 188 °C
  19855: { bp: null }, // 2-Ethylbutyl acrylate: "10 °C", with 1.7 mmHg at 20 °C
  7173: { bp: null }, // 2,4-D isopropyl ester: "30 °C @ 1 mm Hg", with 0.0002 mmHg at 25 °C
  24812: { bp: null }, // Indium trichloride: "Sublimes at 5 °C", and it melts at 583 °C
  91757: { bp: null }, // Dithiopyr: "65 °C", with 0.000004 mmHg at 25 °C
  9272: { bp: null }, // Thionazin: "80 °C", a boiling point in vacuum without its pressure
  9738: { bp: null }, // Mipafox: "125 °C", the same
  10342051: { bp: null }, // Esfenvalerate: "151-167 °C", the same
  135436526: { bp: null }, // N-Methyl-N'-nitro-N-nitrosoguanidine: "89-97 °C at 225 °C"
  51556: { mw: 438.76, bp: null }, // Fomesafen: the boiling point of Reflex, its solution in water
  31298: { bp: null }, // Tetrakis(hydroxymethyl)phosphonium chloride: its solution's; it melts at 154 °C
  6096946: { bp: null }, // Ammonium thiosulfate: its solution's; it melts at 150 °C
  25516: { bp: null }, // Ammonium fluoride: its solution's; it melts at 238 °C
  25154: { bp: null }, // Cadmium nitrate: the tetrahydrate's; the melting point is the anhydrous salt's
  173000778: { bp: null }, // Zirconium oxychloride: where the octahydrate loses its water
  6917: { vp: null }, // N-Vinyl-2-pyrrolidone: an estimate of 1.1X10-11 mmHg, where it boils at 96 °C at 14 mmHg
  10477: { flash: null }, // Cyanogen chloride: "51 °C" for a gas that doesn't burn (NIOSH: not applicable)
  10442: { flash: null }, // 1,3-Propanediol: "174 °F/ 345 °C", two temperatures that aren't the same
  5462310: { mp: null, density: null }, // Carbon: fullerene's melting point and the apparent density of charcoal
  11594: { density: null }, // 2-Methylheptane: 0.608, less dense than pentane
  12276: { density: null }, // Isophthalonitrile: 4.42, its vapor's against air (128.1 over 29.0)
  73281: { density: null }, // Nicosulfuron: "9.53 g/mL"
  16682730: { density: null }, // Phenylmercuric acetate: 0.24, a solid with 60% mercury
  13297: { density: null }, // 1-(Phenylazo)-2-naphthol: 0.18, a solid
  6325: { density: null }, // Ethylene: "50.5678 g/cu cm"
  22833307: { formula: 'C12H24', mw: 168.32, smiles: null, density: null }, // Propene tetramer: the dodecenes; the density was 0.2937, a liquid's without its first digit
  // molar masses PubChem gives to three figures or fewer
  3028194: { mw: 6.94 }, // Lithium
  3939: { mw: 23.95 }, // Lithium hydroxide
  168937: { mw: 41.96 }, // Lithium hydroxide monohydrate
  62714: { mw: 7.95 }, // Lithium hydride
  10129889: { mw: 68.94 }, // Lithium nitrate
  28112: { mw: 37.95 }, // Lithium aluminum hydride
  2724682: { mw: 107.13 }, // Lithium diisopropylamide
  4148881: { mw: 21.78 }, // Lithium borohydride
  11125: { mw: 73.89 }, // Lithium carbonate
  433294: { mw: 42.39 }, // Lithium chloride
  25489: { mw: 45.88 }, // Lithium peroxide
  26627: { mw: 129.87 }, // Lithium chromate
  61692: { mw: 229.87 }, // Lithium dichromate
  23677927: { mw: 506.05 }, // Lithium (perfluorooctane)sulfonate
  24532: { mw: 22.96 }, // Lithium amide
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
