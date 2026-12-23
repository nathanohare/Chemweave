// The part of a chemical name that the name reader (OPSIN) couldn't read, from its message.

/** The part of `name` the reader's message says it stopped at, when it is in the name; undefined otherwise. */
export function unreadPart(name: string, message: string): string | undefined {
  const ctx = /not understandable in the context it was used:\s*(\S.*)$/m.exec(message)?.[1].trimEnd().replace(/\.$/, '');
  const sect = /following section of the name:\s*(\S.*)$/m.exec(message)?.[1].split('The following')[0];
  return [ctx, sect].map((x) => x?.trim()).find((x) => x && name.includes(x));
}
