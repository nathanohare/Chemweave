// Conditional formatting and tables in Excel files, as the Office Open XML standard writes them
// (ECMA-376 part 1: 18.3.1.10 conditionalFormatting, 18.3.1.18 dataBar, 18.3.1.49 iconSet,
// 18.3.1.16 colorScale, 18.8.17 dxf, 18.5 tables). What only Excel 2010 and later
// say (solid data bars, Automatic limits, star icons) goes in the worksheet's extLst (MS-XLSX), and what
// Excel's file can't say at all (our own table colours) is kept in this program's part of the file.

import { xml, xmlAttr, hex6, kid, kids, onOff } from './ooxml';
import { mainXml, keptWithDxfs, withDxfs, X14_NS, XM_NS } from './xlsx-view';
import type { CondFormat, CfRule, CfLook, CfValue, CfOp, IconSetName } from '../sheet/conditional';
import { newCondFormat, isTrueFalse, ruleHome, betweenFormula } from '../sheet/conditional';
import type { TableDef } from '../sheet/table-styles';
import { Range, parseRange, cellName, rangeName, keyOf } from '../sheet/refs';
import type { Sheet } from '../sheet/workbook';
import { tokenize, formulaRefs, shiftFormula } from '../sheet/formula';
import { fileFormula, readFileFormula } from '../sheet/array-formulas';
import { mapPlain } from '../sheet/formula-parts';
import { minOf } from './min-max';

// ---------------------------------------------------------------- writing

/** A highlight look as a "differential format" (dxf): only what it changes. */
export function dxfXml(l: CfLook): string {
  // (one set off, over cells that have it on, is said with its value: ECMA-376 part 1, 18.8.2 b, 18.8.26 i, 18.4.13 u)
  const on = (tag: string, v: boolean | undefined, off: string) => (v === undefined ? '' : v ? `<${tag}/>` : `<${tag} val="${off}"/>`);
  const font = `${on('b', l.bold, '0')}${on('i', l.italic, '0')}${on('u', l.underline, 'none')}${l.color ? `<color rgb="FF${hex6(l.color)}"/>` : ''}${l.fileLook?.font ?? ''}`;
  return `<dxf>${font ? `<font>${font}</font>` : ''}${l.fileLook?.numFmt ?? ''}${l.fileFill && l.fileFill.fill === l.fill ? l.fileFill.xml : l.fill ? `<fill><patternFill><bgColor rgb="FF${hex6(l.fill)}"/></patternFill></fill>` : ''}${l.fileLook?.alignment ?? ''}${l.fileLook?.border ?? ''}${l.fileLook?.protection ?? ''}</dxf>`;
}

const CF_OPS: Record<CfOp, string> = { gt: 'greaterThan', ge: 'greaterThanOrEqual', lt: 'lessThan', le: 'lessThanOrEqual', eq: 'equal', ne: 'notEqual', between: 'between', notBetween: 'notBetween' };
const ICON_NAMES: Record<Exclude<IconSetName, 'stars'>, string> = { arrows: '3Arrows', lights: '3TrafficLights1', marks: '3Symbols', flags: '3Flags' };

const cfvo = (v: CfValue | undefined, fallback: 'min' | 'max'): string => {
  const t = !v || v.type === 'auto' ? fallback : v.type;
  return t === 'min' || t === 'max' ? `<cfvo type="${t}"/>` : `<cfvo type="${t}" val="${v?.value ?? 0}"/>`;
};
const formulaValue = (v: number | string): string => (typeof v === 'number' ? String(v) : isTrueFalse(v) ? v.trim().toUpperCase() : `"${String(v).replace(/"/g, '""')}"`);
const quoteText = (t: string) => `"${t.replace(/"/g, '""')}"`;

/** The formula Excel gives a rule on text, for the first cell of its cells (without its =). */
function textTest(op: (CfRule & { kind: 'text' })['op'], text: string, first: string): string {
  const t = quoteText(text);
  return op === 'contains' ? `NOT(ISERROR(SEARCH(${t},${first})))` : op === 'notContains' ? `ISERROR(SEARCH(${t},${first}))`
    : op === 'begins' ? `LEFT(${first},LEN(${t}))=${t}` : `RIGHT(${first},LEN(${t}))=${t}`;
}

/** The same test with the letters counted, as some programs write it: LEFT(A1,2)="be" (one of the forms read, never written). */
const countedTest = (op: (CfRule & { kind: 'text' })['op'], text: string, first: string): string =>
  textTest(op, text, first).replace(`LEN(${quoteText(text)})`, () => String(text.length));

/** The worksheet extension holding Excel 2010's own copies of conditional formatting rules ([MS-XLSX], the x14 conditionalFormattings extension). */
const CF_EXT = '{78C0D931-6437-407d-A8EE-F0AAD7539E65}';
/** The rule extension naming a rule's Excel 2010 copy by its id ([MS-XLSX], the x14:id extension). */
const CF_ID_EXT = '{B025F937-C7B1-47D3-B67F-A62EFF666E3E}';

/** A data bar's limit as Excel 2010's copy of the rule gives it (x14:cfvo, [MS-XLSX]): Automatic where none is set. */
const x14Cfvo = (v: CfValue | undefined, auto: 'autoMin' | 'autoMax'): string => {
  const t = !v || v.type === 'auto' ? auto : v.type;
  return t === 'min' || t === 'max' || t === auto ? `<x14:cfvo type="${t}"/>` : `<x14:cfvo type="${t}"><xm:f>${v?.value ?? 0}</xm:f></x14:cfvo>`;
};

