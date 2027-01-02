// What the style sheet of cells copied from Excel says of its classes, written on each element as its style, where the readers of
// pasted HTML look (styleDecl, html.ts). Excel writes the looks of its cells so: ".xl65 {font-weight:700;}" and <td class=xl65>.
// Only for Excel's own pages: Word writes what differs from its styles on the text itself, and a web page's sheet says much more than looks.

/** One selector: a tag's name or none, then its classes, "td.xl65" or ".font5". */
const SELECTOR = /^([a-z][a-z\d]{0,20})?((?:\.[a-z_][\w-]{0,80}){1,4})$/i;
const FROM_EXCEL = /<meta\b[^<>]{0,200}\bExcel\.Sheet\b/i;
/** The looks taken: not the size and font, which the sheet gives the plain cells too, by a rule with no class. */
const LOOKS = new Set(['font-weight', 'font-style', 'color', 'background', 'background-color', 'text-decoration', 'vertical-align']);
/** The longest rule read, and the most rules kept for one class (the last ones). */
const LONGEST_RULE = 4000, MOST_RULES = 20;

interface Rule { tag: string; classes: string[]; says: [string, string][]; order: number }

/** The looks a rule's text gives. */
const looksIn = (text: string): [string, string][] => text.split(';').flatMap((d): [string, string][] => {
  const at = d.indexOf(':'), name = d.slice(0, Math.max(0, at)).trim().toLowerCase(), value = d.slice(at + 1).trim();
  return LOOKS.has(name) && value && value.length <= 100 ? [[name, value]] : [];
});

/** The rules for classes in a style sheet, by their first class. */
function classRules(sheet: string): Map<string, Rule[]> {
  const rules = new Map<string, Rule[]>(), css = sheet.replaceAll('<!--', ' ').replaceAll('-->', ' ').split('/*').map((part, i) => (i ? part.slice((part.indexOf('*/') + 1 || part.length - 1) + 1) : part)).join(' ');
  let order = 0;
  for (let at = 0; at < css.length;) { // bounded: each step goes past a brace
    const open = css.indexOf('{', at);
    if (open < 0) break;
    // (after an "@import …;" or "@charset …;", which has no braces)
    const head = css.slice(Math.max(at, css.lastIndexOf(';', open) + 1), open).trim();
    let end = css.indexOf('}', open + 1);
    if (head.startsWith('@')) {     // (@page, @media: with the rules inside it, which are not for every page)
      for (let deep = 1, i = open + 1; deep && (end = i) < css.length; i++) deep += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
    }
    if (end < 0) break;
    at = end + 1;
    if (head.startsWith('@') || end - open > LONGEST_RULE) continue;
    const says = looksIn(css.slice(open + 1, end));
    for (const one of says.length ? head.split(',') : []) {
      const m = SELECTOR.exec(one.trim());
      if (!m) continue;
      const classes = m[2].slice(1).split('.'), list = rules.get(classes[0]), rule = { tag: (m[1] ?? '').toUpperCase(), classes, says, order: order++ };
      if (!list) rules.set(classes[0], [rule]);
      else if (list.push(rule) > MOST_RULES) list.shift();
    }
  }
  return rules;
}

/** Copied HTML as a page; for cells from Excel, with what its style sheet says of a class on each element of it, before the element's own style, which counts more. */
export function pageOf(html: string): Document {
  const dom = new DOMParser().parseFromString(html, 'text/html');
  if (!FROM_EXCEL.test(html)) return dom;
  const rules = classRules([...dom.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n'));
  if (!rules.size) return dom;
  const looks = new Map<string, string>();
  for (const el of dom.querySelectorAll('[class]')) {
    const key = `${el.tagName} ${el.getAttribute('class')}`;
    let look = looks.get(key);
    if (look === undefined) {
      const has = el.classList;
      const its = [...has].slice(0, 20).flatMap((c) => rules.get(c) ?? []).filter((r) => (!r.tag || r.tag === el.tagName) && r.classes.every((c) => has.contains(c)));
      // (the rule that names more counts more, then the later one: CSS Selectors 4, §17)
      its.sort((a, b) => a.classes.length - b.classes.length || Number(!!a.tag) - Number(!!b.tag) || a.order - b.order);
      looks.set(key, (look = [...new Map(its.flatMap((r) => r.says))].map(([k, v]) => `${k}:${v}`).join(';')));
    }
    if (look) el.setAttribute('style', `${look};${el.getAttribute('style') ?? ''}`);
  }
  return dom;
}
