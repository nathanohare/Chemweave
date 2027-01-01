Fixed: SI Project: Import SI no longer cuts a retention time or a flow rate at its decimal comma: "tR (major) = 10,876 min" is 10.876, not 10.
Fixed: SI Project: Import SI gives a retention time printed in seconds, "tR (major) = 84 s", in minutes.
Fixed: SI Project: Import SI reads an HPLC or SFC eluent written as a ratio of solvents, "hexane/i-PrOH = 95:5", and retention times written "tmajor = 9.1 min".
Fixed: SI Project: Import SI reads the found mass of an HRMS line that prints it before its word, "calcd 169.1012, 169.1010 found", or before the calculated one, "m/z 169.1010 [M+H]+ (calcd 169.1012)".
Fixed: SI Project: Import SI no longer takes the found mass of an HRMS line for the calculated one in "123.0804 calcd for C7H11N2, 123.0802 found".
