// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { amounts, dilution, formatHistoryPrintPages, formatHistoryText, show, solutionMass, subscriptFormula } from '../src/chem/lab-calc';
import { parseAnalysisPrefs } from '../src/chem/analysis-prefs';
import { LabCalculatorPane } from '../src/ui/lab-calc-dialog';

describe('lab calculator', () => {
  it('turns a mass into mmol and volumes', () => {
    // benzaldehyde, 106.12 g/mol, 1.044 g/mL; 1.00 g
    const a = amounts({ mw: 106.12, density: 1.044, molarity: 2, given: 'mass', value: 1000 })!;
    expect(a.mmol).toBeCloseTo(9.423, 3);
    expect(a.neatMl).toBeCloseTo(0.9579, 4);
    expect(a.solutionMl).toBeCloseTo(4.712, 3);
  });

  it('turns a volume of neat liquid into mass and mmol', () => {
    const a = amounts({ mw: 106.12, density: 1.044, given: 'volume', value: 0.5 })!;
    expect(a.massMg).toBeCloseTo(522, 1);
    expect(a.mmol).toBeCloseTo(4.919, 3);
  });

  it('turns a volume of solution into mmol (n-BuLi, 2.5 M)', () => {
    const a = amounts({ mw: 64.06, molarity: 2.5, given: 'solution', value: 4 })!;
    expect(a.mmol).toBe(10);
    expect(a.massMg).toBeCloseTo(640.6, 1);
  });

  it('counts purity in the mass to weigh', () => {
    const a = amounts({ mw: 100, purity: 95, given: 'mmol', value: 1 })!;
    expect(a.massMg).toBeCloseTo(105.26, 2);
    const back = amounts({ mw: 100, purity: 95, given: 'mass', value: a.massMg })!;
    expect(back.mmol).toBeCloseTo(1, 6);
  });

  it('needs a molecular weight for a mass', () => {
    expect(amounts({ mw: 0, given: 'mass', value: 10 })).toBeNull();
    expect(amounts({ mw: 0, molarity: 1, given: 'solution', value: 2 })!.mmol).toBe(2);
  });

  it('weighs out a solution', () => {
    // 100 mL of 0.1 M NaCl (58.44): 584.4 mg
    expect(solutionMass(0.1, 100, 58.44)).toBeCloseTo(584.4, 1);
  });

  it('solves a dilution for the missing value', () => {
    expect(dilution({ c1: 12, c2: 1, v2: 250 })!.v1).toBeCloseTo(20.83, 2);
    expect(dilution({ c1: 2, v1: 5, v2: 50 })!.c2).toBeCloseTo(0.2, 6);
    expect(dilution({ c1: 2, v1: 5 })).toBeNull();
  });

  it('shows four significant figures', () => {
    expect(show(9.42292)).toBe('9.423');
    expect(show(522.0)).toBe('522');
    expect(show(0.0012346)).toBe('0.001235');
    expect(show(12345.6)).toBe('12346');
  });

  it('formats formulas and history notes for clipboard and print', () => {
    // Benzaldehyde: C7H6O, MW 106.12 g/mol (PubChem CID 240); NaCl: MW 58.44 g/mol (PubChem CID 5234).
    expect(subscriptFormula('C7H6O')).toBe('C₇H₆O');
    const items = [
      { id: 1, kind: 'amounts' as const, heading: 'C₇H₆O', summary: '2 mmol · 212.2 mg', detail: '106.12 g/mol' },
      { id: 2, kind: 'solution' as const, heading: 'Solution (NaCl)', summary: '100 mL at 0.1 M → Weigh out 584.4 mg', detail: 'MW 58.44 g/mol' },
    ];
    expect(formatHistoryText(items)).toBe(
      '1. C₇H₆O: 2 mmol · 212.2 mg (106.12 g/mol)\n2. Solution (NaCl): 100 mL at 0.1 M → Weigh out 584.4 mg (MW 58.44 g/mol)',
    );
    const pages = formatHistoryPrintPages(items, 1);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toContain('Page 1 of 2');
    expect(pages[0]).toContain('C₇H₆O');
    expect(pages[1]).toContain('584.4 mg');
  });

  it('parses and defaults the Lab Calculator layout preference', () => {
    expect(parseAnalysisPrefs({}).labCalcLook).toBe('guided');
    expect(parseAnalysisPrefs({ labCalcLook: 'standard' }).labCalcLook).toBe('standard');
    expect(parseAnalysisPrefs({ labCalcLook: 'compact' }).labCalcLook).toBe('compact');
    expect(parseAnalysisPrefs({ labCalcLook: 'guided' }).labCalcLook).toBe('guided');
    expect(parseAnalysisPrefs({ labCalcLook: 'unknown' }).labCalcLook).toBe('guided');
  });
});

