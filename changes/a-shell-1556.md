Fixed: Spreadsheet: a user name and password in the address given to Get Data ▸ From Web no longer show in the message while it is read, in the new query's name or in the list of queries.
Fixed: Desktop app: when a web address can't be read, the message leaves out the password also when the user name is an email address and the password has a slash in it.
Fixed: Messages about an AI service that can't be reached or a link that can't be opened, and the error log, leave out a user name and password in the address.
Fixed: 3-D Model (Windows): with "xtb" in the xtb program box, xTB Refine runs the xtb found in the folders on your PATH and no other. For an xtb kept anywhere else, give its full path.
Under the hood: Desktop app: xtb given by name, hostname and (on Windows) explorer.exe are started by their full paths, looked up by one small module with tests of its own.
