"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REPORT_ENDPOINT = void 0;
exports.diagnosticShape = diagnosticShape;
exports.diagnosticDetails = diagnosticDetails;
exports.isDiagnosticEvent = isDiagnosticEvent;
exports.evidencePriority = evidencePriority;
exports.trimDiagnosticEvents = trimDiagnosticEvents;
exports.diagnosticStepLabel = diagnosticStepLabel;
exports.createDiagnostics = createDiagnostics;
exports.diagnosticIssueDraft = diagnosticIssueDraft;
exports.REPORT_ENDPOINT = 'https://gptlm-stripe-relay.vercel.app/api/diagnostics';
const SAFE_ACTIONS = new Set('all suggested pages slides sheets images sites favorites uploaded generated zips pdfs documents spreadsheets presentations archives code audio video other list grid root folder global yes no library project'.split(' '));
const SAFE_CONTROLS = new Set('gptlm-index gptlm-show-folders gptlm-folder gptlm-search gptlm-search-clear gptlm-delete gptlm-select-all gptlm-select-page gptlm-confirm-delete gptlm-grid gptlm-list gptlm-move-selected gptlm-new gptlm-create-folder gptlm-folder-create gptlm-clear-index gptlm-save-settings gptlm-tree-toggle gptlm-select-file gptlm-select-folder gptlm-open-file gptlm-item-row'.split(' '));
const SAFE_EVENTS = new Set('index index-progress index-complete index-error index-cancelled index-retry load-folder folder-page folder-loaded folder-error cancel-folder-crawl delete delete-stream delete-progress delete-complete delete-error project-delete source source-page source-complete source-error move-files folder-create folder-update folder-delete folder-created folder-updated folder-deleted auth-ready auth-status diagnostic-context native-search cache-batch get-state save-folder-scan finalize-index invalidate-folder-scans delete-cache update-index-stats clear-index'.split(' '));
const SHAPE_FIELDS = new Set('id file_id library_file_id parent_directory_id directory_id root_directory_id root_id name filename file_name title type kind node_type object items home_items nodes data results files directories children next_cursor cursor has_more has_next_page limit page total count success error errors code status message detail details event progress state target_ref target_refs favorite favorite_id availability source categories include_files include_hidden_files include_uploaded_files include_imagegen_files ranking soft_delete current_version current_version_number file_size_bytes size mime_type content_type is_root updated_at created_at record_creation_time file_upload_time file_processed_time library_artifact_type access_kind gizmo_id project_id is_project metadata node file item response result'.split(' '));
const SHAPE_TYPES = new Set(['o', 'a', 's', 'n', 'b', 'null', '?']);
function diagnosticShape(value) {
    const tokens = new Set();
    let visits = 0;
    function walk(v, path, depth) {
        if (depth > 4 || tokens.size >= 32 || ++visits > 160)
            return;
        const type = v === null ? 'null' : Array.isArray(v) ? 'a' : typeof v === 'object' ? 'o' : typeof v === 'string' ? 's' : typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : '?';
        tokens.add(`${path || '$'}:${type}`);
        if (Array.isArray(v)) {
            for (const item of v.slice(0, 3))
                walk(item, `${path || '$'}[]`, depth + 1);
        }
        else if (type === 'o' && v) {
            let unknown = false;
            for (const key of Object.keys(v).slice(0, 80).sort()) {
                if (SHAPE_FIELDS.has(key))
                    walk(v[key], `${path || '$'}.${key}`, depth + 1);
                else
                    unknown = true;
            }
            if (unknown && tokens.size < 32)
                tokens.add(`${path || '$'}.?:?`);
        }
    }
    walk(value, '$', 0);
    return [...tokens].sort().reduce((out, t) => out.length + t.length + 1 <= 600 ? out + (out ? ' ' : '') + t : out, '');
}
function safeShape(value) {
    if (typeof value !== 'string' || value.length > 600)
        return;
    const tokens = value.split(' ');
    if (tokens.length > 32)
        return;
    if (!tokens.every(token => { const [path, type, ...extra] = token.split(':'); if (extra.length || !SHAPE_TYPES.has(type) || !/^\$(?:\[\]|\.(?:[a-z_]+|\?))*$/.test(path))
        return false; return path.replace(/\[\]/g, '').split('.').slice(1).every(key => key === '?' || SHAPE_FIELDS.has(key)); }))
        return;
    return value;
}
const SAFE_ROUTES = new Set('nodes library directories move delete_stream favorites favorites-status project-files download other'.split(' '));
const SAFE_NUMBERS = ['page', 'pages', 'processed', 'total', 'deleted', 'absent', 'failed', 'httpStatus', 'status', 'attempt', 'attempts', 'maxAttempts', 'count', 'durationMs', 'delayMs', 'cached', 'eligible', 'folders', 'scans', 'selected', 'visible', 'dropped', 'rows', 'bytes', 'metadataMissing', 'requestIdNumber', 'responseCount', 'progress', 'limit', 'repeatCount', 'lastMs'];
const SAFE_ENUMS = { state: new Set('starting working moving finalizing deleted retrying failed absent complete'.split(' ')), source: SAFE_ACTIONS, section: SAFE_ACTIONS, view: SAFE_ACTIONS, scope: SAFE_ACTIONS, mode: new Set(['library', 'project', 'full', 'quick']), method: new Set(['GET', 'POST', 'PATCH', 'DELETE', 'PUT']), route: SAFE_ROUTES, owner: new Set(['native', 'manager']), control: SAFE_CONTROLS, action: SAFE_ACTIONS, outcome: new Set(['ok', 'failed', 'absent', 'deleted', 'error']), kind: new Set(['file', 'folder', 'artifact', 'native']), ranking: new Set(['suggested', 'all', 'recent']), capture: new Set(['json', 'stream', 'empty', 'unsupported', 'too-large', 'busy', 'unavailable', 'parse-error', 'cancelled']), streamEvent: new Set(['file.deletion.completed', 'file.deletion.soft_delete.completed', 'file.deletion.soft_delete.started', 'other']), reason: new Set(['library-context-missing', 'invalid-library-id', 'metadata-unverified', 'no-selection', 'account-changed', 'cancelled', 'unexpected']) };
const SAFE_FLAGS = ['ready', 'projectReady', 'comprehensive', 'pruneSafe', 'cancelled', 'authExpired', 'aborted', 'ok', 'showFolders', 'queryActive', 'metadataComplete', 'parentKnown', 'fileIdPresent', 'hasBaseline', 'hasNodesContext', 'hasPostContext', 'hasRecoveryContext', 'cursorPresent', 'hasMore', 'queryCursor', 'queryDirectory', 'softDelete', 'fileNamePresent', 'includeUploaded', 'includeGenerated', 'includeFiles', 'includeHidden'];
function diagnosticDetails(input) {
    const result = {};
    for (const key of SAFE_NUMBERS)
        if (typeof input?.[key] === 'number' && Number.isFinite(input[key]) && input[key] >= 0)
            result[key] = Math.min(1e12, Math.round(input[key]));
    for (const key of SAFE_FLAGS)
        if (typeof input?.[key] === 'boolean')
            result[key] = input[key];
    for (const [key, values] of Object.entries(SAFE_ENUMS))
        if (values.has(input?.[key]))
            result[key] = input[key];
    for (const key of ['queryShape', 'requestShape', 'responseShape']) {
        const shape = safeShape(input?.[key]);
        if (shape)
            result[key] = shape;
    }
    return result;
}
function isDiagnosticEvent(type) {
    return typeof type === 'string' && (['step', 'snapshot', 'network', 'network-detail'].includes(type) || /^(in|out|bg):/.test(type) && SAFE_EVENTS.has(type.replace(/^(in|out|bg):/, '')));
}
function evidencePriority(row) {
    const type = String(row[1]), data = row[2];
    if (type === 'in:delete-complete' || type === 'in:diagnostic-context')
        return 6;
    if (type.endsWith('-error') || data?.reason)
        return 5;
    if (type === 'network-detail')
        return data?.route === 'delete_stream' || data?.method !== 'GET' || Number(data?.httpStatus) >= 400 ? 5 : data?.capture === 'json' ? 4 : 2;
    if (type === 'network')
        return 4;
    if (data?.streamEvent === 'file.deletion.completed')
        return 5;
    if (type === 'out:delete' || type === 'in:delete-progress' || type.endsWith('-complete'))
        return 4;
    if (type === 'in:folder-page' || type === 'in:index-progress' || type === 'in:delete-stream')
        return 0;
    return 2;
}
function trimDiagnosticEvents(events) {
    if (!events.length)
        return false;
    let index = 0;
    for (let i = 1; i < events.length; i++)
        if (evidencePriority(events[i]) < evidencePriority(events[index]))
            index = i;
    if (index === 0 && events.length > 20 && evidencePriority(events[20]) === evidencePriority(events[0]))
        index = 20;
    events.splice(index, 1);
    return true;
}
function diagnosticStepLabel(row) {
    const d = row[2];
    const labels = { 'gptlm-open-file': 'Open file preview', 'gptlm-tree-toggle': 'Toggle folder', 'gptlm-select-file': 'Select or deselect file', 'gptlm-select-folder': 'Select or deselect folder', 'gptlm-delete': 'Open deletion review', 'gptlm-confirm-delete': 'Confirm deletion', 'gptlm-show-folders': 'Toggle folder visibility', 'gptlm-select-all': 'Select all', 'gptlm-index': 'Refresh files', 'gptlm-grid': 'Switch to grid', 'gptlm-list': 'Switch to list', 'gptlm-folder': 'Change folder', 'gptlm-search': 'Search files', 'gptlm-search-clear': 'Clear search', 'gptlm-select-page': 'Select page', 'gptlm-move-selected': 'Move selected files', 'gptlm-new': 'Open creation menu', 'gptlm-create-folder': 'Create folder' };
    return row[1] === 'snapshot' ? 'Inventory state' : labels[String(d?.control)] || (d?.action ? `Choose ${d.action}` : 'Manager interaction');
}
function createDiagnostics(version, snapshot) {
    let started = 0, stopped = 0, running = false, dropped = 0;
    let steps = [], events = [], network = {};
    const shapes = new Set();
    const record = (type, input = {}) => {
        if (!running)
            return;
        const data = diagnosticDetails(input);
        const entry = [Date.now() - started, type, data];
        if (type === 'network-detail') {
            const { requestIdNumber, durationMs, ...structural } = data;
            const key = JSON.stringify(structural);
            if (shapes.has(key))
                return;
            if (shapes.size >= 150 && evidencePriority(entry) < 5) {
                dropped++;
                return;
            }
            if (shapes.size < 300)
                shapes.add(key);
        }
        if (type === 'network') {
            const key = [data.owner, data.route, data.method, data.httpStatus].join(':');
            network[key] = (network[key] || 0) + 1;
            if (Number(data.httpStatus) >= 400 || data.httpStatus === 0) {
                events.push(entry);
                if (events.length > 100) {
                    trimDiagnosticEvents(events);
                    dropped++;
                }
            }
            return;
        }
        const list = type === 'step' || type === 'snapshot' ? steps : events;
        if (!isDiagnosticEvent(type))
            return;
        if (list === events && evidencePriority(entry) === 0 && type !== "in:delete-stream") {
            const existing = [...events].reverse().find(row => row[1] === type && JSON.stringify(Object.fromEntries(Object.entries(row[2]).filter(([key]) => key !== "repeatCount" && key !== "lastMs"))) === JSON.stringify(data));
            if (existing) {
                existing[2].repeatCount = (existing[2].repeatCount || 1) + 1;
                existing[2].lastMs = entry[0];
                return;
            }
        }
        list.push(entry);
        if (list.length > 100) {
            if (list === steps)
                list.splice(20, 1);
            else
                trimDiagnosticEvents(list);
            dropped++;
        }
    };
    return {
        get running() { return running; }, get available() { return started !== 0; },
        start() { started = Date.now(); stopped = 0; running = true; dropped = 0; steps = []; events = []; network = {}; shapes.clear(); record('snapshot', snapshot()); },
        stop() { if (running) {
            record('snapshot', snapshot());
            running = false;
            stopped = Date.now();
        } },
        record,
        click(target, current) {
            if (!running || !target)
                return;
            const el = target.closest('button,input,select,[data-item-id]');
            if (!el)
                return;
            const ds = el.dataset;
            const action = ds.filter || ds.source || ds.spaceSection;
            const control = SAFE_CONTROLS.has(el.id) ? el.id :
                el.matches('[data-tree-toggle]') ? 'gptlm-tree-toggle' :
                    el.matches('[data-select-file]') ? 'gptlm-select-file' :
                        el.matches('[data-select-folder]') ? 'gptlm-select-folder' :
                            el.matches('[data-open-file]') ? 'gptlm-open-file' :
                                el.matches('[data-item-id]') ? 'gptlm-item-row' : undefined;
            if (control || SAFE_ACTIONS.has(action || "") || el.matches('[data-star-id]'))
                record('step', { ...current, control, action });
        },
        report() { return { schema: 1, version: /^\d+\.\d+\.\d+$/.test(version) ? version : 'unknown', durationMs: started ? Math.max(0, (stopped || Date.now()) - started) : 0, dropped, steps: [...steps], events: [...events], network: { ...network } }; },
    };
}
function diagnosticIssueDraft(report) {
    const steps = [...report.steps], events = [...report.events];
    const compactStep = (row, index) => {
        if (index === 0 || index === steps.length - 1 || row[1] !== "step")
            return row;
        const previous = steps[index - 1]?.[2];
        const details = row[2];
        return [row[0], row[1], Object.fromEntries(Object.entries(details).filter(([key, value]) => key === "control" || key === "action" || previous?.[key] !== value))];
    };
    const network = Object.entries(report.network).sort(([a], [b]) => Number(/:(?:0|[45]\d\d)$/.test(b)) - Number(/:(?:0|[45]\d\d)$/.test(a)));
    const render = () => {
        const body = [
            'Public GitHub issue. Review before submitting; do not add personal information.',
            '## What happened?\n\n## Expected behavior\n',
            `## Recorded reproduction steps\nExtension: ${report.version} · Duration: ${report.durationMs} ms`,
            'Intermediate steps omit unchanged state fields.',
            `Steps: ${steps.length}/${report.steps.length}; events: ${events.length}/${report.events.length}; request groups: ${network.length}/${Object.keys(report.network).length}; recorder omissions: ${report.dropped}.`,
            ...steps.map((row, i) => `- ${row[0]} ms — ${diagnosticStepLabel(row)}: ` + JSON.stringify(compactStep(row, i)[2])),
            '## Network results\n' + network.map(([key, n]) => `- ${key}: ${n}`).join('\n'),
            '## Network evidence (redacted field types: o=object, a=array, s=string, n=number, b=boolean)\n' + (events.filter(row => row[1] === 'network-detail').map(row => '- ' + JSON.stringify(row)).join('\n') || 'No retained structural samples.'),
            '## Operation timeline\n' + events.filter(row => row[1] !== 'network-detail').map(row => '- ' + JSON.stringify(row)).join('\n'),
            ...(steps.length < report.steps.length || events.length < report.events.length || network.length < Object.keys(report.network).length ? ['Compact report: some entries omitted to fit GitHub’s issue-form URL. Full recording remains available in GPT Space Manager.'] : [])
        ].join('\n');
        const url = new URL('https://github.com/mlookhere/gpt-libman/issues/new');
        url.searchParams.set('title', `[GSM Diagnostics] v${report.version}`);
        url.searchParams.set('body', body);
        return { body, url: url.href };
    };
    let draft = render();
    while (draft.url.length > 3500 && (steps.length || events.length || network.length)) {
        const disposableEvent = events.findIndex(row => evidencePriority(row) < 4);
        if (events.length > 2 && disposableEvent >= 0)
            events.splice(disposableEvent, 1);
        else if (steps.length > 2)
            steps.splice(Math.floor(steps.length / 2), 1);
        else if (events.length > 1 && disposableEvent >= 0)
            events.splice(disposableEvent, 1);
        else if (network.length > 1)
            network.pop();
        else if (events.length > 1)
            trimDiagnosticEvents(events);
        else if (events.length && steps.length <= 2)
            events.pop();
        else if (network.length)
            network.pop();
        else
            steps.shift();
        draft = render();
    }
    return draft;
}
