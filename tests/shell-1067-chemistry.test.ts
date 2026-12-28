// What drawing a SMILES leaves out or narrows, said on every path that draws one (coordinators #1067).
// The app's own functions are run from main.ts with the app round them stood in for, and the real engine.
//
// Chemistry values are from published outside sources:
// - "~" is a bond of any type: RDKit Book, "SMILES Support and Extensions"; it is bond type 8, "any
//   bond", in a molfile (Dalby et al., J. Chem. Inf. Comput. Sci. 1992, 32, 244).
// - CXSMILES fields ($…$ atom labels, (x,y,z;…) coordinates, f: fragment groups, LN: link nodes):
//   ChemAxon, "ChemAxon Extended SMILES and SMARTS - CXSMILES and CXSMARTS" documentation.
// - Ethanol is CCO (PubChem CID 702).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { proposalLeftOut, proposalTarget, proposalWillLeaveOut, type AssistantAction, type AssistantMode } from '../src/ai/assistant';
import { molfileOrSmiles, ownMolfile } from '../src/chem/text-molfile';
import { cxLeftOutNote, splitReactionSmiles } from '../src/chem/reaction-io';
import { addFigure } from '../src/cli/figures';
import { drawingOfMany, readDrawings } from '../src/cli/ops';
import { smilesToMol } from '../src/cli/engine';
import { readBatchFile } from '../src/io/batch-convert';
import { addMolfile, drawnLeftOut } from '../src/io/chem-formats';
import { Doc, type Contents } from '../src/model';
import { structureDoc } from '../src/sheet/structure-doc';
import { ACS_1996 } from '../src/style';

vi.setConfig({ testTimeout: 30000 });

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const from = (head: string, end: string) => { const at = main.indexOf(head); expect(at, head).toBeGreaterThan(-1); return main.slice(at, main.indexOf(end, at) + end.length); };
/** `code` from main.ts, run with `deps` as what it finds round it; `give` is the expression given back. */
function run<T>(code: string, give: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  return new Function(...Object.keys(deps), `${js}\nreturn ${give};`)(...Object.values(deps)) as T;
}
const SINGLE = '1 query bond was read as a single bond';
const molContents = (mb: string): Contents | null => { const d = new Doc(); d.bulk(() => { addMolfile(d, mb, 0, 0); }); return d.atoms.size ? d.contents() : null; };
const stay = () => ({ left: () => false });

describe('an any-bond drawn as a single bond is said', () => {
  it('in a Smart Scheme\'s species box', async () => {
    const flashes: string[] = [];
    const fill = vi.fn();
    const box = run<(h: number, got: object) => Promise<string>>(from('async function pasteIntoSpeciesBox(', '\n}\n'), 'pasteIntoSpeciesBox', {
      sameDrawing: stay, chem: { ready: true, smilesToMol }, molfileOrSmiles, molContents, doc: { style: ACS_1996 }, ownMolfile, is3D: () => false, structureDoc, drawnLeftOut, cxLeftOutNote,
      labelsAllowPaste: async () => true, askStereoGroups: async () => 'renumber', editor: { fillSpeciesBox: fill, boxHeld: () => false }, flash: (m: string) => flashes.push(m),
    });
    expect(await box(1, { kind: 'text', text: 'C~C' })).toBe('filled');
    expect(fill).toHaveBeenCalledTimes(1);
    expect(flashes).toEqual([expect.stringContaining(SINGLE)]);
    flashes.length = 0;
    expect(await box(1, { kind: 'text', text: 'CCO' })).toBe('filled');
    expect(flashes).toEqual([]);
  });

  it('by the Energy Diagram and Diagram windows, pasted and typed', async () => {
    const said: string[] = [];
    const hooks = run<(style: () => typeof ACS_1996) => { paste(): Promise<object>; fromText(t: string): Promise<object> }>(from('const structureHooksIn = ', '\n});\n'), 'structureHooksIn', {
      topModalWindow: () => null, nativeClipboard: false, readWebMenu: async () => ({ kind: 'text', text: 'C~C' }), isEmpty: () => false,
      chem: { smilesToMol }, molfileOrSmiles, molContents, ownMolfile, drawnLeftOut, cxLeftOutNote, is3D: () => false, noteOnTop: (m: string) => said.push(m),
    })(() => ACS_1996);
    expect(await hooks.paste()).toHaveProperty('atoms');
    expect(await hooks.fromText('C~C')).toHaveProperty('atoms');
    expect(said).toEqual([expect.stringContaining(SINGLE), expect.stringContaining(SINGLE)]);
  });

  it('by the Assistant, once Accept has drawn it', async () => {
    const act = (mode: AssistantMode, copied: string[] = []) => {
      const doc = new Doc();
      const apply = run<(a: AssistantAction) => Promise<string>>(from('async function applyAssistantAction(', '\n}\n'), 'applyAssistantAction', {
        focusTab: () => ({ mode }), proposalTarget, proposalLeftOut, chem: { ready: true, smilesToMol }, engineDownText: () => '', sameDrawing: stay,
        replaceTargetKey: () => '', replaceTargetNow: () => '', chosenStructures: () => [], chosenLeft: () => [], pastePoint: () => ({ x: 0, y: 0 }), placingPage: () => null, selectNewAtoms: () => {}, keepPasteInside: async () => {},
        copiedFor: async (t: string, done: string) => { copied.push(t); return done; }, addMolfile, doc, flash: () => {},
        editor: { sel: { atoms: new Set<number>() }, placeClear: () => {} },
      });
      return { doc, apply };
    };
    const drawn = act('drawing');
    expect(await drawn.apply({ type: 'structure', smiles: 'C~C', replace: false })).toContain(`Drew the structure. ${SINGLE}`);
    expect(drawn.doc.bonds.size).toBe(1);
    // (copied as it is: nothing is left out)
    const copied: string[] = [];
    expect(await act('sheet', copied).apply({ type: 'structure', smiles: 'C~C', replace: false })).toMatch(/^Copied the structure as SMILES/);
    expect(copied).toEqual(['C~C']);
  });

  it('by the command line and the MCP server, and Convert Files', async () => {
    const got = await drawingOfMany([{ text: 'C~C' }]);
    expect(got.warnings).toEqual([expect.stringContaining(SINGLE)]);
    expect((await drawingOfMany([{ text: 'CCO' }])).warnings).toEqual([]);
    const smi = new TextEncoder().encode('CCO\tethanol\nC~C\tany\n');
    expect((await readDrawings('a.smi', smi)).notes).toEqual([expect.stringContaining(`a.smi: line 2: ${SINGLE}`)]);
    const batch = await readBatchFile('a.smi', smi, { style: ACS_1996, smilesToMol } as unknown as Parameters<typeof readBatchFile>[2]);
    expect(batch.query).toEqual({ queryBonds: 1 });
  });
});

