Fixed: SI Project: saving a recovered project file in the web version without a recorded file stamp now asks before replacing a file that may have changed elsewhere, matching the desktop app.
Fixed: SI Project: Keep Text Only and Paste in the SI Project tab and Live Preview now refuse to paste stale clipboard text after a copied drawing could not be placed on the clipboard, matching Canvas and Document.
Fixed: SI Project: hidden files kept from an opened project file stay kept when their folder is moved or restored from Trash, hidden file names containing line breaks are preserved on the desktop app, and user files named like "x.1-2.saving" are no longer skipped when saving.
Fixed: SI Project: restoring any item from Trash (including section files, structures, figures and tables) no longer deletes unrelated hidden files left in that Trash entry, and duplicating a scheme page keeps and saves kept hidden files in its editor folder.
Fixed: SI Project: compound names that combine a relative stereo asterisk such as (1R*) with typed italics such as *tert* now print the stereo asterisk and line up properly when edited in the Live Preview.
Fixed: SI Project: when a Live Link change fails partway through and the project cannot be read back afterward, the error now says the page may not match the files.
Fixed: SI Project: HRMS Found m/z auto-filled from a report now undoes in one step together with the change that triggered it. Fixes #600.
Fixed: SI Project: typing into one of two empty custom-text stretches at the same place in the Live Preview grows only the stretch being typed into.
Under the hood: added tests for racemic structures added from Canvas to the Compound Library, portable working-root packing, and the Word snapshot timer guard while a save confirmation is open.
