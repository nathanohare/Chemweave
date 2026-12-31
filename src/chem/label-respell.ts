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

/** A group and a functional group with a hyphen between them, Me-OH, Ph-CHO or OHC-Ph, whose hyphen is the bond. */
const HYPHENED = /^(?:(Me|Et|Ph|Bn|Bz|Ac|Ts|Ms|Tf|Cy|Mes|Boc|Cbz|TMS|TBS|TIPS|TES|TBDPS|[int]Bu|sBu|[in]Pr|Bu|Pr|CH3|C2H5|CF3|CCl3|C6H5|C6F5|C6H11)-(OH|SH|NH2|NHMe|NMe2|NO2|CN|N3|F|Cl|Br|I|CHO|CO2H|COOH|CO2Me|CO2Et|COCl|CONH2|CONMe2|COMe|SO3H|SO2Cl|SO2NH2|OMe|OEt|OAc|OTf|OTs|OMs|MgBr|MgCl|MgI|Li|B\(OH\)2|Bpin|SiMe3|SnBu3|ZnCl|ZnBr)|(OHC|MeO2C|EtO2C|HO|H2N|NC|O2N)-(Me|Et|Ph|Bn|Cy|Mes|[int]Bu|sBu|[in]Pr|CH3|C2H5|CF3|C6H5|C6F5|C6H11))$/;
/**
 * A compound and what crystallized with it or its acid, with a full stop for the raised dot: CuSO4.5H2O, Et3N.HCl, Pd2(dba)3.CHCl3. Only before a molecule that is
 * known to do so, and not after an element or a group with an open bond (Ph.Me, Pt.C, NH2.HCl), which would be two radicals.
 */
const FULL_STOP = /^(?!(?:[A-Z][a-z]?|NH2?|OH|SH|C[HDF][23]?|CO2H|COOH|CHO|CN|NO2|[CB]?OMe|OAc)\.)([^.·•]*[A-Za-z\d)\]])\.((?:[1-9]\d?)?(?:H2O|D2O|HCl|HBr|HI|HF|TFA|TfOH|HOTf|TsOH|MsOH|H2SO4|H3PO4|HNO3|HClO4|HBF4|HPF6|AcOH|HOAc|CF3CO2H|MeOH|EtOH|iPrOH|CH3OH|C2H5OH|CH2Cl2|CHCl3|DCM|THF|Et2O|OEt2|Me2O|MTBE|SMe2|Me2S|DMSO|DMF|DMA|DME|dme|glyme|diglyme|dioxane|acetone|Me2CO|EtOAc|MeCN|NCMe|CH3CN|C6H6|C7H8|PhMe|PhH|toluene|benzene|hexane|C6H14|pentane|NH3|NEt3|Et3N|NMe3|Me3N|py|pyridine|NH2NH2|N2H4|H2O2|BH3|BF3|AlCl3|LiCl|LiBr|NaCl|KCl|TMEDA|tmeda|DABCO|HMPA|\(H2O\)\d?))$/;

/** An adduct with a full stop that the label reader bonds as it is, BF3.OEt2 or BH3.THF (BF3.Et2O and the rest are read side by side, as with a raised dot). */
const ADDUCT = /^(?:BF3\.OEt2|BH3\.(?:THF|SMe2))$/;

/** A complex cation in square brackets and tetrakis(pentafluorophenyl)borate, [Cu(MeCN)4][B(C6F5)4]: its anion by the name the reader has for it. */
const BORATE_COUNTERION = /^(\[[^[\]]{1,60}\])(?:B\(C6F5\)4|\[B\(C6F5\)4\]([2-3]?))$/;

/** A transition metal's, magnesium's or lanthanide's halide with dimethoxyethane or diglyme after a raised dot, NiCl2·glyme: on the metal, as in NiCl2(dme) (glyme is dimethoxyethane). */
const GLYME = /^((?:Ni|Co|Fe|Mn|Cr|V|Ti|Zr|Hf|Nb|Ta|Mo|W|Ru|Rh|Pd|Pt|Cu|Zn|Cd|Mg|Ca|Sr|Ba|Y|La|Ce|Nd|Sm|Eu|Yb|Lu|Sc)(?:Cl|Br|I|F)[2-5]?)[·•∙⋅](dme|DME|glyme|diglyme)$/;
/** A label's text with the anion of a complex salt by its short name, [Cu(MeCN)4][B(C6F5)4], and a full stop between two compounds as a raised dot. */
export function besideSpelled(text: string): string {
  const salt = BORATE_COUNTERION.exec(text);
  return salt ? `${salt[1]}${salt[2] ? `[BArF20]${salt[2]}` : 'BArF20'}` : solvateDot(text);
}
/** A label with a raised dot for a full stop typed between a compound and what crystallized with it, CuSO4.5H2O as CuSO4·5H2O, and with a glyme on its metal; any other label as it is. */
export function solvateDot(label: string): string {
  if (label.length > 60) return label;
  // (an acid of a metal's chloride in brackets, or with its water in brackets, HAuCl4(H2O)3: no hydride)
  const acid = /^\(?(HAuCl4|H2PtCl[46]|H2PdCl4|H[23]IrCl6)\)?(?:\(H2O\)([1-9]\d?|(?!\d)))?$/.exec(label);
  if (acid && acid[0] !== acid[1]) return acid[2] === undefined ? acid[1] : `${acid[1]}·${acid[2]}H2O`;
  const stop = ADDUCT.test(label) ? null : FULL_STOP.exec(label), t = stop ? `${stop[1]}·${stop[2]}` : label;
  return t.replace(GLYME, (_t, salt: string, name: string) => `${salt}(${name === 'diglyme' ? name : 'dme'})`);
}

