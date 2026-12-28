# GPT Space Manager 3.2.2 — folder hierarchy and selection repair

## Evidence
The saved manager-enabled HTML shows a cached `libdir_*` row bearing an archive filename and claiming 3,258 immediate children. The native artifact anchor for that filename has a different `libfile_*` identity. The earlier diagnostic recording establishes separate directory catalog records (`is_root`, `parent_directory_id`) and root-level file membership (`is_root_level`, `directory_id` or `parent_directory_id`). The saved HTML confirms the display/cache symptom; it does not establish the exact historical response that corrupted the cached directory name.

## Changes
- Use explicit record identities, not arbitrary nested file references, for directory and file identity. Reject contradictory file/directory records. Recognize native directory catalog rows without a `kind` field.
- Treat explicitly confirmed root records and root-level membership as evidence of the account's root. Never promote the most frequent unknown parent to root. Keep the root internal and unnamed; do not show it in file paths, selectable folder lists or move destinations (except the existing explicit root option). Protect confirmed root identities from rename, move and deletion.
- Preserve explicit null parent values rather than falling through to wrapper metadata. Preserve previously known parent metadata when compact records omit it. Reject scoped responses with conflicting parent evidence instead of manufacturing a complete folder membership list. Do not count a root/self row as a folder child.
- Bump the Spaces cache revalidation marker to 2. Old cached file records and user preferences remain intact. Discard old in-memory completion markers and perform a full revalidation of the hierarchy using the existing account-scoped cache, without sending file-move or folder-mutation requests. Do not prune the known root as an absent file during full indexing. A nonempty Spaces full scan without root evidence cannot claim hierarchy completion.
- Automatically crawl known closed folders and newly discovered descendants. Collapsing the List tree no longer cancels queued background checks. Opening an already-scanning folder reuses that scan; opening a different queued folder can prioritize the user without waiting on another crawl.
- Reuse one selection renderer and handler for List and Grid. Both support selecting a verified folder without opening it. Folder selection remains separate from file bulk deletion, uses the existing folder actions, and persists across view switches. The header checkbox still selects only loaded files. List-only recursive expansion controls remain List-only.
- No new permissions, storage namespaces, backend services, payment changes or locale keys. Existing localization limitations from 3.2.1 remain.

## Validation
- Compact production build and TypeScript check pass; 55 locale catalogs, 265 keys each.
- 123/123 Node tests passed, including five new root/identity and scope regressions.
- Chromium: corrupted-root cache fixture, tree, automatic folder crawl, selection, unified manager, folder totals, deep Grid thumbnails, cache regression, favorites, image pagination, and both Spaces native fixtures passed. The legacy Grid selection assertion was updated to require the new folder checkbox.
- The corrupted-root fixture is synthetic, derived from the saved-page symptom; it verifies local cache repair and distinct file identity without any real server writes.
- Actual account API behavior and final inventory counts remain unverified. The standard Webpack production build was not independently run; the compact pipeline generated the supplied extension.

## Install
Extract the release over the existing unpacked extension folder, reload it from `chrome://extensions`, hard-refresh Spaces, and use the full library refresh if automatic synchronization is disabled. Allow folder checks to finish. Do not uninstall or clear the existing cache. The repair updates the cached hierarchy only; no files are moved or deleted by revalidation.
