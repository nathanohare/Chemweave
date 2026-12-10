// @vitest-environment jsdom
//
// Medium-severity Document mode fixes from the outside section reviews (coordination issues 429
// and 540): Track Changes and protection, Compare, paste and copy, layout of equations in notes
// and headers, columns, Raise Charge Digits, the table of contents and the linked SI.

import { describe, it, expect, vi } from 'vitest';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { DocLayouter, mathsIn } from '../src/document/doc-layout';
import { countChanges, decide, decideEverywhere, revText, setTrackFormatting } from '../src/document/revisions';
import { compareDocuments } from '../src/document/compare';
import { tocEntries, tofEntries } from '../src/document/toc';
import { allowedEdit } from '../src/document/protect';
import { editParas } from '../src/text/paragraphs';
import { TextEditing } from '../src/text/editing';
import { placeAt, type TextLayout } from '../src/text/layout';
import { chargeDigitEdits, chargeNote } from '../src/text/charge-digits';
import { croppedPixels } from '../src/render/images';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';

const who = { author: 'Reviewer', date: '2026-12-01T12:00:00Z' };
const ins = revText({ kind: 'ins', ...who }), del = revText({ kind: 'del', ...who });
const measure = (t: string, size: number) => t.length * size * 0.5;
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const plain = (runs: TextRun[]) => rt.plainText(runs);

describe('Accept All and Reject All in headers and footers', () => {
  const withHeader = (): DocText => {
    const d = newDocument();
    return { ...d, runs: [{ text: 'Body' }], paras: [{}], hf: { ...d.hf, bodies: { header: { runs: [{ text: 'Draft ', rev: ins }, { text: 'Old', rev: del }] } } } };
  };
  it('counts the changes in a header', () => {
    expect(countChanges(withHeader())).toBe(2);
  });
  it('accepts and rejects them with the rest', () => {
    const t = withHeader();
    expect(plain(decideEverywhere(t, true).hf.bodies!.header!.runs)).toBe('Draft ');
    expect(plain(decideEverywhere(t, false).hf.bodies!.header!.runs)).toBe('Old');
    expect(countChanges(decideEverywhere(t, true))).toBe(0);
  });
  it('accepts them in a section\'s own header too', () => {
    const d = newDocument();
    const t: DocText = { ...d, runs: [{ text: 'One\nTwo' }], paras: [{}, { section: { kind: 'nextPage', hf: { ...d.hf, bodies: { footer: { runs: [{ text: 'New', rev: ins }] } } } } }] };
    expect(countChanges(t)).toBe(1);
    const got = decideEverywhere(t, false);
    expect(plain(got.paras[1].section!.hf!.bodies!.footer!.runs)).toBe('');
  });
});

describe('Track Changes on Change Case, Clear Formatting and Format Painter', () => {
  const tracked = (runs: TextRun[]) => {
    const ed = new TextEditing({ runs, paras: [{}], justify: 'left' }, {}, measure, 11);
    ed.track = () => who;
    return ed;
  };
  it('Change Case keeps the old case as deleted text and inserts the new', () => {
    const ed = tracked([{ text: 'add aspirin now' }]);
    ed.select(4, 11);
    ed.changeCase('upper');
    const t = ed.t as DocText;
    expect(plain(decide(t, true).runs)).toBe('add ASPIRIN now');
    expect(plain(decide(t, false).runs)).toBe('add aspirin now');
    // the selection still covers the word, old case and new
    expect(ed.text.slice(ed.start, ed.end)).toBe('aspirinASPIRIN');
  });
  it('Change Case leaves text already marked deleted alone', () => {
    const ed = tracked([{ text: 'keep ' }, { text: 'gone', rev: del }]);
    ed.select(0, 9);
    ed.changeCase('upper');
    expect(plain(decide(ed.t as DocText, true).runs)).toBe('KEEP ');
    expect(plain(decide(ed.t as DocText, false).runs)).toBe('keep gone');
  });
  it('Change Case on a long selection is quick (one walk over the text)', () => {
    const words = Array.from({ length: 5000 }, (_, i) => `word${i}`).join(' ');
    const ed = tracked([{ text: words }]);
    ed.select(0, words.length);
    const t0 = performance.now();
    ed.changeCase('upper');
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(plain(decide(ed.t as DocText, true).runs)).toBe(words.toUpperCase());
  });
  it('Change Case on a tracked insertion just changes its case', () => {
    const ed = tracked([{ text: 'old ' }, { text: 'new', rev: ins }]);
    ed.select(4, 7);
    ed.changeCase('upper');
    expect(ed.t.runs.map((r) => [r.text, !!r.rev])).toEqual([['old ', false], ['NEW', true]]);
  });
  it('Clear Formatting and Format Painter are formatting changes', () => {
    setTrackFormatting(true);
    try {
      const ed = tracked([{ text: 'bold', bold: true }, { text: ' plain' }]);
      ed.select(0, 4);
      ed.clearFormatting();
      expect(ed.t.runs[0].fmt).toBeTruthy();
      const ed2 = tracked([{ text: 'one', italic: true }, { text: ' two' }]);
      ed2.select(4, 7);
      expect(ed2.paintLook({ run: { italic: true } })).toBe(true);
      expect(ed2.t.runs.find((r) => r.text === 'two')?.fmt).toBeTruthy();
    } finally { setTrackFormatting(false); }
  });
});

