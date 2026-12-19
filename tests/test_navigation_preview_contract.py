from pathlib import Path
import unittest

class NavigationPreviewContract(unittest.TestCase):
    def test_preview_glass_matches_navigation(self):
        css = (Path(__file__).resolve().parents[1] / 'docs' / 'signature.css').read_text(encoding='utf-8')
        self.assertRegex(css, r'html #bottomnav,html\[data-id-nav-glass\] \.id-stage-nav,html \.id-tabs\{\s*background:var\(--nav-surface\)')
        self.assertIn('html .id-stage-nav{grid-template-columns:repeat(4,minmax(0,1fr));height:auto;', css)
        self.assertIn('font-size:calc(9px * var(--id-font));line-height:1.2;white-space:normal;overflow-wrap:anywhere', css)
        self.assertIn('html[data-id-nav-labels=off] .id-stage-nav{min-height:', css)
