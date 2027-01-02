// The person's own settings (key map and preferences), kept as a small readable JSON file:
// in the desktop app, settings.json in the app's settings folder (on Windows
// %APPDATA%\io.github.nathanohare.chemillustrator); in a browser, the browser's storage for
// this page. Drawings never go here.

import { defaultInkLooks, parseInkLooks, type InkLooks } from './design/ink';
import { DEFAULT_FOCAL_PREFS, parseFocalPrefs, type FocalPrefs } from './chem/focal';
import { parseRGroupColumns, type RGroupColumn } from './chem/rgroup';
import { parseKbLayouts, type KbLayout } from './kb/tables';
import { type OrientPrefs, DEFAULT_ORIENT, parseOrient } from './orientation-prefs';
import { DEFAULT_NUDGE, parseNudge, WHEEL_DOES, type NudgePrefs, type WheelDoes } from './editor/input-prefs';
import { STEREO_SIZE_MAX, STEREO_SIZE_MIN } from './chem/stereo-look';
import { type PageLook, DEFAULT_PAGE_LOOK, parsePageLook, readPageTag } from './page-grid';
import type { PageSetup } from './model';
import { parseQuickParts, type QuickPart } from './document/quick-parts';
import { parseDesign, type DocDesign } from './document/themes';
import type { UpdateChannel } from './updates';
import { parseLooks, type HighlightLookPreset } from './ui/highlight-looks';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { KeyOverrides } from './editor/keymap';
import { isCsvSeparator, isEnterMove, type CsvSeparator, type EnterMove } from './sheet/sheet-prefs';
import { DEFAULT_TYPING } from './text/typing';
import { DEFAULT_AUTO_CHEM_RULES, DEFAULT_CHEM_CHECK_RULES, ISSUE_KINDS, type AutoChemRules, type ChemCheckRules } from './text/chemtext';
import { ModeColours, DEFAULT_MODE_COLOURS, parseModeColours } from './ui/mode-colours';
import { parseOwnTemplates, type Template } from './chem/templates';
import { palettesCut, parsePalettes, type Palette } from './palettes';
import { parseFavorites, type FormatFavorite } from './favorites';
import { defaultToolboxes, parseToolboxes, type ToolboxState } from './ui/toolboxes';
import { parseRibbons, type RibbonsPrefs } from './ui/ribbon-custom';
import { DEFAULT_SI_PREVIEW, parseSiPreviewLook, type SiPreviewLook } from './ui/mode-prefs';
import { DEFAULT_DEPTH_SHADE, readDepthShade, type DepthShade } from './render/depth-shade';
import { parseQuick } from './ui/quick-bar';
import { parseOwnStyles, parseModeStyles, type StyleMode } from './drawing-styles';
import { DEFAULT_BOND_ENDS, DEFAULT_MAP_BOX, GROUP_ANSWERS, MAP_LOOKS, mapBoxStyle, type DocStyle, type GroupAnswer, type MapBoxStyle, type MapLook } from './style';
import { ALKYL_LOOKS, type AlkylLook } from './chem/labels';
import { ELECTRON_METHODS, type ElectronMethod } from './chem/electrons';
import { parseDarkPalettes, type DarkPalette } from './dark-page';
import { DEFAULT_SCHEME_PREFS, parseSchemePrefs, type SchemePrefs } from './chem/scheme-layout';
import { cleanSwitches, withOffEverywhere, type WarningSwitches } from './warnings/control';
import { DEFAULT_ANALYSIS, parseAnalysisPrefs, type AnalysisPrefs } from './chem/analysis-prefs';
import { DEFAULT_VIEW3D_PREFS, parseView3dPrefs, type View3dPrefs } from './ui/view3d-prefs';
import { DEFAULT_CHAIR_PREFS, parseChairPrefs, type ChairPrefs } from './chem/chair-prefs';
import { DEFAULT_NEWMAN_PREFS, parseNewmanPrefs, type NewmanPrefs } from './design/newman-prefs';
import { DEFAULT_STYLE, cleanOptions, knownStyle, type CiteFormat } from './document/cite-styles';
import { DEFAULT_KEEP, parseKeepPrefs, type KeepPrefs } from './keep/prefs';
import { parseThemes, type SlideTemplate } from './deck/templates';
import { parseRecent } from './text/symbols';
import { DEFAULT_AI, parseAiPrefs, settleAiKeys, type AiPrefs } from './ai/link';
import { DEFAULT_LIVE, parseLivePrefs, type LivePrefs } from './live/link';
import { clampUiScale } from './ui/ui-scale';
import { wellFormed } from './io/xml';
import { DEFAULT_CURSOR_AIDS, parseCursorAids, type CursorAidPrefs } from './editor/cursor-aids';

/** Structures in Word and PowerPoint files: pictures (SVG and PNG), or ChemDraw objects. */
export type StructuresAs = 'pictures' | 'chemdraw';

/**
 * The choices for Settings ▸ General ▸ Save structures in … files as, for each kind of file: Word
 * and PowerPoint get a picture as SVG with a PNG beside it, Excel a PNG only.
 */
export function structuresAsOptions(kind: 'docx' | 'pptx' | 'xlsx'): { value: StructuresAs; label: string }[] {
  return [{ value: 'pictures', label: kind === 'xlsx' ? 'Pictures (PNG)' : 'Pictures (SVG and PNG)' }, { value: 'chemdraw', label: 'ChemDraw objects' }];
}

