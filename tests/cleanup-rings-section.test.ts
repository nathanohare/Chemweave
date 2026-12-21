// @vitest-environment jsdom
//
// Clean Up, chairs and catalytic cycles: a Ring Flip of a chair drawn turned on the page, a ring
// fused onto a cycle's shared stretch, a large chain that curls round, a 3-D fusion next to an
// exocyclic =CH2, a chair redraw with a variable attachment, Clean Up of a variable attachment,
// a species box that covers a whole arc, compound numbers in Smart Schemes, and Clean Up options
// that differ only by a visible atom mark.

import { describe, expect, it, vi } from 'vitest';
import { Doc, type BondDisplay, type Caption } from '../src/model';
import { stepRing, viewNow, viewRingOf, type RingStep, type ViewRing } from '../src/chem/ring-views';
import { readNet, layoutNet, type NetLink } from '../src/chem/cycle-net';
import { cleanUp, cleanUpOptions, cleanUpWays, type CleanAtom, type CleanBond } from '../src/chem/cleanup';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { fusions3d } from '../src/chem/fuse3d';
import { plainMeasure } from '../src/chem/reaction';
import { blankCycle, CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { chemRuns } from '../src/text/chemtext';
import { plainText } from '../src/richtext';
import { readMolfile, writeMolFile } from '../src/io/chem-formats';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

const vrOf = (doc: Doc, ring: number[]): ViewRing => {
  const got = viewRingOf(doc, ring);
  if (!('ring' in got)) throw new Error(got.why);
  return got.ring;
};
const step = (doc: Doc, ring: number[], s: RingStep) => { let v = ''; doc.edit('ring', () => { v = stepRing(doc, vrOf(doc, ring), s); }); return v; };

/** A flat cyclohexane round (200, 200), corner at the top, with a group straight out at each place given. */
function flatRing(subs: [number, BondDisplay][]): { doc: Doc; ring: number[] } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const ring: number[] = [];
  doc.bulk(() => {
    for (let k = 0; k < 6; k++) {
      const t = ((-90 + 60 * k) * Math.PI) / 180;
      ring.push(doc.addAtom(200 + L * Math.cos(t), 200 + L * Math.sin(t)).id);
    }
    ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
    for (const [k, display] of subs) {
      const t = ((-90 + 60 * k) * Math.PI) / 180;
      const a = doc.atoms.get(ring[k])!;
      const s = doc.addAtom(a.x + L * Math.cos(t), a.y + L * Math.sin(t));
      doc.addBond(ring[k], s.id, 1, display);
    }
  });
  return { doc, ring };
}

