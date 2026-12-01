// Which kinds of tab a menu command belongs to, as the menus (not the ribbons, which are each for one kind) say it (data-modes on an item, or
// data-item-modes on its menu). A command the menus give to some kinds of tab but not to the SI
// Project tab works on a drawing there is none of, so running it from a shortcut or from
// Command Search would change the hidden drawing behind the tab (runCommand in main.ts).

/** For each command named in the page's menus, the tab kinds that show it, or null when some menu item for it is for every kind. */
export function commandModes(root: ParentNode): Map<string, Set<string> | null> {
  const out = new Map<string, Set<string> | null>();
  for (const el of root.querySelectorAll<HTMLElement>(':is(header, #backstage) [data-cmd]')) {
    const cmd = el.dataset.cmd!;
    // (an item takes the modes of the sub-menu it is in, else of its menu)
    const modes = el.closest<HTMLElement>('[data-modes]')?.dataset.modes ?? el.closest<HTMLElement>('[data-item-modes]')?.dataset.itemModes;
    if (modes === undefined) { out.set(cmd, null); continue; }
    if (out.get(cmd) === null) continue;
    const set = out.get(cmd) ?? new Set<string>();
    for (const m of modes.split(/\s+/)) if (m) set.add(m);
    out.set(cmd, set);
  }
  return out;
}

/** Whether the menus give this command to other kinds of tab only (a command no menu names is not counted: it may be run from anywhere). */
export function onlyForOtherModes(modes: Map<string, Set<string> | null>, cmd: string, mode: string): boolean {
  const set = modes.get(cmd);
  return !!set && !set.has(mode);
}

let built: Map<string, Set<string> | null> | null = null;

/**
 * `commandModes` of the page's menus, worked out once (every command run asks, and the menus don't
 * change while the app runs). A page with no menu items yet isn't remembered, so a call before the
 * menus exist can't leave it empty for good.
 */
export function menuCommandModes(root: ParentNode = document): Map<string, Set<string> | null> {
  if (built) return built;
  const got = commandModes(root);
  if (got.size) built = got;
  return got;
}

/** Forget what `menuCommandModes` worked out (for a test, or a page whose menus were rebuilt). */
export function forgetMenuCommandModes(): void {
  built = null;
}
