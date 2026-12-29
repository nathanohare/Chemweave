// Bytes sent to the desktop side. They go as they are, but after one message that fails on its way
// (short of memory, say) Tauri sends every later one as JSON until the app is started again, a list
// of numbers for each array of bytes: many times the size, which runs out of memory for a large file.
// So the bytes carry their own JSON form, base64, used only then; src-tauri/src/payload.rs reads both.

/** The bytes as base64, made in pieces: a string of every byte at once would be too long a call. */
export function base64Of(b: Uint8Array): string {
  // (a multiple of three, so the pieces join with no padding between them)
  const PIECE = 0x6000, out: string[] = [];
  for (let i = 0; i < b.length; i += PIECE) out.push(btoa(String.fromCharCode(...b.subarray(i, i + PIECE))));
  return out.join('');
}

/** `data` to give invoke() as its bytes. Every command that takes raw bytes is sent them this way (tests/raw-bytes.test.ts checks). */
export function rawBytes(data: Uint8Array): Uint8Array {
  // (the same memory, not a copy: the array given is left as it was)
  const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  Object.defineProperty(view, 'toJSON', { value: () => ({ base64: base64Of(view) }) });
  return view;
}
