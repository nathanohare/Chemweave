// File > Drawing Style…: pick a journal's style or one of your own, change any number, save it
// as your own, make it the style new tabs of this kind start with, and say what happens to the
// structures already drawn (redrawn in the new style, or left as they look now).

import { previewSlot, showDialog } from './dialog-host';
import { clampSchemeDistance, SCHEME_LIMITS, type DocStyle, type SchemeDistance, type StyleScheme, type TiedLook } from '../style';
import { Doc } from '../model';
import { cleanTiedLook, fullLook, USUAL } from '../editor/tied-look';
import { colourButton } from './colour-picker';
import { addInfo, dialogTitle, infoIcon, withInfo } from './info-tip';
import { schemePrefs, spacing } from '../chem/scheme-layout';
import { SINGLE } from '../text/layout';
import { keepInRange, stepButtons } from './num-range';
import { FONT_GROUPS } from '../fonts';
import { STYLE_ARROW_LIMITS, STYLE_LIMITS, STYLE_PRESETS, presetLike, presetNamed, sameLook, scaleStyle, withinFields, withinRange, type RestyleHow, type StyleNumKey } from '../drawing-styles';

export interface StyleChoice {
  style: DocStyle;
  how: RestyleHow;
  /** Use this style for new tabs of this kind. */
  forNew: boolean;
  /** Your own styles after any saved or deleted here. */
  own: DocStyle[];
}

export interface StyleDialogOptions {
  current: DocStyle;
  own: DocStyle[];
  /** "drawings", "slide decks"… for the "Use for new …" box. */
  kindPlural: string;
  /** Where the structures are: "this drawing", "every slide"… */
  where: string;
  /** This style is already the one new tabs of this kind use. */
  isDefault: boolean;
  /** There are structures already, so ask what happens to them. */
  hasStructures: boolean;
  /** A sample drawing in the style shown, beside the settings (drawn again as they change). */
  /** `focus` names the box being hovered or typed in (textGap, headLength…), for the preview to show what it sets. */
  preview?: (st: DocStyle, focus?: string) => Node;
  /** No "Use this style for new …" box (a style kept in a file of its own, such as an SI project's). */
  noForNew?: boolean;
  /** A note under the settings (what the style is used for). */
  note?: string;
  /**
   * Custom styles, with the one just saved: called as soon as Save is clicked, so the style is kept
   * even if the window is then cancelled (the window says it is saved).
   */
  saveOwn?: (own: DocStyle[]) => void;
  /** Open the app-wide Schemes and Reactions page from the scheme-overrides disclosure. */
  onOpenSchemes?: () => void;
}


type NumKey = StyleNumKey;
const LIMITS = STYLE_LIMITS;
const ARROW_LIMITS = STYLE_ARROW_LIMITS;
const RATIO_LIMITS = [0.2, 3] as const;
const within = withinRange;
const fmtFont = (v: number) => String(+v.toFixed(1));

const NUMS: [NumKey, string, string, number][] = [
  ['bondLength', 'Bond length', 'pt', 0.2],
  ['lineWidth', 'Line width', 'pt', 0.05],
  ['boldWidth', 'Bold width', 'pt', 0.1],
  ['marginWidth', 'Margin width', 'pt', 0.1],
  ['hashSpacing', 'Hash spacing', 'pt', 0.1],
  ['bondSpacing', 'Double bond spacing', '% of bond length', 0.5],
];