export interface Settings {
  /** Changes to ChemDraw's default keys. */
  hotkeys: KeyOverrides;
  /**
   * After 1 or 0 on the atom under the mouse, keep the highlight there (ChemDraw: pressing 1
   * three times adds three branches). Off: the highlight moves to the new atom, so 1 1 1
   * draws a chain.
   */
  keepHotspotOnBond: boolean;
  /**
   * A highlight set by a key stays put when the mouse moves off into empty space, and gives way
   * when the mouse rests on another atom or bond (ChemDraw). Off: the highlight follows the
   * mouse as soon as it moves.
   */
  stickyHotspot: boolean;
  /** New bonds are one bond length long unless Alt is held (Chemistry > Fixed Bond Lengths, Ctrl+L). */
  fixedLength: boolean;
  /** New bonds point in fixed degree steps unless Alt is held (Chemistry > Fixed Angles, Ctrl+E). */
  fixedAngles: boolean;
  /** Angle increment in degrees when Fixed Angles is on, or while Shift is held with it off (10°, 15° default, or 30°). */
  snapAngleStep: 10 | 15 | 30;
  /** View > Developer Tools: the Speed panel and the stress test. Off unless switched on. */
  devTools: boolean;
  /** Chemistry > Reactions and Schemes > Show Reaction Roles: with a reaction arrow selected, outline its starting materials, products and conditions. */
  showRoles: boolean;
  /** Show Reaction Roles: every step's roles marked at once. */
  showAllRoles: boolean;
  /** Format chemistry as words are finished (CH2Cl2, 1H NMR, DMSO-d6). Edit > Typing and Spelling. */
  chemTyping: boolean;
  /** Per-rule toggles for auto-formatting chemistry as words are finished. */
  autoChemRules: AutoChemRules;
  /** Stereodescriptors in front of a name in italics as it is typed: (S)-proline. Edit > Typing and Spelling. */
  stereoItalic: boolean;
  /** Compound numbers in bold as they are typed: (4), compound 4a. Edit > Typing and Spelling. */
  boldNumbers: boolean;
  /** Web addresses, doi: and e-mail addresses become links as they are typed (Edit > Typing and Spelling). */
  autoLinks: boolean;
  /** Links open with Ctrl+click, or with a plain click (Edit > Typing and Spelling). */
  linkCtrlClick: boolean;
  /** Underline misspelled words (red) while typing. */
  spellCheck: boolean;
  /** Underline chemistry formatting issues (blue) while typing. */
  chemCheck: boolean;
  /** Per-rule toggles for chemistry formatting checks (formula, solvent, nucleus, unit, range). */
  chemCheckRules: ChemCheckRules;
  /** Replacements made as you type: [typed, replaced by] (oC → °C). */
  replacements: [string, string][];
  /** Words added to the spelling check. */
  dictionary: string[];
  /** Each mode's colour and how much of the window it colours (View > Window and Colours > Mode Colours). */
  modeColours: ModeColours;
  /** Nicknames of the person's own: name → SMILES, first atom where it joins (Chemistry > Nicknames and Templates > Define Nickname). */
  nicknames: Record<string, string>;
  /** Drawings saved as templates (Chemistry > Nicknames and Templates > Save as Template), in the "My templates" palette. */
  templates: Template[];
  /** Templates in the settings file that couldn't be read (a later version's), kept as they are. */
  templatesUnread?: unknown[];
  /** Split view: the share of the window's width the drawing beside a document, sheet or slides takes (0.2 to 0.8). */
  splitWidth: number;
  /** Slides: how wide the slide list on the left is, and how tall the speaker notes are (drag their edges), in pixels. */
  slidePaneWidth: number;
  notesHeight: number;
  /** Slides: the speaker notes box under the slide shown (View > Notes). */
  slideNotes: boolean;
  /** Scroll bars along the drawing's bottom and right (View > Scroll Bars). */
  scrollBars: boolean;
  /** Desktop app: the window's buttons in the menu row instead of the system's title bar (View > Window and Colours > Title Bar in Menu Row). */
  titleBar: 'app' | 'system';
  /** The ribbons show their tabs only, until a tab is clicked (View > Ribbon > Collapse the Ribbon, Ctrl+F1). */
  ribbonCollapsed: boolean;
  /** The ribbon folds to its tabs while the window is short (under 760 pixels tall). View > Ribbon. */
  ribbonAutoFold: boolean;
  /** The file tabs sit in the menu bar (true) or on a row of their own. View > Window and Colours. */
  tabsInMenu: boolean;
  /** The menus are in the File tab at the start of the ribbon (true; the web app's start) or on a menu bar (the desktop app's). View > Window and Colors > Menu Bar. */
  menusInFile: boolean;
  /** The size of the whole interface, 1 for normal (View > Window and Colours > Interface Size, Ctrl+Alt+= / Ctrl+Alt+-). */
  uiScale: number;
  /** The page new drawings start on (File > Page Setup's default); null for no page. */
  page: PageSetup | null;
  /** The welcome card has been closed (it shows once, on a first empty drawing). */
  welcomed: boolean;
  /** In a browser, the welcome card shows each time Chemweave opens until "Don't show this again" is ticked on it (Settings ▸ Preferences brings it back). */
  welcomeOff: boolean;
  /** Where the text formatting bar goes while typing text (View > Window and Colours > Text Formatting Bar). */
  textBar: 'docked' | 'floating' | 'hidden';
  /** The window's own colours: as the computer is set (light or dark), or always light or dark (View > Window and Colours > Theme). The page has its own Reading Mode. */
  appTheme: 'system' | 'light' | 'dark' | 'darkgray';
  /** How roomy the toolboxes and ribbons are (View > Window and Colours > Density): Compact as the app comes, Standard or Large. */
  density: 'snug' | 'cozy' | 'normal' | 'standard' | 'large';
  /** Soft shadows under the menus and on the toolboxes, docked or floating (View > Window and Colors > Shadows): light as the app comes, strong, or off. */
  shadows: 'light' | 'strong' | 'off';
  /** The icons' colours (View > Window and Colours > Icon Colours): gray with one part in the mode's colour, or a colour for each kind of command as Office does. */
  iconLook: 'mode' | 'kind';
  /** Which drawings the icons use (Settings ▸ Preferences ▸ Icon set): the new set, one style in every mode, or Classic, the simple line icons the Canvas toolboxes had (closest to ChemDraw's). */
  iconSet: 'new' | 'classic';
  /** The Shapes menu's pictures: neutral (black on light, white on dark) or in the mode's colour (View > Window and Colours > Icon Colours). */
  shapeInk: 'neutral' | 'accent';
  /** Toolboxes docked at a side show in one column in Slides, Sheet, Document and Design tabs (View > Toolboxes). */
  oneColumnTools: boolean;
  /** Settings ▸ Toolboxes: each toolbox button in a cell of its own, ruled off by lines, raised, or both. */
  toolCells: 'off' | 'grid' | 'raised' | 'both';
  /** Settings ▸ Toolboxes: the Canvas ribbon in two rows of buttons (Classic) or one (Simplified). */
  canvasRibbon: 'classic' | 'simple';
  /** The start view (new tabs, recent files) on the empty drawing the program opens with. */
  startView: boolean;
  /** Settings ▸ Preferences ▸ Animations: Off, Fast or Normal (src/ui/motion.ts). Not set: Fast in the desktop app, Off on the web, Off when the system asks for reduced motion. */
  animations?: 'off' | 'fast' | 'normal';
  /** Settings ▸ Preferences: Enter finishes text typed with the Text tool (in every mode) and Alt+Enter (Option+Enter on a Mac) starts a new line. Off: Enter starts a new line and Esc finishes (ChemDraw). */
  enterFinishesText: boolean;
  /** Settings ▸ Preferences: opening a document whose structures aren't figures offers to make them figures (All Structures to Figures on the Insert tab works either way). */
  offerFigures: boolean;
  /** Settings ▸ Preferences ▸ New Files: the template window opens over a new document, spreadsheet or presentation. */
  templatesOnNew: { document: boolean; sheet: boolean; slides: boolean };
  /** Settings ▸ Preferences ▸ New Files: in spreadsheet templates (and Insert ▸ Reagent Table), a column's unit only in its heading over plain numbers, only in every cell, or both. */
  sheetTemplateUnits: 'header' | 'cell' | 'both';
  /** Settings ▸ Preferences ▸ Spreadsheets: SMILES typed or pasted into a cell is drawn there as the structure. */
  sheetSmilesStructures: boolean;
  /** Settings ▸ Documents, Sheets and Export: what separates the fields of a CSV file as it is saved. */
  csvSeparator: CsvSeparator;
  /** Settings ▸ Documents, Sheets and Export: which way Enter moves in a spreadsheet (Shift+Enter the other way). */
  sheetEnter: EnterMove;
  /** Resting the mouse on an abbreviation shows the group written out (View > Group Tooltips). */
  groupTips: boolean;
  /** Tooltips that show what a tool does and its keys (off: the plain one-line tip). */
  toolTips: boolean;
  /** View > Window and Colours > Touch Mode: bigger buttons, the atom keypad and long-press menus. Automatic turns it on once a pen or finger is used. */
  touchMode: 'auto' | 'on' | 'off';
  /** Draw > Pen Always Draws Ink: a stylus draws ink whatever tool is picked. */
  penInk: boolean;
  /** How the Pen and the Highlighter draw: color, thickness and transparency, as last set. */
  inkLooks: InkLooks;
  /** Draw tab: Snap to Text, for the Highlighter. */
  inkSnap: boolean;
  /** The reference style new documents use (References > Manage References > Style options > Use for new documents). */
  citeStyle: string;
  /** That style's details changed. */
  citeOptions: Partial<CiteFormat>;
  /** Show Terminal Methyls writes them as CH3 or as Me (Edit ▸ Settings). */
  methylStyle: 'CH3' | 'Me';
  /** The template new slide decks start with (Design ▸ Templates), or null for the plain look. */
  slideTemplate: string | null;
  /** Your own slide themes (Design ▸ Templates ▸ New Theme), shown with the ready-made ones. */
  slideThemes: SlideTemplate[];
  /** Axial chirality written as Ra/Sa or as helicity P/M (Edit ▸ Settings). */
  axialStyle: 'RaSa' | 'PM';
  /** R and S at an atom that gives its lone pair to a metal: with the metal as a group, or as the free ligand's (Edit ▸ Settings). */
  donorStereo: 'metal' | 'free';
  /** Automatic stereo labels in parentheses, (R), or bare, R; and their size in percent of the atom labels' (Settings ▸ Structure Drawing). */
  stereoParens: boolean;
  stereoSize: number;
  /** The + and − keys put charges in circles (⊕, ⊖) rather than plain signs. */
  circledCharges: boolean;
  /** Settings ▸ Structure Drawing: a label's charge moves out of a bond's way, and one on a ring goes outside it (chargePrefs). */
  chargesClear: boolean;
  chargesOutside: boolean;
  /** A common counterion typed as text without its charge gets it (BF4 → BF4⁻) (Settings ▸ Structure Drawing). */
  ionCharges: boolean;
  /** What wedges on a structure with no chiral flag mean in saved files: racemic (chiral flag 0, ChemDraw's reading) or one enantiomer (1) (Settings ▸ Preferences; chiralPrefs). */
  unflaggedWedges: 'racemic' | 'absolute';
  /** A counterion typed as text next to a cation (or the other way round) is grouped with it, as one salt (Settings ▸ Structure Drawing). */
  saltGroups: boolean;
  /** A click on something grouped selects the whole group, or just that thing. */
  groupClick: 'group' | 'item';
  /** Selecting part of a group outlines the rest of it. */
  groupOutline: boolean;
  /** Mechanism arrows left running into something by a change find their own way round. */
  rerouteArrows: boolean;
  /** Draw Next Intermediate and Check Arrows: curved arrows read as electrons moving (Settings ▸ Drawing). Off hides them. */
  arrowProducts: boolean;
  /** A mechanism arrow may start from a minus charge where no lone pair is drawn; off, the lone pair is drawn for it. */
  arrowFromMinus: boolean;
  /** Where the curved arrows that shift a ring's double bonds go, where there is room (Settings ▸ Drawing). */
  ringArrows: 'inside' | 'outside';
  /** Resonance structures shown in a tooltip when the pointer rests on a structure (Settings ▸ Drawing); off at first. */
  resonanceTips: boolean;
  /** Space (pt) between a mechanism arrow's start, or end, and its atom or lone pair; null for the usual space. */
  arrowStartGap: number | null;
  arrowEndGap: number | null;
  /** R groups' numbers are raised in atom labels and text in formula style (R¹, OR¹, CO₂R¹). */
  superscriptR: boolean;
  /** …and in ordinary text, as each word is typed. */
  superscriptRText: boolean;
  /** How the n-, i-, s- and t- of alkyl groups (tBu, iPr) are written as labels and text are typed. */
  alkylLook: AlkylLook;
  /** Settings ▸ Preferences: how a warning is marked on the drawing (thin red box, soft red disc, circle, dashed circle or corner marks). */
  warnLook: 'box' | 'soft' | 'circle' | 'dashed' | 'corners';
  /** Settings ▸ Structure Drawing: what a pasted and/or stereo group whose number is taken does (ask, renumber or keep), unless the file has its own answer. */
  pasteGroups: GroupAnswer;
  /** …and the kinds of file where a pasted or inserted compound label that a different compound has is warned about. */
  pasteLabels: Record<StyleMode, boolean>;
  /** …with every slide (or page of a design) looked at, not only the one showing. */
  pasteLabelsAllSlides: boolean;
  /** Settings ▸ Warnings: which types of warnings are listed and which a review stops on, where that differs from the type's own (warnings/control.ts). */
  warningTypes: WarningSwitches;
  /** How round bond lines' free ends are, 1 (round) to 0 (square); see bondEndPrefs. */
  bondEnds: number;
  /** The default look of atom-map numbers for drawings with none of their own (each drawing saves its own); see mapLookPrefs. */
  mapLook: MapLook;
  /** The user's own map-number box format (mapLook 'custom'). */
  mapBox: MapBoxStyle;
  /** Depth shading of structures drawn in 3-D (see render/depth-shade.ts). */
  depthShade: DepthShade;
  /** Two bonded labels moved apart where a structure rotated in 3-D would hide the bond between them (chem/bond-room.ts). */
  bondRoom: boolean;
  /** A flat molecule leaned back as it is given π orbitals (editor/pi-tilt.ts). */
  piTilt: boolean;
  /**
   * What Format > Link Text to Structure does to the text: gives it the drawing style's ID label
   * or caption look and place ('style'), or leaves it where it is, as it looks ('keep'). (It
   * replaced linkSide, whose 'keep' was only the old default, so that setting is not read.)
   */
  linkLook: 'style' | 'keep';
  /** Ask before a command with nothing selected changes every structure on the page (Edit ▸ Settings). */
  askWholeDrawing: boolean;
  /** Your own colour rows, in every colour menu and every mode (Edit > Colour Palettes). */
  palettes: Palette[];
  /** Which toolboxes show and where (View > Toolboxes), and what is in your own. */
  toolboxes: ToolboxState;
  /** Each ribbon's tabs and groups as you put them (View > Ribbon > Customize the Ribbon). */
  ribbons: RibbonsPrefs;
  /** The quick bar's commands, in order (null: as it comes). View > Toolboxes > Customize Quick Access Toolbar. */
  quickBar: string[] | null;
  /** Your own drawing styles (File > Drawing Style > Save as My Style). */
  myStyles: DocStyle[];
  /** The style each kind of new tab starts with, by name (File > Drawing Style > Use for new…). */
  modeStyles: Partial<Record<StyleMode, string>>;
  /** Show the page dark on screen (View > Reading Mode, or the eye button). */
  darkPage: boolean;
  /** Which dark palette, by name. */
  darkPalette: string;
  /** Your own dark palettes (View > Window and Colours > Reading Mode Colours). */
  darkPalettes: DarkPalette[];
  /** Smart guides on or off in presentations (View > Grid Settings) and designs (the ribbon's Guides box). */
  guides: { slides: boolean; design: boolean };
  /** Finding your way around drawings: the Document Map, edge arrows, dot grid, outside tint, Fit and Go to Selection buttons (Settings ▸ Navigation). */
  orient: OrientPrefs;
  /** How far the arrow keys, and Shift with them, move what is selected, in points (Settings ▸ Canvas Page and Navigation). */
  nudge: NudgePrefs;
  /** The mouse wheel scrolls a drawing and Ctrl+wheel zooms it, or the other way round (Settings ▸ Canvas Page and Navigation). */
  wheel: WheelDoes;
  /** How the drawing's page grid looks, and what a paste past a fixed edge does (Settings ▸ Page Grid). */
  pageLook: PageLook;
  /** Document settings boxes pinned in the panel on the right ('para', 'style', 'page', 'hf'). */
  docPins: string[];
  /** Document mode's ruler shown (View > Ruler). */
  docRuler: boolean;
  /** Document pages: crop marks at the text's corners (Word's Show crop marks), and the white space between pages (shown unless hidden by a double-click between pages). */
  docCropMarks: boolean;
  docWhiteSpace: boolean;
  /** How the SI Live Preview marks its text (Preferences ▸ SI Live Preview). */
  siPreview: SiPreviewLook;
  /** Sheet mode's formula bar shown (View > Formula Bar). */
  sheetFormulaBar: boolean;
  /** Slides' View > Ruler and Gridlines; the unit of the rulers and every length box (Settings ▸ Canvas Page and Navigation ▸ Units), and where slide rulers count from. */
  slideRuler: boolean;
  /** Presentation and Design: the side panel's Warnings and Analysis shown (hidden at first). */
  slidePanes: { warnings: boolean; analysis: boolean };
  slideGrid: boolean;
  rulerUnits: 'in' | 'cm';
  rulerFrom: 'centre' | 'corner';
  /** Look for a newer version when the desktop app starts (Edit ▸ Settings). */
  updateCheck: boolean;
  /** Stable (versions tried on a real computer first) or Latest (every build) (Edit ▸ Settings ▸ General). */
  updateChannel: UpdateChannel;
  /** Names the name reader can't read are looked up on PubChem (Edit ▸ Settings). */
  pubchemNames: boolean;
  /** Redraw ChemDraw objects in Word files here as the file opens (off: keep them as they came until opened to be changed). */
  convertChemDraw: boolean;
  /**
   * How structures and schemes are saved in Word (.docx) and PowerPoint (.pptx) files: as pictures
   * (SVG and PNG) or as ChemDraw objects, which open in ChemDraw from Word or PowerPoint. Either way
   * our own drawing goes with them.
   */
  officeStructures: { docx: StructuresAs; pptx: StructuresAs; xlsx: StructuresAs };
  /** Exported pictures and PDFs of a drawing keep the drawing inside, so Chemweave can open them again for editing (src/io/picture-drawing.ts). */
  pictureDrawing: boolean;
  /** Default bitmap export resolution (DPI) for PNG and TIFF in File ▸ Export Picture. */
  exportDpi: 150 | 300 | 600;
  /** Default bitmap export background ('clear' transparent or 'white') in File ▸ Export Picture. */
  exportBackground: 'clear' | 'white';
  /** New bonds, rings and chains on a structure take that structure's own bond length, line widths and colours (off: the drawing style's). */
  matchStructure: boolean;
  /** Straighten an alkyne or allene carbon left bent when a bond to it becomes triple or cumulated. */
  straightenLinear: boolean;
  /** The angle (and length) beside the pointer while drawing, and the modifier keys' hints (Settings ▸ Preferences). */
  cursorAids: CursorAidPrefs;
  /** η³ and larger ligands on a metal drawn delocalized (a circle in the ring, an arc over an allyl). */
  haptoDelocalized: boolean;
  /** Settings ▸ Analysis ▸ Electron counting: which column of the metal complex's electron count to show. */
  electronMethod: ElectronMethod;
  /** The web version has been moved to its newer starting look (Dark Gray, Simplified ribbon), once. */
  webLook: 0 | 1 | 2;
  /** Settings ▸ Toolboxes and Ribbon ▸ Toolbox Button Size, in percent of the ribbon's small buttons (the rest of the interface keeps its size). */
  toolboxScale: number;
  /** The Windows app has offered to open the chemistry file types (once, at its first start). */
  fileTypesOffered: boolean;
  /** The Windows app has registered its drawings as objects Word can send back to edit (once, at its first start). */
  wordObjectsOffered: boolean;
  /** The name put on tracked changes in documents (Review ▸ Your Name, Edit ▸ Settings). */
  reviewName: string;
  /** A version the user chose Skip This Version for, so starting the app doesn't offer it again. */
  skipVersion: string | null;
  /** The version of the desktop app that ran last, to say what's new after an update. */
  lastVersion: string | null;
  /** The version that ran before the last update: Help ▸ What's New shows the changes since it. */
  updatedFrom: string | null;
  /** Files and workspaces opened or saved lately, newest first (File menu, desktop app). */
  recentFiles: string[];
  /** Characters typed from Insert > Symbol lately, newest first. */
  recentSymbols: string[];
  /** Your own saved highlight looks (Chemistry > Highlight and Fill > Save Highlight Look). */
  highlightLooks: HighlightLookPreset[];
  /** Format Favorites: looks kept under a name, offered on the Home tab in every mode. */
  formatFavorites: FormatFavorite[];
  /** Saved pieces of text for documents (Insert > Quick Parts). */
  quickParts: QuickPart[];
  /** The Design (theme, style set, spacing) new documents start with (Design > Set as Default). */
  docDesign: DocDesign | null;
  /** Spacing in schemes and the text above and below arrows (Chemistry > Reactions and Schemes > Scheme Settings). */
  scheme: SchemePrefs;
  /** What the Analysis panel, the ribbon's Analysis box and attached descriptors show (Settings ▸ Analysis, or the panel's gear). */
  analysis: AnalysisPrefs;
  /** How Newman projections and torsion energy charts look (Settings > Newman Projections). */
  newman: NewmanPrefs;
  /** The Chairs tab of the Side Panel: what it shows, and values typed over the published ones. */
  chairs: ChairPrefs;
  /** The 3-D Model window: how it draws, whether it follows the selection, its size. */
  view3d: View3dPrefs;
  /** Focal points: the mark, where structures without one center, and the Distribute choice. */
  focal: FocalPrefs;
  /** AutoSave, recovery copies, Version History and shared folders (File > Versions and Recovery > AutoSave and Recovery Options). */
  keep: KeepPrefs;
  /** The person's own AI model, if they linked one (Edit ▸ Settings ▸ AI and Online). Its key is kept apart, never here. */
  ai: AiPrefs;
  /** Edit ▸ Settings ▸ AI and Online ▸ Live Link: AI assistants on this computer using the open window (desktop app). */
  live: LivePrefs;
  /** Each Knowledge Base table's columns as the user dragged them (widths, order), by table. */
  kbColumns: Record<string, KbLayout>;
  /** The R-Group Table's columns as last used: which are on, their order and the custom ones. */
  rgroupColumns: RGroupColumn[];
}