/** Groups typed in an order or with brackets the label reader does not follow, as it does read them: a peroxy acid CO3H, C(OMe)(=O), a carboxylate OOCMe. Null for any other label. */
export function respelledGroup(label: string, ext: number): string | null {
  if (label.length > 60) return null;
  // (a peroxy acid and its tert-butyl ester, MeCO3H, CO3H or PhCO3tBu: C(=O)–O–O–, not a carbon with three oxygens. A carbonate's metal is not a carbon: NaHCO3; and CO3H with nothing before it and no bond is a hydrogen carbonate)
  const peroxy = /^((?:Me|Et|Ph|Bn|CH3|C2H5|C6H5|CF3|CCl3|tBu|iPr|nPr|(?:[2-4omp]-)?[A-Za-z\d()]{0,30}(?:CH2|CH|C6H4(?:Cl|NO2)?))?)CO3(H|tBu|t-Bu|\(tBu\))$/.exec(label);
  if (peroxy && (ext || peroxy[1])) return `${peroxy[1].replace(/^(\w-)?O2N/, '$1NO2')}C(O)OO${peroxy[2].replace(/[()]/g, '')}`;
  // (a selenoxide as a sulfoxide is, PhSeO: by its Se; and a sulfoxide before a vinylene, MeSOCH=CH)
  const selenoxide = ext === 1 ? /^(Me|Et|Ph|Ar|Tol|Bn)SeO$/.exec(label) : null;
  if (selenoxide) return `Se(O)${selenoxide[1]}`;
  const vinylene = ext === 1 ? /^(Me|Et|Ph|Ar|Tol|Bn)S(?:O|\(O\)|\(=O\))CH=CH$/.exec(label) : null;
  if (vinylene) return `CH=CHS(O)${vinylene[1]}`;
  // (a zinc, magnesium, cadmium or mercury halide with one donor after it and no brackets, ClZnTHF or ClHgPPh3: on the metal)
  const halide = ext >= (label.endsWith('OPPh3') ? 0 : 1) ? /^(Cl|Br|I)(Zn|Mg|Cd|Hg)(THF|py|DMSO|DMF|Et2O|PPh3|PHPh2|PMe3|PCy3|PH3|OPPh3)$/.exec(label) : null;
  if (halide) return `${halide[2]}${halide[1]}(${halide[3]})`;
  if (label === 'HO3C') return ext ? 'C(O)OOH' : 'CO3H';
  // (the O of a C=O, S=O or the like after the other group, C(OMe)(=O) or P(OEt)2(=O))
  const oxo = /^(C|S|P)((?:\([A-Za-z\d]{1,12}\)[23]?){1,2})(\(=(?:O|S|NH)\)2?)$/.exec(label);
  if (oxo) return oxo[1] + oxo[3] + oxo[2];
  const oxides = /^(N|I)\(=O\)2$/.exec(label);
  // (joined to the structure only: alone, a nitro's or iodyl's text is NO2)
  if (ext && oxides) return `${oxides[1]}O2`;
  if (ext && label === 'N(=O)=O') return 'NO2';
  // (a guanidine joined by the N it ends with)
  if (label === 'H2NC(=NH)NH' || label === 'H2N(HN=)CNH') return 'NHC(=NH)NH2';
  // (a carboxylate from its first oxygen, OOCMe: O2CMe, not a peroxide)
  const acid = /^OOC(Me|Et|Ph|CH3|C2H5|C6H5|CF3|CCl3|tBu|iPr|nPr|nBu|R|CH2(?:Cl|Br|F|I|CN|OMe|Ph)|CH(?:Cl|F)2)$/.exec(label);
  if (acid) return `O2C${acid[1]}`;
  const inside = label.replace(/\(OOC(Me|Et|Ph|CH3|C2H5|C6H5|CF3|CCl3|tBu|iPr|nPr|nBu|R|CH2(?:Cl|Br|F|I|CN|OMe|Ph)|CH(?:Cl|F)2)\)/g, '(O2C$1)');
  return inside === label ? null : inside;
}

