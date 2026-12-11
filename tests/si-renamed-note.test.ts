// Coordinators #1088 (outside review of Chemweave #1118): on Windows an SI project's file named
// like a device (aux.cdxml) was left out without a word, and the next save lost it. It is now
// unpacked with a "_" in front (src-tauri/src/si_file.rs, unpacks_a_project_renaming_device_names),
// and the person is told.

import { describe, it, expect } from 'vitest';
import { renamedNote } from '../src/si/packed';

describe('SI project files renamed on opening', () => {
  it('names each renamed file, and how many more past three', () => {
    expect(renamedNote(['sections/aux.cdxml → sections/_aux.cdxml'])).toBe('A file in this project has a name Windows keeps for devices, so it was renamed: sections/aux.cdxml → sections/_aux.cdxml. Anything in the project that names it by the old name won\'t find it, and saving keeps the new name.');
    const four = ['a/NUL → a/_NUL', 'CON → _CON', 'b/com1.md → b/_com1.md', 'lpt1 → _lpt1'];
    expect(renamedNote(four)).toBe('4 files in this project have names Windows keeps for devices, so they were renamed: a/NUL → a/_NUL, CON → _CON, b/com1.md → b/_com1.md and 1 more. Anything in the project that names them by the old name won\'t find them, and saving keeps the new names.');
  });
});
