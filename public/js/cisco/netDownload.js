/* Nút "Tải về" của file .net: hỏi tải .net hay file Packet Tracer. Bài mở từ .pka thì ra .pka, còn lại .pkt. */
(function () {
    'use strict';
    var LIBS = ['engine', 'ipv6', 'cli', 'cli-ios', 'ptExport'], loading = null;
    function load() {
        if (!loading) loading = LIBS.reduce(function (p, name) {
            return p.then(function () {
                return new Promise(function (resolve, reject) {
                    var s = document.createElement('script'); s.src = '/js/cisco/' + name + '.js?v=20';
                    s.onload = resolve; s.onerror = function () { s.remove(); reject(new Error('Không tải được trình chuyển đổi')); };
                    document.head.append(s);
                });
            });
        }, Promise.resolve()).catch(function (e) { loading = null; throw e; });
        return loading;
    }
    async function get(url) {
        var r = await fetch(url, { cache: 'no-cache' });
        if (!r.ok) throw new Error('Không tải được file (đã xoá hoặc đổi tên?)');
        return new Uint8Array(await r.arrayBuffer());
    }
    function save(bytes, name) {
        var url = URL.createObjectURL(new Blob([bytes])), a = document.createElement('a');
        a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
    }
    var extOf = function (info) { return info && info.url && /\.pka(&|$)/i.test(decodeURIComponent(info.url)) ? 'pka' : 'pkt'; };
    var readNet = async function (href) { return JSON.parse(new TextDecoder().decode(await get(href)) || '{}'); };
    // .net -> { bytes, ext, problems }
    async function convert(href) {
        var json = await readNet(href);
        var info = json.annots && json.annots.activity, source = null;
        if (info && info.url) {
            source = await get(info.url);
            // Chưa mở lần nào, hoặc trống do lỗi bản cũ: trả đúng file gốc
            if (!info.built || (!info.v && !(json.devices || []).length)) return { bytes: source, ext: extOf(info), problems: [] };
            if (!json.annots.pt) throw new Error('File .net này tạo từ bản cũ: xoá nó rồi bấm "Làm bài" lại.');
        }
        await load();
        return window.PTExport.build(window.CiscoSim.Net.fromJSON(json), source);
    }
    function el(tag, text, cls) { var e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
    function button(text, cls) { var b = el('button', text, 'px-4 py-2 rounded-lg text-sm ' + cls); b.type = 'button'; return b; }
    async function ask(link) {
        var ext = 'pkt';
        try { var annots = (await readNet(link.href)).annots; ext = extOf(annots && annots.activity); } catch (e) { /* bấm tải sẽ báo lỗi cụ thể */ }
        var file = link.getAttribute('download'), base = file.replace(/\.net$/i, '');
        var dlg = el('dialog', '', 'm-auto rounded-xl p-4 w-full max-w-md');
        var note = el('p', '', 'text-sm mt-3 whitespace-pre-wrap'), row = el('div', '', 'flex flex-wrap gap-2 justify-end');
        var asNet = button('Tải .net', 'border'), asPkt = button('Tải .' + ext, 'bg-indigo-600 text-white'), close = button('Huỷ', 'text-gray-600');
        row.append(close, asNet, asPkt);
        dlg.append(el('h2', 'Tải ' + file, 'font-semibold mb-1 break-all'), el('p', '.net để mở lại trên web này, .' + ext + ' để mở bằng Packet Tracer.', 'text-sm mb-3'), row, note);
        dlg.onclose = function () { dlg.remove(); };
        close.onclick = function () { dlg.close(); };
        asNet.onclick = function () {
            dlg.close();
            var a = document.createElement('a'); a.href = link.href; a.download = file; a.dataset.direct = '1';
            document.body.append(a); a.click(); a.remove();
        };
        asPkt.onclick = async function () {
            asPkt.disabled = true; note.textContent = 'Đang chuyển sang .' + ext + '…';
            try {
                var res = await convert(link.href);
                if (!dlg.isConnected) return; // đã huỷ trong lúc chờ
                var done = function () { save(res.bytes, base.replace(/-lam-bai$/, '') + '.' + res.ext); dlg.close(); };
                if (!res.problems.length) return done();
                note.textContent = 'Không chuyển được:\n- ' + res.problems.join('\n- ');
                asPkt.textContent = 'Vẫn tải .' + res.ext; asPkt.disabled = false; asPkt.onclick = done;
            } catch (e) { note.textContent = 'Không chuyển được: ' + e.message; asPkt.disabled = false; }
        };
        document.body.append(dlg);
        dlg.showModal();
    }
    document.addEventListener('click', function (e) {
        var link = e.target.closest && e.target.closest('a[download]');
        if (!link || link.dataset.direct || !/\.net$/i.test(link.getAttribute('download'))) return;
        e.preventDefault();
        ask(link);
    });
})();
