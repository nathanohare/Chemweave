// @vitest-environment jsdom
//
// Coordinators batch #1026: chemistry file format low-severity fixes (KET, MRV, CDXML, CDX,
// molfiles, RXN, Chem4Word CML, Find Structure in Files, crystal citations and kept-object keys).
// Every test input is built here in code; chemistry values cite their published source in a comment.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Doc, keptKey } from '../src/model';
import { ACS_1996 } from '../src/style';
import {
  drawingMolfileToKeep, molfileToKeep, molNoteSentences, queryNotes, readKet, readMolfile,
  readRxnFile, readScene, writeKetFile, type MolNoteSource, type QueryCounts,
} from '../src/io/chem-formats';
import { readCdxml, INSIDE_TAG, PIN_TAG, GLUE_TAG, MORPH_TAG, RING_TAG } from '../src/io/cdxml';
import { MORE_TAG } from '../src/io/cdxml-more';
import { ATTACH_TAG } from '../src/editor/attached';
import { renameOwnTagValue, writeCdxml } from '../src/io/cdxml-write';
import { readCml, writeCml } from '../src/io/cml';
import { cdxmlToCdx } from '../src/io/cdx';
import { savableChar, toSymbolPieces } from '../src/richtext';
import { docxDepsWith } from '../src/io/office-options';
import { writeDocx } from '../src/io/docx-write';
import { newDocument, objectRun, paraFromStyle, runStyleOf } from '../src/document/document';
import { writePptx } from '../src/io/pptx-write';
import { defaultMaster, WIDE } from '../src/deck/deck';
import { writeXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { foundInFile, saltMolfile, type FileReaders } from '../src/library/structures';
import { emptyIndex, searchFiles } from '../src/library/file-index';
import { readSdf } from '../src/io/sheet-files';
import { groupsAsInMolblock, parseRxn } from '../src/chem/reaction-io';
import { toMolfile } from '../src/chem/molfile';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type SiCompound } from '../src/si/project';
import { SiMode } from '../src/ui/si-mode';

const L = ACS_1996.bondLength;

describe('KET R-group properties on write', () => {
  it('preserves charge, isotope, radical, map number and enhanced stereo on numbered R-groups', () => {
    const d = new Doc();
    d.edit('r', () => {
      const c = d.addAtom(0, 0, 6);
      const r = d.addAtom(L, 0, 6, { label: 'R1', charge: 1, isotope: 13, radical: 'doublet', mapNo: 2, enhStereo: { type: 'and', group: 1 } });
      d.addBond(c.id, r.id);
    });
    const ket = writeKetFile(d).text;
    const back = readKet(ket)!;
    expect(back.mols[0].atoms[1]).toMatchObject({ sym: 'R1', charge: 1, iso: 13, rad: 2, map: 2, enh: { type: 'and', group: 1 } });
  });

  it('still writes a plain numbered R-group as an rg-label', () => {
    const d = new Doc();
    d.edit('r', () => {
      const c = d.addAtom(0, 0, 6);
      const r = d.addAtom(L, 0, 6, { label: 'R1' });
      d.addBond(c.id, r.id);
    });
    const json = JSON.parse(writeKetFile(d).text);
    expect(json.mol0.atoms[1]).toMatchObject({ type: 'rg-label', $refs: ['rg-1'] });
  });
});

