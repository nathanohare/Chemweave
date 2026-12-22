// The Data tab's analysis tools, as Excel's: Data Analysis (the Analysis ToolPak's nineteen tools,
// each with its window), What-If Analysis (Goal Seek and Data Table) and Solver. Their windows
// float beside the sheet, so cells can be picked into them (see ToolWindow).
import { popupMenu } from './sheet-view';
import { ToolWindow, absText, ONE_CELL } from './tool-window';
import { ask } from './ask';
import { mergeStyle, valueInput } from '../sheet/workbook';
import { calculatedIn, cellHoldsContent } from '../sheet/cell-holds';
import { fitsOnSheet, keyOf, rowOf, colOf, cellName, quoteSheet, rangeName, rangesOverlap, sheetNameProblem } from '../sheet/refs';
import { readRef, refText, newChartId } from '../sheet/chart';
import { isError, maxOf } from '../sheet/values';
import { formatValue } from '../sheet/numfmt';
import { groupsOf, descriptive, histogram, regression, anovaSingle, anovaTwoNoRep, anovaTwoRep, tTest, fTest, zTest, matrix, movingAverage, expSmoothing, rankPercentile, sample, randomNumbers, seededRandom, fourier, } from '../sheet/analysis-tools';
import { goalSeek, dataTableRef, newDataTableId } from '../sheet/what-if';
import { defaultModel, modelNames, modelFromNames, isSolverName } from '../sheet/solver';
import { runSolver, keepAnswer, answerReport, constraintText } from '../sheet/solver-sheet';
/** The ToolPak's tools, in Excel's order. */
const TOOLS = [
    'Anova: Single Factor', 'Anova: Two-Factor With Replication', 'Anova: Two-Factor Without Replication', 'Correlation', 'Covariance',
    'Descriptive Statistics', 'Exponential Smoothing', 'F-Test Two-Sample for Variances', 'Fourier Analysis', 'Histogram', 'Moving Average',
    'Random Number Generation', 'Rank and Percentile', 'Regression', 'Sampling', 't-Test: Paired Two Sample for Means',
    't-Test: Two-Sample Assuming Equal Variances', 't-Test: Two-Sample Assuming Unequal Variances', 'z-Test: Two Sample for Means',
];
/** A box's number, or the default when it is empty or not a number (0 is a number). */
function numberOr(text, fallback) {
    const x = Number(text.trim());
    return text.trim() && Number.isFinite(x) ? x : fallback;
}
export class SheetAnalysis {
    host;
    /** The tool picked last (the Data Analysis list opens on it). */
    lastTool = 'Descriptive Statistics';
    constructor(host) {
        this.host = host;
    }
    get view() {
        return this.host.view;
    }
    get wb() {
        return this.host.view.wb;
    }
    /** Cells were picked on the sheet: an open tool window takes them. */
    selectionChanged() {
        const w = ToolWindow.open;
        const s = this.view.sheet;
        if (!w || !s)
            return;
        w.picked(this.view.sel.range, s.name !== w.home ? s.name : null);
    }
    /** The selection as a range box shows it (empty when it's one empty cell). */
    selText() {
        const s = this.view.sheet;
        const R = this.view.sel.range;
        if (R.r1 === R.r2 && R.c1 === R.c2 && s.value(R.r1, R.c1) === null)
            return '';
        // (a selection running past the cells in use as far as its last filled cell; nothing on a blank sheet)
        const used = s.chartableIn(R);
        return used ? absText(used, null) : '';
    }
    window(title, cls = '') {
        const w = new ToolWindow(title, cls);
        w.home = this.view.sheet ?? null;
        // the window stays open beside the sheet: it works on the workbook (and sheet) it was opened for, not another one shown since
        w.bind(() => this.view.wb, this.view.wb, this.view.sheet);
        return w;
    }
    /** A range box's cells (on the window's sheet unless it names another). */
    cells(text, what) {
        const home = this.view.wb?.sheetNamed(ToolWindow.open?.home ?? '') ?? this.view.sheet;
        if (!text.trim())
            return `Enter the ${what}.`;
        const got = readRef(this.wb, text.trim().startsWith('=') ? text.trim() : `=${text.trim()}`, home);
        return got ?? `The ${what} "${text}" isn't a block of cells.`;
    }
    /** The values of a block (cut at the last row and column in use). */
    values(at) {
        const s = at.sheet, R = at.range;
        const r2 = Math.min(R.r2, Math.max(R.r1, s.lastRow)), c2 = Math.min(R.c2, Math.max(R.c1, s.lastCol));
        const out = [];
        for (let r = R.r1; r <= r2; r++) {
            const row = [];
            for (let c = R.c1; c <= c2; c++)
                row.push(s.value(r, c));
            out.push(row);
        }
        return out;
    }
    numberOf(inp, what, check) {
        const x = Number(inp.value.trim());
        if (!inp.value.trim() || !Number.isFinite(x) || (check && !check(x)))
            return `${what}: enter a number${check ? ' in range' : ''}.`;
        return x;
    }
    // ---------------------------------------------------------------- Data Analysis
    /** Data > Data Analysis: pick a tool. */
    dataAnalysis() {
        const s = this.view.sheet;
        if (!s || s.dashboard)
            return;
        const w = this.window('Data Analysis', 'tool-picker');
        const list = document.createElement('select');
        list.size = 12;
        list.className = 'tool-list';
        for (const t of TOOLS)
            list.add(new Option(t, t, false, t === this.lastTool));
        w.note('Analysis Tools');
        w.body.append(list);
        list.addEventListener('dblclick', () => w.form.requestSubmit());
        w.actions('Open', () => {
            const t = list.value;
            this.lastTool = t;
            // the tool's own window takes this one's place
            setTimeout(() => this.openTool(t));
            return null;
        });
        w.show();
        list.focus();
    }
    /** The output options every tool has: Output Range or New Worksheet Ply. */
    outputGroup(w, rangeOnly = false) {
        const g = w.group('Output options');
        const how = rangeOnly ? null : w.radios('out', [['range', 'Output Range:'], ['sheet', 'New Worksheet Ply:']], 'sheet', g);
        const at = w.ref(rangeOnly ? 'Output Range:' : 'Output range', '', g);
        const ply = rangeOnly ? null : w.text('New sheet name', '', g);
        // typing in a box picks its option, as in Excel
        at.addEventListener('focus', () => { if (how)
            how.inputs[0].checked = true; });
        at.addEventListener('input', () => { if (how)
            how.inputs[0].checked = true; });
        ply?.addEventListener('focus', () => { if (how)
            how.inputs[1].checked = true; });
        return () => {
            if (how?.get() === 'sheet') {
                const name = ply.value.trim() || this.wb.newSheetName();
                const problem = sheetNameProblem(name, this.wb.sheets.map((s) => s.name));
                if (problem)
                    return problem;
                return { newSheet: name };
            }
            const c = this.cells(at.value, 'output range');
            if (typeof c === 'string')
                return c;
            return { sheet: c.sheet, at: { row: c.range.r1, col: c.range.c1 } };
        };
    }
    /** Input range, grouped by columns or rows, labels in the first row. */
    inputGroup(w, grouping = true, labelsText = 'Labels in first row') {
        const g = w.group('Input');
        const input = w.ref('Input Range:', this.selText(), g);
        const by = grouping ? w.radios('by', [['cols', 'Columns'], ['rows', 'Rows']], 'cols', g) : null;
        if (by)
            by.inputs[0].parentElement.parentElement.prepend(Object.assign(document.createElement('span'), { textContent: 'Grouped By: ', className: 'muted' }));
        const labels = w.check(grouping ? 'Labels in first row (or column)' : labelsText, false, g);
        return { input, byRows: () => by?.get() === 'rows', labels };
    }
    /** The groups of an input range. */
    groups(text, byRows, labels) {
        const c = this.cells(text, 'input range');
        if (typeof c === 'string')
            return c;
        return groupsOf(this.values(c), byRows, labels);
    }
    openTool(t) {
        switch (t) {
            case 'Descriptive Statistics': return this.descriptiveWindow();
            case 'Histogram': return this.histogramWindow();
            case 'Regression': return this.regressionWindow();
            case 'Anova: Single Factor': return this.anovaSingleWindow();
            case 'Anova: Two-Factor With Replication': return this.anovaRepWindow();
            case 'Anova: Two-Factor Without Replication': return this.anovaNoRepWindow();
            case 'Correlation':
            case 'Covariance': return this.matrixWindow(t);
            case 'Exponential Smoothing':
            case 'Moving Average': return this.smoothingWindow(t);
            case 'F-Test Two-Sample for Variances':
            case 't-Test: Paired Two Sample for Means':
            case 't-Test: Two-Sample Assuming Equal Variances':
            case 't-Test: Two-Sample Assuming Unequal Variances':
            case 'z-Test: Two Sample for Means':
                return this.twoSampleWindow(t);
            case 'Fourier Analysis': return this.fourierWindow();
            case 'Random Number Generation': return this.randomWindow();
            case 'Rank and Percentile': return this.rankWindow();
            case 'Sampling': return this.samplingWindow();
        }
    }
    descriptiveWindow() {
        const w = this.window('Descriptive Statistics');
        const inp = this.inputGroup(w);
        const out = this.outputGroup(w);
        const g = w.group('Show');
        const summary = w.check('Summary statistics', true, g);
        const conf = w.check('Confidence Level for Mean:', false, g);
        const level = w.num('Level', 95, g, '%');
        const large = w.check('Kth Largest:', false, g);
        const kl = w.num('K', 1, g);
        const small = w.check('Kth Smallest:', false, g);
        const ks = w.num('K', 1, g);
        w.actions('Run', () => {
            const gs = this.groups(inp.input.value, inp.byRows(), inp.labels.checked);
            if (typeof gs === 'string')
                return gs;
            const lv = conf.checked ? this.numberOf(level, 'Confidence level', (x) => x > 0 && x < 100) : undefined;
            if (typeof lv === 'string')
                return lv;
            const r = descriptive(gs, { summary: summary.checked, confidence: lv, kLargest: large.checked ? Number(kl.value) : undefined, kSmallest: small.checked ? Number(ks.value) : undefined });
            return this.write(r, out(), 'Descriptive Statistics');
        });
        w.show();
    }
    histogramWindow() {
        const w = this.window('Histogram');
        const g = w.group('Input');
        const input = w.ref('Input Range:', this.selText(), g);
        const bins = w.ref('Bin Range:', '', g);
        const labels = w.check('Labels', false, g);
        const out = this.outputGroup(w);
        const pareto = w.check('Pareto (sorted histogram)');
        const cum = w.check('Cumulative Percentage');
        const chart = w.check('Chart Output');
        w.actions('Run', () => {
            const gs = this.groups(input.value, false, labels.checked);
            if (typeof gs === 'string')
                return gs;
            const data = gs.flatMap((x) => x.values).filter((v) => v !== null);
            let binVals, binLabel;
            if (bins.value.trim()) {
                const bg = this.groups(bins.value, false, labels.checked);
                if (typeof bg === 'string')
                    return `Bin Range: ${bg}`;
                binVals = bg.flatMap((x) => x.values).filter((v) => v !== null);
                if (labels.checked)
                    binLabel = bg[0]?.label;
            }
            const r = histogram(data, { bins: binVals, binLabel, pareto: pareto.checked, cumulative: cum.checked });
            return this.write(r, out(), 'Histogram', chart.checked ? 'histogram' : undefined);
        });
        w.show();
    }
    regressionWindow() {
        const w = this.window('Regression');
        const g = w.group('Input');
        const y = w.ref('Input Y Range:', '', g);
        const x = w.ref('Input X Range:', '', g);
        const labels = w.check('Labels', false, g);
        const zero = w.check('Constant is Zero', false, g);
        const conf = w.check('Confidence Level', false, g);
        const level = w.num('Level', 95, g, '%');
        const out = this.outputGroup(w);
        const rg = w.group('Residuals');
        const res = w.check('Residuals', false, rg);
        const std = w.check('Standardized Residuals', false, rg);
        const ng = w.group('Normal Probability');
        const normal = w.check('Normal Probability (the table for the plot)', false, ng);
        w.actions('Run', () => {
            const yc = this.cells(y.value, 'input Y range');
            if (typeof yc === 'string')
                return yc;
            const xc = this.cells(x.value, 'input X range');
            if (typeof xc === 'string')
                return xc;
            if (yc.range.c2 !== yc.range.c1)
                return 'The input Y range must be one column.';
            const yg = groupsOf(this.values(yc), false, labels.checked);
            const xg = groupsOf(this.values(xc), false, labels.checked);
            if (typeof yg === 'string')
                return yg;
            if (typeof xg === 'string')
                return xg;
            const lv = conf.checked ? this.numberOf(level, 'Confidence level', (v) => v > 0 && v < 100) : 95;
            if (typeof lv === 'string')
                return lv;
            const r = regression(yg[0].values, xg.map((gx) => gx.values), {
                yLabel: labels.checked ? yg[0].label : undefined, xLabels: labels.checked ? xg.map((gx) => gx.label) : undefined,
                zeroConstant: zero.checked, confidence: lv, residuals: res.checked, standardResiduals: std.checked, normalProbability: normal.checked,
            });
            return this.write(r, out(), 'Regression');
        });
        w.show();
    }
    alpha(w, into) {
        return w.num('Alpha:', 0.05, into);
    }
    anovaSingleWindow() {
        const w = this.window('Anova: Single Factor');
        const inp = this.inputGroup(w);
        const a = this.alpha(w);
        const out = this.outputGroup(w);
        w.actions('Run', () => {
            const al = this.numberOf(a, 'Alpha', (v) => v > 0 && v < 1);
            if (typeof al === 'string')
                return al;
            const gs = this.groups(inp.input.value, inp.byRows(), inp.labels.checked);
            if (typeof gs === 'string')
                return gs;
            return this.write(anovaSingle(gs, al), out(), 'Anova');
        });
        w.show();
    }
    anovaRepWindow() {
        const w = this.window('Anova: Two-Factor With Replication');
        const g = w.group('Input');
        const input = w.ref('Input Range:', this.selText(), g);
        const per = w.num('Rows per sample:', 2, g);
        const a = this.alpha(w, g);
        w.info('Select the column labels too (first row) and the sample labels (first column), as Excel does.');
        const out = this.outputGroup(w);
        w.actions('Run', () => {
            const al = this.numberOf(a, 'Alpha', (v) => v > 0 && v < 1);
            if (typeof al === 'string')
                return al;
            const p = this.numberOf(per, 'Rows per sample', (v) => v >= 2);
            if (typeof p === 'string')
                return p;
            const c = this.cells(input.value, 'input range');
            if (typeof c === 'string')
                return c;
            return this.write(anovaTwoRep(this.values(c), p, al), out(), 'Anova');
        });
        w.show();
    }
    anovaNoRepWindow() {
        const w = this.window('Anova: Two-Factor Without Replication');
        const g = w.group('Input');
        const input = w.ref('Input Range:', this.selText(), g);
        const labels = w.check('Labels', false, g);
        const a = this.alpha(w, g);
        const out = this.outputGroup(w);
        w.actions('Run', () => {
            const al = this.numberOf(a, 'Alpha', (v) => v > 0 && v < 1);
            if (typeof al === 'string')
                return al;
            const c = this.cells(input.value, 'input range');
            if (typeof c === 'string')
                return c;
            let block = this.values(c);
            let colLabels = [], rowLabels = [];
            if (labels.checked) {
                colLabels = block[0].slice(1).map((v) => String(v ?? ''));
                rowLabels = block.slice(1).map((r) => String(r[0] ?? ''));
                block = block.slice(1).map((r) => r.slice(1));
            }
            if (block.some((r) => r.some((v) => typeof v !== 'number')))
                return 'Every cell of the input needs a number (check Labels if the first row and column are labels).';
            const nums = block;
            if (!labels.checked) {
                rowLabels = nums.map((_, i) => `Row ${i + 1}`);
                colLabels = nums[0].map((_, j) => `Column ${j + 1}`);
            }
            return this.write(anovaTwoNoRep(nums, rowLabels, colLabels, al), out(), 'Anova');
        });
        w.show();
    }
    matrixWindow(t) {
        const w = this.window(t);
        const inp = this.inputGroup(w);
        const out = this.outputGroup(w);
        w.actions('Run', () => {
            const gs = this.groups(inp.input.value, inp.byRows(), inp.labels.checked);
            if (typeof gs === 'string')
                return gs;
            return this.write(matrix(gs, t === 'Correlation' ? 'correlation' : 'covariance'), out(), t);
        });
        w.show();
    }
    smoothingWindow(t) {
        const w = this.window(t);
        const g = w.group('Input');
        const input = w.ref('Input Range:', this.selText(), g);
        const param = t === 'Moving Average' ? w.num('Interval:', 3, g) : w.num('Damping factor:', 0.3, g);
        const labels = w.check('Labels', false, g);
        const out = this.outputGroup(w, true);
        const chart = w.check('Chart Output');
        const errs = w.check('Standard Errors');
        w.actions('Run', () => {
            const c = this.cells(input.value, 'input range');
            if (typeof c === 'string')
                return c;
            if (c.range.r1 !== c.range.r2 && c.range.c1 !== c.range.c2)
                return 'The input range must be one row or one column.';
            // cut at the last row and column in use, as values() does: a whole column is a million rows
            const R = { ...c.range, r2: Math.min(c.range.r2, Math.max(c.range.r1, c.sheet.lastRow)), c2: Math.min(c.range.c2, Math.max(c.range.c1, c.sheet.lastCol)) };
            const target = out();
            if (typeof target === 'string')
                return target;
            if (!('sheet' in target))
                return 'Enter the output range.';
            const p = this.numberOf(param, t === 'Moving Average' ? 'Interval' : 'Damping factor');
            if (typeof p === 'string')
                return p;
            // a reference to each input cell, as the output's formulas read them
            const prefix = c.sheet !== target.sheet ? `${quoteSheet(c.sheet.name)}!` : '';
            const refs = [];
            const skip = labels.checked ? 1 : 0;
            if (R.c1 === R.c2)
                for (let r = R.r1 + skip; r <= R.r2; r++)
                    refs.push(`${prefix}${cellName(r, R.c1)}`);
            else
                for (let col = R.c1 + skip; col <= R.c2; col++)
                    refs.push(`${prefix}${cellName(R.r1, col)}`);
            const r = t === 'Moving Average' ? movingAverage(refs, p, errs.checked) : expSmoothing(refs, p, errs.checked);
            if (typeof r === 'string')
                return r;
            // the forecasts' own cells, for the formulas that read them
            const at = target.at;
            const own = (i) => cellName(at.row + i, at.col);
            for (const row of r.cells)
                for (let j = 0; j < row.length; j++) {
                    const v = row[j];
                    if (v && typeof v === 'object' && 'f' in v)
                        row[j] = { f: v.f.replace(/%OUT(\d+)/g, (_, i) => own(Number(i))) };
                }
            return this.write(r, target, t, chart.checked ? { kind: 'line', actual: { sheet: c.sheet, range: skip ? (R.c1 === R.c2 ? { ...R, r1: R.r1 + 1 } : { ...R, c1: R.c1 + 1 }) : R } } : undefined);
        });
        w.show();
    }
    twoSampleWindow(t) {
        const w = this.window(t);
        const g = w.group('Input');
        const v1 = w.ref('Variable 1 Range:', '', g);
        const v2 = w.ref('Variable 2 Range:', '', g);
        const isF = t.startsWith('F-Test'), isZ = t.startsWith('z-Test');
        const diff = isF ? null : w.num('Hypothesized Mean Difference:', 0, g);
        const var1 = isZ ? w.num('Variable 1 Variance (known):', '', g) : null;
        const var2 = isZ ? w.num('Variable 2 Variance (known):', '', g) : null;
        const labels = w.check('Labels', false, g);
        const a = this.alpha(w, g);
        const out = this.outputGroup(w);
        w.actions('Run', () => {
            const al = this.numberOf(a, 'Alpha', (v) => v > 0 && v < 1);
            if (typeof al === 'string')
                return al;
            const g1 = this.groups(v1.value, false, labels.checked);
            if (typeof g1 === 'string')
                return `Variable 1: ${g1}`;
            const g2 = this.groups(v2.value, false, labels.checked);
            if (typeof g2 === 'string')
                return `Variable 2: ${g2}`;
            // each range read as one list of numbers (by columns)
            const one = (gs, i) => ({ label: labels.checked ? gs[0]?.label ?? `Variable ${i}` : `Column ${i}`, values: gs.flatMap((x) => x.values) });
            const a1 = one(g1, 1), a2 = one(g2, 2);
            const d = diff ? Number(diff.value || 0) : 0;
            let r;
            if (isF)
                r = fTest(a1, a2, al);
            else if (isZ)
                r = zTest(a1, a2, Number(var1.value), Number(var2.value), d, al);
            else
                r = tTest(t.includes('Paired') ? 'paired' : t.includes('Unequal') ? 'unequal' : 'equal', a1, a2, d, al);
            return this.write(r, out(), t.split(':')[0]);
        });
        w.show();
    }
    fourierWindow() {
        const w = this.window('Fourier Analysis');
        const g = w.group('Input');
        const input = w.ref('Input Range:', this.selText(), g);
        const labels = w.check('Labels in First Row', false, g);
        const out = this.outputGroup(w);
        const inv = w.check('Inverse');
        w.actions('Run', () => {
            const c = this.cells(input.value, 'input range');
            if (typeof c === 'string')
                return c;
            const vals = this.values(c).flat();
            if (labels.checked)
                vals.shift();
            return this.write(fourier(vals, inv.checked), out(), 'Fourier Analysis');
        });
        w.show();
    }
    randomWindow() {
        const w = this.window('Random Number Generation');
        const nv = w.num('Number of Variables:', 1);
        const nn = w.num('Number of Random Numbers:', 10);
        const dist = w.select('Distribution:', [['uniform', 'Uniform'], ['normal', 'Normal'], ['bernoulli', 'Bernoulli'], ['binomial', 'Binomial'], ['poisson', 'Poisson'], ['patterned', 'Patterned'], ['discrete', 'Discrete']], 'uniform');
        const pg = w.group('Parameters');
        const seed = w.num('Random Seed:', '');
        const out = this.outputGroup(w);
        let fields = {};
        const params = () => {
            pg.querySelectorAll('label').forEach((x) => x.remove());
            const d = dist.value;
            const f = (k, label, v) => (fields[k] = w.num(label, v, pg));
            fields = {};
            if (d === 'uniform') {
                f('a', 'Between', 0);
                f('b', 'and', 1);
            }
            if (d === 'normal') {
                f('a', 'Mean =', 0);
                f('b', 'Standard deviation =', 1);
            }
            if (d === 'bernoulli')
                f('a', 'p Value =', 0.5);
            if (d === 'binomial') {
                f('a', 'p Value =', 0.5);
                f('b', 'Number of trials =', 10);
            }
            if (d === 'poisson')
                f('a', 'Lambda =', 1);
            if (d === 'patterned') {
                f('a', 'From', 1);
                f('b', 'to', 10);
                f('c', 'in steps of', 1);
                f('d', 'repeating each number', 1);
                f('e', 'repeating each sequence', 1);
            }
            if (d === 'discrete')
                fields.r = w.ref('Value and Probability Input Range:', '', pg);
            nn.disabled = d === 'patterned';
        };
        dist.addEventListener('change', params);
        params();
        w.actions('Run', () => {
            const num = (k) => Number(fields[k]?.value);
            const d = dist.value;
            let spec;
            if (d === 'uniform')
                spec = { kind: 'uniform', from: num('a'), to: num('b') };
            else if (d === 'normal')
                spec = { kind: 'normal', mean: num('a'), sd: num('b') };
            else if (d === 'bernoulli')
                spec = { kind: 'bernoulli', p: num('a') };
            else if (d === 'binomial')
                spec = { kind: 'binomial', p: num('a'), trials: num('b') };
            else if (d === 'poisson')
                spec = { kind: 'poisson', lambda: num('a') };
            else if (d === 'patterned')
                spec = { kind: 'patterned', from: num('a'), to: num('b'), step: num('c'), repeatEach: num('d'), repeatSeq: num('e') };
            else {
                const c = this.cells(fields.r.value, 'value and probability input range');
                if (typeof c === 'string')
                    return c;
                const rows = this.values(c);
                spec = { kind: 'discrete', values: rows.map((r) => Number(r[0])), probs: rows.map((r) => Number(r[1])) };
            }
            const sd = seed.value.trim() ? Number(seed.value) : undefined;
            if (sd !== undefined && !Number.isFinite(sd))
                return 'Random Seed: enter a number, or leave it empty.';
            const vars = nv.value.trim() ? this.numberOf(nv, 'Number of Variables', (x) => Number.isInteger(x) && x >= 1) : 1;
            if (typeof vars === 'string')
                return vars;
            // (the count is not used by a patterned set, whose box is greyed)
            const count = d === 'patterned' ? 1 : this.numberOf(nn, 'Number of Random Numbers', (x) => Number.isInteger(x) && x >= 1);
            if (typeof count === 'string')
                return count;
            return this.write(randomNumbers(spec, vars, count, seededRandom(sd)), out(), 'Random numbers');
        });
        w.show();
    }
    rankWindow() {
        const w = this.window('Rank and Percentile');
        const inp = this.inputGroup(w);
        const out = this.outputGroup(w);
        w.actions('Run', () => {
            const gs = this.groups(inp.input.value, inp.byRows(), inp.labels.checked);
            if (typeof gs === 'string')
                return gs;
            return this.write(rankPercentile(gs), out(), 'Rank and Percentile');
        });
        w.show();
    }
    samplingWindow() {
        const w = this.window('Sampling');
        const g = w.group('Input');
        const input = w.ref('Input Range:', this.selText(), g);
        const labels = w.check('Labels', false, g);
        const mg = w.group('Sampling Method');
        const how = w.radios('how', [['periodic', 'Periodic'], ['random', 'Random']], 'periodic', mg);
        const period = w.num('Period:', 2, mg);
        const count = w.num('Number of Samples:', 10, mg);
        const out = this.outputGroup(w);
        w.actions('Run', () => {
            const gs = this.groups(input.value, false, labels.checked);
            if (typeof gs === 'string')
                return gs;
            const xs = gs.flatMap((x) => x.values).filter((v) => v !== null);
            const periodic = how.get() === 'periodic';
            const n = periodic ? this.numberOf(period, 'Period', Number.isInteger) : this.numberOf(count, 'Number of Samples', (x) => Number.isInteger(x) && x >= 1);
            if (typeof n === 'string')
                return n;
            const r = sample(xs, periodic ? { periodic: n } : { random: n }, seededRandom());
            return this.write(r, out(), 'Sampling');
        });
        w.show();
    }
    // ---------------------------------------------------------------- writing results
    /**
     * Put a tool's results at the output (asking first when that would write over cells in use),
     * with a chart beside them when asked. Returns a problem to show in the window, or null.
     */
    write(r, target, label, chart) {
        if (typeof r === 'string')
            return r;
        if (typeof target === 'string')
            return target;
        const h = r.cells.length, w = maxOf(r.cells.map((x) => x.length), 1);
        const at = 'sheet' in target ? target.at : { row: 0, col: 0 };
        const R = { r1: at.row, c1: at.col, r2: at.row + h - 1, c2: at.col + w - 1 };
        if (!fitsOnSheet(R))
            return 'sheet' in target ? 'The output does not fit on the sheet: choose a cell further up or to the left.' : 'The output is larger than a sheet.';
        const go = () => this.place(r, target, label, chart);
        if ('sheet' in target) {
            const busy = calculatedIn(target.sheet, R) || target.sheet.keysIn(R).some((k) => cellHoldsContent(target.sheet.cells.get(k)));
            if (busy) {
                return ask('Overwrite?', [], { ok: 'Overwrite', note: `Output range ${rangeName(R)} will overwrite existing data. Click Overwrite to replace it.` })
                    .then((ok) => { if (!ok)
                    return 'Choose another output range.'; go(); return null; });
            }
        }
        go();
        return null;
    }
    place(r, target, label, chart) {
        const wb = this.wb;
        const v = this.view;
        v.commitEdit();
        let sheet;
        let at;
        const looks = new Map();
        for (const st of r.styles)
            for (let rr = st.r1; rr <= st.r2; rr++)
                for (let cc = st.c1; cc <= st.c2; cc++) {
                    looks.set(keyOf(rr, cc), mergeStyle(looks.get(keyOf(rr, cc)), st.style) ?? {});
                }
        wb.edit(label, () => {
            if ('newSheet' in target) {
                sheet = wb.addSheet(target.newSheet, wb.active + 1);
                at = { row: 0, col: 0 };
            }
            else
                ({ sheet, at } = target);
            r.cells.forEach((row, i) => row.forEach((val, j) => {
                const style = looks.get(keyOf(i, j));
                const input = val === null ? undefined : typeof val === 'object' && 'f' in val ? val.f : valueInput(val);
                const had = sheet.cell(at.row + i, at.col + j);
                if (input === undefined && !style && !had?.input)
                    return;
                sheet.setCell(at.row + i, at.col + j, { style: mergeStyle(had?.style, style && Object.keys(style).length ? style : undefined), ...(input ? { input } : {}) });
            }));
            // the label column wide enough to read, on a new sheet
            if ('newSheet' in target) {
                const widest = maxOf(r.cells.map((row) => (typeof row[0] === 'string' ? row[0].length : 0)));
                if (widest > 10)
                    sheet.setColWidth(0, Math.min(260, widest * 7 + 12));
            }
            if (chart) {
                const c = this.chartFor(r, sheet, at, chart);
                if (c)
                    sheet.setCharts([...sheet.charts, c]);
            }
        }, v.place());
        if ('newSheet' in target || sheet !== v.sheet)
            v.goSheet(wb.sheets.indexOf(sheet));
        v.select({ r1: at.row, c1: at.col, r2: at.row + r.cells.length - 1, c2: at.col + Math.max(0, (r.cells[0]?.length ?? 1) - 1) });
        v.refresh();
    }
    /** The chart a tool draws beside its results: the histogram's columns, or actual values and forecasts. */
    chartFor(r, sheet, at, chart) {
        const width = maxOf(r.cells.map((x) => x.length));
        if (chart === 'histogram') {
            if (!r.chart)
                return null;
            const rows = { r1: at.row + r.chart.r1, r2: at.row + r.chart.r2 };
            const series = [{ name: 'Frequency', x: refText(sheet.name, { ...rows, c1: at.col, c2: at.col }), y: refText(sheet.name, { ...rows, c1: at.col + 1, c2: at.col + 1 }) }];
            if (r.chart.cumulative)
                series.push({ name: 'Cumulative %', x: series[0].x, y: refText(sheet.name, { ...rows, c1: at.col + 2, c2: at.col + 2 }), as: 'line', secondary: true });
            return {
                id: newChartId(), kind: r.chart.cumulative ? 'combo' : 'column', title: 'Histogram', series, x: { title: 'Bin', grid: false }, y: { title: 'Frequency', grid: true },
                ...(r.chart.cumulative ? { y2: { numFmt: '0%', min: 0, max: 1 } } : {}), legend: r.chart.cumulative ? 'bottom' : 'none',
                at: { row: at.row, col: at.col + width + 1, dx: 0, dy: 0 }, w: 420, h: 260,
            };
        }
        const n = r.cells.length;
        return {
            id: newChartId(), kind: 'line', title: r.cells[0] && chart.actual ? 'Forecast' : '', series: [
                { name: 'Actual', y: refText(chart.actual.sheet.name, chart.actual.range) },
                { name: 'Forecast', y: refText(sheet.name, { r1: at.row, c1: at.col, r2: at.row + n - 1, c2: at.col }) },
            ],
            x: { title: 'Data Point', grid: false }, y: { title: 'Value', grid: true }, legend: 'bottom',
            at: { row: at.row, col: at.col + width + 1, dx: 0, dy: 0 }, w: 420, h: 260,
        };
    }
    // ---------------------------------------------------------------- What-If Analysis
    /** Data > What-If Analysis menu. */
    whatIfMenu(x, y) {
        // Data Table is greyed, with the reason as its tooltip, until a table is selected (S15, S85)
        const ref = dataTableRef(this.view.sel.range);
        const m = popupMenu(x, y, [
            ['Goal Seek…', () => this.goalSeekWindow()],
            ['Data Table…', () => this.dataTableWindow(), typeof ref !== 'string'],
        ]);
        if (typeof ref === 'string')
            m.querySelectorAll('button')[1].title = ref;
    }
    /** Goal Seek: find the value of one cell that makes a formula give a target. */
    goalSeekWindow() {
        const s = this.view.sheet;
        if (!s || s.dashboard)
            return;
        const w = this.window('Goal Seek', 'goal-seek');
        const set = w.ref('Set cell:', s.formulas.has(keyOf(this.view.sel.active.r, this.view.sel.active.c)) ? absText({ r1: this.view.sel.active.r, c1: this.view.sel.active.c, r2: this.view.sel.active.r, c2: this.view.sel.active.c }, null) : '', undefined, ONE_CELL);
        const to = w.num('To value:', '');
        const by = w.ref('By changing cell:', '', undefined, ONE_CELL);
        w.actions('Solve', () => {
            const a = this.cells(set.value, 'set cell'), b = this.cells(by.value, 'changing cell');
            if (typeof a === 'string')
                return a;
            if (typeof b === 'string')
                return b;
            const one = (x) => x.range.r1 === x.range.r2 && x.range.c1 === x.range.c2;
            if (!one(a) || !one(b))
                return 'Each reference must be one cell.';
            if (a.sheet !== b.sheet)
                return 'The two cells must be on the same sheet.';
            const sh = a.sheet;
            const fk = keyOf(a.range.r1, a.range.c1), ck = keyOf(b.range.r1, b.range.c1);
            if (!sh.formulas.has(fk))
                return 'Cell must contain a formula.';
            if (sh.formulas.has(ck))
                return 'Cell must contain a value (the changing cell can\'t hold a formula).';
            const target = this.numberOf(to, 'To value');
            if (typeof target === 'string')
                return 'Invalid value: enter the number the formula should reach.';
            const start = sh.values.get(ck);
            const x0 = typeof start === 'number' ? start : 0;
            const f = (x) => this.wb.whatIf([{ s: sh, key: ck, value: x }], () => { const v = sh.values.get(fk); return typeof v === 'number' ? v : NaN; });
            const res = goalSeek(f, target, x0);
            // the status window: keep the answer (OK) or put the cell back (Cancel)
            const st = this.window('Goal Seek Status');
            st.note(`Goal Seeking with Cell ${cellName(a.range.r1, a.range.c1)} ${res.found ? 'found a solution.' : 'may not have found a solution.'}`, '');
            st.note(`Target value: ${formatValue(target).text}`, '');
            st.note(`Current value: ${formatValue(res.y, sh.styleAt(a.range.r1, a.range.c1)?.numFmt).text}`, '');
            st.note(`${cellName(b.range.r1, b.range.c1)} = ${+res.x.toPrecision(15)}`, 'muted');
            // as in Excel, the sheet shows the answer while the status shows; Cancel takes it back, leaving
            // nothing to undo (OK keeps this one step)
            const was = sh.cell(b.range.r1, b.range.c1);
            const preview = this.wb.preview('Goal Seek', () => sh.setCell(b.range.r1, b.range.c1, { ...was, input: String(+res.x.toPrecision(15)) }), { sheet: sh, sel: b.range });
            this.view.refresh();
            let kept = false;
            st.onClose = () => {
                if (kept)
                    return;
                // (when something else was done since, the cell is put back as a step of its own)
                // (and only while the cell still holds the answer: a value typed since is the person's)
                if (!preview.retract() && sh.cell(b.range.r1, b.range.c1)?.input === String(+res.x.toPrecision(15)))
                    this.wb.edit('Goal Seek (canceled)', () => sh.setCell(b.range.r1, b.range.c1, { ...was }), { sheet: sh, sel: b.range });
                this.view.refresh();
            };
            st.actions('Keep Solution', () => { kept = true; });
            setTimeout(() => st.show());
            return null;
        });
        w.show();
    }
    /** Data Table: select the table (values, formulas and the result cells), then give its input cell(s). */
    dataTableWindow() {
        const s = this.view.sheet;
        if (!s || s.dashboard)
            return;
        const sel = this.view.sel.range;
        const ref = dataTableRef(sel);
        if (typeof ref === 'string') {
            this.host.flash(ref, 7000);
            return;
        }
        const w = this.window('Data Table');
        w.note(`The table: ${rangeName(sel)}.`);
        w.info('Put the input values in the top row (row input cell) or left column (column input cell), and the formula in the other, or in the top-left corner for two input cells.');
        const row = w.ref('Row input cell:', '', undefined, ONE_CELL);
        const col = w.ref('Column input cell:', '', undefined, ONE_CELL);
        w.actions('Apply', () => {
            const read = (inp, what) => {
                if (!inp.value.trim())
                    return null;
                const c = this.cells(inp.value, what);
                if (typeof c === 'string')
                    return c;
                if (c.sheet !== s)
                    return 'Input cell reference is not valid: it must be on this sheet.';
                if (c.range.r1 !== c.range.r2 || c.range.c1 !== c.range.c2)
                    return 'Input cell reference is not valid: enter one cell.';
                if (s.formulas.has(keyOf(c.range.r1, c.range.c1)))
                    return 'The input cell must hold a value, not a formula.';
                return `=${absText(c.range, null)}`;
            };
            const ri = read(row, 'row input cell'), ci = read(col, 'column input cell');
            if (ri && !ri.startsWith('='))
                return ri;
            if (ci && !ci.startsWith('='))
                return ci;
            if (!ri && !ci)
                return 'Enter a row input cell, a column input cell, or both.';
            if (s.dataTables.some((t) => rangesOverlap(t.ref, ref)))
                return 'This block overlaps another data table.';
            if (!this.wb.sheets.includes(s))
                return 'The sheet this window was opened on is gone.';
            // on the sheet the window was opened on, whichever sheet is showing now
            this.view.commitEdit();
            this.wb.edit('Data Table', () => {
                s.clear(ref, 'contents');
                s.setDataTables([...s.dataTables, { id: newDataTableId(), ref, ...(ri ? { rowInput: ri } : {}), ...(ci ? { colInput: ci } : {}) }]);
            }, { sheet: s, sel: sel });
            this.view.refresh();
            return null;
        });
        w.show();
    }
    // ---------------------------------------------------------------- Solver
    /** Data > Solver: the Solver Parameters window. */
    solverWindow() {
        const s = this.view.sheet;
        if (!s || s.dashboard)
            return;
        const m = modelFromNames(this.wb.names, s) ?? defaultModel();
        const w = this.window('Solver Parameters', 'solver-window');
        const obj = w.ref('Set Objective:', m.objective.replace(/^=/, '') || (s.formulas.has(keyOf(this.view.sel.active.r, this.view.sel.active.c)) ? absText({ r1: this.view.sel.active.r, c1: this.view.sel.active.c, r2: this.view.sel.active.r, c2: this.view.sel.active.c }, null) : ''), undefined, ONE_CELL);
        const goal = w.radios('goal', [['max', 'Max'], ['min', 'Min'], ['value', 'Value Of:']], m.goal);
        const val = w.num('Value', m.value ?? 0);
        const vars = w.ref('By Changing Variable Cells:', m.vars.replace(/^=/, ''));
        const cg = w.group('Subject to the Constraints:');
        const list = document.createElement('select');
        list.size = 6;
        list.className = 'tool-list';
        cg.append(list);
        const constraints = m.constraints.slice();
        const fill = () => {
            list.replaceChildren(...constraints.map((c, i) => new Option(constraintText(c), String(i))));
        };
        fill();
        // the constraint being added or changed
        const lhs = w.ref('Cell Reference:', '', cg);
        const rel = w.select('Relation', [['<=', '<='], ['=', '='], ['>=', '>='], ['int', 'int'], ['bin', 'bin'], ['dif', 'dif']], '<=', cg);
        const rhs = w.ref('Constraint:', '', cg);
        // int, bin and dif have no right-hand side
        const syncRhs = () => { rhs.disabled = ['int', 'bin', 'dif'].includes(rel.value); };
        const conBtns = document.createElement('p');
        conBtns.className = 'tool-row-buttons';
        const btn = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', f); conBtns.append(b); return b; };
        const current = () => {
            if (!lhs.value.trim())
                return 'Enter the constraint\'s cell reference.';
            const r = rel.value;
            const L = this.cells(lhs.value, 'cell reference');
            if (typeof L === 'string')
                return L;
            if (r === 'int' || r === 'bin' || r === 'dif')
                return { lhs: `=${lhs.value.trim().replace(/^=/, '')}`, rel: r };
            if (!rhs.value.trim())
                return 'Enter the constraint (a number, a cell, or a formula).';
            return { lhs: `=${lhs.value.trim().replace(/^=/, '')}`, rel: r, rhs: `=${rhs.value.trim().replace(/^=/, '')}` };
        };
        btn('Add', () => { const c = current(); if (typeof c === 'string') {
            w.error(c);
            return;
        } w.error(null); constraints.push(c); fill(); lhs.value = ''; rhs.value = ''; lhs.focus(); });
        btn('Change', () => { const i = Number(list.value); const c = current(); if (!(i >= 0) || list.selectedIndex < 0) {
            w.error('Select a constraint in the list first.');
            return;
        } if (typeof c === 'string') {
            w.error(c);
            return;
        } constraints[i] = c; fill(); });
        btn('Delete', () => { const i = list.selectedIndex; if (i < 0)
            return; constraints.splice(i, 1); fill(); });
        btn('Reset All', () => { constraints.length = 0; fill(); obj.value = ''; vars.value = ''; });
        cg.append(conBtns);
        list.addEventListener('change', () => {
            const c = constraints[list.selectedIndex];
            if (!c)
                return;
            lhs.value = c.lhs.replace(/^=/, '');
            rel.value = c.rel;
            rhs.value = (c.rhs ?? '').replace(/^=/, '');
            // (setting the relation from here fires no change event)
            syncRhs();
        });
        rel.addEventListener('change', syncRhs);
        const nonNeg = w.check('Make Unconstrained Variables Non-Negative', m.nonNegative);
        const engine = w.select('Select a Solving Method:', [['grg', 'GRG Nonlinear'], ['simplex', 'Simplex LP'], ['evolutionary', 'Evolutionary']], m.engine);
        w.info('GRG Nonlinear for smooth models (curve fitting, yields as smooth functions); Simplex LP for linear ones (amounts, costs, mixtures); Evolutionary for models that jump (IF, LOOKUP, rounding).');
        const og = w.group('Options');
        const precision = w.num('Constraint Precision:', m.precision ?? 0.000001, og);
        const intTol = w.num('Integer Optimality (%):', (m.intTolerance ?? 0.01) * 100, og);
        const maxTime = w.num('Max Time (seconds):', m.maxTime && m.maxTime < 1e6 ? m.maxTime : 30, og);
        const seed = w.num('Random Seed (Evolutionary):', m.seed ?? 0, og);
        const ignoreInt = w.check('Ignore Integer Constraints', !!m.ignoreInt, og);
        const model = () => ({
            ...m,
            objective: obj.value.trim() ? `=${obj.value.trim().replace(/^=/, '')}` : '',
            goal: goal.get(), value: Number(val.value) || 0,
            vars: vars.value.trim() ? `=${vars.value.trim().replace(/^=/, '')}` : '',
            constraints: constraints.slice(), nonNegative: nonNeg.checked, engine: engine.value,
            precision: numberOr(precision.value, 1e-6), intTolerance: numberOr(intTol.value, 1) / 100, maxTime: numberOr(maxTime.value, 30),
            seed: Number(seed.value) || 0, ignoreInt: ignoreInt.checked,
        });
        // Excel takes a Constraint Precision above 0 and below 1 (0 would ask for exact answers and run to Max Time)
        // and a Max Time above 0 (0 would stop before the first try): refused, not quietly made 30 seconds
        // (text that is not a number is refused too, rather than quietly taken as the default; an empty box is the default;
        // a Max Time of a million seconds or more is refused, as the window would show it as 30 the next time)
        const precisionProblem = () => {
            const typed = (box, fallback) => (box.value.trim() ? Number(box.value.trim()) : fallback);
            const p = typed(precision, 1e-6);
            if (!(p > 0 && p < 1))
                return 'Constraint Precision: enter a number above 0 and below 1 (such as 0.000001).';
            const t = typed(maxTime, 30);
            return t > 0 && t < 1e6 ? null : 'Max Time: enter a number of seconds above 0 and below 1,000,000 (such as 30).';
        };
        let solving = false;
        w.actions('Solve', async () => {
            // (the window stays open while it waits: one Solve at a time)
            if (solving)
                return false;
            const bad = precisionProblem();
            if (bad)
                return bad;
            const mm = model();
            if (!mm.objective)
                return 'Enter the objective cell.';
            if (!mm.vars)
                return 'Enter the variable cells.';
            solving = true;
            const go = w.d.querySelector('button.primary');
            if (go)
                go.disabled = true;
            try {
                // the window repaints before the solver holds the page (it can run for Max Time)
                this.host.flash('Solving…', 2000);
                await new Promise((r) => setTimeout(r, 30));
                const run = runSolver(this.wb, s, mm);
                if (typeof run === 'string') {
                    this.saveSolverModel(s, mm);
                    return run;
                }
                // (the model is kept with the answer, in the one step of Solver Results)
                setTimeout(() => this.solverResults(s, mm, run));
                return null;
            }
            finally {
                solving = false;
                if (go)
                    go.disabled = false;
            }
        }, [['Close (Keep Model)', () => { const bad = precisionProblem(); if (bad) {
                    w.error(bad);
                    return;
                } this.saveSolverModel(s, model()); w.close(); }]]);
        w.show();
    }
    /** The sheet's defined names with the Solver model in them, or null when they are as they are. */
    solverNames(s, mm) {
        // the model goes in the sheet's hidden names, as Excel keeps it
        const keep = this.wb.names.filter((n) => !(n.sheet === s && isSolverName(n.name)));
        const next = mm.objective || mm.vars ? [...keep, ...modelNames(mm, s)] : keep;
        const key = (l) => JSON.stringify(l.map((n) => [n.name, n.formula, n.sheet === s]));
        return key(next) !== key(this.wb.names) ? next : null;
    }
    /** Keep the model on its own (Close, a failed run, Cancel in Solver Results), as one step. */
    saveSolverModel(s, mm) {
        // (the model belongs to the sheet it was set up on; not kept when that sheet or workbook is no longer the one showing)
        if (!this.wb.sheets.includes(s))
            return;
        const next = this.solverNames(s, mm);
        if (next)
            this.wb.edit('Solver Model', () => this.wb.setNames(next), this.view.place());
    }
    /** Solver Results: keep the answer or put the values back, and the Answer Report. */
    solverResults(s, m, run) {
        const w = this.window('Solver Results');
        w.note(run.message, run.ok ? 'tool-ok' : 'tool-error-text');
        const keep = w.radios('keep', [['keep', 'Keep Solver Solution'], ['restore', 'Restore Original Values']], run.ok ? 'keep' : 'restore');
        const report = w.check('Answer Report (on a new sheet)', false);
        const objKey = run.built.objective;
        const found = run.result.f * (run.built.sign === -1 ? -1 : 1);
        if (run.ok && m.goal !== 'value')
            w.note(`Objective ${cellName(rowOf(objKey), colOf(objKey))}: ${formatValue(found).text}`, 'muted');
        // as in Excel, the sheet shows the answer while this window is open. That is a preview: Restore
        // or Cancel takes it back and leaves nothing to undo, and OK makes the one step of the run (the
        // model, the answer and the Answer Report together)
        const wb = this.wb, v = this.view;
        const was = run.built.vars.map((k) => ({ k, cell: s.cells.get(k) }));
        // (a cell is put back only while it still holds the answer: a value typed since is the person's)
        const restore = () => { run.built.vars.forEach((k, i) => { if (s.cells.get(k)?.input === String(+run.result.x[i].toPrecision(15)))
            s.setCell(rowOf(k), colOf(k), { ...was[i].cell }); }); };
        let showing = false, finished = false;
        let preview = null;
        /** Take the preview back; false when something else was done since, so it stays as a step. */
        const takeBack = () => {
            const p = preview;
            preview = null;
            showing = false;
            return !p || p.retract();
        };
        const show = (answer) => {
            if (answer === showing)
                return;
            if (answer) {
                preview = wb.preview('Solver', () => keepAnswer(s, run), v.place());
                showing = true;
            }
            else if (!takeBack()) {
                // (something else was done meanwhile: the values go back as a step of their own)
                wb.edit('Restore Original Values', restore, v.place());
            }
            v.refresh();
        };
        show(keep.get() === 'keep');
        for (const inp of keep.inputs)
            inp.addEventListener('change', () => show(keep.get() === 'keep'));
        w.onClose = () => {
            if (finished)
                return;
            finished = true;
            show(false);
            this.saveSolverModel(s, m);
        };
        w.actions('Apply', () => {
            finished = true;
            const wantKeep = keep.get() === 'keep';
            // the report reads the values as they will stand, so it is made while the sheet shows them
            // (the answer is shown again first when it was undone while this window stayed open)
            if (wantKeep && preview && !preview.applied())
                takeBack();
            show(wantKeep);
            const rows = report.checked ? answerReport(s, m, run, new Date()) : null;
            // the preview gives way to the one step of the run (if it can't, because something was done since, it stays as a step of its own)
            takeBack();
            let sheet;
            const names = this.solverNames(s, m);
            wb.edit(wantKeep || rows ? 'Solver' : 'Solver Model', () => {
                if (names)
                    wb.setNames(names);
                if (wantKeep)
                    keepAnswer(s, run);
                if (!rows)
                    return;
                let n = 1;
                while (wb.sheetNamed(`Answer Report ${n}`))
                    n++;
                const made = wb.addSheet(`Answer Report ${n}`, wb.sheets.indexOf(s));
                sheet = made;
                rows.forEach((row, r) => row.forEach((val, c) => {
                    if (val === null || val === undefined)
                        return;
                    made.setCell(r, c, { input: valueInput(val), ...(r === 0 || (typeof val === 'string' && /^(Objective Cell|Variable Cells|Constraints)/.test(val)) ? { style: { bold: true } } : {}) });
                }));
                made.setColWidth(1, 70);
                made.setColWidth(2, 120);
                made.setColWidth(4, 110);
            }, v.place());
            if (sheet)
                v.goSheet(wb.sheets.indexOf(sheet));
            v.refresh();
        });
        w.show();
    }
    /** A short summary of an error value for messages. */
    static errText(v) {
        return isError(v) ? v.code : String(v);
    }
}
