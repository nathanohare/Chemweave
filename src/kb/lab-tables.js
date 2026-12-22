// Two bench tables: which common solvents mix (Miscibility), and the strength of concentrated acids
// and ammonia with the pH of 0.1 M solutions (Acids and Bases). Both are plain facts, entered here
// from the charts the maintainer uses; the concentrated reagents' molarities agree with % × density ÷ molar
// mass (tests/kb-lab-tables.test.ts checks them).
/** The solvents of the miscibility chart, in the order it lists them. */
export const MISCIBLE_SOLVENTS = [
    'Acetic acid', 'Acetone', 'Acetonitrile', 'Benzene', '1-Butanol', 'Butyl acetate', 'Carbon tetrachloride', 'Chloroform',
    'Cyclohexane', '1,2-Dichloroethane', 'Dichloromethane', 'Diethyl ether', 'Diisopropyl ether', 'DMF', 'DMSO', '1,4-Dioxane',
    'Ethanol', 'Ethyl acetate', 'Heptane', 'Hexane', 'Methanol', 'MEK (2-butanone)', 'MTBE', 'Pentane', '1-Propanol',
    '2-Propanol', 'THF', 'Toluene', 'Trichloroethylene', 'Water', 'Xylene',
];
/**
 * The pairs that form two phases in some proportions; every other pair mixes in all proportions.
 * The supplied chart also shaded xylene + trichloroethylene, which mix: their mixtures have been
 * measured across the whole composition range (Nath and Dubey, J. Phys. Chem. 1981, 85, 886), so
 * that pair is left out.
 */
export const IMMISCIBLE = [
    ['Cyclohexane', 'Acetonitrile'], ['DMF', 'Cyclohexane'], ['DMSO', 'Cyclohexane'], ['Diethyl ether', 'DMSO'],
    ['Heptane', 'DMSO'], ['Heptane', 'DMF'], ['Heptane', 'Acetonitrile'],
    ['Hexane', 'DMSO'], ['Hexane', 'DMF'], ['Hexane', 'Acetonitrile'], ['Hexane', 'Acetic acid'],
    ['Methanol', 'Hexane'], ['Methanol', 'Heptane'], ['Methanol', 'Cyclohexane'],
    ['Pentane', 'Methanol'], ['Pentane', 'DMSO'], ['Pentane', 'DMF'], ['Pentane', 'Acetonitrile'], ['Pentane', 'Acetic acid'],
    ['Diisopropyl ether', 'DMF'],
    ['Water', 'Trichloroethylene'], ['Water', 'Toluene'], ['Water', 'Diisopropyl ether'], ['Water', 'Pentane'], ['Water', 'MEK (2-butanone)'],
    ['Water', 'MTBE'], ['Water', 'Hexane'], ['Water', 'Heptane'], ['Water', 'Diethyl ether'], ['Water', 'Ethyl acetate'],
    ['Water', 'Dichloromethane'], ['Water', '1,2-Dichloroethane'], ['Water', 'Cyclohexane'], ['Water', 'Chloroform'],
    ['Water', 'Carbon tetrachloride'], ['Water', 'Butyl acetate'], ['Water', '1-Butanol'], ['Water', 'Benzene'],
    ['Xylene', 'Water'], ['Xylene', 'DMSO'], ['Xylene', 'DMF'],
];
/** Does this pair form two phases? */
export function immiscible(a, b) {
    return IMMISCIBLE.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}
