// The open files that keep references, as the References window sees them: a document (its
// citations and bibliography use them) and a presentation or design (its slides' reference lines
// and References slide use them). Each change goes through the file's own history (one undo step).

import type { DocFile } from '../document/doc-file';
import type { DocText } from '../document/document';
import type { Deck } from '../deck/deck';
import { citeCounts, citationWarning, citeSuper, fieldOrder, forgetAllShownText, forgetShownText, withCitesRaised, type Reference } from '../document/references';
import { citeFormat, knownStyle, preferredStyle } from '../document/cite-styles';
import type { RefHolder } from './references-dialog';

const times = (n: number) => (n === 1 ? 'once' : `${n} times`);

/** A document's references. `changed`: after each change (the unsaved mark). */
export function docHolder(key: string, name: string, file: DocFile, changed: () => void): RefHolder {
  return {
    key, name, kind: 'Document',
    refs: () => file.t.references ?? [],
    // (a reference made another paper, or its details changed, no longer shows the manager's kept text of it: same undo step)
    setRefs: (label, refs) => { file.ed.update({ ...forgetShownText(file.t, refs), references: refs } as DocText, label); changed(); },
    citeStyle: () => file.t.citeStyle,
    citeOptions: () => file.t.citeOptions,
    // citations go up into superscript or down onto the line as the style has them
    setStyle: (style, options) => {
      // (in table cells, notes, text boxes, headers and footers too)
      const own = Object.keys(options).length ? options : undefined;
      // (text kept from a reference manager is in the style it had: gone with that style, but not when Style Options changed nothing)
      // (a document that never chose a style is shown in the person's own)
      const had = knownStyle(file.t.citeStyle) ? file.t.citeStyle : preferredStyle().style;
      const same = style === had && JSON.stringify(citeFormat(style, options)) === JSON.stringify(citeFormat(file.t.citeStyle, file.t.citeOptions));
      const bare = forgetAllShownText(file.t);
      const t = same && bare !== file.t ? file.t : withCitesRaised(bare, citeSuper(citeFormat(style, options)));
      file.ed.update({ ...t, citeStyle: style, citeOptions: own } as DocText, 'Citation Style');
      changed();
    },
    uses: () => citeCounts(file.t),
    useText: (n) => (n ? `cited ${times(n)}` : 'not cited'),
    deleteNote: (ids) => {
      // (citations, not uses: one citation of two of them is 1)
      const want = new Set(ids), t = file.t;
      const n = fieldOrder(t).filter((o) => { const c = t.objects[o]; return c?.kind === 'cite' && (c.refs ?? []).some((id) => want.has(id)); }).length;
      const it = ids.length === 1 ? 'it' : 'them';
      return n ? `${n === 1 ? 'a citation' : `${n} citations`} of ${it} ${n === 1 ? 'shows [?] or is' : 'show [?] or are'} omitted, and the bibliography omits ${it}.` : '';
    },
    warning: () => citationWarning(file.t),
    manager: {
      get: () => file.t.citeManager,
      set: (app) => { file.ed.update({ ...file.t, citeManager: app } as DocText, 'Citation Manager'); changed(); },
    },
  };
}

/** How many slides show each reference (a References slide doesn't count). */
export function slideUses(deck: Deck): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of deck.slides) for (const id of new Set(s.refs ?? [])) out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}

/** A presentation's or design's references. */
export function deckHolder(key: string, name: string, deck: Deck, design: boolean, changed: () => void): RefHolder {
  const cur = () => deck.settings.refs ?? { list: [] as Reference[] };
  return {
    key, name, kind: design ? 'Design' : 'Presentation',
    refs: () => deck.references,
    setRefs: (label, refs) => { deck.setRefs({ ...cur(), list: refs }, label); changed(); },
    citeStyle: () => deck.settings.refs?.style,
    citeOptions: () => deck.settings.refs?.options,
    setStyle: (style, options) => {
      const next = { ...cur(), style, ...(Object.keys(options).length ? { options } : {}) };
      if (!Object.keys(options).length) delete next.options;
      deck.setRefs(next, 'Citation Style');
      changed();
    },
    uses: () => slideUses(deck),
    useText: (n) => (n ? `on ${n} slide${n === 1 ? '' : 's'}` : design ? 'not shown' : 'on no slide'),
    deleteNote: (ids) => {
      // (slides, not uses: two references on one slide are on 1 slide)
      const want = new Set(ids);
      const n = deck.slides.filter((s) => (s.refs ?? []).some((id) => want.has(id))).length;
      const one = ids.length === 1;
      return n ? `${one ? 'its' : 'their'} lines come off the ${n === 1 ? 'slide' : `${n} slides`} that ${n === 1 ? 'shows' : 'show'} ${one ? 'it' : 'them'}.` : '';
    },
  };
}