describe('Ring Flip of a chair drawn turned on the page', () => {
  // each group's bond along the chair's up-and-down (axial) direction, the chair turned `deg`
  const axial = (doc: Doc, ring: number[], deg: number) => {
    const t = (deg * Math.PI) / 180;
    const up = { x: -Math.sin(t), y: Math.cos(t) };
    return vrOf(doc, ring).subs.map((s) => {
      const a = doc.atoms.get(s.at)!, b = doc.atoms.get(s.first)!;
      const dx = b.x - a.x, dy = b.y - a.y;
      return Math.abs(dx * up.y - dy * up.x) < 0.2 * Math.abs(dx * up.x + dy * up.y);
    });
  };
  /** cis-1,3: one chair has both groups equatorial, the other both axial; drawn as a chair and turned `deg`. */
  const turnedChair = (deg: number) => {
    const { doc, ring } = flatRing([[0, 'wedge'], [2, 'wedge']]);
    step(doc, ring, 'chair');
    const t = (deg * Math.PI) / 180;
    doc.edit('Rotate', () => {
      for (const a of [...doc.atoms.values()]) {
        const dx = a.x - 200, dy = a.y - 200;
        doc.updateAtom(a.id, { x: 200 + dx * Math.cos(t) - dy * Math.sin(t), y: 200 + dx * Math.sin(t) + dy * Math.cos(t) });
      }
    });
    expect(viewNow(doc, vrOf(doc, ring)).view, `${deg}°`).toBe('chair');
    expect(axial(doc, ring, deg), `${deg}°`).toEqual([false, false]);
    return { doc, ring };
  };
  const TURNS = [0, 50, 60, 90, 110, 150, 180, 210, 225, 295, 300, 325];
  it('puts the axial groups equatorial and the equatorial ones axial at any turn', () => {
    for (const deg of TURNS) {
      const { doc, ring } = turnedChair(deg);
      expect(step(doc, ring, 'flip')).toBe('chair-flip');
      // (the flipped chair is drawn upright)
      expect(axial(doc, ring, 0), `${deg}°`).toEqual([true, true]);
    }
  });
  it('does the same for Flipped Chair and for Tab from a chair, and Chair keeps the conformer', () => {
    for (const deg of TURNS) {
      for (const s of ['chair-flip', 'next'] as const) {
        const { doc, ring } = turnedChair(deg);
        expect(step(doc, ring, s)).toBe('chair-flip');
        expect(axial(doc, ring, 0), `${s} at ${deg}°`).toEqual([true, true]);
      }
      const { doc, ring } = turnedChair(deg);
      expect(step(doc, ring, 'chair')).toBe('chair');
      expect(axial(doc, ring, 0), `chair at ${deg}°`).toEqual([false, false]);
    }
  });
});

describe('a loop fused onto a cycle by a shared stretch of two species', () => {
  it('is not made many times larger when its shared step needs more than the straight line gives', () => {
    // loop 0: 0→1→2→3→0; loop 1 shares the step 1→2: 1→2→4→5→1
    const links: NetLink[] = [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 0 }, { from: 2, to: 4 }, { from: 4, to: 5 }, { from: 5, to: 1 }];
    const net = readNet(6, links)!;
    expect(net.joins[0].kind).toBe('fused');
    const boxes = [0, 1, 2, 3, 4, 5].map((i) => (i >= 4 ? { w: 70, h: 30 } : { w: 20, h: 20 }));
    const p = layoutNet(net, links, { boxes, need: links.map(() => 40) }, { bond: 14, gap: 3 });
    // (a loop of four species of these sizes needs a radius of a few bond lengths, not about 70)
    expect(p.rings[1].R).toBeLessThan(3 * p.rings[0].R);
  });
});

describe('Clean Up of a large chain that curls round', () => {
  it('does not sort the entire perimeter for every edge of a single macrocycle', () => {
    const n = 64;
    const atoms = Array.from({ length: n }, (_, i) => ({
      x: 150 * Math.cos(2 * Math.PI * i / n),
      y: 150 * Math.sin(2 * Math.PI * i / n),
    }));
    const bonds: CleanBond[] = atoms.map((_, i) => [i, (i + 1) % n, 1]);
    const sort = vi.spyOn(Array.prototype, 'sort');
    let full = 0;
    try {
      cleanUp(atoms, bonds, 14);
      full = sort.mock.contexts.filter((a) => Array.isArray(a) && a.length === n).length;
    } finally {
      sort.mockRestore();
    }
    expect(full).toBeLessThan(n);
  });

  // a zigzag chain whose every 24th stretch is a run of double bonds drawn all turning one way
  function curled(n: number): { atoms: CleanAtom[]; bonds: CleanBond[] } {
    const atoms: CleanAtom[] = [], bonds: CleanBond[] = [];
    let ang = 0, x = 0, y = 0, turn = 1;
    for (let i = 0; i < n; i++) {
      atoms.push({ x, y });
      if (i % 24 >= 16) ang += Math.PI / 3;
      else { turn = -turn; ang += (turn * Math.PI) / 3; }
      x += Math.cos(ang); y += Math.sin(ang);
    }
    for (let i = 0; i + 1 < n; i++) bonds.push([i, i + 1, i % 24 >= 16 && i % 2 === 0 ? 2 : 1]);
    return { atoms, bonds };
  }
  it('untangles 600 atoms in seconds, not minutes', () => {
    const { atoms, bonds } = curled(600);
    const out = cleanUp(atoms, bonds, 1);
    expect(out.length).toBe(600);
    // (the test's time limit is the check: about 3 s here, against about 100 s before, so a
    // machine several times slower still passes)
  }, 45000);
});

