# LAME (MP3 encoder, WebAssembly) — third-party notice

Status: **experimental feature, disabled by default** (`VITE_EXPERIMENTAL_MP3_COMPRESSION`). A build made without that flag
contains NO encoder Worker and NO LAME WebAssembly file; a build with the flag distributes both. Neither distributes the
base64 encoder copies of the npm package (enforced by `web/src/config/strip-embedded-encoders.ts` and
`web/scripts/check-mp3-distribution.mjs`). This document records evidence. It is **not a legal opinion** and does not declare
definitive LGPL compliance; items that were not verified are marked **Unknown / Not yet verified**. A legal review is
pending before the paid launch.

## Components

| Component | Version | License (as observed) | Evidence |
|---|---|---|---|
| `wasm-media-encoders` (JavaScript/WASM wrapper) | 0.7.0 (exact pin in `web/package.json`) | MIT, "Copyright 2020-2024 arseneyr" | `web/node_modules/wasm-media-encoders/LICENSE`; upstream README |
| LAME MP3 encoder (compiled into `mp3.wasm`) | 3.100 (fork commit `98db548e8e851defbba3184125ce10725355c332`, parent `852c308336` "tag 3.100 release") | GNU Library General Public License v2; source headers say version 2 "or any later version"; the MPGLIB decoder is GPL but the build uses `--disable-decoder` | `COPYING`, `README` and `license.txt` of the fork at that commit |
| Ogg Vorbis encoder embedded in the npm package (libvorbis, libogg) | not distributed | BSD-3-Clause (Xiph.Org, as reported by the GitHub license API) | Removed from every build; LouvAIO never used it |

The fork `https://github.com/arseneyr/lame` differs from the 3.100 release by one commit (`98db548`, +2 lines in
`libmp3lame/util.c`: guards a debug `vfprintf` with `#ifndef NO_STDIO`). Verified through the GitHub API.

## The binary shipped by this application

- File: `wasm-media-encoders/wasm/mp3.wasm`, 132,999 bytes, SHA-256 `85e81719250b9a667b1258143f689dda70e3e57a7e7c29ab0b4cef65c8f6eb9a`.
- Served as an **independent file** (`assets/mp3-<hash>.wasm`). By default the Worker fetches it and refuses any other binary
  on that path (size + SHA-256 pin, `web/src/audio/mp3-encoding/mp3-lame-backend.ts`).
- It is the only copy of LAME in the build.
- Android: the Flutter app encodes nothing with LAME (playback uses the platform decoder), so nothing is distributed there.

## Obligations checklist (evidence, not a conclusion)

Files below are served by the application itself under `/third-party/lame/` (`web/public/third-party/lame/`).

| Item | State |
|---|---|
| Prominent notice and credits | Screen "Licenças de terceiros" (`/licencas`): LAME, LGPL, copyright holders, no warranty, link to `www.mp3dev.org`, MIT notice of the wrapper. Next to the compression button: short notice (LAME, LGPL) with a link to that screen. |
| LGPL text | `LGPL-2.0.txt` (the fork's `COPYING`). |
| Corresponding source, exact version | `lame-3.100-98db548-source.tar.gz` (unchanged archive of the commit above). |
| Wrapper glue and build files | `wasm-media-encoders-0.7.0-build-source.tar.gz` (selected build files, including `lame_enc.c`, `Makefile`, `LICENSE`). Exact upstream tag/commit of 0.7.0: **Unknown / Not yet verified**. |
| Identification of modifications | `MODIFICACOES.txt`. |
| Build instructions | In `MODIFICACOES.txt`. A rebuild producing the pinned hash: **Unknown / Not yet verified (not attempted)**. |
| Replacement of the library by the user | At run time: "Opção avançada" in the compression step accepts the user's own `mp3.wasm` (up to 5 MB, same interface), with a warning; it is not pinned, is used only in that screen and is cleared when the tracks are discarded. At build time: `VITE_LAME_WASM_URL` + `VITE_LAME_WASM_SHA256`. |
| Modification and reverse engineering by the user | Stated as permitted on `/licencas`. **Terms of use that say the same do not exist yet** (required by LGPL 2.0 section 6 and by the launch). |

## Pending before the paid launch

1. Terms of use, including permission to modify for own use and to reverse engineer for debugging those modifications.
2. Legal review (LGPL applicability to a WASM file served to browsers, notices, source offer, the terms).
3. Confirm the exact wrapper tag/commit and, if the product will ship its own binary, reproduce the build.
4. Before publishing MP3 encoded in the browser: decide how results made with a user-chosen encoder are treated. The current
   checks verify integrity, duration and alignment, not that the audio is the song.
5. Re-pin size and SHA-256 and update this document, the archives and `MODIFICACOES.txt` whenever `wasm-media-encoders` or
   the binary changes (a test fails if the installed package differs from the pin).
