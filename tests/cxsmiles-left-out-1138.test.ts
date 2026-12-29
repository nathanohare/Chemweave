// CXSMILES on the remaining paths that turn SMILES into a drawing (coordinators #1138, from #1089):
// Energy Diagram and Diagram's From Name or SMILES…, Document mode's Paste SMILES, and reading a
// SMILES file from the command line or MCP server.
//
// Chemistry values are from published outside sources:
// - CXSMILES syntax (a SMILES, whitespace, then |…| with Sg: polymer S-groups and &1: racemic AND
//   enhanced stereo groups): ChemAxon, "ChemAxon Extended SMILES and SMARTS - CXSMILES and CXSMARTS"
//   documentation.
// - Ethanol is CCO (PubChem CID 702); racemic DL-alanine is C[C@H](N)C(=O)O |&1:1| (L-alanine's
//   connectivity and tetrahedral center from PubChem CID 5950, DL-alanine PubChem CID 602).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { Doc, type Contents } from '../src/model';
import { ACS_1996, type DocStyle } from '../src/style';
import { addMolfile, drawnLeftOut } from '../src/io/chem-formats';
import { clipboardChemistryText, molfileOrSmiles, ownMolfile } from '../src/chem/text-molfile';
import { cxLeftOutNote } from '../src/chem/reaction-io';
import { smilesToMol } from '../src/cli/engine';
import { readDrawings } from '../src/cli/ops';

vi.setConfig({ testTimeout: 30000 });

const mainText = readFileSync(fileURLToPath(new URL('../src/main.ts', import.meta.url)), 'utf8');

function runMethod<T>(objPropSrc: string, prop: string, deps: Record<string, unknown>): T {
  return new Function(...Object.keys(deps), `return ({ ${objPropSrc} })[${JSON.stringify(prop)}];`)(...Object.values(deps)) as T;
}

describe('Energy Diagram and Diagram ▸ From Name or SMILES with CXSMILES', () => {
  function makeFromText(flashes: string[], ready = true) {
    const hooksAt = mainText.indexOf('const structureHooksIn = (style: () => DocStyle): EnergyStructureHooks => ({');
    expect(hooksAt).toBeGreaterThan(-1);
    const fromAt = mainText.indexOf('async fromText(text) {', hooksAt);
    const thumbAt = mainText.indexOf('thumb(contents, canvas) {', fromAt);
    expect(fromAt).toBeGreaterThan(hooksAt);
    expect(thumbAt).toBeGreaterThan(fromAt);
    const molContents = (mb: string, _attach: number[] = [], st: DocStyle = ACS_1996): Contents | null => {
      const tmp = new Doc();
      tmp.style = { ...st };
      tmp.bulk(() => { addMolfile(tmp, mb, 0, 0); });
      return tmp.atoms.size ? tmp.contents() : null;
    };
    return runMethod<(text: string) => Promise<Contents | { error: string }>>(mainText.slice(fromAt, thumbAt), 'fromText', {
      chem: { ready, smilesToMol },
      molfileOrSmiles,
      molContents,
      style: () => ACS_1996,
      drawnLeftOut,
      flash: (m: string) => flashes.push(m),
      topModalWindow: () => undefined,
      noteOnTop: (m: string) => flashes.push(m),
      is3D: () => false,
      flatten3D: async () => { throw new Error('not 3-D'); },
      flattenNote: () => '',
      ownMolfile, nameToMolfile: async (t: string) => t === 'poly(ethene)'
        ? { mb: (await smilesToMol('CC'))!, attach: [], warnings: ['Polymer brackets are not drawn yet; the repeat unit\'s ends are shown as R.'] }
        : { error: `not a name: ${t}` },
    });
  }

  it('draws a CXSMILES and says when polymer brackets or other CXSMILES extras were left out', async () => {
    const flashes: string[] = [];
    const fromText = makeFromText(flashes);
    // poly(ethylene) repeat unit with polymer brackets (CXSMILES Sg field)
    const poly = await fromText('*CC* |Sg:n:1,2::ht|');
    expect('atoms' in poly && poly.atoms.length > 0).toBe(true);
    expect(flashes).toEqual([expect.stringMatching(/S-groups \(polymer brackets, data\) were left out/)]);

    // racemic DL-alanine (CXSMILES &1 enhanced stereo group is kept in the drawing, so nothing is left out)
    flashes.length = 0;
    const ala = await fromText('C[C@H](N)C(=O)O |&1:1|');
    expect('atoms' in ala && ala.atoms.some((a) => a.enhStereo?.type === 'and')).toBe(true);
    expect(flashes).toEqual([]);

    // name-reader warnings (such as OPSIN's polymer bracket note) are also shown
    const named = await fromText('poly(ethene)');
    expect('atoms' in named && named.atoms.length === 2).toBe(true);
    expect(flashes).toEqual([expect.stringMatching(/Note: Polymer brackets are not drawn yet/)]);
  });
});

