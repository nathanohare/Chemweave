Fixed: SI Project: Import SI takes a general procedure's whole label, "General Procedure 2b", "A1", "IIa", "[A]" or "No. 1", so compounds that cite it go to it. The 1 of "Representative procedure (1.0 mmol scale)" is no label.
Fixed: SI Project: Import SI reads a general procedure under a numbered or lettered heading, "2.1. General Procedure A" or "A. General procedure for …".
Fixed: SI Project: Import SI reads "General Method A", "General Protocol A", "Standard Procedure A" and "General Synthetic Procedure A" as general procedures. Without a label they stay text.
Fixed: SI Project: Import SI links a compound prepared "according to Procedure A" to General Procedure A.
Fixed: SI Project: Import SI leaves a compound's text as it is where a general procedure is cited after other steps, "… was reduced. The alcohol was treated according to General Procedure A", and says so. It used to print the later step first.
Fixed: SI Project: Import SI takes the scale of a reaction only from "0.50 mmol scale" or the starting material, not from a catalyst's amount.
Fixed: SI Project: Import SI no longer takes the number of a literature reference, "[1,2]", for a general procedure of the document.
Fixed: SI Project: Import SI no longer puts a compound's number in place of the 1 in "1.0 mmol", "Table 1" or "General Procedure 1".
