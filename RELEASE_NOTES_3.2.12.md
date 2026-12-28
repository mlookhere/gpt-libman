# GPT Space Manager 3.2.12 — Useful end-user diagnostics

## Problem
The 3.2.11 report showed 134 successful `/nodes` requests, one successful deletion, 53 recorder omissions, and only 16 of 100 retained operation events in the GitHub fallback. Request and response structures were not retained, and repeated folder paging obscured the terminal deletion result. This release changes diagnostics only; it does not change the file-management or caching algorithms.

## Improvements
- Existing Settings > Debug flow remains unchanged. Record, reproduce, Stop, Report issue, review and submit. Download is optional.
- Capture scoped native/manager fetch and native XHR results, HTTP status and duration, safe technical request/response field paths and types, numeric listing limits/pages, allowlisted boolean listing filters, response counts and cursor presence. Record whether deletion IDs/filename are present, never the actual values. Capture known deletion-stream event names and progress through the existing parser. No new API requests or browser permissions.
- Deduplicate identical structural samples and coalesce identical folder-page/index-progress events; retain counts and timing range. Prioritize final deletion results, errors, mutation evidence and successful JSON schemas over repeated progress.
- Human-readable English technical reproduction steps and a dedicated Network evidence section. The localized extension interface is unchanged. The GitHub fallback remains capped at 3,500 encoded URL characters and reports omitted entries. Full local JSON remains available.
- The relay independently validates the same allowlist using a generated CommonJS module. New structural reports automatically use the fallback if an older relay is deployed.
- Privacy: fixed technical field names, type markers, selected bounded numbers and booleans only. Unknown keys are marked without spelling them out. No credentials, request headers, signed URLs, file names/IDs, chat contents or file bytes are exported. JSON reads are bounded (256 KiB, four concurrent reads, 2.5-second deadline), and unsupported/oversized/busy/stream captures are marked. Requests made outside the supported hooks/routes, native Request-object bodies, pending requests at Stop, and arbitrary HTML/script sources are not fully captured. Raw HTML is deliberately excluded from public diagnostics. Sessions remain page-local; export before reload. No automatic posting before user review.

## Verification
- Compact production build and TypeScript check passed; 55 locale catalogs validated (278 keys each).
- 154/154 Node tests passed, including a 134-listing regression that retains deletion completion and both request/response evidence in the fallback, structural redaction and relay capability negotiation.
- Three Chromium fixture suites passed: compiled page-hook network capture with actual browser Response objects; settings/inventory/review and consent; deletion and sync recovery. No live authenticated requests or live issue creation were performed. Standard Webpack build not verified.

## Install
Replace the unpacked extension with the new build, reload at `chrome://extensions`, and refresh ChatGPT. No cache rebuild required. Reproduce a preview/deletion or failing operation with Debug and review the report.

## Relay deployment
The matching relay ZIP includes `api/diagnostics.js` and root-level `diagnostics-shared.cjs`. Deploy both to the existing Vercel project while preserving payment routes. The relay remains unconfigured/unverified for live automatic reporting in this session; the normal GitHub issue form remains available without manual attachment. Larger reports require the configured relay or optional JSON download. See `DIAGNOSTICS_DEPLOYMENT.md`.