const SCHEME_STEPS: Record<SchemeDistance, number> = {
  textGap: 0.2,
  textGapBelow: 0.2,
  resultsGap: 0.2,
  resultsMin: 0.5,
  lead: 0.5,
  headGap: 0.5,
  structGap: 0.5,
  plusGap: 0.5,
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

/** Show the window; resolves with what was chosen, or null when cancelled. */
export function editDrawingStyle(o: StyleDialogOptions): Promise<StyleChoice | null> {
  return new Promise((resolve) => {
    let own = o.own.map((s) => ({ ...s }));
    // your own styles as kept so far: what Save added, but not a Delete that Apply has not made final
    let kept = o.own.map((s) => ({ ...s }));
    const d = el('dialog', { className: 'master-dialog style-dialog' });
    const form = el('form');
    form.noValidate = true;
    d.append(form);
    form.append(
      el('h2', { textContent: 'Drawing Style' }),
    );

    const grid = el('div', { className: 'md-grid' });
    form.append(grid);
    const rowIn = (parent: HTMLElement, label: string, ...els: (HTMLElement | string)[]) => {
      const l = el('label', { className: 'md-row' }, el('span', { textContent: label }), el('span', { className: 'md-controls' }, ...els));
      parent.append(l);
      return l;
    };
    const row = (label: string, ...els: (HTMLElement | string)[]) => rowIn(grid, label, ...els);

    // which style
    const pick = el('select');
    grid.append(el('h3', { textContent: 'Style' }));
    row('Start from', pick);

    // its numbers
    grid.append(el('h3', { textContent: 'Structures' }));
    const inputs = new Map<NumKey, HTMLInputElement>();
    let keepWhole!: HTMLInputElement;
    const cmNote = new Map<NumKey, HTMLSpanElement>();
    for (const [k, label, unit, step] of NUMS) {
      const shortUnit = unit === 'pt' ? 'pt' : unit === '°' ? '°' : '%';
      const i = el('input', { type: 'number', className: 'md-num' });
      keepInRange(i, ...LIMITS[k], shortUnit, step);
      // (which drawn distance it sets, for the preview's magnifier)
      i.dataset.span = k;
      const u = el('span', { className: 'muted', textContent: unit });
      inputs.set(k, i);
      cmNote.set(k, u);
      row(label, i, stepButtons(i, step, ...LIMITS[k], shortUnit), u);
      if (k === 'bondLength') {
        const keep = el('input', { type: 'checkbox', checked: true });
        keepWhole = keep;
        row('', keep, el('span', { className: 'muted', textContent: 'Scale line widths and font sizes proportionally with bond length' }));
      }
    }
    const labelFont = fontSelect(), labelSize = el('input', { type: 'number', className: 'md-num' });
    keepInRange(labelSize, ...LIMITS.labelSize, 'pt', 0.5);
    const labelSizeSteps = stepButtons(labelSize, 0.5, ...LIMITS.labelSize, 'pt');
    row('Atom labels', labelFont, labelSize, labelSizeSteps, el('span', { className: 'muted', textContent: 'pt' }));

    type RatioCtl = {
      on: HTMLInputElement;
      ratio: HTMLInputElement;
      steps: HTMLElement;
      sync: (emit?: boolean) => void;
      load: (saved: number | undefined) => void;
      readRatio: () => number | undefined;
    };
    const allRatios: RatioCtl[] = [];
    const setStepBtnsDisabled = (wrap: HTMLElement, dis: boolean) => {
      for (const b of wrap.querySelectorAll('button')) b.disabled = dis;
    };
    const makeRatioCtl = (targetSize: HTMLInputElement, targetSteps: HTMLElement, label: string, defaultRatio = 0.8): RatioCtl => {
      const on = el('input', { type: 'checkbox' });
      on.setAttribute('aria-label', `${label}: set font size relative to atom labels`);
      const ratio = el('input', { type: 'number', className: 'md-num md-ratio', placeholder: String(defaultRatio) });
      ratio.setAttribute('aria-label', `${label} font size ratio relative to atom labels`);
      keepInRange(ratio, ...RATIO_LIMITS, '×', 0.05);
      const steps = stepButtons(ratio, 0.05, ...RATIO_LIMITS, '×');
      const curLbl = () => parseFloat(labelSize.value) || shown.labelSize || 10;
      const sync = (emit = false) => {
        const active = on.checked;
        ratio.disabled = !active;
        setStepBtnsDisabled(steps, !active);
        targetSize.disabled = active;
        setStepBtnsDisabled(targetSteps, active);
        if (active) {
          let r = parseFloat(ratio.value);
          if (!Number.isFinite(r) || r <= 0) { r = defaultRatio; ratio.value = String(r); }
          else r = within(RATIO_LIMITS, r);
          const sz = within(LIMITS.captionSize, Math.round(curLbl() * r * 10) / 10);
          targetSize.value = fmtFont(sz);
          if (emit) targetSize.dispatchEvent(new Event('input', { bubbles: true }));
        }
      };
      on.addEventListener('change', () => {
        if (on.checked && ratio.value.trim() === '') {
          const lbl = curLbl(), curSz = parseFloat(targetSize.value);
          ratio.value = Number.isFinite(curSz) && curSz > 0 && Math.abs(curSz - lbl) > 1e-6
            ? String(within(RATIO_LIMITS, Math.round((curSz / lbl) * 1000) / 1000))
            : String(defaultRatio);
        }
        sync(true);
      });
      ratio.addEventListener('input', () => { if (on.checked) sync(true); });
      ratio.addEventListener('change', () => { if (on.checked) sync(true); });
      const ctl: RatioCtl = {
        on,
        ratio,
        steps,
        sync,
        load: (saved) => {
          on.checked = saved !== undefined;
          ratio.value = saved !== undefined ? String(+saved.toFixed(3)) : '';
          sync(false);
        },
        readRatio: () => {
          if (!on.checked) return undefined;
          const r = parseFloat(ratio.value);
          return Number.isFinite(r) && r > 0 ? within(RATIO_LIMITS, Math.round(r * 1000) / 1000) : defaultRatio;
        },
      };
      allRatios.push(ctl);
      return ctl;
    };

    const captionFont = fontSelect(), captionSize = el('input', { type: 'number', className: 'md-num' });
    keepInRange(captionSize, ...LIMITS.captionSize, 'pt', 0.5);
    const captionSizeSteps = stepButtons(captionSize, 0.5, ...LIMITS.captionSize, 'pt');
    row('Captions', captionFont, captionSize, captionSizeSteps, el('span', { className: 'muted', textContent: 'pt' }));
    const capRatio = makeRatioCtl(captionSize, captionSizeSteps, 'Captions', 0.8);
    row('', capRatio.on, el('span', { className: 'muted', textContent: 'Relative to atom label size:' }), capRatio.ratio, capRatio.steps, el('span', { className: 'muted', textContent: '×' }));
    inputs.set('labelSize', labelSize);
    inputs.set('captionSize', captionSize);

    // reagents and conditions over and under reaction arrows
    const arrowFont = fontSelect(), arrowSize = el('input', { type: 'number', className: 'md-num' });
    arrowFont.prepend(new Option('Same as captions', ''));
    arrowSize.title = 'Leave blank for the captions\' size';
    keepInRange(arrowSize, ...LIMITS.captionSize, 'pt', 0.5);
    const arrowSizeSteps = stepButtons(arrowSize, 0.5, ...LIMITS.captionSize, 'pt');
    grid.append(el('h3', { textContent: 'Reaction arrows' }));
    row('Text above and below arrows', arrowFont, arrowSize, arrowSizeSteps, el('span', { className: 'muted', textContent: 'pt' }));
    const arrowRatio = makeRatioCtl(arrowSize, arrowSizeSteps, 'Text above and below arrows', 0.8);
    row('', arrowRatio.on, el('span', { className: 'muted', textContent: 'Relative to atom label size:' }), arrowRatio.ratio, arrowRatio.steps, el('span', { className: 'muted', textContent: '×' }));
    const showArrowSize = () => { arrowSize.placeholder = captionSize.value; };
    captionSize.addEventListener('input', showArrowSize);
    // reaction arrows: their own line width and head, apart from the bonds' (blank: the usual)
    const arrowNum = (title: string, range: readonly [number, number], step: number) => {
      const i = el('input', { type: 'number', className: 'md-num' });
      i.title = title;
      keepInRange(i, range[0], range[1], 'pt', step);
      return i;
    };
    const schemeNum = (k: SchemeDistance) => arrowNum('Leave blank to use Schemes and Reactions default (scales with bond length)', [0, SCHEME_LIMITS[k]], SCHEME_STEPS[k]);
    const arrowWidth = arrowNum('Leave blank for the bonds\' line width', ARROW_LIMITS.arrowWidth, 0.05);
    const headLength = arrowNum('Leave blank for ten line widths', ARROW_LIMITS.arrowHeadLength, 0.2);
    const headWidth = arrowNum('Leave blank for 2.5 line widths each side', ARROW_LIMITS.arrowHeadWidth, 0.2);
    // (each box names the distance it sets, for the preview's magnifier)
    arrowWidth.dataset.span = 'arrowWidth'; headLength.dataset.span = 'headLength'; headWidth.dataset.span = 'headWidth';
    row('Arrow line width', arrowWidth, stepButtons(arrowWidth, 0.05, ...ARROW_LIMITS.arrowWidth, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    row('Arrowhead length', headLength, stepButtons(headLength, 0.2, ...ARROW_LIMITS.arrowHeadLength, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    row('Arrowhead width', headWidth, stepButtons(headWidth, 0.2, ...ARROW_LIMITS.arrowHeadWidth, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));

    // Scheme spacing overrides for this specific style (collapsed by default unless the style overrides them,
    // eliminating visual duplication with the app-wide Schemes and Reactions page).
    const schemeDetails = el('details', { className: 'style-scheme-overrides' });
    if ((o.current.scheme && Object.keys(o.current.scheme).length > 0) || o.current.resultsTextFont !== undefined || o.current.resultsTextSize !== undefined) {
      schemeDetails.open = true;
    }
    const schemeSummary = withInfo(el('summary', {}, 'Scheme spacing overrides for this style '), 'A box left blank uses the Schemes and Reactions default.');
    const scGrid = el('div', { className: 'md-grid style-scheme-grid' });
    schemeDetails.append(schemeSummary, scGrid);
    if (o.onOpenSchemes) {
      const openSchemesBtn = el('button', { type: 'button', className: 'style-open-schemes', textContent: 'Open Schemes and Reactions…' });
      openSchemesBtn.addEventListener('click', () => o.onOpenSchemes!());
      scGrid.append(el('div', { className: 'style-scheme-bar' }, openSchemesBtn));
    }
    grid.append(schemeDetails);
    const sRow = (label: string, ...els: (HTMLElement | string)[]) => rowIn(scGrid, label, ...els);

    const align = el('select'), alignBelow = el('select');
    alignBelow.append(new Option('Same as above', ''));
    for (const [v, t] of [['center', 'Centered'], ['left', 'Left'], ['right', 'Right']]) { align.append(new Option(t, v)); alignBelow.append(new Option(t, v)); }
    sRow('Text alignment above', align);
    const textGap = schemeNum('textGap');
    textGap.dataset.span = 'textGap';
    sRow('Gap between arrow and text above', textGap, stepButtons(textGap, 0.2, 0, SCHEME_LIMITS.textGap, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    sRow('Text alignment below', alignBelow);
    const textGapBelow = schemeNum('textGapBelow');
    textGapBelow.title = 'Leave blank for the same gap as above. From 0 to 30 pt';
    textGapBelow.dataset.span = 'textGapBelow';
    sRow('Gap between arrow and text below', textGapBelow, stepButtons(textGapBelow, 0.2, 0, SCHEME_LIMITS.textGapBelow, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    // the Results line under the text below (yield, ee, dr): its own look, alignment and gap
    const resultsFont = fontSelect(), resultsSize = el('input', { type: 'number', className: 'md-num' });
    resultsFont.prepend(new Option('Same as arrow text', ''));
    resultsSize.title = 'Leave blank for the size of the text above and below arrows';
    keepInRange(resultsSize, ...LIMITS.captionSize, 'pt', 0.5);
    sRow('Results under arrows', resultsFont, resultsSize, stepButtons(resultsSize, 0.5, ...LIMITS.captionSize, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    const alignResults = el('select');
    alignResults.append(new Option('Same as below', ''));
    for (const [v, t] of [['center', 'Centered'], ['left', 'Left'], ['right', 'Right']]) alignResults.append(new Option(t, v));
    sRow('Results alignment', alignResults);
    const resultsGap = schemeNum('resultsGap');
    resultsGap.dataset.span = 'resultsGap';
    sRow('Gap between text below and Results', resultsGap, stepButtons(resultsGap, 0.2, 0, SCHEME_LIMITS.resultsGap, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    const resultsMin = schemeNum('resultsMin');
    resultsMin.title = 'Leave blank for one line of the text below the arrow. From 0 to 50 pt';
    sRow('Minimum gap between arrow and Results', resultsMin, stepButtons(resultsMin, 0.5, 0, SCHEME_LIMITS.resultsMin, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    const listLeft = el('input', { type: 'checkbox' });
    sRow('', listLeft, el('span', { className: 'muted', textContent: 'Left-align a numbered list of steps (1. n-BuLi; 2. PhCHO)' }));
    const fit = el('input', { type: 'checkbox' });
    sRow('', fit, el('span', { className: 'muted', textContent: 'Fit the arrow to its text (moves the products)' }));
    const lead = schemeNum('lead'), headGap = schemeNum('headGap');
    lead.dataset.span = 'lead'; headGap.dataset.span = 'headGap';
    const beyondLead = sRow('Arrow lead before text', lead, stepButtons(lead, 0.5, 0, SCHEME_LIMITS.lead, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    const beyondHead = sRow('Space between text and arrowhead', headGap, stepButtons(headGap, 0.5, 0, SCHEME_LIMITS.headGap, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    const structGap = schemeNum('structGap'), plusGap = schemeNum('plusGap');
    structGap.dataset.span = 'structGap'; plusGap.dataset.span = 'plusGap';
    sRow('Gap to the structures', structGap, stepButtons(structGap, 0.5, 0, SCHEME_LIMITS.structGap, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    sRow('Space either side of +', plusGap, stepButtons(plusGap, 0.5, 0, SCHEME_LIMITS.plusGap, 'pt'), el('span', { className: 'muted', textContent: 'pt' }));
    const showScheme = () => {
      // blank: the app's scheme settings, most of them growing with the bond length
      const sp = spacing(parseFloat(inputs.get('bondLength')!.value) || shown.bondLength);
      const auto = (v: number) => String(Math.round(v * 10) / 10);
      textGap.placeholder = auto(sp.conditions); textGapBelow.placeholder = textGap.value || auto(sp.conditions); resultsGap.placeholder = auto(sp.results);
      resultsMin.placeholder = auto((parseFloat(arrowSize.value) || parseFloat(arrowSize.placeholder) || shown.captionSize) * SINGLE);
      resultsSize.placeholder = arrowSize.value || arrowSize.placeholder; lead.placeholder = auto(sp.lead); headGap.placeholder = auto(sp.headGap);
      structGap.placeholder = auto(sp.gap); plusGap.placeholder = auto(sp.plus);
      beyondLead.style.opacity = fit.checked ? '' : '0.5';
      beyondHead.style.opacity = fit.checked ? '' : '0.5';
    };
    fit.addEventListener('change', showScheme);
    // (after showArrowSize above, whose size a blank Results box follows)
    for (const i of [textGap, captionSize, arrowSize]) i.addEventListener('input', showScheme);
    inputs.get('bondLength')!.addEventListener('input', showScheme);
    const showArrowLook = () => {
      const lw = parseFloat(arrowWidth.value) > 0 ? parseFloat(arrowWidth.value) : parseFloat(inputs.get('lineWidth')!.value);
      arrowWidth.placeholder = inputs.get('lineWidth')!.value;
      headLength.placeholder = lw > 0 ? String(+(lw * 10).toFixed(2)) : '';
      headWidth.placeholder = lw > 0 ? String(+(lw * 2.5).toFixed(2)) : '';
    };
    for (const i of [arrowWidth, inputs.get('lineWidth')!]) i.addEventListener('input', showArrowLook);

    // ID labels and linked captions: each kind's look and place, side by side (blank: the
    // captions' font and size, or the usual gap of 30% of a bond length)
    const tiedHead = el('h3', { textContent: 'ID labels and captions' });
    tiedHead.append(infoIcon('ID labels: compound numbers from Add ID Label and Number Compounds, and text that reads as an ID when you link it to a structure. Linked captions: names, CAS numbers, descriptors and other text linked to a structure. Linking text gives it this look and place.'));
    const tiedGrid = el('div', { className: 'md-tied' });
    grid.append(tiedHead, tiedGrid);
    tiedGrid.append(el('span'), el('span', { className: 'md-tied-hd', textContent: 'ID labels' }), el('span', { className: 'md-tied-hd', textContent: 'Linked captions' }));
    type TiedCtl = { font: HTMLSelectElement; size: HTMLInputElement; sizeSteps: HTMLElement; ratioCtl: RatioCtl; b: HTMLButtonElement; i: HTMLButtonElement; u: HTMLButtonElement; color: HTMLSpanElement; colorValue?: string; side: HTMLSelectElement; align: HTMLSelectElement; gap: HTMLInputElement };
    const toggle = (html: string, title: string) => {
      const b = el('button', { type: 'button', className: 'md-toggle', innerHTML: html, title });
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); b.dispatchEvent(new Event('input', { bubbles: true })); });
      return b;
    };
    const tiedCtl = (roleLabel: string): TiedCtl => {
      const font = fontSelect();
      font.prepend(new Option('Same as captions', ''));
      const size = el('input', { type: 'number', className: 'md-num' });
      size.title = 'Leave blank for the captions\' size';
      keepInRange(size, ...LIMITS.captionSize, 'pt', 0.5);
      const sizeSteps = stepButtons(size, 0.5, ...LIMITS.captionSize, 'pt');
      const ratioCtl = makeRatioCtl(size, sizeSteps, roleLabel, 0.8);
      const side = el('select'), align = el('select');
      for (const [v, t] of [['below', 'Below'], ['above', 'Above'], ['left', 'Left'], ['right', 'Right']]) side.append(new Option(t, v));
      for (const [v, t] of [['center', 'Centered'], ['left', 'Left edges lined up'], ['right', 'Right edges lined up']]) align.append(new Option(t, v));
      align.title = 'Above or below the structure: centered under it, or lined up with its left or right edge';
      const gap = el('input', { type: 'number', className: 'md-num' });
      gap.title = 'Leave blank for 30% of the bond length. From 0 to 100 pt';
      keepInRange(gap, 0, 100, 'pt', 0.2);
      side.addEventListener('change', () => { align.disabled = side.value === 'left' || side.value === 'right'; });
      return { font, size, sizeSteps, ratioCtl, b: toggle('<b>B</b>', 'Bold'), i: toggle('<i>I</i>', 'Italic'), u: toggle('<u>U</u>', 'Underline'), color: el('span'), side, align, gap };
    };
    const idCtl = tiedCtl('ID labels'), capCtl = tiedCtl('Linked captions');
    const pair = (...k: (HTMLElement | string)[]) => el('span', { className: 'md-controls' }, ...k);
    const tiedRow = (label: string, f: (c: TiedCtl) => HTMLElement) => tiedGrid.append(el('span', { textContent: label }), f(idCtl), f(capCtl));
    tiedRow('Font', (c) => c.font);
    tiedRow('Size', (c) => pair(c.size, c.sizeSteps, el('span', { className: 'muted', textContent: 'pt' })));
    tiedRow('Relative to atom labels', (c) => pair(c.ratioCtl.on, c.ratioCtl.ratio, c.ratioCtl.steps, el('span', { className: 'muted', textContent: '×' })));
    tiedRow('Style', (c) => pair(el('span', { className: 'md-toggles' }, c.b, c.i, c.u), c.color));
    tiedRow('Position', (c) => c.side);
    tiedRow('Alignment', (c) => c.align);
    tiedRow('Gap to the structure', (c) => pair(c.gap, stepButtons(c.gap, 0.2, 0, 100, 'pt'), el('span', { className: 'muted', textContent: 'pt' })));
    const syncDependentRatios = () => {
      for (const rc of allRatios) if (rc.on.checked) rc.sync(false);
      showArrowSize();
      showTiedHints();
      showScheme();
    };
    labelSize.addEventListener('input', syncDependentRatios);
    labelSize.addEventListener('change', syncDependentRatios);
    const showColor = (c: TiedCtl) => {
      // (the color is in no field: the settings window reads it here to see that it changed)
      c.color.dataset.state = c.colorValue ?? '';
      c.color.replaceChildren(colourButton(new Doc(), c.colorValue, (v) => { c.colorValue = v && v.toLowerCase() !== '#000000' ? v.toLowerCase() : undefined; showColor(c); c.color.dispatchEvent(new Event('input', { bubbles: true })); }, { autoLabel: 'Automatic', autoSwatch: '#000000' }));
    };
    const showTiedHints = () => {
      const bl = parseFloat(inputs.get('bondLength')!.value) || shown.bondLength;
      for (const c of [idCtl, capCtl]) { c.size.placeholder = captionSize.value; c.gap.placeholder = String(Math.round(bl * 0.3 * 10) / 10); }
    };
    captionSize.addEventListener('input', showTiedHints);
    inputs.get('bondLength')!.addEventListener('input', showTiedHints);
    const fillTied = (c: TiedCtl, st: DocStyle, role: 'label' | 'caption') => {
      const look = fullLook(st, role), own = (role === 'label' ? st.idLook : st.tiedLook) ?? {};
      if (own.font) pickFont(c.font, own.font); else c.font.value = '';
      c.size.value = own.size !== undefined ? fmtFont(own.size) : '';
      c.ratioCtl.load(own.sizeRatio);
      c.b.setAttribute('aria-pressed', String(look.bold));
      c.i.setAttribute('aria-pressed', String(look.italic));
      c.u.setAttribute('aria-pressed', String(look.underline));
      c.colorValue = own.color;
      showColor(c);
      c.side.value = look.side;
      c.align.value = look.align;
      c.align.disabled = look.side === 'left' || look.side === 'right';
      c.gap.value = own.gap !== undefined ? String(+own.gap.toFixed(3)) : '';
    };
    const readTied = (c: TiedCtl, st: DocStyle, role: 'label' | 'caption'): TiedLook | undefined => {
      const u = USUAL[role], out: TiedLook = {};
      const f = c.font.value.trim();
      if (f && f !== st.captionFont) out.font = f;
      const sr = c.ratioCtl.readRatio();
      if (sr !== undefined) {
        out.sizeRatio = sr;
        out.size = within(LIMITS.captionSize, Math.round(st.labelSize * sr * 10) / 10);
      } else {
        const size = parseFloat(c.size.value);
        if (Number.isFinite(size) && size > 0 && Math.abs(size - st.captionSize) > 1e-6) out.size = within(LIMITS.captionSize, Math.round(size * 10) / 10);
      }
      for (const [k, b] of [['bold', c.b], ['italic', c.i], ['underline', c.u]] as const) { const on = b.getAttribute('aria-pressed') === 'true'; if (on !== u[k]) out[k] = on; }
      if (c.colorValue) out.color = c.colorValue;
      if (c.side.value !== u.side) out.side = c.side.value as TiedLook['side'];
      if (c.align.value !== u.align) out.align = c.align.value as TiedLook['align'];
      const gap = c.gap.value.trim() === '' ? NaN : parseFloat(c.gap.value);
      if (Number.isFinite(gap)) out.gap = Math.min(100, Math.max(0, gap));
      return cleanTiedLook(out);
    };

    // your own
    grid.append(el('h3', { textContent: 'Custom styles' }));
    const name = el('input', { type: 'text', placeholder: 'e.g. My group meeting style' });
    const save = el('button', { type: 'button', textContent: 'Save', title: 'Save as a custom style under this name, available in every mode' });
    const del = el('button', { type: 'button', textContent: 'Delete', title: 'Delete this custom style' });
    row('Name', name, save, del);
    const said = el('p', { className: 'muted', textContent: '' });
    grid.append(said);

    // what happens
    const applying = el('h3', { textContent: 'When you apply it' });
    if (o.hasStructures || !o.noForNew) grid.append(applying);
    const redraw = el('input', { type: 'radio', name: 'how', value: 'restyle', checked: true });
    const keepLook = el('input', { type: 'radio', name: 'how', value: 'new-only' });
    if (o.hasStructures) {
      grid.append(
        el('label', { className: 'style-radio' }, redraw, ' Redraw the structures already there in the new style'),
        el('label', { className: 'style-radio' }, keepLook, ' Keep their formatting; only new structures use it'),
      );
    }
    const forNew = el('input', { type: 'checkbox', checked: o.isDefault });
    if (!o.noForNew) grid.append(el('label', { className: 'style-radio' }, forNew, ` Use this style for new ${o.kindPlural}`));
    // (what applying it does here, behind an "i": docs/ui-style.md rule 3)
    if (o.note) addInfo(applying.parentElement ? applying : dialogTitle(d), o.note);

    const cancel = el('button', { type: 'button', textContent: 'Cancel' });
    const ok = el('button', { type: 'submit', className: 'primary', textContent: 'Apply' });
    form.append(el('p', { className: 'ask-buttons' }, cancel, ok));

    // ------------------------------------------------------------ filling and reading

    let shown: DocStyle = { ...o.current };
    // the bond length a proportional change scales from: whatever was last filled in or typed
    let lastBond = shown.bondLength;
    // the style last chosen, and what the boxes read back for it: a value of its own that is the same as
    // Settings' reads as none, and numbers are rounded, so boxes left as they were give the style itself
    let untouched: { style: DocStyle; read: DocStyle } | null = null;
    const choose = (st: DocStyle) => { fill(st); untouched = { style: { ...st }, read: read() }; };
    const result = (): DocStyle => {
      const st = read();
      return untouched && sameLook(st, untouched.read) ? { ...untouched.style, name: st.name } : st;
    };
    const fill = (st: DocStyle) => {
      shown = { ...st };
      lastBond = st.bondLength;
      for (const [k, i] of inputs) {
        i.value = k === 'labelSize' || k === 'captionSize' ? fmtFont(st[k]) : String(+st[k].toFixed(3));
      }
      pickFont(labelFont, st.labelFont);
      pickFont(captionFont, st.captionFont);
      capRatio.load(st.captionSizeRatio);
      if (st.arrowTextFont) pickFont(arrowFont, st.arrowTextFont); else arrowFont.value = '';
      arrowSize.value = st.arrowTextSize !== undefined ? fmtFont(st.arrowTextSize) : '';
      arrowRatio.load(st.arrowTextSizeRatio);
      showArrowSize();
      const pt = (v: number | undefined) => (v !== undefined ? String(+v.toFixed(3)) : '');
      arrowWidth.value = pt(st.arrowWidth);
      headLength.value = pt(st.arrowHeadLength);
      headWidth.value = pt(st.arrowHeadWidth);
      showArrowLook();
      const sc = st.scheme ?? {};
      if (Object.keys(sc).length > 0 || st.resultsTextFont !== undefined || st.resultsTextSize !== undefined) schemeDetails.open = true;
      align.value = sc.textAlign ?? schemePrefs.textAlign;
      // (null: "Same as above" or "Same as below" chosen over the alignment Settings sets)
      alignBelow.value = sc.textAlignBelow === null ? '' : sc.textAlignBelow ?? schemePrefs.textAlignBelow ?? '';
      alignResults.value = sc.textAlignResults === null ? '' : sc.textAlignResults ?? schemePrefs.textAlignResults ?? '';
      resultsGap.value = pt(sc.resultsGap);
      resultsMin.value = pt(sc.resultsMin);
      listLeft.checked = sc.listLeft ?? schemePrefs.listLeft ?? true;
      if (st.resultsTextFont) pickFont(resultsFont, st.resultsTextFont); else resultsFont.value = '';
      resultsSize.value = st.resultsTextSize !== undefined ? fmtFont(st.resultsTextSize) : '';
      textGap.value = pt(sc.textGap); textGapBelow.value = pt(sc.textGapBelow); lead.value = pt(sc.lead); headGap.value = pt(sc.headGap);
      structGap.value = pt(sc.structGap); plusGap.value = pt(sc.plusGap);
      fit.checked = sc.fit ?? schemePrefs.fit;
      showScheme();
      fillTied(idCtl, st, 'label');
      fillTied(capCtl, st, 'caption');
      showTiedHints();
      name.value = st.name;
      showCm();
    };
    const showCm = () => {
      for (const [k, , unit] of NUMS) {
        if (unit !== 'pt') continue;
        const v = parseFloat(inputs.get(k)!.value);
        cmNote.get(k)!.textContent = Number.isFinite(v) ? `pt (${+(v / 28.3465).toFixed(3)} cm)` : 'pt';
      }
    };
    const read = (): DocStyle => {
      const st: DocStyle = { ...shown, name: name.value.trim() || shown.name };
      for (const [k, i] of inputs) {
        const v = parseFloat(i.value);
        // (a box whose range starts at 0 takes 0; one below the range is brought up to it)
        if (Number.isFinite(v) && (v > 0 || (v === 0 && LIMITS[k][0] === 0))) {
          const rounded = k === 'labelSize' || k === 'captionSize' ? Math.round(v * 10) / 10 : v;
          st[k] = within(LIMITS[k], rounded);
        }
      }
      st.labelFont = labelFont.value.trim() || shown.labelFont;
      st.captionFont = captionFont.value.trim() || shown.captionFont;
      const cr = capRatio.readRatio();
      if (cr !== undefined) {
        st.captionSizeRatio = cr;
        st.captionSize = within(LIMITS.captionSize, Math.round(st.labelSize * cr * 10) / 10);
      } else delete st.captionSizeRatio;
      const af = arrowFont.value.trim();
      if (af && af !== st.captionFont) st.arrowTextFont = af; else delete st.arrowTextFont;
      const ar = arrowRatio.readRatio();
      if (ar !== undefined) {
        st.arrowTextSizeRatio = ar;
        st.arrowTextSize = within(LIMITS.captionSize, Math.round(st.labelSize * ar * 10) / 10);
      } else {
        delete st.arrowTextSizeRatio;
        const as = parseFloat(arrowSize.value);
        if (Number.isFinite(as) && as > 0 && Math.abs(as - st.captionSize) > 1e-6) st.arrowTextSize = within(LIMITS.captionSize, Math.round(as * 10) / 10); else delete st.arrowTextSize;
      }
      const own = (i: HTMLInputElement, k: 'arrowWidth' | 'arrowHeadLength' | 'arrowHeadWidth') => { const v = parseFloat(i.value); if (Number.isFinite(v) && v > 0) st[k] = within(ARROW_LIMITS[k], v); else delete st[k]; };
      own(arrowWidth, 'arrowWidth');
      own(headLength, 'arrowHeadLength');
      own(headWidth, 'arrowHeadWidth');
      const sc: StyleScheme = {};
      // (what the style sets itself and the boxes still show stays set, also where Settings says the same now)
      const kept = shown.scheme ?? {};
      const rf = resultsFont.value.trim(), rs = parseFloat(resultsSize.value);
      if (rf && rf !== (st.arrowTextFont ?? st.captionFont)) st.resultsTextFont = rf; else delete st.resultsTextFont;
      if (Number.isFinite(rs) && rs > 0 && Math.abs(rs - (st.arrowTextSize ?? st.captionSize)) > 1e-6) st.resultsTextSize = within(LIMITS.captionSize, Math.round(rs * 10) / 10); else delete st.resultsTextSize;
      for (const [k, i] of [['textGap', textGap], ['textGapBelow', textGapBelow], ['resultsGap', resultsGap], ['resultsMin', resultsMin], ['lead', lead], ['headGap', headGap], ['structGap', structGap], ['plusGap', plusGap]] as const) {
        const v = i.value.trim() === '' ? undefined : clampSchemeDistance(k, parseFloat(i.value));
        if (v !== undefined) sc[k] = v;
      }
      if ((align.value !== schemePrefs.textAlign || kept.textAlign === align.value) && (align.value === 'left' || align.value === 'center' || align.value === 'right')) sc.textAlign = align.value;
      const below = alignBelow.value;
      if (below !== (schemePrefs.textAlignBelow ?? '') || (kept.textAlignBelow !== undefined && (kept.textAlignBelow ?? '') === below)) { if (below === 'left' || below === 'center' || below === 'right') sc.textAlignBelow = below; else if (below === '') sc.textAlignBelow = null; }
      const res = alignResults.value;
      if (res !== (schemePrefs.textAlignResults ?? '') || (kept.textAlignResults !== undefined && (kept.textAlignResults ?? '') === res)) { if (res === 'left' || res === 'center' || res === 'right') sc.textAlignResults = res; else if (res === '') sc.textAlignResults = null; }
      if (listLeft.checked !== (schemePrefs.listLeft ?? true) || kept.listLeft === listLeft.checked) sc.listLeft = listLeft.checked;
      if (fit.checked !== schemePrefs.fit || kept.fit === fit.checked) sc.fit = fit.checked;
      if (Object.keys(sc).length) st.scheme = sc; else delete st.scheme;
      const idLook = readTied(idCtl, st, 'label'), tiedLook = readTied(capCtl, st, 'caption');
      if (idLook) st.idLook = idLook; else delete st.idLook;
      if (tiedLook) st.tiedLook = tiedLook; else delete st.tiedLook;
      return st;
    };

    const fillPick = (select: string) => {
      pick.replaceChildren();
      const inFile = !STYLE_PRESETS.some((p) => sameLook(p.style, o.current)) && !own.some((s) => sameLook(s, o.current));
      if (inFile) pick.add(new Option(`In this file: ${o.current.name}`, 'file:'));
      const journals = el('optgroup', { label: 'Journals and presets' });
      for (const p of STYLE_PRESETS) journals.append(new Option(p.style.name, 'preset:' + p.style.name));
      pick.append(journals);
      if (own.length) {
        const mine = el('optgroup', { label: 'Custom styles' });
        for (const s of own) mine.append(new Option(s.name, 'own:' + s.name));
        pick.append(mine);
      }
      pick.value = select;
      if (pick.selectedIndex < 0) pick.selectedIndex = 0;
    };
    const chosen = (): DocStyle => {
      const v = pick.value;
      if (v.startsWith('preset:')) return { ...presetNamed(v.slice(7))!.style };
      if (v.startsWith('own:')) return { ...own.find((s) => s.name === v.slice(4))! };
      return { ...o.current };
    };
    const describe = () => {
      const v = pick.value;
      const p = v.startsWith('preset:') ? presetNamed(v.slice(7)) : undefined;
      // where a journal's numbers come from shows on the list's tip, not as a line of its own
      pick.title = p ? `From: ${p.source}.${p.note ? ' ' + p.note : ''}` : v.startsWith('own:') ? 'One of your custom styles.' : 'The style this file was saved with.';
      del.disabled = !v.startsWith('own:');
    };

    // start on whatever matches what is in use now
    const now = own.find((s) => s.name === o.current.name && sameLook(s, o.current)) ? 'own:' + o.current.name
      : presetLike(o.current) ? 'preset:' + presetLike(o.current)!.style.name
      : 'file:';
    fillPick(now);
    choose(o.current);
    describe();

    pick.addEventListener('change', () => { choose(chosen()); describe(); said.textContent = ''; });
    const bondIn = inputs.get('bondLength')!;
    bondIn.addEventListener('focus', () => { lastBond = parseFloat(bondIn.value) || shown.bondLength; });
    bondIn.addEventListener('change', () => {
      const v = parseFloat(bondIn.value);
      if (keepWhole.checked && Number.isFinite(v) && v > 0 && lastBond > 0 && Math.abs(v - lastBond) > 1e-9) {
        const to = within(LIMITS.bondLength, v);
        const scaled = withinFields(scaleStyle(read(), to / lastBond));
        scaled.bondLength = to;
        const keepName = name.value;
        fill(scaled);
        name.value = keepName;
      }
      // (a box left empty or not a number keeps the length to scale from)
      if (Number.isFinite(v) && v > 0) lastBond = within(LIMITS.bondLength, v);
      showCm();
    });
    for (const i of inputs.values()) i.addEventListener('input', showCm);

    // a Delete not yet applied: the boxes may be as before (the style deleted wasn't the one in
    // use), so the Settings window is told there is something to apply. Your styles as kept (Save
    // keeps one at once) and as listed are compared by name, so a style saved and then deleted counts.
    const names = (l: DocStyle[]) => l.map((s) => s.name).sort().join('\n');
    const unapplied = () => form.toggleAttribute('data-unapplied', names(own) !== names(kept));
    save.addEventListener('click', () => {
      const st = result();
      if (!name.value.trim()) { said.textContent = 'Type a name for your style first.'; name.focus(); return; }
      const had = own.findIndex((s) => s.name === st.name);
      if (had >= 0) own[had] = st; else own.push(st);
      const keptAt = kept.findIndex((s) => s.name === st.name);
      if (keptAt >= 0) kept[keptAt] = { ...st }; else kept.push({ ...st });
      o.saveOwn?.(kept.map((s) => ({ ...s })));
      fillPick('own:' + st.name);
      shown = { ...st };
      describe();
      unapplied();
      said.textContent = had >= 0 ? `Updated "${st.name}".` : `Saved "${st.name}". It is in the list in every mode.`;
    });
    del.addEventListener('click', () => {
      const v = pick.value;
      if (!v.startsWith('own:')) return;
      own = own.filter((s) => s.name !== v.slice(4));
      fillPick(now.startsWith('own:') && now.slice(4) === v.slice(4) ? 'file:' : now);
      choose(chosen());
      describe();
      unapplied();
      said.textContent = `Removed "${v.slice(4)}" from the list. Apply deletes it; Cancel keeps it.`;
    });

    let finished = false;
    const done = (v: StyleChoice | null) => {
      if (finished) return;
      finished = true;
      if (d.open) d.close();
      d.remove();
      resolve(v);
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      // (applied: nothing left to apply)
      form.removeAttribute('data-unapplied');
      done({ style: result(), how: keepLook.checked ? 'new-only' : 'restyle', forNew: forNew.checked, own });
    });
    cancel.addEventListener('click', () => done(null));
    d.addEventListener('close', () => done(null));
    document.body.append(d);
    showDialog(d);
    if (o.preview) {
      // in the Settings window's pane on the right, or at the top of the window
      let slot = previewSlot('Preview', true);
      if (!slot) { slot = el('div', { className: 'ask-preview' }); form.insertBefore(slot, grid); }
      const box = slot;
      let queued = 0;
      // the box pointed at, or else typed in: the preview shows the distance it sets
      let hovered: string | undefined, focused: string | undefined, shownFor: string | undefined;
      const spanOf = (t: EventTarget | null) => (t instanceof HTMLElement ? (t.dataset.span ?? t.closest('.md-row')?.querySelector<HTMLElement>('[data-span]')?.dataset.span) : undefined);
      const draw = () => { shownFor = hovered ?? focused; box.replaceChildren(o.preview!(read(), shownFor)); };
      const redraw = () => { cancelAnimationFrame(queued); queued = requestAnimationFrame(draw); };
      draw();
      form.addEventListener('input', redraw);
      form.addEventListener('change', redraw);
      pick.addEventListener('change', redraw);
      const moved = () => { if ((hovered ?? focused) !== shownFor) redraw(); };
      form.addEventListener('mouseover', (e) => { hovered = spanOf(e.target); moved(); });
      form.addEventListener('mouseleave', () => { hovered = undefined; moved(); });
      form.addEventListener('focusin', (e) => { focused = spanOf(e.target); moved(); });
      form.addEventListener('focusout', (e) => { if (!spanOf(e.relatedTarget)) { focused = undefined; moved(); } });
    }
    // (a page of the Settings window takes no focus: src/ui/dialog-host.ts)
    if (!d.classList.contains('embedded')) pick.focus();
  });
}

/** A list of the fonts the app can draw with: those bundled with it, then the usual ones on a computer. */
function fontSelect(): HTMLSelectElement {
  const sel = document.createElement('select');
  sel.className = 'style-font';
  for (const g of FONT_GROUPS) {
    const og = document.createElement('optgroup');
    og.label = g.name;
    for (const f of g.fonts) if (f !== 'Symbol') { const o = new Option(f, f); o.style.fontFamily = `"${f}", sans-serif`; og.append(o); }
    sel.append(og);
  }
  return sel;
}

/** Choose a font in the list, adding it first (under "In this file") when it is not one of the usual ones. */
function pickFont(sel: HTMLSelectElement, font: string): void {
  sel.querySelector('optgroup[data-own]')?.remove();
  const has = [...sel.options].find((o) => o.value.toLowerCase() === font.toLowerCase());
  if (has) { sel.value = has.value; return; }
  const og = document.createElement('optgroup');
  og.label = 'In this file';
  og.dataset.own = 'true';
  og.append(new Option(font, font));
  sel.prepend(og);
  sel.value = font;
}
