Under the hood: The Fix tests check now looks at each fix on its own: a pull request lists, for every fix, the test that fails without it or the reason none can, so one good test no longer covers a whole batch of fixes.
Under the hood: A pull request with more than 25 fixes now gets a warning to split it into smaller ones that are reviewed one at a time.
Under the hood: The pull request template has a Fix tests section for listing each fix's test.
