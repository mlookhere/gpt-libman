import { clearIndex, deleteItems, finalizeIndex, getFolderScans, getIndexMeta, getItems,
  invalidateFolderScans, saveFolderScan, updateIndexStats, upsertItems } from "./store";
import { SUPPORT_CONFIG } from "./support";
import { REPORT_ENDPOINT, diagnosticDetails, diagnosticIssueDraft, isDiagnosticEvent, trimDiagnosticEvents } from "./diagnostics";
import type { SupportFixedAmount } from "./support";
import type { ManagerSettings, SupportPreferences } from "./types";

function t(key: string, substitutions: string[] = []): string {
  try {
    return chrome.i18n.getMessage(key, substitutions) || key;
  } catch {
    return key;
  }
}

const DEFAULTS: Readonly<ManagerSettings> = Object.freeze({
  deleteConcurrency: 8,
  deleteMaxRetries: 2,
  rowsPerPage: 100,
  autoIndexOnOpen: true
});

const SUPPORT_PREF_KEYS = ["supportAutoPromptDisabled", "supportLastAutoPromptAt"] as const;
const SUPPORT_PREF_DEFAULTS: Readonly<SupportPreferences> = Object.freeze({
  autoPromptDisabled: false,
  lastAutoPromptAt: 0
});

let customCheckoutInFlight: Promise<Record<string, unknown>> | null = null;
let oneTimeCheckoutInFlight: Promise<Record<string, unknown>> | null = null;

chrome.runtime.onInstalled.addListener(async () => {
  const keys = [...Object.keys(DEFAULTS), ...SUPPORT_PREF_KEYS];
  const current = await chrome.storage.local.get(keys);
  const missing: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (current[key] === undefined) missing[key] = value;
  }
  if (current.supportAutoPromptDisabled === undefined) missing.supportAutoPromptDisabled = SUPPORT_PREF_DEFAULTS.autoPromptDisabled;
  if (current.supportLastAutoPromptAt === undefined) missing.supportLastAutoPromptAt = SUPPORT_PREF_DEFAULTS.lastAutoPromptAt;
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);
});

chrome.action.onClicked.addListener(async (tab: any) => {
  if (!tab?.id) return;
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: "gptlm:toggle" });
    if (response?.handled) return;
  } catch {}
  await chrome.tabs.create({ url: "https://chatgpt.com/space?tab=all" });
});

