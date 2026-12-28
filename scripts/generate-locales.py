from __future__ import annotations
import json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCALES = "ar am bg bn ca cs da de el en en_AU en_GB en_US es es_419 et fa fi fil fr gu he hi hr hu id it ja kn ko lt lv ml mr ms nl no pl pt_BR pt_PT ro ru sk sl sr sv sw ta te th tr uk vi zh_CN zh_TW".split()

EN = {
"extName":"GPT Space Manager",
"extDescription":"Manage ChatGPT Spaces, files, artifacts, and Project Sources in one unified explorer.",
"actionTitle":"Toggle GPT Space Manager",
"libraryTitle":"Library",
"indexedLibrarySubtitle":"Indexed ChatGPT Library",
"searchIndexedFiles":"Search indexed files",
"clearSearch":"Clear search",
"newButton":"New",
"settingsTitle":"Settings",
"viewButton":"View",
"detailsButton":"Details",
"noIndexYet":"No index yet",
"indexOnceBrowseLocally":"Index once to browse every file locally.",
"clearIndexButton":"Clear index",
"fullSyncButton":"Full sync",
"indexLibraryButton":"Index Library",
"fileTypeFilters":"File type filters",
"selectVisibleFiles":"Select visible files",
"columnName":"Name",
"columnType":"Type",
"columnModified":"Modified",
"columnSize":"Size",
"clearSelectionButton":"Clear",
"deleteButton":"Delete",
"libraryAccessLoading":"Library access is still loading. Try again in a moment; reload the page if it stays unavailable.",
"couldNotSaveIndexBatch":"Could not save index batch.",
"addedNewFile":"Added {1} new file.",
"addedNewFiles":"Added {1} new files.",
"noNewFilesFound":"No new files found.",
"fullSyncComplete":"Full sync complete · {1} files cached.",
"syncStopped":"Sync stopped.",
"syncCouldNotContinue":"Sync could not continue.",
"localIndexCleared":"Local index cleared.",
"deleteFailed":"Delete failed.",
"fileRemoved":"{1} file removed.",
"filesRemoved":"{1} files removed.",
"deleteFileQuestion":"Delete {1} file?",
"deleteFilesQuestion":"Delete {1} files?",
"deleteSelectedDescription":"{1} selected. Deleted files are removed from this Library.",
"moreCount":"+{1} more",
"cancelButton":"Cancel",
"deleteCount":"Delete {1}",
"finishedWithFailed":"Finished with {1} failed",
"deletingFile":"Deleting {1} file",
"deletingFiles":"Deleting {1} files",
"durationTotal":"{1} total",
"deleteProgressMeta":"{1} of {2} finished · {3} active",
"statusFinished":"finished",
"statusDeleted":"deleted",
"statusAlreadyGone":"already gone",
"statusFailed":"failed",
"doneButton":"Done",
"hideButton":"Hide",
"closeButton":"Close",
"preparingRequests":"Preparing requests…",
"attemptNumber":"attempt {1}",
"parallelDeletes":"Parallel deletes",
"parallelDeletesDescription":"How many file delete requests can run at once.",
"retries":"Retries",
"retriesDescription":"Retry temporary network, rate-limit, and server errors.",
"rowsPerPage":"Rows per page",
"rowsPerPageDescription":"Controls local table rendering only; the full index stays cached.",
"syncAutomatically":"Sync automatically",
"syncAutomaticallyDescription":"Show the saved index immediately, then check newest Library pages for new files when Library opens.",
"saveButton":"Save",
"couldNotSaveSettings":"Could not save settings.",
"settingsSaved":"Settings saved.",
"checkingForNewFiles":"Checking for new files",
"syncingFullLibrary":"Syncing full Library",
"serverStatus":"server {1}",
"networkInterruption":"network interruption",
"indexRetryMeta":"Page {1} · {2} · retry {3}/{4}",
"indexQuickMeta":"Page {1} · {2} new · {3} cached",
"indexFullMeta":"Page {1} · {2} cached · {3}",
"stopButton":"Stop",
"filesCached":"{1} files cached",
"syncInterrupted":"Sync interrupted",
"quickSync":"Quick sync",
"fullSync":"Full sync",
"syncStoppedAfterRetries":"{1} stopped after automatic retries. Your saved index is still available.",
"libraryIndexFailedAfterRetries":"The Library could not be indexed after automatic retries. Try again.",
"retrySyncButton":"Retry sync",
"continueFullSyncButton":"Continue full sync",
"indexCachedMetaWithFull":"{1} · synced {2} · full sync {3}",
"indexCachedMetaNoFull":"{1} · synced {2} · full sync not completed",
"syncNowButton":"Sync now",
"completeIndexButton":"Complete index",
"noIndexDescription":"Index once. After that, the saved list appears instantly and quick sync only checks for new files.",
"filterAll":"All",
"filterZip":"ZIP",
"filterImages":"Images",
"filterPdfs":"PDFs",
"filterDocuments":"Documents",
"filterSpreadsheets":"Spreadsheets",
"filterPresentations":"Presentations",
"filterArchives":"Archives",
"filterCode":"Code",
"filterAudio":"Audio",
"filterVideo":"Video",
"filterOther":"Other",
"noMatchingFiles":"No matching files",
"indexYourLibrary":"Index your Library",
"tryAnotherSearch":"Try another search or file type.",
"indexExplanation":"The index reads the complete Library through its cursor API and keeps the metadata locally for fast filtering.",
"pagerRange":"{1}–{2} of {3}",
"previousButton":"Previous",
"pagerPage":"Page {1} of {2}",
"nextButton":"Next",
"fileSelected":"{1} file selected",
"filesSelected":"{1} files selected",
"deleteFinishedFailed":"Delete finished · {1} failed",
"operationActiveMeta":"{1} finished · {2} active",
"typeZip":"ZIP",
"typeImage":"Image",
"typePdf":"PDF",
"typeDocument":"Document",
"typeSheet":"Sheet",
"typeSlides":"Slides",
"typeArchive":"Archive",
"typeCode":"Code",
"typeAudio":"Audio",
"typeVideo":"Video",
"fileGeneric":"File",
"uploadControlNotFound":"Upload control was not found. Reload the Library page.",
"justNow":"just now",
"deleteStateStarting":"Starting",
"deleteStateDeleting":"Deleting",
"deleteStateMoving":"Moving to trash",
"deleteStateFinalizing":"Finalizing",
"deleteStateRetrying":"Retrying",
"phLibraryAccessNotReadyYet":"Library access is not ready yet. Reload the Library page once, then retry.",
"phLibraryResponseChanged":"The Library response format changed and could not be read.",
"phIndexRequestFailed":"Library index request failed ({1}).",
"phObservedRequestInvalid":"The observed Library request is no longer valid.",
"phNoFilesSelected":"No files were selected.",
"phLibraryAccessNotReady":"Library access is not ready. Reload the Library page and retry.",
"phCancelled":"Cancelled",
"phRetryLimitReached":"Retry limit reached.",
"phLibraryAccessExpired":"Library access expired. Reload the page and retry.",
"phDeleteFailedStatus":"Delete failed ({1}).",
"phDeleteStreamEndedEarly":"Delete confirmation stream ended early.",
"phNeedsRefreshedIndex":"“{1}” needs a refreshed index.",
"phMissingFileMetadata":"“{1}” is missing file metadata. Refresh the index.",
"phMissingFolderMetadata":"“{1}” is missing folder metadata. Refresh the index.",
"phSelectedFileNoFilename":"A selected file has no filename."
}

