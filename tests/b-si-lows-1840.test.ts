// @vitest-environment jsdom
// Small faults of SI Projects' schemes, the slides' Size box and parts kept for other programs.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { drawScheme, SCHEME_DEFAULTS, type DrawBox } from '../src/si/scheme-draw';
import { ACS_1996 } from '../src/style';
import { Doc, type Contents, type Shape } from '../src/model';
import { DAMAGED_KEPT, readKeptParts } from '../src/io/kept-parts';
import { PackageReader } from '../src/io/ooxml';
import { recoveryAction } from '../src/si/packed';
import { SlideTextRibbon } from '../src/ui/slide-text-ribbon';

const L = ACS_1996.bondLength;
const made = (draw: (d: Doc) => void): Contents => {
  const d = new Doc();
  d.style = { ...ACS_1996 };
  d.edit('draw', () => draw(d));
  return d.contents();
};
const ethane = (d: Doc): number[] => {
  const a = d.addAtom(0, 0), b = d.addAtom(L, 0);
  d.addBond(a.id, b.id);
  return [a.id, b.id];
};
const box = (contents: Contents): DrawBox => ({ contents, label: [], yieldText: '' });
/** A scheme with `top` in the conditions over its arrow, at `pct` of its size. */
const over = (top: Contents, pct: number): Contents =>
  drawScheme([box(made(ethane))], [{ top: [], bottom: [], products: [], topStructures: [top] }], { ...SCHEME_DEFAULTS, cond_structure_pct: pct }, 2000)!.contents;

