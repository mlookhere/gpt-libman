"""Local Chromium regression tests against the six user-supplied Library layouts.

No authenticated requests are made. All ChatGPT responses and chrome APIs are mocked.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import pytest
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LAYOUTS = Path(os.getenv("GPTLM_LAYOUTS", "/mnt/data/gptlib-layouts"))
I18N = {
    key: item["message"]
    for key, item in json.loads((ROOT / "dist/_locales/en/messages.json").read_text()).items()
}
FILES = [
    "all.html", "favorites.html", "folders.html", "images.html",
    "suggested grid.html", "suggested list.html",
]
TAB_FOR = {
    "all.html": "all", "favorites.html": "favorites", "folders.html": "folders",
    "images.html": "images", "suggested grid.html": "suggested", "suggested list.html": "suggested",
}


def layout_fixture(name: str) -> str:
    if not (LAYOUTS / name).is_file():
        # Portable fallback without copies of a user's private Library HTML.
        selected = TAB_FOR[name]
        tablist = "".join(
            f'<button role="tab" aria-selected="{str(tab == selected).lower()}">{tab.title()}</button>'
            for tab in ("suggested", "favorites", "folders", "images", "all")
        )
        content = ('<div role="grid" aria-label="Library files"><div role="row" aria-label="Example.pdf">'
                   '<button aria-label="Example.pdf">Example.pdf</button></div></div>')
        return ("<!doctype html><html data-theme='dark'><body><main id='main'><div id='library-host'>"
                f'<div data-sticky data-collapsible><div role="tablist" aria-label="Library sections">{tablist}</div>'
                '<input id="library-search-demo" type="search" /></div>'
                f'<div class="flex min-h-0 w-full flex-1">{content}</div></div></main></body></html>')
    soup = BeautifulSoup((LAYOUTS / name).read_text(encoding="utf-8"), "lxml")
    tablist = soup.select_one('[role="tablist"][aria-label="Library sections"]')
    assert tablist, name
    header = tablist.find_parent(attrs={"data-sticky": True, "data-collapsible": True})
    content = header.find_next_sibling()
    assert content
    # The supplied All capture includes a previously injected manager. Strip it
    # to test a fresh install, while retaining the surrounding real layout.
    for old_manager in content.select("#gptlm-root"):
        old_manager.decompose()
    for parent in (header, content):
        for element in parent.select("script, style, link, img, video, audio, iframe, svg, picture"):
            element.decompose()
        for element in parent.select("[src], [srcset], [style]"):
            element.attrs.pop("src", None)
            element.attrs.pop("srcset", None)
            # The saved appearance isn't useful without all of ChatGPT's CSS.
            element.attrs.pop("style", None)
    return f"<!doctype html><html lang='en' data-theme='dark'><head><meta charset='utf-8'></head>" \
           f"<body><main id='main'><div id='library-host'>{header}{content}</div></main></body></html>"


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", headless=True,
                                             args=["--no-sandbox", "--disable-gpu"])
        yield browser
        browser.close()


def launch_manager(browser, layout: str, *, real_route=False):
    page = browser.new_page(viewport={"width": 1365, "height": 960})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""({messages}) => {}""".replace("({messages}) => {}", f"""
    (() => {{
      const strings = {json.dumps(I18N, ensure_ascii=False)};
      // about:blank is not a secure origin in this sandbox; production runs
      // on HTTPS, where crypto.randomUUID is available.
      if (!crypto.randomUUID) crypto.randomUUID = () => '12345678-1234-4234-8234-123456789abc';
      globalThis.chrome = {{
        runtime: {{
          onMessage: {{ addListener() {{}} }},
          sendMessage: async message => message.type === 'gptlm:get-state' ? {{
            ok: true, items: [
              {{id:'libfile_1234567890abcdef', kind:'file', name:'Sample.pdf', fileId:'file_1234567890abcdef',
                remoteToken:'libfile_1234567890abcdef', parentDirectoryId:'libdir_1234567890abcdef',
                extension:'pdf', sizeBytes:3200, modified:'2026-09-26T09:00:00Z'}},
              {{id:'libdir_abc123', kind:'folder', name:'Work', parentDirectoryId:'libdir_1234567890abcdef',
                modified:'2026-09-26T09:00:00Z'}},
              {{id:'libdir_def456', kind:'folder', name:'Research', parentDirectoryId:'libdir_abc123',
                modified:'2026-09-26T09:00:00Z'}},
              {{id:'libfile_abc123', kind:'file', name:'Notes.txt', fileId:'file_abc123',
                parentDirectoryId:'libdir_abc123', extension:'txt', modified:'2026-09-26T09:00:00Z'}},
              {{id:'libfile_def456', kind:'file', name:'Screenshot.png', fileId:'file_def456',
                parentDirectoryId:'libdir_def456', extension:'png', modified:'2026-09-26T09:00:00Z'}}
            ], indexMeta: {{itemCount:3,totalBytes:3200,lastFullSyncAt:1790000000000}},
            settings: {{autoIndexOnOpen:false}}
          }} : {{ok:true}}
        }},
        i18n: {{getUILanguage:()=>'en',getMessage:(key,args)=>{{
          if(key==='@@bidi_dir') return 'ltr';
          let value = strings[key] || key;
          const parts = Array.isArray(args)?args:args==null?[]:[args];
          parts.forEach((part, i)=> value = value.replace(new RegExp('\\\\$'+(i+1),'g'),String(part)));
          return value;
        }}}}
      }};
    }})();"""))
    # Sandboxed CI blocks external navigations, even when mocked. about:blank
    # still supports same-document query history, so route reconciliation is
    # exercised without requesting ChatGPT or a local test server.
    tab = TAB_FOR[layout]
    page.goto(f"about:blank?tab={tab}" if real_route else "about:blank")
    page.set_content(layout_fixture(layout))
    page.add_style_tag(path=str(ROOT / "dist/manager.css"))
    bundle = (ROOT / "dist/content.js").read_text()
    route_guard = 'return location.pathname === "/library" || location.pathname.startsWith("/library/");'
    assert bundle.count(route_guard) == 1
    bundle = bundle.replace(route_guard, 'return globalThis.__testLibraryPath !== false;')
    page.add_script_tag(content=bundle)
    page.locator("#gptlm-root").wait_for()
    page.wait_for_function("document.getElementById('gptlm-library-tabs')?.childElementCount===5")
    return page, errors


