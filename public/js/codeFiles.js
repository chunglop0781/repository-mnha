(function () {
    var root = document.getElementById('codeFiles'); if (!root) return;
    var lang = root.dataset.lang, dir = root.dataset.dir || '';
    function post(url, body) {
        return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Lỗi'); return j; }); });
    }
    var exts = (root.dataset.exts || '').split(',');
    document.getElementById('btnNewFile').onclick = function () {
        var n = prompt('Tên file (đuôi: ' + exts.map(function (e) { return '.' + e; }).join(', ') + ')'); if (!n) return;
        post('/code/' + lang + '/file', { dir: dir, name: n.trim() }).then(function (j) {
            window.open('/code/' + lang + '/edit?dir=' + encodeURIComponent(dir) + '&file=' + encodeURIComponent(j.file), '_blank');
            location.reload();
        }).catch(function (e) { alert(e.message); });
    };
    document.getElementById('btnNewFolder').onclick = function () {
        var n = prompt('Tên thư mục (chữ, số, - _ . , và dấu ngoặc ( ))'); if (!n) return;
        post('/code/' + lang + '/folder', { dir: dir, name: n.trim() }).then(function () { location.reload(); }).catch(function (e) { alert(e.message); });
    };
    var cb = document.getElementById('btnCiscoUpload'), ci = document.getElementById('ciscoUploadInput');
    if (cb && ci) {
        cb.onclick = function () { ci.value = ''; ci.click(); };
        ci.onchange = async function () {
            var list = Array.prototype.slice.call(ci.files || []);
            if (!list.length) return;
            var existing = Array.prototype.map.call(document.querySelectorAll('.btn-del-file'), function (b) { return b.dataset.file; });
            if (list.some(function (f) { return existing.indexOf(f.name) >= 0; }) && !confirm('Có file trùng tên. Ghi đè?')) return;
            cb.disabled = true;
            try {
                for (var i = 0; i < list.length; i++) {
                    var f = list[i];
                    if (!/\.(pkt|pka)$/i.test(f.name) || f.size > 3 * 1024 * 1024 || !f.size) throw new Error('Chỉ nhận .pkt/.pka từ 1 byte đến 3 MB: ' + f.name);
                    var r = await fetch('/code/cisco/binary?dir=' + encodeURIComponent(dir) + '&file=' + encodeURIComponent(f.name), { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' }, body: f });
                    var j = await r.json(); if (!r.ok) throw new Error(j.error || 'Tải lên thất bại');
                }
                location.reload();
            } catch (e) { alert(e.message); location.reload(); }
            finally { cb.disabled = false; }
        };
    }
    var df = document.getElementById('btnDelFolder');
    if (df) df.onclick = function () {
        if (!confirm('Xoá thư mục "' + dir + '" và mọi file trong đó?')) return;
        post('/code/' + lang + '/delete', { type: 'folder', dir: dir }).then(function () { location.href = '/code/' + lang; }).catch(function (e) { alert(e.message); });
    };
    document.querySelectorAll('.btn-del-file').forEach(function (b) {
        b.onclick = function () {
            if (!confirm('Xoá file "' + b.dataset.file + '"?')) return;
            post('/code/' + lang + '/delete', { type: 'file', dir: dir, file: b.dataset.file }).then(function () { location.reload(); }).catch(function (e) { alert(e.message); });
        };
    });
    if (window.lucide) lucide.createIcons();
})();
