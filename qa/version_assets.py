"""Refresh the static preview's cache keys from the inside out."""
import hashlib
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def digest(filename):
    return hashlib.sha256((ROOT / filename).read_bytes()).hexdigest()[:16]


def refresh():
    player = ROOT / 'docs/index.html'
    content = player.read_text(encoding='utf-8')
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
    shell.write_text(content, encoding='utf-8')


if __name__ == '__main__':
    refresh()