/**
 * The worksheet's extension (an ext of its extLst) with the rules' Excel 2010 copies that
 * condFormatsXml put in `x14` ('' for none): a data bar's Solid Fill can be said only there.
 */
export function condFormatsExt(x14: readonly string[]): string {
  return x14.length ? `<ext uri="${CF_EXT}" xmlns:x14="${X14_NS}"><x14:conditionalFormattings>${x14.join('')}</x14:conditionalFormattings></ext>` : '';
}

/**
 * The conditionalFormatting elements of a sheet. `dxf` gives a look's number in the styles part;
 * `fn` spells a formula rule's formula (without its =) as Excel saves it (_xlfn., _xlpm.). A data
 * bar with Solid Fill or an Automatic limit is also given to Excel as Excel 2010 and later save it ([MS-XLSX] 2.6.21
 * x14:dataBar gradient="0", and x14:cfvo's autoMin and autoMax), named by an id from the rule's own extLst; those copies go in `x14`,
 * for the worksheet's extLst (condFormatsExt).
 */
export function condFormatsXml(rules: CondFormat[], dxf: (l: CfLook) => number, fn: (f: string) => string = (f) => f, x14: string[] = []): string {
  let priority = 0;
  return rules.map((cf) => {
    if (!cf.ranges.length) return '';
    priority++;
    const sqref = cf.ranges.map(rangeName).join(' ');
    // (Excel works a rule's formula out from the top-left corner of all its ranges, whichever is listed first)
    const home = ruleHome(cf.ranges), first = cellName(home.row, home.col);
    const stop = cf.stop ? ' stopIfTrue="1"' : '';
    const r = cf.rule;
    const withLook = (attrs: string, body = '') => {
      const look = (r as { look?: CfLook }).look ?? {};
      return `<cfRule ${attrs} dxfId="${dxf(look)}" priority="${priority}"${stop}>${body}</cfRule>`;
    };
    // an id of the rule's own in the sheet, as a GUID
    const id = `{6C1B0D5E-0000-4000-8000-${priority.toString(16).toUpperCase().padStart(12, '0')}}`;
    let rule = '';
    switch (r.kind) {
      case 'scale':
        rule = `<cfRule type="colorScale" priority="${priority}"${stop}><colorScale>${r.stops.map((s, i) => cfvo(s.at, i === 0 ? 'min' : 'max')).join('')}${r.stops.map((s) => `<color rgb="FF${hex6(s.color)}"/>`).join('')}</colorScale></cfRule>`;
        break;
      case 'bar': {
        const solid = r.gradient === false;
        // (a limit left Automatic can be said only in the copy too: the rule's own part has Lowest Value and Highest Value
        // alone, which draw 90, 95 and 100 from the shortest bar to the longest, not from zero)
        const copy = solid || !r.min || r.min.type === 'auto' || !r.max || r.max.type === 'auto';
        if (copy) {
          // (the bars run the cell's whole width, as here: 10 to 90 percent of it where not said)
          x14.push(`<x14:conditionalFormatting xmlns:xm="${XM_NS}"><x14:cfRule type="dataBar" id="${id}"><x14:dataBar minLength="0" maxLength="100"${solid ? ' gradient="0"' : ''}>${x14Cfvo(r.min, 'autoMin')}${x14Cfvo(r.max, 'autoMax')}` +
            `<x14:negativeFillColor rgb="FFFF0000"/><x14:axisColor rgb="FF000000"/></x14:dataBar></x14:cfRule><xm:sqref>${sqref}</xm:sqref></x14:conditionalFormatting>`);
        }
        const ext = copy ? `<extLst><ext uri="${CF_ID_EXT}" xmlns:x14="${X14_NS}"><x14:id>${id}</x14:id></ext></extLst>` : '';
        rule = `<cfRule type="dataBar" priority="${priority}"${stop}><dataBar${r.barOnly ? ' showValue="0"' : ''}>${cfvo(r.min, 'min')}${cfvo(r.max, 'max')}<color rgb="FF${hex6(r.color)}"/></dataBar>${ext}</cfRule>`;
        break;
      }
      case 'icons': {
        const [a, b] = r.limits ?? [{ type: 'percent', value: 33 }, { type: 'percent', value: 67 }];
        // (Excel's own 3 Stars, which only its Excel 2010 rules have, MS-XLSX x14:iconSet: the rule is there alone, as Excel writes it)
        if (r.set === 'stars') {
          const vo = (v: CfValue, end: 'min' | 'max') => x14Cfvo(v.type === 'auto' ? { type: end } : v, 'autoMin');
          x14.push(`<x14:conditionalFormatting xmlns:xm="${XM_NS}"><x14:cfRule type="iconSet" priority="${priority}"${stop} id="${id}"><x14:iconSet iconSet="3Stars"${r.reverse ? ' reverse="1"' : ''}${r.iconOnly ? ' showValue="0"' : ''}>` +
            `<x14:cfvo type="percent"><xm:f>0</xm:f></x14:cfvo>${vo(a, 'min')}${vo(b, 'max')}</x14:iconSet></x14:cfRule><xm:sqref>${sqref}</xm:sqref></x14:conditionalFormatting>`);
          return '';
        }
        rule = `<cfRule type="iconSet" priority="${priority}"${stop}><iconSet iconSet="${ICON_NAMES[r.set]}"${r.reverse ? ' reverse="1"' : ''}${r.iconOnly ? ' showValue="0"' : ''}>` +
          `<cfvo type="percent" val="0"/>${cfvo(a, 'min')}${cfvo(b, 'max')}</iconSet></cfRule>`;
        break;
      }
      case 'cells': {
        const two = r.op === 'between' || r.op === 'notBetween';
        rule = withLook(`type="cellIs" operator="${CF_OPS[r.op]}"`, `<formula>${xml(formulaValue(r.value))}</formula>${two ? `<formula>${xml(formulaValue(r.value2 ?? r.value))}</formula>` : ''}`);
        break;
      }
      case 'text': {
        const [type, op] = r.op === 'contains' ? ['containsText', 'containsText'] : r.op === 'notContains' ? ['notContainsText', 'notContains']
          : r.op === 'begins' ? ['beginsWith', 'beginsWith'] : ['endsWith', 'endsWith'];
        rule = withLook(`type="${type}" operator="${op}" text="${xmlAttr(r.text)}"`, `<formula>${xml(textTest(r.op, r.text, first))}</formula>`);
        break;
      }
      case 'top':
        rule = withLook(`type="top10" rank="${r.n}"${r.percent ? ' percent="1"' : ''}${r.bottom ? ' bottom="1"' : ''}`);
        break;
      case 'average':
        rule = withLook(`type="aboveAverage"${r.below ? ' aboveAverage="0"' : ''}${r.equal ? ' equalAverage="1"' : ''}${r.stdDev ? ` stdDev="${r.stdDev}"` : ''}`);
        break;
      case 'duplicates':
        rule = withLook(`type="${r.unique ? 'uniqueValues' : 'duplicateValues'}"`);
        break;
      case 'blank':
        rule = withLook(`type="${r.not ? 'notContainsBlanks' : 'containsBlanks'}"`, `<formula>${xml(`LEN(TRIM(${first}))${r.not ? '>' : '='}0`)}</formula>`);
        break;
      case 'formula':
        rule = withLook('type="expression"', `<formula>${xml(fn(r.formula.replace(/^=/, '')))}</formula>`);
        break;
    }
    return `<conditionalFormatting sqref="${sqref}">${rule}</conditionalFormatting>`;
  }).join('');
}

