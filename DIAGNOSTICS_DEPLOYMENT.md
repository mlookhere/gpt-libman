# Enable automatic diagnostic issue submission

The extension already uses the existing HTTPS relay at `gptlm-stripe-relay.vercel.app`. Add only `api/diagnostics.js` to the existing relay source, preserving all payment routes and configuration. Do not replace the deployed project with an outdated copy. No new browser extension permissions are needed.

## Required configuration
1. Create a fine-grained GitHub credential restricted to `mlookhere/gpt-libman` with Issues read/write and Metadata read. Keep it server-side, never paste it into the extension, repository, or chat.
2. Configure a Cloudflare Turnstile widget for `gptlm-stripe-relay.vercel.app`.
3. In the existing Vercel project's production environment variables, set:
   - `GSM_GITHUB_ISSUES_TOKEN`
   - `GSM_TURNSTILE_SITE_KEY`
   - `GSM_TURNSTILE_SECRET_KEY`
   - `GSM_REPORT_HOSTNAME=gptlm-stripe-relay.vercel.app`
4. Enable platform-level request rate limiting for POST `/api/diagnostics` before public launch. Turnstile checks, request limits, fixed target repository, and server-side allowlist are already implemented. Do not expose a general GitHub proxy.
5. Deploy the new API handler and verify payment routes are unaffected. GET `/api/diagnostics?health=1` must return HTTP 200 with `{"ready":true}` when configured (this checks configuration presence, not credential validity).
6. Use a disposable file, record a short session, stop, open Report issue, review the public data, complete verification and submit. Confirm the returned issue URL, title, labels and redacted reproduction steps. Close the test issue after checking it. Test the manual fallback with the relay unavailable.

The endpoint creates issues in the fixed repository only. The recorder uploads no data without the user's explicit submission. Optional user notes are public and must be reviewed. Report JSON is included in the issue body rather than uploaded as a separate attachment. The relay uses best-effort duplicate detection. Starting in 3.2.10, the fallback first shows a local preview and, on approval, opens the native GitHub issue form with a bounded, redacted report already in the body. The user signs into GitHub if necessary and submits the issue; no attachment is required. The encoded URL is capped at 3,500 characters, and omitted entries are explicitly counted. Full JSON remains downloadable if needed. The fallback uses the title prefix rather than attempting to assign labels on behalf of ordinary GitHub users. No real report has been automatically submitted yet.

## Triage
- Open tracking issue: https://github.com/mlookhere/gpt-libman/issues/3
- Diagnostics queue: https://github.com/mlookhere/gpt-libman/issues?q=is%3Aissue+is%3Aopen+label%3Adiagnostics-report
- Manual-report title queue: https://github.com/mlookhere/gpt-libman/issues?q=is%3Aissue+is%3Aopen+%22GSM+Diagnostics%22+in%3Atitle

Use the report's actual steps, cache counts and network results to create regression fixtures. Do not close an issue as resolved solely because the local fixture passes.

## 3.2.11 recorder update
Deploy the matching `api/diagnostics.js` to preserve the new allowlisted preflight reason, context flags and interaction controls. Existing payment routes must remain unchanged.

## 3.2.12 structural network evidence
Deploy both `api/diagnostics.js` and `diagnostics-shared.cjs` (project root). The latter is generated from the extension's allowlist by `npm run build` or `npm run build:compact`. Keep the existing payment API and credentials unchanged. The health response now advertises `networkEvidence:true`; older relays automatically use the compact GitHub form when structural evidence is present.
