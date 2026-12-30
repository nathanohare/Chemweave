// @vitest-environment jsdom
//
// What the outside reviews found in earlier fixes (coordinators #2907 and #2908). Structures are made-up skeletons, so no source is needed
// for them; other values are made up and only read back, or have their source beside them.
import { beforeAll, describe, expect, it, vi } from 'vitest';
const saved = vi.hoisted(() => ({ asked: 0, written: [] as [string, number][] }));
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
vi.mock('../src/io/save-copy', () => ({ saveCopy: async (name: string, _: unknown, write: (t: unknown) => Promise<unknown>) => { saved.asked++; return write({ name, ref: {} }); } }));
vi.mock('../src/io/files', async (real) => ({ ...await real<object>(), writeFile: async (_: unknown, name: string, bytes: Uint8Array) => { saved.written.push([name, bytes.length]); }, showError: async () => {} }));
import { countElectrons } from '../src/chem/electrons';
import { bondHapto } from '../src/chem/hapto';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { anotherDensity, readVaporPressure } from '../src/chem/source-values';
import { buildSteps, planOf } from '../src/morph/clip';
import { resolve, summary } from '../src/morph/mapping';
import { sceneOf } from '../src/morph/scene';
import { bondChanges } from '../src/morph/scheme-clip';
import { Doc, type Arrow, type Atom } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { askEnergy } from '../src/ui/energy-dialog';

beforeAll(() => {
  const proto = HTMLDialogElement.prototype as unknown as { showModal?: () => void };
  proto.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
});
const seconds = (f: () => void): number => { const t = performance.now(); f(); return (performance.now() - t) / 1000; };

describe('saving frames from Animate Reaction', () => {
  /** The window with a clip of three frames `w` × `h`, whose pictures have `size` bytes (null: none can be made). */
  const windowOf = (w: number, h: number, size: (i: number) => number | null = () => 4) => {
    const said: string[] = [], proto = AnimateDialog.prototype as unknown as Record<string, unknown>;
    let at = 0;
    const canvas = { toBlob: (ok: (b: unknown) => void) => { const n = size(at); ok(n === null ? null : { size: n, arrayBuffer: async () => new ArrayBuffer(4) }); } };
    const clip = { length: 3, rate: 25, seconds: 0.12, box: { x1: 0, y1: 0, x2: w, y2: h }, size: () => ({ w, h }), draw: () => {} };
    const fake = {
      hooks: { name: () => 'scheme.cdxml', flash: (t: string) => { said.push(t); } }, d: {} as object | null, clip, timing: { width: w, fps: 25, loopGif: true }, pause: () => {}, makeClip: () => clip,
      say: (t: string) => { said.push(t); }, canMake: proto.canMake, write: proto.write, sayer: proto.sayer, canDraw: proto.canDraw,
      frames: () => (proto.frames as () => object | null).call(fake) && { n: 3, w, h, at: (i: number) => { at = i; return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h, canvas }; } },
    };
    saved.asked = 0; saved.written = [];
    const run = (what: 'saveGif' | 'savePngs') => (proto[what] as () => Promise<void>).call(fake);
    return { said, fake, run };
  };
  const drawable = () => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
  it('refuses a size too large before a file is asked for', async () => {
    drawable();
    for (const what of ['saveGif', 'savePngs'] as const) {
      const { said, run } = windowOf(2600, 26_000);
      await run(what);
      expect([what, saved.asked, said.length]).toEqual([what, 0, 1]);
    }
  });
  it('writes the file that was chosen, even when the window is closed meanwhile', async () => {
    drawable();
    const { fake, run } = windowOf(8, 8, (i) => { if (i === 1) fake.d = null; return 4; });
    await run('savePngs');
    expect([saved.asked, saved.written.length]).toEqual([1, 1]);
  });
  it('says so when a frame can’t be drawn after the file was chosen, and asks for none when the first can’t', async () => {
    drawable();
    for (const what of ['saveGif', 'savePngs'] as const) for (const bad of [0, 1]) {
      const { fake, said, run } = windowOf(8, 8), frames = fake.frames as () => { at: (i: number) => object };
      fake.frames = (() => { const f = frames(); return { ...f, at: (i: number) => { if (i === bad) throw new Error('no memory'); return f.at(i); } }; }) as never;
      await run(what);
      expect([what, bad, saved.asked, saved.written.length, said[said.length - 1].includes('not')]).toEqual([what, bad, bad, 0, true]);
    }
  });
  it('writes the frames that fit in one zip file, and says how many', async () => {
    drawable();
    const { said, run } = windowOf(8, 8, (i) => (i === 2 ? 2 ** 40 : 4));
    await run('savePngs');
    expect(saved.written).toHaveLength(1);
    expect(said[said.length - 1]).toContain('first 2 of 3 frames');
  });
  it('asks for no file when no frame can be made', async () => {
    drawable();
    const { said, run } = windowOf(8, 8, () => null);
    await run('savePngs');
    expect([saved.asked, said.length]).toEqual([0, 1]);
  });
});