def owner_state(page):
    return page.evaluate("""() => {
      const tablist = document.querySelector('[role=tablist][aria-label="Library sections"]');
      const header = tablist?.closest('[data-sticky][data-collapsible]');
      const root = document.querySelector('#gptlm-root');
      const body = [...(header?.parentElement.children || [])].find(node =>
        node!==header && node!==root && header.compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING);
      return {root:!!root, rootCount:document.querySelectorAll('#gptlm-root').length,
        mode:document.documentElement.dataset.gptlmLibraryMode, selected:root?.dataset.libraryTab,
        nativeHeaderDisplay:header?getComputedStyle(header).display:'missing',
        nativeBodyDisplay:body?getComputedStyle(body).display:'missing',
        rootHidden:root?getComputedStyle(root).display==='none':true,
        rootInsideNative:!!body?.contains(root),
        rootBeforeNative:root?.nextElementSibling===body};
    }""")


@pytest.mark.parametrize("layout", FILES)
def test_initial_mount_owns_correct_surface(browser, layout):
    page, errors = launch_manager(browser, layout)
    state = owner_state(page)
    assert state["rootCount"] == 1 and state["rootBeforeNative"] and not state["rootInsideNative"], state
    assert state["mode"] == ("cached" if TAB_FOR[layout] in {"all", "folders"} else "hybrid"), state
    assert state["nativeHeaderDisplay"] == "none" and not state["rootHidden"], state
    assert (state["nativeBodyDisplay"] == "none") == (TAB_FOR[layout] in {"all", "folders"}), state
    assert not errors, errors
    page.close()


