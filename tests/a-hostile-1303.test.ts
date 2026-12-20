// @vitest-environment jsdom
//
// Damaged or hostile text that used to hang, run out of stack or fill memory: typed or pasted LaTeX
// nested thousands deep, Word styles based on each other in a chain of thousands, and over-long
// labels and font names in chemistry files.

import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { layoutMath, parseMath, type MathNode } from '../src/document/math';
import { readSiDocx } from '../src/si/si-import-read';
import { MAX_CML_LABEL, readCml } from '../src/io/cml';
import { readCdxml } from '../src/io/cdxml';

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
  }, 120_000);

  it('stops at a loop in the chain', () => {
    const loop = '<w:style w:type="paragraph" w:styleId="s0"><w:name w:val="a"/><w:basedOn w:val="s1"/><w:rPr><w:i/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="s1"><w:name w:val="b"/><w:basedOn w:val="s0"/><w:rPr><w:b/></w:rPr></w:style>';
    const r = readSiDocx('example.docx', docx(loop));
    const run = r.paras.flatMap((p) => p.runs).find((x) => x.text.includes('Example'));
    expect(run?.bold).toBe(true);
    expect(run?.italic).toBe(true);
  });
});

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

  it('a CDXML font name of 100,000 letters is cut to 80', () => {
    const long = 'F'.repeat(100_000);
    const cdxml = `<?xml version="1.0"?><CDXML LabelFont="3" CaptionFont="3"><fonttable><font id="3" charset="iso-8859-1" name="${long}"/></fonttable><page><t p="5 5"><s font="3">hi</s></t></page></CDXML>`;
    const { doc } = readCdxml(cdxml);
    expect(doc.style.labelFont).toBe('F'.repeat(80));
    expect(doc.style.captionFont).toBe('F'.repeat(80));
  });
});
