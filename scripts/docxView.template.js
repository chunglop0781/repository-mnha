// public/js/docxView.js — XEM file Word (.docx .docm .dotx .dotm) + TẢI PDF ngay trong trình duyệt. FILE NÀY ĐƯỢC SINH TỰ ĐỘNG — đừng sửa tay.
//   Nguồn: scripts/docxView.template.js (khung + giao diện) + services/word/{xml,omml,wmf,docxToHtml}.js (bộ chuyển docx → HTML dùng chung với máy chủ).
//   Dựng lại sau khi sửa nguồn:  node scripts/build-docx-view.js
//
//   Dữ liệu KHÔNG rời trình duyệt: file đã giải mã ở máy người xem (mnhaFiles.js) rồi mới tới đây (đọc zip bằng JSZip).
//   Tài liệu xem / in nằm trong iframe blob: có thẻ CSP chặn mọi script nên không chạy được mã trong file Word.
//   API:  DocxView.canView(tên)                          → true với .docx .docm .dotx .dotm (.doc / .rtf / .odt đời cũ KHÔNG đọc được → chỉ Tải)
//         DocxView.render(phầnTử, ArrayBuffer, { height, name, base, onError }) → Promise<{ destroy(), printPdf(), result }>
//         DocxView.printPdf(ArrayBuffer|result, tên.docx, { base }) → Promise   mở hộp thoại In của trình duyệt (chọn "Lưu dưới dạng PDF"):
//              khổ giấy + lề đúng như file Word, chân trang "repository-mnha" ở mỗi trang.
//         DocxView.FOOTER_TEXT                            chữ chân trang
(function (root) {
    'use strict';
    var FOOTER_TEXT = 'repository-mnha';
    var ENC = new TextEncoder(), DEC = new TextDecoder('utf-8');

    // ---------------------------------------------------------------- Buffer tối giản cho các module Node của máy chủ
    function b64(u8) { var s = '', i = 0, n = u8.length; for (; i < n; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(n, i + 0x8000))); return btoa(s); }
    class MBuf extends Uint8Array {
        readUInt8(o) { return this[o]; }
        readUInt16LE(o) { return this[o] | (this[o + 1] << 8); }
        readInt16LE(o) { var v = this[o] | (this[o + 1] << 8); return v & 0x8000 ? v - 0x10000 : v; }
        readUInt32LE(o) { return (this[o] | (this[o + 1] << 8) | (this[o + 2] << 16)) + this[o + 3] * 0x1000000; }
        readInt32LE(o) { return this[o] | (this[o + 1] << 8) | (this[o + 2] << 16) | (this[o + 3] << 24); }
        toString(enc, s, e) {
            var v = this.subarray(s || 0, e == null ? this.length : e), t = String(enc || 'utf8').toLowerCase(), out = '', i;
            if (t === 'base64') return b64(v);
            if (t === 'latin1' || t === 'binary' || t === 'ascii') { for (i = 0; i < v.length; i++) out += String.fromCharCode(v[i]); return out; }
            if (t === 'hex') { for (i = 0; i < v.length; i++) out += (v[i] < 16 ? '0' : '') + v[i].toString(16); return out; }
            return DEC.decode(v);
        }
    }
    var BufferShim = {
        from: function (s) { var u = ENC.encode(String(s)); return new MBuf(u.buffer, u.byteOffset, u.length); },
        byteLength: function (s) { return ENC.encode(String(s)).length; },
        isBuffer: function (x) { return x instanceof MBuf; }
    };

    // ---------------------------------------------------------------- các module của máy chủ, gói nguyên văn
    var DEFS = {
/*__MODULES__*/
    };
    var CACHE = {};
    function load(key) {
        if (CACHE[key]) return CACHE[key].exports;
        var m = CACHE[key] = { exports: {} };
        DEFS[key](m, m.exports, function (p) { return load(String(p).split('/').pop()); }, BufferShim);
        return m.exports;
    }
    // 'zip' và 'codeConfig' không có trên trình duyệt → thay bằng bản tối giản (zip đã giải nén sẵn bằng JSZip)
    CACHE.zip = { exports: { readZip: function (z) { return z; } } };
    CACHE.codeConfig = { exports: { LANGS: { word: { maxHtmlBytes: 40 * 1024 * 1024 } } } };

    var WORD_CSS = /*__CSS__*/'';
    var EXTS = ['docx', 'docm', 'dotx', 'dotm'];
    function canView(name) { var e = String(name || '').split('.').pop().toLowerCase(); return EXTS.indexOf(e) >= 0; }

    function loadScript(src, globalName) {
        if (root[globalName]) return Promise.resolve();
        return new Promise(function (ok, bad) {
            var s = document.createElement('script'); s.src = src;
            s.onload = function () { root[globalName] ? ok() : bad(new Error('Nạp ' + src + ' xong nhưng thiếu ' + globalName + '.')); };
            s.onerror = function () { bad(new Error('Không nạp được ' + src + '.')); };
            document.head.appendChild(s);
        });
    }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

    /** ArrayBuffer (.docx) → { html, page, title } */
    function convert(ab, opts) {
        var base = (opts && opts.base) || '/js/';
        return loadScript(base + 'jszip.min.js', 'JSZip').then(function () { return root.JSZip.loadAsync(ab); }).then(function (z) {
            var map = new Map(), jobs = [];
            z.forEach(function (rel, f) {
                if (f.dir) return;
                jobs.push(f.async('uint8array').then(function (u) { map.set(String(rel).replace(/\\/g, '/').replace(/^\/+/, ''), new MBuf(u.buffer, u.byteOffset, u.length)); }));
            });
            return Promise.all(jobs).then(function () {
                if (!map.has('word/document.xml')) throw new Error('File không phải tài liệu Word (.docx) hợp lệ.');
                var clean = function (n) { return String(n || '').replace(/^\/+/, ''); };
                var zip = {
                    names: Array.from(map.keys()),
                    has: function (n) { return map.has(clean(n)); },
                    get: function (n) { return map.get(clean(n)) || null; },
                    text: function (n) { var b = map.get(clean(n)); return b ? b.toString('utf8') : null; }
                };
                return load('docxToHtml').convertDocx(zip, { fidelity: !!(opts && opts.fidelity) });
            });
        });
    }

    var CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";
    /** Dựng tài liệu HTML đầy đủ. mode 'view' = tờ giấy trên nền xám; 'print' = đúng khổ giấy + lề của Word, mỗi trang có chân trang. */
    function wmHtml(w, fixed, pw, ph, mt, mb) {
        if (!w || !w.text) return '';
        var fs = Math.max(40, Math.round((w.hPx || 150) * 0.9));
        var fam = /calibri|arial/i.test(w.font) ? 'Calibri,Carlito,Arial,sans-serif' : esc(w.font) + ',serif';
        if (fixed) {   // in: phần tử cố định lặp lại ở mọi trang
            return '<div class="mn-wm" style="position:fixed;left:50%;top:50%;transform:translate(-50%,-50%) rotate(' + (w.rotation || 0) + 'deg);font:700 ' + fs + 'px/1 ' + fam + ';color:' + esc(w.color) + ';opacity:' + w.opacity + ';white-space:nowrap;pointer-events:none;z-index:0">' + esc(w.text) + '</div>';
        }
        // xem: lát nền lặp theo chiều cao từng trang, chữ nằm giữa vùng chữ của trang
        var cy = mt + (ph - mt - mb) / 2;
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + pw + '" height="' + ph + '"><text x="' + pw / 2 + '" y="' + cy + '" text-anchor="middle" dominant-baseline="central" transform="rotate(' + (w.rotation || 0) + ' ' + pw / 2 + ' ' + cy + ')" font-family="' + fam.replace(/"/g, "'") + '" font-weight="700" font-size="' + fs + '"' + (w.wPx ? ' textLength="' + Math.round(w.wPx) + '" lengthAdjust="spacingAndGlyphs"' : '') + ' fill="' + esc(w.color) + '" fill-opacity="' + w.opacity + '">' + esc(w.text) + '</text></svg>';
        return '<div class="mn-wm" style="position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;z-index:0;background:url(\'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '\') 0 0/' + pw + 'px ' + ph + 'px repeat-y"></div>';
    }
    /** Bản "dòng chảy" cũ (một tờ dài liên tục) — chỉ dùng dự phòng khi dựng trang lỗi. mode 'flow' / 'flow-print'. */
    function buildFlow(res, o) {
        o = o || {};
        var hdr = res.header ? '<div class="mn-hdr">' + res.header + '</div>' : '';
        var ftr = res.footer ? '<div class="mn-ftr">' + res.footer + '</div>' : '';
        var p = res.page || {}, m = p.marginsPx || { top: 96, right: 96, bottom: 96, left: 96 };
        var w = p.widthPx || 794, h = p.heightPx || 1123;
        var title = esc(o.title || res.title || 'Tài liệu Word');
        var head = '<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + CSP + '"><title>' + title + '</title><style>' + WORD_CSS;
        if (o.mode === 'flow-print') {
            return head +
                '@page{size:' + w + 'px ' + h + 'px;margin:' + m.top + 'px ' + m.right + 'px ' + m.bottom + 'px ' + m.left + 'px;' +
                '@bottom-center{content:"' + FOOTER_TEXT + '";font:11px/1 system-ui,Arial,sans-serif;color:#64748b;vertical-align:middle}}' +
                'html,body{margin:0;padding:0;background:#fff}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
                '.wd-content{min-height:0;font-size:16px}' +
                '.mn-hdr,.mn-ftr{position:relative;z-index:1}.mn-hdr{margin-bottom:10px}.mn-ftr{margin-top:14px}' +
                '</style></head><body>' + wmHtml(res.watermark, true) + hdr + '<div class="wd-content">' + res.html + '</div>' + ftr + '</body></html>';
        }
        return head +
            'html,body{margin:0;background:#e2e8f0}body{padding:18px 10px 26px}' +
            '.mn-sheet{width:' + w + 'px;min-height:' + h + 'px;margin:0 auto;background:#fff;box-sizing:border-box;padding:' + m.top + 'px ' + m.right + 'px ' + m.bottom + 'px ' + m.left + 'px;box-shadow:0 12px 34px rgba(15,23,42,.18);border-radius:2px;position:relative}' +
            '.mn-sheet>.wd-content{min-height:' + Math.max(120, h - m.top - m.bottom) + 'px;font-size:16px}' +
            '.mn-foot{margin-top:26px;text-align:center;font:11px/1 system-ui,Arial,sans-serif;color:#94a3b8;letter-spacing:.02em}' +
            '.mn-sheet>.wd-content,.mn-hdr,.mn-ftr{position:relative;z-index:1}.mn-hdr{margin-bottom:10px}.mn-ftr{margin-top:14px}.mn-sheet{overflow:hidden}' +
            '</style></head><body><div class="mn-sheet">' + wmHtml(res.watermark, false, w, h, m.top, m.bottom) + hdr + '<div class="wd-content">' + res.html + '</div>' + ftr + '<div class="mn-foot">' + FOOTER_TEXT + '</div></div></body></html>';
    }

    // ================================================================ CHIA TRANG THẬT (như PDF / Word)
    // Cách làm: nội dung đặt trong 1 khối nhiều cột cao đúng bằng vùng chữ của trang (column-fill:auto) → trình duyệt tự ngắt
    // dòng/đoạn/hàng bảng ở cuối mỗi cột; mỗi cột = 1 trang. Mỗi tờ giấy chứa 1 bản sao khối đó, dịch ngang để chỉ lộ đúng cột của nó.
    // Đầu trang / chân trang / watermark được vẽ lại ở MỌI tờ. Dùng chung cho xem và in PDF (in ra đúng như đang xem).
    var GAP = 32;
    function pagesCss(w, h, m, mode) {
        var c = '*{box-sizing:border-box}html,body{margin:0}' +
            '.mn-page{position:relative;flex:none;width:' + w + 'px;height:' + h + 'px;background:#fff;overflow:hidden}' +
            '.mn-page>*{position:absolute}' +
            '.mn-page>.mn-ph,.mn-page>.mn-pf,.mn-page>.mn-clip,.mn-page>.mn-brand{z-index:1}' +
            '.mn-ph,.mn-pf{overflow:hidden}.mn-ph{margin:0}' +
            '.mn-brand{left:0;right:0;bottom:8px;text-align:center;font:11px/1 system-ui,Arial,sans-serif;color:#64748b;letter-spacing:.02em}' +
            '.wd-content.mn-mc hr.word-pagebreak{visibility:hidden;border:0;margin:0;height:0;break-after:column}' +
            '.wd-content.mn-mc{font-size:16px;min-height:0}.mn-ph.wd-content,.mn-pf.wd-content{font-size:16px;min-height:0}' +
            '*{-webkit-print-color-adjust:exact;print-color-adjust:exact}';
        if (mode === 'print') {
            return c + '@page{size:' + w + 'px ' + h + 'px;margin:0}body{background:#fff}#mn-pages{display:block}' +
                '.mn-page{height:' + (h - 1) + 'px;margin:0;box-shadow:none;break-after:page;page-break-after:always;break-inside:avoid}.mn-page:last-child{break-after:auto;page-break-after:auto}' +
                '@media print{.wd-content.mn-mc,.mn-ph.wd-content,.mn-pf.wd-content{font-size:16px;color:#1f2937}}';
        }
        return c + 'html,body{background:#e2e8f0}body{padding:18px 10px 26px}' +
            '#mn-pages{display:flex;flex-direction:column;align-items:center;gap:16px}' +
            '.mn-page{box-shadow:0 12px 34px rgba(15,23,42,.18);border-radius:2px}';
    }
    // Chế độ "Chuẩn Word": bỏ các giá trị trình soạn (lề đoạn 10px, giãn dòng 1,5, màu/cỡ tiêu đề) — mọi thứ lấy đúng từ file Word
    var FID_CSS = '.wd-content{line-height:normal}.wd-content p,.wd-content li{margin:0}.wd-content ul,.wd-content ol{margin:0}.wd-content li>ul,.wd-content li>ol{margin:0}' +
        '.wd-content h1,.wd-content h2,.wd-content h3,.wd-content h4,.wd-content h5,.wd-content h6{margin:0;font:inherit;font-weight:inherit;color:inherit;line-height:normal}' +
        '.wd-content table.wdf{margin:0;font-size:inherit}.wd-content table.wdf td,.wd-content table.wdf th{padding:0;border:0;min-width:0}.wd-content .word-title,.wd-content .word-subtitle{margin:0;color:inherit}' +
        '.wd-content.mn-mc td,.wd-content.mn-mc th{vertical-align:top}';
    function buildPaged(res, o) {
        var p = res.page || {}, m = p.marginsPx || { top: 96, right: 96, bottom: 96, left: 96 };
        var w = p.widthPx || 794, h = p.heightPx || 1123;
        var title = esc(o.title || res.title || 'Tài liệu Word');
        return '<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + CSP + '"><title>' + title + '</title><style>' + WORD_CSS + pagesCss(w, h, m, o.mode) +
            (res.fidelity ? FID_CSS : '') + '</style></head><body class="' + (o.mode === 'print' ? 'mn-p' : 'mn-v') + '"><div id="mn-pages"></div><div id="mn-src" class="wd-content" style="position:absolute;left:0;top:0;visibility:hidden">' + res.html + '</div></body></html>';
    }
    function measure(d, html, cw) {
        if (!html) return 0;
        var t = d.createElement('div'); t.className = 'wd-content'; t.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;width:' + cw + 'px;font-size:16px;min-height:0'; t.innerHTML = html;
        d.body.appendChild(t); var hh = t.offsetHeight; d.body.removeChild(t); return hh;
    }
    /** Chia nội dung của tài liệu d (đã dựng bằng buildDoc mode 'view'|'print') thành các tờ giấy. Trả { pages, destroy }. */
    // Cột rộng hẹp khác nhau: tìm chiều cao nhỏ nhất đủ chứa, rót lần lượt từng cột, cắt đoạn văn theo dòng.
    // Nội dung cao hơn một trang thì giữ cột đều (CSS) như cũ.
    function balanceCols(d, src, cw, maxH) {
        Array.prototype.forEach.call(src.querySelectorAll('.word-cols-bal'), function (box) {
            var spec = box.getAttribute('data-cols').split(',').map(function (x) { return x.split(':').map(parseFloat); });
            var holder = src.cloneNode(false); holder.removeAttribute('id');
            holder.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;width:' + cw + 'px';
            src.parentNode.appendChild(holder);
            function split(el, col, H) {      // cắt đoạn: phần vừa cột ở lại col, trả về phần còn lại
                var texts = [], total = 0, walker = d.createTreeWalker(el, 4), t;
                while ((t = walker.nextNode())) { texts.push([t, total]); total += t.length; }
                function at(k) { var i = texts.length - 1; while (i > 0 && texts[i][1] > k) i--; return [texts[i][0], k - texts[i][1]]; }
                var top = col.getBoundingClientRect().top, lo = 0, hi = total, r = d.createRange();
                while (lo < hi) {
                    var mid = (lo + hi + 1) >> 1, p = at(mid); r.setStart(el, 0); r.setEnd(p[0], p[1]);
                    if (r.getBoundingClientRect().bottom - top <= H + 0.5) lo = mid; else hi = mid - 1;
                }
                var all = el.textContent, cut = lo >= total ? total : all.lastIndexOf(' ', lo) + 1;
                if (cut <= 0 || cut >= total) return null;
                var q = at(cut), head = el.cloneNode(false); r.setStart(el, 0); r.setEnd(q[0], q[1]);
                head.appendChild(r.extractContents()); head.style.marginBottom = '0'; el.style.textIndent = '0';
                col.insertBefore(head, el);
                return el;
            }
            function fill(H) {
                holder.textContent = '';
                var wrap = d.createElement('div'); wrap.className = 'word-cols'; wrap.style.cssText = 'display:flex;align-items:flex-start';
                holder.appendChild(wrap);
                var queue = Array.prototype.map.call(box.childNodes, function (n) { return n.cloneNode(true); }), fits = true;
                spec.forEach(function (s, i) {
                    var col = d.createElement('div'), last = i === spec.length - 1;
                    col.style.cssText = 'display:flow-root;flex:none;min-width:0;width:' + s[0] + 'px;margin-right:' + (s[1] || 0) + 'px';
                    wrap.appendChild(col);
                    while (queue.length) {
                        var el = queue[0]; col.appendChild(el);
                        if (last || col.getBoundingClientRect().height <= H + 0.5) { queue.shift(); continue; }
                        var rest = el.nodeName === 'P' ? split(el, col, H) : null;
                        col.removeChild(el); if (rest) queue[0] = rest;
                        break;
                    }
                    if (col.getBoundingClientRect().height > H + 0.5) fits = false;
                });
                return fits && !queue.length ? wrap : null;
            }
            var lo = 0, hi = maxH;
            if (fill(hi)) {
                while (hi - lo > 2) { var m = (lo + hi) / 2; if (fill(m)) hi = m; else lo = m; }
                var done = fill(hi);
                if (done) box.parentNode.replaceChild(done, box);
            }
            holder.remove();
        });
    }

    function paginate(d, res, mode) {
        var p = res.page || {}, m = p.marginsPx || { top: 96, right: 96, bottom: 96, left: 96 };
        var W = p.widthPx || 794, H = p.heightPx || 1123;
        var cw = Math.max(120, W - m.left - m.right);
        var hdrD = p.headerPx != null ? p.headerPx : 48, ftrD = p.footerPx != null ? p.footerPx : 48;
        var src = d.getElementById('mn-src'), host = d.getElementById('mn-pages');
        if (!src || !host) throw new Error('Thiếu khung tài liệu để chia trang.');
        // bỏ ngắt trang ngay đầu tài liệu (Word không sinh trang trắng ở đầu)
        while (src.firstElementChild && src.firstElementChild.matches('hr.word-pagebreak')) src.removeChild(src.firstElementChild);
        // đầu/chân trang dài hơn lề → đẩy vùng chữ xuống / lên như Word
        var fp = res.first || null;
        var hh = Math.max(measure(d, res.header, cw), fp ? measure(d, fp.header, cw) : 0), fh = Math.max(measure(d, res.footer, cw), fp ? measure(d, fp.footer, cw) : 0);
        var top = hh ? Math.max(m.top, hdrD + hh + 4) : m.top, bot = fh ? Math.max(m.bottom, ftrD + fh + 4) : m.bottom;
        var bodyH = Math.max(160, H - top - bot);
        src.classList.add('mn-mc');
        src.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;width:' + cw + 'px;height:' + bodyH + 'px;column-width:' + cw + 'px;column-gap:' + GAP + 'px;column-fill:auto';
        balanceCols(d, src, cw, bodyH);
        var sw = src.scrollWidth, n = Math.round((sw - cw) / (cw + GAP)) + 1;
        if (!(n >= 1)) n = 1; if (n > 800) n = 800;
        var wmHtmlStr = wmHtml(res.watermark, false, W, H, m.top, m.bottom);
        var pages = [], clips = [], live = [];
        function populate(i) {
            if (live[i]) return; var c = src.cloneNode(true); c.removeAttribute('id');
            c.style.cssText += ';left:8px;display:block;visibility:visible;transform:translateX(' + (-i * (cw + GAP)) + 'px)';
            clips[i].appendChild(c); live[i] = true;
        }
        function unpopulate(i) { if (!live[i]) return; while (clips[i].firstChild) clips[i].removeChild(clips[i].firstChild); live[i] = false; }
        var frag = d.createDocumentFragment();
        for (var i = 0; i < n; i++) {
            var pg = d.createElement('div'); pg.className = 'mn-page'; pg.setAttribute('data-page', String(i + 1));
            var hf = i === 0 && fp ? fp : res;   // "trang đầu khác"
            pg.innerHTML = wmHtmlStr +
                (hf.header ? '<div class="mn-ph wd-content" style="left:' + m.left + 'px;top:' + hdrD + 'px;width:' + cw + 'px">' + hf.header + '</div>' : '') +
                '<div class="mn-clip" style="left:' + (m.left - 8) + 'px;top:' + top + 'px;width:' + (cw + 16) + 'px;height:' + (bodyH + 4) + 'px;overflow:hidden"></div>' +
                (hf.footer ? '<div class="mn-pf wd-content" style="left:' + m.left + 'px;bottom:' + ftrD + 'px;width:' + cw + 'px">' + hf.footer + '</div>' : '') +
                '<div class="mn-brand">' + FOOTER_TEXT + '</div>';
            [['.mn-f-page', i + 1], ['.mn-f-numpages', n]].forEach(function (f) { pg.querySelectorAll(f[0]).forEach(function (e) { e.textContent = String(f[1]); }); });
            clips[i] = pg.querySelector('.mn-clip'); pages.push(pg); frag.appendChild(pg);
        }
        host.appendChild(frag);
        src.style.display = 'none';   // bản đo chỉ để nhân bản
        var io = null;
        if (mode === 'print' || n <= 3) { for (var k = 0; k < n; k++) populate(k); }
        else {
            try {
                io = new IntersectionObserver(function (es) {
                    es.forEach(function (e) { var idx = pages.indexOf(e.target); if (idx < 0) return; if (e.isIntersecting) populate(idx); else if (n > 30) unpopulate(idx); });
                }, { root: d, rootMargin: '1600px 0px' });
                pages.forEach(function (pg) { io.observe(pg); });
                populate(0); populate(1);
            } catch (_) { for (var j = 0; j < n; j++) populate(j); }
        }
        return { pages: n, body: { top: top, bottom: bot, height: bodyH }, destroy: function () { if (io) io.disconnect(); } };
    }
    function buildDoc(res, o) {
        o = o || {};
        if (o.mode === 'flow' || o.mode === 'flow-print') return buildFlow(res, o);
        return buildPaged(res, o);
    }
    function blobUrl(html) { return URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })); }
    function baseName(n) { return String(n || 'tai-lieu').replace(/\.[^.]+$/, ''); }
    function toResult(x, opts) { return x && typeof x.html === 'string' ? Promise.resolve(x) : convert(x, { base: opts && opts.base, fidelity: opts && opts.fidelity != null ? !!opts.fidelity : getPref() }); }
    // Chế độ hiển thị nhớ theo trình duyệt: "Chuẩn Word" (mặc định) hay "Mặc định" (HTML gọn). Cả xem lẫn Tải PDF dùng cùng chế độ.
    var PREF_KEY = 'mnha.docx.fidelity';
    function getPref() { try { var v = root.localStorage.getItem(PREF_KEY); return v == null ? true : v === '1'; } catch (_) { return true; } }
    function setPref(f) { try { root.localStorage.setItem(PREF_KEY, f ? '1' : '0'); } catch (_) { } }

    /** Mở hộp thoại In của trình duyệt cho tài liệu (khổ giấy + lề đúng như Word, chân trang "repository-mnha"). Người dùng chọn "Lưu dưới dạng PDF". */
    function printPdf(src, name, opts) {
        return toResult(src, opts).then(function (res) {
            var ttl = baseName(name) || res.title;
            var urls = [blobUrl(buildDoc(res, { mode: 'print', title: ttl })), null];
            return new Promise(function (ok, bad) {
                var f = document.createElement('iframe'), done = false, fellBack = false;
                f.setAttribute('aria-hidden', 'true'); f.title = 'In ' + baseName(name);
                f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
                function cleanup() { if (done) return; done = true; setTimeout(function () { urls.forEach(function (u) { try { if (u) URL.revokeObjectURL(u); } catch (_) { } }); if (f.parentNode) f.parentNode.removeChild(f); }, 1000); }
                f.onload = function () {
                    var d = null;
                    try { d = f.contentDocument; if (!fellBack) paginate(d, res, 'print'); }
                    catch (e) {   // chia trang lỗi → in bản dòng chảy cũ
                        if (!fellBack) { fellBack = true; urls[1] = blobUrl(buildDoc(res, { mode: 'flow-print', title: ttl })); f.src = urls[1]; return; }
                    }
                    var ready = d && d.fonts && d.fonts.ready ? d.fonts.ready.catch(function () { }) : Promise.resolve();
                    ready.then(function () {
                        setTimeout(function () {
                            try {
                                var w = f.contentWindow; w.addEventListener('afterprint', cleanup); w.focus(); w.print(); ok(res);
                                setTimeout(cleanup, 10 * 60 * 1000);
                            } catch (e) { cleanup(); bad(e); }
                        }, 350);
                    });
                };
                f.src = urls[0]; document.body.appendChild(f);
            });
        });
    }

    /** Vẽ tài liệu vào host (iframe cuộn được, tự thu nhỏ vừa chiều ngang).
     *  opts.fidelity = true → chế độ "Chuẩn Word" (bảng, viền, lề, màu đúng như file Word); mặc định = dạng HTML gọn.
     *  Trả { setFidelity(bool), fidelity, printPdf(), destroy(), pages, result } — "Tải PDF" in đúng chế độ đang xem. */
    function render(host, ab, opts) {
        opts = opts || {};
        host.innerHTML = '';
        var msg = document.createElement('div'); msg.style.cssText = 'padding:16px;font-size:14px;color:#475569'; msg.textContent = 'Đang dựng tài liệu…'; host.appendChild(msg);
        var dead = false, frame = null, url = null, fid = opts.fidelity != null ? !!opts.fidelity : getPref(), resCache = {}, pager = null, cur = null, onResize = null, seq = 0;
        var bar = document.createElement('div'), bBtns = {};
        bar.className = 'mn-modebar'; bar.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:0 0 8px;font:13px system-ui,Arial,sans-serif;color:#475569';
        bar.appendChild(document.createTextNode('Hiển thị:'));
        [[false, 'Mặc định', 'Dạng HTML gọn, dễ đọc'], [true, 'Chuẩn Word', 'Bảng, viền, màu, căn lề đúng như file Word (cũng là bản dùng khi Tải PDF)']].forEach(function (d) {
            var b = document.createElement('button'); b.type = 'button'; b.textContent = d[1]; b.title = d[2]; b.setAttribute('data-mode', d[0] ? 'word' : 'default');
            b.style.cssText = 'padding:4px 12px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;color:#334155;cursor:pointer;font:inherit';
            b.onclick = function () { setPref(d[0]); if (api) api.setFidelity(d[0]); };
            bBtns[d[0] ? 'w' : 'd'] = b; bar.appendChild(b);
        });
        function paintBar() { ['d', 'w'].forEach(function (k) { var on = (k === 'w') === fid; bBtns[k].style.background = on ? '#1d4ed8' : '#fff'; bBtns[k].style.color = on ? '#fff' : '#334155'; bBtns[k].style.borderColor = on ? '#1d4ed8' : '#cbd5e1'; bBtns[k].setAttribute('aria-pressed', on ? 'true' : 'false'); }); }
        var api = null;
        function getRes(f) {
            var k = f ? 'w' : 'd';
            if (!resCache[k]) resCache[k] = convert(ab, { base: opts.base, fidelity: f });
            return resCache[k];
        }
        function draw(f) {
            var my = ++seq;
            msg.textContent = 'Đang dựng tài liệu…'; if (!bar.parentNode) host.insertBefore(bar, host.firstChild); paintBar(); if (!msg.parentNode) host.appendChild(msg);
            return getRes(f).then(function (res) {
                if (dead || my !== seq) return null;
                cur = res; fid = f; paintBar();
                var ttl = baseName(opts.name) || res.title, fellBack = false;
                if (frame) { try { frame.remove(); } catch (_) { } }
                if (url) { try { URL.revokeObjectURL(url); } catch (_) { } }
                pager = null;
                url = blobUrl(buildDoc(res, { mode: 'view', title: ttl }));
                frame = document.createElement('iframe');
                frame.setAttribute('sandbox', 'allow-same-origin'); frame.title = opts.name || res.title || 'Tài liệu Word';
                frame.style.cssText = 'width:100%;border:0;border-radius:8px;background:#e2e8f0;height:calc(' + (opts.height || 'calc(100vh - 220px)') + ' - 40px)';
                var pageW = (res.page && res.page.widthPx) || 794, fr = frame;
                function fit() {
                    try {
                        var d = fr.contentDocument; if (!d || !d.documentElement) return;
                        var z = Math.min(1, (fr.clientWidth - 20) / pageW); d.documentElement.style.zoom = z > 0 ? String(z) : '1';
                    } catch (_) { }
                }
                fr._fit = fit;
                fr.onload = function () {
                    if (!fellBack) {
                        try { pager = paginate(fr.contentDocument, res, 'view'); }
                        catch (e) {   // chia trang lỗi → bản dòng chảy cũ (một tờ dài)
                            fellBack = true; try { URL.revokeObjectURL(url); } catch (_) { } url = blobUrl(buildDoc(res, { mode: 'flow', title: ttl })); fr.src = url; return;
                        }
                    }
                    msg.remove(); fit();
                };
                fr.src = url; host.appendChild(fr);
                return res;
            });
        }
        return draw(fid).then(function (res) {
            if (dead) return null;
            onResize = function () { if (frame && frame._fit) frame._fit(); }; window.addEventListener('resize', onResize);
            api = {
                get result() { return cur; },
                get fidelity() { return fid; },
                get pages() { return pager ? pager.pages : 0; },
                setFidelity: function (f) { f = !!f; return f === fid ? Promise.resolve(cur) : draw(f); },
                printPdf: function () { return printPdf(cur, opts.name, { base: opts.base, fidelity: fid }); },
                destroy: function () { dead = true; if (onResize) window.removeEventListener('resize', onResize); try { if (url) URL.revokeObjectURL(url); } catch (_) { } host.innerHTML = ''; }
            };
            return api;
        }).catch(function (e) {
            msg.style.color = '#b91c1c'; msg.textContent = (e && e.message ? e.message : 'Không đọc được file Word.') + ' Bạn có thể bấm "Tải .docx" để mở bằng Word.';
            if (opts.onError) opts.onError(e);
            throw e;
        });
    }

    root.DocxView = { canView: canView, render: render, printPdf: printPdf, convert: convert, buildDoc: buildDoc, paginate: paginate, EXTS: EXTS, FOOTER_TEXT: FOOTER_TEXT };
})(typeof window !== 'undefined' ? window : this);
