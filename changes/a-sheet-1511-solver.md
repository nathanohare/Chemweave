Fixed: Spreadsheet: Solver's GRG Nonlinear engine now reaches the answer when the numbers are large or small or the objective is a straight line; before, it could stop far from the answer and say it had converged. When a search really does stop early, Solver now says so.
Fixed: Spreadsheet: Solver says the objective doesn't converge when nothing limits it, instead of saying a cell holds an error.
Fixed: Spreadsheet: Goal Seek no longer calls a value found when the target is a small number, such as 0.0002, and the formula is still far from it.
