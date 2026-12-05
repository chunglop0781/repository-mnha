// test/pptx-audio.browser.js — nút loa phát mp3 NHÚNG trong .pptx (tts:{"mp3":"audio/x.mp3"}) + bảng "Ghi chú PPTX" (PptxView.openNote).
//   fixtures/voice-deck.pptx = deck thật + 26 mp3 giả (tiếng bíp). Chạy:  node test/pptx-audio.browser.js
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('bỏ qua: chưa cài playwright'); process.exit(0); }
const assert = require('assert'), http = require('http'), fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..'), deck = fs.readFileSync(path.join(__dirname, 'fixtures', 'voice-deck.pptx'));
const CSP = "default-src 'none'; script-src 'self'; connect-src 'self' blob:; img-src 'self' blob: data:; font-src 'self' data: blob:; media-src blob:; style-src 'unsafe-inline'; base-uri 'none'";
const srv = http.createServer((q, s) => {
  if (q.url === '/') return s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP }).end('<!doctype html><body style="margin:0"><div id="view"></div><script src="/js/pptxView.js"></script></body>');
  if (q.url === '/deck.pptx') return s.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(deck);
  const f = path.join(R, 'public', q.url.split('?')[0]);
  if (f.startsWith(path.join(R, 'public')) && fs.existsSync(f)) return s.writeHead(200, { 'Content-Type': 'text/javascript' }).end(fs.readFileSync(f));
  s.writeHead(404).end();
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), pg = await b.newPage({ viewport: { width: 1200, height: 800 } });
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto('http://127.0.0.1:' + srv.address().port + '/');
  await pg.evaluate(() => { window.__played = []; const p = Audio.prototype.play; Audio.prototype.play = function () { window.__played.push(this.src); return p.call(this); }; });
  await pg.evaluate(async () => { const ab = await (await fetch('/deck.pptx')).arrayBuffer(); window.__v = await PptxView.render(document.getElementById('view'), ab, { height: '600px' }); });
  await pg.evaluate(() => window.__v.player.goto(3)); await pg.waitForTimeout(800);        // slide 4: có nút chậm / thường / cụm
  const btns = pg.locator('.pv-stage [aria-label^="Nghe"], .pv-stage [title^="Nghe"]');
  const n = await btns.count(); assert(n >= 3, 'slide 4 có ≥3 nút loa: ' + n);
  await btns.nth(0).click(); await pg.waitForTimeout(500);
  const played = await pg.evaluate(() => window.__played); assert(played.length === 1 && /^blob:/.test(played[0]), 'nút loa phát mp3 nhúng (blob URL): ' + played);
  const ct = await pg.evaluate(async (u) => (await fetch(u)).headers.get('content-type'), played[0]); assert(ct === 'audio/mpeg', 'blob có kiểu audio/mpeg: ' + ct);
  // slide 9: nút hội thoại (seq) phát lần lượt 5 mp3
  await pg.evaluate(() => { window.__played.length = 0; window.__v.player.goto(8); }); await pg.waitForTimeout(800);
  const all = pg.locator('.pv-stage [aria-label="Nghe cả hội thoại"], .pv-stage [title="Nghe cả hội thoại"]');
  assert(await all.count() >= 1, 'slide 9 có nút "Nghe cả hội thoại"');
  await all.first().click(); await pg.waitForTimeout(4500);
  const seq = await pg.evaluate(() => window.__played.length); assert(seq === 5, 'seq phát đủ 5 mp3: ' + seq);
  // "Ghi chú PPTX" không còn nằm trong trình xem; mở bằng PptxView.openNote() (nút ở trang Lưu trữ file)
  assert((await pg.locator('.pv-bar button', { hasText: 'Ghi chú' }).count()) === 0, 'thanh công cụ player không còn nút Ghi chú');
  await pg.evaluate(() => PptxView.openNote());
  assert(await pg.locator('.pv-note').isVisible(), 'openNote → mở'); assert((await pg.locator('.pv-note').innerText()).includes('mp3'), 'Ghi chú PPTX có hướng dẫn mp3');
  await pg.screenshot({ path: process.env.SHOT || '/tmp/pptx-note.png' });
  await pg.keyboard.press('Escape'); assert(await pg.locator('.pv-note').isHidden(), 'Esc đóng Ghi chú PPTX');
  await pg.evaluate(() => window.__v.destroy());
  assert.deepStrictEqual(errs, [], 'không lỗi JS / CSP: ' + errs.join(' | '));
  await b.close(); srv.close(); console.log('✔ pptx-audio.browser: mp3 nhúng (đơn + hội thoại), Ghi chú PPTX');
})().catch((e) => { console.error(e); process.exit(1); });