export const MISCIBILITY_TABLE = {
    id: 'miscibility',
    title: 'Miscibility',
    about: 'Which common solvents mix. A shaded square means the two form two layers in some proportions (immiscible); a clear one means they mix in all proportions. Rest the pointer on a square to name the pair and light up its row and column.',
    noSearch: true,
    columns: [
        { key: 'name', label: 'Solvent' },
        { key: 'immiscible', label: 'Forms two layers with', prose: true },
    ],
    rows: MISCIBLE_SOLVENTS.map((name) => {
        const with_ = MISCIBLE_SOLVENTS.filter((o) => o !== name && immiscible(name, o));
        return { name, immiscible: with_.length ? with_.join(', ') : 'Mixes with all the others' };
    }),
    matrix: {
        names: MISCIBLE_SOLVENTS,
        pairs: IMMISCIBLE,
        mark: 'Immiscible',
        markInfo: 'Immiscible: in some proportions the two form two phases (layers). Many such pairs still dissolve a little in each other.',
        other: 'Miscible',
    },
    sources: [
        { label: 'Common solvent miscibility chart (HPLC solvent suppliers), as supplied by the maintainer' },
        { label: 'Nath, J.; Dubey, S. J. Phys. Chem. 1981, 85, 886 (trichloroethylene + p-xylene mix in all proportions; the chart shaded the pair)', url: 'https://doi.org/10.1021/j150607a030' },
    ],
};
/** Concentrated reagents: % by weight, molarity, mL for 1 L of a 1 M solution, specific gravity. */
const CONCENTRATED = [
    ['Acetic acid', 99.6, 17.4, 57.5, 1.05],
    ['Ammonia (ammonium hydroxide)', 25, 13.3, 75.1, 0.91],
    ['Ammonia (ammonium hydroxide)', 35, 18.1, 55.2, 0.88],
    ['Formic acid', 90, 23.6, 42.4, 1.205],
    ['Formic acid', 98, 25.9, 38.5, 1.22],
    ['Hydrochloric acid', 36, 11.6, 86.2, 1.18], // the chart printed 1.19; 36.0% HCl is 1.1791 g/mL at 20 °C (CRC Handbook)
    ['Nitric acid', 70, 15.7, 63.7, 1.42],
    ['Perchloric acid', 60, 9.2, 108.8, 1.54],
    ['Perchloric acid', 72, 12.2, 82.1, 1.7],
    ['Phosphoric acid', 90, 16.0, 62.4, 1.75],
    ['Sulfuric acid', 98, 18.3, 54.5, 1.835],
];
/** The pH of a 0.1 M (or saturated) solution in water at room temperature. */
const SOLUTION_PH = [
    ['Hydrochloric acid', '0.1 M', 1.1], ['Trichloroacetic acid', '0.1 M', 1.2], ['Oxalic acid', '0.1 M', 1.3],
    // (the salts of weak acids and bases below, boric acid and ammonia are calculated from the
    // acid's pKa, CRC Handbook of Chemistry and Physics, 84th ed. (2004),
    // Dissociation Constants of Inorganic Acids and Bases and of Organic Acids and Bases: 25 °C,
    // boric acid at 20 °C: phosphoric acid 2.16, 7.21, 12.32; carbonic acid 6.35, 10.33; HSO4-
    // 1.99; oxalic acid 1.25, 3.81; boric acid 9.27; acetic acid 4.756; benzoic acid 4.204;
    // 5,5-diethylbarbituric acid (barbital) 7.98 (J. Res. Natl. Bur. Stand. 1952, 48, 84); ammonium
    // ion 9.25 (ammonia's pKb 4.75). Each is the pH from the full charge balance with activity
    // coefficients log γ = −0.51 z² (√I / (1 + √I) − 0.3 I) (Ion Association, Butterworths, 1962),
    // rounded to 0.1: the activity-corrected end of the range between it and the value with
    // concentrations for activities, which is up to 0.5 higher at 0.1 M for ions of charge 2 or 3.
    // Given here with the value with concentrations, then the earlier value where it changed:
    // NaHSO4 1.49 (1.56; was 1.4), KHC2O4 2.47 (2.64; was 2.7), NH4H2PO4, KH2PO4 and NaH2PO4 4.49
    // (4.70; NH4H2PO4 was 4.0), boric acid 5.13 (5.13; was 5.3), NH4Cl 5.23 (5.13; was 5.1),
    // (NH4)2SO4 5.40 (5.49, as the sulfate takes up protons as HSO4-; was 5.0), ammonium oxalate
    // 6.25 (6.38; was 6.4), (NH4)2HPO4 7.94 (8.07), KHCO3 and NaHCO3 8.12 (8.34, a closed
    // solution: was 8.2 and 8.3), sodium benzoate 8.50 (8.60; was 8.6), the acetates 8.77 (8.88;
    // was 8.9), Na2HPO4 9.21 (9.72), sodium barbital 10.38 (10.49; it was 9.4), ammonia 11.12
    // (11.12; was 11.3), K2CO3 and Na2CO3 11.39 (11.66; was 11.5). Borax is not calculated (its
    // borate ions condense into polyborates at this strength). The alums are left out: the aluminum
    // ion's first hydrolysis constant (pKa 4.97, The Hydrolysis of Cations, Wiley, 1976) is not the
    // whole story at 0.1 M, where the ion pairs with sulfate (AlSO4+) and the ionic strength, near
    // 0.6, is past where the activity equation holds)
    ['Sodium hydrogen sulfate (bisulfate)', '0.1 M', 1.5], ['Tartaric acid', '0.1 M', 2.0], ['Citric acid', '0.1 M', 2.1],
    ['Salicylic acid', 'Saturated', 2.4], ['Potassium hydrogen oxalate (bioxalate)', '0.1 M', 2.5], ['Succinic acid', '0.1 M', 2.7],
    ['Benzoic acid', 'Saturated', 2.8], ['Ammonium dihydrogen phosphate (primary)', '0.1 M', 4.5],
    ['Potassium dihydrogen phosphate (primary)', '0.1 M', 4.5], ['Sodium dihydrogen phosphate (primary)', '0.1 M', 4.5],
    ['Boric acid', '0.1 M', 5.1], ['Ammonium chloride', '0.1 M', 5.2], ['Ammonium sulfate', '0.1 M', 5.4],
    ['Ammonium oxalate', '0.1 M', 6.2], ['Diammonium hydrogen phosphate (secondary)', '0.1 M', 7.9],
    ['Potassium bicarbonate', '0.1 M', 8.1], ['Sodium bicarbonate', '0.1 M', 8.1], ['Sodium benzoate', '0.1 M', 8.5],
    ['Sodium acetate', '0.1 M', 8.8], ['Potassium acetate', '0.1 M', 8.8], ['Borax', '0.1 M', 9.2],
    ['Disodium hydrogen phosphate (secondary)', '0.1 M', 9.2], ['Sodium barbital', '0.1 M', 10.4], ['Ammonia (aqueous)', '0.1 M', 11.1],
    ['Potassium carbonate', '0.1 M', 11.4], ['Sodium carbonate', '0.1 M', 11.4], ['Calcium hydroxide', 'Saturated', 12.4],
    ['Sodium hydroxide', '0.1 M', 12.9],
];
const CONC_COLUMNS = [
    { key: 'name', label: 'Reagent' },
    { key: 'percent', label: '% by weight', numeric: true },
    { key: 'molarity', label: 'Molarity (approx.)', numeric: true, info: 'The concentrated reagent\'s molarity: % by weight × specific gravity × 10 ÷ molar mass. Bottles vary by a percent or two; the label or certificate gives the lot\'s own assay.' },
    { key: 'ml', label: 'mL for 1 L of 1 M', numeric: true, info: 'How many mL of the concentrated reagent, made up to 1 L with water, give a 1 M solution (1000 ÷ molarity). Add acid to water, never water to acid.' },
    { key: 'sg', label: 'Specific gravity', numeric: true },
];
const PH_COLUMNS = [
    { key: 'name', label: 'Chemical' },
    { key: 'conc', label: 'Concentration' },
    { key: 'ph', label: 'pH', numeric: true, info: 'The pH of the solution in water at room temperature, to about ±0.1.' },
];
export const ACIDS_TABLE = {
    id: 'acids-bases',
    title: 'Acids and Bases',
    about: 'Concentrated acids and ammonia (% by weight, molarity, how much makes 1 L of 1 M, specific gravity), and the pH of 0.1 M solutions of common acids, bases and salts.',
    columns: [...CONC_COLUMNS, ...PH_COLUMNS.slice(1), { key: 'part', label: 'Part', hidden: true }],
    parts: [
        { key: 'conc', title: 'Concentrated reagents', columns: CONC_COLUMNS },
        { key: 'ph', title: 'pH of solutions', columns: PH_COLUMNS },
    ],
    rows: [
        // one decimal, as printed (16.0 M, pH 2.0)
        ...CONCENTRATED.map(([name, percent, molarity, ml, sg]) => ({ part: 'conc', name, percent, molarity: molarity.toFixed(1), ml: ml.toFixed(1), sg })),
        ...SOLUTION_PH.map(([name, conc, ph]) => ({ part: 'ph', name, conc, ph: ph.toFixed(1) })),
    ],
    sources: [
        { label: 'Common laboratory reference values, as supplied by the maintainer; molarities checked against % × density ÷ molar mass' },
        { label: 'CRC Handbook of Chemistry and Physics, Concentrative Properties of Aqueous Solutions: 36.0% HCl, 1.1791 g/mL at 20 °C (the chart printed 1.19)' },
        { label: 'CRC Handbook of Chemistry and Physics, 84th ed. (2004), Dissociation Constants of Inorganic Acids and Bases and of Organic Acids and Bases: the pKa the salt, weak acid and ammonia pH values are calculated from, with activity coefficients' },
    ],
};
