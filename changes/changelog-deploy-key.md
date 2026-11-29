Under the hood: The release job pushes its CHANGELOG.md commit to main with a deploy key, since main now only takes changes from staging and GitHub Actions can't be exempted on a personal repository.
