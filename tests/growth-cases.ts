// What the growth check tries (tests/growth.ts): every part of a good file (tests/growth-samples.ts)
// repeated k times, by itself or beside texts and pictures that are long too. It finds the parts
// itself, from the text of the file, so nobody lists them: only the sample has to hold them.
import type { Parts } from './growth-files';

/** A file with k copies of something, and the same file with one of it, where the rest of it grows too. */
export interface Case { name: string; make: (k: number) => Parts; without?: (k: number) => Parts }

/** An element of XML or a group or control word of RTF: where it starts and ends, and its content. */
interface Unit { name: string; path: string; from: number; to: number; inFrom: number; inTo: number; kids: Unit[]; up?: Unit }

function xmlUnits(t: string): Unit[] {
  const all: Unit[] = [], open: Unit[] = [];
  for (const m of t.matchAll(/<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    const end = m.index + m[0].length;
    // (HTML's <br> has no end tag)
    if (m[1]) { const u = open.pop(); if (u?.name !== m[2]) throw new Error(`the sample's <${u?.name}> is closed by </${m[2]}>`); u.inTo = m.index; u.to = end; continue; }
    const up = open[open.length - 1], u: Unit = { name: m[2], path: `${up ? `${up.path}/` : ''}${m[2]}`, from: m.index, to: end, inFrom: end, inTo: end, kids: [], up };
    up?.kids.push(u); all.push(u);
    if (!m[4] && m[2] !== 'br') open.push(u);
  }
  return all;
}

function rtfUnits(t: string): Unit[] {
  const all: Unit[] = [], open: Unit[] = [];
  for (const m of t.matchAll(/[{}]|\\'[0-9a-f]{2}|\\\*|\\[a-z]+-?\d* ?/g)) {
    const end = m.index + m[0].length, up = open[open.length - 1];
    if (m[0] === '}') { const u = open.pop()!; u.inTo = m.index; u.to = end; continue; }
    const name = m[0] === '{' ? /^\{(?:\\\*)?(\\?\w{0,12})/.exec(t.slice(m.index, m.index + 20))![1] : m[0].trim();
    const u: Unit = { name, path: `${up ? `${up.path}/` : ''}${name}`, from: m.index, to: end, inFrom: end, inTo: end, kids: [], up };
    if (m[0] !== '\\*') { up?.kids.push(u); all.push(u); }
    if (m[0] === '{') open.push(u);
  }
  return all;
}

/** An id, name or cell of copy i: another one in each copy, the same one everywhere in the copy. */
const nth = (v: string, i: number, attr = ''): string => (/^\d+$/.test(v) ? String(Number(v) + (/^\sr=/.test(attr) ? ROWS : 1000) * i) : /^[A-Z]{1,2}\d/.test(v) ? v.replace(/([A-Z]{1,2})(\d+)/g, (_m, c: string, r: string) => `${c}${Number(r) + ROWS * i}`) : `${v}x${i}`);
/** Each copy of a sheet's row is this many rows further down: past those of the sample, and 4,000 copies still fit on a sheet. */
const ROWS = 10;
const ID = /(\s(?:w:|text:|draw:|table:|style:|office:)?(?:id|name|ref-name|change-id|spid|styleId|abstractNumId|sheetId|idx|r|ref|sqref|displayName|colId|B|E|GraphicID)=")([^"]*)(")|(<c:(?:axId|crossAx|idx|order) val=")([^"]*)(")|(\\bkmk(?:start|end) )(\w+)(\})/g;
/** A place in a ChemDraw file, for copy i: beside the one before it, fifty in a row. */
const place = (s: string, i: number) => s.replace(/(\s(?:p|BoundingBox|CurvePoints|Head3D|Tail3D)=")([^"]*)/g, (_m, a: string, v: string) => a + v.split(' ').map((n, j) => (/3D/.test(a) && j > 1 ? n : Number(n) + 60 * (j % 2 ? Math.floor(i / 50) : i % 50))).join(' '));
/** The bookmarks that a piece both sets and refers to: each copy refers to its own. */
const ownRefs = (s: string, i: number) => s.replace(/( (?:PAGE)?REF )(\w+)/g, (m, a: string, name: string) => (s.includes(`w:name="${name}"`) ? a + nth(name, i) : m));
const copy = (s: string, i: number): string => (i ? ownRefs(place(s, i), i).replace(ID, (_m, a, b, c, d, e, f, g, h, j) => (a ? a + nth(b, i, a) + c : d ? d + nth(e, i) + f : g + nth(h, i) + j)) : s);

/** Every text with words in it, k characters longer (not numbers or a style sheet). Texts inside [from, to) stay as they are. */
const OBJECT = '\ufffc', WORDS = 'many words in a row ', CJK = '中文文字';
const long = (s: string, k: number): string => (/[一-鿿]/.test(s) ? s + CJK.repeat(Math.ceil(k / 4)) : s + ` ${WORDS.repeat(Math.ceil(k / WORDS.length))}`.slice(0, k));
/** A field's instruction isn't laid out, so it can be this much longer: what is looked through once for each copy shows sooner. */
const CODES = 100;
const RTF_TEXT = /(?<=\\(?:par|b|cf2|qj|cell|revised|deleted|pard|intbl) )([A-Za-z][\w ]*)(?=[\\{}])/g;
function lengthen(t: string, k: number, rtf: boolean): string {
  if (rtf) return t.replace(RTF_TEXT, (s) => long(s, k)).replace(/(?<=\\fldinst )[^{}\\]+/g, (s) => long(s, CODES * k));
  return t.replace(/(<(?!style|\/?sty)[^<>]*[^/<>]>)([^<>]*[A-Za-z一-鿿][^<>]*)(?=<)/g, (_m, tag: string, s: string) => (/^<(?:c:f|f|formula\d?|a:t|w:t|m:t|t|dc:\w+|c:formatCode|p:\w+|a:tableStyleId)\b/.test(tag) && !/^<(?:a:t|w:t|t)\b/.test(tag) ? tag + s : tag + long(s, /instrText/.test(tag) ? CODES * k : k)));
}

/** The texts beside a part are this much longer, all together (at most a quarter of it each). */
const TEXTS = 160;
const textsIn = (t: string, rtf: boolean): number => (t.match(rtf ? RTF_TEXT : />[^<>]*[A-Za-z一-鿿][^<>]*(?=<)/g) ?? []).length;
const longer = (t: string, rtf: boolean): number => TEXTS / Math.max(4, textsIn(t, rtf));
/** The numbers that stand for that many of something. */
const COUNT = /\s(?:table:number-(?:rows|columns)-(?:repeated|spanned)|text:c|colspan|rowspan|gridSpan|rowSpan|max|count)="(\d+)"|<(?:w:gridSpan|c:ptCount) (?:w:)?val="(\d+)"/g;

/** Repeats of every part of a file of texts, but for the files in it named in `skip`. */
export function fileCases(sample: Parts, rtf = false, skip?: RegExp): Case[] {
  const out: Case[] = [];
  // (the other texts long and the pictures big, in step with the copies; but not the texts of a slide, sheet or chart read again for each copy)
  const around = (path: string | undefined, make: (k: number) => string, linked = false) => (k: number): Parts => Object.fromEntries(Object.entries(sample).map(([p, t]) => [p, p === path ? make(k) : p.endsWith('.svg') || p.endsWith('.docx') ? `<!--${'x'.repeat(1000 * k)}-->${t}` : p.endsWith('.odttf') ? t + '\0'.repeat(1000 * k) : p.endsWith('.rels') || p === '[Content_Types].xml' || p === 'mimetype' || linked ? t : lengthen(t, k, rtf)]));
  for (const [path, t] of Object.entries(sample)) {
    if (/\.(svg|rels)$|^\[|^mimetype$/.test(path) || skip?.test(path)) continue;
    const where = path ? `${path}: ` : '', seen = new Set<string>();
    const units = rtf ? rtfUnits(t) : xmlUnits(t);
    // (two parts made of the same elements, of the same types, are one kind; a field's kind is the first word of its instruction)
    const type = (u: Unit): string => [...t.slice(u.from, u.inFrom).matchAll(/\s[\w:]*[tT]ype="[^"]*"/g)].join('') + (/instrText$|fldinst/.test(u.name) ? /[A-Z]+/.exec(t.slice(u.inFrom, u.inTo))?.[0] ?? '' : '');
    const shape = (u: Unit): string => `${u.name}${type(u)}(${u.kids.map(shape).join()})`, times = new Map<string, number>();
    const add = (u: Unit, named: string, from: number, to: number) => {
      const s = t.slice(from, to), th = (times.get(named) ?? 0) + 1, name = th > 1 ? `${named} (${th})` : named;
      times.set(named, th);
      // (fewer of a big part, such as a whole table, so that no file is over a megabyte or two, and of a slide, sheet or chart, which is read again for each)
      const linked = /<(?:p:sldId|p:sldMasterId|sheet|c:chart) /.test(s), share = Math.min(1, 800 / s.length) * (linked ? 0.1 : 1), many = (k: number) => Math.ceil(k * share);
      out.push({ name: `${where}${name}`, make: (k) => ({ ...sample, [path]: t.slice(0, from) + s.repeat(many(k)) + t.slice(to) }) });
      // (the texts beside the part, in the same paragraph, are far longer: they aren't many)
      const up = u.up && s.length < 200 ? u.up : u, x = Math.max(0, up.from), y = up.to, by = longer(t.slice(x, from) + t.slice(to, y), rtf);
      const among = (copies: (k: number) => number) => around(path, (k) => lengthen(t.slice(0, x), k, rtf) + lengthen(t.slice(x, from), by * k, rtf) + Array.from({ length: copies(k) }, (_, i) => copy(s, i)).join('') + lengthen(t.slice(to, y), by * k, rtf) + lengthen(t.slice(y), k, rtf), linked);
      out.push({ name: `${where}${name}, each with its own id, beside long texts`, make: among(many), without: among(() => 1) });
      // (a text's object characters stand for its figures and fields; a file can have any number that stand for nothing)
      const stray = (parts: Parts): Parts => Object.fromEntries(Object.entries(parts).map(([p, x]) => [p, x.replaceAll(WORDS, OBJECT.repeat(WORDS.length))]));
      if (/SEQ/.test(s) && / REF /.test(s)) { out.pop(); out.push({ name: `${where}${name}, each with its own id, beside stray object characters`, make: (k) => stray(among(many)(k)), without: (k) => stray(among(() => 1)(k)) }); }
    };
    // a field with no end: a search for it goes through all that follows
    for (const m of t.matchAll(/<w:r><w:fldChar w:fldCharType="begin"\/><\/w:r>.*?(?=<w:r><w:fldChar w:fldCharType="end")/gs)) {
      const what = /<w:instrText[^>]*> (\w+)/.exec(m[0])![1];
      out.push({ name: `${where}a field with no end, ${what}`, make: (k) => ({ ...sample, [path]: t.slice(0, m.index) + m[0].repeat(k) + t.slice(m.index) }) });
    }
    // many files of the kind of one it names, each in its own place
    for (const m of (sample[path.replace(/([^/]*)$/, '_rels/$1.rels')] ?? '').matchAll(/<Relationship Id="(\w+)"[^>]*Target="([^"]*)"\/>/g)) {
      const from = path.slice(0, path.lastIndexOf('/') + 1), file = from + m[2], u = units.filter((x) => new RegExp(`\\sr:(?:id|embed)="${m[1]}"`).test(t.slice(x.from, x.inFrom))).pop();
      if (!u || sample[file] === undefined) continue;
      const nthOf = (s: string, i: number) => s.replaceAll(`"${m[1]}"`, `"${m[1]}x${i}"`), s = t.slice(u.from, u.to), dot = file.lastIndexOf('.');
      out.push({ name: `${where}files such as ${m[2]}, each named once`, make: (k) => {
        const each = Array.from({ length: k }, (_, i) => i + 1), named = (i: number) => `${file.slice(0, dot)}x${i}${file.slice(dot)}`;
        const rel = path.replace(/([^/]*)$/, '_rels/$1.rels');
        return { ...sample, ...Object.fromEntries(each.map((i) => [named(i), sample[file]])), [path]: t.slice(0, u.to) + each.map((i) => nthOf(s, i)).join('') + t.slice(u.to),
          [rel]: sample[rel].replace('</Relationships>', `${each.map((i) => nthOf(m[0], i).replace(`"${m[2]}"`, `"${named(i).slice(from.length)}"`)).join('')}</Relationships>`) };
      } });
    }
    for (const u of units) {
      const up = u.path.slice(0, -u.name.length), key = `${up}${shape(u)}`;
      if (seen.has(key) || (up === '' && !rtf)) continue;
      seen.add(key);
      if (up) add(u, u.path, u.from, u.to);
      if (u.kids.length > 1) add(u, `what is in ${u.path}`, rtf && !up ? u.inFrom + 'rtf1'.length + 1 : u.inFrom, u.inTo);
    }
    if (textsIn(t, rtf)) out.push({ name: `${where}long texts`, make: (k) => ({ ...sample, [path]: lengthen(t, longer(t, rtf) * k, rtf) }) });
    // a count costs nothing to write, so there are two for each copy (more, and readers cut a table short); the texts beside
    // the tables are far longer, those in them stay, or each row would repeat them
    const tables = units.filter((u) => /(?:^|:)(?:table|tbl|sheetData)$/.test(u.name) && !/(?:table|tbl)\//.test(u.path));
    const count = (name: string, is: (m: string) => boolean) => {
      const put = (x: string, k: number) => x.replace(COUNT, (m) => (is(m) ? m.replace(/\d+(?="$)/, String(2 * k)) : m));
      out.push({ name: `${where}${name} as the count`, make: (k) => ({ ...sample, [path]: put(t, k) }) });
      out.push({ name: `${where}${name} as the count, beside long texts`, make: around(path, (k) => {
        const by = longer(t, rtf);
        let at = 0, all = '';
        for (const u of tables) { all += lengthen(put(t.slice(at, u.from), k), by * k, rtf) + put(t.slice(u.from, u.to), k); at = u.to; }
        return all + lengthen(put(t.slice(at), k), by * k, rtf);
      }) });
    };
    const counts = [...new Set(t.match(COUNT))];
    for (const c of counts) count(c.trim(), (m) => m === c);
    if (counts.some((c) => /row/i.test(c))) count('every number of rows', (m) => /row/i.test(m));
    if (counts.length > 1) count('every count', () => true);
  }
  return out;
}

/** Copies made here (JSON): each list with many of each thing in it, and many figures, or one figure used many times. */
export function ownCopyCases(json: string): Case[] {
  const own = JSON.parse(json) as Record<string, unknown>, figures = (own.objects ?? {}) as Record<string, unknown>;
  const out = (more: object): Parts => ({ '': JSON.stringify({ ...own, ...more }) }), places = (k: number, obj: (i: number) => number) => Array.from({ length: k }, (_v, i) => ({ text: '\ufffc', obj: obj(i) }));
  return [
    ...Object.entries(own).flatMap(([key, list]) => (Array.isArray(list) ? list.map((v: unknown, i) => ({ name: `the ${key} (${i + 1})`, make: (k: number) => out({ [key]: Array(k).fill(v) }) })) : [])),
    ...Object.entries(figures).flatMap(([id, o]) => { const { kind } = o as { kind: string }; return [
      { name: `figures: each a ${kind} of its own`, make: (k: number) => out({ objects: { ...figures, ...Object.fromEntries(Array.from({ length: k }, (_v, i) => [i + 10, o])) }, runs: places(k, (i) => i + 10), shown: Object.fromEntries(Array.from({ length: k }, (_v, i) => [i + 10, 'shown'])) }) },
      { name: `figures: one ${kind} used again`, make: (k: number) => out({ runs: places(k, () => Number(id)) }) },
    ]; }),
  ];
}

/** Texts of 20 k characters that a line breaker has a rule for. */
export const textCases = (): Case[] => Object.entries({
  words: 'word ', 'one word': 'a', spaces: ' ', 'no-break spaces': 'a\u00a0', hyphens: 'a-', digits: '1', 'digits and commas': '1,', tabs: '\t', 'line breaks': '\n', Chinese: '中', 'Chinese with a combining mark on each': '中\u0301', 'combining marks': '\u0301', 'closing brackets': '中）', 'opening brackets': '（中', 'Arabic and Latin': 'ب a ', emoji: '👩‍🔬', 'soft hyphens': 'ab\u00ad', 'zero-width joiners': 'a\u200d',
}).flatMap(([name, s]) => [
  { name: `a text of ${name}`, make: (k: number) => ({ '': s.repeat(Math.ceil((20 * k) / s.length)) }) },
  { name: `a long word of ${name}, with words after it`, make: (k: number) => ({ '': `中${s.repeat(Math.ceil((20 * k) / s.length))}${'中'.repeat(100)} ${'word '.repeat(k)}` }) },
]);

/** The longest label that is read as chemistry (MAX_LABEL_TEXT, src/chem/labels.ts), nearly. */
const READ = 1900;
/** Labels of 4 k characters, and of up to the longest that is read with 2,000 copies (never the same one twice: what was read is kept): each unit over and over, alone, on a metal, in parentheses on a carbon, and each in its own. */
export const labelCases = (units: string[]): Case[] => {
  let turn = 0;
  const label = (a: string, part: string, b: string, length: number) => ({ '': a + part.repeat(Math.max(1, Math.floor(length / part.length) - (turn++ % 16))) + b });
  return units.flatMap((u) => ([['', u, ''], ['Pt', u, ''], ['C(', u, ')'], ['', `(${u})`, '']] as const).flatMap(([a, part, b]) => [
    { name: `the label ${a}${part}…${b}`, make: (k: number) => label(a, part, b, 4 * k) },
    // (these take the longest to try, so only alone and on a carbon)
    ...(a === 'Pt' || part !== u ? [] : [{ name: `the label ${a}${part}…${b}, short enough to be read`, make: (k: number) => label(a, part, b, (READ * k) / 2000) }]),
  ]));
};
