Fixed: NMR: on Balanced quality, cyclohexane and other rings with many protons at the same shift no longer plot as a wide multiplet; equivalent protons give one line, as on Accurate.
Fixed: Analysis panel: cyanoguanidine and other N-cyano, N-nitro or N-nitroso guanidines, amidines and imines, and N-nitroso amines, are no longer listed as strong bases in the pKa estimate.
Fixed: Analysis panel: ammonia's missing boiling-point estimate now says why in plain words instead of mentioning a ring nitrogen.
Fixed: Analysis panel: very large molecules no longer show a negative or absurdly high critical temperature, critical pressure or vapor pressure, or a negative melting point or heat of vaporization or fusion; each estimate is left out where the method does not apply.
Fixed: NMR: on Balanced and Accurate quality, couplings to fluorines and to protons that do not fit in one simulation are still shown, so both ends of a chain with a CF3 group at each end are split alike.
Fixed: NMR: pointing at or clicking a multiplet in the plotted 1H spectrum highlights all of it, including the outer lines of quartets and other wide multiplets.
Fixed: NMR: fluorine drawn as 18F no longer splits the 1H signals as if it were 19F.
Fixed: Analysis panel: Joback estimates for formic anhydride count it as an ester and an aldehyde, not as two aldehydes and an ether.
Under the hood: new checks that every Analysis panel estimate stays finite and in range over small to very large molecules, that the plotted 1H spectrum matches the table's first-order multiplets on every quality, that Balanced stays close to the exact simulation, and that look-alikes of amines, amidines and guanidines are not read as strong bases.
