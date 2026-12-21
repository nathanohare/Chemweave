// @vitest-environment jsdom
//
// Damaged or hostile text that used to hang, run out of stack or fill memory: typed or pasted LaTeX
// nested thousands deep, Word styles based on each other in a chain of thousands, and over-long
// labels and font names in chemistry files.

import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { layoutMath, mathText, parseMath, toOmml, type MathNode } from '../src/document/math';
import { readSiDocx } from '../src/si/si-import-read';
import { MAX_CML_LABEL, readCml } from '../src/io/cml';
import { readCdxml } from '../src/io/cdxml';
import { readScene } from '../src/io/chem-formats';
import { nestedDeeperThan, MAX_PART_NESTING } from '../src/io/xml';
import { Workbook } from '../src/sheet/workbook';
import { keepFileValues, fileValues } from '../src/io/xlsx-cached';
import { keyOf } from '../src/sheet/refs';

const measure = (t: string, s: number) => [...t].length * s * 0.5;

/** How deep a tree goes (in a loop: the tree under test may be deep). */
function depthOf(n: MathNode): number {
  let most = 0;
  const stack: [unknown, number][] = [[n, 1]];
  while (stack.length) {
    const [x, d] = stack.pop()!;
    if (!x || typeof x !== 'object') continue;
    most = Math.max(most, d);
    for (const v of Object.values(x as Record<string, unknown>)) {
      if (Array.isArray(v)) for (const k of v) stack.push([k, d + 1]);
      else if (v && typeof v === 'object') stack.push([v, d + 1]);
    }
  }
  return most;
}

describe('equations typed or pasted with thousands of levels', () => {
  const DEEP = 20_000;
  const cases: [string, string][] = [
    ['braces', '{'.repeat(DEEP) + 'x' + '}'.repeat(DEEP)],
    ['accents', '\\hat'.repeat(DEEP) + 'x'],
    ['scripts', 'a^{'.repeat(DEEP) + 'b' + '}'.repeat(DEEP)],
    ['brackets', '\\left('.repeat(DEEP) + 'x' + '\\right)'.repeat(DEEP)],
    ['fractions', '\\frac{'.repeat(DEEP) + '1}{2}'.repeat(DEEP)],
    ['roots', '\\sqrt['.repeat(DEEP) + '3' + ']{x}'.repeat(DEEP)],
  ];
  for (const [name, tex] of cases) {
    it(`reads and lays out ${name} nested ${DEEP} deep, the deepest levels as text`, () => {
      const tree = parseMath(tex);
      expect(depthOf(tree)).toBeLessThan(2_000);
      const box = layoutMath(tex, 12, 'serif', measure);
      expect(Number.isFinite(box.w)).toBe(true);
    });
  }

  // x^a^a^a… stacks each script on the one before it, with no braces to count
  for (const [name, piece] of [['superscripts', '^a'], ['subscripts', '_a'], ['both scripts', '^a_b']] as const) {
    it(`reads, lays out and writes ${name} chained ${DEEP} times, the last ones as text beside them`, () => {
      const tex = 'x' + piece.repeat(DEEP);
      expect(depthOf(parseMath(tex))).toBeLessThan(2_000);
      expect(Number.isFinite(layoutMath(tex, 12, 'serif', measure).w)).toBe(true);
      expect(toOmml(tex)).toContain('<m:s');
      expect(mathText(tex).length).toBeGreaterThan(DEEP);
    });
  }

  it('reads chains of scripts split across nested groups no deeper than one chain', () => {
    const tex = '{'.repeat(120) + 'x' + ('^a'.repeat(100) + '}').repeat(120);
    expect(depthOf(parseMath(tex))).toBeLessThan(2_000);
    expect(Number.isFinite(layoutMath(tex, 12, 'serif', measure).w)).toBe(true);
    expect(toOmml(tex)).toContain('<m:s');
    expect(mathText(tex)).toContain('a');
  });

  it('still stacks a short chain of scripts as LaTeX does', () => {
    expect(JSON.stringify(parseMath('x^a^b'))).not.toContain('"style":"text"');
  });

  it('keeps a matrix\'s cells and rows apart at every depth where it is still read as a matrix', () => {
    for (let n = 200; n < 260; n++) {
      const tree = parseMath('{'.repeat(n) + '\\begin{matrix}a&b\\\\c&d\\end{matrix}' + '}'.repeat(n));
      let node: unknown = tree, found: MathNode | undefined;
      const stack = [node];
      while (stack.length) {
        node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        if ((node as MathNode).t === 'matrix') { found = node as MathNode; break; }
        for (const v of Object.values(node as Record<string, unknown>)) stack.push(...(Array.isArray(v) ? v : [v]));
      }
      if (found?.t === 'matrix') expect(found.rows.map((r) => r.length), `${n} deep`).toEqual([2, 2]);
    }
  });

  it('still reads an ordinary equation as LaTeX', () => {
    expect(parseMath('\\frac{a}{b}')).toMatchObject({ t: 'frac' });
    // a few hundred levels typed: the deepest shown as their text, nothing lost
    const tree = JSON.stringify(parseMath('{'.repeat(400) + 'q' + '}'.repeat(400)));
    expect(tree).toContain('q');
  });
});

