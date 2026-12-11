// Document mode low-severity fixes (batch 980).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { DocFile } from '../src/document/doc-file';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { proposeFigures } from '../src/ui/doc-figure-offer';
import { findAll } from '../src/document/find';
import { checkDocument, checkDrawing, checkWorkbook, hexOf } from '../src/accessibility';
import type { TextRun } from '../src/model';
import { Workbook } from '../src/sheet/workbook';

/** A chain of `n` carbons, drawn along a line (a wide structure for a long chain). */
function chain(n: number) {
  const d = new Doc();
  d.edit('draw', () => {
    let prev = d.addAtom(0, 0);
    for (let i = 1; i < n; i++) { const a = d.addAtom(i * 17, i % 2 ? -10 : 0); d.addBond(prev.id, a.id); prev = a; }
  });
  return d.contents();
}

describe('Document ▸ Convert to Figures with a structure wrapped onto the next line', () => {
  // two structures in one paragraph with a space between: `atoms` long chains each
  const twoInLine = (atoms: number, exactLine?: number) => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N = { ...paraFromStyle(d.styles.Normal, {}), ...(exactLine ? { linePt: exactLine, lineRule: 'exact' as const } : {}) };
    const t: DocText = { ...d, runs: rt.normalizeRuns([objectRun(1, n), { ...n, text: ' ' }, objectRun(2, n)]), paras: [N], objects: { 1: { kind: 'drawing', contents: chain(atoms) }, 2: { kind: 'drawing', contents: chain(atoms) } } };
    return new DocFile(t);
  };

  it('makes it a figure of its own', () => {
    // (two 18-atom chains are wider together than the 6.5 in between the margins: the second goes onto the next line)
    const f = twoInLine(18);
    const [a, b] = [1, 2].map((id) => f.layout().objects.find((o) => o.id === id)!);
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.h);
    expect(b.line).not.toBe(a.line);
    expect(proposeFigures(f).map((p) => p.ids)).toEqual([[1], [2]]);
  });

  it('keeps it apart also with exact line spacing, where the two overlap up and down', () => {
    // (lines exactly 12 pt apart: the structure on the next line reaches up beside the one above)
    const f = twoInLine(18, 12);
    const [a, b] = [1, 2].map((id) => f.layout().objects.find((o) => o.id === id)!);
    expect(b.line).not.toBe(a.line);
    expect(b.y).toBeLessThan(a.y + a.h);
    expect(proposeFigures(f).map((p) => p.ids)).toEqual([[1], [2]]);
  });

  it('still groups two that fit side by side on one line', () => {
    const f = twoInLine(14);
    expect(proposeFigures(f).map((p) => p.ids)).toEqual([[1, 2]]);
  });
});

describe('Document ▸ Find for a typed superscript character', () => {
  it('finds m² typed with the superscript character', () => {
    expect(findAll('an area of 5 m² here', 'm²')).toEqual([[13, 15]]);
  });

  it('still finds m2 (its 2 raised by formatting) and still leaves m² alone for a search for m2', () => {
    expect(findAll('5 m2', 'm²')).toEqual([[2, 4]]);
    expect(findAll('5 m²', 'm2')).toEqual([]);
  });
});

// Contrast ratios by WCAG 2.2's formula (success criterion 1.4.3, "relative luminance"):
// #dddddd on white is 1.36 to 1 and #888888 on white 3.54 to 1, below 4.5 to 1 for ordinary text
// and above 3 to 1 for large text (18 pt, or 14 pt bold).
const docWith = (color: string | undefined, paras = 1, style = 'Normal', pageColor?: string): DocText => {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  const P = paraFromStyle(d.styles[style], { style });
  const text = Array.from({ length: paras }, (_, i) => `words ${i + 1}`).join('\n');
  return { ...d, ...(pageColor ? { pageColor } : {}), runs: rt.normalizeRuns([{ ...n, size: undefined, bold: undefined, color, text }]), paras: Array.from({ length: paras }, () => P) } as DocText;
};
const contrast = (t: DocText) => checkDocument(t).filter((i) => i.rule === 'contrast');

describe('Review ▸ Check Accessibility with colors written as names or rgb()', () => {
  it('checks document text in rgb() and named colors', () => {
    expect(contrast(docWith('rgb(221, 221, 221)'))).toHaveLength(1);
    expect(contrast(docWith('lightgray'))).toHaveLength(1);
    expect(contrast(docWith('rgb(0, 0, 0)'))).toHaveLength(0);
  });

  it('reads rgb() percentages, clamps out-of-range channels and knows every CSS color name', () => {
    // (values from CSS Color Module Level 4, section 6.1 "Named Colors", and its rgb() syntax:
    // a percentage is of 255, and a channel past the range is clamped to it)
    expect(hexOf('rgb(100%, 50%, 0%)')).toBe('#ff8000');
    expect(hexOf('rgb(300 -20 128)')).toBe('#ff0080');
    expect(hexOf('rgba(0, 0, 0, 100%)')).toBe('#000000');
    expect(hexOf('rebeccapurple')).toBe('#663399');
    expect(hexOf('PapayaWhip')).toBe('#ffefd5');
    expect(hexOf('lightgoldenrodyellow')).toBe('#fafad2');
    // (see-through, or not a color at all: left out)
    expect(hexOf('rgba(0, 0, 0, 0.5)')).toBeNull();
    expect(hexOf('rgba(0, 0, 0, x)')).toBeNull();
    expect(hexOf('rgb(1x, 0, 0)')).toBeNull();
    expect(hexOf('notacolor')).toBeNull();
  });

  it('still takes a workbook cell with a clear fill as on white', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    wb.build(() => {
      s.setInput(0, 0, 'faint');
      s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { color: '#dddddd', fill: 'transparent' });
    });
    expect(checkWorkbook(wb).filter((i) => i.rule === 'contrast')).toHaveLength(1);
  });

  it('does not take a workbook cell\'s rgb() color for black', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    wb.build(() => {
      s.setInput(0, 0, 'white on white');
      s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { color: 'rgb(255, 255, 255)', fill: '#ffffff' });
    });
    expect(checkWorkbook(wb).filter((i) => i.rule === 'contrast')).toHaveLength(1);
  });
});

describe('Document ▸ Check Accessibility and the paragraph style\'s size', () => {
  it('reads Title text (16 pt bold) as large text, which needs 3 to 1', () => {
    expect(contrast(docWith('#888888', 1, 'Title'))).toHaveLength(0);
    // (the same gray in Normal text, 11 pt, needs 4.5 to 1)
    expect(contrast(docWith('#888888', 1, 'Normal'))).toHaveLength(1);
  });
});

describe('Review ▸ Check Accessibility with many hard-to-read texts', () => {
  it('lists at most 50 hard-to-read paragraphs on a dark page', () => {
    expect(contrast(docWith(undefined, 80, 'Normal', '#1f1f1f'))).toHaveLength(50);
  });

  it('lists at most 50 hard-to-read texts on a slide or drawing', () => {
    const d = new Doc();
    d.edit('notes', () => { for (let i = 0; i < 60; i++) d.addCaption({ x: 10, y: 20 + i * 20, runs: [{ text: `note ${i + 1}`, size: 10, color: '#dddddd' } as TextRun] }); });
    expect(checkDrawing(d).filter((i) => i.rule === 'contrast')).toHaveLength(50);
  });
});
