// @vitest-environment jsdom
//
// The last open chemistry fixes before the release (coordinators #2338, #2374, #2509, #2579, #2580, #2611): sulfide and dioxygen
// ligands, superoxide, phosphorus rings on metals, reagents over an arrow, chairs joined by a bond, one-sided double bonds, hollow
// wedges, bypass arrows, and labels that could not be worked out. One describe for each line of the change file.
import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Doc, type Bond, type BondDisplay, type StepRoles } from '../src/model';
import { cleanUpOptions } from '../src/chem/cleanup';
import { countElectrons } from '../src/chem/electrons';
import { LiveStereo } from '../src/chem/live-stereo';
import { toMolfile } from '../src/chem/molfile';
import { askStereo, setStereoEngine, stereoReady } from '../src/chem/off-screen-stereo';
import { plainMeasure, rolesOf, schemeItems } from '../src/chem/reaction';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { reagentSpecies, speciesFormula } from '../src/chem/species';
import { stereoTags } from '../src/chem/stereo';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readScene, sceneToDoc, writeMolFile } from '../src/io/chem-formats';
import { embedDrawingOf } from '../src/io/picture-embed';
import { writePptx } from '../src/io/pptx-write';
import { recordPicture } from '../src/render/picture';
import { Deck } from '../src/deck/deck';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

/** A drawing of one typed label. */
const typed = (label: string): Doc => { const doc = new Doc(); doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label })); return doc; };
/** Its metal's oxidation state and its ligands' types. */
const counted = (label: string) => { const c = countElectrons(typed(label), 1)[0]; return [c.oxidation, c.ligands.map((l) => `${l.name} ${l.type}`)]; };
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
/** The bonds of a file of the drawing, as "Co O->": each end's element and the kind. */
const fileBonds = (doc: Doc): string[] => {
  const at: string[] = [], out: string[] = [];
  for (const l of toMolfile(doc, doc.atoms.keys(), '', { v3000: true, files: true } as Parameters<typeof toMolfile>[3]).molblock!.split('\n')) {
    let x = /^M {2}V30 (\d+) ([A-Z][a-z]?) [-\d.]+ [-\d.]+ /.exec(l);
    if (x) { at[+x[1]] = x[2]; continue; }
    x = /^M {2}V30 \d+ (\d+) (\d+) (\d+)/.exec(l);
    if (x) out.push(`${at[+x[2]]}${{ 1: '-', 2: '=', 4: ':', 9: '->' }[x[1]]}${at[+x[3]]}`);
  }
  return out;
};

describe('a disulfide in a complex\'s label', () => {
  it('counts as X2, with the sulfides beside it as Mo=S', () => {
    // S2 with 2− is disulfide(2−), a ligand of two electrons: IUPAC Red Book 2005, Table IX
    for (const [label, state] of [['[MoOS2(S2)]2-', 6], ['[MoO(S2)2]2-', 4], ['[Mo(S2)3]2-', 4], ['Cp2Ti(S2)', 4]] as const) expect(counted(label)[0], label).toBe(state);
    // Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, section 15.2.1: Cp2Ti(S5) holds the chain by its two ends, titanium(IV)
    expect(counted('Cp2Ti(S5)')[0]).toBe(4);
  });
  it('is held by both its sulfurs in files, wherever it is typed', () => {
    // no source needed: the same compound written two ways
    for (const label of ['Pt(S2)(PPh3)2', '(S2)Pt(PPh3)2']) expect(fileBonds(typed(label)).filter((b) => /S/.test(b)).sort(), label).toEqual(['Pt-S', 'Pt-S', 'S-S'].sort());
    // (a sulfate beside a peroxide stays a sulfate: sulfur on four oxygens, not on the metal)
    expect(fileBonds(typed('Pt(O2)SO4')).filter((b) => /S/.test(b)).length).toBe(4);
    expect(fileBonds(typed('Pt(O2)SO4')).some((b) => /Pt.*S|S.*Pt/.test(b))).toBe(false);
    for (const [first, last] of [['(S2)Pt(PPh3)2', 'Pt(S2)(PPh3)2'], ['(Se2)Pt(PPh3)2', 'Pt(Se2)(PPh3)2'], ['(S4)Pt(PPh3)2', 'Pt(S4)(PPh3)2']]) expect(counted(first), first).toEqual(counted(last));
    // (another ligand after it, and a sulfide in brackets of its own: neither makes the sulfurs one chain)
    for (const [label, chain, held] of [['[MoOS(S2)(bipy)]', 1, 2], ['[W(S)(S2)(S4)]2-', 4, 4], ['W(S4)(S)', 3, 2]] as const) {
      const got = fileBonds(typed(label));
      expect([got.filter((b) => b === 'S-S').length, got.filter((b) => /^(?:Mo|W)-S$/.test(b)).length, got.filter((b) => /^(?:Mo|W)=S$/.test(b)).length], label).toEqual([chain, held, 1]);
    }
  });
});