describe('a structure made small in a scheme’s conditions', () => {
  const texts = made((d) => {
    ethane(d);
    d.addCaption({ x: 0, y: 2 * L, runs: [{ text: '(5 mol%)' }, { text: ' x', size: 20 }], justify: 'left', chem: false, wrap: 90 });
    d.addShape({ kind: 'rect', x1: 0, y1: 3 * L, x2: 3 * L, y2: 5 * L, text: { runs: [{ text: 'cat.', size: 12 }] } } as Omit<Shape, 'id'>);
  });

  it('takes the text beside it along', () => {
    const got = over(texts, 50), cap = got.captions[0];
    expect(cap.runs.map((r) => r.size)).toEqual([ACS_1996.captionSize / 2, 10]);
    expect(cap.wrap).toBe(45);
    expect(got.shapes[0].text!.runs[0].size).toBe(6);
  });

  it('takes the text of a table beside it along', () => {
    const table = { cols: [60, 60], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b', size: 8 }] }]] };
    const got = over(made((d) => { ethane(d); d.addShape({ kind: 'table', x1: 0, y1: 2 * L, x2: 120, y2: 2 * L + 20, table } as Omit<Shape, 'id'>); }), 50).shapes[0].table!;
    expect([got.cols, got.size, got.rows[0].map((c) => c.runs[0].size)]).toEqual([[30, 30], ACS_1996.captionSize / 2, [undefined, 4]]);
  });

  it('leaves the text as it is at full size', () => {
    const got = over(texts, 100), cap = got.captions[0];
    expect(cap.runs.map((r) => r.size)).toEqual([undefined, 20]);
    expect(cap.wrap).toBe(90);
    expect(got.shapes[0].text!.runs[0].size).toBe(12);
  });

  it('keeps a chiral flag put inside its box off the atom next to it', () => {
    // a wide U with the flag in it, 4 pt to the right of the bottom left corner's atom and above the bottom line
    const u = (pin: boolean) => made((d) => {
      const ids = [[0, 0], [0, 4 * L], [8 * L, 4 * L], [8 * L, 0]].map(([x, y]) => d.addAtom(x, y).id);
      ids.slice(1).forEach((id, i) => d.addBond(ids[i], id));
      const f = { x1: 4, y1: 4 * L - 24, x2: 30, y2: 4 * L - 6 };
      d.addShape({ kind: 'symbol', symbol: 'Absolute', ...f, ...(pin ? { pin: { on: 'atom', ref: [ids[1]], at: { x: 17, y: -15 }, hand: 1, was: { x: 17, y: 4 * L - 15 } } } : {}) } as Omit<Shape, 'id'>);
    });
    // (another atom nearer to its middle, but not to its box, isn't the one it goes by)
    const wide = made((d) => {
      for (const [x, y] of [[0, 0], [60, 60], [-60, -60], [17, -24]]) d.addAtom(x, y);
      d.addShape({ kind: 'symbol', symbol: 'Absolute', x1: 4, y1: -9, x2: 30, y2: 9 } as Omit<Shape, 'id'>);
    });
    const by = over(wide, 20);
    expect(by.shapes[0].x1 - by.atoms.slice(-4)[0].x).toBeCloseTo(4 * 0.2, 6);
    for (const pin of [true, false]) {
      const got = over(u(pin), 20), flag = got.shapes.find((s) => s.symbol === 'Absolute')!;
      const corner = got.atoms.slice(-4)[1];
      expect(flag.x1 - corner.x).toBeCloseTo(4 * 0.2, 6);
      expect(corner.y - flag.y2).toBeCloseTo(6 * 0.2, 6);
      if (pin) expect(flag.pin!.was.x).toBeCloseTo((flag.x1 + flag.x2) / 2, 6);
    }
  });
});

describe('parts a file keeps for other programs', () => {
  const read = (item: string, theme?: string) => {
    const rel = (...to: [string, string][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${to.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`).join('')}</Relationships>`;
    const pkg = new PackageReader(zipSync({
      '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
      '_rels/.rels': strToU8(rel(['officeDocument', 'word/document.xml'])),
      'word/document.xml': strToU8('<d/>'),
      'word/_rels/document.xml.rels': strToU8(rel(['customXml', '../customXml/item1.xml'], ['theme', 'theme1.xml'])),
      'customXml/item1.xml': strToU8(item), ...(theme ? { 'word/theme1.xml': strToU8(theme) } : {}),
    }));
    const notes: string[] = [];
    const kept = readKeptParts(pkg, { main: 'word/document.xml', theme: theme !== undefined, damaged: (n) => notes.push(n) });
    return { xml: kept?.xml?.map((x) => x.xml) ?? [], notes, ...(theme === undefined ? {} : { theme: kept?.theme?.xml }) };
  };

  it('are left out, with a note, when they declare entities, used or not', () => {
    for (const how of ['<!DOCTYPE a [<!ENTITY e "x">]>', '<!doctype a [<!entity e "x">]>']) {
      expect(read(`${how}<a>kept</a>`)).toEqual({ xml: [], notes: [DAMAGED_KEPT] });
    }
  });

  it('leave a theme that declares entities out too', () => {
    const theme = '<t:theme xmlns:t="http://schemas.openxmlformats.org/drawingml/2006/main"/>';
    expect(read('<a/>', theme)).toMatchObject({ theme, notes: [] });
    expect(read('<a/>', `<!DOCTYPE t [<!ENTITY e "x">]>${theme}`)).toMatchObject({ theme: undefined, notes: [DAMAGED_KEPT] });
  });

  it('are kept as they are otherwise, a plain DOCTYPE with them', () => {
    for (const item of ['<a>kept</a>', '<!DOCTYPE a><a>kept</a>', '<a>&lt;!ENTITY e "x"&gt;</a>', '<a><![CDATA[<!ENTITY e "x">]]></a>']) {
      expect(read(item)).toEqual({ xml: [item], notes: [] });
    }
  });
});

describe('the Size box of the slides’ text', () => {
  it('reads the whole of what is typed, and says when that is no size', () => {
    const format = vi.fn(() => true), say = vi.fn(), root = document.createElement('div');
    root.innerHTML = '<input data-tx="font"><input data-tx="size"><input type="color" data-tx="colour"><select data-tx="line"><option value="1">1</option></select>'
      + '<select data-tx="spacing"><option value="0">0</option></select><select data-tx="dir"><option value="horz">h</option></select>'
      + '<select data-tx="cols"><option value="1">1</option></select><select data-tx="fit"><option value="grow">g</option></select>';
    document.body.append(root);
    new SlideTextRibbon(root, { format, look: () => ({ style: {}, align: 'left', line: 1, defaultSize: 18 }), refocus: () => {}, nothing: () => {}, say, box: () => true, boxLook: () => null });
    const size = root.querySelector<HTMLInputElement>('[data-tx="size"]')!;
    const said = (text: string) => { size.value = text; size.dispatchEvent(new Event('change')); };
    for (const text of ['12,5', '1,000', 'big', '-4', '0', '0.5', '0x10', '1e2', 'Infinity', '900']) {
      said(text);
      expect(format, text).not.toHaveBeenCalled();
      expect(say, text).toHaveBeenLastCalledWith('Type a font size from 1 to 400 points.');
      expect(size.value).toBe('18');
    }
    say.mockClear();
    for (const [text, size] of [['12.5', 12.5], [' 14 pt ', 14], ['400', 400]] as const) {
      said(text);
      expect(format).toHaveBeenLastCalledWith({ kind: 'style', patch: { size } });
    }
    expect(say).not.toHaveBeenCalled();
    said('');
    expect(say).not.toHaveBeenCalled();
  });
});

describe('a working copy of an SI project whose delete was cut short', () => {
  it('is deleted at the next start, not offered back or kept for good', () => {
    const left = { working: '/w/1', modified: 0, mine: false, root: '' };
    const src = { file: null, title: '', opened: '', unsaved: true, stamp: null, root: '' };
    expect(recoveryAction({ ...left, deleting: true }, src, new Set())).toBe('discard');
    expect(recoveryAction({ ...left, deleting: false }, src, new Set())).toBe('skip');
    expect(recoveryAction({ ...left, deleting: true, mine: true }, src, new Set())).toBe('skip');
  });
});

describe('the message that a command’s drawing no longer shows', () => {
  it('has a subject that goes with "was not"', () => {
    // (the sentence is `${what} was not ${done}: …`, sameDrawing in main.ts)
    const calls = [...readFileSync('src/main.ts', 'utf8').matchAll(/= sameDrawing\(([^;\n]*)/g)].flatMap((m) => [...m[1].matchAll(/'([A-Z][^']*)'/g)].map((x) => x[1]));
    expect(calls.length).toBeGreaterThan(40);
    expect(calls.filter((x) => /^The /.test(x) && !/^The (change|SMILES)\b/.test(x) && (/s$/.test(x) || / and /.test(x)))).toEqual([]);
  });
});
