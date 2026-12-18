from pathlib import Path
import unittest
import re

class NavigationPreviewContract(unittest.TestCase):
    def test_preview_glass_matches_navigation(self):
        css = (Path(__file__).resolve().parents[1] / 'docs' / 'signature.css').read_text(encoding='utf-8')
        for selector in ('#bottomnav', '.id-stage-nav'):
            self.assertRegex(css, re.escape('html[data-id-nav-glass=on] ' + selector) + r'\{background:var\(--sig-glass\);border:1px solid var\(--sig-rim\);box-shadow:var\(--sig-edge\)')
        self.assertIn('html .id-stage-nav{grid-template-columns:repeat(4,minmax(0,1fr));height:auto;', css)
        self.assertIn('font-size:calc(9px * var(--id-font));line-height:1.2;white-space:normal;overflow-wrap:anywhere', css)
        self.assertIn('html[data-id-nav-labels=off] .id-stage-nav{min-height:', css)
