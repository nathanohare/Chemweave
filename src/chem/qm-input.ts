// The 3-D Model window's top tier: input files for a quantum-chemistry program, so a conformer
// from the search (or refined by the 3-D engine) goes straight into a DFT calculation. Gaussian's .gjf
// (Link 0 lines, route line, title, charge and multiplicity, Cartesian coordinates, blank line)
// and ORCA's .inp ("!" keyword line, %pal and %maxcore blocks, "* xyz charge mult" … "*"),
// written from each program's published input description.

import { SYMBOLS } from './elements';
import { isotopesOf, nuclideMass } from './analysis';
import { isotopeMassOf } from '../si/isotope-masses';
import type { Model3d } from './model3d-build';

export type QmProgram = 'gaussian' | 'orca';

export interface QmOptions {
  program: QmProgram;
  /** Method and basis set, as the program writes them (B3LYP/def2SVP, or "B3LYP D3BJ def2-SVP" for ORCA). */
  method: string;
  /** opt, opt freq, sp (single point), freq. */
  job: 'opt freq' | 'opt' | 'sp' | 'freq';
  /** Implicit solvent name ("" for the gas phase): SMD in Gaussian and ORCA. */
  solvent: string;
  charge: number;
  multiplicity: number;
  /** Processor cores and memory (GB). */
  cores: number;
  memory: number;
  title: string;
}

/** The methods offered (each program's spelling), most used first. */
export const QM_METHODS: Record<QmProgram, string[]> = {
  gaussian: ['B3LYP/6-31G(d) EmpiricalDispersion=GD3BJ', 'B3LYP/def2SVP EmpiricalDispersion=GD3BJ', 'M062X/def2TZVP', 'wB97XD/def2TZVP', 'PBE1PBE/def2SVP EmpiricalDispersion=GD3BJ', 'B3LYP/SDD EmpiricalDispersion=GD3BJ'],
  orca: ['B3LYP D3BJ def2-SVP', 'r2SCAN-3c', 'B97-3c', 'M062X def2-TZVP', 'wB97X-D3 def2-TZVP', 'PBE0 D3BJ def2-TZVP'],
};

/**
 * Gaussian's basis sets offered here that stop before some elements: 6-31G and 6-311G are for H to Kr, the Def2
 * sets for H to La and Hf to Rn, cc-pVDZ and its like for H to Ar and Ca to Kr, SDD for all but Fr and Ra
 * (https://gaussian.com/basissets/, "Basis Set" table, "Applies to"). Gaussian stops
 * at the start on an atom outside. (ORCA's def2 sets go from H to Rn.)
 */
const GAUSSIAN_BASIS: [RegExp, string, (z: number) => boolean][] = [
  [/\/6-31{1,2}\+{0,2}G/i, '6-31G and 6-311G', (z) => z <= 36],
  [/\/def2/i, 'def2', (z) => z <= 57 || (z >= 72 && z <= 86)],
  [/\/(?:aug-)?cc-pV/i, 'cc-pV', (z) => z <= 36 && z !== 19],
];

/** Which basis set of a method has nothing for which of the model's elements, or null. */
export function basisGap(m: Model3d, program: QmProgram, method: string): { basis: string; elements: string[] } | null {
  const row = program === 'gaussian' ? GAUSSIAN_BASIS.find(([name]) => name.test(method)) : undefined;
  if (!row) return null;
  const elements = [...new Set(m.atoms.filter((a) => !row[2](a.z)).map((a) => SYMBOLS[a.z]))];
  return elements.length ? { basis: row[1], elements } : null;
}

/** The program's usual method: the first offered whose basis set has all the model's elements. */
export const usualMethod = (program: QmProgram, m?: Model3d): string => QM_METHODS[program].find((x) => !m || !basisGap(m, program, x)) ?? QM_METHODS[program][0];

/** The method to offer for a model: the one remembered, unless it is one of the listed ones and lacks a basis set for an element here. */
export const offeredMethod = (program: QmProgram, m: Model3d, remembered?: string): string =>
  (!remembered || (QM_METHODS[program].includes(remembered) && basisGap(m, program, remembered)) ? usualMethod(program, m) : remembered);

/** An ORCA auxiliary basis set (ORCA manual, "Basis Sets", auxiliary basis sets: name/J, /JK, /C). */
const ORCA_AUX = /^[\w()+*,-]+\/(?:J|JK|C)$/i;
/**
 * ORCA's semiempirical methods spelled with a slash, which are no Gaussian method/basis. The ORCA 6.1 manual,
 * "Semiempirical Methods" (https://www.faccts.de/docs/orca/6.1/manual/), lists the simple keywords AM1, PM3,
 * MNDO, ZINDO/1, ZINDO/2, ZINDO/S, ZNDDO/1 and ZNDDO/2 (INDO/S is not one).
 */