describe('MRV query atoms/atom lists/query bonds and CDXML element lists narrowing notes', () => {
  it('counts and reports Marvin atom lists, NOT lists, empty lists, query atoms and query bonds', () => {
    const mrv = `<?xml version="1.0"?>
<cml xmlns="http://www.chemaxon.com"><MDocument><MChemicalStruct><molecule id="m1">
  <atomArray>
    <atom id="a1" elementType="L" mrvQueryProps="L,N,O:" x2="0" y2="0"/>
    <atom id="a2" elementType="L" mrvQueryProps="!L,F,Cl:" x2="1.5" y2="0"/>
    <atom id="a3" elementType="L" mrvQueryProps="L,:" x2="3" y2="0"/>
    <atom id="a4" elementType="C" mrvQueryProps="0:s2;" x2="4.5" y2="0"/>
  </atomArray>
  <bondArray>
    <bond id="b1" atomRefs2="a1 a2" order="1"/>
    <bond id="b2" atomRefs2="a2 a3" order="1" queryType="SD"/>
    <bond id="b3" atomRefs2="a3 a4" order="1"/>
  </bondArray>
</molecule></MChemicalStruct></MDocument></cml>`;
    const scene = readScene('mrv', mrv)!;
    expect(scene.mols[0].atoms.map((a) => a.sym)).toEqual(['N', 'NOT [F,Cl]', 'A', 'C']);
    expect(scene.queryAtoms).toBe(1);
    expect(scene.queryNotLists).toBe(1);
    expect(scene.queryEmptyLists).toBe(1);
    expect(scene.queryProps).toBe(1);
    expect(scene.queryBonds).toBe(1);
    const notes = queryNotes(scene).join(' | ');
    expect(notes).toContain('1 atom list was read as its first element');
    expect(notes).toContain('1 NOT atom list was kept as text');
    expect(notes).toContain('1 empty atom list was read as A, any atom');
    expect(notes).toContain('1 query atom was read as a plain atom');
    expect(notes).toContain('1 query bond was read as a single bond');
  });

  it('adds a note when opening a CDXML file containing ChemDraw element lists', () => {
    const xml = `<?xml version="1.0"?><CDXML><page id="1"><fragment id="2">
      <n id="3" p="10 10"/><n id="4" p="24 10" NodeType="ElementList" ElementList="7 8 16"><t p="24 10"><s font="3" size="10">[N,O,S]</s></t></n>
      <n id="5" p="38 10" NodeType="ElementListNickname" ElementList="9 17 35 53"><t p="38 10"><s font="3" size="10">Hal</s></t></n>
      <b id="6" B="3" E="4"/><b id="7" B="4" E="5"/>
    </fragment></page></CDXML>`;
    const { stats } = readCdxml(xml);
    expect((stats.notes ?? []).join(' ')).toMatch(/2 element lists in this file are kept as plain labels/);
  });
});

describe('Find Structure in Files narrowing notes', () => {
  const v3000List = [
    '', '  test', '', '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0',
    'M  V30 BEGIN ATOM', 'M  V30 1 C 0 0 0 0', 'M  V30 2 [N,O] 1 0 0 0', 'M  V30 END ATOM',
    'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 END BOND',
    'M  V30 END CTAB', 'M  END',
  ].join('\n');

  const readers: FileReaders = {
    document: async () => { throw new Error('unused'); },
    sheet: async (bytes, name, query) => readSdf(new TextDecoder().decode(bytes), name, undefined, [], { query }).book,
    slides: async () => [],
  };

  it('collects query narrowing counts from foundInFile for mol and sdf files and keeps them in searchFiles', async () => {
    const qMol: QueryCounts = {};
    await foundInFile(new TextEncoder().encode(v3000List), 'q.mol', readers, qMol);
    expect(qMol.queryAtoms).toBe(1);

    const qSdf: QueryCounts = {};
    await foundInFile(new TextEncoder().encode(`${v3000List}\n$$$$\n`), 'q.sdf', readers, qSdf);
    expect(qSdf.queryAtoms).toBe(1);

    const ix = emptyIndex();
    const file = { path: '/f/q.mol', size: v3000List.length, modified: 1000 };
    const deps = {
      read: async () => new TextEncoder().encode(v3000List),
      found: (b: Uint8Array, p: string, q?: QueryCounts) => foundInFile(b, p, readers, q),
      smiles: async (mbs: string[]) => mbs.map(() => 'CN'),
      contains: async (_q: string, sm: string[]) => sm.map(() => true),
    };
    const first = await searchFiles([file], 'CN', 'exact', ix, deps);
    expect(first.query?.queryAtoms).toBe(1);
    // second search hits the index and still reports the narrowed file
    const second = await searchFiles([file], 'CN', 'exact', ix, deps);
    expect(second.read).toBe(0);
    expect(second.query?.queryAtoms).toBe(1);
  });
});

