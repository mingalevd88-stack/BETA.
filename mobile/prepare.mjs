import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';

// Package the unified player, including the original Liquid view. A native
// install has no need for the browser install dialog or a service worker.
await mkdir('www/docs', { recursive: true });
const player = await readFile('../docs/index.html', 'utf8');
for (const name of ['index.html', 'signature.css', 'signature-orb.js', 'clear-liquid-hd(3).webp']) {
  await copyFile('../docs/' + name, 'www/docs/' + name);
}
await copyFile('../app/liquid.html', 'www/liquid.html');
const source = await readFile('../app/index.html', 'utf8');
const insets = `
:root {
  --top:var(--safe-area-inset-top,env(safe-area-inset-top,0px));
  --bottom:var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px));
  --left:var(--safe-area-inset-left,env(safe-area-inset-left,0px));
  --right:var(--safe-area-inset-right,env(safe-area-inset-right,0px));
}
#player-frame,#liquid-frame {
  top:var(--top);left:var(--left);
  width:calc(100% - var(--left) - var(--right));
  height:calc(100% - var(--top) - var(--bottom));
}
#back {top:calc(8px + var(--top));left:calc(10px + var(--left))}
`;
const shell = source
  .replace(/<link rel="manifest"[\s\S]*?(?=<style>)/, '')
  .replace(/#install\{[\s\S]*?(?=<\/style>)/, insets)
  .replace(/<dialog id="install"[\s\S]*?<script src="install\.js[^"]*"><\/script>/, '')
  .replace(/if\(el\?\.closest\?\.\('\[data-action="beta-install"\]'\)\)[\s\S]*?else if\(el&&/, 'if(el&&')
  .replace('../docs/index.html', 'docs/index.html');
assert(shell.includes('data-src="docs/index.html"') && shell.includes('window.__betaIntegration'));
assert(!/install\.js|openBetaInstall|<dialog|webmanifest/.test(shell));
assert(player.includes('signature-orb.js?v='));
await writeFile('www/index.html', shell);