/** An acetate or benzoate of a metal, tin or silicon written from its other oxygen, Me3SnOOCMe. */
const ACETATE_O_FIRST = /^(.{0,40}(?:Sn|Pb|Hg|Tl|Ag|Cu|Zn|Cd|Pd|Pt|Na|K|Li|Si|Cs))OOC(Me|Et|Ph|CH3|CF3|C6H5|tBu|iPr|nPr|nBu)$/;

/** A phenylene's ring with its other group's position after a hyphen, inside brackets: (C6H4Me-4). */
const GROUP_THEN_PLACE = /\((O|S|NH|O2C|)C6H4((?:Me|CH3|Et|Ph|OMe|OCH3|OEt|OH|NH2|NMe2|NO2|CN|CF3|OCF3|F|Cl|Br|I|SMe|CO2Me|CO2H|SO3H|SO3Na|[inst]-?Pr|[inst]-?Bu|SiMe3))[-‐‑–]([2-4]|[omp])\)/g;
/** The groups a phenylene may have, as written before the ring, and as written after it. */
const ARYL_GROUPS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  Me: 'Me', CH3: 'CH3', Et: 'Et', Ph: 'Ph', MeO: 'OMe', CH3O: 'OCH3', EtO: 'OEt', HO: 'OH', OHC: 'CHO', H2N: 'NH2', Me2N: 'NMe2', O2N: 'NO2', NO2: 'NO2', NC: 'CN', CN: 'CN', CF3: 'CF3', F3C: 'CF3', CF3O: 'OCF3',
  F: 'F', Cl: 'Cl', Br: 'Br', I: 'I', MeS: 'SMe', Me3Si: 'SiMe3', iPr: 'iPr', nPr: 'nPr', tBu: 'tBu', nBu: 'nBu', 'i-Pr': 'iPr', 'n-Pr': 'nPr', 't-Bu': 'tBu', 'n-Bu': 'nBu', OMe: 'OMe', OCH3: 'OCH3', OEt: 'OEt', OH: 'OH', NH2: 'NH2', NMe2: 'NMe2', OCF3: 'OCF3', SMe: 'SMe',
});
/** One group, a position before it and hyphens on both sides of the ring, with more of the label ([4]) after it: 4-Me-C6H4-SO2. */
const HYPHENED_RING = /(^|\()([2-4]|[omp])[-‐‑–]([A-Z][A-Za-z\d]{0,4}|[int]-?(?:Pr|Bu))[-‐‑–]C6H4[-‐‑–](?=([A-Z][A-Za-z\d]{0,3}))/g;
/** Groups written with the atom that joins them first, OMe, as written before a ring, where that atom would be the label's own: MeO. */
const BEFORE_RING: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, { OMe: 'MeO', OCH3: 'CH3O', OEt: 'EtO', OH: 'HO', NH2: 'H2N', NMe2: 'Me2N', SMe: 'MeS', OCF3: 'F3CO', CF3O: 'F3CO', NO2: 'O2N', CN: 'NC' });
/** An aldehyde's or alkyl's aryl halide with no position given, OHC-C6H4-Br: as OHCC6H4Br. */
const PLAIN_RING = /^(OHC|Me|MeO|HO|H2N|O2N|NC|F3C|tBu|Et|F|Cl|Br|I)[-‐‑–]C6H4[-‐‑–](F|Cl|Br|I|OH|OMe|NH2|CHO|NO2|CN)$/;
/** The groups a donor atom may have beside its ring (AFTER_DONOR), and such a donor with a carbon of its own between it and the ring or none: P(OEt)2, CH2NH2, NHtBu. */
const AFTER_DONOR = /H[23]?|(?:\((?![OS]\)|NH?\))(?:[A-Z][A-Za-z\d]{0,7}|[inopst]-?[A-Z][A-Za-z\d]{0,3})\)|[inost]-?(?:Pr|Bu)|Mes|Me|Et|Ph|Bn|Cy|Pr|Bu|Ad|Tol|Np|Cl|F|Br)[23]?/g;
const DONOR = /^(CH2)?(P|As|Sb|N|Se|S)((?:H[23]?|(?:\((?![OS]\)|NH?\))(?:[A-Z][A-Za-z\d]{0,7}|[inopst]-?[A-Z][A-Za-z\d]{0,3})\)|[inost]-?(?:Pr|Bu)|Mes|Me|Et|Ph|Bn|Cy|Pr|Bu|Ad|Tol|Np|Cl|F|Br)[23]?){1,3})$/;
/** Such a donor written before its ring, each group in brackets so that none is read together with it, P(tBu)2 for PtBu2 (no platinum); null for anything else. */
function donorBefore(donor: string): string | null {
  if (donor === 'CN') return 'N≡C';
  const own = DONOR.exec(donor);
  if (!own) return null;
  const groups = (own[3].match(AFTER_DONOR) ?? []).map((group) => (/^[H(]/.test(group) ? group : `(${group.replace(/[23]$/, '')})${/[23]$/.exec(group)?.[0] ?? ''}`)).join('');
  return own[2] + groups + (own[1] ?? '');
}
/** Whether a ring's group begins with a donor atom, P(OEt)2, SH or CH2NMe2, not a sulfone, a nitro group, a diazonium or a silyl. */
const DONOR_AFTER = /^(?:CH2)?(?:P|As|Sb|Se|S(?![iO])|N(?![Oa2]))/;
/** A ring's group that begins with a carbon or an oxygen and is joined by its far end, C6H4-CH2 or C6H4-CO. */
const OPEN_AFTER = /^(?:O|CO|COO|CO2|C\(=?O\)O?|C|CH|CHOH|(?:CH2){1,4}|C2H4|\(CH2\)\d|C6H4|O(?:CH2){1,3}|OC2H4|OCO|OC\(=?O\)|CH2(?:O|S|NH|CO|CO2|C\(=?O\)O?)|C(?:O|\(=?O\))(?:NH|CH2)|CH=(?:CH|N)|C[≡#]C)$/;
/** One such group with its position and no hyphen after it, 4-OMeC6H4NH. */
const DONOR_FIRST = /^([2-4]|[omp])[-‐‑–](OMe|OCH3|OEt|OH|NH2|NMe2|SMe|OCF3|CF3O)(?=C6H4[A-Z(])/;
/** The same as a metal's ligand that is on it by what comes after its ring ([3]): (4-MeC6H4NH) or (4-Me-C6H4-PPh2). */
const RING_THEN_DONOR = /\(([2-4]|[omp])[-‐‑–]([A-Z][A-Za-z\d]{0,4}|[int]-?(?:Pr|Bu))[-‐‑–]?C6H4[-‐‑–]?(NH2?|NMe2|O|S|CH2|PPh2|CO2|COO)\)/g;
/** A halobenzoic acid or its ester with that group first, 4-MeO2C-C6H4-Br. */
const ESTER_FIRST = /^([2-4])[-‐‑–](?:(Me|Et|H)O2C|CO2(Me|Et|H))[-‐‑–]?C6H4[-‐‑–]?(Br|Cl|I|F)$/;
const PLACES: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, { o: '2', m: '3', p: '4' });

/** Such aryl groups as the label reader reads them, P(C6H4-4-Me)3 for P(C6H4Me-4)3 and 4-MeC6H4SO2 for 4-Me-C6H4-SO2; any other label as it is. `metal`: whether it has one. */
export function arylPlaces(label: string, metal: boolean): string {
  if (label.length > 100 || !label.includes('C6H4')) return label;
  const ester = ESTER_FIRST.exec(label);
  if (ester) return `${ester[4]}C6H4-${ester[1]}-CO2${ester[2] ?? ester[3]}`;
  const plain = PLAIN_RING.exec(label);
  if (plain) return `${plain[1]}C6H4${plain[2]}`;
  let own = label.replace(GROUP_THEN_PLACE, (all, donor: string, group: string, place: string) => (metal && group === 'SO3Na' ? all : `(${donor}C6H4-${PLACES[place] ?? place}-${group})`));
  // (an ether, amine or acid group typed with its other end first after the ring's position, OC6H4-4-MeO: joined by its O or N)
  own = own.replace(/C6H4-([2-4])-(MeO|CH3O|EtO|HO|H2N|Me2N|O2N|MeS|F3C|CF3O)(?=\)|$)/g, (_all, place: string, group: string) => `C6H4-${place}-${ARYL_GROUPS[group]}`);
  // (as a metal's ligand, only one whose atom on the metal is told)
  if (metal) own = own.replace(RING_THEN_DONOR, (all, place: string, group: string, donor: string) => (ARYL_GROUPS[group] ? `(${donor === 'CO2' || donor === 'COO' ? 'O2C' : donor}C6H4-${PLACES[place] ?? place}-${ARYL_GROUPS[group]})` : all));
  own = own.replace(HYPHENED_RING, (all, open: string, place: string, group: string, after: string) => (!ARYL_GROUPS[group] || (metal && !/^SO[23]/.test(after)) ? all : `${open}${place}-${BEFORE_RING[group] ?? group}C6H4`));
  // (a phosphine, arsine, amine, sulfide or nitrile whose ring has an oxygen, nitrogen, sulfur or halogen at its far end is joined by its own atom, 4-MeO-C6H4-PPh2 or 4-OMe-C6H4-NH2; one with groups that aren't known, or an Sb or Se with a better donor at that end, stays unread)
  const far = metal ? null : /^([2-4]|[omp])[-‐‑–]([A-Z][A-Za-z\d]{0,4})[-‐‑–]?C6H4[-‐‑–]?(.{1,30})$/.exec(label);
  if (far && /^(?:[ONSFI]|Cl|Br|CN)/.test(ARYL_GROUPS[far[2]] ?? '') && (far[3] === 'CN' || DONOR_AFTER.test(far[3]))) {
    const donor = /^(?:CH2)?S[be]/.test(far[3]) && !/^(?:[FI]|Cl|Br)/.test(ARYL_GROUPS[far[2]]) ? null : donorBefore(far[3]);
    return donor ? `${donor}C6H4-${PLACES[far[1]] ?? far[1]}-${ARYL_GROUPS[far[2]]}` : label;
  }
  // (and one whose ring has a carbon chain or an oxygen that goes on to another group, 4-MeO-C6H4-CH2CH2PPh2, stays unread too: which of its atoms is on the metal isn't told)
  if (far && /^(?:[ONSFI]|Cl|Br|CN)/.test(ARYL_GROUPS[far[2]] ?? '') && /^(?:C(?![Nl]$)|O)/.test(far[3]) && !OPEN_AFTER.test(far[3])) return label;
  if (!metal) own = own.replace(DONOR_FIRST, (_all, place: string, group: string) => `${place}-${BEFORE_RING[group]}`);
  // (the ring alone in its brackets)
  const alone = /^\(C6H4-(\d)-([A-Za-z\d-]{1,6})\)$/.exec(own);
  return alone ? `C6H4-${alone[1]}-${alone[2]}` : own;
}

/** The same compound as the label reader reads it, (COCl)2 for (ClOC)2; null for any other label. */
export function respelled(label: string): string | null {
  if (label.length > 60) return null;
  // (two groups in square brackets on an N, [Me3Si]2NLi)
  const boxed = /^\[(Ph3P|Me3Si|Et3Si)\]2N([+⁺]|Li|Na|K)?$/.exec(label);
  if (boxed) return `(${boxed[1]})2N${boxed[2] ?? ''}`;
  const porphyrin = /^H2\((TPP|TTP|OEP|TPFPP)\)$/.exec(label);
  if (porphyrin) return `H2${porphyrin[1]}`;
  // (two metals with a bond between them and four carboxylates, [Rh(OAc)2]2: as (Rh(OAc)2)2 and Rh2(OAc)4 are read)
  const paddle = /^\[((?:Rh|Ru|Mo|Cr|W)\((?:OAc|OPiv|TFA|O2C(?:Me|CH3|CF3|tBu))\)2)\]2$/.exec(label);
  if (paddle) return `(${paddle[1]})2`;
  const hyphened = HYPHENED.exec(label);
  if (hyphened) return hyphened[1] ? hyphened[1] + hyphened[2] : hyphened[3] + hyphened[4];
  // (a glyme after a dot, on its metal; another compound after a dot is beside this one, readSpecies)
  const dotted = solvateDot(label);
  if (dotted !== label && !dotted.includes('·')) return dotted;
  const acetate = ACETATE_O_FIRST.exec(label);
  if (acetate) return `${acetate[1]}O2C${acetate[2]}`;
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
  // (a diphosphine from its P, PtBu2(C2H4)PtBu2)
  const diphosphine = /^PtBu2(\(C2H4\)|C2H4|CH2CH2|CH2|\(CH2\)[1-9])PtBu2$/.exec(label);
  if (diphosphine) return `tBu2P${diphosphine[1]}PtBu2`;
  // (an ammonium salt: NH4Ac, the acetate and no acetamide; CH3CO2−NH4+ and CH3CO2−Na+ with both charges typed; and CH2(CO2NH4)2)
  if (label === 'NH4Ac') return 'CH3CO2NH4';
  const charged = /^((?:CH3|Me|Et|Ph|CF3|H|C6H5|C2H5)(?:CO2|COO)|tBuCO2|tBuCOO|AcO|BzO|PivO|TfO|TsO|MsO|MeO|CH3O|EtO|iPrO|tBuO|PhO|PhS)[-‐−⁻](NH4|Li|Na|K|Cs)[+⁺]$/.exec(label);
  if (charged) return `${charged[1]}${charged[2]}`;
  // (the acetate by its short name, NaAc: no acetyl anion)
  const acetateSalt = /^(Li|Na|K|Rb|Cs|Ag)Ac$/.exec(label);
  if (acetateSalt) return `${acetateSalt[1]}OAc`;
  if (/^DI?GLYME$|^Diglyme$/.test(label)) return 'diglyme';
  // (a sulfone or sulfonyl halide with its oxygens first and two groups, O2SMePh or O2SPhCl; not tin's or silicon's O2SnBu2 and O2SiPr2)
  const sulfone = /^O2S(?![in](?:Pr|Bu))(?:(R|Ar|[int]Bu|[in]Pr|Bu|Pr|Bn|Cy|CF3)2|\(?(Me|Et|Ph|Bn|Ar|R|Tol|CF3|[int]Bu|[in]Pr|Cy)\)?\(?(Me|Et|Ph|Bn|Ar|R|Tol|CF3|[int]Bu|[in]Pr|Cy|Cl|F|Br|I|NH2|NHMe|NMe2|NEt2|OH|OMe|OEt)\)?|\(?(Cl|F|Br|OMe|OEt|NMe2)\)?\(?(Me|Et|Ph|Bn|Ar|R|Tol|CF3|[int]Bu|[in]Pr|Cy)\)?)$/.exec(label);
  if (sulfone) { const [, two, one, other, halide, group] = sulfone; return two ? `${two}SO2${two}` : halide ? `${group}SO2${halide}` : `${one}SO2${other}`; }
  const malonate = /^(CH2|\(CH2\)\d)\(CO2NH4\)2$/.exec(label);
  if (malonate) return `NH4O2C${malonate[1]}CO2NH4`;
  // (a silyl or germyl nitrate, joined by an O)
  const nitrate = /^((?:(?:Me|Et|Ph|[it]Pr|tBu)\d?){1,3}(?:Si|Ge))NO3$/.exec(label);
  if (nitrate && [...nitrate[1].matchAll(/(?:Me|Et|Ph|Pr|Bu)(\d?)/g)].reduce((n, m) => n + Number(m[1] || 1), 0) === 3) return `${nitrate[1]}ONO2`;
  // (a cyanide from its N before its metal: NCPdNC and NCCuLi)
  const cyanide = /^NC(Pd|Ni|Pt|Zn|Hg|Cd)(?:NC|CN)$/.exec(label);
  if (cyanide) return `${cyanide[1]}(CN)2`;
  const cuprate = /^(?:NCCu(Li|Na|K)|CuCN(Li|Na|K))$/.exec(label);
  if (cuprate) return `${cuprate[1] ?? cuprate[2]}CuCN`;
  // (an ether, sulfide or amine of ethyne, HCCOMe or HCCSPh: no acyl)
  const ynol = /^HCC((?:O|S)(?:Me|Et|Ph|Bn|CH2Ph|iPr|tBu|CH3)|N(?:Me|Et|Ph)2)$/.exec(label);
  if (ynol) return `HC≡C${ynol[1]}`;
  if (label === 'PtBu2SMe') return 'P(tBu)2(SMe)';
  if (/^\((?:MeCO|CH3CO|MeOC)\)2$/.test(label)) return '(COMe)2';
  const sulfonic = /^\(HO3S\)2(CH2|NH)$/.exec(label);
  if (sulfonic) return `${sulfonic[1]}(SO3H)2`;
  return null;
}

const PHENYL = 'c1ccccc1', FLUORINATED = 'c1c(F)c(F)c(F)c(F)c1F';
/** The cations of the salts people name by formula that have no metal and no ammonium: trityl, nitrosonium, nitronium and the trialkyloxoniums (IUPAC Red Book 2005, table IX). */
const CATIONS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  ...Object.fromEntries(['Ph3C', 'CPh3', 'Trt', 'Tr'].map((name) => [name, `[C+](${PHENYL})(${PHENYL})${PHENYL}`])), NO: 'N#[O+]', NO2: 'O=[N+]=O', Me3O: '[O+](C)(C)C', Et3O: '[O+](CC)(CC)CC',
  ...Object.fromEntries(['PhNMe2H', 'HNMe2Ph', 'PhNHMe2'].map((name) => [name, `[NH+](C)(C)${PHENYL}`])),
});
/** Their anions. */
const ANIONS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  BF4: 'F[B-](F)(F)F', PF6: 'F[P-](F)(F)(F)(F)F', SbF6: 'F[Sb-](F)(F)(F)(F)F', AsF6: 'F[As-](F)(F)(F)(F)F', SbCl6: 'Cl[Sb-](Cl)(Cl)(Cl)(Cl)Cl', ClO4: '[O-][Cl+3]([O-])([O-])[O-]',
  BPh4: `[B-](${PHENYL})(${PHENYL})(${PHENYL})${PHENYL}`, 'B(C6F5)4': `[B-](${FLUORINATED})(${FLUORINATED})(${FLUORINATED})${FLUORINATED}`,
});
/** Oxyanions by the formula written before a metal. */
const OXYANIONS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  SO4: '[O-]S(=O)(=O)[O-]', SO3: '[O-]S(=O)[O-]', CO3: '[O-]C(=O)[O-]', NO3: '[O-][N+](=O)[O-]', S2O3: 'O=S([O-])([O-])=S', CrO4: '[O-][Cr](=O)(=O)[O-]', MnO4: '[O-][Mn](=O)(=O)=O', BO3: '[O-]B([O-])[O-]', PO4: '[O-]P(=O)([O-])[O-]',
  ...Object.fromEntries(['Cl', 'Br', 'I'].map((x) => [`${x}O3`, `[O-][${x}+2]([O-])[O-]`])), ...Object.fromEntries(['Cl', 'I'].map((x) => [`${x}O4`, `[O-][${x}+3]([O-])([O-])[O-]`])),
});
/** An alkali or alkaline earth metal's phosphonate, Na2O3PMe, Na2PO3Me, MePO3Na2, CaO3PMe, Ca(O3PMe) or (MePO3)Ca: its metal and its group. */
const PHOSPHONATE_SALT = /^(?:((?:Li|Na|K|Cs)2|Mg|Ca|Ba)(?:\(?(?:O3P|PO3)(Me|CH3|Et|Ph|C6H5)\)?|\((Me|CH3|Et|Ph|C6H5)PO3\))|\(?(Me|CH3|Et|Ph|C6H5)PO3\)?((?:Li|Na|K|Cs)2|Mg|Ca|Ba))$/;
const PHOSPHONATES: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, { Me: 'C', CH3: 'C', Et: 'CC', Ph: PHENYL, C6H5: PHENYL });

