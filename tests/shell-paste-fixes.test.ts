// @vitest-environment jsdom
//
// App shell fixes: pasting a molfile with a blank title line, and pasting a drawing copied in the
// browser into a Document or Sheet (the editable drawing, not the SMILES text that rides beside it).
// main.ts runs the whole app when imported, so what it must do is checked by reading its source.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { clipboardChemistryText, molfileOrSmiles } from '../src/chem/text-molfile';
import { nativeDrawingText, readWebClipboard, WEB_NATIVE_FORMAT } from '../src/io/clipboard';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fn = (head: string): string => {
  const at = main.indexOf(head);
  expect(at, head).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
};

// A molfile as the MDL CTfile format (Dalby et al., J. Chem. Inf. Comput. Sci. 1992, 32, 244) lays it
// out: three header lines (the first is the title, which may be blank), then the counts line.
const MOLFILE = ['', '  Example   2D', '', '  1  0  0  0  0  0  0  0  0  0999 V2000', '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0', 'M  END', ''].join('\n');

describe('a molfile with a blank title line', () => {
  it('keeps its first lines when the clipboard text is trimmed, and loses only its end', () => {
    const t = clipboardChemistryText(`${MOLFILE}\n  \n`);
    expect(t.startsWith('\n  Example   2D\n')).toBe(true);
    expect(t.endsWith('M  END')).toBe(true);
    expect(clipboardChemistryText('  CCO \n')).toBe('CCO');
  });

  it('is read as the molfile it is', async () => {
    const got = await molfileOrSmiles(clipboardChemistryText(MOLFILE), async () => 'smiles route');
    expect(got?.split('\n')[0]).toBe('');
    expect(got?.split('\n')[3]).toMatch(/V2000$/);
  });

  it('every Paste SMILES path (canvas, sheet, document) trims it that way', () => {
    expect(main).not.toMatch(/readClipboardText\(\)\)\.trim\(\)/);
    expect(fn('async function pasteSmiles(')).toContain('clipboardChemistryText(await readClipboardText())');
    const cmds = main.split("'paste-smiles': async () => {").slice(1);
    expect(cmds.length).toBe(2);
    for (const c of cmds) expect(c.slice(0, 300)).toContain('clipboardChemistryText(await readClipboardText())');
  });
});

describe('a drawing copied in the browser and pasted into a Document or Sheet', () => {
  const nav = navigator as unknown as { clipboard?: unknown };
  const realClip = nav.clipboard;
  afterEach(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip }));

  it('the Paste menu takes the editable drawing even when its SMILES is on the clipboard as text', async () => {
    const doc = new Doc();
    doc.bulk(() => {
      const a = doc.addAtom(0, 0), b = doc.addAtom(14.4, 0);
      doc.addBond(a.id, b.id);
    });
    const json = nativeDrawingText(doc);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      readText: async () => 'CC',
      read: async () => [{ types: [WEB_NATIVE_FORMAT, 'text/plain'], getType: async () => ({ text: async () => json }) }],
    } });
    // (only a browser that keeps a page's own formats can hold the drawing beside the text; the
    // paste asks for the clipboard's other formats only there, since Safari and Firefox would ask
    // the person each time)
    const g = globalThis as { ClipboardItem?: unknown };
    const realItem = g.ClipboardItem;
    g.ClipboardItem = { supports: (t: string) => t.startsWith('web ') };
    const got = await readWebClipboard().finally(() => { g.ClipboardItem = realItem; });
    expect(got.kind).toBe('drawing');
    expect((got as { doc: Doc }).doc.atoms.size).toBe(2);
  });

  it('SMILES text with no drawing beside it is still read as text', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => 'CCO', read: async () => [] } });
    const got = await readWebClipboard();
    expect(got).toEqual({ kind: 'text', text: 'CCO' });
  });

  it('a sheet or document paste asks for the drawing before it settles for text', () => {
    for (const head of ['async function readCells(', 'async function readDocPaste(']) {
      const b = fn(head);
      const web = b.slice(b.indexOf('const text = e ?'));
      expect(web.indexOf('readPasteEvent(e, true)'), head).toBeGreaterThan(-1);
      expect(web.indexOf('readPasteEvent(e, true)'), head).toBeLessThan(web.indexOf('if (text) return { text }'));
    }
  });
});