/** Limits for dragging the slide list's edge and the speaker notes' top edge, in pixels. */
export const SLIDE_PANE_MIN = 120, SLIDE_PANE_MAX = 480, NOTES_MIN = 30, NOTES_MAX = 600;

/** The web version starts with the one-row (Simplified) Canvas ribbon; the desktop app starts with Classic. A saved choice always wins. */
/** The web look the settings are up to: main.ts saves this, so each step's migration runs once. */
export const WEB_LOOK = 2 as const;

function webDefaults(): boolean {
  try { return !isTauri(); } catch { return true; }
}

export const DEFAULT_SETTINGS: Settings = {
  hotkeys: {}, keepHotspotOnBond: true, stickyHotspot: false, fixedLength: true, fixedAngles: true, snapAngleStep: 15, devTools: false, showRoles: true, showAllRoles: false,
  chemTyping: true, autoChemRules: { ...DEFAULT_AUTO_CHEM_RULES }, stereoItalic: true, boldNumbers: false, autoLinks: true, linkCtrlClick: true, spellCheck: true, chemCheck: true, chemCheckRules: { ...DEFAULT_CHEM_CHECK_RULES }, replacements: DEFAULT_TYPING.replacements, dictionary: [],
  modeColours: DEFAULT_MODE_COLOURS, nicknames: {}, templates: [], splitWidth: 0.5, slidePaneWidth: 160, notesHeight: 32, slideNotes: true, scrollBars: true, ribbonCollapsed: false, ribbonAutoFold: false, tabsInMenu: true, menusInFile: webDefaults(), uiScale: 1, titleBar: typeof navigator !== 'undefined' && /Mac/.test(navigator.platform || navigator.userAgent) ? 'system' : 'app', page: { name: 'letter', w: 540, h: 720, grow: true }, welcomed: false, welcomeOff: false, textBar: 'docked', appTheme: 'darkgray', density: 'cozy', shadows: 'light', iconLook: 'mode', iconSet: 'new', shapeInk: 'neutral', oneColumnTools: false, toolCells: 'off', canvasRibbon: webDefaults() ? 'simple' : 'classic', startView: true, enterFinishesText: false, offerFigures: true, templatesOnNew: { document: true, sheet: true, slides: true }, sheetTemplateUnits: 'both', sheetSmilesStructures: true, csvSeparator: 'comma', sheetEnter: 'down', groupTips: true, toolTips: true, touchMode: 'auto', penInk: false, inkLooks: defaultInkLooks(), inkSnap: false,
  citeStyle: DEFAULT_STYLE, citeOptions: {}, methylStyle: 'Me', axialStyle: 'RaSa', donorStereo: 'metal', stereoParens: true, stereoSize: 75, circledCharges: false, chargesClear: false, chargesOutside: false, bondRoom: true, piTilt: true, ionCharges: false, unflaggedWedges: 'racemic', saltGroups: false, pasteGroups: 'ask', pasteLabels: { drawing: true, slides: true, design: true, document: true, sheet: true }, pasteLabelsAllSlides: false, warningTypes: {}, groupClick: 'group', groupOutline: true, rerouteArrows: true, arrowProducts: true, arrowFromMinus: false, ringArrows: 'inside', resonanceTips: false, arrowStartGap: null, arrowEndGap: null, superscriptR: true, superscriptRText: false, alkylLook: 'typed', warnLook: 'box', bondEnds: DEFAULT_BOND_ENDS, mapLook: 'grey', mapBox: { ...DEFAULT_MAP_BOX }, depthShade: { ...DEFAULT_DEPTH_SHADE }, linkLook: 'style', slideTemplate: null, slideThemes: [], askWholeDrawing: true, palettes: [], toolboxes: defaultToolboxes(), ribbons: {}, quickBar: null,
  myStyles: [], modeStyles: {}, darkPage: false, darkPalette: 'Graphite', darkPalettes: [],
  guides: { slides: true, design: true },
  orient: { ...DEFAULT_ORIENT },
  nudge: { ...DEFAULT_NUDGE },
  wheel: 'scroll',
  pageLook: { ...DEFAULT_PAGE_LOOK },
  docPins: [],
  docRuler: false,
  docCropMarks: false,
  docWhiteSpace: true,
  siPreview: DEFAULT_SI_PREVIEW,
  sheetFormulaBar: true,
  updateCheck: true, updateChannel: 'latest', pubchemNames: true, convertChemDraw: false, officeStructures: { docx: 'pictures', pptx: 'pictures', xlsx: 'pictures' }, pictureDrawing: true, exportDpi: 300, exportBackground: 'clear', matchStructure: true, fileTypesOffered: false, wordObjectsOffered: false, reviewName: '', skipVersion: null, lastVersion: null, updatedFrom: null, recentFiles: [], recentSymbols: [], highlightLooks: [], formatFavorites: [], quickParts: [], docDesign: null,
  slideRuler: false,
  slidePanes: { warnings: false, analysis: false },
  slideGrid: false,
  rulerUnits: typeof navigator !== 'undefined' && /^[a-z]{2,3}-(US|LR|MM)\b/i.test(navigator.language) ? 'in' : 'cm',
  rulerFrom: 'centre',
  scheme: DEFAULT_SCHEME_PREFS,
  analysis: DEFAULT_ANALYSIS,
  newman: DEFAULT_NEWMAN_PREFS,
  chairs: DEFAULT_CHAIR_PREFS,
  view3d: DEFAULT_VIEW3D_PREFS,
  focal: DEFAULT_FOCAL_PREFS,
  keep: DEFAULT_KEEP,
  ai: DEFAULT_AI,
  live: DEFAULT_LIVE,
  kbColumns: {},
  rgroupColumns: parseRGroupColumns(null),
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
export function toolboxScaleOf(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.max(TOOLBOX_SCALE_MIN, Math.min(TOOLBOX_SCALE_MAX, Math.round(n))) : 100;
}

const STORAGE_KEY = 'chem-illustrator.settings';

/** Read settings saved as text, keeping only what makes sense. */
export function parseSettings(text: string | null | undefined): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS, hotkeys: {}, autoChemRules: { ...DEFAULT_AUTO_CHEM_RULES }, chemCheckRules: { ...DEFAULT_CHEM_CHECK_RULES }, replacements: DEFAULT_SETTINGS.replacements.map(([a, b]) => [a, b]), dictionary: [], modeColours: { ...DEFAULT_MODE_COLOURS }, nicknames: {}, templates: [], palettes: [], toolboxes: defaultToolboxes(), ribbons: {}, quickBar: null, myStyles: [], modeStyles: {}, darkPalettes: [], guides: { ...DEFAULT_SETTINGS.guides }, orient: { ...DEFAULT_ORIENT }, pageLook: { ...DEFAULT_PAGE_LOOK }, docPins: [], recentFiles: [], recentSymbols: [], highlightLooks: [], formatFavorites: [], quickParts: [], scheme: { ...DEFAULT_SCHEME_PREFS }, analysis: parseAnalysisPrefs(null), newman: parseNewmanPrefs(null), chairs: parseChairPrefs(null), view3d: parseView3dPrefs(null), focal: { ...DEFAULT_FOCAL_PREFS }, siPreview: { ...DEFAULT_SI_PREVIEW }, keep: { ...DEFAULT_KEEP }, ai: { ...DEFAULT_AI }, live: { ...DEFAULT_LIVE, allowed: [] }, kbColumns: {}, rgroupColumns: parseRGroupColumns(null), officeStructures: { ...DEFAULT_SETTINGS.officeStructures } };
  if (!text) return s;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return s; }
  if (!raw || typeof raw !== 'object') return s;
  const r = raw as Record<string, unknown>;
  if (r.hotkeys && typeof r.hotkeys === 'object' && !Array.isArray(r.hotkeys)) s.hotkeys = r.hotkeys as KeyOverrides;
  for (const k of ['bondRoom', 'piTilt', 'keepHotspotOnBond', 'stickyHotspot', 'fixedLength', 'fixedAngles', 'devTools', 'showRoles', 'showAllRoles', 'chemTyping', 'stereoItalic', 'boldNumbers', 'autoLinks', 'linkCtrlClick', 'spellCheck', 'scrollBars', 'ribbonCollapsed', 'ribbonAutoFold', 'tabsInMenu', 'menusInFile', 'welcomed', 'welcomeOff', 'groupTips', 'toolTips', 'penInk', 'inkSnap', 'askWholeDrawing', 'darkPage', 'circledCharges', 'chargesClear', 'chargesOutside', 'ionCharges', 'saltGroups', 'groupOutline', 'rerouteArrows', 'arrowProducts', 'arrowFromMinus', 'resonanceTips', 'superscriptR', 'superscriptRText', 'updateCheck', 'pubchemNames', 'convertChemDraw', 'pictureDrawing', 'matchStructure', 'fileTypesOffered', 'wordObjectsOffered'] as const) if (typeof r[k] === 'boolean') s[k] = r[k] as boolean;
  s.warningTypes = cleanSwitches(r.warningTypes);
  // (one checkbox, before each type had its own)
  if (r.nearWarnings === false && !r.warningTypes) for (const id of ['structure.near-structure', 'structure.inside-ring']) s.warningTypes = withOffEverywhere(s.warningTypes, id, true);
  if (typeof r.chemCheck === 'boolean') s.chemCheck = r.chemCheck;
  else if (typeof r.spellCheck === 'boolean') s.chemCheck = r.spellCheck;
  if (r.chemCheckRules && typeof r.chemCheckRules === 'object') {
    const cr = r.chemCheckRules as Record<string, unknown>;
    for (const k of ISSUE_KINDS) if (typeof cr[k] === 'boolean') s.chemCheckRules[k] = cr[k] as boolean;
  }
  if (r.autoChemRules && typeof r.autoChemRules === 'object') {
    const ar = r.autoChemRules as Record<string, unknown>;
    for (const k of ['formula', 'solvent', 'nucleus'] as const) if (typeof ar[k] === 'boolean') s.autoChemRules[k] = ar[k] as boolean;
  }
  if (r.snapAngleStep === 10 || r.snapAngleStep === 15 || r.snapAngleStep === 30) s.snapAngleStep = r.snapAngleStep;
  if (r.exportDpi === 150 || r.exportDpi === 300 || r.exportDpi === 600) s.exportDpi = r.exportDpi;
  if (r.exportBackground === 'clear' || r.exportBackground === 'white') s.exportBackground = r.exportBackground;
  for (const k of ['arrowStartGap', 'arrowEndGap'] as const) if (typeof r[k] === 'number' && isFinite(r[k] as number) && (r[k] as number) >= 0) s[k] = Math.min(50, r[k] as number);
  if (typeof r.bondEnds === 'number' && isFinite(r.bondEnds)) s.bondEnds = Math.max(0, Math.min(1, r.bondEnds));
  if (MAP_LOOKS.some((l) => l.value === r.mapLook)) s.mapLook = r.mapLook as MapLook;
  // 'peach' (the first default) is the light peach box, now the starting custom format
  else if (r.mapLook === 'peach') s.mapLook = 'custom';
  if (r.mapBox !== undefined) s.mapBox = mapBoxStyle(r.mapBox);
  if (r.depthShade) s.depthShade = readDepthShade(r.depthShade);
  if (r.focal !== undefined) s.focal = parseFocalPrefs(r.focal);
  s.inkLooks = parseInkLooks(r.inkLooks);
  if (r.touchMode === 'auto' || r.touchMode === 'on' || r.touchMode === 'off') s.touchMode = r.touchMode;
  s.orient = parseOrient(r.orient);
  s.nudge = parseNudge(r.nudge);
  if (WHEEL_DOES.includes(r.wheel as WheelDoes)) s.wheel = r.wheel as WheelDoes;
  s.pageLook = parsePageLook(r.pageLook);
  if (r.page === null) s.page = null;
  else if (r.page && typeof r.page === 'object') {
    const p = r.page as Record<string, unknown>;
    const count = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 1 && v < 1000 ? v : undefined);
    const across = count(p.across), down = count(p.down);
    const grid = readPageTag(p.walls && typeof p.walls === 'object' ? JSON.stringify({ walls: p.walls }) : null);
    if (typeof p.w === 'number' && typeof p.h === 'number' && p.w > 10 && p.h > 10) {
      s.page = { w: p.w, h: p.h, grow: p.grow !== false, ...(typeof p.name === 'string' ? { name: p.name } : {}), ...(across ? { across } : {}), ...(down ? { down } : {}), ...(grid?.walls ? { walls: grid.walls } : {}) };
    }
  }
  if (r.officeStructures && typeof r.officeStructures === 'object') {
    const o = r.officeStructures as Record<string, unknown>;
    const as = (v: unknown): StructuresAs => (v === 'chemdraw' ? 'chemdraw' : 'pictures');
    s.officeStructures = { docx: as(o.docx), pptx: as(o.pptx), xlsx: as(o.xlsx) };
  }
  if (r.titleBar === 'app' || r.titleBar === 'system') s.titleBar = r.titleBar;
  if (typeof r.uiScale === 'number') s.uiScale = clampUiScale(r.uiScale);
  if (r.updateChannel === 'stable' || r.updateChannel === 'latest') s.updateChannel = r.updateChannel;
  if (typeof r.textBar === 'string' && ['docked', 'floating', 'hidden'].includes(r.textBar)) s.textBar = r.textBar as Settings['textBar'];
  if (r.canvasRibbon === 'classic' || r.canvasRibbon === 'simple') s.canvasRibbon = r.canvasRibbon;
  if (r.appTheme === 'system' || r.appTheme === 'light' || r.appTheme === 'dark' || r.appTheme === 'darkgray') s.appTheme = r.appTheme;
  if (r.density === 'snug' || r.density === 'cozy' || r.density === 'normal' || r.density === 'standard' || r.density === 'large') s.density = r.density;
  // ('compact' was the old name for the default, now Cozy)
  else if (r.density === 'compact') s.density = 'cozy';
  if (r.shadows === 'light' || r.shadows === 'strong' || r.shadows === 'off') s.shadows = r.shadows;
  if (r.iconLook === 'mode' || r.iconLook === 'kind') s.iconLook = r.iconLook;
  if (r.iconSet === 'new' || r.iconSet === 'classic') s.iconSet = r.iconSet;
  if (r.shapeInk === 'neutral' || r.shapeInk === 'accent') s.shapeInk = r.shapeInk;
  if (typeof r.toolCells === 'string' && ['off', 'grid', 'raised', 'both'].includes(r.toolCells)) s.toolCells = r.toolCells as Settings['toolCells'];
  if (typeof r.oneColumnTools === 'boolean') s.oneColumnTools = r.oneColumnTools;
  if (typeof r.startView === 'boolean') s.startView = r.startView;
  if (typeof r.enterFinishesText === 'boolean') s.enterFinishesText = r.enterFinishesText;
  if (r.animations === 'off' || r.animations === 'fast' || r.animations === 'normal') s.animations = r.animations;
  if (typeof r.offerFigures === 'boolean') s.offerFigures = r.offerFigures;
  if (GROUP_ANSWERS.includes(r.pasteGroups as GroupAnswer)) s.pasteGroups = r.pasteGroups as GroupAnswer;
  if (typeof r.pasteLabelsAllSlides === 'boolean') s.pasteLabelsAllSlides = r.pasteLabelsAllSlides;
  if (r.pasteLabels && typeof r.pasteLabels === 'object') {
    const p = r.pasteLabels as Record<string, unknown>;
    s.pasteLabels = { drawing: p.drawing !== false, slides: p.slides !== false, design: p.design !== false, document: p.document !== false, sheet: p.sheet !== false };
  }
  if (r.templatesOnNew && typeof r.templatesOnNew === 'object') {
    const t = r.templatesOnNew as Record<string, unknown>;
    s.templatesOnNew = { document: t.document !== false, sheet: t.sheet !== false, slides: t.slides !== false };
  }
  if (r.sheetTemplateUnits === 'header' || r.sheetTemplateUnits === 'cell' || r.sheetTemplateUnits === 'both') s.sheetTemplateUnits = r.sheetTemplateUnits;
  if (typeof r.sheetSmilesStructures === 'boolean') s.sheetSmilesStructures = r.sheetSmilesStructures;
  if (isCsvSeparator(r.csvSeparator)) s.csvSeparator = r.csvSeparator;
  if (isEnterMove(r.sheetEnter)) s.sheetEnter = r.sheetEnter;
  if (r.linkLook === 'style' || r.linkLook === 'keep') s.linkLook = r.linkLook;
  if (Array.isArray(r.replacements)) {
    s.replacements = r.replacements.filter((x): x is [string, string] => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string' && x[0] !== '').map(([a, b]) => [a, b]);
  }
  s.modeColours = parseModeColours(r.modeColours);
  if (r.nicknames && typeof r.nicknames === 'object' && !Array.isArray(r.nicknames)) {
    for (const [k, v] of Object.entries(r.nicknames as Record<string, unknown>)) if (k.trim() && typeof v === 'string' && v.trim()) s.nicknames[k.trim()] = v.trim();
  }
  if (typeof r.reviewName === 'string') s.reviewName = r.reviewName.trim().slice(0, 80);
  s.quickParts = parseQuickParts(r.quickParts);
  s.docDesign = parseDesign(r.docDesign);
  // (those that can't be read are tried again each time, and stay in the file)
  const unread: unknown[] = [];
  s.templates = parseOwnTemplates(r.templates, unread);
  const had = new Set(s.templates.map((t) => t.id));
  s.templates = s.templates.concat(parseOwnTemplates(r.templatesUnread, unread).filter((t) => !had.has(t.id)));
  // (each once: the same settings can be imported again and again)
  if (unread.length) s.templatesUnread = [...new Map(unread.map((t) => [JSON.stringify(t), t])).values()];
  if (typeof r.splitWidth === 'number' && isFinite(r.splitWidth)) s.splitWidth = Math.min(0.8, Math.max(0.2, r.splitWidth));
  if (typeof r.slidePaneWidth === 'number' && isFinite(r.slidePaneWidth)) s.slidePaneWidth = Math.round(Math.min(SLIDE_PANE_MAX, Math.max(SLIDE_PANE_MIN, r.slidePaneWidth)));
  if (typeof r.notesHeight === 'number' && isFinite(r.notesHeight)) s.notesHeight = Math.round(Math.min(NOTES_MAX, Math.max(NOTES_MIN, r.notesHeight)));
  // (panes left at their old starting sizes take the new, smaller ones: one line of notes, a narrower slide list; UI audit U21)
  if (r.notesHeight === 84) s.notesHeight = 32;
  if (r.slidePaneWidth === 212) s.slidePaneWidth = 160;
  if (typeof r.slideNotes === 'boolean') s.slideNotes = r.slideNotes;
  if (typeof r.citeStyle === 'string' && knownStyle(r.citeStyle)) s.citeStyle = r.citeStyle;
  s.citeOptions = cleanOptions(r.citeOptions);
  s.palettes = parsePalettes(r.palettes);
  s.toolboxes = parseToolboxes(r.toolboxes);
  s.ribbons = parseRibbons(r.ribbons);
  s.quickBar = parseQuick(r.quickBar);
  s.myStyles = parseOwnStyles(r.myStyles);
  s.modeStyles = parseModeStyles(r.modeStyles);
  if (typeof r.darkPalette === 'string' && r.darkPalette.trim()) s.darkPalette = r.darkPalette.trim();
  s.darkPalettes = parseDarkPalettes(r.darkPalettes);
  if (r.guides && typeof r.guides === 'object') {
    const g = r.guides as Record<string, unknown>;
    for (const k of ['slides', 'design'] as const) if (typeof g[k] === 'boolean') s.guides[k] = g[k] as boolean;
  }
  if (typeof r.docRuler === 'boolean') s.docRuler = r.docRuler;
  if (typeof r.docCropMarks === 'boolean') s.docCropMarks = r.docCropMarks;
  if (typeof r.docWhiteSpace === 'boolean') s.docWhiteSpace = r.docWhiteSpace;
  if (r.siPreview !== undefined) s.siPreview = parseSiPreviewLook(r.siPreview);
  if (typeof r.sheetFormulaBar === 'boolean') s.sheetFormulaBar = r.sheetFormulaBar;
  if (typeof r.slideRuler === 'boolean') s.slideRuler = r.slideRuler;
  if (r.slidePanes && typeof r.slidePanes === 'object') { const sp = r.slidePanes as Record<string, unknown>; s.slidePanes = { warnings: sp.warnings === true, analysis: sp.analysis === true }; }
  if (typeof r.slideGrid === 'boolean') s.slideGrid = r.slideGrid;
  if (r.rulerUnits === 'in' || r.rulerUnits === 'cm') s.rulerUnits = r.rulerUnits;
  if (r.rulerFrom === 'centre' || r.rulerFrom === 'corner') s.rulerFrom = r.rulerFrom;
  if (Array.isArray(r.docPins)) s.docPins = ['para', 'style', 'page', 'hf'].filter((k) => (r.docPins as unknown[]).includes(k));
  if (r.methylStyle === 'Me' || r.methylStyle === 'CH3') s.methylStyle = r.methylStyle;
  if (ALKYL_LOOKS.includes(r.alkylLook as AlkylLook)) s.alkylLook = r.alkylLook as AlkylLook;
  // (not 'disc': that was the default for a while and every saved settings file holds it, so it goes back to the box)
  if (['box', 'soft', 'circle', 'dashed', 'corners'].includes(r.warnLook as string)) s.warnLook = r.warnLook as Settings['warnLook'];
  if (r.ringArrows === 'inside' || r.ringArrows === 'outside') s.ringArrows = r.ringArrows;
  if (r.groupClick === 'group' || r.groupClick === 'item') s.groupClick = r.groupClick;
  if (r.axialStyle === 'RaSa' || r.axialStyle === 'PM') s.axialStyle = r.axialStyle;
  if (r.donorStereo === 'metal' || r.donorStereo === 'free') s.donorStereo = r.donorStereo;
  if (typeof r.stereoParens === 'boolean') s.stereoParens = r.stereoParens;
  if (typeof r.stereoSize === 'number' && isFinite(r.stereoSize)) s.stereoSize = Math.min(STEREO_SIZE_MAX, Math.max(STEREO_SIZE_MIN, r.stereoSize));
  if (r.unflaggedWedges === 'racemic' || r.unflaggedWedges === 'absolute') s.unflaggedWedges = r.unflaggedWedges;
  if (typeof r.slideTemplate === 'string' || r.slideTemplate === null) s.slideTemplate = r.slideTemplate as string | null;
  s.slideThemes = parseThemes(r.slideThemes);
  s.highlightLooks = parseLooks(r.highlightLooks);
  s.formatFavorites = parseFavorites(r.formatFavorites);
  if (Array.isArray(r.recentFiles)) s.recentFiles = r.recentFiles.filter((p): p is string => typeof p === 'string' && p.trim() !== '').slice(0, 10);
  s.recentSymbols = parseRecent(r.recentSymbols);
  if (typeof r.skipVersion === 'string' || r.skipVersion === null) s.skipVersion = r.skipVersion as string | null;
  if (typeof r.lastVersion === 'string') s.lastVersion = r.lastVersion;
  if (typeof r.updatedFrom === 'string') s.updatedFrom = r.updatedFrom;
  s.scheme = parseSchemePrefs(r.scheme);
  s.analysis = parseAnalysisPrefs(r.analysis);
  s.newman = parseNewmanPrefs(r.newman);
  s.chairs = parseChairPrefs(r.chairs);
  s.view3d = parseView3dPrefs(r.view3d);
  s.keep = parseKeepPrefs(r.keep);
  s.ai = parseAiPrefs(r.ai);
  s.live = parseLivePrefs(r.live);
  s.kbColumns = parseKbLayouts(r.kbColumns);
  s.rgroupColumns = parseRGroupColumns(r.rgroupColumns);
  if (Array.isArray(r.dictionary)) s.dictionary = r.dictionary.filter((w): w is string => typeof w === 'string' && w.trim() !== '').map((w) => w.trim());
  if (typeof r.straightenLinear === 'boolean') s.straightenLinear = r.straightenLinear;
  if (r.cursorAids) s.cursorAids = parseCursorAids(r.cursorAids);
  if (ELECTRON_METHODS.includes(r.electronMethod as ElectronMethod)) s.electronMethod = r.electronMethod as ElectronMethod;
  if (typeof r.haptoDelocalized === 'boolean') s.haptoDelocalized = r.haptoDelocalized;
  if (r.toolboxScale != null) s.toolboxScale = toolboxScaleOf(r.toolboxScale);
  // settings the web version saved before it started in Dark Gray with the Simplified ribbon move to
  // that look once, where they still hold what the app used to start with (the System theme, the
  // Classic ribbon: a default that was saved can't be told from a choice). A Light or Dark theme was
  // chosen, so it stays; after the move, whatever is chosen stays.
  const look = r.webLook === 1 || r.webLook === 2 ? r.webLook : 0;
  if (webDefaults() && look < 1 && Object.keys(r).length) {
    if (s.appTheme === 'system') s.appTheme = 'darkgray';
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
export function settingsText(s: Settings): string {
  return JSON.stringify({ app: 'Chem Illustrator', version: 1, ...s }, null, 2) + '\n';
}

/** Settings that belong to this computer: left out of an export, and kept as they are by an import. */
export const THIS_COMPUTER = ['live', 'recentFiles', 'fileTypesOffered', 'wordObjectsOffered', 'skipVersion', 'lastVersion', 'updatedFrom', 'welcomed', 'welcomeOff'] as const;

/**
 * Every setting in one file to keep or take to another computer (Edit ▸ Settings File ▸ Export Settings): keys,
 * toolboxes, preferences, your own templates, nicknames, styles, palettes, themes and looks.
 */
export function exportText(s: Settings, date = new Date()): string {
  const out: Record<string, unknown> = { app: 'Chem Illustrator', kind: 'settings', version: 1, exported: date.toISOString().slice(0, 10), ...s };
  for (const k of THIS_COMPUTER) delete out[k];
  return JSON.stringify(out, null, 2) + '\n';
}

/**
 * The settings in a file saved with Export Settings (or a copy of settings.json), over the ones in
 * use now: what the file leaves out stays as it is, and so does what belongs to this computer.
 * A file saved from the Hotkeys window changes the keys only. Null when the file is neither.
 */
export function importSettings(text: string, now: Settings): { settings: Settings; only?: 'hotkeys'; /** The settings the file gives. */ keys: string[]; /** What of the file there was no room for, as a sentence. */ cut?: string } | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.kind === 'hotkeys') {
    if (!r.hotkeys || typeof r.hotkeys !== 'object' || Array.isArray(r.hotkeys)) return null;
    return { settings: { ...now, hotkeys: r.hotkeys as KeyOverrides }, only: 'hotkeys', keys: ['hotkeys'] };
  }
  if (r.app !== 'Chem Illustrator' || (r.kind !== undefined && r.kind !== 'settings')) return null;
  const merged: Record<string, unknown> = { ...JSON.parse(settingsText(now)), ...r };
  for (const k of THIS_COMPUTER) merged[k] = now[k];
  // the AI settings of this computer stay as they are (its service, address, model, Local only,
  // whether the Assistant is on and whether the whole document starts ticked to send): a key kept here
  // is for that service and address, and a file never turns the Assistant on or sends more; only how
  // the Assistant shows (its look) comes from the file
  const fileAi = r.ai && typeof r.ai === 'object' && !Array.isArray(r.ai) ? parseAiPrefs(r.ai) : null;
  const kept: AiPrefs = { ...now.ai };
  delete kept.assistantLook;
  merged.ai = fileAi ? { ...kept, ...(fileAi.assistantLook ? { assistantLook: fileAi.assistantLook } : {}) } : now.ai;
  const cut = [palettesCut(r.palettes), templatesUnreadText(r.templates)].filter(Boolean).join(' ');
  // (not the AI settings, which are this computer's but for one)
  const keys = Object.keys(r).filter((k) => k !== 'ai' && !(THIS_COMPUTER as readonly string[]).includes(k));
  return { settings: parseSettings(JSON.stringify(merged)), keys, ...(cut ? { cut } : {}) };
}

