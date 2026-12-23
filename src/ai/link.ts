// Edit ▸ Settings ▸ AI and Online: an AI model of the person's own (Claude, ChatGPT, Gemini, or any
// service that speaks OpenAI's API, such as OpenRouter, Ollama or LM Studio), linked with their own
// API key. Off until they link one: nothing is sent anywhere before that, and then only what a
// command they chose sends (such as the picture of a structure to read). Later AI features ask
// through aiAsk() here and never need to know which service is linked.
//
// The key is not kept with the other settings (so Export Settings never carries it): in the
// desktop app the app keeps it in its own file and adds it to each request itself, sending it
// only to the service it is for; in a browser it stays in this tab, or in this browser's storage
// if the person asks for it to be remembered.

import { trimEndChars } from '../text/space-runs';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { shownUrl, webHost } from '../web-error';

export type AiProvider = 'none' | 'anthropic' | 'openai' | 'gemini' | 'compatible';

/** The linked service and model (kept in settings; the key is kept apart). */
export interface AiPrefs {
  provider: AiProvider;
  /** The model's name as the service knows it; empty for the service's suggested one. */
  model: string;
  /** For an OpenAI-compatible service: its address, such as http://localhost:11434/v1. */
  base: string;
  /** Local only: nothing is sent to any address but this computer's own (a model in Ollama or LM Studio). */
  localOnly: boolean;
  /** The Assistant is switched on (it is off until the person turns it on). */
  assistant: boolean;
  /** How the Assistant shows: a prompt bar (the usual), a pane down the right, or a floating window. */
  assistantLook?: AssistantLook;
  /** In Document mode with nothing selected, the whole document's text starts ticked in "Will send" (off unless chosen). */
  sendDocument?: boolean;
  /** Or, once checked there, it stays checked for the questions after it (off after each question unless chosen). */
  keepDocument?: boolean;
}

/** When a question carries the whole document's text: the one it was checked for, those from then on, or every one with no text selected. */
export type WholeDocument = 'once' | 'stay' | 'always';

/** The choices, as Settings and the Assistant word them. */
export const WHOLE_DOCUMENT: readonly { value: WholeDocument; label: string }[] = [
  { value: 'once', label: 'Off after each question' },
  { value: 'stay', label: 'Stays on until turned off' },
  { value: 'always', label: 'On when no text is selected' },
];

export const wholeDocumentOf = (p: Pick<AiPrefs, 'sendDocument' | 'keepDocument'>): WholeDocument => (p.sendDocument ? 'always' : p.keepDocument ? 'stay' : 'once');

/** The settings that say `v` (any other text: once). */
export const wholeDocumentPrefs = (v: string | undefined): Pick<AiPrefs, 'sendDocument' | 'keepDocument'> =>
  (v === 'always' ? { sendDocument: true } : v === 'stay' ? { keepDocument: true } : {});

export type AssistantLook = 'bar' | 'pane' | 'window';

export const DEFAULT_AI: AiPrefs = { provider: 'none', model: '', base: '', localOnly: false, assistant: false };

export function parseAiPrefs(v: unknown): AiPrefs {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const provider = (['none', 'anthropic', 'openai', 'gemini', 'compatible'] as const).find((p) => p === r.provider) ?? 'none';
  return { provider, model: typeof r.model === 'string' ? r.model.trim() : '', base: typeof r.base === 'string' ? r.base.trim() : '', localOnly: r.localOnly === true, assistant: r.assistant === true,
    ...(r.assistantLook === 'pane' || r.assistantLook === 'window' ? { assistantLook: r.assistantLook } : {}),
    ...wholeDocumentPrefs(r.sendDocument === true ? 'always' : r.keepDocument === true ? 'stay' : 'once') };
}

interface ProviderInfo {
  name: string;
  /** The suggested model, and others offered in the list. */
  model: string;
  models: string[];
  base: string;
  keyHelp: string;
}

