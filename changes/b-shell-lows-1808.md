Fixed: Files: two tabs no longer save over each other after Save As onto a file that is open in another tab: the desktop app refuses it with a message, and in the web version the other tab is kept as an unsaved file.
Fixed: Files: a workspace listed in another workspace no longer brings its own tab to the front before the outer one's.
Fixed: Files: on macOS and Linux, a file in a folder where a network share is mounted is recognized as being on another computer, so Chemweave asks before opening it from a link.
Fixed: Library: references, compounds and collections that can't be read in a damaged library file stay in the file when it is saved, and a message says how many there are.
Fixed: Library: a file that has none of a library's lists is no longer opened as an empty library.
Fixed: Library: when saving the library fails just after “Added” was shown, a message now says that it isn't saved yet.
Fixed: Library: Library Location starts on where the library is kept now, not on a folder from an earlier choice.
Fixed: Zotero: collections of two Zotero libraries that have the same key stay two collections, and a damaged or locked Zotero connection is said instead of being taken for none.
Fixed: SI Project: a linked project isn't compiled again when one of its folders can't be listed for a moment.
Fixed: SI Project: a project that became read-only while open no longer asks to be saved again after Save As.
Fixed: SI Project: in Import SI, a DOI changed or removed while Crossref is being asked no longer gets the earlier DOI's error.
Fixed: Desktop app: saving an AI key no longer holds up the window or loses another key saved at the same moment, and a keys file that is a symbolic link stays one.
Fixed: Desktop app: on macOS and Linux, a lock file left on a share that is disconnected is removed later instead of being forgotten.
Fixed: SI Project: in the web version in Chrome and Edge, Save As onto a file that is open in another tab no longer leaves that file empty: it is saved, and the other tab is kept as an unsaved file.