describe('fusing a chair onto a chair next to an exocyclic =CH2', () => {
  it('does not take the =CH2 carbon into the new ring', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.bulk(() => { ids = placeTemplate(doc, templateById('chair-ae')!, freePlacement({ x: 100, y: 100 }, 14.4)); });
    const ring = new Set(ids.slice(0, 6));
    const b = [...doc.bonds.values()].find((x) => ring.has(x.a1) && ring.has(x.a2))!;
    const p = b.a1;
    // the ring atom's two plain bond ends become one =CH2
    const stubs = (doc.adj.get(p) ?? []).map((bid) => doc.bonds.get(bid)!).filter((x) => !ring.has(x.a1) || !ring.has(x.a2));
    expect(stubs.length).toBe(2);
    const ch2 = stubs[0].a1 === p ? stubs[0].a2 : stubs[0].a1;
    doc.edit('Methylene', () => {
      doc.updateBond(stubs[0].id, { ...stubs[0], order: 2 });
      doc.removeAtom(stubs[1].a1 === p ? stubs[1].a2 : stubs[1].a1);
    });
    for (const f of fusions3d(doc, templateById('chair')!, b.id) ?? []) expect([...f.existing.values()]).not.toContain(ch2);
  });
});

/** A ring (`bonds` single or alternating) round (200, 200) with a variable attachment over atoms 0 and 1 and a Cl on it. */
function variableAttachment(alternate: boolean, size = 1) {
  const doc = new Doc();
  const L = doc.style.bondLength * size;
  const ring: number[] = [];
  let v = 0, cl = 0;
  doc.bulk(() => {
    for (let k = 0; k < 6; k++) {
      const t = ((k * 60 + 7) * Math.PI) / 180;
      ring.push(doc.addAtom(200 + L * Math.cos(t), 200 + L * Math.sin(t)).id);
    }
    ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], alternate && k % 2 === 0 ? 2 : 1));
    v = doc.addAtom(0, 0, 0, { multi: [ring[0], ring[1]], variable: true, ringOf: [...ring] } as never).id;
    cl = doc.addAtom(300, 150, 17).id;
    doc.addBond(v, cl, 1);
  });
  return { doc, ring, v, cl, L };
}

describe('Chair redraw of a ring with a variable attachment', () => {
  it('is refused, as for a ring with a hapto bond', () => {
    const { doc, ring } = variableAttachment(false);
    const got = viewRingOf(doc, ring);
    expect('why' in got).toBe(true);
  });

  it('writes the chair stereo wedges to MOL when its depths are missing', () => {
    // cis-Cyclohexane-1,2-diol (PubChem CID 92903). Its two OH groups are on the same face
    // of the ring (IUPAC 2013 Recommendations, P-93.5.1.1).
    const { doc, ring } = flatRing([[0, 'wedge'], [1, 'wedge']]);
    const subs = vrOf(doc, ring).subs;
    doc.edit('Draw substituents', () => {
      for (const s of subs) doc.updateAtom(s.first, { z: 8 });
    });
    expect(step(doc, ring, 'chair')).toBe('chair');
    doc.edit('Make legacy drawing', () => {
      for (const atom of doc.atoms.values()) doc.updateAtom(atom.id, { depth: undefined });
      const mid = doc.centreOf({ multi: ring })!;
      const c = doc.addAtom(mid.x, mid.y, 0, { multi: ring.slice(2, 4), ringOf: ring, variable: true });
      doc.addBond(c.id, doc.addAtom(mid.x + 3 * doc.style.bondLength, mid.y).id);
    });
    expect(viewRingOf(doc, ring)).toHaveProperty('why');
    const mol = readMolfile(writeMolFile(doc).text)!;
    expect(mol.bonds.some((b) => b.attach === 'any')).toBe(true);
    const wedges = mol.bonds.filter((b) => b.stereo === 'wedge' || b.stereo === 'hash');
    expect(wedges).toHaveLength(2);
    expect(wedges.map((b) => mol.atoms[b.b].sym)).toEqual(['O', 'O']);
    expect(wedges[0].stereo).toBe(wedges[1].stereo);
  });
});