/**
 * A column name as Excel writes it in a table part: characters an attribute can't hold as they
 * are (a line break) as _xHHHH_, and a typed "_x0041_" kept from reading as one.
 */
const columnName = (n: string) => xml(n.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_').replace(/[\u0000-\u001F]/g, (c) => `_x${c.charCodeAt(0).toString(16).padStart(4, '0')}_`));

/** A table's link to the data query that fills it, while the table is in the place and has the columns it had in the file. */
export const queryHolds = (t: TableDef, names: string[]): boolean =>
  !!t.query && t.header && rangeName(t.range) === t.query.ref && names.length === t.query.columns.length && names.every((n, i) => n === t.query!.columns[i].name);

/**
 * A table part. `names` are the header texts (as written in the header cells); `totals` what each
 * totals-row cell holds. A table a data query fills (TableDef.query) is written as one while
 * queryHolds.
 */
export function tableXml(t: TableDef, id: number, names: string[], totals: (string | { formula: string; array?: boolean } | null)[] | null, autoFilter: string, addDxf: (dxf: string) => number): string {
  const R = t.range;
  // a table a query fills: its columns' ids, as its query table part refers to them
  const query = queryHolds(t, names) ? t.query! : null;
  const columns = names.map((n, i) => {
    const tot = totals?.[i];
    // a calculated column's formula, which Excel fills new rows with
    const calc = t.columns?.find((c) => c.name.toLowerCase() === n.toLowerCase())?.calc ?? '';
    const q = query?.columns[i];
    const head = q
      ? `<tableColumn id="${xml(q.id)}"${q.uniqueName !== undefined ? ` uniqueName="${xml(q.uniqueName)}"` : ''} name="${columnName(n)}"${q.fieldId !== undefined ? ` queryTableFieldId="${xml(q.fieldId)}"` : ''}`
      : `<tableColumn id="${i + 1}" name="${columnName(n)}"`;
    if (!tot) return calc ? `${head}>${calc}</tableColumn>` : `${head}/>`;
    if (typeof tot === 'string') return calc ? `${head} totalsRowLabel="${xmlAttr(tot)}">${calc}</tableColumn>` : `${head} totalsRowLabel="${xmlAttr(tot)}"/>`;
    return `${head} totalsRowFunction="custom">${calc}<totalsRowFormula${tot.array ? ' array="1"' : ''}>${xml(tot.formula.replace(/^=/, ''))}</totalsRowFormula></tableColumn>`;
  }).join('');
  const info = tableStyleXml(t);
  return `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${id}" name="${xml(t.name)}" displayName="${xml(t.name)}" ref="${rangeName(R)}"` +
    `${query ? ' tableType="queryTable"' : ''}${t.header ? '' : ' headerRowCount="0"'}${t.totals ? ' totalsRowCount="1"' : ' totalsRowShown="0"'}>` +
    // (a table without a header row has no filter buttons)
    (t.header ? autoFilter + withDxfs(t.sortState, t.sortDxfs, addDxf) : '') +
    `<tableColumns count="${names.length}">${columns}</tableColumns>${info}</table>`;
}

const tableStyleXml = (t: TableDef) =>
  `<tableStyleInfo${t.style !== 'none' ? ` name="${xml(t.style)}"` : ''} showFirstColumn="${t.firstCol ? 1 : 0}" showLastColumn="${t.lastCol ? 1 : 0}" showRowStripes="${t.bandRows ? 1 : 0}" showColumnStripes="${t.bandCols ? 1 : 0}"/>`;

// ---------------------------------------------------------------- reading

/** The parts of a dxf's font a look here holds. */
const FONT_READ = new Set(['b', 'i', 'u', 'color']);

/** A rule with the numbers its test or its limits compare with changed by `fn` (dates counted from another day). */
export function withRuleNumbers(cf: CondFormat, fn: (v: number) => number): CondFormat {
  const r = cf.rule;
  const value = <T extends number | string | undefined>(v: T): T => (typeof v === 'number' ? fn(v) as T : v);
  const at = <T extends CfValue | undefined>(v: T): T => (v?.type === 'num' && v.value !== undefined ? { ...v, value: fn(v.value) } : v);
  switch (r.kind) {
    case 'cells': return { ...cf, rule: { ...r, value: value(r.value), ...(r.value2 !== undefined ? { value2: value(r.value2) } : {}) } };
    case 'scale': return { ...cf, rule: { ...r, stops: r.stops.map((s) => ({ ...s, at: at(s.at) })) } };
    case 'bar': return { ...cf, rule: { ...r, ...(r.min ? { min: at(r.min) } : {}), ...(r.max ? { max: at(r.max) } : {}) } };
    case 'icons': return r.limits ? { ...cf, rule: { ...r, limits: [at(r.limits[0]), at(r.limits[1])] } } : cf;
    default: return cf;
  }
}

/** An element of a font that shows nothing in Excel: an old setting for wide text, or a look said to be off. */
const SHOWS_NOTHING = /^<(?:(?:condense|extend)\b[^<>]*|\w+ val="(?:0|false|none)"\/)>$/;

/** Whether a look has something shown in Excel and not here (what it only turns off, or old settings for wide text, doesn't count). */
export function hidesLook(look: CfLook | undefined): boolean {
  const { font, ...more } = look?.fileLook ?? {};
  return Object.keys(more).length > 0 || (!!look?.fileFill && look.fileFill.fill === look.fill) || (font?.match(/<[^<>]*>/g) ?? []).some((tag) => !SHOWS_NOTHING.test(tag));
}

/** The highlight looks (dxfs) of a styles part. `colour` reads a colour element. */
export function readDxfs(styles: Document | null, colour: (el: Element | null) => string | undefined): CfLook[] {
  if (!styles) return [];
  return kids(kid(styles.documentElement, 'dxfs'), 'dxf').map((d) => {
    const look: CfLook = {};
    const font = kid(d, 'font');
    if (font) {
      // (on unless val says off: 0 or false, ECMA-376 Part 1, 18.8.2 b and 22.9.2.1 ST_OnOff; an
      // underline unless it is none, 18.4.13 u)
      // (one said to be off turns it off in cells that have it; one not said leaves the cell's own)
      const on = (name: string) => { const v = kid(font, name)?.getAttribute('val'); return onOff(v, true) && !(name === 'u' && v === 'none'); };
      if (kid(font, 'b')) look.bold = on('b');
      if (kid(font, 'i')) look.italic = on('i');
      if (kid(font, 'u')) look.underline = on('u');
      const c = colour(kid(font, 'color'));
      if (c) look.color = c;
    }
    const pf = kid(d, 'fill', 'patternFill');
    if (pf) {
      const c = colour(kid(pf, 'bgColor')) ?? colour(kid(pf, 'fgColor'));
      if (c) look.fill = c;
    }
    // (a pattern or a gradient shows here as its background color, or as nothing: kept as the file has it)
    const pattern = pf?.getAttribute('patternType'), gradient = kid(d, 'fill', 'gradientFill');
    if (gradient || (pattern && pattern !== 'solid' && pattern !== 'none')) look.fileFill = { xml: `<fill>${mainXml((gradient ?? pf)!)}</fill>`, ...(look.fill ? { fill: look.fill } : {}) };
    // what a look here can't hold: kept as the file has it
    const excel: NonNullable<CfLook['fileLook']> = {};
    const more = kids(font).filter((x) => !FONT_READ.has(x.localName)).map((x) => mainXml(x)).join('');
    if (more) excel.font = more;
    for (const name of ['numFmt', 'alignment', 'border', 'protection'] as const) { const el = kid(d, name); if (el) excel[name] = mainXml(el); }
    if (Object.keys(excel).length) look.fileLook = excel;
    return look;
  });
}

/**
 * A limit of a color scale, data bar or icon set (18.3.1.11 cfvo), or null for one that is a cell or a formula
 * (val="$D$1", or type="formula"; the Excel 2010 copy, x14:cfvo, has it in an xm:f instead of val), which this program can't hold: another limit in its place would shade the
 * cells differently and be saved over the author's. Null too for a number that isn't there.
 */
const readCfvo = (el: Element): CfValue | null => {
  const type = el.getAttribute('type') ?? 'min';
  if (type === 'min' || type === 'max') return { type };
  if (type === 'autoMin' || type === 'autoMax') return { type: 'auto' };
  const text = (el.getAttribute('val') ?? kid(el, 'f')?.textContent ?? '').trim(), val = Number(text);
  if (!text || !Number.isFinite(val)) return null;
  if (type === 'num' || type === 'percent' || type === 'percentile') return { type, value: val };
  // (a formula that is only a number is that number)
  return type === 'formula' ? { type: 'num', value: val } : null;
};

const BACK_OPS: Record<string, CfOp> = Object.fromEntries(Object.entries(CF_OPS).map(([k, v]) => [v, k as CfOp]));
const BACK_ICONS: Record<string, IconSetName> = { '3Arrows': 'arrows', '3ArrowsGray': 'arrows', '3TrafficLights1': 'lights', '3TrafficLights2': 'lights', '3Signs': 'lights', '3Symbols': 'marks', '3Symbols2': 'marks', '3Flags': 'flags', '3Stars': 'stars' };

const readValue = (f: string | null | undefined): number | string => {
  const t = (f ?? '').trim();
  if (/^".*"$/s.test(t)) return t.slice(1, -1).replace(/""/g, '"');
  return t !== '' && Number.isFinite(Number(t)) ? Number(t) : t;
};

/** Is a cell rule's operand a number, TRUE or FALSE, or text in quotes (what a 'cells' rule holds)? */
const isLiteral = (f: string): boolean => {
  const t = f.trim();
  return /^"(?:[^"]|"")*"$/s.test(t) || isTrueFalse(t) || (t !== '' && Number.isFinite(Number(t)));
};