describe('Word styles each based on the next, thousands long', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  // (10,000 overflowed the stack when the chain was followed by a call per link; jsdom parses a
  // styles part this long slowly, hence the test's time)
  const N = 12_000;
  // s0 is based on s1, s1 on s2 … the last one bold: every style in the chain is bold through it
  const styles = Array.from({ length: N }, (_, i) => `<w:style w:type="paragraph" w:styleId="s${i}"><w:name w:val="s${i}"/>${i + 1 < N ? `<w:basedOn w:val="s${i + 1}"/>` : '<w:rPr><w:b/></w:rPr>'}</w:style>`).join('');
  const docx = (stylesXml: string) => zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:pPr><w:pStyle w:val="s0"/></w:pPr><w:r><w:t>Example text</w:t></w:r></w:p></w:body></w:document>`),
    'word/styles.xml': strToU8(`<?xml version="1.0"?><w:styles ${W}>${stylesXml}</w:styles>`),
  });

  it('reads the chain without running out of stack, and the look comes down it', () => {
    const r = readSiDocx('example.docx', docx(styles));
    expect(r.error).toBe('');
    const runs = r.paras.flatMap((p) => p.runs);
    expect(runs.map((x) => x.text).join('')).toContain('Example text');
    expect(runs.find((x) => x.text.includes('Example'))?.bold).toBe(true);
  }, 300_000);

  it('keeps the look of a style whose id is empty, as before', () => {
    const empty = '<w:style w:type="paragraph" w:default="1" w:styleId=""><w:name w:val="Normal"/><w:rPr><w:b/></w:rPr></w:style>';
    // (a paragraph with no style of its own takes the default one, here the style with the empty id)
    const r = readSiDocx('example.docx', zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>Example text</w:t></w:r></w:p></w:body></w:document>`),
      'word/styles.xml': strToU8(`<?xml version="1.0"?><w:styles ${W}>${empty}</w:styles>`),
    }));
    expect(r.paras.flatMap((p) => p.runs).find((x) => x.text.includes('Example'))?.bold).toBe(true);
  });

  it('stops at a loop in the chain', () => {
    const loop = '<w:style w:type="paragraph" w:styleId="s0"><w:name w:val="a"/><w:basedOn w:val="s1"/><w:rPr><w:i/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="s1"><w:name w:val="b"/><w:basedOn w:val="s0"/><w:rPr><w:b/></w:rPr></w:style>';
    const r = readSiDocx('example.docx', docx(loop));
    const run = r.paras.flatMap((p) => p.runs).find((x) => x.text.includes('Example'));
    expect(run?.bold).toBe(true);
    expect(run?.italic).toBe(true);
  });
});

