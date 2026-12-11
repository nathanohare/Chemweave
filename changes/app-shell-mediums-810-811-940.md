Fixed: Settings: clicking the page already showing no longer throws away what was typed on it without asking.
Fixed: Settings: Import Settings with the Settings window open makes the imported settings the page's starting point, so Discard or closing no longer puts the old ones back.
Fixed: Canvas: Check Figure for Journal no longer applies a finding (Fix, Select, Export, Use Journal Drawing Style) to another drawing or slide brought to the front since the check; it checks the one in front again instead.
Fixed: Files: Reload and Discard Mine keeps the tab when it is changed again while the file is read, since only the changes made before were agreed to be thrown away.
Fixed: Files: closing a tab, or the window, right after Save asks again when the tab was changed while it was being saved, instead of closing it with those changes.
Fixed: Files: on a system whose Save window leaves the extension off, saving as "Compound 1.5" asks before replacing an existing "Compound 1.5.mol".
Fixed: Files: Recover Unsaved Work keeps each reopened tab's recovery copy until a new one has been made, so stopping again right after loses nothing.
Fixed: Files: a Ketcher .json or V3000 molfile brought back by Recover Unsaved Work saves in its own format again.
Fixed: Files: Save As from a "changed on disk" notice while a structure is being drawn for a cell or figure is stopped, instead of writing that one structure over the file.
Fixed: Web version: Version History keeps two files with the same name in different folders apart (the versions kept until now stay with the first of them saved).
Fixed: Export: Export Picture as EPS and Export to PDF cut cropped pictures down to the part shown, as SVG does, so the cropped-away part is no longer in the file.
Fixed: Canvas: in split screen, Drawing Style, Print, Export Picture, Export to PDF, Export Molfile and the Compound Library's Insert act on the canvas that was clicked, not the tab beside it.
Fixed: Canvas: in split screen, an AI model connected through the live link can add to the canvas that was clicked, instead of being refused because a document or sheet is beside it.
Fixed: Canvas: Import Structures from Picture places the structures in the tab it was started from, as Import Structures from PDF does.
Fixed: The welcome card and the Start view are put away when any window opens over them (Number Compounds, Page Setup, the Compound Library, the Symbol window and the rest), and opening one no longer counts the card as seen for good.
Fixed: Library: moving My Library to a folder that can't be written says so and keeps it where it was, instead of reporting success.
Fixed: Library: syncing a second Zotero library no longer removes the collections brought in from the first.
Fixed: SI Project: a recovery copy whose note doesn't say it was saved is offered at start instead of deleted.
Fixed: Command line: info counts a counterion typed as text and grouped with its structure (BF₄⁻ beside a cation), as the Analysis panel does.
Fixed: Command line: SVG export leaves out cropped pictures, with a note, rather than writing them whole with the cropped-away part.
