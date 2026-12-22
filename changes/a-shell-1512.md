Fixed: Library: a library file that is there but can't be read (cut short or emptied by a power cut or a half-synced folder, not a library, or saved by a newer version) no longer opens as an empty library without a message. The app says why, the file is left as it is, and Library Location doesn't move a library that hasn't been read since the app started.
Fixed: Library: when the library's file is empty, Library Location offers to start a new library in it. An empty file is no longer written over unasked, and a save whose file is emptied right after it is written counts as not saved.
Fixed: Library: closing the app, or installing an update, while changes to your library couldn't be saved asks first or stops, instead of losing them without a word.
Fixed: Web version: closing the page in the moment before a change to your library is written asks first, instead of losing the change without a word.
Fixed: Library: adding compounds or spectra to the library while it can't be read or saved says that they are not saved yet, and why.
Fixed: Library: Insert ▸ Reference, the References box on a slide, an SI project's From Compound Library and From My Library, and From Library in NMR Check Data say why the library couldn't be read, instead of saying that nothing is in it.
Fixed: Library Location: a move to a place whose library file is damaged stops before any PDF is copied there, and a move that fails no longer hides that a change could not be saved.
Fixed: Library: a library file that starts with a byte order mark (saved by a text editor) is read, instead of being called damaged.
Fixed: Knowledge Base: when the tables you imported can't be read, or some of them are damaged, the window says so when it opens, instead of leaving them out without a message.
Fixed: NMR Check Data: when tables you imported into the Knowledge Base can't be read, the results say so.
Fixed: Assistant: a JSON list you asked for, whose items each have a type (such as a list of reagents), stays in the answer instead of disappearing from it, also when the types are words the Assistant uses for its own proposals.
Fixed: Settings: linking a Gemini or Claude model reads the service's whole list of models, so a model far down a long list is no longer reported as not offered.
Fixed: Help: the guide to the libraries gives the right names for the library's file and its PDFs folder.
Fixed: Library Location: a setting that is there but blank (after a power cut) is treated as damaged, with Forget This Setting offered for it. It was taken for no choice at all, so an empty library opened on this computer, though the real one was elsewhere.
Fixed: Library: a change made while a move to a new place is first saving your library stays unsaved until it is written, also when that move then fails, so it is saved afterwards or asked about on closing.
Fixed: Library Location: when your library's file has been damaged, or replaced by a newer version's, since it was read, a move says that what was last read was moved, with the changes made here since.
Fixed: NMR Check Data: From Library says why your library couldn't be read only when there is no measured report to list, and a change that couldn't be saved no longer hides that no measured report is saved with the compound.
Fixed: Slides: the References box says why your library couldn't be read also when the file has references of its own.
Under the hood: tests for damaged, blank and newer library files, and for a model list of several pages, one that goes around in circles, and one that doesn't name its next page.