# Locale overrides are added below. Every locale is validated to have all keys after fallback/merge.
TRANSLATIONS: dict[str, dict[str, str]] = {}
TRANSLATIONS["en_AU"] = dict(EN)
TRANSLATIONS["en_GB"] = dict(EN)
TRANSLATIONS["en_US"] = dict(EN)
from translations_catalog import TRANSLATIONS as CATALOG_TRANSLATIONS
TRANSLATIONS.update(CATALOG_TRANSLATIONS)
from translations_extra import TRANSLATION_LISTS
for _locale, _values in TRANSLATION_LISTS.items():
    if len(_values) != len(EN):
        raise RuntimeError(f"{_locale}: expected {len(EN)} translations, got {len(_values)}")
    TRANSLATIONS[_locale] = dict(zip(EN.keys(), _values, strict=True))


PREVIEW_EN = {
"previewLoading":"Loading preview…",
"previewUnavailable":"Preview unavailable",
"previewUnavailableDescription":"This file type can’t be previewed here. You can still download it.",
"downloadButton":"Download",
"phFileRequestFailed":"File request failed ({1})."
}
from translations_preview import PREVIEW_TRANSLATIONS
EN.update(PREVIEW_EN)
for _locale in LOCALES:
    if _locale == "en":
        continue
    if _locale in {"en_AU", "en_GB", "en_US"}:
        TRANSLATIONS[_locale].update(PREVIEW_EN)
        continue
    _preview = PREVIEW_TRANSLATIONS.get(_locale)
    if not _preview:
        raise RuntimeError(f"{_locale}: missing preview translations")
    TRANSLATIONS[_locale].update(_preview)



