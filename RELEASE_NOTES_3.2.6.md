# GPT Space Manager 3.2.6 — Localization

Based on the complete 3.2.5 source. This release keeps the existing cache, file operations, Spaces integration, and drag/drop behavior.

## Changes

- Completed the missing legacy folder, file-move, delete eligibility, and one-time support translations in all 51 non-English catalog variants. New localized messages also cover folder tree expansion/collapse, deletion confirmation and warning, empty/unchecked folder states, file movement counts, favorite failures, source filtering notices, extension reconnection, missing artifact titles, and the saved-list tooltip.
- Converted the corresponding hardcoded manager UI strings and accessibility labels to Chrome i18n messages. Counts continue to use Intl.NumberFormat and existing date, currency, duration and byte-size formatting. Portaled folder menus now inherit the extension language and text direction. Added a semantic view-control fallback for translated legacy Library headers.
- Localized user-facing errors via existing and new messages; retain underlying technical errors in the console for engineering diagnostics. No server-side contracts or permissions were changed.
- Removed 12 obsolete locale keys for the retired dual/native manager interface. All 55 shipped catalogs now have 271 messages (14,905 message entries). Shared brand names, file extensions, and legitimate identical loanwords remain unchanged; the explicit shared-term allowlist records each permitted locale/key pair. English regional variants retain local spelling where appropriate.
- Restored consistent placeholder usage for older index metadata messages; the cached status can display the last full-sync timestamp. The locale generator now applies all maintained overlays, including the earlier Spaces translations and revised English labels, in one invocation. Build validation checks actual placeholder references, substitution positions, nonempty entries, unapproved English fallbacks, and packaged/source catalog equality.

## Validation

- TypeScript typecheck, compact build, production bundle validation: passed.
- All 127 existing Node tests passed; isolated favorite test harness now supplies i18n.
- All 55 locales passed compiled UI smoke tests with real catalog text and a simulated Chrome i18n API. This covered Spaces title, source controls, cache tooltip, folder menu, destructive folder warning, one-time support screen, placeholder replacement, and RTL direction. The first run reached 51 locales before the harness timeout; the remaining four passed in a separate run.
- Drag/drop browser suite (three scenarios), Spaces fixture, and folder-crawl browser suite passed. No account data or actual payment/move/delete requests were used.

## Install

Extract the installable ZIP over the existing unpacked extension directory; reload it in chrome://extensions and refresh ChatGPT. Do not uninstall or clear the cache. No cache migration is required. Locale selection follows Chrome's supported UI locale; ChatGPT's own native editors and menus follow ChatGPT's language configuration.

## Limits and decisions

The existing translated catalog content is retained except for the targeted updates and regional refinements. No independent native-speaker linguistic review of every existing or newly authored message was performed; structural completeness and the tested rendered UI are not a guarantee of perfect idiomatic translation. Shared technical terms and product names are intentionally retained; technical console diagnostics and server-provided data are not localized. The browser tests use fixtures rather than a live authenticated ChatGPT account and simulate Chrome i18n selection; they do not establish every possible layout or runtime interaction in every language. The standard Webpack build was not run; the compact build was verified. The separate diagnostics extension is not part of this manager release.