describe('equations in footnotes and headers', () => {
  it('lays out an equation in a footnote and draws it on the note\'s line', () => {
    const d = newDocument();
    const t: DocText = { ...d, runs: [{ text: 'Rate' }, objectRun(1, {}), { text: '.' }], paras: [{}], objects: { 1: { kind: 'note', runs: [{ text: 'k = ' }, objectRun(2, {})] }, 2: { kind: 'math', tex: 'x^2' } } };
    const lay = layouter().layout(t);
    expect(lay.maths.has(2)).toBe(true);
    const n = lay.notes.get(1)!;
    expect(mathsIn(n.lay, lay.maths)).toHaveLength(1);
  });
  it('places an equation in a header', () => {
    const d = newDocument();
    const t: DocText = { ...d, runs: [{ text: 'Body' }], paras: [{}], hf: { ...d.hf, bodies: { header: { runs: [{ text: 'E = ' }, objectRun(3, {})] } } }, objects: { 3: { kind: 'math', tex: 'mc^2' } } };
    const lay = layouter().layout(t);
    expect(lay.maths.has(3)).toBe(true);
    expect(lay.hfs.flatMap((h) => h.objects.map((o) => o.id))).toContain(3);
  });
});

describe('protection for tracked changes', () => {
  it('refuses deleting another reviewer\'s insertion, and allows typing', () => {
    const other = revText({ kind: 'ins', author: 'Another', date: who.date });
    const before: DocText = { ...newDocument(), runs: [{ text: 'abc ' }, { text: 'XYZ', rev: other }], paras: [{}], track: true, protect: { edit: 'trackedChanges' } };
    expect(allowedEdit(before, { ...before, runs: [{ text: 'abc ' }] })).toBe(false);
    expect(allowedEdit(before, { ...before, runs: [{ text: 'abc ' }, { text: 'XYZ', rev: other }, { text: '!', rev: revText({ kind: 'ins', author: 'Author', date: who.date }) }] })).toBe(true);
  });
});

describe('Compare and cross-references', () => {
  it('points a copied cross-reference at a caption inside a matched table', () => {
    const d = newDocument();
    const table = (seq: number) => ({ kind: 'table' as const, table: { cols: [80], rows: [[{ runs: [{ text: 'Table ' }, objectRun(seq, {})] }]], head: 0, lines: 'grid' as const } });
    const original: DocText = { ...d, runs: [{ text: 'Old words see ' }, objectRun(5, {}), { text: '.\n' }, objectRun(7, {})], paras: [{}, {}], objects: { 5: { kind: 'ref', target: 6 }, 6: { kind: 'seq', name: 'Table' }, 7: table(6) } };
    const revised: DocText = { ...d, runs: [{ text: 'New text.\n' }, objectRun(2, {})], paras: [{}, {}], objects: { 1: { kind: 'seq', name: 'Table' }, 2: table(1) } };
    const { doc } = compareDocuments(original, revised, { ...who });
    expect(Object.values(doc.objects).filter((o) => o.kind === 'ref')).toEqual([{ kind: 'ref', target: 1 }]);
  });
  it('points a copied cross-reference at the caption it matched', () => {
    const d = newDocument();
    const original: DocText = { ...d, runs: [{ text: 'Old words see ' }, objectRun(5, {}), { text: '.\nFigure ' }, objectRun(6, {}), { text: '. Caption' }], paras: [{}, {}], objects: { 5: { kind: 'ref', target: 6 }, 6: { kind: 'seq', name: 'Figure' } } };
    const revised: DocText = { ...d, runs: [{ text: 'New text.\nFigure ' }, objectRun(1, {}), { text: '. Caption' }], paras: [{}, {}], objects: { 1: { kind: 'seq', name: 'Figure' } } };
    const { doc } = compareDocuments(original, revised, { ...who });
    const refs = Object.values(doc.objects).filter((o) => o.kind === 'ref');
    expect(refs).toHaveLength(1);
    expect(refs[0]).toEqual({ kind: 'ref', target: 1 });
  });
});

