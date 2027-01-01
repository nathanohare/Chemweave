// Updates the running app the way src/updates.ts does: update_check, then the updater's own install.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
for (let i = 0; i < 30 && !page; i++) {
  try { page = (await (await fetch('http://127.0.0.1:9333/json/list')).json()).find((t) => t.type === 'page' && /tauri/.test(t.url)); } catch { /* not up yet */ }
  await sleep(1000);
}
if (!page) { console.log('no page to talk to', await fetch('http://127.0.0.1:9333/json/list').then((r) => r.text(), String)); process.exit(0); };
console.log('page', page.url);
await sleep(8000);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('ws')); });
let id = 0; const waiting = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); };
ws.onclose = () => { console.log('the app closed'); for (const w of waiting.values()) w({ closed: true }); };
const run = (expression) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
console.log('bundle', JSON.stringify((await run(`window.__TAURI_INTERNALS__.invoke('plugin:app|bundle_type').catch(String)`)).result));
const found = await run(`(async () => { const i = window.__TAURI_INTERNALS__; window.found = await i.invoke('update_check', { channel: 'latest', target: null }); const r = window.found && window.found.rawJson; return window.found && { version: window.found.version, current: window.found.currentVersion, lines: r && r.platforms && Object.fromEntries(Object.entries(r.platforms).filter(([k]) => /windows/.test(k)).map(([k, v]) => [k, v.url])) }; })()`);
console.log('found', JSON.stringify(found.result ?? found));
const done = await Promise.race([sleep(240000).then(() => 'timed out'), run(`(async () => { const i = window.__TAURI_INTERNALS__; await i.invoke('plugin:updater|download_and_install', { rid: window.found.rid, onEvent: '__CHANNEL__:' + i.transformCallback(() => {}) }); return 'returned'; })()`)]);
console.log('install', JSON.stringify(done));
process.exit(0);