const ORCA_SLASH_METHOD = /^(?:ZINDO\/[12S]|ZNDDO\/[12])$/i;

/**
 * The method to write for a program: the one typed, unless it is spelled for the other program
 * (ORCA's "B3LYP D3BJ def2-SVP" in a Gaussian input, Gaussian's "B3LYP/def2SVP" in an ORCA one),
 * when the program's usual one stands in; empty means the usual one.
 */
export function methodFor(program: QmProgram, typed: string, model?: Model3d): string {
  const m = typed.trim(), usual = usualMethod(program, model);
  if (!m) return usual;
  // ORCA's own words with a slash are auxiliary basis sets (def2/J, def2/JK, def2-TZVP/C): only a
  // method/basis word of Gaussian's spelling (B3LYP/6-31G(d)) makes it Gaussian's
  const gaussianSlash = m.split(/\s+/).some((w) => w.includes('/') && !ORCA_AUX.test(w) && !ORCA_SLASH_METHOD.test(w));
  // (ORCA's keyword is ZINDO/S, and a bare ZINDO has none: the ZINDO that a ZINDO/S typed for ORCA was saved as in the Gaussian box, Gaussian's keyword for that method, means ZINDO/S, so it is written back as that)
  if (program === 'orca') return gaussianSlash ? usual : m.replace(/(^|\s)ZINDO(?=\s|$)/gi, '$1ZINDO/S');
  // Gaussian writes method/basis; ORCA's spellings (the listed ones, D3BJ, def2-…, the -3c methods,
  // an auxiliary basis set such as def2/J and the RI keywords RIJCOSX, RIJK and AutoAux) have no
  // slash but in the auxiliary basis set, which is no Gaussian method/basis
  // (Gaussian's own keyword for the ZINDO/S method is ZIndo, which takes no basis set,
  // https://gaussian.com/zindo/; ORCA's other slash methods have none there)
  if (/^ZINDO\/S$/i.test(m)) return 'ZINDO';
  if (m.split(/\s+/).some((w) => ORCA_SLASH_METHOD.test(w))) return usual;
  const orcaWord = /\bD3BJ\b|\bdef2-|-3c\b|\bRIJCOSX\b|\bRIJK\b|\bRIJONX\b|\bAutoAux\b/i.test(m) || m.split(/\s+/).some((w) => ORCA_AUX.test(w));
  const orcaStyle = QM_METHODS.orca.some((x) => x.toLowerCase() === m.toLowerCase()) || (!gaussianSlash && orcaWord);
  return orcaStyle ? usual : m;
}

/**
 * What is wrong with a charge and multiplicity typed for a model's atoms, or null: the electron count
 * (the atoms' atomic numbers less the charge) must be above 0 and have the parity the multiplicity needs (an even
 * number of electrons takes an odd multiplicity, an odd number an even one), and the multiplicity
 * can be at most one more than the electrons (every one unpaired). Gaussian and ORCA stop at the start
 * on an input that breaks either.
 */
export function chargeProblem(m: Model3d, charge: number, multiplicity: number): string | null {
  const electrons = m.atoms.reduce((s, a) => s + a.z, 0) - charge;
  // (negative numbers with a real minus sign, and "electron" in the singular for 1, as the UI style guide asks)
  const num = (v: number) => (v < 0 ? `\u2212${-v}` : String(v));
  const count = (v: number) => `${num(v)} electron${v === 1 ? '' : 's'}`;
  if (electrons <= 0) return `A charge of ${num(charge)} leaves ${count(electrons)}.`;
  if (multiplicity - 1 > electrons) return `A multiplicity of ${multiplicity} needs ${multiplicity - 1} unpaired electrons, and there ${electrons === 1 ? 'is only 1 electron' : `are only ${electrons} electrons`}.`;
  if ((multiplicity - 1) % 2 !== electrons % 2) return `A charge of ${num(charge)} leaves ${count(electrons)}, which cannot have a multiplicity of ${multiplicity}: use ${electrons % 2 ? 'an even' : 'an odd'} multiplicity.`;
  return null;
}

/**
 * The multiplicity typed in the Gaussian/ORCA Input window, or why it can't be written: a whole
 * number, 1 or more, written in digits ("2", "+2"; not "1.4", "1e0" or "two"). Left empty, the model's own.
 */
export function qmMultiplicity(m: Model3d, typed: string): { multiplicity: number } | { error: string } {
  const t = typed.trim();
  if (!t) return { multiplicity: chargeAndMultiplicity(m).multiplicity };
  if (!/^\+?\d+$/.test(t) || Number(t) < 1) return { error: 'The multiplicity is a whole number, 1 or more: 1 for a closed shell, 2 for a radical, 3 for a triplet.' };
  return { multiplicity: Number(t) };
}

