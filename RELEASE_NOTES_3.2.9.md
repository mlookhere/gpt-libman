# GPT Space Manager 3.2.9 — Inventory integrity and diagnostics

## Installation
Extract the installable ZIP over the existing unpacked extension directory, reload at chrome://extensions and hard-refresh ChatGPT. Keep the existing cache. Run a full sync once to revalidate older cached records. Do not uninstall or clear saved data merely to repair this issue.

## Inventory and deletion
- Use the same reconciled inventory for counts, flat views, folder views and selection. Hide folders changes presentation, not membership.
- Exclude records contradicted by completed folder scans, including invalid ancestor membership, while retaining raw records on disk for recovery. Failed/incomplete scans do not establish absence.
- Retain verified membership during invalidation and revalidation; protect confirmed pending moves.
- Only mark a full sync complete once folder reconciliation completes.
- Resolve fresh deletion metadata against native listings; reject mismatches rather than guessing. Do not treat HTTP 404/409 as proof of successful removal. Show per-file failure details and HTTP status when available.

## Diagnostics
Open Settings > Diagnostics, click Record, reproduce the issue, reopen Settings, and click Stop. Download saves a redacted JSON recording. Report issue checks whether automatic submission is available. If enabled, it opens the review page and lets the user submit after anti-spam verification. Otherwise it opens a prefilled GitHub issue form; attach the downloaded recording and describe the problem.

The recorder is opt-in, bounded and local to the current tab/document, so export before reloading or closing it. It captures allowlisted controls, filters, inventory/selection counts, operation progress and errors, request categories/status/timing, not file names, IDs, content, credentials, raw payloads or typed search terms. Review before sharing; the GitHub repository is public. No new extension permissions. All 55 extension locale catalogs include the new controls; hosted review page is English. Independent linguistic review is not performed.

## Reporting service (deployment required)
The source includes vercel-relay/api/diagnostics.js. See DIAGNOSTICS_DEPLOYMENT.md. Automatic submission is not live until the relay is configured and verified. Reports use `[GSM Diagnostics]` and the `diagnostics-report` and `bug` labels; the server adds the diagnostics label if missing. The report includes chronological recorded steps and compact JSON, plus optional user notes. Identical report lookup is best-effort, not guaranteed atomic deduplication. The fallback remains usable without the relay.

Known issue: https://github.com/mlookhere/gpt-libman/issues/3 (open pending live confirmation).

## Validation
- Compact production build/typecheck and packaged locale validator: passed, 55 catalogs, 278 keys each.
- Node: 139/139 passed, including inventory, recorder and mocked reporting service.
- Chromium targeted inventory/diagnostics, deletion/sync recovery, native Spaces, folder crawling, performance and repaired root-cache fixtures passed in local runs. Actual account/server operations were mocked.
- Native dragging/movement fixture passed first section; long-list auto-scroll fixture did not consistently pass and is not signed off.
- Real IndexedDB concurrency check skipped by browser environment. Standard Webpack build and live affected-account verification not performed.
- The confirmed cache defect was reproduced without a different ChatGPT version; the exact cause of the user's 92 failed deletion responses is still unverified.