/** What to say of the templates in saved settings that can't be read: once, as they are then kept apart (Settings.templatesUnread). Null when all can. */
export function templatesUnreadText(raw: unknown): string | null {
  const unread: unknown[] = [];
  parseOwnTemplates(raw, unread);
  if (!unread.length) return null;
  const names = unread.map((t) => (t as { name?: unknown }).name).filter((n): n is string => typeof n === 'string' && !!n.trim()).map((n) => `\u201c${n.trim().slice(0, 60)}\u201d`);
  const shown = names.slice(0, 3).join(', '), one = unread.length === 1;
  return `${one ? 'One of your templates' : `${unread.length} of your templates`}${shown ? ` (${shown}${unread.length > 3 ? ', \u2026' : ''})` : ''} couldn\u2019t be read, so ${one ? 'it isn\u2019t' : 'they aren\u2019t'} in My templates. ${one ? 'It stays' : 'They stay'} in the settings file.`;
}

/** The settings couldn't be read this time: saving would write over them, so it doesn't. */
let keepOff = false;

/** Whether saved settings text can be read at all (a damaged file can't). */
export function settingsReadable(text: string): boolean {
  try {
    const raw = JSON.parse(text);
    return !!raw && typeof raw === 'object' && !Array.isArray(raw);
  } catch {
    return false;
  }
}

