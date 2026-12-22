Fixed: Import SI keeps a PDF page with a table of NMR shifts. It was taken for a spectrum and its text left out.
Fixed: Import SI keeps a short PDF page of a compound's NMR and HRMS data. It was taken for a spectrum and its text left out.
Fixed: Import SI no longer splits a numbered reference list at an issue number such as the (2) of "75 (2), 123".
Fixed: Import SI keeps the ppm axis of a spectrum that fills its PDF page. The picture could end above it.
Fixed: Import SI no longer gives a PDF spectrum to a compound because of a number on its axis or its page number.
Fixed: Import SI reads a sentence such as "Figure S2 shows the curve" as text, not as a figure's caption, and keeps the caption right below a picture with it when another caption waits higher up.
Fixed: Import SI keeps a picture that is in the same Word paragraph as its caption.
Fixed: Import SI keeps every reference list of an SI with more than one, and links each part's citations to its own list. Only the last list was kept.
Fixed: Import SI no longer reads a "GPC Analysis" heading as General Procedure C.
Fixed: Import SI reads an enantiomeric ratio written as "97:3 er", and shows an ee or er it can't read with the unrecognized text.
Fixed: Import SI keeps the year, volume and pages at the end of a literature sentence, and a citation number that is not in the reference list. They were taken off as citation numbers.
Fixed: Import SI keeps the > of a melting point such as ">250 °C", and shows a literature value in brackets with the unrecognized text.
Fixed: Import SI gives an imported compound's name its Name box when the section's default fields leave Name out.
Fixed: Import SI reads the nucleus of a PDF spectrum without a header from its ppm axis.
Fixed: Import SI no longer reads the m/z of "HRMS (m/z)" as the ionization method, reads the method of "HRMS-ESI", and finds the mass after "found,".
Fixed: Import SI no longer links a compound to General Procedure C because its text says "purified by GPC".
Fixed: Import SI shows a second ee or er, such as the minor diastereomer's in "97:3 er (major), 80:20 er (minor)", with the unrecognized text. It was left out without a word.
Fixed: Import SI no longer takes the ee for the yield in "(45 mg, ee 97%, 90% yield)", and reads an er in the brackets after "Yield:".
Fixed: Import SI reads "HRMS-EI (−)" as a negative ion, so its adduct is [M]−• rather than [M]+•.