describe('℃ and ℉ save-time mapping for ChemDraw', () => {
  it('treats ℃ and ℉ as savable and maps them to °C and °F in CDXML with matching LineStarts and TEXT_TAG', () => {
    expect(savableChar('\u2103')).toBe(true);
    expect(savableChar('\u2109')).toBe(true);
    expect(toSymbolPieces('25 \u2103 / 77 \u2109')).toEqual([{ text: '25 °C / 77 °F', symbol: false }]);

    const d = new Doc();
    d.edit('c', () => {
      d.addCaption({ x: 10, y: 10, justify: 'left', runs: [{ text: '25 \u2103\n77 \u2109', strike: true }] });
    });
    const xml = writeCdxml(d);
    expect(xml).not.toContain('\u2103');
    expect(xml).not.toContain('\u2109');
    expect(xml).toContain('25 °C');
    expect(xml).toContain('77 °F');
    const back = [...readCdxml(xml).doc.captions.values()][0];
    expect(back.runs.map((r) => r.text).join('')).toBe('25 °C\n77 °F');
    expect(back.runs[0].strike).toBe(true);
  });

  it('computes captionMore mark offsets on the converted °C/°F text so highlights and language tags land on the right characters', () => {
    const d = new Doc();
    d.edit('hl', () => {
      d.addCaption({
        x: 10, y: 10, justify: 'left',
        runs: [
          { text: '25 \u2103 ' },
          { text: 'water', highlight: '#ffff00', lang: 'en-US' },
          { text: ' / 77 \u2109 ' },
          { text: 'ice', highlight: '#00ff00' },
        ],
      });
    });
    const back = [...readCdxml(writeCdxml(d)).doc.captions.values()][0];
    expect(back.runs.map((r) => r.text).join('')).toBe('25 °C water / 77 °F ice');
    expect(back.runs.filter((r) => r.highlight === '#ffff00').map((r) => r.text).join('')).toBe('water');
    expect(back.runs.filter((r) => r.lang === 'en-US').map((r) => r.text).join('')).toBe('water');
    expect(back.runs.filter((r) => r.highlight === '#00ff00').map((r) => r.text).join('')).toBe('ice');

    const d2 = new Doc();
    d2.edit('hl-list', () => {
      d2.addCaption({
        x: 10, y: 10, justify: 'left',
        paras: [{ list: 'bullet' }],
        runs: [{ text: '25 ' }, { text: '\u2103', highlight: '#ffff00' }, { text: ' ' }, { text: 'water', highlight: '#00ff00' }],
      });
    });
    const back2 = [...readCdxml(writeCdxml(d2)).doc.captions.values()][0];
    expect(back2.runs.filter((r) => r.highlight === '#ffff00').map((r) => r.text).join('')).toBe('°C');
    expect(back2.runs.filter((r) => r.highlight === '#00ff00').map((r) => r.text).join('')).toBe('water');
  });
});

