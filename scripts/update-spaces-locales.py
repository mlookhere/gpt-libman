"""Apply maintained locale overlays after generating the baseline catalogs."""
import csv
import json
import re
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
ENGLISH = {'en', 'en_AU', 'en_GB', 'en_US'}
OBSOLETE = {'nativeControls','backToManager','nativeNewOptions','cachedExplorer','nativeFolderView','liveLibraryView','cachedLibraryView','nativeSortFallback','nativeActionsSearch','selectPage','unselectPage','nativeNewFallback'}
ALIASES = {'spaceSectionAll': 'filterAll', 'spaceSectionImages': 'filterImages', 'spaceSectionSlides': 'typeSlides', 'spaceSectionSheets': 'filterSpreadsheets', 'tabSuggested': 'spaceSectionSuggested', 'tabFavorites': 'spaceSectionFavorites', 'tabFolders': 'spaceSectionFolders', 'tabImages': 'spaceSectionImages', 'tabAll': 'filterAll', 'nativeMoreOptions': 'spaceMoreActions', 'librarySections': 'spaceSections', 'nativeControlsUnavailable': 'spaceNativeUnavailable'}

def chrome_message(text):
    placeholders = {f'p{n}': {'content': f'${n}'} for n in sorted(set(re.findall(r'\{(\d+)\}', text)))}
    message = re.sub(r'\{(\d+)\}', lambda m: f'$P{m[1]}$', text)
    return {'message': message, **({'placeholders': placeholders} if placeholders else {})}

def apply():
    rows = {}
    for filename in ('spaces_locales.tsv', 'manager_controls_locales.tsv', 'localization_326.tsv', 'localization_status.tsv'):
        with (ROOT / 'scripts' / filename).open(encoding='utf-8') as source:
            records = list(csv.DictReader(source, delimiter='|'))
            seen = set()
            for row in records:
                locale = row.pop('locale')
                if locale in seen or None in row or any(not value for value in row.values()):
                    raise ValueError(f'{filename}: invalid row for {locale}')
                seen.add(locale)
                rows.setdefault(locale, {}).update(row)
            expected = {p.name for p in (ROOT / 'public/_locales').iterdir() if p.is_dir()} - (ENGLISH - {'en'})
            if seen != expected:
                raise ValueError(f'{filename}: locale mismatch: {seen ^ expected}')
    english_overrides = json.loads((ROOT / 'scripts/english_ui_overrides.json').read_text(encoding='utf-8'))
    for path in sorted((ROOT / 'public/_locales').glob('*/messages.json')):
        loc = path.parent.name
        row = rows['en' if loc in ENGLISH else loc]
        data = json.loads(path.read_text(encoding='utf-8'))
        for key in OBSOLETE:
            data.pop(key, None)
        if loc in ENGLISH:
            for key, value in english_overrides.items():
                data[key] = chrome_message(value)
        for key, value in row.items():
            if key != 'supportPayOnce':
                data[key] = chrome_message(value)
        data['supportOneTimePay'] = chrome_message(row['supportPayOnce'] + ' · {1}')
        for key, alias in ALIASES.items():
            data[key] = dict(data[alias])
        if loc == 'fil':
            for key, text in {'libraryTitle': 'Aklatan', 'customAmount': 'Sariling halaga',
                              'networkLabel': 'Network', 'listView': 'Tingin bilang listahan',
                              'gridView': 'Tingin bilang grid', 'parentFolder': 'Nakapaloob na folder'}.items():
                data[key] = chrome_message(text)
        # English variants follow their standard regional spellings.
        if loc in {'en_GB', 'en_AU'}:
            for value in data.values():
                value['message'] = re.sub(r'\b[Ff]avorites?\b', lambda m: m[0].replace('favor', 'favour').replace('Favor', 'Favour'), value['message'])
                value['message'] = value['message'].replace('organize', 'organise')
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

if __name__ == '__main__':
    apply()
