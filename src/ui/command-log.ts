// Developer ▸ Command Log: every command run while it is open (its name, how it was run, how long
// it took and how many undo steps it made), beside the drawing's Undo History. It holds the app to
// its rule that every command is undone in one step: a command that made more than one step, or
// changed the drawing with none, is marked.

import { onFirst, ownRoot, toolButton } from './dev-capture';
import { closeTips, keepOnTop, toolInfo } from './ui-inspector';

export interface LoggedCommand {
  /** The command's id: "add-ring". */
  id: string;
  /** Its name: "Add Ring". */
  name: string;
  /** How it was run: "Ctrl+Z", "click", "" when not known. */
  how: string;
  /** Milliseconds until it returned (work it started that finishes later is not counted). */
  ms: number;
  /** Undo steps it made in the drawing (-1: it undid one); null where there is no drawing (a sheet or document). */
  steps: number | null;
  /** Whether it changed the drawing or the file. */
  changed: boolean;
  /** Whether it ran (false: nothing ran it, or it could not run now). */
  ran: boolean;
  /** Its change was joined to the undo step before it (undoing that step undoes both). */
  joined?: boolean;
  /** What went wrong, when it stopped with an error. */
  error?: string;
  /** Commands it ran in turn are shown under it. */
  depth: number;
  at: Date;
}

/** What is wrong with a logged command, by the rule that every command is undone in one step; '' when nothing. */
export function stepProblem(c: LoggedCommand): string {
  if (c.error) return `stopped with an error: ${c.error}`;
  if (c.steps === null || !c.ran || c.id === 'undo' || c.id === 'redo') return '';
  if (c.steps > 1) return `made ${c.steps} undo steps (should be 1)`;
  if (c.steps === 0 && c.changed && c.joined) return 'joined its change to the undo step before it (one Undo takes back both)';
  if (c.steps === 0 && c.changed) return 'changed the drawing with no undo step';
  return '';
}

/** One line of the log, as the copied list has it. */
export function commandLine(c: LoggedCommand): string {
  const t = c.at.toTimeString().slice(0, 8);
  const steps = c.steps === null ? '' : c.steps < 0 ? ', undid a step' : `, ${c.steps} undo ${c.steps === 1 ? 'step' : 'steps'}`;
  const bad = stepProblem(c);
  return `${'  '.repeat(c.depth)}${t} ${c.name}${c.name === c.id ? '' : ` (${c.id})`}${c.how ? ` by ${c.how}` : ''}, ${Math.round(c.ms)} ms${c.ran || c.error ? '' : ', did not run'}${steps}${bad ? `: ${bad}` : ''}`;
}

export interface CommandLogHooks {
  /** The drawing's undo steps, newest first, and its redo steps. */
  history: () => { undo: string[]; redo: string[] } | null;
  copy: (text: string) => void;
  context: () => string;
  onStop?: () => void;
}

const MAX = 300;

export class CommandLog {
  private root: HTMLDivElement | null = null;
  private list!: HTMLOListElement;
  private undo!: HTMLOListElement;
  private entries: LoggedCommand[] = [];
  private timer = 0;
  private shown = '';
  private off: (() => void)[] = [];
  private host: MutationObserver | null = null;
  private lastInput: { how: string; at: number } = { how: '', at: 0 };
  /** When the last key or click came (performance.now()). */
  inputAt = 0;
  constructor(private hooks: CommandLogHooks) {}

  get on(): boolean { return this.root !== null; }
  get log(): readonly LoggedCommand[] { return this.entries; }

  toggle(): void { if (this.on) this.stop(); else this.start(); }

  start(): void {
    if (this.root) return;
    const root = document.createElement('div');
    root.id = 'command-log';
    root.className = 'uii cml';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Command Log');
    const head = document.createElement('div');
    head.className = 'uii-head';
    const title = document.createElement('span');
    title.className = 'uii-title';
    title.textContent = 'Command Log';
    head.append(title, toolInfo('Every command run while this is open, newest first: how it was run, how long it took, and how many undo steps it made in the drawing. Every command should be undone in one step, so one that made more, or changed the drawing with none, is marked. Undo History lists the drawing\'s undo steps, the next to undo first.', 'uii-info'),
      toolButton('uii-x', '×', 'Close', () => this.stop()));
    const cmds = document.createElement('div');
    cmds.className = 'cml-sec';
    cmds.textContent = 'Commands';
    this.list = document.createElement('ol');
    this.list.className = 'cml-list';
    const hist = document.createElement('div');
    hist.className = 'cml-sec';
    hist.textContent = 'Undo History';
    this.undo = document.createElement('ol');
    this.undo.className = 'cml-list cml-undo';
    const foot = document.createElement('div');
    foot.className = 'uii-foot';
    foot.append(
      toolButton('uii-btn', 'Clear', 'Empty the log (the undo steps stay)', () => { this.entries = []; this.render(); }),
      toolButton('uii-btn uii-primary', 'Copy Log', 'Copy the log and the undo history as text, for a report', () => this.hooks.copy(this.text())),
    );
    root.append(head, cmds, this.list, hist, this.undo, foot);
    this.root = root;
    this.entries = [];
    // its own buttons go no further; the rest of the window works as usual (src/ui/dev-capture.ts)
    this.off = [ownRoot(root), onFirst((e) => this.note(e))];
    this.host = keepOnTop(root);
    // the undo history changes with every edit, made by a command or not
    this.timer = window.setInterval(() => this.renderUndo(), 400);
    this.render();
  }

