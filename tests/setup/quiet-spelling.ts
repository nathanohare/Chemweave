// Tests run in Node, where the page's address the spelling word lists are asked for by (./dict/english.txt) means nothing,
// so a test that opens a document has no spelling check, and src/text/spelling.ts said so over a thousand times in each run
// of the Checks, as if a file were missing. That one message, for that one reason, is left out here; any other failure to
// read the lists is still shown. The lists themselves are read and checked in tests/spelling.test.ts.
const warn = console.warn;
console.warn = (...said: unknown[]): void => {
  if (said[0] === 'The spelling check could not read its word lists:' && /Failed to parse URL from \.\/dict\/|^TypeError: Invalid URL/.test(String(said[1]))) return;
  warn(...said);
};
