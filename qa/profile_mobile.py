"""Profile the same warmed mobile flow in one or more local BETA checkouts.

Run after installing the CI requirements and Chromium. Each argument is a
directory containing app/ and docs/. Print one JSON object per run.
"""
import collections
import functools
import http.server
import json
from pathlib import Path
import statistics
import sys
import threading

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tests"))
from test_beta import wav_bytes

PROBES = """if(location.pathname.includes('docs/')){
 localStorage.setItem('beta.ux.v1',JSON.stringify({orb:'obsidian'}));
 window.report={draws:0,programs:0,covered:0,long:[],frames:[]};
 if(window.WebGLRenderingContext)for(const k of ['drawArrays','linkProgram']){
 const orig=WebGLRenderingContext.prototype[k];WebGLRenderingContext.prototype[k]=function(...args){
 if(k==='drawArrays'){report.draws++;if(document.querySelector('#overlay.open'))report.covered++}else report.programs++;
 return orig.apply(this,args)}}
 if(PerformanceObserver.supportedEntryTypes.includes('longtask'))new PerformanceObserver(l=>report.long.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask'});
 }"""
FLOW = """async n=>{
 const wait=ms=>new Promise(r=>setTimeout(r,ms)), tick=()=>new Promise(requestAnimationFrame);
 const nav=v=>document.querySelector('#bottomnav [data-view='+v+']').click();
 async function swipe(dir){
 const m=document.querySelector('#main');
 const send=(type,x)=>{const t=new Touch({identifier:1,target:m,clientX:x,clientY:240});m.dispatchEvent(new TouchEvent('touch'+type,{touches:type==='end'?[]:[t],changedTouches:[t],bubbles:true,cancelable:true}))};
 send('start',192);for(let i=1;i<=7;i++){send('move',192+dir*20*i);await tick()}send('end',192+dir*140);await wait(340);
 }
 for(let i=0;i<n;i++){
 nav('settings');await wait(320);await swipe(-1);
 const main=document.querySelector('#main');
 for(let j=1;j<=10;j++){main.scrollTop=j*85;await tick()}
 main.scrollTop=0;await tick();await swipe(1);
 nav('library');await wait(310);nav('home');await wait(420);
 document.querySelector('#player [data-action=open-now]').click();await wait(400);document.querySelector('.sheet-head button').click();await wait(390);
 }
}"""


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def profile(browser, base):
    page = browser.new_page(viewport={"width": 393, "height": 852},
                            device_scale_factor=1, has_touch=True, is_mobile=True)
    page.set_default_timeout(12000)
    page.on("pageerror", lambda e: print(e, file=sys.stderr))
    tracks = [dict(id="B"+str(i), user={"name": "Artist"}, title="Song "+str(i),
                   duration=143, is_streamable=True, is_available=True, genre="Ambient")
              for i in range(14)]
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base)
               else route.fulfill(json={"data": tracks}, headers={"access-control-allow-origin": "*"}))
    page.add_init_script(PROBES)
    page.goto(base + "/app/index.html")
    page.wait_for_function("window.__betaIntegration?.().playerReady")
    frame = page.query_selector("#player-frame").content_frame()
    frame.wait_for_selector(".hero h1")
    frame.locator("#fileinput").set_input_files({
        "name": "QA.wav", "mimeType": "audio/wav", "buffer": wav_bytes()})
    frame.wait_for_function("window.__betaPlayerDebug().imported===1")
    frame.locator("#bottomnav [data-view=library]").click()
    frame.locator("#main [data-action=play]").filter(has_text="QA").first.click()
    frame.wait_for_function("window.__betaPlayerDebug().playing")
    frame.locator("#player [data-action=toggle-play]").first.click()
    frame.locator("#bottomnav [data-view=home]").click()

    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")

    def snapshot():
        return {m["name"]: m["value"] for m in cdp.send("Performance.getMetrics")["metrics"]}

    frame.evaluate(FLOW, 1)
    cdp.send("HeapProfiler.collectGarbage")
    start = snapshot()
    events = []
    cdp.on("Tracing.dataCollected", lambda e: events.extend(e["value"]))
    cdp.send("Tracing.start", dict(categories="devtools.timeline,blink.user_timing",
                                  transferMode="ReportEvents"))
    frame.evaluate("""()=>{
        report={draws:0,programs:0,covered:0,long:[],frames:[]};
        let prev=0;
        window.benchRunning=true;
        requestAnimationFrame(function tick(t){
            if(!benchRunning)return;
            if(prev)report.frames.push(t-prev);
            prev=t;requestAnimationFrame(tick);
        });
    }""")
    frame.evaluate(FLOW, 3)
    result = frame.evaluate("()=>{window.benchRunning=false;return report}")
    end = snapshot()
    cdp.send("Tracing.end")
    page.wait_for_timeout(300)
    cdp.send("HeapProfiler.collectGarbage")
    collected = snapshot()
    page.close()
    if not result["draws"]:
        raise RuntimeError("No WebGL draws in the measured flow")
    times = collections.Counter()
    counts = collections.Counter()
    for event in events:
        key = event["name"]
        if event["ph"] == "X" and key in ("Paint", "Layout", "UpdateLayoutTree", "RasterTask",
                                           "CompositeLayers", "PrePaint", "FireAnimationFrame", "FunctionCall"):
            counts[key] += 1
            times[key] += event["dur"]/1000
    frames = sorted(result.pop("frames"))
    durations = ("ScriptDuration", "RecalcStyleDuration", "LayoutDuration", "TaskDuration")
    return dict(result, frameCount=len(frames), mean=round(statistics.mean(frames), 2),
                p95=round(frames[int(.95*len(frames))], 2),
                ms={k: round((end[k]-start[k])*1000, 1) for k in durations},
                heapMB=[round(m["JSHeapUsedSize"]/1e6, 2) for m in (start, end, collected)],
                listeners=[m["JSEventListeners"] for m in (start, collected)],
                nodes=[m["Nodes"] for m in (start, collected)],
                traceMs={k: round(v) for k, v in times.items()}, events=counts)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--enable-unsafe-swiftshader"])
        for root in sys.argv[1:] or [str(Path(__file__).resolve().parents[1])]:
            handler = functools.partial(Handler, directory=root)
            with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
                threading.Thread(target=server.serve_forever, daemon=True).start()
                try:
                    metrics = profile(browser, f"http://127.0.0.1:{server.server_port}")
                    print(json.dumps({"checkout": root, **metrics}), flush=True)
                finally:
                    server.shutdown()
        browser.close()
