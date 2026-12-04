// @vitest-environment jsdom
// Undo audit, Document mode (review round 2, finding 8): every command of the ribbon that changes
// the document is undone by one Ctrl+Z, which leaves it exactly as it was, and redone by one
// Ctrl+Y. The sweep over every command is in tests/undo-document-sweep.ts, run in parts by
// tests/undo-document-sweep-<n>.test.ts so the parts run side by side; a few known cases are
// checked on their own here.
import { describe, it, expect, beforeAll } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fresh, state, steps, addMissingDom, SWEEP_PARTS } from './undo-document-sweep';
import * as rt from '../src/richtext';

beforeAll(addMissingDom);

describe('Document: the sweep over every command', () => {
  it('has a test file for each of its parts, so no command is left out', () => {
    const files = readdirSync(__dirname).filter((f) => /^undo-document-sweep-\d+\.test\.ts$/.test(f)).sort();
    expect(files).toEqual(Array.from({ length: SWEEP_PARTS }, (_, i) => `undo-document-sweep-${i + 1}.test.ts`).sort());
    // and each runs the part its name says (a copied file running another's part would leave one out)
    for (let n = 1; n <= SWEEP_PARTS; n++) {
      const src = readFileSync(join(__dirname, `undo-document-sweep-${n}.test.ts`), 'utf8');
      expect([...src.matchAll(/sweepPart\((\d+)\)/g)].map((m) => Number(m[1]))).toEqual([n]);
    }
  });
});

describe('Document: commands that were not one undo step', () => {
  for (const [cmd, kind] of [['insert-text-box', 'textbox'], ['insert-footnote', 'note'], ['insert-endnote', 'note']] as const) {
    it(`${cmd}: Ctrl+Z straight away takes it out (typing in it is undone first)`, async () => {
      const { dm, f } = await fresh();
      f.ed.setCaret(30);
      const before = state(f);
      dm.run(cmd);
      expect(Object.values(f.t.objects).filter((o) => o.kind === kind).length).toBe(kind === 'textbox' ? 2 : 1);
      dm.run('undo');
      expect(state(f)).toBe(before);
      dm.run('redo');
      expect(Object.values(f.t.objects).filter((o) => o.kind === kind).length).toBe(kind === 'textbox' ? 2 : 1);
    }, 60000);
  }

  for (const cmd of ['page-break', 'col-break', 'blank-page']) {
    it(`${cmd}: one Ctrl+Z`, async () => {
      const { dm, f } = await fresh();
      f.ed.setCaret(30);
      const before = state(f);
      dm.run(cmd);
      expect(state(f)).not.toBe(before);
      dm.run('undo');
      expect(state(f)).toBe(before);
    }, 60000);
  }

  it('typing in a header: Ctrl+Z takes the typing back, Ctrl+Y brings it back, closing leaves it', async () => {
    const { dm, f } = await fresh();
    f.ed.setCaret(30);
    const before = state(f);
    dm.run('header-edit');
    expect(f.box?.hf).toBeTruthy();
    f.box!.ed.type('Running head');
    const typed = state(f);
    expect(typed).not.toBe(before);
    dm.run('undo');
    dm.run('hf-close');
    expect(state(f)).toBe(before);
    dm.run('redo');
    expect(state(f)).toContain('Running head');
    // closed with nothing typed: no change and no step
    const { dm: dm2, f: f2 } = await fresh();
    const b2 = state(f2);
    dm2.run('header-edit');
    dm2.run('hf-close');
    expect(state(f2)).toBe(b2);
    expect(steps(f2)).toBe(0);
  }, 60000);

  // (found by the undo audit, R7: the opening, then the step before, both taken back by one Ctrl+Z)
  for (const cmd of ['header-edit', 'footer-edit', 'hf-goto-header', 'hf-goto-footer']) {
    it(`${cmd}, nothing typed: one Ctrl+Z puts the document back, Ctrl+Y opens it again`, async () => {
      const { dm, f } = await fresh();
      f.ed.setCaret(30);
      f.ed.update({ ...f.t, paras: f.t.paras.map((p, i) => (i === 0 ? { ...p, align: 'center' as const } : p)) }, 'Center');
      const before = state(f);
      dm.run(cmd);
      expect(f.box?.hf).toBeTruthy();
      const opened = state(f);
      dm.run('undo');
      expect(f.box).toBeNull();
      expect(state(f)).toBe(before);
      dm.run('redo');
      expect(state(f)).toBe(opened);
      expect(f.box?.hf).toBeTruthy();
    }, 60000);
  }

  for (const cmd of ['breaks-nextPage', 'breaks-continuous']) {
    it(`${cmd}: one Ctrl+Z`, async () => {
      const { dm, f } = await fresh();
      f.ed.setCaret(30);
      const before = state(f);
      dm.run(cmd);
      expect(state(f)).not.toBe(before);
      dm.run('undo');
      expect(state(f)).toBe(before);
    }, 60000);
  }

  it('a command that changes nothing makes no undo step', async () => {
    const { dm, f } = await fresh();
    f.ed.setCaret(30);
    dm.run('doc-align-left');
    dm.run('doc-outdent');
    expect(steps(f)).toBe(0);
    expect(dm.canUndo()).toBe(false);
  }, 60000);

  it('a change made after a command that changed nothing still has its own step', async () => {
    const { f } = await fresh();
    const before = state(f);
    // (as a drag's first move does: a step named, nothing changed yet, then the change)
    f.ed.update({ ...f.t, paras: f.t.paras.map((p) => ({ ...p })) }, 'Resize');
    f.ed.update({ ...f.t, objects: { ...f.t.objects, 1: { ...f.t.objects[1], w: 90 } as never } }, null);
    expect(steps(f)).toBe(1);
    f.ed.undo();
    expect(state(f)).toBe(before);
    expect(rt.plainText(f.t.runs).length).toBeGreaterThan(0);
  }, 60000);
});