/** Where the settings are kept: the desktop app's settings.json (and its .bak), or this browser's storage. */
export interface SettingsStore {
  read(): Promise<string | null>;
  readBackup(): Promise<string | null>;
  writeBackup(text: string): Promise<void>;
  /** Write the settings themselves (the backup, put back in a damaged file's place). */
  write(text: string): Promise<void>;
  /** Move a damaged file aside (never written over); says where it went. */
  setAside(): Promise<string>;
}

/** The desktop app's settings commands, one after another: each runs beside the window, and a later write must not be passed by an earlier one. */
let lastCommand: Promise<unknown> = Promise.resolve();
function inTurn<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const run = () => invoke<T>(command, args), p = lastCommand.then(run, run);
  lastCommand = p.catch(() => {});
  return p;
}

const desktopSettings: SettingsStore = {
  read: () => inTurn<string | null>('settings_read'),
  readBackup: () => inTurn<string | null>('settings_backup_read'),
  writeBackup: (text) => inTurn('settings_backup_write', { contents: text }),
  write: (text) => inTurn('settings_write', { contents: wellFormed(text) }),
  setAside: () => inTurn<string>('settings_set_aside'),
};

const browserSettings: SettingsStore = {
  read: async () => localStorage.getItem(STORAGE_KEY),
  readBackup: async () => localStorage.getItem(STORAGE_KEY + '.bak'),
  writeBackup: async (text) => localStorage.setItem(STORAGE_KEY + '.bak', text),
  write: async (text) => localStorage.setItem(STORAGE_KEY, text),
  async setAside() {
    const bad = localStorage.getItem(STORAGE_KEY);
    if (bad !== null) localStorage.setItem(STORAGE_KEY + '.damaged', bad);
    localStorage.removeItem(STORAGE_KEY);
    return 'this browser\u2019s storage';
  },
};