/**
 * The charge typed in the Gaussian/ORCA Input window, or why it can't be written: a whole number, with a sign if negative or
 * positive ("0", "-1", "−1", "+2"; not "1.4" or "abc"), not rounded to one. Left empty, the model's own.
 */
export function qmCharge(m: Model3d, typed: string): { charge: number } | { error: string } {
  const t = typed.trim().replace(/\u2212/g, '-');
  if (!t) return { charge: chargeAndMultiplicity(m).charge };
  if (!/^[+-]?\d+$/.test(t)) return { error: 'The charge is a whole number: 0 for neutral, 1 for a cation, \u22121 for an anion.' };
  return { charge: Number(t) };
}

/** The lowest multiplicity (2S+1) for a model's atoms: 1 for an even number of electrons, 2 for an odd one. */
export function lowestMultiplicity(m: Model3d): number {
  const electrons = m.atoms.reduce((s, a) => s + a.z - a.charge, 0);
  return electrons % 2 ? 2 : 1;
}

/**
 * Total charge and multiplicity (2S+1) for a model's atoms: the one the model was refined at (a
 * triplet keeps 3, so the QM input made from it starts there), else
 * the lowest for the electron count (lowestMultiplicity).
 */
export function chargeAndMultiplicity(m: Model3d): { charge: number; multiplicity: number } {
  const charge = m.atoms.reduce((s, a) => s + a.charge, 0);
  const electrons = m.atoms.reduce((s, a) => s + a.z, 0) - charge;
  const lowest = lowestMultiplicity(m);
  // (a kept one that can't be for these atoms, of the wrong parity or more unpaired electrons than there are, isn't used)
  const kept = m.multiplicity;
  const ok = kept !== undefined && Number.isInteger(kept) && kept >= lowest && (kept - lowest) % 2 === 0 && kept - 1 <= electrons;
  return { charge, multiplicity: ok ? kept : lowest };
}

/**
 * The conformer's atoms as "El  x  y  z" lines (Å), in a right-handed frame (OpenChemLib's y and z
 * turned back). An atom labeled with an isotope is written the way each program takes it: Gaussian's
 * "C(Iso=13)" (Gaussian 16 manual, Molecule Specification, Iso), ORCA's "M = 13.0033548" after the
 * coordinates, the nuclide's mass in u (ORCA 6.1 manual, 2.2.3 Special definitions); a plain XYZ
 * file has no way to say it, so its lines are plain.
 */
export function cartesianLines(m: Model3d, conf: number, program: 'gaussian' | 'orca' | 'xyz' = 'xyz'): string[] {
  const xyz = m.conformers[conf].xyz;
  const f = (v: number) => (Math.abs(v) < 5e-7 ? 0 : v).toFixed(6).padStart(12);
  return m.atoms.map((a, i) => {
    const el = SYMBOLS[a.z] || 'X';
    // (a natural isotope goes to Gaussian by its mass number, which it looks up itself; a
    // radionuclide, 14C or 36Cl, by its mass, as its table may not hold it, since Gaussian uses
    // integers as mass numbers and other values as the mass (Gaussian 16 manual, Molecule
    // Specification, Iso); a radionuclide outside nuclideMass's list takes its mass from the full
    // table of nuclide masses. One in neither table is written plain in both programs, so the two
    // files agree, and qmUnwrittenIsotopes names it)
    const u = isotopeMass(a.mass, el);
    const iso = u === undefined ? undefined : isotopesOf(`[${a.mass}${el}]`) ? String(a.mass) : String(u);
    const name = program === 'gaussian' && iso !== undefined ? `${el}(Iso=${iso})` : el;
    const line = `${name.padEnd(2)} ${f(xyz[3 * i])} ${f(-xyz[3 * i + 1])} ${f(-xyz[3 * i + 2])}`;
    return program === 'orca' && u !== undefined ? `${line} M = ${u}` : line;
  });
}

/** The mass (u) a QM input gives an atom labeled with mass number `a`, or undefined when it has none (no label, or a nuclide in neither table). */
function isotopeMass(a: number | undefined, el: string): number | undefined {
  if (!a) return undefined;
  return nuclideMass(`[${a}${el}]`) ?? isotopeMassOf(el, a) ?? undefined;
}

/** The isotope labels, as "36Cl", that a Gaussian or ORCA input can't carry, so they are written as plain atoms. */
export function qmUnwrittenIsotopes(m: Model3d): string[] {
  const out = new Set<string>();
  for (const a of m.atoms) {
    const el = SYMBOLS[a.z] || 'X';
    if (a.mass && isotopeMass(a.mass, el) === undefined) out.add(`${a.mass}${el}`);
  }
  return [...out];
}