describe('CDXML own objecttags id renaming and inherited Show Carbon', () => {
  it('remaps ids inside all own objecttags that hold ids', () => {
    const map = new Map([['10', '200'], ['11', '201']]);
    expect(renameOwnTagValue(INSIDE_TAG, '10 99', map)).toBe('200 99');
    expect(JSON.parse(renameOwnTagValue(ATTACH_TAG, JSON.stringify({ role: 'caption', on: '10' }), map)!)).toMatchObject({ on: '200' });
    expect(JSON.parse(renameOwnTagValue(RING_TAG, JSON.stringify({ ring: ['10', '11', '12'], seen: { attachments: '10 11 12' } }), map)!)).toEqual({ ring: ['200', '201', '12'], seen: { attachments: '200 201 12' } });
    expect(JSON.parse(renameOwnTagValue(GLUE_TAG, JSON.stringify({ from: { shape: '10', port: 0 }, to: { shape: '11', port: 1 } }), map)!)).toMatchObject({ from: { shape: '200' }, to: { shape: '201' } });
    expect(JSON.parse(renameOwnTagValue(PIN_TAG, JSON.stringify({ tail: { on: 'atom', ref: ['10'], at: [0, 0], hand: 1 } }), map)!)).toMatchObject({ tail: { ref: ['200'] } });
    expect(JSON.parse(renameOwnTagValue(MORPH_TAG, JSON.stringify({ pairs: [['10', '11']], slides: [[['10', '12'], ['11', '13']]] }), map)!)).toEqual({ pairs: [['200', '201']], slides: [[['200', '12'], ['201', '13']]] });
    const more = JSON.parse(renameOwnTagValue(MORE_TAG, JSON.stringify({
      reagentFor: '10',
      pin: { on: 'atom', ref: ['11'], at: [0, 0], hand: 1, was: { x: 0, y: 0 } },
      frame: { atoms: ['10'], captions: [], arrows: ['11'], shapes: [] },
      depth: [[0, '10', '6:11,99', 1.5]],
      z: [[0, '11', 3, '0']],
    }), map)!);
    expect(more.reagentFor).toBe('200');
    expect(more.pin.ref).toEqual(['201']);
    expect(more.frame.atoms).toEqual(['200']);
    expect(more.frame.arrows).toEqual(['201']);
    expect(more.depth[0][1]).toBe('200');
    expect(more.depth[0][2]).toBe('6:201,99');
    expect(more.z[0][1]).toBe('201');
  });

  it('inherits ShowTerminalCarbonLabels and ShowNonTerminalCarbonLabels from document, page and fragment', () => {
    // propane (3 carbons: two terminal degree-1 carbons and one non-terminal degree-2 carbon)
    const chain = (attrs: { doc?: string; page?: string; frag?: string; n1?: string } = {}) =>
      `<?xml version="1.0"?><CDXML${attrs.doc ?? ''}><page id="1"${attrs.page ?? ''}><fragment id="2"${attrs.frag ?? ''}>
        <n id="3" p="0 0"${attrs.n1 ?? ''}/><n id="4" p="14 0"/><n id="5" p="28 0"/>
        <b id="6" B="3" E="4"/><b id="7" B="4" E="5"/>
      </fragment></page></CDXML>`;
    const flags = (xml: string) => [...readCdxml(xml).doc.atoms.values()].map((a) => !!a.showCarbon);
    expect(flags(chain({ doc: ' ShowTerminalCarbonLabels="yes"' }))).toEqual([true, false, true]);
    expect(flags(chain({ page: ' ShowNonTerminalCarbonLabels="yes"' }))).toEqual([false, true, false]);
    expect(flags(chain({ frag: ' ShowTerminalCarbonLabels="yes"' }))).toEqual([true, false, true]);
    expect(flags(chain({ doc: ' ShowTerminalCarbonLabels="yes"', page: ' ShowTerminalCarbonLabels="no"' }))).toEqual([false, false, false]);
    expect(flags(chain({ doc: ' ShowTerminalCarbonLabels="yes"', n1: ' ShowTerminalCarbonLabels="no"' }))).toEqual([false, false, true]);
  });
});

