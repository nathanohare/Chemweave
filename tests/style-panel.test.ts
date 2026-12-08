// @vitest-environment jsdom
//
// Style panel controls for structures: Label font displays the active font as a value rather
// than a muted placeholder (unless mixed), and Terminal methyls uses concise wording ("Hidden").

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { setLabelFont } from '../src/editor/label-font';
import { StylePanel } from '../src/ui/style-panel';
import type { Selection } from '../src/editor/editor';

function mountPanel(doc: Doc, sel: () => Selection): { body: HTMLElement; panel: StylePanel } {
  document.body.innerHTML = '<section id="style-section"><h2>Style</h2><div id="style-body"></div></section>';
  const section = document.getElementById('style-section')!;
  const body = document.getElementById('style-body')!;
  const panel = new StylePanel(section, body, doc, sel, () => {});
  panel.refresh(true);
  return { body, panel };
}

function ethanol(): { doc: Doc; sel: Selection; c1: number; c2: number; o: number } {
  const doc = new Doc();
  let c1 = 0, c2 = 0, o = 0, b1 = 0, b2 = 0;
  doc.edit('draw', () => {
    c1 = doc.addAtom(0, 0).id;
    c2 = doc.addAtom(12.47, 7.2).id;
    o = doc.addAtom(24.94, 0, 8).id;
    b1 = doc.addBond(c1, c2, 1).id;
    b2 = doc.addBond(c2, o, 1).id;
  });
  const sel: Selection = { atoms: new Set([c1, c2, o]), bonds: new Set([b1, b2]), captions: new Set(), arrows: new Set(), shapes: new Set() };
  return { doc, sel, c1, c2, o };
}

describe('StylePanel structure controls', () => {
  it('shows the active drawing font as the Label font value and Mixed as placeholder when fonts differ', () => {
    const { doc, sel, c1, o } = ethanol();
    const { body, panel } = mountPanel(doc, () => sel);
    const font = body.querySelector<HTMLInputElement>('input.style-font')!;
    expect(font.value).toBe('Arial');
    expect(font.placeholder).toBe('Arial');

    // explicit font on every labeled atom
    doc.edit('font', () => setLabelFont(doc, [doc.atoms.get(o)!], 'Georgia'));
    panel.refresh(true);
    expect(body.querySelector<HTMLInputElement>('input.style-font')!.value).toBe('Georgia');

    // add an N with the default font so labeled atoms differ -> Mixed placeholder
    let n = 0, bn = 0;
    doc.edit('add N', () => { n = doc.addAtom(-12.47, 7.2, 7).id; bn = doc.addBond(c1, n, 1).id; });
    sel.atoms.add(n);
    sel.bonds.add(bn);
    panel.refresh(true);
    const mixed = body.querySelector<HTMLInputElement>('input.style-font')!;
    expect(mixed.value).toBe('');
    expect(mixed.placeholder).toBe('Mixed');
  });

  it('uses "Hidden" for hidden terminal methyls instead of "Not written out"', () => {
    const { doc, sel } = ethanol();
    const { body } = mountPanel(doc, () => sel);
    const row = [...body.querySelectorAll<HTMLLabelElement>('label.style-row')].find((r) => r.textContent?.includes('Terminal methyls'));
    const select = row?.querySelector('select');
    expect(select).toBeTruthy();
    const labels = [...select!.options].map((o) => [o.value, o.textContent]);
    expect(labels).toEqual([['hidden', 'Hidden'], ['CH3', 'CH₃'], ['Me', 'Me']]);
    expect(select!.value).toBe('hidden');
  });
});