/** A Marvin file of one molecule: these atoms, a carbon a9 after them, and `more` (bonds, groups) after its atoms. */
const marvin = (atoms: string, more = '') => `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray><atom id="a9" elementType="C" x2="0" y2="0"/>${atoms}</atomArray>${more}</molecule></MChemicalStruct></MDocument></cml>`;

describe('over-long text in chemistry files', () => {
  it('a CML atom whose elementType is 100,000 letters is labeled with the first MAX_CML_LABEL of them, quickly', () => {
    const long = 'x'.repeat(100_000);
    const cml = `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray><atom id="a1" elementType="${long}" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1" y2="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/></bondArray></molecule></cml>`;
    const t = performance.now();
    const got = readCml(cml);
    expect(performance.now() - t).toBeLessThan(2000);
    const label = got?.atoms.find((a) => a.label)?.label;
    expect(label).toBe('x'.repeat(MAX_CML_LABEL));
  });

  it('opening a CML or Marvin file cuts an over-long label as readCml does: elementType, alias and label', () => {
    const long = 'x'.repeat(200_000);
    const cmlNs = 'xmlns="http://www.xml-cml.org/schema"';
    const files: [string, 'cml' | 'mrv', string][] = [
      ['elementType', 'cml', `<cml ${cmlNs}><molecule id="m1"><atomArray><atom id="a1" elementType="${long}" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1" y2="0"/></atomArray></molecule></cml>`],
      ['label', 'cml', `<cml ${cmlNs}><molecule id="m1"><atomArray><atom id="a1" elementType="R" x2="0" y2="0"><label value="${long}"/></atom><atom id="a2" elementType="C" x2="1" y2="0"/></atomArray></molecule></cml>`],
      ['mrvAlias', 'mrv', `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray atomID="a1 a2" elementType="R C" mrvAlias="${long} 0" x2="0 1" y2="0 0"/></molecule></MChemicalStruct></MDocument></cml>`],
    ];
    for (const [what, format, text] of files) {
      const t = performance.now();
      const scene = readScene(format, text);
      expect(performance.now() - t, what).toBeLessThan(3000);
      const syms = scene?.mols.flatMap((m) => m.atoms.map((a) => a.sym)) ?? [];
      expect(syms.length, what).toBeGreaterThan(0);
      expect(Math.max(...syms.map((x) => x.length)), what).toBe(MAX_CML_LABEL);
    }
  });

  it('refuses a CML or Marvin file nested deeper than the app reads (6,000 levels) before parsing it', () => {
    const deep = (open: string, close: string) => `<cml xmlns="http://www.xml-cml.org/schema">${open.repeat(6_000)}${close.repeat(6_000)}</cml>`;
    const t = performance.now();
    expect(readCml(deep('<molecule>', '</molecule>'))).toBeNull();
    expect(readScene('cml', deep('<molecule>', '</molecule>'))).toBeNull();
    expect(readScene('mrv', deep('<MDocument>', '</MDocument>'))).toBeNull();
    expect(performance.now() - t).toBeLessThan(5000);
  });

  it('opening a Marvin file cuts an over-long R-group number and atom list as other labels', () => {
    const long = 'x'.repeat(200_000);
    const files: [string, string][] = [
      ['rgroupRef', marvin(`<atom id="a1" elementType="R" rgroupRef="${'7'.repeat(200_000)}" x2="0" y2="0"/>`)],
      ['NOT list', marvin(`<atom id="a1" elementType="L" mrvQueryProps="L!${'N!'.repeat(100_000)}O:" x2="0" y2="0"/>`)],
      ['list', marvin(`<atom id="a1" elementType="L" mrvQueryProps="L,${long},O:" x2="0" y2="0"/>`)],
    ];
    for (const [what, text] of files) {
      const scene = readScene('mrv', text);
      const syms = scene?.mols.flatMap((m) => m.atoms.map((a) => a.sym)) ?? [];
      expect(syms.length, what).toBeGreaterThan(0);
      expect(Math.max(...syms.map((x) => x.length)), what).toBeLessThanOrEqual(MAX_CML_LABEL);
      expect(Math.max(...syms.map((x) => x.length)), what).toBeGreaterThan(1);
    }
  });

  it('opening a Marvin file with an over-long title on a group shown expanded is quick, and an ordinary title is still the label', () => {
    const group = (title: string) => marvin('<atom id="a1" elementType="O" x2="1" y2="0"/><atom id="a2" elementType="C" x2="2" y2="0"/>',
      `<bondArray><bond atomRefs2="a9 a1" order="1"/><bond atomRefs2="a1 a2" order="1"/></bondArray><molecule molID="m2" id="sg1" role="SuperatomSgroup" atomRefs="a1 a2" title="${title}"/>`);
    // (OMe, methoxy: O and CH3, the two atoms of the group)
    expect(readScene('mrv', group('OMe'))?.mols[0].atoms.map((a) => a.sym)).toEqual(['C', 'OMe']);
    const t = performance.now();
    expect(readScene('mrv', group('x'.repeat(1_000_000)))?.mols[0].atoms.length).toBe(3);
    expect(performance.now() - t).toBeLessThan(2500);
  });

  it('a CDXML font name of 100,000 letters is cut to 80', () => {
    const long = 'F'.repeat(100_000);
    const cdxml = `<?xml version="1.0"?><CDXML LabelFont="3" CaptionFont="3"><fonttable><font id="3" charset="iso-8859-1" name="${long}"/></fonttable><page><t p="5 5"><s font="3">hi</s></t></page></CDXML>`;
    const { doc } = readCdxml(cdxml);
    expect(doc.style.labelFont).toBe('F'.repeat(80));
    expect(doc.style.captionFont).toBe('F'.repeat(80));
  });
});

