// Reads the licence notice at the top of every file of the third-party code we download and build,
// and compares it with what THIRD-PARTY-NOTICES.md says that code is under.
//   node scripts/license-headers.mjs            check every component whose files are here
//   node scripts/license-headers.mjs --required also fail when a component's files are missing
// The ChemDraw library check (.github/workflows/chemdraw-library.yml) runs it with --required after
// downloading the library; tests/license-headers.test.ts checks how notices are read.
//
// Why (2026-11-30): three files of the ChemDraw library we build still carry CambridgeSoft's older
// "All Rights Reserved" notice instead of the BSD header, which was found by reading them, not by
// a check. Each file must now carry its component's licence, or be listed in `others` below with
// its own notice and the reason it may be built anyway, and every listed file must be named in
// THIRD-PARTY-NOTICES.md, so the notices say what the files say. A file under a licence GPL 3 code
// can't take in (the Mozilla Public License, as with the library's expatpp) fails unless listed.
//
// Only Node's own modules, so it runs before (or without) npm ci.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');

/**
 * @typedef {'BSD-3-Clause' | 'BSD-2-Clause' | 'MIT' | 'Apache-2.0' | 'MPL' | 'LGPL' | 'AGPL' | 'GPL'
 *   | 'Boost' | 'all-rights-reserved' | 'none'} Notice
 * @typedef {{ name: string, dir: string, licence: Notice, notice: string, fetch: string,
 *   others: Record<string, { notice: Notice, why: string }> }} Component
 */

/** @type {Component[]} */
export const COMPONENTS = [
  {
    name: "Revvity's ChemDraw file-format library",
    // scripts/revvity-oracle/build.mjs downloads it here and builds every file of this folder
    dir: '.cache/revvity-chemdraw/src/chemdraw',
    fetch: 'node scripts/revvity-oracle/build.mjs --fetch',
    licence: 'BSD-3-Clause',
    // the words THIRD-PARTY-NOTICES.md names it and its licence with
    notice: "Revvity's ChemDraw file-format library (BSD 3-Clause",
    // The library's README (at the tag we build) puts every file under the BSD 3-Clause licence in
    // its license.txt; these files were not given the header.
    others: {
      'CDXUtils.cpp': { notice: 'all-rights-reserved', why: "CambridgeSoft's notice from before the BSD release; the library's README puts every file under BSD 3-Clause" },
      'CDXUtils_Win.cpp': { notice: 'all-rights-reserved', why: 'as CDXUtils.cpp' },
      'cs_specialchardefs.h': { notice: 'all-rights-reserved', why: 'as CDXUtils.cpp' },
      'CDXAttachedDataHelper.cpp': { notice: 'none', why: "no notice; the library's README puts every file under BSD 3-Clause" },
      'CDXAttachedDataHelper.h': { notice: 'none', why: 'as CDXAttachedDataHelper.cpp' },
      'CoreChemistryAPI.h': { notice: 'none', why: "Glysade's export settings for RDKit's build; no notice, as CDXAttachedDataHelper.cpp" },
      'CDXML.dtd': { notice: 'none', why: 'as CDXAttachedDataHelper.cpp (the CDXML document type, not compiled)' },
    },
  },
];

/** How much of a file's top is read: licence headers come first. */
const HEAD = 6000;

/**
 * The licence a file's header gives, from its first few thousand characters.
 * @param {string} text
 * @returns {Notice}
 */
