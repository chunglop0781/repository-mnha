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
                else { if (typeof v === 'number' || typeof v === 'bigint') td.className = 'sql-num'; td.textContent = String(v); }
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