describe('LabCalculatorPane floating pane', () => {
  afterEach(() => {
    for (const el of document.querySelectorAll('.calc-pane')) el.remove();
  });

  const inputByLabel = (root: ParentNode, label: string) =>
    [...root.querySelectorAll<HTMLElement>('label.calc-row')]
      .find((r) => r.querySelector('span')!.textContent === label)!
      .querySelector('input')!;

  it('keeps guidance in the title and shows the compound bar only when it has status', () => {
    const pane = new LabCalculatorPane();
    const root = pane.box.el;
    const bar = root.querySelector<HTMLElement>('.calc-molbar')!;
    const freeze = root.querySelector<HTMLButtonElement>('.calc-freeze')!;
    expect(root.querySelector<HTMLElement>('.fb-title .info-icon')!.dataset.tip).toContain('Mol. wt.');
    expect(bar.hidden).toBe(true);
    expect(root.querySelector('.fb-head')!.contains(freeze)).toBe(true);
    pane.setStructure({ label: 'Example', mw: 100 });
    expect(bar.hidden).toBe(false);
    expect(bar.textContent).toContain('Example');
    freeze.click();
    pane.setStructure(null);
    expect(bar.hidden).toBe(false);
    expect(freeze.getAttribute('aria-pressed')).toBe('true');
    freeze.click();
    expect(freeze.getAttribute('aria-pressed')).toBe('false');
  });

  it('auto-updates MW from canvas selection until frozen, and syncs again when unfrozen', () => {
    // Benzaldehyde: C7H6O, MW 106.12 g/mol (PubChem CID 240); Benzoic acid: C7H6O2, MW 122.12 g/mol (PubChem CID 243).
    const pane = new LabCalculatorPane({ look: 'standard' });
    void pane.show({ label: 'C7H6O', mw: 106.12 });
    const root = pane.box.el;
    expect(root.textContent).not.toContain('1. Known quantity');
    const mmolIn = inputByLabel(root, 'Known amount');
    mmolIn.value = '1';
    mmolIn.dispatchEvent(new Event('input', { bubbles: true }));
    expect(inputByLabel(root, 'Mass').value).toBe('106.1');
    expect(root.querySelector('.calc-moltext')!.textContent).toContain('C₇H₆O');

    // Typing in Mass switches Known prefix onto Mass and restores plain Amount
    const massIn = inputByLabel(root, 'Mass');
    massIn.value = '106.12';
    massIn.dispatchEvent(new Event('input', { bubbles: true }));
    expect(inputByLabel(root, 'Known mass')).toBe(massIn);
    expect(inputByLabel(root, 'Amount').value).toBe('1');

    // Freeze holds benzaldehyde even when benzoic acid is selected on the canvas
    const freeze = root.querySelector<HTMLButtonElement>('.calc-freeze')!;
    freeze.click();
    expect(freeze.getAttribute('aria-pressed')).toBe('true');
    pane.setStructure({ label: 'C7H6O2', mw: 122.12 });
    expect(inputByLabel(root, 'Mol. wt.').value).toBe('106.12');
    expect(inputByLabel(root, 'Amount').value).toBe('1');

    // Unfreezing picks up the latest selected structure immediately (106.12 mg / 122.12 g/mol = 0.869 mmol)
    freeze.click();
    expect(freeze.getAttribute('aria-pressed')).toBe('false');
    expect(inputByLabel(root, 'Mol. wt.').value).toBe('122.12');
    expect(inputByLabel(root, 'Amount').value).toBe('0.869');
  });

  it('prefixes Known on the active guided option and blurs focused inputs on outside pointerdown', () => {
    // Ethanol: C2H6O, MW 46.07 g/mol (PubChem CID 702).
    const canvas = document.createElement('div');
    canvas.addEventListener('pointerdown', (e) => e.preventDefault());
    document.body.append(canvas);
    try {
      const pane = new LabCalculatorPane();
      void pane.show({ label: 'C2H6O', mw: 46.07 });
      const root = pane.box.el;
      expect(root.textContent).not.toContain('1. Known quantity');
      const gName = root.querySelector<HTMLElement>('.calc-guided-inrow .calc-name')!;
      expect(gName.textContent).toBe('Known amount');
      root.querySelector<HTMLButtonElement>('.calc-seg button[data-known="mass"]')!.click();
      expect(gName.textContent).toBe('Known mass');
      const gVal = root.querySelector<HTMLInputElement>('.calc-guided-val')!;
      expect(document.activeElement).toBe(gVal);

      // Clicking outside on a canvas that calls preventDefault() blurs the input so :focus-within drops
      canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
      expect(document.activeElement).not.toBe(gVal);
      expect(root.contains(document.activeElement)).toBe(false);
    } finally {
      canvas.remove();
    }
  });

  it('defaults to guided layout and shows a structure tooltip on hover at the top and in history', () => {
    // NaCl: MW 58.44 g/mol (PubChem CID 5234) — 2 mmol is 116.9 mg.
    const printed: string[][] = [];
    const svgUrl = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2240%22%20height%3D%2240%22%3E%3C%2Fsvg%3E';
    const pane = new LabCalculatorPane({ print: (p) => printed.push(p) });
    void pane.show({ label: 'C6H6', mw: 78.11, picture: svgUrl });
    const root = pane.box.el;
    expect(root.dataset.look).toBe('guided');

    // Hovering the top formula bar opens the 2-D structure tooltip
    const molText = root.querySelector<HTMLElement>('.calc-moltext')!;
    expect(molText.classList.contains('has-pic')).toBe(true);
    molText.dispatchEvent(new Event('pointerenter'));
    expect(document.querySelector('.calc-mol-tip img')?.getAttribute('src')).toBe(svgUrl);
    molText.dispatchEvent(new Event('pointerleave'));
    expect(document.querySelector('.calc-mol-tip')).toBeNull();

    // Update to NaCl (with a picture) and save to history
    pane.setStructure({ label: 'NaCl', mw: 58.44, picture: svgUrl });
    const gVal = root.querySelector<HTMLInputElement>('.calc-guided-val')!;
    gVal.value = '2';
    gVal.dispatchEvent(new Event('input', { bubbles: true }));
    expect(root.querySelector('.calc-bench-card')!.textContent).toContain('116.9 mg');

    const saveBtn = root.querySelector<HTMLButtonElement>('.calc-save-btn')!;
    expect(saveBtn.disabled).toBe(false);
    saveBtn.click();
    expect(root.querySelectorAll('.calc-history-item')).toHaveLength(1);
    expect(root.querySelector('.calc-history-sum')!.textContent).toBe('Saved History (1)');

    // Hovering the saved history heading still shows its structure even if canvas selection changes (H2O, PubChem CID 962: MW 18.02 -> 36.04 mg for 2 mmol)
    pane.setStructure({ label: 'H2O', mw: 18.02 });
    const histHead = root.querySelector<HTMLElement>('.calc-history-head')!;
    expect(histHead.classList.contains('has-pic')).toBe(true);
    histHead.dispatchEvent(new Event('pointerenter'));
    expect(document.querySelector('.calc-mol-tip img')?.getAttribute('src')).toBe(svgUrl);
    histHead.dispatchEvent(new Event('pointerleave'));

    // Switching back to standard preserves the live 2 mmol calculation (36.04 mg) and saved history (116.9 mg)
    pane.setLook('standard');
    expect(root.dataset.look).toBe('standard');
    expect(inputByLabel(root, 'Mass').value).toBe('36.04');

    // Header Compact View button switches to compact and back to the previous full layout
    const compactBtn = root.querySelector<HTMLButtonElement>('.calc-compact')!;
    compactBtn.click();
    expect(root.dataset.look).toBe('compact');
    expect(compactBtn.getAttribute('aria-pressed')).toBe('true');
    expect(inputByLabel(root, 'Mass').value).toBe('36.04');
    compactBtn.click();
    expect(root.dataset.look).toBe('standard');
    expect(compactBtn.getAttribute('aria-pressed')).toBe('false');

    const printBtn = [...root.querySelectorAll<HTMLButtonElement>('.calc-history-tools button')]
      .find((b) => b.textContent === 'Print')!;
    printBtn.click();
    expect(printed).toHaveLength(1);
    expect(printed[0][0]).toContain('116.9 mg');
  });
});