/** An onium salt of a metal's tetroxide, PPh4RuO4, NPr4RuO4, Pr4NRuO4 or RuO4(NBu4): the P or N with its four groups, and the metal. NH4ReO4 is read as an ammonium salt is. */
const ONIUM_OXIDE = /^(?:[([]?(?:([NP])(Me|Et|n?Pr|n?Bu|Ph)4|(Me|Et|n?Pr|n?Bu|Ph)4([NP]))[)\]]?\[?(Ru|Re|Tc|Mn)O4\]?|(Ru|Re|Tc|Mn)O4\((?:([NP])(Me|Et|n?Pr|n?Bu|Ph)4|(NH4))\))$/;
const ONIUM_GROUPS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, { Me: 'C', Et: 'CC', Pr: 'CCC', nPr: 'CCC', Bu: 'CCCC', nBu: 'CCCC', Ph: PHENYL });

/** Such a salt for the Electron Count, its cation and its anion each in brackets: [NBu4][MnO4]. */
export function oniumOxide(label: string): string {
  const m = ONIUM_OXIDE.exec(label);
  return m ? `[${m[9] ?? `${m[1] ?? m[4] ?? m[7]}${(m[2] ?? m[3] ?? m[8]).replace('n', '')}4`}][${m[5] ?? m[6]}O4]` : label;
}

