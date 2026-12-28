/** A completed listing can exclude a cached record; an absent listing cannot. */
export function reconciledInventory<T extends {id:string; kind:string; parentDirectoryId?:string; parentDirectoryKnown?:boolean; isRoot?:boolean; trashedAt?:unknown}>(
  nodes: readonly T[], scans: ReadonlyMap<string, ReadonlySet<string>>, rootId: string,
  pending: ReadonlyMap<string, {directoryId:string}> = new Map()
): T[] {
  const folders = new Map(nodes.filter(n=>n.kind==='folder').map(n=>[n.id,n]));
  const memo = new Map<string,boolean>();
  function eligible(node:T): boolean {
    if (node.trashedAt) return false;
    if (node.isRoot) return true;
    const path:T[] = []; const seen = new Set<string>();
    let current:T|undefined=node; let ok=true;
    while(current && !current.isRoot) {
      if (memo.has(current.id)) {ok=memo.get(current.id)!;break;}
      if (seen.has(current.id)) {ok=false;break;}
      seen.add(current.id);path.push(current);
      if (current.trashedAt) {ok=false;break;}
      const parent:string=current.parentDirectoryId || (current.parentDirectoryKnown ? rootId : '');
      const listing=scans.get(parent);
      if(listing && !listing.has(current.id) && pending.get(current.id)?.directoryId!==parent) {ok=false;break;}
      current=folders.get(parent);
    }
    for(const entry of path) memo.set(entry.id,ok);
    return ok;
  }
  return nodes.filter(eligible);
}