describe('outside review of the damaged-files fixes', () => {
  it('counts the nesting of a damaged file as it will be parsed', () => {
    // (a '>' or end tag inside a quoted value of the DOCTYPE's internal subset is text, not markup)
    const DEEP = 6_000;
    const head = `<?xml version="1.0"?><!DOCTYPE CDXML [<!ATTLIST CDXML note CDATA "${'</group>'.repeat(DEEP)}">]>`;
    const text = `${head}<CDXML>${'<group>'.repeat(DEEP)}${'</group>'.repeat(DEEP)}</CDXML>`;
    expect(nestedDeeperThan(text, MAX_PART_NESTING)).toBe(true);
    expect(nestedDeeperThan(`${head}<CDXML><group/></CDXML>`, 10)).toBe(false);
    const t = performance.now();
    expect(() => readCdxml(text)).toThrow(/nested/);
    expect(performance.now() - t).toBeLessThan(3000);
  }, 120_000);

  it('keeps a spreadsheet\'s values quickly when its names each use the next many times over', () => {
    // no source needed: spreadsheet formula text, not chemistry. LENB is a function Chemweave does not
    // know, so the cell's own result is an error and the value from the file is kept.
    const F = 40;
    const wb = new Workbook(['S']);
    const s = wb.sheets[0];
    wb.build(() => { s.setInput(0, 1, `=LENB(5)*(${Array(F).fill('Lvl_1').join('+')})`); });
    wb.names.push({ name: 'Lvl_4', formula: '=S!A1' });
    for (let d = 3; d >= 1; d--) wb.names.push({ name: `Lvl_${d}`, formula: '=' + Array(F).fill(`Lvl_${d + 1}`).join('+') });
    const t = performance.now();
    keepFileValues(wb, new Map([[s, new Map([[keyOf(0, 1), { v: 2 }]])]]));
    expect(fileValues(wb)(s, keyOf(0, 1))).toBe(2);
    expect(performance.now() - t).toBeLessThan(4000);
  }, 120_000);
});
