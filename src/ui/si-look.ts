// The formatting an element's own style gives text pasted or dropped into an SI text box.

export interface CssLook { bold?: boolean; italic?: boolean; underline?: boolean; valign?: 'sub' | 'super' | 'normal' }

/** What the element nearest to `from`, itself or one it is in up to `top`, says of bold, italic and underline, by its tag or its style. */
export function lookAround(from: Node | null, isTop: (n: Node) => boolean): Required<Pick<CssLook, 'bold' | 'italic' | 'underline'>> {
  const out: CssLook = {};
  for (let n = from; n && !isTop(n); n = n.parentNode) {
    if (!(n instanceof HTMLElement)) continue;
    const css = cssLook(n), tag = n.tagName;
    out.bold ??= css.bold ?? (tag === 'B' || tag === 'STRONG' ? true : undefined);
    out.italic ??= css.italic ?? (tag === 'I' || tag === 'EM' ? true : undefined);
    out.underline ??= css.underline ?? (tag === 'U' ? true : undefined);
  }
  return { bold: !!out.bold, italic: !!out.italic, underline: !!out.underline };
}

/** What the style says of each: true or false (a position, or 'normal'), and nothing where it says nothing. */
export function cssLook(el: HTMLElement): CssLook {
  const st = el.style as CSSStyleDeclaration | undefined, out: CssLook = {};
  if (!st) return out;
  const weight = st.fontWeight, deco = `${st.textDecoration ?? ''} ${st.textDecorationLine ?? ''}`;
  if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) out.bold = true;
  else if (weight === 'normal' || weight === 'lighter' || Number(weight) > 0) out.bold = false;
  if (st.fontStyle === 'italic') out.italic = true;
  else if (st.fontStyle === 'normal') out.italic = false;
  // (a link's own underline is its look, not the text's)
  if (/underline/.test(deco)) { if (el.tagName !== 'A') out.underline = true; } else if (/\bnone\b/.test(deco)) out.underline = false;
  if (st.verticalAlign === 'sub' || st.verticalAlign === 'super') out.valign = st.verticalAlign;
  else if (st.verticalAlign === 'baseline') out.valign = 'normal';
  return out;
}
