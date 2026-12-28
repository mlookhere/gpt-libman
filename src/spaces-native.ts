import { libraryLayout } from "./library-native";

export function isSpacesHome(path = location.pathname): boolean {
  return /^\/space\/?$/.test(path);
}

export const SPACE_SECTIONS = ["all", "suggested", "pages", "slides", "sheets", "images", "sites", "favorites"] as const;
export type SpaceSection = typeof SPACE_SECTIONS[number];

const labels: Record<string, string> = { page: "pages", document: "pages", presentation: "slides", spreadsheet: "sheets", site: "sites", whiteboard: "whiteboards" };

// Native editor IDs are intentionally separate from the file mutation domain.
export function normalizeSpaceArtifact(raw: any) {
  const node = raw?.node || raw?.item || raw;
  if (!node || node.trashed_at || node.deleted_at) return null;
  const id = String(node.id || node.file_id || "");
  if (!/^(?:page|site|space|artifact)_[a-z0-9_-]+$/i.test(id)) return null;
  const type = String(node.document_type || node.library_artifact_type || "").toLowerCase();
  const section = labels[type] || "artifacts";
  return { id, kind: "artifact", name: String(node.name || node.title || ""), section,
    modified: String(node.updated_at || ""), parentDirectoryId: String(node.parent_directory_id || node.directory_id || ""),
    extension: type || "artifact", previewUrl: String(node.thumbnail_preview_url || node.thumbnail_url || ""),
    nativeHref: /^page_/i.test(id) ? `/space/${id}` : "" };
}

// Native hrefs are the authority for navigation. Do not use arbitrary URLs or
// infer destinations for sites, folders, or unidentified artifact types.
export function safeSpaceHref(value: string): string {
  try {
    const url = new URL(value, "https://chatgpt.com");
    return url.origin === "https://chatgpt.com" && /^\/space\/[a-zA-Z0-9_/-]+$/.test(url.pathname)
      ? url.pathname + url.search : "";
  } catch { return ""; }
}

function spaceTabs() {
  return [...(libraryLayout()?.tabs.querySelectorAll<HTMLElement>('[role="tab"]') || [])];
}

// The six-tab native layout is observed in the supplied Spaces HTML. Use
// semantic positions only for that layout; avoid guessing when tabs change.
const nativeTabOrder: SpaceSection[] = ["suggested", "pages", "slides", "sheets", "images", "sites"];
function sectionForTab(tab: HTMLElement, tabs: HTMLElement[]): SpaceSection | undefined {
  const label = tab.textContent?.trim().toLowerCase();
  if (SPACE_SECTIONS.includes(label as SpaceSection)) return label as SpaceSection;
  try {
    for (const section of SPACE_SECTIONS) {
      const key = `spaceSection${section[0].toUpperCase()}${section.slice(1)}`;
      if (chrome.i18n.getMessage(key)?.trim().toLowerCase() === label) return section;
    }
  } catch { /* MAIN-world helper may lack the extension i18n API. */ }
  if (tabs.length === 6) return nativeTabOrder[tabs.indexOf(tab)];
  return undefined;
}

export function nativeSpaceSection(): SpaceSection {
  const tabs = spaceTabs();
  const tab = tabs.find(button => button.getAttribute("aria-selected") === "true");
  const section = tab && sectionForTab(tab, tabs);
  if (section && section !== "suggested") return section;
  const query = new URLSearchParams(location.search);
  const route = query.get("category") || query.get("artifact") || query.get("tab") || "suggested";
  return SPACE_SECTIONS.includes(route as SpaceSection) ? route as SpaceSection : "suggested";
}

export function selectNativeSpaceSection(section: SpaceSection): boolean {
  const tabs = spaceTabs();
  const target = tabs.find(tab => sectionForTab(tab, tabs) === section);
  if (!target) return false;
  if (target.getAttribute("aria-selected") !== "true") target.click();
  return true;
}

export function nativeSpaceRow(id: string): HTMLElement | null {
  return [...(libraryLayout()?.content.querySelectorAll<HTMLElement>('[data-library-selection-id]') || [])]
    .find(row => row.dataset.librarySelectionId === id) || null;
}

