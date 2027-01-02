// What the Analysis panel calls an acidic or basic group. The trained model puts a site in one of 29
// classes ("activated C-H"); a chemist says "ketone α C–H".

import { groupHint, siteKind, simplestLike } from './pka-why';
import type { PkaSite } from './pka';
import type { PkaAnswer } from './pka-answer';

/** By the simplest compound with the group (simplestLike). */
const BY_SIMPLEST: Record<string, string> = {
  Acetone: 'ketone α C–H', Acetaldehyde: 'aldehyde α C–H', 'Ethyl acetate': 'ester α C–H', Acetonitrile: 'nitrile α C–H',
  'Dimethyl sulfone': 'sulfone α C–H', 'Dimethyl sulfoxide': 'sulfoxide α C–H', Toluene: 'benzylic C–H', Phenylacetylene: 'alkyne C–H',
  Ethanol: 'alcohol OH', Ethanethiol: 'thiol SH', 'Acetohydroxamic acid': 'hydroxamic acid', 'Acetone oxime': 'oxime OH',
};
const BY_KIND: Record<string, string> = {
  'nitro C–H': 'nitroalkane α C–H', 'dicarbonyl C–H': '1,3-dicarbonyl C–H', guanidine: 'guanidine N', amidine: 'amidine N', azole: 'azole N', pyridine: 'pyridine N', aniline: 'aniline N',
  COOH: 'carboxylic acid', 'aromatic acid': 'carboxylic acid', phenol: 'phenol OH', thiophenol: 'thiophenol SH',
  'primary amine': 'primary amine', 'secondary amine': 'secondary amine', 'cyclic amine': 'secondary amine', 'tertiary amine': 'tertiary amine',
};
/** By the model's own class, where the structure doesn't say. */
const BY_CLASS: Record<string, string> = {
  'sulfonic/sulfuric acid': 'sulfonic acid', 'phosphoric/phosphonic acid': 'phosphorus acid', 'hydroxamic/oxime OH': 'N–OH', 'azole/aromatic NH': 'aromatic N–H',
  'hydrazine/hydroxylamine N': 'hydrazine N', 'imine/sp2 N': 'imine N', 'azole N': 'azole N', 'boronic acid': 'boronic acid',
};
const SYMBOL: Record<number, string> = { 5: 'B', 6: 'C', 7: 'N', 8: 'O', 15: 'P', 16: 'S' };

/** The name of the group at `atom`, from the structure first. `json` has its ions neutral. */
export function groupName(json: string, atom: number, kind: 'acid' | 'base', given: string, rules: readonly PkaSite[]): string {
  const hint = groupHint(json, atom, kind);
  if (hint) return hint;
  const k = siteKind(json, atom, kind), rule = rules.find((r) => r.atom === atom && r.kind === kind);
  // (the rules call every doubly activated C–H a dicarbonyl's)
  if (rule) return rule.group === '1,3-dicarbonyl CH' && k !== 'dicarbonyl C–H' ? 'activated C–H' : rule.group.replace(/\b([NC])H\b/, '$1–H');
  const seen = (kind === 'acid' ? BY_SIMPLEST[simplestLike(json, atom) ?? ''] : undefined) ?? BY_KIND[k] ?? BY_CLASS[given];
  if (seen) return seen;
  const m = JSON.parse(json), el = SYMBOL[m.molecules[0].atoms[atom].z ?? m.defaults?.atom?.z ?? 6] ?? '';
  return !el ? given : kind === 'acid' ? `${el}–H` : el;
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
