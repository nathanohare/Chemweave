// @vitest-environment jsdom
// Small fixes of coordinators batch #1307: reading an AI model's answer, words read from a picture,
// isotopes on a Newman projection, hidden structures in the Accessibility Checker, the Assistant's
// settings changed while a question is prepared, Live Link turned off with a change waiting, dropped
// files read slowly, and Round-Trip Check on a workbook.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkDrawing } from '../src/accessibility';
import type { AiPrefs } from '../src/ai/link';
import { groupLabel, neighbours, newmanView, type NewmanMol } from '../src/chem/newman';
import { reversedLabel } from '../src/design/newman';
import { compareWorkbooks } from '../src/io/round-trip-check';
import { parseSdf } from '../src/io/sheet-files';
import { getText, memoryStore, type KeepStore } from '../src/keep/store';
import { carryOut, LiveSession, type Admitted, type LiveHost } from '../src/live/link';
import { Doc } from '../src/model';
import type { Checked } from '../src/recognise/check';
import { parseAiAnswer, type ReadResult } from '../src/recognise/reader';
import { chemWord } from '../src/recognise/scheme-extras';
import { Workbook } from '../src/sheet/workbook';
import { AssistantBar, type AssistantHost } from '../src/ui/assistant-bar';
import { compoundSdf } from '../src/ui/compound-library';
import { openReview } from '../src/ui/import-review';
import { DROP_TAB_LEFT, dropFailureMessage, dropFailureReason, dropOpensByPath, fileDropAction, mayBePicture, whileNoModalWindow } from '../src/ui/window-drop';

