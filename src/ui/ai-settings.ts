// Edit ▸ Settings ▸ AI and Online: link (or unlink) an AI model of the person's own, with their own key.

import { isTauri } from '@tauri-apps/api/core';
import { ask } from './ask';
import { PROVIDERS, localOnlyBlock, aiKeyRemembered, aiModel, aiModels, aiAsk, aiName, hasAiKey, hasOtherKey, rememberAiKey, setAiKey, wholeDocumentOf, wholeDocumentPrefs, WHOLE_DOCUMENT, type AiPrefs, type AiProvider } from '../ai/link';

const NOTE = 'Optional. Link an AI model with your API key to use it where the app offers "Use AI model", such as reading hand-drawn structures, and for the Assistant. '
  + 'Nothing is sent anywhere until you link one; after that, only what you choose to send (such as the picture being read) goes to that service, '
  + 'and it is billed to your account there. The key is never in exported settings. '
  + (isTauri() ? 'It is kept on this computer only.'
    : 'In a browser, the key is forgotten when this tab closes unless you check Remember. Other github.io sites can read browser storage, so use a separate key with a spending limit.');

/**
 * The model link whose last test did not work (or was blocked), kept while the app runs: Save on AI and
 * Online tests it again even with nothing changed, after the page was left or shown again.
 */
let untested: string | null = null;
const connection = (p: AiPrefs) => JSON.stringify([p.provider, p.model, p.base, p.localOnly]);

export interface AiOnlineExtras {
  pubchem: boolean;
  setPubchem: (on: boolean) => void;
  live?: {
    on: boolean;
    allowed: string[];
    apply: (on: boolean, keep: boolean[]) => Promise<void>;
  };
}

