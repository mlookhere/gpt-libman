// @ts-nocheck

import { diagnosticShape } from "./diagnostics";
import { isLibraryDirectoryId } from "./library-ids";
import { libraryLayout } from "./library-native";
import { normalizeSpaceArtifact } from "./spaces-native";

(() => {
  "use strict";
  if (window.__gptLibraryManagerPageHook) return;
  window.__gptLibraryManagerPageHook = true;

  const FROM_EXTENSION = "gpt-library-manager-extension";
  const FROM_PAGE = "gpt-library-manager-page";
  const deleteControllers = new Map();
  let nativeOpenSequence = 0;
  let nativeSearchBaselineValue = null;
  let indexController = null;
  let lastNodesRequest = null;
  let lastPostRequest = null;
  let lastAuthRequest = null;
  let libraryRecoveryCandidate = null;
  let libraryRecovery = null;
  let accountGeneration = 0;
  let folderController = null;
  const treeFolderControllers = new Map();
  let directoryController = null;
  const thumbnailRequests = new Map();
  let imagePreviewController = null;
  const favoriteIds = new Map();
  const recentFavoriteWrites = new Map();
  const knownRootDirectoryIds = new Set();
  let favoriteTargetType = "";
  let favoriteLoadRevision = 0;
  let favoriteLoadPromise = null;
  const projectFileMemory = new Map();
  let pageAccountId = document.documentElement.dataset.themeAccountId || "";
  let nativeProjectDeleteLock = Promise.resolve();
  let activeProjectDeleteProbe = null;
  let deleteCancelled = false;
  let activeLibraryDeleteId = "";
  let i18nMessages = {};

  function synchronizeAccount() {
    const current = document.documentElement.dataset.themeAccountId || "";
    if (pageAccountId === current) return;
    pageAccountId = current;
    diagnosticEnabled = false;
    lastNodesRequest = null;
    lastPostRequest = null;
    lastAuthRequest = null;
    libraryRecoveryCandidate = null;
    libraryRecovery = null;
    accountGeneration += 1;
    projectFileMemory.clear();
    nativeOpenSequence += 1;
    nativeSearchBaselineValue = null;
    sourceController?.abort();
    indexController?.abort();
    folderController?.abort();
    for (const controller of treeFolderControllers.values()) controller.abort();
    treeFolderControllers.clear();
    directoryController?.abort();
    thumbnailRequests.clear();
    imagePreviewController?.abort();
    imagePreviewController = null;
    favoriteIds.clear();
    recentFavoriteWrites.clear();
    knownRootDirectoryIds.clear();
    favoriteTargetType = "";
    favoriteLoadRevision += 1;
    favoriteLoadPromise = null;
    for (const controller of deleteControllers.values()) controller.abort();
    deleteControllers.clear();
    deleteCancelled = true;
  }

  const FALLBACK_MESSAGES = {
    phLibraryAccessNotReadyYet: "Library access is not ready yet. Reload the Library page once, then retry.",
    phLibraryResponseChanged: "The Library response format changed and could not be read.",
    phIndexRequestFailed: "Library index request failed (__GPTLM_ARG_1__).",
    phObservedRequestInvalid: "The observed Library request is no longer valid.",
    phNoFilesSelected: "No files were selected.",
    phLibraryAccessNotReady: "Library access is not ready. Reload the Library page and retry.",
    phCancelled: "Cancelled",
    phRetryLimitReached: "Retry limit reached.",
    phLibraryAccessExpired: "Library access expired. Reload the page and retry.",
    phDeleteFailedStatus: "Delete failed (__GPTLM_ARG_1__).",
    phDeleteStreamEndedEarly: "Delete confirmation stream ended early.",
    phNeedsRefreshedIndex: "“__GPTLM_ARG_1__” needs a refreshed index.",
    phMissingFileMetadata: "“__GPTLM_ARG_1__” is missing file metadata. Refresh the index.",
    phMissingFolderMetadata: "“__GPTLM_ARG_1__” is missing folder metadata. Refresh the index.",
    phSelectedFileNoFilename: "A selected file has no filename.",
    phProjectAccessNotReady: "Project access is not ready. Reload the project page and retry.",
    phProjectIdMissing: "Could not identify this ChatGPT project.",
    phProjectFileMetadata: "“__GPTLM_ARG_1__” is missing its project file identifier. Refresh the project files.",
    deleteButton: "Delete",
    fileGeneric: "File"
  };

  function tr(key, args = []) {
    let value = String(i18nMessages[key] || FALLBACK_MESSAGES[key] || key);
    args.forEach((arg, index) => { value = value.split(`__GPTLM_ARG_${index + 1}__`).join(String(arg)); });
    return value;
  }

  const nativeFetch = window.fetch.bind(window);
  let diagnosticEnabled=false;
  let diagnosticGeneration=0, diagnosticRequest=0, diagnosticReads=0;
  function requestUrl(input) {
    return typeof input === "string" ? input : input?.url || input?.href || "";
  }
  // The observer never reads credentials, Request bodies, file contents, or raw
  // response strings into the exported report. Only bounded technical schemas.
  async function diagnosticResponse(response, route) {
    const contentType=String(response.headers?.get("content-type")||"").toLowerCase();
    if(response.status===204)return {capture:"empty"};
    if(route==="download")return {capture:"unsupported"};
    if((route==="delete_stream"&&response.status>=200&&response.status<300)||contentType.includes("event-stream")||contentType.includes("ndjson"))return {capture:"stream"};
    if(Object.hasOwn(response,"diagnosticValue"))return shapeResponse(response.diagnosticValue);
    if(!contentType.includes("json"))return {capture:"unsupported"};
    if(Number(response.headers?.get("content-length"))>262144)return {capture:"too-large"};
    if(diagnosticReads>=4)return {capture:"busy"};
    if(!response.clone)return {capture:"unavailable"};
    diagnosticReads++;
    let reader,timer;
    try {
      reader=response.clone().body?.getReader();
      if(!reader)return {capture:"empty"};
      const decoder=new TextDecoder();let size=0,text="";
      const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),2500);});
      while(true){
        const chunk=await Promise.race([reader.read(),timeout]);
        if(!chunk)return {capture:"unavailable"};
        if(chunk.done)break;
        size+=chunk.value.byteLength;if(size>262144)return {capture:"too-large"};
        text+=decoder.decode(chunk.value,{stream:true});
      }
      return shapeResponse(JSON.parse(text+decoder.decode()));
    }catch{return {capture:"parse-error"};}
    finally{clearTimeout(timer);if(reader)void reader.cancel().catch(()=>{});diagnosticReads--;}
  }
  function shapeResponse(value){
    const rows=[value?.items,value?.home_items,value?.nodes,value?.files,value?.data?.items,value?.data?.home_items].find(a=>Array.isArray(a)&&a.length)||[value?.items,value?.home_items,value?.nodes,value?.files].find(Array.isArray);
    return {capture:"json",responseShape:diagnosticShape(value),responseCount:rows?.length,cursorPresent:!!(value?.next_cursor||value?.cursor||value?.data?.next_cursor),hasMore:typeof value?.has_more==="boolean"?value.has_more:undefined};
  }
  function diagnosticRoute(path) {
    return path==="/backend-api/files/library/nodes"?"nodes":path==="/backend-api/files/library"?"library":path.endsWith("/delete_stream")&&path.startsWith("/backend-api/files/library/files/")?"delete_stream":path.endsWith("/move")&&path.startsWith("/backend-api/files/library/")?"move":path.startsWith("/backend-api/files/library/directories")?"directories":path.includes("/favorites/status")&&path.startsWith("/backend-api/files/library/")?"favorites-status":path.startsWith("/backend-api/files/library/favorites")?"favorites":/^\/backend-api\/projects\/[^/]+\/files(?:\/|$)/.test(path)?"project-files":path.startsWith("/backend-api/files/download/")?"download":"";
  }
  function recordDiagnosticNetwork(input, init, promise, owner) {
    if(!diagnosticEnabled)return;
    try {
      const url=new URL(requestUrl(input),location.href);
      if(url.origin!==location.origin)return;
      const route=diagnosticRoute(url.pathname);
      if(!route)return;
      const method=String(init?.method||input?.method||"GET").toUpperCase(),start=performance.now(),account=pageAccountId,generation=diagnosticGeneration;
      const requestIdNumber=++diagnosticRequest;
      // Use presence and types only, not arbitrary query values.
      const query=Object.create(null);for(const key of url.searchParams.keys())query[key]="";
      const request={owner,route,method,requestIdNumber,queryShape:diagnosticShape(query),queryCursor:url.searchParams.has("cursor"),queryDirectory:url.searchParams.has("directory_id")||url.searchParams.has("parent_directory_id"),softDelete:url.searchParams.get("soft_delete")==="true"};
      const numeric=(v)=>typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=100000?v:undefined;
      const bool=(v)=>typeof v==="boolean"?v:v==="true"?true:v==="false"?false:undefined;
      let body;
      if(typeof init?.body==="string"&&init.body.length<=262144){try{body=JSON.parse(init.body);request.requestShape=diagnosticShape(body);}catch{}}
      const param=name=>body?.[name]??url.searchParams.get(name);
      request.limit=param("limit")!=null?numeric(Number(param("limit"))):undefined;
      request.page=param("page")!=null?numeric(Number(param("page"))):undefined;
      request.includeUploaded=bool(param("include_uploaded_files"));request.includeGenerated=bool(param("include_imagegen_files"));request.includeFiles=bool(param("include_files"));request.includeHidden=bool(param("include_hidden_files"));
      if(["suggested","all","recent"].includes(param("ranking")))request.ranking=param("ranking");
      if(route==="delete_stream"){request.fileIdPresent=!!param("file_id");request.parentKnown=!!param("parent_directory_id");request.fileNamePresent=!!param("file_name");}
      const active=()=>diagnosticEnabled&&generation===diagnosticGeneration&&account===pageAccountId;
      const emit=(type,data)=>{if(active())post(type,data);};
      promise.then(async response=>{
        if(!active())return;
        const summary={...request,httpStatus:response.status,durationMs:Math.round(performance.now()-start)};
        emit("gptlm:diagnostic-network",summary);
        const detail=await diagnosticResponse(response,route);
        emit("gptlm:diagnostic-network-detail",{...summary,...detail});
      },error=>{
        const summary={...request,httpStatus:0,durationMs:Math.round(performance.now()-start),aborted:error?.name==="AbortError"||init?.signal?.aborted===true};
        emit("gptlm:diagnostic-network",summary);
        emit("gptlm:diagnostic-network-detail",{...summary,capture:summary.aborted?"cancelled":"unavailable"});
      }).catch(()=>{});
    }catch{}
  }
  function observeDiagnosticFetch(input, init, responsePromise) {
    const recorder = window.__GPTLM_CAPTURE__;
    if (!recorder?.running || typeof recorder.observeExtensionFetch !== "function") return;
    const source = requestUrl(input);
    const url = new URL(source, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/backend-api/")) return;
    // Pass no Request object, authentication headers, cookies, upload bytes,
    // free-form names, or signed URL parameters into the diagnostic callback.
    const safeQuery = new URLSearchParams();
    for (const name of ["cursor", "limit", "page", "directory_id", "parent_directory_id", "include_files", "include_hidden_files"])
      if (url.searchParams.has(name)) safeQuery.set(name, url.searchParams.get(name));
    const method = String(init?.method || input?.method || "GET").toUpperCase();
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    const fields = ["target_ref", "target_refs", "cursor", "limit", "categories", "source", "directory_id", "parent_directory_id", "include_hidden_files", "include_files", "file_id"];
    const safeBody = {};
    for (const field of fields) if (body && Object.hasOwn(body, field)) safeBody[field] = body[field];
    const path = url.origin + url.pathname + (safeQuery.size ? `?${safeQuery}` : "");
    recorder.observeExtensionFetch(path, { method, headers: { "content-type": "application/json" },
      body: Object.keys(safeBody).length ? JSON.stringify(safeBody) : undefined }, responsePromise);
  }
  // Diagnostic observation is strictly opt-in. The console recorder is pasted
  // after this hook installs; it cannot intercept our already-captured fetch.
  // Hand it the *existing* promise, never a second request or auth headers.
  function originalFetch(input, init) {
    const responsePromise = nativeFetch(input, init);
    try { observeDiagnosticFetch(input, init, responsePromise); } catch {}
    recordDiagnosticNetwork(input,init,responsePromise,"manager");
    return responsePromise;
  }
  const TRANSIENT_INDEX_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);
  const INDEX_MAX_ATTEMPTS = 6;
  const INDEX_PAGE_SIZE = 100;
  const INDEX_LIMIT_UNSUPPORTED = new Set([400, 413, 422, 431]);

  function dragCarriesFiles(event) {
    const transfer = event?.dataTransfer;
    if (!transfer) return false;
    try {
      return Array.from(transfer.types || []).includes("Files") || Number(transfer.files?.length) > 0;
    } catch {
      return Number(transfer.files?.length) > 0;
    }
  }

  function managerOwnsProjectDrag(event) {
    const root = document.getElementById("gptlm-root");
    if (!root || root.dataset.surfaceMode !== "project") return false;
    const target = event.target instanceof Node ? event.target : null;
    return Boolean(target && root.contains(target));
  }

  function openNativeProjectSourcesModal() {
    if (document.getElementById("modal-project-add-source-dialog")) return true;
    const surface = findProjectSourceSurface();
    const candidates = [...(surface?.querySelectorAll?.('button[type="button"]') || [])];
    const addSourcesButton = candidates.find((button) => /(?:add|upload|attach).{0,24}(?:source|file)/i.test(
      `${button.getAttribute("aria-label") || ""} ${button.getAttribute("title") || ""} ${button.textContent || ""}`
    )) || (candidates.length === 1 ? candidates[0] : null);
    if (!addSourcesButton) return false;
    addSourcesButton.click();
    return true;
  }

  function handProjectDragToNativeSources(event) {
    if (!dragCarriesFiles(event) || !managerOwnsProjectDrag(event)) return;

    // Keep ChatGPT's conversation drop handler out of this one area only.
    // Opening the native Add sources modal lets the browser's next trusted
    // drag events land on ChatGPT's real "Drag sources here" drop zone.
    event.stopImmediatePropagation();
    openNativeProjectSourcesModal();
  }

  window.addEventListener("dragenter", handProjectDragToNativeSources, true);
  window.addEventListener("dragover", handProjectDragToNativeSources, true);


  function post(type, payload = {}) {
    synchronizeAccount();
    window.postMessage({ source: FROM_PAGE, type, payload,
      accountId: document.documentElement.dataset.themeAccountId || "" }, location.origin);
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const message = event.data;
    if (!message || message.source !== FROM_EXTENSION) return;
    synchronizeAccount();
    if (message.accountId && message.accountId !== pageAccountId) return;

    if(message.type === "gptlm:diagnostic-toggle") {
      diagnosticEnabled=message.payload?.enabled===true;
      diagnosticGeneration++;
      if (diagnosticEnabled) post("gptlm:diagnostic-context", libraryContextDetails());
      return;
    }
    if (message.type === "gptlm:i18n") {
      i18nMessages = { ...i18nMessages, ...(message.payload?.messages || {}) };
    } else if (message.type === "gptlm:source") {
      const operationAccountId = pageAccountId;
      void loadSource(message.payload?.source).catch((error) => {
        if (operationAccountId !== document.documentElement.dataset.themeAccountId || error?.name === "AbortError") return;
        post("gptlm:source-error", { source: message.payload?.source, error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:get-favorites") {
      if (!favoriteLoadPromise) {
        const operationAccountId = pageAccountId;
        const load = loadFavorites().catch((error) => {
          if (operationAccountId === document.documentElement.dataset.themeAccountId)
            post("gptlm:favorites-error", { error: error?.message || String(error) });
        });
        favoriteLoadPromise = load;
        void load.finally(() => { if (favoriteLoadPromise === load) favoriteLoadPromise = null; });
      }
    } else if (message.type === "gptlm:check-favorites") {
      const operationAccountId = pageAccountId;
      void checkFavoriteStatuses(message.payload?.ids, operationAccountId).catch((error) => {
        if (operationAccountId === document.documentElement.dataset.themeAccountId)
          post("gptlm:favorites-check-error", { error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:cancel-folder-crawl") {
      // Cancel only the matching crawled folder, never an unrelated manual folder request.
      treeFolderControllers.get(message.payload?.requestId)?.abort();
    } else if (message.type === "gptlm:load-folder") {
      const operationAccountId = pageAccountId;
      void loadFolderContents(message.payload || {}).catch((error) => {
        if (operationAccountId !== document.documentElement.dataset.themeAccountId || error?.name === "AbortError") return;
        post("gptlm:folder-load-error", { requestId: message.payload?.requestId || "", folderId: message.payload?.folderId || "", error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:refresh-folders") {
      const operationAccountId = pageAccountId;
      const requestId = message.payload?.requestId || "";
      void refreshDirectoryIndex(requestId).catch((error) => {
        if (operationAccountId === document.documentElement.dataset.themeAccountId && error?.name !== "AbortError")
          post("gptlm:folder-sync-error", { requestId, error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:cancel-image-previews") {
      imagePreviewController?.abort();
    } else if (message.type === "gptlm:refresh-image-previews") {
      const operationAccountId = pageAccountId;
      const requestId = message.payload?.requestId || "";
      void refreshImagePreviews(requestId, message.payload?.ids, message.payload?.folders).catch((error) => {
        if (operationAccountId !== document.documentElement.dataset.themeAccountId || error?.name === "AbortError") return;
        post("gptlm:image-preview-error", { requestId, error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:thumbnail") {
      const id = message.payload?.id;
      const operationAccountId = pageAccountId;
      void loadThumbnail(id).catch((error) => {
        if (operationAccountId === document.documentElement.dataset.themeAccountId)
          post("gptlm:thumbnail-error", { id, error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:set-favorite") {
      const operationAccountId = pageAccountId;
      void setNativeFavorite(message.payload || {}).catch((error) => {
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        post("gptlm:favorite-error", { requestId: message.payload?.requestId || "", id: message.payload?.id || "",
          error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:delete-folder") {
      const operationAccountId = pageAccountId;
      void deleteLibraryFolder(message.payload || {}).catch((error) => {
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        post("gptlm:folder-delete-error", { requestId: message.payload?.requestId || "", id: message.payload?.folderId || "",
          error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:index") {
      runIndex(message.payload || {}).catch((error) => post("gptlm:index-error", {
        requestId: message.payload?.requestId || "",
        error: error?.message || String(error)
      }));
    } else if (message.type === "gptlm:create-folder") {
      const operationAccountId = pageAccountId;
      void createLibraryFolder(message.payload || {}).catch((error) => {
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        post("gptlm:folder-error", { requestId: message.payload?.requestId || "", error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:move-files") {
      const operationAccountId = pageAccountId;
      void moveLibraryFiles(message.payload || {}).catch((error) => {
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        post("gptlm:move-error", { requestId: message.payload?.requestId || "", error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:update-folder") {
      const operationAccountId = pageAccountId;
      void updateLibraryFolder(message.payload || {}).catch((error) => {
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        post("gptlm:folder-error", { requestId: message.payload?.requestId || "", error: error?.message || String(error) });
      });
    } else if (message.type === "gptlm:open-project-sources") {
      if (!openNativeProjectSourcesModal()) post("gptlm:project-upload-error", {
        error: "ChatGPT's Project Sources upload control is not available."
      });
    } else if (message.type === "gptlm:cancel-index") {
      indexController?.abort();
      indexController = null;
    } else if (message.type === "gptlm:delete") {
      runDelete(message.payload || {}).catch((error) => post("gptlm:delete-error", {
        requestId: message.payload?.requestId || "",
        error: error?.message || String(error),
        reason: error?.diagnosticReason || "unexpected", ...libraryContextDetails()
      }));
    } else if (message.type === "gptlm:project-delete") {
      runProjectDelete(message.payload || {}).catch((error) => post("gptlm:delete-error", {
        requestId: message.payload?.requestId || "",
        error: error?.message || String(error)
      }));
    } else if (message.type === "gptlm:project-snapshot") {
      runProjectSnapshot(message.payload || {}).catch((error) => post("gptlm:project-snapshot-error", {
        requestId: message.payload?.requestId || "",
        projectId: message.payload?.projectId || "",
        error: error?.message || String(error)
      }));
    } else if (message.type === "gptlm:cancel-delete") {
      deleteCancelled = true;
      for (const controller of deleteControllers.values()) controller.abort();
      deleteControllers.clear();
    } else if (message.type === "gptlm:open-native-file") {
      runNativeFileOpen(message.payload || {}).catch((error) => post("gptlm:native-file-open-error", {
        requestId: message.payload?.requestId || "",
        error: error?.message || String(error)
      }));
    } else if (message.type === "gptlm:open-project-file") {
      runProjectFileOpen(message.payload || {}).catch((error) => post("gptlm:project-file-open-error", {
        requestId: message.payload?.requestId || "",
        error: error?.message || String(error)
      }));
    } else if (message.type === "gptlm:restore-native-library-state") {
      restoreNativeLibrarySearch();
    } else if (message.type === "gptlm:native-search") {
      setNativeLibrarySearch(String(message.payload?.query || ""));
    } else if (message.type === "gptlm:auth-status") {
      post("gptlm:auth-status", {
        ...libraryContextDetails(),
        observedAt: latestLibraryRequest()?.observedAt || 0,
        projectReady: Boolean(lastAuthRequest?.headers?.length),
        projectObservedAt: lastAuthRequest?.observedAt || 0
      });
      if (!latestLibraryRequest()) void recoverLibraryContext();
    }
  });

  function rememberFavoriteTargetType(ref) {
    if (/^libfile_[a-z0-9_-]+$/i.test(ref?.library_file_id || "") &&
      typeof ref?.type === "string" && /^[a-z_]{3,48}$/i.test(ref.type)) favoriteTargetType = ref.type;
  }

  function rememberFavoriteTypesFromRequest(body) {
    try {
      const parsed = typeof body === "string" ? JSON.parse(body) : body;
      const refs = parsed?.target_refs || (parsed?.target_ref ? [parsed.target_ref] : []);
      for (const ref of refs) rememberFavoriteTargetType(ref);
    } catch {}
  }

  function updateFavoriteRecords(items) {
    for (const item of items || []) {
      const ref = item?.target_ref;
      rememberFavoriteTargetType(ref);
      const id = ref?.library_file_id;
      if (!/^libfile_[a-z0-9_-]+$/i.test(id || "")) continue;
      const favorite = item.favorite !== undefined ? item.favorite : item;
      const serverId = typeof favorite?.favorite_id === "string" ? favorite.favorite_id : "";
      const recent = recentFavoriteWrites.get(id);
      if (recent && recent.until > Date.now() && recent.favoriteId !== serverId) continue;
      if (recent) recentFavoriteWrites.delete(id);
      if (serverId) favoriteIds.set(id, serverId);
      else if (item.favorite === null || item.favorite === false) favoriteIds.delete(id);
    }
  }

  function confirmFavoriteWrite(id, favoriteId) {
    if (favoriteId) favoriteIds.set(id, favoriteId);
    else favoriteIds.delete(id);
    if (recentFavoriteWrites.size > 128) {
      for (const [key, previous] of recentFavoriteWrites) {
        if (previous.until <= Date.now()) recentFavoriteWrites.delete(key);
      }
    }
    recentFavoriteWrites.set(id, { favoriteId, until: Date.now() + 60_000 });
    favoriteLoadRevision += 1;
  }

  function validFavoriteId(id) {
    return typeof id === "string" && id.length > 0 && id.length <= 512 && !/[\s\u0000-\u001f\u007f]/.test(id) && id !== "." && id !== "..";
  }

  async function loadFavorites() {
    if (!nodesTemplate()?.url) return;
    const operationAccountId = pageAccountId;
    const revision = favoriteLoadRevision;
    const headers = authenticatedHeaders(nodesTemplate().headers || []);
    const base = new URL("/backend-api/files/library/favorites", location.origin);
    base.searchParams.set("limit", "50");
    const cursors = new Set();
    const ids = new Set();
    const entries = [];
    let complete = false;
    for (let page = 0; page < 100; page += 1) {
      if (operationAccountId !== document.documentElement.dataset.themeAccountId || revision !== favoriteLoadRevision) return;
      const cursor = base.searchParams.get("cursor") || "";
      if (cursors.has(cursor)) throw new Error("Favorite pagination repeated a cursor.");
      cursors.add(cursor);
      const response = await fetchIndexPageWithRetry(base.href, { method:"GET", headers, credentials:"include", cache:"no-store" }, { page:page + 1 });
      const json = await response.json();
      if (!Array.isArray(json.items)) throw new Error("Unexpected favorites response.");
      for (const item of json.items) {
        rememberFavoriteTargetType(item?.target_ref);
        const id = item?.target_ref?.library_file_id;
        if (/^libfile_[a-z0-9_-]+$/i.test(id || "")) {
          ids.add(id);
          if (typeof item.favorite_id === "string" && item.favorite_id)
            entries.push({ id, favoriteId: item.favorite_id });
        }
      }
      const next = findNextCursor(json, cursor);
      if (!next) { complete = true; break; }
      base.searchParams.set("cursor", next);
    }
    if (complete && revision === favoriteLoadRevision && operationAccountId === document.documentElement.dataset.themeAccountId) {
      favoriteIds.clear();
      for (const entry of entries) favoriteIds.set(entry.id, entry.favoriteId);
      for (const [id, recent] of recentFavoriteWrites) {
        if (recent.until <= Date.now()) { recentFavoriteWrites.delete(id); continue; }
        if (recent.favoriteId) {
          ids.add(id);
          favoriteIds.set(id, recent.favoriteId);
        } else {
          ids.delete(id);
          favoriteIds.delete(id);
        }
      }
      post("gptlm:favorites-snapshot", { ids: [...ids], entries: [...favoriteIds].map(([id, favoriteId]) => ({ id, favoriteId })) });
    }
  }

  function favoriteTargetRef(id) {
    if (!/^libfile_[a-z0-9_-]+$/i.test(id || "")) throw new Error("Invalid Library file ID.");
    // Prefer the actual native enum observed in this account. The sanitized
    // diagnostic hides its literal spelling; avoid locking the protocol to it.
    return { type: favoriteTargetType || "library_file", library_file_id: id };
  }

  function favoriteHeaders({ write = false } = {}) {
    const template = lastNodesRequest || lastPostRequest;
    if (!template?.headers?.length) throw new Error(tr("phLibraryAccessNotReady"));
    const headers = authenticatedHeaders(template.headers);
    headers.set("accept", "application/json");
    if (write) headers.set("content-type", "application/json");
    // Native favorite calls do not require synthetic folder/file routing headers.
    return headers;
  }

  async function readFavoriteStatuses(ids, accountId) {
    const refs = ids.map(favoriteTargetRef);
    const url = new URL("/backend-api/files/library/favorites/status", location.origin);
    const response = await originalFetch(url.href, { method: "POST", headers: favoriteHeaders({ write: true }),
      credentials: "include", cache: "no-store", body: JSON.stringify({ target_refs: refs }) });
    if (!response.ok) throw new Error(`Favorite status failed (HTTP ${response.status}).`);
    const data = await response.json().catch(() => null);
    if (!Array.isArray(data?.items)) throw new Error("Unexpected favorite status response.");
    if (accountId !== document.documentElement.dataset.themeAccountId) return [];
    const expected = new Set(ids);
    const verified = [];
    for (const item of data.items) {
      const id = item?.target_ref?.library_file_id;
      if (!expected.has(id) || (item.availability !== undefined && item.availability !== "available")) continue;
      const serverId = item.favorite?.favorite_id;
      if (item.favorite !== null && !validFavoriteId(serverId)) continue;
      if (item.favorite?.target_ref?.library_file_id && item.favorite.target_ref.library_file_id !== id) continue;
      rememberFavoriteTargetType(item.target_ref);
      updateFavoriteRecords([item]);
      const recent = recentFavoriteWrites.get(id);
      if (recent && recent.until > Date.now() && recent.favoriteId !== (serverId || "")) continue;
      verified.push({ id, favorite: Boolean(serverId), favoriteId: serverId || "" });
    }
    return verified;
  }

  async function checkFavoriteStatuses(rawIds, accountId) {
    const ids = [...new Set(Array.isArray(rawIds) ? rawIds : [])]
      .filter((id) => /^libfile_[a-z0-9_-]+$/i.test(id)).slice(0, 20);
    if (!ids.length) return;
    const items = await readFavoriteStatuses(ids, accountId);
    if (accountId === document.documentElement.dataset.themeAccountId)
      post("gptlm:observed-favorites", { items, checkedIds: ids });
  }

  async function lookupFavoriteId(id, accountId, force = false) {
    if (!force && favoriteIds.has(id)) return favoriteIds.get(id);
    if (!force) {
      const statuses = await readFavoriteStatuses([id], accountId);
      if (accountId !== document.documentElement.dataset.themeAccountId) return "";
      const confirmed = statuses.find((item) => item.id === id);
      if (confirmed?.favoriteId) return confirmed.favoriteId;
    }
    // A status response can lag a write. The full listing recovers the actual
    // relationship ID; a partial listing cannot certify that it is absent.
    const urlList = new URL("/backend-api/files/library/favorites", location.origin);
    urlList.searchParams.set("limit", "50");
    const headers = favoriteHeaders();
    const seen = new Set();
    for (let page = 0; page < 100; page += 1) {
      if (accountId !== document.documentElement.dataset.themeAccountId) return "";
      const cursor = urlList.searchParams.get("cursor") || "";
      if (seen.has(cursor)) throw new Error("Favorite pagination repeated a cursor.");
      seen.add(cursor);
      const result = await originalFetch(urlList.href, { method: "GET", headers, credentials: "include", cache: "no-store" });
      if (!result.ok) throw new Error(`Favorite listing failed (HTTP ${result.status}).`);
      const data = await result.json().catch(() => null);
      if (!Array.isArray(data?.items)) throw new Error("Unexpected favorites response.");
      const match = data.items.find((entry) => entry?.target_ref?.library_file_id === id);
      if (accountId !== document.documentElement.dataset.themeAccountId) return "";
      if (validFavoriteId(match?.favorite_id)) {
        rememberFavoriteTargetType(match.target_ref);
        favoriteIds.set(id, match.favorite_id);
        return match.favorite_id;
      }
      const next = findNextCursor(data, cursor);
      if (!next) return "";
      urlList.searchParams.set("cursor", next);
    }
    throw new Error("Favorite listing exceeded the safe page limit.");
  }

  async function setNativeFavorite({ requestId = "", id, favorite, favoriteId = "" } = {}) {
    synchronizeAccount();
    const operationAccountId = pageAccountId;
    favoriteTargetRef(id);
    if (typeof favorite !== "boolean") throw new Error("Invalid favorite state.");
    let confirmationId = "";
    if (favorite) {
      // A native favoriting action may have happened since the last UI sync.
      // Validate any existing ID before creating a second server record.
      const statuses = await readFavoriteStatuses([id], operationAccountId);
      if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
      const status = statuses.find((entry) => entry.id === id);
      if (!status) throw new Error("ChatGPT could not verify the current favorite state.");
      confirmationId = status.favoriteId;
      if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
      if (!confirmationId) {
        const url = new URL("/backend-api/files/library/favorites", location.origin);
        const headers = favoriteHeaders({ write: true });
        const response = await originalFetch(url.href, { method: "POST", headers,
          credentials: "include", cache: "no-store", body: JSON.stringify({ target_ref: favoriteTargetRef(id) }) });
        const json = await response.json().catch(() => null);
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        if (!response.ok) throw new Error(`ChatGPT rejected the favorite (HTTP ${response.status}).`);
        const record = json?.favorite || json?.data?.favorite || json;
        if (record?.target_ref?.library_file_id && record.target_ref.library_file_id !== id)
          throw new Error("ChatGPT returned a favorite for a different Library file.");
        if (validFavoriteId(record?.favorite_id) && record?.target_ref?.library_file_id === id) {
          rememberFavoriteTargetType(record.target_ref);
          confirmationId = record.favorite_id;
        } else {
          // HTTP 200 without a record ID is not proof of success. Reconcile
          // against the native status/list endpoints before acknowledging it.
          for (let attempt = 0; attempt < 3 && !confirmationId; attempt += 1) {
            if (attempt) await new Promise((resolve) => setTimeout(resolve, attempt * 240));
            confirmationId = await lookupFavoriteId(id, operationAccountId);
            if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
          }
          if (!validFavoriteId(confirmationId))
            throw new Error("ChatGPT returned HTTP 200 but did not provide or confirm a favorite record.");
        }
      }
      confirmFavoriteWrite(id, confirmationId);
    } else {
      confirmationId = favoriteIds.get(id) || (validFavoriteId(favoriteId) ? favoriteId : "") ||
        await lookupFavoriteId(id, operationAccountId);
      if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
      if (!validFavoriteId(confirmationId)) {
        // The complete native status/list already shows this file unstarred.
        // Reconcile the UI without sending DELETE for an invented record ID.
        confirmFavoriteWrite(id, "");
        if (operationAccountId === document.documentElement.dataset.themeAccountId)
          post("gptlm:favorite-changed", { requestId, id, favorite: false, favoriteId: "" });
        return;
      }
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const url = new URL(`/backend-api/files/library/favorites/${encodeURIComponent(confirmationId)}`, location.origin);
        const headers = favoriteHeaders();
        const response = await originalFetch(url.href, { method: "DELETE", headers,
          credentials: "include", cache: "no-store" });
        const json = response.status === 204 ? null : await response.json().catch(() => null);
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        if (response.status === 204 || (response.ok && json?.success === true)) break;
        if (response.status === 404 && attempt === 0) {
          favoriteIds.delete(id);
          recentFavoriteWrites.delete(id);
          const replacement = await lookupFavoriteId(id, operationAccountId, true);
          if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
          if (replacement && replacement !== confirmationId) {
            confirmationId = replacement;
            continue;
          }
          if (!replacement) break; // The completed server listing confirms it is already absent.
        }
        throw new Error(`ChatGPT did not confirm unfavoriting (HTTP ${response.status}).`);
      }
      confirmFavoriteWrite(id, "");
    }
    if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
    post("gptlm:favorite-changed", { requestId, id, favorite, favoriteId: favorite ? confirmationId : "" });
  }

  async function deleteLibraryFolder({ requestId = "", folderId, isRoot = false } = {}) {
    synchronizeAccount();
    const operationAccountId = pageAccountId;
    const id = libraryDirectoryId(folderId);
    if (isRoot || knownRootDirectoryIds.has(id)) throw new Error("The Library root cannot be deleted.");
    // The root is not a user folder and must never be a deletion target.
    const url = new URL(`/backend-api/files/library/directories/${encodeURIComponent(id)}`, location.origin);
    const headers = libraryWriteHeaders({ pathname: url.pathname,
      route: "/backend-api/files/library/directories/{directory_id}" });
    const response = await originalFetch(url.href, { method: "DELETE", headers,
      credentials: "include", cache: "no-store" });
    const json = await response.json().catch(() => null);
    if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
    if (!response.ok || json?.success !== true) {
      throw new Error(`ChatGPT did not confirm folder deletion (HTTP ${response.status}).`);
    }
    post("gptlm:folder-deleted", { requestId, id });
  }

  // /directories/{id} returns breadcrumbs, NOT the files in that directory.
  // ChatGPT requests /nodes?parent_directory_id={id} when opening a folder.
  async function loadFolderContents({ requestId = "", folderId, tree = false, full = false } = {}) {
    synchronizeAccount();
    if (!nodesTemplate()?.url) throw new Error(tr("phLibraryAccessNotReady"));
    const operationAccountId = pageAccountId;
    const id = libraryDirectoryId(folderId);
    if (tree) treeFolderControllers.get(requestId)?.abort();
    else folderController?.abort();
    const controller = new AbortController();
    if (tree) treeFolderControllers.set(requestId, controller);
    else folderController = controller;
    const replay = buildListRequest(nodesTemplate());
    const url = new URL(replay.url);
    url.searchParams.set("parent_directory_id", id);
    url.searchParams.set("include_hidden_files", full && tree ? "true" : "false");
    url.searchParams.set("include_files", "true");
    url.searchParams.set("include_saved_entities", "true");
    url.searchParams.delete("limit"); // Native folder pagination is cursor-based.
    const ids = new Set();
    const cursors = new Set();
    let pages = 0;
    try {
      while (pages < 10000 && !controller.signal.aborted) {
        const cursor = url.searchParams.get("cursor") || "";
        if (cursors.has(cursor)) throw new Error("Folder pagination repeated a cursor.");
        cursors.add(cursor);
        const response = await fetchIndexPageWithRetry(url.href, { ...replay.init, signal: controller.signal },
          { requestId, signal: controller.signal, page: ++pages });
        const data = await response.json();
        const rows = findNodeArray(data);
        if (!rows) throw new Error("ChatGPT did not return a folder listing.");
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        const normalized = rows.map(normalizeNode).filter((item) => item && !item.trashedAt);
        observeRootDirectories(normalized);
        const items = normalized.filter(item => !item.isRoot && item.id !== id);
        // A scoped response must not silently turn a global listing into children.
        if (items.some(item => (item.parentDirectoryKnown && item.parentDirectoryId !== id &&
            !(item.parentDirectoryId === "" && knownRootDirectoryIds.has(id))) ||
            (item.isRootLevel === true && !knownRootDirectoryIds.has(id)))) {
          throw new Error(tr("phLibraryResponseChanged"));
        }
        for (const item of items) {
          // A response scoped to this folder knows its parent even when a
          // compact file record omits parent_directory_id.
          if (!item.parentDirectoryKnown || !item.parentDirectoryId) {
            item.parentDirectoryId = id;
            item.parentDirectoryKnown = true;
          }
          ids.add(item.id);
        }
        post("gptlm:folder-page", { requestId, folderId: id, items });
        const next = findNextCursor(data, cursor);
        if (!next) {
          if (data.has_more === true || data.hasMore === true || data.data?.has_more === true) throw new Error("Incomplete folder listing.");
          post("gptlm:folder-loaded", { requestId, folderId: id, ids: [...ids], pages });
          return;
        }
        url.searchParams.set("cursor", next);
      }
      if (!controller.signal.aborted) throw new Error("Folder listing exceeded the safe page limit.");
    } finally {
      if (tree && treeFolderControllers.get(requestId) === controller) treeFolderControllers.delete(requestId);
      if (!tree && folderController === controller) folderController = null;
    }
  }

  async function refreshDirectoryIndex(requestId = "") {
    synchronizeAccount();
    if (!nodesTemplate()?.url) throw new Error(tr("phLibraryAccessNotReady"));
    const operationAccountId = pageAccountId;
    directoryController?.abort();
    const controller = new AbortController();
    directoryController = controller;
    const replay = buildListRequest(nodesTemplate());
    const url = new URL(replay.url);
    url.searchParams.delete("limit");
    url.searchParams.set("include_files", "false");
    url.searchParams.set("include_hidden_files", "false");
    url.searchParams.set("include_saved_entities", "false");
    const cursors = new Set();
    try {
      for (let page = 0; page < 100 && !controller.signal.aborted; page += 1) {
        const cursor = url.searchParams.get("cursor") || "";
        if (cursors.has(cursor)) throw new Error("Folder index repeated a cursor.");
        cursors.add(cursor);
        const response = await fetchIndexPageWithRetry(url.href, { ...replay.init, signal: controller.signal },
          { signal: controller.signal, page: page + 1 });
        const data = await response.json();
        const rows = findNodeArray(data);
        if (!rows) throw new Error("Folder list format changed.");
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        const items = rows.map(normalizeNode).filter((item) => item?.kind === "folder" && !item.trashedAt);
        observeRootDirectories(items);
        if (items.length) post("gptlm:observed-page", { items });
        const next = findNextCursor(data, cursor);
        if (!next) { post("gptlm:folders-refreshed", { requestId }); return; }
        url.searchParams.set("cursor", next);
      }
      if (!controller.signal.aborted) throw new Error("Folder index is incomplete.");
    } finally {
      if (directoryController === controller) directoryController = null;
    }
  }

  // The native /nodes listing hydrates thumbnails even when the image-only
  // POST returns null for the same files. Reuse that response shape first.
  async function refreshImagePreviews(requestId = "", requestedIds = [], folderHints = []) {
    synchronizeAccount();
    if (imagePreviewController) return;
    const template = lastNodesRequest || lastPostRequest;
    if (!template?.headers?.length) throw new Error(tr("phLibraryAccessNotReady"));
    const accountId = pageAccountId;
    const controller = new AbortController();
    imagePreviewController = controller;
    const targets = new Set((Array.isArray(requestedIds) ? requestedIds : [])
      .filter((id) => /^libfile_[a-z0-9_-]+$/i.test(id)));
    const found = new Set();
    let pages = 0;
    let nativeFailed = false;
    const targetsByFolder = new Map();
    const scopedExamined = new Set();
    for (const hint of Array.isArray(folderHints) ? folderHints : []) {
      if (!targets.has(hint?.id) || !isLibraryDirectoryId(hint?.parentDirectoryId)) continue;
      const folderId = hint.parentDirectoryId;
      if (!targetsByFolder.has(folderId)) targetsByFolder.set(folderId, new Set());
      targetsByFolder.get(folderId).add(hint.id);
    }

    const scan = async (method, parentDirectoryId = "", folderTargets = targets) => {
      const native = method === "GET" ? buildListRequest(nodesTemplate()) : null;
      const url = native ? new URL(native.url) : new URL("/backend-api/files/library", location.origin);
      const headers = native ? native.init.headers : authenticatedHeaders(template.headers);
      if (native) {
        // Use the same hydration flag as ChatGPT's own Library listings.
        url.searchParams.set("include_hidden_files", "false");
        url.searchParams.set("hydrate_folder_thumbnails", "true");
        if (parentDirectoryId) url.searchParams.set("parent_directory_id", parentDirectoryId);
        if (native.nativeLimit) url.searchParams.set("limit", native.nativeLimit);
        else url.searchParams.delete("limit");
      } else {
        headers.set("accept", "application/json");
        headers.set("content-type", "application/json");
        headers.set("x-openai-target-path", url.pathname);
        headers.set("x-openai-target-route", url.pathname);
      }
      const body = {
        limit: 50, categories: ["image"], source: null,
        include_hidden_files: false, include_saved_entities: true,
        include_sites: false, trashed_only: false
      };
      if (lastPostRequest?.body?.external_account_keys)
        body.external_account_keys = lastPostRequest.body.external_account_keys;
      const cursors = new Set();
      const examined = new Set();
      let cursor = "";
      for (let page = 0; page < (parentDirectoryId ? 250 : 1000); page += 1) {
        if (controller.signal.aborted) throw new DOMException(tr("phCancelled"), "AbortError");
        if (accountId !== document.documentElement.dataset.themeAccountId) return;
        if (cursors.has(cursor)) throw new Error("Image preview pagination repeated a cursor.");
        cursors.add(cursor);
        if (method === "GET") {
          if (cursor) url.searchParams.set("cursor", cursor);
          else url.searchParams.delete("cursor");
        }
        const response = await originalFetch(url.href, {
          method, headers, credentials: "include", cache: "no-store", signal: controller.signal,
          ...(method === "POST" ? { body: JSON.stringify({ ...body, cursor: cursor || null }) } : {})
        });
        if (!response.ok) {
          if ([401, 403].includes(response.status))
            throw new Error(`Image preview authorization failed (HTTP ${response.status}).`);
          const error = new Error(`Image preview listing failed (HTTP ${response.status}).`);
          error.status = response.status;
          throw error;
        }
        const json = await response.json();
        const records = findNodeArray(json);
        if (!records) throw new Error("Image preview listing changed format.");
        if (accountId !== document.documentElement.dataset.themeAccountId) return;
        const items = [];
        for (const raw of records) {
          const item = normalizeNode(raw);
          if (item && folderTargets.has(item.id)) {
            examined.add(item.id);
            if (method === "GET" && parentDirectoryId) scopedExamined.add(item.id);
          }
          const isImage = item && (/^image\//i.test(item.mimeType) ||
            item.libraryFileCategory === "image" ||
            /^(png|jpe?g|gif|webp|avif|bmp|svg|heic|heif|tiff?)$/i.test(item.extension));
          if (!item || item.kind !== "file" || !isImage || !item.previewUrl) continue;
          let preview;
          try { preview = new URL(item.previewUrl, location.origin); } catch { continue; }
          if (preview.protocol !== "https:") continue;
          items.push({ id: item.id, url: preview.href });
          found.add(item.id);
        }
        if (items.length) post("gptlm:image-preview-page", { requestId, items });
        pages += 1;
        // One scan streams every page into transient memory; only stop early
        // once all specifically requested visible images have been resolved.
        if (folderTargets.size && [...folderTargets].every((id) => found.has(id) || examined.has(id))) return;
        const next = findNextCursor(json, cursor);
        if (!next) return;
        cursor = next;
      }
      throw new Error("Image preview listing exceeded the 1000-page safety limit.");
    };
    try {
      if (nodesTemplate()) {
        // A top-level /nodes scan often omits children of nested directories.
        // Use scoped native folder listings first, grouped by verified parent ID.
        // Stop each folder's pagination as soon as its requested images resolve.
        for (const [folderId, folderTargets] of targetsByFolder) {
          if ([...folderTargets].every((id) => found.has(id))) continue;
          try { await scan("GET", folderId, folderTargets); }
          catch (error) {
            if ([401, 403].includes(error?.status) || /authorization/i.test(error?.message || "")) throw error;
            // A failed folder hydration must not block the generic listing fallback.
          }
        }
        try {
          const remaining = new Set([...targets].filter(id => !found.has(id) && !scopedExamined.has(id)));
          if (!targets.size || remaining.size) await scan("GET", "", remaining);
        }
        catch (error) {
          if ([401, 403].includes(error?.status) || /authorization/i.test(error?.message || "")) throw error;
          // A native /nodes response can be temporarily unsupported. Keep the
          // captured image-category POST as a compatibility fallback.
          if (!lastPostRequest) throw error;
          nativeFailed = true;
        }
      }
      if ((!nodesTemplate() || nativeFailed || (targets.size && [...targets].some((id) => !found.has(id)))) && lastPostRequest)
        await scan("POST");
      if (accountId === document.documentElement.dataset.themeAccountId)
        post("gptlm:image-preview-complete", { requestId, pages, resolved: [...found] });
    } finally {
      if (imagePreviewController === controller) imagePreviewController = null;
    }
  }

  async function loadThumbnail(id) {
    if (typeof id !== "string" || !/^libfile_[a-z0-9_-]+$/i.test(id)) return;
    synchronizeAccount();
    if (!(lastNodesRequest || lastPostRequest)?.url) { post("gptlm:thumbnail-error", { id, error: "Library access is not ready." }); return; }
    if (thumbnailRequests.has(id)) return thumbnailRequests.get(id);
    const operationAccountId = pageAccountId;
    const promise = (async () => {
      const url = new URL(`/backend-api/files/library/files/${encodeURIComponent(id)}/thumbnail`, location.origin);
      const headers = authenticatedHeaders((lastNodesRequest || lastPostRequest).headers);
      headers.set("accept", "application/json");
      headers.set("x-openai-target-path", url.pathname);
      headers.set("x-openai-target-route", "/backend-api/files/library/files/{library_file_id}/thumbnail");
      const response = await originalFetch(url.href, { method: "GET", headers, credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error(`Thumbnail HTTP ${response.status}`);
      const data = await response.json();
      if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
      if (typeof data?.thumbnail_url === "string" && /^https:\/\//i.test(data.thumbnail_url))
        post("gptlm:thumbnail-result", { id, url: data.thumbnail_url });
      else post("gptlm:thumbnail-error", { id, error: "No preview is available." });
    })().finally(() => thumbnailRequests.delete(id));
    thumbnailRequests.set(id, promise);
    return promise;
  }

  let sourceController = null;

  async function loadSource(source) {
    sourceController?.abort();
    sourceController = null;
    if (source === "all") return;
    if (source !== "generated" && source !== "uploaded") return;
    if (!nodesTemplate()?.url) throw new Error(tr("phLibraryAccessNotReady"));
    const operationAccountId = pageAccountId;
    const controller = new AbortController();
    sourceController = controller;
    const replay = buildListRequest(nodesTemplate());
    replay.init.signal = controller.signal;
    const url = new URL(replay.url);
    url.searchParams.set("source", source);
    const cursors = new Set();
    let page = 0;
    try {
      // Explicitly bound the request budget, then report incompleteness.
      while (page < 250 && !controller.signal.aborted) {
        const cursor = url.searchParams.get("cursor") || "";
        if (cursors.has(cursor)) throw new Error("Source pagination repeated a cursor.");
        cursors.add(cursor);
        const response = await fetchIndexPageWithRetry(url.href, replay.init, { signal: controller.signal, page: ++page });
        const json = await response.json();
        if (controller.signal.aborted || operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        const entries = findNodeArray(json);
        if (!entries) throw new Error("Source response was not a file list.");
        // Fetch observation also emits the page. The explicit emission ensures
        // future native fetch implementations cannot bypass this adapter.
        const items = entries.map(normalizeNode).filter((item) => item && item.kind === "file" && !item.trashedAt);
        observeRootDirectories(items);
        for (const item of items) item.sourceType = source;
        if (items.length) post("gptlm:observed-page", { items });
        const next = findNextCursor(json, cursor);
        if (!next) {
          if (json.has_more === true || json.hasMore === true || json.data?.has_more === true) throw new Error(tr("phLibraryResponseChanged"));
          post("gptlm:source-complete", { source, pages: page, complete: true });
          return;
        }
        url.searchParams.set("cursor", next);
      }
      if (!controller.signal.aborted) throw new Error(tr("phLibraryResponseChanged"));
    } finally {
      if (sourceController === controller) sourceController = null;
    }
  }

  async function runIndex(payload) {
    if (!lastNodesRequest?.url && !lastPostRequest?.url) {
      throw new Error(tr("phLibraryAccessNotReadyYet"));
    }

    const operationAccountId = pageAccountId;
    imagePreviewController?.abort(); // the index already supplies hydrated previews
    indexController?.abort();
    const controller = new AbortController();
    indexController = controller;
    const requestId = payload.requestId || crypto.randomUUID();
    const mode = payload.mode === "quick" ? "quick" : "full";
    const maxPages = Math.max(1, Math.min(10000, Number(payload.maxPages) || 10000));
    const stopAfterKnownPages = Math.max(2, Math.min(8, Number(payload.stopAfterKnownPages) || 3));
    const knownIds = new Set(Array.isArray(payload.knownIds) ? payload.knownIds.filter((id) => typeof id === "string" && id) : []);
    const spaces = /^\/space(?:\/|$)/.test(new URL(location.href).pathname);
    const replay = buildListRequest(lastNodesRequest || (spaces ? nodesTemplate() : lastPostRequest));
    replay.init.signal = controller.signal;

    let url = new URL(replay.url);
    let page = 0;
    let sourceOrder = 0;
    let visited = 0;
    let newCount = 0;
    let consecutiveKnownPages = 0;
    let stoppedEarly = false;
    const syncStartedAt = performance.now();
    let requestMsTotal = 0;
    let normalizeMsTotal = 0;
    const seen = new Map();
    const cursors = new Set();
    let reachedEnd = false;
    let pageSizeFallbackUsed = false;
    let prefetched = null;
    let pipelinedPages = 0;
    let rootScope = "";
    let rootProbeDone = false;
    let rootProbeIds = [];

    try {
      while (page < maxPages) {
        if (controller.signal.aborted) throw new DOMException(tr("phCancelled"), "AbortError");
        page += 1;
        const currentCursor = url.searchParams.get("cursor") || "";
        if (cursors.has(currentCursor)) throw new Error(tr("phLibraryResponseChanged"));
        cursors.add(currentCursor);
        if (replay.body) replay.init.body = JSON.stringify({ ...replay.body, ...(currentCursor ? { cursor: currentCursor } : {}) });
        const requestStartedAt = performance.now();
        let response;
        try {
          if (prefetched?.cursor === currentCursor) {
            response = await prefetched.response;
            prefetched = null;
          } else {
            response = await fetchIndexPageWithRetry(url.href, replay.init, {
              requestId, page, cursor: currentCursor, signal: controller.signal
            });
          }
        } catch (error) {
          // Some account configurations reject larger page sizes. Re-issue the
          // *first* page at the native observed limit, without skipping a cursor.
          if (page === 1 && !pageSizeFallbackUsed && replay.comprehensive &&
              INDEX_LIMIT_UNSUPPORTED.has(error?.status)) {
            pageSizeFallbackUsed = true;
            if (replay.nativeLimit) url.searchParams.set("limit", replay.nativeLimit);
            else url.searchParams.delete("limit");
            cursors.delete(currentCursor);
            page -= 1;
            continue;
          }
          throw error;
        }
        const json = await response.json();
        requestMsTotal += performance.now() - requestStartedAt;
        const nodes = findNodeArray(json);
        if (!nodes) throw new Error(tr("phLibraryResponseChanged"));

        if (operationAccountId !== document.documentElement.dataset.themeAccountId || controller.signal.aborted) throw new DOMException(tr("phCancelled"), "AbortError");
        emitSpaceArtifacts(nodes);
        const normalizationStart = performance.now();
        const normalized = nodes.map(normalizeNode).filter(item => item && !item.trashedAt);
        observeRootDirectories(normalized);
        normalizeMsTotal += performance.now() - normalizationStart;
        const nextCursor = findNextCursor(json, currentCursor);
        // Spaces' unscoped listing in the live trace returned root-level
        // records. Once the first page proves a single root, walk that exact
        // native scope instead of scanning the same root again in the crawler.
        // Never reuse a cursor from a different query or assume an unknown root.
        if (spaces && mode === "full" && replay.comprehensive && !rootProbeDone && page === 1) {
          rootProbeDone = true;
          const root = knownRootDirectoryIds.size === 1 ? [...knownRootDirectoryIds][0] : "";
          if (root && nextCursor && normalized.length === nodes.length && normalized.some(item => !item.isRoot) &&
              normalized.every(item => item.isRoot || (item.isRootLevel === true && item.parentDirectoryId === root))) {
            rootScope = root;
            rootProbeIds = normalized.filter(item => !item.isRoot).map(item => item.id);
            url.searchParams.set("parent_directory_id", root);
            cursors.clear();
            page = 0;
            continue;
          }
        }
        if (rootScope) {
          const wrongScope = knownRootDirectoryIds.size !== 1 || normalized.some(item => !item.isRoot && item.id !== rootScope &&
              ((item.parentDirectoryKnown && item.parentDirectoryId !== rootScope && item.parentDirectoryId !== "") || item.isRootLevel === false));
          // If a native variant disagrees with the probe, keep the original
          // unscoped full-index path. No records have been emitted yet.
          if (page === 1 && (wrongScope || rootProbeIds.some(id => !normalized.some(item => item.id === id)))) {
            rootScope = "";
            url.searchParams.delete("parent_directory_id");
            cursors.clear();
            page = 0;
            continue;
          }
          if (wrongScope) throw new Error(tr("phLibraryResponseChanged"));
          for (const item of normalized) {
            if (item.isRoot || item.id === rootScope) continue;
            item.parentDirectoryId = rootScope;
            item.parentDirectoryKnown = true;
          }
        }
        // Cursor N+1 is known now. Overlap its network wait with normalization
        // and delivery of page N; never guess ahead or prefetch quick-scan pages.
        if (mode === "full" && nextCursor && nextCursor !== currentCursor &&
            page < maxPages && !cursors.has(nextCursor)) {
          const nextUrl = new URL(url.href);
          nextUrl.searchParams.set("cursor", nextCursor);
          const init = { ...replay.init, ...(replay.body ? {
            body: JSON.stringify({ ...replay.body, cursor: nextCursor })
          } : {}) };
          const response = fetchIndexPageWithRetry(nextUrl.href, init, {
            requestId, page: page + 1, cursor: nextCursor, signal: controller.signal
          });
          // A rejected speculative request must not become an unhandled
          // rejection before the next loop consumes its actual result.
          void response.catch(() => {});
          prefetched = { cursor: nextCursor, response };
          pipelinedPages += 1;
        }

        const normalizeStartedAt = performance.now();
        const batch = [];
        let pageUnknown = 0;
        let pageKnown = 0;
        for (const item of normalized) {
          item.sourceOrder = sourceOrder++;
          visited += 1;
          const wasKnown = knownIds.has(item.id);
          if (wasKnown) pageKnown += 1;
          else {
            pageUnknown += 1;
            newCount += 1;
            knownIds.add(item.id);
          }
          const previous = seen.get(item.id);
          const merged = previous ? mergeItems(previous, item) : item;
          seen.set(item.id, merged);
          batch.push(merged);
        }

        normalizeMsTotal += performance.now() - normalizeStartedAt;

        if (mode === "quick" && batch.length > 0 && pageUnknown === 0) consecutiveKnownPages += 1;
        else if (mode === "quick") consecutiveKnownPages = 0;

        post("gptlm:index-progress", {
          requestId,
          mode,
          page,
          visited,
          total: seen.size,
          newCount,
          knownCount: pageKnown,
          pageUnknown,
          consecutiveKnownPages,
          items: batch,
          rootIds: [...knownRootDirectoryIds],
          hasMore: Boolean(nextCursor)
        });

        if (!nextCursor) {
          if (json.has_more === true || json.hasMore === true || json.data?.has_more === true) throw new Error(tr("phLibraryResponseChanged"));
          reachedEnd = true;
          break;
        }
        if (mode === "quick" && consecutiveKnownPages >= stopAfterKnownPages) {
          stoppedEarly = true;
          break;
        }
        url.searchParams.set("cursor", nextCursor);
      }

      if (!reachedEnd && !stoppedEarly) throw new Error(tr("phLibraryResponseChanged"));
      if (rootScope && rootProbeIds.some(id => !seen.has(id))) throw new Error(tr("phLibraryResponseChanged"));
      post("gptlm:index-complete", {
        comprehensive: Boolean(replay.comprehensive && reachedEnd && !stoppedEarly),
        // A scoped traversal proves only its own root membership. Nested
        // folders are still traversed, and no global deletion is inferred.
        pruneSafe: !rootScope && !replay.derived,
        rootScan: rootScope && reachedEnd ? { folderId: rootScope,
          ids: [...seen.values()].filter(item => !item.isRoot && item.id !== rootScope).map(item => item.id) } : null,
        rootIds: [...knownRootDirectoryIds],
        requestId,
        mode,
        pages: page,
        visited,
        total: seen.size,
        newCount,
        stoppedEarly,
        consecutiveKnownPages,
        perf: {
          elapsedMs: Math.round(performance.now() - syncStartedAt),
          requestMs: Math.round(requestMsTotal),
          normalizeMs: Math.round(normalizeMsTotal),
          pipelinedPages,
          pageSizeFallbackUsed
        }
      });
    } catch (error) {
      if (error?.name === "AbortError") {
        post("gptlm:index-cancelled", { requestId, mode, pages: page, visited, total: seen.size, newCount });
      } else {
        throw error;
      }
    } finally {
      if (indexController === controller) indexController = null;
    }
  }

  async function fetchIndexPageWithRetry(url, init, context) {
    let lastError = null;
    for (let attempt = 1; attempt <= INDEX_MAX_ATTEMPTS; attempt += 1) {
      if (context.signal?.aborted) throw new DOMException(tr("phCancelled"), "AbortError");
      try {
        const response = await originalFetch(url, init);
        if (response.ok) return response;

        if (!TRANSIENT_INDEX_STATUS.has(response.status) || attempt >= INDEX_MAX_ATTEMPTS) {
          const failure = new Error(tr("phIndexRequestFailed", [response.status]));
          failure.status = response.status;
          failure.permanent = true;
          throw failure;
        }

        const delayMs = retryDelayMs(response, attempt);
        post("gptlm:index-retry", {
          requestId: context.requestId,
          page: context.page,
          attempt,
          maxAttempts: INDEX_MAX_ATTEMPTS,
          status: response.status,
          delayMs
        });
        await abortableDelay(delayMs, context.signal);
        continue;
      } catch (error) {
        if (error?.name === "AbortError" || error?.permanent) throw error;
        lastError = error;
        if (attempt >= INDEX_MAX_ATTEMPTS) throw error;
        const delayMs = retryDelayMs(null, attempt);
        post("gptlm:index-retry", {
          requestId: context.requestId,
          page: context.page,
          attempt,
          maxAttempts: INDEX_MAX_ATTEMPTS,
          status: 0,
          delayMs
        });
        await abortableDelay(delayMs, context.signal);
      }
    }
    throw lastError || new Error(tr("phIndexRequestFailed", ["—"]));
  }

  function retryDelayMs(response, attempt) {
    const retryAfter = response?.headers?.get?.("retry-after");
    if (retryAfter) {
      const seconds = Number(retryAfter);
      if (Number.isFinite(seconds) && seconds >= 0) return Math.min(30000, Math.max(500, seconds * 1000));
      const date = Date.parse(retryAfter);
      if (Number.isFinite(date)) return Math.min(30000, Math.max(500, date - Date.now()));
    }
    const base = Math.min(12000, 700 * (2 ** (attempt - 1)));
    return Math.round(base + Math.random() * Math.min(900, base * 0.25));
  }

  function abortableDelay(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException(tr("phCancelled"), "AbortError"));
      const timer = setTimeout(done, ms);
      signal?.addEventListener("abort", aborted, { once: true });
      function done() {
        signal?.removeEventListener("abort", aborted);
        resolve();
      }
      function aborted() {
        clearTimeout(timer);
        reject(new DOMException(tr("phCancelled"), "AbortError"));
      }
    });
  }

  function latestLibraryRequest() {
    return [lastNodesRequest, lastPostRequest].filter(req=>req?.headers?.length).sort((a,b)=>(b.observedAt||0)-(a.observedAt||0))[0] || null;
  }

  function libraryContextDetails() {
    return { ready: Boolean(latestLibraryRequest()), hasNodesContext: Boolean(lastNodesRequest),
      hasPostContext: Boolean(lastPostRequest), hasRecoveryContext: Boolean(libraryRecoveryCandidate) };
  }

  function deletionError(key, reason, args = []) {
    return Object.assign(new Error(tr(key, args)), { diagnosticReason: reason });
  }

  // A successful same-account native GET can seed a read-only probe when Spaces
  // was opened from an existing SPA session without a fresh Library request.
  // It never authorizes a write by itself: verify the established nodes route first.
  function rememberRecoveryCandidate(url, method, headers, account, generation) {
    if (generation !== accountGeneration || !account || account !== pageAccountId ||
        account !== document.documentElement.dataset.themeAccountId || method !== "GET" || !isBackendUrl(url)) return;
    const values = new Headers(headers);
    if (!values.get("authorization") || values.get("chatgpt-account-id") !== account) return;
    libraryRecoveryCandidate = { headers, observedAt: Date.now() };
  }

  async function recoverLibraryContext() {
    if (latestLibraryRequest()) return true;
    if (libraryRecovery) return libraryRecovery;
    const candidate = libraryRecoveryCandidate;
    if (!candidate) return false;
    const account = pageAccountId, generation = accountGeneration;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const operation = (async () => {
      try {
        const url = new URL("/backend-api/files/library/nodes", location.origin);
        const replay = buildListRequest({url:url.href, method:"GET", headers:candidate.headers});
        const response = await originalFetch(replay.url, {...replay.init, signal:controller.signal});
        if (!response.ok || !findNodeArray(await response.json())) return false;
        if (generation !== accountGeneration || account !== document.documentElement.dataset.themeAccountId) return false;
        if (!latestLibraryRequest()) rememberNodesRequest(url.href, "GET", candidate.headers);
        return Boolean(latestLibraryRequest());
      } catch { return false; }
      finally { clearTimeout(timer); }
    })();
    libraryRecovery = operation;
    try { return await operation; }
    finally { if (libraryRecovery === operation) libraryRecovery = null; }
  }

  function nodesTemplate() {
    if (lastNodesRequest?.headers?.length) return { ...lastNodesRequest, headers: latestLibraryRequest().headers };
    if (!lastPostRequest?.headers?.length) return null;
    // Spaces opens via ranked POST, not GET /nodes. Reuse only the observed
    // authenticated Library request headers with the established nodes route.
    const url = new URL("/backend-api/files/library/nodes", location.origin);
    url.searchParams.set("include_pages", "true");
    url.searchParams.set("include_sites", "true");
    url.searchParams.set("include_site_projects", "true");
    url.searchParams.set("include_provider_roots", "false");
    url.searchParams.set("defer_sharing_badges", "true");
    return { url: url.href, method: "GET", headers: lastPostRequest.headers,
      observedAt: lastPostRequest.observedAt, derived: true };
  }

  function buildListRequest(template) {
    const headers = authenticatedHeaders(template.headers || []);
    const url = new URL(template.url, location.href);
    const method = template.method === "POST" ? "POST" : "GET";
    if (method === "POST") {
      if (!isLibraryPostUrl(url.href)) throw new Error(tr("phObservedRequestInvalid"));
      // A ranked/filtered POST is a partial view, never safe for pruning cache entries.
      const body = { ...(template.body || {}) };
      delete body.cursor;
      headers.set("content-type", "application/json");
      return { url: url.href, body, comprehensive: false,
        init: { method, headers, credentials: "include", cache: "no-store" } };
    }
    if (!isNodesUrl(url.href)) throw new Error(tr("phObservedRequestInvalid"));
    const nativeLimit = url.searchParams.get("limit");
    url.searchParams.delete("cursor");
    url.searchParams.delete("categories");
    url.searchParams.delete("source");
    url.searchParams.delete("parent_directory_id");
    url.searchParams.delete("q");
    url.searchParams.delete("directory_id");
    url.searchParams.delete("ranking");
    url.searchParams.delete("home_tab");
    url.searchParams.delete("trashed_only");
    url.searchParams.delete("search");
    url.searchParams.delete("category");
    url.searchParams.set("include_files", "true");
    url.searchParams.set("include_folder_counts", "true");
    url.searchParams.set("include_saved_entities", "true");
    url.searchParams.set("include_hidden_files", "true");
    url.searchParams.set("hydrate_folder_thumbnails", "true");
    url.searchParams.set("limit", String(INDEX_PAGE_SIZE));
    headers.set("x-openai-target-path", url.pathname);
    headers.set("x-openai-target-route", "/backend-api/files/library/nodes");
    return { url: url.href, comprehensive: true, nativeLimit, derived: Boolean(template.derived),
      init: { method, headers, credentials: "include", cache: "no-store" } };
  }

  async function runNativeFileOpen(payload) {
    const requestId = payload.requestId || crypto.randomUUID();
    const item = payload.item || {};
    const libraryFileId = String(item.remoteToken || item.id || "");
    const fileName = String(item.name || "").trim();
    if (!/^libfile_[a-z0-9_-]+$/i.test(libraryFileId)) {
      throw new Error(tr("phNeedsRefreshedIndex", [fileName || tr("fileGeneric")]));
    }
    if (!fileName) throw new Error(tr("phSelectedFileNoFilename"));

    const sequence = ++nativeOpenSequence;
    const surface = libraryLayout()?.content || document.querySelector('main#main [data-testid="page-table-marquee-selection-surface"]')
      || document.querySelector('[role="tablist"][aria-label="Library sections"]')?.parentElement?.parentElement?.querySelector('[role="grid"]')
      || document.querySelector('[role="grid"]');
    if (!surface) throw new Error(tr("phLibraryAccessNotReady"));

    // Do not reveal or reposition ChatGPT's native Library surface. Doing so can
    // make its stale thumbnail/content URLs load again and can also disturb the
    // fullscreen viewer lifecycle. React still processes the hidden native
    // search input and updates its row DOM while GPT Space Manager is mounted.
    let row = findNativeLibraryRow(libraryFileId, fileName);
    let changedSearch = false;

    if (!row) {
      const nativeSearch = libraryLayout()?.header.querySelector('#artifacts-library-search-input, input[id^="library-search-"]') || document.querySelector('#artifacts-library-search-input, input[id^="library-search-"]');
      if (!nativeSearch) throw new Error(tr("phLibraryAccessNotReady"));

      if (nativeSearchBaselineValue === null) {
        nativeSearchBaselineValue = String(nativeSearch.value || "");
      }

      if (String(nativeSearch.value || "") !== fileName) {
        setNativeInputValue(nativeSearch, fileName);
        changedSearch = true;
      }

      row = await waitFor(() => findNativeLibraryRow(libraryFileId, fileName), 6000, 50);
    }

    if (sequence !== nativeOpenSequence) return;
    if (!row) {
      // If this handoff failed before ChatGPT accepted a click, restore any
      // native search state we changed so disabling the manager is clean.
      if (changedSearch) restoreNativeLibrarySearch();
      throw new Error(tr("phNeedsRefreshedIndex", [fileName]));
    }

    const fileButton = row.querySelector('a[data-library-item-action]') || [...row.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === fileName)
      || row.querySelector('button[class*="cursor-pointer"]')
      || row.querySelector("button");
    if (!fileButton || (/^\/space(?:\/|$)/.test(location.pathname) && !fileButton.matches("a[data-library-item-action]"))) {
      if (changedSearch) restoreNativeLibrarySearch();
      throw new Error(tr("phLibraryResponseChanged"));
    }

    // The filename click is the only success boundary. Once ChatGPT accepts it,
    // GPT Space Manager leaves the native Library state alone until the user
    // closes the viewer. Resetting the native search while the viewer is open can
    // cause ChatGPT to tear the preview back down immediately.
    fileButton.click();
    post("gptlm:native-file-opened", { requestId, libraryFileId });

    const viewer = await waitFor(() => findNativeFileViewer(fileName), 4000, 40);
    if (sequence !== nativeOpenSequence) return;

    if (viewer) {
      // Keep the searched native row stable for the lifetime of ChatGPT's own
      // viewer. This wait is best-effort and never changes the success result.
      await waitFor(() => (
        !viewer.isConnected ||
        viewer.getAttribute?.("data-state") === "closed" ||
        viewer.getAttribute?.("aria-hidden") === "true"
      ), 20 * 60 * 1000, 100);
    }

    // Intentionally do not restore the native search here. The native surface is
    // hidden while GPT Space Manager is mounted; keeping the most recent exact
    // search avoids a second native list refresh (and its thumbnail requests).
    // It is restored only when the manager is actually unmounted.
  }

  function setNativeLibrarySearch(query) {
    const input = libraryLayout()?.header.querySelector('#artifacts-library-search-input, input[id^="library-search-"]') || document.querySelector('#artifacts-library-search-input, input[id^="library-search-"]');
    if (input && input.value !== query) {
      if (nativeSearchBaselineValue === null) nativeSearchBaselineValue = String(input.value || "");
      setNativeInputValue(input, query);
    }
  }

  function restoreNativeLibrarySearch() {
    if (nativeSearchBaselineValue === null) return;
    const nativeSearch = document.querySelector('#artifacts-library-search-input, input[id^="library-search-"]');
    const baseline = nativeSearchBaselineValue;
    nativeSearchBaselineValue = null;
    if (!nativeSearch || !nativeSearch.isConnected) return;
    if (String(nativeSearch.value || "") === baseline) return;
    setNativeInputValue(nativeSearch, baseline);
  }

  function findNativeLibraryRow(libraryFileId, fileName) {
    const spaces = /^\/space(?:\/|$)/.test(location.pathname);
    const root = spaces ? libraryLayout()?.content : document;
    if (!root) return null;
    for (const row of root.querySelectorAll("[data-library-selection-id], [data-page-table-selection-id]")) {
      if (row.getAttribute("data-library-selection-id") === libraryFileId || row.getAttribute("data-page-table-selection-id") === libraryFileId) return row;
    }
    // Spaces exposes stable IDs; never substitute a same-name result there.
    if (spaces) return null;
    // The modern grid does not expose library-file IDs. Only use a uniquely
    // named row; never silently open one of two identically named files.
    const matches = [...document.querySelectorAll('[role="grid"] [role="row"][aria-label]')]
      .filter((row) => row.getAttribute("aria-label") === fileName);
    return matches.length === 1 ? matches[0] : null;
  }

  function findNativeFileViewer(fileName) {
    // Prefer the file-labelled dialog used by the current Library viewer.
    for (const dialog of document.querySelectorAll('[role="dialog"][data-state="open"]')) {
      if (dialog.getAttribute("aria-label") === fileName && (
        dialog.querySelector('[data-testid="fullscreen-shell-header"]') ||
        dialog.querySelector('[data-testid="library-artifact-viewer-breadcrumb"]')
      )) return dialog;
    }

    // Fallback to stable viewer test IDs in case ChatGPT changes/removes the
    // dialog aria-label. This is only used to time cleanup, never for success.
    const breadcrumb = document.querySelector('[data-testid="library-artifact-viewer-breadcrumb"]');
    if (breadcrumb) return breadcrumb.closest('[role="dialog"]') || breadcrumb;
    const header = document.querySelector('[data-testid="fullscreen-shell-header"]');
    return header ? (header.closest('[role="dialog"]') || header) : null;
  }

  function setNativeInputValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  }

  function waitFor(read, timeoutMs, intervalMs = 50) {
    return new Promise((resolve) => {
      const deadline = performance.now() + timeoutMs;
      let settled = false;
      let observer = null;
      let timer = 0;

      const finish = (value) => {
        if (settled) return;
        settled = true;
        if (observer) observer.disconnect();
        if (timer) clearTimeout(timer);
        resolve(value || null);
      };

      const check = () => {
        if (settled) return;
        let value = null;
        try { value = read(); } catch {}
        if (value) return finish(value);
        if (performance.now() >= deadline) return finish(null);
        timer = window.setTimeout(check, intervalMs);
      };

      observer = new MutationObserver(() => {
        if (settled) return;
        let value = null;
        try { value = read(); } catch {}
        if (value) finish(value);
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
      check();
    });
  }

  function findProjectSourceSurface() {
    return document.querySelector('main#main section[data-project-home-sources-surface="true"]')
      || document.querySelector('section[data-project-home-sources-surface="true"]');
  }

  function projectIdFromProjectDom(surface = findProjectSourceSurface()) {
    const tabPanel = surface?.closest?.('[role="tabpanel"]');
    const root = tabPanel?.parentElement || document;
    const tabList = root.querySelector?.('[role="tablist"][id^="project-home-tabs-g-p-"]')
      || document.querySelector('[role="tablist"][id^="project-home-tabs-g-p-"]');
    const match = String(tabList?.id || "").match(/^project-home-tabs-(g-p-[a-z0-9]+)(?:-|$)/i);
    if (match?.[1]) return match[1];

    const canonical = document.querySelector('link[rel="canonical"]')?.href || "";
    for (const value of [canonical, location.href]) {
      try {
        const url = new URL(value, location.href);
        const urlMatch = url.pathname.match(/\/g\/(g-p-[a-z0-9]+)(?:-[^/]+)?\/project(?:\/|$)/i);
        if (urlMatch?.[1]) return urlMatch[1];
      } catch {}
    }
    return "";
  }

  function projectSourceRows(surface = findProjectSourceSurface()) {
    if (!surface) return [];
    return [...surface.querySelectorAll("div")].filter((element) => element.classList?.contains("group/file-row"));
  }

  function projectRowName(row) {
    const preferred = row?.querySelector?.('.truncate.font-semibold[aria-label]');
    const preferredLabel = String(preferred?.getAttribute?.("aria-label") || "").trim();
    if (preferredLabel) return preferredLabel;
    for (const element of row?.querySelectorAll?.("[aria-label]") || []) {
      if (element.closest?.('button[aria-haspopup="menu"]')) continue;
      const label = String(element.getAttribute("aria-label") || "").trim();
      if (label) return label;
    }
    return "";
  }

  function projectRowModifiedLabel(row) {
    for (const element of row?.querySelectorAll?.("div") || []) {
      const text = String(element.textContent || "").trim();
      const match = text.match(/^[^·•]+[·•]\s*(.+)$/);
      if (match?.[1]) return match[1].trim();
    }
    return "";
  }

  function projectSnapshotSignature(rows) {
    return rows.map((row, index) => `${index}:${projectRowName(row)}`).join("|");
  }

  function directValue(object, keys) {
    if (!object || typeof object !== "object") return undefined;
    for (const key of keys) {
      try {
        const value = object[key];
        if (value !== undefined && value !== null && value !== "") return value;
      } catch {}
    }
    return undefined;
  }

  function directString(object, keys) {
    const value = directValue(object, keys);
    return typeof value === "string" && value.trim() ? value.trim() : "";
  }

  function safeObjectValues(object, limit = 100) {
    if (!object || typeof object !== "object") return [];
    if (Array.isArray(object)) return object.slice(0, limit);
    let keys = [];
    try { keys = Object.keys(object).slice(0, limit); } catch { return []; }
    const values = [];
    for (const key of keys) {
      try { values.push(object[key]); } catch {}
    }
    return values;
  }

  function directProjectId(object) {
    const values = [
      directString(object, ["project_id", "projectId", "gizmo_id", "gizmoId"]),
      directString(object, ["id"])
    ];
    return values.find((value) => /^g-p-[a-z0-9_-]+$/i.test(value)) || "";
  }

  function directProjectFileId(object) {
    const values = [
      directString(object, ["file_id", "fileId"]),
      directString(object, ["id"])
    ];
    return values.find((value) => /^file_[a-z0-9_-]+$/i.test(value)) || "";
  }

  function normalizeProjectFileRecord(object, fallbackName = "") {
    if (!object || typeof object !== "object") return null;
    const projectFileId = directProjectFileId(object);
    if (!projectFileId) return null;
    const name = directString(object, ["name", "filename", "file_name", "fileName", "title", "display_name", "displayName"]) || fallbackName;
    const modified = directString(object, ["updated_at", "updatedAt", "modified_at", "modifiedAt", "modified", "created_at", "createdAt", "file_upload_time", "fileUploadTime"]);
    const mimeType = directString(object, ["mime_type", "mimeType", "mimetype", "content_type", "contentType"]);
    const extension = (directString(object, ["file_extension", "fileExtension", "extension", "ext"]) || extensionFromName(name)).replace(/^\./, "").toLowerCase();
    const rawSize = directValue(object, ["file_size_bytes", "fileSizeBytes", "size_bytes", "sizeBytes", "size", "bytes", "file_size", "fileSize"]);
    const sizeBytes = rawSize == null || rawSize === "" ? null : Number(rawSize);
    return {
      projectFileId,
      fileId: projectFileId,
      name: String(name || ""),
      modified: modified || "",
      sizeBytes: Number.isFinite(sizeBytes) && sizeBytes >= 0 ? sizeBytes : null,
      mimeType: mimeType || "",
      extension
    };
  }

  function rememberProjectFile(projectId, record) {
    if (!/^g-p-[a-z0-9_-]+$/i.test(projectId || "") || !record?.projectFileId) return;
    let files = projectFileMemory.get(projectId);
    if (!files) {
      files = new Map();
      projectFileMemory.set(projectId, files);
    }
    const previous = files.get(record.projectFileId) || {};
    files.set(record.projectFileId, {
      ...previous,
      ...record,
      name: record.name || previous.name || "",
      modified: record.modified || previous.modified || "",
      sizeBytes: Number.isFinite(record.sizeBytes) ? record.sizeBytes : previous.sizeBytes ?? null,
      mimeType: record.mimeType || previous.mimeType || "",
      extension: record.extension || previous.extension || ""
    });
  }

  function captureProjectPayload(urlValue, payload) {
    if (!payload || typeof payload !== "object") return;
    let urlProjectId = "";
    try {
      const url = new URL(urlValue, location.href);
      urlProjectId = url.pathname.match(/\/backend-api\/projects\/(g-p-[a-z0-9_-]+)/i)?.[1] || "";
    } catch {}

    const visited = new WeakSet();
    let visitedNodes = 0;
    const walk = (node, inheritedProjectId = urlProjectId, depth = 0) => {
      if (!node || typeof node !== "object" || depth > 12 || visited.has(node) || visitedNodes > 12000) return;
      visited.add(node);
      visitedNodes += 1;
      if (node instanceof Node || node instanceof Window) return;
      const projectId = directProjectId(node) || inheritedProjectId;
      const record = normalizeProjectFileRecord(node);
      if (record && projectId) rememberProjectFile(projectId, record);
      for (const child of safeObjectValues(node, 120)) walk(child, projectId, depth + 1);
    };
    walk(payload);
  }

  function isProjectMetadataResponseUrl(value) {
    try {
      const url = new URL(value, location.href);
      return url.origin === "https://chatgpt.com" && (
        url.pathname.startsWith("/backend-api/projects/") ||
        url.pathname.startsWith("/backend-api/gizmos/")
      );
    } catch { return false; }
  }

  function confirmProjectAttachment(urlValue, method, requestBody, response) {
    if (method !== "POST") return;
    let projectId = "";
    try {
      const url = new URL(urlValue, location.href);
      if (url.origin !== location.origin) return;
      projectId = url.pathname.match(/^\/backend-api\/projects\/(g-p-[a-z0-9_-]+)\/files$/i)?.[1] || "";
    } catch { return; }
    if (!projectId || !Array.isArray(response?.resource?.files) || response.resource.gizmo?.id !== projectId) return;
    let request;
    try { request = typeof requestBody === "string" ? JSON.parse(requestBody) : requestBody; } catch { return; }
    if (!Array.isArray(request?.files) || !request.files.length) return;
    const saved = new Set(response.resource.files.map((item) => item?.file_id).filter((id) =>
      typeof id === "string" && /^file_[a-z0-9_-]+$/i.test(id)));
    const requested = request.files.map((item) => item?.file_id).filter((id) =>
      typeof id === "string" && /^file_[a-z0-9_-]+$/i.test(id));
    if (requested.length && requested.length === request.files.length && requested.every((id) => saved.has(id))) {
      post("gptlm:project-attachment-confirmed", { projectId });
    }
  }

  async function captureFetchProjectResponse(url, response, method = "GET", requestBody = null, accountId = pageAccountId) {
    if (!isProjectMetadataResponseUrl(url) || !response?.ok) return;
    const type = String(response.headers?.get?.("content-type") || "");
    if (!/json/i.test(type)) return;
    try {
      const json = await response.json();
      if (accountId !== document.documentElement.dataset.themeAccountId) return;
      captureProjectPayload(url, json);
      confirmProjectAttachment(url, method, requestBody, json);
    } catch {}
  }

  function projectCandidateFromValue(value, expectedName, maxDepth = 7) {
    const visited = new WeakSet();
    const byId = new Map();
    let visitedNodes = 0;
    const walk = (node, depth) => {
      if (!node || typeof node !== "object" || depth > maxDepth || visited.has(node) || visitedNodes > 1500) return;
      visited.add(node);
      visitedNodes += 1;
      if (node instanceof Node || node instanceof Window) return;
      const record = normalizeProjectFileRecord(node);
      if (record) {
        const exactName = Boolean(record.name && expectedName && record.name === expectedName);
        const mismatchedName = Boolean(record.name && expectedName && record.name !== expectedName);
        const score = 40 - (depth * 3) + (exactName ? 80 : 0) - (mismatchedName ? 50 : 0);
        const previous = byId.get(record.projectFileId);
        if (!previous || score > previous.score) byId.set(record.projectFileId, { record, score });
      }
      for (const child of safeObjectValues(node, Array.isArray(node) ? 80 : 100)) walk(child, depth + 1);
    };
    walk(value, 0);
    return [...byId.values()].sort((a, b) => b.score - a.score);
  }

  function reactMetadataForProjectRow(row, expectedName, projectId) {
    const sources = [];
    const elements = [row, row?.querySelector?.("button.w-full.cursor-pointer"), row?.querySelector?.("[aria-label]")].filter(Boolean);
    for (const element of elements) {
      for (const key of Object.getOwnPropertyNames(element)) {
        if (key.startsWith("__reactProps$")) sources.push({ value: element[key], weight: 25 });
        if (key.startsWith("__reactFiber$")) {
          let fiber = element[key];
          for (let distance = 0; fiber && distance < 8; distance += 1, fiber = fiber.return) {
            if (fiber.memoizedProps) sources.push({ value: fiber.memoizedProps, weight: Math.max(0, 18 - distance * 3) });
            if (fiber.pendingProps && fiber.pendingProps !== fiber.memoizedProps) sources.push({ value: fiber.pendingProps, weight: Math.max(0, 12 - distance * 2) });
            if (fiber.memoizedState && distance < 4) sources.push({ value: fiber.memoizedState, weight: Math.max(0, 8 - distance * 2) });
          }
        }
      }
    }

    const candidates = new Map();
    for (const source of sources) {
      for (const candidate of projectCandidateFromValue(source.value, expectedName)) {
        const score = candidate.score + source.weight;
        const previous = candidates.get(candidate.record.projectFileId);
        if (!previous || score > previous.score) candidates.set(candidate.record.projectFileId, { ...candidate, score });
      }
    }
    const ranked = [...candidates.values()].sort((a, b) => b.score - a.score);
    if (!ranked.length) return null;
    if (ranked.length > 1 && ranked[0].score === ranked[1].score && ranked[0].record.projectFileId !== ranked[1].record.projectFileId) return null;
    const best = ranked[0].record;
    if (projectId) rememberProjectFile(projectId, best);
    return best;
  }

  function rememberedProjectMetadata(projectId, name) {
    const files = projectFileMemory.get(projectId);
    if (!files) return null;
    const exact = [...files.values()].filter((item) => item.name && item.name === name);
    return exact.length === 1 ? exact[0] : null;
  }

  async function runProjectSnapshot(payload) {
    const requestId = payload.requestId || crypto.randomUUID();
    const surface = findProjectSourceSurface();
    if (!surface) throw new Error(tr("phProjectAccessNotReady"));
    const projectId = String(payload.projectId || projectIdFromProjectDom(surface) || "");
    if (!/^g-p-[a-z0-9_-]+$/i.test(projectId)) throw new Error(tr("phProjectIdMissing"));

    // Yield once so React has a chance to attach row props after the visible Sources DOM appears.
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const rows = projectSourceRows(surface);
    const items = rows.map((row, sourceIndex) => {
      const name = projectRowName(row) || tr("fileGeneric");
      const runtime = reactMetadataForProjectRow(row, name, projectId) || rememberedProjectMetadata(projectId, name) || {};
      return {
        projectFileId: runtime.projectFileId || runtime.fileId || "",
        fileId: runtime.projectFileId || runtime.fileId || "",
        name,
        modified: runtime.modified || "",
        modifiedLabel: projectRowModifiedLabel(row),
        sizeBytes: Number.isFinite(runtime.sizeBytes) ? runtime.sizeBytes : null,
        mimeType: runtime.mimeType || "",
        extension: runtime.extension || extensionFromName(name),
        sourceIndex,
        sourceOrder: sourceIndex
      };
    });
    const unresolved = items.filter((item) => !/^file_[a-z0-9_-]+$/i.test(item.projectFileId)).length;
    post("gptlm:project-snapshot", {
      requestId,
      projectId,
      items,
      unresolved,
      signature: projectSnapshotSignature(rows)
    });
  }

  async function runProjectFileOpen(payload) {
    const requestId = payload.requestId || crypto.randomUUID();
    const item = payload.item || {};
    const surface = findProjectSourceSurface();
    if (!surface) throw new Error(tr("phProjectAccessNotReady"));
    const projectId = String(payload.projectId || projectIdFromProjectDom(surface) || "");
    if (!/^g-p-[a-z0-9_-]+$/i.test(projectId)) throw new Error(tr("phProjectIdMissing"));
    const name = String(item.name || "").trim();
    if (!name) throw new Error(tr("phSelectedFileNoFilename"));

    const rows = projectSourceRows(surface);
    let row = null;
    const sourceIndex = Number(item.sourceIndex);
    if (Number.isInteger(sourceIndex) && sourceIndex >= 0 && sourceIndex < rows.length && projectRowName(rows[sourceIndex]) === name) {
      row = rows[sourceIndex];
    }
    const projectFileId = String(item.projectFileId || item.fileId || "");
    if (!row && /^file_[a-z0-9_-]+$/i.test(projectFileId)) {
      row = rows.find((candidate) => reactMetadataForProjectRow(candidate, projectRowName(candidate), projectId)?.projectFileId === projectFileId) || null;
    }
    if (!row) {
      const sameName = rows.filter((candidate) => projectRowName(candidate) === name);
      if (sameName.length === 1) row = sameName[0];
    }
    if (!row) throw new Error(tr("phProjectFileMetadata", [name]));
    const button = row.querySelector("button.w-full.cursor-pointer")
      || [...row.querySelectorAll('button:not([aria-haspopup="menu"])')].find((candidate) => !candidate.disabled);
    if (!button) throw new Error(tr("phProjectAccessNotReady"));
    button.click();
    post("gptlm:project-file-opened", { requestId, projectId, projectFileId });
  }

  function projectDeleteRoute(value, method = "DELETE") {
    if (String(method || "GET").toUpperCase() !== "DELETE") return null;
    try {
      const url = new URL(value, location.href);
      if (url.origin !== location.origin) return null;
      const match = url.pathname.match(/^\/backend-api\/projects\/(g-p-[a-z0-9_-]+)\/files\/(file_[a-z0-9_-]+)\/?$/i);
      return match ? { projectId: match[1], fileId: match[2], url } : null;
    } catch { return null; }
  }

  function withNativeProjectDeleteLock(task) {
    const run = nativeProjectDeleteLock.then(task, task);
    nativeProjectDeleteLock = run.then(() => undefined, () => undefined);
    return run;
  }

  function normalizeActionText(value) {
    return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function elementActionDescriptor(element) {
    if (!element) return "";
    const attrs = [
      element.getAttribute?.("aria-label"),
      element.getAttribute?.("data-testid"),
      element.getAttribute?.("data-action"),
      element.getAttribute?.("name"),
      element.id,
      element.textContent
    ];
    return normalizeActionText(attrs.filter(Boolean).join(" "));
  }

  function isDeleteActionElement(element) {
    const descriptor = elementActionDescriptor(element);
    if (!descriptor) return false;
    const localized = normalizeActionText(tr("deleteButton"));
    const text = normalizeActionText(element.textContent);
    if (localized && (descriptor === localized || text === localized || descriptor.includes(` ${localized} `) || descriptor.endsWith(` ${localized}`) || descriptor.startsWith(`${localized} `))) return true;
    if (/\bdelete\b/i.test(descriptor)) return true;
    if (text === "remove") return true;
    if (/\bremove\b/i.test(descriptor) && /\b(source|file|project)\b/i.test(descriptor)) return true;
    return false;
  }

  function hideNativeProjectOverlay(element) {
    try {
      if (!element?.style) return;
      element.style.setProperty("visibility", "hidden", "important");
      element.style.setProperty("pointer-events", "none", "important");
    } catch {}
  }

  function findProjectRowForDelete(item, surface = findProjectSourceSurface()) {
    const rows = projectSourceRows(surface);
    const name = String(item?.name || "").trim();
    if (!name) return null;
    const sameName = rows.filter((row) => projectRowName(row) === name);
    if (sameName.length === 1) return sameName[0];
    const sourceIndex = Number(item?.sourceIndex);
    if (Number.isInteger(sourceIndex) && sourceIndex >= 0 && sourceIndex < rows.length && projectRowName(rows[sourceIndex]) === name) return rows[sourceIndex];
    return null;
  }

  function projectSourceActionButton(row) {
    if (!row) return null;
    return [...row.querySelectorAll('button[aria-haspopup="menu"]')].find((button) => !button.disabled) || null;
  }

  function projectRowRemovalEvidence(itemName, beforeNameCount) {
    const name = String(itemName || "").trim();
    if (!name || !Number.isFinite(beforeNameCount) || beforeNameCount < 1) return null;
    const surface = findProjectSourceSurface();
    if (!surface) return null;
    const remaining = projectSourceRows(surface).filter((row) => projectRowName(row) === name).length;
    return remaining < beforeNameCount ? { remaining } : null;
  }

  async function waitForStableProjectRowRemoval(itemName, beforeNameCount, timeoutMs = 6000) {
    const removed = await waitFor(() => projectRowRemovalEvidence(itemName, beforeNameCount), timeoutMs, 40);
    if (!removed) return null;
    // ChatGPT removes a Source row as part of its native delete flow. Verify the
    // change survives a short render turn so an unrelated React remount cannot
    // be mistaken for a successful deletion.
    await abortableDelay(220);
    return projectRowRemovalEvidence(itemName, beforeNameCount);
  }

  function visibleNativeMenus() {
    return [...document.querySelectorAll('[role="menu"], [data-radix-menu-content], [data-slot="dropdown-menu-content"]')]
      .filter((menu) => menu.getAttribute?.("data-state") !== "closed" && menu.getAttribute?.("aria-hidden") !== "true");
  }

  function findNativeDeleteAction(menu) {
    if (!menu) return null;
    const candidates = [...menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"], button, [data-radix-collection-item]')];
    const semantic = candidates.find((candidate) => {
      const testId = normalizeActionText(candidate.getAttribute?.("data-testid"));
      const action = normalizeActionText(candidate.getAttribute?.("data-action"));
      return /delete|remove/.test(`${testId} ${action}`) && isDeleteActionElement(candidate);
    });
    if (semantic) return semantic;
    return candidates.find(isDeleteActionElement) || null;
  }

  function findNativeDeleteConfirmDialog(dialogsBefore, itemName) {
    const dialogs = [...document.querySelectorAll('[role="alertdialog"], [role="dialog"][data-state="open"], [role="dialog"]')]
      .filter((dialog) => !dialogsBefore.has(dialog) && dialog.getAttribute?.("aria-hidden") !== "true");
    if (!dialogs.length) return null;
    const exactName = normalizeActionText(itemName);
    return dialogs.find((dialog) => exactName && normalizeActionText(dialog.textContent).includes(exactName)) || (dialogs.length === 1 ? dialogs[0] : null);
  }

  function findNativeDeleteConfirmButton(dialog) {
    if (!dialog) return null;
    const candidates = [...dialog.querySelectorAll('button, [role="button"]')].filter((button) => !button.disabled);
    const semantic = candidates.find((candidate) => {
      const testId = normalizeActionText(candidate.getAttribute?.("data-testid"));
      return /delete|remove|confirm/.test(testId) && isDeleteActionElement(candidate);
    });
    if (semantic) return semantic;
    return candidates.find(isDeleteActionElement) || null;
  }

  function createProjectDeleteProbe(projectId, item, timeoutMs = 7000) {
    if (activeProjectDeleteProbe) throw new Error(tr("phProjectAccessNotReady"));
    let timer = 0;
    let settleResolve;
    let settleReject;
    const promise = new Promise((resolve, reject) => {
      settleResolve = resolve;
      settleReject = reject;
    });
    const probe = {
      projectId,
      item,
      resolve(value) {
        if (activeProjectDeleteProbe === probe) activeProjectDeleteProbe = null;
        if (timer) clearTimeout(timer);
        timer = 0;
        settleResolve(value);
      },
      reject(error) {
        if (activeProjectDeleteProbe === probe) activeProjectDeleteProbe = null;
        if (timer) clearTimeout(timer);
        timer = 0;
        settleReject(error instanceof Error ? error : new Error(String(error || tr("phProjectAccessNotReady"))));
      },
      cancel() {
        if (activeProjectDeleteProbe === probe) activeProjectDeleteProbe = null;
        if (timer) clearTimeout(timer);
        timer = 0;
      }
    };
    activeProjectDeleteProbe = probe;
    timer = setTimeout(() => probe.reject(new Error(tr("phProjectFileMetadata", [item?.name || tr("fileGeneric")]))), timeoutMs);
    return { probe, promise };
  }

  function settleProjectDeleteProbe(route, responsePromise) {
    const probe = activeProjectDeleteProbe;
    if (!probe || !route || route.projectId !== probe.projectId) return;
    const item = probe.item || {};
    item.projectFileId = route.fileId;
    item.fileId = route.fileId;
    rememberProjectFile(route.projectId, {
      projectFileId: route.fileId,
      fileId: route.fileId,
      name: String(item.name || ""),
      extension: extensionFromName(String(item.name || ""))
    });
    const clonePromise = responsePromise.then((response) => response?.clone ? response.clone() : response);
    probe.resolve({ projectId: route.projectId, fileId: route.fileId, responsePromise: clonePromise });
  }

  async function triggerNativeProjectDeleteRequest(projectId, item) {
    return withNativeProjectDeleteLock(async () => {
      if (deleteCancelled) throw new DOMException(tr("phCancelled"), "AbortError");
      const surface = findProjectSourceSurface();
      if (!surface) throw new Error(tr("phProjectAccessNotReady"));
      const currentProjectId = projectIdFromProjectDom(surface);
      if (currentProjectId && currentProjectId !== projectId) throw new Error(tr("phProjectIdMissing"));

      const row = findProjectRowForDelete(item, surface);
      if (!row) throw new Error(tr("phProjectFileMetadata", [item?.name || tr("fileGeneric")]));
      const actionButton = projectSourceActionButton(row);
      if (!actionButton) throw new Error(tr("phProjectAccessNotReady"));

      const menusBefore = new Set(visibleNativeMenus());
      const dialogsBefore = new Set(document.querySelectorAll('[role="alertdialog"], [role="dialog"]'));
      actionButton.click();

      let menu = null;
      const controlledId = actionButton.getAttribute("aria-controls") || "";
      if (controlledId) {
        menu = await waitFor(() => {
          const controlled = document.getElementById(controlledId);
          return controlled && controlled.getAttribute?.("data-state") !== "closed" ? controlled : null;
        }, 900, 20);
      }
      if (!menu) {
        menu = await waitFor(() => visibleNativeMenus().find((candidate) => !menusBefore.has(candidate)) || null, 1200, 20);
      }
      if (!menu) throw new Error(tr("phProjectAccessNotReady"));
      hideNativeProjectOverlay(menu);

      const deleteAction = findNativeDeleteAction(menu);
      if (!deleteAction) {
        actionButton.click();
        throw new Error(tr("phProjectFileMetadata", [item?.name || tr("fileGeneric")]));
      }

      const itemName = String(item?.name || "").trim();
      const beforeNameCount = projectSourceRows(surface).filter((candidate) => projectRowName(candidate) === itemName).length;
      const { probe, promise: capturePromise } = createProjectDeleteProbe(projectId, item, 7000);
      try {
        deleteAction.click();

        // Some Project builds delete immediately from the menu; others show a
        // confirmation dialog. Prefer the exact network request when it is
        // observable, but do not require it: ChatGPT can issue this request
        // through an internal transport that page-level fetch/XHR hooks cannot
        // see. In that case the native Sources row disappearing is the success
        // boundary because ChatGPT itself accepted and applied the deletion.
        const first = await Promise.race([
          capturePromise.then((value) => ({ type: "capture", value })),
          waitFor(() => findNativeDeleteConfirmDialog(dialogsBefore, itemName), 900, 20).then((value) => ({ type: "dialog", value }))
        ]);
        if (first.type === "capture") return first.value;
        if (first.value) {
          hideNativeProjectOverlay(first.value);
          const confirm = findNativeDeleteConfirmButton(first.value);
          if (!confirm) throw new Error(tr("phProjectFileMetadata", [itemName || tr("fileGeneric")]));
          confirm.click();
        }

        const outcome = await Promise.race([
          capturePromise.then((value) => ({ type: "capture", value })),
          waitForStableProjectRowRemoval(itemName, beforeNameCount, 6200).then((value) => ({ type: "removed", value }))
        ]);
        if (outcome.type === "capture") return outcome.value;
        if (outcome.value) {
          probe.cancel();
          return { projectId, fileId: "", responsePromise: null, confirmedByNativeUi: true };
        }
        return await capturePromise;
      } catch (error) {
        if (activeProjectDeleteProbe === probe) probe.reject(error);
        throw error;
      }
    });
  }

  async function nativeProjectDeleteOnce(requestId, projectId, item, workerId, attempt) {
    const itemName = String(item?.name || "").trim();
    const sourceSurface = findProjectSourceSurface();
    const beforeNameCount = sourceSurface
      ? projectSourceRows(sourceSurface).filter((row) => projectRowName(row) === itemName).length
      : 0;
    const nativeRowConfirmsDelete = async (timeoutMs = 900) => {
      if (beforeNameCount < 1) return false;
      return Boolean(await waitForStableProjectRowRemoval(itemName, beforeNameCount, timeoutMs));
    };

    post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 0, state: "starting", message: "Starting" });
    try {
      post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 15, state: "working", message: "Resolving project file" });
      const captured = await triggerNativeProjectDeleteRequest(projectId, item);
      if (captured.confirmedByNativeUi) {
        post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 100, state: "deleted", message: "Deleted" });
        return { status: "deleted", attempts: attempt, httpStatus: 0, nativeConfirmed: true };
      }
      item.projectFileId = captured.fileId;
      item.fileId = captured.fileId;
      post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 35, state: "working", message: "Deleting" });
      const response = await captured.responsePromise;
      const retryAfter = response.headers.get("retry-after") || "";
      if (response.status === 404) return { status: "absent", attempts: attempt, httpStatus: response.status, retryAfter };
      if ([401, 403].includes(response.status)) return {
        status: "failed", attempts: attempt, httpStatus: response.status, retryAfter, authExpired: true,
        error: tr("phLibraryAccessExpired")
      };
      if (!response.ok) {
        // A few ChatGPT builds complete the native deletion even when the
        // request response is not observable cleanly from the page hook. The
        // Source list is the final user-visible state, so reconcile against it
        // before reporting a false failure.
        if (await nativeRowConfirmsDelete(1200)) {
          post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 100, state: "deleted", message: "Deleted" });
          return { status: "deleted", attempts: attempt, httpStatus: response.status, nativeConfirmed: true };
        }
        const details = (await response.text().catch(() => "")).slice(0, 300);
        return { status: "failed", attempts: attempt, httpStatus: response.status, retryAfter, error: tr("phDeleteFailedStatus", [response.status]), details };
      }
      projectFileMemory.get(projectId)?.delete(captured.fileId);
      post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 100, state: "deleted", message: "Deleted" });
      return { status: "deleted", attempts: attempt, httpStatus: response.status };
    } catch (error) {
      const aborted = error?.name === "AbortError";
      if (!aborted && await nativeRowConfirmsDelete(1200)) {
        post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 100, state: "deleted", message: "Deleted" });
        return { status: "deleted", attempts: attempt, httpStatus: 0, nativeConfirmed: true };
      }
      return { status: "failed", attempts: attempt, httpStatus: 0, aborted, error: aborted ? tr("phCancelled") : (error?.message || String(error)) };
    }
  }

  async function runProjectDelete(payload) {
    const requestId = payload.requestId || crypto.randomUUID();
    const projectId = String(payload.projectId || projectIdFromProjectDom() || "");
    const items = Array.isArray(payload.items) ? payload.items : [];
    const concurrency = clamp(payload.concurrency, 1, 30, 8);
    const maxRetries = clamp(payload.maxRetries, 0, 5, 2);
    if (!items.length) throw new Error(tr("phNoFilesSelected"));
    if (!/^g-p-[a-z0-9_-]+$/i.test(projectId)) throw new Error(tr("phProjectIdMissing"));
    items.forEach((item) => validateProjectDeleteItem(item));

    deleteCancelled = false;
    let nextIndex = 0;
    let processed = 0;
    let deleted = 0;
    let absent = 0;
    let failed = 0;
    const results = [];

    async function worker(workerId) {
      while (!deleteCancelled) {
        const index = nextIndex++;
        if (index >= items.length) return;
        const item = items[index];
        const started = performance.now();
        const result = await projectDeleteWithRetries(requestId, projectId, item, workerId, maxRetries);
        const completed = { item, ...result, durationMs: Math.round(performance.now() - started) };
        results.push(completed);
        processed += 1;
        if (result.status === "deleted") deleted += 1;
        else if (result.status === "absent") absent += 1;
        else failed += 1;
        post("gptlm:delete-progress", { requestId, processed, total: items.length, deleted, absent, failed, completed });
        if (result.authExpired) {
          deleteCancelled = true;
          for (const controller of deleteControllers.values()) controller.abort();
          deleteControllers.clear();
          return;
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, (_, index) => worker(index + 1)));
    post("gptlm:delete-complete", { requestId, processed, total: items.length, deleted, absent, failed, cancelled: deleteCancelled, results });
  }

  async function projectDeleteWithRetries(requestId, projectId, item, workerId, maxRetries) {
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (deleteCancelled) return { status: "failed", error: tr("phCancelled"), attempts: attempt };
      const hasProjectFileId = /^file_[a-z0-9_-]+$/i.test(item?.projectFileId || item?.fileId || "");
      const canReplayDirectly = hasProjectFileId && Boolean(lastAuthRequest?.headers?.length);
      const result = canReplayDirectly
        ? await projectDeleteOnce(requestId, projectId, item, workerId, attempt + 1)
        : await nativeProjectDeleteOnce(requestId, projectId, item, workerId, attempt + 1);
      if (["deleted", "absent"].includes(result.status) || result.authExpired) return result;
      const retryable = result.httpStatus === 0 || result.httpStatus === 429 || result.httpStatus >= 500;
      if (!retryable || attempt >= maxRetries || result.aborted) return result;
      const retryAfter = Number(result.retryAfter);
      const delay = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(30000, retryAfter * 1000)
        : Math.min(12000, 350 * (2 ** attempt) + Math.floor(Math.random() * 200));
      post("gptlm:delete-stream", {
        requestId, item, workerId, attempt: attempt + 1, progress: 0, state: "retrying", message: `Retrying in ${(delay / 1000).toFixed(1)}s`
      });
      await abortableDelay(delay);
    }
    return { status: "failed", error: tr("phRetryLimitReached") };
  }

  async function projectDeleteOnce(requestId, projectId, item, workerId, attempt) {
    const projectFileId = String(item.projectFileId || item.fileId || "");
    const controller = new AbortController();
    const key = `${requestId}:${projectId}:${projectFileId}:${attempt}`;
    deleteControllers.set(key, controller);
    const headers = authenticatedHeaders(lastAuthRequest.headers || [], "phProjectAccessNotReady");
    const url = new URL(`/backend-api/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(projectFileId)}`, location.origin);
    headers.set("x-openai-target-path", url.pathname);
    headers.set("x-openai-target-route", "/backend-api/projects/{project_id}/files/{file_id}");

    post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 0, state: "starting", message: "Starting" });
    try {
      post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 25, state: "working", message: "Deleting" });
      const response = await originalFetch(url.href, {
        method: "DELETE",
        headers,
        credentials: "include",
        cache: "no-store",
        signal: controller.signal
      });
      const retryAfter = response.headers.get("retry-after") || "";
      if (response.status === 404) return { status: "absent", attempts: attempt, httpStatus: response.status, retryAfter };
      if ([401, 403].includes(response.status)) return {
        status: "failed", attempts: attempt, httpStatus: response.status, retryAfter, authExpired: true,
        error: tr("phLibraryAccessExpired")
      };
      if (!response.ok) {
        const details = (await response.text().catch(() => "")).slice(0, 300);
        return { status: "failed", attempts: attempt, httpStatus: response.status, retryAfter, error: tr("phDeleteFailedStatus", [response.status]), details };
      }
      projectFileMemory.get(projectId)?.delete(projectFileId);
      post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 100, state: "deleted", message: "Deleted" });
      return { status: "deleted", attempts: attempt, httpStatus: response.status };
    } catch (error) {
      const aborted = error?.name === "AbortError";
      return { status: "failed", attempts: attempt, httpStatus: 0, aborted, error: aborted ? tr("phCancelled") : (error?.message || String(error)) };
    } finally {
      deleteControllers.delete(key);
    }
  }

  function validateProjectDeleteItem(item) {
    if (!String(item?.name || "").trim()) throw new Error(tr("phSelectedFileNoFilename"));
  }


  async function runDelete(payload) {
    const requestId = payload.requestId || crypto.randomUUID();
    const items = Array.isArray(payload.items) ? payload.items : [];
    const concurrency = clamp(payload.concurrency, 1, 30, 8);
    const maxRetries = clamp(payload.maxRetries, 0, 5, 2);
    if (!items.length) throw deletionError("phNoFilesSelected", "no-selection");
    // Only the stable Library record ID is required to attempt a delete. Compact
    // records may omit backing file / directory metadata; resolve it from a
    // fresh, authenticated listing before invoking the native delete endpoint.
    items.forEach((item) => {
      if (!/^libfile_[a-z0-9_-]+$/i.test(item?.remoteToken || item?.id || ""))
        throw deletionError("phNeedsRefreshedIndex", "invalid-library-id", [item?.name || tr("fileGeneric")]);
    });
    deleteCancelled = false;
    activeLibraryDeleteId = requestId;
    const operationGeneration = accountGeneration;
    const ready = Boolean(latestLibraryRequest()) || await recoverLibraryContext();
    if (operationGeneration !== accountGeneration || pageAccountId !== document.documentElement.dataset.themeAccountId) throw deletionError("phCancelled", "account-changed");
    if (deleteCancelled || activeLibraryDeleteId !== requestId) throw deletionError("phCancelled", "cancelled");
    if (!ready) throw deletionError("phLibraryAccessNotReady", "library-context-missing");
    const resolvedItems = await hydrateDeleteMetadata(items, requestId);
    synchronizeAccount();
    if (operationGeneration !== accountGeneration) throw deletionError("phCancelled", "account-changed");
    let nextIndex = 0;
    let processed = 0;
    let deleted = 0;
    let absent = 0;
    let failed = 0;
    const results = [];

    async function worker(workerId) {
      while (!deleteCancelled && activeLibraryDeleteId === requestId) {
        const index = nextIndex++;
        if (index >= items.length) return;
        const item = items[index];
        const started = performance.now();
        const hydrated = resolvedItems.get(item.remoteToken || item.id);
        const result = hydrated
          ? await deleteWithRetries(requestId, hydrated, workerId, maxRetries)
          : { status: "failed", reason: "metadata-unverified", error: tr("phMissingFileMetadata", [item.name || tr("fileGeneric")]), attempts: 0 };
        if (activeLibraryDeleteId !== requestId) return;
        const completed = { item, ...result, durationMs: Math.round(performance.now() - started) };
        results.push(completed);
        processed += 1;
        if (result.status === "deleted") deleted += 1;
        else if (result.status === "absent") absent += 1;
        else failed += 1;
        post("gptlm:delete-progress", { requestId, processed, total: items.length, deleted, absent, failed, completed });
        if (result.authExpired) {
          deleteCancelled = true;
          for (const controller of deleteControllers.values()) controller.abort();
          deleteControllers.clear();
          return;
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, (_, index) => worker(index + 1)));
    post("gptlm:delete-complete", { requestId, processed, total: items.length, deleted, absent, failed, cancelled: deleteCancelled, results });
  }

  async function hydrateDeleteMetadata(items, requestId) {
    const resolved = new Map();
    const missing = new Map();
    for (const item of items) {
      const id = item.remoteToken || item.id;
      missing.set(id, item); // Revalidate even complete cached metadata before a destructive request.
    }
    if (!missing.size || !nodesTemplate()?.url) return resolved;

    const accountId = pageAccountId;
    const replay = buildListRequest(nodesTemplate());
    const scan = async (parentDirectoryId = "") => {
      const url = new URL(replay.url);
      if (parentDirectoryId) url.searchParams.set("parent_directory_id", parentDirectoryId);
      url.searchParams.set("include_files", "true");
      url.searchParams.set("include_hidden_files", "false");
      const cursors = new Set();
      for (let page = 0; page < 250 && missing.size && !deleteCancelled && activeLibraryDeleteId === requestId; page += 1) {
        if (accountId !== document.documentElement.dataset.themeAccountId) return;
        const cursor = url.searchParams.get("cursor") || "";
        if (cursors.has(cursor)) return;
        cursors.add(cursor);
        post("gptlm:delete-stream", { requestId }); // metadata pagination heartbeat
        const controller = new AbortController();
        const key = `${requestId}:metadata`;
        deleteControllers.set(key, controller);
        const timeout = setTimeout(() => controller.abort(), 45_000);
        let data;
        try {
          const response = await originalFetch(url.href, { ...replay.init, signal: controller.signal });
          if (!response.ok) return;
          data = await response.json();
          if (accountId !== document.documentElement.dataset.themeAccountId) return;
        } catch { return; } finally {
          clearTimeout(timeout);
          deleteControllers.delete(key);
        }
        const rows = findNodeArray(data);
        if (!rows) return;
        const candidates = rows.map(normalizeNode).filter(candidate=>candidate && !candidate.trashedAt);
        observeRootDirectories(candidates);
        if(parentDirectoryId && candidates.some(candidate=>!candidate.isRoot && candidate.parentDirectoryKnown && candidate.parentDirectoryId!==parentDirectoryId && !(candidate.parentDirectoryId==="" && knownRootDirectoryIds.has(parentDirectoryId)))) return;
        for (const candidate of candidates) {
          if (!missing.has(candidate.id) || candidate.kind !== "file") continue;
          if (!candidate.parentDirectoryKnown && parentDirectoryId) {
            candidate.parentDirectoryId = parentDirectoryId;
            candidate.parentDirectoryKnown = true;
          }
          const item = missing.get(candidate.id);
          // A null parent in an explicit server record denotes the root only
          // when the native listing also identified exactly one root directory.
          if (!candidate.parentDirectoryId && candidate.parentDirectoryKnown &&
              knownRootDirectoryIds.size === 1) {
            candidate.parentDirectoryId = [...knownRootDirectoryIds][0];
          }
          // Never infer identity from a filename or reuse unrelated file IDs.
          if (item.fileId && candidate.fileId && item.fileId !== candidate.fileId) continue;
          if (item.name && candidate.name !== item.name) continue;
          const hydrated = { ...item, fileId: candidate.fileId,
            parentDirectoryId: candidate.parentDirectoryId,
            name: candidate.name };
          if (isDeleteMetadataComplete(hydrated)) {
            resolved.set(candidate.id, hydrated);
            missing.delete(candidate.id);
          }
        }
        const next = findNextCursor(data, cursor);
        if (!next) return;
        url.searchParams.set("cursor", next);
      }
    };

    // First use a known parent, avoiding a full-account scan for files in folders.
    for (const folder of new Set([...missing.values()]
      .map((item) => item.parentDirectoryId).filter(isLibraryDirectoryId))) {
      if (!missing.size) break;
      await scan(folder);
    }
    // A global scan can recover files from other folders when compact records
    // omit parent IDs. Never invent the root directory ID for root-level files.
    if (missing.size && !deleteCancelled && activeLibraryDeleteId === requestId) await scan();
    return resolved;
  }

  function isDeleteMetadataComplete(item) {
    return /^libfile_[a-z0-9_-]+$/i.test(item?.remoteToken || item?.id || "") &&
      /^file_[a-z0-9_-]+$/i.test(item?.fileId || "") &&
      isLibraryDirectoryId(item?.parentDirectoryId) &&
      Boolean(String(item?.name || "").trim());
  }

  async function deleteWithRetries(requestId, item, workerId, maxRetries) {
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (deleteCancelled || activeLibraryDeleteId !== requestId) return { status: "failed", error: tr("phCancelled"), attempts: attempt };
      const result = await deleteOnce(requestId, item, workerId, attempt + 1);
      if (["deleted", "absent"].includes(result.status) || result.authExpired) return result;
      const retryable = result.httpStatus === 0 || result.httpStatus === 429 || result.httpStatus >= 500;
      if (!retryable || attempt >= maxRetries || result.aborted) return result;
      const retryAfter = Number(result.retryAfter);
      const delay = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(30000, retryAfter * 1000)
        : Math.min(12000, 350 * (2 ** attempt) + Math.floor(Math.random() * 200));
      post("gptlm:delete-stream", {
        requestId, item, workerId, attempt: attempt + 1, progress: 0, state: "retrying", message: `Retrying in ${(delay / 1000).toFixed(1)}s`
      });
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    return { status: "failed", error: tr("phRetryLimitReached") };
  }

  async function deleteOnce(requestId, item, workerId, attempt) {
    const libraryFileId = item.remoteToken || item.id;
    const controller = new AbortController();
    const key = `${requestId}:${libraryFileId}:${attempt}`;
    deleteControllers.set(key, controller);
    const timeout = setTimeout(() => controller.abort(), 60_000);
    const headers = authenticatedHeaders(latestLibraryRequest()?.headers || []);
    const url = new URL(`/backend-api/files/library/files/${encodeURIComponent(libraryFileId)}/delete_stream`, location.origin);
    url.searchParams.set("file_id", item.fileId);
    url.searchParams.set("parent_directory_id", item.parentDirectoryId);
    url.searchParams.set("file_name", item.name);
    url.searchParams.set("soft_delete", "true");
    headers.set("x-openai-target-path", url.pathname);
    headers.set("x-openai-target-route", "/backend-api/files/library/files/{library_file_id}/delete_stream");

    post("gptlm:delete-stream", { requestId, item, workerId, attempt, progress: 0, state: "starting", message: "Starting" });

    try {
      const response = await originalFetch(url.href, { method: "POST", headers, credentials: "include", cache: "no-store", signal: controller.signal });
      const retryAfter = response.headers.get("retry-after") || "";
      // A conflict or missing endpoint is not proof of deletion. Keep the record until verified.
      if ([401, 403].includes(response.status)) return {
        status: "failed", attempts: attempt, httpStatus: response.status, retryAfter, authExpired: true,
        error: tr("phLibraryAccessExpired")
      };
      if (!response.ok) {
        const details = (await response.text().catch(() => "")).slice(0, 300);
        return { status: "failed", attempts: attempt, httpStatus: response.status, retryAfter, error: tr("phDeleteFailedStatus", [response.status]), details };
      }
      const stream = await consumeDeleteStream(response, requestId, item, workerId, attempt);
      return stream.completed
        ? { status: "deleted", attempts: attempt, httpStatus: response.status, finalEvent: stream.finalEvent }
        : { status: "failed", attempts: attempt, httpStatus: response.status, error: tr("phDeleteStreamEndedEarly") };
    } catch (error) {
      const aborted = error?.name === "AbortError";
      return { status: "failed", attempts: attempt, httpStatus: 0, aborted, error: aborted ? tr("phCancelled") : (error?.message || String(error)) };
    } finally {
      clearTimeout(timeout);
      deleteControllers.delete(key);
    }
  }

  async function consumeDeleteStream(response, requestId, item, workerId, attempt) {
    let completed = false;
    let finalEvent = null;
    let buffer = "";
    const emit = (line) => {
      const cleaned = String(line || "").trim().replace(/^data:\s*/i, "");
      if (!cleaned || cleaned === "[DONE]") return;
      let event;
      try { event = JSON.parse(cleaned); } catch { return; }
      const progress = Number(event.progress);
      const state = streamState(event.event, progress);
      post("gptlm:delete-stream", {
        requestId, item, workerId, attempt,
        progress: Number.isFinite(progress) ? progress : null,
        state,
        message: event.message || state,
        event: event.event || ""
      });
      if (event.event === "file.deletion.completed") {
        completed = true;
        finalEvent = event;
      }
    };

    if (response.body?.getReader) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
        let newline;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          emit(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
          if (completed) {
            void reader.cancel().catch(() => {});
            return { completed, finalEvent };
          }
        }
        if (done) break;
      }
      emit(buffer);
    } else {
      for (const line of (await response.text().catch(() => "")).split(/\r?\n/)) emit(line);
    }
    return { completed, finalEvent };
  }

  function streamState(event, progress) {
    if (event === "file.deletion.completed" || progress >= 100) return "deleted";
    if (event === "file.deletion.soft_delete.completed" || progress >= 90) return "finalizing";
    if (event === "file.deletion.soft_delete.started" || progress >= 20) return "moving";
    return "working";
  }

  function validateDeleteItem(item) {
    if (!/^libfile_[a-z0-9_-]+$/i.test(item?.remoteToken || item?.id || "")) throw new Error(tr("phNeedsRefreshedIndex", [item?.name || tr("fileGeneric")]));
    if (!/^file_[a-z0-9_-]+$/i.test(item?.fileId || "")) throw new Error(tr("phMissingFileMetadata", [item?.name || tr("fileGeneric")]));
    if (!isLibraryDirectoryId(item?.parentDirectoryId)) throw new Error(tr("phMissingFolderMetadata", [item?.name || tr("fileGeneric")]));
    if (!String(item?.name || "").trim()) throw new Error(tr("phSelectedFileNoFilename"));
  }

  function normalizeNode(raw) {
    if (!raw || typeof raw !== "object") return null;
    const source = unwrap(raw);
    // Native editor entities must never enter the file-only mutation/cache path.
    if ([source.id, source.file_id, raw.id].some(value => typeof value === "string" && /^(?:page|site|space|artifact)[_-]/i.test(value)) ||
        /^(?:page|site|space|presentation|spreadsheet|whiteboard)$/i.test(String(source.library_artifact_type || ""))) return null;
    const identity = source.id || source.library_file_id || source.libraryFileId ? source : raw;
    const remoteToken = firstString(identity, identity, ["id", "library_file_id", "libraryFileId"], /^libfile_[a-z0-9_-]+$/i);
    // A file's parent_directory_id is NOT the file's own folder identity.
    const folderToken = !remoteToken && firstString(identity, identity, ["id"], /^(?:libdir|libfolder)_[a-z0-9_-]+$/i);
    const name = firstString(source, raw, ["name", "filename", "file_name", "fileName", "title", "display_name", "displayName"]);
    if (!name && !(source.is_root === true && (folderToken || source.id))) return null;
    const typeText = firstString(source, raw, ["kind", "type", "node_type", "nodeType", "category", "object"]) || "";
    const explicitFile = /^(?:file|image|library_file)$/i.test(typeText);
    const explicitFolder = /^(?:folder|directory|library_directory|library_folder|provider_folder|connector_folder|external_folder)$/i.test(typeText) ||
      (typeof source.is_root === "boolean" && Object.hasOwn(source, "parent_directory_id") && Object.hasOwn(source, "name") && !source.file_id && !remoteToken);
    const isRoot = source.is_root === true || raw.is_root === true || source.isRoot === true;
    // A contradictory record must not turn a file into its containing directory.
    if ((folderToken || explicitFolder || isRoot) && (explicitFile || remoteToken)) return null;
    const isFolder = !remoteToken && Boolean(folderToken || explicitFolder || isRoot);
    const rawSize = firstValue(source, raw, ["file_size_bytes", "fileSizeBytes", "size_bytes", "sizeBytes", "size", "bytes", "file_size", "fileSize"]);
    const sizeBytes = rawSize == null || rawSize === "" ? null : Number(rawSize);
    const modified = firstString(source, raw, ["updated_at", "updatedAt", "modified_at", "modifiedAt", "modified", "created_at", "createdAt"]);
    const mimeType = firstString(source, raw, ["mime_type", "mimeType", "mimetype", "content_type", "contentType"]);
    const fileId = firstString(source, raw, ["file_id", "fileId"], /^file_[a-z0-9_-]+$/i);
    if (isFolder && fileId) return null;
    // /nodes can also contain provider, site, and saved-entity records. A name
    // alone is not evidence of a file; otherwise those become phantom entries.
    if (!isFolder && !remoteToken && !fileId && !/(?:^|_)(?:file|image|artifact)(?:$|_)/i.test(typeText)) return null;
    const kind = isFolder ? "folder" : "file";
    // A null parent is meaningful; do not fall through to a wrapper's directory_id.
    const parentKeys = ["parent_directory_id", "parentDirectoryId", "parent_folder_id", "parentFolderId", ...(isFolder ? [] : ["directory_id"])];
    const parentOwner = [source, raw].find(node => parentKeys.some(key => Object.hasOwn(node, key)));
    const parentKey = parentOwner && parentKeys.find(key => Object.hasOwn(parentOwner, key));
    const parentValue = parentKey ? parentOwner[parentKey] : undefined;
    const parentDirectoryId = typeof parentValue === "string" ? parentValue : "";
    const parentDirectoryKnown = parentValue === null || typeof parentValue === "string";
    const rawExtension = firstString(source, raw, ["file_extension", "fileExtension", "extension", "ext"]);
    const extension = kind === "file" ? (rawExtension || extensionFromName(name)).replace(/^\./, "").toLowerCase() : "";
    const trashedAt = firstString(source, raw, ["trashed_at", "trashedAt"]);
    const state = firstString(source, raw, ["state", "status"]);
    const category = firstString(source, raw, ["library_file_category", "libraryFileCategory", "category"]);

    const hideFromSearch = Boolean(firstValue(source, raw, ["hide_from_file_search", "hideFromFileSearch"]));
    const recordCreationTime = firstString(source, raw, ["record_creation_time", "recordCreationTime"]);
    const fileUploadTime = firstString(source, raw, ["file_upload_time", "fileUploadTime"]);
    const fileProcessedTime = firstString(source, raw, ["file_processed_time", "fileProcessedTime"]);
    const expiresAt = firstString(source, raw, ["expires_at", "expiresAt"]);
    const appId = firstString(source, raw, ["app_id", "appId"]);
    const originationMessageId = firstString(source, raw, ["origination_message_id", "originationMessageId"]);
    const originationThreadId = firstString(source, raw, ["origination_thread_id", "originationThreadId"]);
    const libraryArtifactType = firstString(source, raw, ["library_artifact_type", "libraryArtifactType"]);
    const externalId = firstString(source, raw, ["id", "item_id", "itemId"]);
    const id = (kind === "folder" ? (folderToken || (isFolder ? externalId : "")) : remoteToken) || `gptlm_${hash(`${kind}|${name}|${fileId}|${parentDirectoryId}|${externalId}`)}`;
    // A provider launcher can have a folder-shaped node without being a
    // genuine Library directory. Preserve that distinction through caching.
    const providerMarkers = [source, raw].flatMap((entry) => entry && typeof entry === "object"
      ? [entry.provider, entry.provider_id, entry.providerId, entry.connector,
         entry.connector_type, entry.connectorType, entry.app_id, entry.appId]
      : []).filter((value) => typeof value === "string");
    const providerMarked = providerMarkers.some((value) => /^(?:google[_ -]?drive|gdrive)$/i.test(value)) ||
      /(?:provider|connector|external)[_-]?(?:folder|directory)/i.test(typeText);
    const providerKey = kind === "folder" && /^google drive$/i.test(name.trim()) &&
      (providerMarked || /^(?:gptlm_|google[_-]?drive(?:$|[_:-])|gdrive(?:$|[_:-]))/i.test(id))
      ? "google_drive" : "";
    return {
      id,
      kind,
      name: isRoot ? "" : String(name),
      providerKey,
      modified: modified || "",
      sizeBytes: Number.isFinite(sizeBytes) && sizeBytes >= 0 ? sizeBytes : null,
      remoteToken: remoteToken || "",
      fileId: fileId || "",
      parentDirectoryId: isRoot ? "" : parentDirectoryId,
      parentDirectoryKnown: isRoot || parentDirectoryKnown,
      isRoot,
      isRootLevel: typeof source.is_root_level === "boolean" ? source.is_root_level : undefined,
      extension,
      mimeType: mimeType || "",
      state: state || "",
      libraryFileCategory: category || "",
      previewUrl: firstString(source, raw, ["thumbnail_preview_url", "thumbnail_url", "thumbnailPreviewUrl", "thumbnailUrl"]),
      sourceType: ["uploaded", "generated"].includes(firstString(source, raw, ["source", "source_type", "sourceType"]))
        ? firstString(source, raw, ["source", "source_type", "sourceType"]) : "unknown",
      hideFromSearch,
      recordCreationTime: recordCreationTime || "",
      fileUploadTime: fileUploadTime || "",
      fileProcessedTime: fileProcessedTime || "",
      expiresAt: expiresAt || "",
      appId: appId || "",
      originationMessageId: originationMessageId || "",
      originationThreadId: originationThreadId || "",
      libraryArtifactType: libraryArtifactType || "",
      trashedAt: trashedAt || "",
      indexedAt: Date.now()
    };
  }

  function observeRootDirectories(items) {
    const roots = [];
    for (const item of items) {
      const id = item.isRoot ? item.id : item.isRootLevel === true ? item.parentDirectoryId : "";
      if (!isLibraryDirectoryId(id) || knownRootDirectoryIds.has(id) || (!item.isRoot && id === item.id)) continue;
      knownRootDirectoryIds.add(id);
      roots.push({ id, kind: "folder", name: "", isRoot: true, parentDirectoryId: "", parentDirectoryKnown: true });
    }
    if (roots.length) post("gptlm:observed-page", { items: roots });
  }

  function mergeItems(a, b) {
    if (a.isRoot || b.isRoot) return { ...a, ...b, kind: "folder", isRoot: true, name: "", parentDirectoryId: "", parentDirectoryKnown: true };
    return {
      ...a, ...b,
      parentDirectoryKnown: Boolean(a.parentDirectoryKnown || b.parentDirectoryKnown || b.parentDirectoryId),
      parentDirectoryId: b.parentDirectoryKnown || b.parentDirectoryId ? (b.parentDirectoryId || "") : (a.parentDirectoryId || ""),
      sizeBytes: Number.isFinite(b.sizeBytes) ? b.sizeBytes : a.sizeBytes,
      sourceType: b.sourceType && b.sourceType !== "unknown" ? b.sourceType : (a.sourceType || "unknown"),
      modified: b.modified || a.modified
    };
  }

  function unwrap(raw) {
    for (const key of ["node", "file", "folder", "artifact", "item"]) {
      if (raw[key] && typeof raw[key] === "object" && !Array.isArray(raw[key])) return raw[key];
    }
    return raw;
  }

  function firstValue(primary, fallback, keys) {
    for (const source of [primary, fallback]) {
      if (!source || typeof source !== "object") continue;
      for (const key of keys) {
        const value = source[key];
        if (value !== undefined && value !== null && value !== "") return value;
      }
    }
    return undefined;
  }

  function firstString(primary, fallback, keys, pattern = null) {
    const value = firstValue(primary, fallback, keys);
    if (typeof value === "string" && (!pattern || pattern.test(value))) return value;
    if (pattern) {
      for (const source of [primary, fallback]) {
        if (!source || typeof source !== "object") continue;
        for (const key of keys) {
          const candidate = source[key];
          if (typeof candidate === "string" && pattern.test(candidate)) return candidate;
        }
      }
    }
    return "";
  }

  function findString(value, pattern, maxDepth = 4) {
    const visited = new Set();
    const walk = (node, depth) => {
      if (depth > maxDepth) return "";
      if (typeof node === "string") return pattern.test(node) ? node : "";
      if (!node || typeof node !== "object" || visited.has(node)) return "";
      visited.add(node);
      for (const child of Array.isArray(node) ? node : Object.values(node)) {
        const found = walk(child, depth + 1);
        if (found) return found;
      }
      return "";
    };
    return walk(value, 0);
  }

  function findNodeArray(value) {
    if (!value || typeof value !== "object") return null;
    // Spaces suggested lists return wrapped home_items even when items is empty.
    if (Array.isArray(value.home_items) && value.home_items.length) {
      if (Array.isArray(value.items) && value.items.length) return [...value.items, ...value.home_items];
      return value.home_items;
    }
    for (const candidate of [value.items, value.nodes, value.files, value.results, value.entries,
      value.data?.items, value.data?.nodes, value.data?.files, value.data?.results,
      value.data?.entries, value.files?.items, value.data?.files?.items]) {
      if (Array.isArray(candidate)) return candidate;
    }
    return null;
  }

  function findNextCursor(value, currentCursor = "") {
    if (!value || typeof value !== "object") return "";
    if (value.has_more === false || value.hasMore === false) return "";
    const candidates = [value.next_cursor, value.nextCursor, value.cursor, value.data?.next_cursor,
      value.data?.nextCursor, value.data?.cursor, value.pagination?.next_cursor,
      value.page_info?.end_cursor];
    return candidates.find((candidate) => typeof candidate === "string" && candidate.length > 0) || "";
  }

  function extensionFromName(name) {
    const match = String(name || "").match(/\.([a-z0-9]{1,16})$/i);
    return match ? match[1].toLowerCase() : "";
  }

  function authenticatedHeaders(sourceHeaders, accessErrorKey = "phLibraryAccessNotReady") {
    const allowed = new Set([
      "accept", "accept-language", "authorization", "chatgpt-account-id", "oai-client-build-number",
      "oai-client-version", "oai-device-id", "oai-language", "oai-session-id", "pragma", "cache-control",
      "x-oai-is-client-observation"
    ]);
    const headers = new Headers();
    for (const [name, value] of sourceHeaders || []) {
      if (!allowed.has(String(name || "").toLowerCase())) continue;
      try { headers.set(name, value); } catch {}
    }
    if (!headers.has("accept")) headers.set("accept", "*/*");
    if (!headers.has("authorization")) throw new Error(tr(accessErrorKey));
    return headers;
  }

  function libraryWriteHeaders(route) {
    const template = lastNodesRequest || lastPostRequest;
    if (!template?.headers?.length) throw new Error(tr("phLibraryAccessNotReady"));
    const headers = authenticatedHeaders(template.headers);
    headers.set("content-type", "application/json");
    headers.set("accept", "application/json");
    headers.set("x-openai-target-path", route.pathname);
    headers.set("x-openai-target-route", route.route);
    return headers;
  }

  function libraryDirectoryId(value, { optional = false } = {}) {
    if (optional && (value === "" || value == null)) return null;
    if (!isLibraryDirectoryId(value)) throw new Error("Select a valid Library folder.");
    return value;
  }

  async function createLibraryFolder({ requestId = "", name, parentDirectoryId = null } = {}) {
    synchronizeAccount();
    const operationAccountId = pageAccountId;
    name = String(name || "").trim();
    if (!name || name.length > 128 || /[\/\x00-\x1f]/.test(name)) throw new Error("Enter a folder name of up to 128 characters without slashes.");
    const parent = libraryDirectoryId(parentDirectoryId, { optional: true });
    const url = new URL("/backend-api/files/library/directories", location.origin);
    const headers = libraryWriteHeaders({ pathname: url.pathname, route: url.pathname });
    const response = await originalFetch(url.href, { method: "POST", headers,
      credentials: "include", cache: "no-store", body: JSON.stringify({ name, parent_directory_id: parent }) });
    if (!response.ok) throw new Error(`Folder creation failed (HTTP ${response.status}).`);
    const json = await response.json();
    if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
    if (!json?.id || !json?.name) throw new Error("The server did not return a created folder.");
    const created = normalizeNode({ ...json, kind: "directory" });
    if (!created || created.kind !== "folder" || created.id.startsWith("gptlm_")) throw new Error("The folder response has no usable identity.");
    post("gptlm:folder-created", { requestId, item: created });
  }

  async function moveLibraryFiles({ requestId = "", fileIds = [], directoryId } = {}) {
    synchronizeAccount();
    const operationAccountId = pageAccountId;
    const destination = libraryDirectoryId(directoryId);
    if (!Array.isArray(fileIds) || !fileIds.length || fileIds.length > 250) throw new Error("Select 1–250 files to move.");
    const ids = [...new Set(fileIds)];
    if (ids.some((id) => typeof id !== "string" || !/^libfile_[a-z0-9_-]+$/i.test(id))) throw new Error("A selected file has an invalid Library ID.");
    let next = 0;
    const completed = [];
    const failed = [];
    let stopped = false;
    async function worker() {
      while (!stopped && next < ids.length) {
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        const id = ids[next++];
        const url = new URL(`/backend-api/files/library/files/${encodeURIComponent(id)}/move`, location.origin);
        try {
          const headers = libraryWriteHeaders({ pathname: url.pathname, route: "/backend-api/files/library/files/{library_file_id}/move" });
          const response = await originalFetch(url.href, { method: "PATCH", headers, credentials: "include",
            cache: "no-store", body: JSON.stringify({ directory_id: destination }) });
          const json = await response.json().catch(() => null);
          if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
          if (!response.ok || json?.success !== true) {
            if (response.status === 401 || response.status === 403) stopped = true;
            throw new Error(`HTTP ${response.status}${json?.success === false ? ": rejected" : ""}`);
          }
          completed.push(id);
          post("gptlm:file-moved", { requestId, id, directoryId: destination });
        } catch (error) {
          if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
          failed.push({ id, error: error?.message || String(error) });
        }
        if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
        post("gptlm:move-progress", { requestId, completed: completed.length, failed: failed.length, total: ids.length });
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, ids.length) }, worker));
    if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
    post("gptlm:move-complete", { requestId, completed, failed, total: ids.length, skipped: Math.max(0, ids.length - completed.length - failed.length) });
  }

  async function updateLibraryFolder({ requestId = "", folderId, name, parentDirectoryId } = {}) {
    synchronizeAccount();
    const operationAccountId = pageAccountId;
    const id = libraryDirectoryId(folderId);
    if (knownRootDirectoryIds.has(id)) throw new Error("The Library root cannot be changed.");
    const changeName = typeof name === "string";
    const changeParent = parentDirectoryId !== undefined;
    if (changeName === changeParent) throw new Error("Change either the folder name or its parent.");
    const body = changeName ? { name: name.trim() } :
      { parent_directory_id: libraryDirectoryId(parentDirectoryId) };
    if (changeName && (!body.name || body.name.length > 128 || /[\/\x00-\x1f]/.test(body.name))) {
      throw new Error("Enter a folder name of up to 128 characters without slashes.");
    }
    if (changeParent && body.parent_directory_id === id) throw new Error("A folder cannot contain itself.");
    const url = new URL(`/backend-api/files/library/directories/${encodeURIComponent(id)}`, location.origin);
    const headers = libraryWriteHeaders({ pathname: url.pathname,
      route: "/backend-api/files/library/directories/{directory_id}" });
    const response = await originalFetch(url.href, { method: "PATCH", headers, credentials: "include",
      cache: "no-store", body: JSON.stringify(body) });
    if (!response.ok) throw new Error(`Folder update failed (HTTP ${response.status}).`);
    const json = await response.json().catch(() => null);
    if (operationAccountId !== document.documentElement.dataset.themeAccountId) return;
    if (json?.id !== id || typeof json?.name !== "string" || !json.name.trim() || json.is_root === true ||
      (changeName && json.name !== body.name) ||
      (changeParent && json.parent_directory_id !== body.parent_directory_id)) {
      throw new Error("ChatGPT did not confirm the requested folder update.");
    }
    const item = normalizeNode({ ...json, kind: "directory" });
    if (!item || item.kind !== "folder") throw new Error("The folder update returned an invalid record.");
    post("gptlm:folder-updated", { requestId, item });
  }

  function isLibraryPostUrl(value) {
    try {
      const url = new URL(value, location.href);
      return url.origin === "https://chatgpt.com" && url.pathname === "/backend-api/files/library";
    } catch { return false; }
  }

  function isDirectoryListingUrl(value) {
    try {
      const url = new URL(value, location.href);
      return url.origin === location.origin && url.pathname.startsWith("/backend-api/files/library/directories/");
    } catch { return false; }
  }

  function emitSpaceArtifacts(rows) {
    const items = rows.map(normalizeSpaceArtifact).filter(Boolean);
    if (items.length) post("gptlm:space-artifacts", { items });
  }

  function observeLibraryResponse(url, method, json) {
    const listing = (method === "GET" && (isNodesUrl(url) || isDirectoryListingUrl(url))) ||
      (method === "POST" && isLibraryPostUrl(url));
    if (listing) {
      const rows = findNodeArray(json);
      if (!rows) return;
      emitSpaceArtifacts(rows);
      const source = method === "GET" ? new URL(url, location.href).searchParams.get("source") : null;
      const items = rows.map(normalizeNode).filter((item) => item && !item.trashedAt);
      observeRootDirectories(items);
      if (source === "uploaded" || source === "generated") {
        for (const item of items) if (item.kind === "file") item.sourceType = source;
      }
      if (items.length) post("gptlm:observed-page", { items });
    }
    if (method === "POST" && isFavoriteStatusUrl(url)) {
      updateFavoriteRecords(json?.items);
      const items = (json?.items || []).map((item) => ({
        id: item.target_ref?.library_file_id,
        favorite: Boolean(item.favorite),
        favoriteId: item.favorite?.favorite_id || ""
      })).filter((item) => /^libfile_[a-z0-9_-]+$/i.test(item.id || "") &&
        (!recentFavoriteWrites.has(item.id) || recentFavoriteWrites.get(item.id).until <= Date.now() ||
          Boolean(recentFavoriteWrites.get(item.id).favoriteId) === item.favorite));
      if (items.length) post("gptlm:observed-favorites", { items });
    }
    if (method === "GET" && isFavoritesUrl(url)) {
      updateFavoriteRecords(json?.items);
      const items = (json?.items || []).map((item) => ({ id: item.target_ref?.library_file_id,
        favorite: true, favoriteId: item.favorite_id || "" }));
      const current = items.filter((item) => !recentFavoriteWrites.has(item.id) ||
        recentFavoriteWrites.get(item.id).until <= Date.now() || Boolean(recentFavoriteWrites.get(item.id).favoriteId));
      if (current.length) post("gptlm:observed-favorites", { items: current });
    }
  }

  function isFavoriteStatusUrl(value) {
    try { const url = new URL(value, location.href); return url.origin === location.origin && url.pathname === "/backend-api/files/library/favorites/status"; }
    catch { return false; }
  }

  function isFavoritesUrl(value) {
    try { const url = new URL(value, location.href); return url.origin === location.origin && url.pathname === "/backend-api/files/library/favorites"; }
    catch { return false; }
  }

  function nativeLibraryMutation(url, method, requestBody, json, status) {
    let pathname;
    try { const value = new URL(url, location.href); if (value.origin !== location.origin) return; pathname = value.pathname; }
    catch { return; }
    if (method === "DELETE" && json?.success === true && /^\/backend-api\/files\/library\/directories\/[^/]+$/i.test(pathname)) {
      post("gptlm:folder-deleted", { id: decodeURIComponent(pathname.split("/").pop()) });
    }
    if (method === "POST" && pathname === "/backend-api/files/library/favorites" &&
      json?.target_ref?.library_file_id && typeof json?.favorite_id === "string") {
      const id = json.target_ref.library_file_id;
      if (/^libfile_[a-z0-9_-]+$/i.test(id)) {
        rememberFavoriteTargetType(json.target_ref);
        confirmFavoriteWrite(id, json.favorite_id);
        post("gptlm:favorite-changed", { requestId: "", id, favorite: true, favoriteId: json.favorite_id });
      }
    }
    const favoriteDelete = method === "DELETE" ? pathname.match(/^\/backend-api\/files\/library\/favorites\/([^/]+)$/i) : null;
    if (favoriteDelete && (status === 204 || json?.success === true)) {
      const favoriteId = decodeURIComponent(favoriteDelete[1]);
      for (const [id, recordedId] of favoriteIds) {
        if (recordedId !== favoriteId) continue;
        confirmFavoriteWrite(id, "");
        post("gptlm:favorite-changed", { requestId: "", id, favorite: false, favoriteId: "" });
        break;
      }
    }
    if (method === "POST" && pathname === "/backend-api/files/library/directories" && json?.id && json?.name) {
      const item = normalizeNode({ ...json, kind: "directory" });
      if (item && !item.id.startsWith("gptlm_")) post("gptlm:folder-created", { requestId: "", item });
    }
    const folderMatch = method === "PATCH" ? pathname.match(/^\/backend-api\/files\/library\/directories\/([^/]+)$/i) : null;
    if (folderMatch && json?.id === decodeURIComponent(folderMatch[1]) && json?.name && json.is_root !== true) {
      const item = normalizeNode({ ...json, kind: "directory" });
      if (item?.kind === "folder") post("gptlm:folder-updated", { requestId: "", item });
    }
    const match = method === "PATCH" ? pathname.match(/^\/backend-api\/files\/library\/files\/(libfile_[a-z0-9_-]+)\/move$/i) : null;
    if (match && json?.success === true) {
      let body;
      try { body = typeof requestBody === "string" ? JSON.parse(requestBody) : requestBody; } catch { return; }
      if (typeof body?.directory_id === "string") post("gptlm:file-moved", { requestId: "", id: match[1], directoryId: body.directory_id });
    }
  }

  function isLibraryMutationUrl(url, method) {
    try {
      const route = new URL(url, location.href);
      return route.origin === location.origin &&
        ((method === "POST" && route.pathname === "/backend-api/files/library/directories") ||
         (method === "PATCH" && (/^\/backend-api\/files\/library\/files\/libfile_[a-z0-9_-]+\/move$/i.test(route.pathname) ||
           /^\/backend-api\/files\/library\/directories\/[a-z0-9_-]+$/i.test(route.pathname))) ||
         (method === "DELETE" && (/^\/backend-api\/files\/library\/directories\/[a-z0-9_-]+$/i.test(route.pathname) ||
           /^\/backend-api\/files\/library\/favorites\/[a-z0-9_-]+$/i.test(route.pathname))) ||
         (method === "POST" && route.pathname === "/backend-api/files/library/favorites"));
    } catch { return false; }
  }

  async function captureFetchLibraryResponse(url, method, response, accountId = pageAccountId) {
    if (!response.ok) return;
    const json = await response.json();
    if (accountId !== document.documentElement.dataset.themeAccountId) return;
    observeLibraryResponse(url, method, json);
  }

  function rememberLibraryPostRequest(url, method, headers, body, accountId = pageAccountId) {
    if (accountId !== document.documentElement.dataset.themeAccountId || accountId !== pageAccountId) return;
    const observedAccount = new Headers(headers).get("chatgpt-account-id");
    if (observedAccount && observedAccount !== accountId) return;
    if (!headers?.some(([name, value]) => name.toLowerCase() === "authorization" && String(value).trim())) return;
    if (method !== "POST" || !isLibraryPostUrl(url)) return;
    let parsed;
    try { parsed = typeof body === "string" ? JSON.parse(body) : body; } catch { return; }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    // Do not replay an action request or retain arbitrary JSON payloads.
    if (!("limit" in parsed || "cursor" in parsed || "ranking" in parsed || "home_tab" in parsed)) return;
    lastPostRequest = { url: String(url), method: "POST", headers: headers || [],
      body: parsed, observedAt: Date.now() };
    post("gptlm:auth-ready", { observedAt: lastPostRequest.observedAt });
  }

  function isNodesUrl(value) {
    try {
      const url = new URL(value, location.href);
      return url.origin === "https://chatgpt.com" && url.pathname === "/backend-api/files/library/nodes";
    } catch { return false; }
  }

  function rememberNodesRequest(url, method, headers) {
    const observedAccount = new Headers(headers).get("chatgpt-account-id");
    if (observedAccount && observedAccount !== pageAccountId) return;
    if (!headers?.some(([name, value]) => name.toLowerCase() === "authorization" && String(value).trim())) return;
    if (String(method || "GET").toUpperCase() !== "GET" || !isNodesUrl(url)) return;
    lastNodesRequest = { url: String(url), method: "GET", headers: headers || [], observedAt: Date.now() };
    post("gptlm:auth-ready", { observedAt: lastNodesRequest.observedAt });
  }

  function isBackendUrl(value) {
    try {
      const url = new URL(value, location.href);
      return url.origin === "https://chatgpt.com" && url.pathname.startsWith("/backend-api/");
    } catch { return false; }
  }

  function rememberAuthenticatedRequest(url, method, headers) {
    if (!isBackendUrl(url)) return;
    const serialized = Array.isArray(headers) ? headers : [];
    if (!serialized.some(([name, value]) => String(name || "").toLowerCase() === "authorization" && String(value || "").trim())) return;
    lastAuthRequest = { url: String(url), method: String(method || "GET").toUpperCase(), headers: serialized, observedAt: Date.now() };
    post("gptlm:project-auth-ready", { observedAt: lastAuthRequest.observedAt });
  }

  function serializeHeaders(value) {
    try { return [...new Headers(value || undefined).entries()]; } catch { return []; }
  }

  function serializeRequestHeaders(input, init) {
    try {
      const headers = new Headers(input && typeof input !== "string" ? input.headers : undefined);
      if (init?.headers) {
        for (const [name, value] of new Headers(init.headers).entries()) headers.set(name, value);
      }
      return [...headers.entries()];
    } catch { return serializeHeaders(init?.headers || (input && typeof input !== "string" ? input.headers : undefined)); }
  }

  window.fetch = function gptLibraryManagerFetch(input, init) {
    synchronizeAccount();
    const requestAccountId = pageAccountId;
    const requestGeneration = accountGeneration;
    const url = requestUrl(input);
    const method = String(init?.method || input?.method || "GET").toUpperCase();
    const headers = serializeRequestHeaders(input, init);
    rememberNodesRequest(url, method, headers);
    rememberAuthenticatedRequest(url, method, headers);
    if (method === "POST" && (isFavoriteStatusUrl(url) || isFavoritesUrl(url))) {
      if (init?.body != null) rememberFavoriteTypesFromRequest(init.body);
      else if (input && typeof input !== "string" && typeof input.clone === "function") {
        input.clone().text().then(rememberFavoriteTypesFromRequest).catch(() => {});
      }
    }
    if (isLibraryPostUrl(url) && method === "POST") {
      if (init?.body != null) rememberLibraryPostRequest(url, method, headers, init.body);
      else if (input && typeof input !== "string" && typeof input.clone === "function") {
        input.clone().text().then((body) => rememberLibraryPostRequest(url, method, headers, body, requestAccountId)).catch(() => {});
      }
    }
    // Observe the existing native connector capability response. No extra
    // API calls, credentials or account connector access are introduced.
    const observingProviders = method === "GET" && (() => {
      try {
        const route = new URL(url, location.href);
        return route.origin === location.origin && route.pathname.startsWith("/backend-api/files/library/") &&
          !isNodesUrl(url) && !isDirectoryListingUrl(url) && !isFavoritesUrl(url);
      } catch { return false; }
    })();
    const observingMutation = isLibraryMutationUrl(url, method);
    let requestBodyPromise = null;
    if (observingMutation && init?.body == null && input && typeof input !== "string" && typeof input.clone === "function") {
      // Request bodies may be consumed by fetch; clone synchronously first.
      try { requestBodyPromise = input.clone().text(); } catch {}
    }
    // These are page-owned requests already visible to the console recorder.
    // Bypass the extension-only bridge to prevent duplicate network records.
    const responsePromise = nativeFetch(input, init);
    recordDiagnosticNetwork(input,init,responsePromise,"native");
    if (method === "GET" && isBackendUrl(url)) responsePromise.then(response => {
      if (response.ok) rememberRecoveryCandidate(url, method, headers, requestAccountId, requestGeneration);
    }).catch(() => {});
    if (observingProviders) {
      responsePromise.then(async (response) => {
        if (!response.ok || requestAccountId !== document.documentElement.dataset.themeAccountId) return;
        const data = await response.clone().json().catch(() => null);
        if (requestAccountId !== document.documentElement.dataset.themeAccountId) return;
        const googleDrive = data?.providers?.google_drive;
        if (!googleDrive || typeof googleDrive !== "object") return;
        const connected = typeof googleDrive.link_id === "string" && googleDrive.link_id.length > 0 &&
          googleDrive.capabilities?.library_browsing?.state === "available" &&
          data.eligible_link_browsing?.google_drive !== false;
        post("gptlm:provider-connections", { providers: { google_drive: connected } });
      }).catch(() => {});
    }
    if (observingMutation) {
      responsePromise.then(async (response) => {
        if (!response.ok || requestAccountId !== document.documentElement.dataset.themeAccountId) return;
        const json = await response.clone().json().catch(() => null);
        if (requestAccountId !== document.documentElement.dataset.themeAccountId) return;
        nativeLibraryMutation(url, method,
          init?.body != null ? init.body : (requestBodyPromise ? await requestBodyPromise.catch(() => null) : null), json, response.status);
      }).catch(() => {});
    }
    if ((method === "GET" && (isNodesUrl(url) || isDirectoryListingUrl(url) || isFavoritesUrl(url))) ||
        (method === "POST" && (isLibraryPostUrl(url) || isFavoriteStatusUrl(url)))) {
      responsePromise.then((response) => {
        if (requestAccountId !== document.documentElement.dataset.themeAccountId) return;
        try { void captureFetchLibraryResponse(url, method, response.clone(), requestAccountId); } catch {}
      }).catch(() => {});
    }
    const deleteRoute = projectDeleteRoute(url, method);
    if (deleteRoute) settleProjectDeleteProbe(deleteRoute, responsePromise);
    if (isProjectMetadataResponseUrl(url)) {
      let projectRequestBody = init?.body ?? null;
      if (projectRequestBody == null && method === "POST" && input && typeof input !== "string" && typeof input.clone === "function") {
        try { projectRequestBody = input.clone().text(); } catch {}
      }
      responsePromise.then((response) => {
        if (requestAccountId !== document.documentElement.dataset.themeAccountId) return;
        try {
          const bodyPromise = projectRequestBody && typeof projectRequestBody.then === "function"
            ? projectRequestBody : Promise.resolve(projectRequestBody);
          void bodyPromise.then((body) => captureFetchProjectResponse(response.url || url, response.clone(), method, body, requestAccountId));
        } catch {}
      }).catch(() => {});
    }
    return responsePromise;
  };

  const XHR = window.XMLHttpRequest;
  if (XHR) {
    const open = XHR.prototype.open;
    const send = XHR.prototype.send;
    const setHeader = XHR.prototype.setRequestHeader;
    XHR.prototype.open = function(method, url, ...rest) {
      this.__gptlmMethod = String(method || "GET").toUpperCase();
      this.__gptlmUrl = String(url || "");
      this.__gptlmHeaders = [];
      return open.call(this, method, url, ...rest);
    };
    XHR.prototype.setRequestHeader = function(name, value) {
      this.__gptlmHeaders ||= [];
      this.__gptlmHeaders.push([String(name), String(value)]);
      return setHeader.call(this, name, value);
    };
    XHR.prototype.send = function(body) {
      synchronizeAccount();
      const requestAccountId = pageAccountId;
      const requestGeneration = accountGeneration;
      const url = this.__gptlmUrl || "";
      const method = this.__gptlmMethod || "GET";
      const headers = this.__gptlmHeaders || [];
      rememberNodesRequest(url, method, headers);
      rememberAuthenticatedRequest(url, method, headers);
      rememberLibraryPostRequest(url, method, headers, body);
      if (method === "GET" && isBackendUrl(url)) this.addEventListener("load", () => {
        if (this.status >= 200 && this.status < 300) rememberRecoveryCandidate(url, method, headers, requestAccountId, requestGeneration);
      }, { once: true });
      if (diagnosticEnabled && (()=>{try{const target=new URL(url,location.href);return target.origin===location.origin&&!!diagnosticRoute(target.pathname);}catch{return false;}})()) {
        const completion = new Promise(resolve => this.addEventListener("loadend", () => {
          const response={status:Number(this.status)||0,headers:{get:name=>this.getResponseHeader(name)}};
          try{if(this.responseType==="json")response.diagnosticValue=this.response;else if((!this.responseType||this.responseType==="text")&&this.responseText.length<=262144&&String(this.getResponseHeader("content-type")).includes("json"))response.diagnosticValue=JSON.parse(this.responseText);}catch{}
          resolve(response);
        }, {once:true}));
        recordDiagnosticNetwork(url, {method,body}, completion, "native");
      }
      if (method === "POST" && (isFavoriteStatusUrl(url) || isFavoritesUrl(url))) rememberFavoriteTypesFromRequest(body);
      if ((method === "GET" && (isNodesUrl(url) || isDirectoryListingUrl(url) || isFavoritesUrl(url))) ||
          (method === "POST" && (isLibraryPostUrl(url) || isFavoriteStatusUrl(url))) || isLibraryMutationUrl(url, method)) {
        this.addEventListener("load", () => {
          try {
            if (requestAccountId !== document.documentElement.dataset.themeAccountId) return;
            if (this.status < 200 || this.status >= 300) return;
            const json = this.responseType === "json" ? this.response :
              (!this.responseType || this.responseType === "text" ?
                (this.responseText ? JSON.parse(this.responseText) : null) : null);
            observeLibraryResponse(url, method, json);
            if (isLibraryMutationUrl(url, method)) nativeLibraryMutation(url, method, body, json, this.status);
          } catch {}
        }, { once: true });
      }
      const deleteRoute = projectDeleteRoute(url, method);
      if (deleteRoute && activeProjectDeleteProbe) {
        const observedResponse = new Promise((resolve, reject) => {
          this.addEventListener("loadend", () => {
            try {
              const xhr = this;
              resolve({
                status: Number(xhr.status) || 0,
                ok: Number(xhr.status) >= 200 && Number(xhr.status) < 300,
                headers: { get(name) { try { return xhr.getResponseHeader?.(name) || ""; } catch { return ""; } } },
                async text() {
                  try { return (!xhr.responseType || xhr.responseType === "text") ? String(xhr.responseText || "") : ""; } catch { return ""; }
                }
              });
            } catch (error) { reject(error); }
          }, { once: true });
          this.addEventListener("error", () => reject(new Error(tr("phProjectAccessNotReady"))), { once: true });
          this.addEventListener("abort", () => reject(new DOMException(tr("phCancelled"), "AbortError")), { once: true });
        });
        settleProjectDeleteProbe(deleteRoute, observedResponse);
      }
      if (isProjectMetadataResponseUrl(url)) {
        this.addEventListener("load", () => {
          try {
            if (requestAccountId !== document.documentElement.dataset.themeAccountId) return;
            const responseUrl = this.responseURL || url;
            const contentType = String(this.getResponseHeader?.("content-type") || "");
            if (!/json/i.test(contentType)) return;
            const json = this.responseType === "json" ? this.response :
              (!this.responseType || this.responseType === "text" ? JSON.parse(String(this.responseText || "")) : null);
            if (json && Number(this.status) >= 200 && Number(this.status) < 300) {
              captureProjectPayload(responseUrl, json);
              confirmProjectAttachment(responseUrl, method, body, json);
            }
          } catch {}
        }, { once: true });
      }
      return send.call(this, body);
    };
  }

  function clamp(value, min, max, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
  }

  function hash(value) {
    let h = 2166136261;
    for (let i = 0; i < value.length; i += 1) { h ^= value.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
})();
