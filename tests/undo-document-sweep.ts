// The undo sweep of Document mode (review round 2, finding 8): every command of the ribbon that
// changes the document is undone by one Ctrl+Z, which leaves it exactly as it was, and redone by
// one Ctrl+Y. It runs each command (from DocumentMode.run's list) on a document holding text, a
// list, a picture in line, a floating picture, a structure, a text box and a table, with text
// picked, then with the picture picked. Each command needs a fresh document (about half a second),
// so the sweep is split into SWEEP_PARTS parts, one test file each
// (tests/undo-document-sweep-<n>.test.ts), which run side by side; tests/undo-document-commands.test.ts
// checks that every part has its file. The known cases are in that file too.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { docMode } from './doc-mode-harness';
import { objectRun, type DocText } from '../src/document/document';
import type { DocumentMode } from '../src/ui/doc-mode';
import type { DocFile } from '../src/document/doc-file';

/** How many test files the sweep is split into (each takes every SWEEP_PARTS-th command). */
export const SWEEP_PARTS = 4;

const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const ETHANE = {
  atoms: [{ id: 1, x: 0, y: 0, element: 'C' }, { id: 2, x: 20, y: 0, element: 'C' }],
  bonds: [{ id: 3, a1: 1, a2: 2, order: 1 }], captions: [], arrows: [], shapes: [],
};

/** The commands DocumentMode.run knows by name (its `case` labels). */
function commands(): string[] {
  const src = readFileSync(join(__dirname, '../src/ui/doc-mode.ts'), 'utf8');
  const body = src.slice(src.indexOf('  run(cmd: string): boolean {'), src.indexOf('  /** The pinned settings boxes were read'));
  return [...new Set([...body.matchAll(/case '([^']+)'/g)].map((m) => m[1]))];
}
/** Commands that open another window, file picker or program (comparing needs the other open documents). */
const SKIP = /^(undo|redo|print|save|export|open|insert-picture|insert-object|hf-picture|paste|paste-\w+|copy|cut|compare-docs|combine-docs)$/;

/** What jsdom lacks that the commands use (pointer capture, dialogs). */
export function addMissingDom(): void {
  const el = Element.prototype as unknown as Record<string, unknown>;
  el.setPointerCapture ??= () => undefined;
  el.releasePointerCapture ??= () => undefined;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
}

const sample = (): Partial<DocText> => ({
  runs: [
    { text: 'Synthesis of the ketone\nThe ' }, { text: 'ketone', bold: true }, { text: ' was made as shown ' }, objectRun(1, {}),
    { text: ' and purified.\nFirst item\nSecond item\n' }, objectRun(2, {}), { text: ' Floating picture beside this text. ' }, objectRun(3, {}),
    { text: '\n' }, objectRun(4, {}), { text: ' A text box.\n' }, objectRun(5, {}), { text: '\nThe end.' },
  ] as never,
  paras: [{ style: 'Heading1' }, {}, { list: 'bullet' }, { list: 'bullet' }, {}, {}, {}, {}] as never,
  objects: {
    1: { kind: 'picture', src: PIC, w: 60, h: 40 },
    2: { kind: 'picture', src: PIC, w: 120, h: 80, float: { wrap: 'square', x: 300, y: 0 } },
    3: { kind: 'drawing', contents: ETHANE },
    4: { kind: 'textbox', runs: [{ text: 'Boxed' }], w: 100, float: { wrap: 'square', x: 20, y: 0 } },
    5: { kind: 'table', table: { cols: [100, 100], rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '85%' }] }]], head: 1 } },
  } as never,
});

export const state = (f: DocFile) => JSON.stringify(f.t);
export const steps = (f: DocFile) => (f.ed as unknown as { undoStack: unknown[] }).undoStack.length;
const offsetOf = (f: DocFile, id: number) => { let at = 0; for (const r of f.t.runs) { if (r.obj === id) return at; at += r.text.length; } return -1; };

export async function fresh(): Promise<{ dm: DocumentMode; f: DocFile }> {
  const { dm, f } = await docMode(sample());
  return { dm, f };
}

function closeWindows(): void {
  for (const d of document.querySelectorAll('dialog[open]')) (d as HTMLDialogElement).close();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}

/**
 * Part `part` (1 to SWEEP_PARTS) of the sweep: with text picked and with the picture picked, the
 * commands at `part - 1`, `part - 1 + SWEEP_PARTS`, ... of the list. Together the parts run every
 * command in both cases, as one sweep did; each part must find at least a SWEEP_PARTS-th of the
 * 21 commands that change things the whole sweep had to find in each case.
 */
export function sweepPart(part: number): void {
  describe(`Document: every command that changes the document is one undo step (part ${part} of ${SWEEP_PARTS})`, () => {
    for (const [picked, select] of [
      ['text picked', (f: DocFile) => f.ed.select(30, 70)],
      ['a picture picked', (f: DocFile) => { const at = offsetOf(f, 1); f.ed.select(at, at + 1); }],
    ] as const) {
      it(`with ${picked}`, async () => {
        const problems: string[] = [];
        let changed = 0;
        const mine = commands().filter((c) => !SKIP.test(c)).filter((_, i) => i % SWEEP_PARTS === part - 1);
        for (const cmd of mine) {
          const { dm, f } = await fresh();
          select(f);
          const before = state(f), n0 = steps(f);
          try { dm.run(cmd); } catch { /* a command that needs the app around it: nothing to check */ }
          closeWindows();
          // (a header or footer opened to type into is finished first: opening one with nothing
          // typed leaves the document as it was, as in Word)
          if (f.box?.hf) dm.run('hf-close');
          const after = state(f), made = steps(f) - n0;
          if (after === before && made === 0) continue;
          changed++;
          if (after !== before && made === 0) { problems.push(`${cmd}: changed the document without an undo step`); continue; }
          if (after === before) { problems.push(`${cmd}: made an undo step that changes nothing`); continue; }
          if (made > 1) problems.push(`${cmd}: made ${made} undo steps (one is expected)`);
          dm.run('undo');
          if (state(f) !== before) { problems.push(`${cmd}: one undo did not put the document back`); continue; }
          dm.run('redo');
          if (state(f) !== after) problems.push(`${cmd}: redo did not bring the change back`);
        }
        expect(problems).toEqual([]);
        // the sweep really ran commands that change things: at least a SWEEP_PARTS-th of 21 in this
        // part, so more than 20 in each case over all the parts, as the single sweep required
        expect(changed).toBeGreaterThanOrEqual(Math.ceil(21 / SWEEP_PARTS));
      }, 600000);
    }
  });
}
