// The MCP server's side of the live link (src/live/link.ts in the app, src-tauri/src/live.rs):
// while Chemweave's desktop app has Edit ▸ Settings ▸ AI and Online ▸ Live Link on, it listens on this computer
// only and writes where, with a secret key, to live-link.json in its settings folder, readable
// only by this user. Each call here reads that file and sends one request with the key.

import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The desktop app's identifier, which names its settings folder (src-tauri/tauri.conf.json). */
export const APP_ID = 'io.github.nathanohare.chemillustrator';

/**
 * How long to wait for the app, for a real hang only: it waits up to 120 s for the page's answer
 * (src-tauri/src/live.rs), and while the person is being asked whether to allow the assistant the
 * page answers at once that it is waiting for approval (`waiting: true`, src/live/link.ts).
 */
const WAIT_MS = 130_000;

/** The largest request the app reads (MAX_BODY in src-tauri/src/live.rs). */
const MAX_BODY = 16 * 1024 * 1024;

/**
 * Where the app writes live-link.json: its settings folder, as Tauri names it (the system's
 * configuration folder, then the app's identifier), or the file CHEMWEAVE_LIVE_FILE names (for a
 * portable copy, whose settings are in its "Chemweave Data" folder).
 */
export function liveFile(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  if (env.CHEMWEAVE_LIVE_FILE?.trim()) return env.CHEMWEAVE_LIVE_FILE.trim();
  const base = platform === 'win32' ? env.APPDATA || join(home, 'AppData', 'Roaming')
    : platform === 'darwin' ? join(home, 'Library', 'Application Support')
    : env.XDG_CONFIG_HOME || join(home, '.config');
  return join(base, APP_ID, 'live-link.json');
}

export const NOT_ON = 'Chemweave isn\'t open with its live link on. Ask the person to open the Chemweave desktop app and turn on Live Link in Edit ▸ Settings ▸ AI and Online (or, to work with files instead, use the other tools).';

/**
 * Said when the app is asking the person whether to allow this assistant (an answer with
 * `waiting: true`). Nothing was done: the request is not kept to be carried out later.
 */
export const AWAITING = 'Waiting for approval: Chemweave is asking the person whether to allow this assistant, and nothing was done. Tell them to switch to the Chemweave window and allow this assistant, then to ask you to try again.';

/** The error of a request the app answered with `waiting: true` (see AWAITING). */
export class AwaitingApproval extends Error {}

/** Where the app listens, from its file. */
async function linkInfo(file: string): Promise<{ port: number; key: string }> {
  let text: string;
  try { text = await readFile(file, 'utf8'); } catch { throw new Error(NOT_ON); }
  let j: unknown;
  try { j = JSON.parse(text); } catch { throw new Error(NOT_ON); }
  const { port, key, pid } = (j ?? {}) as { port?: unknown; key?: unknown; pid?: unknown };
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535 || typeof key !== 'string' || !key) throw new Error(NOT_ON);
  // (a file left by an app that stopped without removing it: nothing is sent to whatever uses that port now)
  if (typeof pid === 'number' && !running(pid)) throw new Error(NOT_ON);
  return { port, key };
}

/** Whether a process with this id is running (signal 0 only asks; EPERM means it runs as another user). */
export function running(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

/** POST one request; the status and the answer's text. */
function post(port: number, key: string, body: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, path: '/call', method: 'POST', timeout: WAIT_MS,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Authorization: `Bearer ${key}` } }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(parts).toString('utf8') }));
      res.on('error', reject);
    });
    r.on('timeout', () => r.destroy(new Error('timed out')));
    r.on('error', reject);
    r.end(body);
  });
}

/** One request to the open app: its answer, or an Error saying why not, in words for the assistant. */
export async function callApp(call: Record<string, unknown>, file = liveFile()): Promise<Record<string, unknown>> {
  const body = JSON.stringify(call);
  if (Buffer.byteLength(body) > MAX_BODY) throw new Error('The drawing is too big to send to Chemweave (more than 16 MB as CDXML). Save it to a file and ask the person to open it.');
  // (the key changes each time the link is turned on: read the file again once if it is refused)
  for (let attempt = 0; ; attempt++) {
    const { port, key } = await linkInfo(file);
    let got: { status: number; text: string };
    try {
      got = await post(port, key, body);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      // (the link was restarted since the file was read: its new port is in the file, read once more; still refused, it is off)
      // (a moment first: the app writes the new file as it restarts, and the file may still be the old one)
      if (code === 'ECONNREFUSED') { if (attempt === 0) { await new Promise((r) => setTimeout(r, 150)); continue; } throw new Error(NOT_ON); }
      if (code === 'ECONNRESET' || code === 'EPIPE') throw new Error('Chemweave closed the connection before answering: it may have just closed, or turned the live link off. Try again.');
      if ((e as Error).message === 'timed out') throw new Error('Chemweave didn\'t answer in time. It may be asking the person whether to allow this assistant: ask them to look at the Chemweave window.');
      throw e;
    }
    if (got.status === 401 && attempt === 0) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(got.text); } catch { /* (said below) */ }
    // (an answer is an object: null, a list, a number or nothing at all is not one)
    const answer = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
    if (got.status === 503) throw new Error('Chemweave didn\'t answer in time. It may be asking the person whether to allow this assistant: ask them to look at the Chemweave window.');
    if (got.status !== 200) throw new Error(`Chemweave refused the request (${got.status}${typeof answer?.error === 'string' ? `: ${answer.error}` : ''}).`);
    if (!answer) throw new Error('Chemweave\'s answer was not understood: it may be an older version than the command line. Update Chemweave, then try again.');
    if (answer.waiting === true) throw new AwaitingApproval(typeof answer.error === 'string' && answer.error.startsWith('Waiting for approval') ? answer.error : AWAITING);
    if (typeof answer.error === 'string') throw new Error(answer.error);
    return answer;
  }
}