describe('Chair redraw of a ring that shares an atom with a ring bonded to a metal', () => {
  it('says the ring is joined to another, not that it is bonded to the metal', () => {
    const { doc, ring } = flatRing([]);
    const L = doc.style.bondLength;
    doc.edit('Spiro', () => {
      // a five-membered ring on ring atom 3 (the bottom), with a hapto bond over its middle to Fe
      const a = doc.atoms.get(ring[3])!;
      const five = [ring[3]];
      const R = L / (2 * Math.sin(Math.PI / 5));
      const cy = a.y + R;
      for (let k = 1; k < 5; k++) { const t = -Math.PI / 2 + (2 * Math.PI * k) / 5; five.push(doc.addAtom(a.x + R * Math.cos(t), cy + R * Math.sin(t)).id); }
      five.forEach((id, k) => doc.addBond(id, five[(k + 1) % 5], 1));
      const c = doc.addAtom(0, 0, 0, { multi: [...five] } as never);
      const fe = doc.addAtom(a.x + 2 * L, cy, 26);
      doc.addBond(fe.id, c.id, 1);
    });
    const got = viewRingOf(doc, ring);
    expect('why' in got && got.why).not.toContain('metal');
  });
});

describe('Clean Up of a variable attachment', () => {
  it.each([true, false])('keeps the group outside the ring (stored ring: %s)', (hasRing) => {
    // Chlorobenzene (PubChem CID 7964), drawn with an unspecified attachment position.
    const { doc, ring, v, cl, L } = variableAttachment(true, 1.1);
    doc.edit('Place attachment', () => {
      doc.updateAtom(v, { ringOf: hasRing ? ring : undefined });
      doc.updateAtom(cl, { x: 198, y: 200 });
    });
    const w = cleanUpWays(doc, new Set([...ring, v, cl]))[0];
    doc.edit('Clean Up', () => { for (const [id, p] of w.moves) doc.updateAtom(id, { x: p.x, y: p.y }); });
    const pts = ring.map((id) => doc.atoms.get(id)!);
    const mid = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
    const radius = Math.max(...pts.map((p) => Math.hypot(p.x - mid.x, p.y - mid.y)));
    const group = doc.atoms.get(cl)!;
    expect(Math.hypot(group.x - mid.x, group.y - mid.y)).toBeGreaterThan(radius + L / 2);
    // (a point on one ring edge, from a file: the group is on that edge's side, its bond not across the ring)
    const at = doc.atoms.get(v)!;
    if (!hasRing) expect(Math.hypot(group.x - at.x, group.y - at.y)).toBeLessThan(Math.hypot(group.x - mid.x, group.y - mid.y));
  });
});

