// @ts-nocheck

import { SUPPORT_CONFIG } from "./support";
import { activeLibraryTab, activateNativeTab, libraryLayout } from "./library-native";
import { isSpacesHome, SPACE_SECTIONS, nativeSpaceSection, selectNativeSpaceSection, readNativeSpaceRows, openNativeSpaceItem, openNativeSpaceCreate, openNativeSpaceActions, restoreSpaceMenu } from "./spaces-native";
import { isLibraryDirectoryId } from "./library-ids";
import { calculateFolderTotals } from "./folder-totals";
import { createDragScroller } from "./drag-scroll";
import { reconciledInventory } from "./inventory";
import { createDiagnostics } from "./diagnostics";

(() => {
  "use strict";
  if (globalThis.__gptLibraryManagerEmbedded) return;
  globalThis.__gptLibraryManagerEmbedded = true;

  const PAGE_SOURCE = "gpt-library-manager-page";
  const EXT_SOURCE = "gpt-library-manager-extension";
  const FILTERS = ["all", "zips", "images", "pdfs", "documents", "spreadsheets", "presentations", "archives", "code", "audio", "video", "other"];
  const EXT = {
    images: new Set(["png","jpg","jpeg","gif","webp","avif","bmp","svg","heic","heif","tif","tiff"]),
    pdfs: new Set(["pdf"]),
    documents: new Set(["doc","docx","odt","rtf","txt","md","markdown","pages","epub"]),
    spreadsheets: new Set(["xls","xlsx","xlsm","ods","csv","tsv","numbers"]),
    presentations: new Set(["ppt","pptx","odp","key"]),
    archives: new Set(["rar","7z","tar","gz","tgz","bz2","xz","zst","cab"]),
    code: new Set(["js","jsx","ts","tsx","py","rb","go","rs","java","kt","kts","c","h","cpp","cc","hpp","cs","php","swift","html","htm","css","scss","sass","less","json","jsonl","yaml","yml","toml","xml","sql","sh","bash","zsh","ps1","bat","cmd","vue","svelte","ipynb"]),
    audio: new Set(["mp3","wav","m4a","aac","flac","ogg","oga","opus","wma","aiff","aif"]),
    video: new Set(["mp4","mov","m4v","webm","avi","mkv","wmv","flv","mpeg","mpg"])
  };

  const UI_LOCALE = (() => {
    try { return (chrome.i18n.getUILanguage?.() || chrome.i18n.getMessage("@@ui_locale") || "en").replace(/_/g, "-"); } catch { return "en"; }
  })();
  const UI_DIR = (() => {
    try { return chrome.i18n.getMessage("@@bidi_dir") === "rtl" ? "rtl" : "ltr"; } catch { return "ltr"; }
  })();
  const numberFormatter = new Intl.NumberFormat(UI_LOCALE);
  const usdFormatter = new Intl.NumberFormat(UI_LOCALE, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  const relativeFormatter = new Intl.RelativeTimeFormat(UI_LOCALE, { numeric: "auto" });
  const pluralRules = new Intl.PluralRules(UI_LOCALE);

  function t(key, substitutions = []) {
    try {
      const args = Array.isArray(substitutions) ? substitutions.map((value) => String(value)) : String(substitutions);
      return chrome.i18n.getMessage(key, args) || key;
    } catch { return key; }
  }

  function userError(detail, key) {
    if (detail) console.warn("[GPT Space Manager]", detail);
    // Known localized errors from the page hook can retain their exact meaning.
    for (const [name, count] of Object.entries(PAGE_I18N_KEYS)) {
      if (!count && detail === t(name)) return detail;
    }
    if (detail === t("supportOneTimeNotReady")) return detail;
    return t(key);
  }

  function formatNumber(value) {
    const number = Number(value);
    return numberFormatter.format(Number.isFinite(number) ? number : 0);
  }

  function countMessage(singularKey, pluralKey, count) {
    return t(pluralRules.select(Number(count)) === "one" ? singularKey : pluralKey, [formatNumber(count)]);
  }

  const PAGE_I18N_KEYS = {
    phLibraryAccessNotReadyYet: 0,
    phLibraryResponseChanged: 0,
    phIndexRequestFailed: 1,
    phObservedRequestInvalid: 0,
    phNoFilesSelected: 0,
    phLibraryAccessNotReady: 0,
    phCancelled: 0,
    phRetryLimitReached: 0,
    phLibraryAccessExpired: 0,
    phDeleteFailedStatus: 1,
    phDeleteStreamEndedEarly: 0,
    phNeedsRefreshedIndex: 1,
    phMissingFileMetadata: 1,
    phMissingFolderMetadata: 1,
    phSelectedFileNoFilename: 0,
    phProjectAccessNotReady: 0,
    phProjectIdMissing: 0,
    phProjectFileMetadata: 1,
    deleteButton: 0,
    fileGeneric: 0
  };

  function sendPageI18n() {
    const messages = {};
    for (const [key, argCount] of Object.entries(PAGE_I18N_KEYS)) {
      const tokens = Array.from({ length: argCount }, (_, index) => `__GPTLM_ARG_${index + 1}__`);
      messages[key] = t(key, tokens);
    }
    postToPage("gptlm:i18n", { locale: UI_LOCALE, dir: UI_DIR, messages });
  }

  const state = {
    mounted: false,
    enabled: true,
    mode: null,
    nativeSurface: null,
    nativeHeader: null,
    libraryTab: "all",
    libraryView: "list",
    source: "all",
    stars: new Set(),
    starWrites: Promise.resolve(),
    starRevision: 0,
    remoteStars: new Set(),
    remoteFavoriteIds: new Map(),
    favoritePending: new Map(),
    favoriteConfirmations: new Map(),
    favoriteCheckedAt: new Map(),
    favoriteCheckBackoff: new Map(),
    favoriteSnapshotLoaded: false,
    favoriteCheckInFlight: false,
    favoriteCheckRetryAt: 0,
    locallyUnstarred: new Set(),
    previews: new Map(),
    thumbnailFailures: new Map(),
    imageHydrationStarted: false,
    imageHydrationRequestId: "",
    imageHydrationAt: 0,
    imageHydrationAttempted: new Set(),
    imageHydrationTimer: null,
    renderedView: "",
    renderedIds: [],
    dragRenderPending: false,
    paginationObserver: null,
    showFolders: true,
    treeExpanded: new Set(),
    treeRecursiveRoots: new Set(),
    treeSelectedFolderId: "",
    treeQueue: [],
    treeJobs: new Map(),
    crawlTimer: null,
    crawlFailures: new Set(),
    connectedProviders: new Set(),
    crawlAttempts: new Map(),
    crawlRetryAt: new Map(),
    runtimeInvalidated: false,
    observedCacheErrors: 0,
    folderResults: new Map(),
    lastFolderResults: new Map(),
    recentFolderCreates: new Map(),
    folderSyncing: false,
    folderSyncRequestId: "",
    folderMutation: null,
    pendingMoves: new Map(),
    pendingFolderNames: new Map(),
    sourceLoading: false,
    sourceError: "",
    sourcePages: 0,
    sourceComplete: false,
    pendingNativeView: null,
    nativeView: false,
    pendingLibraryTab: null,
    reconciledLibraryRoute: location.pathname + location.search,
    nativeModeSignature: "",
    nativeProjectControls: null,
    root: null,
    items: [],
    libraryItems: [],
    libraryNodes: [],
    deletedLibraryIds: new Set(),
    folderId: "",
    observedPages: [],
    observedWrite: Promise.resolve(),
    clearing: false,
    projectItems: [],
    projectId: "",
    projectSnapshotRequestId: null,
    projectSnapshotTimer: null,
    projectSnapshotSignature: "",
    projectLoading: false,
    projectUnresolved: 0,
    projectDeletedIds: new Set(),
    projectAuthReady: false,
    indexMeta: null,
    settings: { deleteConcurrency: 8, deleteMaxRetries: 2, rowsPerPage: 100, autoIndexOnOpen: true },
    supportPrefs: { autoPromptDisabled: false, lastAutoPromptAt: 0 },
    supportAmount: SUPPORT_CONFIG.stripe.defaultAmount,
    supportMode: "monthly",
    supportCustomAmount: SUPPORT_CONFIG.stripe.customDefaultAmount,
    supportCrypto: SUPPORT_CONFIG.crypto.defaultCurrency,
    supportPromptTimer: null,
    supportPromptPending: false,
    filters: new Set(),
    query: "",
    sortKey: "modified",
    sortDir: "desc",
    page: 1,
    selected: new Set(),
    indexing: null,
    indexError: null,
    deleting: null,
    nativeOpenRequestId: null,
    modal: null,
    authReady: false,
    accountId: "",
    initializing: false,
    initialized: false,
    autoIndexAttempted: false,
    autoIndexTimer: null,
    lastPath: location.pathname + location.search
  };

  let spaceSection = "all";
  function diagnosticSnapshot() {
    return { mode: state.mode, view:state.libraryView, source:state.source, section:spaceSection,
      scope:state.folderId ? (state.folderId === "__root__" ? "root" : "folder") : "global",
      showFolders:state.showFolders, queryActive:Boolean(state.query), selected:state.selected.size,
      cached:state.libraryNodes.filter(item=>item.kind==="file").length,
      eligible:validLibraryFiles().length, folders:state.libraryNodes.filter(item=>item.kind==="folder"&&!item.isRoot).length,
      scans:state.folderResults.size, ready:state.authReady, hasBaseline:hasCompleteBaseline() };
  }
  const diagnostics = createDiagnostics((()=>{try{return chrome.runtime.getManifest().version;}catch{return "3.2.12";}})(), diagnosticSnapshot);
  document.addEventListener("click", event=>{
    if(diagnostics.running && event.target instanceof Element && state.root?.contains(event.target)) { const target=event.target; queueMicrotask(()=>diagnostics.click(target, diagnosticSnapshot())); }
  },true);
  document.addEventListener("change", event=>{
    if(diagnostics.running && event.target instanceof Element && state.root?.contains(event.target)) { const target=event.target; queueMicrotask(()=>diagnostics.click(target, diagnosticSnapshot())); }
  },true);

  let spaceRows = [];
  let spaceRowsSignature = "";
  let spaceSearchTimer = null;
  let spaceRoute = "";
  const spaceArtifacts = new Map();
  function resetSpaceRows() { clearTimeout(spaceSearchTimer); spaceSearchTimer = null; spaceRows = []; spaceRowsSignature = ""; spaceArtifacts.clear(); spaceSection = "all"; spaceRoute = ""; }
  function syncSpaceRoute() {
    const search = new URLSearchParams(location.search);
    const route = search.get("category") || search.get("artifact") || search.get("tab") || "";
    if (route === spaceRoute) return;
    spaceRoute = route;
    if (!["pages", "slides", "sheets", "images", "sites", "favorites"].includes(route) || spaceSection === route) return;
    spaceSection = route; state.page = 1; state.selected.clear(); state.treeSelectedFolderId = "";
    spaceRows = []; spaceRowsSignature = "";
    if (state.root) { renderFilters(); renderTable(); }
  }
  function searchNativeSpaces(query) {
    clearTimeout(spaceSearchTimer);
    if (!isSpacesHome() || state.mode !== "library") return;
    const account = state.accountId;
    spaceSearchTimer = setTimeout(() => {
      if (state.enabled && state.mounted && isSpacesHome() && state.accountId === account && currentAccountId() === account)
        postToPage("gptlm:native-search", { query });
    }, 350);
  }
  function refreshSpaceRows() {
    if (!isSpacesHome() || !state.root || !state.enabled || state.mode !== "library") return;
    const actual = nativeSpaceSection();
    if (!["all", "favorites", "images"].includes(spaceSection) && actual !== spaceSection) return;
    const rows = readNativeSpaceRows(actual, t("untitledArtifact"));
    const signature = JSON.stringify(rows);
    if (signature === spaceRowsSignature) return;
    spaceRowsSignature = signature; spaceRows = rows;
    for (const row of rows) {
      if (row.nativeFile || row.nativeFolder) continue;
      const known = spaceArtifacts.get(row.id);
      const section = ["pages", "slides", "sheets", "sites", "whiteboards"].includes(known?.section) ? known.section : row.section;
      spaceArtifacts.set(row.id, { ...known, ...row, kind: known?.kind || row.kind, section });
    }
    renderFilters(); renderTable();
  }
  function validLibraryNodes() { return reconciledInventory(state.libraryNodes, state.lastFolderResults, libraryRootId(), state.pendingMoves).filter(providerVisibilityPredicate()); }
  function validLibraryFiles() { return validLibraryNodes().filter(item => item.kind === "file"); }
  function spaceItems() {
    const verified = validLibraryNodes();
    if (!isSpacesHome() || state.mode !== "library") return verified;
    const nodes = new Map(verified.map(item => [item.id, item]));
    const quarantined = new Set(state.libraryNodes.filter(item => !nodes.has(item.id)).map(item => item.id));
    // Existing verified file/folder metadata wins. Native DOM-only records
    // stay read-only until the existing index has verified their identities.
    for (const item of spaceArtifacts.values()) if (!nodes.has(item.id) && !quarantined.has(item.id)) nodes.set(item.id, item);
    for (const item of spaceRows) {
      if (quarantined.has(item.id)) continue;
      const prior = nodes.get(item.id);
      if (!prior) nodes.set(item.id, item);
      else if (prior.kind === "artifact" || prior.kind === "native") nodes.set(item.id, { ...prior, ...item, kind: prior.kind, section: ["pages", "slides", "sheets", "sites"].includes(prior.section) ? prior.section : item.section });
      else if (item.previewUrl && !prior.previewUrl && !state.previews.has(item.id)) nodes.set(item.id, { ...prior, previewUrl: item.previewUrl });
    }
    const loaded = new Set(spaceRows.map(item => item.id));
    return [...nodes.values()].filter(item => {
      if (spaceSection === "all") return true;
      if (spaceSection === "favorites") return item.kind === "file" && isStarred(item);
      if (spaceSection === "images") return isImageFile(item) || item.section === "images";
      if (spaceSection === "suggested") return loaded.has(item.id);
      return item.section === spaceSection || (loaded.has(item.id) && nativeSpaceSection() === spaceSection);
    });
  }
  function selectSpaceSection(section) {
    if (!SPACE_SECTIONS.includes(section) || spaceSection === section) return;
    spaceSection = section; state.page = 1; state.selected.clear(); state.treeSelectedFolderId = "";
    state.folderId = ""; state.filters.clear(); state.source = "all"; state.sourceLoading = false; state.sourceError = ""; postToPage("gptlm:source", { source: "all" });
    spaceRows = []; spaceRowsSignature = "";
    if (!["all", "favorites"].includes(section) && !selectNativeSpaceSection(section)) toast(t("spaceNativeUnavailable"), true);
    renderAll(); refreshSpaceRows();
  }
  function renderSpaceSections() {
    const nav = q("gptlm-space-sections"); if (!nav) return;
    for (const button of nav.querySelectorAll("[data-space-section]")) {
      const active = button.dataset.spaceSection === spaceSection;
      button.setAttribute("aria-pressed", String(active)); button.classList.toggle("active", active);
    }
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "gptlm:toggle") {
      const handled = isSpacesHome() || isLibraryPath() || Boolean(findProjectSurface()) || Boolean(projectIdFromLocation());
      if (handled) {
        state.enabled = !state.enabled;
        reconcileMount();
      }
      sendResponse({ handled });
    }
  });

  window.addEventListener("message", handlePageMessage);
  // React replaces Library panels during hydration and navigation. Observe its
  // changes, not our own table renders, and reconcile once per animation frame.
  let reconciliationScheduled = false;
  function scheduleReconciliation() {
    if (state.runtimeInvalidated || reconciliationScheduled) return;
    reconciliationScheduled = true;
    requestAnimationFrame(() => {
      reconciliationScheduled = false;
      reconcileMount();
      maybeScheduleProjectSnapshot();
      if (state.mode === "library") {
        if (state.nativeView) {
          syncNativeView();
          applyNativeFilters();
        }
      }
    });
  }
  const observer = new MutationObserver((records) => {
    if (records.every(({ target }) => (state.root && (target === state.root || state.root.contains(target))))) return;
    scheduleReconciliation();
  });
  observer.observe(document.documentElement, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ["aria-selected", "aria-checked", "aria-pressed", "data-gptlm-library-mode", "data-gptlm-project-active", "data-theme-account-id"]
  });
  window.addEventListener("popstate", scheduleReconciliation);
  window.addEventListener("pageshow", scheduleReconciliation);
  setInterval(() => {
    const path = location.pathname + location.search;
    if (state.lastPath !== path) {
      state.lastPath = path;
      scheduleReconciliation();
    }
  }, 500);

  void initialize();

  async function initialize() {
    const account = currentAccountId();
    if (!account || state.initializing || state.runtimeInvalidated) return;
    state.accountId = account;
    state.initializing = true;
    const result = await bg({ type: "gptlm:get-state", accountId: account });
    if (currentAccountId() !== account) {
      state.initializing = false;
      scheduleReconciliation();
      return;
    }
    if (result.ok) {
      state.libraryNodes = (result.items || []).filter((item) => !item.trashedAt).map((item) => ({ ...item, previewUrl: "" }));
      state.libraryItems = state.libraryNodes.filter((item) => item.kind === "file");
      state.items = state.libraryItems;
      state.indexMeta = result.indexMeta || null;
      // Only completed and durably cached cursor listings count as indexed.
      const savedScans = (result.folderScans || []).filter(scan=>scan && typeof scan.folderId === "string" && Array.isArray(scan.ids));
      state.lastFolderResults = new Map(savedScans.map(scan=>[scan.folderId,new Set(scan.ids)]));
      state.folderResults = new Map(savedScans.filter(scan=>!scan.invalidated).map(scan=>[scan.folderId,state.lastFolderResults.get(scan.folderId)]));
      // Pre-3.2.2 root caches may have been built from a misidentified directory.
      if (isSpacesHome() && Number(state.indexMeta?.spacesCacheVersion || 0) < 2) { state.folderResults.clear(); state.lastFolderResults.clear(); }

      state.settings = { ...state.settings, ...(result.settings || {}) };
      state.supportPrefs = { ...state.supportPrefs, ...(result.supportPrefs || {}) };
      if (state.items.length) {
        const stats = applyCacheStats();
        const storedCount = Number(result.indexMeta?.itemCount);
        const storedBytes = Number(result.indexMeta?.totalBytes);
        if (storedCount !== stats.itemCount || storedBytes !== stats.totalBytes) {
          void persistCacheStats(stats);
        }
      }
    }
    // Local stars are explicitly device-scoped until their native mutation is verified.
    try {
      if (account) {
        const saved = await chrome.storage.local.get([`gptlm:stars:${account}`, `gptlm:unstarred:${account}`]);
        state.stars = new Set(saved[`gptlm:stars:${account}`] || []);
        state.locallyUnstarred = new Set(saved[`gptlm:unstarred:${account}`] || []);
      }
    } catch {}
    state.initializing = false;
    state.initialized = true;
    for (const page of state.observedPages.splice(0)) onObservedPage(page);
    reconcileMount();
    sendPageI18n();
    postToPage("gptlm:auth-status");
    postToPage("gptlm:get-favorites");
    maybeAutoIndex();
    queueUnknownFolderScans();
  }

  function isLibraryPath() {
    return location.pathname === "/library" || location.pathname.startsWith("/library/");
  }

  function libraryTabList() {
    return libraryLayout()?.tabs || null;
  }

  function nativeAllTabActive() {
    const layout = libraryLayout();
    return layout ? activeLibraryTab(layout) === "all" : new URLSearchParams(location.search).get("tab") === "all";
  }

  function findNativeSurface() {
    return libraryLayout()?.content || null;
  }

  function openNativeAll() {
    const layout = libraryLayout();
    if (layout) activateNativeTab(layout, "all");
    else location.assign("/library?tab=all");
  }

  function openNativeFolders() {
    const layout = libraryLayout();
    if (layout) activateNativeTab(layout, "folders");
    else location.assign("/library?tab=folders");
  }

  function findProjectSurface() {
    return document.querySelector('main#main section[data-project-home-sources-surface="true"]')
      || document.querySelector('section[data-project-home-sources-surface="true"]');
  }

  function findProjectNativeControls(surface = findProjectSurface()) {
    const tabPanel = surface?.closest?.('[role="tabpanel"]');
    const root = tabPanel?.parentElement || document;
    const tabList = root.querySelector?.('[role="tablist"][id^="project-home-tabs-g-p-"]')
      || document.querySelector('[role="tablist"][id^="project-home-tabs-g-p-"]');
    const controls = tabList?.nextElementSibling;
    return controls?.querySelector?.("button") ? controls : null;
  }

  function hideProjectNativeControls() {
    if (state.mode !== "project") return;
    const controls = findProjectNativeControls() || state.nativeProjectControls;
    if (!controls || controls === state.root) return;
    state.nativeProjectControls = controls;
    controls.dataset.gptlmProjectControlsHidden = "true";
    controls.style.display = "none";
  }

  function projectIdFromSurface(surface = findProjectSurface()) {
    const tabPanel = surface?.closest?.('[role="tabpanel"]');
    const root = tabPanel?.parentElement || document;
    const tabList = root.querySelector?.('[role="tablist"][id^="project-home-tabs-g-p-"]')
      || document.querySelector('[role="tablist"][id^="project-home-tabs-g-p-"]');
    const match = String(tabList?.id || "").match(/^project-home-tabs-(g-p-[a-z0-9]+)(?:-|$)/i);
    return match?.[1] || "";
  }

  function projectIdFromLocation() {
    const canonical = document.querySelector('link[rel="canonical"]')?.href || "";
    for (const value of [canonical, location.href]) {
      try {
        const url = new URL(value, location.href);
        const match = url.pathname.match(/\/g\/(g-p-[a-z0-9]+)(?:-[^/]+)?\/project(?:\/|$)/i);
        if (match?.[1]) return match[1];
      } catch {}
    }
    return "";
  }

  function saveModeItems() {
    if (state.mode === "project") state.projectItems = state.items;
  }

  function activateMode(mode, projectId = "") {
    if (state.mode === mode && (mode !== "project" || state.projectId === projectId)) return;

    if (state.mode === "library" && mode !== "library" && state.indexing) cancelIndex();
    saveModeItems();
    state.selected.clear();
    state.treeSelectedFolderId = "";
    state.treeExpanded.clear();
    state.treeRecursiveRoots.clear();
    state.treeQueue.length = 0;
    cancelTreeJobs();
    clearTimeout(state.crawlTimer);
    state.crawlTimer = null;
    state.query = "";
    state.filters.clear();
    state.folderId = "";
    state.pendingLibraryTab = null;
    state.pendingNativeView = null;
    state.page = 1;
    state.nativeOpenRequestId = null;
    state.indexError = null;

    if (mode === "library") {
      state.mode = "library";
      state.projectId = "";
      state.items = state.libraryItems;
      // On a real Library URL the route is authoritative; React may still
      // expose aria-selected from the previous tab during initial hydration.
      state.libraryTab = "all";
      state.reconciledLibraryRoute = location.pathname + location.search;
      state.nativeView = false;
      state.projectLoading = false;
      state.projectSnapshotRequestId = null;
      state.projectSnapshotSignature = "";
      state.projectUnresolved = 0;
    } else if (mode === "project") {
      const changedProject = state.projectId !== projectId;
      state.mode = "project";
      state.projectId = projectId;
      if (changedProject) {
        state.projectItems = [];
        state.projectDeletedIds = new Set();
        state.projectSnapshotSignature = "";
        state.projectUnresolved = 0;
      }
      state.items = state.projectItems;
      clearTimeout(state.autoIndexTimer);
      state.autoIndexTimer = null;
      state.autoIndexAttempted = false;
    } else {
      state.mode = null;
      state.projectId = "";
      state.items = [];
    }
  }

  function reconcileMount() {
    const account = currentAccountId();
    if (state.accountId && state.accountId !== account) {
      if (state.indexing) postToPage("gptlm:cancel-index", {});
      if (state.deleting) postToPage("gptlm:cancel-delete", {});
      unmount();
      resetSpaceRows();
      state.accountId = "";
      state.initialized = false;
      state.authReady = false;
      state.indexing = null;
      state.deleting = null;
      state.libraryNodes = [];
      state.libraryItems = [];
      state.items = [];
      state.observedPages = [];
      state.observedWrite = Promise.resolve();
      state.indexMeta = null;
      state.stars.clear();
      state.starRevision = 0;
      state.starWrites = Promise.resolve();
      state.remoteStars.clear();
      state.remoteFavoriteIds.clear();
      state.favoritePending.clear();
      state.favoriteConfirmations.clear();
      state.favoriteCheckedAt.clear();
      state.favoriteCheckBackoff.clear();
      state.favoriteSnapshotLoaded = false;
      state.favoriteCheckInFlight = false;
      state.favoriteCheckRetryAt = 0;
      state.locallyUnstarred.clear();
      state.previews.clear();
      state.thumbnailFailures.clear();
      state.imageHydrationAttempted.clear();
      state.imageHydrationStarted = false;
      state.imageHydrationRequestId = "";
      state.imageHydrationAt = 0;
      clearTimeout(state.imageHydrationTimer);
      state.imageHydrationTimer = null;
      state.renderedView = "";
      state.renderedIds = [];
      state.folderResults.clear();
      state.lastFolderResults.clear();
      if (diagnostics.running) { diagnostics.stop(); q("gptlm-settings")?.classList.remove("gptlm-debug-active"); }
      state.crawlFailures.clear();
      state.connectedProviders.clear();
      state.crawlAttempts.clear();
      state.crawlRetryAt.clear();
      clearTimeout(state.crawlTimer);
      state.crawlTimer = null;
      cancelTreeJobs();
      state.observedCacheErrors = 0;
      state.treeExpanded.clear();
      state.treeRecursiveRoots.clear();
      state.treeSelectedFolderId = "";
      state.treeQueue.length = 0;
      state.recentFolderCreates.clear();
      state.folderSyncing = false;
      state.folderSyncRequestId = "";
      state.pendingMoves.clear();
      state.pendingFolderNames.clear();
      state.folderMutation = null;
      clearTimeout(state.autoIndexTimer);
      state.autoIndexTimer = null;
      state.autoIndexAttempted = false;
      state.selected.clear();
    }
    if (!account) return;
    if (!state.enabled) resetSpaceRows();
    if (!isSpacesHome()) { clearTimeout(spaceSearchTimer); spaceRows = []; spaceRowsSignature = ""; spaceRoute = ""; }
    if (!state.initialized && !state.initializing) void initialize();
    if (state.mounted && !state.root?.isConnected) {
      // React may remove the insertion point. Keep the *same* manager node,
      // including its live search, selection and event handlers, for reattach.
      state.root?.dispatchEvent(new Event("gptlm:cancel-file-drag"));
      state.mounted = false;
      state.nativeSurface = null;
      state.nativeHeader = null;
    }

    const projectSurface = findProjectSurface();
    const domProjectId = projectSurface ? (projectIdFromSurface(projectSurface) || projectIdFromLocation()) : "";
    // A missing tablist is a normal transient state while React swaps panels.
    // Do not unmount or reveal the native UI during that gap.
    const spaces = isSpacesHome();
    const targetMode = !spaces && projectSurface && domProjectId && !location.pathname.startsWith("/space/") ? "project" : (isLibraryPath() || spaces ? "library" : null);

    if (!state.enabled || !targetMode) {
      if (state.root || state.mounted) unmount();
      if (state.mode) activateMode(null);
      return;
    }

    if (state.mode !== targetMode || (targetMode === "project" && state.projectId !== domProjectId) || (targetMode === "library" && state.root && state.root.dataset.spacesHome !== String(spaces))) {
      unmount();
      activateMode(targetMode, domProjectId);
    }

    if (!state.mounted) mount();
    else {
      if (state.mode === "library") {
        const layout = libraryLayout();
        if (!layout) return;
        ensureLibraryPosition(layout);
        // The site can update its hidden tabs or route during source filtering.
        // Our single explorer remains authoritative; React never resets it.
        state.reconciledLibraryRoute = location.pathname + location.search;

      }
      ensureNativeHidden();
    }

    if (state.mode === "project") maybeScheduleProjectSnapshot();
    if (spaces) { syncSpaceRoute(); refreshSpaceRows(); }
  }

  function mount() {
    const layout = state.mode === "library" ? libraryLayout() : null;
    const surface = state.mode === "project" ? findProjectSurface() : layout?.content;
    // The native Project panel can retain our hidden marker after React drops
    // its sibling. The marker must never prevent the manager from reattaching.
    if (!surface) return;
    const presentation = surface.parentElement;
    if (!presentation) return;

    // Reuse a detached node instead of flashing an empty manager after each
    // React-rendered view transition.
    const root = state.root || document.createElement("section");
    if (!state.root) {
      root.id = "gptlm-root";
      root.setAttribute("aria-label", t("extName"));
      root.setAttribute("lang", UI_LOCALE);
      root.setAttribute("dir", UI_DIR);
      root.dataset.surfaceMode = state.mode || "";
      root.dataset.spacesHome = String(isSpacesHome());
      root.innerHTML = template();
    }
    presentation.insertBefore(root, surface);
    if (state.mode === "library") state.nativeHeader = layout.header;
    else state.nativeHeader = null;
    state.nativeSurface = surface;
    if (state.mode === "library") applyLibraryVisibility();
    else {
      document.documentElement.dataset.gptlmProjectActive = "true";
      if (surface.dataset.gptlmNativeHidden !== "true") surface.dataset.gptlmNativeHidden = "true";
    }
    if (state.mode === "project") hideProjectNativeControls();
    state.root = root;
    state.mounted = true;
    if (!root.dataset.gptlmBound) {
      bindUi();
      root.dataset.gptlmBound = "true";
    }
    renderAll();

    if (state.mode === "library") { maybeAutoIndex(); queueUnknownFolderScans(); }
    else refreshProjectFiles({ force: true });
  }

  function unmount() {
    state.root?.dispatchEvent(new Event("gptlm:cancel-file-drag"));
    restoreSpaceMenu(); clearTimeout(spaceSearchTimer);
    state.paginationObserver?.disconnect();
    state.renderedView = "";
    state.renderedIds = [];
    saveModeItems();
    // Native preview handoff may keep ChatGPT's hidden Library search focused on
    // the last opened file. Restore it only when returning the Library surface.
    if (state.mode === "library") postToPage("gptlm:restore-native-library-state");

    delete document.documentElement.dataset.gptlmLibraryMode;
    delete document.documentElement.dataset.gptlmProjectActive;
    if (state.nativeSurface?.isConnected) {
      state.nativeSurface.querySelectorAll(".gptlm-native-filtered").forEach((node) => node.classList.remove("gptlm-native-filtered"));
      delete state.nativeSurface.dataset.gptlmNativeHidden;
      delete state.nativeSurface.dataset.gptlmNativeContent;
    }
    if (state.nativeHeader?.isConnected) {
      delete state.nativeHeader.dataset.gptlmNativeHeaderHidden;
      delete state.nativeHeader.dataset.gptlmNativeHeader;
    }
    if (state.nativeProjectControls?.isConnected) {
      state.nativeProjectControls.style.removeProperty("display");
      delete state.nativeProjectControls.dataset.gptlmProjectControlsHidden;
    }
    if (state.supportPromptTimer) { clearTimeout(state.supportPromptTimer); state.supportPromptTimer = null; }
    if (state.projectSnapshotTimer) { clearTimeout(state.projectSnapshotTimer); state.projectSnapshotTimer = null; }
    state.supportPromptPending = false;
    for (const id of ["gptlm-selection", "gptlm-operation", "gptlm-toasts"]) {
      const popover = q(id);
      if (popover?.matches(":popover-open")) popover.hidePopover();
    }
    closeModal();
    state.root?.remove();
    state.root = null;
    state.nativeSurface = null;
    state.nativeHeader = null;
    state.nativeProjectControls = null;
    state.pendingLibraryTab = null;
    state.mounted = false;
    clearTimeout(state.autoIndexTimer);
    state.autoIndexTimer = null;
    state.autoIndexAttempted = false;
  }

  function applyLibraryVisibility() {
    const layout = libraryLayout();
    if (!layout) return;
    ensureLibraryPosition(layout);
    if (state.nativeSurface && state.nativeSurface !== layout.content) {
      delete state.nativeSurface.dataset.gptlmNativeContent;
      delete state.nativeSurface.dataset.gptlmNativeHidden;
    }
    if (state.nativeHeader && state.nativeHeader !== layout.header) {
      delete state.nativeHeader.dataset.gptlmNativeHeader;
      delete state.nativeHeader.dataset.gptlmNativeHeaderHidden;
    }
    state.nativeSurface = layout.content;
    state.nativeHeader = layout.header;
    // Persistent CSS owns visibility. React can overwrite an inline display
    // style during hydration; CSS remains active across replacement panels.
    if (!state.nativeView) layout.content.querySelectorAll(".gptlm-native-filtered").forEach((node) => node.classList.remove("gptlm-native-filtered"));
    const mode = state.nativeView ? "hybrid" : "cached";
    if (document.documentElement.dataset.gptlmLibraryMode !== mode) document.documentElement.dataset.gptlmLibraryMode = mode;
    if (layout.header.dataset.gptlmNativeHeader !== "true") layout.header.dataset.gptlmNativeHeader = "true";
    if (layout.content.dataset.gptlmNativeContent !== "true") layout.content.dataset.gptlmNativeContent = "true";
    // Old marker names were paired with mutable inline styles. They are not
    // part of the v2.4 Library visibility contract.
    if ("gptlmNativeHidden" in layout.content.dataset) {
      delete layout.content.dataset.gptlmNativeHidden;
      if (layout.content.style.display === "none") layout.content.style.removeProperty("display");
    }
    if ("gptlmNativeHeaderHidden" in layout.header.dataset) {
      delete layout.header.dataset.gptlmNativeHeaderHidden;
      if (layout.header.style.display === "none") layout.header.style.removeProperty("display");
    }
    state.root?.setAttribute("data-library-tab", state.libraryTab);
    state.root?.setAttribute("data-view", state.nativeView ? "native" : state.libraryView);
  }

  function ensureLibraryPosition(layout) {
    const root = state.root;
    if (!root || !layout.content.parentElement) return;
    // Never allow a cached view to hide an ancestor of the manager itself.
    if (root.parentElement !== layout.content.parentElement || root.nextElementSibling !== layout.content) {
      layout.content.parentElement.insertBefore(root, layout.content);
    }
  }

  function ensureNativeHidden() {
    if (state.mode === "library") { applyLibraryVisibility(); return; }
    if (document.documentElement.dataset.gptlmProjectActive !== "true") document.documentElement.dataset.gptlmProjectActive = "true";
    const current = findProjectSurface() || state.nativeSurface;
    if (current && current !== state.root) {
      state.nativeSurface = current;
      if (current.dataset.gptlmNativeHidden !== "true") current.dataset.gptlmNativeHidden = "true";
      if (current.style.display !== "none") current.style.display = "none";
    }
    hideProjectNativeControls();
  }

  function switchLibraryTab(_tab, folderId = "") {
    if (state.mode !== "library") return;
    state.folderId = folderId;
    state.page = 1;
    state.selected.clear();
    state.treeSelectedFolderId = "";
    renderAll();
    loadCurrentFolder();
  }

  function loadCurrentFolder() {
    if (state.mode !== "library" || isDeleteActive()) return;
    const folderId = state.folderId === "__root__" ? libraryRootId() : state.folderId;
    if (folderId) queueTreeFolder(folderId);
    renderFolderStatus();
  }

  function refreshFolders() {
    if (state.mode !== "library" || state.folderSyncing) return;
    const requestId = crypto.randomUUID();
    state.folderSyncRequestId = requestId;
    state.folderSyncing = true;
    renderFolderStatus();
    postToPage("gptlm:refresh-folders", { requestId });
    setTimeout(() => {
      if (!state.folderSyncing || state.folderSyncRequestId !== requestId) return;
      state.folderSyncing = false;
      state.folderSyncRequestId = "";
      renderFolderStatus();
      toast(t("folderOperationFailed"), true);
    }, 30000);
  }

  function renderFolderStatus() {
    const status = q("gptlm-folder-status-line");
    if (!status) return;
    const providerVisible = providerVisibilityPredicate();
    const allFolders = validLibraryNodes().filter((item) => item.kind === "folder" && !item.isRoot &&
      !item.trashedAt && isLibraryDirectoryId(item.id) && providerVisible(item));
    const rootId = libraryRootId();
    const ready = allFolders.filter((folder) => state.folderResults.has(folder.id)).length;
    const rootPending = Boolean(rootId && !state.folderResults.has(rootId));
    const unfinished = ready < allFolders.length || rootPending;
    const checking = Boolean(state.treeJobs.size || state.treeQueue.length || state.crawlTimer);
    const trouble = allFolders.some((folder) => state.crawlFailures.has(folder.id)) ||
      Boolean(rootId && state.crawlFailures.has(rootId));
    // This is a progress hint for people, not the crawler's diagnostic log.
    // Keep technical IDs, pagination and cache bookkeeping out of the UI.
    let message = "";
    if (trouble) message = `${t("folderOperationFailed")} ${t("retrySyncButton")}`;
    else if (state.folderSyncing || state.indexing || checking) message = allFolders.length
      ? `${t("folderChecking")} ${formatNumber(ready)}/${formatNumber(allFolders.length)}` : t("folderChecking");
    else if (unfinished) message = t("folderNotChecked");
    else if (allFolders.length || rootId) message = t("folderAllReady");
    // Main Library progress owns the status during an entire-library refresh.
    status.textContent = state.indexing ? "" : message;
    status.hidden = !status.textContent || message === t("folderAllReady");
  }

  function setLibraryNativeView(view) {
    if (state.mode !== "library" || !["grid", "list"].includes(view)) return;
    state.libraryView = view;
    state.nativeView = false;
    state.pendingNativeView = null;
    renderTable();
    renderViewControls();
    applyLibraryVisibility();
  }

  function syncNativeView() { /* The unified explorer owns its view. */ }

  function projectRowNameFromDom(row) {
    const preferred = row?.querySelector?.('.truncate.font-semibold[aria-label]');
    const preferredLabel = String(preferred?.getAttribute?.("aria-label") || "").trim();
    if (preferredLabel) return preferredLabel;
    for (const element of row?.querySelectorAll?.("[aria-label]") || []) {
      if (element.closest?.('button[aria-haspopup="menu"]')) continue;
      const label = String(element.getAttribute?.("aria-label") || "").trim();
      if (label) return label;
    }
    return "";
  }

  function projectSurfaceSignature() {
    const surface = findProjectSurface() || state.nativeSurface;
    if (!surface) return null;
    const rows = [...surface.querySelectorAll("div")].filter((element) => element.classList?.contains("group/file-row"));
    return rows.map((row, index) => `${index}:${projectRowNameFromDom(row)}`).join("|");
  }

  function maybeScheduleProjectSnapshot() {
    if (state.mode !== "project" || !state.mounted) return;
    const signature = projectSurfaceSignature();
    if (signature === null || signature === state.projectSnapshotSignature || state.projectSnapshotTimer) return;
    state.projectSnapshotTimer = setTimeout(() => {
      state.projectSnapshotTimer = null;
      if (state.mode !== "project" || !state.mounted) return;
      refreshProjectFiles({ force: false });
    }, 180);
  }

  function refreshProjectFiles({ force = false } = {}) {
    if (state.mode !== "project" || !state.projectId) return;
    const signature = projectSurfaceSignature();
    if (signature === null || (!force && signature === state.projectSnapshotSignature)) return;

    const requestId = crypto.randomUUID();
    state.projectSnapshotRequestId = requestId;
    state.projectLoading = true;
    renderProjectStatus();
    postToPage("gptlm:project-snapshot", {
      requestId,
      projectId: state.projectId
    });
  }

  function template() {
    const projectMode = state.mode === "project";
    const spaces = !projectMode && isSpacesHome();
    const overview = projectMode ? `
        <div class="gptlm-overview">
          <div class="gptlm-overview-left">
            <div class="gptlm-overview-title"><span id="gptlm-project-dot" class="gptlm-dot"></span><span id="gptlm-project-title">${t("projectFilesLoading")}</span></div>
            <div id="gptlm-project-meta" class="gptlm-overview-meta">${t("projectFilesNoCache")}</div>
          </div>
          <div class="gptlm-overview-actions">
            <button id="gptlm-support" class="gptlm-btn gptlm-support-btn" type="button">${icon("heart")}${t("supportButton")}</button>
            <button id="gptlm-refresh-project" class="gptlm-btn gptlm-primary" type="button">${t("refreshButton")}</button>
          </div>
        </div>` : `
        <div class="gptlm-overview">
          <div class="gptlm-overview-left">
            <div class="gptlm-overview-title"><span id="gptlm-index-dot" class="gptlm-dot"></span><span id="gptlm-index-title">${t("noIndexYet")}</span></div>
            <div id="gptlm-index-meta" class="gptlm-overview-meta">${t("indexOnceBrowseLocally")}</div>
            <div id="gptlm-index-progress" class="gptlm-progress-track" hidden><div id="gptlm-index-fill" class="gptlm-progress-fill"></div></div>
          </div>
          <div class="gptlm-overview-actions">
            <button id="gptlm-clear-index" class="gptlm-btn" type="button" title="${escapeAttr(t("clearIndexHint"))}">${t("clearIndexButton")}</button>
            
            <button id="gptlm-support" class="gptlm-btn gptlm-support-btn" type="button">${icon("heart")}${t("supportButton")}</button>
            <button id="gptlm-index" class="gptlm-btn gptlm-primary" type="button">${t("indexLibraryButton")}</button>
          </div>
        </div>`;

    return `
      <div class="gptlm-shell">
        <header class="gptlm-header">
          <div>
            <div class="gptlm-title-row"><h1 class="gptlm-title">${t(projectMode ? "projectFilesTitle" : spaces ? "extName" : "libraryTitle")}</h1>${spaces ? "" : `<span class="gptlm-brand">${t("extName")}</span>`}</div>
            ${spaces ? "" : `<div class="gptlm-subtitle" id="gptlm-subtitle">${t(projectMode ? "projectFilesSubtitle" : "indexedLibrarySubtitle")}</div>`}
          </div>
          <div class="gptlm-header-actions">
            <label class="gptlm-search">
              ${icon("search")}
              <input id="gptlm-search" type="search" placeholder="${escapeAttr(t(projectMode ? "searchProjectFiles" : spaces ? "spaceSearch" : "searchIndexedFiles"))}" autocomplete="off" />
              <button id="gptlm-search-clear" class="gptlm-btn gptlm-search-clear" type="button" aria-label="${escapeAttr(t("clearSearch"))}">×</button>
            </label>
            <button id="gptlm-new" class="gptlm-btn" type="button">${icon("plus")}${t("newButton")}</button>
            <button id="gptlm-settings" class="gptlm-btn gptlm-icon" type="button" aria-label="${escapeAttr(t("settingsTitle"))}">${icon("settings")}</button>
          </div>
        </header>

        ${spaces ? `<nav id="gptlm-space-sections" class="gptlm-filters gptlm-space-sections" aria-label="${escapeAttr(t("spaceSections"))}">${SPACE_SECTIONS.map(section => `<button type="button" class="gptlm-filter" data-space-section="${section}" aria-pressed="${section === spaceSection}">${escapeHtml(t(`spaceSection${section[0].toUpperCase()}${section.slice(1)}`))}</button>`).join("")}</nav>` : ""}
        ${projectMode ? "" : `<div id="gptlm-source-options" class="gptlm-source-options" role="group" aria-label="${escapeAttr(t("sourceLabel"))}">
          <button type="button" data-source="all" aria-pressed="true">${t("filterAll")}</button>
          <button type="button" data-source="uploaded" aria-pressed="false">${t("sourceUploaded")}</button>
          <button type="button" data-source="generated" aria-pressed="false">${t("sourceGenerated")}</button>
        </div>
        <p id="gptlm-source-status" class="gptlm-folder-status" role="status" hidden></p>
        <div class="gptlm-toolbar" id="gptlm-toolbar">
          <div class="gptlm-view-controls" aria-label="${escapeAttr(t("viewOptions"))}">
            <label class="gptlm-sort-label" for="gptlm-sort">${t("sortBy")}</label>
            <select id="gptlm-sort" aria-label="${escapeAttr(t("sortBy"))}">
              <option value="modified">${t("columnModified")}</option>
              <option value="name">${t("columnName")}</option>
              <option value="extension">${t("columnType")}</option>
              <option value="sizeBytes">${t("columnSize")}</option>
            </select>
            <button id="gptlm-sort-direction" class="gptlm-btn gptlm-icon" type="button" title="${escapeAttr(t("sortDirection"))}" aria-label="${escapeAttr(t("sortDirection"))}">↓</button>
            <button id="gptlm-list" class="gptlm-btn gptlm-icon" type="button" aria-label="${escapeAttr(t("listView"))}" title="${escapeAttr(t("listView"))}">${icon("list")}</button>
            <button id="gptlm-grid" class="gptlm-btn gptlm-icon" type="button" aria-label="${escapeAttr(t("gridView"))}" title="${escapeAttr(t("gridView"))}">${icon("grid")}</button>
          </div>
        </div>`}
        <div id="gptlm-new-menu" class="gptlm-new-menu" hidden>
          ${spaces ? `<button id="gptlm-create-artifact" type="button">${t("spaceCreateArtifact")}</button>` : ""}
          <button id="gptlm-upload" type="button">${t("uploadFiles")}</button>
          <button id="gptlm-create-folder" type="button">${t("newFolder")}</button>
        </div>

        <div id="gptlm-operation" class="gptlm-operation" popover="manual" hidden>
          <div class="gptlm-operation-head">
            <div><div id="gptlm-operation-title" class="gptlm-operation-title"></div><div id="gptlm-operation-meta" class="gptlm-operation-meta"></div></div>
            <div class="gptlm-operation-actions"><button id="gptlm-operation-view" class="gptlm-btn" type="button">${t("viewButton")}</button><button id="gptlm-operation-close" class="gptlm-close" type="button" aria-label="${escapeAttr(t("closeButton"))}">×</button></div>
          </div>
          <div class="gptlm-progress-track"><div id="gptlm-operation-fill" class="gptlm-progress-fill"></div></div>
        </div>

        ${overview}

        ${projectMode ? "" : `<div class="gptlm-folder-bar"><label for="gptlm-folder">${t("folderFilterLabel")}</label><select id="gptlm-folder" class="gptlm-folder-select"></select><button id="gptlm-folder-up" class="gptlm-btn" type="button" hidden>${t("parentFolder")}</button><button id="gptlm-folder-create" class="gptlm-btn" type="button">${t("newFolder")}</button><button id="gptlm-show-folders" class="gptlm-btn" type="button" aria-pressed="true">${t("hideFolders")}</button></div><p id="gptlm-folder-status-line" class="gptlm-folder-status" role="status" hidden></p>`}
        <nav id="gptlm-filters" class="gptlm-filters${projectMode ? " gptlm-project-filters" : ""}" aria-label="${escapeAttr(t("fileTypeFilters"))}"></nav>

        ${spaces ? `<p class="gptlm-space-note" id="gptlm-space-note">${t("spaceScopeNote")}</p>` : ""}
        <div class="gptlm-table-card">
          <div id="gptlm-grid-header" class="gptlm-grid-header" hidden>
            <label id="gptlm-grid-select" class="gptlm-grid-select" title="${escapeAttr(t("selectVisibleFiles"))}"><input id="gptlm-select-page" type="checkbox" aria-label="${escapeAttr(t("selectVisibleFiles"))}" /><span>${t("selectVisibleFiles")}</span></label>
          </div>
          <div id="gptlm-card-grid" class="gptlm-card-grid" hidden></div>
          <table class="gptlm-table">
            <thead><tr>
              <th class="gptlm-check"><label class="gptlm-select-label" title="${escapeAttr(t("selectVisibleFiles"))}"><input id="gptlm-select-all" type="checkbox" aria-label="${escapeAttr(t("selectVisibleFiles"))}" /></label></th>
              <th class="gptlm-name-col"><button data-sort="name" type="button">${t("columnName")} <span data-sort-mark="name"></span></button></th>
              <th class="gptlm-type-col"><button data-sort="extension" type="button">${t("columnType")} <span data-sort-mark="extension"></span></button></th>
              <th class="gptlm-modified-col"><button data-sort="modified" type="button">${t("columnModified")} <span data-sort-mark="modified"></span></button></th>
              ${projectMode ? "" : `<th class="gptlm-size-col"><button data-sort="sizeBytes" type="button">${t("columnSize")} <span data-sort-mark="sizeBytes"></span></button></th>`}
            </tr></thead>
            <tbody id="gptlm-tbody"></tbody>
          </table>
          <div id="gptlm-empty" class="gptlm-empty" hidden></div>
        </div>
        <div id="gptlm-pager" class="gptlm-pager"></div>
      </div>

      <div id="gptlm-selection" class="gptlm-selection" popover="manual" hidden>
        <div class="gptlm-selection-copy"><strong id="gptlm-selection-title"></strong><span id="gptlm-selection-meta"></span></div>
        <div class="gptlm-selection-actions"><button id="gptlm-tree-expand-recursive" class="gptlm-btn gptlm-tree-batch" type="button" hidden>${t("expandRecursive")}</button><button id="gptlm-tree-collapse-recursive" class="gptlm-btn gptlm-tree-batch" type="button" hidden>${t("collapseRecursive")}</button><button id="gptlm-selected-folder-actions" class="gptlm-btn" type="button" hidden>${t("fileActions")}</button><button id="gptlm-move-selected" class="gptlm-btn" type="button" ${projectMode ? "hidden" : ""}>${t("moveToFolder")}</button><button id="gptlm-selection-clear" class="gptlm-btn" type="button">${t("clearSelectionButton")}</button><button id="gptlm-delete" class="gptlm-btn gptlm-danger" type="button">${t("deleteButton")}</button></div>
      </div>

      <dialog id="gptlm-modal-backdrop" class="gptlm-modal-backdrop" hidden><div id="gptlm-modal" class="gptlm-modal"></div></dialog>
      <div id="gptlm-toasts" class="gptlm-toast-stack" popover="manual"></div>
    `;
  }

  function bindUi() {
    q("gptlm-settings")?.classList.toggle("gptlm-debug-active",diagnostics.running);
    const $ = (id) => state.root.querySelector(`#${id}`);
    $("gptlm-search").addEventListener("input", (event) => {
      state.query = event.target.value.trim().toLowerCase();
      state.page = 1;
      if (state.mode === "library" && state.nativeView) {
        postToPage("gptlm:native-search", { query: event.target.value.trim() });
        applyNativeFilters();
      } else { renderTable(); if (isSpacesHome()) searchNativeSpaces(event.target.value.trim()); }
    });
    $("gptlm-search-clear").addEventListener("click", () => {
      $("gptlm-search").value = ""; state.query = ""; state.page = 1;
      if (state.mode === "library" && state.nativeView) postToPage("gptlm:native-search", { query: "" });
      else { renderTable(); if (isSpacesHome()) searchNativeSpaces(""); }
    });
    $("gptlm-new").addEventListener("click", () => {
      if (state.mode === "project") return triggerUpload();
      $("gptlm-new-menu").hidden = !$("gptlm-new-menu").hidden;
    });
    $("gptlm-create-artifact")?.addEventListener("click", () => { $("gptlm-new-menu").hidden = true; if (!openNativeSpaceCreate($("gptlm-new"))) toast(t("spaceNativeUnavailable"), true); });
    state.root.querySelectorAll("[data-space-section]").forEach(button => button.addEventListener("click", () => selectSpaceSection(button.dataset.spaceSection)));
    $("gptlm-upload")?.addEventListener("click", () => { $("gptlm-new-menu").hidden = true; triggerUpload(); });
    $("gptlm-create-folder")?.addEventListener("click", () => { $("gptlm-new-menu").hidden = true; openFolderCreateDialog(); });
    $("gptlm-folder-create")?.addEventListener("click", () => openFolderCreateDialog());
    $("gptlm-move-selected")?.addEventListener("click", () => openMoveDialog(selectedItems()));
    $("gptlm-show-folders")?.addEventListener("click", () => { state.showFolders = !state.showFolders; renderFolders(); renderTable(); });
    state.root.querySelectorAll("[data-source]").forEach((button) => button.addEventListener("click", () => {
      const source = button.dataset.source;
      if (!["all", "uploaded", "generated"].includes(source)) return;
      state.source = source; state.page = 1;
      state.sourceLoading = source !== "all"; state.sourceError = ""; state.sourcePages = 0; state.sourceComplete = false;
      renderSourceControls(); renderTable();
      // Ask the native page for this source; observed responses provide the
      // authoritative file memberships, rather than filename heuristics.
      postToPage("gptlm:source", { source });
    }));
    $("gptlm-grid")?.addEventListener("click", () => setLibraryNativeView("grid"));
    $("gptlm-list")?.addEventListener("click", () => setLibraryNativeView("list"));
    $("gptlm-sort")?.addEventListener("change", (event) => {
      if (state.sortKey === event.target.value) { renderTable(); return; }
      state.sortKey = event.target.value;
      state.sortDir = state.sortKey === "name" || state.sortKey === "extension" ? "asc" : "desc";
      applySortToView();
    });
    $("gptlm-sort-direction")?.addEventListener("click", () => {
      state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
      applySortToView();
    });
    $("gptlm-select-page")?.addEventListener("change", toggleSelectVisible);
    $("gptlm-selected-folder-actions")?.addEventListener("click", event => {
      const folder = state.libraryNodes.find(item => item.kind === "folder" && !item.isRoot && item.id === state.treeSelectedFolderId);
      if (folder) openLibraryActionMenu(folder, event.currentTarget);
    });
    $("gptlm-tree-expand-recursive")?.addEventListener("click", () => setTreeRecursive(true));
    $("gptlm-tree-collapse-recursive")?.addEventListener("click", () => setTreeRecursive(false));
    $("gptlm-folder-up")?.addEventListener("click", () => {
      const folder = state.libraryNodes.find((item) => item.id === state.folderId && item.kind === "folder");
      state.folderId = state.libraryNodes.some((item) => item.kind === "folder" && !item.isRoot && item.id === folder?.parentDirectoryId)
        ? folder.parentDirectoryId : "__root__";
      state.page = 1;
      state.treeSelectedFolderId = "";
      renderAll();
      loadCurrentFolder();
    });
    $("gptlm-folder")?.addEventListener("change", (event) => {
      state.folderId = event.target.value;
      state.page = 1;
      state.treeSelectedFolderId = "";
      if (state.mode === "library") applyLibraryVisibility();
      renderAll();
      loadCurrentFolder();
    });
    $("gptlm-settings").addEventListener("click", openSettings);
    $("gptlm-index")?.addEventListener("click", () => {
      if (state.indexing) return cancelIndex();
      if (isSpacesHome()) { spaceArtifacts.clear(); spaceRowsSignature = ""; refreshSpaceRows(); }
      startIndex({ mode: "full", automatic: false });
    });
    $("gptlm-refresh-project")?.addEventListener("click", () => refreshProjectFiles({ force: true }));
    $("gptlm-support")?.addEventListener("click", () => openSupportModal({ automatic: false }));
    $("gptlm-clear-index")?.addEventListener("click", clearIndex);
    $("gptlm-select-all").addEventListener("change", toggleSelectVisible);
    $("gptlm-selection-clear").addEventListener("click", clearSelection);
    $("gptlm-delete").addEventListener("click", openDeleteReview);
    $("gptlm-operation-view").addEventListener("click", () => state.deleting ? openDeleteProgress() : null);
    $("gptlm-operation-close").addEventListener("click", () => {
      state.dismissedOperationId = state.deleting?.requestId || "";
      renderOperationStrip();
    });
    $("gptlm-modal-backdrop").addEventListener("cancel", (event) => {
      event.preventDefault();
      closeModal();
    });
    state.root.querySelectorAll("[data-sort]").forEach((button) => button.addEventListener("click", () => setSort(button.dataset.sort)));
    bindFileDragAndDrop(state.root);
    renderViewControls();
  }

  function handlePageMessage(event) {
    if (state.runtimeInvalidated || event.source !== window) return;
    const message = event.data;
    if (!message || message.source !== PAGE_SOURCE) return;
    if (message.accountId && state.accountId && message.accountId !== state.accountId) return;
    const payload = message.payload || {};
    if (diagnostics.running) {
      const type=String(message.type||"").replace(/^gptlm:/,"");
      const completed=payload.completed||{};
      diagnostics.record(type==="diagnostic-network"?"network":type==="diagnostic-network-detail"?"network-detail":"in:"+type,{
        ...payload, ...completed, outcome:completed.status, httpStatus:completed.httpStatus ?? payload.httpStatus,
        streamEvent: type==="delete-stream"&&payload.event?(["file.deletion.completed","file.deletion.soft_delete.completed","file.deletion.soft_delete.started"].includes(payload.event)?payload.event:"other"):undefined,
        count:Array.isArray(payload.items)?payload.items.length:Array.isArray(payload.ids)?payload.ids.length:payload.count,
        metadataMissing: completed.attempts===0 && completed.status==="failed"?1:undefined
      });
    }
    if(message.type === "gptlm:diagnostic-network" || message.type === "gptlm:diagnostic-network-detail" || message.type === "gptlm:diagnostic-context") return;
    if (message.type === "gptlm:space-artifacts") {
      if (!state.accountId || message.accountId !== state.accountId || state.accountId !== currentAccountId()) return;
      let changed = false;
      for (const item of payload.items || []) {
        if (item.kind !== "artifact" || !item.id) continue;
        const previous = spaceArtifacts.get(item.id);
        const next = { ...previous, ...item, name: item.name || t("untitledArtifact"), nativeHref: item.nativeHref || previous?.nativeHref || "",
          section: item.section === "artifacts" && previous?.section ? previous.section : item.section };
        if (JSON.stringify(previous) !== JSON.stringify(next)) { spaceArtifacts.set(item.id, next); changed = true; }
      }
      if (changed && state.root && isSpacesHome() && state.mode === "library") { renderFilters(); renderTable(); }
      return;
    }

    if (message.type === "gptlm:auth-ready" || message.type === "gptlm:auth-status") {
      const wasReady = state.authReady;
      state.authReady = message.type === "gptlm:auth-ready" || Boolean(payload.ready);
      if (message.type === "gptlm:auth-status") state.projectAuthReady = Boolean(payload.projectReady);
      if (state.authReady) {
        queueUnknownFolderScans();
        queueNextTreeFolder();
        maybeAutoIndex();
        if (!wasReady) {
          postToPage("gptlm:get-favorites");
          if (state.source !== "all") { state.sourceLoading = true; state.sourceError = ""; postToPage("gptlm:source", { source: state.source }); renderSourceControls(); }
          renderTable();
        }
        maybeHydrateVisibleImages();
      }
      return;
    }
    if (message.type === "gptlm:provider-connections") {
      const providers = payload.providers || {};
      if (Object.hasOwn(providers, "google_drive")) {
        if (providers.google_drive === true) state.connectedProviders.add("google_drive");
        else {
          state.connectedProviders.delete("google_drive");
          const hiddenIds = new Set(state.libraryNodes.filter((item) => !folderDisplayable(item)).map((item) => item.id));
          state.treeQueue = state.treeQueue.filter((id) => !hiddenIds.has(id));
        }
        if (state.mode === "library") {
          if (state.folderId && state.folderId !== "__root__" &&
              !state.libraryNodes.some((item) => item.id === state.folderId && folderDisplayable(item)))
            state.folderId = "";
          renderFolders(); renderTable(); queueUnknownFolderScans();
        }
      }
      return;
    }
    if (message.type === "gptlm:project-auth-ready") {
      state.projectAuthReady = true;
      return;
    }
    if (message.type === "gptlm:project-snapshot") {
      onProjectSnapshot(payload);
      return;
    }
    if (message.type === "gptlm:project-snapshot-error") {
      if (payload.requestId !== state.projectSnapshotRequestId) return;
      state.projectLoading = false;
      state.projectSnapshotRequestId = null;
      renderProjectStatus();
      if (payload.error) toast(userError(payload.error, "projectAccessLoading"), true);
      return;
    }
    if (message.type === "gptlm:favorites-snapshot") {
      const ids = new Set((payload.ids || []).filter((id) => typeof id === "string"));
      const nextFavoriteIds = new Map();
      for (const item of payload.entries || []) {
        if (ids.has(item?.id) && typeof item?.favoriteId === "string" && item.favoriteId)
          nextFavoriteIds.set(item.id, item.favoriteId);
      }
      // An older read may finish after a native write. Retain that write's
      // outcome while a new server listing catches up.
      for (const [id, confirmation] of state.favoriteConfirmations) {
        if (Date.now() >= confirmation.until) { state.favoriteConfirmations.delete(id); continue; }
        if (confirmation.favorite) {
          ids.add(id);
          if (confirmation.favoriteId) nextFavoriteIds.set(id, confirmation.favoriteId);
        } else {
          ids.delete(id);
          nextFavoriteIds.delete(id);
        }
      }
      for (const id of state.favoritePending.keys()) {
        if (state.remoteStars.has(id)) {
          ids.add(id);
          if (state.remoteFavoriteIds.has(id)) nextFavoriteIds.set(id, state.remoteFavoriteIds.get(id));
        } else { ids.delete(id); nextFavoriteIds.delete(id); }
      }
      state.remoteStars = ids;
      state.remoteFavoriteIds = nextFavoriteIds;
      state.favoriteSnapshotLoaded = true;
      if (state.mode === "library") renderTable();
      return;
    }
    if (message.type === "gptlm:favorites-error") {
      console.info("[GPT Space Manager] Favorites sync unavailable:", payload.error || "Unknown error");
      return;
    }
    if (message.type === "gptlm:source-complete") {
      if (payload.source === state.source) {
        state.sourceLoading = false; state.sourcePages = payload.pages || 0;
        state.sourceComplete = payload.complete === true;
        renderSourceControls(); renderViewControls(); renderTable();
      }
      return;
    }
    if (message.type === "gptlm:source-error") {
      if (payload.source === state.source) {
        state.sourceLoading = false; state.sourceError = payload.error || t("spaceNativeUnavailable");
        renderSourceControls(); renderViewControls(); renderTable();
      }
      return;
    }
    if (message.type === "gptlm:observed-favorites") {
      for (const entry of payload.items || []) {
        if (typeof entry.id !== "string" || state.favoritePending.has(entry.id)) continue;
        const confirmation = state.favoriteConfirmations.get(entry.id);
        if (confirmation && Date.now() < confirmation.until && confirmation.favorite !== Boolean(entry.favorite)) continue;
        if (entry.favorite) {
          if (typeof entry.favoriteId !== "string" || !entry.favoriteId) continue;
          state.remoteStars.add(entry.id);
          state.remoteFavoriteIds.set(entry.id, entry.favoriteId);
        } else {
          state.remoteStars.delete(entry.id);
          state.remoteFavoriteIds.delete(entry.id);
        }
        state.favoriteCheckedAt.set(entry.id, Date.now());
        state.favoriteCheckBackoff.delete(entry.id);
      }
      if (Array.isArray(payload.checkedIds)) {
        state.favoriteCheckInFlight = false;
        // Keep one unavailable file from delaying checks for other visible files.
        for (const id of payload.checkedIds) {
          if (!state.favoriteCheckedAt.has(id)) state.favoriteCheckBackoff.set(id, Date.now() + 30_000);
        }
      }
      if (state.mode === "library") renderTable();
      return;
    }
    if (message.type === "gptlm:favorites-check-error") {
      state.favoriteCheckInFlight = false;
      state.favoriteCheckRetryAt = Date.now() + 30_000;
      return;
    }
    if (message.type === "gptlm:favorite-changed") {
      const pending = state.favoritePending.get(payload.id);
      if (payload.requestId && pending?.requestId !== payload.requestId) return;
      if (!payload.requestId && pending) return;
      if (pending) state.favoritePending.delete(payload.id);
      if (payload.favorite) {
        state.remoteStars.add(payload.id);
        if (payload.favoriteId) state.remoteFavoriteIds.set(payload.id, payload.favoriteId);
      } else {
        state.remoteStars.delete(payload.id);
        state.remoteFavoriteIds.delete(payload.id);
      }
      state.favoriteConfirmations.set(payload.id, { favorite: Boolean(payload.favorite),
        favoriteId: payload.favoriteId || "", until: Date.now() + 15_000 });
      state.favoriteCheckedAt.set(payload.id, Date.now());
      state.stars.delete(payload.id);
      state.locallyUnstarred.delete(payload.id);
      persistStarOverrides();
      if (state.mode === "library") renderTable();
      return;
    }
    if (message.type === "gptlm:favorite-error") {
      const pending = state.favoritePending.get(payload.id);
      if (!pending || pending.requestId !== payload.requestId) return;
      state.favoritePending.delete(payload.id);
      if (state.mode === "library") renderTable();
      toast(userError(payload.error, "favoriteUpdateFailed"), true);
      return;
    }
    if (message.type === "gptlm:image-preview-page") {
      if (payload.requestId !== state.imageHydrationRequestId) return;
      for (const item of payload.items || []) {
        if (typeof item?.id !== "string" || !safeThumbnailUrl(item.url)) continue;
        state.previews.set(item.id, item.url);
        state.thumbnailFailures.delete(item.id);
        setRenderedThumbnail(item.id, item.url);
      }
      return;
    }
    if (message.type === "gptlm:image-preview-complete" || message.type === "gptlm:image-preview-error") {
      if (payload.requestId !== state.imageHydrationRequestId) return;
      state.imageHydrationAt = Date.now();
      state.imageHydrationRequestId = "";
      if (message.type === "gptlm:image-preview-error")
        console.warn("[GPT Space Manager] Image preview refresh:", payload.error || "unavailable");
      // The native /nodes listing already hydrates signed thumbnails. Avoid
      // a burst of per-file lookups that returned null in the user's capture.
      // Another batch or a List/Grid switch may have arrived while this
      // request was in flight. Pick up newly visible missing IDs now.
      maybeHydrateVisibleImages();
      return;
    }
    if (message.type === "gptlm:index-retry" && state.treeJobs.has(payload.requestId)) {
      armTreeWatchdog(state.treeJobs.get(payload.requestId));
      return;
    }
    if (message.type === "gptlm:folder-page" && state.treeJobs.has(payload.requestId)) {
      armTreeWatchdog(state.treeJobs.get(payload.requestId)); // A large folder may take many cursor pages.
      onObservedPage({ items: payload.items || [] });
      expandKnownRecursiveChildren();
      return;
    }
    if (message.type === "gptlm:folder-loaded" && state.treeJobs.has(payload.requestId)) {
      void finishTreeScan(payload);
      return;
    }
    if (message.type === "gptlm:folder-load-error" && state.treeJobs.has(payload.requestId)) {
      // Never mark an interrupted/partial cursor walk as empty or complete.
      failTreeScan(state.treeJobs.get(payload.requestId), payload.error || "Folder listing incomplete.");
      return;
    }
    if (message.type === "gptlm:folders-refreshed" || message.type === "gptlm:folder-sync-error") {
      if (payload.requestId && payload.requestId !== state.folderSyncRequestId) return;
      state.folderSyncing = false;
      state.folderSyncRequestId = "";
      renderAll();
      if (message.type === "gptlm:folder-sync-error" && payload.error) toast(userError(payload.error, "folderOperationFailed"), true);
      return;
    }
    if (message.type === "gptlm:folder-delete-error") {
      if (payload.requestId && state.folderMutation?.requestId !== payload.requestId) return;
      if (state.folderMutation?.kind === "delete") state.folderMutation = null;
      const submit = q("gptlm-confirm-folder-delete");
      if (submit) submit.disabled = false;
      const status = q("gptlm-folder-status");
      const failure = userError(payload.error, "deleteFailed");
      if (status) status.textContent = failure;
      toast(failure, true);
      return;
    }
    if (message.type === "gptlm:folder-deleted") {
      const id = payload.id;
      if (state.folderMutation?.kind === "delete" &&
        (state.folderMutation.requestId === payload.requestId || (!payload.requestId && state.folderMutation.id === id))) {
        state.folderMutation = null;
        closeModal();
      }
      if (!id || !state.libraryNodes.some((item) => item.id === id && item.kind === "folder")) return;
      // The native delete response does not establish whether descendants
      // were deleted or reparented. Invalidate the whole cached subtree rather
      // than misrepresenting orphaned children as files in Library root.
      const removedFolder = state.libraryNodes.find((item) => item.id === id);
      const removed = new Set([id]);
      let added;
      do {
        added = false;
        for (const item of state.libraryNodes) {
          if (!removed.has(item.id) && removed.has(item.parentDirectoryId)) {
            removed.add(item.id); added = true;
          }
        }
      } while (added);
      state.deletedLibraryIds.add(id);
      state.libraryNodes = state.libraryNodes.filter((item) => !removed.has(item.id));
      for (const childId of removed) {
        state.treeExpanded.delete(childId);
        state.treeRecursiveRoots.delete(childId);
        if (state.treeSelectedFolderId === childId) state.treeSelectedFolderId = "";
        state.folderResults.delete(childId);
        state.lastFolderResults.delete(childId);
        state.recentFolderCreates.delete(childId);
        state.pendingMoves.delete(childId);
        state.pendingFolderNames.delete(childId);
        state.selected.delete(childId);
      }
      for (const group of state.lastFolderResults.values()) {
        for (const childId of removed) group.delete(childId);
      }
      if (state.indexing) {
        for (const childId of removed) {
          updateSyncStats(state.indexing, state.indexing.cache.get(childId), null);
          state.indexing.cache.delete(childId);
          state.indexing.seenIds.delete(childId);
        }
      }
      state.libraryItems = state.libraryNodes.filter((item) => item.kind === "file");
      state.items = state.libraryItems;
      if (removed.has(state.folderId)) state.folderId = "";
      void invalidateScans([removedFolder?.parentDirectoryId, ...removed]);
      state.treeQueue = state.treeQueue.filter((folderId) => !removed.has(folderId));
      const accountId = state.accountId;
      state.observedWrite = state.observedWrite.then(() => bg({ type: "gptlm:delete-cache", ids: [...removed], accountId }))
        .catch((error) => console.warn("[GPT Space Manager] Folder delete cache:", error));
      renderAll();
      refreshFolders();
      return;
    }
    if (message.type === "gptlm:folder-created") onFolderCreated(payload);
    else if (message.type === "gptlm:folder-updated") onFolderUpdated(payload);
    else if (message.type === "gptlm:folder-error") onFolderMutationError(payload);
    else if (message.type === "gptlm:project-upload-error") toast(userError(payload.error, "projectUploadControlNotFound"), true);
    else if (message.type === "gptlm:project-attachment-confirmed") {
      if (state.mode === "project" && payload.projectId === state.projectId) {
        setTimeout(() => refreshProjectFiles({ force: true }), 250);
      }
    }
    else if (message.type === "gptlm:file-moved") onLibraryFileMoved(payload);
    else if (message.type === "gptlm:move-progress") onMoveProgress(payload);
    else if (message.type === "gptlm:move-complete") onMoveComplete(payload);
    else if (message.type === "gptlm:move-error") onFolderMutationError(payload);
    else if (message.type === "gptlm:observed-page") onObservedPage(payload);
    else if (message.type === "gptlm:index-progress") onIndexProgress(payload);
    else if (message.type === "gptlm:index-retry") onIndexRetry(payload);
    else if (message.type === "gptlm:index-complete") void onIndexComplete(payload).catch(error => onIndexError({ requestId: payload.requestId, error: error?.message || String(error) }));
    else if (message.type === "gptlm:index-cancelled") onIndexCancelled(payload);
    else if (message.type === "gptlm:index-error") onIndexError(payload);
    else if (message.type === "gptlm:delete-stream") onDeleteStream(payload);
    else if (message.type === "gptlm:delete-progress") onDeleteProgress(payload);
    else if (message.type === "gptlm:delete-complete") onDeleteComplete(payload);
    else if (message.type === "gptlm:delete-error") onDeleteError(payload);
    else if (message.type === "gptlm:native-file-opened" || message.type === "gptlm:project-file-opened") {
      if (payload.requestId === state.nativeOpenRequestId) state.nativeOpenRequestId = null;
    } else if (message.type === "gptlm:native-file-open-error" || message.type === "gptlm:project-file-open-error") {
      if (payload.requestId !== state.nativeOpenRequestId) return;
      state.nativeOpenRequestId = null;
      console.warn("[GPT Space Manager] Native file handoff failed:", payload.error || "Unknown error");
      toast(t("previewUnavailable"), true);
    }
  }

  function onProjectSnapshot(payload) {
    if (state.mode !== "project" || payload.requestId !== state.projectSnapshotRequestId) return;
    if (payload.projectId && payload.projectId !== state.projectId) return;

    const incoming = Array.isArray(payload.items) ? payload.items : [];
    const items = incoming
      .map((item, sourceIndex) => {
        const projectFileId = String(item?.projectFileId || item?.fileId || "");
        const name = String(item?.name || "").trim();
        if (!name) return null;
        const extension = String(item?.extension || extensionFromName(name)).replace(/^\./, "").toLowerCase();
        const identity = projectFileId || `row-${Number(item?.sourceIndex ?? sourceIndex)}-${name}`;
        return {
          ...item,
          id: `project:${state.projectId}:${identity}`,
          kind: "file",
          projectId: state.projectId,
          projectFileId,
          fileId: projectFileId,
          name,
          extension,
          sourceOrder: Number(item?.sourceOrder ?? item?.sourceIndex ?? sourceIndex) || 0,
          sourceIndex: Number(item?.sourceIndex ?? sourceIndex) || 0,
          modified: item?.modified || "",
          modifiedLabel: item?.modifiedLabel || "",
          sizeBytes: item?.sizeBytes != null && item.sizeBytes !== "" && Number.isFinite(Number(item.sizeBytes)) ? Number(item.sizeBytes) : null
        };
      })
      .filter(Boolean)
      .filter((item) => !state.projectDeletedIds.has(item.projectFileId || item.id));

    state.projectItems = items;
    state.items = items;
    state.projectLoading = false;
    state.projectSnapshotRequestId = null;
    state.projectSnapshotSignature = payload.signature ?? projectSurfaceSignature() ?? "";
    state.projectUnresolved = Number(payload.unresolved) || items.filter((item) => !item.projectFileId).length;

    const validIds = new Set(items.map((item) => item.id));
    state.selected = new Set([...state.selected].filter((id) => validIds.has(id)));
    renderAll();
  }

  function extensionFromName(name) {
    const match = String(name || "").match(/\.([a-z0-9]{1,16})$/i);
    return match?.[1]?.toLowerCase() || "";
  }

  function hasCompleteBaseline() {
    // Revalidate old Spaces caches once, without erasing the saved records.
    if (isSpacesHome() && state.indexMeta?.spacesCacheVersion !== 3) return false;
    if(state.indexMeta?.baselineComplete === false) return false;
    return Boolean(state.indexMeta?.baselineComplete || state.indexMeta?.lastFullSyncAt || state.indexMeta?.completedAt);
  }

  function preferredSyncMode() {
    return state.items.length && hasCompleteBaseline() ? "quick" : "full";
  }

  // Keep the completed delete job around for its operation summary/details,
  // but only treat a job as blocking while it is actually still running.
  // Previously `state.deleting` stayed populated after completion, which left
  // Index, Clear index and Delete permanently disabled until the page reloaded.
  function isDeleteActive() {
    return Boolean(state.deleting && !state.deleting.done);
  }

  async function startIndex({ mode = preferredSyncMode(), automatic = false } = {}) {
    if (state.runtimeInvalidated || state.mode !== "library" || state.indexing || isDeleteActive()) return;
    if (!state.authReady) {
      sendPageI18n();
      postToPage("gptlm:auth-status");
      if (!automatic) toast(t("libraryAccessLoading"), true);
      return;
    }

    clearTimeout(state.imageHydrationTimer);
    state.imageHydrationTimer = null;
    if (state.imageHydrationRequestId) {
      postToPage("gptlm:cancel-image-previews");
      state.imageHydrationRequestId = "";
      state.imageHydrationAttempted.clear();
    }
    const retry = state.indexError?.folderRetry;
    if (retry && retry.accountId === state.accountId && libraryRootId()) {
      state.indexError = null;
      state.crawlFailures.clear();
      state.crawlAttempts.clear();
      state.crawlRetryAt.clear();
      state.indexing = { ...retry, automatic, stage: "folders", finishing: false,
        cache: new Map(state.libraryNodes.map(item => [item.id, item])),
        cachedStats: calculateCacheStats(validLibraryFiles()) };
      armIndexWatchdog(state.indexing);
      renderAll();
      queueUnknownFolderScans();
      return;
    }
    const actualMode = mode === "quick" && state.items.length && hasCompleteBaseline() ? "quick" : "full";
    // A single Library operation owns the file scan and all nested-folder scans.
    // Stop an older background crawl before starting a new complete snapshot.
    cancelTreeJobs();
    clearTimeout(state.crawlTimer);
    state.crawlTimer = null;
    state.treeQueue.length = 0;
    const initialStats = calculateCacheStats(validLibraryFiles());
    state.indexError = null;
    state.page = 1;
    const requestId = crypto.randomUUID();
    const cache = new Map(state.libraryNodes.map((item) => [item.id, item]));
    const initialKnown = new Set(cache.keys());
    state.indexing = {
      requestId,
      accountId: state.accountId,
      mode: actualMode,
      automatic,
      stage: "files",
      comprehensive: false,
      page: 0,
      visited: 0,
      newCount: 0,
      knownCount: 0,
      startedAt: Date.now(),
      cache,
      initialKnown,
      seenIds: new Set(),
      newIds: new Set(),
      writeChain: state.observedWrite,
      pendingCacheItems: new Map(),
      cachedStats: initialStats,
      retry: null
    };
    armIndexWatchdog(state.indexing);
    renderAll();
    postToPage("gptlm:index", {
      requestId,
      mode: actualMode,
      maxPages: 10000,
      knownIds: actualMode === "quick" ? [...initialKnown] : [],
      stopAfterKnownPages: 3
    });
  }

  function cancelIndex() {
    if (!state.indexing) return;
    const job = state.indexing;
    if (job.stage !== "folders") postToPage("gptlm:cancel-index", {});
    clearTimeout(job.watchdog);
    flushIndexCache(job);
    state.observedWrite = Promise.all([state.observedWrite, job.writeChain]).then(() => {});
    flushIndexResultsRender();
    cancelTreeJobs();
    clearTimeout(state.crawlTimer);
    state.crawlTimer = null;
    state.treeQueue.length = 0;
    state.indexing = null;
    renderAll();
    toast(t("syncStopped"));
  }

  function onObservedPage(payload) {
    if (state.runtimeInvalidated || !Array.isArray(payload?.items) || !payload.items.length) return;
    if (!state.initialized) { state.observedPages.push(payload); return; }
    if (state.clearing || isDeleteActive()) return;
    const accountId = state.accountId;
    const nodes = new Map(state.libraryNodes.map((item) => [item.id, item]));
    const changed = [];
    const touchedFolders = new Set();
    for (const incoming of payload.items) {
      if (!incoming?.id || !["file", "folder"].includes(incoming.kind)) continue;
      if (incoming.trashedAt || state.deletedLibraryIds.has(incoming.id)) continue;
      const previous = nodes.get(incoming.id);
      const pendingName = state.pendingFolderNames.get(incoming.id);
      if (pendingName) {
        if (Date.now() - pendingName.at < 5 * 60_000) incoming.name = pendingName.name;
        else state.pendingFolderNames.delete(incoming.id);
      }
      const pendingParent = state.pendingMoves.get(incoming.id);
      if (pendingParent) {
        if (Date.now() - pendingParent.at < 5 * 60_000) {
          incoming.parentDirectoryId = pendingParent.directoryId;
          incoming.parentDirectoryKnown = true;
        } else state.pendingMoves.delete(incoming.id);
      }
      const merged = mergeLibraryItem(previous, incoming);
      if (safeThumbnailUrl(incoming.previewUrl)) {
        state.previews.set(incoming.id, incoming.previewUrl);
        setRenderedThumbnail(incoming.id, incoming.previewUrl);
      }
      nodes.set(incoming.id, merged);
      // A folder opened while the full index is running must not disappear
      // when that job next publishes its own cache snapshot.
      if (state.indexing) {
        updateSyncStats(state.indexing, state.indexing.cache.get(merged.id), merged);
        state.indexing.cache.set(merged.id, merged);
        state.indexing.seenIds.add(merged.id);
      }
      if (!sameCachedItem(previous, merged)) changed.push(merged);
      // Native search can discover a new child after its parent's completed
      // listing was cached. Reconcile only a known parent, never manufacture
      // a complete listing from a partial search result.
      if (incoming.parentDirectoryKnown && merged.parentDirectoryId) {
        const parent = state.folderResults.get(merged.parentDirectoryId);
        if (parent && !parent.has(merged.id) && (!previous || previous.parentDirectoryId !== merged.parentDirectoryId)) {
          parent.add(merged.id);
          touchedFolders.add(merged.parentDirectoryId);
        }
        if (previous?.parentDirectoryId && previous.parentDirectoryId !== merged.parentDirectoryId) {
          const oldParent = state.folderResults.get(previous.parentDirectoryId);
          if (oldParent?.delete(merged.id)) touchedFolders.add(previous.parentDirectoryId);
        }
      }
    }
    if (!changed.length && !touchedFolders.size) return;
    state.libraryNodes = [...nodes.values()];
    state.libraryItems = state.libraryNodes.filter((item) => item.kind === "file");
    if (state.mode === "library") state.items = state.libraryItems;
    const scans = [...touchedFolders].map((folderId) => ({ folderId, ids: [...state.folderResults.get(folderId)] }));
    state.observedWrite = state.observedWrite.then(async () => {
      if (changed.length) {
        const result = await bg({ type: "gptlm:cache-batch", items: changed.filter(item => state.accountId === accountId && !state.deletedLibraryIds.has(item.id)), accountId });
        if (!result.ok) throw new Error(result.error || "Could not cache Library page.");
      }
      for (const scan of scans) {
        const result = await bg({ type: "gptlm:save-folder-scan", scan, accountId });
        if (!result.ok) throw new Error(result.error || "Could not save updated folder membership.");
      }
      if (changed.length && state.accountId === accountId) await persistCacheStats(calculateCacheStats(validLibraryFiles()));
    }).catch((error) => {
      if (state.runtimeInvalidated) return; // A reloaded extension needs a tab refresh, not endless retries.
      if (state.accountId === accountId) state.observedCacheErrors++;
      console.warn("[GPT Space Manager] Observed page cache:", error?.message || String(error));
    });
    if (state.mode === "library") {
      renderAll();
      if (!state.indexing && !state.treeJobs.size) queueUnknownFolderScans();
    }
  }

  function sameCachedItem(previous, current) {
    if (!previous) return false;
    const keys = new Set([...Object.keys(previous), ...Object.keys(current)]);
    for (const key of keys) {
      // Signed previews rotate and observed ordering is ephemeral; neither
      // should trigger a durable cache rewrite during every native search.
      if (key === "previewUrl" || key === "sourceOrder" || key === "cachedAt" || key === "indexedAt") continue;
      const a = previous[key], b = current[key];
      if (a === b) continue;
      if (a && b && typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b)) continue;
      return false;
    }
    return true;
  }

  function mergeLibraryItem(previous, incoming) {
    if (!previous) return incoming;
    if (previous.isRoot || incoming.isRoot) return { ...previous, ...incoming, kind: "folder", isRoot: true, name: "", parentDirectoryId: "", parentDirectoryKnown: true };
    return {
      ...previous, ...incoming,
      parentDirectoryKnown: Boolean(previous.parentDirectoryKnown || incoming.parentDirectoryKnown || incoming.parentDirectoryId),
      remoteToken: incoming.remoteToken || previous.remoteToken || "",
      fileId: incoming.fileId || previous.fileId || "",
      previewUrl: incoming.previewUrl || previous.previewUrl || "",
      // An explicit empty parent is a move back to the Library root; a field
      // omitted from a compact search response must not erase known ancestry.
      parentDirectoryId: incoming.parentDirectoryKnown || incoming.parentDirectoryId
        ? (incoming.parentDirectoryId || "") : (previous.parentDirectoryId || ""),
      sizeBytes: incoming.sizeBytes != null && incoming.sizeBytes !== "" && Number.isFinite(Number(incoming.sizeBytes)) ? Number(incoming.sizeBytes) : previous.sizeBytes ?? null,
      modified: incoming.modified || previous.modified || "",
      sourceType: incoming.sourceType && incoming.sourceType !== "unknown" ? incoming.sourceType : (previous.sourceType || "unknown")
    };
  }

  function armIndexWatchdog(job) {
    clearTimeout(job.watchdog);
    job.watchdog = setTimeout(() => {
      if (state.indexing !== job) return;
      postToPage("gptlm:cancel-index", {});
      cancelTreeJobs();
      clearTimeout(state.crawlTimer);
      state.crawlTimer = null;
      state.treeQueue.length = 0;
      // Do not wait indefinitely for the very operation that timed out.
      flushIndexCache(job);
      state.observedWrite = Promise.all([state.observedWrite, job.writeChain]).then(() => {});
      flushIndexResultsRender();
      state.indexing = null;
      state.indexError = { message: t("syncCouldNotContinue"), mode: job.mode, at: Date.now() };
      renderAll();
    }, 120_000);
  }

  function onIndexProgress(payload) {
    if (!state.indexing || payload.requestId !== state.indexing.requestId) return;
    const job = state.indexing;
    if (job.stage !== "files") return;
    armIndexWatchdog(job);
    job.page = payload.page || job.page;
    job.visited = payload.visited || job.visited;
    job.knownCount = payload.knownCount ?? job.knownCount;
    job.retry = null;

    const mergedBatch = [];
    const roots = (payload.rootIds || []).filter(isLibraryDirectoryId).map(id => ({ id, kind: "folder", name: "", isRoot: true, parentDirectoryId: "", parentDirectoryKnown: true }));
    for (const incoming of [...(payload.items || []), ...roots]) {
      if (state.deletedLibraryIds.has(incoming.id)) continue;
      if (safeThumbnailUrl(incoming.previewUrl)) {
        state.previews.set(incoming.id, incoming.previewUrl);
        setRenderedThumbnail(incoming.id, incoming.previewUrl);
      }
      if (job.mode === "full") job.seenIds.add(incoming.id);
      const previous = job.cache.get(incoming.id);
      const pendingName = state.pendingFolderNames.get(incoming.id);
      if (pendingName) {
        if (Date.now() - pendingName.at < 5 * 60_000) incoming.name = pendingName.name;
        else state.pendingFolderNames.delete(incoming.id);
      }
      if (!previous && !job.initialKnown.has(incoming.id)) job.newIds.add(incoming.id);

      // Preserve the delete tuple even if a later response omits one field.
      const pendingParent = state.pendingMoves.get(incoming.id);
      if (pendingParent && Date.now() - pendingParent.at < 5 * 60_000) {
        incoming.parentDirectoryId = pendingParent.directoryId;
        incoming.parentDirectoryKnown = true;
      } else if (pendingParent) {
        state.pendingMoves.delete(incoming.id);
      }
      const merged = mergeLibraryItem(previous, incoming);
      job.cache.set(incoming.id, merged);
      updateSyncStats(job, previous, merged);
      if (!sameCachedItem(previous, merged) || previous?.sourceOrder !== merged.sourceOrder) mergedBatch.push(merged);
    }
    job.newCount = job.newIds.size;

    for (const item of mergedBatch) job.pendingCacheItems.set(item.id, item);
    // Write a few pages in one IndexedDB transaction instead of committing
    // a transaction for every cursor response. Completion flushes any tail.
    if (job.pendingCacheItems.size >= 500 || job.page % 5 === 0) flushIndexCache(job);

    scheduleIndexResultsRender();
  }

  function publishIndexSnapshot() {
    const job = state.indexing;
    if (!job || state.accountId !== job.accountId) return;
    state.libraryNodes = [...job.cache.values()].filter((item) => !item.trashedAt);
    state.libraryItems = state.libraryNodes.filter((item) => item.kind === "file");
    if (state.mode === "library") state.items = state.libraryItems;
  }

  function updateSyncStats(job, previous, next) {
    for (const [item, direction] of [[previous, -1], [next, 1]]) {
      if (item?.kind !== "file" || item.trashedAt) continue;
      job.cachedStats.itemCount += direction;
      const size = Number(item.sizeBytes);
      if (Number.isFinite(size) && size > 0) job.cachedStats.totalBytes += direction * size;
    }
  }

  function flushIndexCache(job) {
    if (!job.pendingCacheItems.size) return;
    const items = [...job.pendingCacheItems.values()];
    job.pendingCacheItems.clear();
    job.writeChain = job.writeChain.then(async () => {
      const result = await bg({ type: "gptlm:cache-batch", items, accountId: job.accountId });
      if (!result.ok) throw new Error(result.error || t("couldNotSaveIndexBatch"));
      if (state.indexing === job) armIndexWatchdog(job);
    }).catch((error) => {
      job.cacheWriteError = error?.message || String(error);
    });
  }

  function scheduleIndexResultsRender() {
    if (state.indexRenderTimer) return;
    state.indexRenderTimer = setTimeout(() => {
      state.indexRenderTimer = null;
      if (state.mode !== "library") return;
      publishIndexSnapshot();
      renderIndexStatus();
      renderFilters();
      renderTable();
    }, 500);
  }

  function flushIndexResultsRender() {
    if (state.indexRenderTimer) {
      clearTimeout(state.indexRenderTimer);
      state.indexRenderTimer = null;
    }
    if (state.mode === "library") {
      publishIndexSnapshot();
      renderIndexStatus();
      renderFilters();
      renderTable();
    }
  }

  function onIndexRetry(payload) {
    if (!state.indexing || payload.requestId !== state.indexing.requestId) return;
    armIndexWatchdog(state.indexing);
    state.indexing.retry = {
      page: payload.page || state.indexing.page,
      attempt: Number(payload.attempt) || 1,
      maxAttempts: Number(payload.maxAttempts) || 6,
      status: Number(payload.status) || 0,
      delayMs: Number(payload.delayMs) || 0
    };
    renderIndexStatus();
  }

  async function onIndexComplete(payload) {
    if (!state.indexing || payload.requestId !== state.indexing.requestId) return;
    const job = state.indexing;
    if (job.stage !== "files") return;
    if (payload.rootIds?.length) onIndexProgress({ requestId: job.requestId, rootIds: payload.rootIds });
    armIndexWatchdog(job);
    job.stage = "preparing-folders";
    flushIndexCache(job);
    await job.writeChain;
    // A completed sync must not write its metadata into another account.
    if (state.indexing !== job || state.accountId !== job.accountId) return;
    flushIndexResultsRender();
    if (job.cacheWriteError) {
      state.indexing = null;
      state.indexError = { message: job.cacheWriteError, partialCount: state.items.length, mode: job.mode, at: Date.now() };
      renderAll();
      return;
    }
    if (job.mode === "full" && payload.comprehensive === true && payload.pruneSafe !== false) {
      // A comprehensive TOP-LEVEL /nodes scan does not prove that files in
      // nested directories have disappeared. Only a completed parent-folder
      // listing can authoritatively exclude a nested child.
      const rootId = libraryRootId();
      const folders = new Set([...job.cache.values()]
        .filter((item) => item.kind === "folder" && !item.trashedAt)
        .map((item) => item.id));
      const staleIds = [...job.initialKnown].filter((id) => {
        if (job.seenIds.has(id)) return false;
        const previous = job.cache.get(id);
        if (!previous || previous.isRoot) return false;
        const parent = previous.parentDirectoryId;
        if (parent && folders.has(parent) && parent !== rootId) {
          // The crawler will reconcile this child after its folder's scan.
          return false;
        }
        return true;
      });
      if (staleIds.length) {
        const staleSet = new Set(staleIds);
        const pruned = await bg({ type: "gptlm:delete-cache", ids: staleIds, accountId: job.accountId });
        if (state.indexing !== job || state.accountId !== job.accountId) return;
        if (!pruned.ok) {
          state.indexing = null;
          state.indexError = { message: pruned.error || t("couldNotSaveIndexBatch"), partialCount: state.items.length, mode: job.mode, at: Date.now() };
          renderAll();
          return;
        }
        for (const id of staleIds) job.cache.delete(id);
        state.libraryNodes = state.libraryNodes.filter((item) => !staleSet.has(item.id));
        state.libraryItems = state.libraryNodes.filter((item) => item.kind === "file");
        if (state.mode === "library") state.items = state.libraryItems;
        for (const id of staleIds) state.selected.delete(id);
      }
    }

    const now = Date.now();
    const stats = calculateCacheStats(validLibraryFiles());
    const meta = {
      baselineComplete: job.mode === "full" ? false : hasCompleteBaseline(),
      ...(isSpacesHome() && job.mode === "full" ? { spacesCacheVersion: 0 } : {}),
      itemCount: stats.itemCount,
      totalBytes: stats.totalBytes,
      statsUpdatedAt: now,
      lastSyncAt: job.mode === "full" ? (state.indexMeta?.lastSyncAt || 0) : now,
      lastSyncMode: job.mode,
      lastSyncPages: payload.pages || job.page,
      lastSyncNewCount: job.newCount,
      lastQuickSyncAt: job.mode === "quick" ? now : state.indexMeta?.lastQuickSyncAt || 0,
      lastFullSyncAt: state.indexMeta?.lastFullSyncAt || state.indexMeta?.completedAt || 0,
      completedAt: state.indexMeta?.completedAt || state.indexMeta?.lastFullSyncAt || 0
    };
    const finalized = await bg({ type: "gptlm:finalize-index", meta, accountId: job.accountId });
    if (state.indexing !== job || state.accountId !== job.accountId) return;
    if (!finalized.ok) {
      state.indexing = null;
      state.indexError = { message: finalized.error || t("couldNotSaveIndexBatch"), partialCount: state.items.length, mode: job.mode, at: Date.now() };
      renderAll();
      return;
    }
    state.indexMeta = { ...(state.indexMeta || {}), key: "index", ...meta, updatedAt: Date.now() };
    state.indexError = null;
    job.stage = "preparing-folders";
    job.comprehensive = job.mode !== "full" || payload.comprehensive === true;
    state.crawlFailures.clear();
    state.crawlAttempts.clear();
    state.crawlRetryAt.clear();
    // Manual Refresh library checks every known folder again, not only unknown
    // folders. Automatic refreshes reuse durable completed folder listings.
    if (!job.automatic || (isSpacesHome() && job.mode === "full")) {
      const rootId = libraryRootId();
      const visible = providerVisibilityPredicate();
      const folderIds = validLibraryNodes().filter((item) => item.kind === "folder" &&
        !item.trashedAt && visible(item) && isLibraryDirectoryId(item.id)).map((item) => item.id);
      if (rootId && isLibraryDirectoryId(rootId)) folderIds.push(rootId);
      const invalidated = await invalidateScans(folderIds);
      if (state.indexing !== job || state.accountId !== job.accountId) return;
      if (!invalidated) {
        state.indexing = null;
        state.indexError = { message: "Could not refresh the saved folder list.", mode: job.mode, at: Date.now() };
        renderAll();
        return;
      }
    }
    // The index already walked the exact root scope to its terminal cursor.
    // Persist that membership only after all index records were saved.
    if (payload.rootScan && payload.comprehensive && payload.rootScan.folderId === libraryRootId() && Array.isArray(payload.rootScan.ids)) {
      const saved = await commitFolderScan(payload.rootScan.folderId, new Set(payload.rootScan.ids), job.accountId, state.observedCacheErrors, () => state.indexing === job);
      if (state.indexing !== job || state.accountId !== job.accountId) return;
      // A failed membership write is retried through the normal folder queue.
      if (!saved) console.warn("[GPT Space Manager] Root membership could not be saved; retrying folder scan.");
    }
    job.stage = "folders";
    armIndexWatchdog(job);
    renderAll();
    queueUnknownFolderScans();

    // Folder traversal owns completion from here; no success toast is emitted
    // until every discovered folder is successfully cached or has failed.
  }

  async function finishLibraryFolderSync() {
    const job = state.indexing;
    if (!job || job.stage !== "folders" || state.treeJobs.size || state.treeQueue.length || state.crawlTimer) return;
    const rootId = libraryRootId();
    const visible = providerVisibilityPredicate();
    const folders = validLibraryNodes().filter((item) => item.kind === "folder" &&
      !item.isRoot && !item.trashedAt && visible(item) && isLibraryDirectoryId(item.id));
    const remaining = folders.some((item) => !state.folderResults.has(item.id)) ||
      Boolean(rootId && isLibraryDirectoryId(rootId) && !state.folderResults.has(rootId));
    const missingRoot = isSpacesHome() && job.mode === "full" && !rootId && (validLibraryFiles().length > 0 || folders.length > 0);
    let failed = remaining || !job.comprehensive || missingRoot;
    if (!failed && job.mode === "full") {
      if (job.finishing) return;
      job.finishing = true;
      const now = Date.now();
      const meta = { ...calculateCacheStats(validLibraryFiles()), spacesCacheVersion: 3, baselineComplete: true, lastSyncAt: now, lastFullSyncAt: now, completedAt: now, statsUpdatedAt: now };
      const result = await bg({ type: "gptlm:finalize-index", meta, accountId: job.accountId });
      if (state.indexing !== job || state.accountId !== job.accountId) return;
      if (result.ok) state.indexMeta = { ...state.indexMeta, ...meta };
      else failed = true;
    }
    clearTimeout(job.watchdog);
    state.indexing = null;
    state.indexError = failed ? {
      message: missingRoot ? "Library root identity could not be verified." : remaining ? `Incomplete folder scans: ${folders.filter(item => !state.folderResults.has(item.id)).length + Number(Boolean(rootId && !state.folderResults.has(rootId)))}.` : !job.comprehensive ? "File listing was incomplete." : "Could not save sync completion.",
      partialCount: validLibraryFiles().length,
      mode: job.mode,
      at: Date.now(),
      folderRetry: job.comprehensive && !missingRoot ? job : null
    } : null;
    if (failed) console.warn("[GPT Space Manager] Sync completion:", state.indexError.message);
    renderAll();
    maybeHydrateVisibleImages();
    if (!job.automatic) toast(failed ? `${t("folderOperationFailed")} ${t("retrySyncButton")}` : t("fullSyncComplete", [formatNumber(validLibraryFiles().length)]), failed);
    else if (!failed) scheduleSupportPrompt();
  }

  async function onIndexCancelled(payload) {
    if (!state.indexing || payload.requestId !== state.indexing.requestId) return;
    const job = state.indexing;
    clearTimeout(job.watchdog);
    flushIndexCache(job);
    await job.writeChain;
    if (state.indexing !== job || state.accountId !== job.accountId) return;
    flushIndexResultsRender();
    state.indexing = null;
    renderAll();
    toast(job.cacheWriteError || t("syncStopped"), Boolean(job.cacheWriteError));
  }

  async function onIndexError(payload) {
    if (!state.indexing || payload.requestId !== state.indexing.requestId) return;
    const job = state.indexing;
    clearTimeout(job.watchdog);
    flushIndexCache(job);
    await job.writeChain;
    if (state.indexing !== job || state.accountId !== job.accountId) return;
    flushIndexResultsRender();
    state.indexing = null;
    state.indexError = { message: job.cacheWriteError || payload.error || t("syncCouldNotContinue"), partialCount: validLibraryFiles().length, mode: job.mode, at: Date.now() };
    renderAll();
  }

  function maybeAutoIndex() {
    if (state.runtimeInvalidated || state.mode !== "library" || !state.initialized || state.autoIndexAttempted || !state.settings.autoIndexOnOpen || state.indexing || isDeleteActive() || !state.authReady) return;
    // React can remount the Library repeatedly. A durable completed index is
    // usable immediately; automatic sync is a periodic freshness check, not a
    // fetch on every mount, tab switch or search.
    const lastSyncAt = Number(state.indexMeta?.lastSyncAt) || 0;
    if (hasCompleteBaseline() && lastSyncAt && Date.now() - lastSyncAt < 5 * 60_000) return;
    state.autoIndexAttempted = true;
    const accountId = state.accountId;
    state.autoIndexTimer = setTimeout(() => {
      state.autoIndexTimer = null;
      if (state.mounted && state.mode === "library" && state.accountId === accountId &&
          state.settings.autoIndexOnOpen && !state.indexing && !isDeleteActive()) {
        const refreshedAt = Number(state.indexMeta?.lastSyncAt) || 0;
        if (!hasCompleteBaseline() || !refreshedAt || Date.now() - refreshedAt >= 5 * 60_000)
          void startIndex({ mode: preferredSyncMode(), automatic: true });
      }
      if (!state.indexing) { queueUnknownFolderScans(); maybeHydrateVisibleImages(); }
    }, 650);
  }

  async function clearIndex() {
    if (state.mode !== "library" || state.clearing || state.indexing || isDeleteActive()) return;
    state.clearing = true;
    try {
      await state.observedWrite;
      const result = await bg({ type: "gptlm:clear-index" });
      if (!result.ok) { toast(userError(result.error, "syncCouldNotContinue"), true); return; }
      state.libraryNodes = [];
      state.libraryItems = [];
      state.folderResults.clear();
      state.lastFolderResults.clear();
      state.crawlFailures.clear();
      state.treeQueue.length = 0;
      clearTimeout(state.crawlTimer);
      state.crawlTimer = null;
      state.deletedLibraryIds.clear();
      state.items = [];
      state.indexMeta = null;
      state.indexError = null;
      state.selected.clear();
      state.page = 1;
      renderAll();
      toast(t("localIndexCleared"));
    } finally {
      state.clearing = false;
    }
  }

  function openLibraryItem(item) {
    if (item.kind === "artifact" || item.kind === "native") {
      if (!openNativeSpaceItem(item)) toast(t("spaceNativeUnavailable"), true);
      return;
    }
    if (state.mode === "library" && item.kind === "folder") {
      switchLibraryTab("all", item.id);
      return;
    }
    openFile(item);
  }

  function isStarred(item) {
    // Legacy browser-only stars are not actual ChatGPT favorites. The native
    // server is the sole source of truth for visible stars and mutations.
    return state.remoteStars.has(item.id);
  }

  function favoriteKnown(id) {
    return state.favoriteSnapshotLoaded || state.favoriteCheckedAt.has(id);
  }

  function starMarkup(item) {
    if (state.mode !== "library" || item.kind !== "file") return "";
    const checked = isStarred(item);
    const pending = state.favoritePending.has(item.id);
    const unknown = !favoriteKnown(item.id);
    const description = pending || unknown ? `${t("spaceSectionFavorites")} · ${t("folderBusy")}` :
      t(checked ? "unstarButton" : "starButton");
    return `<button class="gptlm-star${checked ? " active" : ""}" type="button" data-star ${pending || unknown ? "disabled" : ""} aria-pressed="${checked}" title="${escapeAttr(description)}" aria-label="${escapeAttr(description)}: ${escapeAttr(item.name)}">${checked ? "★" : "☆"}</button>`;
  }

  function persistStarOverrides() {
    const account = state.accountId;
    const stars = [...state.stars];
    const unstarred = [...state.locallyUnstarred];
    state.starWrites = state.starWrites.catch(() => {}).then(async () => {
      if (!account || account !== currentAccountId()) return;
      await chrome.storage.local.set({ [`gptlm:stars:${account}`]: stars,
        [`gptlm:unstarred:${account}`]: unstarred });
    });
    state.starWrites.catch(() => {
      if (account === state.accountId) toast(t("couldNotSaveSettings"), true);
    });
  }

  function toggleStar(item) {
    if (item?.kind !== "file" || state.favoritePending.has(item.id) || !favoriteKnown(item.id)) return;
    if (!state.accountId || state.accountId !== currentAccountId()) {
      toast(t("libraryAccessLoading"), true);
      return;
    }
    const starred = isStarred(item);
    const requestId = crypto.randomUUID();
    state.favoritePending.set(item.id, { requestId, favorite: !starred });
    renderTable();
    postToPage("gptlm:set-favorite", { requestId, id: item.id, favorite: !starred,
      favoriteId: state.remoteFavoriteIds.get(item.id) || state.favoriteConfirmations.get(item.id)?.favoriteId || "" });
  }

  function bindStar(container, item) {
    container.querySelector("[data-star]")?.addEventListener("click", (event) => {
      event.stopPropagation(); void toggleStar(item);
    });
  }

  function folderSizeLabel(item, totals) {
    const total = totals.get(item.id);
    if (!total) return "";
    // A folder listing must finish before zero is shown as a verified total.
    if (!total.complete && !total.bytes) return "Calculating…";
    const size = formatBytes(total.bytes);
    return total.complete ? size : `${size} so far`;
  }

  function selectionCheckbox(item) {
    const folder = state.mode === "library" && item.kind === "folder" && !item.isRoot && isLibraryDirectoryId(item.id);
    if (!folder && item.kind !== "file") return "";
    const attribute = folder ? "data-select-folder" : "data-select-file";
    const checked = folder ? state.treeSelectedFolderId === item.id : state.selected.has(item.id);
    return `<input type="checkbox" ${attribute}="${escapeAttr(item.id)}" ${checked ? "checked" : ""} aria-label="${escapeAttr(item.name)}" />`;
  }

  function bindSelection(container, item) {
    container.querySelector("[data-select-file], [data-select-folder]")?.addEventListener("change", event => {
      if (item.kind === "folder") {
        state.treeSelectedFolderId = event.target.checked ? item.id : "";
        if (event.target.checked) state.selected.clear();
      } else if (event.target.checked) {
        state.selected.add(item.id);
        state.treeSelectedFolderId = "";
      } else state.selected.delete(item.id);
      updateSelectionControls();
    });
  }

  function renderCardGrid(pageRows, folderNames, folderTotals, appendFrom = 0) {
    const grid = q("gptlm-card-grid");
    if (!grid || grid.hidden) { if (grid) grid.replaceChildren(); return; }
    const fragment = document.createDocumentFragment();
    for (const item of pageRows.slice(appendFrom)) {
      const card = document.createElement("article");
      card.className = "gptlm-card";
      card.classList.toggle("selected", state.selected.has(item.id) || state.treeSelectedFolderId === item.id);
      card.dataset.itemId = item.id;
      const isImage = item.kind === "file" && matchesFilter(item, "images");
      // Folders may have a native cover thumbnail. Keep its fallback folder icon
      // when the API supplies none; do not synthesize file previews for folders.
      const preview = previewFor(item);
      const checkbox = selectionCheckbox(item);
      card.innerHTML = `${checkbox ? `<label class="gptlm-card-check">${checkbox}</label>` : ""}
        <button class="gptlm-card-preview${isImage || preview ? " gptlm-card-image" : ""}" type="button" data-open-file aria-label="${escapeAttr(item.name)}">${preview ? `<img src="${escapeAttr(preview)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />` : item.kind === "folder" ? icon("folder") : icon(isImage ? "image" : "file")}</button>
        <div class="gptlm-card-detail"><button type="button" data-open-file title="${escapeAttr(item.name)}">${escapeHtml(item.name)}</button><small>${escapeHtml(item.kind === "folder" ? t("tabFolders") : typeLabel(item))} · ${escapeHtml((item.kind === "folder" ? folderSizeLabel(item, folderTotals) : formatBytes(item.sizeBytes)) || folderNames.get(item.parentDirectoryId) || "")}</small></div>
        ${starMarkup(item)}
        ${state.mode === "library" ? `<button class="gptlm-row-more" data-native-actions type="button" aria-label="${escapeAttr(t("fileActions"))}">⋯</button>` : ""}`;
      bindSelection(card, item);
      markFileDragAndDrop(card, item);
      card.querySelectorAll("[data-open-file]").forEach((button) => button.addEventListener("click", () => openLibraryItem(item)));
      card.querySelector("[data-native-actions]")?.addEventListener("click", (event) => openLibraryActionMenu(item, event.currentTarget));
      bindStar(card, item);
      card.querySelector("img")?.addEventListener("error", (event) => {
        const image = event.currentTarget;
        const fallback = document.createElement("span");
        fallback.textContent = item.kind === "folder" ? "▣" : "▧";
        fallback.setAttribute("aria-hidden", "true");
        image.replaceWith(fallback);
        state.previews.delete(item.id);
        item.previewUrl = "";
        state.thumbnailFailures.set(item.id, Date.now());
        state.imageHydrationAttempted.delete(item.id);
        maybeHydrateVisibleImages();
      });
      fragment.append(card);
    }
    if (appendFrom) grid.append(fragment); else grid.replaceChildren(fragment);
    maybeHydrateVisibleImages();
  }

  function previewFor(item) {
    if (item.kind === "artifact" || item.kind === "native") return safeThumbnailUrl(item.previewUrl);
    if (item.kind !== "folder" && (item.kind !== "file" || !matchesFilter(item, "images"))) return "";
    return safeThumbnailUrl(state.previews.get(item.id) || item.previewUrl);
  }

  function safeThumbnailUrl(value) {
    if (typeof value !== "string" || !value.trim()) return "";
    try { const url = new URL(value, location.origin === "null" ? "https://chatgpt.com" : location.origin); return url.protocol === "https:" ? url.href : ""; }
    catch { return ""; }
  }

  function maybeHydrateVisibleImages() {
    if (state.runtimeInvalidated || state.mode !== "library" || state.nativeView || !state.authReady ||
        state.indexing || state.imageHydrationRequestId || !state.root) return;
    if (state.autoIndexTimer || (state.settings.autoIndexOnOpen && !state.autoIndexAttempted && !hasCompleteBaseline())) return;
    // Retry a failed or incomplete session later, not in a network-error loop.
    if (state.imageHydrationAt && Date.now() - state.imageHydrationAt > 120_000) {
      state.imageHydrationAttempted.clear();
      state.imageHydrationAt = Date.now();
    }
    const missing = currentPageItems().filter((item) => item.kind === "file" &&
      matchesFilter(item, "images") && !previewFor(item) &&
      !state.imageHydrationAttempted.has(item.id) &&
      Date.now() - (state.thumbnailFailures.get(item.id) || 0) >= 15_000)
      .slice(0, 20) // bounded network work even with hundreds of missing thumbnails
      .map((item) => item.id);
    if (!missing.length || state.imageHydrationTimer) return;
    state.imageHydrationTimer = setTimeout(() => {
      state.imageHydrationTimer = null;
      if (state.runtimeInvalidated || state.mode !== "library" || state.nativeView || !state.authReady ||
          state.indexing || state.imageHydrationRequestId) return;
      const ids = missing.filter((id) => !state.previews.has(id));
      if (!ids.length) return;
      for (const id of ids) state.imageHydrationAttempted.add(id);
      state.imageHydrationStarted = true;
      state.imageHydrationRequestId = crypto.randomUUID();
      // The global /nodes listing does not necessarily include images stored
      // inside folders. Pass their known server parent IDs so the page hook can
      // hydrate those folders without traversing the UI or rescanning all files.
      const parents = new Map(state.libraryNodes.filter((item) => ids.includes(item.id))
        .map((item) => [item.id, isLibraryDirectoryId(item.parentDirectoryId) ? item.parentDirectoryId : ""]));
      postToPage("gptlm:refresh-image-previews", { requestId: state.imageHydrationRequestId, ids,
        folders: ids.map((id) => ({ id, parentDirectoryId: parents.get(id) || "" })) });
    }, 125);
  }

  function setRenderedThumbnail(id, url) {
    if (!safeThumbnailUrl(url) || !state.root) return;
    const item = state.libraryNodes.find((entry) => entry.id === id);
    if (!item || (item.kind !== "folder" && !matchesFilter(item, "images"))) return;
    const apply = (container) => {
      if (!container) return;
      const prior = container.querySelector("img");
      if (prior?.getAttribute("src") === url) return;
      const image = document.createElement("img");
      image.src = url;
      image.alt = "";
      image.draggable = false;
      image.loading = "lazy";
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      image.addEventListener("error", () => {
        if (state.previews.get(id) === url) state.previews.delete(id);
        if (item.previewUrl === url) item.previewUrl = "";
        state.thumbnailFailures.set(id, Date.now());
        state.imageHydrationAttempted.delete(id);
        if (image.isConnected) image.replaceWith(document.createTextNode("▧"));
      }, { once: true });
      container.replaceChildren(image);
    };
    // Never match filenames: different files can have the same name.
    for (const card of q("gptlm-card-grid")?.querySelectorAll("[data-item-id]") || []) {
      if (card.dataset.itemId === id) {
        const preview = card.querySelector(".gptlm-card-preview");
        if (preview) {
          preview.classList.add("gptlm-card-image");
          apply(preview);
        }
      }
    }
    for (const row of q("gptlm-tbody")?.querySelectorAll("[data-item-id]") || []) {
      if (row.dataset.itemId === id && item.kind === "file") apply(row.querySelector(".gptlm-file-icon"));
    }
  }

  function nativeLoadedEntries() {
    const content = state.mode === "library" ? libraryLayout()?.content : null;
    if (!content) return [];
    const rows = [...content.querySelectorAll('[role="grid"][aria-label="Library files"] [role="row"][aria-label]')];
    const knownFolders = new Set(state.libraryNodes.filter((item) => item.kind === "folder").map((item) => item.name));
    if (rows.length) return rows.map((node) => {
      const name = node.getAttribute("aria-label") || "";
      const kind = knownFolders.has(name) || (state.libraryTab === "folders" && !extensionFromName(name)) ? "folder" : "file";
      return { node, name, kind };
    });
    // Images uses a masonry grid instead of a role=grid. Scope each checkbox
    // to its closest card, never to the gallery containing multiple entries.
    const selected = [...content.querySelectorAll('button[role="checkbox"][aria-label^="Select "]')];
    return selected.flatMap((button) => {
      const name = (button.getAttribute("aria-label") || "").slice(7);
      let node = button.parentElement;
      while (node && node !== content && !node.querySelector('button[aria-haspopup="menu"]')) node = node.parentElement;
      if (!node || node === content) return [];
      return [{ node, name, kind: "file" }];
    });
  }

  function applyNativeFilters() {
    if (!state.nativeView) return;
    for (const { node, name, kind } of nativeLoadedEntries()) {
      const passesQuery = !state.query || name.toLowerCase().includes(state.query);
      const passesType = kind === "folder" || matchesActiveFilters({ name, kind, extension: extensionFromName(name) });
      node.classList.toggle("gptlm-native-filtered", !passesQuery || !passesType);
    }
  }

  function openFile(item) {
    if (state.nativeOpenRequestId) return;

    if (state.mode === "project") {
      const requestId = crypto.randomUUID();
      state.nativeOpenRequestId = requestId;
      postToPage("gptlm:open-project-file", {
        requestId,
        projectId: state.projectId,
        item: {
          projectFileId: item?.projectFileId || "",
          fileId: item?.projectFileId || "",
          name: item?.name || "",
          sourceIndex: item?.sourceIndex
        }
      });
      return;
    }

    const libraryFileId = String(item?.remoteToken || item?.id || "");
    if (!/^libfile_[a-z0-9_-]+$/i.test(libraryFileId)) {
      toast(t("phNeedsRefreshedIndex", [item?.name || t("fileGeneric")]), true);
      return;
    }

    const requestId = crypto.randomUUID();
    state.nativeOpenRequestId = requestId;
    postToPage("gptlm:open-native-file", {
      requestId,
      item: {
        id: libraryFileId,
        remoteToken: libraryFileId,
        name: item?.name || ""
      }
    });
  }

  function openDeleteReview() {
    const items = selectedItems();
    if (!items.length || isDeleteActive() || q("gptlm-delete")?.disabled) return;

    // Project source rows do not consistently expose file IDs in their visible DOM.
    // The MAIN-world hook uses the direct project DELETE endpoint when an ID is
    // available and otherwise drives ChatGPT's own Source actions once to obtain
    // and execute the exact native DELETE request. Do not block the review UI on
    // a metadata field that the page may never serialize.
    state.modal = "delete-review";
    renderDeleteModal();
  }

  function startDelete(items) {
    if (isDeleteActive() || state.indexing || !items.length) return;
    if (state.mode === "library") {
      const allowed = new Set(validLibraryFiles().map(item=>item.id));
      if (items.some(item=>!allowed.has(item.id))) { closeModal(); renderAll(); return; }
      state.indexError = null;
      cancelTreeJobs();
      clearTimeout(state.crawlTimer);
      state.crawlTimer = null;
      state.treeQueue.length = 0;
    }
    const requestId = crypto.randomUUID();
    const surfaceMode = state.mode;
    state.deleting = {
      requestId,
      surfaceMode,
      accountId: state.accountId,
      projectId: surfaceMode === "project" ? state.projectId : "",
      items,
      total: items.length,
      processed: 0,
      deleted: 0,
      absent: 0,
      failed: 0,
      startedAt: Date.now(),
      finishedAt: null,
      streams: new Map(),
      completed: [],
      confirmedIds: new Set(),
      cacheMutationChain: Promise.resolve(),
      cacheFlushTimer: null,
      cacheMutationError: "",
      dirtyFolderIds: new Set(),
      finalizing: null,
      done: false,
      cancelled: false
    };
    armDeleteWatchdog(state.deleting);
    // Keep the review's progress dialog open; only an explicit close hides it.
    state.modal = "delete-progress";
    renderAll();
    renderDeleteModal();
    postToPage(surfaceMode === "project" ? "gptlm:project-delete" : "gptlm:delete", {
      requestId,
      projectId: surfaceMode === "project" ? state.projectId : "",
      items,
      concurrency: state.settings.deleteConcurrency,
      maxRetries: state.settings.deleteMaxRetries
    });
  }

  function onDeleteStream(payload) {
    if (!state.deleting || state.deleting.done || state.deleting.finalizing || payload.requestId !== state.deleting.requestId) return;
    armDeleteWatchdog(state.deleting);
    const id = payload.item?.id;
    if (!id) return;
    state.deleting.streams.set(id, {
      item: payload.item,
      progress: Number.isFinite(Number(payload.progress)) ? Number(payload.progress) : 0,
      state: payload.state || "working",
      message: humanDeleteState(payload.state),
      workerId: payload.workerId,
      attempt: payload.attempt
    });
    renderDeleteLive();
    renderOperationStrip();
  }

  function onDeleteProgress(payload) {
    if (!state.deleting || payload.requestId !== state.deleting.requestId) return;
    const job = state.deleting;
    if (job.done || job.finalizing) return;
    armDeleteWatchdog(job);
    job.processed = Number(payload.processed ?? job.processed) || 0;
    job.deleted = Number(payload.deleted ?? job.deleted) || 0;
    job.absent = Number(payload.absent ?? job.absent) || 0;
    job.failed = Number(payload.failed ?? job.failed) || 0;

    if (payload.completed) {
      job.completed.push(payload.completed);
      job.streams.delete(payload.completed.item?.id);
      if(job.surfaceMode === "library" && payload.completed.status === "failed" && (payload.completed.attempts===0 || [404,409].includes(payload.completed.httpStatus))) {
        const parent=payload.completed.item?.parentDirectoryId;
        if(isLibraryDirectoryId(parent))job.dirtyFolderIds.add(parent);
      }
      if (["deleted", "absent"].includes(payload.completed.status) && payload.completed.item?.id) {
        const completedItem = payload.completed.item;
        const id = completedItem.id;

        if (job.surfaceMode === "project") {
          // Project state is page-scoped rather than persistent. If the user
          // navigates to another project while deletion continues, do not let
          // Project A's completion mutate Project B's in-memory rows.
          if (state.mode === "project" && state.projectId === job.projectId) {
            const projectFileId = String(completedItem.projectFileId || completedItem.fileId || "");
            if (projectFileId) state.projectDeletedIds.add(projectFileId);
            state.projectItems = state.projectItems.filter((item) => item.id !== id);
            state.items = state.projectItems;
            state.selected.delete(id);
          }
        } else {
          // Update the Library in-memory source of truth synchronously. The
          // IndexedDB delete is queued separately so a fast delete-complete
          // event cannot race ahead of cache bookkeeping and leave totals stale.
          state.deletedLibraryIds.add(id);
          const oldRecord = state.libraryNodes.find((item) => item.id === id);
          const parentId = oldRecord?.parentDirectoryId || completedItem.parentDirectoryId;
          if (parentId) job.dirtyFolderIds.add(parentId);
          state.libraryNodes = state.libraryNodes.filter((item) => item.id !== id);
          state.libraryItems = state.libraryItems.filter((item) => item.id !== id);
          if (state.mode === "library") {
            state.items = state.libraryItems;
            state.selected.delete(id);
            applyCacheStats();
          }

          job.confirmedIds.add(id);
          if (job.confirmedIds.size >= 25) flushDeleteCache(job);
          else if (!job.cacheFlushTimer) job.cacheFlushTimer = setTimeout(() => flushDeleteCache(job), 200);
          for (const group of state.lastFolderResults.values()) group.delete(id);
        }
      }
    }

    // Keep the manager interactive during background deletion. Avoid replacing
    // the complete table/filter DOM on every worker completion.
    renderSelection();
    renderOperationStrip();
    if (payload.completed?.item?.id && ["deleted", "absent"].includes(payload.completed.status)) {
      const row = [...(state.root?.querySelectorAll("tr[data-item-id]") || [])]
        .find((entry) => entry.dataset.itemId === payload.completed.item.id);
      row?.remove();
    }
    if (state.modal === "delete-progress") renderDeleteModal();

    // This is also a fallback if the terminal page-hook message is ever lost.
    // finalizeDeleteJob persists confirmed deletions together before it
    // saves aggregate totals and unlocks the next operation.
    if (job.processed >= job.total) void finalizeDeleteJob(job);
  }

  function onDeleteComplete(payload) {
    if (!state.deleting || payload.requestId !== state.deleting.requestId) return;
    const job = state.deleting;
    Object.assign(job, {
      processed: Number(payload.processed ?? job.processed) || 0,
      deleted: Number(payload.deleted ?? job.deleted) || 0,
      absent: Number(payload.absent ?? job.absent) || 0,
      failed: Number(payload.failed ?? job.failed) || 0,
      cancelled: Boolean(payload.cancelled)
    });
    void finalizeDeleteJob(job);
  }

  function onDeleteError(payload) {
    if (!state.deleting || payload.requestId !== state.deleting.requestId) return;
    const job = state.deleting;
    job.failed = Math.max(job.total - job.deleted - job.absent, job.failed);
    job.error = payload.reason === "library-context-missing" ? t("libraryAccessLoading") : userError(payload.error, "deleteFailed");
    if (payload.reason === "library-context-missing") state.authReady = false;
    void finalizeDeleteJob(job, true);
  }

  function flushDeleteCache(job) {
    clearTimeout(job.cacheFlushTimer);
    job.cacheFlushTimer = null;
    if (!job.confirmedIds.size || state.deleting !== job || state.accountId !== job.accountId) return;
    const ids = [...job.confirmedIds];
    job.confirmedIds.clear();
    const previousWrites = state.observedWrite;
    job.cacheMutationChain = job.cacheMutationChain.then(async () => {
      await previousWrites;
      const result = await bg({ type: "gptlm:delete-cache", ids, accountId: job.accountId });
      if (!result.ok) job.cacheMutationError ||= result.error || t("syncCouldNotContinue");
    }).catch(error => { job.cacheMutationError ||= error?.message || String(error); });
  }

  async function finalizeDeleteJob(job, forceError = false) {
    // Freeze the operation duration at the first terminal/finalization signal.
    // The completed job remains available for Details, but its elapsed time must
    // not keep growing simply because later UI renders occur.
    clearTimeout(job.watchdog);
    job.finishedAt ??= Date.now();
    if (job.finalizing) return job.finalizing;
    job.finalizing = (async () => {
      if (state.deleting !== job) return;
      if (job.surfaceMode === "library") {
        flushDeleteCache(job);
        await job.cacheMutationChain;
        if (state.deleting !== job || state.accountId !== job.accountId) return;
      }

      if (job.surfaceMode === "library") {
        const stats = calculateCacheStats(validLibraryFiles());
        if (state.mode === "library") {
          state.items = state.libraryItems;
          applyCacheStats();
        }
        const result = await persistCacheStats(stats, job.accountId);
        if (!result.ok) job.cacheMutationError ||= result.error || t("syncCouldNotContinue");
      } else if (state.mode === "project" && state.projectId === job.projectId) {
        state.items = state.projectItems;
        state.projectSnapshotSignature = projectSurfaceSignature();
      }
      if (state.deleting !== job || state.accountId !== job.accountId) return;
      if (job.surfaceMode === "library" && job.dirtyFolderIds.size) {
        if (!await invalidateScans([...job.dirtyFolderIds])) job.cacheMutationError ||= t("folderOperationFailed");
        for (const id of job.dirtyFolderIds) {
          state.crawlFailures.delete(id);
          state.crawlAttempts.delete(id);
          state.crawlRetryAt.delete(id);
        }
      }
      if (state.deleting !== job || state.accountId !== job.accountId) return;
      job.done = true;
      if (job.surfaceMode === "library") queueUnknownFolderScans();

      if (job.cacheMutationError) {
        state.indexError = { message: job.cacheMutationError, mode: "full", at: Date.now() };
        console.warn("[GPT Space Manager] Local cache mutation warning:", job.cacheMutationError);
        toast(t("syncCouldNotContinue"), true);
      }

      renderAll();
      if (state.modal === "delete-progress") renderDeleteModal();
      if (forceError || job.error) toast(job.error || t("deleteFailed"), true);
      else if (!job.failed && !job.cacheMutationError) {
        toast(countMessage("fileRemoved", "filesRemoved", job.deleted + job.absent), false, true);
        if (job.deleted > 0) scheduleSupportPrompt();
      }
    })().catch(error => {
      if (state.deleting !== job) return;
      job.done = true;
      job.error = userError(error?.message || String(error), "deleteFailed");
      renderAll();
      if (state.modal === "delete-progress") renderDeleteModal();
      queueUnknownFolderScans();
    });
    return job.finalizing;
  }

  function armDeleteWatchdog(job) {
    clearTimeout(job.watchdog);
    if (job.surfaceMode !== "library") return;
    job.watchdog = setTimeout(() => {
      if (state.deleting !== job || job.done || job.finalizing) return;
      postToPage("gptlm:cancel-delete", {});
      job.error = t("deleteFailed");
      job.failed = Math.max(job.failed, job.total - job.deleted - job.absent);
      void finalizeDeleteJob(job, true);
    }, 120_000);
  }

  function deleteElapsedMs(job) {
    const end = Number(job?.finishedAt) || Date.now();
    return Math.max(0, end - (Number(job?.startedAt) || end));
  }

  function openDeleteProgress() {
    if (!state.deleting) return;
    state.modal = "delete-progress";
    renderDeleteModal();
  }

  function closeModal() {
    state.modal = null;
    const backdrop = q("gptlm-modal-backdrop");
    const modal = q("gptlm-modal");
    if (backdrop) {
      if (backdrop.open) backdrop.close();
      backdrop.hidden = true;
    }
    modal?.classList.remove("gptlm-modal-preview", "gptlm-support-modal");
    modal?.removeAttribute("aria-labelledby");
  }

  function openBackdrop(backdrop) {
    if (!backdrop) return;
    backdrop.hidden = false;
    if (!backdrop.open) backdrop.showModal();
  }

  function renderDeleteModal() {
    if (!state.root) return;
    const backdrop = q("gptlm-modal-backdrop");
    const modal = q("gptlm-modal");
    if (!backdrop || !modal) return;
    openBackdrop(backdrop);
    modal.classList.remove("gptlm-modal-preview");

    if (state.modal === "delete-review") {
      const items = selectedItems();
      const bytes = items.reduce((sum, item) => sum + (Number(item.sizeBytes) || 0), 0);
      modal.innerHTML = `
        <div class="gptlm-modal-head"><div><h2>${countMessage("deleteFileQuestion", "deleteFilesQuestion", items.length)}</h2><p>${escapeHtml(state.mode === "project" ? t("deleteSelectedProjectDescription", [formatNumber(items.length)]) : t("deleteSelectedDescription", [formatBytes(bytes)]))}</p></div><button class="gptlm-close" data-close type="button" aria-label="${escapeAttr(t("closeButton"))}">×</button></div>
        <div class="gptlm-modal-body"><div class="gptlm-delete-list">${items.slice(0, 18).map((item) => `<div class="gptlm-delete-row"><div><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(state.mode === "project" ? typeLabel(item) : (formatBytes(item.sizeBytes) || typeLabel(item)))}</span></div><div class="gptlm-delete-row-status"><span>${escapeHtml(typeLabel(item))}</span></div></div>`).join("")}${items.length > 18 ? `<div class="gptlm-delete-row"><div><strong>${escapeHtml(t("moreCount", [formatNumber(items.length - 18)]))}</strong></div></div>` : ""}</div></div>
        <div class="gptlm-modal-footer"><button class="gptlm-btn" data-close type="button">${t("cancelButton")}</button><button class="gptlm-btn gptlm-danger" id="gptlm-confirm-delete" type="button">${t("deleteCount", [formatNumber(items.length)])}</button></div>`;
      modal.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
      modal.querySelector("#gptlm-confirm-delete")?.addEventListener("click", () => startDelete(items));
      return;
    }

    if (state.modal === "delete-progress" && state.deleting) {
      const job = state.deleting;
      const active = [...job.streams.values()];
      const finished = job.deleted + job.absent + job.failed;
      const title = job.done
        ? (job.failed ? t("finishedWithFailed", [formatNumber(job.failed)]) : countMessage("fileRemoved", "filesRemoved", job.deleted + job.absent))
        : countMessage("deletingFile", "deletingFiles", job.total);
      const pct = overallDeletePercent(job);
      modal.innerHTML = `
        <div class="gptlm-modal-head"><div><h2>${title}</h2><p>${job.done ? t("durationTotal", [formatDuration(deleteElapsedMs(job))]) : t("deleteProgressMeta", [formatNumber(finished), formatNumber(job.total), formatNumber(active.length)])}</p></div><button class="gptlm-close" data-close type="button" aria-label="${escapeAttr(t("closeButton"))}">×</button></div>
        <div class="gptlm-modal-body">
          <div class="gptlm-progress-track"><div class="gptlm-progress-fill" style="width:${pct}%"></div></div>
          <div class="gptlm-delete-summary"><div class="gptlm-metric"><strong>${formatNumber(job.processed)}</strong><span>${t("statusFinished")}</span></div><div class="gptlm-metric"><strong>${formatNumber(job.deleted)}</strong><span>${t("statusDeleted")}</span></div><div class="gptlm-metric"><strong>${formatNumber(job.absent)}</strong><span>${t("statusAlreadyGone")}</span></div><div class="gptlm-metric"><strong>${formatNumber(job.failed)}</strong><span>${t("statusFailed")}</span></div></div>
          ${job.error ? `<div class="gptlm-operation"><div class="gptlm-operation-title">${escapeHtml(job.error)}</div></div>` : ""}
          <div class="gptlm-delete-list" id="gptlm-delete-live-list">${deleteRowsHtml(job)}</div>
        </div>
        <div class="gptlm-modal-footer">${job.done ? `<button class="gptlm-btn gptlm-primary" data-close type="button">${t("doneButton")}</button>` : `<button class="gptlm-btn" data-close type="button">${t("hideButton")}</button>`}</div>`;
      modal.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
    }
  }

  function renderDeleteLive() {
    if (state.modal === "delete-progress") renderDeleteModal();
  }

  function deleteRowsHtml(job) {
    const active = [...job.streams.values()].sort((a, b) => (a.workerId || 0) - (b.workerId || 0));
    const completed = job.completed.slice(-8).reverse();
    if (!active.length && !completed.length) return `<div class="gptlm-delete-row"><div><strong>${t("preparingRequests")}</strong></div></div>`;
    return [
      ...active.map((entry) => `<div class="gptlm-delete-row"><div><strong>${escapeHtml(entry.item.name)}</strong><span>${escapeHtml(entry.message)}${entry.attempt > 1 ? ` · ${escapeHtml(t("attemptNumber", [formatNumber(entry.attempt)]))}` : ""}</span></div><div class="gptlm-delete-row-status"><b>${formatNumber(Math.round(entry.progress || 0))}%</b><div class="gptlm-mini-track"><div class="gptlm-mini-fill" style="width:${Math.max(0, Math.min(100, entry.progress || 0))}%"></div></div></div></div>`),
      ...completed.map((entry) => `<div class="gptlm-delete-row"><div><strong>${escapeHtml(entry.item?.name || t("fileGeneric"))}</strong><span>${escapeHtml(formatDuration(entry.durationMs || 0))}${entry.status === "failed" && entry.httpStatus ? ` · HTTP ${Number(entry.httpStatus)}` : ""}${entry.status === "failed" && entry.error ? ` · ${escapeHtml(userError(entry.error, "statusFailed"))}` : ""}</span></div><div class="gptlm-delete-row-status"><b>${entry.status === "failed" ? t("statusFailed") : entry.status === "absent" ? t("statusAlreadyGone") : t("statusDeleted")}</b></div></div>`)
    ].join("");
  }

  function scheduleSupportPrompt() {
    // The opt-out checkbox is the only persistent gate for automatic prompts.
    // A previous manual Support click or an older automatic prompt must not
    // silently suppress future sync/delete completion prompts.
    if (state.supportPrefs.autoPromptDisabled) return;
    state.supportPromptPending = true;
    if (state.supportPromptTimer) return;
    queueSupportPromptAttempt(1200);
  }

  function queueSupportPromptAttempt(delayMs = 750) {
    if (state.supportPromptTimer) clearTimeout(state.supportPromptTimer);
    state.supportPromptTimer = setTimeout(() => {
      state.supportPromptTimer = null;
      if (!state.supportPromptPending) return;
      if (state.supportPrefs.autoPromptDisabled || !state.mounted) {
        state.supportPromptPending = false;
        return;
      }

      // Do not discard a valid prompt just because another manager operation
      // or modal is still settling. Keep it pending and show it once the UI is
      // free. This matters especially when delete details are still open.
      if (state.modal || state.indexing || isDeleteActive()) {
        queueSupportPromptAttempt(750);
        return;
      }

      state.supportPromptPending = false;
      openSupportModal({ automatic: true });
    }, Math.max(0, Number(delayMs) || 0));
  }

  function openSupportModal({ automatic = false } = {}) {
    if (!state.root) return;
    // Manual Support visits intentionally do not affect automatic prompt
    // eligibility. The checkbox controls whether automatic prompts are shown.
    state.modal = "support";
    const backdrop = q("gptlm-modal-backdrop");
    const modal = q("gptlm-modal");
    if (!backdrop || !modal) return;
    openBackdrop(backdrop);
    modal.classList.remove("gptlm-modal-preview");
    modal.classList.add("gptlm-support-modal");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "gptlm-support-title");

    const oneTime = state.supportMode === "one_time";
    const amount = String(state.supportAmount || SUPPORT_CONFIG.stripe.defaultAmount);
    const selectedWallet = SUPPORT_CONFIG.crypto.wallets[state.supportCrypto] || SUPPORT_CONFIG.crypto.wallets[SUPPORT_CONFIG.crypto.defaultCurrency];
    const amountButtons = ["5", "10", "20", "custom"].map((value) => {
      const label = value === "custom" ? t("customAmount") : formatUsd(value);
      return `<button class="gptlm-support-choice${amount === value ? " selected" : ""}" aria-pressed="${amount === value}" data-support-amount="${value}" type="button">${escapeHtml(label)}</button>`;
    }).join("");
    const cryptoButtons = Object.entries(SUPPORT_CONFIG.crypto.wallets).map(([key, wallet]) =>
      `<button class="gptlm-support-choice${state.supportCrypto === key ? " selected" : ""}" aria-pressed="${state.supportCrypto === key}" data-support-crypto="${key}" type="button">${escapeHtml(wallet.label)}</button>`
    ).join("");
    const customAmount = Number(state.supportCustomAmount || SUPPORT_CONFIG.stripe.customDefaultAmount);
    const customAmountValid = Number.isInteger(customAmount) &&
      customAmount >= SUPPORT_CONFIG.stripe.customMinAmount &&
      customAmount <= SUPPORT_CONFIG.stripe.customMaxAmount;
    const paymentLabel = (value) => oneTime ? t("supportOneTimePay", [formatUsd(value)]) : t("subscribeMonthly", [formatUsd(value)]);
    const primaryLabel = amount === "custom"
      ? (customAmountValid ? paymentLabel(customAmount) : t("chooseCustomAmount"))
      : paymentLabel(amount);
    const customAmountField = amount === "custom" ? `
          <div class="gptlm-setting">
            <div><strong>${t("chooseCustomAmount")}</strong></div>
            <input id="gptlm-support-custom-amount" type="number" min="${SUPPORT_CONFIG.stripe.customMinAmount}" max="${SUPPORT_CONFIG.stripe.customMaxAmount}" step="1" value="${escapeAttr(String(customAmount))}" inputmode="numeric" />
          </div>` : "";

    const priorScroll = modal.querySelector(".gptlm-support-body")?.scrollTop || 0;
    modal.innerHTML = `
      <div class="gptlm-modal-head gptlm-support-header"><div class="gptlm-support-heading">${icon("heart")}<div><h2 id="gptlm-support-title">${t("supportTitle")}</h2><p>${t("supportDescription")}</p></div></div><button class="gptlm-close" data-close type="button" aria-label="${escapeAttr(t("closeButton"))}">×</button></div>
      <div class="gptlm-modal-body gptlm-support-body">
        <section class="gptlm-support-section">
          <div class="gptlm-support-choices gptlm-support-mode" role="group" aria-label="${escapeAttr(t("supportPaymentFrequency"))}">
            <button class="gptlm-support-choice${!oneTime ? " selected" : ""}" data-support-mode="monthly" aria-pressed="${!oneTime}" type="button">${t("monthlySupport")}</button>
            <button class="gptlm-support-choice${oneTime ? " selected" : ""}" data-support-mode="one_time" aria-pressed="${oneTime}" type="button">${t("oneTimeSupport")}</button>
          </div>
          <div class="gptlm-support-section-head"><div><span>${oneTime ? t("oneTimeSupportDescription") : t("monthlySupportDescription")}</span></div></div>
          <div class="gptlm-support-choices gptlm-support-amounts">${amountButtons}</div>${customAmountField}
          <button id="gptlm-support-subscribe" class="gptlm-btn gptlm-primary gptlm-support-primary" type="button" ${amount === "custom" && !customAmountValid ? "disabled" : ""}>${escapeHtml(primaryLabel)}</button>
        </section>
        <div class="gptlm-support-divider"><span>${t("orDivider")}</span></div>
        <section class="gptlm-support-section">
          <div class="gptlm-support-section-head"><div><strong>${t("cryptoSupport")}</strong><span>${t("cryptoSupportDescription")}</span></div></div>
          <div class="gptlm-support-choices gptlm-support-crypto-choices">${cryptoButtons}</div>
          <div class="gptlm-wallet-card">
            <div class="gptlm-wallet-meta"><span>${t("networkLabel")}</span><strong id="gptlm-support-network">${escapeHtml(selectedWallet.network)}</strong></div>
            <code id="gptlm-support-address">${escapeHtml(selectedWallet.address)}</code>
            <button id="gptlm-support-copy" class="gptlm-btn" type="button">${t("copyAddress")}</button>
          </div>
        </section>
      </div>
      <div class="gptlm-support-footer">
        <div class="gptlm-support-footer-copy">
          <label class="gptlm-support-optout" for="gptlm-support-optout"><input id="gptlm-support-optout" type="checkbox" ${state.supportPrefs.autoPromptDisabled ? "checked" : ""} /><span>${t("dontShowSupportPrompt")}</span></label>
          <p class="gptlm-support-optional">${t("supportOptionalNote")}</p>
        </div>
        <button class="gptlm-btn" data-close type="button">${t("closeButton")}</button>
      </div>`;

    modal.querySelector(".gptlm-support-body").scrollTop = priorScroll;
    modal.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
    modal.querySelectorAll("[data-support-mode]").forEach((button) => button.addEventListener("click", () => {
      state.supportMode = button.dataset.supportMode;
      openSupportModal({ automatic });
    }));
    modal.querySelectorAll("[data-support-amount]").forEach((button) => button.addEventListener("click", () => {
      state.supportAmount = button.dataset.supportAmount;
      openSupportModal({ automatic });
      if (button.dataset.supportAmount === "custom") {
        setTimeout(() => {
          const input = q("gptlm-support-custom-amount");
          input?.focus();
          input?.select();
        }, 0);
      }
    }));
    modal.querySelectorAll("[data-support-crypto]").forEach((button) => button.addEventListener("click", () => {
      state.supportCrypto = button.dataset.supportCrypto;
      openSupportModal({ automatic });
    }));
    const customInput = modal.querySelector("#gptlm-support-custom-amount");
    customInput?.addEventListener("input", () => {
      const value = Number(customInput.value);
      const valid = Number.isInteger(value) &&
        value >= SUPPORT_CONFIG.stripe.customMinAmount &&
        value <= SUPPORT_CONFIG.stripe.customMaxAmount;
      if (valid) state.supportCustomAmount = value;
      const subscribeButton = q("gptlm-support-subscribe");
      if (subscribeButton) {
        subscribeButton.disabled = !valid;
        subscribeButton.textContent = valid ? paymentLabel(value) : t("chooseCustomAmount");
      }
    });
    modal.querySelector("#gptlm-support-subscribe")?.addEventListener("click", openSupportCheckout);
    modal.querySelector("#gptlm-support-copy")?.addEventListener("click", copySupportAddress);
    modal.querySelector("#gptlm-support-optout")?.addEventListener("change", async (event) => {
      const disabled = Boolean(event.target.checked);
      state.supportPrefs.autoPromptDisabled = disabled;
      if (disabled) {
        state.supportPromptPending = false;
        if (state.supportPromptTimer) {
          clearTimeout(state.supportPromptTimer);
          state.supportPromptTimer = null;
        }
      }
      const saved = await persistSupportPreferences({ autoPromptDisabled: disabled });
      if (!saved.ok) {
        state.supportPrefs.autoPromptDisabled = !disabled;
        const checkbox = q("gptlm-support-optout");
        if (checkbox) checkbox.checked = !disabled;
        toast(userError(saved.error, "supportCheckoutFailed"), true);
      }
    });
  }

  async function persistSupportPreferences(patch) {
    const result = await bg({ type: "gptlm:set-support-preferences", preferences: patch });
    if (result.ok && result.supportPrefs) state.supportPrefs = { ...state.supportPrefs, ...result.supportPrefs };
    return result;
  }

  async function openSupportCheckout() {
    const amount = String(state.supportAmount || SUPPORT_CONFIG.stripe.defaultAmount);
    const customAmount = Number(state.supportCustomAmount || SUPPORT_CONFIG.stripe.customDefaultAmount);
    const result = await bg({
      type: "gptlm:open-support-checkout",
      amount,
      mode: state.supportMode === "one_time" ? "one_time" : "monthly",
      customAmount: amount === "custom" ? customAmount : undefined
    });
    if (!result.ok) toast(userError(result.error, "supportCheckoutFailed"), true);
  }

  async function copySupportAddress() {
    const wallet = SUPPORT_CONFIG.crypto.wallets[state.supportCrypto] || SUPPORT_CONFIG.crypto.wallets[SUPPORT_CONFIG.crypto.defaultCurrency];
    const button = q("gptlm-support-copy");
    try {
      await navigator.clipboard.writeText(wallet.address);
      if (button) button.textContent = t("copied");
      setTimeout(() => { if (button?.isConnected) button.textContent = t("copyAddress"); }, 1500);
    } catch {
      let copied = false;
      try {
        const textarea = document.createElement("textarea");
        textarea.value = wallet.address;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.append(textarea);
        textarea.select();
        copied = document.execCommand("copy");
        textarea.remove();
      } catch {}
      if (button) button.textContent = copied ? t("copied") : t("couldNotCopy");
      setTimeout(() => { if (button?.isConnected) button.textContent = t("copyAddress"); }, 1500);
    }
  }

  function openSettings() {
    state.modal = "settings";
    const backdrop = q("gptlm-modal-backdrop");
    const modal = q("gptlm-modal");
    openBackdrop(backdrop);
    modal.classList.remove("gptlm-modal-preview");
    const libraryOnlySettings = state.mode === "library" ? `
        <label class="gptlm-setting"><div><strong>${t("rowsPerPage")}</strong><span>${t("rowsPerPageDescription")}</span></div><select id="gptlm-setting-rows"><option value="50" ${state.settings.rowsPerPage===50?"selected":""}>50</option><option value="100" ${state.settings.rowsPerPage===100?"selected":""}>100</option><option value="250" ${state.settings.rowsPerPage===250?"selected":""}>250</option></select></label>
        <label class="gptlm-setting"><div><strong>${t("syncAutomatically")}</strong><span>${t("syncAutomaticallyDescription")}</span></div><span class="gptlm-switch-field"><input id="gptlm-setting-auto" type="checkbox" role="switch" aria-label="${escapeAttr(t("syncAutomatically"))}" ${state.settings.autoIndexOnOpen?"checked":""} /><span class="gptlm-switch-track" aria-hidden="true"></span></span></label>` : "";
    modal.innerHTML = `
      <div class="gptlm-modal-head"><div><h2>${t("settingsTitle")}</h2></div><button class="gptlm-close" data-close type="button" aria-label="${escapeAttr(t("closeButton"))}">×</button></div>
      <div class="gptlm-modal-body"><div class="gptlm-settings">
        <label class="gptlm-setting"><div><strong>${t("parallelDeletes")}</strong><span>${t("parallelDeletesDescription")}</span></div><input id="gptlm-setting-concurrency" type="number" min="1" max="30" value="${state.settings.deleteConcurrency}" /></label>
        <label class="gptlm-setting"><div><strong>${t("retries")}</strong><span>${t("retriesDescription")}</span></div><input id="gptlm-setting-retries" type="number" min="0" max="5" value="${state.settings.deleteMaxRetries}" /></label>
        ${libraryOnlySettings}
        <div class="gptlm-setting"><div><strong>${t("diagnosticsTitle")}</strong><span>${t("diagnosticsDescription")}</span></div><button class="gptlm-btn" id="gptlm-debug" type="button">${t("diagnosticsTitle")}${diagnostics.running ? " ●" : ""}</button></div>
      </div></div>
      <div class="gptlm-modal-footer"><button class="gptlm-btn" data-close type="button">${t("cancelButton")}</button><button class="gptlm-btn gptlm-primary" id="gptlm-save-settings" type="button">${t("saveButton")}</button></div>`;
    modal.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
    modal.querySelector("#gptlm-save-settings")?.addEventListener("click", saveSettings);
    modal.querySelector("#gptlm-debug")?.addEventListener("click", openDiagnostics);
  }
  function openDiagnostics() {
    state.modal="diagnostics";
    const modal=q("gptlm-modal");
    modal.innerHTML=`<div class="gptlm-modal-head"><h2>${t("diagnosticsTitle")}</h2><button class="gptlm-close" data-close type="button">×</button></div>
      <div class="gptlm-modal-body"><p>${t("diagnosticsDescription")}</p><p>${diagnostics.running?t("diagnosticsRecording"):diagnostics.available?t("diagnosticsReady"):t("diagnosticsIdle")}</p></div>
      <div class="gptlm-modal-footer"><button class="gptlm-btn" id="gptlm-debug-record" ${diagnostics.running?"disabled":""}>${t("diagnosticsRecord")}</button><button class="gptlm-btn" id="gptlm-debug-stop" ${!diagnostics.running?"disabled":""}>${t("stopButton")}</button><button class="gptlm-btn" id="gptlm-debug-download" ${!diagnostics.available?"disabled":""}>${t("downloadButton")}</button><button class="gptlm-btn gptlm-primary" id="gptlm-debug-report" ${!diagnostics.available||diagnostics.running?"disabled":""}>${t("diagnosticsReport")}</button></div>`;
    modal.querySelector("[data-close]").addEventListener("click",closeModal);
    modal.querySelector("#gptlm-debug-record").onclick=()=>{diagnostics.start();postToPage("gptlm:diagnostic-toggle",{enabled:true});q("gptlm-settings")?.classList.add("gptlm-debug-active");closeModal();};
    modal.querySelector("#gptlm-debug-stop").onclick=()=>{diagnostics.stop();postToPage("gptlm:diagnostic-toggle",{enabled:false});q("gptlm-settings")?.classList.remove("gptlm-debug-active");openDiagnostics();};
    modal.querySelector("#gptlm-debug-download").onclick=()=>{
      const url=URL.createObjectURL(new Blob([JSON.stringify(diagnostics.report(),null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="gsm-diagnostics.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    modal.querySelector("#gptlm-debug-report").onclick=async(event)=>{
      const button=event.currentTarget;button.disabled=true;
      const report=diagnostics.report();
      const result=await bg({type:"gptlm:open-diagnostic-report",report});
      button.disabled=false;
      if(!result.ok){toast(t("statusFailed"),true);return;}
      if(typeof result.fallbackBody!=="string")return;
      if(state.modal!=="diagnostics"||!button.isConnected)return;
      modal.innerHTML=`<div class="gptlm-modal-head"><h2>${t("diagnosticsReport")}</h2><button class="gptlm-close" data-close type="button">×</button></div><div class="gptlm-modal-body"><p>${t("diagnosticsDescription")}</p><pre dir="ltr" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:45vh;overflow:auto;text-align:start">${escapeHtml(result.fallbackBody)}</pre></div><div class="gptlm-modal-footer"><button class="gptlm-btn" data-close type="button">${t("cancelButton")}</button><button class="gptlm-btn gptlm-primary" id="gptlm-debug-confirm-report" type="button">${t("diagnosticsReport")}</button></div>`;
      modal.querySelectorAll("[data-close]").forEach(el=>el.addEventListener("click",openDiagnostics));
      modal.querySelector("#gptlm-debug-confirm-report").onclick=async(e)=>{
        const confirm=e.currentTarget;confirm.disabled=true;
        const opened=await bg({type:"gptlm:open-diagnostic-report",report,fallbackConfirmed:true});
        confirm.disabled=false;
        if(opened.ok)openDiagnostics();else toast(t("statusFailed"),true);
      };
    };

  }

  async function saveSettings() {
    const modal = q("gptlm-modal");
    const settings = {
      deleteConcurrency: Number(modal.querySelector("#gptlm-setting-concurrency")?.value),
      deleteMaxRetries: Number(modal.querySelector("#gptlm-setting-retries")?.value),
      rowsPerPage: state.mode === "library" ? Number(modal.querySelector("#gptlm-setting-rows")?.value) : state.settings.rowsPerPage,
      autoIndexOnOpen: state.mode === "library" ? Boolean(modal.querySelector("#gptlm-setting-auto")?.checked) : state.settings.autoIndexOnOpen
    };
    const result = await bg({ type: "gptlm:set-settings", settings });
    if (!result.ok) return toast(userError(result.error, "couldNotSaveSettings"), true);
    state.settings = result.settings;
    state.page = 1;
    closeModal();
    renderAll();
    toast(t("settingsSaved"));
  }

  function renderAll() {
    if (!state.root) return;
    if (state.mode === "project") renderProjectStatus();
    else { renderIndexStatus(); renderSourceControls(); renderViewControls(); }
    renderFolders();
    renderFilters();
    renderTable();
    renderSelection();
    renderOperationStrip();
    if (state.mode === "library") { applyLibraryVisibility(); applyNativeFilters(); }
  }

  function renderSourceControls() {
    const status = q("gptlm-source-status");
    if (status) {
      status.textContent = state.source === "all" ? "" : state.sourceLoading ? t("checkingForNewFiles") : state.sourceError ? t("libraryIndexFailedAfterRetries") : "";
      status.hidden = !status.textContent;
      status.title = state.sourceError ? t("libraryIndexFailedAfterRetries") : "";
    }
    for (const control of state.root?.querySelectorAll("[data-source]") || []) {
      const active = control.dataset.source === state.source;
      control.setAttribute("aria-pressed", String(active));
      control.classList.toggle("active", active);
    }
  }

  function renderViewControls() {
    if (state.mode !== "library") return;
    for (const view of ["grid", "list"]) {
      const button = q(`gptlm-${view}`);
      if (button) { button.disabled = false; button.setAttribute("aria-pressed", String(state.libraryView === view)); }
    }
    if (q("gptlm-sort")) q("gptlm-sort").value = state.sortKey;
    if (q("gptlm-sort-direction")) q("gptlm-sort-direction").textContent = state.sortDir === "asc" ? "↑" : "↓";
  }

  function applySortToView() {
    state.page = 1;
    renderTable();
    renderViewControls();
  }

  function renderProjectStatus() {
    if (!state.root || state.mode !== "project") return;
    const dot = q("gptlm-project-dot");
    const title = q("gptlm-project-title");
    const meta = q("gptlm-project-meta");
    const refresh = q("gptlm-refresh-project");
    if (!dot || !title || !meta || !refresh) return;

    dot.classList.toggle("ready", !state.projectLoading);
    if (state.projectLoading) {
      title.textContent = t("projectFilesLoading");
      meta.textContent = t("projectFilesNoCache");
    } else {
      title.textContent = t("projectFilesLoaded", [formatNumber(state.items.length)]);
      meta.textContent = t("projectFilesNoCache");
    }
    refresh.disabled = state.projectLoading || isDeleteActive();
  }

  function renderIndexStatus() {
    if (!state.root || state.mode !== "library") return;
    const dot = q("gptlm-index-dot");
    const title = q("gptlm-index-title");
    const meta = q("gptlm-index-meta");
    const progress = q("gptlm-index-progress");
    const fill = q("gptlm-index-fill");
    const button = q("gptlm-index");
    const clear = q("gptlm-clear-index");


    meta.title = "";
    if (state.indexing) {
      dot.classList.add("ready");
      title.textContent = state.indexing.stage === "folders" ? t("folderChecking") : t("syncingFullLibrary");
      if (state.indexing.stage === "folders") {
        const visible = providerVisibilityPredicate();
        const folders = validLibraryNodes().filter((item) => item.kind === "folder" &&
          !item.isRoot && !item.trashedAt && visible(item) && isLibraryDirectoryId(item.id));
        const ready = folders.filter((folder) => state.folderResults.has(folder.id)).length;
        meta.textContent = folders.length ? `${t("folderChecking")} ${formatNumber(ready)}/${formatNumber(folders.length)}` : t("folderChecking");
      } else if (state.indexing.retry) {
        meta.textContent = t("syncingFullLibrary");
      } else {
        meta.textContent = t("filesCached", [formatNumber(state.indexing.cachedStats.itemCount)]);
      }
      progress.hidden = false;
      progress.classList.add("indeterminate");
      fill.style.width = "34%";
      button.textContent = t("stopButton");
      button.classList.remove("gptlm-primary");
      clear.disabled = true;
    } else if (state.indexError) {
      dot.classList.toggle("ready", Boolean(state.items.length));
      title.textContent = t("syncInterrupted");
      meta.textContent = t("syncStoppedAfterRetries", [t("fullSync")]);
      meta.title = t("syncCouldNotContinue");
      progress.hidden = true;
      progress.classList.remove("indeterminate");
      button.textContent = t("fullSyncButton");
      button.classList.add("gptlm-primary");
      clear.disabled = !validLibraryFiles().length || isDeleteActive();
    } else if (validLibraryFiles().length || state.libraryNodes.some((item) => item.kind === "folder") || hasCompleteBaseline()) {
      dot.classList.add("ready");
      title.textContent = t("filesCached", [formatNumber(validLibraryFiles().length)]);
      const syncedAt = state.indexMeta?.lastSyncAt || state.indexMeta?.updatedAt || state.indexMeta?.completedAt;
      meta.textContent = syncedAt ? t("indexCachedMetaWithFull", [t("filesCached", [formatNumber(validLibraryFiles().length)]), relativeTime(syncedAt), state.indexMeta?.lastFullSyncAt ? relativeTime(state.indexMeta.lastFullSyncAt) : "—"]) : t("indexOnceBrowseLocally");
      progress.hidden = true;
      progress.classList.remove("indeterminate");
      button.textContent = t("fullSyncButton");
      button.classList.add("gptlm-primary");
      clear.disabled = isDeleteActive();
    } else {
      dot.classList.remove("ready");
      title.textContent = t("noIndexYet");
      meta.textContent = t("indexOnceBrowseLocally");
      progress.hidden = true;
      button.textContent = t("indexLibraryButton");
      button.classList.add("gptlm-primary");
      clear.disabled = true;
    }
    button.disabled = isDeleteActive();
  }

  function libraryFolderOptions() {
    const providerVisible = providerVisibilityPredicate();
    const folderMap = new Map(validLibraryNodes().filter((item) => item.kind === "folder" && !item.isRoot && !item.trashedAt && providerVisible(item) &&
      /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,160}$/.test(item.id || "") && !item.id.startsWith("gptlm_"))
      .map((item) => [item.id, item]));
    const folderPath = (folder) => {
      const names = [], seen = new Set();
      while (folder && !seen.has(folder.id) && names.length < 15) {
        names.unshift(folder.name);
        seen.add(folder.id);
        folder = folderMap.get(folder.parentDirectoryId);
      }
      return names.join(" / ");
    };
    return [...folderMap.values()].map((folder) => [folder.id, folderPath(folder)])
      .sort((a, b) => a[1].localeCompare(b[1], UI_LOCALE, { sensitivity: "base" }));
  }

  function libraryRootId() {
    const knownRoot = state.libraryNodes.find((item) => item.kind === "folder" && item.isRoot);
    if (knownRoot) return knownRoot.id;
    // Only explicit root markers (including observed root-level membership) are authority.
    return "";
  }

  function folderOptionsMarkup({ includeRoot = true } = {}) {
    const root = includeRoot ? `<option value="">${escapeHtml(t("folderRootOption"))}</option>` : "";
    return root + libraryFolderOptions().map(([id, label]) => `<option value="${escapeAttr(id)}">${escapeHtml(label)}</option>`).join("");
  }

  let folderRenderQueued = false;
  function scheduleFolderRender() {
    if (folderRenderQueued || state.mode !== "library") return;
    folderRenderQueued = true;
    requestAnimationFrame(() => {
      folderRenderQueued = false;
      if (state.mode === "library" && state.mounted) renderAll();
    });
  }

  function writeFolderItem(item) {
    const previous = state.libraryNodes.find((node) => node.id === item.id);
    const merged = mergeLibraryItem(previous, item);
    if (state.indexing) {
      updateSyncStats(state.indexing, state.indexing.cache.get(merged.id), merged);
      state.indexing.cache.set(merged.id, merged);
      state.indexing.seenIds.add(merged.id);
    }
    state.libraryNodes = [...state.libraryNodes.filter((node) => node.id !== item.id), merged];
    state.libraryItems = state.libraryNodes.filter((node) => node.kind === "file");
    if (state.mode === "library") state.items = state.libraryItems;
    const accountId = state.accountId;
    state.observedWrite = state.observedWrite.then(async () => {
      const result = await bg({ type: "gptlm:cache-batch", items: [merged], accountId });
      if (!result.ok) throw new Error(result.error || "Could not save Library changes.");
    }).catch((error) => console.warn("[GPT Space Manager] Folder cache:", error));
    scheduleFolderRender();
  }

  function onFolderCreated({ requestId, item } = {}) {
    if (!item?.id || item.kind !== "folder") return;
    writeFolderItem(item);
    state.recentFolderCreates.set(item.id, { parentDirectoryId: item.parentDirectoryId, at: Date.now() });
    state.lastFolderResults.get(item.parentDirectoryId)?.add(item.id);
    void invalidateScans([item.parentDirectoryId]);
    queueUnknownFolderScans();
    state.showFolders = true;
    const current = state.folderId === "__root__" ? libraryRootId() : state.folderId;
    if (current && item.parentDirectoryId === current) state.folderResults.get(current)?.add(item.id);
    refreshFolders();
    if (requestId && state.folderMutation?.requestId === requestId) {
      state.folderMutation = null;
      closeModal();
      toast(t("folderCreated"));
    }
  }

  function onFolderUpdated({ requestId, item } = {}) {
    if (!item?.id || item.kind !== "folder" || item.isRoot) return;
    const existing = state.libraryNodes.find((node) => node.id === item.id);
    if (existing && item.name !== existing.name) state.pendingFolderNames.set(item.id, { name: item.name, at: Date.now() });
    if (existing && item.parentDirectoryId !== existing.parentDirectoryId) {
      state.pendingMoves.set(item.id, { directoryId: item.parentDirectoryId, at: Date.now() });
      state.lastFolderResults.get(existing.parentDirectoryId)?.delete(item.id);
      state.lastFolderResults.get(item.parentDirectoryId)?.add(item.id);
      void invalidateScans([existing.parentDirectoryId, item.parentDirectoryId]);
    }
    const recentCreate = state.recentFolderCreates.get(item.id);
    if (recentCreate) recentCreate.parentDirectoryId = item.parentDirectoryId;
    writeFolderItem(item);
    refreshFolders();
    if (requestId && state.folderMutation?.requestId === requestId) {
      state.folderMutation = null;
      closeModal();
      toast(t("folderUpdated"));
    }
  }

  function onLibraryFileMoved({ requestId, id, directoryId } = {}) {
    if (!id || !directoryId) return;
    const item = state.libraryNodes.find((node) => node.id === id && node.kind === "file");
    if (!item) return;
    state.lastFolderResults.get(item.parentDirectoryId)?.delete(id);
    state.lastFolderResults.get(directoryId)?.add(id);
    state.pendingMoves.set(id, { directoryId, at: Date.now() });
    void invalidateScans([item.parentDirectoryId, directoryId]);
    writeFolderItem({ ...item, parentDirectoryId: directoryId, parentDirectoryKnown: true });
    if (requestId && state.folderMutation?.requestId === requestId) {
      state.selected.delete(id);
      renderSelection();
    }
  }

  function onMoveProgress({ requestId, completed, failed, total } = {}) {
    if (state.folderMutation?.requestId !== requestId || state.folderMutation.kind !== "move") return;
    const status = q("gptlm-folder-status");
    if (status) status.textContent = `${formatNumber(completed + failed)} / ${formatNumber(total)} · ${t("statusFailed")}: ${formatNumber(failed)}`;
  }

  function onMoveComplete({ requestId, completed, failed, skipped } = {}) {
    if (state.folderMutation?.requestId !== requestId || state.folderMutation.kind !== "move") return;
    state.folderMutation = null;
    if (state.modal === "folder-move") closeModal();
    renderAll();
    const moved = t("filesMoved", [formatNumber(completed?.length || 0)]);
    if (failed?.length || skipped) toast(`${moved} · ${t("statusFailed")}: ${formatNumber(failed?.length || 0)}${skipped ? ` · ${t("filesSkipped", [formatNumber(skipped)])}` : ""}`, true);
    else toast(moved);
  }

  function onFolderMutationError({ requestId, error } = {}) {
    if (state.folderMutation?.requestId !== requestId) return;
    state.folderMutation = null;
    const submit = q("gptlm-folder-submit");
    if (submit) submit.disabled = false;
    const status = q("gptlm-folder-status");
    const failure = userError(error, "folderOperationFailed");
    if (status) status.textContent = failure;
    renderSelection();
    toast(failure, true);
  }

  function openFolderCreateDialog(parentId = state.folderId) {
    if (state.mode !== "library" || state.folderMutation) return;
    state.modal = "folder-create";
    const backdrop = q("gptlm-modal-backdrop"), modal = q("gptlm-modal");
    openBackdrop(backdrop);
    modal.innerHTML = `
      <div class="gptlm-modal-head"><div><h2>${t("newFolder")}</h2></div><button class="gptlm-close" data-close type="button">×</button></div>
      <form id="gptlm-folder-form"><div class="gptlm-modal-body gptlm-folder-form">
        <label>${t("folderName")}<input id="gptlm-folder-name" required maxlength="128" autocomplete="off" /></label>
        <label>${t("folderLocation")}<select id="gptlm-folder-parent" class="gptlm-folder-select">${folderOptionsMarkup()}</select></label>
        <p id="gptlm-folder-status" aria-live="polite"></p>
      </div><div class="gptlm-modal-footer"><button class="gptlm-btn" data-close type="button">${t("cancelButton")}</button>
        <button class="gptlm-btn gptlm-primary" id="gptlm-folder-submit" type="submit">${t("newFolder")}</button></div></form>`;
    modal.querySelector("#gptlm-folder-parent").value = parentId && parentId !== "__root__" ? parentId : "";
    modal.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
    modal.querySelector("#gptlm-folder-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const name = modal.querySelector("#gptlm-folder-name").value.trim();
      const parentDirectoryId = modal.querySelector("#gptlm-folder-parent").value || null;
      if (!name || name.length > 128 || /[\/\x00-\x1f]/.test(name)) {
        modal.querySelector("#gptlm-folder-status").textContent = t("folderInvalidName"); return;
      }
      const requestId = crypto.randomUUID();
      state.folderMutation = { requestId, kind: "create" };
      modal.querySelector("#gptlm-folder-submit").disabled = true;
      modal.querySelector("#gptlm-folder-status").textContent = t("folderBusy");
      postToPage("gptlm:create-folder", { requestId, name, parentDirectoryId });
    });
    modal.querySelector("#gptlm-folder-name").focus();
  }

  function isMovableFile(item) {
    return item?.kind === "file" && !item.trashedAt && /^libfile_[a-z0-9_-]+$/i.test(item.remoteToken || item.id || "");
  }

  function isMoveDestination(item) {
    return item?.kind === "folder" && !item.isRoot && !item.trashedAt && isLibraryDirectoryId(item.id);
  }

  function markFileDragAndDrop(container, item) {
    if (state.mode !== "library") return;
    if (isMovableFile(item)) {
      for (const handle of container.querySelectorAll("[data-open-file]")) {
        handle.draggable = true;
        handle.dataset.gptlmDragFile = "";
        for (const image of handle.querySelectorAll("img")) image.draggable = false;
      }
    } else if (isMoveDestination(item)) container.dataset.gptlmDropFolder = "";
  }

  // Native HTML drag events; only an active in-manager drag can submit a move.
  // Never read file paths, text payloads or external drag data.
  function bindFileDragAndDrop(root) {
    const mime = "application/x-gptlm-file-move";
    let drag = null, highlighted = null, dragListeners = null;
    const clearHighlight = () => {
      highlighted?.classList.remove("gptlm-drop-target");
      highlighted = null;
    };
    const clear = () => {
      scroller.stop();
      dragListeners?.abort();
      dragListeners = null;
      clearHighlight();
      drag = null;
      root.classList.remove("gptlm-file-dragging");
      if (state.root === root && state.dragRenderPending) {
        state.dragRenderPending = false;
        queueMicrotask(() => { if (state.root === root && root.isConnected) renderTable(); });
      }
    };
    const canMove = () => state.root === root && state.mode === "library" && !state.nativeView &&
      !state.runtimeInvalidated && state.authReady && Boolean(state.accountId) &&
      state.accountId === currentAccountId() && !state.indexing && !isDeleteActive() && !state.folderMutation && !state.modal;
    const validTarget = hit => {
      if (!drag || !canMove() || drag.accountId !== state.accountId) return null;
      const element = hit?.closest?.("[data-gptlm-drop-folder][data-item-id]");
      if (!element || !root.contains(element)) return null;
      const byId = new Map(state.libraryNodes.map(item => [item.id, item]));
      const folder = byId.get(element.dataset.itemId);
      if (!isMoveDestination(folder) || !providerVisibilityPredicate()(folder)) return null;
      const files = drag.ids.map(id => byId.get(id));
      if (!files.every(isMovableFile)) return null;
      const moving = files.filter(file => file.parentDirectoryId !== folder.id);
      return moving.length ? { element, folder, files: moving } : null;
    };
    const validDrop = event => event.isTrusted && event.dataTransfer?.types.includes(mime) ? validTarget(event.target) : null;
    const highlight = target => {
      if (highlighted !== target?.element) clearHighlight();
      if (target) {
        highlighted = target.element;
        highlighted.classList.add("gptlm-drop-target");
      }
    };
    const scroller = createDragScroller(root, () => Boolean(drag) && canMove() && drag.accountId === state.accountId,
      hit => { if (hit?.closest("[data-gptlm-drop-folder][data-item-id]") !== highlighted) highlight(validTarget(hit)); });
    root.addEventListener("dragstart", event => {
      clear();
      const handle = event.target?.closest?.("[data-gptlm-drag-file]");
      if (!handle) return;
      if (!event.isTrusted || !canMove() || !event.dataTransfer) { event.preventDefault(); return; }
      const id = handle.closest("[data-item-id]")?.dataset.itemId;
      const item = validLibraryNodes().find(file => file.id === id);
      if (!isMovableFile(item)) { event.preventDefault(); return; }
      const files = state.selected.has(id) ? selectedItems() : [item];
      if (!files.length || !files.every(isMovableFile) || files.length > 250) {
        event.preventDefault();
        toast(t(files.length > 250 ? "moveLimit" : "moveOnlyFiles"), true);
        return;
      }
      drag = { accountId: state.accountId, ids: files.map(file => file.id) };
      event.dataTransfer.setData(mime, "move");
      event.dataTransfer.effectAllowed = "move";
      root.classList.add("gptlm-file-dragging");
      dragListeners = new AbortController();
      const signal = dragListeners.signal;
      // Listen only for the lifetime of this drag, including outside-root cancellation.
      window.addEventListener("dragend", clear, { capture: true, signal });
      window.addEventListener("drop", e => {
        if (root.contains(e.target)) return;
        if (e.dataTransfer?.types.includes(mime)) { e.preventDefault(); e.stopPropagation(); }
        clear();
      }, { capture: true, signal });
      window.addEventListener("pagehide", clear, { signal });
      document.addEventListener("visibilitychange", () => { if (document.hidden) clear(); }, { signal });
      root.addEventListener("wheel", scroller.wheel, { passive: false, capture: true, signal });
      event.stopPropagation();
    });
    root.addEventListener("dragover", event => {
      if (!drag || !event.dataTransfer?.types.includes(mime)) return;
      // Block native page drop handling for internal drags, even on invalid targets.
      event.preventDefault(); event.stopPropagation();
      const target = validDrop(event);
      event.dataTransfer.dropEffect = target ? "move" : "none";
      highlight(target);
      if (event.isTrusted && canMove()) scroller.update(event);
    });
    root.addEventListener("dragleave", event => {
      if (highlighted && !highlighted.contains(event.relatedTarget)) clearHighlight();
      const next = event.relatedTarget || document.elementFromPoint(event.clientX, event.clientY);
      if (!root.contains(next)) scroller.stop();
    });
    root.addEventListener("drop", event => {
      if (!drag || !event.dataTransfer?.types.includes(mime)) return;
      event.preventDefault(); event.stopPropagation();
      const target = validDrop(event);
      clear();
      if (target && startFileMove(target.files, target.folder.id)) toast(t("folderBusy"));
    });
    root.addEventListener("dragend", clear);
    root.addEventListener("gptlm:cancel-file-drag", clear);
  }

  function startFileMove(files, directoryId) {
    if (state.mode !== "library" || state.folderMutation || isDeleteActive() || state.indexing ||
        !files.length || files.length > 250 || !files.every(isMovableFile) || !isLibraryDirectoryId(directoryId)) return false;
    const requestId = crypto.randomUUID();
    state.folderMutation = { requestId, kind: "move" };
    renderSelection();
    postToPage("gptlm:move-files", { requestId, fileIds: files.map(file => file.remoteToken || file.id), directoryId });
    return true;
  }

  function openMoveDialog(items) {
    if (state.mode !== "library" || state.folderMutation) return;
    const files = items.filter(isMovableFile);
    if (!files.length || files.length !== items.length) return toast(t("moveOnlyFiles"), true);
    if (files.length > 250) return toast(t("moveLimit"), true);
    const options = libraryFolderOptions();
    const rootId = libraryRootId();
    if (!options.length && !rootId) return toast(t("moveNoFolders"), true);
    state.modal = "folder-move";
    const backdrop = q("gptlm-modal-backdrop"), modal = q("gptlm-modal");
    openBackdrop(backdrop);
    modal.innerHTML = `
      <div class="gptlm-modal-head"><div><h2>${t("moveToFolder")}</h2><p>${countMessage("fileSelected", "filesSelected", files.length)}</p></div><button class="gptlm-close" data-close type="button">×</button></div>
      <form id="gptlm-folder-form"><div class="gptlm-modal-body gptlm-folder-form">
        <label>${t("folderLocation")}<select id="gptlm-folder-parent" class="gptlm-folder-select" required>
          ${rootId ? `<option value="${escapeAttr(rootId)}">${escapeHtml(t("folderRootOption"))}</option>` : ""}
          ${options.map(([id, label]) => `<option value="${escapeAttr(id)}">${escapeHtml(label)}</option>`).join("")}</select></label>
        <p id="gptlm-folder-status" aria-live="polite"></p>
      </div><div class="gptlm-modal-footer"><button class="gptlm-btn" data-close type="button">${t("cancelButton")}</button>
        <button class="gptlm-btn gptlm-primary" id="gptlm-folder-submit" type="submit">${t("moveToFolder")}</button></div></form>`;
    const select = modal.querySelector("#gptlm-folder-parent");
    if (files.length === 1) {
      const parent = files[0].parentDirectoryId;
      const other = [...select.options].find((opt) => opt.value !== parent);
      if (other) select.value = other.value;
    }
    modal.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
    modal.querySelector("#gptlm-folder-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const directoryId = select.value;
      if (!directoryId) return;
      if (startFileMove(files, directoryId)) {
        modal.querySelector("#gptlm-folder-submit").disabled = true;
        modal.querySelector("#gptlm-folder-status").textContent = t("folderBusy");
      }
    });
  }

  function folderDescendantIds(id) {
    const children = new Map();
    for (const folder of validLibraryNodes()) {
      if (folder.kind !== "folder") continue;
      if (!children.has(folder.parentDirectoryId)) children.set(folder.parentDirectoryId, []);
      children.get(folder.parentDirectoryId).push(folder.id);
    }
    const found = new Set([id]);
    const queue = [id];
    for (let i = 0; i < queue.length; i++) {
      for (const child of children.get(queue[i]) || []) {
        if (found.has(child)) continue;
        found.add(child);
        queue.push(child);
      }
    }
    return found;
  }

  function openFolderUpdateDialog(item, kind) {
    if (state.mode !== "library" || state.folderMutation || item?.kind !== "folder" || item.isRoot ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,160}$/.test(item.id || "") || item.id.startsWith("gptlm_") ||
      !["rename", "move-folder"].includes(kind)) return;
    const renaming = kind === "rename";
    const rootId = libraryRootId();
    const forbidden = folderDescendantIds(item.id);
    const destinations = libraryFolderOptions().filter(([id]) => !forbidden.has(id));
    if (!renaming && !rootId && !destinations.length) return toast(t("moveNoFolders"), true);
    const backdrop = q("gptlm-modal-backdrop"), modal = q("gptlm-modal");
    state.modal = kind;
    openBackdrop(backdrop);
    const title = renaming ? t("renameFolder") : t("moveToFolder");
    const input = renaming
      ? `<label>${t("folderName")}<input id="gptlm-folder-name" value="${escapeAttr(item.name)}" maxlength="128" autocomplete="off" required /></label>`
      : `<label>${t("folderLocation")}<select id="gptlm-folder-parent" class="gptlm-folder-select" required>
        ${rootId && !forbidden.has(rootId) ? `<option value="${escapeAttr(rootId)}">${escapeHtml(t("folderRootOption"))}</option>` : ""}
        ${destinations.map(([id, label]) => `<option value="${escapeAttr(id)}">${escapeHtml(label)}</option>`).join("")}</select></label>`;
    modal.innerHTML = `<div class="gptlm-modal-head"><div><h2>${title}</h2><p>${escapeHtml(item.name)}</p></div>
      <button class="gptlm-close" data-close type="button">×</button></div>
      <form id="gptlm-folder-form"><div class="gptlm-modal-body gptlm-folder-form">${input}
      <p id="gptlm-folder-status" aria-live="polite"></p></div><div class="gptlm-modal-footer">
      <button class="gptlm-btn" data-close type="button">${t("cancelButton")}</button>
      <button class="gptlm-btn gptlm-primary" id="gptlm-folder-submit" type="submit">${title}</button></div></form>`;
    modal.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", closeModal));
    if (renaming) modal.querySelector("#gptlm-folder-name").select();
    else {
      const select = modal.querySelector("#gptlm-folder-parent");
      if ([...select.options].some((option) => option.value === item.parentDirectoryId)) select.value = item.parentDirectoryId;
      if (select.value === item.parentDirectoryId) {
        const alternative = [...select.options].find((option) => option.value !== item.parentDirectoryId);
        if (alternative) select.value = alternative.value;
      }
    }
    modal.querySelector("#gptlm-folder-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const name = renaming ? modal.querySelector("#gptlm-folder-name").value.trim() : "";
      const parentDirectoryId = renaming ? "" : modal.querySelector("#gptlm-folder-parent").value;
      if (renaming && (!name || name.length > 128 || /[\/\x00-\x1f]/.test(name))) {
        modal.querySelector("#gptlm-folder-status").textContent = t("folderInvalidName"); return;
      }
      if ((renaming && name === item.name) || (!renaming && parentDirectoryId === item.parentDirectoryId)) {
        closeModal(); return;
      }
      if (!renaming && (!parentDirectoryId || forbidden.has(parentDirectoryId))) {
        modal.querySelector("#gptlm-folder-status").textContent = t("folderInvalidDestination"); return;
      }
      const requestId = crypto.randomUUID();
      state.folderMutation = { requestId, kind };
      modal.querySelector("#gptlm-folder-submit").disabled = true;
      modal.querySelector("#gptlm-folder-status").textContent = t("folderBusy");
      postToPage("gptlm:update-folder", { requestId, folderId: item.id,
        ...(renaming ? { name } : { parentDirectoryId }) });
    });
  }

  function openFolderDeleteDialog(item) {
    if (state.mode !== "library" || item?.kind !== "folder" || item.isRoot || state.folderMutation) return;
    if (!state.libraryNodes.some((folder) => folder.id === item.id && folder.kind === "folder" && !folder.isRoot)) return;
    state.modal = "folder-delete-review";
    const backdrop = q("gptlm-modal-backdrop"), modal = q("gptlm-modal");
    if (!backdrop || !modal) return;
    openBackdrop(backdrop);
    modal.classList.remove("gptlm-modal-preview", "gptlm-support-modal");
    modal.innerHTML = `<div class="gptlm-modal-head"><div><h2>${t("deleteFolder")}</h2>
      <p>${escapeHtml(item.name)}</p></div><button class="gptlm-close" type="button" data-close aria-label="${escapeAttr(t("closeButton"))}">×</button></div>
      <div class="gptlm-modal-body"><p>${t("deleteFolderWarning")}</p>
      <p id="gptlm-folder-status" aria-live="polite"></p></div>
      <div class="gptlm-modal-footer"><button class="gptlm-btn" type="button" data-close>${t("cancelButton")}</button>
      <button class="gptlm-btn gptlm-danger" type="button" id="gptlm-confirm-folder-delete">${t("deleteFolder")}</button></div>`;
    modal.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", closeModal));
    modal.querySelector("#gptlm-confirm-folder-delete").addEventListener("click", (event) => {
      if (state.folderMutation) return;
      const requestId = crypto.randomUUID();
      state.folderMutation = { requestId, kind: "delete", id: item.id };
      event.currentTarget.disabled = true;
      modal.querySelector("#gptlm-folder-status").textContent = t("deleteStateDeleting");
      postToPage("gptlm:delete-folder", { requestId, folderId: item.id, isRoot: item.isRoot });
    });
  }

  function positionLibraryActionMenu(menu, anchor) {
    const viewport = window.visualViewport;
    const viewportLeft = viewport?.offsetLeft || 0;
    const viewportTop = viewport?.offsetTop || 0;
    const viewportWidth = viewport?.width || window.innerWidth;
    const viewportHeight = viewport?.height || window.innerHeight;
    const inset = 8;
    const gap = 4;
    const rect = anchor.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const minLeft = viewportLeft + inset;
    const maxLeft = Math.max(minLeft, viewportLeft + viewportWidth - width - inset);
    const minTop = viewportTop + inset;
    const maxTop = Math.max(minTop, viewportTop + viewportHeight - height - inset);

    // Keep the menu visually attached to the trigger: right edges align and
    // the menu opens below when possible, otherwise it flips above.
    const preferredLeft = rect.right - width;
    const below = rect.bottom + gap;
    const above = rect.top - gap - height;
    const preferredTop = below <= maxTop || above < minTop ? below : above;
    menu.style.left = `${Math.min(maxLeft, Math.max(minLeft, preferredLeft))}px`;
    menu.style.top = `${Math.min(maxTop, Math.max(minTop, preferredTop))}px`;
  }

  function openLibraryActionMenu(item, anchor) {
    document.querySelector("#gptlm-row-actions-popover")?.remove();
    if (state.mode !== "library") return;
    if (item.kind === "artifact" || item.kind === "native") {
      if (!openNativeSpaceActions(item.id, anchor)) openLibraryItem(item);
      return;
    }
    const menu = document.createElement("div");
    menu.id = "gptlm-row-actions-popover";
    menu.className = "gptlm-row-actions-popover";
    menu.setAttribute("role", "menu");
    menu.lang = UI_LOCALE;
    menu.dir = UI_DIR;
    menu.innerHTML = item.kind === "folder" ? `
      <button role="menuitem" data-open type="button">${t("openButton")}</button>
      <button role="menuitem" data-create type="button">${t("newFolder")}</button>
      ${item.isRoot ? "" : `<button role="menuitem" data-rename-folder type="button">${t("renameFolder")}</button>
      <button role="menuitem" data-move-folder type="button">${t("moveToFolder")}</button>
      <button role="menuitem" data-delete-folder type="button">${t("deleteFolder")}…</button>`}
      ` : `
      <button role="menuitem" data-open type="button">${t("openButton")}</button>
      <button role="menuitem" data-move type="button">${t("moveToFolder")}</button>
      <button role="menuitem" data-star type="button">${isStarred(item) ? t("unstarButton") : t("starButton")}</button>
      ${isSpacesHome() ? `<button role="menuitem" data-space-actions type="button">${t("spaceMoreActions")}</button>` : ""}
      `;
    // The menu lives outside #gptlm-root. Copy its resolved theme tokens so
    // the portaled surface stays opaque and readable in both site themes.
    if (state.root) {
      const theme = getComputedStyle(state.root);
      for (const name of ["--gptlm-surface-2", "--gptlm-text", "--gptlm-muted",
                          "--gptlm-border-heavy", "--gptlm-hover"]) {
        const value = theme.getPropertyValue(name).trim();
        if (value) menu.style.setProperty(name, value);
      }
    }
    // Portal to body so position:fixed always uses viewport coordinates, even
    // when ChatGPT adds transformed or clipped ancestors around Library.
    document.body.append(menu);
    const reposition = () => {
      if (!menu.isConnected || !anchor.isConnected) return close();
      positionLibraryActionMenu(menu, anchor);
    };
    const close = () => {
      menu.remove();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      window.visualViewport?.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("scroll", reposition);
    };
    const outside = (event) => { if (!menu.contains(event.target) && event.target !== anchor) close(); };
    const escape = (event) => { if (event.key === "Escape") close(); };
    reposition();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    window.visualViewport?.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("scroll", reposition);
    menu.querySelector("[data-open]")?.addEventListener("click", () => { close(); openLibraryItem(item); });
    menu.querySelector("[data-create]")?.addEventListener("click", () => { close(); openFolderCreateDialog(item.id); });
    menu.querySelector("[data-rename-folder]")?.addEventListener("click", () => { close(); openFolderUpdateDialog(item, "rename"); });
    menu.querySelector("[data-move-folder]")?.addEventListener("click", () => { close(); openFolderUpdateDialog(item, "move-folder"); });
    menu.querySelector("[data-delete-folder]")?.addEventListener("click", () => { close(); openFolderDeleteDialog(item); });
    menu.querySelector("[data-move]")?.addEventListener("click", () => { close(); openMoveDialog([item]); });
    menu.querySelector("[data-star]")?.addEventListener("click", () => { close(); void toggleStar(item); });
    menu.querySelector("[data-space-actions]")?.addEventListener("click", () => { close(); if (!openNativeSpaceActions(item.id, anchor)) toast(t("spaceNativeUnavailable"), true); });
    menu.querySelector("button")?.focus();
  }

  function renderFolders() {
    const select = q("gptlm-folder");
    if (!select) return;
    const bar = select.closest(".gptlm-folder-bar");
    if (bar) bar.hidden = state.mode !== "library";
    const toggle = q("gptlm-show-folders");
    if (toggle) {
      toggle.textContent = t(state.showFolders ? "hideFolders" : "showFolders");
      toggle.setAttribute("aria-pressed", String(state.showFolders));
      toggle.setAttribute("aria-label", toggle.textContent);
    }
    renderFolderStatus();
    if (q("gptlm-folder-up")) q("gptlm-folder-up").hidden = !state.folderId || state.folderId === "__root__";
    const options = [["", t("folderAllOption")], ...libraryFolderOptions()];
    const known = new Set(options.map(([id]) => id));
    if (state.folderId && !known.has(state.folderId)) options.push([state.folderId, t("folderUnknownOption")]);
    // Unfiled is an explicit filter: preserve native root directories as ordinary files.
    options.push(["__root__", t("folderRootOption")]);
    const signature = JSON.stringify(options);
    if (select.dataset.optionsSignature === signature) { select.value = state.folderId; return; }
    select.innerHTML = options.map(([id, name]) => `<option value="${escapeAttr(id)}">${escapeHtml(name)}</option>`).join("");
    select.value = state.folderId;
    select.dataset.optionsSignature = signature;
  }

  function renderFilters() {
    if (!state.root) return;
    renderSpaceSections();
    const providerVisible = providerVisibilityPredicate();
    const files = state.mode === "library" ? spaceItems().filter(item=>!item.isRoot && !item.trashedAt && providerVisible(item)) : state.items;
    const counts = Object.fromEntries(FILTERS.map((filter) => [filter, files.filter((item) => matchesFilter(item, filter)).length]));
    const labels = { all:t("filterAll"), zips:t("filterZip"), images:t("filterImages"), pdfs:t("filterPdfs"), documents:t("filterDocuments"), spreadsheets:t("filterSpreadsheets"), presentations:t("filterPresentations"), archives:t("filterArchives"), code:t("filterCode"), audio:t("filterAudio"), video:t("filterVideo"), other:t("filterOther") };
    q("gptlm-filters").innerHTML = FILTERS.map((filter) => {
      const active = filter === "all" ? state.filters.size === 0 : state.filters.has(filter);
      return `<button class="gptlm-filter ${active ? "active" : ""}" data-filter="${filter}" type="button" aria-pressed="${active}">${labels[filter]} <span class="gptlm-filter-count">${formatNumber(counts[filter])}</span></button>`;
    }).join("");
    q("gptlm-filters").querySelectorAll("[data-filter]").forEach((button) => button.addEventListener("click", () => {
      const filter = button.dataset.filter;
      if (filter === "all") state.filters.clear();
      else if (state.filters.has(filter)) state.filters.delete(filter);
      else state.filters.add(filter);
      state.page = 1;
      renderFilters();
      if (state.mode === "library" && state.nativeView) applyNativeFilters();
      else renderTable();
    }));
  }

  function renderTable({ append = false } = {}) {
    if (!state.root) return;
    const dragging = state.root.classList.contains("gptlm-file-dragging");
    // Native drags depend on their original DOM node. Defer background refreshes
    // until drop/cancel, but let infinite pagination append stable new rows.
    if (dragging && !append) { state.dragRenderPending = true; return; }
    const gridActive = state.mode === "library" && state.libraryView === "grid" && !state.nativeView;
    const listActive = !gridActive && !state.nativeView;
    const grid = q("gptlm-card-grid");
    const gridHeader = q("gptlm-grid-header");
    const table = state.root.querySelector(".gptlm-table");
    const rows = listActive && state.mode === "library" ? visibleTreeItems() : visibleItems();
    const totalPages = state.mode === "project" ? 1 : Math.max(1, Math.ceil(rows.length / state.settings.rowsPerPage));
    state.page = Math.min(state.page, totalPages);
    const limit = state.mode === "project" ? rows.length : state.page * state.settings.rowsPerPage;
    const pageRows = rows.slice(0, limit);
    const view = gridActive ? "grid" : listActive ? "list" : "native";
    const canAppend = append && view === state.renderedView &&
      state.renderedIds.length < pageRows.length &&
      state.renderedIds.every((id, index) => pageRows[index]?.id === id);
    if (dragging && !canAppend) { state.dragRenderPending = true; return; }
    // Set the view before touching rows: native pagination, cache updates and
    // a click on the view switch must all obey the same visibility contract.
    state.root.dataset.view = gridActive ? "grid" : listActive ? "list" : "native";
    grid.hidden = !gridActive;
    if (gridHeader) gridHeader.hidden = !gridActive;
    table.hidden = !listActive;
    table.setAttribute("role", listActive && state.mode === "library" ? "treegrid" : "table");
    const appendFrom = canAppend ? state.renderedIds.length : 0;
    const tbody = q("gptlm-tbody");
    const empty = q("gptlm-empty");
    if (!canAppend) tbody.replaceChildren();

    // One shared calculation for List and Grid; the current filter must not change totals.
    const folderTotals = state.mode === "library"
      ? calculateFolderTotals(validLibraryNodes(), state.folderResults, providerVisibilityPredicate())
      : new Map();
    const folderNames = new Map(state.libraryNodes.filter((item) => item.kind === "folder" && !item.isRoot)
      .map((folder) => [folder.id, folder.name]));
    const folderParents = new Map(state.libraryNodes.filter((item) => item.kind === "folder")
      .map((folder) => [folder.id, folder.parentDirectoryId || ""]));
    const folderPathLabel = (parentId, { limit = 4 } = {}) => {
      if (!parentId) return "";
      const segments = [];
      const seen = new Set();
      let currentId = parentId;
      while (currentId && !seen.has(currentId) && folderNames.has(currentId)) {
        seen.add(currentId);
        const name = folderNames.get(currentId);
        if (name) segments.unshift(name);
        currentId = folderParents.get(currentId) || "";
      }
      if (!segments.length) return "";
      if (segments.length <= limit) return segments.join(" ▸ ");
      return `… ▸ ${segments.slice(-(limit - 1)).join(" ▸ ")}`;
    };
    for (const item of listActive ? pageRows.slice(appendFrom) : []) {
      const tr = document.createElement("tr");
      tr.dataset.itemId = item.id;
      if (state.selected.has(item.id) || state.treeSelectedFolderId === item.id) tr.classList.add("selected");
      if (item.treeDepth != null) tr.setAttribute("aria-level", String(item.treeDepth + 1));
      const folderRow = state.mode === "library" && item.kind === "folder";
      const isExpanded = folderRow && state.treeExpanded.has(item.id);
      if (folderRow) tr.setAttribute("aria-expanded", String(isExpanded));
      const treePath = state.mode === "library" && item.treeDepth != null && item.treeDepth > 0
        ? folderPathLabel(item.parentDirectoryId) : "";
      const scan = folderRow ? state.folderResults.get(item.id) : null;
      const scanLabel = folderRow ? (!isLibraryDirectoryId(item.id) ? t("spaceNativeUnavailable") :
        scan ? (scan.size ? t("folderContents", [formatNumber(scan.size)]) : t("emptyFolder")) :
        treeJobForFolder(item.id) !== undefined ? t("folderChecking") :
        state.crawlFailures.has(item.id) ? t("folderOperationFailed") :
        state.crawlRetryAt.has(item.id) ? t("deleteStateRetrying") : t("folderNotChecked")) : "";
      const subLabel = scanLabel || treePath || ((state.mode === "library" ? folderNames.get(item.parentDirectoryId) : "") || item.mimeType || item.libraryFileCategory || "");
      const guides = Array.isArray(item.treeGuides) ? item.treeGuides.slice(-24) : [];
      const guideMarkup = guides.length ? `<span class="gptlm-tree-guides" aria-hidden="true">${guides.map((continues, index) => `<span class="gptlm-tree-guide${index === guides.length - 1 ? " gptlm-tree-junction" : ""}${continues ? " gptlm-tree-continues" : ""}"></span>`).join("")}</span>` : "";
      tr.innerHTML = `
        <td class="gptlm-check">${selectionCheckbox(item)}</td>
        <td><div class="gptlm-file-cell${item.treeDepth != null ? " gptlm-tree-cell" : ""}" data-tree-kind="${folderRow ? "folder" : item.treeDepth != null ? "file" : "root"}" ${item.treeDepth != null ? `style="--gptlm-tree-depth:${Math.min(64, item.treeDepth)}"` : ""}>${guideMarkup}${folderRow ? `<button class="gptlm-tree-toggle" type="button" data-tree-toggle aria-expanded="${isExpanded}" aria-label="${escapeAttr(t(isExpanded ? "collapseFolder" : "expandFolder"))} ${escapeAttr(item.name)}" title="${escapeAttr(t(isExpanded ? "collapseFolder" : "expandFolder"))}">${isExpanded ? "▾" : "▸"}</button>` : item.treeDepth != null ? '<span class="gptlm-tree-spacer" aria-hidden="true"></span>' : ""}<button class="gptlm-file gptlm-file-open" data-open-file type="button" title="${escapeAttr(item.name)}"><div class="gptlm-file-icon">${item.kind === "folder" ? icon("folder") : (previewFor(item) ? `<img src="${escapeAttr(previewFor(item))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />` : escapeHtml((item.extension || "file").slice(0,5)))}</div><div style="min-width:0"><div class="gptlm-file-name">${escapeHtml(item.name)}</div><div class="gptlm-file-sub${treePath ? " gptlm-tree-sub" : ""}">${escapeHtml(subLabel)}</div></button>${starMarkup(item)}${state.mode === "library" ? `<button class="gptlm-row-more" data-native-actions aria-label="${escapeAttr(t("fileActions"))}" title="${escapeAttr(t("fileActions"))}" type="button">⋯</button>` : ""}</div></td>
        <td class="gptlm-type-col"><span class="gptlm-type-pill">${escapeHtml(typeLabel(item))}</span></td>
        <td class="gptlm-modified-col gptlm-muted">${escapeHtml(item.modified ? formatDate(item.modified) : (item.modifiedLabel || "—"))}</td>
        ${state.mode === "project" ? "" : `<td class="gptlm-size-col gptlm-muted">${escapeHtml(folderRow ? folderSizeLabel(item, folderTotals) : (formatBytes(item.sizeBytes) || "—"))}</td>`}`;
      tr.querySelector(".gptlm-file-icon img")?.addEventListener("error", (event) => {
        const image = event.currentTarget;
        if (state.previews.get(item.id) === image.src) state.previews.delete(item.id);
        if (item.previewUrl === image.src) item.previewUrl = "";
        state.imageHydrationAttempted.delete(item.id);
        state.thumbnailFailures.set(item.id, Date.now());
        image.replaceWith(document.createTextNode((item.extension || "IMG").slice(0, 5)));
      }, { once: true });
      bindSelection(tr, item);
      markFileDragAndDrop(tr, item);
      tr.querySelector("[data-tree-toggle]")?.addEventListener("click", () => toggleTreeFolder(item.id));
      tr.querySelector("[data-open-file]")?.addEventListener("click", () => folderRow ? toggleTreeFolder(item.id) : openLibraryItem(item));
      tr.querySelector("[data-native-actions]")?.addEventListener("click", (event) => openLibraryActionMenu(item, event.currentTarget));
      bindStar(tr, item);
      tbody.append(tr);
    }

    if (gridActive) renderCardGrid(pageRows, folderNames, folderTotals, appendFrom);
    else grid.replaceChildren();
    state.renderedView = view;
    state.renderedIds = pageRows.map((item) => item.id);
    empty.hidden = pageRows.length > 0;
    if (!pageRows.length) {
      const hasItems = state.mode === "library" ? spaceItems().length > 0 : state.items.length > 0;
      if (state.mode === "project") {
        const filteredEmpty = hasItems && (state.query || state.filters.size > 0);
        empty.innerHTML = `<div class="gptlm-empty-inner"><div class="gptlm-empty-icon">${filteredEmpty ? "⌕" : "▤"}</div><h3>${filteredEmpty ? t("noMatchingFiles") : (state.projectLoading ? t("projectFilesLoading") : t("projectNoFiles"))}</h3><p>${filteredEmpty ? t("tryAnotherSearch") : t("projectFilesNoCache")}</p>${state.projectLoading ? "" : `<button class="gptlm-btn gptlm-primary" id="gptlm-empty-refresh" type="button">${t("refreshButton")}</button>`}</div>`;
        empty.querySelector("#gptlm-empty-refresh")?.addEventListener("click", () => refreshProjectFiles({ force: true }));
      } else if (isSpacesHome() && spaceSection !== "all") {
        empty.innerHTML = `<div class="gptlm-empty-inner"><div class="gptlm-empty-icon">⌕</div><h3>${t("spaceNoItems")}</h3><p>${t("spaceScopeNote")}</p></div>`;
      } else {
        empty.innerHTML = `<div class="gptlm-empty-inner"><div class="gptlm-empty-icon">${hasItems ? "⌕" : "▤"}</div><h3>${hasItems ? t("noMatchingFiles") : t("indexYourLibrary")}</h3><p>${state.source !== "all" ? t("sourceVerifiedNote") : hasItems ? t("tryAnotherSearch") : t("indexExplanation")}</p></div>`;
        
      }
    }

    renderPager(rows.length, pageRows.length);
    renderSelectAll(pageRows);
    renderSortMarks();
    if (listActive) maybeHydrateVisibleImages();
    maybeCheckVisibleFavorites(pageRows);
  }

  function maybeCheckVisibleFavorites(pageRows) {
    if (state.mode !== "library" || state.nativeView || !state.authReady ||
      state.indexing || state.favoriteCheckInFlight || Date.now() < state.favoriteCheckRetryAt) return;
    const now = Date.now();
    const ids = pageRows.filter((item) => item.kind === "file" &&
      /^libfile_[a-z0-9_-]+$/i.test(item.id) && !state.favoritePending.has(item.id) &&
      now >= (state.favoriteCheckBackoff.get(item.id) || 0) &&
      (!state.favoriteCheckedAt.has(item.id) || now - state.favoriteCheckedAt.get(item.id) > 60_000))
      .slice(0, 20).map((item) => item.id);
    if (!ids.length) return;
    state.favoriteCheckInFlight = true;
    postToPage("gptlm:check-favorites", { ids });
  }

  function renderPager(total, shown) {
    const pager = q("gptlm-pager");
    if (!pager) return;
    if (state.mode === "project" || !total) { pager.hidden = true; pager.textContent = ""; return; }
    pager.hidden = false;
    const count = escapeHtml(t("pagerRange", [formatNumber(1), formatNumber(shown), formatNumber(total)]));
    pager.innerHTML = `<span>${count}</span>${shown < total ? '<span class="gptlm-load-indicator" aria-hidden="true"></span>' : ""}`;
    if (!state.paginationObserver && typeof IntersectionObserver === "function") {
      state.paginationObserver = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting) || !state.root ||
            state.nativeView || state.mode !== "library") return;
        const available = state.libraryView === "list" ? visibleTreeItems().length : visibleItems().length;
        if (state.page * state.settings.rowsPerPage >= available) return;
        state.page += 1;
        renderTable({ append: true });
        renderSelection();
      }, { rootMargin: "600px 0px" });
    }
    if (state.paginationObserver) {
      state.paginationObserver.disconnect();
      if (shown < total) state.paginationObserver.observe(pager);
    }
  }

  function renderSelectAll(pageRows) {
    const box = q("gptlm-select-all");
    const files = pageRows.filter((item) => item.kind === "file");
    const selected = files.filter((item) => state.selected.has(item.id)).length;
    for (const control of [box, q("gptlm-select-page")].filter(Boolean)) {
      control.checked = files.length > 0 && selected === files.length;
      control.indeterminate = selected > 0 && selected < files.length;
      control.disabled = files.length === 0;
    }
  }

  function toggleSelectVisible(event) {
    const pageRows = currentPageItems().filter((item) => item.kind === "file");
    if (event.target.checked) state.treeSelectedFolderId = "";
    for (const item of pageRows) {
      if (event.target.checked) state.selected.add(item.id); else state.selected.delete(item.id);
    }
    updateSelectionControls();
  }

  function updateSelectionControls() {
    for (const checkbox of state.root?.querySelectorAll("[data-select-folder]") || []) {
      const checked = checkbox.dataset.selectFolder === state.treeSelectedFolderId;
      checkbox.checked = checked;
      checkbox.closest("tr, article")?.classList.toggle("selected", checked);
    }
    for (const checkbox of state.root?.querySelectorAll("[data-select-file]") || []) {
      const checked = state.selected.has(checkbox.dataset.selectFile);
      checkbox.checked = checked;
      checkbox.closest("tr, article")?.classList.toggle("selected", checked);
    }
    renderSelectAll(currentPageItems());
    renderSelection();
  }

  function renderSelection() {
    const bar = q("gptlm-selection");
    if (!bar) return;
    const items = selectedItems();
    const folder = state.mode === "library" && !items.length
      ? validLibraryNodes().find((item) => item.kind === "folder" && !item.isRoot && item.id === state.treeSelectedFolderId) : null;
    bar.hidden = (items.length === 0 && !folder) || state.nativeView;
    if (bar.hidden) {
      if (bar.matches(":popover-open")) bar.hidePopover();
      return;
    }
    if (!bar.matches(":popover-open")) bar.showPopover();
    const bytes = items.reduce((sum, item) => sum + (Number(item.sizeBytes) || 0), 0);
    q("gptlm-selection-title").textContent = folder ? folder.name : countMessage("fileSelected", "filesSelected", items.length);
    q("gptlm-selection-meta").textContent = folder ? t("folderFilterLabel") : state.mode === "project" ? "" : (formatBytes(bytes) || "");
    for (const action of ["gptlm-tree-expand-recursive", "gptlm-tree-collapse-recursive"]) {
      const button = q(action);
      if (button) button.hidden = !folder || state.libraryView !== "list";
    }
    q("gptlm-selected-folder-actions").hidden = !folder;
    q("gptlm-delete").hidden = Boolean(folder);
    // Library file records can omit backing IDs or parent IDs in compact /nodes
    // responses. The page hook resolves them from authenticated listings before
    // sending any delete request; do not disable Delete just for missing metadata.
    const deletable = state.mode === "project" || items.every((item) =>
      item.kind === "file" && /^libfile_[a-z0-9_-]+$/i.test(item.remoteToken || item.id || ""));
    q("gptlm-delete").disabled = Boolean(!deletable || isDeleteActive() || state.indexing);
    q("gptlm-delete").title = deletable ? "" : t("nativeOnlyDelete");
    const move = q("gptlm-move-selected");
    if (move) move.hidden = Boolean(folder);
    if (move) move.disabled = Boolean(state.folderMutation || isDeleteActive() ||
      state.indexing || state.mode !== "library" || items.length > 250 ||
      items.some((item) => item.kind !== "file" || !/^libfile_[a-z0-9_-]+$/i.test(item.remoteToken || item.id || "")));
  }

  function renderOperationStrip() {
    const strip = q("gptlm-operation");
    if (!strip) return;
    strip.hidden = !state.deleting || state.dismissedOperationId === state.deleting?.requestId;
    if (strip.hidden) {
      if (strip.matches(":popover-open")) strip.hidePopover();
      return;
    }
    if (!strip.matches(":popover-open")) strip.showPopover();
    const job = state.deleting;
    q("gptlm-operation-title").textContent = job.done
      ? (job.failed ? t("deleteFinishedFailed", [formatNumber(job.failed)]) : countMessage("fileRemoved", "filesRemoved", job.deleted + job.absent))
      : countMessage("deletingFile", "deletingFiles", job.total);
    q("gptlm-operation-meta").textContent = job.done
      ? t("durationTotal", [formatDuration(deleteElapsedMs(job))])
      : t("operationActiveMeta", [formatNumber(job.processed), formatNumber(job.streams.size)]);
    q("gptlm-operation-fill").style.width = `${overallDeletePercent(job)}%`;
    q("gptlm-operation-view").textContent = job.done ? t("detailsButton") : t("viewButton");
  }

  // Synthetic provider launchers are not real user-created Library directories.
  // They appear only when the native page confirms an active connection.
  function providerFolderKey(item) {
    if (item?.kind !== "folder") return "";
    if (item.providerKey === "google_drive") return "google_drive";
    if (String(item.name || "").trim().toLowerCase() !== "google drive") return "";
    const id = String(item.id || "").toLowerCase();
    return /^(?:gptlm_|google[_-]?drive(?:$|[_:-])|gdrive(?:$|[_:-]))/.test(id)
      ? "google_drive" : "";
  }

  function folderDisplayable(item) {
    const provider = providerFolderKey(item);
    return !provider || state.connectedProviders.has(provider);
  }

  // Resolve provider visibility through parent folders once per view calculation.
  // A stale cached file beneath a disconnected provider must not become a root item.
  function providerVisibilityPredicate() {
    const folders = new Map(state.libraryNodes.filter((item) => item.kind === "folder")
      .map((item) => [item.id, item]));
    const visible = new Map();
    return (item) => {
      const path = [], seen = new Set();
      let node = item, allowed = true;
      while (node && !seen.has(node.id)) {
        if (visible.has(node.id)) { allowed = visible.get(node.id); break; }
        seen.add(node.id);
        path.push(node.id);
        if (!folderDisplayable(node)) { allowed = false; break; }
        node = folders.get(node.parentDirectoryId);
      }
      for (const id of path) visible.set(id, allowed);
      return allowed;
    };
  }

  function visibleItems() {
    const providerVisible = providerVisibilityPredicate();
    const query = state.query;
    const rootId = libraryRootId();
    const isRoot = (id) => !id || id === rootId;
    const folderMatches = (item) => {
      if (state.folderId === "__root__") return isRoot(item.parentDirectoryId);
      if (state.folderId) return item.parentDirectoryId === state.folderId;
      return true;
    };
    const directory = state.folderId === "__root__" ? libraryRootId() : state.folderId;
    const completeListing = directory ? state.folderResults.get(directory) : null;
    return (state.mode === "library" ? spaceItems() : state.items)
      .filter((item) => state.mode !== "library" || providerVisible(item))
      .filter((item) => item.kind !== "folder" || (state.showFolders && !item.isRoot))
      .filter((item) => item.kind === "folder" || matchesActiveFilters(item))
      .filter((item) => state.mode !== "library" || folderMatches(item))
      .filter((item) => state.mode !== "library" || !completeListing ||
        completeListing.has(item.id) || (state.pendingMoves.has(item.id) && item.parentDirectoryId === directory))
      .filter((item) => state.mode !== "library" || state.source === "all" ||
        item.kind === "folder" || item.sourceType === state.source)
      .filter((item) => !query || `${item.name} ${item.extension} ${item.mimeType}`.toLowerCase().includes(query))
      .sort(compareItems);
  }

  // List view is a treegrid. Grid view retains the original flat, sortable
  // collection. Build only from server-provided parent_directory_id values.
  function visibleTreeItems() {
    if (!state.showFolders) return visibleItems().filter((item) => item.kind !== "folder")
      .map((item) => ({ ...item, treeDepth: 0 }));
    if (isSpacesHome() && spaceSection !== "all") return visibleItems().map(item => ({ ...item, treeDepth: 0 }));
    const providerVisible = providerVisibilityPredicate();
    const folders = new Map(validLibraryNodes().filter((item) => item.kind === "folder" && !item.isRoot && !item.trashedAt && providerVisible(item))
      .map((item) => [item.id, item]));
    const roots = [];
    const children = new Map();
    const rootId = libraryRootId();
    const needle = state.query;
    const eligible = (item) => item.kind === "folder" ||
      (matchesActiveFilters(item) && (state.source === "all" || item.sourceType === state.source));
    for (const item of spaceItems()) {
      if (item.isRoot || item.trashedAt || !eligible(item) || !providerVisible(item)) continue;
      const parent = item.parentDirectoryId || "";
      if (folders.has(parent) && parent !== item.id) {
        const listed = state.folderResults.get(parent);
        if (listed && !listed.has(item.id) && state.pendingMoves.get(item.id)?.directoryId !== parent) continue;
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(item);
      } else roots.push(item);
    }
    // Search shows matching descendants together with their ancestor path.
    const matches = new Set();
    const reveal = new Set();
    if (needle) {
      for (const item of spaceItems()) {
        if (item.isRoot || item.trashedAt || !eligible(item) || !providerVisible(item) ||
            !`${item.name} ${item.extension || ""} ${item.mimeType || ""}`.toLowerCase().includes(needle)) continue;
        matches.add(item.id);
        const visited = new Set([item.id]);
        let parent = item.parentDirectoryId;
        while (folders.has(parent) && !visited.has(parent)) {
          visited.add(parent);
          matches.add(parent);
          reveal.add(parent);
          parent = folders.get(parent).parentDirectoryId;
        }
      }
    }
    const sortChildren = (items) => [...items].sort((a, b) =>
      Number(isStarred(b)) - Number(isStarred(a)) ||
      Number(b.kind === "folder") - Number(a.kind === "folder") || compareItems(a, b));
    const output = [];
    const stack = [];
    const push = (items, depth, ancestors = []) => {
      const sorted = sortChildren(items);
      for (let i = sorted.length - 1; i >= 0; i--)
        stack.push({ item: sorted[i], depth, guides: [...ancestors, i < sorted.length - 1] });
    };
    const folderId = state.folderId;
    if (folderId && folderId !== "__root__") push(children.get(folderId) || [], 0);
    else if (folderId === "__root__") push([
      ...roots.filter((item) => !item.parentDirectoryId || item.parentDirectoryId === rootId),
      ...(children.get(rootId) || [])], 0);
    else push([...roots, ...(children.get(rootId) || [])], 0);
    const visited = new Set();
    while (stack.length) {
      const { item, depth, guides } = stack.pop();
      if (visited.has(item.id) || (needle && !matches.has(item.id))) continue;
      visited.add(item.id);
      output.push({ ...item, treeDepth: depth, treeGuides: guides.slice(1) });
      if (item.kind === "folder" && (state.treeExpanded.has(item.id) || reveal.has(item.id)))
        push(children.get(item.id) || [], depth + 1, guides);
    }
    return output;
  }

  function toggleTreeFolder(id) {
    if (state.treeExpanded.has(id)) {
      state.treeExpanded.delete(id);
      // An explicit collapse overrides an earlier recursive expansion.
      for (const ancestor of [...state.treeRecursiveRoots]) {
        if (folderDescendantIds(ancestor).has(id)) state.treeRecursiveRoots.delete(ancestor);
      }
    } else {
      state.treeExpanded.add(id);
      queueTreeFolder(id);
    }
    renderTable();
    renderSelection();
  }

  function setTreeRecursive(expand) {
    const id = state.treeSelectedFolderId;
    if (!id || !state.libraryNodes.some((item) => item.kind === "folder" && item.id === id)) return;
    const descendants = folderDescendantIds(id);
    for (const folderId of descendants) {
      if (expand) state.treeExpanded.add(folderId);
      else state.treeExpanded.delete(folderId);
      if (!expand) state.treeRecursiveRoots.delete(folderId);
    }
    if (expand) state.treeRecursiveRoots.add(id);
    else for (const root of [...state.treeRecursiveRoots]) {
      if (descendants.has(root) || folderDescendantIds(root).has(id)) state.treeRecursiveRoots.delete(root);
    }
    if (expand) expandKnownRecursiveChildren();
    // Collapsing is a display action; the background cache crawl must continue.
    renderTable();
    renderSelection();
  }

  function expandKnownRecursiveChildren() {
    for (const root of [...state.treeRecursiveRoots]) {
      if (!state.libraryNodes.some((item) => item.id === root && item.kind === "folder")) {
        state.treeRecursiveRoots.delete(root); continue;
      }
      for (const id of folderDescendantIds(root)) {
        if (!state.libraryNodes.some((item) => item.kind === "folder" && item.id === id)) continue;
        state.treeExpanded.add(id);
        queueTreeFolder(id, false);
      }
    }
    queueNextTreeFolder();
  }

  // Traversal uses the existing authenticated /nodes?parent_directory_id=… API.
  // The queue is iterative rather than recursive in JavaScript, so deep trees
  // don't overflow the stack. No navigation to parent folders is necessary.
  async function invalidateScans(folderIds) {
    const ids = [...new Set(folderIds.filter((id) => typeof id === "string" && id))];
    if (!ids.length) return true;
    if (!state.accountId) return false;
    for (const id of ids) state.folderResults.delete(id);
    const accountId = state.accountId;
    await state.observedWrite;
    if (state.accountId !== accountId) return false;
    const result = await bg({ type: "gptlm:invalidate-folder-scans", folderIds: ids, accountId });
    if (!result.ok) console.warn("[GPT Space Manager] Folder scan invalidation:", result.error);
    if (state.accountId === accountId) renderFolderStatus();
    return result.ok === true && state.accountId === accountId;
  }

  async function commitFolderScan(folderId, ids, accountId, cacheErrors, current = () => true) {
    const commit = state.observedWrite.then(async () => {
      if (!current() || state.accountId !== accountId || state.observedCacheErrors !== cacheErrors) return false;
      const liveIds = new Set([...ids].filter(id => !state.deletedLibraryIds.has(id)));
      for (const [id, change] of state.recentFolderCreates) {
        if (Date.now() - change.at < 5 * 60_000 && change.parentDirectoryId === folderId) liveIds.add(id);
      }
      const result = await bg({ type: "gptlm:save-folder-scan", scan: { folderId, ids: [...liveIds] }, accountId });
      if (!result.ok || !current() || state.accountId !== accountId) return false;
      state.folderResults.set(folderId, liveIds);
      state.lastFolderResults.set(folderId, liveIds);
      const eligible = new Set(validLibraryNodes().map(item=>item.id));
      for (const id of state.selected) if (!eligible.has(id)) state.selected.delete(id);
      const stats=applyCacheStats();
      if (!state.indexing) await persistCacheStats(stats, accountId);
      return current() && state.accountId === accountId;
    });
    state.observedWrite = commit.then(() => {}, () => {});
    return commit;
  }

  async function finishTreeScan({ requestId, folderId, ids = [] }) {
    const job = state.treeJobs.get(requestId);
    if (!job || job.folderId !== folderId) return;
    if (job.committing) return;
    job.committing = true;
    clearTimeout(job.watchdog);
    const accountId = state.accountId;
    const ok = await commitFolderScan(folderId, new Set(ids), accountId, job.cacheErrors,
      () => state.treeJobs.get(requestId) === job).catch(error => {
        console.warn("[GPT Space Manager] Folder cache:", error);
        return false;
      });
    if (state.accountId !== accountId || state.treeJobs.get(requestId) !== job) return;
    state.treeJobs.delete(requestId);
    if (state.indexing) armIndexWatchdog(state.indexing);
    if (ok) {
      state.crawlAttempts.delete(folderId);
      state.crawlRetryAt.delete(folderId);
      state.crawlFailures.delete(folderId);
    } else {
      scheduleTreeRetry(folderId, "Folder scan could not be saved to cache.");
    }
    queueUnknownFolderScans(); // seed discovered children before attempting completion
    expandKnownRecursiveChildren();
    renderFilters();
    renderTable();
    renderSelection();
    renderFolderStatus();
    renderIndexStatus();
    queueNextTreeFolder();
  }

  function armTreeWatchdog(job) {
    clearTimeout(job.watchdog);
    if (state.indexing) armIndexWatchdog(state.indexing);
    job.watchdog = setTimeout(() => {
      if (state.treeJobs.get(job.requestId) !== job || state.runtimeInvalidated) return;
      postToPage("gptlm:cancel-folder-crawl", { requestId: job.requestId });
      failTreeScan(job, "Folder request stopped making progress.");
    }, 45_000);
  }

  function scheduleTreeRetry(folderId, reason) {
    if (state.runtimeInvalidated) return;
    const attempts = (state.crawlAttempts.get(folderId) || 0) + 1;
    state.crawlAttempts.set(folderId, attempts);
    // Invalid identifiers are not transient and should never be re-sent.
    if (!isLibraryDirectoryId(folderId) || attempts >= 4) {
      state.crawlFailures.add(folderId);
      console.warn("[GPT Space Manager] Folder scan incomplete:", reason);
      return;
    }
    state.crawlRetryAt.set(folderId, Date.now() + Math.min(15_000, 1_500 * 2 ** (attempts - 1)));
    if (!state.treeQueue.includes(folderId)) state.treeQueue.push(folderId);
  }

  function failTreeScan(job, reason) {
    if (state.treeJobs.get(job.requestId) !== job) return;
    clearTimeout(job.watchdog);
    state.treeJobs.delete(job.requestId);
    scheduleTreeRetry(job.folderId, reason);
    queueNextTreeFolder();
    renderFolderStatus();
    renderTable();
  }

  function queueUnknownFolderScans() {
    if (state.runtimeInvalidated || state.mode !== "library" || !state.initialized || !state.authReady || isDeleteActive() || (state.indexing && state.indexing.stage !== "folders")) return;
    if (!state.indexing && (state.autoIndexTimer || (state.settings.autoIndexOnOpen && !state.autoIndexAttempted && !hasCompleteBaseline()))) return;
    const known = new Set(state.treeQueue);
    const rootId = libraryRootId();
    const providerVisible = providerVisibilityPredicate();
    const targets = [...(rootId ? [rootId] : []), ...validLibraryNodes()
      .filter((item) => item.kind === "folder" && !item.isRoot && !item.trashedAt && providerVisible(item))
      .map((item) => item.id)];
    for (const id of targets) {
      if (!isLibraryDirectoryId(id) || state.folderResults.has(id) || state.crawlFailures.has(id) ||
          treeJobForFolder(id) !== undefined || known.has(id)) continue;
      state.treeQueue.push(id);
      known.add(id);
    }
    queueNextTreeFolder();
    renderFolderStatus();
  }

  function queueTreeFolder(id, start = true) {
    if (!isLibraryDirectoryId(id) || state.folderResults.has(id) || treeJobForFolder(id) !== undefined) return;
    const providerVisible = providerVisibilityPredicate();
    if (!state.libraryNodes.some((item) => item.id === id && item.kind === "folder" && providerVisible(item))) return;
    if (start) { // explicit user action retries a previously failed scan
      state.crawlFailures.delete(id);
      state.crawlRetryAt.delete(id);
      state.crawlAttempts.delete(id);
    }
    state.treeQueue = state.treeQueue.filter((queuedId) => queuedId !== id);
    state.treeQueue.unshift(id); // manual expansion takes priority over autocrawl
    if (start) queueNextTreeFolder();
  }

  function treeJobForFolder(folderId) {
    return [...state.treeJobs.values()].find(job => job.folderId === folderId);
  }

  function cancelTreeJobs() {
    for (const job of state.treeJobs.values()) {
      clearTimeout(job.watchdog);
      postToPage("gptlm:cancel-folder-crawl", { requestId: job.requestId });
    }
    state.treeJobs.clear();
  }

  function queueNextTreeFolder() {
    if (state.runtimeInvalidated || isDeleteActive() || (state.indexing && state.indexing.stage !== "folders") || state.mode !== "library" || !state.authReady) return;
    // Independent folder cursors may overlap; each folder's own cursor remains sequential.
    const concurrency = state.indexing?.stage === "folders" ? 3 : 1;
    clearTimeout(state.crawlTimer);
    state.crawlTimer = null;
    let earliest = Infinity;
    for (let remaining = state.treeQueue.length; remaining > 0 && state.treeJobs.size < concurrency; remaining--) {
      const folderId = state.treeQueue.shift();
      if (!isLibraryDirectoryId(folderId) || state.deletedLibraryIds.has(folderId) || (folderId !== libraryRootId() && !state.libraryNodes.some(item => item.id === folderId && item.kind === "folder")) || state.folderResults.has(folderId) || state.crawlFailures.has(folderId) || treeJobForFolder(folderId) ||
          (state.libraryNodes.some((item) => item.id === folderId && item.kind === "folder" && !providerVisibilityPredicate()(item)))) continue;
      const readyAt = state.crawlRetryAt.get(folderId) || 0;
      if (readyAt > Date.now()) {
        earliest = Math.min(earliest, readyAt);
        state.treeQueue.push(folderId);
        continue;
      }
      const requestId = crypto.randomUUID();
      const job = { requestId, folderId, cacheErrors: state.observedCacheErrors, watchdog: null };
      state.treeJobs.set(requestId, job);
      postToPage("gptlm:load-folder", { requestId, folderId, tree: true, full: state.indexing?.mode === "full" });
      armTreeWatchdog(job);
    }
    renderFolderStatus();
    if (state.treeJobs.size) return;
    if (Number.isFinite(earliest)) {
      state.crawlTimer = setTimeout(() => {
        state.crawlTimer = null;
        queueNextTreeFolder();
      }, Math.max(10, earliest - Date.now()));
    } else if (!state.treeQueue.length) void finishLibraryFolderSync();
  }

  function currentPageItems() {
    const rows = state.mode === "library" && state.libraryView === "list" && !state.nativeView
      ? visibleTreeItems() : visibleItems();
    if (state.mode === "project") return rows;
    return rows.slice(0, state.page * state.settings.rowsPerPage);
  }

  function selectedItems() { return (state.mode === "library" ? validLibraryNodes() : state.items).filter((item) => state.selected.has(item.id)); }
  function clearSelection() { state.selected.clear(); state.treeSelectedFolderId = ""; renderTable(); renderSelection(); }

  function isImageFile(item) {
    if (!item || item.kind !== "file") return false;
    return EXT.images.has(String(item.extension || "").toLowerCase()) ||
      /^image\//i.test(String(item.mimeType || "")) ||
      String(item.libraryFileCategory || "").toLowerCase() === "image";
  }

  function matchesActiveFilters(item) {
    if (!state.filters.size) return true;
    for (const filter of state.filters) if (matchesFilter(item, filter)) return true;
    return false;
  }

  function matchesFilter(item, filter) {
    if (filter === "all") return true;
    if (item.kind === "folder") return false;
    if (item.kind === "artifact" || item.kind === "native" && !item.nativeFile) {
      return (filter === "documents" && item.section === "pages") || (filter === "presentations" && item.section === "slides") || (filter === "spreadsheets" && item.section === "sheets") || (filter === "images" && item.section === "images") || (filter === "other" && !["pages", "slides", "sheets", "images"].includes(item.section));
    }
    const ext = String(item.extension || "").toLowerCase();
    if (filter === "images") return isImageFile(item);
    if (filter === "zips") return ext === "zip";
    if (EXT[filter]) return EXT[filter].has(ext);
    if (filter === "other") return !isImageFile(item) && ext !== "zip" && !Object.values(EXT).some((set) => set.has(ext));
    return true;
  }

  function typeLabel(item) {
    if (item.kind === "artifact" || item.kind === "native" && !item.nativeFile) return t(`spaceSection${item.section[0].toUpperCase()}${item.section.slice(1)}`);
    if (item.kind === "folder") return t("tabFolders");
    const ext = String(item.extension || "").toLowerCase();
    if (ext === "zip") return t("typeZip");
    if (isImageFile(item)) return t("typeImage");
    if (EXT.pdfs.has(ext)) return t("typePdf");
    if (EXT.documents.has(ext)) return t("typeDocument");
    if (EXT.spreadsheets.has(ext)) return t("typeSheet");
    if (EXT.presentations.has(ext)) return t("typeSlides");
    if (EXT.archives.has(ext)) return t("typeArchive");
    if (EXT.code.has(ext)) return t("typeCode");
    if (EXT.audio.has(ext)) return t("typeAudio");
    if (EXT.video.has(ext)) return t("typeVideo");
    return ext ? ext.toUpperCase() : t("fileGeneric");
  }

  function setSort(key) {
    if (state.sortKey === key) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
    else { state.sortKey = key; state.sortDir = key === "name" || key === "extension" ? "asc" : "desc"; }
    state.page = 1;
    renderTable();
  }

  function compareItems(a, b) {
    if (state.mode === "library") {
      const first = Number(isStarred(b)) - Number(isStarred(a));
      if (first) return first;
    }
    let result = 0;
    if (state.sortKey === "name") result = a.name.localeCompare(b.name, UI_LOCALE, { numeric:true, sensitivity:"base" });
    else if (state.sortKey === "extension") result = (a.extension || "").localeCompare(b.extension || "", UI_LOCALE, { sensitivity:"base" });
    else if (state.sortKey === "modified") {
      const aDate = dateValue(a.modified);
      const bDate = dateValue(b.modified);
      // Source order is newest-first on the currently loaded native surfaces.
      // Reverse the fallback comparison so the default descending date sort
      // preserves ChatGPT's loaded order when no machine-readable timestamp exists.
      result = aDate || bDate ? aDate - bDate : (Number(b.sourceOrder) || 0) - (Number(a.sourceOrder) || 0);
    }
    else if (state.sortKey === "sizeBytes") result = (Number(a.sizeBytes) || 0) - (Number(b.sizeBytes) || 0);
    else result = (Number(a.sourceOrder) || 0) - (Number(b.sourceOrder) || 0);
    return state.sortDir === "asc" ? result : -result;
  }

  function renderSortMarks() {
    state.root.querySelectorAll("[data-sort-mark]").forEach((mark) => { mark.textContent = mark.dataset.sortMark === state.sortKey ? (state.sortDir === "asc" ? "↑" : "↓") : ""; });
  }

  function openNativeProjectSources() {
    postToPage("gptlm:open-project-sources");
    return true;
  }

  function triggerUpload() {
    if (isSpacesHome() && state.mode === "library") {
      const input = libraryLayout()?.header.querySelector('input[type="file"]');
      if (input) { input.click(); return; }
      toast(t("uploadControlNotFound"), true); return;
    }
    if (state.mode === "project") {
      if (!openNativeProjectSources()) toast(t("projectUploadControlNotFound"), true);
      return;
    }

    const nativeMenus = [...document.querySelectorAll('button[aria-haspopup="menu"]')]
      .filter((button) => !button.closest('#gptlm-root, [role="grid"]'));
    const nativeNew = nativeMenus.find((button) => /^new$/i.test(button.textContent?.trim() || ""))
      || (nativeMenus.length === 1 ? nativeMenus[0] : null);
    if (nativeNew) { nativeNew.click(); return; }
    const input = document.querySelector('main#main input[type="file"]');
    if (input) input.click();
    else toast(t("uploadControlNotFound"), true);
  }

  function postToPage(type, payload = {}) {
    if (state.runtimeInvalidated) return;
    if(diagnostics.running) diagnostics.record("out:"+type.replace(/^gptlm:/,""),{...diagnosticSnapshot(), ...payload, count:Array.isArray(payload.items)?payload.items.length:undefined});
    window.postMessage({ source: EXT_SOURCE, type, payload, accountId: state.accountId },
      location.origin === "null" ? "*" : location.origin);
  }

  function calculateCacheStats(items = state.mode === "library" ? validLibraryFiles() : state.items) {
    let itemCount = 0;
    let totalBytes = 0;
    for (const item of items) {
      if (!item || item.kind !== "file" || item.trashedAt) continue;
      itemCount += 1;
      const size = Number(item.sizeBytes);
      if (Number.isFinite(size) && size > 0) totalBytes += size;
    }
    return { itemCount, totalBytes };
  }

  function applyCacheStats() {
    const stats = calculateCacheStats();
    if (state.indexMeta || stats.itemCount) {
      state.indexMeta = {
        ...(state.indexMeta || {}),
        key: "index",
        ...stats,
        statsUpdatedAt: Date.now()
      };
    }
    return stats;
  }

  async function persistCacheStats(stats = calculateCacheStats(), accountId = state.accountId) {
    const result = await bg({ type: "gptlm:update-index-stats", stats, accountId });
    if (!result.ok) console.warn("[GPT Space Manager] Could not persist cache totals:", result.error || "Unknown error");
    return result;
  }

  function handleInvalidatedExtensionContext() {
    if (state.runtimeInvalidated) return;
    state.runtimeInvalidated = true;
    state.authReady = false;
    state.treeQueue.length = 0;
    clearTimeout(state.crawlTimer);
    state.crawlTimer = null;
    cancelTreeJobs();
    clearTimeout(state.imageHydrationTimer);
    state.imageHydrationTimer = null;
    observer.disconnect();
    console.info("[GPT Space Manager] Extension was updated or reloaded. Refresh this ChatGPT tab to reconnect.");
    toast(t("reconnectExtension"), true, true);
  }

  async function bg(message) {
    if (state.runtimeInvalidated) return { ok: false, error: t("reconnectExtension") };
    let timeout;
    try {
      const response = await Promise.race([
        chrome.runtime.sendMessage({ ...message, accountId: message.accountId || state.accountId || currentAccountId() }),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error(`Extension response timed out: ${message.type}`)), 30_000); })
      ]);
      if (response === undefined) throw new Error("Extension response was not available.");
      if(diagnostics.running) diagnostics.record("bg:"+message.type.replace(/^gptlm:/,""),{ok:response.ok===true,count:response.count});
      return response;
    } catch (error) {
      if(diagnostics.running) diagnostics.record("bg:"+message.type.replace(/^gptlm:/,""),{ok:false});
      const reason = error?.message || String(error);
      if (/Extension context invalidated/i.test(reason)) handleInvalidatedExtensionContext();
      return { ok: false, error: reason };
    } finally { clearTimeout(timeout); }
  }

  function currentAccountId() {
    return String(document.documentElement.dataset.themeAccountId || "");
  }

  function q(id) { return state.root?.querySelector(`#${id}`) || null; }

  function formatBytes(bytes) {
    if (bytes == null || bytes === "") return "";
    const value = Number(bytes);
    if (!Number.isFinite(value) || value < 0) return "";
    const units = [
      ["byte", 1],
      ["kilobyte", 1024],
      ["megabyte", 1024 ** 2],
      ["gigabyte", 1024 ** 3],
      ["terabyte", 1024 ** 4]
    ];
    let selected = units[0];
    for (const unit of units) {
      if (value >= unit[1]) selected = unit;
    }
    const current = value / selected[1];
    const decimals = selected[0] === "byte" || current >= 100 ? 0 : current >= 10 ? 1 : 2;
    try {
      return new Intl.NumberFormat(UI_LOCALE, {
        style: "unit", unit: selected[0], unitDisplay: "short",
        minimumFractionDigits: decimals, maximumFractionDigits: decimals
      }).format(current);
    } catch {
      const suffixes = ["B", "KB", "MB", "GB", "TB"];
      return `${new Intl.NumberFormat(UI_LOCALE, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(current)} ${suffixes[units.indexOf(selected)]}`;
    }
  }

  function formatUsd(value) {
    const amount = Number(value);
    return usdFormatter.format(Number.isFinite(amount) ? amount : 0);
  }

  function formatDate(value) {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(UI_LOCALE, { month:"short", day:"numeric", year: date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined, hour:"numeric", minute:"2-digit" }).format(date);
  }

  function dateValue(value) { const time = new Date(value).getTime(); return Number.isFinite(time) ? time : 0; }
  function relativeTime(value) {
    const delta = Date.now() - Number(value || 0);
    if (!Number.isFinite(delta) || delta < 60000) return t("justNow");
    if (delta < 3600000) return relativeFormatter.format(-Math.floor(delta / 60000), "minute");
    if (delta < 86400000) return relativeFormatter.format(-Math.floor(delta / 3600000), "hour");
    return relativeFormatter.format(-Math.floor(delta / 86400000), "day");
  }
  function formatUnit(value, unit, maximumFractionDigits = 0) {
    return new Intl.NumberFormat(UI_LOCALE, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits }).format(value);
  }
  function formatDuration(ms) {
    const value = Number(ms) || 0;
    if (value < 1000) return formatUnit(Math.round(value), "millisecond");
    if (value < 60000) return formatUnit(value / 1000, "second", value < 10000 ? 1 : 0);
    const minutes = Math.floor(value / 60000);
    const seconds = Math.round((value % 60000) / 1000);
    return `${formatUnit(minutes, "minute")} ${formatUnit(seconds, "second")}`;
  }
  function humanDeleteState(stateName) {
    return ({ starting:t("deleteStateStarting"), working:t("deleteStateDeleting"), moving:t("deleteStateMoving"), finalizing:t("deleteStateFinalizing"), deleted:t("statusDeleted"), retrying:t("deleteStateRetrying") })[stateName] || t("deleteStateDeleting");
  }
  function overallDeletePercent(job) {
    if (!job?.total) return 0;
    let partial = 0;
    for (const stream of job.streams.values()) partial += Math.max(0, Math.min(100, Number(stream.progress) || 0)) / 100;
    return Math.round(Math.min(100, ((job.processed + partial) / job.total) * 100));
  }

  function toast(message, error = false, persistent = false) {
    const stack = q("gptlm-toasts");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = `gptlm-toast${error ? " error" : ""}`;
    el.textContent = message;
    const dismiss = () => {
      el.remove();
      if (!stack.childElementCount && stack.matches(":popover-open")) stack.hidePopover();
    };
    if (persistent) {
      const close = document.createElement("button");
      close.className = "gptlm-toast-close";
      close.type = "button";
      close.setAttribute("aria-label", t("closeButton"));
      close.textContent = "×";
      close.addEventListener("click", dismiss);
      el.append(close);
    }
    stack.append(el);
    if (!stack.matches(":popover-open")) stack.showPopover();
    if (!persistent) setTimeout(dismiss, 4200);
  }
  function escapeHtml(value) { return String(value ?? "").replace(/[&<>'"]/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"})[c]); }
  function escapeAttr(value) { return escapeHtml(value); }
  function scrollManagerTop() { state.root?.scrollIntoView({ block:"start", behavior:"smooth" }); }

  function icon(name) {
    const paths = {
      list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
      grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
      search:'<path d="m21 21-4.35-4.35m2.35-5.65a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z"/>',
      plus:'<path d="M12 5v14M5 12h14"/>',
      settings:'<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21h-4v-.09A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3v-4h.09A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3h4v.09A1.7 1.7 0 0 0 15.4 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9c.14.37.35.7.6 1 .3.3.69.48 1.1.5H21v4h-.09A1.7 1.7 0 0 0 19.4 15Z"/>',
      folder:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10H3z"/>',
      image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
      file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6"/>',
      heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z"/>'
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ""}</svg>`;
  }
})();
