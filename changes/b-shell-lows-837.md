Fixed: Version History: a version saved while another was being saved, removed or tidied away is no longer dropped from the list, and tidying no longer deletes copies that a list read as empty doesn't name.
Fixed: Recover Unsaved Work: copies from a session whose list of tabs can't be read are kept, instead of being deleted at the next start; they go only once they are older than the days copies are kept.
Fixed: Version History: Restore Version keeps the tab as it is now in its own full kind (a workbook as .xlsx, not a .csv file's values only), as the window says it does, and a tab with no unsaved changes whose file is kept already isn't kept again at each restore.
Fixed: AutoSave: reloading a file that another program changes at the same moment no longer lets the next save write over that change without asking.
Fixed: Library: two computers saving a shared library folder at the same moment are much less likely to lose one computer's changes.
Fixed: Library: a library file saved by a newer version of Chemweave, a damaged one, or a file there that isn't a library, is left as it is instead of being saved over, and the window says why; parts of a library file that this version doesn't know are kept when it saves the file.
Fixed: Library: Sync with Zotero moves on to Zotero's newer items only once the library has been saved, so a sync whose save failed brings the same items again next time.
Fixed: AutoSave: when the file as it was before the first save can't be kept in Version History (a full disk, or a file that can't be read), AutoSave doesn't write over it and says so, and saving by hand asks first.
Fixed: Shared files: a colleague's lock file is no longer removed when this computer closes the file or the app, after a sync tool has put it in place of this computer's own.
Fixed: Updates: tabs kept for an update that couldn't be reopened are no longer deleted when one of their copies can't be read at that moment; the copies that can be read are set aside, and the one that can't is left where it is.
Fixed: Copy and paste: a copied drawing whose arrow ends have no place, whose arrow end has an empty pin, or with a text run that has no text, is refused and pasted from its CDXML instead.
Fixed: Knowledge Base: Esc pressed on a button of the Draw window (Clear, Use Selected, Cancel, ✕) closes the Draw window, not the whole Knowledge Base.
Fixed: Crystal Structure: with Atom labels off, the atom list's boxes, positions, All and None are unavailable, and each atom's label can be put on its Open side.
Fixed: Lab Calculator: picking a different structure, even an isomer of the same formula, or typing another molecular weight over it, clears the density and solution molarity typed for the last one, and a molecular weight typed in one tab shows in the other.
Fixed: Lab Calculator: in Guided view the Dilution box being found is read-only, so digits typed there are no longer wiped.
Fixed: Group tooltips: the drawing of an abbreviation is drawn again when the drawing style or the screen changes, and a ligand's drawing is no longer swapped with a plain group's.
Fixed: Analysis: a lab calculation that shows nothing says why (no amount, a solid's neat volume, nothing checked to show, nothing checked beyond the amount given), instead of always asking for a density.
Fixed: Read Structure: a note from an AI model with quotation marks or other escaped characters in it is read whole when its answer isn't strict JSON, and an answer that puts other words in braces before the structure is still read.
Fixed: Make Editable: the message for a structure read at the wrong size says it "is kept as a picture".
Fixed: Files: a file that another program changes just as it is opened, or as an SI project is opened or reloaded, is noticed at the next save instead of being written over without asking.
Fixed: Version History: a file's list of versions that can't be read at that moment is no longer saved again as empty when a version is added or removed, which lost every version kept.
Fixed: Design: the pictures in File ▸ New Design are drawn again for a screen of another pixel size, instead of the pictures drawn for the first screen being stretched.
