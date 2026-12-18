import { readdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const icon = '../app/icons/beta-512.png';
const background = '#030405';
async function splash(file) {
  const { width, height } = await sharp(file).metadata();
  const size = Math.round(Math.max(width, height) * 0.19);
  const mark = await sharp(icon).resize(size).png().toBuffer();
  const pixels = await sharp({ create: {width, height, channels: 3, background} })
    .composite([{input: mark}]).png().toBuffer();
  await writeFile(file, pixels);
}

if (process.argv[2] === 'android') {
  const res = 'android/app/src/main/res';
  for (const dir of await readdir(res)) {
    if (/^drawable(-(?:port|land)-.*)?$/.test(dir)) {
      await splash(res + '/' + dir + '/splash.png');
    }
    if (!dir.startsWith('mipmap-') || dir.includes('anydpi')) continue;
    for (const name of ['ic_launcher', 'ic_launcher_round', 'ic_launcher_foreground']) {
      const file = res + '/' + dir + '/' + name + '.png';
      const { width } = await sharp(file).metadata();
      const size = name.endsWith('foreground') ? Math.round(width * 0.64) : width;
      await sharp(icon).resize(size, size).extend({
        top: Math.floor((width-size)/2), left: Math.floor((width-size)/2),
        bottom: Math.ceil((width-size)/2), right: Math.ceil((width-size)/2), background
      }).toFile(file);
    }
  }
  const colors = res + '/values/ic_launcher_background.xml';
  await writeFile(colors, (await readFile(colors, 'utf8')).replace('#FFFFFF', background));
} else if (process.argv[2] === 'ios') {
  const assets = 'ios/App/App/Assets.xcassets';
  await sharp(icon).resize(1024, 1024).removeAlpha().toFile(
    assets + '/AppIcon.appiconset/AppIcon-512@2x.png');
  for (const file of await readdir(assets + '/Splash.imageset')) {
    if (file.endsWith('.png')) await splash(assets + '/Splash.imageset/' + file);
  }
} else {
  throw new Error('Expected android or ios');
}