/**
 * The saved settings. Each time they read whole, a copy is kept as a backup; when they can't be
 * read (a damaged file), the damaged one is moved aside and the backup is used instead, so
 * templates, nicknames and keys aren't lost to the defaults. `notice` is told what happened.
 */
export async function loadSettings(notice: (msg: string) => void = () => {}, store: SettingsStore = isTauri() ? desktopSettings : browserSettings): Promise<Settings> {
  const s = await readSettings(notice, store);
  // (a browser's AI keys kept before their address was recorded are tied to the address in these
  // settings now, before Import Settings or anything else can change it)
  settleAiKeys(s.ai);
  return s;
}

async function readSettings(notice: (msg: string) => void, store: SettingsStore): Promise<Settings> {
  let text: string | null;
  try {
    text = await store.read();
  } catch (e) {
    notice(`Your settings couldn't be read (${e}), so defaults are in use until you restart. Settings changes won't be saved, to protect the file.`);
    // (saving now would write over the file that couldn't be read)
    keepOff = true;
    return parseSettings(null);
  }
  if (text === null) return parseSettings(text);
  // an empty file (cut short as it was written, or emptied by a full disk) is lost settings, not new
  // ones: the backup is used when there is one (there is nothing in it to keep aside)
  if (!text.trim()) {
    let backup: string | null = null;
    try { backup = await store.readBackup(); } catch { /* none */ }
    if (backup && settingsReadable(backup)) {
      notice('Your settings file was empty, so the last good copy was restored.');
      return parseSettings(backup);
    }
    return parseSettings(text);
  }
  if (settingsReadable(text)) {
    void store.writeBackup(text).catch(() => {});
    const unread = templatesUnreadText((JSON.parse(text) as { templates?: unknown }).templates);
    if (unread) notice(unread);
    return parseSettings(text);
  }
  let where = '';
  try { where = await store.setAside(); } catch { /* left where it is */ }
  // (it couldn't be moved aside: saving would write over it, so nothing is saved until the next start)
  if (!where) keepOff = true;
  let backup: string | null = null;
  try { backup = await store.readBackup(); } catch { /* none */ }
  const kept = where ? ` The damaged file was kept as ${where}.` : ' The damaged file couldn\u2019t be moved aside, so settings changes won\u2019t be saved, to protect it. To save them again, move or delete the damaged settings file (or make its folder one that can be written to), then restart.';
  if (backup && settingsReadable(backup)) {
    // (put back at once: closed before a setting changes, the next start would find no file, take the
    // defaults, and write them over the backup. Not over a damaged file that couldn't be moved aside)
    if (where) { try { await store.write(backup); } catch { /* used from here on all the same, and written with the next change */ } }
    notice(`Your settings file was damaged, so the last good copy was restored.${kept}`);
    return parseSettings(backup);
  }
  notice(`Your settings file was damaged and no backup was found, so default settings are in use.${kept}`);
  return parseSettings(null);
}

