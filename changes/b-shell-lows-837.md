Fixed: Version History: a version saved while another was being saved, removed or tidied away is no longer dropped from the list, and tidying no longer deletes copies that a list read as empty doesn't name.
Fixed: Recover Unsaved Work: copies from a session whose list of tabs can't be read are kept, instead of being deleted at the next start; they go only once they are older than the days copies are kept.
Fixed: Version History: Restore Version keeps the tab as it is now in its own full kind (a workbook as .xlsx, not a .csv file's values only), as the window says it does.
Fixed: AutoSave: reloading a file that another program changes at the same moment no longer lets the next save write over that change without asking.
Fixed: Library: two computers saving a shared library folder at the same moment both keep their changes.
Fixed: Library: a library file saved by a newer version of Chemweave, or a file there that isn't a library, is left as it is instead of being saved over, and the window says why.
Fixed: Library: Sync with Zotero moves on to Zotero's newer items only once the library has been saved, so a sync whose save failed brings the same items again next time.
Fixed: AutoSave: when the file as it was before the first save can't be kept in Version History (a full disk), AutoSave doesn't write over it and says so, and saving by hand asks first.
Fixed: Shared files: closing a tab or the app no longer deletes a lock file that a sync tool has replaced with a colleague's, which said the file was open on their computer.
Fixed: Updates: tabs kept for an update that couldn't be reopened are no longer deleted when one of their copies can't be read at that moment.
Fixed: Paste: a copied drawing whose arrow ends have no place, with an empty pin, or with a text run that has no text, is refused and pasted from its CDXML instead.
Fixed: Knowledge Base: Esc pressed on a button of the Draw window (Clear, Use Selected, Cancel, ✕) closes the Draw window, not the whole Knowledge Base.
Fixed: Crystal Structure: with Atom labels off, the atom list's boxes, positions, All and None are unavailable, and each atom's label can be put on its Open side.
Fixed: Lab Calculator: picking a different structure clears the density and solution molarity typed for the last one, and a molecular weight typed in one tab shows in the other.
Fixed: Lab Calculator: in Guided view the Dilution box being found is read-only, so digits typed there are no longer wiped.
Fixed: Group tooltips: the drawing of an abbreviation is drawn again when the drawing style or the screen changes, and a ligand's drawing is no longer swapped with a plain group's.
Fixed: Analysis: a lab calculation that shows nothing says why (no amount, a solid's neat volume, nothing checked beyond the amount given), instead of always asking for a density.
Fixed: Read Structure: a note from an AI model with quotation marks in it is read whole when its answer isn't strict JSON.
Fixed: Make Editable: the message for a structure read at the wrong size says it "is kept as a picture".
