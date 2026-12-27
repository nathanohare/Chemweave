Fixed: Boiling points: "no decomposition below 150 °C" is no longer read as the boiling point, "does not decompose at 100 °C" and "fails to distill without decomposition" no longer give an estimate at 1 atm as if the compound were stable, and "Dec. 1992" and "does not decompose" are no longer taken for decomposition.
Fixed: Melting points: a temperature a compound is said not to decompose at is no longer read as its melting point, "100 °C (sublimes); ~200 °C" gives 200 °C, and "dec. 1000–1200 °C" is read as decomposition.
Fixed: Physical Constants: a density written "(H₂O, 4 °C = 1): 1.2" is read as 1.2.
Fixed: PubChem: a structure that a label under it ("(±)-3", "rac-3", "rel-3") or a Rac flag says is racemic is looked up as the racemate.
Fixed: PubChem: Insert Name and Insert CAS write "(enantiomer)" after the name or number when PubChem has only the enantiomer of a racemate.
Fixed: Spreadsheet: a compound card made from a racemate says when its data is the enantiomer's. Cards made before this can't tell: convert the structure again.
Fixed: SI Project: Name from PubChem for a racemate looks for the record without configuration first, and offers the enantiomer's only when there is no other.
Fixed: Slide show: All Slides, and a slide number typed in the show or in Presenter View, go by the slides' own numbers when the presentation starts at another number.
Fixed: Find Structure in Files names slides by their own numbers when the presentation starts at another number.
Fixed: Web version: Save after a reload asks the browser for permission first, so a file changed meanwhile is noticed before it is written over.
Fixed: Animate Reaction: molecules that differ only in where a double bond sits, or in cis and trans, each go to their own when their order changes after the arrow.
Fixed: Dashboards: a row height of 1 to 19 in a file is drawn as 20, and 0 typed in Row height gives 20 instead of being ignored.
Fixed: Arrow width, head length and head width read from a file are kept within what the Drawing Style window takes.