chrome.runtime.onMessage.addListener((message: any, sender: unknown, sendResponse: (response: any) => void) => {
  handleMessage(message, sender)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((error) => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  return true;
});

async function handleMessage(message: any, _sender: unknown): Promise<Record<string, unknown>> {
  const accountId = String(message?.accountId || "");
  switch (message?.type) {
    case "gptlm:open-diagnostic-report": {
      // No external messaging interface. Only an extension content script on ChatGPT may request a report page.
      const sender = _sender as {id?:string;url?:string;tab?:unknown};
      if (!sender?.tab || sender.id !== chrome.runtime.id || new URL(sender.url || "about:blank").origin !== "https://chatgpt.com") throw new Error("Invalid report sender.");
      const report=message.report;
      // Rebuild the report from allowlisted fields before opening a third-party destination.
      if(report?.schema!==1 || !/^\d+\.\d+\.\d+$/.test(report.version)||!Array.isArray(report.steps)||!Array.isArray(report.events))throw new Error("Invalid report.");
      const entries=(list:any[])=>list.slice(-100).filter(e=>Array.isArray(e)&&typeof e[0]==="number"&&Number.isFinite(e[0])&&e[0]>=0&&isDiagnosticEvent(e[1])).map(e=>[e[0],e[1],diagnosticDetails(e[2])]);
      const network=Object.fromEntries(Object.entries(report.network||{}).filter(([key,value])=>/^(native|manager):(nodes|library|directories|move|delete_stream|favorites|favorites-status|project-files|download|other):(GET|POST|PATCH|DELETE|PUT):\d{1,3}$/.test(key)&&typeof value==="number"&&Number.isFinite(value)&&value>=0));
      const safe={schema:1,version:report.version,durationMs:Number(report.durationMs)||0,dropped:Number(report.dropped)||0,steps:entries(report.steps),events:entries(report.events),network};
      // Bound the URL fragment and leave enough room for the GitHub issue body.
      while(JSON.stringify(safe).length>36000&&(safe.events.length||safe.steps.length>2)){if(safe.events.length)trimDiagnosticEvents(safe.events);else safe.steps.splice(1,1);safe.dropped++;}
      if(message.fallbackConfirmed===true){
        const draft=diagnosticIssueDraft(safe);
        await chrome.tabs.create({url:draft.url});return {automatic:false,opened:true};
      }
      let ready=false;
      try{const response=await fetch(REPORT_ENDPOINT+"?health=1",{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(5000)});const health=response.ok?await response.json():null;ready=health?.ready===true&&(!safe.events.some(e=>e[1]==="network-detail")||health?.networkEvidence===true);}catch{}
      if(ready){await chrome.tabs.create({url:REPORT_ENDPOINT+"#"+encodeURIComponent(JSON.stringify(safe))});return {automatic:true,opened:true};}
      // Show the exact public issue draft locally. No diagnostics leave the browser before approval.
      return {automatic:false,fallbackBody:diagnosticIssueDraft(safe).body};
    }
    case "gptlm:get-state": {
      const [items, indexMeta, folderScans, settings, supportPrefs] = await Promise.all([
        getItems(accountId), getIndexMeta(accountId), getFolderScans(accountId), getSettings(), getSupportPreferences()]);
      return { items, indexMeta, folderScans, settings, supportPrefs };
    }
    case "gptlm:cache-batch":
      return { count: await upsertItems(Array.isArray(message.items) ? message.items.map((item: any) => ({ ...item, previewUrl: "" })) : [], accountId) };
    case "gptlm:finalize-index":
      await finalizeIndex(message.meta || {}, accountId);
      return {};
    case "gptlm:save-folder-scan":
      await saveFolderScan(message.scan, accountId);
      return {};
    case "gptlm:invalidate-folder-scans":
      await invalidateFolderScans(Array.isArray(message.folderIds) ? message.folderIds : [], accountId);
      return {};
    case "gptlm:delete-cache":
      return { count: await deleteItems(Array.isArray(message.ids) ? message.ids : [], accountId) };
    case "gptlm:update-index-stats":
      await updateIndexStats(message.stats || {}, accountId);
      return {};
    case "gptlm:clear-index":
      await clearIndex(accountId);
      return {};
    case "gptlm:get-settings":
      return { settings: await getSettings() };
    case "gptlm:set-settings": {
      const settings = sanitizeSettings(message.settings || {});
      await chrome.storage.local.set(settings);
      return { settings: await getSettings() };
    }
    case "gptlm:set-support-preferences": {
      const current = await getSupportPreferences();
      const next = sanitizeSupportPreferences({ ...current, ...(message.preferences || {}) });
      await chrome.storage.local.set({
        supportAutoPromptDisabled: next.autoPromptDisabled,
        supportLastAutoPromptAt: next.lastAutoPromptAt
      });
      return { supportPrefs: next };
    }
    case "gptlm:open-support-checkout": {
      const plan = String(message.amount || "");
      const mode = message.mode === undefined ? "monthly" : String(message.mode);
      if (mode !== "monthly" && mode !== "one_time") throw new Error(t("supportCheckoutFailed"));
      if (mode === "one_time") {
        const amount = plan === "custom"
          ? normalizeCustomSupportAmount(message.customAmount)
          : (Object.hasOwn(SUPPORT_CONFIG.stripe.links, plan) ? Number(plan) : null);
        if (amount === null) throw new Error(t("supportCheckoutFailed"));
        if (!oneTimeCheckoutInFlight) {
          oneTimeCheckoutInFlight = createOneTimeSupportCheckout(amount).finally(() => {
            oneTimeCheckoutInFlight = null;
          });
        }
        return await oneTimeCheckoutInFlight;
      }

      if (plan === "custom") {
        const customAmount = normalizeCustomSupportAmount(message.customAmount);
        if (customAmount === null) {
          throw new Error(t("supportCheckoutFailed"));
        }

        if (!customCheckoutInFlight) {
          customCheckoutInFlight = createCustomSupportCheckout(customAmount).finally(() => {
            customCheckoutInFlight = null;
          });
        }

        return await customCheckoutInFlight;
      }

      const url = SUPPORT_CONFIG.stripe.links[plan as SupportFixedAmount];
      if (!url) throw new Error(t("supportCheckoutFailed"));
      await chrome.tabs.create({ url });
      return {};
    }
    default:
      throw new Error("Unknown GPT Space Manager message.");
  }
}

async function createCustomSupportCheckout(amount: number): Promise<Record<string, unknown>> {
  const requestId = crypto.randomUUID();
  const response = await fetch(SUPPORT_CONFIG.stripe.checkoutEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ amount, requestId }),
    cache: "no-store"
  });

  let result: any = {};
  try {
    result = await response.json();
  } catch {}

  if (!response.ok) {
    throw new Error(t("supportCheckoutFailed"));
  }

  const url = typeof result?.url === "string" ? result.url : "";
  if (!url.startsWith("https://checkout.stripe.com/")) {
    throw new Error(t("supportCheckoutFailed"));
  }

  await chrome.tabs.create({ url });
  return {};
}

