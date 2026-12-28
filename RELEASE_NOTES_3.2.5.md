# GPT Space Manager 3.2.5 — Drag-and-drop scrolling

## Changes
- Hold a dragged file near the top or bottom of the visible manager scroll area to scroll automatically. The edge zone is up to 88 CSS pixels; speed increases toward the edge, up to 1,100 CSS pixels per second from the extension's scrolling loop. Move away from an edge to stop. Chromium's own scrolling may also contribute.
- Works with the native ChatGPT scroll container, nested scrollports and document scrolling, in List and Grid. The nearest available scroll container is used, with enclosing scroll containers considered when appropriate.
- Wheel events delivered by Chrome during an internal drag scroll the relevant container, with line/page deltas supported. Chrome/OS native dragging can suppress physical wheel events; edge scrolling does not rely on wheel delivery. The extension does not synthesize mouse input.
- Destination highlighting follows the pointer as content scrolls. The selection popover no longer intercepts folder drops during a drag.
- Background updates defer destructive row/card rebuilds until the drag ends, preserving the source element. Stable infinite-pagination appends remain available so newly loaded folders can receive the drop. Invalid drops and cancellation clear scrolling and highlights. The edge loop also stops if dragover events cease for 1.8 seconds, the pointer leaves the manager, or the active operation becomes invalid.
- Existing authenticated file-move dispatcher, selection limits, server-confirmed cache updates, permissions, existing translations and storage identifiers are unchanged. No new dependencies or permissions. No cache rebuild required. Folder-to-folder, root and editor-artifact dragging remain outside this release's scope.

## Validation
- Compact production build and TypeScript check passed; all 55 locale catalogs (265 keys each) validated. No new text/translation keys.
- 127/127 existing Node tests passed. Compiled JavaScript syntax checks passed.
- Chromium `drag-drop-browser.py` passed: previous drag/drop cases, a 65-folder nested scrollport with up/down edge scroll, center stop, delivered wheel event, live target highlighting, background rebuild deferral, outside cancellation, and pagination appending a destination not mounted at drag start. The test instruments the extension's scrollBy calls, uses actual browser mouse dragging and mocked server acknowledgments. The wheel regression explicitly dispatches a wheel event while dragging; it does not prove physical wheel delivery on Windows.
- `selection-browser.py` and `spaces-folder-repair-browser.py` passed.
- Live authenticated ChatGPT testing and standard Webpack build remain unverified. Long stationary edge holding depends on continued native dragover event delivery. Existing legacy localization gaps are unchanged.

## Install
Extract the installable archive over the existing unpacked extension directory. Reload GPT Space Manager at chrome://extensions and refresh ChatGPT Spaces. Keep the existing cache and settings.
