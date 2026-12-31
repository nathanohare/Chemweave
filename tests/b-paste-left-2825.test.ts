// @vitest-environment jsdom
//
// Pasted cells and text, Lock Structures, repeat brackets and printing a selection: small faults left from reviews
// (coordinators #2825, #2832, #2833). The style rules are those of CSS (CSS Fonts Module Level 4 §2.7, CSS Text Module Level 3 §2.1).
// (no source needed for chemistry: the drawings are plain chains, their atoms counted by hand)
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import ts from 'typescript';
import { Editor } from '../src/editor/editor';
import { keptRepeatGroups, labelBrackets, pairsOf, withoutStrays } from '../src/chem/polymer';
import { repeatReadings } from '../src/chem/bracket-refit';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { parseHtmlTable } from '../src/io/table-clip';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { Renderer, withMeasure } from '../src/render/renderer';
import { chosenCells } from '../src/sheet/text-run';
import { Workbook } from '../src/sheet/workbook';
import { hasFormatting, htmlToRich } from '../src/text/html';
import { arialWidth } from '../src/text-metrics';

window.requestAnimationFrame = () => 0;

const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
/** A function of the main program, by the start of its declaration, with what it uses given. */
const ofMain = <T>(start: string, name: string, deps: Record<string, unknown>): T => {
  const at = main.indexOf(`\n${start}`) + 1;
  expect(at).toBeGreaterThan(0);
  const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
};
const editor = (doc: Doc) => {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
};
/** Two atoms, an arrow and two atoms more (a scheme), or the first two alone. */
const draw = (doc: Doc, y: number, scheme = true) => doc.edit('Draw', () => {
  const L = doc.style.bondLength;
  const pair = (x: number, at: number) => doc.addBond(doc.addAtom(x, at).id, doc.addAtom(x + 0.8 * L, at - 0.7 * L).id);
  pair(100, y);
  if (!scheme) return;
  doc.addArrow({ tail: { x: 100 + 2 * L, y }, head: { x: 100 + 5 * L, y }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
  pair(100 + 6 * L, y + 0.9 * L);
});

describe('Pasted text', () => {
  const run = (html: string) => { const { text: _, ...look } = htmlToRich(html)!.runs[0]; return look; };
  it('does not take a font’s name for small capitals, nor drop capitals for a word CSS does not know', () => {
    expect(run('<p style="font: 16px \'small-caps\'">a</p>')).toEqual({});
    expect(run('<p style="font-variant: \'small-caps\'">a</p>')).toEqual({});
    expect(run('<p style="font: small-caps 16px Arial">a</p>')).toEqual({ smallCaps: true });
    expect(run('<div style="text-transform: uppercase"><p style="text-transform: shout">a</p></div>')).toEqual({ allCaps: true });
    expect(run('<div style="font-variant: small-caps"><p style="font-variant: shout">a</p></div>')).toEqual({ smallCaps: true });
    expect(run('<div style="text-transform: uppercase"><p style="text-transform: none">a</p></div>')).toEqual({});
  });
  it('keeps the bold, italic, size and font that font: says, the later of it and its parts counting', () => {
    expect(run('<p style="font: italic bold 12pt/1.2 \'Times New Roman\', serif">a</p>')).toEqual({ bold: true, italic: true });
    expect(htmlToRich('<p style="font: 12pt / 1.5 \'Times New Roman\', serif">a</p>', { keepFonts: true })!.runs[0]).toMatchObject({ size: 12, font: 'Times New Roman' });
    expect([run('<p style="font-weight: bold; font: 12px Arial">a</p>'), run('<p style="font: 12px Arial; font-weight: bold">a</p>')]).toEqual([{}, { bold: true }]);
    // (as the text around it is, which a page's reset often says)
    for (const word of ['inherit', 'unset']) expect(htmlToRich(`<b><i><span style="font: ${word}; text-transform: ${word}">a</span></i></b>`, { keepFonts: true })!.runs[0]).toEqual({ text: 'a', bold: true, italic: true });
    expect(htmlToRich('<p style="font: bold 12px/calc(1em + 2px) Arial">a</p>', { keepFonts: true })!.runs[0]).toMatchObject({ bold: true, font: 'Arial' });
    expect(htmlToRich('<p style="font: bold 12px var(--f, Arial)">a</p>', { keepFonts: true })!.runs[0].font).toBeUndefined();
    // (what CSS can't read says nothing)
    expect(run('<b style="font: 700 Arial">a</b>')).toEqual({ bold: true });
    expect([run('<b style="font: var(--w) 14px Arial">a</b>'), run('<b style="font: -12px Arial">a</b>')]).toEqual([{ bold: true }, { bold: true }]);
  });
  it('is as the text around it is where a bold or italic tag says so itself', () => {
    expect([run('<b style="font-weight: inherit">a</b>'), run('<i style="font-style: unset">a</i>'), run('<em style="font: inherit">a</em>')]).toEqual([{}, {}, {}]);
    expect([run('<b><b style="font-weight: inherit">a</b></b>'), run('<b style="font-weight: revert">a</b>')]).toEqual([{ bold: true }, { bold: true }]);
  });
});

describe('Pasted cells', () => {
  const looks = (html: string) => parseHtmlTable(html)!.map((r) => r.map((c) => { const { text: _, ...look } = (c as { runs: { text: string }[] }).runs[0]; return look; }));
  it('keep font: and take font-variant said twice in its order', () => {
    expect(looks('<table><tr><td style="font: bold 12pt Arial">a</td><td style="font-variant-caps: small-caps; font-variant: normal">b</td><td style="font-variant: normal; font-variant-caps: small-caps">c</td></tr></table>'))
      .toEqual([[{ bold: true }, {}, { smallCaps: true }]]);
  });
  it('have the color, underline and strikethrough of their row, section or table', () => {
    expect(looks('<table style="color: #ff0000"><tbody style="text-decoration: underline"><tr style="text-decoration: line-through"><td>a</td><td style="color: #0000ff; text-decoration: none">b</td></tr></tbody></table>'))
      .toEqual([[{ color: '#ff0000', underline: true, strike: true }, { color: '#0000ff', underline: true, strike: true }]]);
    // (and of what the table is in, but not pale text of a dark page, which would not show)
    expect(looks('<div style="color: #ff0000"><p style="text-decoration: line-through"></p><span style="text-decoration: underline"><table><tr><td>a</td></tr></table></span></div>')).toEqual([[{ color: '#ff0000', underline: true }]]);
    expect(looks('<div style="color: #ffffff"><table><tr><td>a</td></tr></table></div>')).toEqual([[{}]]);
    expect(looks('<div style="color: #ff0000"><div style="color: #ffffff"><table><tr><td>a</td></tr></table></div></div>')).toEqual([[{}]]);
    // (not the page's own color, which a browser writes on all it copies)
    expect(looks('<table><tr style="color: rgb(33, 37, 41); -webkit-text-stroke-width: 0px"><td>a</td></tr></table>')).toEqual([[{}]]);
  });
  it('have the capitals, bold and italic set on their row or table, unless they say otherwise', () => {
    expect(looks('<table><tr style="font-weight: bold"><td style="font: inherit"><span style="font: inherit">a</span></td></tr></table>')).toEqual([[{ bold: true }]]);
    expect(looks('<table style="text-transform: uppercase"><tr style="font-weight: bold"><td>a</td><td style="font-weight: normal; text-transform: none">b</td></tr><tr><td style="font-style: italic">c</td></tr></table>'))
      .toEqual([[{ bold: true, allCaps: true }, {}], [{ italic: true, allCaps: true }]]);
  });
});

describe('Text copied from inside a page’s code block', () => {
  // (as Chromium writes it: the block with all its computed style, and what is in it with its own)
  const block = (inside: string, more = '') => `<pre id="x" style="font-weight: 400; text-transform: none; -webkit-text-stroke-width: 0px; white-space: pre;"><code class="lang smi" style="font-family: monospace;${more}">${inside}</code></pre>`;
  it('has no formatting of its own, and has it once a part of it looks another way', () => {
    // (the page's own reset, and the colors it gives the parts of code)
    for (const more of ['', ' font-size: inherit; color: inherit;', ' font: inherit;', ' font: 14px monospace;']) expect(hasFormatting(block('C<span class="n" style="color: rgb(0, 0, 255)">C</span>O', more)), more).toBe(false);
    expect([block('C<b>C</b>O'), block('CCO', ' font: bold 14px monospace;'), block('CCO').replace(/pre|code/g, 'div').replace('monospace;', 'monospace; color: rgb(200, 0, 0);'), '<pre>CCO</pre>', '<span class="a">CCO</span>'].map((h) => hasFormatting(h))).toEqual([true, true, true, true, true]);
    // (thousands of elements one inside another: looked at once each)
    const deep = block(`${'<span style="color: inherit">'.repeat(1500)}C${'</span>'.repeat(1500)}`), from = performance.now();
    expect(hasFormatting(deep)).toBe(false);
    expect(performance.now() - from).toBeLessThan(4000);
  });
});

describe('Lock Structures', () => {
  const tidy = <T>(f: () => T): T => withMeasure((t, z) => arialWidth(t, z), f);
  const command = (doc: Doc, ed: Editor) => ofMain<(name: string) => boolean>('function lockedCommand(', 'lockedCommand', { doc, editor: ed });
  const at = (doc: Doc) => [...doc.atoms.values()].map((a) => [a.x, a.y]);
  it('lets Smart Clean and Clean Up and Orient work on a scheme drawn since', () => {
    const doc = new Doc(), ed = editor(doc);
    ed.structuresLocked = true;
    draw(doc, 100);
    expect([command(doc, ed)('smart-clean'), command(doc, ed)('clean-up-reaction-orient'), ed.smartCleanHeld()]).toEqual([false, false, null]);
    const was = at(doc);
    expect(tidy(() => ed.cleanUpAndOrient([]))).not.toBe(false);
    expect(at(doc)).not.toEqual(was);
  });
  it('still holds a scheme that was there, and the structures drawn since are tidied alone', () => {
    const doc = new Doc();
    draw(doc, 100);
    const ed = editor(doc);
    ed.structuresLocked = true;
    expect([command(doc, ed)('smart-clean'), command(doc, ed)('clean-up-reaction-orient'), ed.smartCleanHeld()]).toEqual([true, true, 'all']);
    const was = at(doc);
    expect(tidy(() => ed.cleanUpAndOrient([]))).toBe(false);
    draw(doc, 400, false);
    expect([command(doc, ed)('smart-clean'), ed.smartCleanHeld()]).toEqual([false, 'scheme']);
    tidy(() => ed.cleanUp([]));
    expect(at(doc).slice(0, was.length)).toEqual(was);
    // (and a whole scheme drawn since is laid out beside it, at the first press)
    draw(doc, 700);
    const arrows = () => [...doc.arrows.values()].map((a) => [a.tail.x, a.head.x]), stood = arrows();
    expect([command(doc, ed)('clean-up-reaction-orient'), ed.smartCleanHeld()]).toEqual([false, null]);
    expect(tidy(() => ed.smartCleanScheme([]))).toBe('tidied');
    expect([arrows()[0], at(doc).slice(0, was.length)]).toEqual([stood[0], was]);
    expect(arrows()[1]).not.toEqual(stood[1]);
  });
  it('leaves a step alone that ends at a structure of one held, which would move onto its arrow', () => {
    const doc = new Doc(), L = doc.style.bondLength, ed = editor(doc);
    const pair = (x: number, y: number) => doc.edit('Draw', () => { doc.addBond(doc.addAtom(x, y).id, doc.addAtom(x + 0.8 * L, y - 0.7 * L).id); });
    const arrow = (x: number) => doc.edit('Draw', () => { doc.addArrow({ tail: { x, y: 100 }, head: { x: x + 3 * L, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }); });
    // (the last of three structures was there, the first two and both arrows are drawn since)
    pair(100 + 13 * L, 100);
    ed.structuresLocked = true;
    pair(100, 100); arrow(100 + 2 * L); pair(100 + 6.6 * L, 100 + 0.9 * L); arrow(100 + 9 * L);
    const was = at(doc);
    tidy(() => ed.cleanUpReaction());
    expect(at(doc)).toEqual(was);
    tidy(() => ed.cleanUpAndOrient([]));
    expect(at(doc)).toEqual(was);
  });
  it('turns no structure whose repeat brackets would then hold other atoms', () => {
    const doc = new Doc(), ed = editor(doc);
    // (a chain in brackets with a counterion below it, in the same pair)
    doc.edit('Draw', () => {
      const ids = [0, 1, 2, 3].map((k) => doc.addAtom(k * 12.5, k % 2 ? 7.2 : 0).id);
      for (const k of [1, 2, 3]) doc.addBond(ids[k - 1], ids[k]);
      doc.addAtom(18, 24, 17);
      for (const s of bracketsAround({ x1: 6, y1: -8, x2: 31, y2: 32 }, 'square', { pad: 0 } as never)) doc.addShape(s);
      doc.updateShape([...doc.shapes.keys()][1], { repeat: '3' });
    });
    const chain = [...doc.atoms.keys()].slice(0, 4), was = at(doc), read = JSON.stringify([...repeatReadings(doc)]);
    // (a quarter turn about the middle of the chain)
    ed.reorient([{ atoms: chain, f: (p) => ({ x: 18.75 - (p.y - 3.6), y: 3.6 + (p.x - 18.75) }), mirror: false }]);
    expect(JSON.stringify([...repeatReadings(doc)])).toBe(read);
    expect([at(doc), ed.turnHeld]).toEqual([was, true]);
  });
});

describe('Repeat brackets with a loose hydrogen in them and a hydrogen bond across them', () => {
  /** Butane with its two middle carbons in brackets labeled 3, a hydrogen bonded to nothing between them, and water beside it. */
  const drawn = () => {
    const doc = new Doc(), chain: number[] = [];
    doc.edit('Draw', () => {
      for (let k = 0; k < 4; k++) { chain.push(doc.addAtom(k * 12.5, k % 2 ? 7.2 : 0).id); if (k) doc.addBond(chain[k - 1], chain[k]); }
      doc.addAtom(18, -10, 1);
      doc.addBond(chain[1], doc.addAtom(12.5, 40, 8).id, 1, 'hydrogen');
      for (const s of bracketsAround({ x1: 6, y1: -14, x2: 31, y2: 14 }, 'square', { pad: 0 } as never)) doc.addShape(s);
      doc.updateShape([...doc.shapes.keys()][1], { repeat: '3' });
    });
    return doc;
  };
  const group = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml').getElementsByTagName('bracketedgroup')[0];
  it('are written to a ChemDraw file with the atoms and bonds they repeat only', () => {
    const g = group(writeCdxml(drawn()));
    expect([g.getAttribute('BracketedObjectIDs')!.split(' ').length, g.getElementsByTagName('crossingbond').length]).toEqual([2, 2]);
  });
  it('leave a file that lists them all as it was', () => {
    const xml = writeCdxml(drawn()), doc = readCdxml(xml).doc, h = [...doc.atoms.values()].find((a) => a.z === 1)!, id = /<n id="(\d+)"[^>]*Element="1"/.exec(xml)![1];
    expect(h).toBeTruthy();
    const listed = xml.replace(/BracketedObjectIDs="([^"]*)"/, `BracketedObjectIDs="$1 ${id}"`), back = readCdxml(listed).doc;
    expect(group(writeCdxml(back)).getAttribute('BracketedObjectIDs')).toBe(group(listed).getAttribute('BracketedObjectIDs'));
    // (and one written here is read and saved again the same)
    expect(group(writeCdxml(doc)).outerHTML).toBe(group(xml).outerHTML);
  });
  it('are told by Polymer or Repeat Brackets with those only', async () => {
    const doc = drawn(), said: string[] = [];
    await ofMain<() => Promise<void>>('async function setRepeatGroup(', 'setRepeatGroup', {
      doc, editor: { sel: { shapes: new Set(doc.shapes.keys()) }, changed: () => {} }, flash: (m: string) => said.push(m), WHY: {}, pairsOf, labelBrackets, withoutStrays,
      everyRepeatGroup: keptRepeatGroups, sameDrawing: () => ({ left: () => false }), ask: async () => ({ text: '3' }),
    })();
    expect(said).toEqual(['2 atoms in the repeat unit, joined by 2 bonds crossing the brackets.']);
  });
});

it('a selection to print takes an empty merged block whole that text runs over into', () => {
  const wb = new Workbook(), s = wb.sheets[0];
  // (A1's text runs on over B1 and C1; C3:E3 is merged, and in use to its first row only)
  wb.edit('t', () => { s.setInput(0, 0, 'a long text'); s.setInput(2, 0, 'b'); s.merges.push({ r1: 2, c1: 2, r2: 2, c2: 4 }); });
  expect(chosenCells(s, { r1: 0, c1: 0, r2: 20, c2: 9 }, () => 200)).toMatchObject({ r2: 2, c2: 4 });
});