describe('pasting paragraphs at a section\'s first paragraph', () => {
  it('keeps the section break', () => {
    const sec = { kind: 'nextPage' as const };
    const out = editParas([{}, { section: sec }], 'One\nTwo', 4, 4, 'A\nB\n', [{ align: 'center' }, {}, {}]);
    expect(out[1].section).toEqual(sec);
    expect(out[1].align).toBe('center');
  });
  it('keeps a page break before the paragraph', () => {
    const out = editParas([{}, { pageBreak: true }], 'One\nTwo', 4, 4, 'A\nB\n', [{ align: 'center' }, {}, {}]);
    expect(out[1].pageBreak).toBe(true);
  });
});

describe('Raise Charge Digits', () => {
  // IUPAC Red Book 2005, IR-3.4 and IR-4.4.2.2 (charge after the formula, count of 1 not written).
  // C78+ is the fullerene cation C₇₈⁺ (Reed and Bolskar, Chem. Rev. 2000, 100, 1075); acetylide
  // is C₂²⁻, mercury(I) Hg₂²⁺ and peroxide O₂²⁻ (Greenwood and Earnshaw, Chemistry of the
  // Elements, 2nd ed., 1997); Bi₉⁵⁺ is a known bismuth cluster cation (ibid., ch. 13).
  it('leaves C78+ as typed rather than raising 8+', () => {
    expect(chargeDigitEdits('C78+', () => false)).toEqual([]);
    expect(chargeNote.text).toContain('C78+');
    expect(chargeDigitEdits('C84+', () => false)).toEqual([]);
  });
  it('still raises C2 2-, Hg2 2+, O2 2- and Bi9 5+', () => {
    expect(chargeDigitEdits('C22-', () => false).map((e) => e.start)).toEqual([2, 3]);
    expect(chargeDigitEdits('Hg22+', () => false).map((e) => e.start)).toEqual([3, 4]);
    expect(chargeDigitEdits('O22-', () => false).map((e) => e.start)).toEqual([2, 3]);
    expect(chargeDigitEdits('Bi95+', () => false).map((e) => e.start)).toEqual([3, 4]);
  });
});

describe('table of contents', () => {
  it('leaves out heading text marked deleted', () => {
    const t: DocText = { ...newDocument(), runs: [{ text: 'Old', rev: del }, { text: 'New', rev: ins }, { text: ' Results' }], paras: [{ style: 'Heading1' }] };
    expect(tocEntries(t).map((e) => e.text)).toEqual(['New Results']);
  });
  it('and so does the table of figures', () => {
    const t: DocText = { ...newDocument(), runs: [{ text: 'Figure ' }, objectRun(1, {}), { text: '. ' }, { text: 'Crude', rev: del }, { text: 'Pure product' }], paras: [{}], objects: { 1: { kind: 'seq', name: 'Figure' } } };
    expect(tofEntries(t, 'Figure').map((e) => e.text)).toEqual(['Figure 1. Pure product']);
  });
});

describe('clicking in the second column', () => {
  it('puts the caret there even with a full-width title above', () => {
    const piece = (text: string, start: number, x: number) => ({ text, start, x, w: text.length * 5, dy: 0, size: 10, family: 'serif', style: '' });
    const line = (start: number, text: string, x: number, y: number, band?: [number, number]) => ({ para: 0, start, end: start + text.length, y, ascent: 8, descent: 2, size: 10, left: x, room: 100, x, width: text.length * 5, last: true, pieces: [piece(text, start, x)], ...(band ? { band } : {}) });
    const lay = { lines: [line(0, 'Title', 0, 10), line(6, 'left', 0, 30, [0, 100]), line(11, 'right', 120, 30, [120, 220])], box: { x1: 0, y1: 0, x2: 220, y2: 40 }, boxWidth: 220, length: 16, measure: (t: string) => t.length * 5 } as unknown as TextLayout;
    expect(placeAt(lay, 130, 30).offset).toBeGreaterThanOrEqual(11);
    expect(placeAt(lay, 10, 30).offset).toBeLessThan(11);
  });
});

