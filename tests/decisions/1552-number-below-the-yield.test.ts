// @vitest-environment jsdom
//
// Decision (#1552, the maintainer, 2026-12-22): Number Compounds puts a new number below a yield
// already under the structure, and a Scheme Settings choice puts it above the yield instead.
import { describe, expect, it, vi } from 'vitest';
import { Editor } from '../../src/editor/editor';
import { plainMeasure } from '../../src/chem/reaction';
import { DEFAULT_SCHEME_PREFS } from '../../src/chem/scheme-layout';
import { Renderer } from '../../src/render/renderer';
import { Doc } from '../../src/model';

import { Doc, type Attachment } from '../src/model';

vi.stubGlobal('ResizeObserver', class { observe() { /* no layout in jsdom */ } unobserve() { /* nor here */ } disconnect() { /* nor here */ } });
window.requestAnimationFrame = () => 0;

describe('decision: a compound number goes below the yield', () => {
  it('unless Scheme Settings says above', () => {
    expect(DEFAULT_SCHEME_PREFS.numberAbove).toBe(false);
    for (const above of [false, true]) {
      const doc = new Doc(), pm = plainMeasure(doc);
      const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
      // (jsdom has no canvas to measure text on)
      const ed = new Editor(doc, Object.assign(new Renderer(scene, overlay), { captionBox: pm.captionBox }), host);
      Object.assign(ed, { paused: true, measure: () => pm, fullMeasure: () => pm });
      const id = doc.edit('build', () => {
        doc.addBond(doc.addAtom(-12, 0).id, doc.addAtom(12, 0).id);
        return doc.addCaption({ x: -10, y: 14, runs: [{ text: '95%' }], justify: 'left' }).id;
      });
      ed.numberCompounds({ start: 1, above });
      const n = pm.captionBox([...doc.captions.values()].find((c) => c.id !== id)!), y = pm.captionBox(doc.captions.get(id)!);
      if (above) expect(n.y2).toBeLessThan(y.y1); else expect(n.y1).toBeGreaterThan(y.y2);
    }
  });
});
