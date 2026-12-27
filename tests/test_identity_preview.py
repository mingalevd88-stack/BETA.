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
        expect(p.locator('[data-action="id-studio-category"]')).to_have_count(8)
        home=p.locator('[data-studio-category="home"]')
        expect(home).to_be_hidden()
        p.locator('[data-action="id-studio-category"][data-category="home"]').click()
        expect(home).to_be_visible()
        expect(home.locator('[data-kind="orb"]').first).to_be_visible()
        expect(home.locator('[data-kind="layout"]').first).to_be_visible()
        expect(p.locator('[data-studio-category="material"]').first).to_be_hidden()
        expect(p.locator('.id-stage')).to_be_visible()
        p.locator('[data-action="id-studio-category"][data-category="material"]').click()
        expect(home).to_be_hidden()
        p.locator('[data-action="id-studio-preset"][data-preset="deep"]').click()
        expect(p.locator('html')).to_have_attribute('data-theme','deep')
        p.wait_for_function("document.documentElement.style.getPropertyValue('--id-glass')==='0.96'")
        p.locator('[data-action="id-studio-category"][data-category="nav"]').click()
        expect(p.locator('[data-action="id-studio-category"][aria-pressed=true]')).to_have_count(1)
        expect(p.locator('[data-id-setting="idNav"]')).to_be_attached()
        expect(p.locator('[data-studio-category="material"]').first).to_be_hidden()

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
        self.assertAlmostEqual(knob.bounding_box()['width'],16,delta=.5)
        self.assertAlmostEqual(rail.bounding_box()['height'],5,delta=.5)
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
        p.locator('[data-action="id-studio-category"][data-category="home"]').click()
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
            p.locator('[data-action="id-studio-category"][data-category="home"]').click()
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
        p.locator('[data-action="id-studio-category"][data-category="home"]').click()
        p.evaluate("""()=>{
            const original=WebGLRenderingContext.prototype.drawArrays;
            WebGLRenderingContext.prototype.drawArrays=function(...args){
                original.apply(this,args);
                const host=this.canvas.parentElement;
                if(host?.classList.contains('hero-orb')){
                    const pixel=new Uint8Array(4);
                    this.readPixels(Math.floor(this.drawingBufferWidth/2),Math.floor(this.drawingBufferHeight/2),1,1,this.RGBA,this.UNSIGNED_BYTE,pixel);
                    host.dataset.testCenterAlpha=String(pixel[3]);
                }
            };
        }""")
        p.locator('[data-action="ux-choice"][data-kind="orb"][data-value="mercury"]').click()
        p.locator('#bottomnav [data-view="home"]').click()
        canvas=p.locator('.hero-orb .sig-orb-canvas')
        expect(canvas).to_be_visible()
        p.wait_for_function("""()=>{const h=document.querySelector('.hero-orb'),c=h?.querySelector('canvas');if(!c)return false;if(h.dataset.orbRenderer==='webgl')return h.dataset.testCenterAlpha==='255';if(h.dataset.orbRenderer!=='cpu-fallback')return false;return c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data[3]===255}""")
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
            self.assertEqual(shell.locator('.id-rail').bounding_box()['height'],5)
            knob=shell.locator('.id-knob').bounding_box()
            self.assertEqual(knob['width'],16)
            self.assertEqual(knob['height'],16)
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

    def test_profile_swipe_rejects_replaced_touch(self):
        p=self.page
        p.emulate_media(reduced_motion='reduce')
        p.locator('#main').evaluate("""el=>{
            const target=el.querySelector('.id-tabs');
            const touch=(id,x)=>new Touch({identifier:id,target,clientX:x,clientY:180});
            const emit=(type,touches,changedTouches)=>target.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches,changedTouches}));
            const first=touch(1,280),other=touch(2,100);
            emit('touchstart',[first],[first]);
            emit('touchmove',[other],[other]);
            emit('touchend',[],[touch(1,100)]);
        }""")
        expect(p.locator('.id-tabs [data-tab="personal"]')).to_have_attribute('aria-pressed','true')
        self.assertEqual(p.locator('#main > .id-swipe-layer').count(),0)

    def test_signature_orb_webgl_geometry(self):
        p=self.page
        p.emulate_media(reduced_motion='reduce')
        result=p.evaluate("""async()=>{
            const host=document.createElement('div');
            Object.assign(host.style,{width:'240px',height:'240px',position:'fixed',top:'0',left:'0',zIndex:'99999'});
            document.body.append(host);
            const probe=document.createElement('canvas').getContext('webgl');
            if(!probe){host.remove();return {available:false}}
            probe.getExtension('WEBGL_lose_context')?.loseContext();
            const original=WebGLRenderingContext.prototype.drawArrays;
            const samples={};
            let kind='';
            WebGLRenderingContext.prototype.drawArrays=function(...args){
                original.apply(this,args);
                if(this.canvas.parentElement!==host)return;
                const w=this.drawingBufferWidth,h=this.drawingBufferHeight,buf=new Uint8Array(w*h*4);
                this.readPixels(0,0,w,h,this.RGBA,this.UNSIGNED_BYTE,buf);
                let opaque=0;for(let i=3;i<buf.length;i+=4)if(buf[i]>0)opaque++;
                samples[kind]={coverage:opaque/(w*h),corner:buf[3],error:this.getError()};
            };
            try{
                for(const k of ['mercury','obsidian','crystal','nebula','aurora','signature','custom']){
                    kind=k;window.BetaSignatureOrb.mount(host,k,'');
                    if(host.dataset.orbRenderer!=='webgl')return {available:true,failed:k};
                    for(let i=0;i<60&&!samples[k];i++)await new Promise(r=>requestAnimationFrame(r));
                    if(!samples[k])return {available:true,failed:k};
                }
                return {available:true,samples};
            }finally{host.remove();WebGLRenderingContext.prototype.drawArrays=original}
        }""")
        if not result['available']:
            self.skipTest('WebGL unavailable in this browser')
        self.assertNotIn('failed',result)
        samples=result['samples']
        for material,sample in samples.items():
            self.assertGreater(sample['coverage'],0.03,material)
            self.assertLess(sample['coverage'],0.8,material)
            self.assertEqual(sample['corner'],0,material)
            self.assertEqual(sample['error'],0,material)
        # Both open materials must cover less area than the solid Custom sphere.
        for material in ('aurora', 'mercury'):
            self.assertLess(samples[material]['coverage'], samples['custom']['coverage'], material)

    def test_preview_version_reaches_player_and_renderer(self):
        p=self.page
        p.goto(self.base+'/app/index.html?v=qa-version')
        p.wait_for_function('window.__betaIntegration && window.__betaIntegration().playerReady')
        self.assertIn('v=qa-version',p.locator('#player-frame').get_attribute('src'))
        script=p.frame_locator('#player-frame').locator('script[src*="signature-orb.js"]')
        self.assertIn('?v=',script.get_attribute('src'))

    def test_profile_indicator_moves_before_touch_release(self):
        p=self.page
        # This case starts at the centre tab. Mid-animation grabs are tested separately.
        expect(p.locator('.id-swipe-outgoing')).to_have_count(0)
        p.emulate_media(reduced_motion='no-preference')
        p.locator('#main').evaluate("""el=>{
            const target=el.querySelector('.id-tabs');
            const t=x=>new Touch({identifier:1,target,clientX:x,clientY:180});
            const emit=(type,touches,changedTouches)=>target.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches,changedTouches}));
            emit('touchstart',[t(280)],[t(280)]);
            emit('touchmove',[t(180)],[t(180)]);
        }""")
        p.wait_for_function("""()=>{const i=document.querySelector('.id-tab-indicator');return i.style.transform.includes('translateX')&&parseFloat(i.style.transform.split('(')[1])>100}""")
        expect(p.locator('.id-tabs [data-tab="personal"]')).to_have_attribute('aria-pressed','true')
        p.locator('#main').evaluate("""el=>{const target=el.querySelector('.id-tabs');target.dispatchEvent(new TouchEvent('touchend',{bubbles:true,cancelable:true,touches:[],changedTouches:[new Touch({identifier:1,target,clientX:180,clientY:180})]}))}""")
        expect(p.locator('.id-tabs [data-tab="import"]')).to_have_attribute('aria-pressed','true')

    def test_profile_transition_has_two_moving_pages(self):
        p=self.page
        p.emulate_media(reduced_motion='no-preference')
        result=p.evaluate("""()=>{
            const root=document.querySelector('#main');
            document.querySelector('.id-tabs [data-tab="import"]').click();
            const old=root.querySelector('.id-swipe-outgoing');
            const incoming=root.querySelector('.id-swipe-layer:not(.id-swipe-outgoing)');
            const moving=node=>!!node&&node.getAnimations().some(a=>a.effect.getKeyframes().some(k=>String(k.transform||'').includes('translate3d')));
            return {old:moving(old),incoming:moving(incoming),inert:old?.inert===true};
        }""")
        self.assertEqual(result,{'old':True,'incoming':True,'inert':True})
        expect(p.locator('.id-tabs [data-tab="import"]')).to_have_attribute('aria-pressed','true')
        expect(p.locator('.id-swipe-outgoing')).to_have_count(0)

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

    def test_light_slider_thumb_is_round(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="type"]').click()
        knob=p.locator('[data-id-setting="idScale"]').locator('..').locator('.id-knob')
        shape=knob.evaluate("el=>{const s=getComputedStyle(el);return {w:el.offsetWidth,h:el.offsetHeight,r:s.borderTopLeftRadius,overflow:s.overflow}}")
        self.assertEqual(shape,{'w':16,'h':16,'r':'50%','overflow':'hidden'})

    def test_orb_reuses_identical_custom_mount_and_stops_removed_renderer(self):
        p=self.page
        p.emulate_media(reduced_motion='reduce')
        result=p.evaluate("""async()=>{
            const host=document.createElement('div');
            Object.assign(host.style,{width:'200px',height:'200px',position:'fixed',top:'0',left:'0'});
            document.body.append(host);
            const api=window.BetaSignatureOrb;
            const source='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=';
            api.mount(host,'custom',source);
            const first=host.querySelector('canvas');
            api.mount(host,'custom',source);
            const reused=host.querySelector('canvas')===first;
            const gpu=host.dataset.orbRenderer==='webgl';
            const gl=gpu?first.getContext('webgl'):null;
            api.mount(host,'obsidian','');
            const replaced=first!==host.querySelector('canvas');
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            const released=!gpu||gl.isContextLost();
            host.remove();
            return {reused,replaced,released};
        }""")
        self.assertEqual(result,{'reused':True,'replaced':True,'released':True})

    def test_orb_resumes_after_outgoing_class_removed(self):
        p=self.page
        result=p.evaluate("""async()=>{
            const wrapper=document.createElement('div'),host=document.createElement('div');
            Object.assign(wrapper.style,{position:'fixed',top:'0',left:'0',width:'128px',height:'128px'});
            Object.assign(host.style,{width:'128px',height:'128px'});
            wrapper.append(host);document.body.append(wrapper);
            try{
                window.BetaSignatureOrb.mount(host,'obsidian','');
                if(host.dataset.orbRenderer!=='webgl')return 'fallback';
                const gl=host.querySelector('canvas').getContext('webgl');
                let draws=0;const draw=gl.drawArrays.bind(gl);
                gl.drawArrays=(...args)=>{draws++;return draw(...args)};
                const wait=ms=>new Promise(r=>setTimeout(r,ms));
                await wait(180);
                wrapper.classList.add('id-swipe-outgoing');
                await wait(180);
                const paused=draws;
                await wait(180);
                if(draws!==paused)return 'not paused';
                wrapper.classList.remove('id-swipe-outgoing');
                await wait(250);
                return draws>paused?'resumed':'stalled';
            }finally{wrapper.remove()}
        }""")
        if result=='fallback':
            self.skipTest('WebGL unavailable')
        self.assertEqual(result,'resumed')

    def test_slider_fill_keeps_unscaled_rounded_caps(self):
        p=self.page
        p.locator('[data-action="id-studio-category"][data-category="material"]').click()
        shell=p.locator('[data-setting="glow"]').locator('..')
        shell.scroll_into_view_if_needed()
        rail=shell.locator('.id-rail')
        fill=shell.locator('.id-fill')
        for width in (320,393,430):
            p.set_viewport_size({'width':width,'height':852})
            shell.scroll_into_view_if_needed()
            box=rail.bounding_box()
            y=box['y']+box['height']/2
            for fraction in (.14,1):
                p.mouse.click(box['x']+box['width']*fraction,y)
                p.wait_for_function("""f=>{const rail=document.querySelector('[data-setting="glow"]').parentElement.querySelector('.id-rail');const fill=rail.querySelector('.id-fill');return Math.abs(fill.getBoundingClientRect().width/rail.getBoundingClientRect().width-f)<.025}""",arg=fraction)
                self.assertEqual(fill.evaluate("el=>getComputedStyle(el).transform"),'none')
                self.assertEqual(fill.evaluate("el=>getComputedStyle(el).borderTopLeftRadius"),'999px')

    def test_custom_orb_texture_respects_gpu_limit(self):
        p=self.page
        result=p.evaluate("""async()=>{
            const host=document.createElement('div');
            Object.assign(host.style,{width:'128px',height:'128px',position:'fixed',top:'0',left:'0'});
            document.body.append(host);
            const proto=WebGLRenderingContext.prototype, upload=proto.texImage2D, get=proto.getParameter;
            const source=document.createElement('canvas');source.width=256;source.height=128;
            source.getContext('2d').fillRect(0,0,256,128);
            let dimensions=null;
            proto.getParameter=function(key){return key===this.MAX_TEXTURE_SIZE?64:get.call(this,key)};
            proto.texImage2D=function(...args){if(args.length===6){dimensions=[args[5].width,args[5].height]}return upload.apply(this,args)};
            try{
                window.BetaSignatureOrb.mount(host,'custom',source.toDataURL());
                if(host.dataset.orbRenderer!=='webgl')return null;
                for(let i=0;i<120&&!dimensions;i++)await new Promise(r=>requestAnimationFrame(r));
                return dimensions||[];
            }finally{proto.texImage2D=upload;proto.getParameter=get;host.remove()}
        }""")
        if result is None:
            self.skipTest('WebGL unavailable')
        self.assertEqual(result,[64,32])

    def test_mercury_is_brighter_than_obsidian_gpu(self):
        p=self.page
        p.emulate_media(reduced_motion='reduce')
        result=p.evaluate("""async()=>{
            const host=document.createElement('div');
            Object.assign(host.style,{width:'128px',height:'128px',position:'fixed',top:'0',left:'0'});
            document.body.append(host);
            const proto=WebGLRenderingContext.prototype, original=proto.drawArrays;
            let sample=null;
            proto.drawArrays=function(...args){
                original.apply(this,args);
                if(this.canvas!==host.querySelector('canvas'))return;
                const pixels=new Uint8Array(this.drawingBufferWidth*this.drawingBufferHeight*4);
                this.readPixels(0,0,this.drawingBufferWidth,this.drawingBufferHeight,this.RGBA,this.UNSIGNED_BYTE,pixels);
                let sum=0,count=0;
                for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>200){sum+=(pixels[i]+pixels[i+1]+pixels[i+2])/3;count++}
                sample=count?sum/count:0;
            };
            try{
                const values={};
                for(const kind of ['mercury','obsidian','obsidian2','obsidian3','obsidian4']){
                    sample=null;window.BetaSignatureOrb.mount(host,kind,'');
                    if(host.dataset.orbRenderer!=='webgl')return null;
                    for(let i=0;i<120&&sample===null;i++)await new Promise(r=>requestAnimationFrame(r));
                    values[kind]=sample;
                }
                return values;
            }finally{proto.drawArrays=original;host.remove()}
        }""")
        if result is None:
            self.skipTest('WebGL unavailable')
        self.assertIsNotNone(result['mercury'])
        for kind in ('obsidian','obsidian2','obsidian3','obsidian4'):
            self.assertIsNotNone(result[kind])
            self.assertGreater(result['mercury'],result[kind]+35)

    def test_custom_cpu_fallback_preserves_full_photo_uv(self):
        p=self.page
        result=p.evaluate("""async()=>{
            const host=document.createElement('div');
            document.body.append(host);
            const source=document.createElement('canvas');source.width=300;source.height=100;
            const ctx=source.getContext('2d');
            ctx.fillStyle='#ff0000';ctx.fillRect(0,0,100,100);
            ctx.fillStyle='#0000ff';ctx.fillRect(100,0,100,100);
            ctx.fillStyle='#00ff00';ctx.fillRect(200,0,100,100);
            try{
                window.BetaSignatureOrb.mount(host,'custom',source.toDataURL(),true);
                const canvas=host.querySelector('canvas'),g=canvas.getContext('2d');
                for(let i=0;i<240;i++){
                    if(g.getImageData(320,320,1,1).data[3]>200)break;
                    await new Promise(r=>requestAnimationFrame(r));
                }
                // At longitude +/-60 degrees, u is 1/3 or 2/3. Sample farther out,
                // at +/-70 degrees, safely inside the outer texture thirds.
                return [51,320,589].map(x=>Array.from(g.getImageData(x,320,1,1).data));
            }finally{host.remove()}
        }""")
        for pixel in result:
            self.assertGreater(pixel[3],200)
        self.assertGreater(result[0][0],result[0][2])
        self.assertGreater(result[1][2],result[1][0])
        self.assertGreater(result[2][1],result[2][2])

    def test_orb_rotation_clock_handles_frame_jitter(self):
        p=self.page
        p.emulate_media(reduced_motion='no-preference')
        result=p.evaluate("""()=>{
            const host=document.createElement('div');
            Object.assign(host.style,{width:'128px',height:'128px',position:'fixed',top:'0',left:'0'});
            document.body.append(host);
            const raf=window.requestAnimationFrame,caf=window.cancelAnimationFrame;
            let queue=new Map(),id=0,draws=0;
            window.requestAnimationFrame=fn=>{queue.set(++id,fn);return id};
            window.cancelAnimationFrame=i=>queue.delete(i);
            try{
                window.BetaSignatureOrb.mount(host,'mercury','');
                if(host.dataset.orbRenderer!=='webgl')return null;
                const gl=host.querySelector('canvas').getContext('webgl');
                const draw=gl.drawArrays.bind(gl);
                gl.drawArrays=(...args)=>{draws++;return draw(...args)};
                for(let i=0;i<61;i++){
                    const batch=Array.from(queue.values());queue.clear();
                    for(const fn of batch)fn(100+i*16.4);
                }
                return draws;
            }finally{
                window.BetaSignatureOrb.mount(host,'original','');
                window.requestAnimationFrame=raf;window.cancelAnimationFrame=caf;host.remove();
            }
        }""")
        if result is None:
            self.skipTest('WebGL unavailable')
        self.assertGreaterEqual(result,30)
        self.assertLessEqual(result,32)

    def test_mercury_reference_has_open_volume(self):
        p=self.page
        p.emulate_media(reduced_motion='reduce')
        result=p.evaluate("""async()=>{
            const host=document.createElement('div');
            Object.assign(host.style,{width:'128px',height:'128px',position:'fixed',top:'0',left:'0'});
            document.body.append(host);
            const proto=WebGLRenderingContext.prototype,original=proto.drawArrays;
            let sample=null;
            proto.drawArrays=function(...args){
                original.apply(this,args);
                if(this.canvas!==host.querySelector('canvas'))return;
                const w=this.drawingBufferWidth,h=this.drawingBufferHeight;
                const pixels=new Uint8Array(w*h*4);
                this.readPixels(0,0,w,h,this.RGBA,this.UNSIGNED_BYTE,pixels);
                let holes=0,solid=0,outside=0;
                for(let y=0;y<h;y++)for(let x=0;x<w;x++){
                    const r=Math.hypot((x+.5-w/2)*2.15/h,(y+.5-h/2)*2.15/h);
                    const a=pixels[(y*w+x)*4+3];
                    if(r<.70){if(a===0)holes++;else solid++}
                    if(r>.83&&a>0)outside++;
                }
                sample={holes,solid,outside};
            };
            try{
                window.BetaSignatureOrb.mount(host,'mercury','');
                if(host.dataset.orbRenderer!=='webgl')return null;
                for(let i=0;i<120&&sample===null;i++)await new Promise(r=>requestAnimationFrame(r));
                return sample;
            }finally{proto.drawArrays=original;host.remove()}
        }""")
        if result is None:
            self.skipTest('WebGL unavailable')
        self.assertGreater(result['holes'],10)
        self.assertGreater(result['solid'],100)
        self.assertEqual(result['outside'],0)

    def test_mercury_geometry_changes_over_time(self):
        p=self.page
        p.emulate_media(reduced_motion='no-preference')
        result=p.evaluate("""async()=>{
            const host=document.createElement('div');
            Object.assign(host.style,{width:'128px',height:'128px',position:'fixed',top:'0',left:'0'});
            document.body.append(host);
            const proto=WebGLRenderingContext.prototype,original=proto.drawArrays;
            let first=null,changed=0,frames=0;
            proto.drawArrays=function(...args){
                original.apply(this,args);
                if(this.canvas!==host.querySelector('canvas'))return;
                const w=this.drawingBufferWidth,h=this.drawingBufferHeight;
                const pixels=new Uint8Array(w*h*4);
                this.readPixels(0,0,w,h,this.RGBA,this.UNSIGNED_BYTE,pixels);
                if(!first)first=pixels;
                else {let n=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==first[i])n++;changed=Math.max(changed,n);}
                frames++;
            };
            try{
                window.BetaSignatureOrb.mount(host,'mercury','');
                if(host.dataset.orbRenderer!=='webgl')return null;
                for(let i=0;i<180&&frames<12;i++)await new Promise(r=>requestAnimationFrame(r));
                return {frames,changed};
            }finally{proto.drawArrays=original;host.remove()}
        }""")
        if result is None:
            self.skipTest('WebGL unavailable')
        self.assertGreaterEqual(result['frames'], 2)
        self.assertGreater(result['changed'], 30)

    def test_orb_respects_gpu_viewport_limit(self):
        p=self.page
        p.emulate_media(reduced_motion='reduce')
        result=p.evaluate("""async()=>{
            const host=document.createElement('div');
            Object.assign(host.style,{width:'220px',height:'220px',position:'fixed',top:'0',left:'0'});
            document.body.append(host);
            const proto=WebGLRenderingContext.prototype,get=proto.getParameter;
            proto.getParameter=function(key){
                if(key===this.MAX_RENDERBUFFER_SIZE)return 192;
                if(key===this.MAX_VIEWPORT_DIMS)return new Int32Array([160,192]);
                return get.call(this,key);
            };
            try{
                window.BetaSignatureOrb.mount(host,'obsidian','');
                if(host.dataset.orbRenderer!=='webgl')return null;
                const canvas=host.querySelector('canvas');
                for(let i=0;i<120&&canvas.width!==160;i++)await new Promise(r=>requestAnimationFrame(r));
                return [canvas.width,canvas.height];
            }finally{proto.getParameter=get;window.BetaSignatureOrb.mount(host,'original','');host.remove()}
        }""")
        if result is None:
            self.skipTest('WebGL unavailable')
        self.assertEqual(result,[160,160])

    def test_orb_viewport_matches_actual_drawing_buffer(self):
        p=self.page
        p.emulate_media(reduced_motion='reduce')
        result=p.evaluate("""async()=>{
            const host=document.createElement('div');
            Object.assign(host.style,{width:'150px',height:'150px',position:'fixed',top:'0',left:'0'});
            document.body.append(host);
            const proto=WebGLRenderingContext.prototype,original=proto.drawArrays;
            let sample=null;
            proto.drawArrays=function(...args){
                if(this.canvas===host.querySelector('canvas')){
                    sample={viewport:Array.from(this.getParameter(this.VIEWPORT)),width:this.drawingBufferWidth,height:this.drawingBufferHeight};
                }
                original.apply(this,args);
            };
            try{
                window.BetaSignatureOrb.mount(host,'crystal','');
                if(host.dataset.orbRenderer!=='webgl')return null;
                for(let i=0;i<120&&!sample;i++)await new Promise(r=>requestAnimationFrame(r));
                return sample;
            }finally{proto.drawArrays=original;window.BetaSignatureOrb.mount(host,'original','');host.remove()}
        }""")
        if result is None:
            self.skipTest('WebGL unavailable')
        self.assertEqual(result['viewport'],[0,0,result['width'],result['height']])