describe('a sulfide beside a peroxide on a metal', () => {
  it('counts as X2, as the file has it', () => {
    // no source needed: two sulfides, S2−, and one peroxide, O2 2−, or one and two, on a neutral metal make 6+
    for (const label of ['MoS2(O2)', 'MoS(O2)2', 'WS2(O2)']) expect(counted(label)[0], label).toBe(6);
  });
});

describe('dioxygen on a cobalt(II) complex', () => {
  it('is an end-on superoxide on cobalt(III), in files too', () => {
    // Jones, Summerville and Basolo, Chem. Rev. 1979, 79, 139: the 1:1 adducts of cobalt(II) Schiff bases and porphyrins are Co(III) superoxides, bound end-on
    for (const label of ['Co(TPP)(O2)', 'Co(salen)(O2)', 'Co(TPP)(py)(O2)']) {
      expect(counted(label)[0], label).toBe(3);
      expect(counted(label)[1], label).toContain('O2 X');
      expect(fileBonds(typed(label)).filter((b) => /^(?:Co\W+O|O\W+Co)$/.test(b)).length - (/salen/.test(label) ? 2 : 0), label).toBe(1);
    }
    // (bonded to it, with the unpaired electron on the far oxygen: not O2 on its own beside it, nor a neutral O2 giving a pair)
    for (const label of ['Co(TPP)(O2)', 'Co(salen)(O2)', 'CoCl2(O2)', '[Co(NH3)5(O2)]2+', '[Co(CN)5(O2)]3-']) {
      expect(counted(label)[0], label).toBe(3);
      expect(fileBonds(typed(label)).filter((b) => /^O\W+O$/.test(b)), label).toEqual(['O-O']);
      expect(smilesOf(typed(label)), label).toMatch(/\[O\]\[?O\]?\[Co|\[Co[^\]]*\](?:\([^()]*\))*\(?\[?O\]?\[O\]/);
    }
    // (cobalt(0) and cobalt(I) hold a peroxide by both oxygens, [Co(en)2(O2)]+ as Greenwood and Earnshaw have the 1:1 adducts, section 14.2.1)
    for (const label of ['Co(CO)2(O2)', 'CoCl(CO)(O2)', '[Co(en)2(O2)]+']) {
      expect(counted(label)[1], label).toContain('O2 X2');
      expect(fileBonds(typed(label)).filter((b) => /^(?:Co\W+O|O\W+Co)$/.test(b)), label).toEqual(['Co-O', 'Co-O']);
    }
    // no source needed: OOMe and OOH are held by one oxygen each, two of them no O2
    for (const [label, smiles] of [['CoCl2(OOMe)2', 'CO[O][Co]([Cl])([Cl])[O]OC'], ['CoCl2(OOH)2', 'O[O][Co]([Cl])([Cl])[O]O']] as const) expect(smilesOf(typed(label)), label).toBe(smiles);
    // Greenwood and Earnshaw, section 14.2.1: platinum's is a side-on peroxide
    expect(counted('Pt(O2)(PPh3)2')[0]).toBe(2);
  });
  it('is held alike in a CDXML file and a molfile with a charge beside the label, and opens as the label again', () => {
    for (const label of ['CoCl2(O2)', 'CoCl(O2)', 'Co(O2)', 'Co(en)2(O2)']) for (const charge of [-1, 0, 1, 2]) {
      const doc = typed(label);
      doc.edit('Charge', () => doc.updateAtom(1, { charge }));
      const page = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml'), element = (id: string | null) => [...page.querySelectorAll('n')].find((n) => n.getAttribute('id') === id)?.getAttribute('Element');
      const inCdxml = [...page.querySelectorAll('b')].filter((b) => [element(b.getAttribute('B')), element(b.getAttribute('E'))].sort().join() === '27,8').length;
      expect(inCdxml, `${label} ${charge}`).toBe(fileBonds(doc).filter((b) => /^(?:Co\W+O|O\W+Co)$/.test(b)).length);
      const back = [...sceneToDoc(readScene('mol', writeMolFile(doc).text)!, doc.style).doc.atoms.values()];
      expect(back.map((a) => [a.label, a.charge]), `${label} ${charge}`).toEqual([[label, charge]]);
    }
  });
});

describe('superoxide and disulfide(1−) from a file', () => {
  const read = (sub: boolean, el = 'O') => [...readCdxml(`<?xml version="1.0"?><CDXML><page><fragment><n id="5" p="100 100" NodeType="Fragment"><t p="96 104"><s font="3" size="10" face="1">${el}</s><s font="3" size="10" face="${sub ? 32 : 1}">2</s><s font="3" size="10" face="${sub ? 64 : 1}">−</s></t></n></fragment></page></CDXML>`).doc.atoms.values()][0].label;
  it('keeps its lowered 2 as a count', () => {
    // no source needed: a lowered figure counts the atoms, O₂− is superoxide and O2− typed on the line oxide
    expect(read(true)).toBe('O₂−');
    expect(read(true, 'S')).toBe('S₂−');
    expect(read(false)).toBe('O2−');
    // (the 2 and its sign lowered as one piece)
    const one = readCdxml('<?xml version="1.0"?><CDXML><page><fragment><n id="5" p="100 100" NodeType="Fragment"><t p="96 104"><s font="3" size="10" face="1">O</s><s font="3" size="10" face="32">2−</s></t></n></fragment></page></CDXML>').doc;
    expect([...one.atoms.values()][0].label).toBe('O₂−');
  });
});

describe('a phosphorus in a five-membered ring drawn with a circle, on a metal', () => {
  const type = (more: [z: number, order: 1 | 2][], label?: string) => {
    const doc = new Doc();
    const pd = doc.edit('Draw', () => {
      const ids = Array.from({ length: 5 }, (_, i) => doc.addAtom(14 * Math.cos((i * 2 * Math.PI) / 5), 14 * Math.sin((i * 2 * Math.PI) / 5), i ? 6 : 15, i || !label ? {} : { label }).id);
      ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % 5], 1.5));
      more.forEach(([z, order], i) => doc.addBond(ids[0], doc.addAtom(28, i ? -14 : 14, z).id, order));
      const m = doc.addAtom(40, 0, 46).id;
      doc.addBond(m, ids[0], 1);
      return m;
    });
    return countElectrons(doc, pd)[0].ligands.map((l) => l.type).join();
  };
  it('shares an electron with it when it has a double bond or two groups besides, or its letter typed', () => {
    // no source needed: a phosphorus(V) with all five electrons in bonds has no lone pair to give, and a phospholide is X
    for (const more of [[[8, 2]], [[16, 2]], [[6, 2]], [[6, 1], [6, 1]]] as [number, 1 | 2][][]) expect(type(more), JSON.stringify(more)).toBe('X');
    for (const label of ['P', 'PH2', 'PMe2', 'P=O']) expect(type([], label), label).toBe('X');
    // (a phosphole with one group gives its lone pair)
    expect(type([[6, 1]])).toBe('L');
    for (const label of ['PH', 'PMe']) expect(type([], label), label).toBe('L');
  });
});

