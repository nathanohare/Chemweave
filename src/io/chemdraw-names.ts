// ChemDraw's objects by the names people know them by, for what is said about the ones this program
// does not show or cannot save, and the element that keeps one from a CDX file.

/**
 * The element of ours that keeps, in CDXML made from a CDX file, an object of a kind this program does
 * not know: its CDX tag (hex) in CdxTag and its own properties as they were, in hex, in CdxData, round
 * what it held. It goes back into a CDX file as it was, and is left out of a CDXML file (cdx.ts withoutCdxOnly).
 */
export const CDX_OBJECT = 'ChemIllustratorCdxObject';

/**
 * CDX tags of objects this program does not show, by their CDXML names (Revvity's ChemDraw library,
 * CDXConstants.h, whose numbers run on from the arrow's 0x8021). The document's own properties
 * (0x8030, 0x8031) are nothing drawn, so nothing is said of them.
 */
const CDX_NAMES: Record<string, string> = {
  8022: 'stoichiometrygrid', 8023: 'sgcomponent', 8024: 'sgdatum', 8025: 'bioshape', 8026: 'plasmidmap', 8027: 'plasmidmarker', 8028: 'plasmidregion',
  8029: 'rlogic', '802A': 'rlogicitem', '802C': 'gepplate', '802D': 'gepband', '802E': 'marker', '802F': 'geplane', 8030: '', 8031: '',
};
/** What a kept CDX object (CDX_OBJECT) is counted under when it is not shown ('' for one with nothing to show). */
export const cdxObjectName = (e: Element): string => CDX_NAMES[e.getAttribute('CdxTag') ?? ''] ?? CDX_OBJECT;

/** How the "Not shown yet" list says one kind of thing, in the singular and the plural (the key is what the reader counted it under). */
const SKIPPED_WORDS: Record<string, [string, string]> = {
  'LinkNode node': ['link node', 'link nodes'],
  'multicenter attachment without its atoms': ['multicenter attachment without its atoms', 'multicenter attachments without their atoms'],
  'ring fill': ['ring fill', 'ring fills'],
  'table cell': ['table cell', 'table cells'],
  'empty table': ['empty table', 'empty tables'],
  'arrow without ends': ['arrow without ends', 'arrows without ends'],
  curve: ['curve', 'curves'],
  'closed curve': ['closed curve', 'closed curves'],
  picture: ['picture', 'pictures'],
  graphic: ['graphic', 'graphics'],
  // ChemDraw's own element names, as people know the objects
  tlcplate: ['TLC plate', 'TLC plates'],
  spectrum: ['spectrum', 'spectra'],
  embeddedobject: ['embedded object', 'embedded objects'],
  geometry: ['geometric constraint', 'geometric constraints'],
  constraint: ['constraint', 'constraints'],
  stoichiometrygrid: ['stoichiometry grid', 'stoichiometry grids'],
  plasmidmap: ['plasmid map', 'plasmid maps'],
  splitter: ['splitter', 'splitters'],
  altgroup: ['alternative group', 'alternative groups'],
  sequence: ['sequence', 'sequences'],
  table: ['table', 'tables'],
  bioshape: ['biological shape', 'biological shapes'],
  chemicalproperty: ['chemical property', 'chemical properties'],
  annotation: ['annotation', 'annotations'],
  border: ['border', 'borders'],
  tlclane: ['TLC lane', 'TLC lanes'],
  tlcspot: ['TLC spot', 'TLC spots'],
  gepplate: ['gel electrophoresis plate', 'gel electrophoresis plates'],
  geplane: ['gel electrophoresis lane', 'gel electrophoresis lanes'],
  gepband: ['gel electrophoresis band', 'gel electrophoresis bands'],
  plasmidmarker: ['plasmid marker', 'plasmid markers'],
  plasmidregion: ['plasmid region', 'plasmid regions'],
  namedalternativegroup: ['named alternative group', 'named alternative groups'],
  templategrid: ['template grid', 'template grids'],
  regnum: ['registration number', 'registration numbers'],
  rlogic: ['R-group logic block', 'R-group logic blocks'],
  rlogicitem: ['R-group logic entry', 'R-group logic entries'],
  crossreference: ['cross-reference', 'cross-references'],
  dockingpoint: ['docking point', 'docking points'],
  objecttag: ['object tag', 'object tags'],
  marker: ['marker', 'markers'],
  bracketedgroup: ['bracketed group', 'bracketed groups'],
  crossingbond: ['crossing bond', 'crossing bonds'],
  scheme: ['reaction scheme', 'reaction schemes'],
  step: ['reaction step', 'reaction steps'],
};
const OTHER_OBJECT: [string, string] = ['other ChemDraw object', 'other ChemDraw objects'];

/**
 * Adds n to a count kept under a name read from a file: as the object's own key, so a name like
 * constructor starts at 0 and __proto__ is counted (not set as the object's prototype).
 */
export function addCount(counts: Record<string, number>, name: string, n: number): void {
  const was = Object.hasOwn(counts, name) ? counts[name] : 0;
  Object.defineProperty(counts, name, { value: was + n, enumerable: true, writable: true, configurable: true });
}

/**
 * What a ChemDraw file had that is not shown yet (ReadStats.skipped), in plain words with plurals:
 * "2 link nodes, 1 TLC plate". Names the reader counts by ChemDraw's own element names say what
 * they are (every element of ChemDraw's CDXML format this reader can meet and has a name for, in
 * SKIPPED_WORDS); only an element it has never heard of is one of the "other ChemDraw objects"
 * (its raw name, from the file, says nothing to people and could be anything). "" when nothing is left out.
 */
export function skippedText(skipped: Record<string, number>): string {
  const total = new Map<string, number>();
  const kinds = new Map<string, [string, string]>();
  const add = (key: string, words: [string, string], n: number) => { total.set(key, (total.get(key) ?? 0) + n); kinds.set(key, words); };
  for (const [k, n] of Object.entries(skipped)) {
    if (!(n > 0)) continue;
    const inCell = k.endsWith(' in a table cell') ? k.slice(0, -' in a table cell'.length) : null;
    const name = inCell ?? k;
    const graphic = /^graphic (.+)$/.exec(name);
    const words: [string, string] = Object.hasOwn(SKIPPED_WORDS, name) ? SKIPPED_WORDS[name]
      : graphic ? [`${graphic[1].toLowerCase()} graphic`, `${graphic[1].toLowerCase()} graphics`]
      : OTHER_OBJECT;
    const said: [string, string] = inCell !== null ? [`${words[0]} in a table cell`, `${words[1]} in a table cell`] : words;
    add(said[0], said, n);
  }
  return [...total].map(([key, n]) => `${n} ${n === 1 ? kinds.get(key)![0] : kinds.get(key)![1]}`).join(', ');
}
