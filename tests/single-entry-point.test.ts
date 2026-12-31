// One way in. Some jobs have one function that must be the only way to do them, because it holds a
// guard or a rule every caller needs: a fix put in one caller of a shared job leaves the others
// broken ("Parallel path missed", the most common cause of bugs found in review). Each rule below
// names that function, the raw function it stands in for, where that may be used (the function's own
// file) and why. Outside those files, a file may not gain a raw call, and a file that loses one
// must lower its number in `known`, so the lists only shrink. To add a rule when a fix makes a new
// single way in, add an entry with the calls that are there now in `known`.
// See docs/developers.md, Rules for changes ("One way in").
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..');

export interface EntryRule {
  /** The function every caller must use. */
  use: string;
  /** The file that exports `use`. */
  home: string;
  /** The name of the function it stands in for: every use of it counts (a call, passing it on, an import under another name). */
  raw: string;
  /** Where the rule applies: path prefixes under the repository. */
  scope: string[];
  /** Files where the raw call may stay: the function's own file and the raw call's own. */
  owners: string[];
  /** Raw calls there were when the rule began, per file (they may only go down). */
  known: Record<string, number>;
  /** Why: the bugs that came from callers that went around it. */
  why: string;
}

export const RULES: EntryRule[] = [
  {
    use: 'readChemdrawObject',
    home: 'src/io/chemdraw-object.ts',
    raw: 'cdxToCdxml',
    scope: ['src/'],
    // (the others open a .cdx file or ChemDraw's own clipboard copy, not an object in an Office file)
    owners: ['src/io/cdx.ts', 'src/io/chemdraw-object.ts', 'src/workspace.ts', 'src/library/structures.ts', 'src/cli/ops.ts', 'src/io/batch-convert.ts', 'src/io/clipboard.ts', 'src/si/ms-read.ts'],
    known: {},
    why: 'what reading a ChemDraw object found (stereochemistry not kept, element lists) was said for PowerPoint files only: each reader took the drawing and dropped the notes (coordinators #1187)',
  },
  {
    use: 'isStepArrow',
    home: 'src/chem/reaction.ts',
    raw: 'isReactionArrow',
    scope: ['src/'],
    owners: ['src/chem/reaction.ts'],
    known: { 'src/chem/arrow-text.ts': 1, 'src/chem/scheme-layout.ts': 2, 'src/editor/editor.ts': 1 },
    why: 'a chart arrow is no reaction step: about a dozen callers used isReactionArrow directly and the first fix covered four (#987)',
  },
  {
    use: 'embedDrawingOf',
    home: 'src/io/picture-embed.ts',
    raw: 'extractDrawing',
    scope: ['src/'],
    owners: ['src/io/extract-drawing.ts', 'src/io/picture-embed.ts'],
    known: { 'src/io/ole-kept.ts': 1, 'src/main.ts': 3 },
    why: 'hidden items went out in PowerPoint structure pictures and the Ctrl+C metafile: a drawing reaches other programs by about ten paths, and the first fix covered the four menu exports (#1002)',
  },
  // (extractDrawing with a resonance hybrid's charge kept: the uses moved from the rule above, and no more)
  {
    use: 'embedDrawingOf',
    home: 'src/io/picture-embed.ts',
    raw: 'copiedDrawing',
    scope: ['src/'],
    owners: ['src/io/extract-drawing.ts', 'src/io/picture-embed.ts'],
    known: { 'src/editor/editor.ts': 4, 'src/io/clipboard.ts': 3, 'src/main.ts': 3 },
    why: 'hidden items went out in PowerPoint structure pictures and the Ctrl+C metafile (#1002): a copy of part of a drawing is held to the same rule by either name',
  },
  // (extractDrawing with the Single Bonds of an orbital left out of it kept: the uses moved from the rule above, and no more)
  {
    use: 'embedDrawingOf',
    home: 'src/io/picture-embed.ts',
    raw: 'drawingBeside',
    scope: ['src/'],
    owners: ['src/io/extract-drawing.ts', 'src/io/picture-embed.ts'],
    known: { 'src/io/pptx-write.ts': 3 },
    why: 'hidden items went out in PowerPoint structure pictures (#1002): a drawing for a picture is held to the same rule by any name',
  },
  {
    use: 'genericNamesOf',
    home: 'src/chem/markush.ts',
    raw: 'anyGroupNames',
    scope: ['src/'],
    owners: ['src/chem/labels.ts', 'src/chem/markush.ts'],
    known: {},
    why: 'R groups, Ar and element lists are found one way for the Analysis panel and the Stoichiometry Table; each had its own copy before (#1028, coordinators #466, #652)',
  },
  {
    use: 'kindIn',
    home: 'src/morph/kind.ts',
    raw: 'kindOf',
    // (where atoms are paired; elsewhere kindOf names other, unrelated functions)
    scope: ['src/morph/', 'src/chem/', 'src/deck/compare.ts'],
    owners: ['src/morph/kind.ts'],
    known: {},
    why: 'an atom of a drawing is read with its bonds there: a carbonyl written OC on a metal was read through its oxygen, and Map Atoms and the animation must read every atom the same way (#471)',
  },
  {
    use: 'continuesLine',
    home: 'src/text/paragraphs.ts',
    raw: 'samePara',
    scope: ['src/'],
    owners: ['src/text/paragraphs.ts'],
    known: {},
    why: 'whether a line after a line break goes in the paragraph above was decided in two places (the Word writer and the lineGroups of the RTF and OpenDocument writers), and a fix to one left the other',
  },
  {
    use: 'arcInBounds',
    home: 'src/model.ts',
    raw: 'boundSweep',
    scope: ['src/'],
    owners: ['src/model.ts', 'src/geom.ts'],
    // (arrow-path.ts: the drawn path of an arc, bounded again where the pieces are made)
    known: { 'src/arrow-path.ts': 1 },
    why: 'every way an arrow comes into a drawing must bound its sweep the same way, or the screen, hit tests and files each see a different arc: a sweep of turns upon turns hung the app (#1163, #1166)',
  },
  {
    use: 'ionCharge',
    home: 'src/chem/species.ts',
    raw: 'atomCharge',
    scope: ['src/'],
    owners: ['src/label-charge.ts', 'src/chem/species.ts'],
    known: {},
    why: "an atom's charge is read in many places, and a contracted label's group (BF4−) or a label's written charge (NMe3+) was missed by each new one: salts split or merged wrongly (#1153, #1165)",
  },
  {
    use: 'labelJoinAt',
    home: 'src/chem/labels.ts',
    raw: 'labelAtomAt',
    scope: ['src/'],
    owners: ['src/chem/labels.ts'],
    known: { 'src/chem/expand.ts': 1, 'src/chem/group-smiles.ts': 1 },
    why: 'which atom of a label a bond joins, and whether a line from a metal is a lone pair given to it, was read one way by the writer and another by the reader and the H count (#1133, #1168)',
  },
  {
    use: 'pictureSvgToShare',
    home: 'src/render/picture.ts',
    raw: 'pictureSvg',
    scope: ['src/'],
    owners: ['src/render/picture.ts'],
    // (previews in the app's own windows; png.ts makes a bitmap, which holds only what shows; office-options.ts
    // cuts the picture itself first, and says when it couldn't)
    known: { 'src/cli/png.ts': 1, 'src/io/clipboard.ts': 1, 'src/io/office-options.ts': 3, 'src/main.ts': 6, 'src/ui/format-favorites.ts': 1, 'src/ui/import-review.ts': 1 },
    why: 'an SVG given to others must have the cropped-away part of a picture cut out, not only hidden: Copy as SVG and Export did it, Word and PowerPoint pictures did not (#810, #1137)',
  },
  {
    use: 'cxLeftOutNote',
    home: 'src/chem/reaction-io.ts',
    raw: 'cxSmilesLeftOut',
    scope: ['src/'],
    owners: ['src/chem/reaction-io.ts'],
    // (Paste joins the names into its own note with the query features a molfile drops)
    known: { 'src/main.ts': 1 },
    why: 'what a pasted or typed CXSMILES loses in a drawing is said by every path that draws one: several paths (typing a SMILES, Insert ▸ Structure from Name, the Assistant) each needed its own copy of the note',
  },
];

