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
        nav = f.locator('#bottomnav')
        surfaces = set()
        for name in ('deep', 'metal', 'clear'):
            f.locator(f'[data-theme-id={name}]').click()
            expect(f.locator('html')).to_have_attribute('data-theme', name)
            surface = nav.evaluate('el => getComputedStyle(el).backgroundColor')
            self.assertNotEqual(surface, 'rgba(0, 0, 0, 0)')
            self.assertEqual(surface, f.locator('.id-stage-nav').evaluate('el => getComputedStyle(el).backgroundColor'))
            surfaces.add(surface)
            expect(nav.locator('button[aria-current=page]')).to_have_attribute('data-view', 'settings')
        self.assertEqual(len(surfaces), 3)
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
          for(const kind of ['mercury','obsidian','obsidian2']){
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
        self.assertNotEqual(samples[1]['hash'], samples[2]['hash'])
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
