Fixed: SI Project: a setting saved while another program had changed the project's file no longer puts the old value back over that program's change.
Fixed: SI Project: a figure drawn for a project goes into that project, also when another tab was shown before the drawing was finished.
Fixed: SI Project: text typed in Live Preview stays there when it could not be saved, as on a full disk, and saving it is tried again. A formatted paste no longer goes into a preview that has been replaced.
Fixed: Document: a document changed while another tab shows, as by an attached file saved in its own program, counts as unsaved, so closing it asks and a recovery copy is kept.
Fixed: Presentation: narration and timings are kept when Slide Master view is opened while the recordings are being prepared, and a recording that could not be read is named.
Fixed: Libraries and References: a change, deletion or item put back is no longer undone when another computer that shares the library has its clock ahead.
Fixed: Libraries and References: a library on a drive that was away is read again once the drive is back, and the References window opened from a document reads it too.
Fixed: Files: Stop in Find Structure in Files works while files read before are gone through, and a search with many thousands of finds lists them a thousand at a time, with Show More.
Fixed: Files: a workspace that lists the same picture many times opens it once.
Under the hood: the document layout and its marks no longer pass whole lists as arguments, which fails past about 125,000 values.
