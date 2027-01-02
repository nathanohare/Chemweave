# Third-party notices

Chemweave is licensed under the GNU General Public License, version 3 or later (see `LICENSE`). It ships the following open-source software, each part under its own license, all of which allow it to be shipped with a GPL-3.0 program. (Apache-2.0 parts need GPL version 3, which is why the app uses version 3 or later rather than version 2.)

| Package | Used for | License |
|---|---|---|
| [RDKit](https://www.rdkit.org) (`@rdkit/rdkit`, MinimalLib WebAssembly build) | Chemistry: formula, masses, stereo, SMILES | BSD-3-Clause (full text below) |
| [OpenChemLib](https://github.com/cheminfo/openchemlib-js) (`openchemlib`, the JavaScript build of Idorsia's OpenChemLib), with its torsion and MMFF94 tables (`public/ocl-resources.json`) | Chemistry ▸ 3-D Model: conformers and the MMFF94s+ force field | BSD-3-Clause (full text below) |
| [OpenClatura](https://github.com/lamalab-org/openclatura) 0.4.3 by lamalab-org (`public/namer/openclatura-0.4.3-py3-none-any.whl`, unchanged from PyPI) | Chemistry ▸ Look Up ▸ Structure to Name: the systematic (IUPAC) name of a structure, offline | MIT (full text below) |
| [Pyodide](https://pyodide.org) 314.0.8 (`pyodide`, copied to `public/pyodide/`), with the CPython 3.14 interpreter and standard library built into it | Runs OpenClatura (Python) inside the app on every platform | Pyodide: MPL-2.0. CPython: PSF License Version 2 (text below). Built in with them: the Emscripten runtime and musl libc (MIT), zlib (zlib license), bzip2 (BSD-style), expat (MIT), mpdecimal (BSD-2-Clause), HACL\* (MIT), SQLite and liblzma (public domain). Pyodide's source, as MPL-2.0 asks, is at https://github.com/pyodide/pyodide (tag 314.0.8); the app uses it unchanged. |
| [OPSIN](https://github.com/dan2097/opsin) 2.9.0, compiled to JavaScript (`src/vendor/opsin/opsin.js`, data in `public/opsin/opsin-data.dat`) | Name to Structure, offline | MIT (full text below) |
| [dk.brics.automaton](https://www.brics.dk/automaton/) 1.12-4 (part of the OPSIN build) | OPSIN's name grammar | BSD-3-Clause (full text below) |
| [TeaVM](https://teavm.org) 0.16.0 runtime and class library (part of the OPSIN build) | Runs OPSIN's Java code as JavaScript | Apache-2.0; includes code from Apache Harmony (Apache-2.0). Notice: "This product includes software developed by Alexey Andreev (http://teavm.org). This product includes software developed by The Apache Software Foundation (http://www.apache.org/)." |
| StAX API 1.0.1 (`stax:stax-api`, interfaces only, part of the OPSIN build) | Lets OPSIN read its XML word lists | Apache-2.0 |
| [cdxmorph](https://github.com/rshenvi/cdxmorph) 1.47.0 by Ryan Shenvi (Shenvi Lab), ported from Python to TypeScript (`src/morph/`), with its results for our own drawings in `tests/morph/` | Chemistry ▸ Animate ▸ Animate Reaction: pairing the atoms of each step and drawing the frames between the structures | MIT (full text below). Used with the author's permission, which Ryan Shenvi gave Nathan O'Hare in October 2026. |
| [Open-NMR](https://github.com/laurennicrodriguez/Open-NMR) (commit 2149d6a) by the Open-NMR contributors: its exact spin simulator (`nmrsuite.spin`), ported from Python to TypeScript (`src/chem/nmr/spin.ts`) | NMR panel: simulated 1H spectra from predicted shifts and couplings | BSD-3-Clause (full text below) |
| [polygon-clipping](https://github.com/mfogel/polygon-clipping) 0.15.7 by Mike Fogel (forked from martinez by Alexander Milevski), with [splaytree](https://github.com/w8r/splay-tree) 3.2.3 by Alexander Milevski | Highlight effects (soft edges, shadows, glow, textures) and ring fill shadows in saved files and copied pictures: the exact shape of each step of a fade | MIT (full text below) |
| [robust-predicates](https://github.com/mourner/robust-predicates) 3.0.3 by Vladimir Agafonkin (part of polygon-clipping) | Exact geometry tests for polygon-clipping | Unlicense (public domain; text below) |
| [fflate](https://github.com/101arrowz/fflate) 0.8.4 | Packing and unpacking PowerPoint, Excel and Word files (.pptx, .xlsx, .docx), and compressing PDF pages | MIT (full text below) |
| Free fonts from [Google Fonts](https://fonts.google.com), packaged by [Fontsource](https://fontsource.org) 5.3 (`@fontsource/*`): Inter, Source Sans 3, IBM Plex Sans, Lato, Source Serif 4, Merriweather, Libre Baskerville, Montserrat, Oswald, Bebas Neue, Archivo Black, Barlow Condensed, JetBrains Mono, IBM Plex Mono (Latin, Latin-extended and Greek letters, regular and bold); and Arimo, Tinos, Cousine, Carlito and Caladea; and Noto Sans SC, Noto Sans JP, Noto Sans Hebrew, Noto Sans Arabic, Noto Sans Symbols and Noto Sans Symbols 2 (regular only: the Chinese and Japanese files, the Hebrew and Arabic ones, and the symbol and math ones) | The font boxes in every mode; put inside saved Word and PowerPoint files that use them. Arimo, Tinos, Cousine, Carlito and Caladea are put inside saved PDFs in place of Arial, Times, Courier, Calibri and Cambria, and stand in for those fonts on screen where they are missing. The Noto fonts are put inside saved PDFs for characters the text's own fonts haven't got (only the files that have them). The command line's PNG pictures draw with the same fonts, chosen the same way | SIL Open Font License 1.1 (copyright lines and full text below) |
| [Material Design Icons](https://pictogrammers.com/library/mdi/) 7.4.47 by Pictogrammers (`@mdi/svg`; the icons' outlines are copied into the app by `scripts/build-icons.mjs`, company and product logos left out) | Insert ▸ Icons in Design, Slides and Document modes | Apache-2.0 (the Pictogrammers Free License: icons under Apache-2.0, code under MIT). Some icons were contributed by other authors under Apache-2.0, as listed in the package's `meta.json`. |
| [marked](https://marked.js.org) 18.4 by Christopher Jeffrey and the MarkedJS team | Help ▸ User Guide: showing the guide's pages | MIT. Copyright (c) 2018+, MarkedJS; Copyright (c) 2011-2018, Christopher Jeffrey. Includes code under the original Markdown license (BSD-style, Copyright (c) 2004, John Gruber). |
| [ONNX Runtime Web](https://onnxruntime.ai) 1.22.0 by Microsoft (`onnxruntime-web`, its WebAssembly build) | File ▸ Import Structures from a picture or PDF: runs the structure-reading model on this computer | MIT. Copyright (c) Microsoft Corporation. |
| [ONNX Runtime](https://onnxruntime.ai) 1.31.1 by Microsoft (its CPU build, `onnxruntime.dll` / `libonnxruntime.so`, from the official `Microsoft.ML.OnnxRuntime` NuGet package; bundled with the Windows and Linux apps in `ort/` with its license and ThirdPartyNotices.txt), loaded through the [ort](https://github.com/pykeio/ort) crate 2.0.0-rc.15 by pyke.io, with [libloading](https://github.com/nagisa/rust_libloading) 0.9 by Simonas Kazlauskas | File ▸ Import Structures from a picture or PDF, and Make Editable: the structure reader's picture encoder, run natively on all cores | ONNX Runtime: MIT, Copyright (c) Microsoft Corporation. ort: MIT or Apache-2.0. libloading: ISC. |
| Microsoft Visual C++ runtime (`msvcp140.dll`, `msvcp140_1.dll`, `vcruntime140.dll`, `vcruntime140_1.dll`), from Visual Studio's redistributable folder | The Windows app: what ONNX Runtime needs to load, in `ort/` beside it | Microsoft Visual Studio redistributable code: the license lets applications carry these files with them |
| [MolScribe](https://github.com/thomas0809/MolScribe) by Yujie Qian and colleagues (Qian et al., *J. Chem. Inf. Model.* 2023, 63, 1925), converted to ONNX by `scripts/recognition/export.py`; the model pack is downloaded from this project's releases the first time it is used, not bundled | File ▸ Import Structures from a picture or PDF: reading structures | MIT (code and trained model) |
| [Tesseract.js](https://tesseract.projectnaptha.com) 7.0 by Jerome Wu, Balearica and contributors (`tesseract.js`, `tesseract.js-core`: the [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) engine built for WebAssembly), with Tesseract's English model (`@tesseract.js-data/eng`, from [tessdata_best](https://github.com/tesseract-ocr/tessdata_best)) | Document ▸ Make Editable: reading the reagents, conditions and compound numbers in a picture of a scheme, on this computer | Apache-2.0 |
| [PDF.js](https://mozilla.github.io/pdf.js/) 6.5 by Mozilla (`pdfjs-dist`, its "legacy" build) | Showing PDF pages: Document ▸ Insert ▸ Object, spectra and figures in an SI, File ▸ Import Structures; reading PDFs' text | Apache-2.0 |
| [OpenJPEG](https://www.openjpeg.org), built by Mozilla for PDF.js (`openjpeg.wasm` and its plain JavaScript form, used unchanged) | PDF.js: pictures stored as JPEG 2000, in scanned PDFs | BSD-2-Clause (OpenJPEG, copyright Universite catholique de Louvain and others; Mozilla's build, copyright 2024 Mozilla Foundation). Their full texts are beside the files in the app, as `LICENSE_OPENJPEG` and `LICENSE_PDFJS_OPENJPEG` |
| [PDFium](https://pdfium.googlesource.com/pdfium/)'s JBIG2 and fax decoders, built by Mozilla for PDF.js (`jbig2.wasm` and its plain JavaScript form, used unchanged) | PDF.js: black-and-white pictures in scanned PDFs | BSD-3-Clause and Apache-2.0 (copyright 2014 The PDFium Authors); Mozilla's build Apache-2.0. Full texts beside the files, as `LICENSE_JBIG2` and `LICENSE_PDFJS_JBIG2` |
| Adobe's CMap resources, packed by PDF.js (`*.bcmap`) | PDF.js: the characters of Chinese, Japanese and Korean PDFs | BSD-3-Clause (copyright 1990-2009 Adobe Systems Incorporated). Full text beside the files, as `LICENSE_CMAPS` |
| [Tauri](https://tauri.app) (`tauri` crate, `@tauri-apps/api`) | Desktop app shell | MIT or Apache-2.0 |
| Tauri dialog plugin (`tauri-plugin-dialog` crate, `@tauri-apps/plugin-dialog`) | The desktop app's Open and Save dialogs | MIT or Apache-2.0 |
| Tauri updater and process plugins (`tauri-plugin-updater`, `tauri-plugin-process` crates, `@tauri-apps/plugin-updater`, `@tauri-apps/plugin-process`) | File ▸ Check for Updates: downloading a newer version, checking its signature, installing it and restarting | MIT or Apache-2.0 |
| Tauri opener plugin (`tauri-plugin-opener` crate, `@tauri-apps/plugin-opener`) | Opening a compound's PubChem page in the browser | MIT or Apache-2.0 |
| [windows-sys](https://github.com/microsoft/windows-rs) crate (Windows only) | The desktop app's clipboard on Windows (pictures for Word and PowerPoint) | MIT or Apache-2.0 |
| About 260 Rust crates that Tauri uses (listed in `src-tauri/Cargo.lock`) | Desktop app shell | Mostly MIT or Apache-2.0; a few are ISC, Unicode-3.0, BSD-3-Clause, Zlib, MPL-2.0 or CDLA-Permissive-2.0 (the list of trusted web certificates the updater uses). All are free and open source; MPL-2.0 only asks that changes to those crates' own files be shared. |
| English word list from [pyspellchecker](https://github.com/barrust/pyspellchecker) 0.8.1 (`public/dict/english.txt`) | Spell check: ordinary English words, most common first (for suggestions) | MIT (full text below). The list was built by pyspellchecker from word counts in the OpenSubtitles2018 corpus (P. Lison and J. Tiedemann, LREC 2016). |
| [Open Source Chemistry Dictionary](https://www.sciencebase.com/chem-dic.zip) v3.0 by Adam M. Azman (`public/dict/chemistry.txt`) | Spell check: chemistry words | CC BY 3.0 US. Credits, source and changes in `public/dict/chemistry-LICENSE.txt`. A. M. Azman, *J. Chem. Educ.* 2012, 89, 412–413. |
| [hyphen](https://github.com/ytiurin/hyphen) 1.14.1 by Yevhen Tiurin, with its US English hyphenation patterns (Frank Liang's patterns for TeX, as packaged by the hyph-utf8 project) | Layout ▸ Hyphenation in Document mode: where words may be broken at the end of a line | ISC (the package). The patterns allow unlimited copying and redistribution, as stated in hyph-utf8's file for them. |
| Chemistry word lists from Chem SI Assistant by Nathan O'Hare (`public/dict/lab-words.txt`) | Spell check: lab terms, name reactions and other chemistry words | The project owner's own work |
| [resvg](https://github.com/linebender/resvg) through [resvg-js](https://github.com/yisibl/resvg-js) 2.6.2 by the resvg and resvg-js contributors (`@resvg/resvg-wasm`, its WebAssembly build, used unchanged) | The command line and MCP server only (`src/cli/`, not the app): PNG pictures | MPL-2.0 (https://mozilla.org/MPL/2.0/); its source is at the links given |
| [jsdom](https://github.com/jsdom/jsdom) by the jsdom contributors, and the packages it uses | The command line and MCP server only (`src/cli/`, not the app): reading and writing XML files in Node. The Claude Desktop extension carries them, each with its own license file | jsdom: MIT; the packages it uses: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, MIT-0, CC0-1.0 and BlueOak-1.0.0 |
| Microsoft Edge WebView2 (part of Windows, not bundled) | Shows the app's window contents on Windows | Microsoft software license, free to use |

Used only to build and test, not shipped: TypeScript (Apache-2.0), Vite (MIT), with Rolldown (MIT) and Lightning CSS (MPL-2.0), and esbuild (MIT), Vitest (MIT), jsdom (MIT; also used by the command line, above), Playwright (Apache-2.0), Tauri CLI (MIT or Apache-2.0), and axe-core 4.14.1 (Mozilla Public License 2.0, https://github.com/dequelabs/axe-core), which the accessibility check of the browser smoke test (`scripts/a11y-check.mjs`) loads into the page it tests; it is never bundled into the app. The Office samplers' schema check (`tests/ooxml-schema.ts`) uses xmllint-wasm 5.3.0 (libxml2 compiled to WebAssembly; MIT, https://github.com/noppa/xmllint-wasm) and the Office Open XML Transitional schemas of ECMA-376 Part 4, 5th edition (Ecma International), which `scripts/fetch-ooxml-schemas.mjs` downloads from Ecma when the tests run; they are not kept in the repository. The ChemDraw library check (`tests/revvity-oracle.test.ts`) uses Revvity's ChemDraw file-format library (BSD 3-Clause, Copyright (c) 1986-2025 Revvity Inc, CambridgeSoft Corp and others, with files added by Glysade Inc under the same license; https://github.com/Glysade/chemdraw, tag v1.0.14; its README puts every file under that license, though CDXUtils.cpp, CDXUtils_Win.cpp and cs_specialchardefs.h still carry CambridgeSoft's older "All Rights Reserved" notice and CDXAttachedDataHelper.cpp, CDXAttachedDataHelper.h, CoreChemistryAPI.h and CDXML.dtd carry none, as `scripts/license-headers.mjs` checks), built with expat (MIT) and Boost's headers (Boost Software License 1.0); `scripts/revvity-oracle/build.mjs` downloads and builds it when the check runs, and it is not kept in the repository. The library's own copy of expatpp (Mozilla Public License) is not downloaded or used. Rebuilding the OPSIN files (`opsin-js/`, rarely needed) also uses Java, Maven (Apache-2.0) and the TeaVM compiler (Apache-2.0).
Remaking the font width tables (`scripts/font-widths.py`, rarely needed) uses Python and fontTools (MIT).

`src/text-metrics.ts` holds the standard character widths of Helvetica/Arial, regular and bold (the widths in Adobe's freely distributed Helvetica font metrics), so saved files and copied pictures place text as ChemDraw does. No font files are included.

`src/text/font-widths.ts` holds the width of every character in the Liberation fonts (Liberation Serif, Sans and Mono 2.x; Digitized data copyright (c) 2010 Google Corporation with Reserved Font Arimo, Tinos and Cousine; copyright (c) 2012 Red Hat, Inc. with Reserved Font Name Liberation), licensed under the [SIL Open Font License 1.1](https://openfontlicense.org). The Liberation fonts have the same widths as Times New Roman, Arial and Courier New, so documents break their lines in the same places on every computer, in PDFs and in Word. Only the widths are used; no font files or glyph outlines are included. `src/text/font-ink.ts` holds, for the characters atom labels are written with, how far each one's ink reaches in 16 directions, measured on Liberation Sans (made with `scripts/font-ink.py`), so bonds stop at the letters. In the same way, `src/text/font-kerning.ts` holds the amounts the Liberation Serif and Sans fonts kern letter pairs by (made with `scripts/font-kerning.py`, which reads them with [fontTools](https://github.com/fonttools/fonttools), MIT license, used only to make the file and not shipped), so kerned text in documents measures as it does in Word.

The ready-made palette rows (Edit ▸ Colour Palettes) include the colour-blind-safe set of M. Okabe and K. Ito (*Color Universal Design*, 2008) and steps of the Blues and OrRd schemes from [ColorBrewer](https://colorbrewer2.org) by Cynthia A. Brewer, Pennsylvania State University (Apache-2.0). Only the colour values are used.

Copied pictures are written as Enhanced Metafiles (EMF) and Windows bitmaps from Microsoft's published format specifications ([MS-EMF], BMP); no Microsoft code is included.

PowerPoint (.pptx), Excel (.xlsx) and Word (.docx) files are read and written from the published Office Open XML standard (ECMA-376); ChemDraw drawings embedded in Word files are read from the published compound file format ([MS-CFB]) and the CDX format documentation; PDF files from the published PDF specification (ISO 32000), using only the standard 14 PDF fonts. No Microsoft or Adobe code is included.

The CDXML and CDX formats are read and written from CambridgeSoft's published CDX/CDXML format documentation and from example files; no ChemDraw code or documentation is included.

## Bundled data

The app also ships these data sets, or tables made from them. Each license was read on the publisher's own page or in the data's own files (November 2026).

| Data | Files | Used for | License and credit |
|---|---|---|---|
| [nmrshiftdb2](https://nmrshiftdb.nmr.uni-koeln.de) by Christoph Steinbeck, Stefan Kuhn and contributors: experimental spectra only | `public/nmr/nmr-hose.dat`, `public/nmr/nmr-measured.dat`, `public/nmr/nmr-net.dat`, `public/nmr/nmr-ch2split.json`, `public/nmr/nmr-fp.dat` (tables and network weights made from it by `scripts/nmr/`, which is how they were made, as clause 4.7 asks) | NMR panel: predicted and measured shifts | [nmrshiftdb2 Database License](https://nmrshiftdb.nmr.uni-koeln.de/nmrshiftdbhtml/nmrshiftdb2datalicense.txt): the ODC Open Database License 1.0 with an added clause 4.5 (software that relies on the data must be under an Open Source Initiative-approved license, which GPL-3.0 is). Attribution and share-alike. Notice: "Contains information from nmrshiftdb2 (www.nmrshiftdb.org), which is made available here under the nmrshiftdb2 Database License." |
| [NMRBank](https://huggingface.co/datasets/sweetssweets/NMRBank): peak lists taken from open-access articles in PubMed Central | `public/nmr/nmr-hose.dat`, `public/nmr/nmr-measured.dat`, `public/nmr/nmr-net.dat` | NMR panel | The data set: MIT. Only numbers from articles published under CC BY or CC0 are used; each article is credited to its authors under CC BY, listed by PMC number in `public/nmr/nmrbank-sources.txt`. |
| [NMRexp](https://doi.org/10.5281/zenodo.17296666) by Jun-Jie Wang and Rong Zhu ("NMRexp: A database of 3.37 million experimental NMR spectra", Zenodo, October 9, 2025; the second version of record 10.5281/zenodo.16809533, which itself gives no version number) | `public/nmr/nmr-net.dat`, `public/nmr/nmr-fp.dat` | NMR panel: training the networks and the 19F and 31P tables; no records are included | CC BY 4.0. "Contains data from NMRexp (CC BY 4.0), DOI 10.5281/zenodo.17296666." Changed: peak lists turned into network weights and median shifts. |
| [SPICE 2](https://doi.org/10.5281/zenodo.10975225) by Peter Eastman and co-authors ("SPICE, A Dataset of Drug-like Molecules and Peptides for Training Machine Learning Potentials", Scientific Data 10, 11, 2023; version 2.0.1) | `public/engine3d/engine3d-v1.2.dat` | 3-D Model window: the built-in 3-D engine's training; no records are included | CC0 1.0. Changed: energies and forces turned into network weights. |
| pKa training data: the DataWarrior pKa set (T. Sander et al., "DataWarrior: An Open-Source Program For Chemistry Aware Data Visualization And Analysis", J. Chem. Inf. Model. 55, 460, 2015) and experimental pKa values from [ChEMBL](https://www.ebi.ac.uk/chembl/) release 25 (EMBL-EBI; D. Mendez et al., Nucleic Acids Res. 47, D930, 2019), as collected by M. Baltruschat and P. Czodrowski in [Machine learning meets pKa - Datasets](https://doi.org/10.5281/zenodo.7884512) (Zenodo; F1000Research 9, 113, 2020; file `combined_training_datasets_unique_no_oe.sdf`) | `public/pka/pka-net-clean.dat` | pKa values predicted for a drawing: the network's training; no records are included | The collected sets: CC BY 4.0. ChEMBL: CC BY-SA 3.0 Unported. Changed: measured values and structures turned into network weights, with values measured in mixed solvents and later steps filed as first ones left out. |
| pKa training data: measured aqueous values from the [SAMPL6](https://github.com/samplchallenges/SAMPL6), [SAMPL7](https://github.com/samplchallenges/SAMPL7) and [SAMPL8](https://github.com/samplchallenges/SAMPL8) blind challenges, and from tables in open-access articles in PubMed Central (each listed in `public/pka/NOTICE.md`) | `public/pka/pka-net-clean.dat` | pKa values predicted for a drawing: the network's training; no records are included | SAMPL6: MIT. SAMPL7 and SAMPL8: CC BY 4.0 and MIT. The articles: CC BY 4.0 or CC BY 3.0, each credited by its PubMed Central number. Changed: measured values turned into network weights, with values in a co-solvent, values whose sources differ by more than 0.5 and values not clearly an acid's or a base's left out. |
| Physical data from [PubChem](https://pubchem.ncbi.nlm.nih.gov) records of the Hazardous Substances Data Bank (HSDB, US National Library of Medicine), NIOSH (CDC), NOAA CAMEO Chemicals, OSHA and DOE Protective Action Criteria | `src/kb/compounds-data.json`, `src/kb/compounds-extra.json`, three strong-acid values (HF, trifluoroacetic and picric acid, each with the handbook the record cites) in `src/chem/pka/pka-model.ts`, tyrosine's and methionine's pKa values (with the book each record cites, entered by hand) in `src/kb/pka-sites.json`; the rest made by `scripts/kb/build-compounds.mjs` with `src/kb/pubchem-record.ts`) | Knowledge Base: Physical Constants and pKa in Water | US government works, not subject to copyright in the US: HSDB (NLM: public domain), NIOSH ("Source: CDC/NIOSH", as CDC asks), CAMEO Chemicals (NOAA: CC0 1.0), OSHA and DOE. Sources whose terms don't allow reuse (Haz-Map, ILO cards, NITE) are left out. |
| pKa compilations of the ACS Division of Organic Chemistry ([organicchemistrydata.org](https://organicchemistrydata.org/hansreich/resources/pka/)): Bordwell's DMSO table as compiled by Hans J. Reich, and pKa Data Compiled by R. Williams | `src/kb/pka-dmso.json`, `src/kb/pka-water.json`, `src/kb/pka-acidic.json`, `src/kb/pka-key.json`, `src/kb/pka-series.json`, `src/kb/pka-near.json` (the tables' water values filed by group, made by `scripts/kb/build-pka-near.mjs`), `src/kb/pka-sites.json` (the curated site table, written by hand: values from the compilations' rows, each with its original source, except tyrosine's and methionine's, from PubChem's HSDB records; the atom each belongs to is assigned by Chemweave, some assignments citing a textbook or paper), five strong-acid values from Reich's water table in `src/chem/pka/pka-model.ts`; drawings by Chemweave in `src/kb/pka-pics.json` and `src/kb/pka-key-pics.json` | Knowledge Base: pKa Values and Key pKa Values | The compilations say "© ACS Division of Organic Chemistry" and state no license. Only values the compilations credit to a paper or book are used, each shown with that original source, except five strong-acid values (HI, HBr, HCl, triflic and methanesulfonic acid), which Reich's water table gives without one and which are shown as approximate with the table as their source; names, SMILES, drawings and classes are Chemweave's. |
| Hammett constants from C. Hansch, A. Leo and R. W. Taft, *Chem. Rev.* 1991, 91, 165 (Tables I and V) | `src/kb/hammett.ts`, `src/kb/hammett-data.ts`; drawings by Chemweave in `src/kb/hammett-pics.json` | Knowledge Base: Hammett Constants | Numbers only, each credited to the paper it was measured in and to the review; names, SMILES and drawings are Chemweave's. |
| Hard and soft acid and base classes (R. G. Pearson, *J. Chem. Educ.* 1968, 45, 581), absolute hardness values (R. G. Pearson, *Inorg. Chem.* 1988, 27, 734), Pauling's early electronegativities (*The Nature of the Chemical Bond*, 3rd ed., 1960) and Allen's configuration-energy electronegativities (J. B. Mann, T. L. Meek, L. C. Allen et al., *J. Am. Chem. Soc.* 2000, 122, 2780 and 5132), as tabulated in G. L. Miessler, P. J. Fischer and D. A. Tarr, *Inorganic Chemistry*, 5th ed. (Pearson, 2014), Tables 3.3, 3.5 and 6.14 to 6.16 | `src/kb/inorganic.ts` | Knowledge Base: Hard and Soft Acids and Bases, and Electronegativity | Facts and numbers only, each row credited to the original paper or book and to the textbook table; no wording is taken from the textbook. |
| Table 1 of S. Murov, [Properties of Solvents Used in Organic Chemistry](http://murov.info/orgsolvents.htm) (last changed 2020) | `src/kb/solvents.ts`; drawings by Chemweave in `src/kb/solvent-pics.json` | Knowledge Base: Solvents | The page states no license. The values and Murov's footnotes are retyped, with the source shown on the table; the values corrected from HSDB (in PubChem) and journals are named there. |
| Solvent classes of the ICH Q3C(R8) guideline (2021) | `src/kb/property-tables.ts` | Knowledge Base: Solvents (ICH class column) | © ICH. ICH's legal notice allows use and reproduction provided ICH's copyright is acknowledged; this table is not endorsed by ICH. |

A few residual-solvent and water shifts (G. R. Fulmer et al., *Organometallics* 2010, 29, 2176; H. E. Gottlieb et al., *J. Org. Chem.* 1997, 62, 7512) are written into `src/chem/nmr/known-peaks.ts` and `src/si/nmr.ts` with their sources. Longer published tables (trace impurities in each solvent) are not bundled: the user imports their own copy.

## Font copyrights and license

The bundled fonts are used unchanged (only the Latin, Latin-extended and Greek parts of each, as Fontsource provides them; for the Noto fonts, the parts named above). For the command line's PNG pictures, each file is given a name of its own in memory while a picture is drawn, so that the drawing library can tell the files apart; the font files themselves are not changed, and the renamed copies are never saved or shipped.

- Inter: Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)
- Source Sans 3: © 2023 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'
- IBM Plex Sans: Copyright 2019 IBM Corp. All rights reserved.
- Lato: Copyright (c) 2010-2011 by tyPoland Lukasz Dziedzic (team@latofonts.com) with Reserved Font Name "Lato"
- Source Serif 4: © 2014-2021 Adobe Systems Incorporated (http://www.adobe.com/), with Reserved Font Name 'Source'
- Merriweather: Copyright 2024 The Merriweather Project Authors (https://github.com/EbenSorkin/Merriweather4) with Reserved Font Name "Merriweather"
- Libre Baskerville: Copyright 2012 The Libre Baskerville Project Authors (https://github.com/impallari/Libre-Baskerville)
- Montserrat: Copyright 2011 The Montserrat Project Authors (https://github.com/JulietaUla/Montserrat)
- Oswald: Copyright 2016 The Oswald Project Authors (https://github.com/googlefonts/OswaldFont)
- Bebas Neue: Copyright 2019 The Bebas Neue Project Authors (https://github.com/dharmatype/Bebas-Neue)
- Archivo Black: Copyright 2017 The Archivo Black Project Authors (https://github.com/Omnibus-Type/ArchivoBlack)
- Barlow Condensed: Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow)
- JetBrains Mono: Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)
- IBM Plex Mono: Copyright 2017 IBM Corp. All rights reserved.
- Arimo: Copyright 2020 The Arimo Project Authors (https://github.com/googlefonts/arimo)
- Tinos: Copyright 2026 The Tinos Project Authors (https://github.com/googlefonts/tinos)
- Cousine: Copyright 2026 The Cousine Project Authors (https://github.com/googlefonts/cousine)
- Carlito: Copyright 2013 The Carlito Project Authors (https://github.com/googlefonts/carlito)
- Caladea: Copyright 2012 The Caladea Project Authors (https://github.com/huertatipografica/Caladea)
- Noto Sans SC, Noto Sans JP: Google Inc. (the fonts' own copyright line: (c) 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source')
- Noto Sans Hebrew: Copyright 2024 The Noto Project Authors (https://github.com/notofonts/hebrew)
- Noto Sans Arabic: Copyright 2022 The Noto Project Authors (https://github.com/notofonts/arabic)
- Noto Sans Symbols, Noto Sans Symbols 2: Copyright 2022 The Noto Project Authors (https://github.com/notofonts/symbols)

```
This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## Material Design Icons license

The icons are from Material Design Icons 7.4.47 (https://github.com/Templarian/MaterialDesign), by Pictogrammers and the icons' authors. Its license file reads:

```
Pictogrammers Free License
--------------------------

This icon collection is released as free, open source, and GPL friendly by
the [Pictogrammers](http://pictogrammers.com/) icon group. You may use it
for commercial projects, open source projects, or anything really.

# Icons: Apache 2.0 (https://www.apache.org/licenses/LICENSE-2.0)
Some of the icons are redistributed under the Apache 2.0 license. All other
icons are either redistributed under their respective licenses or are
distributed under the Apache 2.0 license.

# Fonts: Apache 2.0 (https://www.apache.org/licenses/LICENSE-2.0)
All web and desktop fonts are distributed under the Apache 2.0 license. Web
and desktop fonts contain some icons that are redistributed under the Apache
2.0 license. All other icons are either redistributed under their respective
licenses or are distributed under the Apache 2.0 license.

# Code: MIT (https://opensource.org/licenses/MIT)
The MIT license applies to all non-font and non-icon files.
```

The Apache License 2.0 is in `opsin-js/licences/Apache-2.0.txt`.

## OpenChemLib license

```
Copyright (c) 2015-2017, cheminfo

All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

    * Redistributions of source code must retain the above copyright notice,
      this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above copyright notice,
      this list of conditions and the following disclaimer in the documentation
      and/or other materials provided with the distribution.
    * Neither the name of {{ project }} nor the names of its contributors
      may be used to endorse or promote products derived from this software
      without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

OpenChemLib itself (Java), from which the JavaScript build is made, is Copyright (c) Idorsia Pharmaceuticals Ltd. and Actelion Pharmaceuticals Ltd., under the same BSD 3-Clause terms.

## RDKit license

```
BSD 3-Clause License

Copyright (c) 2006-2015, Rational Discovery LLC, Greg Landrum, and Julie Penzotti and others
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## OPSIN license

```
Copyright 2017 Daniel Lowe

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

The Apache License 2.0, which covers TeaVM, the StAX API and PDF.js, is in `opsin-js/licences/Apache-2.0.txt`.

Chemweave replaces two of OPSIN's classes (`ResourceGetter` and `AutomatonInitialiser`, which load OPSIN's data files) and stands in for the Log4j logging calls; see `opsin-js/README.md`. The rest of OPSIN is unchanged.

## dk.brics.automaton license

```
Copyright (c) 2001-2022 Anders Moeller
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:
1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.
3. The name of the author may not be used to endorse or promote products
   derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE AUTHOR ``AS IS'' AND ANY EXPRESS OR
IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES
OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.
IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY DIRECT, INDIRECT,
INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT
NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF
THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## pyspellchecker license

```
MIT License

Copyright (c) 2018-2021 Tyler Barrus

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## cdxmorph license

```
MIT License

Copyright (c) 2026 Ryan Shenvi

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

The files in `src/morph/` keep this notice (they carry `SPDX-License-Identifier: MIT`); the rest of Chemweave is GPL-3.0-or-later.

## fflate license

```
MIT License

Copyright (c) 2023 Arjun Barrett

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## polygon-clipping license

```
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## splaytree license

```
The MIT License (MIT)

Copyright (c) 2019 Alexander Milevski <info@w8r.name>

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## robust-predicates license

```
This is free and unencumbered software released into the public domain.

Anyone is free to copy, modify, publish, use, compile, sell, or
distribute this software, either in source code form or as a compiled
binary, for any purpose, commercial or non-commercial, and by any
means.

In jurisdictions that recognize copyright laws, the author or authors
of this software dedicate any and all copyright interest in the
software to the public domain. We make this dedication for the benefit
of the public at large and to the detriment of our heirs and
successors. We intend this dedication to be an overt act of
relinquishment in perpetuity of all present and future rights to this
software under copyright law.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS BE LIABLE FOR ANY CLAIM, DAMAGES OR
OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.

For more information, please refer to <http://unlicense.org>
```

## OpenClatura license

```
MIT License

Copyright (c) 2026 lamalab-org

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Pyodide license

Pyodide is under the Mozilla Public License 2.0, whose text is at https://mozilla.org/MPL/2.0/. Its source is at https://github.com/pyodide/pyodide.

## Python (CPython) license

```
PYTHON SOFTWARE FOUNDATION LICENSE VERSION 2
--------------------------------------------

1. This LICENSE AGREEMENT is between the Python Software Foundation
("PSF"), and the Individual or Organization ("Licensee") accessing and
otherwise using this software ("Python") in source or binary form and
its associated documentation.

2. Subject to the terms and conditions of this License Agreement, PSF hereby
grants Licensee a nonexclusive, royalty-free, world-wide license to reproduce,
analyze, test, perform and/or display publicly, prepare derivative works,
distribute, and otherwise use Python alone or in any derivative version,
provided, however, that PSF's License Agreement and PSF's notice of copyright,
i.e., "Copyright (c) 2001 Python Software Foundation; All Rights Reserved"
are retained in Python alone or in any derivative version prepared by Licensee.

3. In the event Licensee prepares a derivative work that is based on
or incorporates Python or any part thereof, and wants to make
the derivative work available to others as provided herein, then
Licensee hereby agrees to include in any such work a brief summary of
the changes made to Python.

4. PSF is making Python available to Licensee on an "AS IS"
basis.  PSF MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, PSF MAKES NO AND
DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF PYTHON WILL NOT
INFRINGE ANY THIRD PARTY RIGHTS.

5. PSF SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF PYTHON
FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS AS
A RESULT OF MODIFYING, DISTRIBUTING, OR OTHERWISE USING PYTHON,
OR ANY DERIVATIVE THEREOF, EVEN IF ADVISED OF THE POSSIBILITY THEREOF.

6. This License Agreement will automatically terminate upon a material
breach of its terms and conditions.

7. Nothing in this License Agreement shall be deemed to create any
relationship of agency, partnership, or joint venture between PSF and
Licensee.  This License Agreement does not grant permission to use PSF
trademarks or trade name in a trademark sense to endorse or promote
products or services of Licensee, or any third party.

8. By copying, installing or otherwise using Python, Licensee
agrees to be bound by the terms and conditions of this License
Agreement.
```

Python in Pyodide is changed only to build it for WebAssembly (Pyodide's patches, in its source).

## Open-NMR license

```
BSD 3-Clause License

Copyright (c) 2026, Open-NMR contributors

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