describe('copying a cropped picture', () => {
  it('copies only the part the crop leaves', () => {
    expect(croppedPixels(400, 200, { l: 0.25, t: 0, r: 0.25, b: 0.5 })).toEqual({ x: 100, y: 0, w: 200, h: 100 });
    expect(croppedPixels(10, 10, { l: 1, t: 1, r: 1, b: 1 })).toEqual({ x: 9, y: 9, w: 1, h: 1 });
    expect(croppedPixels(10, 10)).toEqual({ x: 0, y: 0, w: 10, h: 10 });
  });
});

describe('the linked SI is read only when asked', () => {
  it('is not read for a path the document brought, until allowed', async () => {
    const { siReadAllowed, allowSiRead } = await import('../src/ui/doc-si');
    const si = { open: () => [{ path: '/open/si.chemsi', title: 'Open' }] } as never;
    expect(siReadAllowed({ path: '//server/share/si.chemsi', title: 'X' }, si)).toBe(false);
    expect(siReadAllowed({ path: '/open/si.chemsi', title: 'Open' }, si)).toBe(true);
    allowSiRead('//server/share/si.chemsi');
    expect(siReadAllowed({ path: '//server/share/si.chemsi', title: 'X' }, si)).toBe(true);
  });
});

// ---------------------------------------------------------------- Document mode itself

const clipEvent = (kind: string, data: Record<string, string> = {}) => {
  const set: Record<string, string> = {};
  const e = new Event(kind, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: (k: string) => data[k] ?? '' } });
  return { e, set };
};
const withClipboard = (dm: unknown, read: () => Promise<object>) => {
  const d = dm as { host: object };
  const was = d.host;
  d.host = new Proxy({}, { get: (_t, k) => (k === 'readPaste' ? read : (was as Record<string | symbol, unknown>)[k]) });
};

