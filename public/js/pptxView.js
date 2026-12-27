// public/js/pptxView.js — XEM / TRÌNH CHIẾU file PowerPoint (.pptx .pptm .ppsx .ppsm) ngay trong trình duyệt, kèm chuyển cảnh + hiệu ứng.
//
//   Lõi dựng slide là public/js/pptxPlayer.js (lấy từ dự án Luyện thi CNTT UTC, đọc .pptx bằng JSZip → vẽ lại bằng HTML/SVG),
//   file này chỉ là lớp "nhúng": nạp thư viện, dựng thanh công cụ (◀ trang ▶, thu/phóng, cỡ chữ, toàn màn hình, tự chuyển) rồi gắn player.
//   Dữ liệu KHÔNG rời trình duyệt: file đã được giải mã ở máy người xem (mnhaFiles.js) rồi mới tới đây.
//   Tự chứa CSS (chèn thẻ <style>) nên dùng được ở cả trang có CSP chặt như /f (style-src 'unsafe-inline').
//
//   API:  PptxView.openNote() → mở bảng "Ghi chú PPTX" (hướng dẫn làm pptx có giọng nói; nút nằm ở trang Lưu trữ file)
//         PptxView.canView(tên) → true với .pptx .pptm .ppsx .ppsm   (.ppt / .pps / .odp đời cũ KHÔNG đọc được → chỉ Tải)
//         PptxView.render(phầnTử, ArrayBuffer, { height, onError }) → Promise<{ destroy(), player, deck }>
//   Phím (khi đang xem): → ↓ PageDown Space Enter = bước tiếp · ← ↑ PageUp Backspace = lùi · Home / End · f = toàn màn hình.
//   Các phím này được chặn lại để không lan ra cửa sổ cha (vd. ← → chuyển file ở trang Lưu trữ). Esc vẫn để cửa sổ cha đóng.
(function (root) {
    'use strict';
    var VIEW_EXTS = ['pptx', 'pptm', 'ppsx', 'ppsm', 'ppt', 'pps', 'pot', 'odp'];
    function canView(name) { var e = String(name || '').split('.').pop().toLowerCase(); return VIEW_EXTS.indexOf(e) >= 0; }

    var CSS = [
        '.pv{display:flex;flex-direction:column;background:#fff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;text-align:left;position:relative;min-width:0}',
        '.pv:fullscreen{background:#0f172a;border:0;border-radius:0}',
        '.pv-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid #e5e7eb;background:#f9fafb}',
        '.pv-bar button{min-width:36px;height:36px;padding:0 10px;border:1px solid #d1d5db;border-radius:8px;background:#fff;cursor:pointer;font-size:14px;color:#1f2937}',
        '.pv-bar button:hover:not(:disabled){background:#eef2ff;border-color:#a5b4fc}.pv-bar button:disabled{opacity:.4;cursor:default}.pv-bar button.on{background:#e0e7ff;border-color:#6366f1}',
        '.pv-page{display:inline-flex;align-items:center;gap:4px;font-size:14px;color:#374151}.pv-page input{width:56px;height:36px;text-align:center;border:1px solid #d1d5db;border-radius:8px}',
        '.pv-sep{width:1px;height:24px;background:#d1d5db;margin:0 2px}.pv-stat{font-size:12px;color:#6b7280;margin-left:4px}',
        '.pv-stage{position:relative;overflow:auto;background:#0b1020;display:flex;cursor:pointer;scrollbar-width:none;-webkit-overflow-scrolling:touch}.pv-stage::-webkit-scrollbar{display:none}',
        '.pv:fullscreen .pv-stage{height:calc(100vh - 53px)!important}.pv-stage.zoomed{cursor:grab}.pv-stage.zoomed.drag{cursor:grabbing}',
        '.pv-notebox{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:12px}.pv-notebox[hidden]{display:none}',
        '.pv-note{position:relative;width:100%;max-width:760px;max-height:92vh;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;overflow:auto;background:#fff;color:#1f2937;padding:16px 20px;font-size:14px;line-height:1.55;border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,.3)}.pv-note-x{position:sticky;float:right;top:0;height:32px;padding:0 12px;border:1px solid #d1d5db;border-radius:8px;background:#fff;cursor:pointer;font-size:13px;color:#374151}.pv-note-x:hover{background:#f3f4f6}',
        '.pv-note h3{margin:0 0 8px;font-size:17px}.pv-note h4{margin:14px 0 4px;font-size:14px}.pv-note pre{margin:6px 0;padding:8px 10px;background:#f3f4f6;border-radius:8px;overflow:auto;font-size:12.5px;white-space:pre-wrap;word-break:break-all}.pv-note code{background:#f3f4f6;padding:0 4px;border-radius:4px}.pv-note ol,.pv-note ul{margin:4px 0;padding-left:20px}',
        '.pv-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:16px;color:#e5e7eb;font-size:14px;background:rgba(11,16,32,.85);z-index:3}.pv-msg.err{color:#fecaca}.pv-msg[hidden]{display:none}',
        '.pp-container{position:relative;width:100%}.pp-sh{will-change:transform,opacity}.pp-slide *{box-sizing:border-box}.pp-slide img{user-select:none;-webkit-user-drag:none}'
    ].join('\n');
    function injectCss() {
        if (document.getElementById('pvCss')) return;
        var s = document.createElement('style'); s.id = 'pvCss'; s.textContent = CSS; document.head.appendChild(s);
    }
    function loadScript(src, globalName) {
        if (root[globalName]) return Promise.resolve();
        return new Promise(function (ok, bad) {
            var s = document.createElement('script'); s.src = src;
            s.onload = function () { root[globalName] ? ok() : bad(new Error('Nạp ' + src + ' xong nhưng thiếu ' + globalName + '.')); };
            s.onerror = function () { bad(new Error('Không nạp được ' + src + '.')); };
            document.head.appendChild(s);
        });
    }
    function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
    function btn(label, title) { var b = el('button'); b.type = 'button'; b.textContent = label; b.title = title || label; b.setAttribute('aria-label', title || label); return b; }
    function sep() { return el('span', 'pv-sep'); }
    /** [BỔ SUNG] Bảng "Ghi chú PPTX": hướng dẫn làm file .pptx có giọng nói (nút loa). Nội dung tĩnh, KHÔNG phụ thuộc file đang xem.
     *  Nút mở bảng nằm ở trang Lưu trữ file (/code/files, views/code/storage.pug → fileStorage.js gọi PptxView.openNote()), KHÔNG còn nằm trong trình xem slide. */
    var NOTE_HTML = '<h3 style="margin-top:0">📝 Cách làm PowerPoint có giọng nói</h3>' +
        '<p>Trình xem đọc to khi bấm vào một <b>hình ảnh</b> (vd. biểu tượng loa) có thuộc tính <b>Alt text → Tiêu đề (title)</b> bắt đầu bằng <code>tts:</code> + JSON. Bấm lại để dừng; bấm hình không làm chuyển slide.</p>' +
        '<h4>1. Giọng trình duyệt (làm nhanh, không cần tệp âm thanh)</h4>' +
        '<pre>tts:{"t":"sheep","r":0.9}\ntts:{"t":"你好","lang":"zh"}\ntts:{"t":"Hi!","v":"m"}\ntts:{"seq":[{"t":"Hi!","v":"m"},{"t":"Hello","v":"f"}]}</pre>' +
        '<ul><li><code>t</code> chữ cần đọc · <code>r</code> tốc độ (1 = thường, 0.6 = chậm) · <code>lang</code> ngôn ngữ (en-US, zh, ja…) · <code>v</code> m|f · <code>seq</code> đọc lần lượt nhiều câu</li>' +
        '<li>Giọng phụ thuộc máy người nghe (Chrome / Edge / Safari). Muốn mọi máy nghe giống nhau → dùng cách 2.</li></ul>' +
        '<h4>2. Giọng thu sẵn (mp3 NHÚNG trong file .pptx — giọng Mỹ Neural, ai nghe cũng giống nhau)</h4>' +
        '<ol><li>Trong title của hình, thêm khoá <code>mp3</code>: <pre>tts:{"t":"Didja","mp3":"audio/p_did_you.mp3","lang":"en-US","r":0.9}</pre></li>' +
        '<li>Tạo các mp3 (cần Python + mạng): <pre>pip install edge-tts\npython make_audio.py --pptx bai-giang.pptx</pre>Script sinh thư mục <code>audio/</code> rồi chép mp3 vào <code>ppt/audio/</code> của file <code>*_audio.pptx</code>.</li>' +
        '<li>Upload file <code>*_audio.pptx</code>. Nút nào thiếu mp3 hoặc mp3 lỗi sẽ tự đọc chữ <code>t</code> bằng giọng trình duyệt.</li></ol>' +
        '<h4>3. Mẹo</h4><ul><li>Từ viết theo cách đọc (vd. <code>stepfahthuh riz</code>) để giọng máy nối âm đúng; muốn IPA thật dùng engine Azure (<code>&lt;phoneme alphabet="ipa"&gt;</code>) trong script.</li>' +
        '<li>Một hình chỉ có 1 title, nên mỗi nút loa là một hình riêng. Đặt tên mp3 ngắn, không dấu, không khoảng trắng.</li></ul>' +
        '<p style="color:#6b7280">Bấm <b>Đóng</b> hoặc phím Esc để đóng bảng này.</p>';

    var noteBox = null, noteKey = null;
    function closeNote() {
        if (noteKey) { document.removeEventListener('keydown', noteKey, true); noteKey = null; }
        if (noteBox) noteBox.hidden = true;
    }
    /** Mở bảng "Ghi chú PPTX" (modal, tự chèn CSS, đóng bằng nút Đóng / Esc / bấm nền). Gọi lần nữa khi đang mở = đóng. */
    function openNote() {
        injectCss();
        if (noteBox && !noteBox.hidden) { closeNote(); return; }
        if (!noteBox) {
            noteBox = el('div', 'pv-notebox'); noteBox.hidden = true;
            var card = el('div', 'pv-note'), x = btn('Đóng (Esc)', 'Đóng'); x.className = 'pv-note-x';
            var body = el('div'); body.innerHTML = NOTE_HTML;
            x.onclick = closeNote; card.appendChild(x); card.appendChild(body); noteBox.appendChild(card);
            noteBox.addEventListener('click', function (e) { if (e.target === noteBox) closeNote(); });
            document.body.appendChild(noteBox);
        }
        noteBox.hidden = false;
        noteKey = function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeNote(); } };
        document.addEventListener('keydown', noteKey, true);
    }

    function render(host, ab, opts) {
        opts = opts || {};
        injectCss();
        var base = opts.base || '/js/';
        host.innerHTML = '';
        var pane = el('div', 'pv'), bar = el('div', 'pv-bar'), stage = el('div', 'pv-stage'), msg = el('div', 'pv-msg');
        stage.style.height = opts.height || 'calc(100vh - 220px)'; stage.style.minHeight = '240px';
        msg.textContent = 'Đang dựng slide…';
        pane.appendChild(bar); pane.appendChild(stage); stage.appendChild(msg); host.appendChild(pane);
        var dead = false, player = null, keyFn = null, fsFn = null, upFn = null, moveFn = null;

        function fail(e) {
            msg.hidden = false; msg.className = 'pv-msg err';
            msg.textContent = (e && e.message ? e.message : 'Không đọc được file PowerPoint.') + ' Bạn có thể bấm "Tải" để mở bằng PowerPoint.';
            if (opts.onError) opts.onError(e);
            throw e;
        }
        return Promise.all([loadScript(base + 'jszip.min.js', 'JSZip'), loadScript(base + 'pptxPlayer.js', 'PptxPlayer'), loadScript(base + 'pptReader.js', 'PptReader'), loadScript(base + 'odpReader.js', 'OdpReader')])
            .then(function () { var R = root.PptReader; return (R.isPpt(ab) ? R.toPptx(ab, root.JSZip) : root.OdpReader.toPptx(ab, root.JSZip)).then(function (x) { return root.PptxPlayer.load(x, root.JSZip); }); })
            .then(function (deck) {
                if (dead) return null;
                if (!deck.slides || !deck.slides.length) throw new Error('File không có slide nào.');
                var n = deck.slides.length;
                var prev = btn('◀', 'Lùi (←)'), next = btn('▶', 'Tiếp / chạy hiệu ứng (→, Space, click)');
                var pageNo = el('input'); pageNo.type = 'number'; pageNo.min = '1'; pageNo.max = String(n); pageNo.value = '1'; pageNo.setAttribute('aria-label', 'Số slide');
                var total = el('b'); total.textContent = String(n);
                var pg = el('span', 'pv-page'); pg.appendChild(pageNo); pg.appendChild(document.createTextNode(' / ')); pg.appendChild(total);
                var stat = el('span', 'pv-stat');
                var zo = btn('−', 'Thu nhỏ'), zr = btn('100%', 'Về vừa khung'), zi = btn('+', 'Phóng to');
                var tdn = btn('A−', 'Chữ nhỏ lại'), tup = btn('A+', 'Chữ to lên');
                var full = btn('⛶ Toàn màn hình', 'Trình chiếu toàn màn hình (f)');
                [prev, pg, next, sep(), zo, zr, zi, sep(), tdn, tup, sep()].forEach(function (x) { bar.appendChild(x); });
                var auto = null;
                if (deck.slides.some(function (s) { return s.transition && s.transition.advTm !== null && s.transition.advTm !== undefined; })) {
                    auto = btn('⏱ Tự chuyển', 'Tự chuyển slide theo thời gian đã cài trong file'); bar.appendChild(auto); bar.appendChild(sep());
                }
                bar.appendChild(full); bar.appendChild(stat);

                player = new root.PptxPlayer.Player(stage, deck, {
                    onChange: function (i) { pageNo.value = String(i.index + 1); stat.textContent = i.steps ? 'hiệu ứng ' + i.step + '/' + i.steps : ''; }
                });
                var ZOOMS = [0.5, 0.75, 1, 1.15, 1.35, 1.5, 1.75, 2, 3], zk = 2;
                function applyZoom(i) {
                    zk = Math.max(0, Math.min(ZOOMS.length - 1, i)); player.setZoom(ZOOMS[zk]);
                    zr.textContent = Math.round(ZOOMS[zk] * 100) + '%'; stage.classList.toggle('zoomed', ZOOMS[zk] > 1);
                    zo.disabled = zk === 0; zi.disabled = zk === ZOOMS.length - 1;
                }
                var TS = [0.85, 1, 1.2, 1.5, 2], tk = 1;
                function applyText(i) { tk = Math.max(0, Math.min(TS.length - 1, i)); player.setTextScale(TS[tk]); tdn.disabled = tk === 0; tup.disabled = tk === TS.length - 1; }
                player.textScale = TS[tk]; tdn.disabled = false; tup.disabled = false;
                return player.show(0).then(function () {
                    if (dead) return null;
                    msg.hidden = true; player.resize(); applyZoom(zk); stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
                    zo.onclick = function (e) { e.stopPropagation(); applyZoom(zk - 1); };
                    zi.onclick = function (e) { e.stopPropagation(); applyZoom(zk + 1); };
                    zr.onclick = function (e) { e.stopPropagation(); applyZoom(2); };
                    tdn.onclick = function (e) { e.stopPropagation(); applyText(tk - 1); };
                    tup.onclick = function (e) { e.stopPropagation(); applyText(tk + 1); };
                    prev.onclick = function () { player.prev(); }; next.onclick = function () { player.next(); };
                    pageNo.onchange = function () { player.goto(Number(pageNo.value) - 1); };
                    function toggleFull() {
                        if (document.fullscreenElement) { if (document.exitFullscreen) document.exitFullscreen(); }
                        else if (pane.requestFullscreen) pane.requestFullscreen().catch(function () { });
                    }
                    full.onclick = toggleFull;
                    if (auto) auto.onclick = function () { var on = !auto.classList.contains('on'); auto.classList.toggle('on', on); player.setAutoAdvance(on); };
                    // bấm slide = bước tiếp; khi đang zoom > 100% kéo chuột để di chuyển (kéo không tính là bấm)
                    var dragged = false, down = false, dx0 = 0, dy0 = 0, sl0 = 0, st0 = 0;
                    stage.addEventListener('click', function () { if (dragged) { dragged = false; return; } player.next(); });
                    stage.addEventListener('mousedown', function (e) { if (e.button !== 0 || ZOOMS[zk] <= 1) return; down = true; dragged = false; dx0 = e.clientX; dy0 = e.clientY; sl0 = stage.scrollLeft; st0 = stage.scrollTop; });
                    moveFn = function (e) {
                        if (!down) return; var mx = e.clientX - dx0, my = e.clientY - dy0;
                        if (!dragged && Math.abs(mx) + Math.abs(my) < 5) return;
                        dragged = true; stage.classList.add('drag'); stage.scrollLeft = sl0 - mx; stage.scrollTop = st0 - my;
                    };
                    upFn = function () { down = false; stage.classList.remove('drag'); };
                    window.addEventListener('mousemove', moveFn); window.addEventListener('mouseup', upFn);
                    var tx = 0, ty = 0, tt = 0;
                    stage.addEventListener('touchstart', function (e) { if (e.touches.length === 1) { tx = e.touches[0].clientX; ty = e.touches[0].clientY; tt = Date.now(); } }, { passive: true });
                    stage.addEventListener('touchend', function (e) {
                        if (!e.changedTouches.length || ZOOMS[zk] > 1) return;
                        var dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
                        if (Date.now() - tt < 600 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { e.preventDefault(); dx < 0 ? player.next() : player.prev(); }
                    }, { passive: false });
                    // phím: bắt ở pha capture để không lan ra cửa sổ cha (← → chuyển file)
                    keyFn = function (e) {
                        if (e.altKey || e.ctrlKey || e.metaKey) return;
                        var t = e.target && e.target.tagName; if (t === 'INPUT' || t === 'TEXTAREA') return;
                        var k = e.key, go = 0;
                        if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === ' ' || k === 'Enter') go = 1;
                        else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace') go = -1;
                        else if (k === 'Home') { e.preventDefault(); e.stopPropagation(); player.goto(0); return; }
                        else if (k === 'End') { e.preventDefault(); e.stopPropagation(); player.goto(n - 1); return; }
                        else if (k === 'f' || k === 'F') { e.preventDefault(); e.stopPropagation(); toggleFull(); return; }
                        else return;
                        e.preventDefault(); e.stopPropagation();
                        go > 0 ? player.next() : player.prev();
                    };
                    document.addEventListener('keydown', keyFn, true);
                    fsFn = function () { setTimeout(function () { if (player && !dead) player.resize(); }, 150); };
                    document.addEventListener('fullscreenchange', fsFn);
                    return {
                        player: player, deck: deck,
                        destroy: function () {
                            dead = true;
                            if (keyFn) document.removeEventListener('keydown', keyFn, true);
                            if (fsFn) document.removeEventListener('fullscreenchange', fsFn);
                            if (moveFn) window.removeEventListener('mousemove', moveFn);
                            if (upFn) window.removeEventListener('mouseup', upFn);
                            try { if (document.fullscreenElement === pane) document.exitFullscreen(); } catch (_) { }
                            try { player.destroy(); } catch (_) { }
                            host.innerHTML = '';
                        }
                    };
                });
            })
            .catch(fail);
    }

    root.PptxView = { canView: canView, render: render, openNote: openNote, closeNote: closeNote, EXTS: VIEW_EXTS };
})(typeof window !== 'undefined' ? window : this);
