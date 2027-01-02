// What the Analysis panel calls an acidic or basic group. The trained model puts a site in one of 29
// classes ("activated C-H"); a chemist says "ketone α C–H".

import { groupHint, siteKind, simplestLike } from './pka-why';
import type { PkaSite } from './pka';
import type { PkaAnswer } from './pka-answer';

/** By the simplest compound with the group (simplestLike). */
const BY_SIMPLEST: Record<string, string> = {
  Acetone: 'ketone α C–H', Acetaldehyde: 'aldehyde α C–H', 'Ethyl acetate': 'ester α C–H', Acetonitrile: 'nitrile α C–H',
  'Dimethyl sulfone': 'sulfone α C–H', 'Dimethyl sulfoxide': 'sulfoxide α C–H', Toluene: 'benzylic C–H', Phenylacetylene: 'alkyne C–H',
  Acetamide: 'amide N–H', Acetanilide: 'amide N–H', 'Aniline (N–H)': 'aniline N–H',
};
const BY_KIND: Record<string, string> = {
  'nitro C–H': 'nitroalkane α C–H', 'dicarbonyl C–H': '1,3-dicarbonyl C–H', guanidine: 'guanidine N', amidine: 'amidine N', azole: 'azole N', pyridine: 'pyridine N', aniline: 'aniline N',
};
/** By the model's own class, where its name isn't one a chemist would use. */
const BY_CLASS: Record<string, string> = {
  'halogen oxyacid': 'oxyacid', 'sulfonic/sulfuric acid': 'sulfonic acid', 'nitric/nitrous oxyacid': 'oxyacid', 'phosphoric/phosphonic acid': 'phosphorus acid',
  'hydroxamic/oxime OH': 'N–OH', 'alcohol/water OH': 'alcohol OH', 'thiol/thiophenol SH': 'thiol SH', 'hydrohalic acid (HX)': 'hydrogen halide',
  'oxonium/cationic acid': 'cationic acid', 'sulfonamide/imide/amide NH': 'amide N–H', 'azole/aromatic NH': 'aromatic N–H', 'other activated NH/PH': 'N–H',
  'sp C-H (alkyne/HCN)': 'alkyne C–H', 'activated C-H': 'α C–H', 'unactivated C-H / weak X-H': 'C–H', 'guanidine/amidine N': 'amidine N', 'aniline/arylamine N': 'aniline N',
  'hydrazine/hydroxylamine N': 'hydrazine N', 'pyridine/aza-arene N': 'pyridine N', 'imine/sp2 N': 'imine N', 'N-oxide/weak oxygen base': 'oxygen',
};

/** The name of the group at `atom`, from the structure first. `json` has its ions neutral. */
export function groupName(json: string, atom: number, kind: 'acid' | 'base', given: string, rules: readonly PkaSite[]): string {
  const rule = rules.find((r) => r.atom === atom && r.kind === kind);
  if (rule) return rule.group.replace(/\b([NC])H\b/, '$1–H');
  const seen = groupHint(json, atom, kind) ?? (kind === 'acid' ? BY_SIMPLEST[simplestLike(json, atom) ?? ''] : undefined) ?? BY_KIND[siteKind(json, atom, kind)];
  return seen ?? BY_CLASS[given] ?? given;
}

/** An answer with its groups named so. */
export function withGroupNames(answer: PkaAnswer, json: string, rules: () => readonly PkaSite[]): PkaAnswer {
  if (!answer.sites.length && !answer.leftOut.length) return answer;
  const r = rules();
  const named = <T extends { atom: number; kind: 'acid' | 'base'; group: string }>(s: T): T => {
    try { return { ...s, group: groupName(json, s.atom, s.kind, s.group, r) }; } catch { return s; }
  };
  return { ...answer, sites: answer.sites.map(named), leftOut: answer.leftOut.map(named) };
}
