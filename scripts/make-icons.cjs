// Face toate iconițele programului din build/icon.svg (de la 1.14.1):
//   build/icon.png (512), build/icons/<n>x<n>.png (Linux / AppImage), renderer/icon.png (256, fereastra),
//   build/icon.ico (16–256, fiecare mărime ca PNG în fișier, pentru Studio Master.exe).
// Rulare: node scripts/make-icons.cjs   (desenează cu Chromium-ul din Playwright)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'build', 'icon.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '').trim();
const LINUX = [16, 24, 32, 48, 64, 128, 256, 512];
const ICO = [16, 24, 32, 48, 64, 128, 256];

/** Fișier .ico cu imagini PNG înăuntru (merge din Windows Vista încoace). */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2); // 1 = iconiță
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e); // 0 înseamnă 256
    head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt8(0, e + 2); // fără paletă
    head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4); // planuri
    head.writeUInt16LE(32, e + 6); // biți pe pixel
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const out = {};
  for (const size of LINUX) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    out[size] = await page.screenshot({ omitBackground: true });
  }
  await browser.close();
  fs.mkdirSync(path.join(root, 'build', 'icons'), { recursive: true });
  for (const size of LINUX) fs.writeFileSync(path.join(root, 'build', 'icons', `${size}x${size}.png`), out[size]);
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), out[512]);
  fs.writeFileSync(path.join(root, 'renderer', 'icon.png'), out[256]);
  fs.writeFileSync(path.join(root, 'build', 'icon.ico'), ico(ICO.map((size) => ({ size, data: out[size] }))));
  console.log(`Iconițe: ${LINUX.join(', ')} px, icon.ico cu ${ICO.length} mărimi`);
})();