/** A diaryliodonium salt with its aryls in brackets or after the iodine, (Ph)2ICl, IPh2OTf or (4-MeC6H4)2IOTf; Ph2ICl and Mes2IOTf are listed. */
const IODONIUM = /^\[?(?:\(([^()]{2,9})\)2I|(Tol|[mp]-?Tol|C6F5)2I|I(Ph|Mes|Tol)2|I\(([^()]{2,9})\)2)\]?\(?(Cl|Br|I|OTf|OTs|BF4|PF6|SbF6|AsF6)\)?$/;
const tolyl = (group: string): string => `c1ccc(${group})cc1`;
const IODONIUM_ARYLS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  Ph: PHENYL, C6H5: PHENYL, C6F5: FLUORINATED, Mes: 'c1c(C)cc(C)cc1C', Tol: tolyl('C'), 'p-Tol': tolyl('C'), pTol: tolyl('C'), 'm-Tol': 'c1cccc(C)c1', mTol: 'c1cccc(C)c1', ...Object.fromEntries(['4', 'p'].flatMap((at) => [['Me', 'C'], ['CH3', 'C'], ['MeO', 'OC'], ['tBu', 'C(C)(C)C'], ['F', 'F'], ['Cl', 'Cl'], ['Br', 'Br']].map(([name, smiles]) => [`${at}-${name}C6H4`, tolyl(smiles)]))),
});

