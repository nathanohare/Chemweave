// Where English words may be hyphenated at the end of a line (Layout > Hyphenation in Document
// mode): Frank Liang's US English patterns for TeX, as the hyphen package gives them. Words are
// looked up once and remembered.

import hyphen from 'hyphen/en-us/index.js';
import type { Hyphenation } from './layout';

const SOFT = '­';
const known = new Map<string, number[]>();

// Parts that chemical names are built from. The patterns, made for ordinary words, break such a name
// inside its parts ("cyclohexa-ne", "hexam-ethyl"), so a name breaks between its parts, and inside one
// only where the part has a hyphen here.
// The first list only starts a name or goes on inside it; a word can't end in one of them ("monopoly").
const PREFIXES = `
  di tri tetra penta hexa hepta octa nona deca bis tris tetrakis mono iso neo tert cyclo bi-cyclo spiro aza oxa thia bora phospha sila boro benzo gluco galacto
  enantio diastereo regio stereo chemo photo electro organo metallo bio thermo spectro poly copoly inter intra trans homo hetero macro micro nano auto non
`;
const PARTS = `
  hydro dehydro hydroxy phenoxy benzyl-oxy allyl-oxy silyl-oxy siloxy aryl-oxy alkoxy acet-oxy epoxy oxy oxo thio
  amino nitro nitroso nitros-amine nitros-amino azido azo diazo cyano chloro bromo fluoro iodo halo imino mer-cap-to
  phenyl benzyl acetyl formyl vinyl allyl propargyl ethynyl alkynyl aryl alkyl acyl alkenyl benzoyl tolyl mesityl naphthyl pyridyl furyl thienyl indolyl
  silyl stannyl boryl tosyl mesyl trityl carbonyl sulfonyl sulfinyl sulfanyl phosphoryl thionyl azolyl fluorenyl adamantyl norbornyl carboxy carb-amoyl
  cyclo-penta-di-enyl phenylene benzylidene methylidene allene carbene acetylene acetylide acetyl-acetonate
  phenol diol triol thiol one dione di-ene tri-ene amine di-amine tri-amine imine amide di-amide imide di-imide carbo-di-imide urea
  ace-tone acetal aceto-nitrile benzo-nitrile nitrile aceto-phenone benzo-phenone benz-aldehyde acet-aldehyde form-aldehyde aldehyde ketone quinone
  benzene tolu-ene xylene styrene naphthalene anthra-cene biphenyl stilbene anisole aniline norbornane norbornene pinane adamantane
  pyridine bi-pyridine pyrrole furan thio-phene indole quinoline iso-quinoline imidazole imidazoline imidazolidine pyrazole triazole tetrazole oxazole oxadiazole thiazole
  pyrimidine pyrazine pyridazine triazine piper-idine piper-azine pyrrol-idine morpho-line oxazolidinone aziridine azetidine lactone lactam oxirane dioxane dioxolane oxolane
  indazole carbazole purine guanidine amidine phen-anthro-line phenyl-alanine
  form-amide acet-amide benz-amide sulfon-amide phthal-imide succin-imide male-imide phosphor-amide phosphor-amidite acet-imidate carbamate carbonate
  formate acetate propionate butyrate benzoate acrylate meth-acrylate malonate oxalate sulfate sulfite sulfonate triflate tosylate mesylate phosphate phosphonate phosphite borate nitrate nitrite
  formic acetic propionic butyric benzoic acrylic malonic boronic boric borinic sulfonic tolu-ene-sulfonic carboxylic phosphoric phosphonic sulfuric nitric chloric bromic sali-cylic
  chloride bromide fluoride iodide oxide hydride hydroxide cyanide azide sulfide di-sulfide selenide anhydride peroxide sulf-oxide sulfone carbide nitride ethoxide methoxide butoxide
  silane siloxane stannane borane plumbane phosphine phosphonium phosphino phosphane arsine ammonium sulfonium oxonium iodonium pyridinium imidazolium silazide silazane
  lithium sodium magnesium aluminum zinc copper boron silicon sulfur ferrocene chloro-form hydrazine hydrazone oxime iso-cyanate iso-cyanide ether ester
  pyran pyranose pyranoside furanose furanoside
`;
// (on their own these are ordinary words, which the patterns break well)
const ENDINGS = `
  selec-tive selec-tively selec-tiv-ity mer meric iso-mer chem-istry chemi-cal chemi-cally catal-ysis cata-lyst cata-lytic molec-ular metal-lic cyclic addi-tion electronic specific speci-fic-ity
  gena-tion hydroxyla-tion oxida-tion bora-tion halo-gena-tion chlorina-tion bromina-tion fluorina-tion iodina-tion methyla-tion ethyla-tion phenyla-tion benzyla-tion acetyla-tion formyla-tion
  silyla-tion boryla-tion alkyla-tion aryla-tion acyla-tion allyla-tion vinyla-tion carbonyla-tion carboxyla-tion sulfonyla-tion phosphoryla-tion metala-tion amina-tion amida-tion protona-tion propana-tion
`;
/** The carbon chains, each with these ends: butane, butyl, butanol, butanoate. */
const CHAINS = 'meth eth prop but pent hex hept oct non dec undec dodec';
const CHAIN_ENDS = 'ane ene yne yl oxy ylene ylidene anol anone anal anoic anoate enol enal enoic enoate anamide anamine ane-thiol ane-nitrile ane-dione ane-diol ane-sulfonate ane-sulfonic ane-sulfonyl';

