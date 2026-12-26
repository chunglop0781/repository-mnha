// public/js/erView.js — thu phóng, kéo lướt, toàn màn hình, đổi dạng nhìn và in sơ đồ ER
(function () {
    'use strict';
    window.ErView = function (app) {
        const $ = (id) => document.getElementById(id);
        const stage = $('erStage'), wrap = $('erCanvasWrap'), sizer = $('erSizer'), canvas = $('erCanvas'), chenSvg = $('erChen');
        const view = { mode: 'table', zoom: 1, notation: 'color' };
        try { if (localStorage.getItem('erNotation') === 'classic') view.notation = 'classic'; } catch (_) { /* */ }
        let model = null;
        let base = { width: 2400, height: 1600 };

        function resize(width, height) {
            base = { width, height };
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
            canvas.style.transform = `scale(${view.zoom})`;
            sizer.style.width = `${width * view.zoom}px`;
            sizer.style.height = `${height * view.zoom}px`;
            $('btnZoomReset').textContent = `${Math.round(view.zoom * 100)}%`;
        }

        // phóng quanh điểm (cx, cy) tính trong khung nhìn
        function setZoom(z, cx = wrap.clientWidth / 2, cy = wrap.clientHeight / 2) {
            const next = Math.min(3, Math.max(0.15, z));
            const x = (wrap.scrollLeft + cx) / view.zoom, y = (wrap.scrollTop + cy) / view.zoom;
            view.zoom = next;
            resize(base.width, base.height);
            wrap.scrollLeft = x * next - cx;
            wrap.scrollTop = y * next - cy;
        }

        // khung bao phần thật sự có hình
        function bounds() {
            const boxes = view.mode === 'chen'
                ? (model ? model.nodes.map((n) => [n.x - n.w / 2, n.y - n.h / 2, n.x + n.w / 2, n.y + n.h / 2]) : [])
                : [...canvas.querySelectorAll('.er-table-card')].map((e) => [e.offsetLeft, e.offsetTop, e.offsetLeft + e.offsetWidth, e.offsetTop + e.offsetHeight])
                    .concat([...canvas.querySelectorAll('.er-rel-path')].map((p) => { const b = p.getBBox(); return [b.x, b.y, b.x + b.width, b.y + b.height]; }));
            if (!boxes.length) return null;
            const x = Math.min(...boxes.map((b) => b[0])) - 20, y = Math.min(...boxes.map((b) => b[1])) - 20;
            return { x, y, width: Math.max(...boxes.map((b) => b[2])) + 20 - x, height: Math.max(...boxes.map((b) => b[3])) + 20 - y };
        }

        function fit() {
            const b = bounds();
            if (!b) return;
            view.zoom = Math.min(1.5, Math.max(0.15, Math.min(wrap.clientWidth / b.width, wrap.clientHeight / b.height)));
            resize(base.width, base.height);
            wrap.scrollLeft = b.x * view.zoom;
            wrap.scrollTop = b.y * view.zoom;
        }

        function paintChen() {
            chenSvg.innerHTML = ErChen.toSvg(model, view.notation);
            const s = ErChen.size(model);
            chenSvg.setAttribute('width', s.width);
            chenSvg.setAttribute('height', s.height);
            resize(s.width, s.height);
        }

        function renderChen() {
            model = ErChen.build(app.state());
            paintChen();
        }

        function setMode(mode) {
            view.mode = mode;
            stage.classList.toggle('er-mode-chen', mode === 'chen');
            stage.classList.toggle('er-mode-table', mode === 'table');
            $('btnViewTable').setAttribute('aria-pressed', String(mode === 'table'));
            $('btnViewChen').setAttribute('aria-pressed', String(mode === 'chen'));
            app.render();
            requestAnimationFrame(() => requestAnimationFrame(fit)); // đợi vẽ xong mới canh vừa khung
        }
        $('btnViewTable').addEventListener('click', () => setMode('table'));
        $('btnViewChen').addEventListener('click', () => setMode('chen'));

        // 2 kiểu ký hiệu của dạng ER (Chen)
        const setNotation = (n) => {
            view.notation = n;
            $('btnNoteColor').setAttribute('aria-pressed', String(n === 'color'));
            $('btnNoteClassic').setAttribute('aria-pressed', String(n === 'classic'));
            try { localStorage.setItem('erNotation', n); } catch (_) { /* */ }
            if (view.mode === 'chen' && model) paintChen();
        };
        $('btnNoteColor').addEventListener('click', () => setNotation('color'));
        $('btnNoteClassic').addEventListener('click', () => setNotation('classic'));
        setNotation(view.notation);

        $('btnZoomIn').addEventListener('click', () => setZoom(view.zoom * 1.2));
        $('btnZoomOut').addEventListener('click', () => setZoom(view.zoom / 1.2));
        $('btnZoomReset').addEventListener('click', () => setZoom(1));
        $('btnZoomFit').addEventListener('click', fit);
        wrap.addEventListener('wheel', (e) => {
            if (!e.ctrlKey && !e.metaKey) return;
            e.preventDefault();
            const r = wrap.getBoundingClientRect();
            setZoom(view.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - r.left, e.clientY - r.top);
        }, { passive: false });

        // kéo nền để lướt; ở dạng Chen kéo hình để xếp lại (cảm ứng dùng cuộn sẵn có của trình duyệt)
        const drag = (move, up) => {
            const end = () => {
                window.removeEventListener('mousemove', move);
                window.removeEventListener('mouseup', end);
                if (up) up();
            };
            window.addEventListener('mousemove', move);
            window.addEventListener('mouseup', end);
        };
        wrap.addEventListener('mousedown', (e) => {
            if (e.button !== 0 || e.target.closest('.er-table-card, .er-rel-path')) return;
            const r = wrap.getBoundingClientRect();
            if (e.clientX - r.left > wrap.clientWidth || e.clientY - r.top > wrap.clientHeight) return; // thanh cuộn
            e.preventDefault();
            const sx = e.clientX, sy = e.clientY;
            const el = e.target.closest('.er-chen-node');
            const n = el && model.nodes.find((x) => x.key === el.dataset.key);
            if (n) {
                const ox = n.x, oy = n.y;
                drag((ev) => {
                    if (ev.clientX === sx && ev.clientY === sy) return;
                    n.x = Math.max(n.w / 2, ox + (ev.clientX - sx) / view.zoom);
                    n.y = Math.max(n.h / 2, oy + (ev.clientY - sy) / view.zoom);
                    const st = app.state();
                    (st.chen || (st.chen = {}))[n.key] = [n.x, n.y];
                    paintChen();
                });
                return;
            }
            const left = wrap.scrollLeft, top = wrap.scrollTop;
            wrap.classList.add('panning');
            drag((ev) => {
                wrap.scrollLeft = left - (ev.clientX - sx);
                wrap.scrollTop = top - (ev.clientY - sy);
            }, () => wrap.classList.remove('panning'));
        });

        // nhấp đúp hình thoi để đặt tên quan hệ
        chenSvg.addEventListener('dblclick', (e) => {
            const el = e.target.closest('.er-chen-node');
            const n = el && model.nodes.find((x) => x.key === el.dataset.key);
            if (!n || n.kind !== 'rel') return;
            const name = prompt('Tên quan hệ:', n.label);
            if (!name || !name.trim()) return;
            const st = app.state();
            (st.relNames || (st.relNames = {}))[n.key] = name.trim();
            renderChen();
        });

        // toàn màn hình (iPhone không hỗ trợ requestFullscreen cho div → phủ kín bằng CSS)
        const fullButton = $('btnFull');
        const syncFull = () => {
            const on = document.fullscreenElement === stage || stage.classList.contains('er-full');
            fullButton.textContent = on ? 'Thu nhỏ' : 'Toàn màn hình';
        };
        const cssFull = (on) => { stage.classList.toggle('er-full', on); syncFull(); };
        fullButton.addEventListener('click', () => {
            if (document.fullscreenElement) document.exitFullscreen();
            else if (stage.classList.contains('er-full')) cssFull(false);
            else if (stage.requestFullscreen) stage.requestFullscreen().catch(() => cssFull(true));
            else cssFull(true);
        });
        document.addEventListener('fullscreenchange', syncFull);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stage.classList.contains('er-full')) cssFull(false); });

        // in toàn bộ sơ đồ đang xem, vừa một trang
        $('btnPrint').addEventListener('click', () => {
            const b = bounds();
            if (!b) return;
            const landscape = b.width >= b.height;
            const pageW = landscape ? 1060 : 730, pageH = landscape ? 720 : 1050;
            const scale = Math.min(1.4, pageW / b.width, pageH / b.height);
            const copy = canvas.cloneNode(true);
            copy.querySelectorAll('.selected').forEach((e) => e.classList.remove('selected'));
            copy.style.transform = `scale(${scale}) translate(${-b.x}px, ${-b.y}px)`;
            const old = $('erPrintFrame');
            if (old) old.remove();
            const frame = document.createElement('iframe');
            frame.id = 'erPrintFrame';
            frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${pageW}px;height:${pageH}px;border:0`;
            const css = new URL('/css/er-sql.css', location.href).href;
            frame.srcdoc = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${css}"><style>
                @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 8mm; }
                * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                html, body { margin: 0; background: #fff; font-family: system-ui, sans-serif; }
                ul { list-style: none; margin: 0; padding: 0; }
                .page { width: ${Math.floor(b.width * scale)}px; height: ${Math.floor(b.height * scale)}px; overflow: hidden; position: relative; }
                .er-mode-table #erChen, .er-mode-chen #erSvgLayer, .er-mode-chen #erTablesLayer { display: none; }
                </style><div class="page er-mode-${view.mode}">${copy.outerHTML}</div>`;
            frame.onload = () => setTimeout(() => { frame.contentWindow.focus(); frame.contentWindow.print(); }, 150);
            document.body.appendChild(frame);
        });

        return { view, resize, fit, renderChen };
    };
})();
