Fixed: Library: a PDF attached while your library is being moved to another place waits for the move, so it is kept where the library is afterwards, also when the move fails. Attached as a move began, it could be left behind.
Fixed: Library: when a move to a new place fails, a change made in the References window meanwhile no longer brings that place's references into your library.
Fixed: Library: Sync with Zotero with a second Zotero library no longer removes, at a later sync, empty collections that an early version of Chemweave brought in from the first.
Fixed: Library: Sync with Zotero: collections an early version brought in with references that don't name their Zotero library are taken as the library's synced last, so one deleted in Zotero goes here too.
Fixed: Library: Sync with Zotero: an item with the same Zotero key as one from another Zotero library is added as a reference of its own instead of overwriting that one.
Fixed: Library: Sync with Zotero: when your library couldn't be saved after a sync with a second Zotero library, the first stays recorded as the one synced last, so its older collections aren't taken for the second's.
Fixed: Canvas: text still being typed in a new, blank canvas keeps the canvas open when a new file is made or a file is opened over it.
Fixed: Files: Recover Unsaved Work no longer offers an older copy of a tab beside its newer one when the older couldn't be deleted.
Fixed: Files: Recover Unsaved Work gives no two copies in one list the same “Recovered” name.
Fixed: Canvas: in a split screen beside a document or sheet, the warnings count shows on the Canvas ribbon, for the canvas, while you work on the canvas.
Fixed: Export: Export Picture suggests the resolution from Check Figure for Journal only for the figure that was checked, not for another canvas or slide in front.
Fixed: Canvas: Arrange in a Row, Column or Grid in a menu, toolbox or ribbon is grayed out, with the reason, when the pointer rests on it and there are fewer than two things to arrange.
Fixed: Canvas: Expand Generic Structure with R = H leaves the hydrogen out on a carbon bonded to a metal and on the nitrogen of a pyrrole drawn with aromatic bonds, as it does elsewhere. The formula was right before too.
Fixed: Canvas: in a split screen beside a document or sheet, a video saved from Animate Reaction is named after the canvas, not the file beside it.
Fixed: Copy and paste: on Windows, a copy that fails part way leaves the clipboard empty, so Paste no longer gives only part of it.
Under the hood: Developer ▸ Command Log lists the canvas's undo steps when the canvas in a split screen has the keys.
Under the hood: Tests: a check that an SVG given to others goes through the function that cuts cropped pictures, and tests that run the code for the Problems box and the costly command checks instead of reading its source.
