Fixed: Desktop app: with a file open from a network drive that has stopped answering, the window no longer freezes at each check of whether the file changed or is open elsewhere.
Fixed: Desktop app (Windows): starting a portable copy no longer takes over the installed app's place as the program Word, PowerPoint and Excel open Chemweave drawings with. It still updates its own registration, or one whose program is no longer there.
Fixed: Keyboard shortcuts: Ctrl with the -, +, = or comma key runs that key's own command on German, French, Swedish, Turkish and other keyboards where these keys sit in other places. Ctrl+- zooms out on a German keyboard instead of opening the Assistant.
Fixed: Canvas: in an atom's label box, Ctrl with a + key raises the selected characters, as in a text box, instead of lowering them.
Fixed: Keyboard shortcuts: with a document or spreadsheet open, Ctrl+N in a text box beside it (Find, a comment) or in the File view makes a new document or spreadsheet, instead of a new canvas.
Fixed: Format Favorites: with 60 favorites saved, saving another says the list is full instead of silently deleting the oldest one.
Fixed: Settings: when a damaged settings file is replaced by the last good copy, that copy is saved at once, so closing Chemweave before changing a setting no longer loses it at the next start.
Fixed: Web version: in Chrome and Edge, opening a file that is already open in a tab goes to that tab instead of opening a second copy.
Fixed: Desktop app: starting Chemweave again without a file while it is running brings its window to the front, out of the taskbar if it was minimized.
Fixed: Desktop app: a file named on the command line by a relative name keeps its full place, so its entry in Recent works later and opening it again goes to its tab.
Fixed: Desktop app: saving recovery copies and earlier versions no longer freezes the window on a slow disk, such as a portable copy on a USB drive.
Fixed: Desktop app: saving a file opened through a symbolic link changes the file the link leads to, instead of replacing the link and leaving the file as it was. Links inside an SI project's folder are still replaced, never followed.
Fixed: Desktop app (Linux): opening a file whose name is not valid Unicode no longer stops Chemweave from starting. That file is skipped.
Under the hood: The page keeps the order of writes to one kept copy or lock file now that the desktop shell does them on several threads, and closing or updating waits up to 10 seconds for kept copies still being written.
