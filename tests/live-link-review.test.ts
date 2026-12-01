// @vitest-environment jsdom
//
// Live Link, fixes from a review of the first version: when the window is too busy for a change,
// what an assistant is shown of a drawing, and the settings window
// (src/live/link.ts, src/live/visible.ts). The MCP server's side is in live-link-client.test.ts.
//
// Every drawing here is made in the test; the words are made up.

import { describe, it, expect } from 'vitest';
import { windowBusy, drawingBusy, frontProblem, prefsFromWindow, prefsAfterStart, type LiveWindowState } from '../src/live/link';
import { withoutHidden } from '../src/live/visible';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

const calm: LiveWindowState = { show: false, windowOpen: false, structureBeingDrawn: false, masterView: false, slideView: 'normal', editing: false, paused: false };

describe('live link: when the window is too busy for a change', () => {
  it('lets a change through when nothing is going on', () => {
    expect(windowBusy(calm)).toBeNull();
    expect(drawingBusy(calm)).toBeNull();
  });

  it('waits while a structure is drawn for a cell, a figure or the Knowledge Base (the drawing area then holds that structure, not the tab)', () => {
    expect(windowBusy({ ...calm, structureBeingDrawn: true })).toMatch(/drawing a structure/);
    expect(drawingBusy({ ...calm, structureBeingDrawn: true })).toMatch(/drawing a structure/);
  });

  it('waits behind a slide show or Presenter View, and a window that is open, for a document as for a drawing', () => {
    expect(windowBusy({ ...calm, show: true })).toMatch(/slide show is running/);
    expect(windowBusy({ ...calm, windowOpen: true })).toMatch(/window open/);
    expect(drawingBusy({ ...calm, show: true })).toMatch(/slide show is running/);
  });

  it('puts nothing on the Slide Master, in Slide Sorter or Notes Page, but does in Outline View (the slide stays editable there)', () => {
    expect(drawingBusy({ ...calm, masterView: true })).toMatch(/Slide Master.*Close Master View/);
    expect(drawingBusy({ ...calm, slideView: 'sorter' })).toMatch(/Slide Sorter.*Normal view/);
    expect(drawingBusy({ ...calm, slideView: 'notes' })).toMatch(/Notes Page/);
    expect(drawingBusy({ ...calm, slideView: 'outline' })).toBeNull();
    // (a document is not changed by what the slides' views are)
    expect(windowBusy(calm)).toBeNull();
  });

  it('waits while the person types or drags in the drawing (an atom label included), or the drawing has no keys', () => {
    expect(drawingBusy({ ...calm, editing: true })).toMatch(/middle of an edit/);
    expect(drawingBusy({ ...calm, paused: true })).toMatch(/not taking changes/);
  });

  it('says what kind of tab is in front before saying the drawing is busy (a Document, Spreadsheet or SI tab always has the drawing paused)', () => {
    const doc = { name: 'Notes', kind: 'Document', drawable: false };
    expect(frontProblem(doc, { ...calm, paused: true })).toMatch(/"Notes", is a Document: drawings can be added only to a Canvas.*bring one to the front/);
    expect(frontProblem(doc, calm)).toMatch(/is a Document/);
    const canvas = { name: 'Scheme', kind: 'Canvas', drawable: true };
    expect(frontProblem(canvas, calm)).toBeNull();
    expect(frontProblem(canvas, { ...calm, paused: true })).toMatch(/not taking changes/);
    expect(frontProblem(canvas, { ...calm, slideView: 'outline' })).toBeNull();
  });

  it('says it in plain words, with no names from inside the program', () => {
    const all: LiveWindowState[] = [{ ...calm, show: true }, { ...calm, windowOpen: true }, { ...calm, structureBeingDrawn: true }, { ...calm, masterView: true },
      { ...calm, slideView: 'sorter' }, { ...calm, slideView: 'notes' }, { ...calm, editing: true }, { ...calm, paused: true }];
    for (const s of all) {
      const why = drawingBusy(s)!;
      expect(why).toBeTruthy();
      expect(why).not.toMatch(/cellEdit|presenter\.|editor\.|doc\.|colour|centre/);
    }
  });
});

describe('live link: the Live Link window', () => {
  it('keeps an assistant allowed with Always Allow while the window was open, and takes off only one it showed and the person unchecked', () => {
    const now = { on: true, allowed: ['Assistant A', 'Assistant B', 'New Assistant'] };
    // (the window listed A and B; New Assistant was allowed meanwhile and has no checkbox)
    expect(prefsFromWindow(now, ['Assistant A', 'Assistant B'], [true, true], true)).toEqual({ on: true, allowed: ['Assistant A', 'Assistant B', 'New Assistant'] });
    expect(prefsFromWindow(now, ['Assistant A', 'Assistant B'], [false, true], true)).toEqual({ on: true, allowed: ['Assistant B', 'New Assistant'] });
    expect(prefsFromWindow(now, ['Assistant A', 'Assistant B'], [false, false], false)).toEqual({ on: false, allowed: ['New Assistant'] });
  });

  it('is not left on in the settings when the link could not start', () => {
    expect(prefsAfterStart({ on: true, allowed: ['A'] }, 'The live link couldn\'t start: no port.')).toEqual({ on: false, allowed: ['A'] });
    expect(prefsAfterStart({ on: true, allowed: ['A'] }, null)).toEqual({ on: true, allowed: ['A'] });
    expect(prefsAfterStart({ on: false, allowed: [] }, null)).toEqual({ on: false, allowed: [] });
  });
});

describe('live link: what an assistant is shown of a drawing', () => {
  function drawing(): Doc {
    const d = new Doc();
    d.bulk(() => {
      d.addCaption({ x: 10, y: 10, runs: [{ text: 'VISIBLEWORDS' }], justify: 'left' });
      d.addCaption({ x: 10, y: 40, runs: [{ text: 'HIDDENWORDS' }], justify: 'left', hidden: true });
      d.addShape({ kind: 'rect', x1: 0, y1: 60, x2: 30, y2: 80, hidden: true } as never);
    });
    return d;
  }

  it('leaves out a text box hidden in the Selection Pane, and the drawing in the window is not touched', () => {
    const d = drawing();
    const sent = writeCdxml(withoutHidden(d), {});
    expect(sent).toContain('VISIBLEWORDS');
    expect(sent).not.toContain('HIDDENWORDS');
    // (what is saved to a file keeps it)
    expect(writeCdxml(d, {})).toContain('HIDDENWORDS');
    expect(d.captions.size).toBe(2);
    expect(d.shapes.size).toBe(1);
    // (and what is sent is still a drawing that reads back)
    expect(readCdxml(sent).doc.captions.size).toBe(1);
  });

  it('is the drawing itself when nothing is hidden', () => {
    const d = new Doc();
    d.bulk(() => { d.addCaption({ x: 1, y: 1, runs: [{ text: 'ONLY' }], justify: 'left' }); });
    expect(withoutHidden(d)).toBe(d);
  });
});
