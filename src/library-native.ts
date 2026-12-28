/** Browser-facing Library adapter. It never requires hashed ChatGPT CSS classes. */
export type LibraryTab = "suggested" | "favorites" | "folders" | "images" | "all";
export const LIBRARY_TABS: readonly LibraryTab[] = ["suggested", "favorites", "folders", "images", "all"];

export interface LibraryLayout {
  tabs: HTMLElement;
  header: HTMLElement;
  content: HTMLElement;
}

export function libraryLayout(doc: Document = document): LibraryLayout | null {
  // Spaces uses dynamic main IDs and an artifact tablist; resolve the search
  // within its own sticky header rather than any global search input.
  const spacesTabs = [...doc.querySelectorAll<HTMLElement>('[data-sticky] [role="tablist"]')]
    .filter(tab => tab.getAttribute('aria-label') === 'Artifact types' || (tab.id !== 'gptlm-library-tabs' && tab.querySelectorAll('[role="tab"]').length >= 6 && tab.closest('[data-sticky]')?.querySelector('input[id^="library-search-"]'))) 
    .find(tab => tab.closest('[data-gptlm-native-header="true"]') || (!tab.closest('[hidden], [aria-hidden="true"]') && (tab.getClientRects().length > 0 || Boolean(doc.documentElement.dataset.gptlmLibraryMode))));
  const spacesHeader = spacesTabs?.closest<HTMLElement>('[data-sticky]');
  if (spacesTabs && spacesHeader?.querySelector('input[id^="library-search-"]')) {
    const sibling = spacesHeader.nextElementSibling;
    const content = sibling?.id === "gptlm-root" ? sibling.nextElementSibling : sibling;
    if (content instanceof HTMLElement) return { tabs: spacesTabs, header: spacesHeader, content };
  }
  const tabs = doc.querySelector<HTMLElement>('[role="tablist"][aria-label="Library sections"]') ||
    [...doc.querySelectorAll<HTMLElement>('[role="tablist"]')].find((candidate) =>
      candidate.id !== "gptlm-library-tabs" &&
      candidate.querySelectorAll('[role="tab"]').length === LIBRARY_TABS.length &&
      candidate.closest('[data-sticky]'));
  // Newer Library layouts replace the old five-tab strip with Search library
  // and native Grid/List controls. Resolve that header by its input and both
  // view controls, not a hashed CSS class or an unrelated global search box.
  const search = doc.querySelector<HTMLInputElement>(
    'main#main [data-sticky] input[id^="library-search-"], main#main [data-sticky] #artifacts-library-search-input');
  const searchHeader = search?.closest<HTMLElement>('[data-sticky]');
  const viewButtons = [...(searchHeader?.querySelectorAll<HTMLButtonElement>('button[aria-pressed]') || [])];
  const hasViewControls = (searchHeader?.querySelector('button[aria-label="Grid view"]') &&
    searchHeader.querySelector('button[aria-label="List view"]')) ||
    (viewButtons.length === 2 && viewButtons[0].parentElement === viewButtons[1].parentElement);
  // A sticky header and its content are siblings in both native variants.
  const header = tabs?.closest<HTMLElement>('[data-sticky]') || (hasViewControls ? searchHeader : null);
  // The manager inserts itself immediately between ChatGPT's header and the
  // content. Skip our own section when resolving the live native body.
  const sibling = header?.nextElementSibling;
  const content = sibling?.id === "gptlm-root" ? sibling.nextElementSibling : sibling;
  if (!header || !(content instanceof HTMLElement)) return null;
  return { tabs: tabs || header, header, content };
}

export function activeLibraryTab(layout: LibraryLayout, locationSearch = location.search): LibraryTab {
  const selected = selectedLibraryTab(layout);
  if (selected) return selected;
  const requested = new URLSearchParams(locationSearch).get("tab");
  return LIBRARY_TABS.includes(requested as LibraryTab) ? requested as LibraryTab : "suggested";
}

export function selectedLibraryTab(layout: LibraryLayout): LibraryTab | null {
  const buttons = [...layout.tabs.querySelectorAll<HTMLElement>('[role="tab"]')];
  if (layout.tabs.getAttribute("aria-label") === "Artifact types") {
    const label = buttons.find(button => button.getAttribute("aria-selected") === "true")?.textContent?.trim().toLowerCase();
    return LIBRARY_TABS.includes(label as LibraryTab) ? label as LibraryTab : null;
  }
  const selected = buttons.findIndex((button) => button.getAttribute("aria-selected") === "true");
  return selected >= 0 && selected < LIBRARY_TABS.length ? LIBRARY_TABS[selected] : null;
}

export function routeLibraryTab(locationSearch = location.search): LibraryTab {
  const requested = new URLSearchParams(locationSearch).get("tab");
  return LIBRARY_TABS.includes(requested as LibraryTab) ? requested as LibraryTab : "suggested";
}

export function activateNativeTab(layout: LibraryLayout, tab: LibraryTab): boolean {
  const buttons = [...layout.tabs.querySelectorAll<HTMLElement>('[role="tab"]')];
  const button = layout.tabs.getAttribute("aria-label") === "Artifact types"
    ? buttons.find(candidate => candidate.textContent?.trim().toLowerCase() === tab)
    : buttons[LIBRARY_TABS.indexOf(tab)];
  if (!button) return false;
  // React owns the navigation. We only dispatch its existing tab action.
  // A separate content-script timeout handles cases where it never commits.
  if (selectedLibraryTab(layout) !== tab) button.click();
  return true;
}

export function nativeLibraryViewButton(layout: LibraryLayout, view: "grid" | "list"): HTMLButtonElement | null {
  const labelled = layout.header.querySelector<HTMLButtonElement>(`button[aria-label="${view === "grid" ? "Grid view" : "List view"}"]`);
  if (labelled) return labelled;
  // ChatGPT can localize aria-labels. The two adjacent pressed-state view
  // buttons still identify grid/list semantically without translated strings.
  const pair = [...layout.header.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')];
  return pair.length === 2 && pair[0].parentElement === pair[1].parentElement
    ? pair[view === "grid" ? 0 : 1] : null;
}

export function nativeLibraryView(layout: LibraryLayout, view: "grid" | "list"): boolean {
  const button = nativeLibraryViewButton(layout, view);
  button?.click();
  return Boolean(button);
}

export function nativeLibraryUpload(layout: LibraryLayout): boolean {
  const input = layout.header.querySelector<HTMLInputElement>('input[type="file"][multiple]');
  input?.click();
  return Boolean(input);
}

export function nativeLibrarySearchInput(layout: LibraryLayout): HTMLInputElement | null {
  return layout.header.querySelector<HTMLInputElement>('input[id^="library-search-"], #artifacts-library-search-input');
}
