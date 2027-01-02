// What a first-time user meets (2027-01-02): the welcome card's path, the toolbox's name and
// corner arrows, the message for a failed name lookup, and the privacy policy's list of services.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

const read = (f: string): string => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('first run', () => {
  it('the welcome card sends people to a menu that is there', () => {
    expect(read('index.html')).toContain('<b id="welcome-keys">Edit ▸ Keyboard Shortcuts</b> lists them all.');
    // (with the menus in the File tab, as the web app comes, the card says so)
    expect(read('src/main.ts')).toContain("$('#welcome-keys').textContent = `${on ? 'File ▸ ' : ''}Edit ▸ Keyboard Shortcuts`;");
  });

  it('a corner arrow leaves the middle of its button to the tool', () => {
    const css = read('src/app.css');
    const sizes = [...css.matchAll(/\.palette-wrap \.more \{[^}]*?\bwidth: (\d+)%;\s*height: (\d+)%;/g)];
    expect(sizes.length).toBe(2);
    for (const [, w, h] of sizes) { expect(Number(w)).toBeLessThan(50); expect(Number(h)).toBeLessThan(50); }
  });

  it('the upright Drawing Tools name has a line of its own', () => {
    const rule = /data-id='main'\]\.upright:not\(\.collapsed\) > \.tb-head > \.tb-title \{([^}]*)\}/.exec(read('src/app.css'))![1];
    expect(rule).toContain('flex: 0 0 100%');
    expect(rule).toContain('white-space: normal');
  });

  it('a lookup that fails is not blamed on the spelling', async () => {
    const main = read('src/main.ts');
    const file = ts.createSourceFile('main.ts', main, ts.ScriptTarget.Latest, true);
    const fn = file.statements.find((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === 'nameToMolfile')!;
    const js = ts.transpileModule(fn.getText(file), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const make = new Function('readCas', 'names', 'chem', 'pubchemNames', 'pubchemName', 'unreadableName', 'namesReady', `${js}; return nameToMolfile;`);
    const nameToMolfile = make(
      () => null, { read: async () => ({ ok: false, failed: false, message: 'not read' }) }, { ready: true }, true,
      async () => { throw new Error('PubChem is busy just now.'); },
      (n: string) => ({ error: `Couldn't read "${n}". Check the spelling.` }), false,
    ) as (n: string) => Promise<{ error: string; details: string }>;
    const got = await nameToMolfile(' aspirin ');
    expect(got.error).toContain('looking it up on PubChem didn\'t work');
    expect(got.error).toContain('"aspirin"');
    expect(got.error).not.toContain('spelling');
    expect(got.details).toContain('PubChem is busy just now.');
    // (a spreadsheet cell keeps this message too, rather than its own about the spelling)
    expect((got as { lookupFailed?: boolean }).lookupFailed).toBe(true);
    expect(main).toContain('!named.lookupFailed && (named.bad !== undefined || named.details)');
  });
});

describe('the privacy policy', () => {
  it('names every service the desktop app may connect to', () => {
    const page = read('public/privacy.html');
    const csp = (JSON.parse(read('src-tauri/tauri.conf.json')) as { app: { security: { csp: Record<string, string> } } }).app.security.csp;
    const named: Record<string, string> = {
      'api.crossref.org': 'Crossref', 'pubchem.ncbi.nlm.nih.gov': 'PubChem', 'cactus.nci.nih.gov': 'CACTUS',
      'api.datamuse.com': 'Datamuse', 'chemweave-feedback.chemweave.workers.dev': 'feedback',
      'raw.githubusercontent.com': 'GitHub',
    };
    const hosts = csp['connect-src'].split(' ').filter((s) => s.startsWith('https://')).map((s) => new URL(s).host);
    expect(hosts.length).toBeGreaterThan(0);
    for (const host of hosts) {
      expect(named[host], `${host} is new: say in public/privacy.html what is sent to it`).toBeDefined();
      expect(page).toContain(named[host]);
    }
    // (read through the app itself, so not in that list)
    for (const name of ['PubMed', 'Zotero', 'From Web']) expect(page).toContain(name);
  });
});