export const PROVIDERS: Record<Exclude<AiProvider, 'none'>, ProviderInfo> = {
  anthropic: {
    name: 'Claude (Anthropic)', model: 'claude-sonnet-5-5', models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'],
    base: 'https://api.anthropic.com', keyHelp: 'Make a key at console.anthropic.com ▸ API Keys.',
  },
  openai: {
    name: 'ChatGPT (OpenAI)', model: 'gpt-5', models: ['gpt-5', 'gpt-5-mini'],
    base: 'https://api.openai.com/v1', keyHelp: 'Make a key at platform.openai.com ▸ API keys.',
  },
  gemini: {
    name: 'Gemini (Google)', model: 'gemini-2.5-pro', models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    base: 'https://generativelanguage.googleapis.com/v1beta', keyHelp: 'Make a key at aistudio.google.com ▸ Get API key.',
  },
  compatible: {
    name: 'Other (OpenAI-compatible)', model: '', models: [],
    base: '', keyHelp: 'OpenRouter, Groq, Together, Mistral, or a model on this computer (Ollama, LM Studio). A model on this computer needs no key.',
  },
};

/** One picture sent with a question, as base64 (no data: prefix). */
export interface AiImage { mime: string; data: string }

export interface AiQuestion {
  system?: string;
  text: string;
  images?: AiImage[];
  maxTokens?: number;
}

/** The address requests go to (no trailing slash). */
export function aiBase(p: AiPrefs): string {
  if (p.provider === 'none') return '';
  return trimEndChars((p.provider === 'compatible' ? p.base : PROVIDERS[p.provider].base), '/');
}

export function aiModel(p: AiPrefs): string {
  return p.provider === 'none' ? '' : p.model || PROVIDERS[p.provider].model;
}

/** "Claude (Anthropic), claude-sonnet-5-5", for messages. */
export function aiName(p: AiPrefs): string {
  if (p.provider === 'none') return 'No AI model';
  const name = p.provider === 'compatible' ? (webHost(p.base) || 'Other') : PROVIDERS[p.provider].name;
  return `${name}, ${aiModel(p)}`;
}

/** Whether an address is this computer's own (localhost, 127.x.x.x or ::1), so a request to it never leaves the machine. */
export function isLocalAddress(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return h === 'localhost' || h === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
  } catch {
    return false;
  }
}

/** Why a request may not go, under Local only (null when it may). */
export function localOnlyBlock(p: AiPrefs): string | null {
  if (!p.localOnly || p.provider === 'none') return null;
  const base = aiBase(p);
  return isLocalAddress(base) ? null
    : `Local only is on, so nothing is sent to ${webHost(base) || 'that service'}. Link a model on this computer (Ollama or LM Studio, under Other) in Edit ▸ Settings ▸ AI and Online, or turn Local only off there.`;
}

/** A request to the service, before the key is added: the path after the base, and the body. */
export interface AiRequest { method: 'GET' | 'POST'; path: string; body?: unknown }

/** The request that asks the question, for this service. */
export function questionRequest(p: AiPrefs, q: AiQuestion): AiRequest {
  const model = aiModel(p);
  const max = q.maxTokens ?? 4096;
  const images = q.images ?? [];
  if (p.provider === 'anthropic') {
    return {
      method: 'POST', path: '/v1/messages', body: {
        model, max_tokens: max, ...(q.system ? { system: q.system } : {}),
        messages: [{ role: 'user', content: [
          ...images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.data } })),
          { type: 'text', text: q.text },
        ] }],
      },
    };
  }
  if (p.provider === 'gemini') {
    return {
      method: 'POST', path: `/models/${encodeURIComponent(model)}:generateContent`, body: {
        ...(q.system ? { systemInstruction: { parts: [{ text: q.system }] } } : {}),
        contents: [{ role: 'user', parts: [...images.map((im) => ({ inline_data: { mime_type: im.mime, data: im.data } })), { text: q.text }] }],
        generationConfig: { maxOutputTokens: max },
      },
    };
  }
  // OpenAI and every service that copies its API
  return {
    method: 'POST', path: '/chat/completions', body: {
      model, ...(p.provider === 'openai' ? { max_completion_tokens: max } : { max_tokens: max }),
      messages: [
        ...(q.system ? [{ role: 'system', content: q.system }] : []),
        { role: 'user', content: [
          { type: 'text', text: q.text },
          ...images.map((im) => ({ type: 'image_url', image_url: { url: `data:${im.mime};base64,${im.data}` } })),
        ] },
      ],
    },
  };
}

