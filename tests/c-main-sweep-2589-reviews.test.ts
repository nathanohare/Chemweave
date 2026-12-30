// @vitest-environment jsdom
//
// What the outside review of the highs of coordinators #2589 (Chemweave pull request #1979) found,
// fix by fix. What is in src/main.ts, which is too large to run in a test, is read from the file;
// what is in modules of its own is run. No chemistry from the code under test.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { descriptorSig } from '../src/editor/attached';
import { isPolymer } from '../src/chem/polymer-smiles';
import { repeatGroups } from '../src/chem/polymer';

const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
const fn = (head: string): string => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(-1); return main.slice(i, main.indexOf('\n}\n', i)); };

/** Butane with a bracket pair round the middle two carbons; `repeat` labels the right bracket. */
function chain(repeat: string, extra?: (d: Doc, ids: number[]) => void): { doc: Doc; ids: number[] } {
  const doc = new Doc();
  const ids: number[] = [];
  doc.edit('draw', () => {
    let last = doc.addAtom(0, 0, 6).id;
    ids.push(last);
    for (let i = 1; i < 4; i++) { const a = doc.addAtom(14.4 * i, 0, 6).id; doc.addBond(last, a, 1); ids.push(a); last = a; }
    doc.addShape({ kind: 'bracket', bracket: 'square', x1: 7, y1: 10, x2: 7, y2: -10 });
    doc.addShape({ kind: 'bracket', bracket: 'square', x1: 36, y1: -10, x2: 36, y2: 10, repeat });
    extra?.(doc, ids);
  });
  return { doc, ids };
}

describe('a counterion drawn inside a polymer chain\'s brackets', () => {
  it('is no polymer of its own, so it keeps its formula and weight', () => {
    const { doc, ids } = chain('n', (d) => { d.addAtom(21, 5, 11, { charge: 1 }); });
    const groups = repeatGroups(doc);
    // (the chain itself repeats: its own bonds cross the brackets)
    expect(isPolymer(ids, groups)).toBe(true);
    // (the ion only sits between them, and nothing of it crosses them)
    const ion = [...doc.atoms.keys()].filter((id) => !ids.includes(id));
    expect(ion).toHaveLength(1);
    expect(isPolymer(ion, groups)).toBe(false);
  });
});

describe('the signature a descriptor caption is worked out under', () => {
  it('is the same for a copy of the structure, whose atoms have other ids', () => {
    const made = (from: number): { doc: Doc; atoms: Set<number> } => {
      const doc = new Doc();
      const atoms = new Set<number>();
      doc.edit('draw', () => {
        // (ids counted up by drawing and deleting an atom first, so the copy's ids are not the first's)
        for (let i = 0; i < from; i++) doc.removeAtom(doc.addAtom(500, 500, 6).id);
        const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14.4, 0, 6), c = doc.addAtom(28.8, 0, 8);
        doc.addBond(a.id, b.id, 1); doc.addBond(b.id, c.id, 1);
        doc.updateAtom(b.id, { enhStereo: { type: 'and', group: 1 } });
        atoms.add(a.id); atoms.add(b.id); atoms.add(c.id);
      });
      return { doc, atoms };
    };
    const one = made(0), two = made(7);
    expect([...two.atoms][0]).not.toBe([...one.atoms][0]);
    expect(descriptorSig(two.doc, two.atoms, undefined, undefined, true)).toBe(descriptorSig(one.doc, one.atoms, undefined, undefined, true));
  });

  it('leaves the stereo groups out of the older forms of it, so a name saved then is not asked for again', () => {
    const made = (group?: { type: 'and'; group: number }): { doc: Doc; atoms: Set<number> } => {
      const doc = new Doc();
      const atoms = new Set<number>();
      doc.edit('draw', () => {
        const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14.4, 0, 6), c = doc.addAtom(28.8, 0, 8);
        doc.addBond(a.id, b.id, 1); doc.addBond(b.id, c.id, 1);
        if (group) doc.updateAtom(b.id, { enhStereo: group });
        atoms.add(a.id); atoms.add(b.id); atoms.add(c.id);
      });
      return { doc, atoms };
    };
    const plain = made(), grouped = made({ type: 'and', group: 1 });
    const sig = (x: { doc: Doc; atoms: Set<number> }, ...older: unknown[]): string =>
      (descriptorSig as unknown as (...a: unknown[]) => string)(x.doc, x.atoms, undefined, undefined, true, ...older);
    // (the form as it is now says which group the center is in)
    expect(sig(grouped)).not.toBe(sig(plain));
    // (every older form of it, saved before the groups were part of it, says nothing of them)
    for (const older of [[true], [false, true], [false, false, false]]) expect(sig(grouped, ...older), JSON.stringify(older)).toBe(sig(plain, ...older));
  });

  it('holds what a label of its own says, so editing the label works the name out again', () => {
    const labeled = (text: string): string => {
      const doc = new Doc();
      const atoms = new Set<number>();
      doc.edit('draw', () => {
        // (alanine, as the racemate tests draw it: a center whose label may say it is racemic)
        const c = doc.addAtom(0, 0, 6).id, acid = doc.addAtom(12.5, 7.2).id;
        doc.addBond(c, doc.addAtom(-12.5, 7.2).id, 1);
        doc.addBond(c, acid, 1);
        doc.addBond(acid, doc.addAtom(12.5, 21.6, 8).id, 2);
        doc.addBond(acid, doc.addAtom(25, 0, 8).id, 1);
        doc.addBond(c, doc.addAtom(0, -14.4, 7).id, 1, 'wedge');
        for (const id of doc.atoms.keys()) atoms.add(id);
        if (text) doc.addCaption({ x: 6, y: 42, runs: [{ text }], justify: 'center' });
      });
      return descriptorSig(doc, atoms, undefined, undefined, true);
    };
    expect(labeled('(\u00b1)-1')).not.toBe(labeled('1'));
  });
});