const OP_SIGNS: Partial<Record<CfOp, string>> = { gt: '>', ge: '>=', lt: '<', le: '<=', eq: '=', ne: '<>' };

/** A cellIs rule as a formula rule: its first cell compared with the operands (between takes them either way round, as text too; an empty cell counts as 0, which MIN and MAX leave out). */
function cellIsFormula(op: CfOp, first: string, formulas: string[]): string | null {
  const [a, b] = formulas.map((f) => f.trim());
  if (!a) return null;
  if (op === 'between' || op === 'notBetween') {
    if (!b) return null;
    return betweenFormula(op, first, `(${a})`, `(${b})`);
  }
  return `=${first}${OP_SIGNS[op]}(${a})`;
}

/** An icon set rule (its iconSet element, or the Excel 2010 one), or null for a set or a limit this program can't hold. */
function readIconSet(is: Element | null): CfRule | null {
  const set = BACK_ICONS[is?.getAttribute('iconSet') ?? '3TrafficLights1'];
  const vos = kids(is, 'cfvo');
  // (custom="1", MS-XLSX x14:iconSet: each icon chosen by itself, from any set)
  if (!set || vos.length !== 3 || onOff(is?.getAttribute('custom'))) return null;
  const low = readCfvo(vos[1]), high = readCfvo(vos[2]);
  if (!low || !high) return null;
  return { kind: 'icons', set, limits: [low, high], ...(onOff(is?.getAttribute('reverse')) ? { reverse: true } : {}), ...(!onOff(is?.getAttribute('showValue'), true) ? { iconOnly: true } : {}) };
}