def test_react_replaces_view_twice_preserving_manager_and_filters(browser):
    page, errors = launch_manager(browser, "all.html")
    page.locator("#gptlm-search").fill("Sample")
    # Deliberately replace the complete React-owned node including the manager.
    # The existing manager must be reattached (not reconstructed).
    page.evaluate("""() => {
      const root = document.querySelector('#gptlm-root');
      root.__identity = 'same-node';
      const host = document.querySelector('#library-host');
      const header = host.querySelector('[data-sticky][data-collapsible]');
      const body = [...host.children].find(el=>el!==header && el!==root);
      host.replaceChildren(header.cloneNode(true),body.cloneNode(true));
    }""")
    page.wait_for_function("document.querySelector('#gptlm-root')?.__identity === 'same-node'")
    assert page.locator("#gptlm-search").input_value() == "Sample"
    assert owner_state(page)["nativeBodyDisplay"] == "none"
    # Repeat with the manager unexpectedly nested inside the native container.
    page.evaluate("""() => {
      const host=document.querySelector('#library-host'), root=document.querySelector('#gptlm-root');
      const content=root.nextElementSibling;
      content.prepend(root);
    }""")
    page.wait_for_function("document.querySelector('#gptlm-root')?.nextElementSibling === document.querySelector('[data-gptlm-native-content]')")
    assert owner_state(page)["rootInsideNative"] is False
    assert page.locator("#gptlm-search").input_value() == "Sample"
    assert not errors, errors
    page.close()


def test_delayed_react_tab_commit_does_not_revert_extension(browser):
    page, errors = launch_manager(browser, "all.html")
    page.evaluate("""() => {
      const nav=document.querySelector('[role=tablist][aria-label="Library sections"]');
      nav.addEventListener('click', event => {
        const target=event.target.closest('[role=tab]');
        if (!target) return;
        setTimeout(() => {
          for (const tab of nav.querySelectorAll('[role=tab]')) tab.setAttribute('aria-selected',String(tab === target));
        },130);
      });
    }""")
    page.locator('#gptlm-library-tabs [data-library-section="favorites"]').click()
    assert owner_state(page)['selected'] == 'favorites'
    page.wait_for_timeout(75)
    assert owner_state(page)['selected'] == 'favorites'
    page.wait_for_timeout(300)
    state=owner_state(page)
    assert state['selected'] == 'favorites' and state['mode'] == 'hybrid',state
    assert state['nativeHeaderDisplay']=='none' and not state['rootHidden'],state
    assert not errors,errors
    page.close()


def test_transient_hydration_gap_does_not_reveal_site_or_lose_state(browser):
    page,errors=launch_manager(browser,'all.html')
    page.locator('#gptlm-search').fill('Sample')
    page.evaluate("""() => {
      const header=document.querySelector('[data-sticky][data-collapsible]');
      window.__oldHeader=header;
      header.remove();
      setTimeout(()=>document.querySelector('#library-host').prepend(window.__oldHeader),110);
    }""")
    page.wait_for_timeout(55)
    assert page.locator('#gptlm-root').count()==1
    assert page.locator('#gptlm-search').input_value()=='Sample'
    page.wait_for_timeout(160)
    assert owner_state(page)['nativeHeaderDisplay']=='none'
    assert not errors,errors
    page.close()


def test_removed_manager_keeps_native_hidden_until_reattach(browser):
    page,errors=launch_manager(browser,'all.html')
    interim=page.evaluate("""() => {
      const root=document.querySelector('#gptlm-root');
      root.__identity='original';
      root.remove();
      const header=document.querySelector('[data-sticky][data-collapsible]');
      const content=header.nextElementSibling;
      return {mode:document.documentElement.dataset.gptlmLibraryMode,
        header:getComputedStyle(header).display,content:getComputedStyle(content).display};
    }""")
    assert interim=={'mode':'cached','header':'none','content':'none'},interim
    page.wait_for_function("document.querySelector('#gptlm-root')?.__identity==='original'")
    assert owner_state(page)['nativeBodyDisplay']=='none'
    assert not errors,errors
    page.close()


