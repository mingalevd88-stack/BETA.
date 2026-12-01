"""Regression checks for the published Identity 0.6 preview."""
import functools
import http.server
from pathlib import Path
import threading
import unittest
from playwright.sync_api import sync_playwright, expect
import os

class IdentityPreviewQA(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler=functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parents[1]))
        cls.server=http.server.ThreadingHTTPServer(('127.0.0.1',0),handler)
        threading.Thread(target=cls.server.serve_forever,daemon=True).start()
        cls.base=f'http://127.0.0.1:{cls.server.server_port}'
        cls.pw=sync_playwright().start()
        cls.browser=cls.pw.chromium.launch(**({'executable_path':os.environ['CHROMIUM_PATH']} if os.getenv('CHROMIUM_PATH') else {}))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.context=self.browser.new_context(viewport={'width':393,'height':852},has_touch=True,is_mobile=True)
        self.page=self.context.new_page()
        self.page.set_default_timeout(12000)
        self.errors=[]
        self.page.on('pageerror',lambda e:self.errors.append(str(e)))
        self.context.route('**/*',lambda r:r.continue_() if r.request.url.startswith(self.base+'/') else r.abort())
        self.page.goto(self.base+'/docs/index.html')
        self.page.locator('[data-action="nav"][data-view="settings"]:visible').first.click()
        self.page.locator('[data-action="id-profile-tab"][data-tab="personal"]').click()

    def tearDown(self):
        try:
            self.assertEqual(self.errors,[])
        finally:
            self.context.close()

    def test_font_sheet_selection_and_persistence(self):
        p=self.page
        p.locator('[data-studio-category=type]').first.wait_for(state='attached')
        p.locator('[data-action="id-studio-category"][data-category="type"]').click()
        trigger=p.get_by_role('button',name='Шрифт: Beta',exact=True)
        trigger.click()
        sheet=p.locator('#id-choice-sheet')
        expect(sheet).to_be_visible()
        sheet.get_by_role('button',name='Serif — Выразительные засечки').click()
        expect(sheet).not_to_be_visible()
        expect(p.get_by_role('button',name='Шрифт: Serif',exact=True)).to_be_visible()
        p.wait_for_function("document.documentElement.style.fontFamily.includes('Georgia')")
        p.wait_for_function("JSON.parse(localStorage.getItem('beta.player.settings')||'{}').idFont==='serif'")
        p.reload()
        p.wait_for_function("document.documentElement.style.fontFamily.includes('Georgia')")

    def test_range_continuity_and_motion_toggle(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="type"]').click()
        slider=p.locator('[data-id-setting="idScale"]')
        expect(slider).to_have_attribute('step','1')
        slider.focus()
        slider.press('ArrowRight')
        expect(p.locator('[data-id-output="idScale"]')).to_have_text('101%')
        p.wait_for_function("document.documentElement.style.getPropertyValue('--id-font')==='1.01'")
        p.locator('[data-action="id-studio-category"][data-category="motion"]').click()
        motion=p.locator('[data-action="toggle-motion"]')
        motion.click()
        expect(motion).to_have_attribute('aria-checked','false')
        expect(p.locator('html')).to_have_attribute('data-id-motion','off')
        motion.click()
        expect(motion).to_have_attribute('aria-checked','true')
        expect(p.locator('html')).to_have_attribute('data-id-motion','on')

    def test_tab_indicator_and_reduced_motion(self):
        p=self.page
        expect(p.locator('.id-tab-indicator')).to_be_visible()
        p.emulate_media(reduced_motion='reduce')
        p.locator('[data-action="id-profile-tab"][data-tab="import"]').click()
        expect(p.locator('.id-tabs')).to_have_attribute('style','--tab-index:2')
        expect(p.locator('.id-import')).to_be_visible()

    def test_studio_presets_and_groups(self):
        p=self.page
        expect(p.locator('.id-stage')).to_be_visible()
        expect(p.locator('[data-action="id-studio-category"]')).to_have_count(6)
        p.locator('[data-action="id-studio-preset"][data-preset="deep"]').click()
        expect(p.locator('html')).to_have_attribute('data-theme','deep')
        p.wait_for_function("document.documentElement.style.getPropertyValue('--id-glass')==='0.96'")
        p.locator('[data-action="id-studio-category"][data-category="nav"]').click()
        expect(p.locator('[data-action="id-studio-category"][aria-pressed=true]')).to_have_count(1)
        expect(p.locator('[data-id-setting="idNav"]')).to_be_attached()
        expect(p.locator('[data-studio-category="material"]').first).to_be_hidden()

    def test_slider_live_draft_on_next_frames(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="type"]').click()
        slider=p.locator('[data-id-setting="idScale"]')
        shell=slider.locator('..')
        shell.scroll_into_view_if_needed()
        box=shell.locator('.id-rail').bounding_box()
        y=box['y']+box['height']/2
        initial=slider.input_value()
        p.mouse.move(box['x']+box['width']*.3,y)
        p.mouse.down()
        p.mouse.move(box['x']+box['width']*.8,y)
        result=p.evaluate("""async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return document.documentElement.style.getPropertyValue('--id-font')}""")
        # Fractional CSS pixels may be rounded by the browser's pointer events.
        # Require the live draft near the target and an identical committed value.
        draft=round(float(result)*100)
        self.assertLessEqual(abs(draft-118),1)
        expect(slider).to_have_value(initial)
        p.mouse.up()
        expect(slider).to_have_value(str(draft))

    def test_live_slider_thumb_edge_tap_does_not_jump(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="motion"]').click()
        slider=p.locator('[data-id-setting="idDuration"]')
        shell=slider.locator('..')
        shell.scroll_into_view_if_needed()
        initial=slider.input_value()
        for side in (2, -2):
            box=shell.locator('.id-knob').bounding_box()
            x=box['x']+(side if side>0 else box['width']+side)
            p.mouse.click(x,box['y']+box['height']/2)
            expect(slider).to_have_value(initial)

    def test_slider_pointer_commit_and_vertical_cancel(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="type"]').click()
        slider=p.locator('[data-id-setting="idScale"]')
        shell=slider.locator('..')
        shell.scroll_into_view_if_needed()
        rail=shell.locator('.id-rail')
        box=rail.bounding_box()
        x=box['x']+box['width']*.1
        y=box['y']+box['height']/2
        initial=slider.input_value()
        p.mouse.move(x,y)
        p.mouse.down()
        expect(slider).to_have_value(initial)
        p.mouse.move(x,y+30)
        p.mouse.up()
        expect(slider).to_have_value(initial)
        p.mouse.move(x,y)
        p.mouse.down()
        p.mouse.move(box['x']+box['width']*.8,y,steps=8)
        expect(slider).to_have_value(initial)
        p.mouse.up()
        expect(slider).to_have_value('118')
        p.wait_for_function("document.documentElement.style.getPropertyValue('--id-font')==='1.18'")

    def test_compact_slider_tracks_small_pointer_moves(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="motion"]').click()
        slider=p.locator('[data-id-setting="idDuration"]')
        shell=slider.locator('..')
        shell.scroll_into_view_if_needed()
        knob=shell.locator('.id-knob')
        rail=shell.locator('.id-rail')
        self.assertAlmostEqual(knob.bounding_box()['width'],17,delta=.5)
        self.assertAlmostEqual(rail.bounding_box()['height'],3,delta=.5)
        self.assertGreaterEqual(shell.bounding_box()['height'],44)
        box=knob.bounding_box()
        center=box['x']+box['width']/2
        y=box['y']+box['height']/2
        initial=slider.input_value()
        p.mouse.move(center+3,y)
        p.mouse.down()
        try:
            for delta in (4,7,10,13,16,19,16,12,8):
                p.mouse.move(center+3+delta,y)
                p.wait_for_function("""target=>{const r=document.querySelector('[data-id-setting="idDuration"]').parentElement.querySelector('.id-knob').getBoundingClientRect();return Math.abs(r.left+r.width/2-target)<2}""",arg=center+delta)
                expect(slider).to_have_value(initial)
        finally:
            p.mouse.up()
        self.assertNotEqual(initial,slider.input_value())

    def test_live_app_draft_and_cancelled(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="type"]').click()
        slider=p.locator('[data-id-setting="idScale"]')
        shell=slider.locator('..')
        shell.scroll_into_view_if_needed()
        box=shell.locator('.id-rail').bounding_box()
        x=box['x']+box['width']*.1
        y=box['y']+box['height']/2
        initial=slider.input_value()
        root=p.evaluate("document.documentElement.style.getPropertyValue('--id-font')")
        p.mouse.move(x,y)
        p.mouse.down()
        p.mouse.move(box['x']+box['width']*.8,y,steps=8)
        p.wait_for_function("document.querySelector('.id-stage').style.getPropertyValue('--id-font')==='1.18'")
        expect(slider).to_have_value(initial)
        p.wait_for_function("document.documentElement.style.getPropertyValue('--id-font')==='1.18'")
        shell.evaluate("(el) => el.dispatchEvent(new PointerEvent('pointercancel',{pointerId:1,bubbles:true}))")
        p.mouse.up()
        expect(slider).to_have_value(initial)
        p.wait_for_function("!document.querySelector('.id-stage').style.getPropertyValue('--id-font')")
        self.assertEqual(root,p.evaluate("document.documentElement.style.getPropertyValue('--id-font')"))

    def test_discover_and_layout_preferences(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="material"]').click()
        p.locator('[data-action="ux-choice"][data-kind="layout"][data-value="list"]').click()
        expect(p.locator('html')).to_have_attribute('data-ux-layout','list')
        p.locator('[data-action="ux-choice"][data-kind="orb"][data-value="nebula"]').click()
        expect(p.locator('html')).to_have_attribute('data-ux-orb','nebula')
        p.locator('[data-action="nav"][data-view="home"]:visible').first.click()
        expect(p.locator('#bottomnav .id-nav-light')).to_be_visible()
        p.get_by_role('button',name='Смотреть больше').click()
        expect(p.get_by_role('button',name='Жанр: Все жанры')).to_be_visible()
        expect(p.get_by_role('button',name='Настроение: Любое')).to_be_visible()
        self.assertEqual(p.evaluate("window.__betaPlayerDebug().view"),'discover')
        p.reload()
        expect(p.locator('html')).to_have_attribute('data-ux-layout','list')
        expect(p.locator('html')).to_have_attribute('data-ux-orb','nebula')

    def test_signature_mobile_bounds_and_navigation(self):
        p=self.page
        for width in (320,360,393,430):
            p.set_viewport_size({'width':width,'height':852})
            p.locator('[data-action="id-studio-category"][data-category="type"]').click()
            p.locator('[data-id-setting="idScale"]').evaluate("(el)=>{el.value=125;el.dispatchEvent(new Event('input',{bubbles:true}))}")
            p.locator('[data-id-setting="idRadius"]').evaluate("(el)=>{el.value=32;el.dispatchEvent(new Event('input',{bubbles:true}))}")
            p.wait_for_function("document.documentElement.style.getPropertyValue('--id-font')==='1.25'")
            p.locator('[data-action="id-studio-category"][data-category="material"]').click()
            group=p.locator('.setting-group:has(.ux-choices)')
            expect(group).to_be_visible()
            self.assertTrue(group.evaluate("""el=>{const r=el.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth+1 && [...el.querySelectorAll('.ux-choices button,[data-action=ux-orb-upload]')].every(b=>{const t=b.getBoundingClientRect();return t.left>=r.left && t.right<=r.right+1})}"""))
            self.assertTrue(group.evaluate("""el=>[...el.querySelectorAll('.setting-row')].every(row=>{let a=row.firstElementChild.getBoundingClientRect(),b=row.lastElementChild.getBoundingClientRect();return b.top>=a.bottom-1})"""))
            self.assertTrue(p.locator('#main').evaluate("el=>el.scrollWidth<=el.clientWidth+1"))
        p.locator('#bottomnav [data-view="home"]').click()
        p.locator('#bottomnav [data-view="search"]').click()
        p.locator('#bottomnav [data-view="library"]').click()
        p.locator('#bottomnav [data-view="settings"]').click()
        p.wait_for_function("""()=>{let n=document.querySelector('#bottomnav').getBoundingClientRect(),a=document.querySelector('#bottomnav .id-nav-light').getBoundingClientRect();return a.left>=n.left && a.right<=n.right+1 && Math.abs(a.right-n.right)<15}""")
        self.assertTrue(p.locator('#main').evaluate("el=>el.getBoundingClientRect().bottom<=document.querySelector('#bottomnav').getBoundingClientRect().top+1"))

    def test_signature_navigation_labels_at_accessibility_limits(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="type"]').click()
        p.locator('[data-id-setting="idScale"]').evaluate("(el)=>{el.value=125;el.dispatchEvent(new Event('input',{bubbles:true}))}")
        p.locator('[data-action="id-studio-category"][data-category="nav"]').click()
        for key,value in (('idNav',54),('idIcon',28)):
            p.locator('[data-id-setting="'+key+'"]').evaluate("(el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}))}",value)
        p.wait_for_function("""()=>{let s=document.documentElement.style;return s.getPropertyValue('--id-font')==='1.25'&&s.getPropertyValue('--id-icon')==='28px'&&s.getPropertyValue('--id-nav')==='54px'}""")
        for width in (320,360,393,430):
            p.set_viewport_size({'width':width,'height':852})
            self.assertTrue(p.locator('#bottomnav').evaluate("""nav=>{let n=nav.getBoundingClientRect();return [...nav.querySelectorAll('button')].every(b=>{let label=b.querySelector('span'),r=label.getBoundingClientRect(),br=b.getBoundingClientRect(),svg=b.querySelector('svg').getBoundingClientRect();return r.width>0&&r.height>0&&label.scrollWidth<=label.clientWidth+1&&label.scrollHeight<=label.clientHeight+1&&r.top>=svg.bottom-1&&r.bottom<=br.bottom+1&&r.left>=br.left-1&&r.right<=br.right+1&&br.bottom<=n.bottom+1&&getComputedStyle(label).textOverflow!=='ellipsis'})}"""))
            self.assertTrue(p.locator('#main').evaluate("el=>el.getBoundingClientRect().bottom<=document.querySelector('#bottomnav').getBoundingClientRect().top+1"))

    def test_signature_filter_sheet_and_orb(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="material"]').click()
        p.locator('[data-action="ux-choice"][data-kind="orb"][data-value="mercury"]').click()
        p.locator('#bottomnav [data-view="home"]').click()
        canvas=p.locator('.sig-orb-canvas')
        expect(canvas).to_be_visible()
        p.wait_for_function("""()=>{let c=document.querySelector('.sig-orb-canvas');return c&&c.getContext('2d').getImageData(320,320,1,1).data[3]===255}""")
        p.get_by_role('button',name='Смотреть больше').click()
        p.get_by_role('button',name='Жанр: Все жанры').click()
        expect(p.locator('#id-choice-sheet')).to_be_visible()
        expect(p.get_by_role('searchbox',name='Поиск жанра')).to_be_visible()
        p.get_by_role('button',name='Закрыть',exact=True).click()
        expect(p.locator('#id-choice-sheet')).not_to_be_visible()
        p.get_by_role('button',name='Настроение: Любое').click()
        expect(p.get_by_role('searchbox',name='Поиск настроения')).to_be_visible()
        p.get_by_role('searchbox',name='Поиск настроения').fill('Ностальгия')
        p.locator('#id-choice-sheet').get_by_role('button',name='Ностальгия').click()
        expect(p.locator('#id-choice-sheet')).not_to_be_visible()
        expect(p.get_by_role('button',name='Настроение: Ностальгия')).to_be_visible()

    def test_signature_compact_slider_geometry(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="type"]').click()
        shell=p.locator('[data-id-setting="idScale"]').locator('..')
        for width in (320,360,393,430):
            p.set_viewport_size({'width':width,'height':852})
            shell.scroll_into_view_if_needed()
            self.assertEqual(shell.bounding_box()['height'],44)
            self.assertEqual(shell.locator('.id-rail').bounding_box()['height'],3)
            knob=shell.locator('.id-knob').bounding_box()
            self.assertEqual(knob['width'],17)
            self.assertEqual(knob['height'],17)
            self.assertEqual(shell.evaluate("el=>getComputedStyle(el).touchAction"),'pan-y')


    def test_signature_vertical_slider_gesture_does_not_change_value(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="type"]').click()
        slider=p.locator('[data-id-setting="idScale"]')
        shell=slider.locator('..')
        shell.scroll_into_view_if_needed()
        box=shell.locator('.id-rail').bounding_box()
        initial=slider.input_value()
        root=p.evaluate("document.documentElement.style.getPropertyValue('--id-font')")
        x=box['x']+box['width']*.5
        y=box['y']+box['height']/2
        p.mouse.move(x,y)
        p.mouse.down()
        p.mouse.move(x+1,y+24)
        p.mouse.up()
        expect(slider).to_have_value(initial)
        self.assertEqual(root,p.evaluate("document.documentElement.style.getPropertyValue('--id-font')"))
