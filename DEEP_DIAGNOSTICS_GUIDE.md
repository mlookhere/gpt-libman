# GPT Library Manager — Deep Diagnostics v3.0

**Paste the script once. Recording starts automatically.** No setup commands, manual stage markers, or manual snapshots are required. While recording, use ChatGPT Library and the GPT Library Manager extension normally; the recorder observes, classifies, and correlates the activity in the background of the open tab. It **never** automatically clicks, favorites, deletes, uploads, or otherwise changes account data.

## Install and record

1. Use GPT Library Manager **v2.16.0 or newer** to capture the extension's own requests through its optional observation bridge. An earlier extension build can still be observed through standard page instrumentation, but its pre-captured Fetch requests will be missing.
2. Open **chatgpt.com/library**, then open **DevTools → Console** in the page's top-level context.
3. Copy the complete contents of `GPTLM-Deep-Diagnostics.txt` into Console and execute it. Recording begins immediately, and the console confirms that it is active. Keep the DevTools page context open.
4. Perform ordinary site actions: star and unstar the **same** file; open and close folders; refresh favorites; switch List/Grid; scroll through at least two additional batches of images; allow thumbnail loads/failures to settle. Other relevant Library and Project operations can be included in the same capture.
5. Export the JSON and upload it to the conversation. **Review the JSON before sharing it.** The recorder does not send it anywhere on its own.

## The only three commands

```js
__GPTLM_CAPTURE__.start()
__GPTLM_CAPTURE__.stop()
__GPTLM_CAPTURE__.export()
```

- Pasting the script performs `start()` automatically. Calling `start()` on an active recording is harmless.
- `stop()` pauses all listeners and request interception, preserving the current capture. `start()` resumes appending to the **same** capture. Activity during the pause is not reconstructed.
- `export()` downloads the current capture, including after `stop()`. When called while running it first takes a final structural snapshot and performance sample.
- Pasting v3 again in the **same tab** does not duplicate instrumentation. If stopped, pasting resumes it.
- A full page reload resets in-memory recording. Export first, then paste the script again in the reloaded tab; the recorder cannot continue across a full reload.

## Automatic evidence collected

- **Network:** Same-origin Fetch/XHR methods, redacted API paths, HTTP status, timings, safe response-header metadata, bounded sanitized file/Library/Project JSON, pagination counts, per-page image/preview counts, and favorite file-to-record associations. The matching extension bridges its own earlier-captured Fetch reference while the recorder runs. Other backend operations provide path/status/timing **only**, not their request or response bodies.
- **Automatic workflow classification:** Favorite add/remove/status/refresh, folder actions, index and page fetches, image previews, toolbar view switches, scroll-based later Grid batches, errors, route changes, and extension lifecycle messages. No `mark()` calls are required.
- **Image diagnosis:** Rendered card-batch counts, missing `<img>` elements, present-but-unloaded previews, broken images, image load/error events, thumbnail URL *presence/type* (not the actual signed URL), image request resource timing, and native-versus-extension view visibility.
- **Interface and HTML structure:** Capped DOM blueprint, test-ID and extension class shapes, computed display/visibility, important container counts, scroll positions, and changes following clicks and native DOM replacement. No raw HTML, user text, or file contents are recorded.
- **Failures and context:** Extension message types with redacted payloads, categorized JavaScript errors, network failures, rate-limit signals, resource timing, and a compact export summary. Ordinary events use a rolling buffer; important milestones are separately retained.

## Privacy and scope

The recorder intentionally strips credentials, authorization headers, cookies, full file names, prompt/message text, private free-form values, exact file and favorite IDs, signed image URLs, and raw HTML. IDs are replaced by stable aliases **within the same recording** so flows can still be correlated. It does not capture arbitrary account/backend request bodies. Captures still contain meaningful structural and timing metadata, so inspect the export before sharing it.

The recorder cannot reconstruct requests made before it starts, inspect isolated extension storage directly, capture arbitrary browser-worker traffic, or read image response bytes. Browser security restrictions may limit some observations. The capture is diagnostic evidence; it does not, by itself, fix favorites or later Grid thumbnails.
