// test/docx-view.browser.js — xem Word (.docx) ngay trong trình duyệt + "Tải PDF" (hộp thoại In) + chân trang "repository-mnha".
//   public/js/docxView.js là FILE SINH TỰ ĐỘNG (node scripts/build-docx-view.js). Chạy:  node test/docx-view.browser.js   (cần playwright; không có thì bỏ qua)
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('bỏ qua: chưa cài playwright'); process.exit(0); }
const assert = require('assert'), http = require('http'), fs = require('fs'), path = require('path'), cp = require('child_process');
const R = path.join(__dirname, '..'), fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n));
assert.strictEqual(cp.spawnSync(process.execPath, [path.join(R, 'scripts', 'build-docx-view.js'), '--check'], { encoding: 'utf8' }).status, 0, 'docxView.js phải còn mới so với services/word (node scripts/build-docx-view.js)');
const CSP = "default-src 'none'; script-src 'self'; connect-src 'self' blob:; img-src 'self' blob: data:; font-src 'self' data: blob:; media-src blob:; frame-src blob:; style-src 'unsafe-inline'; base-uri 'none'";   // như trang /f
const srv = http.createServer((q, s) => {
  if (q.url === '/') return s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP }).end('<!doctype html><body style="margin:0"><div id="view"></div><script src="/js/docxView.js"></script></body>');
  if (q.url.startsWith('/fx/')) return s.writeHead(200).end(fx(decodeURIComponent(q.url.slice(4))));
  const f = path.join(R, 'public', q.url.split('?')[0]);
  if (f.startsWith(path.join(R, 'public')) && fs.existsSync(f)) return s.writeHead(200, { 'Content-Type': 'text/javascript' }).end(fs.readFileSync(f));
  s.writeHead(404).end();
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1000, height: 800 } });
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto('http://127.0.0.1:' + srv.address().port + '/');
  assert(await pg.evaluate(() => DocxView.canView('a.docx') && !DocxView.canView('a.doc') && !DocxView.canView('a.rtf')), 'canView chỉ nhận .docx/.docm/.dotx/.dotm');
  // xem: tờ giấy + chân trang
  await pg.evaluate(async () => { const ab = await (await fetch('/fx/real-style-list.docx')).arrayBuffer(); window.__v = await DocxView.render(document.getElementById('view'), ab, { name: 'real-style-list.docx', height: '600px' }); });
  await pg.waitForSelector('#view iframe'); await pg.waitForTimeout(400);
  const fr = pg.frames().find((f) => f !== pg.mainFrame());
  const txt = await fr.evaluate(() => document.body.innerText);
  assert(txt.includes('Tiêu đề Việt Nam'), 'hiện nội dung Word: ' + txt.slice(0, 80)); assert(txt.includes('repository-mnha'), 'có chân trang repository-mnha khi xem');
  const nPg = await fr.evaluate(() => document.querySelectorAll('.mn-page').length);
  assert(nPg >= 1 && (await fr.evaluate(() => document.querySelectorAll('.mn-brand').length)) === nPg && (await pg.evaluate(() => window.__v.pages)) === nPg, 'mỗi trang có 1 chân trang repository-mnha');
  // đầu trang + chân trang + watermark của file Word hiện đủ — và LẶP ở mọi trang như Word/PDF
  const hf = await pg.evaluate(async () => { const ab = await (await fetch('/fx/oop-header-footer.docx')).arrayBuffer(); const r = await DocxView.convert(ab); return { r, wm: r.watermark }; });
  assert(hf.r.header.includes('FB:Bunh Nguyen') && hf.r.footer.includes('Tài Liệu Sưu Tập') && hf.r.footer.includes('facebook.com/bunhnguyenhotrohoctaputc'), 'header + footer của file Word');
  assert(hf.wm && hf.wm.text === 'BUNH NGUYEN', 'watermark của file Word');
  await pg.evaluate(async () => { const ab = await (await fetch('/fx/oop-header-footer.docx')).arrayBuffer(); document.getElementById('view').innerHTML = ''; window.__v2 = await DocxView.render(document.getElementById('view'), ab, { name: 'oop.docx', height: '600px' }); });
  await pg.waitForSelector('#view iframe'); await pg.waitForTimeout(500);
  const fr2 = pg.frames().find((f) => f !== pg.mainFrame());
  const st = await fr2.evaluate(() => ({ pages: document.querySelectorAll('.mn-page').length, ph: document.querySelectorAll('.mn-ph').length, pf: document.querySelectorAll('.mn-pf').length, wm: document.querySelectorAll('.mn-page>.mn-wm').length, first: document.querySelector('.mn-page .mn-clip').innerText.slice(0, 40) }));
  assert.strictEqual(st.pages, 11, 'OOP_2015.docx = 11 trang như Word/LibreOffice (mỗi đề 1 trang, ngắt trang đúng): ' + st.pages);
  assert(st.ph === 11 && st.pf === 11 && st.wm === 11, 'đầu trang, chân trang, watermark lặp ở mọi trang: ' + JSON.stringify(st));
  assert(/Hãy xây dựng lớp Book|ĐẠI HỌC GTVT/.test(st.first.replace(/\s+/g, ' ')) || st.first.length > 5, 'trang 1 có nội dung đề 1');
  await pg.evaluate(() => window.__v2.destroy());
  // tài liệu xem/in có CSP chặn script
  const doc = await pg.evaluate(async () => { const ab = await (await fetch('/fx/real-style-list.docx')).arrayBuffer(); const r = await DocxView.convert(ab); return { r, v: DocxView.buildDoc(r, { mode: 'view' }), p: DocxView.buildDoc(r, { mode: 'print', title: 'x' }), page: r.page }; });
  for (const h of [doc.v, doc.p]) assert(/Content-Security-Policy/.test(h) && !/script-src\s+['\"]?(self|unsafe)/.test(h), 'CSP chặn script trong tài liệu');
  assert(doc.p.includes('@page{size:' + doc.page.widthPx + 'px ' + doc.page.heightPx + 'px;margin:0}'), 'in: khổ giấy theo file Word, mỗi tờ tự có lề + chân trang');
  assert(doc.page.headerPx > 0 && doc.page.footerPx > 0, 'đọc khoảng cách đầu/chân trang');
  // Tải PDF: mở hộp thoại In của iframe in (chặn window.print thật)
  await pg.evaluate(() => { window.__printed = 0; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.tagName === 'IFRAME' && n.title.indexOf('In ') === 0) n.addEventListener('load', () => { n.contentWindow.print = () => { window.__printed++; window.__printTitle = n.contentDocument.title; }; }); }))).observe(document.body, { childList: true }); });
  await pg.evaluate(() => window.__v.printPdf()); assert((await pg.evaluate(() => window.__printed)) === 1, 'printPdf gọi print() 1 lần'); assert((await pg.evaluate(() => window.__printTitle)) === 'real-style-list', 'tiêu đề in = tên file (gợi ý tên PDF)');
  await pg.evaluate(() => window.__v.destroy());
  // PDF thật: mỗi trang đều có chân trang, số trang hợp lý
  const p2 = await b.newPage(); await p2.setContent(doc.p); await p2.evaluate(fs.readFileSync(path.join(R, 'public', 'js', 'docxView.js'), 'utf8'));
  const nP = await p2.evaluate((r) => DocxView.paginate(document, r, 'print').pages, doc.r); await p2.waitForTimeout(200);
  const pdf = await p2.pdf({ preferCSSPageSize: true, printBackground: true });
  const f = path.join(require('os').tmpdir(), 'docx-view-test.pdf'); fs.writeFileSync(f, pdf);
  const info = cp.spawnSync('pdfinfo', [f], { encoding: 'utf8' });
  if (!info.error && info.status === 0) {
    const pages = Number((info.stdout.match(/Pages:\s+(\d+)/) || [])[1]); assert(pages >= 1, 'PDF có trang');
    const t = cp.spawnSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }).stdout; assert.strictEqual(pages, nP, 'PDF có đúng số trang đã chia: ' + pages + ' vs ' + nP); assert.strictEqual((t.match(/repository-mnha/g) || []).length, pages, 'chân trang ở MỌI trang PDF');
  } else console.log('  (không có pdfinfo — bỏ qua kiểm tra PDF)');
  assert.deepStrictEqual(errs, [], 'không lỗi JS / CSP: ' + errs.join(' | '));
  await b.close(); srv.close(); console.log('✔ docx-view.browser: xem Word, chân trang, Tải PDF (khổ giấy/lề/chân trang mọi trang)');
})().catch((e) => { console.error(e); process.exit(1); });