describe('Clean Up of a group between two variable attachments', () => {
  it('keeps the group near both rings instead of pushing it past the far one', () => {
    // Diphenylmethane (PubChem CID 7580), each phenyl drawn with an unspecified attachment position.
    const doc = new Doc();
    const L = doc.style.bondLength;
    const rings: number[][] = [];
    const points: number[] = [];
    let ch2 = 0;
    doc.bulk(() => {
      for (const cx of [200, 200 + 10 * L]) {
        const ring: number[] = [];
        for (let k = 0; k < 6; k++) {
          const t = ((k * 60 + 30) * Math.PI) / 180;
          ring.push(doc.addAtom(cx + L * Math.cos(t), 200 + L * Math.sin(t)).id);
        }
        ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], k % 2 ? 1 : 2));
        rings.push(ring);
        points.push(doc.addAtom(cx, 200, 0, { multi: [ring[0], ring[1]], variable: true, ringOf: [...ring] } as never).id);
      }
      ch2 = doc.addAtom(200 + 5 * L, 200).id;
      for (const p of points) doc.addBond(p, ch2, 1);
    });
    const w = cleanUpWays(doc, new Set([...rings.flat(), ...points, ch2]))[0];
    doc.edit('Clean Up', () => { for (const [id, p] of w.moves) doc.updateAtom(id, { x: p.x, y: p.y }); });
    const at = (id: number) => doc.atoms.get(id)!;
    const span = Math.hypot(at(points[0]).x - at(points[1]).x, at(points[0]).y - at(points[1]).y);
    for (const p of points) {
      expect(Math.hypot(at(ch2).x - at(p).x, at(ch2).y - at(p).y)).toBeLessThanOrEqual(span);
    }
  });
});

describe('Clean Up of part of a ring with a variable attachment', () => {
  it('still holds the point at the middle of its atoms when the whole ring is not cleaned up', () => {
    const { doc, ring, v, cl } = variableAttachment(true, 1.1);
    const part = new Set([ring[0], ring[1], ring[2], v, cl]);
    const w = cleanUpWays(doc, part)[0];
    const at = new Map([...part].map((id) => [id, { x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y }]));
    for (const [id, p] of w.moves) at.set(id, p);
    const a = at.get(ring[0])!, b = at.get(ring[1])!, c = at.get(v)!;
    expect(Math.hypot(c.x - (a.x + b.x) / 2, c.y - (a.y + b.y) / 2)).toBeLessThan(1e-6);
  });
});

describe('a catalytic cycle laid out round a species box larger than the loop', () => {
  it('makes the loop larger rather than putting the other species inside the box', () => {
    const links: NetLink[] = [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 0 }];
    const net = readNet(3, links)!;
    const boxes = [{ w: 300, h: 300 }, { w: 20, h: 20 }, { w: 20, h: 20 }];
    const p = layoutNet(net, links, { boxes, need: [30, 30, 30] }, { bond: 14, gap: 3 });
    const inBig = (q: { x: number; y: number }) => Math.abs(q.x - p.at[0].x) < 150 && Math.abs(q.y - p.at[0].y) < 150;
    expect(inBig(p.at[1])).toBe(false);
    expect(inBig(p.at[2])).toBe(false);
  });

  it.each([false, true])('fits a single closed loop around an oversized species (counterclockwise: %s)', (anticlockwise) => {
    const doc = new Doc();
    const caps = doc.edit('Draw species', () => ['A', 'B', 'C'].map((text, k) =>
      doc.addCaption({ x: k * 400, y: 0, runs: [{ text }], justify: 'center' }).id));
    const m = {
      ...plainMeasure(doc),
      captionBox(c: Caption) {
        const h = c.id === caps[0] ? 150 : 10;
        return { x1: c.x - h, y1: c.y - h, x2: c.x + h, y2: c.y + h };
      },
    };
    buildCycle(doc, m, blankCycle(3), { names: 'none', reagentArrows: false, anticlockwise }, { x: 600, y: 600 },
      caps.map((caption) => ({ atoms: [], caption })));
    const big = doc.captions.get(caps[0])!;
    for (const id of caps.slice(1)) {
      const c = doc.captions.get(id)!;
      expect(Math.max(Math.abs(c.x - big.x), Math.abs(c.y - big.y))).toBeGreaterThan(160);
    }
  });
});