/** The answer's text, from the service's reply. */
export function answerText(p: AiPrefs, reply: unknown): string {
  const r = reply as any;
  let text: unknown;
  if (p.provider === 'anthropic') text = Array.isArray(r?.content) ? r.content.filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('') : undefined;
  else if (p.provider === 'gemini') text = r?.candidates?.[0]?.content?.parts?.map((x: any) => x?.text ?? '').join('');
  else text = r?.choices?.[0]?.message?.content;
  const cut = answerCut(p, reply);
  if (typeof text !== 'string' || (cut && !text.trim())) {
    throw new Error(errorText(reply) ?? (cut ? CUT_OFF_EMPTY : 'The AI model sent back an answer the app could not read.'));
  }
  return cut ? `${text}\n\n${CUT_OFF}` : text;
}

/** Said after an answer the service stopped at its length limit (what came is kept, so it can be read). */
export const CUT_OFF = '(The answer was cut off at the length limit, so it is not complete. Ask for a shorter answer, or send less.)';
const CUT_OFF_EMPTY = 'The answer was cut off at the length limit before any text came back. Ask for a shorter answer, or send less.';

/** Whether the service says it stopped the answer at the length limit. */
export function answerCut(p: AiPrefs, reply: unknown): boolean {
  const r = reply as any;
  if (p.provider === 'anthropic') return r?.stop_reason === 'max_tokens';
  if (p.provider === 'gemini') return r?.candidates?.[0]?.finishReason === 'MAX_TOKENS';
  return r?.choices?.[0]?.finish_reason === 'length';
}

/** The service's own words about what went wrong, if it said. */
function errorText(reply: unknown): string | null {
  const e = (reply as any)?.error;
  if (typeof e === 'string') return e;
  if (e && typeof e.message === 'string') return e.message;
  return null;
}

/**
 * The request listing the models this key can use: the first page, or the one `after` names
 * (nextModels). Gemini gives 50 a page unless asked for more, at most 1000
 * (https://ai.google.dev/api/models#v1beta.models.list), and Claude 20, at most 1000
 * (https://platform.claude.com/docs/en/api/http/models/list). OpenAI gives the whole list at once
 * (https://developers.openai.com/api/reference/resources/models/methods/list), and the services
 * that copy it are asked the same.
 */
export function modelsRequest(p: AiPrefs, after = ''): AiRequest {
  const next = encodeURIComponent(after);
  if (p.provider === 'anthropic') return { method: 'GET', path: `/v1/models?limit=1000${after ? `&after_id=${next}` : ''}` };
  if (p.provider === 'gemini') return { method: 'GET', path: `/models?pageSize=1000${after ? `&pageToken=${next}` : ''}` };
  return { method: 'GET', path: '/models' };
}

/**
 * What names the next page of the list of models, '' when this was the last, or null when the reply
 * says there is another but doesn't name it (the same pages as modelsRequest).
 */
export function nextModels(p: AiPrefs, reply: unknown): string | null {
  const r = reply as any;
  if (p.provider === 'gemini') return typeof (r?.nextPageToken ?? '') === 'string' ? r?.nextPageToken ?? '' : null;
  if (p.provider !== 'anthropic' || r?.has_more !== true) return '';
  return (typeof r.last_id === 'string' && r.last_id) || null;
}

