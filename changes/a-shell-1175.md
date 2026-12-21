Fixed: Library: a PDF attached while your library is being moved to another place waits for the move, so it is kept where the library is afterwards, also when the move fails. Attached as a move began, it could be left behind. If the one isn't done within a minute, the other stops with a message instead of waiting for ever.
Fixed: Library: closing Chemweave while your library is being moved or a PDF is being attached waits up to 10 seconds for it, then asks. In a browser, closing the page asks at once.
Fixed: Library: a PDF attached to a reference that is deleted while the PDF is being written no longer leaves its file behind, when the library is in Chemweave's own folder or the browser.
Fixed: Library: when a move to a new place fails, a change made in the References window meanwhile no longer brings that place's references into your library.
Fixed: Library: Sync with Zotero no longer removes collections that an early version of Chemweave brought in without noting their Zotero library, until a sync brings them in again. One deleted in Zotero stays here until you delete it.
Fixed: Library: Sync with Zotero: a reference you put in a collection from another Zotero library stays in it when the reference is brought up to date.
Fixed: Library: Sync with Zotero: an item with the same Zotero key as one from another Zotero library is added as a reference of its own instead of overwriting that one.
Fixed: Library: Sync with Zotero: when your library couldn't be saved after a sync with a second Zotero library, the first stays the one linked, and the message says to type the second again to bring its references again.
Fixed: Files: Recover Unsaved Work no longer offers an older copy of a tab beside its newer one when the older couldn't be deleted. Reopening or deleting the newer one deletes the older too, where it can be by then.
Fixed: Files: after Not Now in Recover Unsaved Work, a copy found later is asked about on its own at the next start, without the ones you declined. Reopening or deleting one of several copies no longer has the declined ones asked about again.
Fixed: Files: Recover Unsaved Work gives no two copies in one list the same “Recovered” name.
Fixed: Canvas: in a split screen beside a document or sheet, the warnings count shows on the Canvas ribbon, for the canvas, while you work on the canvas.
Fixed: Export: Export Picture suggests the resolution from Check Figure for Journal only for the figure that was checked, not for another canvas or slide in front.
Fixed: Canvas: Arrange in a Row, Column or Grid in a menu, toolbox or ribbon is grayed out, with the reason, when the pointer rests on it and there are fewer than two things to arrange.
Fixed: Canvas: Expand Generic Structure with R = H leaves the hydrogen out on a carbon bonded to a metal and on the nitrogen of a pyrrole drawn with aromatic bonds, as it does elsewhere. The formula was right before too.
Fixed: Canvas: Expand Generic Structure with R = H on an R group bonded to nothing no longer adds a hydrogen atom to the formula. One with a charge, an unpaired electron or hydrogen’s mass number 2 or 3 stays drawn, as H⁺ beside an acetate.
Fixed: Canvas: in a split screen beside a document or sheet, a video saved from Animate Reaction is named after the canvas, not the file beside it.
Fixed: Copy and paste: on Windows, a copy that fails part way leaves the clipboard empty, so Paste no longer gives only part of it.
Under the hood: Developer ▸ Command Log lists the canvas's undo steps when the canvas in a split screen has the keys.
Under the hood: Tests: a check that an SVG given to others goes through the function that cuts cropped pictures, and tests that run the code for the Problems box and the costly command checks instead of reading its source.
Under the hood: Text still being typed in a new, blank canvas is also counted as a change when its tab is left, whatever the editor reported.
