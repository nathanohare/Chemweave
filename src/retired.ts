// Tools and commands taken out of the program. Settings saved while they were there may still name
// them (a shortcut, a button on the Quick Access Toolbar or in a toolbox): they are dropped as the
// settings are read, so no key or button is left that does nothing.

/** Drawing tools taken out, by tool name: sketch read freehand strokes as bonds, rings and letters. */
export const RETIRED_TOOLS: ReadonlySet<string> = new Set(['sketch']);
/** Commands taken out, by command name. */
export const RETIRED_COMMANDS: ReadonlySet<string> = new Set(['tool-sketch', 'pen-sketch']);
