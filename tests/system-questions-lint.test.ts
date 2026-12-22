// The browser's own question boxes (confirm, alert, prompt). In the desktop app window.confirm gives
// a promise, not an answer, so `if (!window.confirm(...)) return` never returns: whatever was asked
// about goes ahead on Cancel too. Questions go through askConfirm (src/ui/confirm.ts) or askChoice
// (src/ui/ask.ts), awaited. This check reads src with the TypeScript parser. ALLOWED holds the few
// uses that only run in a browser; don't add to it.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..');
const NAMES = new Set(['confirm', 'alert', 'prompt']);
const WINDOWS = new Set(['window', 'globalThis', 'self', 'top', 'parent', 'defaultView']);
/** Questions that give a promise: using one as an answer is always "yes". */
const ASKS = new Set(['askConfirm', 'askOpen', 'mayOpenObject', 'askChoice', 'askSaveChanges']);

/** Uses in a branch that only runs in a browser. */
const ALLOWED: Record<string, number> = {
  'src/io/files.ts': 2,
  'src/ui/confirm.ts': 2,
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) && !n.endsWith('.d.ts') ? [p] : [];
  });
}

const skip = (e: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e)) e = e.expression;
  return e;
};
function isWindow(e: ts.Expression): boolean {
  const x = skip(e);
  return ts.isIdentifier(x) ? WINDOWS.has(x.text) : ts.isPropertyAccessExpression(x) && WINDOWS.has(x.name.text);
}

/** Uses of the browser's question boxes, and promised answers used without waiting, as "line: text". */
export function questions(text: string, name = 'x.ts'): { native: string[]; unawaited: string[] } {
  const native: string[] = [], unawaited: string[] = [];
  // (most files name none of them: only those that do are parsed)
  if (!/confirm|alert|prompt|askC|askOpen|askSave|mayOpen|plugin-dialog/.test(text)) return { native, unawaited };
  const src = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  const at = (n: ts.Node) => `${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}: ${n.getText().slice(0, 80)}`;
  // a name the file declares or imports is not the browser's inside the block (or file) it is declared in; the
  // dialog plugin's own questions are asked like askConfirm
  const own: { name: string; in: ts.Node }[] = [], asks = new Set(ASKS);
  const scope = (n: ts.Node): ts.Node => {
    let up = ts.isFunctionDeclaration(n) ? n.parent : n;
    while (up.parent && !ts.isBlock(up) && !ts.isSourceFile(up) && !ts.isFunctionLike(up) && !ts.isForStatement(up) && !ts.isForOfStatement(up) && !ts.isForInStatement(up) && !ts.isModuleBlock(up) && !ts.isCaseBlock(up)) up = up.parent;
    return up;
  };
  const isOwn = (id: ts.Identifier): boolean => own.some((o) => o.name === id.text && o.in.getStart() <= id.getStart() && id.end <= o.in.end);
  const names = (n: ts.Node): void => {
    if ((ts.isImportSpecifier(n) || ts.isBindingElement(n) || ts.isParameter(n) || ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n)) && n.name && ts.isIdentifier(n.name)) {
      const from = (ts.isImportSpecifier(n) || ts.isBindingElement(n)) && n.propertyName && ts.isIdentifier(n.propertyName) ? n.propertyName.text : n.name.text;
      let up: ts.Node = n;
      while (up.parent && !ts.isStatement(up)) up = up.parent;
      const taken = ts.isBindingElement(n) && ts.isVariableDeclaration(n.parent.parent) && n.parent.parent.initializer;
      if (taken && isWindow(taken) && NAMES.has(from)) native.push(at(n));
      else {
        own.push({ name: n.name.text, in: scope(n) });
        if (/@tauri-apps\/plugin-dialog/.test(up.getText()) && ['ask', 'confirm', 'message'].includes(from)) asks.add(n.name.text);
      }
    }
    ts.forEachChild(n, names);
  };
  names(src);
  const walk = (n: ts.Node): void => {
    if (ts.isPropertyAccessExpression(n) && NAMES.has(n.name.text) && isWindow(n.expression)) native.push(at(n));
    else if (ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression) && NAMES.has(n.argumentExpression.text) && isWindow(n.expression)) native.push(at(n));
    else if (ts.isCallExpression(n)) {
      const f = skip(n.expression);
      if (ts.isIdentifier(f)) {
        if (NAMES.has(f.text) && !isOwn(f)) native.push(at(n));
        if (asks.has(f.text) && !waited(n)) unawaited.push(at(n));
      } else if (ts.isPropertyAccessExpression(f) && ASKS.has(f.name.text) && !waited(n)) unawaited.push(at(n));
    }
    ts.forEachChild(n, walk);
  };
  walk(src);
  return { native, unawaited };
}