interface Part { text: string; breaks: number[]; prefix?: boolean; ordinary?: boolean; chain?: boolean }
const words = (list: string): string[] => list.trim().split(/\s+/);
const part = (p: string, kind: Partial<Part> = {}): Part => ({ text: p.replaceAll('-', ''), breaks: [...p.matchAll(/-/g)].map((m, i) => m.index! - i), ...kind });

/** The parts by their first letter, longest first. */
const partsFrom = new Map<string, Part[]>();
for (const p of [
  ...words(PREFIXES).map((w) => part(w, { prefix: true })),
  ...words(PARTS).map((w) => part(w)),
  ...words(CHAINS).flatMap((c) => words(CHAIN_ENDS).map((e) => part(c + e, { chain: true }))),
  ...words(ENDINGS).map((w) => part(w, { ordinary: true })),
].sort((a, b) => b.text.length - a.text.length)) partsFrom.set(p.text[0], [...(partsFrom.get(p.text[0]) ?? []), p]);

/** The most letters of a word split into parts (chemical names run on; the rest is read by the patterns). */
const LONGEST = 200;

/** `named`: whether one of the parts is more than a prefix or an ordinary word. */
interface Reading { parts: number; points: number[]; last: Part | null; named: boolean }

/**
 * Where a chemical name may break, read as the fewest of the parts above: a name made of them alone
 * (or with a plural s), or one that starts with two or more of them, with `rest` where the unread end
 * starts. Null for any other word ("Diode", "interdict"), and for one part alone that the patterns break well ("carbonate").
 */
function readName(word: string): { points: number[]; rest: number } | null {
  const w = word.toLowerCase(), stop = Math.min(w.length, LONGEST);
  // the fewest parts that make the word up to each letter
  const best: (Reading | null)[] = Array(stop + 1).fill(null);
  best[0] = { parts: 0, points: [], last: null, named: false };
  let far = 0;
  for (let at = 0; at < stop; at++) {
    const was = best[at];
    if (!was) continue;
    for (const p of partsFrom.get(w[at]) ?? []) {
      const end = at + p.text.length, there = best[end];
      if (end > stop || !w.startsWith(p.text, at) || (there && there.parts <= was.parts + 1)) continue;
      best[end] = { parts: was.parts + 1, points: [...was.points, ...(at ? [at] : []), ...p.breaks.map((b) => at + b)], last: p, named: was.named || !(p.prefix || p.ordinary) };
      far = Math.max(far, end);
    }
  }
  for (const end of w.endsWith('s') ? [w.length, w.length - 1] : [w.length]) {
    const all = best[end];
    if (!all?.last || all.last.prefix) continue;
    if (all.parts === 1 && !all.last.chain && (all.last.ordinary || !all.points.length)) return null;
    return { points: all.points, rest: w.length };
  }
  // the end is not known: the parts that start the name, as far as they go (not hexa- of "hexanoyl")
  for (let end = far; end > 0; end--) {
    const start = best[end];
    if (start && start.parts >= 2 && start.named && !start.last!.ordinary && !(start.last!.prefix && w[end] === 'n')) return { points: w.length - end > 2 ? [...start.points, end] : start.points, rest: end };
  }
  return null;
}

/** Where a chemical name may break between its parts: [] for a word that isn't read as one. */
export function chemPoints(word: string): number[] {
  return readName(word)?.points ?? [];
}

/** The places a word may be broken (offsets into it): between a chemical name's parts, and by the patterns in other words and in a name's unread end. */
export function hyphenPoints(word: string): number[] {
  let got = known.get(word);
  if (got) return got;
  const name = readName(word);
  got = name ? [...name.points] : [];
  let at = name?.rest ?? 0;
  for (const ch of hyphen.hyphenateSync(word.slice(at).toLowerCase(), { hyphenChar: SOFT, minWordLength: 5 })) {
    if (ch === SOFT) got.push(at);
    else at += ch.length;
  }
  if (known.size > 20000) known.clear();
  known.set(word, got);
  return got;
}

/** A document's hyphenation settings, as saved in Word's settings.xml. */
export interface DocHyphenation {
  /** Automatic hyphenation on (Layout > Hyphenation > Automatic). */
  auto: boolean;
  /** Hyphenation zone in points (Word's default is a quarter of an inch). */
  zone?: number;
  /** Most lines in a row ending in a hyphen (0 or none: no limit). */
  limit?: number;
  /** Hyphenate words in capitals (on in Word unless turned off). */
  caps?: boolean;
}

export const DEFAULT_ZONE = 18;

/** The layout's hyphenation for a document's settings, or undefined when it is off. */
export function hyphenation(h: DocHyphenation | undefined): Hyphenation | undefined {
  if (!h?.auto) return undefined;
  return { points: hyphenPoints, zone: h.zone ?? DEFAULT_ZONE, limit: h.limit ?? 0, caps: h.caps !== false };
}