describe('CDX coordinate clamping notes in Word, PowerPoint and Excel', () => {
  const farDoc = () => {
    const d = new Doc();
    d.edit('far', () => {
      const a = d.addAtom(40000, 0, 6), b = d.addAtom(40014.4, 0, 6);
      d.addBond(a.id, b.id);
    });
    return d;
  };

  it('reports CDX clamping via warn in writeDocx, notes in writePptx, and notes in writeXlsx', async () => {
    const d = farDoc();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

    // Word
    const docxNotes: string[] = [];
    const base = newDocument();
    const run = runStyleOf(base.styles.Normal);
    const docText = { ...base, runs: [objectRun(1, run)], paras: [paraFromStyle(base.styles.Normal, {})], objects: { 1: { kind: 'drawing' as const, contents: d.contents() } } };
    const deps = docxDepsWith({ png: async () => png, svgToPng: async () => png, chemdraw: () => true });
    await writeDocx(docText, { ...deps, warn: (n) => docxNotes.push(n) }, 'far');
    expect(docxNotes.join(' ')).toMatch(/32,767|clamp|CDX/i);
    expect(docxNotes[0]).toMatch(/^[A-Z0-9].*\.$/);

    // PowerPoint
    const pptxNotes: string[] = [];
    await writePptx(
      { size: WIDE, master: defaultMaster(), slides: [{ layout: 'blank', doc: d, notes: '' }] },
      { picture: async () => ({ svg: '<svg/>', png, box: { x1: 0, y1: 0, x2: 20, y2: 20 } }), svgToPng: async () => png, chemdrawObjects: true, notes: pptxNotes },
    );
    expect(pptxNotes.join(' ')).toMatch(/32,767|clamp|CDX/i);

    // Excel
    const xlsxNotes: string[] = [];
    const wb = new Workbook(['Sheet1']);
    wb.build(() => { wb.sheets[0].setStructure(0, 0, d.contents()); });
    await writeXlsx(wb, {
      box: () => ({ w: 20, h: 20 }),
      picture: async () => png,
      chemdrawObjects: true,
      chemdraw: (_s, _st, notes) => ({ cdx: cdxmlToCdx(writeCdxml(d, { cdx: true }), notes), emf: new Uint8Array([1]), w: 20, h: 20 }),
    }, { notes: xlsxNotes });
    expect(xlsxNotes.join(' ')).toMatch(/32,767|clamp|CDX/i);
    expect(xlsxNotes[0]).toMatch(/^[A-Z0-9].*\.$/);
  });

  it('capitalizes and punctuates a lowercase singular CDX clamp note as a proper sentence for .docx and .xlsx', async () => {
    const d = farDoc();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const raw = "a position more than 32,767 points from the page's origin was stopped at that distance (a ChemDraw file cannot hold more): move the drawing nearer the origin";
    const want = "A position more than 32,767 points from the page's origin was stopped at that distance (a ChemDraw file cannot hold more): move the drawing nearer the origin.";
    const docxNotes: string[] = [];
    const base = newDocument();
    const docText = { ...base, runs: [objectRun(1, runStyleOf(base.styles.Normal))], paras: [paraFromStyle(base.styles.Normal, {})], objects: { 1: { kind: 'drawing' as const, contents: d.contents() } } };
    const deps = docxDepsWith({ png: async () => png, svgToPng: async () => png, chemdraw: () => true });
    await writeDocx(docText, { ...deps, cdx: (_c, _s, notes) => { notes?.push(raw); return new Uint8Array([1]); }, warn: (n) => docxNotes.push(n) }, 'far');
    expect(docxNotes).toEqual([want]);
    const xlsxNotes: string[] = [];
    const wb = new Workbook(['Sheet1']);
    wb.build(() => { wb.sheets[0].setStructure(0, 0, d.contents()); });
    await writeXlsx(wb, { box: () => ({ w: 20, h: 20 }), picture: async () => png, chemdrawObjects: true, chemdraw: (_s, _st, notes) => { notes?.push(raw); return { cdx: new Uint8Array([1]), emf: new Uint8Array([1]), w: 20, h: 20 }; } }, { notes: xlsxNotes });
    expect(xlsxNotes).toEqual([want]);
  });
});

