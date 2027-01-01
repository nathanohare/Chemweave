// What a copied page's own <style> sheet says of its classes, written on each element as its style, where the readers of
// pasted HTML look (styleDecl, html.ts). Excel writes the looks of its cells so: ".xl65 {font-weight:700;}" and <td class=xl65>.

/** One selector: a tag's name or none, then its classes, "td.xl65" or ".font5". */
const SELECTOR = /^([a-z][a-z\d]{0,20})?((?:\.[a-z_][\w-]{0,80}){1,4})$/i;
/** The longest rule read, and the most text written on elements in all: a sheet of made-up rules can't fill the memory. */
const LONGEST_RULE = 4000, MOST_WRITTEN = 20_000_000;

interface Rule { tag: string; classes: string[]; says: string; order: number }

/** The rules for classes in a style sheet, by their first class. Word's own (MsoNormal) are left out: it writes what differs from them on the text itself. */
function classRules(sheet: string): Map<string, Rule[]> {
  const rules = new Map<string, Rule[]>(), css = sheet.replace(/<!--|-->/g, ' ').split('/*').map((part, i) => (i ? part.slice((part.indexOf('*/') + 1 || part.length - 1) + 1) : part)).join(' ');
  let order = 0;
  for (let at = 0; at < css.length;) { // bounded: each step goes past a brace
    const open = css.indexOf('{', at);
    if (open < 0) break;
    const head = css.slice(at, open).trim();
    let end = css.indexOf('}', open + 1);
    if (head.startsWith('@')) {     // (@page, @media: with the rules inside it, which are not for every page)
      for (let deep = 1, i = open + 1; deep && (end = i) < css.length; i++) deep += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
    }
    if (end < 0) break;
    at = end + 1;
    if (head.startsWith('@') || end - open > LONGEST_RULE) continue;
    const says = css.slice(open + 1, end).trim();
    for (const one of says ? head.split(',') : []) {
      const m = SELECTOR.exec(one.trim());
      if (!m || /^\.Mso/.test(m[2])) continue;
      const classes = m[2].slice(1).split('.'), list = rules.get(classes[0]), rule = { tag: (m[1] ?? '').toUpperCase(), classes, says, order: order++ };
      if (list) list.push(rule); else rules.set(classes[0], [rule]);
    }
  }
  return rules;
}

/** Copied HTML as a page, with what its style sheet says of a class on each element of it, before the element's own style, which counts more. */
export function pageOf(html: string): Document {
  const dom = new DOMParser().parseFromString(html, 'text/html');
  if (!/<style/i.test(html)) return dom;
  const rules = classRules([...dom.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n'));
  if (!rules.size) return dom;
  const looks = new Map<string, string>();
  let left = MOST_WRITTEN;
  for (const el of dom.querySelectorAll('[class]')) {
    const key = `${el.tagName} ${el.getAttribute('class')}`;
    let look = looks.get(key);
    if (look === undefined) {
      const has = el.classList;
      const its = [...has].flatMap((c) => rules.get(c) ?? []).filter((r) => (!r.tag || r.tag === el.tagName) && r.classes.every((c) => has.contains(c)));
      // (the rule that names more counts more, then the later one: CSS Selectors 4, §17)
      its.sort((a, b) => a.classes.length - b.classes.length || Number(!!a.tag) - Number(!!b.tag) || a.order - b.order);
      looks.set(key, (look = its.slice(-20).map((r) => r.says).join(';')));
    }
    if (!look || (left -= look.length) < 0) continue;
    el.setAttribute('style', `${look};${el.getAttribute('style') ?? ''}`);
  }
  return dom;
}
