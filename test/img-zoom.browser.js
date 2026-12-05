// test/img-zoom.browser.js — nút phóng to / thu nhỏ ảnh (public/js/imgZoom.js). Chạy: node test/img-zoom.browser.js (cần playwright; không có thì bỏ qua)
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('bỏ qua: chưa cài playwright'); process.exit(0); }
const assert = require('assert'), fs = require('fs'), path = require('path');
const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'imgZoom.js'), 'utf8');
// ảnh PNG 1200x800 sinh bằng canvas trong trang (không cần file)
(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 900, height: 700 } });
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.setContent('<body style="margin:0"><div id="host" style="width:700px;margin:10px auto"></div></body>');
  await pg.evaluate(js);
  await pg.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d'); x.fillStyle = '#38bdf8'; x.fillRect(0, 0, 1200, 800); x.fillStyle = '#f43f5e'; x.fillRect(0, 0, 100, 100);
    const im = document.createElement('img'); im.src = c.toDataURL('image/png'); await im.decode();
    window.__z = ImgZoom.attach(im, { maxH: '72vh' }); document.getElementById('host').appendChild(window.__z.el); window.__im = im;
  });
  const w = () => pg.evaluate(() => Math.round(window.__im.getBoundingClientRect().width));
  const label = () => pg.textContent('.imgz-pct');
  const fit = await w(); assert(fit > 300 && fit <= 700, 'vừa khung: ' + fit); assert.strictEqual(await label(), Math.round(fit / 1200 * 100) + '%');
  await pg.click('.imgz-bar button[title^="Phóng to"]'); const w1 = await w(); assert(w1 > fit * 1.2 && w1 < fit * 1.3, 'phóng 1 nấc ×1.25: ' + fit + ' → ' + w1);
  await pg.click('.imgz-bar button[title^="Phóng to"]'); await pg.click('.imgz-bar button[title^="Phóng to"]');
  assert((await w()) > 700, 'phóng đủ lớn để cuộn'); assert(await pg.evaluate(() => document.querySelector('.imgz-view').scrollWidth > document.querySelector('.imgz-view').clientWidth), 'ảnh to hơn khung → cuộn được');
  await pg.click('.imgz-bar button[title^="Thu nhỏ"]'); const w4 = await w(); assert(w4 < fit * 1.25 ** 3, 'thu nhỏ 1 nấc');
  await pg.click('.imgz-bar button:has-text("Vừa khung")'); assert.strictEqual(await w(), fit, 'Vừa khung về đúng cỡ ban đầu');
  await pg.click('.imgz-bar button:has-text("1:1")'); assert.strictEqual(await w(), 1200, '1:1 = kích thước thật'); assert.strictEqual(await label(), '100%');
  await pg.keyboard.press('0'); assert.strictEqual(await w(), fit, 'phím 0 = vừa khung');
  await pg.keyboard.press('+'); assert((await w()) > fit, 'phím +'); await pg.keyboard.press('-'); await pg.keyboard.press('-'); assert((await w()) < fit, 'phím − thu nhỏ hơn vừa khung');
  await pg.keyboard.press('0'); await pg.dblclick('.imgz-view img'); assert((await w()) > fit * 1.9, 'bấm đúp phóng 2×'); await pg.dblclick('.imgz-view img'); assert.strictEqual(await w(), fit, 'bấm đúp lần nữa về vừa khung');
  // kéo để di chuyển khi đã phóng to
  await pg.click('.imgz-bar button:has-text("1:1")'); const box = await (await pg.$('.imgz-view')).boundingBox();
  await pg.mouse.move(box.x + 200, box.y + 100); await pg.mouse.down(); await pg.mouse.move(box.x + 100, box.y + 60, { steps: 4 }); await pg.mouse.up();
  assert(await pg.evaluate(() => document.querySelector('.imgz-view').scrollLeft > 50), 'kéo ảnh để di chuyển');
  // Ctrl+lăn chuột
  await pg.keyboard.press('0'); await pg.mouse.move(box.x + 300, box.y + 150); await pg.keyboard.down('Control'); await pg.mouse.wheel(0, -100); await pg.keyboard.up('Control'); await pg.waitForTimeout(100);
  assert((await w()) > fit, 'Ctrl + lăn chuột phóng to');
  // đổi ảnh: destroy gỡ phím tắt, không phóng nhầm ảnh cũ
  await pg.evaluate(() => window.__z.destroy()); await pg.evaluate(() => { window.__before = window.__z.zoom; }); await pg.keyboard.press('+'); assert.strictEqual(await pg.evaluate(() => window.__z.zoom === window.__before), true, 'destroy gỡ phím tắt');
  assert.deepStrictEqual(errs, [], 'không lỗi JS: ' + errs.join('|'));
  await b.close(); console.log('✔ img-zoom.browser: nút ＋ － Vừa khung 1:1, phím + − 0, bấm đúp, kéo, Ctrl+lăn');
})().catch((e) => { console.error(e); process.exit(1); });