export function readNativeSpaceRows(section: SpaceSection, untitled = "") {
  const rows = libraryLayout()?.content.querySelectorAll<HTMLElement>('[data-library-item][data-library-selection-id]') || [];
  return [...rows].flatMap(row => {
    const id = row.dataset.librarySelectionId || "";
    const link = row.querySelector<HTMLAnchorElement>('a[data-library-item-action][href]');
    const href = link && safeSpaceHref(link.getAttribute('href') || '');
    if (!id || !link || !href || !/^[a-zA-Z0-9_-]{3,160}$/.test(id)) return [];
    const name = link.getAttribute('aria-label') || link.textContent?.trim() || untitled;
    // Folder and file rows already have a dedicated, verified management engine.
    const file = /^libfile_/i.test(id);
    const folder = /^lib(?:dir|folder)_/i.test(id);
    const type = section !== 'all' && section !== 'suggested' && section !== 'favorites' ? section :
      /^page_/i.test(id) ? 'artifacts' : /^site_/i.test(id) ? 'sites' : file ? 'files' : folder ? 'folders' : 'artifacts';
    const image = row.querySelector<HTMLImageElement>('img');
    return [{ id, kind: 'native', name, nativeHref: href, section: type,
      extension: file ? name.split('.').pop()?.toLowerCase() || '' : type,
      previewUrl: image?.currentSrc || image?.getAttribute('src') || '', nativeFile: file, nativeFolder: folder }];
  });
}

export function openNativeSpaceItem(item: { id: string; nativeHref?: string }): boolean {
  const link = nativeSpaceRow(item.id)?.querySelector<HTMLAnchorElement>('a[data-library-item-action][href]');
  if (link && safeSpaceHref(link.getAttribute('href') || '')) { link.click(); return true; }
  const href = safeSpaceHref(item.nativeHref || '');
  if (!href) return false;
  location.assign(href);
  return true;
}

// Radix menus open on pointerdown. Let the original React control own menu
// construction, permissions and operations. Temporarily provide its anchor
// geometry without exposing the underlying duplicate list.
let activeMenuRestore: (() => void) | null = null;
export function restoreSpaceMenu() { activeMenuRestore?.(); }

