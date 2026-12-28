# GPT Space Manager

Source-available browser extension, version **3.2.12**, for organizing files, folders and supported artifacts in ChatGPT Spaces and Project Sources.

This repository publishes the extension source for independent inspection. GPT Space Manager is independent and is not affiliated with or endorsed by OpenAI. See [LICENSE.md](LICENSE.md) for the existing Nippytime Source-Available Software License; this is not an unrestricted open-source license.

## Build and inspect

Use Node.js 22 or newer and npm. From the repository root:

```sh
npm ci
npm run build:compact
node --test tests/*.test.cjs
```

The unpacked extension is generated in `dist/`. Open `chrome://extensions`, enable Developer mode, and select Load unpacked to inspect a local build. The existing `npm run build` Webpack path is also provided; the 3.2.12 release was validated with the compact build. Browser regression fixtures in `tests/` use Python and Playwright. Internal ChatGPT APIs are not stable public interfaces; local fixtures do not guarantee behavior on every account.

## Source map for independent privacy review

| Path | Purpose |
| --- | --- |
| `public/manifest.json` | Extension permissions and origins |
| `src/page-hook.ts` | ChatGPT session request handling and native operations |
| `src/store.ts` | Local cache and browser storage |
| `src/content.ts` | File manager and diagnostic controls |
| `src/background.ts` | Extension background operations and reporting handoff |
| `src/support.ts` | Optional support and donation links |
| `src/diagnostics.ts` | Redaction, report structure and validation |
| `deployment-relay/` | Exact source of the prepared 3.2.12 Vercel deployment package |
| `vercel-relay/` | Relay development source and additional historical routes; not all routes are deployed |
| `tests/` | Synthetic regression tests |

The core manager uses ChatGPT's existing session and native services, with a local browser index. The separate Vercel relay is used for optional support payments and explicitly submitted diagnostics. Diagnostic reports are opt-in, redacted and reviewed before submission; GitHub issues are public. Diagnostic reporting can also fall back to GitHub's issue form. The optional hosted report review uses Cloudflare Turnstile. Review the code and the [diagnostics setup](DIAGNOSTICS_DEPLOYMENT.md) for the precise behavior and limits. Do not include private information in bug reports.

This snapshot excludes private development captures, user feedback, environment files, credentials and generated extension bundles. The full build inputs and tests are retained. No live deployment configuration or secrets are included.

## Releases and feedback

- [3.2.12 release notes](RELEASE_NOTES_3.2.12.md)
- [Bug reports and suggestions](https://github.com/mlookhere/gpt-libman/issues)
- [Diagnostic issue queue](https://github.com/mlookhere/gpt-libman/issues?q=is%3Aissue+is%3Aopen+label%3Adiagnostics-report)