describe('Energy Diagram and Diagram ▸ From Name or SMILES before the engine is ready', () => {
  it('still reads a SMILES typed before the engine is ready as SMILES, not as a name', async () => {
    const flashes: string[] = [];
    const hooksAt = mainText.indexOf('const structureHooksIn = (style: () => DocStyle): EnergyStructureHooks => ({');
    const fromAt = mainText.indexOf('async fromText(text) {', hooksAt);
    const thumbAt = mainText.indexOf('thumb(contents, canvas) {', fromAt);
    let named = 0;
    const fromText = runMethod<(text: string) => Promise<Contents | { error: string }>>(mainText.slice(fromAt, thumbAt), 'fromText', {
      // (an engine still loading: its requests wait and are answered once it is ready)
      chem: { ready: false, smilesToMol: async (s: string) => { await new Promise((r) => setTimeout(r, 20)); return smilesToMol(s); } },
      molfileOrSmiles,
      molContents: (mb: string, _attach: number[] = [], st: DocStyle = ACS_1996): Contents | null => {
        const tmp = new Doc();
        tmp.style = { ...st };
        tmp.bulk(() => { addMolfile(tmp, mb, 0, 0); });
        return tmp.atoms.size ? tmp.contents() : null;
      },
      style: () => ACS_1996,
      drawnLeftOut,
      flash: (m: string) => flashes.push(m),
      topModalWindow: () => undefined,
      noteOnTop: (m: string) => flashes.push(m),
      is3D: () => false,
      flatten3D: async () => { throw new Error('not 3-D'); },
      flattenNote: () => '',
      ownMolfile, nameToMolfile: async (t: string) => { named++; return { error: `not a name: ${t}` }; },
    });
    // ethanol, CCO (PubChem CID 702)
    const got = await fromText('CCO');
    expect('atoms' in got && got.atoms.length === 3).toBe(true);
    expect(named).toBe(0);
  });

  it('says the engine stopped rather than sending a SMILES to the name reader', async () => {
    const hooksAt = mainText.indexOf('const structureHooksIn = (style: () => DocStyle): EnergyStructureHooks => ({');
    const fromAt = mainText.indexOf('async fromText(text) {', hooksAt);
    const thumbAt = mainText.indexOf('thumb(contents, canvas) {', fromAt);
    let named = 0;
    const fromText = runMethod<(text: string) => Promise<Contents | { error: string }>>(mainText.slice(fromAt, thumbAt), 'fromText', {
      chem: { ready: false, smilesToMol: async () => { throw new Error('The chemistry engine stopped. Restart it from View ▸ Developer Tools.'); } },
      molfileOrSmiles,
      molContents: () => null,
      style: () => ACS_1996,
      drawnLeftOut,
      flash: () => {},
      topModalWindow: () => undefined,
      noteOnTop: () => {},
      is3D: () => false,
      flatten3D: async () => { throw new Error('not 3-D'); },
      flattenNote: () => '',
      ownMolfile, nameToMolfile: async (t: string) => { named++; return { error: `not a name: ${t}` }; },
    });
    expect(await fromText('CCO')).toEqual({ error: expect.stringMatching(/chemistry engine stopped/) });
    expect(named).toBe(0);
  });
});

