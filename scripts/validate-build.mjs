import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("dist");
const required = [
  "manifest.json",
  "background.js",
  "content.js",
  "page-hook.js",
  "manager.css",
  "icons/icon-16.png",
  "icons/icon-32.png",
  "icons/icon-48.png",
  "icons/icon-128.png",
  "_locales/en/messages.json"
];

for (const file of required) await access(path.join(root, file));

const manifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
const packageJson = JSON.parse(await readFile(path.resolve("package.json"), "utf8"));
const manifestVersionFromPackage = String(packageJson.version).replace(/\.0$/, "");
if (manifest.version !== manifestVersionFromPackage) {
  throw new Error(`Version mismatch: manifest ${manifest.version} != package ${packageJson.version}.`);
}
if (manifest.name !== "__MSG_extName__") throw new Error("Extension name must use Chrome i18n.");
if (manifest.description !== "__MSG_extDescription__") throw new Error("Extension description must use Chrome i18n.");
if (manifest.action?.default_title !== "__MSG_actionTitle__") throw new Error("Action title must use Chrome i18n.");
if (manifest.default_locale !== "en") throw new Error("default_locale must be en.");
if (!manifest.icons?.[128]) throw new Error("Extension icons are missing from manifest.json.");

const expectedLocales = "ar am bg bn ca cs da de el en en_AU en_GB en_US es es_419 et fa fi fil fr gu he hi hr hu id it ja kn ko lt lv ml mr ms nl no pl pt_BR pt_PT ro ru sk sl sr sv sw ta te th tr uk vi zh_CN zh_TW".split(" ");
const localesDir = path.join(root, "_locales");
const localeDirs = (await readdir(localesDir, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
const expectedSorted = [...expectedLocales].sort();
if (JSON.stringify(localeDirs) !== JSON.stringify(expectedSorted)) {
  throw new Error(`Locale set mismatch. Expected ${expectedLocales.length}; found ${localeDirs.length}.`);
}

const english = JSON.parse(await readFile(path.join(localesDir, "en", "messages.json"), "utf8"));
const englishKeys = Object.keys(english).sort();
if (!englishKeys.length) throw new Error("English locale is empty.");

const sharedTerms = JSON.parse(await readFile(path.resolve("scripts/shared-locale-terms.json"), "utf8"));
const placeholdersIn = message => [...new Set([...message.matchAll(/\$([A-Za-z][A-Za-z0-9_]*)\$/g)].map(m => m[1].toLowerCase()))].sort();
const projectKeys = [
  "projectFilesTitle", "projectFilesSubtitle", "searchProjectFiles", "projectFilesLoading",
  "projectFilesNoCache", "projectFilesLoaded", "projectFilesUnresolved", "refreshButton",
  "projectNoFiles", "projectAccessLoading", "projectFileIdsLoading", "projectUploadControlNotFound",
  "deleteSelectedProjectDescription", "phProjectAccessNotReady", "phProjectIdMissing", "phProjectFileMetadata"
];

for (const locale of expectedLocales) {
  const file = path.join(localesDir, locale, "messages.json");
  const messages = JSON.parse(await readFile(file, "utf8"));
  const sourceCatalog = JSON.parse(await readFile(path.resolve("public", "_locales", locale, "messages.json"), "utf8"));
  const keys = Object.keys(messages).sort();
  if (JSON.stringify(keys) !== JSON.stringify(englishKeys)) {
    throw new Error(`${locale} does not contain the complete message key set.`);
  }
  for (const key of englishKeys) {
    if (typeof messages[key]?.message !== "string" || messages[key].message.length === 0) {
      throw new Error(`${locale}:${key} has an empty message.`);
    }
    const expectedPlaceholders = Object.keys(english[key].placeholders ?? {}).sort();
    const actualPlaceholders = Object.keys(messages[key].placeholders ?? {}).sort();
    if (JSON.stringify(actualPlaceholders) !== JSON.stringify(expectedPlaceholders) ||
        JSON.stringify(placeholdersIn(messages[key].message)) !== JSON.stringify(expectedPlaceholders) ||
        actualPlaceholders.some(name => messages[key].placeholders[name].content !== english[key].placeholders[name].content)) {
      throw new Error(`${locale}:${key} has mismatched placeholders.`);
    }
    if (!locale.startsWith("en") && messages[key].message === english[key].message && !sharedTerms[key]?.includes(locale)) {
      throw new Error(`${locale}:${key} has an unapproved English fallback.`);
    }
    if (JSON.stringify(messages[key]) !== JSON.stringify(sourceCatalog[key])) throw new Error(`${locale}:${key} differs from source catalog.`);
  }
  if (!["en", "en_AU", "en_GB", "en_US"].includes(locale)) {
    for (const key of projectKeys) {
      if (messages[key]?.message === english[key]?.message) {
        throw new Error(`${locale}:${key} still falls back to English.`);
      }
    }
  }
}

const referencedI18nKeys = new Set();
for (const sourceFile of ["src/content.ts", "src/background.ts", "src/page-hook.ts"]) {
  const source = await readFile(path.resolve(sourceFile), "utf8");
  for (const match of source.matchAll(/\b(?:t|tr)\("([A-Za-z0-9_]+)"/g)) referencedI18nKeys.add(match[1]);
}
for (const key of referencedI18nKeys) {
  if (!english[key]) throw new Error(`Source references missing i18n key: ${key}.`);
}

const topLevel = await readdir(root);
if (topLevel.some((name) => name.endsWith(".map"))) throw new Error("Source maps must not ship in dist/.");

for (const file of ["background.js", "content.js", "page-hook.js"]) {
  const code = await readFile(path.join(root, file), "utf8");
  if (/\b(?:eval|new Function)\s*\(/.test(code)) throw new Error(`${file} contains dynamic code execution.`);
  if (/sourceMappingURL=/.test(code)) throw new Error(`${file} references a source map.`);
  const whitespaceRatio = [...code].filter((char) => /\s/.test(char)).length / Math.max(1, code.length);
  if (whitespaceRatio > 0.1) throw new Error(`${file} is not production-minified.`);
}

console.log(`dist/ validated successfully with ${expectedLocales.length} locales and ${englishKeys.length} messages each.`);