def test_reassert_visibility_if_site_rewrites_html_attributes(browser):
    page,errors=launch_manager(browser,'all.html')
    page.evaluate("delete document.documentElement.dataset.gptlmLibraryMode")
    page.wait_for_function("document.documentElement.dataset.gptlmLibraryMode==='cached'")
    assert owner_state(page)['nativeBodyDisplay']=='none'
    assert not errors,errors
    page.close()


def test_repeated_react_panels_do_not_accumulate_roots(browser):
    page,errors=launch_manager(browser,'all.html')
    page.locator('#gptlm-search').fill('Keep my state')
    for index in range(15):
        page.evaluate("""() => {
          const host=document.querySelector('#library-host');
          const header=host.querySelector('[data-sticky][data-collapsible]');
          const root=host.querySelector('#gptlm-root');
          const content=[...host.children].find(el=>el!==header && el!==root);
          host.replaceChildren(header.cloneNode(true),content.cloneNode(true));
        }""")
        page.wait_for_function("document.querySelector('#gptlm-root')?.nextElementSibling?.hasAttribute('data-gptlm-native-content')")
        current=owner_state(page)
        assert current['rootCount']==1 and current['nativeBodyDisplay']=='none',(index,current)
    assert page.locator('#gptlm-search').input_value()=='Keep my state'
    assert not errors,errors
    page.close()


def test_no_inert_native_controls_and_disable_restores_native(browser):
    page,errors=launch_manager(browser,'all.html')
    assert page.locator('#gptlm-native-controls, #gptlm-native-return, #gptlm-browse').count() == 0
    assert owner_state(page)['mode']=='cached'
    page.evaluate("globalThis.__testLibraryPath = false;window.dispatchEvent(new PopStateEvent('popstate'))")
    page.wait_for_function("!document.querySelector('#gptlm-root')")
    assert page.evaluate("document.documentElement.dataset.gptlmLibraryMode") is None
    assert page.evaluate("getComputedStyle(document.querySelector('[data-sticky][data-collapsible]')).display") != 'none'
    assert not errors, errors
    page.close()


def test_project_sources_survive_reattach_and_restore(browser):
    page,errors=launch_manager(browser,'all.html')
    page.evaluate("""() => {
      globalThis.__testLibraryPath=false;
      document.querySelector('main#main').innerHTML=`
        <div><div role="tablist" id="project-home-tabs-g-p-abc123">
          <button role="tab">Sources</button></div>
          <div><button>Upload</button></div>
          <div role="tabpanel"><section data-project-home-sources-surface="true">
            <div class="group/file-row">Example source</div>
          </section></div></div>`;
      dispatchEvent(new PopStateEvent('popstate'));
    }""")
    page.wait_for_function("document.querySelector('#gptlm-root')?.dataset.surfaceMode==='project'")
    assert page.evaluate("getComputedStyle(document.querySelector('[data-project-home-sources-surface]')).display")=='none'
    interim=page.evaluate("""() => {
      const root=document.querySelector('#gptlm-root');root.__identity='project';root.remove();
      return {active:document.documentElement.dataset.gptlmProjectActive,
        native:getComputedStyle(document.querySelector('[data-project-home-sources-surface]')).display};
    }""")
    assert interim=={'active':'true','native':'none'},interim
    page.wait_for_function("document.querySelector('#gptlm-root')?.__identity==='project'")
    page.evaluate("document.querySelector('main#main').replaceChildren();dispatchEvent(new PopStateEvent('popstate'))")
    page.wait_for_function("!document.querySelector('#gptlm-root') && !document.documentElement.dataset.gptlmProjectActive")
    assert not errors,errors
    page.close()