describe('Document ▸ Paste SMILES with CXSMILES parts a drawing leaves out', () => {
  function makeDocPasteSmiles(o: {
    clipboard: string;
    docMode: { file: { t?: object } | null; insertObject: (obj: unknown, kind: string) => void; pasteSpot?: () => string; atPasteSpot?: (spot: string) => boolean };
    docActive: () => boolean;
    ws?: { active: object };
    onLookup?: () => void;
    flashes: string[];
  }) {
    // (the place asked for, held across the read: the same one all through here unless a test moves it)
    o.docMode.pasteSpot ??= () => 'here';
    o.docMode.atPasteSpot ??= (spot: string) => spot === 'here';
    const fnAt = mainText.indexOf('async function textToStructure(');
    expect(fnAt).toBeGreaterThan(-1);
    expect(mainText.slice(fnAt, fnAt + 1200)).toContain('cxLeftOutNote(text)');
    const textToStructure = async (text: string, st: DocStyle): Promise<{ contents: Contents; notes: string[] } | { error: string }> => {
      const mb = await molfileOrSmiles(text, async (s) => { o.onLookup?.(); return smilesToMol(s); });
      if (!mb) return { error: 'not SMILES' };
      const note = cxLeftOutNote(text);
      const d = new Doc();
      d.style = { ...st };
      d.bulk(() => { addMolfile(d, mb, 0, 0); });
      return { contents: d.contents(), notes: note ? [note] : [] };
    };
    const docStart = mainText.indexOf('const DOC_COMMANDS:');
    const pasteAt = mainText.indexOf("'paste-smiles': async () => {", docStart);
    const nextAt = mainText.indexOf("'name-to-structure':", pasteAt);
    expect(pasteAt).toBeGreaterThan(docStart);
    expect(nextAt).toBeGreaterThan(pasteAt);
    return runMethod<() => Promise<void>>(mainText.slice(pasteAt, nextAt), 'paste-smiles', {
      clipboardChemistryText,
      readClipboardText: async () => o.clipboard,
      textToStructure,
      docStyle: () => ACS_1996,
      docMode: o.docMode,
      docActive: o.docActive,
      ws: o.ws ?? { active: {} },
      flash: (m: string) => o.flashes.push(m),
    });
  }

  it('flashes what was left out after inserting the structure, and stops if the document changed while awaiting', async () => {
    const flashes: string[] = [];
    const inserted: unknown[] = [];
    const docMode: { file: { t?: object } | null; insertObject: (obj: unknown, kind: string) => void } = {
      file: { id: 1 },
      insertObject: (obj) => { inserted.push(obj); if (docMode.file) docMode.file.t = {}; },
    };
    const paste = makeDocPasteSmiles({
      clipboard: '*CC* |Sg:n:1,2::ht|',
      docMode,
      docActive: () => true,
      flashes,
    });
    await paste();
    expect(inserted).toHaveLength(1);
    expect(flashes).toEqual([expect.stringMatching(/Note: Its CXSMILES S-groups \(polymer brackets, data\) were left out/)]);

    // switching to another document while the SMILES is read leaves the new document untouched
    flashes.length = 0;
    inserted.length = 0;
    const pasteSwitched = makeDocPasteSmiles({
      clipboard: '*CC* |Sg:n:1,2::ht|',
      docMode,
      docActive: () => true,
      onLookup: () => { docMode.file = { id: 2 }; },
      flashes,
    });
    await pasteSwitched();
    expect(inserted).toHaveLength(0);
    expect(flashes).toEqual([expect.stringMatching(/was not inserted/)]);

    // (outside round 2: another window of the same document, which shares its file, is left untouched too)
    flashes.length = 0;
    docMode.file = { id: 3 };
    const ws = { active: { id: 'first window' } as object };
    const pasteOtherWindow = makeDocPasteSmiles({
      clipboard: '*CC* |Sg:n:1,2::ht|',
      docMode,
      docActive: () => true,
      ws,
      onLookup: () => { ws.active = { id: 'second window' }; },
      flashes,
    });
    await pasteOtherWindow();
    expect(inserted).toHaveLength(0);
    expect(flashes).toEqual([expect.stringMatching(/was not inserted/)]);
  });
});