const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** A function of src/main.ts by itself, with stand-ins for what it uses. */
function fromMain<T>(head: string, name: string, deps: Record<string, unknown>): T {
  const i = main.indexOf(head), j = main.indexOf('\n}\n', i);
  expect(i >= 0 && j > i, head).toBe(true);
  const js = ts.transpileModule(main.slice(i, j + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('an AI model’s answer that isn’t quite JSON', () => {
  it('is read past a mention of "smiles" with no string after it', () => {
    // no source needed: the answer's own text is what must come back (but-2-ene with its backslash not
    // doubled, which the JSON parser refuses)
    expect(parseAiAnswer(String.raw`The "smiles" field: {"thought": 1, "smiles": "C/C=C\C", "note": "one"}`)).toEqual({ smiles: String.raw`C/C=C\C`, note: 'one' });
  });

  it('is read past a first try broken off before its closing brace', () => {
    expect(parseAiAnswer('{"smiles": "CC(=O, no, again: {"smiles": "CCO", "note": "ethanol"}')).toEqual({ smiles: 'CCO', note: 'ethanol' });
  });

  it('has \\/ and \\u escapes read, and a stereo bond’s single backslash kept', () => {
    // no source needed: the answer's own text, its escapes read as RFC 8259 section 7 says (\/ is "/", \u0023 is "#")
    expect(parseAiAnswer(String.raw`{"smiles": "C\/C=C\CC\u0023N"}`).smiles).toBe(String.raw`C/C=C\CC#N`);
    expect(parseAiAnswer(String.raw`{"smiles": "C/C=C\n1ccccc1\C"}`).smiles).toBe(String.raw`C/C=C\n1ccccc1\C`);
  });

  it('with a great many open braces ends the search instead of trying each one', () => {
    // (each brace tried looks at every character left: a search from all of them reads this text n times over)
    expect(parseAiAnswer('{'.repeat(50_000)).smiles).toBe('');
  });
});

describe('a solvent’s last subscript read as a comma', () => {
  it('is put back in dichloromethane-d2', () => {
    // PubChem CID 160586, methylene chloride-d2, SMILES [2H]C([2H])(Cl)Cl: CD2Cl2.
    expect(chemWord('CD,Cl,')).toBe('CD2Cl2');
    expect(chemWord('CD2Cl,,')).toBe('CD2Cl2,');
  });

  it('is put back in dichloromethane in brackets or before a slash', () => {
    // PubChem CID 6344, dichloromethane: CH2Cl2.
    expect(chemWord('(CH,Cl,)')).toBe('(CH2Cl2)');
    expect(chemWord('(CH,Cl,),')).toBe('(CH2Cl2),');
    expect(chemWord('CH,Cl,/MeOH')).toBe('CH2Cl2/MeOH');
    // (benzyl chloride, C7H7Cl, PubChem CID 7503, has no second chlorine)
    expect(chemWord('PhCH2Cl,/MeOH')).toBe('PhCH2Cl,/MeOH');
  });
});

describe('isotopes on a Newman projection', () => {
  /** An atom X on a carbon (atom 0), with these hydrogens (their mass numbers, 0 for ordinary H). */
  const group = (z: number, hs: number[], mass?: number): NewmanMol => ({
    atoms: [{ z: 6, charge: 0 }, { z, charge: 0, ...(mass ? { mass } : {}) }, ...hs.map((m) => ({ z: 1, charge: 0, ...(m ? { mass: m } : {}) }))],
    bonds: [{ a: 0, b: 1, order: 1 }, ...hs.map((_, i) => ({ a: 1, b: i + 2, order: 1 }))],
  });
  const label = (m: NewmanMol) => groupLabel(m, 1, 0, neighbours(m));

  it('are written in the groups’ names', () => {
    // IUPAC Red Book 2005, IR-3.2 (the mass number raised before the symbol) and IR-3.3.1 (D and T for deuterium and tritium)
    expect(label(group(6, [0, 0, 0]))).toBe('CH3');
    expect(label(group(6, [2, 2, 2]))).toBe('CD3');
    expect(label(group(6, [0, 2, 2]))).toBe('CHD2');
    expect(label(group(6, [0, 0, 0], 13))).toBe('¹³CH3');
    expect(label(group(7, [0, 0], 15))).toBe('¹⁵NH2');
    expect(label(group(8, [2]))).toBe('OD');
  });

  it('are written for a deuterium on the bond itself', () => {
    const m = group(6, [2, 0, 3]);
    const v = newmanView(m, [0, 0, 0, 0, 0, 1.5, 0, 1, 1.9, 0.9, -0.5, 1.9, -0.9, -0.5, 1.9], 0, 1);
    expect(v.back.map((g) => g.label).sort()).toEqual(['D', 'H', 'T']);
  });

  it('stay on their own atom when the name is written backwards', () => {
    expect(reversedLabel('CD3')).toBe('D3C');
    expect(reversedLabel('¹³CH3')).toMatch(/¹³C/);
  });
});

describe('Check Accessibility and a hidden figure', () => {
  it('does not list a structure that isn’t drawn', () => {
    const d = new Doc();
    let frame = 0;
    d.edit('t', () => {
      const a = d.addAtom(0, 0, 8).id, b = d.addAtom(20, 0, 6).id;
      d.addBond(a, b, 1);
      frame = d.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 50, y2: 30, energy: {} as never, frame: { atoms: [a, b], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never).id;
    });
    const listed = () => checkDrawing(d).filter((i) => i.rule === 'alt-smiles').length;
    expect(listed()).toBe(1);
    d.edit('hide', () => d.updateShape(frame, { hidden: true }));
    expect(listed()).toBe(0);
  });
});

describe('the Assistant, while a question is prepared', () => {
  function setup() {
    let prefs: AiPrefs = { provider: 'anthropic', model: 'm', base: '', localOnly: false, assistant: true };
    const wait: { go: (() => void) | null } = { go: null };
    let slow = false;
    const tab = {};
    const host: AssistantHost = {
      prefs: () => prefs, savePrefs: (p) => { prefs = p; }, mode: () => 'drawing',
      items: async () => { if (slow) await new Promise<void>((r) => { wait.go = r; }); return [{ id: 'drawing', label: 'The item', text: 'CCO', on: true }]; },
      apply: async () => '', markStep: () => true, undo: () => {}, openSettings: async () => {}, area: () => new DOMRect(0, 0, 900, 700), tab: () => tab,
    };
    const bar = new AssistantBar(host);
    const press = (t: string) => [...bar.el.querySelectorAll('button')].find((b) => b.textContent === t)!.click();
    return { bar, host, wait, slow: (s: boolean) => { slow = s; }, press, input: bar.el.querySelector('textarea')! };
  }

  it('sends nothing once Local Only is turned on', async () => {
    const fetch = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    const s = setup();
    await s.bar.show();
    s.slow(true);
    s.input.value = 'What is this?';
    s.press('Send');
    s.host.savePrefs({ ...s.host.prefs(), localOnly: true });
    s.wait.go!();
    await vi.waitFor(() => expect(s.bar.el.textContent).toContain('Local only is on'));
    expect(fetch).not.toHaveBeenCalled();
    // (the question is given back, to send again)
    expect(s.input.value).toBe('What is this?');
    expect(s.bar.el.querySelector('.ai-me')).toBeNull();
  });
});

describe('Live Link turned off', () => {
  it('stops a change still waiting its turn in the SI project', async () => {
    let on = true;
    let asked: (() => string | null) | undefined;
    const host = {
      prefs: () => ({ on, allowed: ['Example Assistant'] }), savePrefs: () => {}, tabs: () => [],
      siChange: async (_op: unknown, _args: unknown, _who: string, stopped?: () => string | null) => { asked = stopped; return 'Set.'; },
    } as unknown as LiveHost;
    const s = new LiveSession();
    const a: Admitted = { call: { op: 'si-set-field' }, who: 'Example Assistant', round: s.round };
    await carryOut(a, host, s);
    expect(asked?.()).toBeNull();
    on = false;
    expect(asked?.()).toMatch(/live link is off/);
  });
});

describe('a picture dropped and read slowly', () => {
  it('is not placed in a tab brought to the front meanwhile', async () => {
    const drawing = { mode: 'drawing' }, other = { mode: 'drawing' };
    const ws = { active: drawing, opensByPath: () => false };
    const flash = vi.fn(), placePicture = vi.fn();
    let leave = false;
    const drop = fromMain<(f: unknown[], at: object) => Promise<void>>('async function dropFiles(', 'dropFiles', {
      modalWindowOpen: () => false, isWorkspaceFile: () => false, sheetActive: () => false, docActive: () => false, siActive: () => false,
      whileNoModalWindow, dropOpensByPath, fileDropAction, mayBePicture, dropFailureReason, dropFailureMessage, DROP_TAB_LEFT, ws, flash, placePicture,
      readStamped: async () => { if (leave) ws.active = other; return { bytes: new Uint8Array(4), stamp: null }; },
      pictureMime: () => 'image/png', pointIn: () => null, host: {}, renderer: {}, placeDrawingInside: async () => false,
    });
    await drop([{ name: 'plate.png' }], { x: 0, y: 0 });
    expect(placePicture).toHaveBeenCalledTimes(1);
    leave = true;
    await drop([{ name: 'plate.png' }], { x: 0, y: 0 });
    expect(placePicture).toHaveBeenCalledTimes(1);
    expect(flash).toHaveBeenCalledWith(expect.stringMatching(/plate\.png: another tab came to the front/), 8000);
  });
});

describe('Round-Trip Check on a workbook', () => {
  it('compares what the file holds, not the undo history or counters', () => {
    const make = () => { const b = new Workbook(['Sheet1']); b.build(() => b.sheet.setInput(0, 0, '=1+1')); return b; };
    const edited = make(), back = make();
    edited.edit('Type', () => edited.sheet.setInput(1, 0, '5'));
    edited.undo();
    expect(compareWorkbooks(edited, back)).toEqual([]);
    edited.edit('Type', () => edited.sheet.setInput(1, 0, '5'));
    expect(compareWorkbooks(edited, back).every((d) => d.field?.startsWith('sheets[0]'))).toBe(true);
    expect(compareWorkbooks(edited, back)).not.toEqual([]);
  });
});

describe('Import Structures ▸ a correction that couldn’t be shown', () => {
  it('leaves no earlier reading to tick and place', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData: () => {} } as never);
    vi.stubGlobal('ImageData', class {});
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    const doc = new Doc();
    doc.edit('t', () => { doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(14, 8).id); });
    const good = { doc, smiles: 'CC', problems: [] } as unknown as Checked;
    let check = 0;
    openReview({
      title: 'Import', note: '', found: [{ pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) }, where: 'Page 1' }] as never,
      read: async () => ({ kind: 'smiles', smiles: 'CC' }) as unknown as ReadResult,
      typed: (smiles) => ({ kind: 'smiles', smiles }) as unknown as ReadResult,
      // (the correction's structure can't be drawn)
      check: async () => (check++ ? { smiles: 'CCO', problems: [], get doc(): Doc { throw new Error('no picture'); } } as unknown as Checked : good),
      tickDoubtful: true, place: () => {},
    });
    const tick = document.querySelector<HTMLInputElement>('.import-row input[type="checkbox"]')!;
    const box = document.querySelector<HTMLInputElement>('.import-smiles')!;
    await vi.waitFor(() => expect(tick.checked).toBe(true));
    box.value = 'CCO';
    box.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(document.querySelector('.import-notes')!.textContent).toContain('no picture'));
    expect([tick.checked, tick.disabled]).toEqual([false, true]);
  });
});