/** The ranges of a list of them (A1:A5 C1:C5). */
const rangesOf = (sqref: string): Range[] => sqref.trim().split(/\s+/).map((s) => parseRange(s)).filter((r): r is Range => !!r);

/** The most characters of XML kept for what this program doesn't show of the looks of a workbook's rules, counted for each rule that has them. */
export const MAX_RULE_XML = 30_000_000;

/** The conditional formatting of a worksheet, highest priority first. Rules this program can't hold are counted in `skipped`. */
export function readCondFormats(ws: Element, dxfs: CfLook[], colour: (el: Element | null) => string | undefined, room: { left: number } = { left: MAX_RULE_XML }): { rules: CondFormat[]; skipped: number; cut: boolean } {
  let cut = false;
  // (each rule is saved with its look whole: thousands with one gradient of thousands of colors would be more than a file can hold)
  const lookOf = (id: number): CfLook => {
    const look = dxfs[id] ?? {}, { fileFill, fileLook, ...plain } = look;
    if (!fileFill && !fileLook) return look;
    const size = (fileFill?.xml.length ?? 0) + Object.values(fileLook ?? {}).reduce((n, x) => n + x.length, 0);
    if (size > room.left) { cut = true; return plain; }
    room.left -= size;
    return look;
  };
  const found: { priority: number; cf: CondFormat }[] = [];
  let skipped = 0;
  const x14Id = (c: Element): string | undefined => {
    for (const ext of kids(kid(c, 'extLst'), 'ext')) { const t = kid(ext, 'id')?.textContent?.trim(); if (t) return t.toUpperCase(); }
    return undefined;
  };
  // the Excel 2010 copies of data bars (MS-XLSX 2.6.21 x14:dataBar), in the worksheet's extLst: Solid Fill
  // (gradient="0") and Automatic limits are said only there. Each is named by the id in the rule's own extLst
  const bars14 = new Map<string, Element>();
  // and the rules Excel writes nowhere else (3 Stars, 3 Triangles, 5 Boxes, a set of chosen icons, a rule reading another sheet)
  const only14: { rule: Element; sqref: string }[] = [];
  const named = new Set(kids(ws, 'conditionalFormatting').flatMap((x) => kids(x, 'cfRule')).map(x14Id));
  for (const ext of kids(kid(ws, 'extLst'), 'ext')) {
    for (const cfs of kids(ext, 'conditionalFormattings')) for (const x of kids(cfs, 'conditionalFormatting')) for (const r of kids(x, 'cfRule')) {
      const id = r.getAttribute('id'), db = kid(r, 'dataBar');
      if (id && db && r.getAttribute('type') === 'dataBar') bars14.set(id.toUpperCase(), db);
      if (!id || !named.has(id.toUpperCase())) only14.push({ rule: r, sqref: kid(x, 'sqref')?.textContent ?? '' });
    }
  }
  for (const el of kids(ws, 'conditionalFormatting')) {
    const ranges = rangesOf(el.getAttribute('sqref') ?? '');
    if (!ranges.length) continue;
    for (const c of kids(el, 'cfRule')) {
      const look = lookOf(Number(c.getAttribute('dxfId') ?? -1));
      const type = c.getAttribute('type');
      // (in this program's spelling: Excel's _xlfn. and _xlpm. prefixes off)
      // (a leading = some writers add is not part of the formula: Excel writes none, ECMA-376 Part 1, 18.3.1.43)
      const formulas = kids(c, 'formula').map((f) => readFileFormula((f.textContent ?? '').trim().replace(/^=/, '')).slice(1));
      let rule: CfRule | null = null;
      switch (type) {
        case 'colorScale': {
          const cs = kid(c, 'colorScale');
          const vos = kids(cs, 'cfvo'), cols = kids(cs, 'color');
          const ats = vos.map(readCfvo);
          if (vos.length >= 2 && cols.length === vos.length && ats.every((v) => v !== null)) rule = { kind: 'scale', stops: ats.map((v, i) => ({ at: v!, color: colour(cols[i]) ?? '#ffffff' })) };
          break;
        }
        case 'dataBar': {
          const db = kid(c, 'dataBar');
          const id = x14Id(c), db14 = id ? bars14.get(id) : undefined;
          // (Lowest and Highest Value in the rule's own part are also what Excel writes for Automatic: its Excel 2010 copy says which)
          const vos = kids(db, 'cfvo'), vos14 = kids(db14, 'cfvo');
          const limit = (i: number) => { const v = vos[i] ? readCfvo(vos[i]) : undefined; return vos14.length === 2 && (!v || v.type === 'min' || v.type === 'max') ? readCfvo(vos14[i]) : v; };
          const min = limit(0), max = limit(1);
          if (min === null || max === null) break;
          rule = { kind: 'bar', color: colour(kid(db, 'color')) ?? '#638ec6', gradient: onOff(db14?.getAttribute('gradient'), true),
            ...(min && min.type !== 'auto' ? { min } : {}), ...(max && max.type !== 'auto' ? { max } : {}), ...(!onOff(db?.getAttribute('showValue'), true) ? { barOnly: true } : {}) };
          break;
        }
        case 'iconSet':
          rule = readIconSet(kid(c, 'iconSet'));
          break;
        case 'cellIs': {
          const op = BACK_OPS[c.getAttribute('operator') ?? ''];
          if (!op) break;
          // (the text "TRUE" in quotes isn't the value TRUE, which a cell rule here takes the word for: a formula rule says which)
          if (formulas.every(isLiteral) && !formulas.some((f) => /^\s*"\s*(?:true|false)\s*"\s*$/i.test(f))) {
            rule = { kind: 'cells', op, value: readValue(formulas[0]), ...(formulas[1] !== undefined ? { value2: readValue(formulas[1]) } : {}), look };
          } else {
            // compared with a cell or a formula ("greater than $B$1"): the same test as a formula rule,
            // from the first cell as Excel works it out (a cell rule here holds only a number or text); a formula rule is worked
            // out from the top-left corner of all its ranges, so the cell compared is named from there, not from the first range's
            const formula = cellIsFormula(op, cellName(minOf(ranges.map((R) => R.r1)), minOf(ranges.map((R) => R.c1))), formulas);
            if (formula) rule = { kind: 'formula', formula, look };
          }
          break;
        }
        case 'containsText': case 'notContainsText': case 'beginsWith': case 'endsWith': {
          const op = type === 'containsText' ? 'contains' : type === 'notContainsText' ? 'notContains' : type === 'beginsWith' ? 'begins' : 'ends';
          const text = c.getAttribute('text');
          // The text attribute says the words only of a rule on typed words. "Text that Contains =$D$1" is in the
          // rule's formula alone, which is the one Excel tests: kept as that formula where it isn't the one the
          // words would give (18.3.1.10; brackets apart, which some programs put round each part)
          const bare = (f: string) => sameFormula(f).replace(/[()]/g, '');
          const top = cellName(minOf(ranges.map((R) => R.r1)), minOf(ranges.map((R) => R.c1)));
          if (formulas[0] && (text === null || ![cellName(ranges[0].r1, ranges[0].c1), top].some((at) => [textTest, countedTest].some((test) => bare(test(op, text, at)) === bare(formulas[0]))))) rule = { kind: 'formula', formula: '=' + formulas[0], look };
          else if (text !== null) rule = { kind: 'text', op, text, look };
          break;
        }
        case 'top10':
          rule = { kind: 'top', n: Number(c.getAttribute('rank') ?? 10), ...(onOff(c.getAttribute('percent')) ? { percent: true } : {}), ...(onOff(c.getAttribute('bottom')) ? { bottom: true } : {}), look };
          break;
        case 'aboveAverage': {
          const sd = Number(c.getAttribute('stdDev') ?? 0);
          rule = { kind: 'average', ...(!onOff(c.getAttribute('aboveAverage'), true) ? { below: true } : {}), ...(sd > 0 && Number.isInteger(sd) ? { stdDev: sd } : {}), ...(onOff(c.getAttribute('equalAverage')) ? { equal: true } : {}), look };
          break;
        }
        case 'duplicateValues': case 'uniqueValues':
          rule = { kind: 'duplicates', ...(type === 'uniqueValues' ? { unique: true } : {}), look };
          break;
        case 'containsBlanks': case 'notContainsBlanks':
          rule = { kind: 'blank', ...(type === 'notContainsBlanks' ? { not: true } : {}), look };
          break;
        case 'expression':
          if (formulas[0]) rule = { kind: 'formula', formula: '=' + formulas[0], look };
          break;
      }
      if (!rule) { skipped++; continue; }
      found.push({ priority: Number(c.getAttribute('priority') ?? 9999), cf: newCondFormat(ranges, rule, onOff(c.getAttribute('stopIfTrue'))) });
    }
  }
  for (const { rule: c, sqref } of only14) {
    const ranges = rangesOf(sqref);
    if (!ranges.length) continue;
    const rule = c.getAttribute('type') === 'iconSet' ? readIconSet(kid(c, 'iconSet')) : null;
    if (!rule) { skipped++; continue; }
    found.push({ priority: Number(c.getAttribute('priority') ?? 9999), cf: newCondFormat(ranges, rule, onOff(c.getAttribute('stopIfTrue'))) });
  }
  found.sort((a, b) => a.priority - b.priority);
  return { rules: found.map((f) => f.cf), skipped, cut };
}