SUPPORT_EN = {
"supportButton":"Support",
"supportTitle":"Support GPT Space Manager",
"supportDescription":"If GPT Space Manager saves you time, you can optionally support continued development and future improvements.",
"monthlySupport":"Monthly support",
"monthlySupportDescription":"Card support is handled by Stripe in a new tab.",
"subscribeMonthly":"Subscribe · {1}/month",
"customAmount":"Custom",
"chooseCustomAmount":"Choose custom amount",
"orDivider":"or",
"cryptoSupport":"One-time crypto support",
"cryptoSupportDescription":"Choose a network, then copy the address.",
"networkLabel":"Network",
"copyAddress":"Copy address",
"copied":"Copied",
"couldNotCopy":"Couldn’t copy",
"dontShowSupportPrompt":"Don’t show this automatically again",
"supportOptionalNote":"Support is optional and does not unlock features.",
"supportCheckoutFailed":"Could not open the support page."
}
from translations_support import SUPPORT_TRANSLATIONS
EN.update(SUPPORT_EN)
for _locale in LOCALES:
    if _locale == "en":
        continue
    if _locale in {"en_AU", "en_GB", "en_US"}:
        TRANSLATIONS[_locale].update(SUPPORT_EN)
        continue
    _support = SUPPORT_TRANSLATIONS.get(_locale)
    if not _support:
        raise RuntimeError(f"{_locale}: missing support translations")
    TRANSLATIONS[_locale].update(_support)


PROJECT_EN = {
"projectFilesTitle":"Project files",
"projectFilesSubtitle":"Search, filter, preview, select, and delete files from this project.",
"searchProjectFiles":"Search project files",
"projectFilesLoading":"Loading project files…",
"projectFilesNoCache":"Select files to preview or delete.",
"projectFilesLoaded":"{1} project files loaded",
"projectFilesUnresolved":"{1} file identifiers are still loading · refresh before deleting those files",
"refreshButton":"Refresh",
"projectNoFiles":"No project files",
"projectAccessLoading":"Project access is still loading. Try again in a moment; reload the project page if it stays unavailable.",
"projectFileIdsLoading":"Some project file identifiers are still loading. Refresh and try again.",
"projectUploadControlNotFound":"Project upload control was not found. Reload the project page.",
"deleteSelectedProjectDescription":"{1} selected. Deleted files are removed from this project.",
"phProjectAccessNotReady":"Project access is not ready. Reload the project page and retry.",
"phProjectIdMissing":"Could not identify this ChatGPT project.",
"phProjectFileMetadata":"“{1}” is missing its project file identifier. Refresh the project files."
}
from translations_project import PROJECT_TRANSLATIONS
EN.update(PROJECT_EN)
for _locale in LOCALES:
    if _locale == "en":
        continue
    if _locale in {"en_AU", "en_GB", "en_US"}:
        TRANSLATIONS[_locale].update(PROJECT_EN)
        continue
    _project = PROJECT_TRANSLATIONS.get(_locale)
    if not _project:
        raise RuntimeError(f"{_locale}: missing project translations")
    missing_project_keys = sorted(set(PROJECT_EN) - set(_project))
    if missing_project_keys:
        raise RuntimeError(f"{_locale}: missing project keys: {', '.join(missing_project_keys)}")
    TRANSLATIONS[_locale].update(_project)

