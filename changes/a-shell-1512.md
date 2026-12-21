Fixed: Library: a library file that is there but can't be read (cut short by a power cut or a half-synced folder, not a library, or saved by a newer version) no longer opens as an empty library without a message. The app says why, the file is left as it is, and Library Location doesn't move the library until the file can be read.
Fixed: Knowledge Base: when the tables you imported can't be read, or their file is damaged, the window says so when it opens, instead of leaving them out without a message.
Fixed: Assistant: a JSON list you asked for, whose items each have a type (such as a list of reagents), stays in the answer instead of disappearing from it.
Fixed: Settings: linking a Gemini or Claude model reads the service's whole list of models, so a model far down a long list is no longer reported as not offered.
Fixed: Help: the guide to the libraries gives the right names for the library's file and its PDFs folder.
Under the hood: tests for damaged, blank and newer library files, and for a model list of several pages.
