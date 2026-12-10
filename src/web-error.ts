// What a web request that a server refused says, in the browser as in the desktop app
// (src-tauri/src/web.rs names the address it asked, without its query): "pubmed.ncbi.nlm.nih.gov
// answered with an error (503)." Only the host is named: an address's query can hold a key.

/** An address's host ("pubmed.ncbi.nlm.nih.gov"), without its path and query; '' for an address that can't be read. */
export function webHost(url: string): string {
  try { return new URL(url).host; } catch { return ''; }
}

/** "<host> answered with an error (<status>).", or "The server …" for an address that can't be read. */
export function answeredWithError(url: string, status: number): string {
  return `${webHost(url) || 'The server'} answered with an error (${status}).`;
}
