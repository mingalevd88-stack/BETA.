"""Regression tests for the unified preview. BETA_BROWSER=webkit runs the same flows in WebKit."""
import functools
import hashlib
import http.server
import io
import math
import os
from pathlib import Path
import struct
import threading
import unittest
import wave

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ENGINE = os.environ.get('BETA_BROWSER', 'chromium')


def tone():
    data = io.BytesIO()
    with wave.open(data, 'wb') as audio:
        audio.setparams((1, 2, 8000, 0, 'NONE', 'not compressed'))
        second = b''.join(struct.pack('<h', int(1800 * math.sin(i * math.pi * .11))) for i in range(8000))
        audio.writeframes(second * 30)
    return data.getvalue()


class MobilePreview(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
        cls.server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.base = f'http://127.0.0.1:{cls.server.server_port}'
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server.shutdown)
        cls.pw = sync_playwright().start()
        cls.addClassCleanup(cls.pw.stop)
        opts = {'args': ['--enable-unsafe-swiftshader']} if ENGINE == 'chromium' else {}
        cls.browser = getattr(cls.pw, ENGINE).launch(**opts)
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.errors = []
        # A controlling worker can bypass Playwright's catalog fixtures.
        offline = self._testMethodName == 'test_installed_shell_works_after_server_stops'
        self.page = self.browser.new_page(viewport={'width': 320, 'height': 640},
                                          has_touch=True, is_mobile=True,
                                          service_workers='allow' if offline else 'block')
        self.addCleanup(self.page.close)
        self.page.set_default_timeout(16000)
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: self.errors.append(m.text) if m.type == 'error' else None)
        if offline:
            self.page.add_init_script("""{
                const request = window.fetch;
                window.fetch = (url, options) => String(url).startsWith('https://api.audius.co/')
                  ? Promise.resolve(new Response('{"data":[]}')) : request(url, options);
            }""")
        else:
            self.page.route('https://**/*', self.route)

    def route(self, route):
        url = route.request.url
        if url == 'https://art.example.org/missing.jpg':
            self.cover_requests += 1
            route.fulfill(content_type='application/json', body='"database not healthy"')
            return
        tracks = [{'id': f'qa{i}', 'user': {'name': 'Artist'}, 'title': f'Preview {i}',
                   'duration': 150, 'is_available': True, 'is_streamable': True,
                   'genre': 'Ambient'} for i in range(16)]
        if hasattr(self, 'cover_requests'):
            tracks[0]['artwork'] = {'480x480': 'https://art.example.org/missing.jpg'}
        response = {'data': tracks} if 'audius' in url else []
        route.fulfill(json=response, headers={'access-control-allow-origin': '*'})

    def tearDown(self):
        self.assertEqual(self.errors, [])

    def open(self):
        self.page.goto(self.base + '/app/index.html')
        self.page.wait_for_function('window.__betaIntegration?.().playerReady')
        self.f = self.page.query_selector('#player-frame').content_frame()
        self.f.wait_for_selector('.hero h1')

    def nav(self, name):
        self.f.locator(f'#bottomnav [data-view="{name}"]').click()
        self.f.wait_for_function(f'window.__betaPlayerDebug().view==="{name}"')
        self.assertTrue(self.f.locator('#main').evaluate("""m=>{
            const bar=document.querySelector('#player').clientHeight?'#player':'#bottomnav';
            return m.scrollWidth<=m.clientWidth+1&&m.getBoundingClientRect().bottom<=
                   document.querySelector(bar).getBoundingClientRect().top+1
        }"""), name)

    def swipe(self, target, dx=0, dy=0):
        # WebKit doesn't expose a constructible Touch. Both engines exercise
        # the same gesture listeners with a continuous touch identifier.
        self.f.locator(target).evaluate("""(el,[dx,dy])=>{
          for(const [type,k] of [['start',0],['move',.35],['move',1],['end',1]]){
            const t={identifier:7,clientX:160+dx*k,clientY:75+dy*k};
            const event=new Event('touch'+type,{bubbles:true,cancelable:true});
            Object.assign(event,{touches:type==='end'?[]:[t],changedTouches:[t]});
            el.dispatchEvent(event);
          }
        }""", [dx, dy])

    def test_install_guide_and_standalone_launch(self):
        page = self.page
        url = self.base + '/app/index.html'
        page.goto(url + '?v=qa#install')
        expect(page.locator('#install')).to_be_visible()
        self.assertEqual(page.url, url + '?v=qa')
        self.assertTrue(page.locator('#install').evaluate('d=>d.scrollWidth<=d.clientWidth'))
        page.locator('#install-dismiss').click()
        page.wait_for_function('window.__betaIntegration?.().playerReady')
        self.f = page.query_selector('#player-frame').content_frame()
        self.nav('settings')
        button = self.f.locator('[data-action=beta-install]')
        button.click()
        expect(page.locator('#install')).to_be_visible()
        page.evaluate("""()=>{
          const event=new Event('beforeinstallprompt',{cancelable:true});
          event.prompt=()=>{window.prompted=true};
          event.userChoice=Promise.resolve({outcome:'dismissed'});
          window.dispatchEvent(event);
        }""")
        page.locator('#install-native').click()
        self.assertTrue(page.evaluate('window.prompted'))
        expect(page.locator('#install-native')).to_be_hidden()
        page.evaluate("window.dispatchEvent(new Event('appinstalled'))")
        expect(button).to_have_count(0)
        expect(page.locator('#install')).to_be_hidden()
        page.add_init_script("Object.defineProperty(navigator,'standalone',{value:true})")
        page.goto(url + '#install')
        page.wait_for_function('window.__betaIntegration?.().playerReady')
        expect(page.locator('#install')).to_be_hidden()
        self.f = page.query_selector('#player-frame').content_frame()
        self.nav('settings')
        expect(self.f.locator('[data-action=beta-install]')).to_have_count(0)

    def test_installed_shell_works_after_server_stops(self):
        page = self.page
        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
        with http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            url = f'http://127.0.0.1:{server.server_port}/app/index.html'
            try:
                page.goto(url + '?v=first')
                page.wait_for_function('navigator.serviceWorker.controller?.state==="activated"')
                spec = page.evaluate("""async()=>{
                  const link=document.querySelector('link[rel=manifest]');
                  const m=await (await fetch(link.href)).json();
                  const icons=m.icons.map(i=>new URL(i.src,link.href).href);
                  icons.push(document.querySelector('link[rel=apple-touch-icon]').href);
                  const sizes=await Promise.all(icons.map(async src=>{
                    const i=new Image();i.src=src;await i.decode();return [i.width,i.height];
                  }));
                  return [m.display,new URL(m.start_url,link.href).href,sizes];
                }""")
                self.assertEqual(spec, ['standalone', url, [[192, 192], [512, 512], [512, 512], [180, 180]]])
                page.goto('about:blank')
            finally:
                server.shutdown()
        response = page.goto(url)
        self.assertTrue(response.from_service_worker)
        page.wait_for_function('window.__betaIntegration?.().playerReady')
        self.f = page.query_selector('#player-frame').content_frame()
        self.assertTrue(self.f.evaluate('!!window.BetaSignatureOrb'))
        self.f.locator('[data-action=beta-open-world]').first.click()
        page.wait_for_function('window.__betaIntegration().liquidReady')
        page.locator('#back').click()
        self.nav('library')

    def test_unavailable_catalog_art_uses_existing_placeholder(self):
        self.cover_requests = 0
        self.open()
        tile = self.f.locator('.song-card[data-id="au:qa0"] .song-art')
        expect(tile.locator('.art-glyph')).to_have_text('A')
        self.assertEqual(self.cover_requests, 1)
        self.nav('library')
        self.nav('home')
        expect(tile.locator('img')).to_have_count(0)
        expect(tile.locator('.art-glyph')).to_have_text('A')
        self.assertEqual(self.cover_requests, 1)

    def test_theme_profile_live_glass_and_discover(self):
        self.open()
        f = self.f
        f.locator('.mood').nth(1).click()
        f.get_by_text('Смотреть больше').click()
        expect(f.locator('.ux-filter [data-ux-filter=mood]')).to_have_value('Грусть')
        expect(f.locator('.song-card').nth(10)).to_be_visible()
        for view in ('search', 'library', 'settings'):
            self.nav(view)
        for dx, tab in ((-110, 'personal'), (-110, 'import'), (110, 'personal')):
            self.swipe('.id-tabs', dx=dx)
            expect(f.locator('.id-tabs button.active')).to_have_attribute('data-tab', tab)
            expect(f.locator('.id-swipe-outgoing')).to_have_count(0)
        for name in ('deep', 'metal', 'clear'):
            f.locator(f'[data-theme-id={name}]').click()
            expect(f.locator('html')).to_have_attribute('data-theme', name)
        glass = f.locator('[data-id-setting=idGlass]')
        rail = glass.locator('..').locator('.id-rail')
        rail.scroll_into_view_if_needed()
        box = rail.bounding_box()
        bg = "getComputedStyle(document.querySelector('.id-stage')).backgroundColor"
        before = f.evaluate(bg)
        initial = glass.input_value()
        x, y = box['x'], box['y'] + box['height']/2
        self.page.mouse.move(x + box['width']*.45, y)
        self.page.mouse.down()
        self.page.mouse.move(x + box['width']*.12, y, steps=4)
        f.wait_for_function(f'color=>{bg}!==color', arg=before)
        expect(glass).to_have_value(initial)
        self.page.mouse.up()
        value = glass.input_value()
        self.assertNotEqual(initial, value)
        self.open()
        expect(self.f.locator('html')).to_have_attribute('data-theme', 'clear')
        expect(self.f.locator('.mood.active')).to_have_text('Грусть')
        self.assertEqual(self.f.evaluate('JSON.parse(localStorage["beta.player.settings"]).idGlass'), int(value))

    def test_real_audio_player_swipe_like_and_reopen(self):
        self.page.add_init_script("""if(location.pathname.endsWith('/docs/index.html')){
          localStorage.setItem('beta.ux.v1',JSON.stringify({orb:'mercury'}));
          window.draws=0;
          const proto=WebGLRenderingContext.prototype,original=proto.drawArrays;
          proto.drawArrays=function(...args){draws++;return original.apply(this,args)};
        }""")
        self.open()
        f = self.f
        f.locator('#fileinput').set_input_files({'name': 'Beta - Pulse.wav', 'mimeType': 'audio/wav', 'buffer': tone()})
        f.wait_for_function('window.__betaPlayerDebug().imported===1')
        self.nav('library')
        f.locator('#main [data-action=play]').filter(has_text='Pulse').first.click()
        f.wait_for_function('!document.querySelector("#audioLocal").paused && document.querySelector("#audioLocal").currentTime>.18')
        self.nav('home')
        f.wait_for_function('draws>0')
        f.locator('#player .p-meta').click()
        n = f.evaluate('draws')
        f.locator('[data-action=now-toggle]').click()
        f.wait_for_function('document.querySelector("#audioLocal").paused && !window.__betaPlayerDebug().playing')
        f.locator('[data-action=now-tab][data-tab=eq]').click()
        info = f.locator('.np-info')
        cover = f.locator('.disc-scene')
        self.assertTrue(info.evaluate('e=>e.scrollWidth<=e.clientWidth'))
        y = cover.bounding_box()['y']
        self.assertGreater(info.evaluate('e=>e.scrollTop= Math.min(90,e.scrollHeight-e.clientHeight)'), 0)
        self.assertAlmostEqual(y, cover.bounding_box()['y'], delta=1)
        self.swipe('.np-title', dy=165)
        self.assertTrue(f.evaluate('window.__betaPlayerDebug().nowOpen'))
        f.locator('.np-actions [data-action=like-current]').click()
        self.assertEqual(f.evaluate('draws'), n)
        self.swipe('.sheet-heading', dy=165)
        f.wait_for_function('n=>draws>n', arg=n)
        f.wait_for_function('!window.__betaPlayerDebug().nowOpen')
        self.open()
        self.f.wait_for_function('window.__betaPlayerDebug().imported===1 && window.__betaPlayerDebug().liked===1')
        self.nav('library')
        expect(self.f.get_by_text('Pulse', exact=True).first).to_be_visible()
        self.f.locator('#main [data-action=play]').filter(has_text='Pulse').first.click()
        self.f.wait_for_function('document.querySelector("#audioLocal").currentTime>.18')

    def test_renderer_version_and_lifecycle(self):
        self.page.add_init_script("""if(location.pathname.endsWith('/docs/index.html')){
          localStorage.setItem('beta.ux.v1',JSON.stringify({orb:'obsidian2'}));
          window.draws=window.links=0;
          for(const name of ['drawArrays','linkProgram']){
           const proto=WebGLRenderingContext.prototype,original=proto[name];
           proto[name]=function(...args){
            if(name==='linkProgram')links++;else draws++;
            return original.apply(this,args);
           };
          }
        }""")
        self.open()
        f = self.f
        def digest(asset):
            return hashlib.sha256((ROOT / asset).read_bytes()).hexdigest()[:16]

        self.assertTrue(f.url.endswith('docs/index.html?v=' + digest('docs/index.html')))
        expect(f.locator('script[src*="signature-orb"]')).to_have_attribute(
            'src', 'signature-orb.js?v=' + digest('docs/signature-orb.js'))
        expect(f.locator('link[href*="signature.css"]')).to_have_attribute(
            'href', 'signature.css?v=' + digest('docs/signature.css'))
        expect(f.locator('.hero-orb')).to_have_attribute('data-orb-renderer', 'webgl')
        f.wait_for_function('draws>2')
        for _ in range(3):
            self.nav('settings')
            f.locator('[data-tab=personal]').click()
            expect(f.locator('.id-stage-orb canvas')).to_have_count(1)
            self.nav('library')
            n = f.evaluate('draws')
            self.page.wait_for_timeout(175)
            self.assertEqual(f.evaluate('draws'), n)
            self.nav('home')
            f.wait_for_function('n=>draws>n', arg=n)
        self.assertEqual(f.evaluate('links'), 1)
        expect(f.locator('.sig-orb-canvas')).to_have_count(1)
        f.locator('#main').evaluate('el=>el.scrollTop=el.scrollHeight')
        self.page.wait_for_timeout(300)
        n = f.evaluate('draws')
        self.page.wait_for_timeout(220)
        self.assertEqual(f.evaluate('draws'), n)

    def test_fallback_shapes_and_liquid_mood(self):
        self.page.add_init_script("""const get=HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext=function(k,...a){
              return k.includes('webgl')?null:get.call(this,k,...a)
            }""")
        self.open()
        f = self.f
        samples = f.evaluate("""async()=>{
          const host=document.querySelector('.hero-orb'),rows=[];
          for(const kind of ['mercury','obsidian','obsidian2','obsidian3','obsidian4']){
            BetaSignatureOrb.mount(host,kind);
            const c=host.querySelector('canvas'),s=c.width;
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            const d=c.getContext('2d').getImageData(0,0,s,s).data;
            let holes=0,solid=0,warm=0,hash=0;
            for(let i=0;i<d.length;i+=4){
              let x=(i/4)%s,y=Math.floor(i/4/s);
              if(Math.hypot(x-s/2,y-s/2)<s*.24)d[i+3]?solid++:holes++;
              if(d[i]>d[i+2]+24&&y>s/2)warm++;
              hash=(31*hash+d[i])|0;
            }
            rows.push({holes,solid,warm,hash,mode:host.dataset.orbRenderer});
          }
          return rows
        }""")
        self.assertTrue(all(s['mode']=='cpu-fallback' and s['solid']>100 for s in samples))
        self.assertGreater(samples[0]['holes'], 100)
        self.assertEqual(len({s['hash'] for s in samples[1:]}), 4)
        for stone in samples[1:]:
            self.assertGreater(stone['warm'], 0)
            self.assertLess(stone['holes'], 40)
        for attempt in range(2):
            f.locator('[data-action=beta-open-world]').click()
            self.page.wait_for_function('window.__betaIntegration().liquidReady')
            liquid = self.page.query_selector('#liquid-frame').content_frame()
            version = hashlib.sha256((ROOT / 'app/liquid.html').read_bytes()).hexdigest()[:16]
            self.assertTrue(liquid.url.endswith('liquid.html?v=' + version))
            if not attempt:
                for _ in range(2):
                    self.page.mouse.click(166,192)
                tag = liquid.locator('.tag[data-type=mood]').first
                tag.wait_for()
                name = tag.get_attribute('title')
                tag.evaluate('el=>el.click()')
                self.assertTrue(liquid.evaluate("""()=>document.querySelector('.actions').getBoundingClientRect().bottom<=
                    document.querySelector('.saved-controls').getBoundingClientRect().top"""))
            self.assertEqual(liquid.evaluate('window.__betaV40().activeMood'), name)
            self.page.locator('#back').click()
            expect(f.locator('#liquid-selection strong')).to_have_text(name)

    def studio(self, category):
        self.nav('settings')
        self.f.locator('.id-tabs [data-tab=personal]').click()
        expect(self.f.locator('.id-swipe-outgoing')).to_have_count(0)
        self.f.locator(f'[data-category={category}]').click()

    def test_identity_profile_photos_keyboard_and_live_likes(self):
        self.page.emulate_media(reduced_motion='reduce')
        self.open()
        f = self.f
        f.locator('#fileinput').set_input_files({'name': 'Artist - Local.wav', 'mimeType': 'audio/wav', 'buffer': tone()})
        f.wait_for_function('window.__betaPlayerDebug().imported===1')
        self.nav('library')
        f.locator('.track-row [data-action=like]').first.click()
        self.nav('settings')
        expect(f.locator('.id-stats strong')).to_have_text(['1', '0', '1'])
        f.locator('[data-action=id-edit-profile]').click()
        name = 'Мой <профиль> ' + 'Я'*26
        f.locator('#id-profile-name').fill(name)
        f.locator('#id-profile-bio').fill('Музыка'*25)
        for key in ('avatar', 'cover'):
            f.locator(f'#id-{key}-file').set_input_files(ROOT / 'app/icons/beta-192.png')
            f.wait_for_function("k=>JSON.parse(localStorage['beta.identity.profile.v1'])[k].startsWith('data:image/jpeg')", arg=key)
        f.locator('[data-action=id-profile-layout][data-layout=center]').click()
        f.locator('[data-action=id-profile-done]').click()
        tab = f.locator('.id-tabs [data-tab=profile]')
        tab.press('ArrowRight')
        expect(f.locator('.id-tabs [data-tab=personal]')).to_be_focused()
        self.page.keyboard.press('End')
        expect(f.locator('.id-import')).to_be_visible()
        self.page.keyboard.press('Home')
        expect(tab).to_be_focused()
        expect(f.locator('.id-swipe-layer')).to_have_count(0)
        self.open()
        self.nav('settings')
        f = self.f
        expect(f.locator('.id-profile.has-cover .id-avatar.has-photo')).to_be_visible()
        expect(f.locator('.id-profile h2')).to_have_text(name)
        expect(f.locator('.id-profile-bio')).to_have_text('Музыка'*25)
        expect(f.locator('.id-profile')).to_have_attribute('data-layout', 'center')
        self.assertTrue(f.locator('.id-profile').evaluate('e=>e.scrollWidth<=e.clientWidth+1'))
        expect(f.locator('#id-favourites')).to_contain_text('Local')
        f.locator('#id-favourites [data-action=like]').click()
        expect(f.locator('.id-stats strong')).to_have_text(['0', '0', '1'])
        expect(f.locator('#id-favourites .track-row')).to_have_count(0)
        expect(f.locator('#id-favourites [data-view=search]')).to_be_visible()

    def test_identity_custom_reselect_materials_and_failed_image_write(self):
        self.page.emulate_media(reduced_motion='reduce')
        self.open()
        self.studio('home')
        f = self.f
        def upload(path):
            with self.page.expect_file_chooser() as picker:
                f.locator('[data-action=ux-orb-upload]').click()
            picker.value.set_files(ROOT / path)

        upload('app/icons/beta-192.png')
        custom = f.locator('[data-kind=orb][data-value=custom]')
        expect(custom).to_have_attribute('aria-pressed', 'true')
        photo = f.evaluate("JSON.parse(localStorage['beta.ux.v1']).orbPhoto")
        self.assertTrue(photo.startswith('data:image/jpeg'))
        for kind in ('signature', 'aurora', 'obsidian', 'obsidian2', 'obsidian3', 'obsidian4', 'crystal', 'original', 'custom'):
            b = f.locator(f'[data-kind=orb][data-value={kind}]')
            b.click()
            expect(b).to_have_attribute('aria-pressed', 'true')
            expect(f.locator('[data-kind=orb][aria-pressed=true]')).to_have_count(1)
            orb = f.locator('.id-stage-orb')
            self.assertEqual(orb.get_attribute('data-preview-material'), None if kind == 'original' else kind)
            expect(orb.locator('canvas')).to_have_count(0 if kind == 'original' else 1)
            self.assertEqual(f.evaluate("JSON.parse(localStorage['beta.ux.v1']).orb"), kind)
            self.nav('home')
            expect(f.locator('html')).to_have_attribute('data-ux-orb', kind)
            expect(f.locator('.hero-orb canvas')).to_have_count(0 if kind == 'original' else 1)
            self.studio('home')
        f.evaluate("""()=>{const set=Storage.prototype.setItem; Storage.prototype.setItem=function(k,v){
            if(k==='beta.ux.v1')throw new DOMException('Full','QuotaExceededError');set.call(this,k,v)}}""")
        upload('app/icons/beta-180.png')
        expect(f.locator('#toast')).to_contain_text('Не удалось сохранить')
        self.open()
        expect(self.f.locator('html')).to_have_attribute('data-ux-orb', 'custom')
        self.assertEqual(self.f.evaluate("JSON.parse(localStorage['beta.ux.v1']).orbPhoto"), photo)
        expect(self.f.locator('.hero-orb canvas')).to_have_count(1)

    def test_identity_player_live_drag_and_recovery(self):
        self.page.emulate_media(reduced_motion='reduce')
        self.open()
        f = self.f
        f.locator('#fileinput').set_input_files({'name': 'QA - Sample.wav', 'mimeType': 'audio/wav', 'buffer': tone()})
        f.wait_for_function('window.__betaPlayerDebug().imported===1')
        self.nav('library')
        f.locator('.track-row').first.click()
        expect(f.locator('#player')).to_be_visible()
        self.studio('nav')
        for key in ('idPlayer', 'idTransparency', 'idScale'):
            if key == 'idScale':
                f.locator('[data-category=type]').click()
            control = f.locator(f'[data-id-setting={key}]')
            start = control.input_value()
            rail = control.locator('..').locator('.id-rail')
            rail.evaluate("r=>r.scrollIntoView({block:'center'})")
            box = rail.bounding_box()
            mouse = self.page.mouse
            mouse.move(box['x']+box['width']*.15, box['y']+4)
            mouse.down()
            mouse.move(box['x']+box['width']*.95, box['y']+4, steps=6)
            f.wait_for_function("""key=>parseInt(document.querySelector('[data-id-output='+key+']').textContent)>
                ({idPlayer:80,idTransparency:40,idScale:119})[key]""", arg=key)
            expect(control).to_have_value(start)
            self.assertAlmostEqual(rail.bounding_box()['y'], box['y'], delta=2, msg=key)
            self.assertTrue(f.evaluate("""()=>document.querySelector('#main').getBoundingClientRect().bottom<=
                document.querySelector('#player').getBoundingClientRect().top+1"""), key)
            if key != 'idScale':
                self.assertTrue(f.evaluate("""()=>{const player=document.querySelector('#player'), sample=document.querySelector('.id-player-sample .id-stage-track');
                  return player.offsetHeight===sample.offsetHeight &&
                    getComputedStyle(player,'::before').opacity===getComputedStyle(sample,'::before').opacity}"""), key)
            else:
                self.assertGreater(f.locator('#player .p-meta strong').evaluate("e=>parseFloat(getComputedStyle(e).fontSize)"), 14)
            mouse.up()
            self.assertNotEqual(control.input_value(), start)
        self.open()
        prefs = self.f.evaluate("JSON.parse(localStorage['beta.player.settings'])")
        self.assertGreater(prefs['idPlayer'], 80)
        self.assertGreater(prefs['idTransparency'], 40)
        self.assertGreater(prefs['idScale'], 119)
        self.assertEqual(self.f.evaluate("window.__betaPlayerDebug().imported"), 1)

    def test_identity_layout_and_legacy_storage(self):
        self.page.emulate_media(reduced_motion='reduce')
        # Seed the old format before startup. A running page flushes its own
        # preferences and clock when hidden, overwriting externally injected data.
        self.page.add_init_script("""if(location.pathname.endsWith('/docs/index.html') && !localStorage['beta.player.settings']){
          localStorage['beta.player.settings']=JSON.stringify({idScale:125,idIcon:28,idNav:54,idFont:'mono',
            idRadius:32,accent:null,volume:800,idGlass:67,theme:'deep',idLabels:false,unrelated:'keep'});
          localStorage['beta.ux.v1']=JSON.stringify({orb:'crystal',layout:'list',listen:3600});
        }""")
        self.open()
        f = self.f
        expect(f.locator('#bottomnav').get_by_role('button', name='Профиль')).to_be_visible()
        expect(f.locator('html')).to_have_attribute('data-theme', 'deep')
        self.studio('material')
        expect(f.locator('[data-id-setting=idGlass]')).to_have_value('67')
        f.locator('[data-category=wallpaper]').click()
        f.locator('[data-setting=wallDark]').press('End')
        f.locator('#wallpaperinput').set_input_files(ROOT / 'app/icons/beta-192.png')
        f.wait_for_function("document.documentElement.classList.contains('has-wallpaper')")
        for width in (320, 360, 393, 430, 768, 1024, 1366):
            self.page.set_viewport_size({'width':width, 'height':568 if width<400 else 852})
            for category in ('material', 'wallpaper', 'home', 'type', 'nav', 'search', 'motion', 'sound'):
                f.locator(f'[data-category={category}]').click()
                errors = f.locator('.id-studio').evaluate("""s=>{
                  const a=s.querySelector('.id-stage').getBoundingClientRect(),
                    b=s.querySelector('.id-studio-groups').getBoundingClientRect();
                  const issues=[...s.querySelectorAll('button,.setting-group,.id-stage,.id-studio-presets,.id-studio-cats,.id-control,.theme-card strong,.theme-status')]
                    .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+2)
                    .map(el=>el.className+':'+el.innerText.slice(0,20));
                  if(Math.min(a.right,b.right)>Math.max(a.left,b.left)+1 &&
                     Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1)issues.push('preview overlap');
                  return issues
                }""")
                self.assertEqual(errors, [], (width,category,errors))
        self.page.set_viewport_size({'width':320,'height':640})
        self.open()
        f = self.f
        expect(f.locator('html')).to_have_class('has-wallpaper')
        self.assertEqual(f.evaluate("JSON.parse(localStorage['beta.player.settings']).wallDark"),90)
        self.assertEqual(f.evaluate("JSON.parse(localStorage['beta.player.settings']).unrelated"),'keep')
        self.nav('settings')
        expect(f.locator('[data-ux-listen]')).to_have_text('1 ч 0 мин')

    def test_identity_swipe_cancel_and_full_favourites(self):
        self.page.add_init_script("""if(location.pathname.endsWith('/docs/index.html')){
          const known=Array.from({length:10},(_,i)=>({id:'saved'+i,source:'audius',
            artist:'Artist',title:'Saved '+i,duration:150}));
          localStorage['beta.player.state']=JSON.stringify({known,liked:known.map(t=>t.id),
            collection:'prev',playlists:[{id:'prev',name:'Previous',ids:['saved1']}]});
          localStorage['beta.player.settings']=JSON.stringify({idScale:125,idFont:'mono'});
        }""")
        self.open()
        self.nav('settings')
        f = self.f
        tabs = f.locator('.id-tabs')
        tabs.evaluate("""el=>{for(const [type,x] of [['start',260],['move',95]]){
          const t={identifier:1,clientX:x,clientY:100},e=new Event('touch'+type,{bubbles:true,cancelable:true});
          Object.assign(e,{touches:[t],changedTouches:[t]});el.dispatchEvent(e)}}""")
        peek = f.locator('.id-swipe-peek')
        expect(peek.locator('.id-studio')).to_be_visible()
        self.assertTrue(peek.evaluate("""e=>e.inert&&!e.querySelector('[id]')&&
            e.getBoundingClientRect().left>0&&e.getBoundingClientRect().left<innerWidth"""))
        tabs.evaluate("el=>el.dispatchEvent(new Event('touchcancel',{bubbles:true}))")
        expect(f.locator('.id-swipe-peek,.id-swipe-layer')).to_have_count(0)
        expect(f.locator('#id-favourites .track-row')).to_have_count(8)
        f.locator('[data-action=id-all-likes]').click()
        expect(f.locator('[data-action=lib-tab].active')).to_have_text('Избранное')
        expect(f.locator('#main .track-row')).to_have_count(10)
        self.assertTrue(f.locator('[data-action=lib-tab]').evaluate_all(
            'buttons=>buttons.every(b=>b.scrollWidth<=b.clientWidth+1)'))

    def test_identity_wallpaper_all_views_and_undo(self):
        self.page.emulate_media(reduced_motion='reduce')
        self.open()
        self.studio('wallpaper')
        f = self.f
        expect(f.get_by_role('button', name='Фон приложения', exact=True)).to_be_visible()
        f.locator('[data-action=wallpaper-clear]').click()
        expect(f.locator('[data-wall-label]')).to_contain_text('Светлый металл')
        with self.page.expect_file_chooser() as picker:
            f.get_by_role('button', name='Своё фото', exact=True).click()
        picker.value.set_files(ROOT / 'app/icons/beta-192.png')
        expect(f.locator('[data-wall-label]')).to_contain_text('Своё фото')
        photo = f.evaluate("localStorage['beta.signature.wallpaper']")
        self.assertTrue(photo.startswith('data:image/jpeg'))
        f.locator('[data-action=wallpaper-reset]').click()
        expect(f.locator('html')).not_to_have_class('has-wallpaper')
        f.locator('.id-studio-top [data-action=id-undo]').click()
        self.assertEqual(f.evaluate("localStorage['beta.signature.wallpaper']"), photo)
        expect(f.locator('.id-wall-sample')).to_be_visible()
        def assert_photo(frame, sample=False):
            actual=frame.evaluate("""async sample=>{
                const style=sample?getComputedStyle(document.querySelector('.id-wall-sample')):
                    getComputedStyle(document.body,'::before');
                const url=style.backgroundImage.split('url("').pop().split('")')[0];
                const blob=await (await fetch(url)).blob();
                const reader=new FileReader();
                return new Promise((resolve,reject)=>{
                    reader.onload=()=>resolve(reader.result);reader.onerror=reject;
                    reader.readAsDataURL(blob)
                })
            }""",sample)
            self.assertTrue(actual==photo, 'Rendered wallpaper differs from the saved JPEG')
        assert_photo(f,True)
        self.open()
        for width,height in ((320,568),(430,890),(850,390)):
            self.page.set_viewport_size({'width':width,'height':height})
            for view in ('home','search','library','settings'):
                self.f.locator(f'[data-action=nav][data-view={view}]:visible').first.click()
                self.f.wait_for_function("v=>window.__betaPlayerDebug().view===v",arg=view)
                assert_photo(self.f)
                self.assertTrue(self.f.evaluate("""()=>{
                    const s=getComputedStyle(document.body,'::before');
                    return s.position==='fixed'&&
                      s.backgroundSize.endsWith('cover')&&s.backgroundRepeat.endsWith('no-repeat')&&
                      [s.left,s.right,s.top,s.bottom].every(v=>v==='0px')
                }"""),(width,view))

    def test_identity_glass_migration_and_appearance_undo(self):
        self.page.emulate_media(reduced_motion='reduce')
        self.open()
        f = self.f
        expect(f.locator('html')).to_have_attribute('data-id-nav-glass','on')
        self.studio('nav')
        toggle = f.locator('[data-key=idGlassNav]')
        expect(toggle).to_have_attribute('aria-checked','true')
        self.assertTrue(f.locator('#bottomnav').evaluate("e=>getComputedStyle(e).backgroundImage!=='none'"))
        toggle.click()
        expect(f.locator('html')).to_have_attribute('data-id-nav-glass','off')
        f.locator('[data-id-setting=idTransparency]').press('End')
        f.locator('[data-category=material]').click()
        f.locator('[data-id-setting=idGlass]').press('Home')
        self.open()
        f = self.f
        expect(f.locator('html')).to_have_attribute('data-id-nav-glass','off')
        self.studio('material')
        undo = f.locator('.id-studio-top [data-action=id-undo]')
        expect(undo).to_be_disabled()
        expect(f.locator('[data-id-setting=idGlass]')).to_have_value('55')
        expect(f.locator('[data-id-setting=idTransparency]')).to_have_value('50')
        expect(f.locator('.theme-section h2')).to_have_text('Стиль всего приложения')
        f.locator('[data-preset=deep]').click()
        expect(f.locator('html')).to_have_attribute('data-id-nav-glass','off')
        expect(f.locator('html')).to_have_attribute('data-theme','deep')
        undo.click()
        expect(f.locator('html')).to_have_attribute('data-theme','metal')
        expect(f.locator('[data-id-setting=idGlass]')).to_have_value('55')
        expect(undo).to_be_disabled()
        f.locator('[data-category=home]').click()
        expect(f.locator('[data-studio-category=home] h3')).to_have_text('Материал сферы')
        f.locator('[data-kind=orb][data-value=signature]').click()
        f.locator('[data-kind=orb][data-value=crystal]').click()
        undo.click()
        expect(f.locator('.id-stage-orb')).to_have_attribute('data-preview-material','signature')
        expect(f.locator('[data-value=signature]')).to_have_attribute('aria-pressed','true')
        f.locator('[data-category=material]').click()
        f.locator('[data-theme-id=clear]').click()
        expect(f.locator('.id-stage-orb')).to_have_attribute('data-preview-material','signature')
        f.locator('[data-id-setting=idGlass]').press('End')
        undo.click()
        expect(f.locator('html')).to_have_attribute('data-theme','clear')
        self.assertEqual(f.evaluate("getComputedStyle(document.querySelector('.id-stage')).getPropertyValue('--id-glass').trim()"), '0.55')
        self.open()
        prefs = self.f.evaluate("JSON.parse(localStorage['beta.player.settings'])")
        self.assertEqual((prefs['theme'],prefs['idGlass'],prefs['idGlassNav'],prefs['idTransparency']),
                         ('clear',55,False,50))
        expect(self.f.locator('html')).to_have_attribute('data-ux-orb','signature')

    def test_identity_swipe_reuses_panel_interrupt_and_scroll(self):
        self.open()
        self.nav('settings')
        f = self.f
        tabs = f.locator('.id-tabs')
        result = tabs.evaluate("""async bar=>{
          const frame=()=>new Promise(r=>requestAnimationFrame(r));
          const fire=(type,x,y=90)=>{
            const t={identifier:8,clientX:x,clientY:y},e=new Event('touch'+type,{bubbles:true,cancelable:true});
            Object.assign(e,{touches:type==='end'?[]:[t],changedTouches:[t]});
            return bar.dispatchEvent(e)
          };
          await frame();await frame();
          const main=document.querySelector('#main');
          main.scrollTop=75;
          const y=main.scrollTop;
          fire('start',240);const passive=fire('move',222,170);fire('end',220,210);
          const vertical=passive&&y>0&&main.scrollTop===y&&!main.querySelector('.id-swipe-peek');
          main.scrollTop=0;
          fire('start',260);fire('move',140);await frame();
          const preview=main.querySelector('.id-swipe-peek .id-studio');
          fire('end',130);
          const promoted=!!preview&&preview===main.querySelector('.id-studio');
          const animating=!!main.querySelector('.id-swipe-outgoing');
          fire('start',60);fire('move',155);await frame();fire('end',180);
          return [vertical,promoted,animating]
        }""")
        self.assertEqual(result,[True,True,True])
        expect(tabs.locator('[data-tab=profile]')).to_have_attribute('aria-pressed','true')
        expect(f.locator('.id-swipe-outgoing,.id-swipe-peek,.id-swipe-layer')).to_have_count(0)
        expect(f.locator('#id-profile-card')).to_have_count(1)
        self.assertTrue(f.locator('#main').evaluate("m=>m.scrollWidth===m.clientWidth"))

    def test_identity_slider_hit_area_live_cancel_and_color_undo(self):
        self.page.emulate_media(reduced_motion='reduce')
        self.open()
        self.studio('material')
        f = self.f
        glass = f.locator('[data-id-setting=idGlass]')
        shell = glass.locator('..')
        rail = shell.locator('.id-rail')
        rail.evaluate("r=>r.scrollIntoView({block:'center'})")
        self.assertGreaterEqual(shell.bounding_box()['height'],44)
        self.assertEqual(rail.bounding_box()['height'],5)
        self.assertEqual(shell.locator('.id-knob').bounding_box()['width'],16)
        self.assertEqual(shell.locator('.id-fill').evaluate("e=>getComputedStyle(e).borderTopLeftRadius"),'999px')
        box = rail.bounding_box()
        x,y = box['x']+box['width']*.2,box['y']-10
        self.page.mouse.move(x,y)
        self.page.mouse.down()
        f.wait_for_function("parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--id-glass'))<0.7")
        expect(glass).to_have_value('82')
        self.page.mouse.move(x,y-30)
        self.page.mouse.up()
        self.assertEqual(f.evaluate("document.documentElement.style.getPropertyValue('--id-glass')"),'0.82')
        undo = f.locator('.id-studio-top [data-action=id-undo]')
        expect(undo).to_be_disabled()
        picker = f.locator('[data-id-setting=accent]')
        initial = picker.input_value()
        picker.evaluate("""el=>{
          for(const value of ['#bb5588','#44aaee']){
            el.value=value; el.dispatchEvent(new Event('input',{bubbles:true}))
          }
          el.dispatchEvent(new Event('change',{bubbles:true}))
        }""")
        undo.click()
        expect(picker).to_have_value(initial)
        self.assertEqual(f.evaluate("JSON.parse(localStorage['beta.player.settings']).accent"),initial)

    def test_spring_600_horizontal_geometry_and_reversal(self):
        self.page.add_init_script("""if(location.pathname.endsWith('/docs/index.html'))
          localStorage['beta.player.settings']=JSON.stringify({motion:true,idEase:'spring',idDuration:600,idScale:125})""")
        self.open()
        self.nav('settings')
        result=self.f.locator('.id-tabs').evaluate("""async bar=>{
          const frame=()=>new Promise(r=>requestAnimationFrame(r));
          const touch=(type,x)=>{
            const t={identifier:4,clientX:x,clientY:145},e=new Event('touch'+type,{bubbles:true,cancelable:true});
            Object.assign(e,{touches:type==='end'||type==='cancel'?[]:[t],changedTouches:[t]});
            bar.dispatchEvent(e)
          };
          const main=bar.parentNode, top=bar.getBoundingClientRect().bottom;
          const gaps=[],movement=[],timing=[];
          const check=()=>{
            gaps.push(bar.getBoundingClientRect().bottom-top+22);
            for(const n of main.querySelectorAll('.id-tab-panel')){
              gaps.push(n.firstElementChild.getBoundingClientRect().top-top);
            }
          };
          const sample=async ms=>{
            const start=performance.now();
            do{await frame();check()}while(performance.now()-start<ms)
          };
          const drag=async(x,dx,stop='end')=>{
            touch('start',x);
            const node=main.querySelector('.id-tab-panel:not([inert])');
            const start=node.getBoundingClientRect().left;
            for(const step of [.25,.55,1]){
              touch('move',x+dx*step);await frame();check()
            }
            movement.push(node.getBoundingClientRect().left-start);
            touch(stop,x+dx);check();
            for(const a of node.getAnimations())timing.push(a.effect.getTiming().duration);
          };
          await sample(680);
          await drag(255,-132);await sample(100);
          const studio=main.querySelector('.id-studio');
          await drag(54,132);await sample(680);
          await drag(230,-66,'cancel');await sample(680);
          bar.querySelector('[data-tab=personal]').click();await sample(680);
          const reused=!!studio&&studio===main.querySelector('.id-studio');
          await drag(54,132);await sample(680);
          // Grab the incoming panel early, continuing in the same direction.
          bar.querySelector('[data-tab=personal]').click();
          const panel=main.querySelector('.id-tab-panel:not([inert])');
          for(const a of panel.getAnimations()){a.pause();a.currentTime=45}
          await frame();
          const x=panel.getBoundingClientRect().left;
          touch('start',240);touch('move',216);check();
          const continued=panel.getBoundingClientRect().left-x;
          touch('cancel',216);await sample(680);
          bar.querySelector('[data-tab=profile]').click();await sample(680);
          return {count:gaps.length,min:Math.min(...gaps),max:Math.max(...gaps),movement,timing,continued,reused}
        }""")
        self.assertTrue(result['reused'])
        self.assertAlmostEqual(result['continued'],-24,delta=2,msg=result)
        self.assertGreater(result['count'],45)
        self.assertAlmostEqual(result['min'],22,delta=1,msg=result)
        self.assertAlmostEqual(result['max'],22,delta=1,msg=result)
        self.assertGreaterEqual(len(result['timing']),4)
        self.assertEqual(set(result['timing']),{600})
        for actual,expected in zip(result['movement'],[-132,132,-66,132]):
            self.assertAlmostEqual(actual,expected,delta=3,msg=result)
        expect(self.f.locator('.id-tabs .active')).to_have_attribute('data-tab','profile')

    def test_repeated_live_drags_with_wallpaper(self):
        self.open()
        f=self.f
        f.locator('#wallpaperinput').set_input_files(ROOT/'docs/clear-liquid-hd(3).webp')
        f.wait_for_function("document.documentElement.classList.contains('has-wallpaper')")
        self.studio('material')
        for key,category,prop in [('idGlass','material','--id-glass'),('idScale','type','--id-font')]:
            f.locator(f'[data-category={category}]').click()
            control=f.locator(f'[data-id-setting={key}]')
            rail=control.locator('..').locator('.id-rail')
            rail.evaluate("r=>r.scrollIntoView({block:'center',behavior:'instant'})")
            lo,hi=control.evaluate('r=>[+r.min,+r.max]')
            for a,b in [(.05,.9),(.68,.1),(.37,.77),(.98,.4)]:
                box=rail.bounding_box()
                x,y=box['x'],box['y']+2
                def move(k):
                    self.page.mouse.move(round(x+k*box['width']),y)
                move(a)
                self.page.mouse.down()
                move(.54)
                f.wait_for_function("""([prop,target])=>Math.abs(
                    parseFloat(document.documentElement.style.getPropertyValue(prop))*100-target)<1.1""",
                    arg=[prop,lo+.54*(hi-lo)])
                self.assertAlmostEqual(rail.bounding_box()['y'],box['y'],delta=1.5)
                move(b)
                self.page.mouse.up()
                target=math.floor(lo+(hi-lo)*(round(x+b*box['width'])-x)/box['width']+.5)
                expect(control).to_have_value(str(target))
            f.wait_for_function("([key,target])=>JSON.parse(localStorage['beta.player.settings'])[key]===target",arg=[key,target])
            rail.evaluate("""r=>r.parentNode.addEventListener('pointerdown',e=>{
                window.dragId=e.pointerId
            },{once:true})""")
            move(.16)
            self.page.mouse.down()
            move(.82)
            f.wait_for_function("""([prop,target])=>Math.abs(
                  parseFloat(document.documentElement.style.getPropertyValue(prop))*100-target)<1.1""",
                  arg=[prop,lo+.82*(hi-lo)])
            rail.evaluate("r=>r.parentNode.dispatchEvent(new PointerEvent('pointercancel',{pointerId:dragId}))")
            self.page.mouse.up()
            expect(control).to_have_value(str(target))
            self.assertEqual(f.evaluate("p=>+document.documentElement.style.getPropertyValue(p)",prop),target/100)

    @unittest.skipUnless(ENGINE == 'chromium', 'WebGL mesh inspection uses Chromium SwiftShader')
    def test_obsidian_has_recessed_faces_and_broken_edges(self):
        self.open()
        # Inspect the actual GPU upload. A painted fault on a smooth ball
        # cannot pass, even if the still image has plenty of dark pixels.
        models = self.f.evaluate("""() => {
            const gl = WebGLRenderingContext.prototype, upload = gl.bufferData;
            const host = document.querySelector('.hero-orb'), models = [];
            gl.bufferData = function(target, data, usage) {
                if (target === this.ARRAY_BUFFER && usage === this.STATIC_DRAW) {
                    const low = new Map(), high = new Set();
                    let steps = 0;
                    // Position, normal and signed illumination, seven floats per vertex.
                    for (let i = 0; i < data.length; i += 7) {
                        const [x,y,z,a,b,c] = data.subarray(i,i+6);
                        const r = Math.hypot(x,y,z), key = [x,y,z].join(',');
                        if (r > .75) high.add(key);
                        if (r >= .69) continue;
                        const first = low.get(key);
                        if (!first) low.set(key,[a,b,c]);
                        else if (first[0]*a + first[1]*b + first[2]*c < .8) steps++;
                    }
                    models.push({deep:low.size, intact:high.size, steps, triangles:data.length/21});
                }
                return upload.call(this,target,data,usage);
            };
            try {
                for (const kind of ['obsidian','obsidian2','obsidian3','obsidian4'])
                    BetaSignatureOrb.mount(host,kind,'');
                return models;
            } finally { gl.bufferData = upload; }
        }""")
        self.assertEqual(len(models), 4)
        for model in models:
            with self.subTest(model=model):
                self.assertGreater(model['deep'], 30)
                self.assertGreater(model['intact'], model['deep'])
                self.assertGreater(model['steps'], 10)
                self.assertLess(model['triangles'], 11000)

    def test_mercury_pools_and_optical_tables(self):
        """Inspect uploaded surfaces and the actual material responses at rest."""
        self.page.emulate_media(reduced_motion='reduce')
        self.open()
        f = self.f
        metrics = f.evaluate("""async () => {
            const host = document.querySelector('.hero-orb');
            const api = BetaSignatureOrb, proto = WebGLRenderingContext.prototype;
            const upload = proto.bufferData, draw = proto.drawArrays;
            const frames = [], meshes = [];
            proto.bufferData = function(target, data, usage) {
                if(this.canvas.parentNode === host && usage === this.DYNAMIC_DRAW) {
                    let front = 0, back = 0, lip = 0;
                    for(let i = 0; i < data.length; i += 7) {
                        const z = data[i+2];
                        if(z > .4) front++;
                        if(z < -.32) back++;
                        if(Math.abs(z) < .25 && Math.abs(data[i+5]) > .65) lip++;
                    }
                    meshes.push({front,back,lip});
                }
                return upload.call(this,target,data,usage);
            };
            proto.drawArrays = function(...args) {
                const value = draw.apply(this,args);
                if(this.canvas.parentNode !== host) return value;
                const n=this.drawingBufferWidth, rgba=new Uint8Array(n*n*4);
                this.readPixels(0,0,n,n,this.RGBA,this.UNSIGNED_BYTE,rgba);
                let gaps=0, body=0;
                for(let y=0;y<n;y+=2)for(let x=0;x<n;x+=2){
                    if(Math.hypot(x-n/2,y-n/2) >= n*.29) continue;
                    if(rgba[4*(x+n*y)+3]===0) gaps++; else body++;
                }
                frames.push({gaps,body});
                return value;
            };
            try {
                for(const k of ['mercury','mercury2','mercury3','mercury4']) {
                    const count = frames.length;
                    api.mount(host,k,'');
                    if(host.dataset.orbRenderer!=='webgl') return null;
                    for(let i=0;i<100 && frames.length===count;i++) await new Promise(requestAnimationFrame);
                    if(frames.length===count) throw Error('No frame for '+k);
                }
                return {frames,meshes};
            } finally {
                proto.bufferData=upload;proto.drawArrays=draw;api.mount(host,'original','');
            }
        }""")
        if metrics is None:
            self.skipTest('WebGL unavailable')
        self.assertGreaterEqual(len(metrics['meshes']), 4)
        for mesh in metrics['meshes']:
            for key in ('front', 'back', 'lip'):
                self.assertGreater(mesh[key], 100, mesh)
        for frame in metrics['frames']:
            self.assertGreater(frame['body'], 100, frame)
            self.assertGreater(frame['gaps'], 0, frame)
        for family in ('vortex', 'pulse', 'crystal', 'custom'):
            for number in range(1, 5):
                name = f'docs/orb-fields/{family}{number}.webp'
                response = self.page.request.get(self.base + '/' + name)
                self.assertTrue(response.ok, name)
                self.assertEqual(response.body(), (ROOT / name).read_bytes())

    def test_collection_variants_legacy_ids_and_photo_projection(self):
        self.page.emulate_media(reduced_motion='reduce')
        self.page.add_init_script("""if(!localStorage['beta.ux.v1'])
          localStorage['beta.ux.v1']=JSON.stringify({orb:'aurora',layout:'list',listen:120,extra:'keep'})""")
        self.open()
        self.studio('home')
        f = self.f
        expect(f.get_by_role('button', name='Signature 2', exact=True)).to_have_attribute('aria-pressed', 'true')
        expect(f.locator('[data-kind=orb][data-value=nebula]')).to_have_count(1)
        self.assertTrue(f.locator('.orb-families button').evaluate_all("""buttons=>buttons.every(b=>{
          const r=b.getBoundingClientRect();
          return r.left>=0 && r.right<=innerWidth+1 && r.height>=44 && r.width>=43.9;
        })"""))
        with self.page.expect_file_chooser() as picker:
            f.locator('[data-action=ux-orb-upload]').click()
        picker.value.set_files(ROOT / 'app/icons/beta-192.png')
        expect(f.locator('[data-kind=orb][data-value=custom]')).to_have_attribute('aria-pressed', 'true')
        photo = f.evaluate("JSON.parse(localStorage['beta.ux.v1']).orbPhoto")
        for family in ('mercury', 'crystal', 'vortex', 'pulse', 'custom'):
            first = None
            for n in range(1, 5):
                key = family + (str(n) if n > 1 or family == 'custom' else '')
                button = f.get_by_role('button', name=f'{family.title()} {n}', exact=True)
                button.click()
                expect(button).to_have_attribute('aria-pressed', 'true')
                expect(f.locator('[data-kind=orb][aria-pressed=true]')).to_have_count(1)
                expect(f.locator('.id-stage-orb')).to_have_attribute('data-preview-material', key)
                expect(f.locator('.id-stage-orb canvas')).to_have_count(1)
                self.assertEqual(f.evaluate("JSON.parse(localStorage['beta.ux.v1']).orb"), key)
                if f.locator('.id-stage-orb').get_attribute('data-orb-renderer') == 'webgl':
                    if first is None:
                        first = f.query_selector('.id-stage-orb canvas')
                    else:
                        self.assertTrue(first.evaluate("el=>el===document.querySelector('.id-stage-orb canvas')"))
        f.locator('[data-kind=orb][data-value=custom]').click()
        for mode in ('mirror', 'wide'):
            f.locator(f'[data-kind=orbUv][data-value={mode}]').click()
            expect(f.locator('.id-stage-orb')).to_have_attribute('data-orb-uv', mode)
        f.locator('.id-studio-top [data-action=id-undo]').click()
        self.open()
        expect(self.f.locator('.hero-orb')).to_have_attribute('data-orb-uv', 'mirror')
        settings = self.f.evaluate("JSON.parse(localStorage['beta.ux.v1'])")
        self.assertEqual(settings['orb'], 'custom')
        self.assertEqual(settings['orbPhoto'], photo)
        self.assertEqual(settings['layout'], 'list')
        self.assertEqual(settings['extra'], 'keep')

    def test_search_single_focus(self):
        self.open()
        self.nav('search')
        field = self.f.locator('#searchInput')
        for method in ('tap', 'keyboard'):
            if method == 'tap':
                field.tap()
                field.fill('Demo')
            else:
                self.page.keyboard.press('Tab')
                self.page.keyboard.press('Shift+Tab')
            expect(field).to_be_focused()
            self.assertTrue(field.evaluate("""e=>{
                const box=getComputedStyle(e.closest('.search-box'));
                return getComputedStyle(e).outlineStyle==='none' && box.outlineStyle==='solid'
                  && parseFloat(box.borderRadius)>0 && parseFloat(box.outlineWidth)>=2
            }"""))

    def test_collection_distinct_animated_materials(self):
        self.page.emulate_media(reduced_motion='no-preference')
        self.open()
        f = self.f
        kinds = ['signature', 'aurora'] + [
            family + (str(n) if family == 'custom' or n > 1 else '')
            for family in ('mercury', 'crystal', 'vortex', 'pulse', 'custom')
            for n in range(1, 5)
        ]
        for cpu in (False, True):
            results = f.evaluate("""async ([kinds, cpu]) => {
                const host = document.querySelector('.hero-orb'), api = BetaSignatureOrb;
                const proto = cpu ? CanvasRenderingContext2D.prototype : WebGLRenderingContext.prototype;
                const key = cpu ? 'putImageData' : 'drawArrays', draw = proto[key];
                const results = {};
                let samples;
                proto[key] = function(...args) {
                    const result = draw.apply(this, args);
                    if (this.canvas.parentNode !== host) return result;
                    const size = this.canvas.width, pixels = cpu ? args[0].data : new Uint8Array(size*size*4);
                    if (!cpu) this.readPixels(0,0,size,size,this.RGBA,this.UNSIGNED_BYTE,pixels);
                    let hash = 0, lit = 0, clear = 0, arcs = 0;
                    for(let i=0;i<pixels.length;i+=16) {
                        if(pixels[i+3]>100 && pixels[i]+pixels[i+1]+pixels[i+2]>120) lit++;
                        const r = Math.hypot((i/4)%size-size/2,Math.floor(i/(4*size))-size/2)/size;
                        if (r>.20 && r<.33) {
                            if (!pixels[i+3]) clear++;
                            if (pixels[i+3]>90) arcs++;
                        }
                        hash = (hash*31+pixels[i]*7+pixels[i+1]*5+pixels[i+2])|0;
                    }
                    if (['signature','aurora'].includes(host.dataset.testKind)) {
                        if (!arcs || clear < size*size*.03 ||
                            pixels[(Math.floor(size/2)*size+Math.floor(size/2))*4+3]<230)
                            throw Error('Signature needs open space, rings and a solid core');
                    }
                    samples.push([hash,lit,pixels[3]]);
                    return result;
                };
                try {
                    for (const k of kinds) {
                        host.dataset.testKind = k;
                        samples = [];
                        api.mount(host,k,'',cpu);
                        if (!cpu && host.dataset.orbRenderer !== 'webgl') return {failed:k};
                        for (let i=0;i<120 && samples.length<5;i++) await new Promise(requestAnimationFrame);
                        results[k] = samples.slice(-3);
                    }
                } finally {
                    proto[key] = draw;
                    api.mount(host,'original','');
                }
                return results;
            }""", [kinds, cpu])
            self.assertNotIn('failed', results)
            self.assertEqual(len(results), len(kinds))
            for kind, samples in results.items():
                with self.subTest(kind=kind, cpu=cpu):
                    self.assertGreater(len({s[0] for s in samples}), 1)
                    self.assertTrue(all(lit > 100 and corner == 0 for _, lit, corner in samples))
            self.assertEqual(len({frames[-1][0] for frames in results.values()}), len(kinds))

    def enter_world(self):
        self.f.locator('[data-action=beta-open-world]').click()
        self.page.wait_for_function("window.__betaIntegration().liquidReady")
        expect(self.page.locator('#liquid-frame')).to_have_css('opacity', '1')
        world = self.page.query_selector('#liquid-frame').content_frame()
        expect(world.locator('#betaTrios canvas')).to_be_visible()
        return world

    def assert_home(self):
        expect(self.page.locator('#liquid-frame')).to_be_hidden()
        expect(self.page.locator('#back')).to_be_hidden()
        expect(self.f.locator('.hero h1')).to_be_visible()
        self.assertTrue(self.page.evaluate("""()=>document.elementFromPoint(160,190).id==='player-frame'"""))
        self.f.locator('.world-trigger').click(trial=True)

    def test_world_history_and_retry(self):
        self.open()
        page = self.page
        enter = self.f.locator('[data-action=beta-open-world]')
        pending = []
        page.route('**/app/liquid.html*', lambda route: pending.append(route), times=1)
        enter.click()
        page.wait_for_timeout(350)
        self.assertTrue(pending)
        expect(page.locator('#loading-world')).to_have_count(0)
        self.assertTrue(page.evaluate("()=>document.elementFromPoint(160,190).id==='player-frame'"))
        expect(self.f.locator('.hero h1')).to_be_visible()
        pending[0].fulfill(content_type='text/html', body='<p>failed</p>')
        expect(page.locator('#world-error')).to_be_visible()
        self.assert_home()
        page.locator('#retry').click()
        page.wait_for_function("window.__betaIntegration().liquidReady")
        world = page.query_selector('#liquid-frame').content_frame()
        world.evaluate("window.visitMarker=42")
        page.evaluate("history.back()")
        self.assert_home()
        for _ in range(2):
            self.assertEqual(self.enter_world().evaluate('window.visitMarker'), 42)
            page.locator('#back').tap()
            self.assert_home()
        self.nav('library')
        expect(self.f.locator('.world-list')).to_contain_text('Выбери любимых')

    def test_world_local_song_and_artist(self):
        self.open()
        f = self.f
        f.locator('.world-trigger').tap()
        expect(f.locator('#toast')).to_contain_text('выбери')
        f.locator('#fileinput').set_input_files([
            {'name': name+'.wav', 'mimeType': 'audio/wav', 'buffer': tone()}
            for name in ('Alex G - Mary', 'Alex G - Sarah', 'Mr.Kitty - After Dark',
                         'Mr.Kitty - Other', 'Alex G Band - Wrong')])
        f.wait_for_function('window.__betaPlayerDebug().imported===5')
        world = self.enter_world()
        for x, y, kind, query in [(234, 435, 'artist', 'Alex G'), (90, 384, 'track', 'After Dark')]:
            for _ in range(2):
                self.page.mouse.click(x, y)
            search = world.locator('.scene-search input')
            search.fill(query)
            world.locator('.results button').filter(has_text=query).first.click()
            tag = world.locator(f'.tag[data-type={kind}]').filter(has_text=query).first
            tag.evaluate('el=>el.click()')
            expect(world.locator(f'[data-saved-type={kind}]')).to_have_count(1)
        self.page.locator('#back').tap()
        self.assert_home()
        self.open()
        f = self.f
        self.nav('library')
        expect(f.locator('.world-list')).to_contain_text('Alex G')
        expect(f.locator('.world-song')).to_have_count(1)
        expect(f.locator('.world-song')).to_contain_text('After Dark')
        f.locator('.world-song').click()
        f.wait_for_function("document.querySelector('#audioLocal').currentTime>.12")
        self.assertEqual(f.evaluate('__betaPlayerDebug().current'), 'After Dark')
        self.nav('home')
        last = 'After Dark'
        for _ in range(3):
            f.locator('.world-trigger').tap()
            f.wait_for_function("__betaPlayerDebug().queue===3 && __betaPlayerDebug().playing")
            current = f.evaluate('__betaPlayerDebug().current')
            self.assertIn(current, ('Mary', 'Sarah', 'After Dark'))
            self.assertNotEqual(last, current)
            last = current
        before = f.locator('#audioLocal').evaluate('a=>a.currentTime')
        world = self.enter_world()
        for _ in range(2):
            self.page.mouse.click(166, 192)
        for kind in ('artist', 'track'):
            world.locator(f'[data-saved-type={kind}] .saved-remove').click()
        self.page.locator('#back').tap()
        self.assert_home()
        self.assertGreater(f.locator('#audioLocal').evaluate('a=>a.currentTime'), before)
        self.assertEqual(f.evaluate('__betaPlayerDebug().liked'), 0)
        self.open()
        self.nav('library')
        expect(self.f.locator('.world-song')).to_have_count(0)
        expect(self.f.locator('.world-list')).not_to_contain_text('Alex G')

    def test_world_verified_and_failed_sources(self):
        self.open()
        f = self.f
        f.evaluate("""localStorage.setItem('beta.liquid.selection.v1',
            JSON.stringify({v:1,artists:['Alex G','TV Girl','Radiohead','s0rrow','wifiskeleton']}))""")
        requests = []

        def fixture(route):
            url = route.request.url
            if '/stream' in url:
                requests.append(url.split('/')[-2])
                route.fulfill(body=tone() if 'good' in url else b'bad data', content_type='audio/wav')
                return
            rows = [{'id': id_, 'title': title, 'is_streamable': True,
                     'user': {'id': owner, 'name': 'Alex G', 'is_verified': verified}}
                    for id_, title, owner, verified in [
                        ('broken', 'Mary', 'a', True), ('good', 'Sarah', 'a', True),
                        ('fake', 'Sarah', 'b', False), ('wrong', 'Unrelated', 'c', True)]]
            route.fulfill(json={'data': rows}, headers={'access-control-allow-origin': '*'})

        self.page.route('https://api.audius.co/**', fixture)
        f.evaluate("Math.random=()=>.99")
        f.locator('.world-trigger').tap()
        f.wait_for_function("document.querySelector('#audioRemote').currentTime>.1")
        self.assertEqual(f.evaluate('__betaPlayerDebug().current'), 'Sarah')
        self.assertEqual(f.evaluate('__betaPlayerDebug().queue'), 1)
        self.assertIn('broken', requests)
        self.assertEqual(set(requests), {'good', 'broken'})
        f.evaluate("localStorage.setItem('beta.liquid.selection.v1',JSON.stringify({v:1,artists:['TV Girl']}))")
        f.locator('.world-trigger').tap()
        expect(f.locator('#toast')).to_contain_text('Доступных записей нет')
        self.assertTrue(f.evaluate('__betaPlayerDebug().playing'))

    def test_world_cancel_during_navigation(self):
        self.open()
        pending = []
        self.page.route('**/app/liquid.html*', lambda r: pending.append(r), times=1)
        self.f.locator('[data-action=beta-open-world]').evaluate('e=>e.click()')
        self.page.wait_for_timeout(250)
        self.assertTrue(pending)
        self.page.evaluate('history.back()')
        self.assert_home()
        if pending:
            # A late navigation must not cover the player after cancellation.
            try:
                pending[0].fulfill(body=(ROOT/'app/liquid.html').read_bytes(), content_type='text/html')
            except Exception as error:
                if 'cancel' not in str(error).lower() and 'interception' not in str(error).lower():
                    raise
        self.page.wait_for_timeout(250)
        self.assert_home()
        self.enter_world()
        self.page.evaluate('''()=>{
            document.querySelector('#back').click();
            document.querySelector('#player-frame').contentDocument.querySelector('[data-action=beta-open-world]').click();
        }''')
        self.page.wait_for_function('window.__betaIntegration().liquidReady')
        self.page.locator('#back').tap()
        self.assert_home()