describe('CXSMILES with a dative bond (outside round 2)', () => {
  it('reads N->[Cu] as a CXSMILES, not a reaction, so its left-out S-groups are said', async () => {
    // (a dative bond written -> is RDKit SMILES syntax: RDKit Book, "Dative bonds")
    expect(cxLeftOutNote('N->[Cu].*CC* |Sg:n:3,4::ht|')).toMatch(/S-groups \(polymer brackets, data\) were left out/);
    expect(cxLeftOutNote('[Cu]<-N.*CC* |Sg:n:2,3::ht|')).toMatch(/S-groups/);
    // (a reaction is still never one)
    expect(cxLeftOutNote('CC>>CO |Sg:n:1,2::ht|')).toBe('');
    const got = await readDrawings('dative.smi', new TextEncoder().encode('N->[Cu].*CC* |Sg:n:3,4::ht|\tcomplex\n'));
    // (its * are R, as in a plain SMILES: no atom list to say)
    expect(got.notes).toEqual([expect.stringMatching(/^dative\.smi: line 1: Its CXSMILES S-groups/)]);
  });

  it('says a background worker that could not start rather than sending a SMILES to the name reader', async () => {
    const hooksAt = mainText.indexOf('const structureHooksIn = (style: () => DocStyle): EnergyStructureHooks => ({');
    const fromAt = mainText.indexOf('async fromText(text) {', hooksAt);
    const thumbAt = mainText.indexOf('thumb(contents, canvas) {', fromAt);
    let named = 0;
    const fromText = runMethod<(text: string) => Promise<Contents | { error: string }>>(mainText.slice(fromAt, thumbAt), 'fromText', {
      chem: { ready: false, smilesToMol: async () => { throw new Error('Background worker could not start.'); } },
      molfileOrSmiles,
      molContents: () => null,
      style: () => ACS_1996,
      drawnLeftOut,
      flash: () => {},
      topModalWindow: () => undefined,
      noteOnTop: () => {},
      is3D: () => false,
      flatten3D: async () => { throw new Error('not 3-D'); },
      flattenNote: () => '',
      ownMolfile, nameToMolfile: async (t: string) => { named++; return { error: `not a name: ${t}` }; },
    });
    expect(await fromText('CCO')).toEqual({ error: expect.stringMatching(/Background worker could not start/) });
    expect(named).toBe(0);
  });

  it('says the note in the window it was asked from, even if another opened over it meanwhile', async () => {
    const hooksAt = mainText.indexOf('const structureHooksIn = (style: () => DocStyle): EnergyStructureHooks => ({');
    const fromAt = mainText.indexOf('async fromText(text) {', hooksAt);
    const thumbAt = mainText.indexOf('thumb(contents, canvas) {', fromAt);
    const diagramWindow = { id: 'Diagram' }, laterPrompt = { id: 'From Name or SMILES' };
    let top: object = diagramWindow;
    const said: { m: string; win: unknown }[] = [];
    const fromText = runMethod<(text: string) => Promise<Contents | { error: string }>>(mainText.slice(fromAt, thumbAt), 'fromText', {
      // (a slow lookup: another prompt opens over the window before it comes back)
      chem: { ready: true, smilesToMol: async (s: string) => { top = laterPrompt; return smilesToMol(s); } },
      molfileOrSmiles,
      molContents: (mb: string): Contents | null => { const d = new Doc(); d.bulk(() => { addMolfile(d, mb, 0, 0); }); return d.contents(); },
      style: () => ACS_1996,
      drawnLeftOut,
      flash: () => {},
      topModalWindow: () => top,
      noteOnTop: (m: string, win: unknown) => said.push({ m, win }),
      is3D: () => false,
      flatten3D: async () => { throw new Error('not 3-D'); },
      flattenNote: () => '',
      ownMolfile, nameToMolfile: async (t: string) => ({ error: `not a name: ${t}` }),
    });
    await fromText('*CC* |Sg:n:1,2::ht|');
    expect(said).toEqual([{ m: expect.stringMatching(/S-groups/), win: diagramWindow }]);
  });

  it('Energy Diagram Paste Structure says its note above the window and lays a 3-D molfile flat', () => {
    const hooksAt = mainText.indexOf('const structureHooksIn = (style: () => DocStyle): EnergyStructureHooks => ({');
    const pasteAt = mainText.indexOf('async paste() {', hooksAt);
    const fromAt = mainText.indexOf('async fromText(text) {', pasteAt);
    const body = mainText.slice(pasteAt, fromAt);
    expect(body).toContain('noteOnTop(');
    expect(body).not.toContain('flash(note');
    expect(body).toContain('flatten3D(');
  });
});

describe('Command line and MCP ▸ SMILES files with CXSMILES parts a drawing leaves out', () => {
  it('notes lines whose CXSMILES extras a drawing cannot show, while keeping enhanced stereo quiet', async () => {
    const smi = '*CC* |Sg:n:1,2::ht|\tpolyethylene\nC[C@H](N)C(=O)O |&1:1|\tDL-alanine\nCCO\tethanol\n';
    const got = await readDrawings('poly.smi', new TextEncoder().encode(smi));
    expect(got.drawings).toHaveLength(3);
    expect(got.unread.count).toBe(0);
    expect(got.notes).toEqual([
      expect.stringMatching(/^poly\.smi: line 1: Its CXSMILES S-groups \(polymer brackets, data\) were left out/),
    ]);
  });
});