def test_cached_folder_opens_without_bouncing_back_to_all(browser):
    page, errors = launch_manager(browser, "all.html")
    page.locator('#gptlm-tbody [data-open-file][title="Work"]').click()
    assert owner_state(page)["selected"] == "folders"
    assert owner_state(page)["mode"] == "cached"
    assert page.locator('#gptlm-tbody [data-open-file][title="Notes.txt"]').count() == 1
    assert page.locator('#gptlm-tbody [data-open-file][title="Research"]').count() == 1
    assert page.locator('#gptlm-tbody [data-open-file][title="Sample.pdf"]').count() == 0
    # Previous builds silently switched tabs again after their pending timeout.
    page.wait_for_timeout(2800)
    assert owner_state(page)["selected"] == "folders"
    assert page.locator('#gptlm-tbody [data-open-file][title="Notes.txt"]').count() == 1
    page.locator('#gptlm-tbody [data-open-file][title="Research"]').click()
    assert page.locator('#gptlm-tbody [data-open-file][title="Screenshot.png"]').count() == 1
    page.locator('#gptlm-folder-up').click()
    assert page.locator('#gptlm-tbody [data-open-file][title="Notes.txt"]').count() == 1
    page.locator('#gptlm-folder-up').click()
    assert page.locator('#gptlm-tbody [data-open-file][title="Work"]').count() == 1
    assert not errors, errors
    page.close()


def test_cached_grid_and_list_keep_folder_and_selection(browser):
    page, errors = launch_manager(browser, "all.html")
    page.locator('#gptlm-grid').click()
    assert page.locator('#gptlm-root').get_attribute('data-view') == 'grid'
    assert page.locator('#gptlm-card-grid .gptlm-card').count() >= 3
    assert page.locator('.gptlm-table').is_hidden()
    page.locator('#gptlm-card-grid .gptlm-card', has_text='Work').locator('[data-open-file]').first.click()
    assert owner_state(page)['selected'] == 'folders'
    assert page.locator('#gptlm-root').get_attribute('data-view') == 'grid'
    assert page.locator('#gptlm-card-grid .gptlm-card', has_text='Research').count() == 1
    checkbox = page.locator('#gptlm-card-grid .gptlm-card', has_text='Notes.txt').locator('input')
    checkbox.check()
    assert page.locator('#gptlm-selection').is_visible()
    page.locator('#gptlm-list').click()
    assert page.locator('#gptlm-root').get_attribute('data-view') == 'list'
    assert page.locator('.gptlm-table').is_visible()
    assert page.locator('#gptlm-tbody tr', has_text='Notes.txt').locator('input').is_checked()
    assert owner_state(page)['selected'] == 'folders'
    assert not errors, errors
    page.close()


def test_tab_navigation_uses_one_toolbar_and_preserves_every_target(browser):
    page, errors = launch_manager(browser, "all.html")
    page.evaluate('''() => {
      const native=document.querySelector('[role=tablist][aria-label="Library sections"]');
      native.addEventListener('click', event => {
        const item=event.target.closest('[role=tab]');
        if (!item) return;
        setTimeout(() => native.querySelectorAll('[role=tab]').forEach(tab =>
          tab.setAttribute('aria-selected',String(tab===item))),100);
      });
    }''')
    for tab in ('suggested', 'favorites', 'folders', 'images', 'all', 'folders'):
        page.locator(f'#gptlm-library-tabs [data-library-section="{tab}"]').click()
        page.wait_for_timeout(180)
        state = owner_state(page)
        assert state['selected'] == tab, (tab, state)
        assert state['mode'] == ('cached' if tab in ('folders', 'all') else 'hybrid'), (tab, state)
        assert page.locator('#gptlm-root').count() == 1
        assert page.locator('#gptlm-native-controls, #gptlm-native-return').count() == 0
        assert state['nativeHeaderDisplay'] == 'none'
    page.wait_for_timeout(2600)
    assert owner_state(page)['selected'] == 'folders'
    assert not errors, errors
    page.close()


def test_images_gallery_grid_and_cached_list(browser):
    page, errors = launch_manager(browser, 'images.html')
    assert owner_state(page)['selected'] == 'images'
    assert page.locator('#gptlm-grid').is_enabled()
    assert page.locator('#gptlm-list').is_enabled()
    assert page.locator('#gptlm-grid').get_attribute('aria-pressed') == 'true'
    page.locator('#gptlm-list').click()
    assert owner_state(page)['mode'] == 'cached'
    assert page.locator('#gptlm-tbody tr', has_text='Screenshot.png').count() == 1
    page.locator('#gptlm-grid').click()
    assert owner_state(page)['mode'] == 'hybrid'
    assert page.locator('#gptlm-grid').get_attribute('aria-pressed') == 'true'
    assert not errors, errors
    page.close()


