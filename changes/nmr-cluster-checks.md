Fixed: NMR: on Balanced quality, cyclohexane and other rings with many protons at the same shift no longer plot as a wide multiplet; equivalent protons give one line, as on Accurate.
Fixed: Analysis panel: cyanoguanidine and other N-cyano or N-nitro guanidines, amidines and imines, and N-nitroso amines, are no longer listed as strong bases in the pKa estimate.
Fixed: Analysis panel: ammonia's missing boiling-point estimate now says why in plain words instead of mentioning a ring nitrogen.
Under the hood: new checks that the plotted 1H spectrum matches the table's first-order multiplets on every quality, that Balanced stays close to the exact simulation, and that look-alikes of amines, amidines and guanidines are not read as strong bases.
