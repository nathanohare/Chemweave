import { foldIntoInfo } from './info-tip';
import { typedChemistryText } from '../chem/text-molfile';
// The Name to Structure window: type a name, press Insert. If the name can't be read the window
// stays open with a short message, the part that couldn't be read underlined, and the name
// reader's own words under Details, so the name can be corrected.

/** Why a name couldn't be used: the message, the part of the name at fault, and the reader's own text. */
export interface NameProblem { error: string; bad?: string; details?: string }

export class NameDialog {
  private last = '';

  /**
   * `convert` inserts the structure for a name and returns null, or returns why it could not. It is
   * told, once the name has been read, whether the window was closed meanwhile (Cancel), and then
   * inserts nothing.
   */
  constructor(private convert: (name: string, closed: () => boolean) => Promise<NameProblem | null>, private starting: () => boolean) {}

  open(initial?: string): void {
    const d = document.createElement('dialog');
    d.className = 'ask name-dialog';
    const form = document.createElement('form');
    const h = document.createElement('h2');
    h.textContent = 'Structure from Name or SMILES';
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = 'Enter a name, SMILES, or CAS Registry Number, or paste a molfile. Use Shift+Enter to start a new line. Names are converted locally. CAS Registry Numbers, trade names, and abbreviations are looked up on PubChem (turn off in Edit ▸ Settings).';
    const input = document.createElement('textarea');
    input.rows = 3;
    input.className = 'name-input';
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('aria-label', 'Chemical name, SMILES, CAS RN, or molfile');
    input.value = initial ?? this.last;
    const status = document.createElement('p');
    status.className = 'name-status';
    status.setAttribute('role', 'status');
    const buttons = document.createElement('p');
    buttons.className = 'ask-buttons';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = 'primary';
    ok.textContent = 'Insert';
    buttons.append(cancel, ok);
    foldIntoInfo(note, h);
    if (!input.placeholder) input.placeholder = 'Name, SMILES, CAS RN, or molfile';
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && input.value.trim() && !input.value.trim().includes('\n')) {
        e.preventDefault();
        ok.click();
      }
    });
    form.append(h, note, input, status, buttons);
    d.append(form);

    let busy = false;
    let gone = false;
    // (goes up with each name entered and each change of the box: a reading begun before is out of date)
    let turn = 0;
    const close = () => { gone = true; if (d.open) d.close(); d.remove(); };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const name = typedChemistryText(input.value);
      if (!name) { status.textContent = 'Enter a chemical name, SMILES, or CAS Registry Number, or paste a molfile.'; status.classList.add('error'); return; }
      busy = true;
      ok.disabled = true;
      const mine = ++turn;
      status.classList.remove('error');
      status.textContent = this.starting() ? 'Starting the name reader (only the first time)…' : 'Reading the name…';
      const err = await this.convert(name, () => gone || mine !== turn);
      // (the name was changed while it was being read: the window stays, for the new one)
      if (mine !== turn) return;
      busy = false;
      ok.disabled = false;
      this.last = name;
      if (err === null) { close(); return; }
      showProblem(status, name, err);
      status.classList.add('error');
      input.focus();
    });
    cancel.addEventListener('click', close);
    d.addEventListener('close', () => { gone = true; d.remove(); });
    input.addEventListener('input', () => { turn++; busy = false; ok.disabled = false; status.textContent = ''; status.classList.remove('error'); });
    document.body.append(d);
    d.showModal();
    input.focus();
    input.select();
  }
}

/** The message, with the name shown and the unreadable part underlined, and the details folded away. */
function showProblem(status: HTMLElement, name: string, p: NameProblem): void {
  status.textContent = '';
  const msg = document.createElement('span');
  msg.textContent = p.error;
  status.append(msg);
  const at = p.bad ? name.indexOf(p.bad) : -1;
  if (at >= 0) {
    const shown = document.createElement('span');
    shown.className = 'name-shown';
    const u = document.createElement('u');
    u.textContent = p.bad!;
    u.title = 'The name reader stopped here';
    shown.append(name.slice(0, at), u, name.slice(at + p.bad!.length));
    status.append(document.createElement('br'), shown);
  }
  if (p.details) {
    const d = document.createElement('details');
    const s = document.createElement('summary');
    s.textContent = 'Details';
    const t = document.createElement('p');
    t.textContent = p.details;
    d.append(s, t);
    status.append(d);
  }
}
