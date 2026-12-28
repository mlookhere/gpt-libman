# GPT Space Manager 3.2.10 — Attachment-free diagnostic reporting

- Retains the 3.2.9 inventory and deletion repairs.
- Settings > Diagnostics > Record > Stop > Report issue.
- When the reporting relay is available, the existing hosted review and explicit submission flow sends the full bounded redacted recording into the GitHub issue body. No attachment or GitHub account for the reporter is required by that path. Relay credentials and anti-spam configuration are still required; live submission has not been verified.
- When the relay is unavailable, review an automatically populated, compact issue draft locally. After approval, GitHub's native issue form opens with the draft already included. Sign in and submit in GitHub; no file attachment is necessary.
- The fallback caps encoded URL length at 3,500 characters, preserving representative beginning/end steps, request groups and recent events where possible. It identifies omitted entries. This is a conservative local cap, not a guarantee of GitHub/proxy URL acceptance. The full recording remains available for optional download.
- Uses a distinctive `[GSM Diagnostics]` issue title. Fallback does not request labels because ordinary users lack that permission; the configured server route applies `diagnostics-report` and `bug`.
- No additional extension permissions or dependencies. No private filenames, contents or credentials included in automatic diagnostic fields. Review all notes and diagnostics before public posting.
- Existing hosted review page and issue-body technical text remain English; extension controls use existing translations.

## Validation
- 143/143 Node tests, including unconfigured and configured relay flows with mocks, sender validation, URL bounds, redaction and exact draft handoff.
- Chromium inventory and diagnostics review fixture: passed, including cancellation before navigation and explicit approval with unchanged recording.
- Compact build, TypeScript, 55 locale catalogs (278 messages each): passed.
- Live GitHub issue-form submission and production relay configuration/credentials are unverified. No live test issue created. Standard Webpack build not performed. Existing 3.2.9 live-account and drag-scroll limitations unchanged.

## Deployment
The 3.2.9 reporting relay implementation is unchanged. See DIAGNOSTICS_DEPLOYMENT.md for setup. Do not replace the payment service or embed a GitHub token in the extension. No cache rebuild is required when upgrading from 3.2.9.
