// Where English words may be hyphenated at the end of a line (Layout > Hyphenation in Document
// mode): Frank Liang's US English patterns for TeX, as the hyphen package gives them. Words are
// looked up once and remembered.

import hyphen from 'hyphen/en-us/index.js';
import type { Hyphenation } from './layout';

const SOFT = '­';
const known = new Map<string, number[]>();

// Parts that chemical names and words of chemistry are built from. The patterns, made for ordinary
// words, break such a name inside its parts ("cyclohexa-ne", "hexam-ethyl"), so a name made wholly
// of these parts breaks between them, and where a part has a hyphen of its own here, and nowhere else.
// The first list only starts a name or goes on inside it; a word can't end in one of them ("monopoly").
const PREFIXES = `
  di tri tetra penta hexa hepta octa nona deca bis tris tetrakis mono iso neo tert cyclo bi-cyclo spiro aza oxa thia bora phospha sila boro benzo gluco galacto
  enantio diastereo regio stereo chemo photo electro organo metallo bio thermo spectro poly copoly inter intra trans homo hetero macro micro nano auto non
  hydro dehydro
`;
const PARTS = `
  hydroxy methoxy ethoxy propoxy butoxy phenoxy benzyloxy allyloxy siloxy aryloxy alkoxy acetoxy epoxy oxy oxo thio
  amino nitro nitroso azido azo diazo cyano chloro bromo fluoro iodo halo imino mer-cap-to
  methyl ethyl propyl butyl pentyl hexyl heptyl octyl nonyl decyl phenyl benzyl acetyl formyl vinyl allyl propargyl ethynyl alkynyl aryl alkyl acyl alkenyl
  benzoyl tolyl mesityl naphthyl pyridyl furyl thienyl indolyl silyl stannyl boryl tosyl mesyl trityl carbonyl sulfonyl sulfinyl sulfanyl phosphoryl thionyl azolyl
  sulfur chloro-form bi-pyridine phen-anthro-line phenyl-alanine carbo-di-imide acet-imidate pyran pyranose pyranoside furanose furanoside sali-cylic cyclo-penta-di-enyl fluorenyl adamantyl norbornyl carboxy carb-amoyl methylene ethylene propylene butylene phenylene benzylidene ethylidene methylidene
  methane ethane propane butane pentane hexane heptane octane nonane decane ethene propene butene pentene hexene heptene octene ethyne propyne butyne
  methanol ethanol propanol butanol pentanol hexanol phenol diol triol thiol one dione di-ene tri-ene amine di-amine tri-amine imine amide di-amide imide di-imide
  propanone butanone pentanone hexanone propanal butanal pentanal hexanal acet-one acetal aceto-nitrile benzo-nitrile aceto-phenone benzo-phenone
  benz-aldehyde acet-aldehyde form-aldehyde aldehyde ketone benzene toluene xylene styrene naphthalene anthra-cene biphenyl stilbene anisole aniline
  pyridine pyrrole furan thio-phene indole quinoline iso-quinoline imidazole pyrazole triazole tetrazole oxazole thiazole pyrimidine pyrazine pyridazine triazine piper-idine piper-azine
  pyrrol-idine morpho-line oxazolidinone aziridine azetidine lactone lactam oxirane dioxane dioxolane indazole carbazole purine guanidine amidine
  form-amide acet-amide benz-amide sulfon-amide phthal-imide succin-imide male-imide phosphor-amide phosphor-amidite carbamate carbonate
  formate acetate propionate butyrate benzoate acrylate meth-acrylate malonate oxalate sulfate sulfite sulfonate methane-sulfonate triflate tosylate mesylate phosphate phosphonate phosphite borate nitrate nitrite
  formic acetic propionic butyric benzoic acrylic malonic boronic boric borinic sulfonic methane-sulfonic toluene-sulfonic carboxylic phosphoric phosphonic sulfuric nitric chloric bromic
  chloride bromide fluoride iodide oxide hydride hydroxide cyanide azide sulfide disulfide selenide anhydride peroxide sulf-oxide sulfone carbide nitride acetylide ethoxide methoxide butoxide
  silane siloxane stannane borane phosphine phosphonium phosphino phosphane arsine ammonium sulfonium oxonium iodonium pyridinium imidazolium silyloxy silazide silazane
  lithium sodium magnesium aluminum zinc copper boron silicon ferrocene acetylene acetylacetonate allene carbene hydrazine hydrazone oxime nitrile iso-cyanate iso-cyanide ether ester
  selec-tive selec-tively selec-tiv-ity mer mers meric iso-mer iso-mers chem-is-try chem-i-cal chem-i-cally catal-y-sis cata-lyst cata-lysts cata-lytic molec-u-lar metal-lic
  cyclic addi-tion genic electronic specific specif-ic-ity
  hydro-gena-tion dehydro-gena-tion hydroxyla-tion oxida-tion epoxida-tion bora-tion halo-gena-tion chlorina-tion bromina-tion fluorina-tion iodina-tion methyla-tion ethyla-tion phenyla-tion benzyla-tion acetyla-tion formyla-tion
  silyla-tion boryla-tion alkyla-tion aryla-tion acyla-tion allyla-tion vinyla-tion carbonyla-tion carboxyla-tion sulfonyla-tion phosphoryla-tion metala-tion amina-tion amida-tion protona-tion propana-tion
`;
interface Part { text: string; breaks: number[]; prefix: boolean }
const read = (list: string, prefix: boolean): Part[] =>
  list.trim().split(/\s+/).map((p) => ({ text: p.replaceAll('-', ''), breaks: [...p.matchAll(/-/g)].map((m, i) => m.index! - i), prefix }));

/** The parts by their first letter, longest first. */
const partsFrom = new Map<string, Part[]>();
for (const p of [...read(PREFIXES, true), ...read(PARTS, false)].sort((a, b) => b.text.length - a.text.length)) partsFrom.set(p.text[0], [...(partsFrom.get(p.text[0]) ?? []), p]);

/** The longest word split into parts (chemical names run on; a longer one is read by the patterns). */
const LONGEST = 80;

/** Where a name made of the parts above and nothing else may break, read as the fewest parts: [] for any other word. */
export function chemPoints(word: string): number[] {
  const w = word.toLowerCase();
  if (w.length > LONGEST) return [];
  // the fewest parts that make the rest of the word from each letter on, read from the end
  const best: ({ parts: number; points: number[] } | null)[] = Array(w.length + 1).fill(null);
  best[w.length] = { parts: 0, points: [] };
  for (let at = w.length - 1; at >= 0; at--) { // bounded: at most LONGEST letters
    for (const p of partsFrom.get(w[at]) ?? []) {
      const end = at + p.text.length, rest = best[end];
      if (!rest || (p.prefix && end === w.length) || !w.startsWith(p.text, at) || (best[at] && best[at]!.parts <= rest.parts + 1)) continue;
      best[at] = { parts: rest.parts + 1, points: [...p.breaks.map((b) => at + b), ...(end < w.length ? [end] : []), ...rest.points] };
    }
  }
  return best[0]?.points ?? [];
}

/** The places a word may be broken (offsets into it): between a chemical name's parts, and by the patterns in any other word. */
export function hyphenPoints(word: string): number[] {
  let got = known.get(word);
  if (got) return got;
  got = chemPoints(word);
  if (!got.length) {
    const marked = hyphen.hyphenateSync(word.toLowerCase(), { hyphenChar: SOFT, minWordLength: 5 });
    let at = 0;
    for (const ch of marked) {
      if (ch === SOFT) got.push(at);
      else at += ch.length;
    }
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