describe('Animate Reaction', () => {
  const none = { getContext: () => null } as unknown as HTMLCanvasElement;
  const measured = (f: () => void) => () => withMeasure((t, s) => arialWidth(t, s), f);
  const drawn = (f: (d: Doc) => void) => { const d = new Doc(); d.bulk(() => { f(d); d.addArrow({ tail: { x: 800, y: 260 }, head: { x: 1150, y: 260 }, kind: 'reaction' } as never); }); return d; };
  /** A row of atoms bonded one to the next. */
  const chain = (d: Doc, n: number, at: (i: number) => [number, number], order: (i: number) => 1 | 2 = () => 1): number[] => {
    const ids: number[] = [];
    for (let i = 0; i < n; i++) { ids.push(d.addAtom(...at(i), 6).id); if (i) d.addBond(ids[i - 1], ids[i], order(i)); }
    return ids;
  };
  const row = (x0: number) => (i: number): [number, number] => [x0 + (i % 60) * 12.5, Math.floor(i / 60) * 40 + (i % 2) * 7];
  it('pairs two chains of 6,000 atoms joined by an equivalency sign', measured(() => {
    const d = new Doc();
    let a: number[] = [], b: number[] = [];
    d.bulk(() => { a = chain(d, 6000, row(0)); b = chain(d, 6000, row(1200)); });
    const r = new Renderer(none, none), A = sceneOf(d, a, r), B = sceneOf(d, b, r);
    let map = new Map<string, string>();
    expect(seconds(() => { map = resolve({}, A, B, true).nmap; })).toBeLessThan(20);
    expect(a.every((id, i) => map.get(String(id)) === String(b[i]))).toBe(true);
  }), 120_000);
  it('colors no bond of structures too large to be paired', measured(() => {
    const d = drawn((x) => { chain(x, 1001, row(0), (i) => (i === 1000 ? 2 : 1)); chain(x, 1001, row(1200)); });
    const [step] = buildSteps(d, planOf(d), new Renderer(none, none));
    const { breaking, forming } = bondChanges(step);
    expect([breaking.length, forming.length]).toEqual([0, 0]);
    // (nor in the pairing window)
    const all = summary(step.A, step.B, step.map);
    expect([all.breaking.length, all.forming.length]).toEqual([0, 0]);
  }), 120_000);
});

describe('energies pasted in the last row of the table', () => {
  it('are not joined into one number', async () => {
    void askEnergy({
      quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
      paths: [{ name: 'R1', color: '#000000', points: Array.from({ length: 500 }, (_, i) => ({ label: `S${i}`, g: i })) }],
    } as never, { w: 300, h: 180 });
    await new Promise((r) => setTimeout(r));
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => '1\n234' } });
    [...d.querySelectorAll('.energy-table tbody tr [data-g]')].pop()!.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(d.querySelector('.energy-import-note')!.textContent).toContain('Only the first 1 of the 2 lines');
    expect([...d.querySelectorAll<HTMLInputElement>('.energy-table tbody tr [data-g]')].pop()!.value).toBe('1');
  }, 60_000);
});

describe('the electron count of a Fischer carbene', () => {
  // (Cr(CO)5[C(OCH3)C6H5] is Cr(0) with 18 electrons: Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., ch. 13.6.2, table 13.7)
  const drawn = (label: string | undefined, ...groups: string[]) => {
    const d = new Doc();
    const cr = d.edit('x', () => {
      const at = (x: number, y: number, z: number, label?: string) => d.addAtom(x, y, z, label ? { label } : {}).id, m = at(0, 0, 24);
      for (let i = 0; i < 5; i++) d.addBond(m, at(-20, i * 10, 6, 'CO'), 1);
      const c = at(20, 0, 6, label);
      d.addBond(m, c, 2);
      groups.forEach((g, i) => d.addBond(c, at(30, 15 - 30 * i, g === 'OMe' ? 8 : 6, g), 1));
      return m;
    });
    const c = countElectrons(d, cr)[0];
    return [c.oxidation, c.electrons];
  };
  it('with a carbon that is part label, part drawn', () => {
    for (const [label, ...groups] of [[undefined, 'OMe', 'Ph'], ['CMe', 'OMe'], ['C(Me)', 'OMe'], ['C(Ph)', 'OMe'], ['C(OMe)', 'Ph'], ['C', 'OMe', 'Ph']] as [string | undefined, ...string[]][]) expect([label, drawn(label, ...groups)]).toEqual([label, [0, 18]]);
  });
  it('is not given to one with no O, N or S on it', () => {
    for (const [label, ...groups] of [['CMe', 'Ph'], ['C(Ph)', 'Me'], ['CH', 'Ph']] as [string, ...string[]][]) expect([label, drawn(label, ...groups)]).toEqual([label, [2, 18]]);
  });
});

