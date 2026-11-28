// @vitest-environment jsdom
// Developer ▸ Command Log: the rule it holds commands to (every command is undone in one step,
// AGENTS.md), the line it writes for each, and the undo steps the drawing reports.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { CommandLog, commandLine, stepProblem, type LoggedCommand } from '../src/ui/command-log';

afterEach(() => { document.body.innerHTML = ''; });
const at = new Date(2026, 10, 28, 14, 5, 9);
const cmd = (o: Partial<LoggedCommand>): LoggedCommand => ({ id: 'flip-h', name: 'Flip Horizontal', how: '', ms: 2.4, steps: 1, changed: true, ran: true, depth: 0, at, ...o });

describe('stepProblem', () => {
  it('marks more than one step, and a change with no step; undo, redo, sheets and commands that did not run pass', () => {
    expect(stepProblem(cmd({}))).toBe('');
    expect(stepProblem(cmd({ steps: 3 }))).toBe('made 3 undo steps (should be 1)');
    expect(stepProblem(cmd({ steps: 0 }))).toBe('changed the drawing with no undo step');
    expect(stepProblem(cmd({ steps: 0, changed: false }))).toBe('');
    expect(stepProblem(cmd({ id: 'undo', steps: -1 }))).toBe('');
    expect(stepProblem(cmd({ steps: null }))).toBe('');
    expect(stepProblem(cmd({ steps: 2, ran: false }))).toBe('');
  });

  it('marks a change joined to the step before, and a command that stopped with an error', () => {
    expect(stepProblem(cmd({ steps: 0, joined: true }))).toBe('joined its change to the undo step before it (one Undo takes back both)');
    expect(stepProblem(cmd({ steps: 1, joined: true }))).toBe('');
    expect(commandLine(cmd({ ran: false, steps: 1, error: 'boom' }))).toBe('14:05:09 Flip Horizontal (flip-h), 2 ms, 1 undo step: stopped with an error: boom');
  });

  it('writes one line for each, indented under the command that ran it', () => {
    expect(commandLine(cmd({ how: 'Ctrl+Shift+H' }))).toBe('14:05:09 Flip Horizontal (flip-h) by Ctrl+Shift+H, 2 ms, 1 undo step');
    expect(commandLine(cmd({ depth: 1, steps: 2 }))).toBe('  14:05:09 Flip Horizontal (flip-h), 2 ms, 2 undo steps: made 2 undo steps (should be 1)');
    expect(commandLine(cmd({ name: 'paste', id: 'paste', ran: false, steps: 0, changed: false }))).toBe('14:05:09 paste, 2 ms, did not run, 0 undo steps');
  });
});

describe('Doc undo history', () => {
  it('counts the steps made since a moment, and names them newest first', () => {
    const d = new Doc();
    const top = d.topStep;
    d.edit('Add Atom', () => d.addAtom(0, 0));
    d.edit('Add Bond', () => { const a = d.addAtom(14, 0); d.addBond(1, a.id); });
    expect(d.stepsSince(top)).toBe(2);
    expect(d.undoLabels()).toEqual(['Add Bond', 'Add Atom']);
    const mid = d.topStep;
    d.undo();
    expect(d.stepsSince(mid)).toBe(-1);
    expect(d.redoLabels()).toEqual(['Add Bond']);
  });
});

describe('CommandLog', () => {
  it('shows commands newest first beside the undo history, and copies both', () => {
    const copy = vi.fn();
    const log = new CommandLog({ history: () => ({ undo: ['Flip Horizontal'], redo: [] }), copy, context: () => 'ctx' });
    log.start();
    log.record(cmd({}));
    log.record(cmd({ id: 'select-all', name: 'Select All', steps: 0, changed: false, how: 'Ctrl+A' }));
    const items = Array.from(document.querySelectorAll('.cml-list:not(.cml-undo) li')).map((li) => li.textContent);
    expect(items[0]).toMatch(/^Select All/);
    expect(document.querySelector('.cml-undo li')!.textContent).toBe('Flip Horizontal  (Next to undo)');
    (Array.from(document.querySelectorAll<HTMLButtonElement>('#command-log button')).find((b) => b.textContent === 'Copy Log'))!.click();
    expect(copy.mock.calls[0][0]).toBe('ctx\n\nCommands, newest first:\n14:05:09 Select All (select-all) by Ctrl+A, 2 ms, 0 undo steps\n14:05:09 Flip Horizontal (flip-h), 2 ms, 1 undo step\n\nUndo History (next to undo first): 1. Flip Horizontal\nRedo: none');
    log.stop();
    expect(document.getElementById('command-log')).toBeNull();
  });
});

describe('Deck undo history', () => {
  it('counts a slide change and an edit on a slide as one step each, and names both', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    const top = d.topStep;
    d.addSlide('blank');
    expect(d.stepsSince(top)).toBe(1);
    const mid = d.topStep;
    d.host.edit('Add Atom', () => d.host.addAtom(0, 0));
    expect(d.stepsSince(mid)).toBe(1);
    expect(d.undoLabels()).toEqual(['Add Atom (slide 2)', expect.any(String)]);
    d.undo();
    expect(d.stepsSince(d.topStep)).toBe(0);
    expect(d.redoLabels()).toEqual(['Add Atom (slide 2)']);
  });
});
