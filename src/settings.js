// The person's own settings (key map and preferences), kept as a small readable JSON file:
// in the desktop app, settings.json in the app's settings folder (on Windows
// %APPDATA%\io.github.nathanohare.chemillustrator); in a browser, the browser's storage for
// this page. Drawings never go here.
import { defaultInkLooks, parseInkLooks } from './design/ink';
import { DEFAULT_FOCAL_PREFS, parseFocalPrefs } from './chem/focal';
import { parseKbLayouts } from './kb/tables';
import { DEFAULT_ORIENT, parseOrient } from './orientation-prefs';
import { DEFAULT_PAGE_LOOK, parsePageLook, readPageTag } from './page-grid';
import { parseQuickParts } from './document/quick-parts';
import { parseDesign } from './document/themes';
import { parseLooks } from './ui/highlight-looks';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { DEFAULT_TYPING } from './text/typing';
import { DEFAULT_AUTO_CHEM_RULES, DEFAULT_CHEM_CHECK_RULES, ISSUE_KINDS } from './text/chemtext';
import { DEFAULT_MODE_COLOURS, parseModeColours } from './ui/mode-colours';
import { parseOwnTemplates } from './chem/templates';
import { parsePalettes } from './palettes';
import { parseFavorites } from './favorites';
import { defaultToolboxes, parseToolboxes } from './ui/toolboxes';
import { parseRibbons } from './ui/ribbon-custom';
import { DEFAULT_SI_PREVIEW, parseSiPreviewLook } from './ui/mode-prefs';
import { DEFAULT_DEPTH_SHADE, readDepthShade } from './render/depth-shade';
import { parseQuick } from './ui/quick-bar';
import { parseOwnStyles, parseModeStyles } from './drawing-styles';
import { DEFAULT_BOND_ENDS, DEFAULT_MAP_BOX, MAP_LOOKS, mapBoxStyle } from './style';
import { ALKYL_LOOKS } from './chem/labels';
import { ELECTRON_METHODS } from './chem/electrons';
import { parseDarkPalettes } from './dark-page';
import { DEFAULT_SCHEME_PREFS, parseSchemePrefs } from './chem/scheme-layout';
import { DEFAULT_ANALYSIS, parseAnalysisPrefs } from './chem/analysis-prefs';
import { DEFAULT_NEWMAN_PREFS, parseNewmanPrefs } from './design/newman-prefs';
import { DEFAULT_STYLE, cleanOptions, knownStyle } from './document/cite-styles';
import { DEFAULT_KEEP, parseKeepPrefs } from './keep/prefs';
import { parseThemes } from './deck/templates';
import { parseRecent } from './text/symbols';
import { DEFAULT_AI, parseAiPrefs, settleAiKeys } from './ai/link';
import { DEFAULT_LIVE, parseLivePrefs } from './live/link';
import { clampUiScale } from './ui/ui-scale';
import { wellFormed } from './io/xml';
import { DEFAULT_CURSOR_AIDS, parseCursorAids } from './editor/cursor-aids';
/**
 * The choices for Settings ▸ General ▸ Save structures in … files as, for each kind of file: Word
 * and PowerPoint get a picture as SVG with a PNG beside it, Excel a PNG only.
 */
