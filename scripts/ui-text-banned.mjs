// The words the style guide replaces (S26, S64, S70, S81 and menu paths), in a file of their own with
// no imports: the UI text lint (scripts/lint-ui-text.mjs) checks the app's text with them, and the
// change-file check (scripts/changelog.mjs, run without npm ci) the lines a pull request adds to
// changes/, which become Help ▸ What's New.

/**
 * The pages of Edit ▸ Settings, as the Settings window names them: the titles of SETTINGS_PAGES in
 * src/main.ts (kept in step by hand; a test checks).
 */
export const SETTINGS_PAGE_NAMES = ['General', 'Typing and Proofing', 'Warnings', 'Keyboard Shortcuts', 'Appearance and Colors', 'Ribbon, Toolboxes and Bars',
  'Canvas Page and Navigation', 'Structure Drawing', 'Drawing Style', 'Schemes and Reactions', 'Newman Projections', 'Analysis', 'NMR Prediction',
  'Documents, Sheets and Export', 'AutoSave and Recovery', 'AI and Online'];
export const SETTINGS_PAGE_USE = 'the name of a real page of Edit ▸ Settings';

/** Words the style guide replaces, with the rule and the word to use instead. Case-insensitive. */
export const BANNED = [
  { re: /\bpicked\b/i, rule: 'S26', use: 'selected' },
  // Excel's own command "Pick From Drop-down List" keeps its name; class names such as grid-pick are not words
  { re: /(?<![-\w])pick(?:s|ing)?(?![-\w])(?! From Drop-down List)/i, rule: 'S26', use: 'select (objects, cells, slides) or choose (options, files)' },
  { re: /\byour turn\b|(?<![-\w])turn(?:s|ed|ing)? (?:(?:it|them|the [a-z-]+|a [a-z-]+|this|each [a-z-]+) )?(?:by \d|by [a-z]+ degrees|\d+ ?°|around|round (?:the|its|an?)\b|clockwise|anticlockwise|counterclockwise|counter-clockwise)/i, rule: 'S26', use: 'rotate (or "next", for a turn in a sequence)' },
  { re: /(?<![-\w])turn(?:s|ed|ing)? (?:(?:the|a|an|this|that|each|every|its|their) (?:[a-z-]+ )?)?(?:molecules?|structures?|selection|rings?|drawings?|objects?|shapes?|pictures?|images?|groups?|bonds?|fragments?|arrows?|labels?|captions?|charts?|text box(?:es)?|it|them)\b(?! (?:on|off|in|into|out|up|down|over|to (?:a|an)|back)\b)|\bturned (?:with|to read|to match|to its|in 3-D)\b|\bEach is turned\b|\bNothing to turn\b/i, rule: 'S26', use: 'rotate' },
  { re: /\b[Uu]ntick|\b[Tt]icked\b|\btick (?:it|a|the|what|each|this|them|to)\b|\btick(?:-| )?box(?:es)?\b|\btick list\b|(?<![-\w])Tick\b/, rule: 'S26', use: 'check / uncheck, or check box' },
  { re: /\bcarets?\b/i, rule: 'S70', use: 'cursor' },
  // another program ("the program that made it") is fine
  { re: /\bthe program\b(?! (?:that|which) (?:made|wrote|saved|created|exported))/i, rule: 'S70', use: 'Chemweave' },
  { re: /\byour own\b|\bmy own\b/i, rule: 'S70', use: 'custom' },
  // the separate SI Assistant program is archived: text describes what Chemweave does (S81)
  { re: /\bSI Assistant\b/i, rule: 'S81', use: 'what Chemweave does, without naming the archived SI Assistant' },
  { re: /\b(?:the|its|their|new|same|default) (?:plain )?looks?\b(?! (?:up|for|at|in|like|right|wrong|broken|different|the same)\b)|\b(?:number format|format|style|colors?|fonts?) and looks?\b|\band look of\b|\b(?!let['’])[a-z]+['’]s looks?\b(?! (?:up|for|at|in|like|right|wrong|broken|different|the same)\b)|\blooks? of (?:the|a|its|their|each|every)\b/i, rule: 'S70', use: 'style or formatting, not look' },
  { re: /\btoggl(?:e|es|ed|ing)\b/i, rule: 'S64', use: 'a checkable command named for what it turns on (Snap to Objects)' },
  { re: /\bwork(?:s|ed|ing)? out\b/i, rule: 'S26', use: 'calculate' },
  { re: /\bby itself\b/i, rule: 'S26', use: 'automatically' },
  { re: /\bfor good\b/i, rule: 'S70', use: 'permanently' },
  // a menu path written with ">" ("Edit > Settings > AI Model")
  // (the header menus and the ribbon tabs of each kind of file: drawing, document, slides, spreadsheet, design)
  { re: /\b(?:File|Home|Edit|View|Insert|Format|Tools|Help|Settings|Chemistry|Design|Layout|References|Review|Data|Formulas|Animations|Transitions|Slide Show|Developer|Project) > [A-Z][\w-]*/, rule: 'S70', use: 'menu paths with ▸' },
  // a Settings page that isn't one ("Edit ▸ Settings ▸ AI Model", "Settings ▸ Page Grid"), or a real
  // page's name with more words after it ("Settings ▸ Analysis Box"): the names are SETTINGS_PAGE_NAMES
  // below, in the same order (tests/shell-lows-935.test.ts checks both against src/main.ts) (an SI
  // project's own Project Settings window has pages of its own, as Windows Settings and a website's
  // settings, "zotero.org ▸ Settings", have theirs)
  { re: /(?<!(?:Project|Windows|\.org ▸) )\bSettings…? ▸ (?!(?:General|Typing and Proofing|Warnings|Keyboard Shortcuts|Appearance and Colors|Ribbon, Toolboxes and Bars|Canvas Page and Navigation|Structure Drawing|Drawing Style|Schemes and Reactions|Newman Projections|Analysis|NMR Prediction|Documents, Sheets and Export|AutoSave and Recovery|AI and Online)(?![\w-]| [A-Z]))[A-Z][\w-]*(?: [A-Z][\w-]*)*/, rule: 'S70', use: SETTINGS_PAGE_USE },
];
