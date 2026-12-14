# TODO

Work that is planned but not started: why it is wanted and what is known.

## Suggest the syntax version a project is written in

`qsp.syntaxVersion` is set by hand (5.9.6 by default). A light heuristic
could offer to switch, once per project:
- to 5.9.6 when a project set to an older version uses what only 5.9.6 has
  (records `[x: 1]` / `r.$x`, `?`, `INSVAR`, `ARRKEY`, `ALIAS`, `MOVEARR`);
- to 5.9.5 when a project on 5.9.6 uses names 5.9.6 splits (`a\b`) or a
  variable named `alias`;
- to 5.7.0 when it uses what only 5.7 reads that way: `ADDQST`/`KILLQST`
  and no `INCLIB`/`FREELIB`, ` _` inside brackets, a comment after the `:`
  of a multi-line `IF`, and none of 5.8–5.9's statements (`LOCAL`, `LOOP`…).

5.9.6 became the default in 0.5.0; a project written for 5.9.5 that never set
the version now gets 5.9.6's errors (`\ ; ^ @ ?` in names, a variable named
`alias`, `a.b[0]`), which the suggestion would explain.

## Dotted names in 5.9.5 and 5.7

`a.b` is one name to QSP 5.9.5 and 5.7, and the field `b` of `a` to 5.9.6.
The analysis reads it as 5.9.6 does in every version, with a warning in the
older ones; the catalog games use no such names in code. Should a game rely
on them, read them as names when an older version is chosen: the parser
marks such a chain (`dottedName` in `noteFieldAccess`), so a location using
them could be extracted a second time with the old names and its symbols
swapped in when the version changes (kept out of the analysis cache, whose
entries hold the 5.9.6 reading). Names in strings (`killvar 'a.b'`) stay
whole in every version today.

## Jump Graph frame rate on large views

~3000 arrows at once (a ~1000-location game, under the 5000-arrow threshold) make
panning and hovering slow: every frame redraws all arrows, hover fades every
element. Lower `EDGE_BUDGET` in `src/webview/graph.ts` to ~1500, or skip the fade
on large graphs.

## Open VSX

`release.yml` publishes to the VS Code Marketplace as `QSPFoundation` by
trusted publishing, with no stored token. Its Open VSX step, trusted
publishing too, is skipped until the repository variable `PUBLISH_OPEN_VSX`
is `true`. Open VSX registers a trusted publisher only for an extension it
already has, so before setting it:
- claim the `QSPFoundation` namespace on Open VSX (it exists, unverified and
  empty: an issue in EclipseFdn/open-vsx.org), and sign the Publisher Agreement;
- publish the latest release there by hand with an access token
  (`npx ovsx publish qsp-lsp-<version>.vsix -p <token>`, the `.vsix` of its
  GitHub Release), then add the trusted
  publisher (Settings → Trusted Publishers: QSPFoundation/qsp-lsp,
  `release.yml`, environment `release`), revoke the token and set
  `PUBLISH_OPEN_VSX`; later release runs skip a version Open VSX has.

Publishing there matters to VSCodium, Cursor and other editors that use Open
VSX; the game template, moving to VS Code, no longer needs it.

After 0.4.0 is out:
- the author of **QSP (official)** points its users to `QSPFoundation.qsp-lsp`
  (microsoft/vscode-discussions#1), and it and **qsp-ext** are marked deprecated
  in favour of it on the Marketplace;
- `qsp-game-template` installs the extension by its ID instead of a pinned
  `.vsix`, and lists the old ones in `unwantedRecommendations`.

## Library files besides the .qsps

Alex Versus: a release can hold not only the `.qsps` but the files a library needs (pictures, sounds, scripts).
Today a library is exactly one `libs/<id>.qsps`. To decide: where the files go (`libs/<id>/…`), how the library's
code names them (a path relative to the game, so the install folder must be fixed), whether the build copies them
beside the game's `.qsp` when it is built elsewhere, and what an update or a removal does with them. The catalog
entry would list them (`files`), or a release's attached files would be taken by a naming rule.

## Pick a library's version

A release source offers only the latest release. Installing an older tag (a game that must stay on 1.x) would read
`/releases` instead of `/releases/latest` and offer the tags in **Add Library**; `txt2gam.json` would keep the tag.

## Default library catalog

`qsp.libraries.sources` is empty by default, so authors must find a catalog URL
first. Once the maintainer's library repository exists (not yet):
- make its `libraries.json` the default of `qsp.libraries.sources` and mention it
  in README.md and LIBRARIES.md, and in the template's `game/.vscode/settings.json`;
- set it up as LIBRARIES.md suggests: location names prefixed with the library id,
  CI that recomputes each `sha256` and checks that no two libraries share a
  location name.

## Analysis: background and cache format

Every file is analysed one way, location by location, open or closed; unchanged
files are read back from the cache (`src/server/nodeCache.ts`, in a format of
its own: `cacheFormat.ts`), and the aggregates and diagnostics run in slices
between requests; the project load, and opening a large file nothing is stored
for, analyse in up to four worker threads (`src/server/nodeWorkers.ts`), a large
file in a part per thread. What still blocks is reading a result back on the
main thread (a 12.8 M-character file: 0.5 s from the threads, 0.6 s from the
cache). Next:
- **Decoding in slices** (only pays for files past ~10 M characters): opening a
  12.8 M-character file from the cache holds the server for 1 s, half of it
  decoding the analysis (`decodeValue`, 0.44 s); one location decodes in 5 ms at
  most, so a decoder that stops between the top-level Map's entries and goes on
  in the next slice would leave ~0.5 s, the rest being reading the 16 MB
  `didOpen`, hashing the text for its key twice, the location index and
  unpacking (0.12 s). Needs `storedLocations` and the project load's cache hits
  to wait for it, as the worker path does. A 5 M-character file of a catalog
  game decodes in 0.1 s whole. Cheaper and on its own: the worker parts of a
  large file are decoded one after another (4 × 130 ms) and could be a slice
  each. Unpacking in Node's thread pool instead (`zlib.gunzip`, an
  asynchronous `AnalysisCache.get`) was measured and dropped: 0.1 s off the
  main thread, but 0.25 s in all instead of 0.11 s, and 100–200 MB more at the
  peak of a project load, with every file unpacked at once.
- **A cache for VS Code for the Web,** once it runs tree-sitter: today it analyses
  with regular expressions, whose results are never stored. IndexedDB is
  asynchronous, while `AnalysisCache.get` is not.
