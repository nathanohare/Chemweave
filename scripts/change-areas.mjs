// The areas of Chemweave that What's New groups changes by (src/ui/whats-new-window.ts), and which
// one a change file's line belongs to: the name it starts with ("Canvas: ...", "SI Project ▸ Review:
// ..."). In a file of its own with no imports: the app reads it, and so does the change-file check
// (scripts/changelog.mjs, run without npm ci), so a name the check accepts always has a group.

/** Where a change goes whose line names no area. */
export const NO_AREA = 'General';

/**
 * The areas in the order What's New lists them, each with the other names that start a line about
 * it (features, file types and older names of the area), in small letters.
 */
export const AREAS = [
  { name: 'Canvas', also: ['labels', 'label', 'chemistry', 'check structure', 'warnings', 'templates', 'expand label', 'contract label', 'expand generic structure', 'drawing style', 'structure from name or smiles', 'structure from picture', 'structure to name', 'convert ink with ai', 'warnings', 'stereochemistry', 'clean up', 'number compounds', 'abbreviations', 'atom labels', 'bonds', 'brackets', 'biopolymers', 'ink', 'drawing', 'lone pairs', 'aromatic rings', 'join structures', 'label tooltips', 'raise charge digits', '3-d rotation', 'structure from sequence', 'substructure searches', 'my templates', 'structures from picture', 'structure recognition', 'peptides', 'chain tool', 'handwriting', 'nicknames', 'format favorites', 'insert symbol', 'insert ▸ symbol', 'geometry view', 'chemistry formatting'] },
  { name: 'Schemes and Diagrams', also: ['schemes', 'smart scheme', 'smart schemes', 'diagram', 'diagrams', 'energy diagram', 'energy diagrams', 'animate reaction', 'mechanism arrows', 'curved arrows', 'draw next intermediate', 'resonance structures', 'newman projection', 'newman projections', 'catalytic cycles', 'arrange scheme', 'orbitals', 'mo diagram', 'mo diagrams', 'tlc plate', 'crystal structure', 'crystal structures', 'scheme settings', 'reactions', 'arrows', 'check arrows', 'animate', 'reaction animation', 'diagram window', 'diagram quick controls', 'scheme reading', 'smart scheme studio', 'reaction steps', 'reaction cycles', 'gel', 'clean up reaction', 'insert ▸ diagram', 'insert ▸ tlc plate and gel'] },
  { name: 'Presentation', also: ['slides', 'slide', 'slide show', 'presenter view', 'animation', 'animations', 'speaker notes', 'powerpoint', 'compare slides', 'animation pane', 'outline view', 'custom shows', 'slide shows', 'record slide show'] },
  { name: 'Spreadsheet', also: ['spreadsheets', 'sheets', 'charts', 'chart', 'chart pane', 'excel', 'r-group table', 'hammett', 'hammett constants', 'chart data', 'solver', 'pivottables'] },
  { name: 'Document', also: ['documents', 'word', 'equations', 'spelling and grammar', 'headers and footers', 'footnotes', 'review tab', 'review', 'comments', 'typing and proofing', 'typing and spelling'] },
  { name: 'Design', also: ['icon library'] },
  { name: 'SI Project', also: ['si', 'si projects', 'shared si projects', 'si project tables', 'si project live preview', 'si live preview', 'si assistant projects', 'import si', 'manuscript check', 'live link', 'live preview', 'si tables', 'si spectra page', 'project settings', 'journal check', 'import review', 'compile'] },
  { name: 'NMR', also: ['check nmr data', 'nmr (predicted)', 'predicted nmr', 'nmr prediction', 'nmr panel', 'nmr reports', 'nmr spectrum window', 'nmr settings', '1h nmr prediction'] },
  { name: 'Analysis', also: ['analysis panel', 'electron count', 'lab calculator', 'stoichiometry table', 'physical constants', 'boiling points', 'hrms', 'gaussian and orca outputs', '3-d model', 'mass fragmentation', 'hrms reports', 'stoichiometry', 'descriptors', 'attach descriptors', 'gaussian/orca input', '3-d models'] },
  { name: 'Knowledge Base', also: ['ligand library', 'periodic table'] },
  { name: 'Libraries and References', also: ['library', 'libraries', 'my library', 'library location', 'compound library', 'references', 'citations', 'find structure in files', 'pubchem', 'zotero', 'add by pubmed id', 'references from bibtex', 'references window'] },
  { name: 'Files', also: ['file', 'copy and paste', 'export', 'print', 'printing', 'autosave', 'import structures', 'make editable', 'batch convert', 'excel files', 'word files', 'saved word files', 'word documents', 'powerpoint files', 'chemdraw files', 'cdxml files', 'cdxml', 'cdx files', 'opendocument files', 'rtf', 'rtf files', 'sd files', 'molfiles and smiles', 'molfiles', 'rxn files', 'smiles', 'pdf', 'pdf files', 'svg', 'pictures (emf)', 'pasted emf pictures', 'workspaces', 'copy', 'paste', 'pasting', 'open', 'opening files', 'exports', 'pdf export', 'chemistry files', 'saved rtf', 'old excel files', 'windows metafiles', 'cml files', 'scanned pdfs', 'opendocument', 'saved word and rtf files', 'open workspace', 'versions and recovery', 'version history', 'preflight', 'check figure for journal', 'word files with chem4word structures', 'import structures from pdf', 'pictures from windows', 'molecule files', 'saving structures', 'copy as picture and copy picture'] },
  { name: 'Assistant', also: ['ai', 'ai assistant', 'ai assistants', 'ai model'] },
  { name: 'App and Settings', also: ['settings', 'app', 'desktop app', 'web version', 'web app', 'mac', 'windows', 'linux', 'ipad', 'ribbon', 'toolboxes', 'interface', 'windows and menus', 'menus', 'help', 'user guide', 'send feedback', 'updates', "what's new", 'side panel', 'split screen', 'customize the ribbon', 'customize toolboxes', 'keyboard shortcuts', 'check accessibility', 'accessibility', 'touch mode', 'text', 'pictures', 'picture format', 'tables', 'links', 'symbols', 'search commands', 'dark gray', 'dark gray theme', 'selection pane', 'style panel', 'dialog boxes', 'dialogs', 'group tooltips', 'text boxes', 'windows app', 'panes', 'undo', 'customize ribbon', 'quick access toolbar', 'search', 'accessibility checker', 'tabs', 'guides', 'insert link'] },
  { name: 'Command Line', also: ['command line and mcp server', 'mcp server'] },
];

