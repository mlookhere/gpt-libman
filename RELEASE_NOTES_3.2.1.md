# GPT Space Manager 3.2.1

## Cache and folder initialization
- Initialize the established authenticated Library nodes reader from the observed Spaces POST request when a native nodes GET has not yet occurred. Prefer directly observed GET templates. Keep credentials in page-session memory; do not persist request headers.
- Do not use the suggested listing as a complete account-wide index: captured requests can exclude uploaded files and generated images and return `home_items` separately.
- Preserve the existing account-scoped cache and settings. Require one successful full revalidation with folder completion before marking a Spaces cache as current. A derived GET template cannot authorize global cache pruning.
- Retain explicit incomplete states, reject repeated cursors, and keep account guards on asynchronous scans.

## Uploaded/generated
- Read server-provided source metadata and source-specific listing membership, rather than guessing from filenames. Follow source cursors and display loading/error status. Unknown source remains unknown until confirmed.
- Distinguish a file's directory relationship from a folder identity.

## Create artifact and native UI
- Preserve native Create/menu actions, anchor the portal within the visible viewport, and constrain menu/submenu positioning to the visual viewport, including RTL layouts.
- Discover native tabs semantically; recognize the known six-tab structure without requiring English tab labels.

## Localization
- All 55 catalog bundles contain the same 265 message keys and pass build validation. This is structural coverage, not proof of complete translation or linguistic accuracy.
- The maintained `scripts/spaces_locales.tsv` and `scripts/manager_controls_locales.tsv` provide 46 directly translated keys; `scripts/update-spaces-locales.py` also updates 12 shared aliases. Regional English variants reuse English translations. Source filters, Spaces categories, common controls, and status labels are included.
- Remaining known English-only legacy keys include `nativeOnlyDelete`, `moveOnlyFiles`, `moveNoFolders`, `moveLimit`, `folderInvalidName`, and `folderInvalidDestination`; older dialog/status/support strings also require a broader audit. Native-speaker review across languages has not been performed. Do not run the legacy catalog generator to overwrite the maintained packs.

## Validation
- Compact production build, TypeScript validation, 55 locale bundles with 265 keys each: passed.
- Node regression suite: 118/118 passed.
- Spaces Chromium fixtures: both four-item and saved-HTML-based 50-item fixtures passed, including localized/RTL controls and off-screen menu constraints.
- Live authenticated testing is outstanding. The derived full root nodes request is a compatibility strategy based on previously observed contracts, not a verified current account-wide listing. No guarantee of full live inventory or source-filter parity until a successful live scan is measured. No changes to donation links or extension storage identity.
- Standard Webpack build not independently verified in this environment.

## Install and verify
Extract over the existing unpacked extension directory, reload at chrome://extensions, and hard-refresh ChatGPT Spaces. Do not clear the existing cache. Allow a full revalidation with automatic sync enabled, or use the full refresh control. Verify that folder crawling completes, counts agree with available native data, both source filters populate after their scans, and Create submenus stay within the viewport. If any operation fails, capture the manager-enabled session with Spaces Diagnostics 1.1.0 and export the Markdown and JSON evidence.