/**
 * A raw form that is no single function: a way of writing a job that a helper does better, counted in
 * the files where it may appear. As with RULES, a file may not gain one and a file that loses one
 * must lower its number in `known`.
 */
export interface RawForm {
  /** The helper to use instead. */
  use: string;
  /** What is counted, for the message. */
  what: string;
  /** Where the form is counted: path prefixes. */
  scope: string[];
  /** Whether a node (a call, a loop) is the raw form (its own text, comments left out by the parser). */
  isRaw: (node: ts.Node, sf: ts.SourceFile) => boolean;
  /** Raw forms there were when the check began, per file (they may only go down). */
  known: Record<string, number>;
  why: string;
}

const calleeText = (c: ts.CallExpression, sf: ts.SourceFile): string => c.expression.getText(sf).replace(/\s+/g, '');

export const RAW_FORMS: RawForm[] = [
  {
    use: 'Saves (src/keep/saves.ts)',
    what: 'writeFile() outside the `write` step of a save of it',
    scope: ['src/workspace.ts'],
    isRaw: (n) => {
      if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression) || n.expression.text !== 'writeFile') return false;
      for (let p: ts.Node = n.parent; p; p = p.parent) if (ts.isPropertyAssignment(p) && p.name.getText() === 'write') return false;
      return true;
    },
    known: {},
    why: 'each way of saving had its own guards for a drive that stops answering, and each fix left the same gap in the others (coordinators #2877, #2878, #2880)',
  },
  {
    use: 'Saves (src/keep/saves.ts) for SI projects',
    what: "a call that writes a project file (writeFile(…, CHEMSI), files.pack, siPackAs, a shared session's save or sync, saveSharedTo, savePlainTo) outside the `write` step of a save of it",
    scope: ['src/main.ts'],
    isRaw: (n) => {
      if (!ts.isCallExpression(n)) return false;
      const on = ts.isPropertyAccessExpression(n.expression) ? n.expression.expression.getText() : '', name = ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : n.expression.getText();
      const isSave = on ? (name === 'pack' && /files\b|siFiles\(\)/i.test(on)) || (/^(?:save|sync)$/.test(name) && /(?:^|\.)live!?$/.test(on))
        : ['siPackAs', 'saveSharedTo', 'savePlainTo'].includes(name) || (name === 'writeFile' && n.arguments[3]?.getText() === 'CHEMSI');
      if (!isSave) return false;
      // (siPackAs is the pack of a `write` step, with a way to stop it: counted where it is called)
      for (let p: ts.Node = n.parent; p; p = p.parent) if ((ts.isPropertyAssignment(p) && p.name.getText() === 'write') || (ts.isFunctionDeclaration(p) && p.name?.text === 'siPackAs')) return false;
      return true;
    },
    known: {},
    why: 'a save of a project that goes round ws.saves can write over a newer one, or wait for a silent drive for ever (coordinators #2880)',
  },
  {
    use: 'structureMover (src/chem/move-structure.ts; repeatBracketsOf for a mover of its own)',
    what: 'doc.moveAtoms() on a whole structure, which leaves its repeat brackets behind',
    scope: ['src/'],
    isRaw: (n) => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'moveAtoms',
    // (these move everything there is, take the brackets along themselves (arrange, editor),
    // or place a structure just made, which has none: polymer.ts and expand.ts work on a unit or a ligand)
    known: {
      'src/chem/expand.ts': 1, 'src/chem/markush.ts': 1, 'src/chem/move-structure.ts': 2, 'src/chem/polymer.ts': 1, 'src/cli/figures.ts': 1,
      'src/cli/ops.ts': 2, 'src/deck/deck.ts': 1, 'src/editor/arrange.ts': 1, 'src/editor/editor.ts': 1,
      'src/model.ts': 1, 'src/si/scheme-draw.ts': 1,
    },
    why: "a repeat group is the atoms its brackets enclose: a structure moved without them is another compound (hexane drawn as CH3-[CH2]4-CH3 read as propane), and each command that moved one had to remember it (Clean Up Reaction did; Arrange Scheme, a fitted arrow, Align and a paste moved clear didn't)",
  },
  {
    use: 'structureMover (src/chem/move-structure.ts), or relaidWithBrackets (src/chem/bracket-refit.ts) for a new layout',
    what: 'doc.updateAtom(id, { x, y }) in a loop: atoms moved one by one, which leaves their repeat brackets behind',
    scope: ['src/'],
    // (only places written out in the call: ones worked out before, updateAtom(id, p), or spread in, ...at(a), can't be told from other changes)
    isRaw: (n) => {
      if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression) || n.expression.name.text !== 'updateAtom') return false;
      const to = n.arguments[1];
      if (!to || !ts.isObjectLiteralExpression(to) || !to.properties.some((p) => p.name?.getText() === 'x')) return false;
      for (let p: ts.Node = n.parent; p; p = p.parent) {
        if (ts.isIterationStatement(p, false)) return true;
        if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && p.expression.name.text === 'forEach') return true;
        if (ts.isFunctionDeclaration(p) || ts.isMethodDeclaration(p)) return false;
      }
      return false;
    },
    // (when the check began. These take the brackets along: arrange, editor, drawing-styles. The rest move everything, a structure
    // just made, or an atom or group within a structure; some of those may leave brackets behind)
    known: {
      'src/chem/chemgeom.ts': 1, 'src/chem/markush.ts': 1, 'src/chem/place3d.ts': 1, 'src/chem/push-electrons.ts': 6, 'src/chem/ring-views.ts': 1, 'src/chem/templates.ts': 1,
      'src/design/torsion.ts': 1, 'src/drawing-styles.ts': 1, 'src/editor/arrange.ts': 1, 'src/editor/editor.ts': 1, 'src/editor/perspective.ts': 1, 'src/model.ts': 1, 'src/recognise/editable.ts': 1,
    },
    why: 'Clean Up Structure and the drawing style moved atoms this way and left the brackets: CH3-[CH2]4-CH3 became propane',
  },
  {
    use: 'drawnAtomIds (src/editor/frames.ts)',
    what: 'doc.atoms.keys(), .values(), .entries(), .forEach() or for…of doc.atoms taken as "every structure"',
    scope: ['src/main.ts'],
    isRaw: (n, sf) => (ts.isCallExpression(n) && /^(this\.)?doc\.atoms\.(keys|values|entries|forEach)$/.test(calleeText(n, sf)))
      || (ts.isForOfStatement(n) && /^(this\.)?doc\.atoms$/.test(n.expression.getText(sf).replace(/\s+/g, ''))),
    known: { 'src/main.ts': 3 },
    why: "a command with nothing picked works on what is drawn: every atom took in a hidden figure's and a hidden PowerPoint object's (#1154, #1165)",
  },
  {
    use: 'ionCharge (src/chem/species.ts) for each atom',
    what: "a sum of atoms' .charge (a reduce or a += over atoms)",
    scope: ['src/'],
    isRaw: (n, sf) => {
      if (/^src\/(chem\/species|label-charge)\.ts$/.test(sf.fileName)) return false;
      // xs.reduce((q, a) => q + (a.charge ?? 0), 0), or q += a.charge in a loop
      if (ts.isCallExpression(n) && /\.reduce$/.test(calleeText(n, sf))) {
        const cb = n.arguments[0];
        return !!cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) && /[+-]\s*\(?\s*\w+(?:\??\.atom)?\??\.charge\b/.test(cb.body.getText(sf));
      }
      return ts.isBinaryExpression(n) && (n.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken || n.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken)
        && /^\(?\w+(?:\??\.atom)?\??\.charge\b/.test(n.right.getText(sf).trim());
    },
    // (when the check began; some sum a label's or a file's own atoms, which a review may clear)
    known: { 'src/chem/balance.ts': 2, 'src/chem/group-formula.ts': 1, 'src/chem/labels.ts': 1, 'src/chem/qm-input.ts': 2, 'src/chem/warnings.ts': 1, 'src/io/cdxml.ts': 1, 'src/io/chem-formats.ts': 5, 'src/si/si-import-structures.ts': 1, 'src/ui/analysis-panel.ts': 1 },
    why: "a fragment's charge summed atom by atom misses a contracted label's group (BF4−) and a label's written charge (NMe3+): salts split or merged wrongly (#1153, #1165)",
  },
  {
    use: 'writeDocx with a warn sink (src/io/docx-write.ts)',
    what: 'writeDocx called without a warn function in its second argument',
    scope: ['src/'],
    // (a warn that is no function, warn: undefined, is none)
    isRaw: (n, sf) => ts.isCallExpression(n) && /(^|\.)writeDocx$/.test(calleeText(n, sf))
      && (!/\bwarn\b/.test(n.arguments[1]?.getText(sf) ?? '') || /\bwarn\s*:\s*(undefined|null|void 0)\b/.test(n.arguments[1]?.getText(sf) ?? '')),
    // (main.ts: the debugging hook window.__app.docxBytes)
    known: { 'src/main.ts': 1 },
    why: 'what Word export leaves out (notes, comments it cannot write) must reach the person: a call without a warn sink drops it silently (#1158)',
  },
  {
    use: 'withoutBom (src/text/bom.ts)',
    what: "a byte order mark stripped by hand (text.charCodeAt(0) === 0xfeff, or .replace(/^\\uFEFF/, ''))",
    scope: ['src/'],
    isRaw: (n, sf) => {
      if (sf.fileName === 'src/text/bom.ts') return false;
      const isBom = (e: ts.Node) => (ts.isStringLiteral(e) && e.text === '\uFEFF') || /^0x(feff|FEFF)$|^65279$/.test(e.getText(sf).trim());
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
        const name = n.expression.name.text, a = n.arguments[0];
        // .replace(/^\uFEFF/, ''), .startsWith('\uFEFF')
        if (name === 'replace') return !!a && ts.isRegularExpressionLiteral(a) && /^\/\^(\\u(feff|FEFF)|\uFEFF)\//.test(a.text);
        if (name === 'startsWith') return !!a && isBom(a);
        return false;
      }
      // text.charCodeAt(0) === 0xfeff, text.codePointAt(0) == 65279, text[0] === '\uFEFF' (either side)
      if (!ts.isBinaryExpression(n) || ![ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(n.operatorToken.kind)) return false;
      const first = (e: ts.Node) => /(?:\.(?:charCodeAt|codePointAt)\(0\)|\[0\])$/.test(e.getText(sf).replace(/\s+/g, ''));
      return (first(n.left) && isBom(n.right)) || (first(n.right) && isBom(n.left));
    },
    known: {},
    why: 'a text file from a Windows program can start with a byte order mark: readers each stripped it their own way, or not at all, and the mark ended up in a first cell or header (de49b1 round, 2026-12-20)',
  },
  {
    use: 'onOff (src/io/ooxml.ts)',
    what: "an on/off setting compared by hand (v === '1' || v === 'true', or with '0' and 'false')",
    scope: ['src/'],
    isRaw: (n, sf) => {
      if (sf.fileName === 'src/io/ooxml.ts') return false;
      const pairs = (said: Set<string>) => (said.has('1') && said.has('true')) || (said.has('0') && said.has('false'));
      // ['1', 'true'].includes(v)
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'includes' && ts.isArrayLiteralExpression(n.expression.expression)) {
        return pairs(new Set(n.expression.expression.elements.filter(ts.isStringLiteral).map((e) => e.text)));
      }
      // v === '1' || v === 'true', or v !== '0' && v !== 'false' (the top of the chain only, past parentheses, so one comparison counts once)
      if (!ts.isBinaryExpression(n)) return false;
      const op = n.operatorToken.kind;
      if (op !== ts.SyntaxKind.BarBarToken && op !== ts.SyntaxKind.AmpersandAmpersandToken) return false;
      let up: ts.Node = n.parent;
      while (ts.isParenthesizedExpression(up)) up = up.parent;
      if (ts.isBinaryExpression(up) && up.operatorToken.kind === op) return false;
      const eq = op === ts.SyntaxKind.BarBarToken ? [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken] : [ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken];
      const said = new Set<string>();
      const leaves = (e: ts.Expression): void => {
        while (ts.isParenthesizedExpression(e)) e = e.expression;
        if (ts.isBinaryExpression(e) && e.operatorToken.kind === op) { leaves(e.left); leaves(e.right); return; }
        if (ts.isBinaryExpression(e) && eq.includes(e.operatorToken.kind)) {
          for (const side of [e.left, e.right]) if (ts.isStringLiteral(side)) said.add(side.text);
        }
      };
      leaves(n);
      return pairs(said);
    },
    // (when the check began: the Excel readers use xsd:boolean, which has no "on", but each still wrote its own test)
    known: {
      'src/deck/animation.ts': 1, 'src/deck/canvas-export.ts': 3, 'src/document/math.ts': 1, 'src/io/cdxml.ts': 1, 'src/io/docx-read.ts': 2,
      'src/io/pptx-background.ts': 2, 'src/io/pptx-comments.ts': 2, 'src/io/pptx-keep.ts': 2, 'src/io/pptx-read.ts': 6, 'src/io/word-shape-path.ts': 2,
      'src/io/xlsx-chart.ts': 3, 'src/io/xlsx-format.ts': 1, 'src/io/xlsx-notes.ts': 3, 'src/io/xlsx-pivot.ts': 3, 'src/io/xlsx-print.ts': 1,
      'src/io/xlsx-view.ts': 3, 'src/io/xlsx.ts': 4, 'src/sheet/query.ts': 2, 'src/si/ms-read.ts': 1, 'src/si/ms-reports.ts': 1,
      'src/si/si-import-read.ts': 2,
    },
    why: 'Office writes an on/off setting as 1, true or on (ECMA-376 22.9.2.7): readers each compared it their own way and several missed "on" (de49b1 round, 2026-12-20)',
  },
];

