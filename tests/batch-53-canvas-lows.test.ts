// @vitest-environment jsdom
//
// [C] batch 53: Canvas editor lows (coordinators #1211). Each test fails before its fix.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { LayersPanel } from '../src/ui/layers-panel';
import { chargedGroupSmiles, type NewmanMol } from '../src/chem/newman';

window.requestAnimationFrame = () => 0;
const noop = () => undefined;

function editor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const renderer = new Renderer(scene, overlay);
  const ed = new Editor(doc, renderer, host);
  ed.paused = true;
  return { ed, renderer };
}

/** A benzene ring (six atoms, alternate double bonds) held in an energy diagram's figure, hidden or locked. */
function ringInFigure(patch: { hidden?: boolean; locked?: boolean }, extras = false) {
  const doc = new Doc();
  const ids: number[] = [], captions: number[] = [], arrows: number[] = [];
  doc.edit('Draw', () => {
    for (let i = 0; i < 6; i++) ids.push(doc.addAtom(200 + 30 * Math.cos((i * Math.PI) / 3), 200 + 30 * Math.sin((i * Math.PI) / 3)).id);
    for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6], i % 2 ? 1 : 2);
    if (extras) {
      captions.push(doc.addCaption({ x: 160, y: 160, runs: [{ text: 'TS' }], justify: 'left' }).id);
      arrows.push(doc.addArrow({ tail: { x: 160, y: 240 }, head: { x: 240, y: 240 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 4, headWidth: 1.5 }).id);
    }
    doc.addShape({ kind: 'rect', x1: 150, y1: 150, x2: 250, y2: 250, energy: {} as never, ...patch, frame: { atoms: ids, captions, arrows, shapes: [], padX: 4, padY: 4, fit: false } } as never);
  });
  return { doc, ids };
}

describe('a locked or hidden figure', () => {
  it('has no Selection Pane row of its own for its structure, text or arrow when locked', () => {
    const { doc } = ringInFigure({ locked: true }, true);
    const section = document.createElement('section');
    document.body.append(section);
    const panel = new LayersPanel(section, { select: noop, selected: () => [], edit: (label, f) => doc.edit(label, f) });
    panel.show(doc, true);
    expect(section.textContent).not.toContain('Structure 1');
    expect(section.textContent).not.toContain('TS');
    expect(section.textContent).not.toContain('Arrow 1');
  });

  it('does not have its ring picked by a right-click in the ring\'s middle', () => {
    const { doc } = ringInFigure({ locked: true });
    const { ed, renderer } = editor(doc);
    const s = renderer.toScreen({ x: 200, y: 200 });
    ed.contextPick(new MouseEvent('contextmenu', { clientX: s.x, clientY: s.y, button: 2 }));
    expect(ed.sel.atoms.size).toBe(0);
  });

  it('does not take in an atom dragged onto one of its atoms', () => {
    const { doc, ids } = ringInFigure({ hidden: true });
    let lone = 0;
    doc.edit('Draw', () => { lone = doc.addAtom(400, 400).id; });
    const { ed } = editor(doc);
    const target = doc.atoms.get(ids[0])!;
    const join = (ed as unknown as { joinTarget: (id: number, at: { x: number; y: number }) => unknown }).joinTarget.bind(ed);
    expect(join(lone, { x: target.x + 1, y: target.y })).toBeNull();
  });
});

describe('Newman and sawhorse projections', () => {
  it('keep an isotope in a charged group\'s SMILES', () => {
    // (ethylammonium labeled with nitrogen-15: C–C–¹⁵NH₃⁺, viewed down the C–N bond)
    // A bracket atom is written isotope, symbol, hydrogen count, charge: OpenSMILES specification,
    // section 3.1.1 "Atoms", and Daylight SMILES Theory Manual, section 3.2.4 "Isotopes" ([13CH4]).
    const mol: NewmanMol = {
      atoms: [{ z: 6, charge: 0 }, { z: 7, charge: 1, mass: 15 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }, { z: 6, charge: 0 }],
      bonds: [{ a: 0, b: 1, order: 1 }, { a: 1, b: 2, order: 1 }, { a: 1, b: 3, order: 1 }, { a: 1, b: 4, order: 1 }, { a: 0, b: 5, order: 1 }],
    };
    expect(chargedGroupSmiles(mol, 1, 0)).toBe('[15NH3+]');
  });
});
