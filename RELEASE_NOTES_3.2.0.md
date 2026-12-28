# GPT Space Manager 3.2.0

## Installation

Replace the files in the same unpacked extension directory with `GPT-Space-Manager-3.2.0.zip`, reload at `chrome://extensions`, and hard-refresh ChatGPT. Do not install a second copy. The Chrome extension is now named GPT Space Manager. The original IndexedDB name, storage keys, DOM IDs, message protocol and Stripe relay configuration are intentionally preserved to avoid losing account-specific cached files or settings and to remain compatible with the existing diagnostics companion. Manifest version 3.2 corresponds to package release 3.2.0.

## Design correction

3.1.1 introduced a separate native-first and advanced mode. This is removed. The single manager mounts automatically at `/space`, replaces the native listing and sticky header, and keeps the legacy `/library` and Project Sources integration. React's listing remains mounted behind the manager so observed native controls can execute their existing behavior. The browser extension action can still enable/disable the extension; there is no native/advanced mode switch on the Spaces page.

One List/Grid renderer, search field, sort engine, folder tree, selection owner, file cache, preview engine and shared management controls are retained. The new section bar includes All items, Suggested, Pages, Slides, Sheets, Images, Sites and Favorites. Native tab clicks, debounced native search, existing observed API listings, and exact-ID native DOM rows supply data. Both `items` and `home_items` are accepted. Discovered artifacts join the same displayed collection but use a separate transient, account-scoped identity domain. No new file deletion/move endpoint or permission is introduced for them. Files discovered solely from the DOM are read-only until the existing index verifies them; file mutations and bulk selection still require verified file records. Native item actions and Create menus are delegated to original controls, including pointerdown handling for Radix menus, without revealing a duplicate explorer. Where an artifact is not currently rendered by ChatGPT, its verified native link or known page route can open its detail/editor; a site with no observed link fails visibly. Native editors retain their native lifecycle rather than duplicating document/collaboration engines. Signed previews remain session-only.

## Validation

- TypeScript and compact build validation passed, including 55 locale bundles (259 keys per locale).
- 113 Node tests passed, including observed Spaces artifact separation and mixed-list handling.
- Spaces browser fixture passed with 4 and 50 native file rows plus an artifact: automatic mount, one visible renderer, verified file-only selection, native create/actions handoff, exact-ID artifact opening, category activation, React replacement and editor return.
- Six legacy Chromium fixture suites passed: selection, favorites, image paging, native menus, auto-sync, exclusive List/Grid.
- These tests are local synthetic fixtures, not authenticated acceptance tests. Standard Webpack production build was not independently run in this container; the existing compact pipeline was used.

## Known limitations / next verification

- Artifact data is discovery-scoped, not a proven complete account-wide artifact index. Native category paging beyond the loaded DOM / observed existing listing requests, dedicated artifact freshness/removal reconciliation, artifact favorite and bulk mutation parity, drag/drop and shared-space/folder detail routes have not been fully integrated or verified. The UI explicitly distinguishes discovered artifacts from indexed files. Refreshing the file index resets the transient artifact catalog; hard-refresh if stale. No speculative mutations were added.
- Native action menus rely on live React controls and portal positioning, which were tested with fixtures but not against an authenticated Spaces tab. Native action coverage may differ by account, category or permissions. Editors and native detail routes are intentionally not replaced by custom editors. Native `More ChatGPT actions` is available only when the exact item is present in the native listing.
- New Spaces-specific UI labels use English fallback in the 55 locale bundles. Existing translated file controls and support/donation configuration are retained. Existing icon artwork is reused; historical release notes and older technical identifiers retain the former name where necessary.
- Diagnostics 1.1.0 remains compatible via unchanged `gptlm-root` and message identifiers. No new diagnostics update is required for this release.

## Live acceptance

Enable the manager and confirm it appears automatically at `/space`; test each category, native Create, artifact action menus, file and artifact search, List/Grid, later image pages, file favorites and bulk deletion with disposable files, folder operations, Project Sources, returning from editors, and Chrome extension disable/re-enable. Record any missing artifact categories or native operations with the diagnostics companion, and verify the manager is present in snapshots. Never interpret a passing synthetic fixture as proof of authenticated native behavior.
