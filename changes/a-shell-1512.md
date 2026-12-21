Fixed: Library: a library file that is there but can't be read (cut short or emptied by a power cut or a half-synced folder, not a library, or saved by a newer version) no longer opens as an empty library without a message. The app says why, the file is left as it is, and Library Location doesn't move a library that hasn't been read since the app started.
Fixed: Library: when the library's file is empty, Library Location offers to start a new library in it. An empty file is no longer written over unasked.
Fixed: Library: closing the app, or installing an update, while changes to your library couldn't be saved asks first or stops, instead of losing them without a word.
Fixed: Library: adding compounds or spectra to the library while it can't be read or saved says that they are not saved yet, and why.
Fixed: Library: Insert ▸ Reference, the References box on a slide, an SI project's From Compound Library and From My Library, and From Library in NMR Check Data say why the library couldn't be read, instead of saying that nothing is in it.
Fixed: Library Location: a library that was read, and whose file was damaged afterward, can be moved to another place with everything in it, even when a change is waiting to be saved.
Fixed: Library Location: a move to a place whose library file is damaged stops before any PDF is copied there, and a move that fails no longer hides that a change could not be saved.
Fixed: Library: a library file that starts with a byte order mark (saved by a text editor) is read, instead of being called damaged.
Fixed: Knowledge Base: when the tables you imported can't be read, or some of them are damaged, the window says so when it opens, instead of leaving them out without a message.
Fixed: NMR Check Data: when tables you imported into the Knowledge Base can't be read, the results say so.
Fixed: Assistant: a JSON list you asked for, whose items each have a type (such as a list of reagents), stays in the answer instead of disappearing from it, also when the types are words the Assistant uses for its own proposals.
Fixed: Settings: linking a Gemini or Claude model reads the service's whole list of models, so a model far down a long list is no longer reported as not offered.
Fixed: Help: the guide to the libraries gives the right names for the library's file and its PDFs folder.
Under the hood: tests for damaged, blank and newer library files, and for a model list of several pages, one that goes around in circles, and one that doesn't name its next page.