async function createOneTimeSupportCheckout(amount: number): Promise<Record<string, unknown>> {
  const response = await fetch(SUPPORT_CONFIG.stripe.oneTimeEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount, requestId: crypto.randomUUID(), mode: "payment" }),
    cache: "no-store"
  });
  if (!response.ok) throw new Error(t("supportOneTimeNotReady"));
  let result: any = {};
  try { result = await response.json(); } catch {}
  const url = typeof result?.url === "string" ? result.url : "";
  let valid = false;
  try {
    const parsed = new URL(url);
    valid = parsed.protocol === "https:" && parsed.hostname === "checkout.stripe.com";
  } catch {}
  // A legacy monthly relay may ignore unknown fields; never open such a session.
  if (!valid || result?.mode !== "payment") throw new Error(t("supportOneTimeNotReady"));
  await chrome.tabs.create({ url });
  return {};
}

function normalizeCustomSupportAmount(value: unknown): number | null {
  const amount = Number(value);
  return Number.isInteger(amount) &&
    amount >= SUPPORT_CONFIG.stripe.customMinAmount &&
    amount <= SUPPORT_CONFIG.stripe.customMaxAmount
    ? amount
    : null;
}

async function getSettings(): Promise<ManagerSettings> {
  const values = await chrome.storage.local.get(Object.keys(DEFAULTS));
  return sanitizeSettings({ ...DEFAULTS, ...values });
}

function sanitizeSettings(input: Partial<ManagerSettings> & Record<string, unknown>): ManagerSettings {
  const rows = Number(input.rowsPerPage);
  return {
    deleteConcurrency: clampNumber(input.deleteConcurrency, 1, 30, DEFAULTS.deleteConcurrency),
    deleteMaxRetries: clampNumber(input.deleteMaxRetries, 0, 5, DEFAULTS.deleteMaxRetries),
    rowsPerPage: (rows === 50 || rows === 100 || rows === 250 ? rows : DEFAULTS.rowsPerPage) as 50 | 100 | 250,
    autoIndexOnOpen: input.autoIndexOnOpen !== false
  };
}

async function getSupportPreferences(): Promise<SupportPreferences> {
  const values = await chrome.storage.local.get(SUPPORT_PREF_KEYS as unknown as string[]);
  return sanitizeSupportPreferences({
    autoPromptDisabled: values.supportAutoPromptDisabled,
    lastAutoPromptAt: values.supportLastAutoPromptAt
  });
}

function sanitizeSupportPreferences(input: Partial<SupportPreferences> & Record<string, unknown>): SupportPreferences {
  const last = Number(input.lastAutoPromptAt);
  return {
    autoPromptDisabled: input.autoPromptDisabled === true,
    lastAutoPromptAt: Number.isFinite(last) && last > 0 ? Math.round(last) : 0
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
}