describe('a run of the Analysis panel whose drawing was edited meanwhile', () => {
  it('writes nothing back to it, since its answers are of the structures as they were', () => {
    const b = fn('async function runAnalysis(');
    expect(b).toContain('if (doc.version !== shownVersion) return;');
    expect(b).toContain('if (stale() || doc.version !== shownVersion) return;');
  });
});

describe('a structure the engine could not be asked to look up', () => {
  it('is left to be looked up again, rather than named by the enantiomer drawn', () => {
    const look = readFileSync('src/chem/lookup-smiles.ts', 'utf8');
    expect(look).toContain('if (!got) { r.lookupFailed = true; return; }');
    const b = fn('async function attachDescriptors(');
    // (the signature kept is no structure's, so its text is worked out again)
    expect(b).toContain('const keep = weighedAll[i].r?.lookupFailed || nameFailed.has(i) ? { show, adduct, sig: `${sigs[i]}?` } : { show, adduct, sig: sigs[i] };');
    // (and one not looked up is not named: the key would be of the structure as it was)
    expect(b).toContain('lookedUp[i] ? descriptorName(w, () => { nameFailed.add(i); }) : null');
    expect(fn('async function refreshDescriptors(')).toContain('if (r?.lookupFailed) continue;');
    // (Find CAS RN and Look Up on PubChem say so, and the panel's run is made once more)
    expect(fn('async function chosenLookup(')).toContain('if (r?.lookupFailed) {');
    expect(fn('async function runAnalysis(')).toContain('if (lookupsFailed && !lookupsTriedAgain) setTimeout(() => scheduleAnalysis(true), 1500);');
  });
});

describe('what the Assistant is told', () => {
  it('leaves out what is hidden, and is not sent once anything is hidden while it is gathered', () => {
    const b = fn('async function assistantItems(');
    expect(b).toContain('const got = await smilesOf(frags, withoutHidden(doc));');
    expect(b).toContain('const gone = () => focusTab() !== tab || doc.contentsKey !== key || doc.version !== version;');
    // (a polymer's stereo groups are its own, so the species are written one by one, as Copy Reaction has it)
    expect(b).toContain("if (hasStereoGroups(p?.smiles ?? '')) r.asDrawnFailed = true;");
  });
});

describe('a pasted 3-D RXN file left behind', () => {
  it('stops laying its species out as soon as another drawing is in front', () => {
    expect(fn('async function pasteReaction(')).toContain('if (here.left()) return out;');
  });
});