describe('a vapor pressure’s range that starts with a bare power of ten', () => {
  it.each([
    ['10^2 to 3e2 Pa', 100, 300], ['10^2 to 500 Pa', 100, 500], ['10^2 to 300 Pa', 100, 300], ['10^2 - 3e2 Pa', 100, 300],
    ['10^-7 to 1e-6 mm Hg', 1e-7, 1e-6], ['10^-7 to 3e-7 mm Hg', 1e-7, 3e-7], ['10^-7 - 3e-6 mm Hg', 1e-7, 3e-6], ['10^-3 - 0.01 mm Hg', 1e-3, 0.01], ['10-7 - 1e-6 mm Hg', 1e-7, 1e-6],
  ])('%s', (text, low, v) => { const r = readVaporPressure(text)!; expect([r?.low, r?.v]).toEqual([low, v]); });
  it('leaves a plain range as it was', () => {
    for (const [text, low, v] of [['10 - 12 mm Hg', 10, 12], ['10 to 12 mm Hg', 10, 12], ['8 - 10 mm Hg', 8, 10], ['10-12 to 0.5 mm Hg', 0.5, 0.5]] as [string, number, number][]) { const r = readVaporPressure(text)!; expect([text, r?.low, r?.v]).toEqual([text, low, v]); }
  });
});

describe('two densities of a source in g/cu cm', () => {
  it('are a solution’s where each has a temperature of its own', () => {
    for (const u of ['g/cu cm', 'g/cu. cm', 'g/cm3', 'g/mL']) expect([u, anotherDensity(` ${u} at 20 °C and 1.10 ${u} at 40 °C for 30% H2O2`)]).toEqual([u, true]);
  });
});

const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
describe('Draw Next Intermediate', () => {
  /** Hydroxide on one end of an alkene that a palladium holds, by its middle or by a line to each end, and an arrow from the double bond into the gap between the other end and the metal. */
  const product = (hapto: boolean, sameEnd = false) => {
    const doc = new Doc();
    const [o, a, b, m, cc] = doc.edit('Draw', () => {
      const ids = [doc.addAtom(80, 100, 8, { charge: -1 } as Partial<Atom>).id, doc.addAtom(100, 100, 6).id, doc.addAtom(100, 114, 6).id, doc.addAtom(130, 107, 46).id];
      const bond = doc.addBond(ids[1], ids[2], 2).id;
      if (hapto) bondHapto(doc, ids[3], [ids[1], ids[2]]);
      else for (const id of [ids[1], ids[2]]) doc.addBond(id, ids[3]);
      return [...ids, bond];
    });
    doc.edit('Arrows', () => {
      for (const [from, to] of [[{ kind: 'atom', id: o }, { kind: 'atom', id: a }], [{ kind: 'bond', id: cc }, { kind: 'gap', a1: sameEnd ? a : b, a2: m }]] as [PushEnd, PushEnd][]) {
        const p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: true })!;
        doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) });
      }
    });
    const reading = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())), out = productDrawing(doc, reading) ?? new Doc();
    return [reading.issues.filter((x) => x.level === 'error').length, [...out.atoms.values()].filter((x) => x.multi).length, out.bondBetween(b, m)?.order, out.bondBetween(a, m)?.order, out.bondBetween(a, b)?.order, out.bondBetween(o, a)?.order];
  };
  it('lets go of the bond to an alkene’s middle where its π bond goes into the gap beside the metal', () => {
    expect(product(true)).toEqual([0, 0, 1, undefined, 1, 1]);
  });
  it('and of a line to each of its carbons', () => {
    expect(product(false)).toEqual([0, 0, 1, undefined, 1, 1]);
  });
  it('still says that the carbon is over its octet when both arrows go to it', () => {
    for (const hapto of [true, false]) expect([hapto, product(hapto, true)[0]]).toEqual([hapto, 1]);
  });
});