/** Show the settings; `save` keeps the new choice. */
export async function aiSettingsDialog(now: AiPrefs, save: (p: AiPrefs) => void, extras?: AiOnlineExtras): Promise<void> {
  let cur = now;
  let saved = now;
  let pubchemCur = extras?.pubchem ?? true;
  let liveOnCur = extras?.live?.on ?? false;
  const liveShown = extras?.live ? [...extras.live.allowed] : [];
  let liveKept = liveShown.map(() => true);
  // a key pasted and a Remember choice made in a window that is shown again (a missing address), so neither is lost
  let typed: { key: string; remember: boolean } | null = null;
  for (;;) {
    const carried = typed;
    typed = null;
    const had = await hasAiKey(cur).catch(() => false);
    const models = [...new Set(Object.values(PROVIDERS).flatMap((p) => p.models))];
    const title = extras ? 'AI and Online' : 'AI Model';
    // (marked as not yet applied, so Settings offers Apply for the test with nothing changed)
    let retryNote: HTMLElement | undefined;
    if (extras && cur.provider !== 'none' && untested === connection(cur)) {
      retryNote = document.createElement('p');
      retryNote.className = 'muted';
      retryNote.dataset.unapplied = '';
      retryNote.textContent = 'The last test of this AI model did not work. Save tests it again.';
    }
    // the Remember box shows how the key of the service chosen is kept, so it follows the service (and
    // Other's address) unless the person changed it: a key saved before is only moved when they ask
    let keptSo = String(aiKeyRemembered(cur));
    const followKept = (v: Record<string, string>, changed: string): string | undefined => {
      if ((changed !== 'provider' && changed !== 'base') || v.remember !== keptSo) return undefined;
      return (keptSo = String(aiKeyRemembered({ ...cur, provider: v.provider as AiProvider, base: v.base.trim() })));
    };
    const keyHint = (kept: boolean) => (kept ? 'Saved (leave empty to keep it)' : 'Paste your key');
    const r = await ask(title, [
      ...(extras ? [
        { name: 'hOnline', label: 'Online chemical lookup', value: '', type: 'heading' as const, sec: 'online' },
        { name: 'pubchem', label: 'Look up CAS RNs and unrecognized names on PubChem', type: 'checkbox' as const, value: String(pubchemCur),
          help: 'Sends the name or CAS RN typed to PubChem, a free NIH database (and a CAS RN PubChem doesn\'t know to NCI CACTUS); Find CAS RN sends the structure as SMILES. Names Chemweave can read itself never leave this computer.' },
        { name: 'hAi', label: 'AI model and assistant', value: '', type: 'heading' as const, sec: 'ai', help: NOTE },
      ] : []),
      { name: 'provider', label: 'AI service', value: cur.provider, options: [
        { value: 'none', label: 'None (nothing is sent)' },
        ...(Object.keys(PROVIDERS) as Exclude<AiProvider, 'none'>[]).map((k) => ({ value: k, label: PROVIDERS[k].name })),
      ] },
      { name: 'key', label: 'API key', type: 'password', value: carried?.key ?? '', placeholder: keyHint(had),
        placeholderFor: async (v, changed) => (changed !== 'provider' && changed !== 'base' ? undefined
          : keyHint(await hasAiKey({ ...cur, provider: v.provider as AiProvider, base: v.base.trim() }).catch(() => false))),
        help: Object.values(PROVIDERS).map((p) => p.keyHelp).join(' ') },
      { name: 'model', label: 'Model', value: cur.model, placeholder: 'The service\'s suggested model', suggestions: models,
        help: 'Leave empty for: ' + (['anthropic', 'openai', 'gemini'] as const).map((k) => `${PROVIDERS[k].name.split(' ')[0]} ${PROVIDERS[k].model}`).join(', ') + '. A model must read pictures to read structures.' },
      { name: 'base', label: 'Server URL (Other only)', value: cur.base, placeholder: 'http://localhost:11434/v1',
        help: 'For Other: the service\'s OpenAI-style address, such as https://openrouter.ai/api/v1 or Ollama\'s http://localhost:11434/v1.' },
      ...(isTauri() ? [] : [{ name: 'remember', label: 'Remember the key in this browser', type: 'checkbox' as const, value: String(carried?.remember ?? aiKeyRemembered(cur)), follow: followKept }]),
      { name: 'localOnly', label: 'Local only: never send anything off this computer', type: 'checkbox', value: String(cur.localOnly),
        help: 'Only a model on this computer (Ollama or LM Studio, under Other, at a localhost address) is asked; requests to any other address are blocked. For unpublished structures.' },
      { name: 'look', label: 'Assistant shows as', value: cur.assistantLook ?? 'bar', options: [
        { value: 'bar', label: 'A prompt bar at the bottom of the page' },
        { value: 'pane', label: 'A pane on the right' },
        { value: 'window', label: 'A floating window' },
      ], help: 'Edit ▸ Assistant (Ctrl+/), there once a model is linked. It can be changed from the Assistant too.' },
      { name: 'sendDocument', label: 'Assistant: whole document', value: wholeDocumentOf(cur), options: [...WHOLE_DOCUMENT],
        help: 'In Document mode, selected text is sent, and the whole document\'s text only when it is on under Will send. This is what new files start with; the Assistant can change it for one file. Long documents make large (and costly) requests.' },
      { name: 'forget', label: 'Remove the saved key for this service', type: 'checkbox', value: 'false' },
      ...(extras?.live ? [
        { name: 'hLive', label: 'Live Link (local MCP server)', value: '', type: 'heading' as const, sec: 'live',
          help: 'An assistant can list open tabs, read drawings and SI projects, add structures and text to the active tab, and fill in an SI project, with every change undoable in one Undo step. Assistants are identified by the name they report, which Chemweave cannot verify.' },
        { name: 'liveOn', label: 'Let AI assistants on this computer use the open window', type: 'checkbox' as const, value: String(liveOnCur),
          help: 'For Claude Desktop or Claude Code with Chemweave\'s MCP server (see Command line and AI assistants in the user guide). Chemweave listens on this computer only, with a secret key that changes each time it starts, and asks the first time each assistant connects.' },
        ...(liveShown.length ? [{ name: 'hAllowed', label: 'Always allowed (uncheck one to be asked again)', value: '', type: 'heading' as const }] : []),
        ...liveShown.map((who, i) => ({ name: `liveAllowed${i}`, label: who, type: 'checkbox' as const, value: String(liveKept[i]) })),
      ] : []),
    ], { ok: extras ? 'Save' : 'Save and Test', ...(extras ? {} : { note: NOTE }), ...(retryNote ? { body: retryNote } : {}) });
    if (!r) return;
    if (extras) {
      pubchemCur = r.pubchem === 'true';
      extras.setPubchem(pubchemCur);
      if (extras.live) {
        liveOnCur = r.liveOn === 'true';
        liveKept = liveShown.map((_, i) => r[`liveAllowed${i}`] === 'true');
        await extras.live.apply(liveOnCur, liveKept);
      }
    }
    const provider = (r.provider as AiProvider) || 'none';
    const next: AiPrefs = { provider, model: r.model.trim(), base: r.base.trim(), localOnly: r.localOnly === 'true', assistant: cur.assistant,
      ...(r.look === 'pane' || r.look === 'window' ? { assistantLook: r.look } : {}),
      ...wholeDocumentPrefs(r.sendDocument) };
    const key = r.key.trim();
    // (taking a key away needs no address: it is removed for whatever address it was kept for)
    const forgetting = r.forget === 'true';
    const testConnection = !extras || untested === connection(next) || provider !== saved.provider || next.model !== saved.model
      || (provider === 'compatible' && next.base !== saved.base) || next.localOnly !== saved.localOnly || !!key || forgetting;
    if (testConnection && provider === 'compatible' && !/^https?:\/\//i.test(next.base) && !forgetting) {
      await ask('AI Model', [], { noCancel: true, note: 'For Other, type the service\'s address, starting with http:// or https://.' });
      cur = next;
      typed = { key: r.key, remember: r.remember === 'true' };
      continue;
    }
    // a key is sent only to the address it was saved for: after the address was changed here, the one saved is not sent
    // (said once for an address: not again each time it is saved)
    if (testConnection && provider === 'compatible' && (saved.provider !== 'compatible' || next.base !== saved.base) && !key && !forgetting
      && !(await hasAiKey(next).catch(() => true)) && ((had && cur.provider === 'compatible') || await hasOtherKey().catch(() => false))) {
      const go = await ask('AI Model', [], { ok: 'Save Without Key', note: 'The key saved here was for another address, and a key is only sent to the address it was saved for, so none is sent to this one. Choose Cancel to paste a key for this address, or Save Without Key if this service needs none.' });
      if (!go) {
        cur = next;
        typed = { key: '', remember: r.remember === 'true' };
        continue;
      }
    }
    // (with the service set to None, the key taken away is the one of the service just turned off;
    // with none turned off either, there is no service to take a key from, which is said)
    const keyOf = provider === 'none' ? saved : next;
    if (forgetting && keyOf.provider === 'none') {
      await ask('AI Model', [], { noCancel: true, note: 'Choose the service whose saved key to remove, then check Remove the saved key for this service.' });
      cur = next;
      continue;
    }
    try {
      if (forgetting) await setAiKey({ ...keyOf, base: '' }, ''); // (for Other, whatever address it was kept for)
      else if (key) await setAiKey(next, key, r.remember === 'true');
      else await rememberAiKey(next, r.remember === 'true');
    } catch (e) {
      await ask('AI Model', [], { noCancel: true, note: keyNotSaved(e) });
      return;
    }
    save(next);
    saved = next;
    if (provider === 'none') untested = null;
    if (forgetting && provider === 'none') {
      await ask('AI Model', [], { noCancel: true, note: `The saved key for ${aiName(keyOf)} was removed.` });
      return;
    }
    if (!testConnection || provider === 'none') return;
    if (forgetting && provider === 'compatible' && !/^https?:\/\//i.test(next.base)) {
      await ask('AI Model', [], { noCancel: true, note: 'The saved key was removed. For Other, type the service\'s address, starting with http:// or https://, to link a model.' });
      return;
    }
    // (the key was just taken away from a service that needs one: a test now would only fail for
    // want of it, and would still ask the service; Other may be a model on this computer that needs
    // none, so it is tested as usual)
    if (forgetting && provider !== 'compatible') {
      untested = null;
      await ask('AI Model', [], { noCancel: true, note: `The saved key was removed. Paste a key to link ${aiName(next)} again.` });
      return;
    }
    const blocked = localOnlyBlock(next);
    if (blocked) {
      const again = await ask('AI Model', [], { ok: 'Change', note: blocked });
      untested = connection(next);
      if (!again) return;
      cur = next;
      continue;
    }
    const problem = await test(next);
    untested = problem ? connection(next) : null;
    if (!problem) {
      await ask('AI Model', [], { noCancel: true, note: `Linked: ${aiName(next)}. The key works.` });
      return;
    }
    const again = await ask('AI Model', [], { ok: 'Change', note: `Saved, but the test did not work: ${problem}` });
    if (!again) return;
    cur = next;
  }
}

/** Whether a service's list has the model typed (Ollama lists "llama3.2:latest" and takes "llama3.2" for it). */
const lists = (names: readonly string[], model: string): boolean => names.includes(model) || (!model.includes(':') && names.includes(`${model}:latest`));

/** Null when the service answers; else why not. */
async function test(p: AiPrefs): Promise<string | null> {
  try {
    // listing models costs nothing; a service that can't list them gets a tiny question instead
    const names = await aiModels(p).catch(() => null);
    if (names && names.length && !lists(names, aiModel(p))) {
      // (a list can leave out a model the service still takes, under a short name or a new one: asked, before saying so)
      if (await aiAsk(p, { text: 'Reply with the word OK.', maxTokens: 16 }).then(() => true, () => false)) return null;
      return `the service doesn't offer a model called "${aiModel(p)}". It offers: ${names.slice(0, 12).join(', ')}${names.length > 12 ? '…' : ''}.`;
    }
    if (names && names.length) return null;
    await aiAsk(p, { text: 'Reply with the word OK.', maxTokens: 16 });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** What the AI Model window says when the key couldn't be saved: the reason, without "Error: ". */
export function keyNotSaved(e: unknown): string {
  return `Could not save the key: ${e instanceof Error ? e.message : String(e)}`;
}