describe('Molfile notes on molfileToKeep, drawingMolfileToKeep and saltMolfile', () => {
  it('reports quadruple bond narrowing on all three kept-molfile helpers', () => {
    // Dirhenium quadruple bond (Re≡≡Re, bond order 4; standard textbook metal–metal quadruple bond, Inorg. Chem. 1965, 4, 334)
    const d = new Doc();
    d.edit('re2', () => {
      const a = d.addAtom(0, 0, 75), b = d.addAtom(L, 0, 75);
      d.addBond(a.id, b.id, 4);
    });
    const ids = [...d.atoms.keys()];
    const m1: MolNoteSource[] = [];
    molfileToKeep(d, ids, [], undefined, m1);
    expect(molNoteSentences(m1, { v3000: false }).join(' ')).toMatch(/Quadruple bonds were written as single bonds/);

    const notes: string[] = [];
    drawingMolfileToKeep(d, notes);
    expect(notes.join(' ')).toMatch(/Quadruple bonds were written as single bonds/);

    const m2: MolNoteSource[] = [];
    saltMolfile(d, { atoms: ids, ions: [] }, true, undefined, m2);
    expect(molNoteSentences(m2, { v3000: false }).join(' ')).toMatch(/Quadruple bonds were written as single bonds/);
  });

  it('omits the V2000-to-V3000 upgrade note on kept-molfile saves where nothing was lost', () => {
    // Bromochlorofluoromethane (CHBrClF; IUPAC textbook chiral center) with an enhanced stereo AND group
    const d = new Doc();
    d.edit('v3', () => {
      const c = d.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } });
      const br = d.addAtom(L, 0, 35), cl = d.addAtom(-L, 0, 17), f = d.addAtom(0, L, 9);
      d.addBond(c.id, br.id, 1, 'wedge');
      d.addBond(c.id, cl.id, 1);
      d.addBond(c.id, f.id, 1);
    });
    const ids = [...d.atoms.keys()];
    const keptNotes: string[] = [];
    drawingMolfileToKeep(d, keptNotes);
    expect(keptNotes).toEqual([]);

    const m: MolNoteSource[] = [];
    molfileToKeep(d, ids, [], undefined, m);
    expect(molNoteSentences(m)).toEqual([expect.stringMatching(/Written as V3000/)]);
    expect(molNoteSentences(m, { v3000: false })).toEqual([]);
  });

  it('does not overwrite an SI save-error flash with molfile notes when saving the structure fails', async () => {
    const p = await SiProject.create(new MemoryFolder('Test'), 'Test');
    const sec = await p.addSection('data', 'Compounds');
    const c = await p.addCompound(sec.id);
    document.body.innerHTML = '<div id="work"></div>';
    try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
    const d = new Doc();
    d.edit('re2', () => { const a = d.addAtom(0, 0, 75), b = d.addAtom(L, 0, 75); d.addBond(a.id, b.id, 4); });
    const flashes: string[] = [];
    const base: Record<string, unknown> = {
      flash: (m: string) => { flashes.push(m); }, hint: () => {}, changed: () => {},
      readClipboard: async () => ({ kind: 'drawing', doc: d }),
      molfileOf: () => ({ molblock: 'mock-mol', notes: ['Quadruple bonds were written as single bonds, since molfiles have no quadruple bond.'] }),
      contentsOf: () => null, pictureOf: () => null, analyze: async () => null,
      smiles: async () => null, sizeOf: () => null, siStyle: () => ACS_1996,
      openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null, siFacts: async () => [],
    };
    const mode = new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
    mode.show({ id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick: { kind: 'compound', id: c.id } } } as never);
    try {
      p.setStructure = async () => { throw new Error('disk full'); };
      flashes.length = 0;
      await (mode as unknown as { pasteStructure(c: SiCompound): Promise<void> }).pasteStructure(c);
      expect(flashes).toHaveLength(1);
      expect(flashes[0]).toMatch(/disk full/);

      p.setStructure = async () => {};
      flashes.length = 0;
      await (mode as unknown as { pasteStructure(c: SiCompound): Promise<void> }).pasteStructure(c);
      expect(flashes).toEqual(['Quadruple bonds were written as single bonds, since molfiles have no quadruple bond.']);
    } finally {
      mode.show(null);
    }
  });
});

