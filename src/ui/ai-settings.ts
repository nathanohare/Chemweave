// Edit > Settings > AI Model: link (or unlink) an AI model of the person's own, with their own key.

import { isTauri } from '@tauri-apps/api/core';
import { ask } from './ask';
import { PROVIDERS, localOnlyBlock, aiKeyRemembered, aiModel, aiModels, aiAsk, aiName, hasAiKey, rememberAiKey, setAiKey, type AiPrefs, type AiProvider } from '../ai/link';

const NOTE = 'Optional. Link an AI model with your API key to use it where the app offers "Use AI model", such as reading hand-drawn structures, and for the Assistant. '
  + 'Nothing is sent anywhere until you link one; after that, only what you choose to send (such as the picture being read) goes to that service, '
  + 'and it is billed to your account there. The key is never in exported settings. '
  + (isTauri() ? 'It is kept on this computer only.'
    : 'In a browser, the key is forgotten when this tab closes unless you check Remember. Other github.io sites can read browser storage, so use a separate key with a spending limit.');

/** Show the settings; `save` keeps the new choice. */
export async function aiSettingsDialog(now: AiPrefs, save: (p: AiPrefs) => void): Promise<void> {
  let cur = now;
  // a key pasted and a Remember choice made in a window that is shown again (a missing address), so neither is lost
  let typed: { key: string; remember: boolean } | null = null;
  for (;;) {
    const carried = typed;
    typed = null;
    const had = await hasAiKey(cur).catch(() => false);
    const models = [...new Set(Object.values(PROVIDERS).flatMap((p) => p.models))];
    const r = await ask('AI Model', [
      { name: 'provider', label: 'AI service', value: cur.provider, options: [
        { value: 'none', label: 'None (nothing is sent)' },
        ...(Object.keys(PROVIDERS) as Exclude<AiProvider, 'none'>[]).map((k) => ({ value: k, label: PROVIDERS[k].name })),
      ] },
      { name: 'key', label: 'API key', type: 'password', value: carried?.key ?? '', placeholder: had ? 'Saved (leave empty to keep it)' : 'Paste your key',
        help: Object.values(PROVIDERS).map((p) => p.keyHelp).join(' ') },
      { name: 'model', label: 'Model', value: cur.model, placeholder: 'The service\'s suggested model', suggestions: models,
        help: 'Leave empty for: ' + (['anthropic', 'openai', 'gemini'] as const).map((k) => `${PROVIDERS[k].name.split(' ')[0]} ${PROVIDERS[k].model}`).join(', ') + '. A model must read pictures to read structures.' },
      { name: 'base', label: 'Server URL (Other only)', value: cur.base, placeholder: 'http://localhost:11434/v1',
        help: 'For Other: the service\'s OpenAI-style address, such as https://openrouter.ai/api/v1 or Ollama\'s http://localhost:11434/v1.' },
      ...(isTauri() ? [] : [{ name: 'remember', label: 'Remember the key in this browser', type: 'checkbox' as const, value: String(carried?.remember ?? aiKeyRemembered(cur)) }]),
      { name: 'localOnly', label: 'Local only: never send anything off this computer', type: 'checkbox', value: String(cur.localOnly),
        help: 'Only a model on this computer (Ollama or LM Studio, under Other, at a localhost address) is asked; requests to any other address are blocked. For unpublished structures.' },
      { name: 'look', label: 'Assistant shows as', value: cur.assistantLook ?? 'bar', options: [
        { value: 'bar', label: 'A prompt bar at the bottom of the page' },
        { value: 'pane', label: 'A pane on the right' },
        { value: 'window', label: 'A floating window' },
      ], help: 'Edit ▸ Assistant (Ctrl+/), there once a model is linked. It can be changed from the Assistant too.' },
      { name: 'sendDocument', label: 'Assistant: send the whole document when no text is selected', type: 'checkbox', value: String(cur.sendDocument === true),
        help: 'In Document mode. Off: only selected text is sent; you can still check the whole-document box for a single question. Long documents make large (and costly) requests.' },
      { name: 'forget', label: 'Remove the saved key for this service', type: 'checkbox', value: 'false' },
    ], { ok: 'Save and Test', note: NOTE });
    if (!r) return;
    const provider = (r.provider as AiProvider) || 'none';
    const next: AiPrefs = { provider, model: r.model.trim(), base: r.base.trim(), localOnly: r.localOnly === 'true', assistant: cur.assistant,
      ...(r.look === 'pane' || r.look === 'window' ? { assistantLook: r.look } : {}),
      ...(r.sendDocument === 'true' ? { sendDocument: true } : {}) };
    // (taking a key away needs no address: it is removed for whatever address it was kept for)
    const forgetting = r.forget === 'true';
    if (provider === 'compatible' && !/^https?:\/\//i.test(next.base) && !forgetting) {
      await ask('AI Model', [], { noCancel: true, note: 'For Other, type the service\'s address, starting with http:// or https://.' });
      cur = next;
      typed = { key: r.key, remember: r.remember === 'true' };
      continue;
    }
    // a key is sent only to the address it was saved for: after the address was changed here, the one saved is not sent
    if (provider === 'compatible' && had && !r.key.trim() && r.forget !== 'true' && !(await hasAiKey(next).catch(() => true))) {
      const go = await ask('AI Model', [], { ok: 'Save Without Key', note: 'The key saved here was for another address, and a key is only sent to the address it was saved for, so none is sent to this one. Choose Cancel to paste a key for this address, or Save Without Key if this service needs none.' });
      if (!go) {
        cur = next;
        typed = { key: '', remember: r.remember === 'true' };
        continue;
      }
    }
    try {
      if (forgetting) await setAiKey({ ...next, base: '' }, ''); // (for Other, whatever address it was kept for)
      else if (r.key.trim()) await setAiKey(next, r.key.trim(), r.remember === 'true');
      else await rememberAiKey(next, r.remember === 'true');
    } catch (e) {
      await ask('AI Model', [], { noCancel: true, note: 'Could not save the key: ' + String(e) });
      return;
    }
    save(next);
    if (provider === 'none') return;
    if (forgetting && provider === 'compatible' && !/^https?:\/\//i.test(next.base)) {
      await ask('AI Model', [], { noCancel: true, note: 'The saved key was removed. For Other, type the service\'s address, starting with http:// or https://, to link a model.' });
      return;
    }
    const blocked = localOnlyBlock(next);
    if (blocked) {
      const again = await ask('AI Model', [], { ok: 'Change', note: blocked });
      if (!again) return;
      cur = next;
      continue;
    }
    const problem = await test(next);
    if (!problem) {
      await ask('AI Model', [], { noCancel: true, note: `Linked: ${aiName(next)}. The key works.` });
      return;
    }
    const again = await ask('AI Model', [], { ok: 'Change', note: `Saved, but the test did not work: ${problem}` });
    if (!again) return;
    cur = next;
  }
}

/** Null when the service answers; else why not. */
async function test(p: AiPrefs): Promise<string | null> {
  try {
    // listing models costs nothing; a service that can't list them gets a tiny question instead
    const names = await aiModels(p).catch(() => null);
    if (names && names.length && !names.includes(aiModel(p))) return `the service doesn't offer a model called "${aiModel(p)}". It offers: ${names.slice(0, 12).join(', ')}${names.length > 12 ? '…' : ''}.`;
    if (names && names.length) return null;
    await aiAsk(p, { text: 'Reply with the word OK.', maxTokens: 16 });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
