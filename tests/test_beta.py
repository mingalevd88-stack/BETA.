import base64
import functools
import http.server
import io
import json
import os
from pathlib import Path
import struct
import threading
import unittest
import wave
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / 'artifacts'
TRACK = {'id':'QaTrack1','title':'QA Full Song','user':{'name':'QA Artist'},'duration':185,'is_streamable':True,'is_stream_gated':False,'is_available':True,'genre':'Electronic','mood':'Peaceful'}
LOCKED = {**TRACK,'id':'QaLocked','title':'QA Locked Song','is_stream_gated':True}
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5WQAAAAASUVORK5CYII=')

def wav_bytes():
    out=io.BytesIO()
    with wave.open(out,'wb') as f:
        f.setparams((1,2,8000,0,'NONE','not compressed'))
        f.writeframes(struct.pack('<h',0)*8000*15)
    return out.getvalue()

class BetaQA(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler=functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(ROOT))
        cls.server=http.server.ThreadingHTTPServer(('127.0.0.1',0),handler)
        threading.Thread(target=cls.server.serve_forever,daemon=True).start()
        cls.base=f'http://127.0.0.1:{cls.server.server_port}'
        cls.pw=sync_playwright().start()
        try:
            args=['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']
            opts={'args':args}
            if os.getenv('CHROMIUM_PATH'): opts['executable_path']=os.environ['CHROMIUM_PATH']
            cls.browser=cls.pw.chromium.launch(**opts)
        except Exception:
            cls.pw.stop(); cls.server.shutdown(); cls.server.server_close(); raise

    @classmethod
    def tearDownClass(cls):
        cls.browser.close(); cls.pw.stop(); cls.server.shutdown(); cls.server.server_close()

    def setUp(self):
        self.context=self.browser.new_context(viewport={'width':393,'height':852},device_scale_factor=1,has_touch=True,is_mobile=True)
        self.page=self.context.new_page()
        self.page.set_default_timeout(12000)
        self.errors=[]
        self.page.on('pageerror',lambda e:self.errors.append(str(e)))
        self.offline_catalog=False
        self.context.route('**/*',self.route)

    def route(self,r):
        u=r.request.url
        if u.startswith(self.base+'/'): return r.continue_()
        if 'api.audius.co/v1/tracks/search?' in u:
            if self.offline_catalog: return r.fulfill(status=503,headers={'access-control-allow-origin':'*'},json={'error':'unavailable'})
            return r.fulfill(status=200,headers={'access-control-allow-origin':'*'},json={'data':[TRACK,LOCKED]})
        return r.abort()

    def tearDown(self):
        try:
            ARTIFACTS.mkdir(exist_ok=True)
            try: self.page.screenshot(path=str(ARTIFACTS/(self._testMethodName+'.png')),timeout=5000,animations='disabled')
            except Exception as exc: (ARTIFACTS/(self._testMethodName+'.screenshot-error.txt')).write_text(str(exc))
            (ARTIFACTS/(self._testMethodName+'.json')).write_text(json.dumps(self.errors,ensure_ascii=False))
        finally: self.context.close()

    def open_player(self):
        self.page.goto(self.base+'/app/player.html')
        self.page.wait_for_function("typeof window.__betaPlayerDebug==='function' && !!document.querySelector('#main [data-action]')")

    def debug(self,expression):
        self.page.wait_for_function(expression)

    def nav(self,view):
        self.page.locator(f'[data-action="nav"][data-view="{view}"]:visible').first.click()
        self.debug(f"window.__betaPlayerDebug().view === '{view}'")

    def test_home_mood_is_exclusive(self):
        self.open_player()
        moods=self.page.locator('#main [data-action="mood"]')
        expect(moods.first).to_be_visible()
        moods.nth(0).click(); expect(self.page.locator('#main .mood.active')).to_have_count(1)
        moods.nth(1).click(); expect(self.page.locator('#main .mood.active')).to_have_count(1)
        expect(moods.nth(1)).to_have_class(__import__('re').compile(r'\bactive\b'))
        self.assertEqual(self.errors,[])

    def test_catalog_filters_gated_track(self):
        self.open_player(); self.nav('search')
        self.page.locator('#searchInput').fill('QA Full Song')
        expect(self.page.locator('#search-results').get_by_text('QA Full Song',exact=True).first).to_be_visible()
        expect(self.page.locator('#search-results').get_by_text('QA Locked Song',exact=True)).to_have_count(0)
        self.assertEqual(self.errors,[])

    def test_catalog_failure_keeps_search_usable(self):
        self.offline_catalog=True; self.open_player(); self.nav('search')
        self.page.locator('#searchInput').fill('Offline QA')
        self.page.wait_for_function("!document.querySelector('#search-results').textContent.includes('Ищем') && document.querySelector('#search-results').textContent.trim().length>0")
        expect(self.page.locator('#searchInput')).to_be_editable()
        self.assertEqual(self.errors,[])

    def test_theme_survives_reload(self):
        self.open_player(); self.nav('settings')
        self.page.locator('[data-action="theme"][data-theme-id="deep"]').click()
        expect(self.page.locator('html')).to_have_attribute('data-theme','deep')
        self.debug("JSON.parse(localStorage.getItem('beta.player.settings')||'{}').theme==='deep'")
        self.page.reload(); expect(self.page.locator('html')).to_have_attribute('data-theme','deep')
        self.assertEqual(self.errors,[])

    def test_wallpaper_upload_reset(self):
        self.open_player(); self.nav('settings')
        self.page.locator('#wallpaperinput').set_input_files({'name':'qa.png','mimeType':'image/png','buffer':PNG})
        self.debug("document.documentElement.classList.contains('has-wallpaper') && !!localStorage.getItem('beta.signature.wallpaper')")
        self.page.locator('[data-action="wallpaper-reset"]').click()
        self.debug("!document.documentElement.classList.contains('has-wallpaper') && !localStorage.getItem('beta.signature.wallpaper')")
        self.assertEqual(self.errors,[])

    def test_local_audio_play_pause_and_eq(self):
        self.open_player()
        self.page.locator('#fileinput').set_input_files({'name':'QA Local.wav','mimeType':'audio/wav','buffer':wav_bytes()})
        self.debug('window.__betaPlayerDebug().imported >= 1')
        self.nav('library')
        self.page.locator('#main [data-action="play"]').filter(has_text='QA Local').first.click()
        self.debug("window.__betaPlayerDebug().playing && !document.querySelector('#audioLocal').paused")
        self.page.locator('#player [data-action="toggle-play"]:visible').first.click()
        self.debug("!window.__betaPlayerDebug().playing && document.querySelector('#audioLocal').paused")
        self.nav('settings'); self.page.locator('[data-action="open-eq"]').click()
        self.debug('window.__betaPlayerDebug().nowOpen')
        self.page.locator('[data-action="eq-preset"][data-value="bass"]').click()
        expect(self.page.locator('[data-eq="0"]')).to_have_value('7')
        self.assertEqual(self.errors,[])

    def test_liquid_mood_core_opens_only_its_world(self):
        self.page.goto(self.base+'/app/liquid.html')
        self.page.wait_for_function("typeof window.__betaV40==='function'")
        expect(self.page.locator('#betaTrios canvas')).to_be_visible()
        self.assertEqual(self.page.evaluate('window.__betaV40().opened'),[])
        box=self.page.locator('#betaTrios canvas').bounding_box()
        portrait=box['width']<box['height']*.9
        x=box['x']+box['width']*(.52 if portrait else .27)
        y=box['y']+box['height']*(.30 if portrait else .50)
        self.page.mouse.click(x,y); self.page.mouse.click(x,y)
        self.debug('window.__betaV40().opened.includes(0)')
        self.assertEqual(self.page.evaluate('window.__betaV40().opened'),[0])
        self.assertEqual(self.page.locator('.tag[data-type="track"]').count(),0)
        self.assertEqual(self.page.locator('.tag[data-type="artist"]').count(),0)
        self.assertEqual(self.errors,[])

    def test_identity_tabs_and_empty_player(self):
        self.page.goto(self.base+'/app/identity.html')
        self.debug("typeof window.__betaPlayerDebug==='function' && !!document.querySelector('#main [data-action]')")
        expect(self.page.locator('#player')).to_be_hidden()
        expect(self.page.locator('a.identity-link')).to_have_attribute('href','liquid.html')
        self.nav('settings')
        expect(self.page.locator('.identity-profile')).to_be_visible()
        self.page.locator('[data-identity-tab="appearance"]').click()
        expect(self.page.locator('.theme-section')).to_be_visible()
        expect(self.page.locator('.identity-profile')).to_be_hidden()
        self.page.locator('[data-identity-tab="import"]').click()
        expect(self.page.locator('#main [data-action="import"]')).to_be_visible()
        expect(self.page.locator('.theme-section')).to_be_hidden()
        # Exactly one tab must be exposed as pressed after each transition.
        for tab in ('profile', 'appearance', 'import', 'profile'):
            self.page.locator(f'[data-identity-tab="{tab}"]').click()
            expect(self.page.locator('[data-identity-tab][aria-pressed="true"]')).to_have_count(1)
            expect(self.page.locator(f'[data-identity-tab="{tab}"]')).to_have_attribute('aria-pressed','true')
            sections = self.page.locator(f'[data-identity-section="{tab}"]')
            expect(sections.first).to_be_visible()
            for section in sections.all():
                expect(section).to_be_visible()
            expect(self.page.locator(f'[data-identity-section]:not([data-identity-section="{tab}"]):visible')).to_have_count(0)
        self.assertEqual(self.errors,[])

    def test_identity_display_name_persists(self):
        self.page.goto(self.base+'/app/identity.html')
        self.debug("typeof window.__betaPlayerDebug==='function' && !!document.querySelector('#main [data-action]')")
        self.nav('settings')
        self.page.locator('#identity-name').fill('QA <Beta>')
        expect(self.page.locator('#identity-name-preview')).to_have_text('QA <Beta>')
        self.page.reload()
        self.debug("typeof window.__betaPlayerDebug==='function' && !!document.querySelector('#main [data-action]')")
        self.nav('settings')
        expect(self.page.locator('#identity-name')).to_have_value('QA <Beta>')
        self.page.locator('#identity-name').fill('')
        expect(self.page.locator('#identity-name-preview')).to_have_text('Моя Beta')
        # Clearing the name must persist, not restore the previous custom name.
        self.page.reload()
        self.debug("typeof window.__betaPlayerDebug==='function' && !!document.querySelector('#main [data-action]')")
        self.nav('settings')
        expect(self.page.locator('#identity-name')).to_have_value('')
        expect(self.page.locator('#identity-name-preview')).to_have_text('Моя Beta')
        self.assertEqual(self.errors,[])

    def test_identity_pull_down_dismisses_player(self):
        self.page.goto(self.base+'/app/identity.html')
        self.debug("typeof window.__betaPlayerDebug==='function' && !!document.querySelector('#main [data-action]')")
        self.page.locator('#fileinput').set_input_files({'name':'QA Local.wav','mimeType':'audio/wav','buffer':wav_bytes()})
        self.debug('window.__betaPlayerDebug().imported >= 1')
        self.nav('library')
        self.page.locator('#main [data-action="play"]').filter(has_text='QA Local').first.click()
        self.page.locator('#player .p-meta').click()
        self.debug('window.__betaPlayerDebug().nowOpen')
        # Synthetic touch events isolate gesture logic from native scrolling.
        gesture = """distance => {
            const body = document.querySelector('#nowbody');
            body.scrollTop = 0;
            const fire = (type, y) => {
                const touch = new Touch({identifier: 1, target: body, clientX: 120, clientY: y});
                body.dispatchEvent(new TouchEvent(type, {bubbles:true, cancelable:true,
                    touches:type==='touchend'?[]:[touch], changedTouches:[touch]}));
            };
            fire('touchstart', 200);
            fire('touchmove', 200+distance);
            fire('touchend', 200+distance);
        }"""
        self.page.evaluate("""() => {
            const body = document.querySelector('#nowbody');
            const spacer = document.createElement('div');
            spacer.style.height = '2000px';
            body.appendChild(spacer);
            body.scrollTop = 300;
            if (body.scrollTop <= 0) throw new Error('QA requires scrollable content');
            const fire = (type, y) => {
                const touch = new Touch({identifier: 2, target: body, clientX: 120, clientY: y});
                body.dispatchEvent(new TouchEvent(type, {bubbles:true, cancelable:true,
                    touches:type==='touchend'?[]:[touch], changedTouches:[touch]}));
            };
            fire('touchstart', 200);
            fire('touchmove', 360);
            fire('touchend', 360);
            if (document.querySelector('#sheet').classList.contains('swipe-settle'))
                throw new Error('Dismissal started while content was scrolled');
            spacer.remove();
            body.scrollTop = 0;
        }""")
        self.assertTrue(self.page.evaluate('window.__betaPlayerDebug().nowOpen'))
        self.page.evaluate(gesture, 20)
        self.page.wait_for_function("!document.querySelector('#sheet').classList.contains('swipe-settle')")
        self.assertTrue(self.page.evaluate('window.__betaPlayerDebug().nowOpen'))
        # Reversing a drag to its origin must restore the sheet before release.
        self.page.evaluate("""() => {
            const body = document.querySelector('#nowbody');
            const sheet = document.querySelector('#sheet');
            const fire = (type, y) => {
                const touch = new Touch({identifier: 4, target: body, clientX: 120, clientY: y});
                body.dispatchEvent(new TouchEvent(type, {bubbles:true, cancelable:true,
                    touches:type==='touchend'?[]:[touch], changedTouches:[touch]}));
            };
            fire('touchstart', 200);
            fire('touchmove', 340);
            if (!sheet.classList.contains('dragging')) throw new Error('Expected active drag');
            fire('touchmove', 200);
            if (sheet.style.transform || sheet.style.opacity || sheet.classList.contains('dragging'))
                throw new Error('Reversed gesture left sheet displaced');
            fire('touchend', 200);
        }""")
        self.assertTrue(self.page.evaluate('window.__betaPlayerDebug().nowOpen'))
        # An interrupted touch must restore the sheet without dismissing it.
        self.page.evaluate("""() => {
            const body = document.querySelector('#nowbody');
            const sheet = document.querySelector('#sheet');
            const fire = (type, y) => {
                const touch = new Touch({identifier: 3, target: body, clientX: 120, clientY: y});
                body.dispatchEvent(new TouchEvent(type, {bubbles:true, cancelable:true,
                    touches:type==='touchcancel'?[]:[touch], changedTouches:[touch]}));
            };
            fire('touchstart', 200);
            fire('touchmove', 340);
            if (!sheet.classList.contains('dragging')) throw new Error('Expected active drag');
            fire('touchcancel', 340);
            if (sheet.classList.contains('dragging') || sheet.classList.contains('swipe-settle') ||
                sheet.style.transform || sheet.style.opacity)
                throw new Error('Cancelled gesture did not restore sheet');
        }""")
        self.assertTrue(self.page.evaluate('window.__betaPlayerDebug().nowOpen'))
        # A continuous gesture may dismiss only after reaching the scroll boundary.
        self.page.evaluate("""() => {
            const body = document.querySelector('#nowbody');
            const sheet = document.querySelector('#sheet');
            const spacer = document.createElement('div');
            spacer.style.height = '2000px';
            body.appendChild(spacer);
            body.scrollTop = 300;
            if (body.scrollTop <= 0) throw new Error('Expected scrollable content');
            const fire = (type, y) => {
                const touch = new Touch({identifier: 5, target: body, clientX: 120, clientY: y});
                body.dispatchEvent(new TouchEvent(type, {bubbles:true, cancelable:true,
                    touches:type==='touchcancel'?[]:[touch], changedTouches:[touch]}));
            };
            fire('touchstart', 100);
            fire('touchmove', 250);
            if (sheet.classList.contains('dragging')) throw new Error('Drag began before boundary');
            body.scrollTop = 0;
            fire('touchmove', 270);
            const offset = new DOMMatrix(getComputedStyle(sheet).transform).m42;
            if (offset < 0 || offset > 25) throw new Error('Sheet jumped at scroll boundary');
            fire('touchmove', 390);
            if (!sheet.classList.contains('dragging')) throw new Error('Drag did not begin at boundary');
            fire('touchcancel', 390);
            spacer.remove();
        }""")
        self.assertTrue(self.page.evaluate('window.__betaPlayerDebug().nowOpen'))
        self.page.evaluate(gesture, 140)
        self.debug('!window.__betaPlayerDebug().nowOpen')
        # Reopening must not inherit the previous dismissal's inline styles.
        self.page.locator('#player .p-meta').click()
        self.debug('window.__betaPlayerDebug().nowOpen')
        expect(self.page.locator('#overlay')).to_have_attribute('aria-hidden','false')
        self.assertTrue(self.page.evaluate("""() => {
            const sheet = document.querySelector('#sheet');
            return !sheet.style.transform && !sheet.style.opacity &&
                !sheet.classList.contains('dragging') && !sheet.classList.contains('swipe-settle');
        }"""))
        self.assertEqual(self.errors,[])

if __name__=='__main__': unittest.main()