export function structuresAsOptions(kind) {
    return [{ value: 'pictures', label: kind === 'xlsx' ? 'Pictures (PNG)' : 'Pictures (SVG and PNG)' }, { value: 'chemdraw', label: 'ChemDraw objects' }];
}
/** Limits for dragging the slide list's edge and the speaker notes' top edge, in pixels. */
export const SLIDE_PANE_MIN = 120, SLIDE_PANE_MAX = 480, NOTES_MIN = 30, NOTES_MAX = 600;
/** The web version starts with the one-row (Simplified) Canvas ribbon; the desktop app starts with Classic. A saved choice always wins. */
/** The web look the settings are up to: main.ts saves this, so each step's migration runs once. */
export const WEB_LOOK = 2;
function webDefaults() {
    try {
        return !isTauri();
    }
    catch {
        return true;
    }
}
export const DEFAULT_SETTINGS = {
    hotkeys: {}, keepHotspotOnBond: true, stickyHotspot: false, fixedLength: true, fixedAngles: true, snapAngleStep: 15, devTools: false, showRoles: true, showAllRoles: false,
    chemTyping: true, autoChemRules: { ...DEFAULT_AUTO_CHEM_RULES }, stereoItalic: true, boldNumbers: false, autoLinks: true, linkCtrlClick: true, spellCheck: true, chemCheck: true, chemCheckRules: { ...DEFAULT_CHEM_CHECK_RULES }, replacements: DEFAULT_TYPING.replacements, dictionary: [],
    modeColours: DEFAULT_MODE_COLOURS, nicknames: {}, templates: [], splitWidth: 0.5, slidePaneWidth: 160, notesHeight: 32, slideNotes: true, scrollBars: true, ribbonCollapsed: false, ribbonAutoFold: false, tabsInMenu: true, menusInFile: webDefaults(), uiScale: 1, titleBar: typeof navigator !== 'undefined' && /Mac/.test(navigator.platform || navigator.userAgent) ? 'system' : 'app', page: { name: 'letter', w: 540, h: 720, grow: true }, welcomed: false, welcomeOff: false, textBar: 'docked', appTheme: 'darkgray', density: 'cozy', shadows: 'light', iconLook: 'mode', iconSet: 'new', shapeInk: 'neutral', oneColumnTools: false, toolCells: 'off', canvasRibbon: webDefaults() ? 'simple' : 'classic', startView: true, enterFinishesText: false, offerFigures: true, templatesOnNew: { document: true, sheet: true, slides: true }, sheetTemplateUnits: 'both', sheetSmilesStructures: true, groupTips: true, toolTips: true, touchMode: 'auto', penInk: false, inkLooks: defaultInkLooks(),
    citeStyle: DEFAULT_STYLE, citeOptions: {}, methylStyle: 'Me', axialStyle: 'RaSa', circledCharges: false, ionCharges: false, unflaggedWedges: 'racemic', saltGroups: false, groupClick: 'group', groupOutline: true, rerouteArrows: true, arrowProducts: true, arrowStartGap: null, arrowEndGap: null, superscriptR: true, superscriptRText: false, alkylLook: 'typed', warnLook: 'box', bondEnds: DEFAULT_BOND_ENDS, mapLook: 'grey', mapBox: { ...DEFAULT_MAP_BOX }, depthShade: { ...DEFAULT_DEPTH_SHADE }, linkLook: 'style', slideTemplate: null, slideThemes: [], askWholeDrawing: true, palettes: [], toolboxes: defaultToolboxes(), ribbons: {}, quickBar: null,
    myStyles: [], modeStyles: {}, darkPage: false, darkPalette: 'Graphite', darkPalettes: [],
    guides: { slides: true, design: true },
    orient: { ...DEFAULT_ORIENT },
    pageLook: { ...DEFAULT_PAGE_LOOK },
    docPins: [],
    docRuler: false,
    docCropMarks: false,
    docWhiteSpace: true,
    siPreview: DEFAULT_SI_PREVIEW,
    sheetFormulaBar: true,
    updateCheck: true, updateChannel: 'latest', pubchemNames: true, convertChemDraw: false, officeStructures: { docx: 'pictures', pptx: 'pictures', xlsx: 'pictures' }, pictureDrawing: true, exportDpi: 300, exportBackground: 'clear', matchStructure: true, fileTypesOffered: false, wordObjectsOffered: false, reviewName: '', skipVersion: null, lastVersion: null, recentFiles: [], recentSymbols: [], highlightLooks: [], formatFavorites: [], quickParts: [], docDesign: null,
    slideRuler: false,
    slidePanes: { warnings: false, analysis: false },
    slideGrid: false,
    rulerUnits: typeof navigator !== 'undefined' && /^[a-z]{2,3}-(US|LR|MM)\b/i.test(navigator.language) ? 'in' : 'cm',
    rulerFrom: 'centre',
    scheme: DEFAULT_SCHEME_PREFS,
    analysis: DEFAULT_ANALYSIS,
    newman: DEFAULT_NEWMAN_PREFS,
    focal: DEFAULT_FOCAL_PREFS,
    keep: DEFAULT_KEEP,
    ai: DEFAULT_AI,
    live: DEFAULT_LIVE,
    kbColumns: {},
    straightenLinear: true,
    cursorAids: { ...DEFAULT_CURSOR_AIDS },
    haptoDelocalized: true,
    electronMethod: 'both',
    webLook: WEB_LOOK,
    toolboxScale: 100,
};
/** The smallest and largest Toolbox Button Size, in percent. */
export const TOOLBOX_SCALE_MIN = 75, TOOLBOX_SCALE_MAX = 250;
/** A Toolbox Button Size as typed or stored: a whole percent within the limits (100 when it is no number). */
export function toolboxScaleOf(v) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    return Number.isFinite(n) ? Math.max(TOOLBOX_SCALE_MIN, Math.min(TOOLBOX_SCALE_MAX, Math.round(n))) : 100;
}
const STORAGE_KEY = 'chem-illustrator.settings';
/** Read settings saved as text, keeping only what makes sense. */
export function parseSettings(text) {
    const s = { ...DEFAULT_SETTINGS, hotkeys: {}, autoChemRules: { ...DEFAULT_AUTO_CHEM_RULES }, chemCheckRules: { ...DEFAULT_CHEM_CHECK_RULES }, replacements: DEFAULT_SETTINGS.replacements.map(([a, b]) => [a, b]), dictionary: [], modeColours: { ...DEFAULT_MODE_COLOURS }, nicknames: {}, templates: [], palettes: [], toolboxes: defaultToolboxes(), ribbons: {}, quickBar: null, myStyles: [], modeStyles: {}, darkPalettes: [], guides: { ...DEFAULT_SETTINGS.guides }, orient: { ...DEFAULT_ORIENT }, pageLook: { ...DEFAULT_PAGE_LOOK }, docPins: [], recentFiles: [], recentSymbols: [], highlightLooks: [], formatFavorites: [], quickParts: [], scheme: { ...DEFAULT_SCHEME_PREFS }, analysis: parseAnalysisPrefs(null), newman: parseNewmanPrefs(null), focal: { ...DEFAULT_FOCAL_PREFS }, siPreview: { ...DEFAULT_SI_PREVIEW }, keep: { ...DEFAULT_KEEP }, ai: { ...DEFAULT_AI }, live: { ...DEFAULT_LIVE, allowed: [] }, kbColumns: {}, officeStructures: { ...DEFAULT_SETTINGS.officeStructures } };
    if (!text)
        return s;
    let raw;
    try {
        raw = JSON.parse(text);
    }
    catch {
        return s;
    }
    if (!raw || typeof raw !== 'object')
        return s;
    const r = raw;
    if (r.hotkeys && typeof r.hotkeys === 'object' && !Array.isArray(r.hotkeys))
        s.hotkeys = r.hotkeys;
    for (const k of ['keepHotspotOnBond', 'stickyHotspot', 'fixedLength', 'fixedAngles', 'devTools', 'showRoles', 'showAllRoles', 'chemTyping', 'stereoItalic', 'boldNumbers', 'autoLinks', 'linkCtrlClick', 'spellCheck', 'scrollBars', 'ribbonCollapsed', 'ribbonAutoFold', 'tabsInMenu', 'menusInFile', 'welcomed', 'welcomeOff', 'groupTips', 'toolTips', 'penInk', 'askWholeDrawing', 'darkPage', 'circledCharges', 'ionCharges', 'saltGroups', 'groupOutline', 'rerouteArrows', 'arrowProducts', 'superscriptR', 'superscriptRText', 'updateCheck', 'pubchemNames', 'convertChemDraw', 'pictureDrawing', 'matchStructure', 'fileTypesOffered', 'wordObjectsOffered'])
        if (typeof r[k] === 'boolean')
            s[k] = r[k];
    if (typeof r.chemCheck === 'boolean')
        s.chemCheck = r.chemCheck;
    else if (typeof r.spellCheck === 'boolean')
        s.chemCheck = r.spellCheck;
    if (r.chemCheckRules && typeof r.chemCheckRules === 'object') {
        const cr = r.chemCheckRules;
        for (const k of ISSUE_KINDS)
            if (typeof cr[k] === 'boolean')
                s.chemCheckRules[k] = cr[k];
    }
    if (r.autoChemRules && typeof r.autoChemRules === 'object') {
        const ar = r.autoChemRules;
        for (const k of ['formula', 'solvent', 'nucleus'])
            if (typeof ar[k] === 'boolean')
                s.autoChemRules[k] = ar[k];
    }
    if (r.snapAngleStep === 10 || r.snapAngleStep === 15 || r.snapAngleStep === 30)
        s.snapAngleStep = r.snapAngleStep;
    if (r.exportDpi === 150 || r.exportDpi === 300 || r.exportDpi === 600)
        s.exportDpi = r.exportDpi;
    if (r.exportBackground === 'clear' || r.exportBackground === 'white')
        s.exportBackground = r.exportBackground;
    for (const k of ['arrowStartGap', 'arrowEndGap'])
        if (typeof r[k] === 'number' && isFinite(r[k]) && r[k] >= 0)
            s[k] = Math.min(50, r[k]);
    if (typeof r.bondEnds === 'number' && isFinite(r.bondEnds))
        s.bondEnds = Math.max(0, Math.min(1, r.bondEnds));
    if (MAP_LOOKS.some((l) => l.value === r.mapLook))
        s.mapLook = r.mapLook;
    // 'peach' (the first default) is the light peach box, now the starting custom format
    else if (r.mapLook === 'peach')
        s.mapLook = 'custom';
    if (r.mapBox !== undefined)
        s.mapBox = mapBoxStyle(r.mapBox);
    if (r.depthShade)
        s.depthShade = readDepthShade(r.depthShade);
    if (r.focal !== undefined)
        s.focal = parseFocalPrefs(r.focal);
    s.inkLooks = parseInkLooks(r.inkLooks);
    if (r.touchMode === 'auto' || r.touchMode === 'on' || r.touchMode === 'off')
        s.touchMode = r.touchMode;
    s.orient = parseOrient(r.orient);
    s.pageLook = parsePageLook(r.pageLook);
    if (r.page === null)
        s.page = null;
    else if (r.page && typeof r.page === 'object') {
        const p = r.page;
        const count = (v) => (typeof v === 'number' && Number.isInteger(v) && v > 1 && v < 1000 ? v : undefined);
        const across = count(p.across), down = count(p.down);
        const grid = readPageTag(p.walls && typeof p.walls === 'object' ? JSON.stringify({ walls: p.walls }) : null);
        if (typeof p.w === 'number' && typeof p.h === 'number' && p.w > 10 && p.h > 10) {
            s.page = { w: p.w, h: p.h, grow: p.grow !== false, ...(typeof p.name === 'string' ? { name: p.name } : {}), ...(across ? { across } : {}), ...(down ? { down } : {}), ...(grid?.walls ? { walls: grid.walls } : {}) };
        }
    }
    if (r.officeStructures && typeof r.officeStructures === 'object') {
        const o = r.officeStructures;
        const as = (v) => (v === 'chemdraw' ? 'chemdraw' : 'pictures');
        s.officeStructures = { docx: as(o.docx), pptx: as(o.pptx), xlsx: as(o.xlsx) };
    }
    if (r.titleBar === 'app' || r.titleBar === 'system')
        s.titleBar = r.titleBar;
    if (typeof r.uiScale === 'number')
        s.uiScale = clampUiScale(r.uiScale);
    if (r.updateChannel === 'stable' || r.updateChannel === 'latest')
        s.updateChannel = r.updateChannel;
    if (typeof r.textBar === 'string' && ['docked', 'floating', 'hidden'].includes(r.textBar))
        s.textBar = r.textBar;
    if (r.canvasRibbon === 'classic' || r.canvasRibbon === 'simple')
        s.canvasRibbon = r.canvasRibbon;
    if (r.appTheme === 'system' || r.appTheme === 'light' || r.appTheme === 'dark' || r.appTheme === 'darkgray')
        s.appTheme = r.appTheme;
    if (r.density === 'snug' || r.density === 'cozy' || r.density === 'normal' || r.density === 'standard' || r.density === 'large')
        s.density = r.density;
    // ('compact' was the old name for the default, now Cozy)
    else if (r.density === 'compact')
        s.density = 'cozy';
    if (r.shadows === 'light' || r.shadows === 'strong' || r.shadows === 'off')
        s.shadows = r.shadows;
    if (r.iconLook === 'mode' || r.iconLook === 'kind')
        s.iconLook = r.iconLook;
    if (r.iconSet === 'new' || r.iconSet === 'classic')
        s.iconSet = r.iconSet;
    if (r.shapeInk === 'neutral' || r.shapeInk === 'accent')
        s.shapeInk = r.shapeInk;
    if (typeof r.toolCells === 'string' && ['off', 'grid', 'raised', 'both'].includes(r.toolCells))
        s.toolCells = r.toolCells;
    if (typeof r.oneColumnTools === 'boolean')
        s.oneColumnTools = r.oneColumnTools;
    if (typeof r.startView === 'boolean')
        s.startView = r.startView;
    if (typeof r.enterFinishesText === 'boolean')
        s.enterFinishesText = r.enterFinishesText;
    if (r.animations === 'off' || r.animations === 'fast' || r.animations === 'normal')
        s.animations = r.animations;
    if (typeof r.offerFigures === 'boolean')
        s.offerFigures = r.offerFigures;
    if (r.templatesOnNew && typeof r.templatesOnNew === 'object') {
        const t = r.templatesOnNew;
        s.templatesOnNew = { document: t.document !== false, sheet: t.sheet !== false, slides: t.slides !== false };
    }
    if (r.sheetTemplateUnits === 'header' || r.sheetTemplateUnits === 'cell' || r.sheetTemplateUnits === 'both')
        s.sheetTemplateUnits = r.sheetTemplateUnits;
    if (typeof r.sheetSmilesStructures === 'boolean')
        s.sheetSmilesStructures = r.sheetSmilesStructures;
    if (r.linkLook === 'style' || r.linkLook === 'keep')
        s.linkLook = r.linkLook;
    if (Array.isArray(r.replacements)) {
        s.replacements = r.replacements.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string' && x[0] !== '').map(([a, b]) => [a, b]);
    }
    s.modeColours = parseModeColours(r.modeColours);
    if (r.nicknames && typeof r.nicknames === 'object' && !Array.isArray(r.nicknames)) {
        for (const [k, v] of Object.entries(r.nicknames))
            if (k.trim() && typeof v === 'string' && v.trim())
                s.nicknames[k.trim()] = v.trim();
    }
    if (typeof r.reviewName === 'string')
        s.reviewName = r.reviewName.trim().slice(0, 80);
    s.quickParts = parseQuickParts(r.quickParts);
    s.docDesign = parseDesign(r.docDesign);
    s.templates = parseOwnTemplates(r.templates);
    if (typeof r.splitWidth === 'number' && isFinite(r.splitWidth))
        s.splitWidth = Math.min(0.8, Math.max(0.2, r.splitWidth));
    if (typeof r.slidePaneWidth === 'number' && isFinite(r.slidePaneWidth))
        s.slidePaneWidth = Math.round(Math.min(SLIDE_PANE_MAX, Math.max(SLIDE_PANE_MIN, r.slidePaneWidth)));
    if (typeof r.notesHeight === 'number' && isFinite(r.notesHeight))
        s.notesHeight = Math.round(Math.min(NOTES_MAX, Math.max(NOTES_MIN, r.notesHeight)));
    // (panes left at their old starting sizes take the new, smaller ones: one line of notes, a narrower slide list; UI audit U21)
    if (r.notesHeight === 84)
        s.notesHeight = 32;
    if (r.slidePaneWidth === 212)
        s.slidePaneWidth = 160;
    if (typeof r.slideNotes === 'boolean')
        s.slideNotes = r.slideNotes;
    if (typeof r.citeStyle === 'string' && knownStyle(r.citeStyle))
        s.citeStyle = r.citeStyle;
    s.citeOptions = cleanOptions(r.citeOptions);
    s.palettes = parsePalettes(r.palettes);
    s.toolboxes = parseToolboxes(r.toolboxes);
    s.ribbons = parseRibbons(r.ribbons);
    s.quickBar = parseQuick(r.quickBar);
    s.myStyles = parseOwnStyles(r.myStyles);
    s.modeStyles = parseModeStyles(r.modeStyles);
    if (typeof r.darkPalette === 'string' && r.darkPalette.trim())
        s.darkPalette = r.darkPalette.trim();
    s.darkPalettes = parseDarkPalettes(r.darkPalettes);
    if (r.guides && typeof r.guides === 'object') {
        const g = r.guides;
        for (const k of ['slides', 'design'])
            if (typeof g[k] === 'boolean')
                s.guides[k] = g[k];
    }
    if (typeof r.docRuler === 'boolean')
        s.docRuler = r.docRuler;
    if (typeof r.docCropMarks === 'boolean')
        s.docCropMarks = r.docCropMarks;
    if (typeof r.docWhiteSpace === 'boolean')
        s.docWhiteSpace = r.docWhiteSpace;
    if (r.siPreview !== undefined)
        s.siPreview = parseSiPreviewLook(r.siPreview);
    if (typeof r.sheetFormulaBar === 'boolean')
        s.sheetFormulaBar = r.sheetFormulaBar;
    if (typeof r.slideRuler === 'boolean')
        s.slideRuler = r.slideRuler;
    if (r.slidePanes && typeof r.slidePanes === 'object') {
        const sp = r.slidePanes;
        s.slidePanes = { warnings: sp.warnings === true, analysis: sp.analysis === true };
    }
    if (typeof r.slideGrid === 'boolean')
        s.slideGrid = r.slideGrid;
    if (r.rulerUnits === 'in' || r.rulerUnits === 'cm')
        s.rulerUnits = r.rulerUnits;
    if (r.rulerFrom === 'centre' || r.rulerFrom === 'corner')
        s.rulerFrom = r.rulerFrom;
    if (Array.isArray(r.docPins))
        s.docPins = ['para', 'style', 'page', 'hf'].filter((k) => r.docPins.includes(k));
    if (r.methylStyle === 'Me' || r.methylStyle === 'CH3')
        s.methylStyle = r.methylStyle;
    if (ALKYL_LOOKS.includes(r.alkylLook))
        s.alkylLook = r.alkylLook;
    // (not 'disc': that was the default for a while and every saved settings file holds it, so it goes back to the box)
    if (['box', 'soft', 'circle', 'dashed', 'corners'].includes(r.warnLook))
        s.warnLook = r.warnLook;
    if (r.groupClick === 'group' || r.groupClick === 'item')
        s.groupClick = r.groupClick;
    if (r.axialStyle === 'RaSa' || r.axialStyle === 'PM')
        s.axialStyle = r.axialStyle;
    if (r.unflaggedWedges === 'racemic' || r.unflaggedWedges === 'absolute')
        s.unflaggedWedges = r.unflaggedWedges;
    if (typeof r.slideTemplate === 'string' || r.slideTemplate === null)
        s.slideTemplate = r.slideTemplate;
    s.slideThemes = parseThemes(r.slideThemes);
    s.highlightLooks = parseLooks(r.highlightLooks);
    s.formatFavorites = parseFavorites(r.formatFavorites);
    if (Array.isArray(r.recentFiles))
        s.recentFiles = r.recentFiles.filter((p) => typeof p === 'string' && p.trim() !== '').slice(0, 10);
    s.recentSymbols = parseRecent(r.recentSymbols);
    if (typeof r.skipVersion === 'string' || r.skipVersion === null)
        s.skipVersion = r.skipVersion;
    if (typeof r.lastVersion === 'string')
        s.lastVersion = r.lastVersion;
    s.scheme = parseSchemePrefs(r.scheme);
    s.analysis = parseAnalysisPrefs(r.analysis);
    s.newman = parseNewmanPrefs(r.newman);
    s.keep = parseKeepPrefs(r.keep);
    s.ai = parseAiPrefs(r.ai);
    s.live = parseLivePrefs(r.live);
    s.kbColumns = parseKbLayouts(r.kbColumns);
    if (Array.isArray(r.dictionary))
        s.dictionary = r.dictionary.filter((w) => typeof w === 'string' && w.trim() !== '').map((w) => w.trim());
    if (typeof r.straightenLinear === 'boolean')
        s.straightenLinear = r.straightenLinear;
    if (r.cursorAids)
        s.cursorAids = parseCursorAids(r.cursorAids);
    if (ELECTRON_METHODS.includes(r.electronMethod))
        s.electronMethod = r.electronMethod;
    if (typeof r.haptoDelocalized === 'boolean')
        s.haptoDelocalized = r.haptoDelocalized;
    if (r.toolboxScale != null)
        s.toolboxScale = toolboxScaleOf(r.toolboxScale);
    // settings the web version saved before it started in Dark Gray with the Simplified ribbon move to
    // that look once, where they still hold what the app used to start with (the System theme, the
    // Classic ribbon: a default that was saved can't be told from a choice). A Light or Dark theme was
    // chosen, so it stays; after the move, whatever is chosen stays.
    const look = r.webLook === 1 || r.webLook === 2 ? r.webLook : 0;
    if (webDefaults() && look < 1 && Object.keys(r).length) {
        if (s.appTheme === 'system')
            s.appTheme = 'darkgray';
        s.canvasRibbon = 'simple';
    }
    // and once more (2026-11-25): the Drawing Tools docked at the left, as they used to start, float at
    // the top left of the drawing instead, with no dock beside them; moved or docked after that, they stay
    if (webDefaults() && look < 2 && Object.keys(r).length && s.toolboxes.places.main?.dock === 'left') {
        s.toolboxes.places.main = { ...s.toolboxes.places.main, dock: 'float', x: 70, y: 90, corner: 'left' };
    }
    return s;
}
/** Settings as the text saved in the file. */
export function settingsText(s) {
    return JSON.stringify({ app: 'Chem Illustrator', version: 1, ...s }, null, 2) + '\n';
}
/** Settings that belong to this computer: left out of an export, and kept as they are by an import. */
export const THIS_COMPUTER = ['live', 'recentFiles', 'fileTypesOffered', 'wordObjectsOffered', 'skipVersion', 'lastVersion', 'welcomed', 'welcomeOff'];
/**
 * Every setting in one file to keep or take to another computer (Edit ▸ Settings File ▸ Export Settings): keys,
 * toolboxes, preferences, your own templates, nicknames, styles, palettes, themes and looks.
 */
