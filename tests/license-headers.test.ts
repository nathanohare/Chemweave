// scripts/license-headers.mjs: how a file's licence notice is read, and what makes the check fail.
// The notices below are the licences' own standard wording (opensource.org, mozilla.org, gnu.org).
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
// @ts-expect-error a plain JavaScript script
import { readNotice, checkComponent, main, COMPONENTS } from '../scripts/license-headers.mjs';

const BSD2 = '// Copyright (c) 2020, Example Corp. All rights reserved.\n// Redistribution and use in source and binary forms, with or without\n// modification, are permitted provided that the following conditions are met:\n';
const BSD3 = BSD2 + '// 3. Neither the name of the copyright holder nor the names of its\n//    contributors may be used to endorse or promote products derived from\n';
const BSD4 = BSD3 + '// 4. All advertising materials mentioning features or use of this software\n';
const MIT = '/* Permission is hereby granted, free of charge, to any person obtaining a copy */';
const MPL = '/* This Source Code Form is subject to the terms of the Mozilla Public\n * License, v. 2.0. */';

describe('reading a file\'s licence notice', () => {
  it('tells the common licences apart', () => {
    expect(readNotice(BSD3)).toBe('BSD-3-Clause');
    expect(readNotice(BSD2)).toBe('BSD-2-Clause');
    expect(readNotice(MIT)).toBe('MIT');
    expect(readNotice('// Licensed under the Apache License, Version 2.0')).toBe('Apache-2.0');
    expect(readNotice('// Distributed under the Boost Software License, Version 1.0.')).toBe('Boost');
    expect(readNotice('// SPDX-License-Identifier: MIT')).toBe('MIT');
  });

  it('reads an old notice with no licence as all rights reserved, and a file with none as none', () => {
    expect(readNotice('// Copyright (c) 2002-2009, Example Corp., All Rights Reserved\n#include "x.h"')).toBe('all-rights-reserved');
    expect(readNotice('#pragma once\nint x;')).toBe('none');
    // a compiler name is not a licence
    expect(readNotice('#elif defined(__GNUC__) && __GNUC__ >= 4')).toBe('none');
  });

  it('flags licences GPL 3 code can\'t take in, or that need looking at, even beside a BSD notice', () => {
    expect(readNotice(MPL)).toBe('MPL');
    expect(readNotice(BSD3 + MPL)).toBe('MPL');
    expect(readNotice('// SPDX-License-Identifier: MPL-2.0')).toBe('MPL');
    expect(readNotice('the GNU Lesser General Public License')).toBe('LGPL');
    expect(readNotice('the GNU Affero General Public License')).toBe('AGPL');
    expect(readNotice('the GNU General Public License')).toBe('GPL');
    // the four-clause BSD licence (advertising clause) is not the BSD licence the notices name
    expect(readNotice(BSD4)).toBe('none');
  });

  it('reads only the top of a file, where notices are', () => {
    expect(readNotice('x'.repeat(7000) + MPL)).toBe('none');
  });
});

describe('the check against THIRD-PARTY-NOTICES.md', () => {
  const component = {
    name: 'Example library', dir: 'lib', fetch: 'fetch it', licence: 'BSD-3-Clause', notice: 'Example library (BSD 3-Clause',
    others: { 'old.cpp': { notice: 'all-rights-reserved', why: 'older notice' } },
  };
  const NOTICES = 'Uses the Example library (BSD 3-Clause; old.cpp still carries an older notice).';
  function tree(files: Record<string, string>) {
    const root = mkdtempSync(join(tmpdir(), 'license-headers-'));
    mkdirSync(join(root, 'lib', 'sub'), { recursive: true });
    for (const [f, t] of Object.entries(files)) writeFileSync(join(root, 'lib', f), t);
    return root;
  }
  const run = (files: Record<string, string>, notices = NOTICES) => {
    const root = tree(files);
    try { return checkComponent(component, root, notices) as string[]; } finally { rmSync(root, { recursive: true, force: true }); }
  };
  const OK = { 'a.cpp': BSD3, 'sub/b.h': BSD3, 'old.cpp': '// (c) Example Corp., All Rights Reserved' };

  it('passes when every file carries the licence or is listed with its own notice', () => {
    expect(run(OK)).toEqual([]);
  });

  it('fails on a file with another notice, or none, that isn\'t listed (in a subfolder too)', () => {
    const p = run({ ...OK, 'sub/new.h': MPL, 'bare.cpp': 'int x;' });
    expect(p.join('\n')).toContain('lib/sub/new.h: a MPL notice');
    expect(p.join('\n')).toContain('lib/bare.cpp: no licence notice');
    expect(p).toHaveLength(2);
  });

  it('fails when a listed file\'s notice changed or the file is gone, so the list stays true', () => {
    expect(run({ ...OK, 'old.cpp': BSD3 }).join('\n')).toContain('now BSD-3-Clause, not all-rights-reserved');
    const { 'old.cpp': _gone, ...rest } = OK;
    expect(run(rest).join('\n')).toContain('no longer there');
  });

  it('fails when THIRD-PARTY-NOTICES.md doesn\'t name the library\'s licence or a listed file', () => {
    expect(run(OK, 'Uses the Example library (MIT).').join('\n')).toContain('does not name Example library');
    expect(run(OK, 'Uses the Example library (BSD 3-Clause).').join('\n')).toContain('old.cpp (all-rights-reserved) is not named');
  });

  it('skips a library that isn\'t downloaded, unless told it must be there', () => {
    const root = mkdtempSync(join(tmpdir(), 'license-headers-'));
    writeFileSync(join(root, 'THIRD-PARTY-NOTICES.md'), '');
    const log: string[] = [];
    try {
      expect(main([], root, (s: string) => log.push(s))).toBe(0);
      expect(log.join('\n')).toContain('skipped');
      expect(main(['--required'], root, (s: string) => log.push(s))).toBe(1);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

// with the library downloaded (node scripts/revvity-oracle/build.mjs --fetch), the real check
describe.skipIf(!existsSync(COMPONENTS[0].dir))('the downloaded ChemDraw library', () => {
  it('matches THIRD-PARTY-NOTICES.md', () => {
    const log: string[] = [];
    expect(main([], '.', (s: string) => log.push(s)), log.join('\n')).toBe(0);
  });
});
