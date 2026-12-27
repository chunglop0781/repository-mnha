/* Vẽ kết quả SQL thành bảng lưới như Excel / DB grid — dùng chung cho trang soạn SQL và trang lịch sử. */
(function (root) {
    // Kết quả SQL cũ (chưa có dữ liệu bảng) → dựng lại bảng từ text "a | b"; không giống bảng thì trả null
    function sqlTextToTables(txt) {
        txt = String(txt || '').replace(/\s+$/, '');
        if (!txt || /^SQL (Error|thực thi xong)/m.test(txt)) return null;
        var out = [];
        var ok = txt.split(/\n\n+/).every(function (blk) {
            var ls = blk.split('\n'); if (ls.length < 1 || !ls[0]) return false;
            var cols = ls[0].split(' | ');
            var vals = ls.slice(1).map(function (l) { return l.split(' | '); });
            if (vals.some(function (r) { return r.length !== cols.length; })) return false;
            out.push({ columns: cols, values: vals.map(function (r) { return r.map(function (x) { return x === 'NULL' ? null : /^-?\d+(\.\d+)?$/.test(x) ? Number(x) : x; }); }) });
            return true;
        });
        return ok && out.length ? out : null;
    }
    // Ô nhị phân '0x…' chứa ảnh (kể cả ảnh bọc header OLE như Northwind) → data URI; không phải ảnh → null
    var IMG_SIGNS = [['89504e470d0a1a0a', 'image/png'], ['ffd8ff', 'image/jpeg'], ['47494638', 'image/gif'], ['424d', 'image/bmp']];
    function imageSrc(v) {
        if (typeof v !== 'string' || v.length < 66 || !/^0x[0-9a-f]+$/i.test(v)) return null;
        var head = v.slice(2, 1200).toLowerCase(), at = -1, type = '';
        for (var i = 0; at < 0 && i < head.length; i += 2) for (var k = 0; k < IMG_SIGNS.length; k++) {
            if (head.substr(i, IMG_SIGNS[k][0].length) !== IMG_SIGNS[k][0]) continue;
            if (IMG_SIGNS[k][1] === 'image/bmp' && head.substr(i + 12, 8) !== '00000000') continue;     // 'BM' + cỡ + 4 byte 0
            at = i + 2; type = IMG_SIGNS[k][1]; break;
        }
        if (at < 0) return null;
        var bin = '';
        for (var j = at; j + 1 < v.length; j += 2) bin += String.fromCharCode(parseInt(v.substr(j, 2), 16));
        return 'data:' + type + ';base64,' + btoa(bin);
    }
    function zoom(src) {      // bấm vào ảnh → xem lớn; bấm lần nữa hoặc Esc để đóng
        var box = document.createElement('div'); box.className = 'sql-zoom';
        var img = document.createElement('img'); img.src = src; img.alt = ''; box.appendChild(img);
        function close() { box.remove(); document.removeEventListener('keydown', key); }
        function key(e) { if (e.key === 'Escape') close(); }
        box.onclick = close; document.addEventListener('keydown', key);
        document.body.appendChild(box);
    }
    function imageCell(td, src, text) {
        var img = document.createElement('img'); img.alt = 'ảnh'; img.title = 'Bấm để xem lớn'; img.tabIndex = 0;
        img.onclick = function () { zoom(src); };
        img.onkeydown = function (e) { if (e.key === 'Enter') { img.blur(); zoom(src); } };
        img.onerror = function () { td.className = ''; td.textContent = text.slice(0, 40) + '…'; };     // dữ liệu ảnh bị cắt / hỏng
        img.src = src; td.className = 'sql-img'; td.appendChild(img);
    }
    // Vẽ kết quả SQL thành bảng có lưới như Excel / DB grid (text thuần vẫn được lưu vào lịch sử)
    function sqlGrid(rs) {
        var wrap = document.createElement('div'); wrap.className = 'sql-wrap';
        var tb = document.createElement('table'); tb.className = 'sql-grid';
        var thead = tb.createTHead(), hr = thead.insertRow();
        var corner = document.createElement('th'); corner.className = 'sql-rn'; corner.textContent = '#'; hr.appendChild(corner);
        rs.columns.forEach(function (c) { var th = document.createElement('th'); th.textContent = c; hr.appendChild(th); });
        var body = tb.createTBody();
        rs.values.forEach(function (row, i) {
            var tr = body.insertRow();
            var rn = document.createElement('td'); rn.className = 'sql-rn'; rn.textContent = i + 1; tr.appendChild(rn);
            row.forEach(function (v) {
                var td = tr.insertCell();
                if (v === null || v === undefined) { td.className = 'sql-null'; td.textContent = 'NULL'; }
                else {
                    var src = imageSrc(v);
                    if (src) imageCell(td, src, v);
                    else { if (typeof v === 'number' || typeof v === 'bigint') td.className = 'sql-num'; td.textContent = String(v); }
                }
            });
        });
        if (!rs.values.length) { var er = body.insertRow(), ec = er.insertCell(); ec.colSpan = rs.columns.length + 1; ec.className = 'sql-empty'; ec.textContent = '(không có dòng nào)'; }
        wrap.appendChild(tb);
        var cap = document.createElement('div'); cap.className = 'sql-count'; cap.textContent = rs.values.length + ' dòng × ' + rs.columns.length + ' cột';
        wrap.appendChild(cap);
        return wrap;
    }
  root.SqlGrid = { grid: sqlGrid, fromText: sqlTextToTables };
})(window);