export function modelNames(p: AiPrefs, reply: unknown): string[] {
  const r = reply as any;
  const list: any[] = p.provider === 'gemini' ? r?.models ?? [] : r?.data ?? [];
  const names = list.map((m) => (p.provider === 'gemini' ? String(m?.name ?? '').replace(/^models\//, '') : String(m?.id ?? ''))).filter(Boolean);
  return [...new Set(names)];
}

/** The headers that carry the key, for a browser (the desktop app adds them itself). */
export function keyHeaders(p: AiPrefs, key: string): Record<string, string> {
  if (p.provider === 'anthropic') return { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
  if (p.provider === 'gemini') return { 'x-goog-api-key': key };
  return key ? { Authorization: `Bearer ${key}` } : {};
}

// --- keys and sending -------------------------------------------------------------------------

const WEB_KEYS = 'chem-illustrator.ai-keys';

// In a browser a key lasts only while the tab is open (sessionStorage) unless the person ticks
// "Remember the key in this browser" (localStorage). Every site under the same github.io
// address shares that browser storage, so remembering is the person's choice, not the default.
function store(remember: boolean): Storage | null {
  try { return remember ? localStorage : sessionStorage; } catch { return null; }
}

/** A key as kept in a browser, with the address it was typed for (a bare string: kept before that was recorded). */
type WebKey = string | { key: string; base: string };

/** The keys kept in one store; null when what is there can't be read (it is then never written over,
 *  so keys that might still be in it aren't lost). */
function keysKept(remember: boolean): Record<string, WebKey> | null {
  let text: string | null;
  try { text = store(remember)?.getItem(WEB_KEYS) ?? null; } catch { return {}; }
  if (text === null) return {};
  try {
    const k = JSON.parse(text) as unknown;
    return k && typeof k === 'object' && !Array.isArray(k) ? k as Record<string, WebKey> : null;
  } catch {
    return null;
  }
}

/** The keys kept in one store, to read (none where they can't be read). */
function readKeys(remember: boolean): Record<string, WebKey> {
  return keysKept(remember) ?? {};
}

/** Keep the keys in one store; false when the browser refused (full, or turned off) and they aren't kept as given. */
function writeKeys(remember: boolean, k: Record<string, WebKey>): boolean {
  try {
    const st = store(remember);
    if (!st) return false;
    const text = Object.keys(k).length ? JSON.stringify(k) : null;
    if (text) st.setItem(WEB_KEYS, text); else st.removeItem(WEB_KEYS);
    // (read back: a store that takes the write without keeping it hasn't kept the key either)
    return st.getItem(WEB_KEYS) === text;
  } catch {
    return false;
  }
}

/**
 * In a browser: tie each key kept before its address was recorded (a bare string) to the address in
 * the settings as they were saved, before anything (such as Import Settings) can change it, so the
 * key is never sent to an address it wasn't typed for. Called as the settings load.
 */
export function settleAiKeys(p: AiPrefs): void {
  if (isTauri()) return;
  for (const where of [false, true]) {
    const k = keysKept(where);
    if (!k) continue;
    let changed = false;
    for (const [provider, v] of Object.entries(k)) {
      if (typeof v !== 'string') continue;
      // (Other's key goes with the address Other has in the settings; with none there, its address
      // can't be known, so it is left as it is and webKey never sends it)
      const base = provider === 'compatible' ? aiBase({ ...p, provider: 'compatible' }) : provider in PROVIDERS ? PROVIDERS[provider as Exclude<AiProvider, 'none'>].base : '';
      if (!base) continue;
      k[provider] = { key: v, base };
      changed = true;
    }
    if (changed) writeKeys(where, k);
  }
}

/** Whether a key kept in a browser is for this address (only "Other" has an address of its own; a bare string is from before it was recorded). */
function forAddress(p: AiPrefs, v: WebKey, base: string): boolean {
  return typeof v === 'string' || p.provider !== 'compatible' || v.base === base;
}

/**
 * In a browser: the key for this service, only for the address it was typed for (as the desktop
 * app does, ai.rs), so pointing Other at another address never sends it there. A key kept before
 * the address was recorded is tied to the address it is first used with.
 */
function webKey(p: AiPrefs): string {
  if (p.provider === 'none') return '';
  const base = aiBase(p);
  // (this tab's key first, then the one remembered in this browser; a key for another address in
  // one place doesn't hide the key for this address in the other)
  for (const where of [false, true]) {
    const k = readKeys(where);
    const v = k[p.provider];
    if (!v) continue;
    if (typeof v === 'string') {
      // (one settleAiKeys couldn't tie to its address, because the browser didn't keep the change:
      // only a service with one address of its own may have it; for Other its address isn't known)
      if (p.provider === 'compatible') continue;
      k[p.provider] = { key: v, base };
      writeKeys(where, k);
      return v;
    }
    if (forAddress(p, v, base)) return v.key;
  }
  return '';
}

/**
 * Keep the key for this service at its address (empty forgets it: with no address given, for
 * "Other", whatever address it was kept for). In a browser, `remember` keeps it after the tab
 * closes. A key kept for another address is left alone.
 */
export async function setAiKey(p: AiPrefs, key: string, remember = false): Promise<void> {
  if (p.provider === 'none') return;
  const base = aiBase(p);
  if (isTauri()) {
    // (the app takes away a key whatever address it is told when none is given, but wants a web address with it)
    await invoke('ai_key_set', { provider: p.provider, key, base: key || base ? base : 'http://localhost' });
    return;
  }
  // the key is kept where it goes first, and only once the browser has kept it is the copy in the
  // other place taken away (a store that is full or turned off never costs the key it already has)
  if (key) {
    const k = keysKept(remember);
    // (keys this browser holds in a form that can't be read are never written over: they'd be lost)
    if (!k) throw new Error('This browser’s saved keys can’t be read, so the key wasn’t kept (the ones saved are left as they are).');
    k[p.provider] = { key, base };
    if (!writeKeys(remember, k)) throw new Error('This browser didn’t keep the key: its storage is full or turned off. The key kept before is unchanged.');
  }
  for (const where of [true, false]) {
    if (key && where === remember) continue;
    const k = keysKept(where);
    if (!k) continue;
    const v = k[p.provider];
    if (!v || !(!base || forAddress(p, v, base))) continue;
    delete k[p.provider];
    if (writeKeys(where, k)) continue;
    // (the copy that should go is still there: said, rather than seeming to be moved or forgotten)
    const place = where ? 'the copy remembered in this browser' : 'the copy kept for this tab';
    throw new Error(key ? `The key is kept, but this browser didn’t remove ${place}.` : `This browser didn’t forget the key: ${place} is still there.`);
  }
}

/** In a browser: whether this service's key, at its address, is remembered after the tab closes. */
export function aiKeyRemembered(p: AiPrefs): boolean {
  if (isTauri() || p.provider === 'none') return false;
  const v = readKeys(true)[p.provider];
  // (a key for Other kept before its address was recorded is never sent, as hasAiKey says: not kept)
  if (typeof v === 'string' && p.provider === 'compatible') return false;
  return !!v && forAddress(p, v, aiBase(p));
}

/** In a browser: move the kept key to where `remember` says, without typing it again. */
export async function rememberAiKey(p: AiPrefs, remember: boolean): Promise<void> {
  if (isTauri() || p.provider === 'none') return;
  const key = webKey(p);
  if (key) await setAiKey(p, key, remember);
}

/** Whether a key is kept for this service. */
export async function hasAiKey(p: AiPrefs): Promise<boolean> {
  if (p.provider === 'none') return false;
  if (isTauri()) return invoke<boolean>('ai_key_has', { provider: p.provider, base: aiBase(p) });
  return !!webKey(p);
}

/** Whether a key is kept for Other, for whatever address (hasAiKey says whether it is for the one given). */
export async function hasOtherKey(): Promise<boolean> {
  if (isTauri()) return invoke<boolean>('ai_key_has', { provider: 'compatible' });
  return [false, true].some((where) => { const v = readKeys(where).compatible; return !!v && typeof v !== 'string'; });
}

/** Whether a model is linked and ready to ask (a service on this computer needs no key). */
export async function aiReady(p: AiPrefs): Promise<boolean> {
  if (p.provider === 'none') return false;
  if (p.provider === 'compatible') return !!aiBase(p) && !!aiModel(p);
  return hasAiKey(p);
}

/** How long to wait for an answer, as the desktop app does (ai.rs). */
const ANSWER_MS = 180_000;

async function send(p: AiPrefs, req: AiRequest): Promise<unknown> {
  const base = aiBase(p);
  if (!base) throw new Error('Link an AI model first (Edit ▸ Settings ▸ AI and Online).');
  const blocked = localOnlyBlock(p);
  if (blocked) throw new Error(blocked);
  let status = 0;
  let text: string;
  if (isTauri()) {
    const r = await invoke<{ status: number; body: string }>('ai_request', {
      provider: p.provider, base, method: req.method, path: req.path, body: req.body === undefined ? null : JSON.stringify(req.body), localOnly: p.localOnly,
    });
    status = r.status; text = r.body;
  } else {
    // a service that takes the request and never answers (a model stuck loading) is given up on
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), ANSWER_MS);
    try {
      const res = await fetch(base + req.path, {
        method: req.method,
        headers: { ...keyHeaders(p, webKey(p)), ...(req.body !== undefined ? { 'content-type': 'application/json' } : {}) },
        ...(req.body !== undefined ? { body: JSON.stringify(req.body) } : {}),
        signal: stop.signal,
        // Local only is a promise that nothing leaves this computer: a model that answers with a
        // redirect (307 and the like) must not send the question, and the key, on to another address
        ...(p.localOnly ? { redirect: 'error' as const } : {}),
      });
      status = res.status; text = await res.text();
    } catch (e) {
      if (stop.signal.aborted) throw new Error(`The AI service did not answer in ${ANSWER_MS / 60_000} minutes.`);
      // fetch says only "Failed to fetch": nothing there, no network, or the service refused this page
      if (e instanceof TypeError) {
        const here = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(base);
        throw new Error(`Could not reach the AI service at ${shownUrl(base)}. Check that it is running and the address is right` +
          (here ? '; a model on this computer (Ollama, LM Studio) must also allow requests from this page (for Ollama, its OLLAMA_ORIGINS setting).' : ', and that this computer is online.') +
          (p.localOnly ? ' Local only does not follow a redirect to another address.' : ''));
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { /* not JSON: say what came back */ }
  if (status < 200 || status >= 300) {
    const said = errorText(json);
    const why = status === 401 || status === 403 ? 'The key was refused. Check it in Edit ▸ Settings ▸ AI and Online.'
      : status === 429 ? 'The AI service says too many requests, or the account has run out of credit. Try again later.'
      : `The AI service answered with an error (${status}).`;
    throw new Error(said ? `${why} It said: ${said}` : why);
  }
  if (json === null) throw new Error('The AI service sent back something that was not an answer.');
  return json;
}

/** Ask the linked model a question (with pictures, if any). */
export async function aiAsk(p: AiPrefs, q: AiQuestion): Promise<string> {
  return answerText(p, await send(p, questionRequest(p, q)));
}

/** The most pages of models read (of 1000 each), so a service that never says "last page" is given up on. */
const MODEL_PAGES = 20;

/**
 * The models this key can use, from every page of the service's list (empty when it doesn't say).
 * Throws when a page can't be read: part of a list never passes for all of it, as a model on the
 * missing page would seem not to be offered.
 */
export async function aiModels(p: AiPrefs): Promise<string[]> {
  const names = new Set<string>();
  const asked = new Set<string>();
  let after = '';
  for (let i = 0; i < MODEL_PAGES; i++) {
    const reply = await send(p, modelsRequest(p, after));
    for (const n of modelNames(p, reply)) names.add(n);
    const next = nextModels(p, reply);
    if (next === '') return [...names];
    // (no name for the page after, or one asked for already: a list going around in circles)
    if (next === null || asked.has(next)) break;
    asked.add(next);
    after = next;
  }
  throw new Error('The AI service’s list of models could not be read to its end.');
}
