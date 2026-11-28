// Developer ▸ Round-Trip Check's window: what the open document's own file type kept, lost or
// changed when the document was saved and read straight back (src/io/round-trip-check.ts).

import { differenceLine, type Difference } from '../io/round-trip-check';
import { foldIntoInfo } from './info-tip';
import { showDialog } from './dialog-host';

export interface RoundTripResult {
  /** "Saved as Molecule 1.cdxml (CDXML) and read back" */
  how: string;
  /** What the document holds: "24 atoms, 25 bonds, 3 texts" */
  contents: string;
  diffs: Difference[];
  /** The whole list as text (for Copy List). */
  text: string;
}

export interface RoundTripWindow {
  run(): Promise<RoundTripResult | string>;
  copy(text: string): void;
}

/** Open the window and run the check; Check Again runs it again on the document as it is then. */
export function openRoundTripWindow(o: RoundTripWindow): void {
  const d = document.createElement('dialog');
  d.className = 'ask round-trip-dialog';
  d.setAttribute('aria-label', 'Round-Trip Check');
  const h = document.createElement('h2');
  h.textContent = 'Round-Trip Check';
  const about = document.createElement('p');
  about.textContent = 'The open document is saved in its own file type and read straight back, then compared with what is open, so you can see what the file loses or changes. Nothing is written to disk and the document is not changed. Things are matched by where they are; numbers are compared to 0.01.';
  const status = document.createElement('p');
  status.className = 'rt-status';
  status.setAttribute('role', 'status');
  const list = document.createElement('ol');
  list.className = 'rt-list';
  const filled = document.createElement('details');
  filled.className = 'rt-filled';
  const buttons = document.createElement('p');
  buttons.className = 'ask-buttons';
  const again = button('Check Again');
  const copy = button('Copy List');
  const close = button('Close', true);
  buttons.append(again, copy, close);
  d.append(h, about, status, list, filled, buttons);
  foldIntoInfo(about, h);

  let text = '';
  const run = async (): Promise<void> => {
    status.textContent = 'Saving and reading back…';
    list.replaceChildren();
    filled.replaceChildren();
    filled.hidden = true;
    copy.disabled = true;
    let got: RoundTripResult | string;
    try { got = await o.run(); } catch (e) { got = `Could not check: ${e instanceof Error ? e.message : String(e)}`; }
    if (typeof got === 'string') { status.textContent = got; return; }
    const main = got.diffs.filter((x) => x.kind !== 'filled');
    const fill = got.diffs.filter((x) => x.kind === 'filled');
    status.textContent = `${got.how}: ${got.contents}. ${main.length ? `${main.length} ${main.length === 1 ? 'difference' : 'differences'}.` : 'Nothing lost or changed.'}`;
    list.replaceChildren(...main.map((x) => { const li = document.createElement('li'); li.textContent = differenceLine(x); li.dataset.kind = x.kind; return li; }));
    if (fill.length) {
      const sum = document.createElement('summary');
      sum.textContent = `${fill.length} ${fill.length === 1 ? 'value' : 'values'} not set here and given one by the file`;
      const ul = document.createElement('ul');
      ul.append(...fill.map((x) => { const li = document.createElement('li'); li.textContent = differenceLine(x); return li; }));
      filled.append(sum, ul);
      filled.hidden = false;
    }
    text = got.text;
    copy.disabled = false;
  };
  again.addEventListener('click', () => { void run(); });
  copy.addEventListener('click', () => o.copy(text));
  close.addEventListener('click', () => { d.close(); d.remove(); });
  d.addEventListener('cancel', () => d.remove());
  showDialog(d);
  close.focus();
  void run();
}

function button(text: string, primary = false): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (primary) b.className = 'primary';
  return b;
}