const BY_NAME = new Map(AREAS.flatMap((a) => [a.name, ...a.also].map((n) => [n.toLowerCase(), a.name])));

/** The longest name a line can start with (a longer run of words before a colon is part of the sentence). */
const LONGEST = 60;

const areaNamed = (name) => BY_NAME.get(name.trim().toLowerCase().replace(/’/g, "'"));

/**
 * A change's area, the part of it (a feature or page inside the area, '' for the area itself) and
 * the rest of its text. "SI Project ▸ Review: Undo works." is SI Project, "Review", "Undo works.";
 * "Slides and Design: ..." is about its first area and keeps the whole name as its part. A line that
 * starts with no known name is NO_AREA with its text as it is, never a guess from its words.
 */
export function areaOf(text) {
  const none = { area: NO_AREA, part: '', text };
  const colon = text.indexOf(': ');
  if (colon < 1 || colon > LONGEST) return none;
  const lead = text.slice(0, colon).trim(), rest = text.slice(colon + 2).trim();
  if (!rest) return none;
  const whole = areaNamed(lead);
  if (whole) return { area: whole, part: lead.toLowerCase() === whole.toLowerCase() ? '' : lead, text: rest };
  // (a page or command of an area, "SI Project ▸ Review", or a kind of it, "Desktop app (Windows)")
  const path = lead.split(/\s*▸\s*/);
  if (path.length > 1) {
    const area = areaNamed(path[0]);
    if (area) return { area, part: path[0].toLowerCase() === area.toLowerCase() ? path.slice(1).join(' ▸ ') : lead, text: rest };
  }
  const bare = areaNamed(lead.split(' (')[0]);
  if (bare) return { area: bare, part: lead, text: rest };
  // (more words after the area's own name: "SI Project Settings", "Canvas toolboxes")
  const longer = AREAS.find((a) => lead.toLowerCase().startsWith(`${a.name.toLowerCase()} `) && !/,| (?:and|of|that|in|on|with|from|for|to) /i.test(lead));
  if (longer) return { area: longer.name, part: lead, text: rest };
  // several areas together ("Canvas, Slides and Design"): listed once, under the first
  const first = areaNamed(lead.split(/,\s*|\s+and\s+/)[0]);
  return first ? { area: first, part: lead, text: rest } : none;
}
