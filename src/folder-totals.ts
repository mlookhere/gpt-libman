/** Compute recursive folder sizes from the same cached records used in List and Grid. */
type Node = {
  id: string;
  kind: string;
  parentDirectoryId?: string | null;
  sizeBytes?: number | null;
  trashedAt?: unknown;
};

export type FolderTotal = {
  bytes: number;
  complete: boolean;
  files: number;
};

export function calculateFolderTotals(
  nodes: readonly Node[],
  scans: ReadonlyMap<string, ReadonlySet<string>>,
  visible: (item: Node) => boolean = () => true
): Map<string, FolderTotal> {
  const folders = new Map<string, Node>();
  const totals = new Map<string, FolderTotal>();
  for (const item of nodes) {
    if (item?.kind !== "folder" || !item.id || item.trashedAt || !visible(item)) continue;
    folders.set(item.id, item);
    totals.set(item.id, { bytes: 0, complete: scans.has(item.id), files: 0 });
  }

  const parents = new Map<string, string>();
  const waiting = new Map<string, number>();
  for (const id of folders.keys()) waiting.set(id, 0);
  const listed = (item: Node): boolean => {
    const parentId = item.parentDirectoryId;
    if (!parentId) return true;
    const listing = scans.get(parentId);
    return !listing || listing.has(item.id);
  };

  for (const folder of folders.values()) {
    const parentId = folder.parentDirectoryId;
    if (!parentId || !folders.has(parentId)) continue;
    if (parentId === folder.id) {
      totals.get(folder.id)!.complete = false;
      continue;
    }
    if (!listed(folder)) continue; // Exclude old records removed by a verified scan.
    parents.set(folder.id, parentId);
    waiting.set(parentId, waiting.get(parentId)! + 1);
  }

  for (const item of nodes) {
    if (item?.kind !== "file" || !item.id || item.trashedAt || !visible(item)) continue;
    const total = totals.get(item.parentDirectoryId || "");
    if (!total || !listed(item)) continue;
    total.files++;
    if (typeof item.sizeBytes === "number" && Number.isFinite(item.sizeBytes) && item.sizeBytes >= 0) {
      total.bytes += item.sizeBytes;
    } else {
      total.complete = false; // A known file without known size cannot make an exact total.
    }
  }

  const ready = [...waiting].filter(([, remaining]) => remaining === 0).map(([id]) => id);
  for (let i = 0; i < ready.length; i++) {
    const childId = ready[i];
    const parentId = parents.get(childId);
    if (!parentId) continue;
    const parent = totals.get(parentId)!;
    const child = totals.get(childId)!;
    parent.bytes += child.bytes;
    parent.files += child.files;
    parent.complete = parent.complete && child.complete;
    const remaining = waiting.get(parentId)! - 1;
    waiting.set(parentId, remaining);
    if (remaining === 0) ready.push(parentId);
  }

  // A corrupted cyclic parent graph cannot have a trustworthy completed total.
  for (const [id, remaining] of waiting) {
    if (remaining > 0) totals.get(id)!.complete = false;
  }
  return totals;
}