export function openSpaceMenu(trigger: HTMLElement | null, anchor: HTMLElement, host: HTMLElement | null): boolean {
  if (!trigger || !host || !anchor.isConnected || trigger.getAttribute('aria-disabled') === 'true' || trigger.hasAttribute('disabled')) return false;
  restoreSpaceMenu();
  const rect = anchor.getBoundingClientRect();
  const previous = trigger.getAttribute('style');
  const previousDisplay = host.style.getPropertyValue('display');
  const previousPriority = host.style.getPropertyPriority('display');
  const adjusted = new Map<HTMLElement, { translate: string; maxWidth: string; maxHeight: string; overflowY: string }>();
  const existingMenus = new Set(document.querySelectorAll('[data-radix-popper-content-wrapper]'));
  const nativeTransforms = new WeakMap<HTMLElement, string>();
  let frame = 0;
  const fitMenus = () => {
    frame = 0;
    const viewport = window.visualViewport;
    const left = (viewport?.offsetLeft || 0) + 8, top = (viewport?.offsetTop || 0) + 8;
    const right = left + (viewport?.width || innerWidth) - 16, bottom = top + (viewport?.height || innerHeight) - 16;
    for (const wrapper of document.querySelectorAll<HTMLElement>('[data-radix-popper-content-wrapper]')) {
      if (existingMenus.has(wrapper)) continue;
      nativeTransforms.set(wrapper, wrapper.style.transform);
      const menu = wrapper.querySelector<HTMLElement>('[role="menu"][data-state="open"], [role="menu"]:not([data-state="closed"])');
      if (!menu || !menu.getClientRects().length) continue;
      if (!adjusted.has(wrapper)) adjusted.set(wrapper, { translate: wrapper.style.translate, maxWidth: menu.style.maxWidth, maxHeight: menu.style.maxHeight, overflowY: menu.style.overflowY });
      const original = adjusted.get(wrapper)!;
      wrapper.style.translate = original.translate;
      menu.style.maxWidth = `${Math.max(1, right - left)}px`;
      menu.style.maxHeight = `${Math.max(1, bottom - top)}px`;
      menu.style.overflowY = 'auto';
      const r = menu.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const dx = Math.max(left - r.left, Math.min(0, right - r.right));
      const dy = Math.max(top - r.top, Math.min(0, bottom - r.bottom));
      if (dx || dy) wrapper.style.translate = `${dx}px ${dy}px`;
    }
  };
  const scheduleFit = () => { if (!frame) frame = requestAnimationFrame(fitMenus); };
  const portalObserver = new MutationObserver(records => {
    // Radix may initially place a menu off-screen while measuring. Observe
    // only actual native positioning changes, not our own translate writes.
    if (records.some(record => record.attributeName !== 'style' ||
      (record.target instanceof HTMLElement && record.target.matches('[data-radix-popper-content-wrapper]') &&
        !existingMenus.has(record.target) && record.target.style.transform !== nativeTransforms.get(record.target)))) scheduleFit();
  });
  const restore = () => {
    portalObserver.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', scheduleFit);
    window.visualViewport?.removeEventListener('resize', scheduleFit);
    for (const [wrapper, original] of adjusted) {
      wrapper.style.translate = original.translate;
      const menu = wrapper.querySelector<HTMLElement>('[role="menu"]');
      if (menu) { menu.style.maxWidth = original.maxWidth; menu.style.maxHeight = original.maxHeight; menu.style.overflowY = original.overflowY; }
    }
    host.removeAttribute('data-gptlm-native-menu-host');
    if (previousDisplay) host.style.setProperty('display', previousDisplay, previousPriority); else host.style.removeProperty('display');
    if (previous === null) trigger.removeAttribute('style'); else trigger.setAttribute('style', previous);
    observer.disconnect();
    clearTimeout(timer);
    if (activeMenuRestore === restore) activeMenuRestore = null;
  };
  host.setAttribute('data-gptlm-native-menu-host', 'true');
  host.style.setProperty('display', 'block', 'important');
  trigger.style.setProperty('position', 'fixed', 'important');
  trigger.style.setProperty('right', 'auto', 'important');
  trigger.style.setProperty('bottom', 'auto', 'important');
  trigger.style.setProperty('transform', 'none', 'important');
  trigger.style.setProperty('margin', '0', 'important');
  trigger.style.setProperty('left', `${rect.left}px`, 'important');
  trigger.style.setProperty('top', `${rect.top}px`, 'important');
  trigger.style.setProperty('width', `${Math.max(1, rect.width)}px`, 'important');
  trigger.style.setProperty('height', `${Math.max(1, rect.height)}px`, 'important');
  const observer = new MutationObserver(() => { if (trigger.getAttribute('aria-expanded') !== 'true') restore(); });
  const timer = window.setTimeout(() => { if (trigger.getAttribute('aria-expanded') !== 'true') restore(); }, 600);
  activeMenuRestore = restore;
  const notCancelled = trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }));
  if (notCancelled && trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
  observer.observe(trigger, { attributes: true, attributeFilter: ['aria-expanded'] });
  portalObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', 'data-side', 'style'] });
  window.addEventListener('resize', scheduleFit);
  window.visualViewport?.addEventListener('resize', scheduleFit);
  scheduleFit();
  return true;
}

export function openNativeSpaceCreate(anchor: HTMLElement): boolean {
  const layout = libraryLayout();
  const candidates = [...(layout?.header.querySelectorAll<HTMLElement>('button[aria-haspopup="menu"]') || [])];
  const trigger = candidates.find(button => /^create$/i.test(button.textContent?.trim() || button.getAttribute('aria-label') || '')) || (candidates.length === 1 ? candidates[0] : null);
  return openSpaceMenu(trigger, anchor, layout?.header || null);
}

export function openNativeSpaceActions(id: string, anchor: HTMLElement): boolean {
  const layout = libraryLayout();
  const trigger = nativeSpaceRow(id)?.querySelector<HTMLElement>('button[aria-haspopup="menu"]') || null;
  return openSpaceMenu(trigger, anchor, layout?.content || null);
}