/** An XYZ file of the conformer (atom count, a comment line, then the atoms). */
export function xyzFile(m: Model3d, conf: number, comment = ''): string {
  return `${m.atoms.length}\n${comment.replace(/\s+/g, ' ').slice(0, 200)}\n${cartesianLines(m, conf).join('\n')}\n`;
}

/**
 * Short solvent names that ORCA takes (ORCA 6.0 manual, "Implicit Solvation Models", the table of
 * solvents) and Gaussian's own list doesn't have, with the name it does (https://gaussian.com/scrf/, Solvents).
 */
const GAUSSIAN_SOLVENTS: Record<string, string> = {
  dmf: 'n,n-DiMethylFormamide', dimethylformamide: 'n,n-DiMethylFormamide', dimethylacetamide: 'n,n-DiMethylAcetamide',
  dmso: 'DiMethylSulfoxide', thf: 'TetraHydroFuran', dcm: 'Dichloromethane', ch2cl2: 'Dichloromethane', chcl3: 'Chloroform',
  ccl4: 'CarbonTetraChloride', cs2: 'CarbonDiSulfide', mecn: 'Acetonitrile', ch3cn: 'Acetonitrile', meno2: 'NitroMethane', phno2: 'NitroBenzene',
  h2o: 'Water', dioxane: '1,4-Dioxane', ethylacetate: 'EthylEthanoate', isopropanol: '2-Propanol',
  ether: 'DiethylEther', et2o: 'DiethylEther', hexane: 'n-Hexane', pentane: 'n-Pentane', octanol: 'n-Octanol',
  trifluorotoluene: 'a,a,a-TriFluoroToluene', benzotrifluoride: 'a,a,a-TriFluoroToluene', phcf3: 'a,a,a-TriFluoroToluene',
};

/** The solvent as Gaussian spells it: a short name of ORCA's is written out, any other name is as typed. */
export function gaussianSolvent(typed: string): string {
  const t = typed.trim(), key = t.toLowerCase();
  return Object.hasOwn(GAUSSIAN_SOLVENTS, key) ? GAUSSIAN_SOLVENTS[key] : t;
}

/** A Gaussian input file (.gjf) for one conformer. */
export function gaussianInput(m: Model3d, conf: number, o: QmOptions, chk = 'conformer'): string {
  const job = o.job === 'sp' ? 'SP' : o.job === 'opt freq' ? 'Opt Freq' : o.job === 'opt' ? 'Opt' : 'Freq';
  const scrf = o.solvent ? ` SCRF=(SMD,Solvent=${gaussianSolvent(o.solvent)})` : '';
  const title = (o.title || 'Conformer').replace(/[\r\n]+/g, ' ').trim() || 'Conformer';
  return [
    `%nprocshared=${Math.max(1, Math.round(o.cores))}`,
    `%mem=${Math.max(1, Math.round(o.memory))}GB`,
    `%chk=${chk.replace(/[^\w.-]+/g, '_')}.chk`,
    `#p ${o.method.trim()} ${job}${scrf}`,
    '',
    title,
    '',
    `${o.charge} ${o.multiplicity}`,
    ...cartesianLines(m, conf, 'gaussian'),
    '',
    '',
  ].join('\n');
}

/** An ORCA input file (.inp) for one conformer. */
export function orcaInput(m: Model3d, conf: number, o: QmOptions): string {
  const job = o.job === 'sp' ? '' : o.job === 'opt freq' ? ' Opt Freq' : o.job === 'opt' ? ' Opt' : ' Freq';
  const solvent = o.solvent ? ` CPCM(${o.solvent})` : '';
  const cores = Math.max(1, Math.round(o.cores));
  // %maxcore is per core, in MB; three quarters of the memory, as ORCA's manual advises (no floor:
  // one would ask for more than the memory given when there are many cores)
  const perCore = Math.max(1, Math.floor((o.memory * 1024 * 0.75) / cores));
  const lines = [
    `# ${(o.title || 'Conformer').replace(/[\r\n]+/g, ' ').trim()}`,
    `! ${o.method.trim()}${job}${solvent}`,
    ...(o.solvent ? [`%cpcm`, `  smd true`, `  SMDsolvent "${o.solvent}"`, `end`] : []),
    ...(cores > 1 ? [`%pal nprocs ${cores} end`] : []),
    `%maxcore ${perCore}`,
    '',
    `* xyz ${o.charge} ${o.multiplicity}`,
    ...cartesianLines(m, conf, 'orca'),
    '*',
    '',
  ];
  return lines.join('\n');
}

/** The input file for the program chosen, with its file extension. */
export function qmInput(m: Model3d, conf: number, o: QmOptions, name: string): { text: string; ext: string } {
  return o.program === 'gaussian' ? { text: gaussianInput(m, conf, o, name), ext: 'gjf' } : { text: orcaInput(m, conf, o), ext: 'inp' };
}
