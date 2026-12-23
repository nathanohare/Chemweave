// Settings ▸ Typing and Proofing: granular spelling and chemistry formatting checks (each rule
// has an independent checkbox and an example in its info tip), auto-formatting as
// words finish, text-tool behavior, symbol replacements, and the personal dictionary.

import { askChoice } from './ask';
import { previewSlot, showDialog } from './dialog-host';
import { infoFromAttrs } from './info-tip';
import {
  DEFAULT_AUTO_CHEM_RULES, DEFAULT_CHEM_CHECK_RULES, DEFAULT_REPLACEMENTS,
  type AutoChemRules, type ChemCheckRules, type IssueKind,
} from '../text/chemtext';
import type { TypingPrefs } from '../text/typing';

export interface TypingExtras {
  enterFinishes: { get(): boolean; set(v: boolean): void };
  supR: { get(): boolean; set(v: boolean): void };
  supRText: { get(): boolean; set(v: boolean): void };
}

export interface TypingDialogOptions {
  get(): TypingPrefs;
  set(v: Partial<TypingPrefs>): void;
  location(): Promise<string>;
  extras?: TypingExtras;
}

const CHEM_CHECK_ITEMS: { key: IssueKind; label: string; example: string; info?: string }[] = [
  { key: 'formula', label: 'Unsubscripted formulas and ion charges', example: '<span class="ty-err-chem">PdCl2</span> → <b>PdCl<sub>2</sub></b> · <span class="ty-err-chem">SO42−</span> → <b>SO<sub>4</sub><sup>2−</sup></b>' },
  { key: 'solvent', label: 'Unformatted deuterated NMR solvents', info: 'The fix writes the d in italic with subscript digits.', example: '<span class="ty-err-chem">DMSO-d6</span> → <b>DMSO-<i>d</i><sub>6</sub></b> · <span class="ty-err-chem">CDCl3</span> → <b>CDCl<sub>3</sub></b>' },
  { key: 'nucleus', label: 'Unsuperscripted isotope numbers before NMR', example: '<span class="ty-err-chem">13C{1H} NMR</span> → <b><sup>13</sup>C{<sup>1</sup>H} NMR</b>' },
  { key: 'unit', label: 'Missing space between number and unit (ACS / IUPAC)', example: '<span class="ty-err-chem">5mL</span> → <b>5 mL</b> · <span class="ty-err-chem">25°C</span> → <b>25 °C</b>' },
  { key: 'range', label: 'Hyphen instead of en dash in number ranges', example: '<span class="ty-err-chem">7.36-7.29</span> → <b>7.36–7.29</b>' },
];

const AUTO_CHEM_ITEMS: { key: keyof AutoChemRules; label: string; example: string }[] = [
  { key: 'formula', label: 'Subscript digits in chemical formulas', example: 'CH2Cl2 → <b>CH<sub>2</sub>Cl<sub>2</sub></b>' },
  { key: 'solvent', label: 'Format deuterated solvents (italic <i>d</i> and subscripts)', example: 'methanol-d4 → <b>methanol-<i>d</i><sub>4</sub></b>' },
  { key: 'nucleus', label: 'Superscript isotope mass numbers before NMR', example: '1H NMR → <b><sup>1</sup>H NMR</b>' },
];

export class TypingDialog {
  private d: HTMLDialogElement;
  private rows: HTMLTableSectionElement;
  private words: HTMLTextAreaElement;
  private spell: HTMLInputElement;
  private chemCheck: HTMLInputElement;
  private checkSubWrap: HTMLElement;
  private checkBoxes = new Map<IssueKind, HTMLInputElement>();
  private chem: HTMLInputElement;
  private autoSubWrap: HTMLElement;
  private autoBoxes = new Map<keyof AutoChemRules, HTMLInputElement>();
  private stereo: HTMLInputElement;
  private numbers: HTMLInputElement;
  private supR: HTMLInputElement | null = null;
  private supRText: HTMLInputElement | null = null;
  private supRTextRow: HTMLElement | null = null;
  private enterSel: HTMLSelectElement | null = null;
  private links: HTMLInputElement;
  private ctrl: HTMLInputElement;

