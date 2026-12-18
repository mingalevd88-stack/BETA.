from pathlib import Path
import unittest


class HomeOrbPreviewContract(unittest.TestCase):
    def test_preview_uses_same_material_and_photo_as_home(self):
        source = (Path(__file__).resolve().parents[1] / 'docs' / 'index.html').read_text(encoding='utf-8')
        self.assertIn("window.BetaSignatureOrb?.mount(orb,ux.orb,ux.orbPhoto)", source)
        self.assertIn("window.BetaSignatureOrb?.mount(el.querySelector('.hero-orb'),ux.orb,ux.orbPhoto)", source)
        self.assertIn("orb.dataset.previewMaterial=ux.orb", source)
        self.assertIn(".id-stage-orb[data-preview-material]{background:none;mix-blend-mode:normal}", source)
