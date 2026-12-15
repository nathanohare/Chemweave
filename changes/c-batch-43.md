Fixed: Check NMR Data: a peak counted for two carbons, one of which matched, now says one of its carbons has no match instead of the whole peak.
Fixed: Check NMR Data: J values each written with its Hz ("J = 15.9 Hz, 7.1 Hz, 2.0 Hz") are all read, not the last left out.
Fixed: Check NMR Data: a peak list whose header names its solvent as chloroform-d, MeOD, dimethyl sulfoxide-d₆, deuterium oxide or C₅D₅N uses that solvent, not the panel's.
Fixed: The 1H peak report and Copy as SI text print two signals at −0.004 and 0.004 ppm as one 0.00 signal with their hydrogens added.
Fixed: Gaussian and ORCA outputs: an ORCA job naming the 3-21G, 4-31G or 6-21G basis set gets that basis in its level of theory, not the previous job's.
Fixed: Gaussian and ORCA outputs: an ORCA method written with its D3 correction (B3LYP-D3BJ, B3LYP-D3ZERO) no longer takes the previous job's D4 as well.
Fixed: Analysis panel: a hydroxyborohydride is no longer given boric acid's pKa, nor a borate with a B–H bond a boronic acid's.
Fixed: SI Project and Knowledge Base: a deuterated solvent written with a Unicode hyphen (DMSO‑d₆) is formatted as one written with a plain hyphen, keeping the hyphen as written.