  stop(): void {
    if (!this.root) return;
    closeTips(this.root);
    for (const off of this.off) off();
    this.off = [];
    clearInterval(this.timer);
    this.host?.disconnect();
    this.host = null;
    this.root.remove();
    this.root = null;
    this.shown = '';
    this.hooks.onStop?.();
  }

  /** The key or click that a command run straight after it came from. */
  private note(e: Event): void {
    if (e.type === 'pointerdown' || e.type === 'keydown' || e.type === 'click') this.inputAt = performance.now();
    if (e.type === 'click') this.lastInput = { how: 'click', at: performance.now() };
    else if (e instanceof KeyboardEvent && e.type === 'keydown' && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) {
      const mods = [e.ctrlKey && 'Ctrl', e.metaKey && 'Cmd', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean).join('+');
      this.lastInput = { how: `${mods ? `${mods}+` : ''}${e.key.length === 1 ? e.key.toUpperCase() : e.key}`, at: performance.now() };
    }
  }

  /** How the command now running was run, when a key or click came just before it. */
  howNow(): string {
    // (taken by the first command after it, so a later one run by the program is not credited to it)
    const how = performance.now() - this.lastInput.at < 300 ? this.lastInput.how : '';
    this.lastInput = { how: '', at: 0 };
    return how;
  }

  /** Add a command to the log (main.ts calls this around every command while the log is open). */
  record(c: LoggedCommand): void {
    this.entries.unshift(c);
    if (this.entries.length > MAX) this.entries.length = MAX;
    this.render();
  }

  /** A command's steps counted again a little later (a command that finishes after it returns). */
  update(c: LoggedCommand): void { if (this.entries.includes(c)) this.render(); }

  text(): string {
    const h = this.hooks.history();
    const undo = h ? [`Undo History (next to undo first): ${h.undo.length ? h.undo.map((l, i) => `${i + 1}. ${l || '(no name)'}`).join('; ') : 'none'}`, `Redo: ${h.redo.length ? h.redo.join('; ') : 'none'}`] : [];
    return [this.hooks.context(), '', 'Commands, newest first:', ...(this.entries.length ? this.entries.map(commandLine) : ['none']), '', ...undo].join('\n');
  }

  private render(): void {
    if (!this.root) return;
    this.list.replaceChildren(...(this.entries.length ? this.entries.slice(0, 100).map((c) => {
      const li = document.createElement('li');
      li.textContent = commandLine(c).replace(/^\s*\d\d:\d\d:\d\d /, '');
      li.style.paddingLeft = `${c.depth * 12}px`;
      if (stepProblem(c)) li.className = 'cml-bad';
      else if (!c.ran) li.className = 'cml-muted';
      return li;
    }) : [empty('Run a command (from a menu, the ribbon or a key) to see it here.')]));
    this.renderUndo();
  }

  private renderUndo(): void {
    if (!this.root) return;
    const h = this.hooks.history();
    const key = JSON.stringify(h);
    if (key === this.shown) return;
    this.shown = key;
    if (!h) { this.undo.replaceChildren(empty('No drawing here: spreadsheets and documents keep their own undo.')); return; }
    const items = [
      ...h.redo.slice().reverse().map((l) => item(l, 'cml-muted', 'Redo')),
      ...h.undo.map((l, i) => item(l, i === 0 ? 'cml-next' : '', i === 0 ? 'Next to undo' : '')),
    ];
    this.undo.replaceChildren(...(items.length ? items : [empty('Nothing to undo yet.')]));
  }
}

function item(label: string, cls: string, note: string): HTMLLIElement {
  const li = document.createElement('li');
  li.textContent = `${label || '(no name)'}${note ? `  (${note})` : ''}`;
  if (cls) li.className = cls;
  return li;
}

function empty(text: string): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'cml-muted';
  li.textContent = text;
  return li;
}
