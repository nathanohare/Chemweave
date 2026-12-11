Fixed: Settings: clicking the page already showing no longer throws away what was typed on it without asking.
Fixed: Settings: Import Settings with the Settings window open makes the imported settings the page's starting point, so Discard or closing no longer puts the old ones back; a file of shortcuts only leaves what is typed on another page alone, and the message shows in the window.
Fixed: Canvas: Check Figure for Journal no longer applies a finding (Fix, Select, Export, Use Journal Drawing Style) to another drawing, slide or keyframe brought to the front since the check; it checks the one in front again instead.
Fixed: Files: Reload and Discard Mine keeps the tab when it is changed again while the file is read, since only the changes made before were agreed to be thrown away, and the "changed on disk" choices come back.
Fixed: Files: closing a tab, or the window, right after Save asks again when the tab was changed while it was being saved, instead of closing it with those changes.
Fixed: Files: on a system whose Save window leaves the extension off, saving as "Compound 1.5" asks before replacing an existing "Compound 1.5.mol".
Fixed: Files: Recover Unsaved Work keeps each reopened tab's recovery copy until a new one has been made, so stopping again right after loses nothing; a copy made during a Save As records the new file and its format together.
Fixed: Files: a Ketcher .json or V3000 molfile brought back by Recover Unsaved Work saves in its own format again.
Fixed: Files: a save while a structure is being drawn for a cell or figure, including one started while the save asked about the file, is stopped, instead of writing that one structure over the file.
Fixed: Web version: Version History keeps two files with the same name in different folders apart, also when two windows save them at once (the versions kept until now stay with the first of them saved, not one only looked at).
Fixed: Export: Export Picture as EPS and Export to PDF cut cropped pictures down to the part shown, as SVG does, at the picture's own resolution, so the cropped-away part is no longer in the file.
Fixed: Canvas: in split screen, Drawing Style, Print, Export Picture, Export to PDF, Export Molfile and the Compound Library's Insert act on the canvas that was clicked, not the tab beside it.
Fixed: Canvas: in split screen, an AI model connected through the live link can add to the canvas that was clicked, instead of being refused because a document or sheet is beside it.
Fixed: Canvas: Import Structures from Picture places the structures in the tab it was started from, as Import Structures from PDF does, and in split screen in the canvas that was clicked.
Fixed: The welcome card and the Start view are put away when any window opens over them (Number Compounds, Page Setup, the Compound Library, the Symbol window and the rest), or not shown under one opened at start, and opening one no longer counts the card as seen for good.
Fixed: Library: moving My Library to a folder that can't be written says so and keeps it where it was, with any change made meanwhile, instead of reporting success.
Fixed: Library: syncing a second Zotero library no longer removes the collections brought in from the first, empty ones included.
Fixed: SI Project: a recovery copy whose note doesn't say it was saved is offered at start, or kept, instead of deleted.
Fixed: Command line: info counts a counterion typed as text and grouped with its structure (BF₄⁻ beside a cation) once, with the charged structure, as the Analysis panel does.
Fixed: Command line: SVG export leaves out cropped pictures, with a note, rather than writing them whole with the cropped-away part.
Fixed: Canvas: Export for Journal while a structure is being drawn for a cell or figure asks to finish it first, instead of exporting the whole document.
