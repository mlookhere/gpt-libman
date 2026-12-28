/* GPT Space Manager: Deep Diagnostics v3.0
 * Paste once in DevTools Console on chatgpt.com: recording starts immediately.
 * Only three user commands: __GPTLM_CAPTURE__.start(), .stop(), .export().
 * Stopping preserves the capture; restarting resumes appending to the same capture.
 * All workflows and snapshots are detected automatically. No account writes.
 * Review exported JSON before sharing; structural metadata is diagnostic data.
 */
(() => {
  'use strict';
  if (location.hostname !== 'chatgpt.com') {
    console.warn('GPTLM deep diagnostics runs only on chatgpt.com.');
    return;
  }
  const KEY = '__GPTLM_CAPTURE__';
  if (window[KEY]?.start && window[KEY]?.stop && window[KEY]?.export) {
    if (window[KEY].running) console.info('GPTLM diagnostic already running. Use .stop() or .export().');
    else window[KEY].start();
    return;
  }
  if (window[KEY]?.running && typeof window[KEY].stop === 'function') {
    window[KEY].stop();
    console.warn('Previous recorder replaced. Its capture is not carried into the new version.');
  }
  const VERSION = 3;
  const MAX_EVENTS = 2400;
  const MAX_MILESTONES = 160;
  const MAX_JSON_BYTES = 4_000_000;
  const MAX_BODY_CHARS = 13000;
  const MAX_DEPTH = 7;
  const MAX_FIELDS = 55;
  const MAX_ITEMS = 8;
  const MAX_IMAGE_EVENTS = 900;
  const MAX_STRUCTURE_NODES = 100;
  const MAX_SUMMARY_ENDPOINTS = 100;
  const STAGES = new Set([
    'overview', 'index-start', 'index-complete', 'favorite-add', 'favorite-remove',
    'favorite-refresh', 'grid-first', 'grid-scroll', 'grid-later', 'list',
    'folder-open', 'folder-create', 'folder-delete', 'folder-move',
    'image-preview', 'project-sources', 'conversation-attach', 'search',
    'upload', 'delete', 'manual', 'other'
  ]);
  const SAFE_ENUMS = new Set(('library_file library_file_id library_file_reference file directory folder image images '
    + 'text pdf audio video code archive document generated uploaded source root all favorites favorite '
    + 'added removed ready created processing complete failed pending true false success error available unavailable '
    + 'private public active yes no from_library to_library library conversation project chat files sources '
    + 'asc desc newest oldest name date size grid list native image/png image/jpeg image/webp image/gif '
    + 'application/pdf application/json application/zip text/plain get post put patch delete').split(' '));
  const SAFE_CONTROL = new Set(('all favorites folders images suggested generated uploaded grid list next previous '
    + 'show folders hide folders refresh folders new folder create folder delete folder rename folder '
    + 'add to favorites remove from favorites favorite unfavorite star unstar more more options '
    + 'sort filter refresh search upload add files add sources save cancel confirm delete '
    + 'show more load more see more open close retry clear select all').split(' '));
  const SENSITIVE_KEY = /auth|token|secret|passw|cookie|csrf|signature|signed|session|bearer|api.?key|credential|email|phone|address|ip.?address|user.?agent|traceparent|payment|billing|card|authorization|security|access.?key|private.?key|identity/i;
  const TEXT_KEY = /(?:^|_)(?:content|body|message|prompt|instructions|text|description|summary|notes|transcript|markdown|html|html_body|raw|base64|payload_text|query_text)(?:$|_)/i;
  const ID_KEY = /(?:^id$|(?:^|_)(?:[a-z]*_?id|ref|cursor|key)$|_ids$|_refs$|Id$|Ids$|Cursor$)/i;
  const NAME_KEY = /(?:^|_)(?:name|file_name|filename|title|display_name|original_name)(?:$|_)/i;
  const URL_KEY = /(?:^|_)(?:url|uri|href|src|download_url|thumbnail_url|thumbnail_preview_url|preview_url|signed_url)(?:$|_)/i;
  const KNOWN_STATIC = new Set(('backend-api files library nodes favorites status directories folders projects gizmos '
    + 'thumbnail thumbnails preview download contents attachments uploads file search sources '
    + 'conversations conversation content pages versions metadata models tool').split(' '));
  const ALIAS_LIKE = /^(?:libfile|libdir|file|g-p|project|folder|user|account|asset|image|upload|conv|conversation|thread|message)[_-][a-z0-9_-]{5,}$/i;
  const UUID = /^[0-9a-f]{8}-[0-9a-f-]{19,}$/i;
  const origin = location.origin;
  const startedAt = new Date().toISOString();
  const identity = new Map();
  const routes = new Map();
  const stats = { received: 0, evicted: 0, ignoredUnrelated: 0, imageEvents: 0, skippedImages: 0,
    network: 0, networkFailures: 0, extension: 0, dom: 0, favorites: 0, thumbnail: 0 };
  const events = [];
  const milestones = [];
  const steps = [];
  const subscriptions = [];
  const listeners = [];
  function listen(target, type, handler, options) {
    subscriptions.push({ target, type, handler, options });
    if (running) target.addEventListener(type, handler, options);
  }
  let running = false;
  let stage = 'overview';
  let sequence = 0;
  let aliasCounter = 0;
  let snapshotTimer = 0;
  let scrollTimer = 0;
  let lastSnapshot = '';
  const scope = 'wide'; // Full backend timing/path/status; only known file APIs may expose redacted JSON.
  let performanceObserver = null;
  let mutationObserver = null;

  function alias(value, kind = 'id') {
    if (value === null || value === undefined || value === '') return null;
    const raw = String(value);
    if (!identity.has(raw)) {
      const prefix = /^libfile[_-]/i.test(raw) ? 'libfile' : /^libdir[_-]/i.test(raw) ? 'libdir'
        : /^file[_-]/i.test(raw) ? 'file' : /^g-p[_-]/i.test(raw) ? 'project'
        : /^cursor/i.test(kind) ? 'cursor' : kind;
      identity.set(raw, `${prefix}#${String(++aliasCounter).padStart(4, '0')}`);
    }
    return identity.get(raw);
  }
  function safeFile(value) {
    const x = String(value || '');
    const ext = x.match(/\.([a-z0-9]{1,10})$/i);
    return `[name]${ext ? '.' + ext[1].toLowerCase() : ''}`;
  }
  function safeUrl(value) {
    if (!value || typeof value !== 'string') return { present: false };
    try {
      const u = new URL(value, origin);
      if (u.protocol === 'data:') return { present: true, kind: 'data', mime: /^data:image\//i.test(value) ? 'image' : 'other' };
      if (u.protocol === 'blob:') return { present: true, kind: 'blob' };
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return { present: true, kind: 'other' };
      const internal = u.origin === origin;
      const path = internal ? safePath(u.href).split('?')[0] : '[external-host-redacted]';
      return { present: true, kind: internal ? 'same-origin' : 'external', path,
        query: u.search ? 'present-redacted' : 'absent',
        likelySigned: /(?:sig|signature|token|expires|ts|cd|cid)=/i.test(u.search),
        imageLike: /\.(?:png|jpe?g|webp|gif|avif)(?:$|\?)/i.test(u.pathname) || /thumbnail|image|preview/i.test(u.pathname) };
    } catch { return { present: true, kind: 'invalid' }; }
  }
  function safePath(value) {
    try {
      const u = new URL(String(value), origin);
      if (u.origin !== origin) return '[external-url]';
      const pathname = u.pathname.split('/').map((segment) => {
        if (!segment) return '';
        const text = decodeURIComponent(segment);
        if (KNOWN_STATIC.has(text.toLowerCase())) return text.toLowerCase();
        if (ALIAS_LIKE.test(text) || UUID.test(text)) return alias(text, 'id');
        if (/\.[a-z0-9]{2,10}$/i.test(text)) return safeFile(text);
        return alias(text, 'path');
      }).join('/');
      const allowed = new URLSearchParams();
      for (const [key, val] of u.searchParams) {
        if (SENSITIVE_KEY.test(key)) continue;
        if (/^(?:cursor|next_cursor|previous_cursor|directory_id|folder_id|parent_directory_id)$/i.test(key)) allowed.set(key, alias(val, 'cursor'));
        else if (/^(?:limit|offset|page|page_size|include_files|include_hidden_files|include_saved_entities|include_sites|include_folder_counts|hydrate_folder_thumbnails|trashed_only|source|tab|sort|order)$/i.test(key)) allowed.set(key, sanitize(val, key));
        else allowed.set(alias(key, 'parameter'), '[redacted]');
      }
      return pathname + (allowed.size ? `?${allowed}` : '');
    } catch { return '[invalid-url]'; }
  }
  function classifyError(message) {
    const x = String(message || '').toLowerCase();
    if (/favorite|unstar|starred/.test(x)) return /record.*(?:not found|missing)|no server.side favorite/.test(x) ? 'favorite-record-missing' : 'favorite';
    if (/thumb|preview|image/.test(x)) return 'image-preview';
    if (/timeout|timed out/.test(x)) return 'timeout';
    if (/auth|unauthorized|forbidden|401|403/.test(x)) return 'authorization';
    if (/folder|directory/.test(x)) return 'folder';
    if (/network|fetch/.test(x)) return 'network';
    if (/quota|rate.limit|429/.test(x)) return 'rate-limit';
    return 'other-redacted';
  }
  function isRelevant(url) {
    try {
      const u = new URL(url, origin);
      return u.origin === origin && /^\/backend-api\/(?:files(?:\/|$)|projects(?:\/|$)|gizmos(?:\/|$)|uploads(?:\/|$)|attachments(?:\/|$)|conversation\/[^/]+\/(?:files|attachments|uploads)(?:\/|$))/i.test(u.pathname);
    } catch { return false; }
  }
  function isBackend(url) {
    try { const u = new URL(url, origin); return u.origin === origin && u.pathname.startsWith('/backend-api/'); }
    catch { return false; }
  }
  function sanitize(value, key = '', depth = 0) {
    if (SENSITIVE_KEY.test(key)) return '[redacted]';
    if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
    if (depth > MAX_DEPTH) return '[nested]';
    if (Array.isArray(value)) {
      const cap = /favorites|target_refs|entries|ids|files|items/.test(key) ? 22 : MAX_ITEMS;
      const out = value.slice(0, cap).map((item) => sanitize(item, key === 'items' ? '' : key, depth + 1));
      if (value.length > cap) out.push({ __omitted: value.length - cap });
      return out;
    }
    if (typeof value === 'object') {
      const out = {};
      const rows = Object.entries(value);
      for (const [field, item] of rows.slice(0, MAX_FIELDS)) {
        // Identifiers used as object keys must never escape literally.
        const safeKey = /^[a-z][a-z0-9_]{0,56}$/i.test(field) && !ALIAS_LIKE.test(field) && !UUID.test(field) ? field : alias(field, 'field');
        out[safeKey] = sanitize(item, field, depth + 1);
      }
      if (rows.length > MAX_FIELDS) out.__otherKeys = rows.length - MAX_FIELDS;
      return out;
    }
    if (typeof value !== 'string') return `[${typeof value}]`;
    if (TEXT_KEY.test(key)) return { type: 'redacted-text', length: value.length, category: classifyError(value) };
    if (URL_KEY.test(key) || /^(?:https?:\/\/|blob:|data:)/i.test(value)) return safeUrl(value);
    if (ID_KEY.test(key) || ALIAS_LIKE.test(value) || UUID.test(value)) return alias(value, /cursor/i.test(key) ? 'cursor' : 'id');
    if (NAME_KEY.test(key)) return safeFile(value);
    if (/^(?:extension|ext|file_extension)$/i.test(key)) return /^[a-z0-9]{1,10}$/i.test(value) ? value.toLowerCase() : '[extension]';
    if (/^(?:mime_type|mime|content_type)$/i.test(key)) return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(value) ? value : '[mime]';
    if (/^\d{4}-\d\d-\d\d(?:T[\d:.+-]+Z?)?$/.test(value)) return value;
    if (SAFE_ENUMS.has(value.toLowerCase())) return value.toLowerCase();
    if (/^(?:kind|type|category|state|source|location|provider|availability|operation|role)$/i.test(key)) return `[enum:${value.length}]`;
    if (/^(?:limit|offset|page|page_size|status|retry_after)$/i.test(key) && /^\d{1,8}$/.test(value)) return Number(value);
    return `[text:${value.length}]`;
  }
  function bodyFrom(body, contentType) {
    if (body === null || body === undefined) return null;
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      const fields = [...body.entries()];
      return { kind: 'form', keys: fields.map(([k]) => sanitize(k, 'field')).slice(0, 30), files: fields.filter(([,v]) => typeof File !== 'undefined' && v instanceof File).map(([,v]) => ({ size: v.size, mime: sanitize(v.type, 'mime_type') })).slice(0, 8) };
    }
    if (typeof body !== 'string') return { kind: 'non-json', type: Object.prototype.toString.call(body).slice(8, -1) };
    if (!/json|^\s*[\[{]/i.test(contentType + body.slice(0, 3))) return { kind: 'non-json', bytes: body.length };
    if (body.length > MAX_JSON_BYTES) return { kind: 'oversized', bytes: body.length };
    try { return sanitize(JSON.parse(body)); } catch { return { kind: 'unparseable-json', bytes: body.length }; }
  }
  function payloadSummary(value, endpoint) {
    if (value === null) return null;
    if (typeof value !== 'object') return sanitize(value);
    const isCollection = Array.isArray(value.items);
    const out = sanitize(value);
    if (isCollection) {
      const rows = value.items;
      out.__page = { count: rows.length, cursorPresent: Boolean(value.cursor ?? value.next_cursor),
        images: 0, imagesWithPreview: 0, imagesWithoutPreview: 0, favorites: 0, folders: 0 };
      for (const item of rows) {
        if (!item || typeof item !== 'object') continue;
        const file = item.item && typeof item.item === 'object' ? item.item : item;
        if (item.favorite_id || item.favorite?.favorite_id) out.__page.favorites += 1;
        if (file.kind === 'directory' || file.kind === 'folder') out.__page.folders += 1;
        const image = file.library_file_category === 'image' || file.library_artifact_type === 'image' || String(file.mime_type || '').startsWith('image/') || /\.(?:png|jpe?g|gif|webp|avif)$/i.test(file.file_name || file.name || '');
        if (image) {
          out.__page.images += 1;
          if (file.thumbnail_url || file.thumbnail_preview_url) out.__page.imagesWithPreview += 1;
          else out.__page.imagesWithoutPreview += 1;
        }
      }
      if (/\/favorites(?:\?|$)/.test(endpoint)) {
        // Preserve the precise file-to-favorite association for a complete page.
        out.__favoriteLinks = rows.slice(0, 60).map((r) => ({ file: sanitize(r.target_ref?.library_file_id || r.item?.id || null, 'id'), favorite: sanitize(r.favorite_id || r.favorite?.favorite_id || null, 'id') }));
      }
    }
    if (Array.isArray(value.target_refs)) out.__targetCount = value.target_refs.length;
    return out;
  }
  function push(type, fields, priority = 'normal') {
    if (!running) return;
    const event = { seq: ++sequence, at: new Date().toISOString(), ms: Math.round(performance.now()), stage, type, ...fields };
    let encoded = '';
    try { encoded = JSON.stringify(event); } catch { encoded = ''; }
    if (encoded.length > MAX_BODY_CHARS) {
      event.truncated = { encodedChars: encoded.length };
      if (event.response) event.response = { kind: 'truncated',
        page: event.response.__page || null,
        favoriteLinks: event.response.__favoriteLinks?.slice(0, 60) || null,
        firstItems: Array.isArray(event.response.items) ? event.response.items.slice(0, 3) : null,
        cursor: event.response.cursor ?? null,
        lastCursor: event.response.next_cursor ?? null };
      if (event.request) event.request = { kind: 'truncated',
        targetCount: event.request.__targetCount ?? event.request.target_refs?.length ?? null,
        targetRefs: event.request.target_refs?.slice(0, 6) || null,
        targetRef: event.request.target_ref || null };
    }
    events.push(event);
    stats.received++;
    stats[type] = (stats[type] || 0) + 1;
    if (priority === 'milestone') {
      milestones.push(event);
      if (milestones.length > MAX_MILESTONES) milestones.shift();
    }
    // Ring buffer, never silently stop when later pages are reached.
    if (events.length > MAX_EVENTS) { events.shift(); stats.evicted++; }
  }
  function addStats(endpoint, method, status, durationMs) {
    const key = `${method} ${endpoint.split('?')[0]}`;
    if (!routes.has(key)) routes.set(key, { count: 0, failures: 0, minMs: null, maxMs: null, lastStatus: null });
    const row = routes.get(key); row.count++; row.lastStatus = status;
    if (!status || status >= 400) { row.failures++; stats.networkFailures++; }
    if (Number.isFinite(durationMs)) {
      row.minMs = row.minMs === null ? durationMs : Math.min(row.minMs, durationMs);
      row.maxMs = row.maxMs === null ? durationMs : Math.max(row.maxMs, durationMs);
    }
    if (/\/favorites/.test(endpoint)) stats.favorites++;
    if (/thumbnail|preview|categories=image/i.test(endpoint)) stats.thumbnail++;
  }
  function networkFlow(method, url) {
    let path;
    try { path = new URL(url, origin).pathname; } catch { return 'other'; }
    if (/\/files\/library\/favorites\/status$/.test(path)) return 'favorite-status';
    if (/\/files\/library\/favorites(?:\/|$)/.test(path))
      return method === 'POST' ? 'favorite-add' : method === 'DELETE' ? 'favorite-remove' : 'favorite-refresh';
    if (/\/files\/library\/directories\//.test(path))
      return method === 'DELETE' ? 'folder-delete' : method === 'PATCH' ? 'folder-move' : 'folder-open';
    if (/\/files\/library\/directories$/.test(path)) return 'folder-create';
    if (/thumbnail|preview/i.test(path)) return 'image-preview';
    if (/\/files\/library\/(?:nodes|files)?$/.test(path)) return 'index-start';
    return 'other';
  }
  function safeHeaders(headers) {
    if (!headers || typeof headers.get !== 'function') return {};
    const out = {};
    for (const key of ['content-type', 'content-length', 'retry-after', 'cache-control', 'x-ratelimit-remaining']) {
      const value = headers.get(key);
      if (!value) continue;
      out[key] = key === 'content-type' ? sanitize(value.split(';')[0], 'mime_type')
        : key === 'cache-control' ? (/(?:no-store|no-cache|private|max-age)/i.test(value) ? '[cache-policy-present]' : '[redacted]')
        : /^\d{1,12}$/.test(value) ? Number(value) : '[redacted]';
    }
    return out;
  }
  async function fetchResponse(response, endpoint) {
    const kind = response.headers.get('content-type') || '';
    const length = Number(response.headers.get('content-length') || 0);
    if (!/json/i.test(kind)) return { kind: kind.split(';')[0] || 'no-content', bytes: length || null };
    if (length > MAX_JSON_BYTES) return { kind: 'oversized-json', bytes: length };
    try {
      const raw = await response.clone().text();
      if (raw.length > MAX_JSON_BYTES) return { kind: 'oversized-json', bytes: raw.length };
      return payloadSummary(JSON.parse(raw), endpoint);
    } catch { return { kind: 'unreadable-json' }; }
  }
  function requestInfo(input, init) {
    const request = typeof Request !== 'undefined' && input instanceof Request ? input : null;
    const url = typeof input === 'string' || (typeof URL !== 'undefined' && input instanceof URL) ? String(input) : request?.url;
    const method = String(init?.method || request?.method || 'GET').toUpperCase();
    const header = new Headers(init?.headers || request?.headers || {});
    return { url, method, request, header, body: init?.body };
  }
  let originalFetch = window.fetch;
  function observePromise(info, promise, via, started = performance.now()) {
    const relevant = isRelevant(info.url);
    const metadataOnly = !relevant && scope === 'wide' && isBackend(info.url);
    if (!relevant && !metadataOnly) return;
    const phase = stage;
    const flow = networkFlow(info.method, info.url);
    const initiatedAt = new Date().toISOString();
    const id = alias(`net:${++sequence}`, 'net');
    const endpoint = safePath(info.url);
    const requestTask = async () => {
      let body = info.body;
      if (body == null && info.request && /json/i.test(info.header.get('content-type') || '')) {
        try { body = await info.request.clone().text(); } catch { body = undefined; }
      }
      return bodyFrom(body, info.header.get('content-type') || '');
    };
    const requestPromise = relevant ? requestTask() : Promise.resolve('[body-omitted-outside-file-APIs]');
    Promise.resolve(promise).then(async (response) => {
      // Clone as soon as the promise settles. The extension may consume its
      // original response body in the next microtask; awaiting request
      // inspection first would make diagnostics falsely report unreadable JSON.
      const responsePromise = relevant ? fetchResponse(response, endpoint)
        : Promise.resolve('[body-omitted-outside-file-APIs]');
      const request = await requestPromise;
      const detail = { stage: phase, flow, initiatedAt, via, netId: id, method: info.method, endpoint, status: response.status,
        ok: response.ok, durationMs: Math.round(performance.now() - started),
        request, response: await responsePromise,
        headers: safeHeaders(response.headers) };
      addStats(endpoint, info.method, response.status, detail.durationMs);
      push('network', detail, !response.ok || flow !== 'other' ? 'milestone' : 'normal');
      if (flow !== 'other') scheduleSnapshot('network-' + flow);
    }).catch((e) => {
      const durationMs = Math.round(performance.now() - started);
      addStats(endpoint, info.method, 0, durationMs);
      push('network', { stage: phase, initiatedAt, via, netId: id, method: info.method, endpoint, status: 0,
        flow, error: classifyError(e?.message), durationMs }, 'milestone');
    });
  }
  function wrappedFetch(...args) {
    const info = requestInfo(args[0], args[1]);
    const relevant = isRelevant(info.url) || (scope === 'wide' && isBackend(info.url));
    if (!relevant) { stats.ignoredUnrelated++; return originalFetch.apply(this, args); }
    const started = performance.now();
    let result;
    try { result = originalFetch.apply(this, args); }
    catch (error) {
      const endpoint = safePath(info.url);
      addStats(endpoint, info.method, 0, Math.round(performance.now() - started));
      push('network', { via: 'page-fetch', method: info.method, endpoint, status: 0,
        error: classifyError(error?.message), durationMs: Math.round(performance.now() - started) }, 'milestone');
      throw error;
    }
    observePromise(info, result, 'page-fetch', started);
    return result;
  }
  // Installed by start(), restored by stop().

  let originalOpen = XMLHttpRequest.prototype.open;
  let originalSend = XMLHttpRequest.prototype.send;
  const xhrInfo = new WeakMap();
  function wrappedOpen(method, url, ...rest) {
    xhrInfo.set(this, { method: String(method || 'GET').toUpperCase(), url, started: 0 });
    return originalOpen.call(this, method, url, ...rest);
  }
  function wrappedSend(body) {
    const info = xhrInfo.get(this);
    if (info && (isRelevant(info.url) || (scope === 'wide' && isBackend(info.url)))) {
      const relevant = isRelevant(info.url);
      info.started = performance.now();
      info.phase = stage;
      info.initiatedAt = new Date().toISOString();
      const endpoint = safePath(info.url);
      const request = relevant ? bodyFrom(body, typeof body === 'string' ? 'application/json' : '') : '[body-omitted-outside-file-APIs]';
      this.addEventListener('loadend', () => {
        const type = this.getResponseHeader('content-type') || '';
        let data = { kind: type.split(';')[0] || 'no-content' };
        if (relevant && /json/i.test(type)) {
          try {
            const raw = this.responseType === 'json' ? this.response :
              !this.responseType || this.responseType === 'text' ? JSON.parse(this.responseText) : null;
            data = raw == null ? { kind: 'no-json-body' } : payloadSummary(raw, endpoint);
          } catch { data = { kind: 'unreadable-json' }; }
        }
        if (!relevant) data = '[body-omitted-outside-file-APIs]';
        const durationMs = Math.round(performance.now() - info.started);
        const flow = networkFlow(info.method, info.url);
        addStats(endpoint, info.method, this.status, durationMs);
        push('network', { stage: info.phase, flow, initiatedAt: info.initiatedAt, via: 'xhr', method: info.method, endpoint, status: this.status,
          ok: this.status >= 200 && this.status < 400, durationMs, request, response: data },
          flow !== 'other' || this.status >= 400 ? 'milestone' : 'normal');
        if (flow !== 'other') scheduleSnapshot('xhr-' + flow);
      }, { once: true });
    }
    return originalSend.call(this, body);
  }
  // Installed by start(), restored by stop().

  function isLibraryRoute() { return /^\/library(?:\/|$)/.test(location.pathname) || Boolean(document.getElementById('gptlm-root')); }
  function safeLabel(value) {
    const text = String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
    return SAFE_CONTROL.has(text) ? text : text ? '[private-or-unrecognized-label]' : '';
  }
  function shapeSelector(element) {
    if (!(element instanceof Element)) return '[none]';
    const path = [];
    for (let el = element, depth = 0; el && depth < 5; el = el.parentElement, depth++) {
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role');
      const data = el.getAttribute('data-testid');
      const classes = [...el.classList].filter((x) => /^gptlm-[a-z0-9_-]{1,35}$|^(?:flex|grid|hidden|relative|group|truncate)$/.test(x)).slice(0, 2);
      path.unshift(tag + (role && /^[a-z-]{1,25}$/.test(role) ? `[role=${role}]` : '')
        + (data && /^[a-z0-9_-]{1,60}$/i.test(data) && !/libfile|libdir|file_|g-p-/i.test(data) ? `[data-testid=${data}]` : '')
        + (classes.length ? '.' + classes.join('.') : ''));
    }
    return path.join(' > ');
  }
  function elementState(el) {
    if (!(el instanceof Element)) return null;
    const css = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return { tag: el.tagName.toLowerCase(), selector: shapeSelector(el),
      hiddenAttr: Boolean(el.hidden), ariaHidden: el.getAttribute('aria-hidden'),
      cssDisplay: css.display, cssVisibility: css.visibility, opacity: Number(css.opacity),
      visible: css.display !== 'none' && css.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
      width: Math.round(rect.width), height: Math.round(rect.height) };
  }
  function imageState(img, index) {
    const card = img.closest('[data-item-id]');
    const url = img.getAttribute('src') || img.currentSrc || '';
    const rect = img.getBoundingClientRect();
    return { index, file: card?.dataset.itemId ? alias(card.dataset.itemId, 'libfile') : null,
      inExtension: Boolean(img.closest('#gptlm-root')),
      inGrid: Boolean(img.closest('#gptlm-card-grid,.gptlm-card-grid,[role=grid]')),
      source: safeUrl(url), complete: img.complete, naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight, loading: img.loading || null,
      visible: rect.width > 0 && rect.height > 0,
      top: Math.round(rect.top), width: Math.round(rect.width) };
  }
  function blueprint() {
    const roots = [document.getElementById('gptlm-root'), document.querySelector('main')].filter(Boolean);
    let count = 0;
    const visit = (node, depth) => {
      if (!(node instanceof Element) || count >= MAX_STRUCTURE_NODES || depth > 4) return null;
      if (['script', 'style', 'svg', 'path', 'textarea', 'input', 'noscript'].includes(node.tagName.toLowerCase())) return null;
      const data = node.getAttribute('data-testid');
      const children = [...node.children];
      const out = { tag: node.tagName.toLowerCase(),
        role: node.getAttribute('role')?.slice(0, 25) || null,
        testId: data && /^[a-z0-9_-]{1,60}$/i.test(data) && !/libfile|libdir|file_|g-p-/i.test(data) ? data : null,
        classes: [...node.classList].filter((x) => /^gptlm-[a-z0-9_-]{1,40}$/.test(x)).slice(0, 6),
        hidden: node.hasAttribute('hidden'), children: children.length };
      if (/^(?:img|button|article|table|tbody|tr|section|main)$/i.test(node.tagName) || /gptlm-(?:card|grid|table)/.test(node.className || '')) {
        const computed = getComputedStyle(node);
        out.display = computed.display;
        if (node.tagName === 'IMG') {
          out.complete = node.complete;
          out.naturalWidth = node.naturalWidth;
          out.src = safeUrl(node.getAttribute('src') || '');
        }
      }
      count++;
      if (depth < 4 && count < MAX_STRUCTURE_NODES) {
        out.childrenSample = children.slice(0, depth < 2 ? 10 : 5).map((c) => visit(c, depth + 1)).filter(Boolean);
      }
      return out;
    };
    return { nodesIncluded: () => count, roots: roots.map((root) => visit(root, 0)) };
  }
  function snapshot(reason = 'manual', detailed = false) {
    if (!running) return null;
    const root = document.getElementById('gptlm-root');
    const grid = document.getElementById('gptlm-card-grid');
    const list = document.getElementById('gptlm-table-body') || document.querySelector('#gptlm-root tbody');
    const native = document.querySelector('[data-gptlm-native-content="true"]');
    const main = document.querySelector('main');
    const images = [...document.querySelectorAll('#gptlm-root .gptlm-card img,main [data-library-column="name"] img')];
    const cards = [...document.querySelectorAll('#gptlm-root .gptlm-card')];
    const stars = [...document.querySelectorAll('#gptlm-root [data-star]')];
    const imageBatches = [];
    for (let i = 0; i < cards.length; i += 50) {
      const rows = cards.slice(i, i + 50);
      const relevant = rows.filter((card) => card.querySelector('.gptlm-card-image'));
      const previews = relevant.map((card) => card.querySelector('.gptlm-card-image img'));
      imageBatches.push({ from: i + 1, to: i + rows.length, images: relevant.length,
        imgTags: previews.filter(Boolean).length,
        loaded: previews.filter((img) => img?.complete && img.naturalWidth > 0).length,
        broken: previews.filter((img) => img?.complete && img.naturalWidth === 0).length,
        placeholders: previews.filter((img) => !img).length });
    }
    const viewport = { y: Math.round(window.scrollY), innerHeight: window.innerHeight,
      documentHeight: document.documentElement.scrollHeight,
      rootScrollHeight: root?.scrollHeight || null, rootScrollTop: root?.scrollTop || 0 };
    const result = { why: reason, route: safePath(location.href), extensionPresent: Boolean(root),
      rootMode: root?.dataset.surfaceMode || null, rootView: root?.dataset.view || null,
      libraryView: document.documentElement.dataset.gptlmLibraryMode || null,
      extensionRoot: elementState(root), grid: elementState(grid), list: elementState(list),
      nativeContent: elementState(native),
      counts: { extCards: cards.length, extTableRows: list?.querySelectorAll('tr,[role=row]').length || 0,
        nativeRows: native?.querySelectorAll('[role=row],tr').length || 0,
        imageElements: images.length, loadedImages: images.filter((x) => x.complete && x.naturalWidth > 0).length,
        failedImages: images.filter((x) => x.complete && x.naturalWidth === 0).length,
        missingSources: images.filter((x) => !x.getAttribute('src')).length,
        stars: stars.length, selectedStars: stars.filter((x) => x.getAttribute('aria-pressed') === 'true').length,
        pendingStars: stars.filter((x) => x.disabled).length },
      imageBatches: imageBatches.slice(0, 30),
      lastImageBatches: imageBatches.length > 30 ? imageBatches.slice(-5) : null,
      firstCard: cards[0]?.dataset.itemId ? alias(cards[0].dataset.itemId, 'libfile') : null,
      lastCard: cards.at(-1)?.dataset.itemId ? alias(cards.at(-1).dataset.itemId, 'libfile') : null,
      viewport,
      images: images.slice(0, 8).concat(images.length > 8 ? images.slice(-8) : []).map((img, i) => imageState(img, i)),
      tabs: [...(main?.querySelectorAll('[role="tab"]') || [])].slice(0, 10).map((el) => ({ label: safeLabel(el.getAttribute('aria-label') || el.textContent), selected: el.getAttribute('aria-selected') })),
      dialogs: [...document.querySelectorAll('[role="dialog"]')].slice(0, 6).map((el) => elementState(el)) };
    if (detailed) {
      const tree = blueprint();
      result.domBlueprint = { roots: tree.roots, nodesIncluded: tree.nodesIncluded() };
    }
    const fingerprint = JSON.stringify({ mode: result.rootMode, view: result.rootView, counts: result.counts,
      grid: result.grid?.visible, list: result.list?.visible, native: result.nativeContent?.visible,
      last: result.lastCard, y: Math.floor(result.viewport.y / 800), dialogs: result.dialogs.length });
    if (reason !== 'mutation' || fingerprint !== lastSnapshot) {
      lastSnapshot = fingerprint;
      push('dom', result, detailed ? 'milestone' : 'normal');
    }
    return result;
  }
  function scheduleSnapshot(why = 'mutation') {
    if (snapshotTimer) return;
    snapshotTimer = setTimeout(() => { snapshotTimer = 0; snapshot(why); }, 650);
  }
  function onUI(event) {
    if (!isLibraryRoute()) return;
    const element = event.target instanceof Element ? event.target : null;
    if (!element) return;
    const control = element.closest('button,[role="menuitem"],[role="tab"],[role="checkbox"],input,select,[draggable],a') || element;
    const label = safeLabel(control.getAttribute('aria-label') || control.getAttribute('title') || control.textContent?.slice(0, 90));
    const row = control.closest('[data-item-id],[data-page-table-selection-id]');
    const itemId = row?.getAttribute('data-item-id') || row?.getAttribute('data-page-table-selection-id') || null;
    const detail = { action: event.type, label,
      control: control.matches('[data-star]') ? 'favorite-toggle' : control.matches('[data-native-actions]') ? 'item-actions' : 'other',
      element: shapeSelector(control),
      file: itemId ? alias(itemId, 'libfile') : null,
      checked: control.type === 'checkbox' ? Boolean(control.checked) : null };
    if (event.type === 'drop' || event.type === 'dragstart') {
      detail.fileCount = event.dataTransfer?.files?.length || 0;
      detail.mimes = [...(event.dataTransfer?.files || [])].slice(0, 5).map((f) => sanitize(f.type, 'mime_type'));
    }
    if (control instanceof HTMLInputElement && control.type === 'file') {
      detail.fileCount = control.files?.length || 0;
      detail.mimes = [...(control.files || [])].slice(0, 5).map((f) => sanitize(f.type, 'mime_type'));
    }
    if (event.type === 'click' || event.type === 'change') {
      const pressed = control.getAttribute('aria-pressed');
      if (detail.control === 'favorite-toggle' || /^(?:favorite|unfavorite|star|unstar|add to favorites|remove from favorites)$/.test(label)) {
        const remove = /remove|unfavorite|unstar/.test(label) || pressed === 'true' || control.dataset.star === 'true';
        autoStage(remove ? 'favorite-remove' : 'favorite-add', 'ui', { file: detail.file });
      } else if (control.id === 'gptlm-grid' || label === 'grid') autoStage('grid-first', 'ui');
      else if (control.id === 'gptlm-list' || label === 'list') autoStage('list', 'ui');
      else if (/^delete folder$/.test(label)) autoStage('folder-delete', 'ui');
      else if (control.id === 'gptlm-folder-create' || /^new folder$|^create folder$/.test(label)) autoStage('folder-create', 'ui');
      else if (control.id === 'gptlm-folder-refresh' || /^refresh folders$/.test(label)) autoStage('folder-open', 'ui');
      else if (/^(?:search)$/.test(label)) autoStage('search', 'ui');
      else if (/^(?:upload|add files)$/.test(label)) autoStage('upload', 'ui');
      else if (control.closest('[data-item-id]')?.matches('[data-kind="directory"],[data-type="folder"]')) autoStage('folder-open', 'ui');
    }
    push('ui', detail);
    scheduleSnapshot('ui');
  }
  for (const type of ['click', 'change', 'dragstart', 'drop', 'contextmenu']) listen(document, type, onUI, true);
  function onImage(event) {
    const target = event.target;
    if (!(target instanceof HTMLImageElement) || !isLibraryRoute()) return;
    if (!target.closest('#gptlm-root,main')) return;
    ++stats.imageEvents;
    if (event.type !== 'error' && stats.imageEvents > MAX_IMAGE_EVENTS) { stats.skippedImages++; return; }
    push('image', { action: event.type, ...imageState(target, -1) }, event.type === 'error' ? 'milestone' : 'normal');
    if (event.type === 'error') { autoStage('image-preview', 'image-error'); scheduleSnapshot('image-error'); }
  }
  for (const type of ['load', 'error']) listen(document, type, onImage, true);
  function onScroll() {
    if (!isLibraryRoute() || scrollTimer) return;
    scrollTimer = setTimeout(() => {
      scrollTimer = 0;
      const root = document.getElementById('gptlm-root');
      const grid = document.getElementById('gptlm-card-grid');
      if (root?.dataset.view === 'grid' || (grid && getComputedStyle(grid).display !== 'none')) {
        autoStage(grid?.querySelectorAll('.gptlm-card').length > 50 ? 'grid-later' : 'grid-scroll', 'scroll');
      }
      snapshot('scroll');
    }, 350);
  }
  for (const target of [window, document]) listen(target, 'scroll', onScroll, true);
  function onMessage(event) {
    if (event.source !== window || event.origin !== origin) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || typeof data.type !== 'string' || !/^gptlm:/.test(data.type)) return;
    stats.extension++;
    const type = data.type.slice(0, 70);
    const payload = sanitize(data.payload || {});
    if (data.payload && typeof data.payload.error === 'string') payload.errorCategory = classifyError(data.payload.error);
    push('extension', { messageType: type, payload }, /favorite|thumbnail|image-preview|error|index-complete/.test(type) ? 'milestone' : 'normal');
    if (/index-complete/.test(type)) autoStage('index-complete', 'extension');
    else if (/favorite/.test(type)) autoStage(/remove|delete|unstar/i.test(type) ? 'favorite-remove' : 'favorite-refresh', 'extension');
    else if (/image-preview|thumbnail/.test(type)) scheduleSnapshot('extension-thumbnail');
  }
  listen(window, 'message', onMessage);

  function onRuntimeError(event) {
    if (event.target instanceof HTMLImageElement) return;
    push('runtime-error', { filename: event.filename ? safePath(event.filename) : '[unknown]',
      line: Number(event.lineno || 0), column: Number(event.colno || 0), category: classifyError(event.message),
      name: event.error?.name && /^[a-z]+error$/i.test(event.error.name) ? event.error.name : '[redacted]' }, 'milestone');
  }
  listen(window, 'error', onRuntimeError);
  function onRejection(event) {
    push('runtime-error', { category: classifyError(event.reason?.message || event.reason), name: 'unhandledrejection' }, 'milestone');
  }
  listen(window, 'unhandledrejection', onRejection);
  function onNavigation() { push('navigation', { route: safePath(location.href) }); scheduleSnapshot('navigation'); }
  for (const type of ['popstate', 'hashchange']) listen(window, type, onNavigation);
  let oldPushState = history.pushState;
  let oldReplaceState = history.replaceState;
  function historyPush(...args) { const result = oldPushState.apply(this, args); onNavigation(); return result; }
  function historyReplace(...args) { const result = oldReplaceState.apply(this, args); onNavigation(); return result; }
  // Installed by start(), restored by stop().

  function installMutationObserver() {
    if (typeof MutationObserver === 'undefined') return;
    mutationObserver = new MutationObserver(() => {
      if (running && isLibraryRoute()) scheduleSnapshot('mutation');
    });
    mutationObserver.observe(document.documentElement, { childList: true, subtree: true,
      attributes: true, attributeFilter: ['src', 'hidden', 'data-view', 'data-gptlm-native-hidden', 'data-gptlm-library-mode'] });
  }
  function recordResource(entry) {
    if (!running || !entry?.name || !isLibraryRoute()) return;
    let u;
    try { u = new URL(entry.name, origin); } catch { return; }
    const isImage = /\.(?:png|jpe?g|webp|gif|avif)$|thumbnail|preview|image/i.test(u.pathname);
    if (!isRelevant(u.href) && !isImage) return;
    const classification = isRelevant(u.href) ? 'api-or-library' : 'image';
    push('resource', { kind: classification, endpoint: safePath(u.href),
      initiator: /^[a-z]{1,16}$/.test(entry.initiatorType || '') ? entry.initiatorType : '[unknown]',
      durationMs: Math.round(entry.duration), transferSize: entry.transferSize ?? null,
      encodedBodySize: entry.encodedBodySize ?? null, decodedBodySize: entry.decodedBodySize ?? null,
      responseStatus: entry.responseStatus || null });
  }
  function installPerformanceObserver() {
    try {
      if (typeof PerformanceObserver === 'undefined') return;
      performanceObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) recordResource(entry);
      });
      performanceObserver.observe({ type: 'resource', buffered: false });
    } catch { performanceObserver = null; }
  }
  function summary() {
    const grouped = [...routes.entries()].slice(-MAX_SUMMARY_ENDPOINTS).map(([endpoint, data]) => ({ endpoint, ...data }));
    const recent = events.slice(-80);
    const favorites = events.filter((r) => r.type === 'network' && /\/favorites(?:\?|\/|$)/.test(r.endpoint || ''));
    const bridgeRequests = events.filter((r) => r.type === 'network' && r.via === 'extension-fetch');
    const favoriteErrors = events.filter((r) => r.type === 'extension' && r.messageType === 'gptlm:favorite-error');
    const latestDom = [...events].reverse().find((r) => r.type === 'dom');
    const imageBatches = latestDom?.imageBatches || [];
    const laterImages = imageBatches.slice(1).reduce((sum, r) => sum + r.images, 0);
    const laterPlaceholders = imageBatches.slice(1).reduce((sum, r) => sum + r.placeholders, 0);
    const signals = [];
    if (favoriteErrors.length) signals.push({ kind: 'favorite-operation-error', count: favoriteErrors.length,
      meaning: 'Check corresponding extension messages and network writes; this alone does not establish the cause.' });
    if (!bridgeRequests.length) signals.push({ kind: 'extension-bridge-not-seen',
      meaning: 'May indicate no extension-owned request occurred, an older extension build, or the recorder started too late.' });
    if (laterImages && laterPlaceholders) signals.push({ kind: 'later-grid-image-placeholders',
      count: laterPlaceholders, imageCards: laterImages,
      meaning: 'Later rendered image cards lack img tags; compare listing previews and image-preview-page messages.' });
    if (latestDom?.rootView === 'grid' && latestDom?.nativeContent?.visible)
      signals.push({ kind: 'native-content-visible-under-grid',
        meaning: 'The native Library area remains visible alongside the extension Grid.' });
    return { version: VERSION, running, stage, scope, startedAt,
      eventsRetained: events.length, milestonesRetained: milestones.length,
      stepsRetained: steps.length, stats: { ...stats },
      endpoints: grouped,
      lastFavoriteEvents: recent.filter((r) => (r.type === 'network' && /favorites/.test(r.endpoint || '')) || (r.type === 'extension' && /favorite/.test(r.messageType || ''))).map((r) => ({ at: r.at, type: r.type, action: r.messageType || `${r.method} ${r.endpoint}`, status: r.status || null })),
      latestDom: latestDom?.counts || null,
      favoriteFlowCounts: { creates: favorites.filter((r) => r.method === 'POST' && /\/favorites(?:\?|$)/.test(r.endpoint)).length,
        deletes: favorites.filter((r) => r.method === 'DELETE').length,
        favoriteErrors: favoriteErrors.length },
      extensionRequestCount: bridgeRequests.length,
      signals,
      privacy: 'Identifiers aliased per session; names, text, signed URLs, credentials and raw HTML omitted. Review export before sharing.' };
  }
  function autoStage(name, why, detail = {}) {
    if (!running || !STAGES.has(name) || (stage === name && why !== 'start')) return;
    stage = name;
    steps.push({ at: new Date().toISOString(), label: stage, why, sequence: sequence + 1 });
    if (steps.length > MAX_MILESTONES) steps.shift();
    push('stage', { label: stage, why, ...detail }, 'milestone');
    scheduleSnapshot('stage-' + name);
  }
  function capturePerformance() {
    const resources = performance.getEntriesByType('resource').filter((r) => {
      try { return isRelevant(r.name) || (/image|thumbnail|preview/i.test(new URL(r.name, origin).pathname) && isLibraryRoute()); }
      catch { return false; }
    });
    push('performance-sample', { total: resources.length,
      sample: resources.slice(-50).map((r) => ({ endpoint: safePath(r.name), type: r.initiatorType,
        durationMs: Math.round(r.duration), transferSize: r.transferSize, responseStatus: r.responseStatus || null })) }, 'milestone');
  }
  function exportJson() {
    if (running) { snapshot('export', true); capturePerformance(); }
    const payload = { version: VERSION, startedAt, exportedAt: new Date().toISOString(),
      summary: summary(), steps, milestones, records: events,
      limitations: [
        'Page console cannot read the isolated content-script memory, Chrome extension storage, or HTTP-only cookies.',
        'Run the recorder before reproducing the bug. Browser requests started before installation cannot be reconstructed.',
        'Image element load events indicate image success/failure; network response bodies for browser-initiated images are not accessible.',
        'Network request and response bodies are redacted and sample capped. This capture is not a raw HAR or raw HTML archive.',
        'After a full page reload, run this script again and export a separate file.'
      ] };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gptlm-deep-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    console.info('GPTLM deep diagnostics exported. Review the JSON before sharing. No data was transmitted.');
    return { bytes: blob.size, events: events.length, milestones: milestones.length };
  }
  function start() {
    if (running) { console.info('GPTLM diagnostic already recording.'); return { running, events: events.length }; }
    running = true;
    // Reacquire the site's current entrypoints after a pause; never replay requests.
    originalFetch = window.fetch;
    originalOpen = XMLHttpRequest.prototype.open;
    originalSend = XMLHttpRequest.prototype.send;
    oldPushState = history.pushState;
    oldReplaceState = history.replaceState;
    if (typeof originalFetch === 'function') window.fetch = wrappedFetch;
    XMLHttpRequest.prototype.open = wrappedOpen;
    XMLHttpRequest.prototype.send = wrappedSend;
    history.pushState = historyPush;
    history.replaceState = historyReplace;
    for (const { target, type, handler, options } of subscriptions) {
      target.addEventListener(type, handler, options);
      listeners.push(() => target.removeEventListener(type, handler, options));
    }
    installMutationObserver();
    installPerformanceObserver();
    autoStage('overview', 'start');
    snapshot('start', true);
    capturePerformance();
    console.info('GPTLM diagnostic recording. No markers needed. Commands: __GPTLM_CAPTURE__.start(), .stop(), .export().');
    return { running, events: events.length };
  }
  function stop() {
    if (!running) return { running, events: events.length };
    snapshot('stop', true);
    capturePerformance();
    push('stop', { events: events.length }, 'milestone');
    running = false;
    for (const remove of listeners.splice(0)) remove();
    mutationObserver?.disconnect(); mutationObserver = null;
    performanceObserver?.disconnect(); performanceObserver = null;
    clearTimeout(snapshotTimer); clearTimeout(scrollTimer);
    snapshotTimer = 0; scrollTimer = 0;
    if (window.fetch === wrappedFetch) window.fetch = originalFetch;
    if (XMLHttpRequest.prototype.open === wrappedOpen) XMLHttpRequest.prototype.open = originalOpen;
    if (XMLHttpRequest.prototype.send === wrappedSend) XMLHttpRequest.prototype.send = originalSend;
    if (history.pushState === historyPush) history.pushState = oldPushState;
    if (history.replaceState === historyReplace) history.replaceState = oldReplaceState;
    console.info('GPTLM diagnostic paused. Capture retained; .start() resumes; .export() downloads.');
    return { running, events: events.length };
  }
  const controller = {
    get running() { return running; },
    start, stop, export: exportJson
  };
  // Used privately by GPT Space Manager's pre-captured fetch bridge.
  Object.defineProperty(controller, 'observeExtensionFetch', { value(input, init, responsePromise) {
    if (running) observePromise(requestInfo(input, init), responsePromise, 'extension-fetch');
  } });
  Object.defineProperty(window, KEY, { configurable: true, value: controller });
  start();
})();
