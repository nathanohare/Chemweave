// @vitest-environment jsdom
//
// Frozen prints. Chemweave saves prints and signatures in its files (a kept PowerPoint table's
// print, a Word table's, a chart's, a paragraph's kept settings, a structure's descriptor
// signature) and compares them when the file is opened again. A change to how one is worked out
// makes every file saved before it stop matching: the kept copy is dropped, a name is marked out of
// date, a table loses its look. That happened again and again in one week (#1245, #1263, #1265,
// #1266, #1319). Each value below was taken from the build of 2026-12-21 and is what files saved by
// that build hold; each must still be taken as matching the same input, by the function's own
// matcher where it has one (wordTablePrintMatches, chartPrintMatches, sameSig, descriptorSigNow).
//
// When a print has to change: keep accepting the old one in its matcher (a version mark, as
// chartPrint's "v2." or the "L" of a print with links), then ADD the new value beside the old one
// here. Never edit or delete a frozen value (npm run precheck fails on a branch that does): it is
// what is in people's files. These are format values, not chemistry facts, so they come from the
// code itself (no source needed: they are the code's own output as saved in files on that date).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { fragment, textPrint, spPrPrint, slideTablePrint, wordTablePrint, wordTablePrintMatches, chartPrintXml, chartPrintMatches } from '../src/io/native-print';
import { paraSig, sameSig } from '../src/io/pptx-keep';
import { descriptorSig, descriptorSigNow } from '../src/editor/attached';
import { Doc, type Attachment, type ParaStyle } from '../src/model';

let RDKit: unknown;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); (globalThis as { RDKit?: unknown }).RDKit ??= RDKit; }, 30000);

const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const TX_BODY = `<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-US" b="1" sz="1800"/><a:t>Methyl </a:t></a:r><a:r><a:rPr lang="en-US" b="1" sz="1800"/><a:t>benzoate</a:t></a:r><a:br/><a:r><a:rPr i="1"/><a:t>second line</a:t></a:r></a:p></p:txBody>`;
const SP_PR = `<p:spPr><a:xfrm><a:off x="1" y="2"/><a:ext cx="3" cy="4"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="1A7F7A"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr>`;
const SLIDE_TABLE = `<a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid><a:gridCol w="100"/><a:gridCol w="100"/></a:tblGrid><a:tr h="10"><a:tc gridSpan="2"><a:txBody><a:bodyPr/><a:p><a:r><a:rPr b="1"/><a:t>Yield</a:t></a:r></a:p></a:txBody><a:tcPr marL="91440"/></a:tc><a:tc hMerge="1"><a:txBody><a:bodyPr/><a:p/></a:txBody><a:tcPr/></a:tc></a:tr><a:tr h="10"><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>1a</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="EEEEEE"/></a:solidFill></a:tcPr></a:tc><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>85%</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc></a:tr></a:tbl>`;
const WORD_TABLE = `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:fill="D9D9D9"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Entry</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:rPr><w:i/><w:vertAlign w:val="superscript"/></w:rPr><w:t>a</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:ins w:id="1" w:author="Researcher"><w:r><w:t>92</w:t></w:r></w:ins></w:p></w:tc></w:tr></w:tbl>`;
const CHART = `<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ${A}><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>Yield</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>Sheet1!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Run 1</c:v></c:pt></c:strCache></c:strRef></c:tx><c:spPr><a:solidFill><a:srgbClr val="1A7F7A"/></a:solidFill></c:spPr><c:cat><c:strRef><c:f>Sheet1!$A$2:$A$3</c:f><c:strCache><c:ptCount val="2"/><c:pt idx="0"><c:v>A</c:v></c:pt><c:pt idx="1"><c:v>B</c:v></c:pt></c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>Sheet1!$B$2:$B$3</c:f><c:numCache><c:ptCount val="2"/><c:pt idx="0"><c:v>40</c:v></c:pt><c:pt idx="1"><c:v>85</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea><c:legend><c:legendPos val="r"/></c:legend></c:chart></c:chartSpace>`;
const PARA: ParaStyle = { list: 'bullet', level: 1, indent: 18, bullet: '•', align: 'ctr' } as ParaStyle;