  constructor(private opts: TypingDialogOptions) {
    const d = (this.d = document.createElement('dialog'));
    d.className = 'typing-dialog';
    d.setAttribute('aria-label', 'Typing and Proofing');
    const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    const alt = mac ? 'Option+Enter' : 'Alt+Enter';
    // (the app takes Cmd wherever it takes Ctrl; Ctrl+click on a Mac is a right-click)
    const ctrl = mac ? 'Cmd' : 'Ctrl';
    const hasExtras = !!opts.extras;
    d.innerHTML = `
      <h2>Typing and Proofing</h2>
      <h3 data-sec="proofing" data-info="Flags issues passively while you type across canvases, documents, presentations, spreadsheets, and SI projects. Right-click any underlined text to apply the fix or choose Leave as Written.">Spelling and chemistry formatting check</h3>
      <label class="hk-opt ty-row"><input type="checkbox" data-opt="spell" /><span>Check spelling while typing (English, chemistry, lab, and named-reaction dictionaries)</span><span class="ty-ex" aria-hidden="true"><span class="ty-err-spell">recrystalized</span> → <b>recrystallized</b></span></label>
      <label class="hk-opt ty-row"><input type="checkbox" data-opt="chemCheck" /><span>Check chemistry formatting while typing (blue underline — choose individual rules below)</span></label>
      <div class="ty-subrules" data-group="chemCheck">
        ${CHEM_CHECK_ITEMS.map((it) => `<label class="hk-opt ty-row ty-sub"><input type="checkbox" data-crule="${it.key}" /><span${it.info ? ` data-info="${it.info}"` : ''}>${it.label}</span><span class="ty-ex" aria-hidden="true">${it.example}</span></label>`).join('')}
      </div>

      <h3 data-sec="autoformat" data-info="Applied automatically when a space or punctuation ends a word. Press ${ctrl}+Z immediately after to undo just that formatting.">Auto-format as you type</h3>
      <label class="hk-opt ty-row"><input type="checkbox" data-opt="chem" /><span>Format chemistry automatically when finishing a word</span></label>
      <div class="ty-subrules" data-group="autoChem">
        ${AUTO_CHEM_ITEMS.map((it) => `<label class="hk-opt ty-row ty-sub"><input type="checkbox" data-arule="${it.key}" /><span>${it.label}</span><span class="ty-ex" aria-hidden="true">${it.example}</span></label>`).join('')}
      </div>
      <label class="hk-opt ty-row"><input type="checkbox" data-opt="stereo" /><span data-info="(S)-proline and (2E,4Z)-diene get italic stereodescriptor letters.">Italicize stereodescriptors before chemical names</span><span class="ty-ex" aria-hidden="true">(2E,4Z)-diene → <b>(2<i>E</i>,4<i>Z</i>)-diene</b></span></label>
      <label class="hk-opt ty-row"><input type="checkbox" data-opt="numbers" /><span data-info="(4) and compound 4a get a bold number. Press ${ctrl}+Z immediately after to keep a plain number (such as a list item or equation).">Bold compound numbers as you type</span><span class="ty-ex" aria-hidden="true">ketone (4a) → ketone (<b>4a</b>)</span></label>
      ${hasExtras ? `
      <label class="hk-opt ty-row"><input type="checkbox" data-opt="supR" /><span>Superscript numbers after R-groups in atom labels and chemical formulas</span><span class="ty-ex" aria-hidden="true">CO2R1 → <b>CO<sub>2</sub>R<sup>1</sup></b></span></label>
      <div class="ty-subrules" data-group="supR">
        <label class="hk-opt ty-row ty-sub" data-row="supRText"><input type="checkbox" data-opt="supRText" /><span>Superscript standalone R-group labels in prose and captions as you type</span><span class="ty-ex" aria-hidden="true">"where R1 = Me" → <b>"where R<sup>1</sup> = Me"</b></span></label>
      </div>` : ''}
      <label class="hk-opt ty-row"><input type="checkbox" data-opt="links" /><span data-info="Applied when followed by a space or line break. Press ${ctrl}+Z immediately after to keep plain text.">Convert web addresses, DOIs, and email addresses into links</span><span class="ty-ex" aria-hidden="true">doi:10.1021/…</span></label>
      <label class="hk-opt ty-row"><input type="checkbox" data-opt="ctrl" /><span data-info="As in Word. Off: a plain click follows links in canvases, presentations, and spreadsheets (while typing or in documents, ${ctrl}+click still applies so a click places the cursor).">Use <kbd>${ctrl}+click</kbd> to follow a link</span></label>
      ${hasExtras ? `
      <div class="ty-select-row ty-row" data-sec="text-tool">
        <span data-info="Applies across Canvas, structures in documents and spreadsheets, and slide text boxes. ${ctrl}+Enter always finishes, and Shift+Enter always starts a new line.">Finish typing text from the Text tool with</span>
        <select data-opt="enterFinishes">
          <option value="esc">Esc (Enter starts a new line, as in ChemDraw)</option>
          <option value="enter">Enter (${alt} starts a new line)</option>
        </select>
      </div>` : ''}

      <div class="ty-bottom-cols">
        <div class="ty-col">
          <h3 data-sec="replacements" data-info="When you finish a word with a space or punctuation, text on the left becomes text on the right. A replacement starting with a letter applies only as a whole word (65 oC, not ZnoC).">Replacements as you type</h3>
          <div class="ty-table-wrap"><table class="ty-table"><thead><tr><th>Type</th><th>Becomes</th><th></th></tr></thead><tbody></tbody></table></div>
          <div class="ty-row-buttons"><button type="button" data-act="add">Add a Replacement</button><button type="button" data-act="reset">Use the Standard List</button></div>
        </div>
        <div class="ty-col">
          <h3 data-sec="dictionary" data-info="Words the spelling check accepts and chemistry formatting leaves as written, one per line (Add to Dictionary on an underlined word adds it here).">Personal dictionary</h3>
          <textarea class="ty-words" rows="6" spellcheck="false" placeholder="One word or abbreviation per line" aria-label="Personal dictionary, one word per line"></textarea>
        </div>
      </div>

      <div class="hk-foot">
        <span class="muted small">Saved in <code class="ty-where"></code></span>
        <span class="hk-buttons"><button type="button" data-act="close" class="primary">Close</button></span>
      </div>`;
    // Info tips contain text, so preserve the examples' subscript and superscript notation
    // as Unicode before moving them into the corresponding label's tip.
    const sub: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉' };
    const sup: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '−': '⁻' };
    for (const example of d.querySelectorAll<HTMLElement>('.ty-ex')) {
      for (const part of example.querySelectorAll('sub, sup')) {
        const digits = part.tagName === 'SUB' ? sub : sup;
        part.textContent = [...(part.textContent ?? '')].map((c) => digits[c] ?? c).join('');
      }
      const label = example.previousElementSibling as HTMLElement;
      // A tip is plain text, so an example that only turns bold or italic would read the same on
      // both sides of the arrow: leave it out (the label's tip already says what changes).
      const shown = (example.textContent ?? '').trim().split(' · ').filter((pair) => {
        const [before, after] = pair.split('→');
        return after === undefined || before.trim() !== after.trim();
      });
      const text = shown.length ? `${shown.length > 1 ? 'Examples' : 'Example'}: ${shown.join(' · ')}` : '';
      label.dataset.info = [label.dataset.info, text].filter(Boolean).join(' ');
      example.remove();
    }
    infoFromAttrs(d);
    this.rows = d.querySelector('tbody')!;
    this.words = d.querySelector('.ty-words')!;
    this.spell = d.querySelector('input[data-opt=spell]')!;
    this.chemCheck = d.querySelector('input[data-opt=chemCheck]')!;
    this.checkSubWrap = d.querySelector('[data-group=chemCheck]')!;
    for (const it of CHEM_CHECK_ITEMS) this.checkBoxes.set(it.key, d.querySelector(`input[data-crule="${it.key}"]`)!);
    this.chem = d.querySelector('input[data-opt=chem]')!;
    this.autoSubWrap = d.querySelector('[data-group=autoChem]')!;
    for (const it of AUTO_CHEM_ITEMS) this.autoBoxes.set(it.key, d.querySelector(`input[data-arule="${it.key}"]`)!);
    this.stereo = d.querySelector('input[data-opt=stereo]')!;
    this.numbers = d.querySelector('input[data-opt=numbers]')!;
    this.links = d.querySelector('input[data-opt=links]')!;
    this.ctrl = d.querySelector('input[data-opt=ctrl]')!;
    if (opts.extras) {
      this.supR = d.querySelector('input[data-opt=supR]');
      this.supRText = d.querySelector('input[data-opt=supRText]');
      this.supRTextRow = d.querySelector('[data-group=supR]');
      this.enterSel = d.querySelector('select[data-opt=enterFinishes]');
      this.supR?.addEventListener('change', () => {
        opts.extras!.supR.set(this.supR!.checked);
        this.syncSubgroups();
      });
      this.supRText?.addEventListener('change', () => opts.extras!.supRText.set(this.supRText!.checked));
      this.enterSel?.addEventListener('change', () => opts.extras!.enterFinishes.set(this.enterSel!.value === 'enter'));
    }