/** How many cells of a calculated column longer than `CALC_ALL` are asked for its formula, spread over all of it; a shorter one's are all asked. */
const CALC_CELLS = 1000, CALC_ALL = 3000;
/** Steps of this part of a column (the golden ratio's) spread evenly over it and never fall in with formulas that take turns, every other row say; the first `CALC_CELLS` are different rows of any column longer than `CALC_ALL`. */
const GOLDEN = (Math.sqrt(5) - 1) / 2;

/**
 * A table's columns with each calculated column's formula (calculatedColumnFormula, written for the table's first record) as its cells
 * have it: one that reads cells by their address was read for where they were in the file, and its cells follow a table, or cells
 * they read, moved since. Null when none is another that most of its cells have. `write`: a cell's formula as the file has it, null for one it can't have.
 * `room`: how many cells may still be asked. A cell is in one table at most, so a sheet's tables need no more than its cells; those a damaged file puts one over another ask no more than that.
 */
export function columnFormulas(s: Sheet, t: TableDef, names: readonly string[], write: (formula: string) => string | null, room = { cells: s.cells.size }): TableDef['columns'] | null {
  const first = t.range.r1 + (t.header ? 1 : 0), rows = (t.totals ? t.range.r2 - 1 : t.range.r2) - first + 1, asked = rows > CALC_ALL ? CALC_CELLS : rows;
  let changed = false;
  // (a damaged file can say one column thousands of times: its cells are asked once)
  const done = new Set<number>(), places = new Map<string, number>();
  names.forEach((n, i) => { if (!places.has(n.toLowerCase())) places.set(n.toLowerCase(), i); });
  const same = (f: string) => mapPlain(f.replace(/^\s*=/, ''), (x) => x.replace(/\s+/g, '').toLowerCase());
  const columns = t.columns?.map((col) => {
    const at = col.calc ? places.get(col.name.toLowerCase()) ?? -1 : -1;
    const [, open, , close] = /^(<[^>]*>)([^<]*)(<\/[^>]*>)$/.exec(col.calc ?? '') ?? [];
    if (at < 0 || !open || done.has(at)) return col;
    done.add(at);
    const saved = new DOMParser().parseFromString(col.calc!, 'application/xml').documentElement.textContent ?? '';
    if (!formulaRefs(saved).length) return col;
    // the formulas its cells have, each as the first record's
    const found = new Map<string, { text: string; n: number }>(), was = same(saved);
    for (let i = 0; i < asked; i++) {
      const r = first + (asked < rows ? Math.floor(((i * GOLDEN) % 1) * rows) : i);
      const cell = s.cells.get(keyOf(r, t.range.c1 + at));
      if (!cell?.input?.startsWith('=') || cell.array) continue;
      if (room.cells-- <= 0) return col;
      const text = write(shiftFormula(cell.input, first - r, 0));
      // (one that reads above its own row has nothing to read as the first record's, and one that lost its cells is no column's)
      if (text === null || /#REF!/i.test(text)) continue;
      const key = same(text), had = found.get(key);
      if (key === was) return col;
      if (had) had.n++; else found.set(key, { text, n: 1 });
    }
    // (one that most records have: a cell or two typed over by hand say nothing of what a new row gets)
    const most = [...found.values()].find((x) => x.n * 2 > asked);
    if (!most) return col;
    changed = true;
    return { ...col, calc: `${open}${xml(most.text.replace(/^=/, ''))}${close}` };
  });
  return changed ? columns! : null;
}

/**
 * A table part: the table, and its filter element (for the sheet's filter). `query` is the query
 * table part of a table a data query fills (Excel's tableType="queryTable"), when it can be kept.
 */
export function readTable(doc: Document, id: number, query?: string | null, dxfs: Element[] = []): { table: TableDef; autoFilter: Element | null } | null {
  const t = doc.documentElement;
  const range = parseRange(t.getAttribute('ref') ?? '');
  if (!range) return null;
  const info = kid(t, 'tableStyleInfo');
  const on = (name: string, dflt = false) => (info?.hasAttribute(name) ? info.getAttribute(name) === '1' || info.getAttribute(name) === 'true' : dflt);
  const table: TableDef = {
    id,
    name: t.getAttribute('displayName') ?? t.getAttribute('name') ?? `Table${id}`,
    range,
    style: info?.getAttribute('name') ?? 'none',
    header: t.getAttribute('headerRowCount') !== '0',
    bandRows: on('showRowStripes', true),
    ...(Number(t.getAttribute('totalsRowCount') ?? 0) > 0 ? { totals: true } : {}),
    ...(on('showColumnStripes') ? { bandCols: true } : {}),
    ...(on('showFirstColumn') ? { firstCol: true } : {}),
    ...(on('showLastColumn') ? { lastCol: true } : {}),
  };
  // the columns' names as the file has them (_xHHHH_ for a character such as a line break), and calculated columns
  const columns = kids(kid(t, 'tableColumns'), 'tableColumn').map((c) => {
    const calc = kid(c, 'calculatedColumnFormula');
    const name = (c.getAttribute('name') ?? '').replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
    return { name, ...(calc?.textContent ? { calc: mainXml(calc).replace(/^(<[^>]*>)\s*=/, '$1') } : {}) };
  });
  if (columns.some((c) => c.calc) || !table.header) table.columns = columns;
  if (table.header && !kid(t, 'autoFilter')) table.noFilter = true;
  const sort = kid(t, 'sortState');
  const sortKept = sort ? keptWithDxfs(sort, dxfs) : undefined;
  if (sortKept) {
    table.sortState = sortKept.xml;
    if (sortKept.dxfs) table.sortDxfs = sortKept.dxfs;
  }
  if (query && t.getAttribute('tableType') === 'queryTable' && table.header) {
    const attr = (c: Element, name: string) => c.getAttribute(name) ?? undefined;
    table.query = {
      xml: query, ref: rangeName(range),
      columns: kids(kid(t, 'tableColumns'), 'tableColumn').map((c, i) => ({ name: columns[i].name, id: c.getAttribute('id') ?? String(i + 1), uniqueName: attr(c, 'uniqueName'), fieldId: attr(c, 'queryTableFieldId') })),
    };
  }
  return { table, autoFilter: kid(t, 'autoFilter') };
}

/**
 * A formula as Excel may save it again unchanged: spaces gone, names, functions and references in
 * capitals, and the prefixes Excel adds to newer functions (_xlfn.) left off; text in quotes as is.
 */
function sameFormula(f: string): string {
  try {
    return tokenize(f.trim().replace(/^=/, '')).map((t) => (t.t === 'ws' ? '' : t.t === 'str' ? t.s : t.s.toUpperCase().replace(/^_XLFN\.(_XLWS\.)?/, ''))).join('');
  } catch {
    return f.toUpperCase();
  }
}

/** A rule as Excel's file says it: its cells, its test and its limits, and its look as a dxf. */
function ruleKey(cf: CondFormat): string {
  const { look, ...rest } = cf.rule as CfRule & { look?: CfLook };
  return JSON.stringify([cf.ranges.map(rangeName).join(' '), !!cf.stop, rest, look ? dxfXml(look) : ''], (k, v) => (typeof v === 'string' && (k === 'formula' || v.startsWith('=')) ? sameFormula(v) : v));
}

/** Rules as reading them back from what they are written as gives them (what Excel's file says of them). */
function asWritten(rules: CondFormat[]): CondFormat[] {
  const looks: CfLook[] = [];
  // (formulas spelled as the writer spells them: @ left out, as Excel works these out anyway)
  const x14: string[] = [];
  const body = condFormatsXml(rules, (l) => looks.push(l) - 1, (f) => fileFormula(f, false), x14);
  const ext = condFormatsExt(x14);
  const doc = new DOMParser().parseFromString(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${body}${ext ? `<extLst>${ext}</extLst>` : ''}</worksheet>`, 'application/xml');
  const colour = (el: Element | null) => { const rgb = el?.getAttribute('rgb'); return rgb && /^[0-9a-f]{6,8}$/i.test(rgb) ? '#' + rgb.slice(-6).toLowerCase() : undefined; };
  return readCondFormats(doc.documentElement, looks, colour).rules;
}

/**
 * Do Excel's rules (`excel`, as read) say what ours (`ours`) say once written, so the saved copy of
 * our own can be used? Their cells, tests, limits, colors and looks are compared, so a rule
 * changed in Excel (a threshold, a color) is Excel's.
 */
export function sameRules(excel: CondFormat[], ours: CondFormat[]): boolean {
  return ruleMatches(excel, ours)?.every(Boolean) ?? false;
}

/**
 * Which of Excel's rules (`excel`, as read) say what ours (`ours`, in the same order) say once
 * written, rule by rule; null when they are not the same rules (a rule added, taken out or moved
 * in Excel), when none of ours can be paired with Excel's. `older`: the file was saved here before
 * what olderRule leaves out was given to Excel, so Excel's copy never said it and ours stays.
 */
export function ruleMatches(excel: CondFormat[], ours: CondFormat[], older = false): boolean[] | null {
  if (excel.length !== ours.length || !ours.length) return null;
  const written = asWritten(ours);
  if (written.length !== excel.length) return null;
  const as = (cf: CondFormat) => ruleKey(older ? olderRule(cf) : cf);
  return written.map((x, i) => as(x) === as(excel[i]));
}

/** A rule as files saved here before ModelSheet.cfX14 said it: a data bar's Automatic limits as Lowest and Highest Value, 3 Stars as 3 Symbols. */
function olderRule(cf: CondFormat): CondFormat {
  const r = cf.rule;
  if (r.kind === 'icons' && r.set === 'stars') return { ...cf, rule: { ...r, set: 'marks' } };
  if (r.kind !== 'bar') return cf;
  const { min, max, ...rest } = r;
  return { ...cf, rule: { ...rest, ...(min && min.type !== 'min' ? { min } : {}), ...(max && max.type !== 'max' ? { max } : {}) } };
}
