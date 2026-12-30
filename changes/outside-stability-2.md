Fixed: Files: When Chemweave was closed while Save Workspace was still saving, a file was answered with Don't Save, and closing was then canceled, later saves of that file no longer asked before they wrote over another program's changes.
Fixed: SI Project: A project stays open, as a tab and when Chemweave closes, while Chemweave asks whose version of a change to keep, also when the question comes up in the save made as it closes.
Fixed: SI Project: When AutoSave can't write a change into the project while a question about something else is open, the project stays marked unsaved, and Chemweave says so.
Fixed: SI Project: Closing Chemweave with a project in front asks whether to save it when its latest change couldn't be written. It closed without asking.
Fixed: SI Project: Text typed in the Live Preview that can't be saved because its file can't be read, or is from a newer version, keeps the project marked unsaved.
Fixed: Spreadsheet: Save As an SD file no longer stalls on a sheet with a very wide row and a very long column of values.
Fixed: Document: A save made in an embedded object's program just as its document closes is kept, and Chemweave says where, also when the file can't be looked at for a moment.
