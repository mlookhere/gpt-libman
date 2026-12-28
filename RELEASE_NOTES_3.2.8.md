# GPT Space Manager 3.2.8 — Deletion and synchronization recovery

## Changes
- A confirmed deletion stream now completes without waiting for the server to close the stream. Library delete requests and metadata hydration have bounded network waits; timeouts are not treated as confirmed deletion.
- Manual folder navigation and background crawling share the same scheduler. The existing cursor-based API and three-worker full-sync concurrency remain in use.
- Library deletion suspends folder crawls and discards cancelled request results. Confirmed deletions are applied immediately in memory and persisted in batches (25 records or 200 ms, with a final flush). The parent membership cache is invalidated before the next operation is unlocked.
- Folder membership writes are serialized with observed metadata writes and checked against the matching live crawl and account. Deleted IDs are excluded from subsequent observed cache writes.
- Full synchronization has a 120-second inactivity watchdog, reset by actual progress. Folder requests have a 45-second inactivity watchdog, with existing bounded retries. Background runtime messages time out after 30 seconds instead of holding the UI forever. Explicit Stop releases the index state and preserves collected records; earlier cache writes are ordered before subsequent index writes.
- An interrupted scan is not recorded as complete. No server delete request is replayed merely to repair cache state. No cache reset or new permission is needed.
- Restored the two unused locale entries accidentally overwritten by 3.2.7. The single GPT Space Manager title and removed subtitle are unchanged.

## Validation
- Compact production build, TypeScript and strict locale validation: passed (55 locales, 271 entries each).
- Node tests: 128/128, including an unclosed confirmed deletion stream.
- Browser fixtures: delete-sync-recovery, spaces-sync-performance, folder-autocrawl, spaces-folder-repair, delete-selection, drag-drop, spaces-native and resilience passed. Drag-drop passed serially after a timing-sensitive assertion failed during concurrent browser execution. Updated stale localization and minified-route fixture assumptions without weakening the relevant behavioral checks.
- Live authenticated Chrome behavior and standard Webpack build not verified. The real IndexedDB concurrency subtest was skipped because this environment blocks local fixture navigation. The new recovery fixture uses mocked native responses and background persistence, not live account data. The historical user-reported hang has no matching new recording, so its exact triggering condition is not proven.
- A browser response deadline cannot guarantee cancellation of a background operation that has already been sent; late responses are ignored by the waiting caller. The watchdog is an inactivity bound, not a maximum total duration for a healthy scan.
