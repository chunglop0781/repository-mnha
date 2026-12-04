// test/pptx-view.browser.js — trình xem PowerPoint (public/js/pptxView.js ← pptxPlayer.js) chạy trong Chromium thật, dưới CSP giống trang /f.
//   Cần playwright (đã có sẵn ở môi trường dev); không có thì bỏ qua. Chạy:  node test/pptx-view.browser.js
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('bỏ qua: chưa cài playwright'); process.exit(0); }
const assert = require('assert'), http = require('http'), fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..'), deck = fs.readFileSync(path.join(__dirname, 'fixtures', 'deck.pptx'));
const CSP = "default-src 'none'; script-src 'self'; connect-src 'self' https://raw.githubusercontent.com; img-src 'self' blob: data:; font-src 'self' data: blob:; media-src blob:; frame-src blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
const srv = http.createServer((q, s) => {
  if (q.url === '/') return s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP }).end('<!doctype html><body style="margin:0"><div id="view"></div><script src="/js/pptxView.js"></script></body>');
  if (q.url === '/smartart.pptx') return s.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(fs.readFileSync(path.join(__dirname, 'fixtures', 'smartart-slide3.pptx')));
  if (q.url === '/deck.pptx') return s.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(deck);
  const f = path.join(R, 'public', q.url.split('?')[0]);
  if (f.startsWith(path.join(R, 'public')) && fs.existsSync(f)) return s.writeHead(200, { 'Content-Type': 'text/javascript' }).end(fs.readFileSync(f));
  s.writeHead(404).end();
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1200, height: 800 } });
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(url);
  assert.strictEqual(await pg.evaluate(() => [PptxView.canView('a.PPTX'), PptxView.canView('a.ppsx'), PptxView.canView('a.ppt'), PptxView.canView('a.odp')].join()), 'true,true,false,false');
  await pg.evaluate(async () => { const ab = await (await fetch('/deck.pptx')).arrayBuffer(); window.__v = await PptxView.render(document.getElementById('view'), ab, { height: '600px' }); });
  const total = await pg.evaluate(() => window.__v.deck.slides.length);
  assert(total >= 2, 'đọc được nhiều slide: ' + total);
  assert(await pg.locator('.pv-stage .pp-slide, .pv-stage .pp-container').count() > 0, 'có slide được dựng');
  assert((await pg.locator('.pv-stage').innerText()).includes('Xin chào PPTX'), 'slide 1 hiện đúng chữ');
  await pg.keyboard.press('ArrowRight'); await pg.waitForTimeout(400);
  await pg.keyboard.press('ArrowRight'); await pg.waitForTimeout(800);
  const page = await pg.locator('.pv-page input').inputValue(); assert(Number(page) >= 2, 'phím → sang slide sau: ' + page);
  // phím ← → không được lan ra cửa sổ cha (ở trang Lưu trữ chúng chuyển file)
  const leaked = await pg.evaluate(() => { let n = 0; document.addEventListener('keydown', () => n++); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); return n; });
  assert.strictEqual(leaked, 0, 'ArrowLeft bị bộ xem chặn, không lan ra ngoài');
  await pg.keyboard.press('ArrowRight'); await pg.waitForTimeout(800);
  await pg.locator('.pv-bar button[title="Phóng to"]').click(); assert.strictEqual(await pg.locator('.pv-bar button[title="Về vừa khung"]').innerText(), '115%');
  await pg.screenshot({ path: process.env.SHOT || '/tmp/claude-0/w/pptx-view.png' });
  await pg.evaluate(() => window.__v.destroy());
  assert.strictEqual(await pg.locator('.pv').count(), 0, 'destroy dọn sạch');
  const after = await pg.evaluate(() => { let n = 0; const h = () => n++; document.addEventListener('keydown', h); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); return n; });
  assert.strictEqual(after, 1, 'sau destroy phím ← → lại đi qua bình thường');
  assert.deepStrictEqual(errs, [], 'không lỗi JS / CSP: ' + errs.join(' | '));
  // file không phải PPTX → báo lỗi, không treo
  await pg.evaluate(() => { document.getElementById('view').innerHTML = ''; });
  const bad = await pg.evaluate(async () => { try { await PptxView.render(document.getElementById('view'), new TextEncoder().encode('khong phai zip').buffer, {}); return 'ok'; } catch (e) { return 'err:' + e.message; } });
  assert(/^err:/.test(bad), 'file hỏng bị báo lỗi: ' + bad);
  assert((await pg.locator('.pv-msg.err').innerText()).includes('Tải'), 'hiện hướng dẫn bấm Tải');
  // SmartArt (Cycle matrix: 4 múi quạt + 2 mũi tên vòng + 4 khung chữ) — vẽ từ ppt/diagrams/drawing1.xml
  await pg.evaluate(async () => { document.getElementById('view').innerHTML = ''; const ab = await (await fetch('/smartart.pptx')).arrayBuffer(); window.__s = await PptxView.render(document.getElementById('view'), ab, { height: '600px' }); });
  await pg.waitForTimeout(800);
  const sa = await pg.locator('.pv-stage').innerText();
  assert(!/SmartArt — chưa/.test(sa), 'SmartArt không còn khung "chưa hỗ trợ"');
  for (const t of ['Computer Architecture', 'Architectural', 'Organizational', 'Hardware details transparent', 'operational units']) assert(sa.includes(t), 'SmartArt hiện chữ: ' + t);
  assert.strictEqual(await pg.locator('.pv-stage svg path[d*=" A"]').count() >= 6, true, 'có 4 múi quạt + 2 mũi tên vòng (đường cong)');
  await b.close(); srv.close(); console.log('✔ pptx-view.browser: ' + total + ' slide, phím, zoom, destroy, file hỏng, SmartArt');
})().catch((e) => { console.error(e); process.exit(1); });