/** A benzene ring with a methyl and a label, as a descriptor signature is taken of. */
function ringDoc(): { doc: Doc; atoms: Set<number> } {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * 14, Math.sin((i * Math.PI) / 3) * 14));
    ring.forEach((a, i) => doc.addBond(a.id, ring[(i + 1) % 6].id, i % 2 ? 1 : 2));
    const me = doc.addAtom(42, 0);
    const o = doc.addAtom(-28, 0, 8, { label: 'OMe' });
    doc.addBond(ring[0].id, me.id);
    doc.addBond(ring[3].id, o.id);
  });
  return { doc, atoms: new Set([...doc.atoms.keys()]) };
}

interface Frozen {
  /** What the print is of. */
  what: string;
  /** The values files hold, oldest first (only ever added to). */
  frozen: string[];
  /** Whether a value stored in a file is taken as this input's print now. */
  matches: (stored: string) => boolean;
  /** The print the code makes now, for the message when one stops matching. */
  now: () => string;
}

const el = (xml: string) => fragment(xml);

export const FROZEN: Frozen[] = [
  {
    what: 'DrawingML text print (textPrint), kept slide text',
    frozen: ['6.32678290'],
    matches: (s) => s === textPrint(el(TX_BODY)),
    now: () => textPrint(el(TX_BODY)),
  },
  {
    what: 'shape outline print (spPrPrint geom)',
    frozen: ['1.6d50acbc'],
    matches: (s) => s === spPrPrint(el(SP_PR), 'geom'),
    now: () => spPrPrint(el(SP_PR), 'geom'),
  },
  {
    what: 'shape look print (spPrPrint look)',
    frozen: ['2.7002ba9c'],
    matches: (s) => s === spPrPrint(el(SP_PR), 'look'),
    now: () => spPrPrint(el(SP_PR), 'look'),
  },
  {
    what: 'PowerPoint table text print (slideTablePrint text)',
    frozen: ['6.171464c3'],
    matches: (s) => s === slideTablePrint(el(SLIDE_TABLE)).text,
    now: () => slideTablePrint(el(SLIDE_TABLE)).text,
  },
  {
    what: 'PowerPoint table frame print (slideTablePrint frame)',
    frozen: ['7.cb691b07'],
    matches: (s) => s === slideTablePrint(el(SLIDE_TABLE)).frame,
    now: () => slideTablePrint(el(SLIDE_TABLE)).frame,
  },
  {
    what: 'Word table print (wordTablePrint, through wordTablePrintMatches)',
    frozen: ['i15.471cdee0'],
    matches: (s) => wordTablePrintMatches(s, el(WORD_TABLE)),
    now: () => wordTablePrint(el(WORD_TABLE)),
  },
  {
    what: 'chart print (chartPrintXml, through chartPrintMatches)',
    frozen: ['v2.1.3cf17f84'],
    matches: (s) => { const print = chartPrintXml(CHART, 400, 300); return chartPrintMatches(s, { print, legacyPrint: '' }); },
    now: () => chartPrintXml(CHART, 400, 300),
  },
  {
    what: "kept paragraph settings' signature (paraSig, through sameSig)",
    frozen: ['["bullet",1,18,false,"•","","ctr"]'],
    matches: (s) => sameSig(s, paraSig(PARA, 'l')),
    now: () => paraSig(PARA, 'l'),
  },
  {
    what: 'structure descriptor signature (descriptorSig, through descriptorSigNow)',
    frozen: ['f6cmge251y6c'],
    matches: (s) => { const g = ringDoc(); return descriptorSigNow(g.doc, { sig: s, role: 'descriptor', show: ['formula'] } as unknown as Attachment, g.atoms).current; },
    now: () => { const g = ringDoc(); return descriptorSig(g.doc, g.atoms, undefined, undefined, false); },
  },
];

describe('frozen prints: what files saved by earlier builds hold still matches', () => {
  for (const f of FROZEN) {
    it(f.what, () => {
      for (const stored of f.frozen) {
        expect(f.matches(stored), `${f.what}: a file saved with ${JSON.stringify(stored)} no longer matches (now ${JSON.stringify(f.now())}). Make the matcher accept the old print too (a version mark), then add the new print to "frozen"; never edit or delete a frozen value.`).toBe(true);
      }
    });
  }

  it("the newest frozen value of each is today's print, so a new form is added here when it starts", () => {
    for (const f of FROZEN) expect(f.frozen.at(-1), `${f.what}: the code now makes ${JSON.stringify(f.now())}; add it to "frozen" (after its matcher still accepts the older ones)`).toBe(f.now());
  });
});