describe('a counted ion over an arrow with more after it', () => {
  const over = (text: string) => {
    const doc = new Doc();
    const c = doc.edit('Draw', () => {
      const [a, b] = [0, 120].map((x) => { const p = doc.addAtom(x - 6, 0).id; doc.addBond(p, doc.addAtom(x + 6, 0).id); return p; });
      const cap = doc.addCaption({ x: 45, y: -6, runs: [{ text }], justify: 'left' }).id;
      doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2, tail: { x: 20, y: 0 }, head: { x: 100, y: 0 }, step: { reactants: ['a' + a], products: ['a' + b], above: ['c' + cap], below: [] } });
      return cap;
    });
    const s = reagentSpecies(doc, doc.captions.get(c)!, plainMeasure(doc));
    return s && speciesFormula(s);
  };
  it('is not read as the only reagent', () => {
    // no source needed: each names a second reagent, which one structure can't stand for
    for (const more of ['XPhos', '2 M NaOH', '10 % Pd/C', '4 Å MS', '2 K+', '2 Na+']) expect(over(`2 Cl− (aq) in water, ${more}`), more).toBeNull();
    expect(over('2 Cl− (aq) in water')).toMatch(/Cl2/);
    // (how the step is run is no second reagent)
    for (const more of ['pH 7', 'air', 'Ar', 'stirring', 'quant.', '2 steps', 'excess', 'MW']) expect(over(`2 Cl− (aq) in water, ${more}`), more).toMatch(/Cl2/);
    expect(over('2 Cl− (aq) at 25 °C, 2 h')).toMatch(/Cl2/);
  });
});

