"""Refresh the static preview's cache keys from the inside out."""
import ast
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
OFFLINE_FILES = (
    'app/index.html', 'app/install.js', 'app/manifest.webmanifest', 'app/liquid.html',
    'app/icons/beta-180.png', 'app/icons/beta-192.png', 'app/icons/beta-512.png',
    'app/icons/beta-maskable.png', 'docs/index.html', 'docs/signature-orb.js',
    'docs/signature.css', 'docs/clear-liquid-hd(3).webp',
    'docs/signature-orb.png', 'docs/signature-wave.png',
    *(f"docs/orb-fields/{family}{i}.webp" for family in ("crystal", "vortex", "pulse", "custom") for i in range(1, 5)),
)


def digest(filename):
    return hashlib.sha256((ROOT / filename).read_bytes()).hexdigest()[:16]


def refresh():
    player = ROOT / 'docs/index.html'
    content = player.read_text(encoding='utf-8')
    # Share stable title/artist evidence with the player even on a cold start.
    scene = (ROOT / 'app/liquid.html').read_text(encoding='utf-8')
    catalog = scene.split('const SONGS=[', 1)[1].split('].map((a,i)', 1)[0]
    titles = [row[:2] for row in ast.literal_eval('[' + catalog + ']')]
    encoded = json.dumps(titles, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    content, count = re.subn(r'^const worldTitles=.*$', lambda _: 'const worldTitles=' + encoded + ';',
                             content, flags=re.M)
    assert count == 1
    for asset in ('signature-orb.js', 'signature.css'):
        content, n = re.subn(re.escape(asset) + r'\?v=[^"]+', asset+'?v='+digest('docs/' + asset), content)
        assert n == 1, asset
    player.write_text(content, encoding='utf-8')
    shell = ROOT / 'app/index.html'
    content = shell.read_text(encoding='utf-8')
    content, n = re.subn(r"const build='[^']+'", "const build='"+digest('docs/index.html')+"'", content)
    assert n == 1
    content, n = re.subn(r"liquid\.html\?v=[^']+", "liquid.html?v="+digest('app/liquid.html'), content)
    assert n == 1
    content, n = re.subn(r'install\.js\?v=[^"]+', 'install.js?v='+digest('app/install.js'), content)
    assert n == 1
    shell.write_text(content, encoding='utf-8')
    worker = ROOT / 'sw.js'
    files = json.dumps({path: digest(path) for path in OFFLINE_FILES}, indent=2)
    content, n = re.subn(r'const files = \{[^}]*\};', 'const files = '+files+';',
                         worker.read_text(encoding='utf-8'))
    assert n == 1
    worker.write_text(content, encoding='utf-8')


if __name__ == '__main__':
    refresh()
