// File > Print's settings kept with a presentation, where PowerPoint keeps them: p:prnPr in
// presProps.xml (its values are ECMA-376 Part 1's ST_PrintWhat and ST_PrintColorMode).

import type { PrintOptions } from '../print-job';

export const PRINT_WHAT = ['slides', 'handouts1', 'handouts2', 'handouts3', 'handouts4', 'handouts6', 'handouts9', 'notes', 'outline'] as const;
export interface DeckPrint {
  what: (typeof PRINT_WHAT)[number];
  color: 'clr' | 'gray' | 'bw';
  hidden: boolean;
  /** Scale to Fit Paper. */
  fit: boolean;
  frame: boolean;
}

/** p:prnPr, which goes before p:showPr. */
export function printPrXml(p: DeckPrint | undefined): string {
  return p ? `<p:prnPr prnWhat="${p.what}" clrMode="${p.color}" hiddenSlides="${p.hidden ? 1 : 0}" scaleToFitPaper="${p.fit ? 1 : 0}" frameSlides="${p.frame ? 1 : 0}"/>` : '';
}

/** The print settings from presProps.xml's root; a value PowerPoint doesn't define is its default. */
export function readPrintPr(root: Element | null): DeckPrint | undefined {
  const el = root ? Array.from(root.children).find((c) => c.localName === 'prnPr') : undefined;
  if (!el) return undefined;
  const yes = (name: string, dflt: boolean) => { const v = el.getAttribute(name); return v === null ? dflt : /^(1|true)$/.test(v); };
  const what = el.getAttribute('prnWhat') as DeckPrint['what'], color = el.getAttribute('clrMode') as DeckPrint['color'];
  return {
    what: PRINT_WHAT.includes(what) ? what : 'slides', color: ['clr', 'gray', 'bw'].includes(color) ? color : 'clr',
    hidden: yes('hiddenSlides', true), fit: yes('scaleToFitPaper', false), frame: yes('frameSlides', false),
  };
}

/** The Print screen's choices a presentation keeps. */
export function printOptionsOf(p: DeckPrint): Partial<PrintOptions> {
  const n = p.what === 'slides' || p.what === 'handouts1' ? '1' : p.what === 'notes' || p.what === 'outline' ? p.what : p.what.slice(8);
  return { slideLayout: n as PrintOptions['slideLayout'], color: p.color === 'clr' ? 'color' : p.color, hiddenSlides: p.hidden, frame: p.frame, scaling: p.fit ? 'fit' : 'actual' };
}

/** What a presentation keeps of the choices (`perPage`: the Handout Master's slides per page). */
export function deckPrintOf(o: PrintOptions, perPage: number): DeckPrint {
  const what = o.slideLayout === '1' ? 'slides' : o.slideLayout === 'notes' || o.slideLayout === 'outline' ? o.slideLayout : `handouts${o.slideLayout === 'master' ? perPage : o.slideLayout}`;
  return { what: PRINT_WHAT.includes(what as DeckPrint['what']) ? (what as DeckPrint['what']) : 'slides', color: o.color === 'color' ? 'clr' : o.color, hidden: o.hiddenSlides, fit: o.scaling === 'fit', frame: o.frame };
}
