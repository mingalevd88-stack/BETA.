"""Inspect original theme thumbnails, without CSS cropping or changing the Liquid textures."""
import json
from pathlib import Path
import re
import unittest
from playwright.sync_api import sync_playwright

PATTERN = re.compile(r'\.theme-card\[data-theme-id="(\w+)"\]\{--theme-thumb:url\("([^"]+)"\);\}')

class ThemeSourceImageQA(unittest.TestCase):
    def test_decode_and_measure_theme_source_edges(self):
        html = (Path(__file__).resolve().parents[1] / "docs" / "index.html").read_text(encoding="utf-8")
        thumbs = dict(PATTERN.findall(html))
        self.assertEqual(set(thumbs), {"metal", "deep", "clear"})
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            try:
                page = browser.new_page()
                for name, uri in thumbs.items():
                    if not uri.startswith("data:"):
                        import base64
                        asset = Path(__file__).resolve().parents[1] / "docs" / uri
                        uri = "data:image/webp;base64," + base64.b64encode(asset.read_bytes()).decode("ascii")
                    result = page.evaluate("""async uri => {
                        const img = new Image(); img.src=uri; await img.decode();
                        const w=img.naturalWidth,h=img.naturalHeight;
                        const c=document.createElement('canvas');c.width=w;c.height=h;
                        const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);
                        const data=ctx.getImageData(0,0,w,h).data;
                        function stats(axis,index){
                            const n=axis==='x'?h:w;let dark=0,sum=0;
                            for(let i=0;i<n;i++){
                                const j=4*(axis==='x'?i*w+index:index*w+i);
                                const m=Math.max(data[j],data[j+1],data[j+2]);
                                if(m<=24||data[j+3]<8)dark++;
                                sum+=m;
                            }
                            return {dark:dark/n,mean:sum/n};
                        }
                        function edge(axis,reverse){
                            const size=axis==='x'?w:h;let count=0;
                            while(count<Math.floor(size*.4)){
                                const index=reverse?size-1-count:count;
                                if(stats(axis,index).dark<.97)break;
                                count++;
                            }
                            if(count===Math.floor(size*.4))return 0;
                            return count;
                        }
                        const l=edge('x',false),r=edge('x',true),t=edge('y',false),b=edge('y',true);
                        const cw=w-l-r,ch=h-t-b;
                        if(cw<1||ch<1)throw Error('Empty crop');
                        const out=document.createElement('canvas');out.width=cw;out.height=ch;
                        out.getContext('2d').drawImage(img,l,t,cw,ch,0,0,cw,ch);
                        return {width:w,height:h,crop:[l,t,r,b],output:[cw,ch],
                            edges:{left:stats('x',0),right:stats('x',w-1),top:stats('y',0),bottom:stats('y',h-1)},
                            candidate:(l+t+r+b)>0?out.toDataURL('image/webp',.94):null};
                    }""", uri)
                    self.assertGreater(result["width"], 0)
                    self.assertGreater(result["height"], 0)
                    self.assertEqual(result["crop"], [0, 0, 0, 0], f"{name}: source must not retain a dark border")
                    if name == "clear":
                        self.assertTrue(uri.startswith("data:image/webp;base64,"))
                        self.assertEqual((result["width"], result["height"]), (702, 768))
                        for edge in result["edges"].values():
                            self.assertLess(edge["dark"], .97)
                    candidate=result.pop("candidate")
                    print("BETA_THEME_EDGE "+name+" "+json.dumps(result, separators=(",",":")), flush=True)
                    if candidate:
                        print("BETA_THEME_CROP "+name+" "+candidate, flush=True)
            finally:
                browser.close()