describe('Insert Catalytic Cycle with selected structures', () => {
  it('says how many selected structures a ready-made cycle has no place for, and leaves them where they are', () => {
    const doc = new Doc();
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const editor = new Editor(doc, new Renderer(document.createElement('canvas'), document.createElement('canvas')), document.createElement('div'));
    context.mockRestore();
    const ids = doc.edit('Draw', () => Array.from({ length: 5 }, (_, i) => doc.addAtom(100 * i, 0).id));
    const m = plainMeasure(doc);
    Object.assign(editor, { measure: () => m, fullMeasure: () => m, requestScene: () => {}, requestOverlay: () => {} });
    editor.sel.atoms = new Set(ids);
    const notice = vi.fn();
    editor.onNotice = notice;
    editor.insertCycle(blankCycle(3), { names: 'none', reagentArrows: false }, { x: 400, y: 400 });
    expect(doc.arrows.size).toBe(3);
    expect(notice).toHaveBeenCalledWith('This cycle has places for 3 structures, so 2 of the 5 selected were left out. The Catalytic Cycle layout makes a place for each.');
    // (the last two, in reading order, are not part of the cycle)
    expect(ids.slice(3).map((id) => [doc.atoms.get(id)!.x, doc.atoms.get(id)!.y])).toEqual([[300, 0], [400, 0]]);
    const refs = [...doc.arrows.values()].flatMap((r) => [...r.step!.reactants, ...r.step!.products]);
    expect(refs.some((r) => ids.slice(3).some((id) => r === `a${id}`))).toBe(false);
    doc.undo();
    expect([doc.arrows.size, doc.atoms.size]).toEqual([0, 5]);
    // as many as there are places: nothing to say
    notice.mockClear();
    editor.sel.atoms = new Set(ids.slice(0, 3));
    editor.insertCycle(blankCycle(3), { names: 'none', reagentArrows: false }, { x: 400, y: 400 });
    expect(notice).not.toHaveBeenCalled();
  });

  it('puts all thirteen selected structures round the loop', () => {
    const doc = new Doc();
    const ids = doc.edit('Draw', () => Array.from({ length: 13 }, (_, i) => doc.addAtom(100 * i, 0).id));
    const made = buildCycle(doc, plainMeasure(doc), blankCycle(13), { names: 'none', reagentArrows: false }, { x: 600, y: 600 }, ids.map((id) => ({ atoms: [id] })));
    expect(made.arrows).toHaveLength(13);
    const refs = new Set(made.arrows.flatMap((id) => doc.arrows.get(id)!.step!.reactants));
    expect(refs).toEqual(new Set(ids.map((id) => `a${id}`)));
  });

  it('takes each structure\'s compound number with it', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    const frags = doc.edit('Draw', () => [0, 1, 2].map((i) => {
      const a = doc.addAtom(i * 80, 0), b = doc.addAtom(i * 80 + L, 0);
      doc.addBond(a.id, b.id);
      doc.addCaption({ x: i * 80 + L / 2, y: 0.9 * L, runs: chemRuns(String(i + 1)), justify: 'center' });
      return [a.id, b.id];
    }));
    buildCycle(doc, m, CYCLE_PRESETS.find((p) => p.id === 'buchwald')!.spec, { names: 'short', reagentArrows: true }, { x: 2000, y: 2000 }, frags.map((atoms) => ({ atoms })));
    frags.forEach((f, i) => {
      const a = doc.atoms.get(f[0])!, b = doc.atoms.get(f[1])!;
      const c = [...doc.captions.values()].find((x) => plainText(x.runs) === String(i + 1))!;
      expect(Math.hypot(c.x - (a.x + b.x) / 2, c.y - (a.y + b.y) / 2)).toBeLessThan(3 * L);
    });
  });

  it('moves the compound numbers with a new catalytic cycle', () => {
    // Ethane (PubChem CID 6324) stands in for each selected structure.
    const doc = new Doc();
    const L = doc.style.bondLength;
    const species = doc.edit('Draw structures', () => [0, 1, 2].map((i) => {
      const x = i * 80;
      const a = doc.addAtom(x, 0), b = doc.addAtom(x + L, 0);
      doc.addBond(a.id, b.id);
      const c = doc.addCaption({ x: x + L / 2, y: 0.9 * L, runs: [{ text: String(i + 1) }], justify: 'center' });
      return { atoms: [a.id, b.id], caption: c.id };
    }));
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const editor = new Editor(doc, new Renderer(document.createElement('canvas'), document.createElement('canvas')), document.createElement('div'));
    context.mockRestore();
    const m = plainMeasure(doc);
    Object.assign(editor, { measure: () => m, fullMeasure: () => m, requestScene: () => {}, requestOverlay: () => {} });
    editor.sel.atoms = new Set(species.flatMap((s) => s.atoms));
    const positions = () => species.map(({ caption }) => { const { x, y } = doc.captions.get(caption)!; return { x, y }; });
    const original = positions();
    const at = { x: 400, y: 400 };
    editor.insertCycle(blankCycle(3), { names: 'none', reagentArrows: false }, at);
    const frame = [...doc.shapes.values()].find((s) => s.smart)?.frame;
    expect(frame?.captions).toEqual(expect.arrayContaining(species.map((s) => s.caption)));
    const inserted = positions();
    expect(editor.nudge(37, -21)).toBe(true);
    expect(positions()).toEqual(inserted.map(({ x, y }) => ({ x: x + 37, y: y - 21 })));
    expect(doc.undo()).toBe(true);
    expect(positions()).toEqual(inserted);
    expect(doc.undo()).toBe(true);
    expect(positions()).toEqual(original);
    expect(doc.shapes.size).toBe(0);
  });
});