LIBRARY_V23_EN = {'librarySections': 'Library sections', 'tabSuggested': 'Suggested', 'tabFavorites': 'Favorites', 'tabFolders': 'Folders', 'tabImages': 'Images', 'tabAll': 'All', 'nativeControls': 'Native controls', 'backToManager': 'Back to manager', 'nativeNewOptions': 'More options…', 'newFolder': 'New folder', 'uploadFiles': 'Upload files', 'cachedExplorer': 'Browse cached folders', 'nativeFolderView': 'Live folders', 'liveLibraryView': 'Live Library', 'cachedLibraryView': 'Cached Library', 'viewOptions': 'View options', 'listView': 'List view', 'gridView': 'Grid view', 'sortBy': 'Sort by', 'sortDirection': 'Reverse sort', 'parentFolder': 'Parent folder', 'fileActions': 'File actions', 'nativeSortFallback': 'Use native sorting for this view.', 'nativeControlsUnavailable': 'Native Library controls are not available. Reload the page.', 'nativeActionsSearch': 'Open the folder in the live view for its actions.', 'selectPage': 'Select page', 'unselectPage': 'Unselect page', 'folderFilterLabel': 'Folder', 'folderAllOption': 'All folders', 'folderRootOption': 'Not in a folder', 'folderUnknownOption': 'Unknown folder', 'nativeOnlyDelete': 'Select files with complete delete metadata.', 'nativeNewFallback': 'Open native New menu'}
EN.update(LIBRARY_V23_EN)
for _locale in LOCALES:
    if _locale != "en":
        TRANSLATIONS[_locale].update(LIBRARY_V23_EN)

LIBRARY_V28_EN = {
    'unstarButton': 'Unstar',
    'openButton': 'Open',
    'folderBusy': 'Working…',
    'nativeMoreOptions': 'More ChatGPT actions',
    'folderCreated': 'Folder created',
    'moveOnlyFiles': 'Select files with valid Library IDs to move. Folders cannot be moved with this action.',
    'moveNoFolders': 'Create a folder first, or sync to retrieve the native root.',
    'folderName': 'Folder name',
    'moveLimit': 'Move up to 250 files at a time.',
    'starButton': 'Star',
    'folderLocation': 'Location',
    'moveToFolder': 'Move to folder',
    'renameFolder': 'Rename folder',
    'folderUpdated': 'Folder updated',
    'folderInvalidName': 'Choose a valid name without slashes.',
    'folderInvalidDestination': 'Choose a different folder outside this folder.',
}
EN.update(LIBRARY_V28_EN)
for _locale in LOCALES:
    if _locale != "en":
        TRANSLATIONS[_locale].update(LIBRARY_V28_EN)