export function readNotice(text) {
  // without each line's comment marks, so wording split over lines reads as one sentence
  const t = text.slice(0, HEAD).replace(/^[ \t]*(\/\/+|\/?\*+|#+|;+|<!--|--)/gm, '').replace(/\s+/g, ' ');
  // the licences GPL 3 code can't take in, or that need their own notice, first: a file that names
  // one of them anywhere in its header must be looked at
  if (/Mozilla Public License/i.test(t)) return 'MPL';
  if (/GNU Affero General Public License/i.test(t)) return 'AGPL';
  if (/GNU (Lesser|Library) General Public License/i.test(t)) return 'LGPL';
  if (/GNU General Public License/i.test(t)) return 'GPL';
  if (/Licensed under the Apache License|Apache License,? Version 2\.0/i.test(t)) return 'Apache-2.0';
  if (/Boost Software License/i.test(t)) return 'Boost';
  if (/Redistribution and use in source and binary forms/i.test(t)) {
    // the third clause: no use of the names to endorse; a fourth (advertising) clause is not GPL-compatible
    if (/advertising materials/i.test(t)) return 'none';
    return /Neither the name/i.test(t) ? 'BSD-3-Clause' : 'BSD-2-Clause';
  }
  if (/Permission is hereby granted, free of charge/i.test(t)) return 'MIT';
  if (/SPDX-License-Identifier:\s*([\w.+-]+)/.test(t)) {
    const id = /SPDX-License-Identifier:\s*([\w.+-]+)/.exec(t)?.[1] ?? '';
    if (/^(BSD-3-Clause|BSD-2-Clause|MIT|Apache-2\.0)$/.test(id)) return /** @type {Notice} */ (id);
    if (/^MPL/.test(id)) return 'MPL';
    if (/^AGPL/.test(id)) return 'AGPL';
    if (/^LGPL/.test(id)) return 'LGPL';
    if (/^GPL/.test(id)) return 'GPL';
  }
  if (/all rights reserved/i.test(t)) return 'all-rights-reserved';
  return 'none';
}

/** Every file under a folder, as paths relative to it. */
function filesUnder(dir) {
  /** @type {string[]} */
  const out = [];
  const walk = (d) => {
    for (const f of readdirSync(d).sort()) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split('\\').join('/'));
    }
  };
  walk(dir);
  return out;
}

/**
 * The problems with one component's files, as lines to print (none when all is well).
 * @param {Component} c
 * @param {string} root the folder `c.dir` is under
 * @param {string} notices THIRD-PARTY-NOTICES.md
 */
export function checkComponent(c, root, notices) {
  const dir = join(root, c.dir);
  /** @type {string[]} */
  const problems = [];
  const flat = notices.replace(/\s+/g, ' ');
  if (!flat.includes(c.notice)) problems.push(`THIRD-PARTY-NOTICES.md does not name ${c.name} with its licence ("${c.notice}")`);
  const files = filesUnder(dir);
  for (const f of files) {
    const got = readNotice(readFileSync(join(dir, f), 'latin1'));
    const listed = c.others[f];
    if (listed) {
      if (got !== listed.notice) problems.push(`${c.dir}/${f}: its notice is now ${got}, not ${listed.notice} as listed in scripts/license-headers.mjs: check it and change the list`);
      else if (got !== c.licence && !flat.includes(f)) problems.push(`${c.dir}/${f} (${got}) is not named in THIRD-PARTY-NOTICES.md: say there what it carries`);
    } else if (got !== c.licence) {
      problems.push(`${c.dir}/${f}: ${got === 'none' ? 'no licence notice' : `a ${got} notice`}, not ${c.licence} like the rest of ${c.name}: check its licence, then list it in scripts/license-headers.mjs (with why it may be built) and name it in THIRD-PARTY-NOTICES.md, or stop building it`);
    }
  }
  for (const f of Object.keys(c.others)) {
    if (!files.includes(f)) problems.push(`${c.dir}/${f} is listed in scripts/license-headers.mjs but is no longer there: take it off the list`);
  }
  return problems;
}

/** Checks every component; returns the exit code. */
export function main(argv = process.argv.slice(2), root = ROOT, log = console.log) {
  const required = argv.includes('--required');
  const notices = readFileSync(join(root, 'THIRD-PARTY-NOTICES.md'), 'utf8');
  let failed = false;
  for (const c of COMPONENTS) {
    if (!existsSync(join(root, c.dir))) {
      log(`${required ? '::error::' : ''}${c.name}: ${c.dir} is not here (${c.fetch} downloads it)${required ? '' : '; skipped'}`);
      failed ||= required;
      continue;
    }
    const problems = checkComponent(c, root, notices);
    if (!problems.length) log(`${c.name}: every file's notice matches THIRD-PARTY-NOTICES.md (${c.licence}, with ${Object.keys(c.others).length} files listed).`);
    for (const p of problems) log(`::error::${p}`);
    failed ||= problems.length > 0;
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
