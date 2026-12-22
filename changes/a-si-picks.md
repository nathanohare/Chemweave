Added: SI Project: Optical rotation has a wavelength box (λ, in nm). A rotation measured at 546 nm prints as [α]₅₄₆; left empty, it prints as [α]D as before. Import SI fills it in.
Changed: SI Project: an HRMS entry measured by negative ESI with an empty Adduct box is read as [M−H]⁻, where it was read as [M+H]⁺. Type an adduct to use another.
Changed: SI Project and Check NMR Data: a ¹H peak with no integral counts as 0 H in the total in both, and both now say which peak has none.
Changed: SI Project: an HRMS adduct you type or choose is remembered as yours, so Import SI leaves it alone, and an AI assistant asks before it replaces it, even when it is [M+H]⁺.
Added: SI Project: an M formula typed as “Fe2+” is still read as two Fe with a charge of 1+, and the HRMS field now says so and that “Fe 2+” is one Fe with a charge of 2+.
Added: SI Project: a warning when an NMR report starts with a heading such as “1h nmr” or “H NMR”, which would print under a second heading. The text stays as you typed it.
Changed: NMR prediction: the small spectrum in the panel is drawn at the frequency chosen in the spectrum window. It was always drawn at 400 MHz.
Added: AI assistants: the Live Link tool that adds NMR reports to an open SI Project takes an optional label, such as “major rotamer”, so two reports of one nucleus can be told apart.
Fixed: Import SI reads an optical rotation such as “[α]D, 20 °C = −12,3 (c 1,0, CHCl3)” or “+12.3° (c 1.0, CHCl3)” whole. It took the 20 for the rotation, or left out part of it. One it can’t read whole is kept as text.