SPACE_V32_EN = {'spaceTitle': 'Spaces', 'spaceSubtitle': 'Manage your files and artifacts in one place', 'spaceSearch': 'Search files and artifacts', 'spaceSections': 'Space sections', 'spaceCreateArtifact': 'Create artifact', 'spaceNativeUnavailable': 'This native action is not available in the current Spaces view.', 'spaceMoreActions': 'More ChatGPT actions', 'spaceScopeNote': 'Files use the indexed manager. Native artifacts are shown as discovered; open them or use their action menu to manage them.', 'spaceSectionAll': 'All items', 'spaceSectionSuggested': 'Suggested', 'spaceSectionPages': 'Pages', 'spaceSectionSlides': 'Slides', 'spaceSectionSheets': 'Sheets', 'spaceSectionImages': 'Images', 'spaceSectionSites': 'Sites', 'spaceSectionFavorites': 'Favorites', 'spaceSectionWhiteboards': 'Whiteboards', 'spaceSectionFiles': 'Files', 'spaceSectionFolders': 'Folders', 'spaceSectionArtifacts': 'Artifacts'}
SPACE_V32_EN["spaceNoItems"] = "No matching items discovered"
EN.update(SPACE_V32_EN)
for _locale in LOCALES:
    if _locale != "en":
        TRANSLATIONS[_locale].update(SPACE_V32_EN)
        TRANSLATIONS[_locale]["extName"] = "GPT Space Manager"

def chrome_message(text: str, description: str | None = None) -> dict:
    placeholders = {}
    message = text
    for index in sorted({int(n) for n in re.findall(r"\{(\d+)\}", text)}):
        name = f"p{index}"
        message = message.replace(f"{{{index}}}", f"${name.upper()}$")
        placeholders[name] = {"content": f"${index}"}
    out = {"message": message}
    if placeholders:
        out["placeholders"] = placeholders
    if description:
        out["description"] = description
    return out


def write_locale(locale: str, values: dict[str, str]):
    target = ROOT / "public" / "_locales" / locale
    target.mkdir(parents=True, exist_ok=True)
    data = {}
    for key, english in EN.items():
        text = values.get(key, english)
        desc = None
        if locale == "en":
            desc = f"GPT Space Manager UI string: {english}"
        data[key] = chrome_message(text, desc)
    (target / "messages.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    missing_locales = [loc for loc in LOCALES if loc != "en" and loc not in TRANSLATIONS]
    if missing_locales:
        raise SystemExit(f"Missing translations for: {', '.join(missing_locales)}")
    extra = sorted(set(TRANSLATIONS) - set(LOCALES))
    if extra:
        raise SystemExit(f"Unknown locale overrides: {', '.join(extra)}")
    for locale in LOCALES:
        values = EN if locale == "en" else TRANSLATIONS[locale]
        missing_keys = sorted(set(EN) - set(values)) if locale not in {"en", "en_AU", "en_GB", "en_US"} else []
        if missing_keys:
            raise SystemExit(f"{locale} missing {len(missing_keys)} translation keys: {', '.join(missing_keys[:8])}")
        write_locale(locale, values)
    import runpy
    runpy.run_path(str(ROOT / "scripts/update-spaces-locales.py"))["apply"]()
    print(f"Generated {len(LOCALES)} complete locale packs.")

if __name__ == "__main__":
    main()

# Maintained diagnostic UI strings, including regional fallback aliases.
_diagnostic_rows = {line.split('\t')[0]: line.split('\t')[1:] for line in (ROOT / 'scripts/diagnostics-locales.tsv').read_text().splitlines()}
_diagnostic_keys = 'diagnosticsTitle diagnosticsDescription diagnosticsRecording diagnosticsReady diagnosticsIdle diagnosticsRecord diagnosticsReport'.split()
for _locale in LOCALES:
    _path = ROOT / 'public/_locales' / _locale / 'messages.json'
    _catalog = json.loads(_path.read_text())
    _values = _diagnostic_rows['en' if _locale.startswith('en') else 'es' if _locale == 'es_419' else _locale]
    _catalog.update({key: {'message': value} for key, value in zip(_diagnostic_keys, _values)})
    _path.write_text(json.dumps(_catalog, ensure_ascii=False, indent=2) + '\n')