    this.spell.addEventListener('change', () => { opts.set({ spelling: this.spell.checked }); this.renderPreview(); });
    this.chemCheck.addEventListener('change', () => {
      opts.set({ chemCheck: this.chemCheck.checked });
      this.syncSubgroups();
      this.renderPreview();
    });
    for (const [k, box] of this.checkBoxes) {
      box.addEventListener('change', () => {
        const cur: ChemCheckRules = { ...DEFAULT_CHEM_CHECK_RULES, ...(opts.get().chemCheckRules ?? {}) };
        cur[k] = box.checked;
        opts.set({ chemCheckRules: cur });
        this.renderPreview();
      });
    }
    this.chem.addEventListener('change', () => {
      opts.set({ chemistry: this.chem.checked });
      this.syncSubgroups();
    });
    for (const [k, box] of this.autoBoxes) {
      box.addEventListener('change', () => {
        const cur: AutoChemRules = { ...DEFAULT_AUTO_CHEM_RULES, ...(opts.get().autoChemRules ?? {}) };
        cur[k] = box.checked;
        opts.set({ autoChemRules: cur });
      });
    }
    this.links.addEventListener('change', () => opts.set({ links: this.links.checked }));
    this.ctrl.addEventListener('change', () => opts.set({ linkCtrlClick: this.ctrl.checked }));
    this.stereo.addEventListener('change', () => opts.set({ stereoItalic: this.stereo.checked }));
    this.numbers.addEventListener('change', () => opts.set({ boldNumbers: this.numbers.checked }));
    this.words.addEventListener('input', () => opts.set({ dictionary: this.words.value.split(/\r?\n/).map((w) => w.trim()).filter(Boolean) }));
    d.querySelector('[data-act=add]')!.addEventListener('click', () => { this.addRow('', ''); (this.rows.lastElementChild?.querySelector('input') as HTMLInputElement | null)?.focus(); });
    d.querySelector('[data-act=reset]')!.addEventListener('click', () => void this.useStandard());
    d.querySelector('[data-act=close]')!.addEventListener('click', () => d.close());
    // keys typed here are for the window, not the drawing
    d.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
    document.body.appendChild(d);
  }

  private syncSubgroups(): void {
    const checkOn = this.chemCheck.checked;
    this.checkSubWrap.classList.toggle('ty-dim', !checkOn);
    for (const box of this.checkBoxes.values()) box.disabled = !checkOn;
    const autoOn = this.chem.checked;
    this.autoSubWrap.classList.toggle('ty-dim', !autoOn);
    for (const box of this.autoBoxes.values()) box.disabled = !autoOn;
    if (this.supR && this.supRText && this.supRTextRow) {
      const rOn = this.supR.checked;
      this.supRTextRow.classList.toggle('ty-dim', !rOn);
      this.supRText.disabled = !rOn;
    }
  }

  private renderPreview(): void {
    const slot = previewSlot('Proofing preview');
    if (!slot) return;
    const spellCls = this.spell.checked ? 'ty-err-spell' : '';
    const ruleCls = (k: IssueKind) => (this.chemCheck.checked && (this.checkBoxes.get(k)?.checked ?? true) ? 'ty-err-chem' : '');
    const pdToken = ['PdCl', '2'].join('');
    const dmsoToken = ['DMSO-d', '6'].join('');
    const hToken = ['1', 'H'].join('');
    const activeCount = this.chemCheck.checked ? [...this.checkBoxes.values()].filter((b) => b.checked).length : 0;
    const wrap = document.createElement('div');
    wrap.className = 'ty-preview-card';
    wrap.innerHTML = `<div class="ty-sample-paper">`
      + `To a <span class="${spellCls}">stirrd</span> solution of aryl bromide (1.0 equiv) and `
      + `<span class="${ruleCls('formula')}">${pdToken}</span> (5 mol %) in `
      + `<span class="${ruleCls('unit')}">4mL</span> of THF at <span class="${ruleCls('unit')}">80°C</span>, `
      + `the product was isolated in <span class="${ruleCls('range')}">82-86</span>% yield. `
      + `<span class="${ruleCls('nucleus')}">${hToken}</span> NMR (400 MHz, <span class="${ruleCls('solvent')}">${dmsoToken}</span>): `
      + `δ <span class="${ruleCls('range')}">7.42-7.35</span> (m, 4H).`
      + `</div>`
      + `<div class="ty-preview-legend muted small">`
      + `<div><span class="ty-err-spell">Red underline</span>: spelling (${this.spell.checked ? 'on' : 'off'})</div>`
      + `<div><span class="ty-err-chem">Blue underline</span>: chemistry formatting (${activeCount} of 5 rules active)</div>`
      + `</div>`;
    slot.replaceChildren(wrap);
  }

  open(): void {
    const v = this.opts.get();
    this.spell.checked = v.spelling;
    this.chemCheck.checked = v.chemCheck ?? v.spelling ?? true;
    const cr = { ...DEFAULT_CHEM_CHECK_RULES, ...(v.chemCheckRules ?? {}) };
    for (const [k, box] of this.checkBoxes) box.checked = cr[k];
    this.chem.checked = v.chemistry;
    const ar = { ...DEFAULT_AUTO_CHEM_RULES, ...(v.autoChemRules ?? {}) };
    for (const [k, box] of this.autoBoxes) box.checked = ar[k];
    this.stereo.checked = v.stereoItalic;
    this.numbers.checked = v.boldNumbers;
    this.links.checked = v.links;
    this.ctrl.checked = v.linkCtrlClick;
    if (this.opts.extras) {
      if (this.supR) this.supR.checked = this.opts.extras.supR.get();
      if (this.supRText) this.supRText.checked = this.opts.extras.supRText.get();
      if (this.enterSel) this.enterSel.value = this.opts.extras.enterFinishes.get() ? 'enter' : 'esc';
    }
    this.syncSubgroups();
    this.fill(v.replacements);
    this.words.value = v.dictionary.join('\n');
    void this.opts.location().then((w) => { this.d.querySelector('.ty-where')!.textContent = w; });
    showDialog(this.d);
    this.renderPreview();
  }

  /** Use the Standard List: asks first when that would replace custom replacements (nothing here undoes it). */
  private async useStandard(): Promise<void> {
    const mine = this.opts.get().replacements;
    const same = mine.length === DEFAULT_REPLACEMENTS.length && mine.every(([a, b], i) => a === DEFAULT_REPLACEMENTS[i][0] && b === DEFAULT_REPLACEMENTS[i][1]);
    if (!same) {
      const pick = await askChoice('Use the Standard List?', 'The standard list replaces your custom replacements here. This cannot be undone.',
        [{ value: 'keep', label: 'Cancel' }, { value: 'use', label: 'Use the Standard List', primary: true }], 'keep');
      if (pick !== 'use') return;
    }
    this.fill(DEFAULT_REPLACEMENTS);
    this.saveRows();
  }

  private fill(list: readonly [string, string][]): void {
    this.rows.textContent = '';
    for (const [a, b] of list) this.addRow(a, b);
  }

  private addRow(from: string, to: string): void {
    const tr = document.createElement('tr');
    const cell = (value: string, label: string) => {
      const td = document.createElement('td');
      const input = document.createElement('input');
      input.value = value;
      input.setAttribute('aria-label', label);
      input.spellcheck = false;
      input.addEventListener('input', () => this.saveRows());
      td.appendChild(input);
      tr.appendChild(td);
    };
    cell(from, 'Type');
    cell(to, 'Becomes');
    const td = document.createElement('td');
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'hk-add';
    del.textContent = '×';
    del.title = 'Remove this replacement';
    del.setAttribute('aria-label', `Remove ${from || 'this replacement'}`);
    del.addEventListener('click', () => {
      // (the focus goes to the next row's ×, else the one before, else Add: not off the window)
      const near = tr.nextElementSibling ?? tr.previousElementSibling;
      tr.remove();
      (near?.querySelector<HTMLElement>('button') ?? this.d.querySelector<HTMLElement>('[data-act=add]'))?.focus();
      this.saveRows();
    });
    td.appendChild(del);
    tr.appendChild(td);
    this.rows.appendChild(tr);
  }

  private saveRows(): void {
    const list: [string, string][] = [];
    for (const tr of this.rows.rows) {
      const [a, b] = [...tr.querySelectorAll('input')].map((i) => i.value);
      if (a) list.push([a, b]);
    }
    this.opts.set({ replacements: list });
  }
}