/** Raw forms per file, read with the TypeScript parser so comments and strings never count. */
const parsed = new WeakMap<{ path: string; code: string }, ts.SourceFile>();
export function rawFormCounts(form: RawForm, files: { path: string; code: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of files) {
    if (!form.scope.some((s) => f.path.startsWith(s))) continue;
    // (each file parsed once for every form)
    let sf = parsed.get(f);
    if (!sf) { sf = ts.createSourceFile(f.path, f.code, ts.ScriptTarget.Latest, true, f.path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS); parsed.set(f, sf); }
    let n = 0;
    const visit = (node: ts.Node): void => { if (form.isRaw(node, sf)) n++; ts.forEachChild(node, visit); };
    visit(sf);
    if (n) out[f.path] = n;
  }
  return out;
}

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const rel = relative(ROOT, p).replace(/\\/g, '/');
    if (n === 'node_modules' || rel === 'src/vendor') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts|mjs|cjs|js)$/.test(n)) out.push(p);
  }
  return out;
}

/**
 * Uses of `name` in one file, read with the TypeScript parser so comments and strings never count:
 * calls, passing the function on (`.filter(name)`) and importing it under another name all count;
 * a plain import, an export list and the function's own declaration do not.
 */
export function countUses(name: string, path: string, code: string): number {
  if (!code.includes(name)) return 0;
  const sf = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  let n = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isImportSpecifier(node)) {
      if (node.propertyName?.text === name && node.name.text !== name) n++;
      return;
    }
    if (ts.isExportDeclaration(node) || (ts.isImportClause(node) && !node.namedBindings)) return;
    if (ts.isIdentifier(node) && node.text === name) {
      const p = node.parent;
      const isOwnName = p && (ts.isImportClause(p) || ts.isFunctionDeclaration(p) || ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p)) && (p as { name?: ts.Node }).name === node;
      if (!isOwnName) n++;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return n;
}

