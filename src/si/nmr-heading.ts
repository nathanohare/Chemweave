// The heading an NMR report's text starts with: as printing reads it, or nearly one ("1h nmr", "H NMR"),
// which the Live Link refuses (live-si.ts) and a compound's page warns about (checks.ts).

import { NMR_HEADING } from './blocks';
import { NUCLEI, partText } from './fields';
import { parseMarkup, plainMarkup } from './markup';

/** "1H", "¹H", "1H NMR", "1H-NMR", "13C{1H}", "H1" → "1H" or "13C"; '' when it isn't a nucleus Chemweave lists. */
export function nucleusOf(v: unknown): string {
  const sup: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
  let t = partText(v).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (d) => sup[d]).replace(/\^\{(\d+)\}/g, '$1').replace(/\{[^}]*\}/g, '').replace(/[\s\-‐‑–—−]*NMR\b.*$/i, '').replace(/\s+/g, '');
  const flipped = /^([A-Z][a-z]?)(\d+)$/.exec(t);
  if (flipped) t = flipped[2] + flipped[1];
  return (NUCLEI as readonly string[]).find((n) => n.toLowerCase() === t.toLowerCase()) ?? '';
}

/**
 * The heading a report's text starts with, as printing reads it (blocks.ts NMR_HEADING: "13C{1H} NMR
 * (101 MHz…", "13 C NMR", "1H-NMR"), and its nucleus ("13C"; '' for one Chemweave doesn't list,
 * such as 7Li); null when the text starts with no heading.
 */
export const headingInText = (text: string): { heading: string; nucleus: string } | null => {
  // (read as printing reads it, from the text the markup gives: "13C{1H\} NMR" as stored, with its escaped brace, too)
  const m = NMR_HEADING.exec(plainMarkup(text));
  return m ? { heading: m[0].trim(), nucleus: nucleusOf(m[0]) } : null;
};

/**
 * A text that starts with an NMR heading printing doesn't read as one: in lower case ("1h nmr (400 MHz"), without
 * its mass number ("H NMR (", "proton NMR: δ") or with it after the element ("H1 NMR"). The report
 * would print it after a heading of its own, so the Live Link refuses it and the page warns, with how to write
 * it. Only with what follows a heading after it (a bracket, a colon, δ, the frequency, the first shift): "P NMR spectroscopy showed…" is a
 * sentence. The heading and its nucleus, or null.
 */
const NEAR_HEADING = /^(\d{0,3})[\s\-‐‑–−]{0,3}([a-z]{1,10}?)[\s\-‐‑–−]{0,3}(\d{0,3})(?:\s?\{[^{}]{0,40}\})?[\s\-‐‑–−]{0,5}nmr(?=[\s,\-‐‑–−—]{0,5}(?:[(:δ]|\d{2,4}(?:\.\d{1,3})?\s?MHz|\d{1,3}\.\d))/i;
/** The elements by name, as a report may start with them ("proton NMR", "carbon-13 NMR"). */
const ELEMENT_NUCLEI = new Map<string, string>([['proton', '1H'], ['hydrogen', '1H'], ['deuterium', '2H'], ['boron', '11B'], ['carbon', '13C'], ['nitrogen', '15N'],
  ['fluorine', '19F'], ['silicon', '29Si'], ['phosphorus', '31P'], ['selenium', '77Se'], ['tin', '119Sn'], ['platinum', '195Pt'], ['d', '2H']]);
export const nearHeading = (text: string): { heading: string; nucleus: string } | null => {
  const t = plainMarkup(text).trimStart();
  const m = NEAR_HEADING.exec(t.slice(0, 200).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (d) => String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(d))));
  if (!m) return null;
  // (the nucleus Chemweave lists, or the first one of the element; another word before NMR, "by NMR", is no heading)
  const element = m[2].toLowerCase(), digits = m[1] || m[3];
  // ("2d nmr": two-dimensional, not deuterium, which a raised 2 or a decoupled nucleus says it is: "²D NMR", "2D{1H} NMR")
  // (bold, italic or a heading's marks around it say nothing about it)
  const first = element === 'd' ? parseMarkup(text).flatMap((p) => p.runs).find((r) => r.text.trim()) : undefined;
  if (first && first.valign !== 'super' && /^\s*2/.test(first.text) && !m[0].includes('{')) return null;
  const known = [ELEMENT_NUCLEI.get(element), ...NUCLEI.filter((n) => n.replace(/^\d+/, '').toLowerCase() === element)];
  const nucleus = known.find((n) => n && (!digits || /^\d+/.exec(n)![0] === digits));
  return nucleus ? { heading: t.slice(0, m[0].length), nucleus } : null;
};