describe('Clean Up options', () => {
  it('keeps a flip that swaps a charged end with an uncharged one', () => {
    // HO–CH2CH2CH2–O⁻ drawn as a zigzag that looks the same flipped left to right
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ids: number[] = [];
    doc.bulk(() => {
      for (let i = 0; i < 5; i++) ids.push(doc.addAtom(100 + i * L * 0.866, 100 + (i % 2 ? -L / 2 : 0), i === 0 || i === 4 ? 8 : 6).id);
      for (let i = 0; i < 4; i++) doc.addBond(ids[i], ids[i + 1], 1);
      doc.updateAtom(ids[0], { charge: -1 });
    });
    expect(cleanUpOptions(doc, new Set(ids)).map((o) => o.label)).toContain('Flipped left to right');
  });
  it('keeps a flip that swaps a radical end with a plain one', () => {
    // a propyl radical, ·CH2CH2CH3, drawn as a zigzag that looks the same flipped left to right
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ids: number[] = [];
    doc.bulk(() => {
      for (let i = 0; i < 3; i++) ids.push(doc.addAtom(100 + i * L * 0.866, 100 + (i % 2 ? -L / 2 : 0)).id);
      for (let i = 0; i < 2; i++) doc.addBond(ids[i], ids[i + 1], 1);
      doc.updateAtom(ids[0], { radical: 'doublet' });
    });
    expect(cleanUpOptions(doc, new Set(ids)).map((o) => o.label)).toContain('Flipped left to right');
  });

  it('keeps a flip that swaps two numbered attachment diamonds', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.edit('Draw attachment points', () => {
      const a = doc.addAtom(-Math.sqrt(3) * L / 2, 0, 0, { attach: 'Diamond', attachNum: 1 });
      const b = doc.addAtom(0, -L / 2);
      const c = doc.addAtom(Math.sqrt(3) * L / 2, 0, 0, { attach: 'Diamond', attachNum: 2 });
      doc.addBond(a.id, b.id);
      doc.addBond(b.id, c.id);
    });
    expect(cleanUpOptions(doc, new Set(doc.atoms.keys())).map((o) => o.label)).toContain('Flipped left to right');
  });
});
