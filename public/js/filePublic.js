// public/js/filePublic.js — trang xem file CÔNG KHAI (/f): xin khoá ở /f/key rồi tải các phần mã hoá thẳng từ GitHub raw và giải mã NGAY TRONG TRÌNH DUYỆT.
//   Ảnh / PDF / Excel .xlsx / PowerPoint .pptx / Word .docx (≤ 25MB) tự hiện (Word có thêm nút Tải PDF); các file khác và file lớn: bấm "Tải về" mới tải + giải mã. Lỗi tải thẳng → hiện nút "Tải qua máy chủ" (dự phòng).
(function () {
    'use strict';
    var b = document.body, msg = document.getElementById('msg'), view = document.getElementById('view'), btn = document.getElementById('btnDl'), srv = document.getElementById('aSrv');
    var kind = b.dataset.kind, size = Number(b.dataset.size) || 0, name = b.dataset.name, AUTO_MAX = 25 * 1024 * 1024, TEXT_MAX = 2 * 1024 * 1024;
    var info = null, blob = null, isDoc = kind === 'word' && /\.(docx|docm|dotx|dotm)$/i.test(name), pdfBtn = document.getElementById('btnPdf'), isSheet = kind === 'excel' && /\.(xlsx|xlsm|xltx|xltm)$/i.test(name), isDeck = kind === 'powerpoint' && /\.(pptx|pptm|ppsx|ppsm|ppt|pps|pot|odp)$/i.test(name);

    function say(t, err) { msg.textContent = t; msg.className = err ? 'note err' : 'note'; msg.style.display = t ? '' : 'none'; }
    function fallback(e) {
        var why = e && e.message ? e.message : 'Không giải mã được trong trình duyệt.';
        say(why + ' Bạn có thể tải qua máy chủ.', true);
        srv.classList.remove('hide'); btn.classList.add('hide');
        if (pdfBtn) pdfBtn.classList.add('hide');
        if (kind === 'image' || kind === 'pdf') { var v = document.createElement('a'); v.className = 'btn alt'; v.href = b.dataset.srvView; v.textContent = 'Xem qua máy chủ'; v.style.marginLeft = '8px'; srv.parentNode.insertBefore(v, srv.nextSibling); }
    }
    function getInfo() {
        if (info) return Promise.resolve(info);
        return fetch(b.dataset.key, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (j) {
                if (r.status === 401 && j.code === 'LOCKED') { location.reload(); }
                if (!r.ok) { var e = new Error(j.error || ('Lỗi ' + r.status)); e.fatal = true; throw e; }
                return (info = j);
            });
        });
    }
    function load() {
        if (blob) return Promise.resolve(blob);
        return getInfo().then(function (inf) {
            if (inf.mode !== 'direct') { var e = new Error('Máy chủ không bật tải thẳng từ GitHub.'); e.code = 'NO_RAW'; throw e; }
            return window.MnhaFiles.toBlob(inf, { onProgress: function (i, n) { say('Đang tải & giải mã… ' + Math.round(i * 100 / n) + '%'); } });
        }).then(function (bl) { blob = bl; return bl; });
    }
    function show(bl) {
        say('');
        if (kind === 'text') {          // chỉ XEM (textContent — không chạy được mã); sửa thì chủ đăng nhập vào Lưu trữ file
            bl.arrayBuffer().then(function (ab) { var pre = document.createElement('pre'); pre.textContent = new TextDecoder('utf-8').decode(ab); pre.style.cssText = 'text-align:left;white-space:pre-wrap;word-break:break-word;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:12px;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace'; view.appendChild(pre); });
            return;
        }
        if (isSheet && window.XlsxView) {       // Excel: vẽ thành lưới như Google Sheets (đọc .xlsx ngay trong trình duyệt)
            view.style.textAlign = 'left';
            bl.arrayBuffer().then(function (ab) { return window.XlsxView.render(view, ab, { height: 'calc(100vh - 150px)' }); })
                .catch(function (e) { say((e && e.message ? e.message : 'Không đọc được file Excel.') + ' Bạn có thể bấm "Tải về" để mở bằng Excel.', true); });
            return;
        }
        if (isDoc && window.DocxView) {         // Word (.docx): dựng tờ giấy ngay trong trình duyệt + chân trang repository-mnha (public/js/docxView.js)
            view.style.textAlign = 'left';
            bl.arrayBuffer().then(function (ab) { return window.DocxView.render(view, ab, { height: 'calc(100vh - 150px)', name: name }); })
                .catch(function (e) { say((e && e.message ? e.message : 'Không đọc được file Word.') + ' Bạn có thể bấm "Tải .docx" để mở bằng Word.', true); });
            return;
        }
        if (isDeck && window.PptxView) {        // PowerPoint: dựng lại slide ngay trong trình duyệt, có chuyển cảnh + hiệu ứng (public/js/pptxView.js)
            view.style.textAlign = 'left';
            bl.arrayBuffer().then(function (ab) { return window.PptxView.render(view, ab, { height: 'calc(100vh - 190px)' }); })
                .catch(function (e) { say((e && e.message ? e.message : 'Không đọc được file PowerPoint.') + ' Bạn có thể bấm "Tải về" để mở bằng PowerPoint.', true); });
            return;
        }
        var url = URL.createObjectURL(bl.type ? bl : new Blob([bl], { type: kind === 'pdf' ? 'application/pdf' : bl.type }));
        if (kind === 'image') { var im = document.createElement('img'); im.src = url; im.alt = name; if (window.ImgZoom) view.appendChild(window.ImgZoom.attach(im, { maxH: 'calc(100vh - 170px)' }).el); else view.appendChild(im); }
        else if (kind === 'pdf') {
            var webkit = /\b(iPhone|iPad|iPod)\b/.test(navigator.userAgent) || (/\bSafari\//.test(navigator.userAgent) && !/\b(Chrome|Chromium|Edg|OPR|Android)\//.test(navigator.userAgent)) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
            var f = document.createElement('iframe'); f.src = url; f.title = name; view.appendChild(f);
            if (webkit) {       // Safari/iOS: khung PDF nhúng hay trắng hoặc chỉ hiện trang 1 → thêm nút mở PDF ở tab riêng (trình xem PDF của Safari)
                var o = document.createElement('a'); o.className = 'btn'; o.href = url; o.target = '_blank'; o.rel = 'noopener'; o.textContent = 'Mở PDF toàn màn hình'; o.style.cssText = 'display:inline-block;margin-bottom:10px';
                view.insertBefore(o, f);
            }
            if (window.PdfSlide) window.PdfSlide.attach(view, bl, { height: 'calc(100vh - 210px)' });   // PDF toàn trang ngang → thêm lựa chọn "PDF slide"
        }
    }
    if (pdfBtn) pdfBtn.onclick = function () {      // Tải PDF: hộp thoại In (chọn "Lưu dưới dạng PDF"), khổ giấy + lề đúng như file Word
        pdfBtn.disabled = true;
        load().then(function (bl) { return bl.arrayBuffer(); }).then(function (ab) { return window.DocxView.printPdf(ab, name); }).then(function () { say(''); })
            .catch(function (e) { if (e && e.fatal) say(e.message, true); else say((e && e.message ? e.message : 'Không tạo được PDF.') + ' Hãy thử "Tải .docx".', true); }).then(function () { pdfBtn.disabled = false; });
    };
    btn.onclick = function () {
        btn.disabled = true;
        load().then(function (bl) { window.MnhaFiles.save(bl, name); say(''); }).catch(function (e) { if (e.fatal) say(e.message, true); else fallback(e); }).then(function () { btn.disabled = false; });
    };
    if (!window.MnhaFiles || !window.MnhaFiles.supported()) { fallback(new Error('Trình duyệt không hỗ trợ giải mã (WebCrypto).')); return; }
    if (((kind === 'image' || kind === 'pdf' || isSheet || isDeck || isDoc) && size <= AUTO_MAX) || (kind === 'text' && size <= TEXT_MAX)) {
        load().then(show).catch(function (e) { if (e.fatal) say(e.message, true); else fallback(e); });
    } else {
        say(kind === 'image' || kind === 'pdf' || kind === 'text' ? 'File lớn — bấm "Tải về" (tải và giải mã ngay trong trình duyệt).' : 'File Word / Excel / PowerPoint không xem trực tiếp được trên web — bấm "Tải về" để mở bằng ứng dụng Office. File được tải và giải mã ngay trong trình duyệt của bạn.');
    }

    // Ảnh trước / sau bằng phím ← → (và nút Trước / Sau trên đầu trang)
    document.addEventListener('keydown', function (e) {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        var t = e.target && e.target.tagName; if (t === 'INPUT' || t === 'TEXTAREA') return;
        var go = e.key === 'ArrowLeft' ? b.dataset.prev : e.key === 'ArrowRight' ? b.dataset.next : e.key === 'Escape' ? b.dataset.folder : '';
        if (go) { e.preventDefault(); location.href = go; }
    });
})();