/** One of those cations and one of those anions, each in square brackets or not: Ph3CBF4, [Ph3C][B(C6F5)4], NOBF4. */
const CATION_SALT = /^(?:\[(Ph3C|CPh3|Trt?|NO2?|Me3O|Et3O|PhNMe2H|HNMe2Ph|PhNHMe2)\]|(Ph3C|CPh3|Trt?|NO2?|Me3O|Et3O|PhNMe2H|HNMe2Ph|PhNHMe2))(?:\[(BF4|PF6|SbF6|AsF6|SbCl6|ClO4|BPh4|B\(C6F5\)4)\]|(BF4|PF6|SbF6|AsF6|SbCl6|ClO4|BPh4|B\(C6F5\)4))$/;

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
  const cationic = CATION_SALT.exec(label);
  if (cationic) {
    const [cation, anion] = [cationic[1] ?? cationic[2], cationic[3] ?? cationic[4]];
    return `${CATIONS[cation]}.${ANIONS[anion]}`;
  }
  const iodonium = IODONIUM.exec(label), aryl = iodonium && IODONIUM_ARYLS[iodonium[1] ?? iodonium[2] ?? iodonium[3] ?? iodonium[4]];
  if (iodonium && aryl) {
    const anion = iodonium[5], sulfonate = anion === 'OTf' ? 'C(F)(F)F' : anion === 'OTs' ? tolyl('C') : null;
    return `[I+](${aryl})${aryl}.${sulfonate ? `[O-]S(=O)(=O)${sulfonate}` : ANIONS[anion] ?? `[${anion}-]`}`;
  }
  // (brackets that don't pair up tell no salt)
  if (/[()[\]]/.test(label) && (['[]', '()'].some(([a, b]) => label.split(a).length !== label.split(b).length) || /^[^([]*[)\]]/.test(label))) return null;
  // (its cation and anion each in square brackets, [IPh2][BF4], and an iodonium of phenyl and mesityl, Ph(Mes)IOTf)
  const apart = /^\[(IPh2|Ph2I|IMes2|Mes2I|I\(Tol\)2|Tol2I)\]\[?(Cl|Br|I|OTf|OTs|BF4|PF6|SbF6|AsF6)\]?$/.exec(label), mixed = /^\(?(?:Ph\)?\(Mes\)|Mes\)?\(Ph\))I\(?(OTf|OTs|BF4|PF6|Cl|Br)\)?$/.exec(label);
  if (apart) return plainSalt(`I${/Ph|Mes|Tol/.exec(apart[1])![0]}2${apart[2]}`);
  if (mixed) return plainSalt(`IPh2${mixed[1]}`)?.replace(`(${PHENYL})`, `(${IODONIUM_ARYLS.Mes})`) ?? null;
  const onium = ONIUM_OXIDE.exec(label);
  if (onium) {
    const group = ONIUM_GROUPS[onium[2] ?? onium[3] ?? onium[8]], cation = onium[9] ? '[NH4+]' : `[${onium[1] ?? onium[4] ?? onium[7]}+](${group})(${group})(${group})${group}`;
    return `${cation}.[O-][${onium[5] ?? onium[6]}](=O)(=O)=O`;
  }
  // (tetrabutylammonium by its short name before an anion that isn't listed with it, TBA2PdCl4, TBAOPh or TBAO2CPh)
  const tba = /^(?:TBA|\(TBA\))(?:(OPh|O2CPh|I3|ReO4)|2\[?(Pd|Pt|Ni|Cu|Zn|Co|Mn)(Cl|Br|I)4\]?)$/.exec(label), four = '[N+](CCCC)(CCCC)(CCCC)CCCC';
  if (tba) {
    const [, one, metal, x] = tba, alone: Record<string, string> = { OPh: `[O-]${PHENYL}`, O2CPh: `[O-]C(=O)${PHENYL}`, I3: 'I[I-]I', ReO4: '[O-][Re](=O)(=O)=O' };
    return one ? `${four}.${alone[one]}` : `${four}.${four}.${x}[${metal}-2](${x})(${x})${x}`;
  }
  // (a salt with its metal last, SO4Mg, S2O3Na2 or IO3K: only where the charges add up)
  const last = /^(SO4|SO3|CO3|NO3|S2O3|CrO4|MnO4|BO3|PO4|ClO[34]|BrO3|IO[34])(?:(Li|Na|K|Rb|Cs|Ag|Mg|Ca|Sr|Ba|Zn|Cu|Pb|Fe|Co|Ni|Mn|Cd)|\((NH4)\)|(NH4)$)(\d?)$/.exec(label);
  if (last) {
    const metal = last[2] ?? 'NH4', of = last[1], need = /^(?:BO3|PO4)$/.test(of) ? 3 : /^(?:SO|CO3|S2|Cr)/.test(of) ? 2 : 1, each = /^(?:Mg|Ca|Sr|Ba|Zn|Cu|Pb|Fe|Co|Ni|Mn|Cd)$/.test(metal) ? 2 : 1, many = Number(last[5] || 1);
    if (need === each * many) return `${Array<string>(many).fill(each === 2 ? `[${metal}+2]` : `[${metal}+]`).join('.')}.${OXYANIONS[of]}`;
  }
  // (chloric, bromic and iodic acid and a metal's halates, HIO3, Cu(IO3)2 or Ca(ClO3)2: as KIO3 is read)
  const halate = /^(?:H(Cl|Br|I)O3|(Mg|Ca|Sr|Ba|Zn|Cu|Pb|Ni|Co)\((Cl|Br|I)O3\)2|(Ag|Tl)(Cl|Br)O3)$/.exec(label.replace(/^\(((?:Cl|Br|I)O3)\)2([A-Z][a-z])$/, '$2($1)2'));
  // (potassium hydrogen diiodate, KH(IO3)2, with its iodic acid)
  const biiodate = /^(Na|K)H\(IO3\)2$/.exec(label);
  if (biiodate) return `[${biiodate[1]}+].${OXYANIONS.IO3}.O[I+2]([O-])[O-]`;
  if (halate) {
    return halate[1] ? `O[${halate[1]}+2]([O-])[O-]` : halate[4] ? `[${halate[4]}+].${OXYANIONS[`${halate[5]}O3`]}` : `[${halate[2]}+2].${OXYANIONS[`${halate[3]}O3`]}.${OXYANIONS[`${halate[3]}O3`]}`;
  }
  const phosphonate = PHOSPHONATE_SALT.exec(label);
  if (phosphonate) {
    const sym = (phosphonate[1] ?? phosphonate[5]).replace('2', '');
    return `${/^(?:Mg|Ca|Ba)$/.test(sym) ? `[${sym}+2]` : `[${sym}+].[${sym}+]`}.${PHOSPHONATES[phosphonate[2] ?? phosphonate[3] ?? phosphonate[4]]}P(=O)([O-])[O-]`;
  }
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
