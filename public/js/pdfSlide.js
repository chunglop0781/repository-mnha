// public/js/pdfSlide.js — thêm lựa chọn "PDF slide" (trình chiếu) cho PDF mà TẤT CẢ các trang đều ngang (rộng > cao).
//   Khung "PDF thường" do nơi gọi tự dựng, file này KHÔNG đổi gì trong đó: chỉ ẩn/hiện khi đổi chế độ. Mặc định = PDF thường.
//   Thư viện: public/vendor/pdfjs/ (pdfjs-dist 4.10.38 bản legacy, tự host — hợp CSP script-src 'self'), chỉ nạp khi mở PDF.
//   PDF dọc / trộn dọc-ngang / vuông / có mật khẩu / đọc lỗi → không hiện lựa chọn, xem y như cũ.
//   API:  PdfSlide.attach(phầnTửChứa, Blob, { height }) → { destroy() }   (gọi SAU khi đã gắn khung PDF thường vào phần tử chứa)
//   Phím (chỉ ở chế độ slide): → ↓ PageDown Space Enter = sau · ← ↑ PageUp Backspace = trước · Home / End · f = toàn màn hình.
(function (root) {
    'use strict';
    var BASE = '/vendor/pdfjs/';
    var CSS = [
        '.ps-tabs{display:flex;justify-content:center;gap:6px;margin:0 0 10px}',
        '.ps-tabs button,.ps-bar button{min-width:36px;height:36px;padding:0 14px;border:1px solid #d1d5db;border-radius:8px;background:#fff;color:#1f2937;font-size:14px;cursor:pointer}',
        '.ps-tabs button[aria-pressed="true"]{background:#4f46e5;border-color:#4f46e5;color:#fff}',
        '.ps{display:flex;flex-direction:column;background:#0b1020;border-radius:12px;overflow:hidden;text-align:left}',
        '.ps[hidden]{display:none}',
        '.ps-bar{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:6px;padding:8px;background:#f9fafb;border-bottom:1px solid #e5e7eb;color:#374151;font-size:14px}',
        '.ps-bar button:disabled{opacity:.4;cursor:default}',
        '.ps-bar input{width:60px;height:36px;text-align:center;border:1px solid #d1d5db;border-radius:8px}',
        '.ps-stage{position:relative;display:flex;align-items:center;justify-content:center;min-height:200px;overflow:hidden;cursor:pointer;outline:none;touch-action:pan-y pinch-zoom}',
        '.ps-stage canvas{display:block;background:#fff}',
        '.ps:fullscreen,.ps.ps-max{border-radius:0;background:#000}',
        '.ps.ps-max{position:fixed;inset:0;z-index:2147483000;padding:env(safe-area-inset-top,0) 0 env(safe-area-inset-bottom,0)}',
        '.ps:fullscreen .ps-stage,.ps.ps-max .ps-stage{flex:1;height:auto!important;min-height:0}'
    ].join('\n');

    function injectCss() {
        if (document.getElementById('psCss')) return;
        var s = document.createElement('style'); s.id = 'psCss'; s.textContent = CSS; document.head.appendChild(s);
    }
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
    function btn(text, title) { var b = el('button', '', text); b.type = 'button'; if (title) { b.title = title; b.setAttribute('aria-label', title); } return b; }

    var libPromise = null;
    function lib() {
        if (!libPromise) libPromise = import(BASE + 'pdf.min.mjs').then(function (m) { m.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.mjs'; return m; });
        libPromise.catch(function () { libPromise = null; });      // lỗi mạng → lần sau thử lại
        return libPromise;
    }

    /** true khi MỌI trang đều rộng > cao (đã tính xoay trang). Gặp trang đầu tiên không ngang thì dừng. */
    function allLandscape(doc) {
        function check(n) {
            if (n > doc.numPages) return Promise.resolve(true);
            return doc.getPage(n).then(function (p) {
                var v = p.getViewport({ scale: 1 });
                return v.width > v.height ? check(n + 1) : false;
            });
        }
        return check(1);
    }

    function attach(host, blob, opts) {
        opts = opts || {};
        var dead = false, task = null, cleanup = [];
        var api = {
            destroy: function () {
                if (dead) return; dead = true;
                cleanup.forEach(function (f) { try { f(); } catch (_) { } }); cleanup = [];
                if (task) { try { task.destroy(); } catch (_) { } task = null; }
            }
        };
        Promise.all([lib(), blob.arrayBuffer()]).then(function (r) {
            if (dead) return null;
            task = r[0].getDocument({ data: new Uint8Array(r[1]), cMapUrl: BASE + 'cmaps/', cMapPacked: true, standardFontDataUrl: BASE + 'standard_fonts/', isEvalSupported: false });
            return task.promise.then(function (doc) {
                return allLandscape(doc).then(function (ok) {
                    if (dead) return;
                    if (ok) build(host, doc, opts, cleanup);
                    else { task.destroy(); task = null; }
                });
            });
        }).catch(function (e) { if (!dead && root.console) console.warn('PDF slide:', e && e.message ? e.message : e); });
        return api;
    }

    function build(host, doc, opts, cleanup) {
        injectCss();
        var normal = Array.prototype.slice.call(host.children), n = doc.numPages;
        var tabs = el('div', 'ps-tabs'), tNormal = btn('PDF thường'), tSlide = btn('PDF slide');
        tabs.appendChild(tNormal); tabs.appendChild(tSlide);
        tNormal.setAttribute('aria-pressed', 'true'); tSlide.setAttribute('aria-pressed', 'false');

        var pane = el('div', 'ps'), bar = el('div', 'ps-bar'), stage = el('div', 'ps-stage');
        pane.hidden = true; stage.tabIndex = 0; stage.setAttribute('aria-label', 'Trình chiếu PDF');
        stage.style.height = opts.height || 'calc(100vh - 200px)';
        var prev = btn('◀', 'Trang trước (←)'), next = btn('▶', 'Trang sau (→, Space, bấm vào slide)'), full = btn('⛶ Toàn màn hình', 'Toàn màn hình (f)');
        var num = el('input'); num.type = 'number'; num.min = '1'; num.max = String(n); num.setAttribute('aria-label', 'Số trang');
        [prev, num, el('span', '', '/ ' + n), next, full].forEach(function (x) { bar.appendChild(x); });
        pane.appendChild(bar); pane.appendChild(stage);
        host.insertBefore(tabs, host.firstChild); host.appendChild(pane);

        var cur = 0, on = false, seq = 0, cache = {}, sizeKey = '', timer = null;

        // Vẽ một trang vừa khít khung; giữ lại trang hiện tại và hai trang kề để lật không bị chờ.
        function draw(i) {
            var key = stage.clientWidth + 'x' + stage.clientHeight;
            if (key !== sizeKey) { sizeKey = key; cache = {}; }
            if (!cache[i]) {
                var W = stage.clientWidth, H = stage.clientHeight;
                cache[i] = doc.getPage(i + 1).then(function (page) {
                    var v1 = page.getViewport({ scale: 1 }), fit = Math.min(W / v1.width, H / v1.height);
                    var dpr = Math.min(root.devicePixelRatio || 1, 4096 / (v1.width * fit), 3);
                    var v = page.getViewport({ scale: fit * dpr }), c = el('canvas');
                    c.width = Math.floor(v.width); c.height = Math.floor(v.height);
                    c.style.width = Math.floor(v1.width * fit) + 'px'; c.style.height = Math.floor(v1.height * fit) + 'px';
                    return page.render({ canvasContext: c.getContext('2d'), viewport: v }).promise.then(function () { return c; });
                });
                cache[i].catch(function () { delete cache[i]; });
            }
            return cache[i];
        }
        function show(i) {
            cur = Math.max(0, Math.min(n - 1, i || 0));
            num.value = String(cur + 1); prev.disabled = cur === 0; next.disabled = cur === n - 1;
            if (!on || !stage.clientWidth || !stage.clientHeight) return;
            var my = ++seq, at = cur;
            draw(at).then(function (c) {
                if (my !== seq) return;
                stage.textContent = ''; stage.appendChild(c);
                Object.keys(cache).forEach(function (k) { if (Math.abs(k - at) > 1) delete cache[k]; });
                if (at + 1 < n) draw(at + 1);
            }).catch(function () { if (my === seq) stage.textContent = 'Không vẽ được trang này.'; });
        }
        function redraw() { clearTimeout(timer); timer = setTimeout(function () { show(cur); }, 120); }

        function isFull() { return document.fullscreenElement === pane || pane.classList.contains('ps-max'); }
        function setMax(v) { pane.classList.toggle('ps-max', v); redraw(); }      // iPhone không cho phần tử toàn màn hình → phủ kín cửa sổ
        function exitFull() { if (document.fullscreenElement === pane) document.exitFullscreen(); else setMax(false); }
        function toggleFull() {
            if (isFull()) exitFull();
            else if (pane.requestFullscreen) pane.requestFullscreen().catch(function () { setMax(true); });
            else setMax(true);
            stage.focus({ preventScroll: true });
        }

        // Bắt phím ở pha capture để ← → lật trang chứ không chuyển sang file khác.
        function onKey(e) {
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            var k = e.key, tag = e.target && e.target.tagName;
            if (k === 'Escape') { if (isFull()) { e.preventDefault(); e.stopPropagation(); exitFull(); } return; }
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;
            if ((tag === 'BUTTON' || tag === 'A') && (k === ' ' || k === 'Enter')) return;
            if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === ' ' || k === 'Enter') show(cur + 1);
            else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace') show(cur - 1);
            else if (k === 'Home') show(0);
            else if (k === 'End') show(n - 1);
            else if (k === 'f' || k === 'F') toggleFull();
            else return;
            e.preventDefault(); e.stopPropagation();
        }

        function setMode(slide) {
            if (slide === on) return;
            on = slide;
            tNormal.setAttribute('aria-pressed', String(!slide)); tSlide.setAttribute('aria-pressed', String(slide));
            normal.forEach(function (x) { if (slide) { x.dataset.psDisplay = x.style.display; x.style.display = 'none'; } else x.style.display = x.dataset.psDisplay || ''; });
            pane.hidden = !slide;
            if (slide) { document.addEventListener('keydown', onKey, true); show(cur); stage.focus({ preventScroll: true }); }
            else document.removeEventListener('keydown', onKey, true);
        }

        tNormal.onclick = function () { setMode(false); };
        tSlide.onclick = function () { setMode(true); };
        prev.onclick = function () { show(cur - 1); };
        next.onclick = function () { show(cur + 1); };
        full.onclick = toggleFull;
        num.onchange = function () { show(Number(num.value) - 1); };

        var swiped = false, tx = 0, ty = 0;
        stage.addEventListener('click', function () { if (swiped) { swiped = false; return; } show(cur + 1); });
        stage.addEventListener('touchstart', function (e) { swiped = false; if (e.touches.length === 1) { tx = e.touches[0].clientX; ty = e.touches[0].clientY; } }, { passive: true });
        stage.addEventListener('touchend', function (e) {
            if (!e.changedTouches.length) return;
            var dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { swiped = true; show(dx < 0 ? cur + 1 : cur - 1); }
        }, { passive: true });

        document.addEventListener('fullscreenchange', redraw);
        root.addEventListener('resize', redraw);
        cleanup.push(function () {
            clearTimeout(timer); seq++; cache = {};
            document.removeEventListener('keydown', onKey, true);
            document.removeEventListener('fullscreenchange', redraw);
            root.removeEventListener('resize', redraw);
            if (document.fullscreenElement === pane) document.exitFullscreen();
            tabs.remove(); pane.remove();
        });
        show(0);
    }

    root.PdfSlide = { attach: attach };
})(window);