// ---- tests only: what already worked, not covered before (coordinators #1307)

describe('covered now', () => {
  it('a tag with a comma and quotes comes back whole through an SD file', () => {
    const molfile = '\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';
    const c = { label: 'A-1', name: 'methane', synonyms: [], cas: '', smiles: 'C', formula: 'CH4', mw: 16.04, tags: ['shelf "B", top', 'gas'], notes: '', molfile } as unknown as Parameters<typeof compoundSdf>[0];
    expect(JSON.stringify(parseSdf(compoundSdf(c)))).toContain(JSON.stringify('"shelf ""B"", top", gas').slice(1, -1));
  });

  it('a web SI recovery copy that can’t be read is passed over, kept, and the others open', async () => {
    const store = memoryStore(() => 1);
    for (const id of ['bad', 'good']) await store.put(`si-recovery/${id}/project.chemsi`, new Uint8Array([1, 2, 3]));
    const reads: KeepStore = { ...store, list: store.list.bind(store), get: async (p: string) => { if (p.includes('/bad/')) throw new Error('unreadable'); return store.get(p); } } as KeepStore;
    const openSiWeb = vi.fn();
    const recover = fromMain<() => Promise<void>>('async function recoverSiWeb(', 'recoverSiWeb', {
      isTauri: () => false, keepPrefs: { recoveryMinutes: 1 }, siWebKept: async () => reads, getText,
      heldRecoveries: async () => new Set(), ws: { tabs: [] }, askChoice: async () => 'open', openSiWeb,
    });
    await recover();
    expect(openSiWeb).toHaveBeenCalledTimes(1);
    expect(openSiWeb.mock.calls[0][5]).toBe('good');
    expect(await store.get('si-recovery/bad/project.chemsi')).not.toBeNull();
  });
});
