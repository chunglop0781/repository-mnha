// public/js/imgZoom.js — phóng to / thu nhỏ ảnh trong trình xem ảnh (Lưu trữ file + trình phát ảnh).
//   ImgZoom.attach(img, { maxH: '78vh' }) → { el, reset(), zoomBy(f), destroy() }
//     Bọc <img> vào khung cuộn kèm thanh nút  －  [xx%]  ＋  Vừa khung  1:1.
//     Cách dùng: lấy `el` (khung) thay cho img để chèn vào trang — hàm tự bọc img vào khung.
//   Cách điều khiển: nút, phím + − 0, Ctrl+lăn chuột, chụm 2 ngón (điện thoại), bấm đúp (vừa khung ↔ 2×), kéo để di chuyển khi đã phóng to.
(function (root) {
    'use strict';
    var MIN = 0.1, MAX = 12, STEP = 1.25;
    var CSS = '.imgz{display:flex;flex-direction:column;gap:6px;align-items:stretch;width:100%}' +
        '.imgz-bar{display:flex;gap:6px;align-items:center;justify-content:center;flex-wrap:wrap}' +
        '.imgz-bar button{min-width:36px;height:32px;padding:0 10px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font:600 14px/1 system-ui,sans-serif;cursor:pointer}' +
        '.imgz-bar button:hover{background:#f1f5f9}.imgz-bar button:disabled{opacity:.4;cursor:default}' +
        '.imgz-bar .imgz-pct{min-width:56px;text-align:center;font:600 13px/1 system-ui,sans-serif;color:#475569}' +
        '.imgz-view{overflow:auto;text-align:center;touch-action:pan-x pan-y;-webkit-overflow-scrolling:touch;border-radius:6px}' +
        '.imgz-view.zoomed{cursor:grab}.imgz-view.drag{cursor:grabbing;user-select:none}' +
        '.imgz-view img{display:block;margin:0 auto;max-width:100%;object-fit:contain;transition:none}';
    function style() { if (document.getElementById('imgz-css')) return; var s = document.createElement('style'); s.id = 'imgz-css'; s.textContent = CSS; document.head.appendChild(s); }
    function btn(label, title, fn) { var b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title; b.onclick = fn; return b; }

    function attach(img, opts) {
        opts = opts || {}; style();
        var maxH = opts.maxH || '78vh';
        var wrap = document.createElement('div'); wrap.className = 'imgz';
        var bar = document.createElement('div'); bar.className = 'imgz-bar';
        var view = document.createElement('div'); view.className = 'imgz-view'; view.style.maxHeight = maxH;
        var z = 1, baseW = 0, baseH = 0;           // z = hệ số so với cỡ "vừa khung"
        var pct = document.createElement('span'); pct.className = 'imgz-pct'; pct.textContent = '…';
        var bOut = btn('－', 'Thu nhỏ (phím −)', function () { zoomBy(1 / STEP); });
        var bIn = btn('＋', 'Phóng to (phím +)', function () { zoomBy(STEP); });
        var bFit = btn('Vừa khung', 'Vừa khung (phím 0)', function () { reset(); });
        var bOne = btn('1:1', 'Kích thước thật của ảnh', function () { if (img.naturalWidth && baseW) setZoom(img.naturalWidth / baseW); });
        bar.appendChild(bOut); bar.appendChild(pct); bar.appendChild(bIn); bar.appendChild(bFit); bar.appendChild(bOne);
        img.style.maxHeight = maxH; img.classList.remove('max-w-full', 'max-h-[78vh]', 'object-contain', 'mx-auto');
        view.appendChild(img); wrap.appendChild(bar); wrap.appendChild(view);

        function measure() { var r = img.getBoundingClientRect(); if (z === 1 && r.width) { baseW = r.width; baseH = r.height; } }
        function paint() {
            if (!baseW) measure();
            var w = baseW * z, nat = img.naturalWidth || 0;
            pct.textContent = nat ? Math.round(w / nat * 100) + '%' : Math.round(z * 100) + '%';
            bOut.disabled = z <= MIN + 1e-6; bIn.disabled = z >= MAX - 1e-6;
            view.classList.toggle('zoomed', Math.abs(z - 1) > 1e-3 && (view.scrollWidth > view.clientWidth || view.scrollHeight > view.clientHeight));
        }
        function setZoom(nz, cx, cy) {
            if (!baseW) { measure(); if (!baseW) return; }
            nz = Math.max(MIN, Math.min(MAX, nz));
            var vr = view.getBoundingClientRect();
            var px = cx == null ? vr.width / 2 : cx - vr.left, py = cy == null ? vr.height / 2 : cy - vr.top;
            var fx = (view.scrollLeft + px) / Math.max(1, view.scrollWidth), fy = (view.scrollTop + py) / Math.max(1, view.scrollHeight);
            z = nz;
            if (Math.abs(z - 1) < 1e-3) { z = 1; img.style.width = ''; img.style.maxWidth = '100%'; img.style.maxHeight = maxH; }
            else { img.style.maxWidth = 'none'; img.style.maxHeight = 'none'; img.style.width = Math.round(baseW * z) + 'px'; img.style.height = 'auto'; }
            view.scrollLeft = fx * view.scrollWidth - px; view.scrollTop = fy * view.scrollHeight - py;
            paint();
        }
        function zoomBy(f, cx, cy) { setZoom(z * f, cx, cy); }
        function reset() { z = 1; img.style.width = ''; img.style.height = ''; img.style.maxWidth = '100%'; img.style.maxHeight = maxH; view.scrollLeft = 0; view.scrollTop = 0; paint(); }

        // ảnh có thể đã tải xong trước khi khung được chèn vào trang (đo được 0) → thử lại vài khung hình cho tới khi có kích thước
        (function settle(n) { if (z !== 1) return; measure(); if (!baseW && n < 60) return requestAnimationFrame(function () { settle(n + 1); }); paint(); })(0);
        img.addEventListener('load', function () { z = 1; img.style.width = ''; img.style.height = ''; img.style.maxWidth = '100%'; img.style.maxHeight = maxH; measure(); paint(); });
        function onResize() { if (z === 1) { measure(); paint(); } else { var r = Math.max(1, view.clientWidth); baseW = baseW || r; paint(); } }
        root.addEventListener('resize', onResize);

        // Ctrl + lăn chuột (và chụm trên touchpad) = phóng/thu quanh con trỏ
        view.addEventListener('wheel', function (e) { if (!e.ctrlKey) return; e.preventDefault(); zoomBy(e.deltaY < 0 ? STEP : 1 / STEP, e.clientX, e.clientY); }, { passive: false });
        view.addEventListener('dblclick', function (e) { if (z === 1) { setZoom(2, e.clientX, e.clientY); } else reset(); });
        // kéo để di chuyển + chụm 2 ngón
        var ptrs = {}, dragX = 0, dragY = 0, pinch0 = 0, pinchZ = 1;
        function dist() { var k = Object.keys(ptrs); if (k.length < 2) return 0; var a = ptrs[k[0]], b = ptrs[k[1]]; return Math.hypot(a.x - b.x, a.y - b.y); }
        view.addEventListener('pointerdown', function (e) {
            ptrs[e.pointerId] = { x: e.clientX, y: e.clientY }; dragX = e.clientX; dragY = e.clientY;
            if (Object.keys(ptrs).length === 2) { pinch0 = dist(); pinchZ = z; }
            else if (view.classList.contains('zoomed')) { view.classList.add('drag'); try { view.setPointerCapture(e.pointerId); } catch (_) { } }
        });
        view.addEventListener('pointermove', function (e) {
            if (!ptrs[e.pointerId]) return; ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
            if (Object.keys(ptrs).length >= 2) { if (pinch0) { e.preventDefault(); var k = Object.keys(ptrs), a = ptrs[k[0]], b = ptrs[k[1]]; setZoom(pinchZ * dist() / pinch0, (a.x + b.x) / 2, (a.y + b.y) / 2); } return; }
            if (view.classList.contains('drag')) { view.scrollLeft -= e.clientX - dragX; view.scrollTop -= e.clientY - dragY; dragX = e.clientX; dragY = e.clientY; }
        });
        function up(e) { delete ptrs[e.pointerId]; pinch0 = 0; view.classList.remove('drag'); }
        view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
        view.style.touchAction = 'none';
        // phím + − 0 (không chặn khi đang gõ chữ)
        function onKey(e) {
            if (!wrap.isConnected || /INPUT|TEXTAREA|SELECT/.test((e.target.tagName || '')) || e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(STEP); }
            else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / STEP); }
            else if (e.key === '0') { e.preventDefault(); reset(); }
        }
        document.addEventListener('keydown', onKey);
        return {
            el: wrap, reset: reset, zoomBy: zoomBy, setZoom: setZoom, get zoom() { return z; },
            destroy: function () { document.removeEventListener('keydown', onKey); root.removeEventListener('resize', onResize); }
        };
    }
    root.ImgZoom = { attach: attach, MIN: MIN, MAX: MAX };
})(typeof window !== 'undefined' ? window : this);
