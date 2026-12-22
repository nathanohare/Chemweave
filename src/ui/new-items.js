// The New items (the maintainer's C9, 2026-11-22): File ▸ New, the + button by the file tabs and the start
// view all list the same five, worded as Office words them ("Blank document"), with no parentheses.
// What each holds is in its tooltip. Their former names stay findable in command search
// (command-search.ts FORMER_NAMES).
export const NEW_ITEMS = [
    { cmd: 'new', mode: 'drawing', label: 'Blank canvas', blurb: 'Structures and reaction schemes' },
    { cmd: 'new-document', mode: 'document', label: 'Blank document', blurb: 'Text, as in Word' },
    { cmd: 'new-slides', mode: 'slides', label: 'Blank presentation', blurb: 'Slide show, as in PowerPoint' },
    { cmd: 'new-sheet', mode: 'sheet', label: 'Blank spreadsheet', blurb: 'Tables, charts and dashboards' },
    { cmd: 'new-design', mode: 'design', label: 'Blank design', blurb: 'Posters, graphical abstracts and figures' },
];
