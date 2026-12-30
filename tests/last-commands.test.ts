// @vitest-environment jsdom
// The names of commands a crash report lists (src/last-commands.ts, src/diagnostics.ts).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { onCommand } from '../src/last-commands';

(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
window.requestAnimationFrame = () => 0;
HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;

describe('a command run by its shortcut', () => {
  it('is named from its start, not only as a command', () => {
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(new Doc(), new Renderer(scene, overlay), host);
    const said: string[] = [];
    onCommand((id) => said.push(id));
    try { ed.runAction('command clean-up'); } finally { onCommand(() => {}); }
    expect(said[0]).toBe('clean-up');
  });
});
