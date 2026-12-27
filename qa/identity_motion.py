"""Compare two local app shells using Chromium touch dispatch and a timeline trace.

Usage: python qa/identity_motion.py /path/to/baseline /path/to/candidate
Numbers describe the host browser and include the cost of tracing. They are
not physical display timings. No external catalog or private photos are used.
"""
import functools
import http.server
import json
import math
from pathlib import Path
import sys
import threading
from playwright.sync_api import sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def run(browser, url, rate):
    page = browser.new_page(viewport={'width': 364, 'height': 702},
                            device_scale_factor=1, has_touch=True, is_mobile=True,
                            service_workers='block')
    page.set_default_timeout(20000)
    page.route('https://**/*', lambda r: r.fulfill(json={'data': []},
               headers={'access-control-allow-origin': '*'}))
    page.add_init_script("""if(location.pathname.endsWith('/docs/index.html')){
      localStorage['beta.player.settings']=JSON.stringify({idEase:'spring',idDuration:600,
        idGlassNav:true,idGlass:78,idTransparency:26,motion:true});
    }""")
    page.goto(url+'/app/index.html')
    page.wait_for_function("window.__betaIntegration?.().playerReady")
    f = page.query_selector('#player-frame').content_frame()
    f.wait_for_selector('.hero h1')
    # Exercise the same decode/resize/persistence path as a photo upload.
    f.locator('#wallpaperinput').set_input_files(Path(__file__).resolve().parents[1]/'docs/clear-liquid-hd(3).webp')
    f.wait_for_function("document.documentElement.classList.contains('has-wallpaper')")
    f.evaluate("""()=>{
      window.seq={};
      new PerformanceObserver(l=>{for(const e of l.getEntries()){
        for(const v of Object.values(seq))if(e.startTime>=v.start&&e.startTime<(v.end??Infinity))v.long.push(e.duration)
      }}).observe({type:'longtask'});
      window.begin=name=>new Promise(resolve=>requestAnimationFrame(t=>{
        const v=seq[name]={start:performance.now(),frames:[],long:[]};
        performance.mark('motion-start-'+name);
        let last=t;
        requestAnimationFrame(function tick(now){
          if(v.end)return;
          v.frames.push(now-last);last=now;requestAnimationFrame(tick)
        });resolve()
      }));
      window.end=name=>new Promise(resolve=>requestAnimationFrame(()=>{
        seq[name].end=performance.now();performance.mark('motion-end-'+name);resolve()
      }));
    }""")
    cdp = page.context.new_cdp_session(page)
    cdp.send('Emulation.setCPUThrottlingRate', {'rate':rate})
    events,done=[],[]
    cdp.on('Tracing.dataCollected', lambda e:events.extend(e['value']))
    cdp.on('Tracing.tracingComplete', lambda e:done.append(True))
    cdp.send('Tracing.start', {'categories':'devtools.timeline,blink.user_timing','transferMode':'ReportEvents'})

    def touch(kind,x=0,y=0):
        points=[] if kind in ('End','Cancel') else [{'id':3,'x':x,'y':y}]
        cdp.send('Input.dispatchTouchEvent',{'type':'touch'+kind,'touchPoints':points})

    def drag(start,finish,y,steps=10):
        touch('Start',start,y)
        for step in range(1,steps+1):
            touch('Move',start+(finish-start)*step/steps,y)
        touch('End')

    def nav(view):
        b=f.locator(f'#bottomnav [data-view={view}]').bounding_box()
        touch('Start',b['x']+b['width']/2,b['y']+b['height']/2)
        touch('End')
        f.wait_for_function('name=>__betaPlayerDebug().view===name',arg=view)
        page.wait_for_timeout(680)

    def measure(name,fn):
        f.evaluate('name=>begin(name)',name)
        fn()
        f.evaluate('name=>end(name)',name)

    def tabs():
        drag(290,92,212)
        page.wait_for_timeout(660)
        drag(62,246,212)
        page.wait_for_timeout(660)
        drag(292,120,212)
        page.wait_for_timeout(90)
        drag(72,238,212)
        page.wait_for_timeout(670)
        f.wait_for_selector('.id-tabs .active[data-tab=profile]')

    measure('first_nav',lambda:nav('settings'))
    measure('tabs',tabs)
    measure('repeat_nav',lambda:[nav(v) for v in ['library','search','settings']*2])
    f.locator('.id-tabs [data-tab=personal]').click()
    page.wait_for_timeout(680)
    for key,category in [('idGlass','material'),('idScale','type')]:
        f.locator(f'[data-category={category}]').click()
        page.wait_for_timeout(660)
        rail=f.locator(f'[data-id-setting={key}]').locator('..').locator('.id-rail')
        rail.evaluate("r=>r.scrollIntoView({block:'center',behavior:'instant'})")
        page.wait_for_timeout(160)
        def moves():
            for a,b in [(.18,.89),(.91,.14),(.11,.77),(.77,.42)]:
                box=rail.bounding_box()
                drag(box['x']+a*box['width'],box['x']+b*box['width'],box['y']+2,12)
                page.wait_for_timeout(50)
        measure(key,moves)
    page.wait_for_timeout(160)
    result=f.evaluate("seq")
    cdp.send('Tracing.end')
    for _ in range(100):
        if done:
            break
        page.wait_for_timeout(50)
    assert done
    page.close()
    marks={e['name']:e['ts'] for e in events if e['name'].startswith('motion-')}
    report={}
    for name,v in result.items():
        frames=sorted(v['frames'])
        t0,t1=marks['motion-start-'+name],marks['motion-end-'+name]
        tasks=[e for e in events if e['ph']=='X' and t0<=e['ts']<t1]
        # One skipped refresh or more, allowing 50% clock jitter at 60 Hz.
        late=sum(dt>25 for dt in frames)
        report[name]=dict(intervals=len(frames),
            p50=round(frames[math.ceil(.5*len(frames))-1],1),
            p95=round(frames[math.ceil(.95*len(frames))-1],1),
            over25_pct=round(100*late/len(frames),1),
            long_count=len(v['long']),long_ms=sum(v['long']),
            elapsed_ms=round((t1-t0)/1000),
            **{k:round(sum(e['dur'] for e in tasks if e['name']==k)/1000,1)
               for k in ('Layout','UpdateLayoutTree','Paint')})
    return report


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
        for rate in [1,4]:
            for root in sys.argv[1:] or [str(Path(__file__).resolve().parents[1])]:
                handler=functools.partial(Handler,directory=root)
                with http.server.ThreadingHTTPServer(('127.0.0.1',0),handler) as server:
                    threading.Thread(target=server.serve_forever,daemon=True).start()
                    try:
                        report=run(browser,f'http://127.0.0.1:{server.server_port}',rate)
                        print(json.dumps(dict(checkout=root,cpu=rate,measurements=report)),flush=True)
                    finally:
                        server.shutdown()
        browser.close()
