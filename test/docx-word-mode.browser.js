// test/docx-word-mode.browser.js — chế độ "Chuẩn Word" của trình xem Word: viền/ô lồng nhau/căn dọc đúng file, nút chuyển Mặc định ⇄ Chuẩn Word, Tải PDF theo chế độ đang xem.
//   Chạy:  node test/docx-word-mode.browser.js   (cần playwright; không có thì bỏ qua)
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('bỏ qua: chưa cài playwright'); process.exit(0); }
const assert = require('assert'), http = require('http'), fs = require('fs'), path = require('path'), cp = require('child_process');
const R = path.join(__dirname, '..'), fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n));
const { convertDocx } = require('../services/word/docxToHtml');
// ---- (1) bộ chuyển: bảng ma trận lồng nhau của cau7-huongdan.docx
const buf = fx('cau7-huongdan.docx');
const word = convertDocx(buf, { fidelity: true }).html, plain = convertDocx(buf).html;
assert(/class="word-table wdf"/.test(word) && !/word-table wdf/.test(plain), 'chỉ chế độ Chuẩn Word dùng bảng wdf');
assert(/border-left:2px solid #000/.test(word) && /border-right:2px solid #000/.test(word), 'dấu ngoặc ma trận = viền trái/phải 12/8pt của ô');
assert(/vertical-align:middle/.test(word), 'vAlign=center được giữ');
assert(/background-color:#[0-9A-F]{6}/i.test(word), 'tô màu ô');
const m = word.match(/<table class="word-table wdf"[^>]*><colgroup>(.*?)<\/colgroup>/);
assert(m, 'có colgroup'); const wsum = [...m[1].matchAll(/width:([\d.]+)px/g)].reduce((a, x) => a + Number(x[1]), 0); assert(wsum <= 603, 'bảng rộng hơn vùng chữ được thu vừa khổ: ' + wsum);
// ---- (2) trình duyệt
const srv = http.createServer((q, s) => {
  if (q.url === '/') return s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><body style="margin:0"><div id="view"></div><script src="/js/docxView.js"></script></body>');
  if (q.url.startsWith('/fx/')) return s.writeHead(200).end(fx(decodeURIComponent(q.url.slice(4))));
  const f = path.join(R, 'public', q.url.split('?')[0]);
  if (f.startsWith(path.join(R, 'public')) && fs.existsSync(f)) return s.writeHead(200, { 'Content-Type': 'text/javascript' }).end(fs.readFileSync(f));
  s.writeHead(404).end();
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1000, height: 900 } });
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto('http://127.0.0.1:' + srv.address().port + '/');
  await pg.evaluate(async () => { const ab = await (await fetch('/fx/cau7-huongdan.docx')).arrayBuffer(); window.__v = await DocxView.render(document.getElementById('view'), ab, { name: 'c.docx', height: '800px' }); });
  await pg.waitForSelector('#view iframe'); await pg.waitForTimeout(600);
  assert.strictEqual(await pg.evaluate(() => window.__v.fidelity), true, 'mặc định = Chuẩn Word');
  assert.strictEqual(await pg.$$eval('.mn-modebar button', (a) => a.length), 2, 'có 2 nút chế độ');
  const stat = () => pg.frames().find((f) => f !== pg.mainFrame()).evaluate(() => ({ pages: document.querySelectorAll('.mn-page').length, wdf: document.querySelectorAll('#mn-pages table.wdf').length }));
  const a = await stat(); assert(a.wdf > 0, 'Chuẩn Word có bảng wdf: ' + JSON.stringify(a));
  await pg.click('.mn-modebar [data-mode="default"]'); await pg.waitForTimeout(800);
  const d = await stat(); assert.strictEqual(d.wdf, 0, 'chế độ Mặc định không có bảng wdf'); assert.strictEqual(await pg.evaluate(() => window.__v.fidelity), false);
  assert(a.pages < d.pages, 'Chuẩn Word ra số trang gần Word hơn (ít trang hơn bản HTML gọn): ' + a.pages + ' vs ' + d.pages);
  await pg.click('.mn-modebar [data-mode="word"]'); await pg.waitForTimeout(800);
  assert.strictEqual(await pg.evaluate(() => window.__v.fidelity), true);
  // Tải PDF theo chế độ đang xem
  await pg.evaluate(() => { window.__print = null; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.tagName === 'IFRAME' && n.title.indexOf('In ') === 0) n.addEventListener('load', () => { n.contentWindow.print = () => { window.__print = n.contentDocument.querySelectorAll('table.wdf').length; }; }); }))).observe(document.body, { childList: true }); });
  await pg.evaluate(() => window.__v.printPdf()); assert((await pg.evaluate(() => window.__print)) > 0, 'PDF in bằng chế độ Chuẩn Word (bảng wdf)');
  await pg.evaluate(() => window.__v.destroy());
  // PDF thật
  const res = await pg.evaluate(async () => { const ab = await (await fetch('/fx/cau7-huongdan.docx')).arrayBuffer(); return DocxView.convert(ab, { fidelity: true }); });
  const html = await pg.evaluate((r) => DocxView.buildDoc(r, { mode: 'print', title: 'x' }), res);
  const p2 = await b.newPage(); await p2.setContent(html); await p2.evaluate(fs.readFileSync(path.join(R, 'public', 'js', 'docxView.js'), 'utf8'));
  const nP = await p2.evaluate((r) => DocxView.paginate(document, r, 'print').pages, res); await p2.waitForTimeout(200);
  const f = path.join(require('os').tmpdir(), 'docx-word-mode.pdf'); fs.writeFileSync(f, await p2.pdf({ preferCSSPageSize: true, printBackground: true }));
  const info = cp.spawnSync('pdfinfo', [f], { encoding: 'utf8' });
  if (!info.error && info.status === 0) assert.strictEqual(Number((info.stdout.match(/Pages:\s+(\d+)/) || [])[1]), nP, 'PDF đúng số trang đã chia');
  assert.deepStrictEqual(errs, [], 'không lỗi JS: ' + errs.join(' | '));
  await b.close(); srv.close(); console.log('✔ docx-word-mode.browser: Chuẩn Word + nút chuyển + PDF');
})().catch((e) => { console.error(e); process.exit(1); });
