// Whether a line that starts "Figure S2" is a caption or a sentence about the figure: the one rule Import SI
// (si-import.ts, si-import-text.ts) and Manuscript Check (ms-read.ts, ms-parse.ts) use.

// the verbs of a sentence about a figure; those that can be nouns in a caption ("plots of", "reports") only before an article
const SENTENCE_VERB = /(?:^|[\s,)])(?:(?:shows?|showed|shown|is|are|was|were|has|have|had|depicts?|illustrates?|presents?|gives?|gave|summari[sz]es?|compares?|contains?|describes?|provides?|demonstrates?|indicates?|reveals?|confirms?|suggests?|supports?|represents?|includes?|can|may|should|will|must)(?![\p{L}\d-])|(?:lists?|plots?|reports?|displays?|details?|outlines?)\s+(?:the|an?|all|both|how|our|its|these|those|this|that)\s)/u;
/**
 * Whether the text after a figure's or table's number goes on as a sentence ("Figure S2 shows the curve", "Figure S2a–c,
 * below, show …"): no caption. A caption can start in lower case too ("Figure S1 cyclic voltammogram of 2a") or with a
 * comma ("Figure S2, related to Figure 1"): a sentence has its verb near its start.
 */
export const goesOnAsSentence = (rest: string): boolean => {
  const said = rest.replace(/^\s?[–—-]\s?(?:S?\d{1,3}[a-z]?|[a-z])(?![\p{L}\d-])/u, '').replace(/^\s[a-z](?=\s)/, '').replace(/^\s*\([^()]{0,60}\)/, '');
  if (!/^\s*(?:,\s*)?\p{Ll}/u.test(said)) return false;
  return SENTENCE_VERB.test((/^[^.:;]{0,120}/.exec(said)?.[0] ?? '').split(/\s+/).slice(0, 9).join(' ') + ' ');
};