describe('two chairs joined by a bond', () => {
  it('keep the configuration as drawn, whichever is turned first', () => {
    for (const j of [3, 2]) for (const display of ['wedge', 'hashWedge', 'solid'] as BondDisplay[]) for (const fromB of [false, true]) for (const seq of ['Bc Ac', 'Ac Bc', 'Bc Ac Bf Af', 'Bc Ac Bn', 'Ab Bb', 'Bb Ab', 'Ac Bb Af']) {
      const doc = new Doc(), L = doc.style.bondLength;
      const hex = (cy: number) => { const r = Array.from({ length: 6 }, (_, k) => doc.addAtom(200 + L * Math.sin((k * Math.PI) / 3), cy - L * Math.cos((k * Math.PI) / 3)).id); r.forEach((id, k) => doc.addBond(id, r[(k + 1) % 6])); return r; };
      const [A, B] = doc.edit('Draw', () => {
        const a = hex(200), b = hex(200 + 3 * L);
        if (fromB) doc.addBond(b[0], a[j], 1, display); else doc.addBond(a[j], b[0], 1, display);
        for (const [r, cy, k] of [[a, 200, 1], [b, 200 + 3 * L, 2]] as const) doc.addBond(r[k], doc.addAtom(200 + 2 * L * Math.sin((k * Math.PI) / 3), cy - 2 * L * Math.cos((k * Math.PI) / 3)).id, 1, 'wedge');
        return [a, b];
      });
      const was = smilesOf(doc);
      for (const s of seq.split(' ')) {
        doc.edit('View', () => { stepRing(doc, (viewRingOf(doc, s[0] === 'A' ? A : B) as { ring: Parameters<typeof stepRing>[1] }).ring, ({ c: 'chair', b: 'boat', n: 'flip', f: 'flat' } as const)[s[1] as 'c']); });
        expect(smilesOf(doc), `${j} ${display} ${fromB} ${seq} at ${s}`).toBe(was);
      }
    }
  });
});

