// The commands as they are run, by whichever way: the menus and the ribbon (src/main.ts), a mode's own
// buttons and keys, and the keys pressed over an atom or a bond. The log's marker lists the last few,
// so a report of an unexpected close can say what came before it (src/diagnostics.ts).

let listen: ((id: string) => void) | null = null;

/** Hear of each command as it starts. */
export function onCommand(f: (id: string) => void): void { listen = f; }

/** A command starts. (Said before it runs: one that hangs never gets to say anything after.) */
export function commandRun(id: string): void { listen?.(id); }