/** Settings by name, each as text to compare. */
type Texts = Map<string, string>;
const textsOf = (text: string): Texts => new Map(Object.entries(JSON.parse(text) as Record<string, unknown>).map(([k, v]) => [k, JSON.stringify(v)]));
/** This window's settings as it last read or saved them, and as they stood in the browser's storage then: another tab of the page saves there too. */
let mine: Texts | null = null, seen: Texts = new Map();
/** Settings another tab changed that this window hasn't taken in: the browser's storage holds more of them than this window, so what is there is looked at each time. */
const behind = new Set<string>();
/** Those set on purpose since (settingsSet): whole, or only the fields named. */
const forced = new Map<string, ReadonlySet<string> | null>();

/** The settings this window starts with (loadSettings', once they are in use): from here on it saves over another tab's only what is changed here. */
export function settingsInUse(s: Settings): void {
  mine = textsOf(settingsText(s));
  forced.clear();
  behind.clear();
  if (isTauri()) return;
  try { seen = textsOf(localStorage.getItem(STORAGE_KEY) ?? '{}'); } catch { seen = new Map(); }
}

/**
 * Settings set on purpose, though they may be what this window has already (an import, a reset): the next save
 * writes them over another tab's. `parts` names the fields set in a group of choices, where only some are (a page
 * that resets a few of them): the rest of the group stays as another tab left it.
 */
export function settingsSet(keys: readonly string[], parts: Readonly<Record<string, readonly string[]>> = {}): void {
  for (const k of keys) forced.set(k, null);
  for (const [k, fields] of Object.entries(parts)) {
    if (forced.get(k) === null) continue;
    forced.set(k, new Set([...(forced.get(k) ?? []), ...fields]));
  }
}

/** Settings of separate choices by name, and lists of things with a name each: what two tabs changed in one of them is put together. (Any other is one choice: the last one made.) */
const BY_FIELD: ReadonlySet<string> = new Set(['hotkeys', 'nicknames', 'guides', 'autoChemRules', 'chemCheckRules', 'warningTypes', 'cursorAids', 'templatesOnNew', 'pasteLabels', 'modeColours', 'slidePanes', 'ai', 'focal', 'depthShade', 'siPreview']);
const BY_NAME: ReadonlySet<string> = new Set(['templates', 'slideThemes', 'palettes', 'myStyles', 'darkPalettes', 'highlightLooks', 'formatFavorites', 'quickParts', 'dictionary', 'replacements']);
/** Settings that say something only together: a style, and what is changed in it. */
const TOGETHER: readonly (readonly string[])[] = [['citeStyle', 'citeOptions']];
/**
 * Fields of a group that say something only together, so that two tabs never make a pair that neither of them chose:
 * the assistant's service with the model and address it is reached by, whether it stays on this computer, and the
 * two flags that stand for one choice of three (whether the whole document is sent once, from then on, or always).
 * What is sent is chosen for the service it is sent to, so the whole of it is taken from the tab that changed any
 * of it: otherwise one tab's cloud service could be left with the other tab's "send the whole document", which it
 * chose for a model on this computer.
 */