describe('a double bond with both groups of one end on the same side', () => {
  const drawn = (swap: boolean, both = 9) => {
    const doc = new Doc(), L = doc.style.bondLength, r = Math.PI / 180;
    doc.edit('Draw', () => {
      const p = doc.addAtom(0, 0).id, q = doc.addAtom(L, 0).id;
      doc.addBond(p, q, 2);
      for (const [angle, z] of swap ? [[70, 17], [30, both]] : [[30, both], [70, 17]]) doc.addBond(p, doc.addAtom(-L * Math.cos(angle * r), -L * Math.sin(angle * r), z).id);
      doc.addBond(q, doc.addAtom(L * 1.5, -L * 0.87).id);
    });
    return doc;
  };
  it('has no E or Z, in whichever order it was drawn', () => {
    // no source needed: 1-chloro-1-fluoropropene as drawn, with no / or \\ as neither side is told
    for (const swap of [false, true]) expect(smilesOf(drawn(swap)), String(swap)).toBe('CC=C(F)Cl');
  });
  it('is crossed by Clean Up, which sets the groups apart', () => {
    const doc = drawn(false);
    doc.edit('Clean Up', () => { const o = cleanUpOptions(doc, new Set(doc.atoms.keys()))[0]; for (const [id, p] of o.pos) doc.updateAtom(id, p); for (const [id, d] of o.displays) doc.updateBond(id, { display: d }); });
    expect(doc.bondBetween(1, 2)!.display).toBe('wavy');
    // (one with two of the same group has no E or Z to say, one of them typed or not)
    const methyls = drawn(false, 6), typedOne = [...methyls.atoms.values()].find((a) => a.z === 17)!;
    methyls.edit('Me', () => methyls.updateAtom(typedOne.id, { z: 6, label: 'Me' }));
    expect(cleanUpOptions(methyls, new Set(methyls.atoms.keys()))[0].displays.get(methyls.bondBetween(1, 2)!.id) ?? 'solid').toBe('solid');
    // (nor one that only shares its name: two contracted groups of one label)
    const groups = drawn(false, 6), [one, two] = [...groups.atoms.values()].filter((a) => groups.bondBetween(1, a.id) && a.id !== 2);
    groups.edit('Groups', () => { groups.updateAtom(one.id, { label: 'Foo', group: 'CC' }); groups.updateAtom(two.id, { label: 'Foo', group: 'CO' }); });
    expect(cleanUpOptions(groups, new Set(groups.atoms.keys()))[0].displays.get(groups.bondBetween(1, 2)!.id)).toBe('wavy');
    // (nor has an allene's end an E or Z to leave open)
    const allene = drawn(false), far = [...allene.atoms.values()].at(-1)!;
    allene.edit('Allene', () => { allene.updateBond(allene.bondBetween(2, far.id)!.id, { order: 2 }); allene.updateAtom(far.id, { x: 2 * allene.style.bondLength, y: 0 }); });
    expect(cleanUpOptions(allene, new Set(allene.atoms.keys()))[0].displays.get(allene.bondBetween(1, 2)!.id) ?? 'solid').toBe('solid');
    const same = drawn(false, 17);
    expect(cleanUpOptions(same, new Set(same.atoms.keys()))[0].displays.get(same.bondBetween(1, 2)!.id) ?? 'solid').toBe('solid');
  });
});

describe('a hollow wedge crossed by two bonds, one gap inside the other', () => {
  it('has one gap, drawn either way', () => {
    for (const backwards of [false, true]) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const p = doc.addAtom(100, 100).id, q = doc.addAtom(160, 100).id;
        doc.addBond(backwards ? q : p, backwards ? p : q, 1, 'hollowWedge');
        // (one bold bond with a wide gap, and a plain one within it)
        doc.updateBond(doc.addBond(doc.addAtom(130, 70).id, doc.addAtom(130, 130).id, 1, 'bold')!.id, { z: 1000 } as Partial<Bond>);
        doc.updateBond(doc.addBond(doc.addAtom(130.5, 72).id, doc.addAtom(130.5, 128).id)!.id, { z: 1001 } as Partial<Bond>);
      });
      const over = (x: number) => recordPicture(doc)!.items.some((it) => {
        if (it.kind !== 'path') return false;
        let at = { x: 0, y: 0 };
        return it.segs.some((s) => {
          if (s.k === 'Z') return false;
          const from = at;
          at = { x: s.x, y: s.y };
          return s.k !== 'M' && Math.abs(at.x - from.x) > 0.3 && Math.abs(at.y - from.y) < 5 && Math.abs(at.y - 100) < 8 && Math.min(from.x, at.x) < x && Math.max(from.x, at.x) > x;
        });
      });
      // (the wide gap goes from 127.4 to 132.6: neither the plain bond's gap inside it ends it early nor starts it late)
      expect([110, 128, 130, 132, 150].map(over), String(backwards)).toEqual([true, false, false, false, true]);
    }
  });
});

