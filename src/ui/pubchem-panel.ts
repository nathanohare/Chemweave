// The Analysis panel's PubChem section: a structure looked up on PubChem (only when asked, since
// it sends the structure away) with its common name, CAS number, GHS hazards and measured
// values, and buttons that put the name, CAS number or hazards under the structure as captions
// tied to it. The captions are ordinary text afterwards, to edit or replace by hand.

import { foundAsText, type Compound, type FoundAs } from '../chem/pubchem';
import type { TextRun } from '../model';

export type PubChemState =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'none' } // PubChem hasn't got this structure
  | { kind: 'error'; message: string }
  | { kind: 'found'; c: Compound; as?: FoundAs; /** What to check: found by SMILES, which doesn't tell a complex's isomers apart. */ note?: string };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** "1,1′-Bi-2-naphthol" can be long: names longer than this are folded away in the panel. */
const LONG_NAME = 60;

function values(label: string, v: string[], ofSolution: string[] = []): string {
  const row = (name: string, list: string[]) => (list.length ? `<tr><th>${name}</th><td>${list.map(esc).join('<br>')}</td></tr>` : '');
  // (a solution's value on a row of its own, so that it isn't taken for the compound's)
  return row(label, v.filter((t) => !ofSolution.includes(t))) + row(`${label} (solution)`, v.filter((t) => ofSolution.includes(t)));
}

/** The section for structure i in the Analysis panel. */
export function pubchemHtml(state: PubChemState, i: number): string {
  const ask = (label: string) => `<button type="button" data-pubchem="${i}" title="Send this structure (as SMILES) to PubChem, the free NIH database, and show what it has on it: name, CAS number, hazards and measured values">${label}</button>`;
  if (state.kind === 'idle') return `<div class="pubchem an-buttons">${ask('Look Up on PubChem')}</div>`;
  if (state.kind === 'busy') return '<div class="pubchem"><p class="muted small">Looking up on PubChem…</p></div>';
  if (state.kind === 'none') return `<div class="pubchem"><p class="muted small">PubChem has no record of this exact structure (stereochemistry and charges count).</p><div class="an-buttons">${ask('Look Up Again')}</div></div>`;
  if (state.kind === 'error') return `<div class="pubchem"><p class="warn">${esc(state.message)}</p><div class="an-buttons">${ask('Try Again')}</div></div>`;
  const c = state.c;
  const h = c.hazards;
  const iupac = c.iupac && c.iupac.toLowerCase() !== c.title.toLowerCase()
    ? `<tr><th>IUPAC name</th><td class="pc-name">${c.iupac.length > LONG_NAME ? `<details><summary>${esc(c.iupac.slice(0, 40))}…</summary>${esc(c.iupac)}</details>` : esc(c.iupac)}</td></tr>` : '';
  const hazards = h.signal || h.pictograms.length || h.statements.length
    ? `<details class="pc-hazards" open><summary data-info="Merged from every source PubChem collects; check the supplier's safety data sheet before use.">GHS hazards${h.signal ? `: <span class="pc-signal pc-${h.signal.toLowerCase()}">${h.signal}</span>` : ''}</summary>
        ${h.pictograms.length ? `<div class="pc-pictos">${h.pictograms.map((p) => `<span class="pc-picto" title="${esc(p.code)}"><span class="pc-diamond" aria-hidden="true"></span>${esc(p.name)}</span>`).join('')}</div>` : ''}
        ${h.statements.length ? `<ul class="pc-h">${h.statements.map((s) => `<li><b>${esc(s.code)}</b> ${esc(s.text)}</li>`).join('')}</ul>` : ''}
      </details>`
    : '<p class="muted small">No GHS hazard classification on PubChem.</p>';
  const measured = values('Melting point', c.meltingPoint, c.ofSolution?.meltingPoint) + values('Boiling point', c.boilingPoint, c.ofSolution?.boilingPoint) + values('Density', c.density, c.ofSolution?.density);
  return `<div class="pubchem">
    <details class="pc" open><summary${measured ? ' data-info="Measured values as each source reports them."' : ''}>PubChem</summary>
    ${state.note ? `<p class="warn small">${esc(state.note)}</p>` : ''}${state.as === 'drawn' ? `<p class="warn small">${esc(foundAsText(state.as))}</p>` : ''}<table>
      <tr><th>Name</th><td class="pc-name">${esc(c.title) || '<span class="muted">—</span>'}</td></tr>
      ${iupac}
      <tr><th>CAS</th><td>${c.cas.length ? c.cas.slice(0, 3).map(esc).join(', ') : '<span class="muted">none listed</span>'}</td></tr>
      <tr><th>CID</th><td><a href="#" data-pubchem-page="${c.cid}" title="Open the compound's page on PubChem in the browser">${c.cid}</a></td></tr>
      ${measured}
    </table>
    ${hazards}
    <div class="an-buttons">
      ${c.title ? `<button type="button" data-insert="pcname:${i}" title="Add the name under the structure; it follows the structure and can be edited like any text">Insert Name</button>` : ''}
      ${c.cas.length ? `<button type="button" data-insert="pccas:${i}" title="Add the CAS number under the structure">Insert CAS</button>` : ''}
      ${h.statements.length || h.signal ? `<button type="button" data-insert="pchaz:${i}" title="Add the signal word and H statements under the structure">Insert Hazards</button>` : ''}
    </div>
    </details>
  </div>`;
}

/** The caption a PubChem button puts under the structure, or null when there's nothing to put. */
export function pubchemRuns(kind: 'pcname' | 'pccas' | 'pchaz', c: Compound, as?: FoundAs, note?: string): TextRun[] | null {
  // (under a racemate, the enantiomer's name, number or hazards say whose they are)
  const whose = as === 'drawn' ? ' (enantiomer)' : '';
  if (kind === 'pcname') return c.title ? [{ text: c.title + whose }] : null;
  if (kind === 'pccas') return c.cas.length ? [{ text: `CAS RN ${c.cas[0]}${whose}${note ? ' (check isomer)' : ''}` }] : null;
  const h = c.hazards;
  if (!h.signal && !h.statements.length) return null;
  const lines = h.statements.map((s) => `${s.code} ${s.text}`);
  if (whose) return [...(h.signal ? [{ text: h.signal, bold: true }] : []), { text: `${h.signal ? whose : 'Hazards of the enantiomer'}${lines.map((l) => '\n' + l).join('')}` }];
  return [...(h.signal ? [{ text: h.signal, bold: true }] : []), { text: (h.signal && lines.length ? '\n' : '') + lines.join('\n') }];
}
