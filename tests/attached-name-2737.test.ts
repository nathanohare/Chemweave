// @vitest-environment jsdom
//
// A name attached to a structure that has none any more, and attached descriptors with nothing of what they show.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { Doc, type Attachment, type Caption } from '../src/model';
import { descriptorRuns, tiedDescriptorRuns } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';

describe('a name attached to a structure', () => {
  const main = readFileSync('src/main.ts', 'utf8');
  // (hexane is C6H14: PubChem CID 8058)
  const hexane = { formula: 'C6H14', charge: 0 } as FragmentResult, polymer = { formula: 'C3H8', charge: 0 } as FragmentResult, whole = { formula: 'CH3(CH2)nCH3', charge: 0, polymer: true } as unknown as FragmentResult;
  const text = (c: Caption | undefined) => c!.runs.map((x) => x.text).join('');

  /** The app's refreshDescriptors on a box that shows a name, of a structure that is now `r` and is named `name`; `failed`: the namer failed. */
  async function refreshed(r: FragmentResult, name: string | null, o: { failed?: boolean; show?: string[] } = {}): Promise<{ box: Caption; asked: number; again: () => Promise<void>; set: (n: string | null) => void }> {
    const doc = new Doc();
    const id = doc.edit('Attach', () => {
      const atom = doc.addAtom(0, 0).id;
      return doc.addCaption({ x: 0, y: 20, runs: [{ text: 'pentane' }], justify: 'center', attach: { atoms: [atom], role: 'descriptors', side: 'below', shift: 0, gap: 4, show: o.show ?? ['name'], sig: 'before' } as Attachment }).id;
    });
    let asked = 0, now = name;
    const at = main.indexOf('let descriptorBusy = false');
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', main.indexOf('async function refreshDescriptors')) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const known: Record<string, unknown> = {
      doc, editor: { measure: () => () => 5, changed: () => {} }, repeatGroups: () => [], attachedAtoms: () => new Set(doc.atoms.keys()),
      descriptorSigNow: (_d: Doc, a: Attachment) => ({ sig: 'after', current: a.sig === 'after' }), weighed: async () => { asked++; return { r, refused: false, ex: {}, ...(r === polymer ? { polymer: true, whole } : {}) }; },
      descriptorName: async (_w: unknown, failed: () => void) => { if (o.failed) failed(); return now; }, addLookups: async () => {}, weighInputs: () => ({ atoms: [], ions: [] }), placeSpecies: () => [], chem: {}, 
      descriptorRuns, tiedDescriptorRuns, newDescriptors: () => ['formula'], adductSel: { value: '' }, analysisPrefs: () => DEFAULT_ANALYSIS, benchOf: () => undefined,
    };
    const again = new Function('known', `with (known) { ${js}; return refreshDescriptors; }`)(known) as () => Promise<void>;
    await again();
    return { get box() { return doc.captions.get(id)!; }, get asked() { return asked; }, again, set: (n) => { now = n; } };
  }

  it('goes when the structure has none any more, such as a polymer, and its formula stands there', async () => {
    const got = await refreshed(polymer, null);
    expect(text(got.box)).toBe('CH3(CH2)nCH3');
    expect(got.box.attach).toMatchObject({ sig: 'after', formulaFallback: true, show: ['name'] });
    await got.again();
    expect(got.asked).toBe(1);
    // (a box set to show nothing keeps its text)
    expect(text((await refreshed(polymer, null, { show: [] })).box)).toBe('pentane');
    expect(text((await refreshed(hexane, 'hexane')).box)).toBe('hexane');
  });

  it('is asked for again in a drawing opened later when the namer had failed, not over and over now', async () => {
    const got = await refreshed(hexane, null, { failed: true });
    expect(text(got.box)).toBe('C6H14');
    expect(got.box.attach!.sig).toBe('after?');
    await got.again();
    expect(got.asked).toBe(1);
  });

  it('says why there is nothing to attach', () => {
    const at = main.indexOf('function nothingToAttach('), js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const why = new Function(`${js}; return nothingToAttach;`)() as (partial: boolean, polymer: boolean, show: string[], failed: boolean) => string;
    expect(why(true, false, ['name'], false)).toContain('Part of the structure is undefined');
    expect(why(false, true, ['mw'], false)).toContain('That polymer has only a formula');
    expect(why(false, false, ['name'], true)).toContain('Couldn\'t name');
    expect(why(false, false, ['name'], false)).toContain('no systematic name');
    expect(why(false, false, ['mz'], false)).toContain('None of the chosen descriptors');
  });
});
