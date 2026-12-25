// @vitest-environment jsdom
// Slide templates with a dark band, and hidden things on a drawing's pages (coordinators issue 2248). What is expected is
// what the template is for (a white title that stands on its band) and what Skip Blank Pages says it does.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { Deck, decorShapes, defaultMaster, placeholderRect, textStyles } from '../src/deck/deck';
import { SLIDE_TEMPLATES, applyTemplate } from '../src/deck/templates';
import { drawnAtomIds } from '../src/editor/frames';
import { paintedObjects } from '../src/live/painted';
import { pageKey, usedPages } from '../src/page-grid';

const steel = SLIDE_TEMPLATES.find((t) => t.id === 'steel-band')!;

describe('Steel Band', () => {
  /** A Steel Band deck whose slide 2 has this layout and title. */
  const titled = (layout: string, text = 'Results', filled = steel) => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setMaster(applyTemplate(d.master, filled));
    d.addSlide(layout as never);
    d.host.edit('Title', () => { for (const c of [...d.host.captions.values()]) if (c.ph === 'title') d.host.updateCaption(c.id, { runs: [{ text }] }); });
    return d;
  };
  const titleBox = (d: Deck) => { const doc = d.docOf(1), c = [...doc.captions.values()].find((x) => x.ph === 'title')!; return placeholderRect(c, textStyles(d.master, d.slides[1].layout).title); };

  it('a title slide changed to Blank keeps its white title on the band', () => {
    const d = titled('title');
    const was = titleBox(d);
    d.setLayout('blank');
    const band = decorShapes(d.size, d.master, 'blank')[0] as { y1: number; y2: number }, now = titleBox(d);
    expect(was.y1).toBeGreaterThan(band.y2);
    expect(now.y1).toBeGreaterThanOrEqual(band.y1);
    expect(now.y2).toBeLessThanOrEqual(band.y2);
    d.undo();
    expect(titleBox(d)).toEqual(was);
  });
  it('and a title on Blank with another template stays where it is', () => {
    const d = titled('title', 'Results', SLIDE_TEMPLATES.find((t) => t.id !== 'steel-band' && applyTemplate(defaultMaster(), t).decor !== 'title-band')!);
    const was = titleBox(d);
    d.setLayout('blank');
    expect(titleBox(d).y1).toBeCloseTo(was.y1, 0);
  });
});

describe('Skip Blank Pages', () => {
  it('leaves out a page with only hidden things on it', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
    const at = main.indexOf('function pagesInUse('), body = main.slice(at, main.indexOf('\n}\n', at) + 3);
    const js = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const doc = new Doc();
    const page = { w: 540, h: 720 };
    doc.edit('Draw', () => {
      doc.addAtom(100, 100, 6);
      doc.addCaption({ x: 700, y: 100, runs: [{ text: 'hidden' }], justify: 'left', hidden: true });
      doc.addArrow({ tail: { x: 700, y: 900 }, head: { x: 760, y: 900 }, hidden: true } as never);
    });
    const used = (new Function('doc', 'drawnAtomIds', 'paintedObjects', 'usedPages', 'pageKey', `let usedCache = null; ${js}; return pagesInUse;`) as (...a: unknown[]) => (p: unknown) => Set<string>)(doc, drawnAtomIds, paintedObjects, usedPages, pageKey);
    expect([...used(page)]).toEqual([pageKey(0, 0)]);
    doc.edit('Show', () => { for (const c of [...doc.captions.values()]) doc.updateCaption(c.id, { hidden: undefined }); });
    expect([...used(page)].sort()).toEqual([pageKey(0, 0), pageKey(1, 0)].sort());
  });
});