export function exportText(s, date = new Date()) {
    const out = { app: 'Chem Illustrator', kind: 'settings', version: 1, exported: date.toISOString().slice(0, 10), ...s };
    for (const k of THIS_COMPUTER)
        delete out[k];
    return JSON.stringify(out, null, 2) + '\n';
}
/**
 * The settings in a file saved with Export Settings (or a copy of settings.json), over the ones in
 * use now: what the file leaves out stays as it is, and so does what belongs to this computer.
 * A file saved from the Hotkeys window changes the keys only. Null when the file is neither.
 */
export function importSettings(text, now) {
    let raw;
    try {
        raw = JSON.parse(text);
    }
    catch {
        return null;
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return null;
    const r = raw;
    if (r.kind === 'hotkeys') {
        if (!r.hotkeys || typeof r.hotkeys !== 'object' || Array.isArray(r.hotkeys))
            return null;
        return { settings: { ...now, hotkeys: r.hotkeys }, only: 'hotkeys' };
    }
    if (r.app !== 'Chem Illustrator' || (r.kind !== undefined && r.kind !== 'settings'))
        return null;
    const merged = { ...JSON.parse(settingsText(now)), ...r };
    for (const k of THIS_COMPUTER)
        merged[k] = now[k];
    // the AI settings of this computer stay as they are (its service, address, model, Local only,
    // whether the Assistant is on and whether the whole document starts ticked to send): a key kept here
    // is for that service and address, and a file never turns the Assistant on or sends more; only how
    // the Assistant shows (its look) comes from the file
    const fileAi = r.ai && typeof r.ai === 'object' && !Array.isArray(r.ai) ? parseAiPrefs(r.ai) : null;
    const kept = { ...now.ai };
    delete kept.assistantLook;
    merged.ai = fileAi ? { ...kept, ...(fileAi.assistantLook ? { assistantLook: fileAi.assistantLook } : {}) } : now.ai;
    return { settings: parseSettings(JSON.stringify(merged)) };
}
/** The settings couldn't be read this time: saving would write over them, so it doesn't. */
let keepOff = false;
/** Whether saved settings text can be read at all (a damaged file can't). */
export function settingsReadable(text) {
    try {
        const raw = JSON.parse(text);
        return !!raw && typeof raw === 'object' && !Array.isArray(raw);
    }
    catch {
        return false;
    }
}
const desktopSettings = {
    read: () => invoke('settings_read'),
    readBackup: () => invoke('settings_backup_read'),
    writeBackup: (text) => invoke('settings_backup_write', { contents: text }),
    setAside: () => invoke('settings_set_aside'),
};
const browserSettings = {
    read: async () => localStorage.getItem(STORAGE_KEY),
    readBackup: async () => localStorage.getItem(STORAGE_KEY + '.bak'),
    writeBackup: async (text) => localStorage.setItem(STORAGE_KEY + '.bak', text),
    async setAside() {
        const bad = localStorage.getItem(STORAGE_KEY);
        if (bad !== null)
            localStorage.setItem(STORAGE_KEY + '.damaged', bad);
        localStorage.removeItem(STORAGE_KEY);
        return 'this browser\u2019s storage';
    },
};
/**
 * The saved settings. Each time they read whole, a copy is kept as a backup; when they can't be
 * read (a damaged file), the damaged one is moved aside and the backup is used instead, so
 * templates, nicknames and keys aren't lost to the defaults. `notice` is told what happened.
 */
export async function loadSettings(notice = () => { }, store = isTauri() ? desktopSettings : browserSettings) {
    const s = await readSettings(notice, store);
    // (a browser's AI keys kept before their address was recorded are tied to the address in these
    // settings now, before Import Settings or anything else can change it)
    settleAiKeys(s.ai);
    return s;
}
async function readSettings(notice, store) {
    let text;
    try {
        text = await store.read();
    }
    catch (e) {
        notice(`Your settings couldn't be read (${e}), so defaults are in use until you restart. Settings changes won't be saved, to protect the file.`);
        // (saving now would write over the file that couldn't be read)
        keepOff = true;
        return parseSettings(null);
    }
    if (text === null)
        return parseSettings(text);
    // an empty file (cut short as it was written, or emptied by a full disk) is lost settings, not new
    // ones: the backup is used when there is one (there is nothing in it to keep aside)
    if (!text.trim()) {
        let backup = null;
        try {
            backup = await store.readBackup();
        }
        catch { /* none */ }
        if (backup && settingsReadable(backup)) {
            notice('Your settings file was empty, so the last good copy was restored.');
            return parseSettings(backup);
        }
        return parseSettings(text);
    }
    if (settingsReadable(text)) {
        void store.writeBackup(text).catch(() => { });
        return parseSettings(text);
    }
    let where = '';
    try {
        where = await store.setAside();
    }
    catch { /* left where it is */ }
    // (it couldn't be moved aside: saving would write over it, so nothing is saved until the next start)
    if (!where)
        keepOff = true;
    let backup = null;
    try {
        backup = await store.readBackup();
    }
    catch { /* none */ }
    const kept = where ? ` The damaged file was kept as ${where}.` : ' The damaged file couldn\u2019t be moved aside, so settings changes won\u2019t be saved, to protect it. To save them again, move or delete the damaged settings file (or make its folder one that can be written to), then restart.';
    if (backup && settingsReadable(backup)) {
        notice(`Your settings file was damaged, so the last good copy was restored.${kept}`);
        return parseSettings(backup);
    }
    notice(`Your settings file was damaged and no backup was found, so default settings are in use.${kept}`);
    return parseSettings(null);
}
let pending = null;
/** Save settings shortly (several quick changes make one write). Failures are reported, never fatal. */
export function saveSettings(s, onError = () => { }) {
    if (keepOff)
        return;
    if (pending)
        clearTimeout(pending.timer);
    const write = async () => {
        const text = settingsText(s);
        try {
            // (in a browser this happens at once, before anything is awaited, so a page being left still gets it)
            if (isTauri())
                await invoke('settings_write', { contents: wellFormed(text) });
            else
                localStorage.setItem(STORAGE_KEY, text);
        }
        catch (e) {
            onError(`Settings were not saved: ${e}`);
        }
    };
    pending = { timer: setTimeout(() => { pending = null; void write(); }, 300), write };
}
/** Write settings waiting to be saved now (the window or page is going). */
export async function flushSettings() {
    const p = pending;
    if (!p)
        return;
    clearTimeout(p.timer);
    pending = null;
    await p.write();
}
/** Where the settings live, for the Hotkeys window. */
export async function settingsLocation() {
    if (!isTauri())
        return 'this browser’s storage for the page';
    try {
        return await invoke('settings_path');
    }
    catch {
        return 'the app’s settings folder';
    }
}