describe('RXN V3000 extra spaces after M  V30', () => {
  it('reads V3000 RXN files with extra spaces after M  V30 in readRxnFile as well as parseRxn', () => {
    const rxn = [
      '$RXN V3000', '', '  test', '', 'M  V30   COUNTS 1 1',
      'M  V30   BEGIN REACTANT', 'M  V30   BEGIN CTAB', 'M  V30   COUNTS 1 0 0 0 0',
      'M  V30   BEGIN ATOM', 'M  V30   1 C 0 0 0 0', 'M  V30   END ATOM', 'M  V30   END CTAB', 'M  V30   END REACTANT',
      'M  V30   BEGIN PRODUCT', 'M  V30   BEGIN CTAB', 'M  V30   COUNTS 1 0 0 0 0',
      'M  V30   BEGIN ATOM', 'M  V30   1 O 2 0 0 0', 'M  V30   END ATOM', 'M  V30   END CTAB', 'M  V30   END PRODUCT',
      'M  END',
    ].join('\n');
    expect(parseRxn(rxn)?.reactants).toHaveLength(1);
    const scene = readRxnFile(rxn);
    expect(scene?.mols.map((m) => [m.role, m.atoms[0].sym])).toEqual([['reactant', 'C'], ['product', 'O']]);
  });

  it('preserves leading spaces on V3000 continuation lines in readMolfile, readRxnFile, parseRxn and groupsAsInMolblock', () => {
    const wrapped = [
      '', '  Chemweave', '', '  0  0  0     0  0            999 V3000',
      'M  V30 BEGIN CTAB', 'M  V30 COUNTS 3 2 1 0 0',
      'M  V30 BEGIN ATOM', 'M  V30 1 C 0 0 0 0', 'M  V30 2 O 1 0 0 0', 'M  V30 3 C 2 0 0 0', 'M  V30 END ATOM',
      'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 2 1 2 3', 'M  V30 END BOND',
      'M  V30 BEGIN SGROUP',
      'M  V30 1 SUP 0 ATOMS=(2 2-',
      'M  V30  3) LABEL=OMe',
      'M  V30 END SGROUP',
      'M  V30 END CTAB', 'M  END',
    ].join('\n');
    expect(readMolfile(wrapped)?.atoms.map((a) => a.sym)).toEqual(['C', 'OMe']);

    const d = new Doc();
    d.edit('pd', () => {
      const c = d.addAtom(0, 0, 6);
      const pd = d.addAtom(L, 0, 6, { label: 'PdCl2(PPh3)2' });
      d.addBond(c.id, pd.id, 1);
    });
    expect(readMolfile(toMolfile(d, d.atoms.keys(), '', { files: true }).molblock)?.atoms.map((a) => a.sym)).toEqual(['C', 'PdCl2(PPh3)2']);

    const rxn = [
      '$RXN V3000', '', '  Chemweave', '', 'M  V30   COUNTS 1 0',
      'M  V30   BEGIN REACTANT', 'M  V30   BEGIN CTAB', 'M  V30   COUNTS 3 2 1 0 0',
      'M  V30   BEGIN ATOM', 'M  V30   1 C 0 0 0 0', 'M  V30   2 O 1 0 0 0', 'M  V30   3 C 2 0 0 0', 'M  V30   END ATOM',
      'M  V30   BEGIN BOND', 'M  V30   1 1 1 2', 'M  V30   2 1 2 3', 'M  V30   END BOND',
      'M  V30   BEGIN SGROUP',
      'M  V30   1 SUP 0 ATOMS=(2 2-',
      'M  V30  3) LABEL=OMe',
      'M  V30   END SGROUP',
      'M  V30   END CTAB', 'M  V30   END REACTANT',
      'M  END',
    ].join('\n');
    expect(readMolfile(parseRxn(rxn)!.reactants[0])?.atoms.map((a) => a.sym)).toEqual(['C', 'OMe']);
    expect(readRxnFile(rxn)?.mols[0].atoms.map((a) => a.sym)).toEqual(['C', 'OMe']);

    const coll = [
      '', '  Chemweave', '', '  0  0  0     0  0            999 V3000',
      'M  V30   BEGIN CTAB', 'M  V30   COUNTS 2 1 0 0 0',
      'M  V30   BEGIN ATOM', 'M  V30   1 C 0 0 0 0', 'M  V30   2 C 1 0 0 0', 'M  V30   END ATOM',
      'M  V30   BEGIN BOND', 'M  V30   1 1 1 2', 'M  V30   END BOND',
      'M  V30   BEGIN COLLECTION',
      'M  V30   MDLV30/STERAC2 ATOMS=(2 1-',
      'M  V30  2)',
      'M  V30   END COLLECTION',
      'M  V30   END CTAB', 'M  END',
    ].join('\n');
    expect(groupsAsInMolblock('CC |&1:0,1|', 'CC |(0,0,;1,0,)|', coll)).toBe('CC |&2:0,1|');
  });
});

describe('Crystal covalent radii citation', () => {
  it('cites the covalent radii paper by title/journal/DOI without an author surname', () => {
    const src = readFileSync('src/chem/crystal.ts', 'utf8');
    expect(src).toContain('Dalton Trans. 2008, 2832');
    expect(src).toContain('10.1039/b801115j');
    expect(src).not.toMatch(/et al\./);
  });
});

describe('M  SAL out-of-range atoms on keepSup path', () => {
  it('drops superatom groups referencing atoms outside the molecule when keepSup is true', () => {
    const mol = [
      '', '  test', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0',
      'M  STY  1   1 SUP',
      'M  SAL   1  2   1  99',
      'M  SMT   1 Bad',
      'M  END',
    ].join('\n');
    const got = readMolfile(mol, { keepSup: true })!;
    expect(got.sup).toBeUndefined();
  });
});

