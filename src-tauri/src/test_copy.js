// Runs before the page in every window of a test copy (test_copy.rs), so that nothing the page or
// a test script does reaches the person's clipboard, screen or printers. A script that is let in
// through the debugging connection could undo it; it guards against accidents, not against that.
// (Tauri puts it straight after a script of its own that ends without a semicolon, hence the first one)
;(() => {
  if (window.__testCopy) return;
  Object.defineProperty(window, '__testCopy', { value: true });

  // The clipboard: a stand-in that lasts as long as the page. The shortcuts are stopped at the
  // key press; stopping the copy event instead would empty the real clipboard.
  let items = [];
  const clipboard = Object.assign(new EventTarget(), {
    write: async (list) => { items = [...list]; },
    read: async () => items,
    writeText: async (text) => { items = [new ClipboardItem({ 'text/plain': new Blob([String(text)], { type: 'text/plain' }) })]; },
    readText: async () => {
      const item = items.find((i) => i.types.includes('text/plain'));
      return item ? (await item.getType('text/plain')).text() : '';
    },
  });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
  const run = Document.prototype.execCommand;
  Document.prototype.execCommand = function (command, ...rest) {
    return /^(copy|cut|paste)$/i.test(command) ? false : run.call(this, command, ...rest);
  };
  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (['c', 'x', 'v', 'insert'].includes(key) || ['KeyC', 'KeyX', 'KeyV'].includes(e.code))
      || e.shiftKey && (key === 'insert' || key === 'delete')) e.preventDefault();
  }, true);

  // The system's own right-click menu (its Copy and Paste use the real clipboard) and question boxes;
  // the app's own menus open as ever. Every question is answered No.
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.alert = () => {};
  window.confirm = () => false;
  window.prompt = () => null;

  // Windows' own windows: printing, choosing files and colors, the browser.
  window.print = () => { window.dispatchEvent(new Event('beforeprint')); window.dispatchEvent(new Event('afterprint')); };
  window.open = () => null;
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
  delete window.showDirectoryPicker;
  const click = HTMLElement.prototype.click;
  HTMLInputElement.prototype.click = function () { if (this.type !== 'file' && this.type !== 'color') click.call(this); };
  HTMLInputElement.prototype.showPicker = () => {};
  window.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('input[type=file], input[type=color], a[target=_blank]')) e.preventDefault();
  }, true);

  // Tauri's own window commands that would come to the front, cover the screen, open another window
  // or rename this one. Tauri sends each command as a request, answered here as Tauri answers an error.
  const refused = /^plugin:(webview\|(create_webview(_window)?|print)|window\|(create|set_focus|set_fullscreen|set_simple_fullscreen|set_always_on_top|set_always_on_bottom|set_title|request_user_attention|unminimize|minimize|maximize|toggle_maximize|internal_toggle_maximize))$/;
  const send = window.fetch;
  window.fetch = function (to, options) {
    const url = String(to?.url ?? to);
    const command = /^(?:https?:\/\/ipc\.localhost|ipc:\/\/localhost)\/([^?#]*)/.exec(url)?.[1];
    if (command && refused.test(decodeURIComponent(command))) {
      return Promise.resolve(new Response(`This is a test copy of Chemweave, which doesn't do ${decodeURIComponent(command)}.`, { headers: { 'Content-Type': 'text/plain', 'Tauri-Response': 'error' } }));
    }
    return send.call(this ?? window, to, options);
  };
})();