const FIELDS_TOGETHER: Readonly<Record<string, readonly (readonly string[])[]>> = { ai: [['provider', 'model', 'base', 'localOnly', 'sendDocument', 'keepDocument']] };

/**
 * Fields of a group whose safer answer stands when two tabs are put together: a tab that did not
 * turn "Keep everything on this computer" off never means work to be sent away, so it stays on
 * where either tab has it on. Turned off here on purpose, it stays off.
 */
const SAFER_ON: Readonly<Record<string, readonly string[]>> = { ai: ['localOnly'] };

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** `merged` with those of a group's fields whose safer answer stands (SAFER_ON) kept on. */
function withSafer(key: string, merged: unknown, theirs: unknown, was: unknown, now: unknown): unknown {
  const fields = SAFER_ON[key];
  if (!fields || !isMap(merged)) return merged;
  const they = isMap(theirs) ? theirs : {}, had = isMap(was) ? was : {}, has = isMap(now) ? now : {};
  const out = { ...merged };
  for (const f of fields) {
    if (has[f] === false && had[f] === true) continue;
    if (they[f] === true || has[f] === true) out[f] = true;
  }
  return out;
}
/** `theirs` with what was changed from `was` to `now`, field by field. */
function withFields(theirs: unknown, was: unknown, now: unknown, together: readonly (readonly string[])[] = []): unknown {
  // (a group of choices this window or the other has none of yet, a shortcut context nobody has
  // changed here, stands for an empty one: what the other tab put in it is kept)
  if (!isMap(now) && !isMap(was)) return now;
  if (!isMap(theirs) && !isMap(now)) return now;
  const they = isMap(theirs) ? theirs : {}, had = isMap(was) ? was : {}, has = isMap(now) ? now : {};
  const out = new Map(Object.entries(they));
  // (a set of fields that say something only together: changed here, they are all taken from here, so that the
  // other tab's service is never left with this tab's model, or one choice of three with neither tab's answer)
  for (const unit of together) {
    if (!unit.some((f) => JSON.stringify(had[f]) !== JSON.stringify(has[f]))) continue;
    for (const f of unit) { if (Object.hasOwn(has, f)) out.set(f, has[f]); else out.delete(f); }
  }
  const asOne = new Set(together.flat());
  for (const f of new Set([...Object.keys(had), ...Object.keys(has)])) {
    if (asOne.has(f)) continue;
    const a = Object.hasOwn(had, f) ? had[f] : undefined, b = Object.hasOwn(has, f) ? has[f] : undefined;
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    // (emptied here: the fields this window had go, and what the other tab put there stays; the group goes only when nothing is left)
    if (b === undefined && isMap(a) && isMap(out.get(f))) {
      const left = withFields(out.get(f), a, {});
      if (isMap(left) && Object.keys(left).length) out.set(f, left); else out.delete(f);
    } else if (b === undefined) out.delete(f);
    else out.set(f, withFields(out.get(f), a, b));
  }
  if (!isMap(now) && !out.size) return now;
  return Object.fromEntries(out);
}
/** `merged` with the fields this window set on purpose as they stand here: the rest stays as the other tab left it. */
function withForced(merged: unknown, now: unknown, fields: ReadonlySet<string> | null | undefined): unknown {
  if (!fields || !isMap(merged)) return merged;
  const has = isMap(now) ? now : {}, out = { ...merged };
  for (const f of fields) { if (Object.hasOwn(has, f)) out[f] = has[f]; else delete out[f]; }
  return out;
}
/** A list's things by what names each (its id where it has one, else its name: a word is its own, a replacement's the text typed); null when one has neither, or two have the same. */
function byName(list: unknown): Map<string, unknown> | null {
  if (!Array.isArray(list)) return null;
  const out = new Map<string, unknown>(), next = new Map<string, number>();
  for (const x of list) {
    // (a template or a slide theme is told by its id, which stays as its name is typed over)
    const id: unknown = isMap(x) && (typeof x.id === 'string' || typeof x.id === 'number') ? `id:${String(x.id)}` : null;
    const name: unknown = id ?? (typeof x === 'string' ? x : Array.isArray(x) ? x[0] : isMap(x) ? x.name : null);
    if (typeof name !== 'string') return null;
    // (two of one name, as two palettes or one word typed twice may be: each is told by which of them it is)
    let key = name;
    // (from where the last of its name left off: those before are taken)
    // bounded: at most once around for each thing already in the list
    for (let n = next.get(name) ?? 2; out.has(key); n++) { key = `${name}#${n}`; next.set(name, n + 1); }
    out.set(key, x);
  }
  return out;
}
/** `theirs` with the things added, changed and deleted from `was` to `now`. */
function withThings(theirs: unknown, was: unknown, now: unknown): unknown {
  const out = byName(theirs), a = byName(was), b = byName(now);
  if (!out || !a || !b) return now;
  for (const name of a.keys()) if (!b.has(name)) out.delete(name);
  for (const [name, x] of b) if (JSON.stringify(x) !== JSON.stringify(a.get(name))) out.set(name, x);
  return [...out.values()];
}

/** Save this window's settings in the browser: with those another tab changed since, where this window left them alone. */
function saveBesideOtherTabs(text: string): void {
  const now = textsOf(text), was = mine, stored = localStorage.getItem(STORAGE_KEY);
  const out = JSON.parse(text) as Record<string, unknown>, theirs = new Set<string>();
  // (nothing there, or damaged: written whole)
  if (was && stored !== null && settingsReadable(stored)) {
    const there = textsOf(stored);
    const changed = (k: string) => forced.has(k) || now.get(k) !== was.get(k);
    for (const k of new Set([...now.keys(), ...seen.keys(), ...there.keys()])) {
      const t = there.get(k), fields = forced.get(k);
      // (set on purpose whole, or in a group that is not put together field by field: written over the other tab's)
      if (k === 'app' || k === 'version' || (forced.has(k) && !(fields && BY_FIELD.has(k))) || (t === seen.get(k) && !behind.has(k))) continue;
      const read = (x: string | undefined): unknown => (x === undefined ? undefined : JSON.parse(x));
      if (!changed(k)) {
        if (TOGETHER.some((l) => l.includes(k) && l.some(changed))) continue;
        if (t === undefined) delete out[k]; else out[k] = read(t);
      } else if (BY_FIELD.has(k)) out[k] = withSafer(k, withForced(withFields(read(t), read(was.get(k)), read(now.get(k)), FIELDS_TOGETHER[k] ?? []), read(now.get(k)), fields), read(t), read(was.get(k)), read(now.get(k)));
      else if (BY_NAME.has(k)) out[k] = withThings(read(t), read(was.get(k)), read(now.get(k)));
      else continue;
      theirs.add(k);
    }
  }
  localStorage.setItem(STORAGE_KEY, theirs.size ? JSON.stringify(out, null, 2) + '\n' : text);
  // (only once saved: a full storage leaves them to be written next time)
  mine = now;
  forced.clear();
  // (what another tab changed is still that, next time: also where that tab has since put back what was there at first,
  // a word added and deleted again)
  behind.clear();
  for (const k of theirs) behind.add(k);
  for (const k of new Set([...now.keys(), ...seen.keys()])) if (!theirs.has(k)) { const v = now.get(k); if (v === undefined) seen.delete(k); else seen.set(k, v); }
}

let pending: { timer: ReturnType<typeof setTimeout>; write: () => Promise<void> } | null = null;

/** Save settings shortly (several quick changes make one write). Failures are reported, never fatal. */
export function saveSettings(s: Settings, onError: (msg: string) => void = () => {}): void {
  if (keepOff) return;
  if (pending) clearTimeout(pending.timer);
  const write = async () => {
    const text = settingsText(s);
    try {
      // (in a browser this happens at once, before anything is awaited, so a page being left still gets it)
      if (isTauri()) await desktopSettings.write(text);
      else saveBesideOtherTabs(text);
    } catch (e) {
      onError(`Settings were not saved: ${e}`);
    }
  };
  pending = { timer: setTimeout(() => { pending = null; void write(); }, 300), write };
}

/** Write settings waiting to be saved now (the window or page is going). */
export async function flushSettings(): Promise<void> {
  const p = pending;
  if (p) {
    clearTimeout(p.timer);
    pending = null;
    await p.write();
  }
  // (and one that has begun, which the closing window would cut short: not for ever, on a disk that doesn't answer)
  await Promise.race([lastCommand, new Promise((r) => { setTimeout(r, 3000); })]);
}

/** Where the settings live, for the Hotkeys window. */
export async function settingsLocation(): Promise<string> {
  if (!isTauri()) return 'this browser’s storage for the page';
  try { return await invoke<string>('settings_path'); } catch { return 'the app’s settings folder'; }
}

