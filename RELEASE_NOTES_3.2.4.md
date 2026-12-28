# GPT Space Manager 3.2.4 — Drag files into folders

## Changes
- Drag the file name in List view, or the file name/preview in Grid view, onto a visible folder. Closed folders are valid targets. Eligible targets receive a visible outline during an internal drag.
- Drag a checked file to move the checked group (up to the existing 250-file limit). Drag an unchecked file to move only that file. Files already in the destination are skipped.
- Both drag-and-drop and the existing Move to folder dialog use the same file-move dispatcher and existing native Library mutation handler. Server-confirmed moves update cached folder membership through the existing cache pipeline; rejected moves do not change membership and can be retried. No new network endpoints, permissions, or dependencies.
- Internal drag handling is scoped to the manager and checks the active account, valid Library file/folder identities, trusted drag events and operation state. External drag data is not read; external drops remain available to native handlers. File-to-file drops, artifacts, folder-to-folder dragging and root drops are not implemented. Dragging is disabled during active indexing, deletion or a folder mutation. The existing dialog remains available for keyboard/click-driven moves and moving to the root.
- Existing translations are reused; no new locale keys. Existing move completion messages retain their earlier English fallback. No cache schema change or cache clearing is required.

## Verification
- Compact build and TypeScript validation passed, including all 55 locale catalogs.
- Existing Node regression suite: 127/127 passed.
- Chromium fixture `drag-drop-browser.py` passed with real mouse drag interactions and mocked server acknowledgments: single file into closed folder, selected group in Grid, no optimistic cache updates, rejected move and retry, same-folder and non-folder drop rejection, native external drop isolation, artifact exclusion and the existing Move to folder dialog.
- `selection-browser.py` and `spaces-folder-repair-browser.py` passed.
- Live authenticated server mutation and standard Webpack build were not independently verified here. Browser fixtures do not establish live server acceptance.

## Install
Extract the installable archive over the existing unpacked extension directory, reload GPT Space Manager at chrome://extensions, and hard-refresh Spaces. Keep the existing cache and settings. Test first with a disposable file and folder.