/** Whether a question's promise is awaited, returned, thrown away on purpose (`void`) or followed by `.then` (through `a && ask()` and `a ? ask() : b` too). */
function waited(call: ts.Expression): boolean {
  let n: ts.Node = call;
  for (;;) { // bounded: goes up the tree, which ends
    const p: ts.Node = n.parent;
    const logical = ts.isBinaryExpression(p) && p.right === n && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind);
    if (ts.isParenthesizedExpression(p) || logical || (ts.isConditionalExpression(p) && p.condition !== n)) { n = p; continue; }
    return ts.isAwaitExpression(p) || ts.isReturnStatement(p) || ts.isVoidExpression(p) || ts.isPropertyAccessExpression(p) || (ts.isArrowFunction(p) && p.body === n);
  }
}

describe('questions wait for their answer', () => {
  const found = files(join(ROOT, 'src')).map((p) => ({ name: relative(ROOT, p).replace(/\\/g, '/'), ...questions(readFileSync(p, 'utf8'), p) }));

  it('nothing in src asks with the browser\'s own confirm, alert or prompt', () => {
    const over = found.filter((f) => f.native.length > (ALLOWED[f.name] ?? 0)).map((f) => `${f.name} ${f.native.join(' | ')}`);
    expect(over, 'use askConfirm (src/ui/confirm.ts) or askChoice (src/ui/ask.ts), awaited').toEqual([]);
  });

  it('the allowed uses are still there (take out of ALLOWED one that has gone)', () => {
    for (const [name, n] of Object.entries(ALLOWED)) expect(found.find((f) => f.name === name)?.native.length ?? 0, name).toBe(n);
  });

  it('no question\'s promise is used as its answer', () => {
    expect(found.filter((f) => f.unawaited.length).map((f) => `${f.name} ${f.unawaited.join(' | ')}`)).toEqual([]);
  });

  it('sees each way of writing one, and leaves other functions of the same name alone', () => {
    for (const s of ['window.confirm("x")', 'if (!confirm("x")) f()', 'window["prompt"]("x")', 'globalThis.alert("x")', 'const { confirm } = window', 'const f = window.confirm', '(window as any).confirm("x")', 'document.defaultView!.confirm("x")', 'function a(confirm: boolean) { return confirm; } function b() { confirm("x"); }']) expect(questions(s).native.length, s).toBe(1);
    for (const s of ['this.alert("x")', 'this.validation.alert(r, t)', 'function prompt() {} prompt()', 'const s = "window.confirm(x)"', '// window.confirm(x)', 'el.classList.add("confirm")', 'function a(confirm: () => void) { confirm(); }']) expect(questions(s).native, s).toEqual([]);
    for (const s of ['if (!askConfirm("x")) f()', 'const b = a && askConfirm("x")', 'askConfirm("x") ? 1 : 2', 'const ok = askConfirm("x"); if (!ok) f()', 'Boolean(askOpen("x"))', 'if (this.host.askConfirm("x")) f()', 'if ((askConfirm("x"))) f()', 'import { ask } from "@tauri-apps/plugin-dialog"; if (!ask("x")) f()', 'async () => { const { ask } = await import("@tauri-apps/plugin-dialog"); if (ask("x")) f(); }']) expect(questions(s).unawaited.length, s).toBe(1);
    for (const s of ['if (!await askConfirm("x")) f()', 'const f = async () => a || askOpen("x")', 'function f() { return askChoice("x"); }', 'const f = () => askConfirm("x")', 'void askConfirm("x").then(f)', 'const ok = a ? await askConfirm("x") : true', 'if (!(await askConfirm("x"))) f()']) expect(questions(s).unawaited, s).toEqual([]);
  });
});