def test_extension_new_does_not_reveal_second_toolbar(browser):
    page, errors = launch_manager(browser, 'all.html')
    events = page.evaluate('''() => {
      globalThis.__nativeClicks=0;
      const button=[...document.querySelectorAll('[data-sticky][data-collapsible] button[aria-haspopup="menu"]')]
        .find(x=>x.textContent.trim()==='New');
      if (!button) return false;
      button.addEventListener('click',()=>globalThis.__nativeClicks++);
      return true;
    }''')
    assert events
    page.locator('#gptlm-new').click()
    page.locator('#gptlm-new-other').click()
    assert page.evaluate('globalThis.__nativeClicks') == 1
    assert owner_state(page)['mode'] == 'cached'
    assert owner_state(page)['nativeHeaderDisplay'] == 'none'
    assert page.locator('#gptlm-root').is_visible()
    assert not errors,errors
    page.close()


def test_url_tab_is_authoritative_during_stale_react_hydration(browser):
    page, errors = launch_manager(browser, 'all.html', real_route=True)
    # React has not updated its selected button yet. A real URL transition
    # must not be overwritten by the stale native All selection.
    page.evaluate('''() => {
      history.pushState({}, '', 'about:blank?tab=favorites');
      dispatchEvent(new PopStateEvent('popstate'));
    }''')
    page.wait_for_function("document.querySelector('#gptlm-root')?.dataset.libraryTab==='favorites'")
    assert owner_state(page)['mode'] == 'hybrid'
    page.wait_for_timeout(1400)
    assert owner_state(page)['selected'] == 'favorites'
    assert not errors, errors
    page.close()


def test_real_route_click_updates_tab_without_loop(browser):
    page, errors = launch_manager(browser, 'all.html', real_route=True)
    page.evaluate('''() => {
      const native=document.querySelector('[role=tablist][aria-label="Library sections"]');
      native.addEventListener('click', event => {
        const node=event.target.closest('[role=tab]');
        if (!node) return;
        const idx=[...native.querySelectorAll('[role=tab]')].indexOf(node);
        const target=['suggested','favorites','folders','images','all'][idx];
        setTimeout(() => {
          native.querySelectorAll('[role=tab]').forEach(tab =>
            tab.setAttribute('aria-selected',String(tab===node)));
          history.pushState({}, '', 'about:blank?tab='+target);
          dispatchEvent(new PopStateEvent('popstate'));
        },75);
      });
    }''')
    for tab in ('favorites', 'images', 'folders', 'all', 'suggested'):
        page.locator(f'#gptlm-library-tabs [data-library-section="{tab}"]').click()
        page.wait_for_function(f"location.search==='?tab={tab}'")
        assert owner_state(page)['selected'] == tab
        assert owner_state(page)['mode'] == ('cached' if tab in ('all', 'folders') else 'hybrid')
    assert not errors, errors
    page.close()


def test_native_grid_toggle_does_not_immediately_revert(browser):
    page, errors = launch_manager(browser, 'suggested list.html')
    page.evaluate('''() => {
      const native=document.querySelector('[data-sticky][data-collapsible]');
      const grid=native.querySelector('[aria-label="Grid view"]');
      const list=native.querySelector('[aria-label="List view"]');
      grid.addEventListener('click', () => setTimeout(() => {
        grid.setAttribute('aria-pressed','true');
        list.setAttribute('aria-pressed','false');
      }, 200));
    }''')
    page.locator('#gptlm-grid').click()
    assert page.locator('#gptlm-grid').get_attribute('aria-pressed') == 'true'
    page.wait_for_timeout(90)
    assert page.locator('#gptlm-grid').get_attribute('aria-pressed') == 'true'
    page.wait_for_timeout(300)
    assert page.locator('#gptlm-grid').get_attribute('aria-pressed') == 'true'
    assert not errors, errors
    page.close()