/** Uses per file, outside the rule's owners. */
export function rawCalls(rule: EntryRule, files: { path: string; code: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of files) {
    if (!rule.scope.some((s) => f.path.startsWith(s)) || rule.owners.includes(f.path)) continue;
    const n = countUses(rule.raw, f.path, f.code);
    if (n) out[f.path] = n;
  }
  return out;
}

/** What is wrong with the counts: a file gained raw calls, or lost some without lowering `known`. */
export function problems(rule: EntryRule, found: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [path, n] of Object.entries(found)) {
    const was = rule.known[path] ?? 0;
    if (n > was) out.push(`${path} has ${n} use(s) of ${rule.raw} where ${rule.use} must be used (${was} allowed): ${rule.why}`);
  }
  for (const [path, was] of Object.entries(rule.known)) {
    const n = found[path] ?? 0;
    if (n < was) out.push(`${path} now has ${n} use(s) of ${rule.raw}, not ${was}: lower its number in the rule for ${rule.use} (the list only shrinks)`);
  }
  return out;
}

describe('one way in (single entry points)', () => {
  const files = walk(join(ROOT, 'src')).map((p) => ({ path: relative(ROOT, p).replace(/\\/g, '/'), code: readFileSync(p, 'utf8') }));

  for (const rule of RULES) {
    it(`${rule.use} is the only way in`, () => {
      expect(problems(rule, rawCalls(rule, files))).toEqual([]);
    });
  }

  for (const form of RAW_FORMS) {
    it(`${form.use} is used, not ${form.what}`, () => {
      expect(problems({ use: form.use, raw: form.what, known: form.known, why: form.why } as EntryRule, rawFormCounts(form, files))).toEqual([]);
    }, 60_000);
  }

  it("each rule's files exist and export the functions it names", () => {
    const exports = (path: string, name: string): boolean =>
      existsSync(join(ROOT, path)) && readFileSync(join(ROOT, path), 'utf8').split('\n').some((l) => ['export function ', 'export async function '].some((p) => l.startsWith(`${p}${name}(`) || l.startsWith(`${p}${name}<`)));
    for (const rule of RULES) {
      expect(rule.owners, rule.use).toContain(rule.home);
      expect(exports(rule.home, rule.use), `${rule.home} exports ${rule.use}`).toBe(true);
      expect(rule.owners.some((o) => exports(o, rule.raw)), `an owner exports ${rule.raw}`).toBe(true);
      for (const o of rule.owners) expect(existsSync(join(ROOT, o)), o).toBe(true);
    }
  });

  it('counts a new raw call, skips comments and owners, and asks for a lower number when one goes', () => {
    const rule: EntryRule = { use: 'one', home: 'src/own.ts', raw: 'raw', scope: ['src/'], owners: ['src/own.ts'], known: { 'src/old.ts': 2 }, why: 'test' };
    const found = rawCalls(rule, [
      { path: 'src/own.ts', code: 'raw(1); raw(2);' },
      { path: 'src/old.ts', code: "import { raw } from './own';\nraw(1); // raw(2)\n/* raw(3) */ const s = 'raw(4) /*'; const t = `${s}//`; " },
      { path: 'src/new.ts', code: 'const x = raw (1);' },
      { path: 'tests/t.ts', code: 'raw(1)' },
    ]);
    expect(found).toEqual({ 'src/old.ts': 1, 'src/new.ts': 1 });
    const p = problems(rule, found);
    expect(p).toHaveLength(2);
    expect(p[0]).toContain('src/new.ts has 1 use(s) of raw');
    expect(p[1]).toContain('src/old.ts now has 1 use(s) of raw, not 2');
  });

  it('counts a raw form by its call, not in comments or strings, and only in its scope', () => {
    const form = RAW_FORMS.find((f) => f.use.startsWith('drawnAtomIds'))!;
    const code = "const a = [...doc.atoms.keys()]; // doc.atoms.keys()\nconst s = 'doc.atoms.values()'; doc.atoms.values(); other.atoms.keys(); doc.atoms.get(1);\nthis.doc.atoms.forEach(f); for (const [id] of doc.atoms) f(id); for (const x of doc.bonds) f(x);";
    expect(rawFormCounts(form, [{ path: 'src/main.ts', code }, { path: 'src/other.ts', code }])).toEqual({ 'src/main.ts': 4 });
    const docx = RAW_FORMS.find((f) => f.use.startsWith('writeDocx'))!;
    expect(rawFormCounts(docx, [{ path: 'src/a.ts', code: "writeDocx(t, deps); (await import('./x')).writeDocx(t, { ...d, warn }); writeDocx(t, { ...d, warn: (n) => n }); writeDocx(t, { warn: undefined });" }])).toEqual({ 'src/a.ts': 2 });
    const sums = RAW_FORMS.find((f) => f.use.startsWith('ionCharge'))!;
    expect(rawFormCounts(sums, [{ path: 'src/a.ts', code: 'const q = atoms.reduce((t, a) => t + (a.charge ?? 0), 0); let n = 0; for (const a of atoms) n += a.charge ?? 0; const w2 = xs.reduce((t, x) => t + (x?.charge ?? 0) + x.atom.charge, 0); const w = xs.reduce((t, x) => t + x.width, 0); const f = ps.reduce((t, p) => t + p.info.charge, 0);' }, { path: 'src/chem/species.ts', code: 'atoms.reduce((t, a) => t + a.charge, 0);' }])).toEqual({ 'src/a.ts': 3 });
  });

  it('counts a project file written round the one place that decides saves', () => {
    const form = RAW_FORMS.find((f) => f.use.endsWith('for SI projects'))!;
    const code = "async function siPackAs() { await files.pack(a, b); } async function f() { await files.pack(a, b); (await siFiles()).pack(a, b); siPackAs(st); st.live!.save(); live.sync(f); writeFile(r, n, d, CHEMSI); writeFile(r, n, d, PDF); siMode.saved(p); ctx.save(); savePlainTo(x); } ws.saves.save({ write: () => files.pack(a, b), apply: () => live.save() });";
    expect(rawFormCounts(form, [{ path: 'src/main.ts', code }])).toEqual({ 'src/main.ts': 8 });
  });

  it('counts a hand-stripped byte order mark and a hand-read on/off setting, once per comparison', () => {
    const bom = RAW_FORMS.find((f) => f.use.startsWith('withoutBom'))!;
    expect(rawFormCounts(bom, [{ path: 'src/a.ts', code: "let t = s.replace(/^\\uFEFF/, ''); if (t.charCodeAt(0) === 0xfeff) t = t.slice(1); t.replace(/\\uFEFF/g, ''); t.charCodeAt(1) === 0xfeff; t.startsWith('\\uFEFF'); t[0] === '\\uFEFF'; 0xfeff == t.codePointAt(0); // t.charCodeAt(0) === 0xfeff" }, { path: 'src/text/bom.ts', code: 'text.charCodeAt(0) === 0xfeff' }])).toEqual({ 'src/a.ts': 5 });
    const on = RAW_FORMS.find((f) => f.use.startsWith('onOff'))!;
    expect(rawFormCounts(on, [{ path: 'src/a.ts', code: "const a = v === '1' || v === 'true'; const b = v === null || v === '1' || v === 'true'; const c = w === '0' || w === 'false'; const d = v === '1' || v === 'yes'; const e = \"v === '1' || v === 'true'\"; const f = v !== '0' && v !== 'false'; const g = ['1', 'true', 'on'].includes(v); const h = ((v === '1' || v === 'true') || w); const i = v == '1' || v == 'true';" }])).toEqual({ 'src/a.ts': 7 });
  });

  it('counts a function passed on or imported under another name, and not its own declaration', () => {
    expect(countUses('raw', 'a.ts', "const s = '/*'; raw(a); /* x */")).toBe(1);
    expect(countUses('raw', 'a.ts', 'const t = `${b}//x`; raw(a);')).toBe(1);
    expect(countUses('raw', 'a.ts', 'xs.filter(raw);')).toBe(1);
    expect(countUses('raw', 'a.ts', "import { raw as r } from './own'; r(1);")).toBe(1);
    expect(countUses('raw', 'a.ts', 'export function raw() {} export { raw };')).toBe(0);
  });
});