describe('a Newman projection or torsion chart made from a SMILES with an any-bond', () => {
  it('says the bond was drawn as a single bond', async () => {
    // (butane, CCCC, PubChem CID 7843, with its last bond of any type; the C2-C3 bond looked down)
    for (const [type, more] of [['newman', {}], ['torsion', { points: [0, 90, 180, 270].map((phi) => ({ phi, energy: phi / 90 })) }]] as const) {
      const got = await addFigure(new Doc(), type, { smiles: 'CCC~C', bond: [2, 3], ...more });
      expect(got.notes, type).toEqual([expect.stringContaining(SINGLE)]);
      expect((await addFigure(new Doc(), type, { smiles: 'CCCC', bond: [2, 3], ...more })).notes, type).toEqual([]);
    }
  });
});

describe('a * in a CXSMILES', () => {
  // ("*" is an atom of unspecified element: OpenSMILES specification, 3.1)
  const labels = async (text: string) => { const d = await drawingOfMany([{ text, kind: 'smiles' }]); return { labels: [...d.doc.atoms.values()].map((a) => a.label).filter(Boolean), warnings: d.warnings }; };
  it('is drawn as R, as in the SMILES without its extras, not as the text NOT [H]', async () => {
    expect(await labels('CC(=O)*')).toEqual({ labels: ['R'], warnings: [] });
    for (const cx of ['CC(=O)* |^1:0|', 'CC(=O)[*:1] |^1:0|']) expect(await labels(cx), cx).toEqual({ labels: ['R'], warnings: [] });
    expect(await labels('*CC* |Sg:n:1:n:ht|')).toEqual({ labels: ['R', 'R'], warnings: [expect.stringContaining('S-groups')] });
    // (the point of a multicenter bond, m: in ChemAxon Extended SMILES, is no R; another * bonded to it is)
    const point = await drawingOfMany([{ text: '**.c1ccccc1 |m:1:2.3.4.5.6.7|', kind: 'smiles' }]);
    expect([...point.doc.atoms.values()].map((a) => a.label).filter(Boolean)).toEqual(['R']);
    expect([...point.doc.atoms.values()].filter((a) => a.multi?.length === 6)).toHaveLength(1);
    // (a label its extras give it is still that label)
    expect((await labels('CC* |$;;Q_e$|')).labels).toEqual(['Q']);
  });
});

describe('the Assistant\'s card before Accept', () => {
  it('says what is left out only where Accept draws', () => {
    const cx = 'CCC |LN:1:1.3|';
    for (const m of ['drawing', 'slides', 'design'] as const) expect(proposalWillLeaveOut(cx, m)).toContain('link nodes will be left out');
    for (const m of ['document', 'sheet', 'si'] as const) expect(proposalWillLeaveOut(cx, m)).toBe('');
  });
});

describe('the fields a reaction CXSMILES leaves out', () => {
  const left = (extras: string) => { const out: string[] = []; const parts = splitReactionSmiles(`CC>>CO |${extras}|`, out); return { out, parts }; };
  it('are never read from inside an atom label', () => {
    expect(left('$R1,LN:1;;;$').out).toEqual(['atom labels']);
    expect(left('$a,&1:0;;;$').parts.reactants).toEqual(['CC']);
    expect(left('$_AV:x,LO:1;;;$').out).toEqual(['atom values']);
  });
  it('are named once each, not number by number', () => {
    expect(left('(0,0,;1.5,0,;5,0,;6.5,0,),f:0.1,2.3').out).toEqual(['coordinates', 'fragment groups']);
    expect(left('$R1;;;$, LN:1:1.3').out).toEqual(['atom labels', 'link nodes']);
  });
});