describe('Document mode', () => {
  it('refuses Reject All in a document protected for tracked changes', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const flash = vi.fn();
    const { dm, f } = await docMode({ runs: [{ text: 'Kept ' }, { text: 'added', rev: ins }], paras: [{}], track: true, protect: { edit: 'trackedChanges' } }, { flash });
    const before = f.t.runs;
    dm.run('reject-all');
    dm.run('reject-change');
    expect(f.t.runs).toBe(before);
    expect(flash).toHaveBeenCalled();
  }, 60000);

  it('pastes HTML of two tables as two tables, undone in one step', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const { dm, f } = await docMode({ runs: [{ text: '' }], paras: [{}] });
    withClipboard(dm, async () => ({}));
    const two = '<table><tr><td>a</td><td>b</td></tr></table><table><tr><td>c</td><td>d</td></tr></table>';
    const { e } = clipEvent('paste', { 'text/html': two });
    await dm.paste(e as ClipboardEvent);
    expect(Object.values(f.t.objects).filter((o) => o.kind === 'table')).toHaveLength(2);
    // (one after the other, where the paste went)
    expect(f.t.runs.filter((r) => r.obj !== undefined).length).toBe(2);
    f.ed.undo();
    expect(f.t.runs.some((r) => r.obj !== undefined)).toBe(false);
  }, 60000);

  it('puts the second table right after the first and not after the next paragraph', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const { dm, f } = await docMode({ runs: [{ text: 'AAA\nBBB' }], paras: [{}, {}] });
    withClipboard(dm, async () => ({}));
    f.ed.setCaret(1);
    const two = '<table><tr><td>a</td><td>b</td></tr></table><table><tr><td>c</td><td>d</td></tr></table>';
    await dm.paste(clipEvent('paste', { 'text/html': two }).e as ClipboardEvent);
    const text = f.ed.text;
    expect(text.indexOf('BBB')).toBeGreaterThan(text.lastIndexOf('\uFFFC'));
  }, 60000);

  it('drops a paste whose clipboard read finished after another document was shown', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const { DocFile } = await import('../src/document/doc-file');
    const { dm, f } = await docMode({ runs: [{ text: 'First' }], paras: [{}] });
    let done: (v: object) => void = () => {};
    withClipboard(dm, () => new Promise((r) => { done = r; }));
    const going = dm.paste(null);
    const g = new DocFile({ ...newDocument(), runs: [{ text: 'Second' }], paras: [{}] } as DocText);
    dm.show({ id: 2, mode: 'document', name: 'Other', document: g, sheetState: null } as never);
    done({ text: 'pasted' });
    await going;
    expect(g.ed.text).toBe('Second');
    expect(f.ed.text).toBe('First');
  }, 60000);

  it('copies the text as the markup view shows it', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const { dm, f, ta } = await docMode({
      runs: [{ text: 'Yield ' }, { text: 'was ', rev: del }, { text: 'high' }],
      paras: [{}],
    });
    f.review = { ...f.review, mode: 'none' };
    f.ed.select(0, f.ed.text.length);
    const { e, set } = clipEvent('copy');
    ta.dispatchEvent(e);
    expect(set['text/plain']).toBe('Yield high');
  }, 60000);

  it('copies a table with a compound number in it as text', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const table = { cols: [80, 80], rows: [[{ runs: [{ text: 'Entry ' }, objectRun(2, {})] }, { runs: [{ text: '95' }] }]], head: 0, lines: 'grid' };
    const { f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'table', table }, 2: { kind: 'seq', name: 'Table' } } as never });
    f.ed.select(0, 1);
    const { e, set } = clipEvent('copy');
    ta.dispatchEvent(e);
    expect(set['text/plain']).toMatch(/^Entry 1\t95/);
  }, 60000);

  it('copies a cropped picture with its crop', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const copyPicture = vi.fn(async () => 'Copied the picture.');
    const crop = { l: 0.1, t: 0, r: 0.1, b: 0 };
    const { f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'picture', src: 'data:image/png;base64,', w: 100, h: 50, px: { w: 200, h: 100 }, crop } } as never }, { copyPicture });
    f.ed.select(0, 1);
    ta.dispatchEvent(clipEvent('copy').e);
    // (not turned or flipped)
    await vi.waitFor(() => expect(copyPicture).toHaveBeenCalledWith('data:image/png;base64,', crop, null, { w: 100, h: 50 }, expect.any(Function)));
  }, 60000);

  it('pastes a figure cut here back with its frame', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const contents = { atoms: [{ id: 1, x: 0, y: 0, el: 'C' }], bonds: [], captions: [], arrows: [], shapes: [] };
    const copyDrawing = vi.fn(async () => 'Copied the structure.');
    // (Cut deletes the figure once the clipboard has taken it: batch 984)
    const copyDrawingTold = vi.fn(async () => ({ message: 'Copied the structure.', onClipboard: true }));
    const { dm, f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'drawing', contents, look: { frame: 1 } } } as never }, { copyDrawing, copyDrawingTold, lastCopyStamp: () => 7 });
    f.ed.select(0, 1);
    ta.dispatchEvent(clipEvent('cut').e);
    await vi.waitFor(() => expect(f.t.runs.some((r) => r.obj !== undefined)).toBe(false));
    withClipboard(dm, async () => ({ drawing: contents, own: 7 }));
    await dm.paste(null);
    const id = f.t.runs.find((r) => r.obj !== undefined)?.obj;
    const o = id === undefined ? undefined : f.t.objects[id] as { kind: string; look?: { frame?: number } };
    expect(o?.kind).toBe('drawing');
    expect(o?.look?.frame).toBe(1);
  }, 60000);

  it('changes the section of the header typed in from the Page panel', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const { dm, f } = await docMode({ runs: [{ text: 'First\nSecond' }], paras: [{}, { section: { kind: 'nextPage' } }] });
    f.ed.setCaret(f.ed.text.length);
    expect((dm as unknown as { startHf(page: number, kind: string): boolean }).startHf(0, 'header')).toBe(true);
    expect(f.box?.hf?.section).toBe(0);
    const panel = (dm as unknown as { panel: { section(t: DocText): { index: number } } }).panel;
    expect(panel.section(f.t).index).toBe(0);
  }, 60000);

  it('leaves the caret after a structure put into a table cell from split view', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const table = { cols: [80, 80], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid' };
    const { dm, f } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'table', table } } as never });
    (dm as unknown as { startCell(id: number, r: number, c: number): boolean }).startCell(1, 0, 0);
    dm.insertDrawing({ atoms: [], bonds: [], captions: [], arrows: [], shapes: [] } as never);
    expect(f.textEd.collapsed).toBe(true);
  }, 60000);
});
