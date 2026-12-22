Fixed: Desktop app: Ctrl+F6 goes on from the file tabs to the ribbon, the tools and the drawing. With the default window layout it stayed on the file tabs, and in the web version's layout it went back and forth between Quick Access and the tabs or skipped the ribbon.
Fixed: Settings: with the Dark Gray theme and the Classic icon set, ribbon icons stand out clearly from the ribbon.
Fixed: Settings: with the Dark Gray theme, the check mark of a command that is on, and the ring round its icon, can be seen clearly in a ribbon menu.
Fixed: Document and Spreadsheet: Format ▸ Favorites works there. Saving a format as a favorite and applying one did nothing.
Fixed: Canvas: Import Structures from PDF says "Found 1 drawing" for one drawing, not "Found 1 drawings".
Fixed: Files: in split screen, a file dropped on one side goes into that side. It went to the side you were typing in.
Fixed: Settings: Import Settings takes away abbreviations you added that the imported file doesn't have at once. They kept working until the app was closed.
Fixed: Copy and paste: Copy Reaction as SMILES, Copy Reaction as RXN and Go to Selection show only where they work. In documents and spreadsheets they were listed and did nothing.
Fixed: Files: Round-Trip Check no longer lists reaction steps, glued connectors, reaction animations and frames as changed when nothing about them was lost.
Fixed: Files: Work on a Copy makes every window of the file a window of the copy. The others stayed tied to the original, so opening the original only went to a window of the copy.
Fixed: Desktop app: with recovery copies switched off, the copy that a file was reopened from after a crash or an update is deleted once the file is saved or closed. It was left behind, and offered later as unsaved work.
Fixed: Files: File ▸ AutoSave says why it stays off for .mol, .rxn, .mrv, .ket, .cml and .json files, and that saving as .cdxml turns it on. It did nothing and said nothing.
Fixed: Files: Open Their Version says so when the other person's file can't be read just now. It did nothing.
Fixed: Files: after a colleague's lock file took the place of yours and was removed, yours is written again, so others are told that you have the file open.
Fixed: Files: with files changed on disk reloading by themselves, one that can't be opened, or still can't be read after half a minute, shows its error once for each change, and is then offered like any other change. The error came back every five seconds.
Fixed: Files: a file reopened after a crash keeps its own AutoSave switch. AutoSave switched off for that file came back on and wrote over it.
Fixed: Files: the message that a file is open in Word, Excel or PowerPoint gives the person's name as they wrote it. It could show Chinese characters instead.
Fixed: Web version: recovery copies and Version History go on working after the browser closes its storage or fails to open it once. They stopped until the page was reloaded.
Fixed: Files: a lock file that was deleted while you still have its file open is written again within about 15 seconds, so others are told that you have it open.
Fixed: Files: File ▸ AutoSave on a drawing saved as .sdf says what such a file leaves out of a drawing, and that saving as .cdxml turns AutoSave on. It spoke of a sheet's values and .xlsx.
Fixed: Files: AutoSave held off for a document or spreadsheet (after a failed save, for example) stays held off when the first of its windows is closed.
Fixed: Document and Spreadsheet: Shift+F6 (Go to Selection) says that it works on a drawing, a slide or a design. It did nothing and said nothing.
Fixed: Document: Save Format as Favorite with nothing to keep says what to select in a document. It spoke of arrows and structures.
Fixed: Files: a file or SI project reopened after a crash is not AutoSaved until you save it yourself. After a Save As just before the crash, AutoSave could write the changes over the first file.
Fixed: Files: AutoSave switched off and on for a file or SI project reopened after a crash still waits until you save it yourself, and says so.
Fixed: Document and Spreadsheet: AutoSave is one switch for all the windows of a file. Switched off in a second window, it still saved the file.
Under the hood: Files: after Save As or Work on a Copy, the recovery copy made before it no longer names the first file. With recovery copies switched off, the copy of a file reopened from one stays until the file is saved.