describe('an arrow with only a tail head that runs under its structures', () => {
  it('keeps its starting material and product, as one drawn forwards does', () => {
    for (const backwards of [false, true]) {
      const doc = new Doc(), L = doc.style.bondLength;
      const [a, d, r] = doc.edit('Draw', () => {
        const pair = (x: number) => { const p = doc.addAtom(x, 0).id; doc.addBond(p, doc.addAtom(x + L, 0).id); return p; };
        const p = pair(0), q = pair(200), from = { x: 5, y: 60 }, to = { x: 205, y: 60 };
        const step: StepRoles = { reactants: ['a' + p], products: ['a' + q], above: [], below: [] };
        const arrow = doc.addArrow({ tail: backwards ? to : from, head: backwards ? from : to, ...(backwards ? { headStyle: 'none', tailStyle: 'full' } : {}), step } as unknown as Parameters<Doc['addArrow']>[0]);
        return [p, q, arrow.id];
      });
      expect(rolesOf(doc.arrows.get(r)!, schemeItems(doc, plainMeasure(doc)), L, doc), String(backwards)).toMatchObject({ reactants: ['a' + a], products: ['a' + d], above: [], below: [] });
    }
  });
});

describe('R/S labels the engine fails on after an edit', () => {
  afterEach(() => setStereoEngine(null));
  const edited = async () => {
    let broken = false;
    setStereoEngine(async (jobs) => { if (broken) throw new Error('stopped'); return jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, j.generic)); });
    const { doc } = readCdxml(`<?xml version="1.0"?><CDXML BondLength="14.4"><page id="9"><fragment id="8">
<n id="1" p="100 100" AS="S" ShowAtomStereo="yes"><objecttag TagType="Unknown" Name="stereo"><t p="105 95"><s font="3" size="8" color="0">(S)</s></t></objecttag></n>
<n id="2" p="87.5 92.8"/><n id="3" p="100 114.4" Element="7" NumHydrogens="2"><t p="100 114.4"><s font="3" size="10" face="96">NH2</s></t></n>
<n id="4" p="112.5 92.8"/><n id="5" p="125 100"/><n id="6" p="137.5 92.8" Element="35"><t p="137.5 92.8"><s font="3" size="10" face="96">Br</s></t></n>
<b id="11" B="1" E="2"/><b id="12" B="1" E="3" Display="WedgeBegin"/><b id="13" B="1" E="4"/><b id="14" B="4" E="5"/><b id="15" B="5" E="6"/>
</fragment></page></CDXML>`);
    const live = new LiveStereo(doc, askStereo);
    doc.stereo = live;
    await live.update();
    const centre = [...doc.atoms.values()].find((a) => a.showStereo)!.id;
    live.asFirst('a', centre);
    broken = true;
    const br = [...doc.atoms.values()].find((a) => a.z === 35)!;
    doc.edit('F', () => doc.updateAtom(br.id, { z: 9, label: null }));
    await live.update().catch(() => {});
    return doc;
  };
  it('are left out of a picture\'s drawing and a slide\'s', async () => {
    const doc = await edited(), part = embedDrawingOf(doc);
    // (while they are only being worked out, they stay)
    expect(JSON.stringify(recordPicture(part)!.items)).toContain('(S)');
    expect(writeCdxml(part, { name: 'a.cdxml' })).toContain('(S)');
    expect(await stereoReady([part])).toBe(false);
    expect(writeCdxml(part, { name: 'a.cdxml' })).not.toMatch(/\(S\)|AS="S"/);
    expect(JSON.stringify(recordPicture(part)!.items)).not.toContain('(S)');
    const zip = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: Deck.design(new Doc(), { w: 960, h: 540 }).master, slides: [{ id: 1, layout: 'blank', doc: part, notes: '' }] } as Parameters<typeof writePptx>[0],
      { async picture() { return { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', png: new Uint8Array([1]), box: { x1: 0, y1: 0, x2: 9, y2: 9 } }; }, async svgToPng() { return new Uint8Array(); } } as unknown as Parameters<typeof writePptx>[1]));
    const all = Object.entries(zip).filter(([n]) => /\.(?:xml|svg)$/.test(n)).map(([, v]) => strFromU8(v)).join('\n');
    expect(all).toContain('ShowAtomStereo');
    expect(all).not.toMatch(/>\(S\)<|&gt;\(S\)&lt;| AS=(?:"|&quot;)S/);
  });
});
