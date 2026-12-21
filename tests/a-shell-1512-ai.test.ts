// @vitest-environment jsdom
//
// The Assistant keeps a JSON list the person asked for in its answer, and the list of a service's
// models is read to its end. The page sizes and the names of the next-page fields are from the
// services' own documentation (cited beside modelsRequest in src/ai/link.ts).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseAnswer } from '../src/ai/assistant';
import { aiModels, type AiPrefs } from '../src/ai/link';

const block = (v: unknown) => `Here they are:\n\n\`\`\`json\n${JSON.stringify(v)}\n\`\`\``;

describe('Assistant: a JSON list in the answer', () => {
  const reagents = [{ type: 'base', name: 'triethylamine' }, { type: 'solvent', name: 'dichloromethane' }];

  it('whose items have types of their own stays in the words', () => {
    for (const v of [reagents, { actions: reagents }]) {
      const a = parseAnswer(block(v));
      expect(a.actions).toEqual([]);
      expect(a.prose).toBe(block(v));
    }
  });

  it('whose items have an action\'s type but aren\'t one stays in the words, and doesn\'t hide a proposal before it', () => {
    const lists = [
      [{ type: 'structure', name: 'ethanol' }], [{ type: 'check', name: 'melting point' }, { type: 'text', name: 'title' }], [{ type: 'structure', smiles: '<b>CCO</b>' }],
    ];
    for (const list of lists) for (const v of [list, { actions: list }]) {
      expect(parseAnswer(block(v))).toEqual({ prose: block(v), actions: [] });
      const both = parseAnswer(`${block({ actions: [{ type: 'structure', smiles: 'CCO' }] })}\n\n${block(v)}`);
      expect(both.actions).toEqual([{ type: 'structure', smiles: 'CCO', replace: false }]);
      expect(both.prose).toContain(JSON.stringify(v));
    }
  });

  it('is still a proposal when an item is an action, and is taken out of the words', () => {
    const text = { type: 'text', text: 'To a solution' };
    for (const v of [[text], [{ type: 'other' }, text], { actions: [text, { type: 'other' }] }]) {
      expect(parseAnswer(block(v))).toEqual({ prose: 'Here they are:', actions: [{ ...text, replace: false }] });
    }
    // (an empty proposal is not shown as an answer)
    expect(parseAnswer(block({ actions: [] }))).toEqual({ prose: 'Here they are:', actions: [] });
  });

  it('after a proposal doesn\'t hide the proposal', () => {
    const a = parseAnswer(`${block({ actions: [{ type: 'structure', smiles: 'CCO' }] })}\n\n${block(reagents)}`);
    expect(a.actions).toEqual([{ type: 'structure', smiles: 'CCO', replace: false }]);
    expect(a.prose).toContain('triethylamine');
  });
});

describe('the list of models a service offers', () => {
  const prefs = (provider: AiPrefs['provider']): AiPrefs => ({ provider, model: '', base: provider === 'compatible' ? 'http://localhost:11434/v1' : '', localOnly: false, assistant: false });
  /** A service answering each request with the next of these; gives the addresses asked. */
  const service = (...pages: unknown[]) => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { asked.push(url); return new Response(JSON.stringify(pages[Math.min(asked.length, pages.length) - 1])); }));
    return asked;
  };
  afterEach(() => vi.unstubAllGlobals());

  it('Gemini: asks for the largest page, and reads the pages after it', async () => {
    const asked = service({ models: [{ name: 'models/one' }], nextPageToken: 'a+b/c=' }, { models: [{ name: 'models/two' }] });
    expect(await aiModels(prefs('gemini'))).toEqual(['one', 'two']);
    const base = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000';
    expect(asked).toEqual([base, `${base}&pageToken=a%2Bb%2Fc%3D`]);
  });

  it('Claude: the same, by the last model of each page', async () => {
    const asked = service({ data: [{ id: 'one' }], has_more: true, last_id: 'one' }, { data: [{ id: 'two' }], has_more: false, last_id: 'two' });
    expect(await aiModels(prefs('anthropic'))).toEqual(['one', 'two']);
    const base = 'https://api.anthropic.com/v1/models?limit=1000';
    expect(asked).toEqual([base, `${base}&after_id=one`]);
  });

  it('OpenAI and services like it: one request, with nothing added', async () => {
    for (const p of ['openai', 'compatible'] as const) {
      const asked = service({ data: [{ id: 'one' }] });
      expect(await aiModels(prefs(p))).toEqual(['one']);
      expect(asked).toHaveLength(1);
      expect(asked[0]).toMatch(/\/v1\/models$/);
    }
  });

  it('a list that never ends, or a page that fails, is an error, never part of a list taken for all of it', async () => {
    const same = service({ models: [{ name: 'models/one' }], nextPageToken: 'again' });
    await expect(aiModels(prefs('gemini'))).rejects.toThrow(/could not be read to its end/);
    expect(same.length).toBeLessThan(5);
    // (A, B, A, B: stopped the first time a page comes around again)
    const page = (token: string) => ({ models: [{ name: 'models/one' }], nextPageToken: token });
    const round = service(page('a'), page('b'), page('a'), page('b'), page('a'));
    await expect(aiModels(prefs('gemini'))).rejects.toThrow(/could not be read to its end/);
    expect(round).toHaveLength(3);
    // (more pages, but nothing that names the next)
    for (const last_id of [undefined, null, '']) {
      service({ data: [{ id: 'one' }], has_more: true, last_id });
      await expect(aiModels(prefs('anthropic'))).rejects.toThrow(/could not be read to its end/);
    }
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ models: [], nextPageToken: `t${n++}` }))));
    await expect(aiModels(prefs('gemini'))).rejects.toThrow(/could not be read to its end/);
    expect(n).toBeLessThan(100);
    n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => (n++ ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ models: [{ name: 'models/one' }], nextPageToken: 't' })))));
    await expect(aiModels(prefs('gemini'))).rejects.toThrow(/error \(500\)/);
  });
});
