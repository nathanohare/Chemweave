// @vitest-environment jsdom
// src-tauri/src/test_copy.js, which runs before the page in a test copy of the Windows app
// (src-tauri/src/test_copy.rs): nothing the page or a test script does may reach the person's
// clipboard, screen or printers.

import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';

const real = {
  // (as Tauri answers a command it carried out)
  fetch: vi.fn(async () => new Response('let through', { headers: { 'Tauri-Response': 'ok' } })),
  execCommand: vi.fn(() => true), print: vi.fn(), open: vi.fn(() => window), choose: vi.fn(),
};

beforeAll(() => {
  Object.assign(window, { fetch: real.fetch, print: real.print, open: real.open, showOpenFilePicker: real.choose });
  Document.prototype.execCommand = real.execCommand;
  vi.stubGlobal('ClipboardItem', class {
    types: string[];
    constructor(private data: Record<string, Blob>) { this.types = Object.keys(data); }
    async getType(t: string) { return { text: async () => new TextDecoder().decode(await new Response(await bytes(this.data[t])).arrayBuffer()) }; }
  });
  // (as Tauri runs it: straight after its own script, which ends in a call without a semicolon)
  new Function(`(function () {})()${readFileSync('src-tauri/src/test_copy.js', 'utf8')}`)();
});

const bytes = (b: Blob) => new Promise<ArrayBuffer>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.readAsArrayBuffer(b); });
const stopped = (init: KeyboardEventInit) => !document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));

describe('the guard in a test copy’s page', () => {
  it('stops the clipboard shortcuts at the key press, and no other keys', () => {
    for (const key of ['c', 'C', 'x', 'v', 'V', 'Insert']) expect(stopped({ key, ctrlKey: true }), key).toBe(true);
    // (another keyboard layout: the key is known by its place)
    expect(stopped({ key: 'с', code: 'KeyC', ctrlKey: true })).toBe(true);
    for (const key of ['Insert', 'Delete']) expect(stopped({ key, shiftKey: true }), key).toBe(true);
    for (const key of ['p', 'z', 's', 'Enter']) expect(stopped({ key, ctrlKey: true }), key).toBe(false);
    for (const key of ['c', 'v', 'Delete', 'Insert']) expect(stopped({ key }), key).toBe(false);
  });

  it('gives the page a clipboard of its own', async () => {
    await navigator.clipboard.writeText('stand-in');
    expect(await navigator.clipboard.readText()).toBe('stand-in');
    for (const c of ['copy', 'cut', 'paste']) expect(document.execCommand(c), c).toBe(false);
    expect(real.execCommand).not.toHaveBeenCalled();
    expect(document.execCommand('insertText', false, 'x')).toBe(true);
    expect(real.execCommand).toHaveBeenCalledWith('insertText', false, 'x');
  });

  it('shows no menu or question box of the system’s', () => {
    expect(document.body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))).toBe(false);
    expect([window.confirm('?'), window.prompt('?'), window.alert('!')]).toEqual([false, null, undefined]);
  });

  it('answers the window commands that reach the screen with an error, as Tauri does, and sends the rest', async () => {
    for (const c of ['webview|create_webview_window', 'webview|print', 'window|set_focus', 'window|set_fullscreen', 'window|set_title', 'window|request_user_attention', 'window|unminimize']) {
      for (const at of ['http://ipc.localhost/', 'ipc://localhost/']) {
        const r = await fetch(at + encodeURIComponent(`plugin:${c}`), { method: 'POST' });
        expect(r.headers.get('Tauri-Response'), c).toBe('error');
        expect(await r.text()).toContain('test copy');
      }
    }
    expect(real.fetch).not.toHaveBeenCalled();
    for (const c of ['settings_read', 'plugin:window|is_maximized', 'plugin:event|listen']) expect(await (await fetch(`http://ipc.localhost/${encodeURIComponent(c)}`)).text(), c).toBe('let through');
    expect(await (await fetch('https://example.com/plugin:window|set_focus')).text()).toBe('let through');
  });

  it('opens no window, printer or file window', () => {
    const after = vi.fn();
    window.addEventListener('afterprint', after, { once: true });
    window.print();
    // (the page still tidies up as after printing)
    expect(after).toHaveBeenCalledOnce();
    expect(window.open('about:blank')).toBeNull();
    expect('showOpenFilePicker' in window).toBe(false);
    for (const type of ['file', 'color']) {
      const input = Object.assign(document.createElement('input'), { type });
      const clicked = vi.fn();
      input.addEventListener('click', clicked);
      input.click();
      expect(clicked, type).not.toHaveBeenCalled();
      document.body.append(input);
      expect(input.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })), type).toBe(false);
    }
    for (const f of [real.print, real.open, real.choose]) expect(f).not.toHaveBeenCalled();
    // (other boxes and buttons are clicked as ever)
    const box = Object.assign(document.createElement('input'), { type: 'checkbox' });
    box.click();
    expect(box.checked).toBe(true);
  });
});