describe('Chem4Word signature distinguishes dative bonds and their direction', () => {
  it('drops the kept name when a dative bond is reversed or changed to a plain single bond', () => {
    // Ammonia–borane adduct, H3N→BH3 (textbook donor–acceptor complex; IUPAC Gold Book, coordination bond)
    const orig = `<?xml version="1.0" encoding="utf-8"?>
<cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml">
  <c4w:customXmlPartGuid>g1</c4w:customXmlPartGuid>
  <cml:molecule id="m1">
    <cml:name>ammonia borane</cml:name>
    <cml:atomArray>
      <cml:atom id="a1" elementType="N" x2="0" y2="0" hydrogenCount="3"/>
      <cml:atom id="a2" elementType="B" x2="20" y2="0" hydrogenCount="3"/>
    </cml:atomArray>
    <cml:bondArray>
      <cml:bond id="b1" atomRefs2="a1 a2" order="S" c4w:display="dative"/>
    </cml:bondArray>
  </cml:molecule>
</cml:cml>`;
    const same = readCml(orig)!;
    expect(writeCml(same, 'g1', orig)).toContain('ammonia borane');

    const reversed = { ...same, bonds: [{ ...same.bonds[0], a1: same.bonds[0].a2, a2: same.bonds[0].a1 }] };
    expect(writeCml(reversed, 'g1', orig)).not.toContain('ammonia borane');

    const plain = { ...same, bonds: [{ ...same.bonds[0], display: 'solid' as const }] };
    expect(writeCml(plain, 'g1', orig)).not.toContain('ammonia borane');
  });
});

describe('keepTableParts pairs cells by grid place when a merged cell has no page of its own', () => {
  it('preserves cell ids and border colors when the original table had fewer pages than rows × cols', () => {
    // 2×2 table where row 0 is merged into one page spanning both columns (3 pages in file vs 4 written)
    const xml = `<?xml version="1.0"?><CDXML><colortable><color r="1" g="0" b="0"/></colortable><page id="1">
      <table id="10" BoundingBox="0 0 100 40">
        <page id="100" BoundingBox="0 0 100 20" BoundsInParent="0 0 100 20">
          <t id="101" p="4 14"><s font="3" size="10">Header</s></t>
          <border id="102" Side="left" LineWidth="1"/><border id="103" Side="top" LineWidth="1"/><border id="104" Side="bottom" LineWidth="1"/><border id="105" Side="right" LineWidth="1"/>
        </page>
        <page id="110" BoundingBox="0 20 50 40" BoundsInParent="0 20 50 40">
          <t id="111" p="4 34"><s font="3" size="10">A</s></t>
          <border id="112" Side="left" LineWidth="1"/><border id="113" Side="top" LineWidth="1"/><border id="114" Side="bottom" LineWidth="1"/><border id="115" Side="right" LineWidth="1"/>
        </page>
        <page id="120" BoundingBox="50 20 100 40" BoundsInParent="50 20 100 40">
          <t id="121" p="54 34"><s font="3" size="10">B</s></t>
          <border id="122" Side="left" LineWidth="1" color="2"/><border id="123" Side="top" LineWidth="1"/><border id="124" Side="bottom" LineWidth="1"/><border id="125" Side="right" LineWidth="1"/>
        </page>
      </table>
    </page></CDXML>`;
    const { doc } = readCdxml(xml);
    const tbl = [...doc.shapes.values()].find((s) => s.kind === 'table')!;
    doc.edit('edit', () => {
      const rows = tbl.table!.rows.map((r) => r.map((c) => ({ ...c, runs: c.runs.map((x) => ({ ...x })) })));
      rows[1][0].runs = [{ text: 'A2' }];
      doc.updateShape(tbl.id, { table: { ...tbl.table!, rows } });
    });
    const saved = writeCdxml(doc);
    expect(saved).toContain('id="120"');
    expect(saved).toContain('id="122"');
    expect(saved).toMatch(/id="122"[^>]*color="2"/);
  });
});

describe('keptKey hashing and WeakMap caching', () => {
  it('returns a short stable key independent of ref order without copying large XML', () => {
    const big = `<tlcplate id="1">${'x'.repeat(2000)}</tlcplate>`;
    const a = { xml: big, refs: { b: 'a2', a: 'a1' } };
    const b = { xml: big, refs: { a: 'a1', b: 'a2' } };
    const c = { xml: big + ' ', refs: { a: 'a1', b: 'a2' } };
    const ka = keptKey(a);
    expect(ka.length).toBeLessThan(80);
    expect(keptKey(a)).toBe(ka);
    expect(keptKey(b)).toBe(ka);
    expect(keptKey(c)).not.toBe(ka);
  });
});
