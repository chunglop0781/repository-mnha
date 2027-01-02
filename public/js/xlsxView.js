// public/js/xlsxView.js — XEM file Excel (.xlsx / .xlsm / .xltx) ngay trong trình duyệt, dạng lưới như Google Sheets.
//
//   File .xlsx thực chất là 1 file .zip chứa các file XML (giống cách thư viện Python openpyxl đọc):
//     xl/workbook.xml (danh sách sheet) · xl/sharedStrings.xml (chuỗi dùng chung) · xl/styles.xml (font, màu nền, viền, định dạng số)
//     · xl/theme/theme1.xml (bảng màu) · xl/worksheets/sheetN.xml (các ô: <c r="B3" t="s" s="5"><v>12</v></c>)
//   Ở đây: giải nén bằng DecompressionStream('deflate-raw') → đọc XML bằng DOMParser → vẽ bảng HTML (tiêu đề cột A, B, C…, số dòng, ô gộp,
//   màu nền / viền / chữ đậm nghiêng / căn lề, độ rộng cột & chiều cao dòng, định dạng số – ngày – % – tiền tệ như Excel, nhiều sheet ở thanh tab dưới,
//   thanh công thức (fx) hiện giá trị / công thức của ô đang chọn, phím mũi tên di chuyển ô, Ctrl+C chép nội dung ô).
//   Dữ liệu KHÔNG rời trình duyệt: file đã được giải mã ở máy người xem (mnhaFiles.js) rồi mới tới đây.
//
//   API:  XlsxView.canView(tên) → true với .xlsx .xlsm .xltx .xltm
//         XlsxView.render(phầnTử, ArrayBuffer, { height, name, onError }) → Promise<{ destroy(), workbook }>
//         XlsxView.load(ArrayBuffer) → Promise<workbook>  (workbook.sheetNames, workbook.sheet(i) → Promise<sheet>)  — dùng cho kiểm thử
//         XlsxView.formatNumber(giáTrị, mãĐịnhDạng, date1904) → chuỗi hiển thị
//   Hình vẽ trong sheet (ảnh PNG/JPG/GIF/SVG, oval / chữ nhật / tam giác…, đường nối + mũi tên, hộp chữ, nhóm hình) được vẽ thành lớp SVG đúng vị trí ô.
//   Không hỗ trợ: .xls đời cũ, .xlsb, .ods; biểu đồ kiểu mới ngoài waterfall và treemap, ảnh EMF/WMF và định dạng có điều kiện dùng hàm lạ hoặc sheet khác không được vẽ (có ghi chú ở thanh dưới).
(function (root) {
    'use strict';
    var VIEW_EXTS = ['xlsx', 'xlsm', 'xltx', 'xltm'];
    function canView(name) { var e = String(name || '').split('.').pop().toLowerCase(); return VIEW_EXTS.indexOf(e) >= 0; }
    function fail(msg, code) { var e = new Error(msg); e.code = code || ''; return e; }

    // ================================================================ ZIP (chỉ đọc)
    async function inflateRaw(u8) {
        if (typeof DecompressionStream !== 'function') throw fail('Trình duyệt quá cũ, chưa giải nén được .xlsx (thiếu DecompressionStream). Hãy cập nhật Chrome / Edge / Firefox / Safari.', 'NO_DS');
        var ds = new DecompressionStream('deflate-raw');
        return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer());
    }
    function openZip(buf) {
        var u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
        var i = u8.length - 22, min = Math.max(0, u8.length - 65557);
        for (; i >= min; i--) if (dv.getUint32(i, true) === 0x06054b50) break;
        if (i < min) throw fail('Không phải file .xlsx hợp lệ (file có thể đặt mật khẩu, hỏng, hoặc là Excel đời cũ .xls). Hãy bấm Tải để mở bằng Excel.', 'NOT_ZIP');
        var n = dv.getUint16(i + 10, true), off = dv.getUint32(i + 16, true), dec = new TextDecoder('utf-8'), ent = {}, low = {};
        for (var k = 0; k < n; k++) {
            if (off + 46 > u8.length || dv.getUint32(off, true) !== 0x02014b50) break;
            var nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true);
            var name = dec.decode(u8.subarray(off + 46, off + 46 + nl));
            ent[name] = { method: dv.getUint16(off + 10, true), cs: dv.getUint32(off + 20, true), us: dv.getUint32(off + 24, true), lo: dv.getUint32(off + 42, true) };
            low[name.toLowerCase()] = name;
            off += 46 + nl + el + cl;
        }
        function real(name) { return ent[name] ? name : low[String(name).toLowerCase()]; }
        async function read(name) {
            var nm = real(name); if (!nm) return null;
            var e = ent[nm]; if (e.cs === 0xFFFFFFFF || e.us === 0xFFFFFFFF) throw fail('File Excel quá lớn (zip64) — hãy bấm Tải để mở bằng Excel.', 'ZIP64');
            var p = e.lo, s = p + 30 + dv.getUint16(p + 26, true) + dv.getUint16(p + 28, true), data = u8.subarray(s, s + e.cs);
            if (e.method === 0) return data;
            if (e.method === 8) return inflateRaw(data);
            throw fail('File Excel dùng kiểu nén không hỗ trợ (' + e.method + ').', 'ZIP_METHOD');
        }
        return {
            has: function (n) { return !!real(n); },
            read: read,
            text: async function (n) { var d = await read(n); return d ? dec.decode(d) : null; }
        };
    }

    // ================================================================ XML
    function parseXml(text) {
        if (text && text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
        var doc = new DOMParser().parseFromString(text, 'application/xml');
        if (doc.getElementsByTagName('parsererror').length) throw fail('File Excel bị lỗi cấu trúc XML.', 'BAD_XML');
        return doc;
    }
    function kids(el, name) {
        var out = [];
        if (!el) return out;
        for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.localName === name) out.push(n);
        return out;
    }
    function kid(el, name) {
        if (!el) return null;
        for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.localName === name) return n;
        return null;
    }
    var NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    function relId(el) { return el.getAttributeNS(NS_R, 'id') || el.getAttribute('r:id') || ''; }
    function parseRels(text) {
        var map = {};
        if (!text) return map;
        kids(parseXml(text).documentElement, 'Relationship').forEach(function (r) { map[r.getAttribute('Id')] = { target: r.getAttribute('Target') || '', type: r.getAttribute('Type') || '' }; });
        return map;
    }
    function resolvePath(baseDir, target) {
        if (target.charAt(0) === '/') return target.slice(1);
        var parts = (baseDir + target).split('/'), out = [];
        parts.forEach(function (p) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); });
        return out.join('/');
    }
    function richText(si) {         // <si><t>…</t></si> hoặc <si><r><t>…</t></r>…</si> (bỏ phiên âm <rPh>)
        var s = '';
        for (var n = si.firstChild; n; n = n.nextSibling) {
            if (n.nodeType !== 1) continue;
            if (n.localName === 't') s += n.textContent;
            else if (n.localName === 'r') { var t = kid(n, 't'); if (t) s += t.textContent; }
        }
        return s;
    }

    function richRuns(si, theme) {   // chữ có định dạng từng đoạn (đỏ / đậm / cỡ riêng…) → [{t, c, b, i, u, strike, sz, f}] hoặc null nếu cả ô cùng 1 kiểu
        var runs = [], fmt = false;
        for (var n = si.firstChild; n; n = n.nextSibling) {
            if (n.nodeType !== 1 || n.localName !== 'r') continue;
            var t = kid(n, 't'), rp = kid(n, 'rPr'), run = { t: t ? t.textContent : '' };
            if (rp) {
                function flag(nm) { var e = kid(rp, nm); return !!e && e.getAttribute('val') !== '0' && e.getAttribute('val') !== 'false'; }
                var col = colorOf(kid(rp, 'color'), theme), sz = kid(rp, 'sz'), fn = kid(rp, 'rFont');
                run.c = col; run.b = flag('b'); run.i = flag('i'); run.u = flag('u'); run.strike = flag('strike'); run.sz = sz ? parseFloat(sz.getAttribute('val')) : 0; run.f = fn ? fn.getAttribute('val') : '';
                fmt = true;
            }
            runs.push(run);
        }
        return fmt ? runs : null;
    }
    // ================================================================ MÀU
    var INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99', '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333', '000000', 'FFFFFF'];
    var DEFAULT_THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];
    function hexToRgb(h) { return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
    function rgbToHex(r, g, b) { return [r, g, b].map(function (v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
    function applyTint(hex, tint) {
        var c = hexToRgb(hex), r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), h = 0, s = 0, l = (mx + mn) / 2;
        if (mx !== mn) {
            var d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
            h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6;
        }
        l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
        function hue(p, q, t) { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }
        if (s === 0) return rgbToHex(l * 255, l * 255, l * 255);
        var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
        return rgbToHex(hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255);
    }
    function parseTheme(text) {
        var out = DEFAULT_THEME.slice();
        if (!text) return out;
        try {
            var scheme = parseXml(text).getElementsByTagNameNS('*', 'clrScheme')[0], names = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'], by = {};
            if (!scheme) return out;
            names.forEach(function (nm) {
                var el = kid(scheme, nm), c = el && el.firstElementChild;
                if (c) by[nm] = (c.getAttribute('val') && c.localName === 'srgbClr') ? c.getAttribute('val') : (c.getAttribute('lastClr') || null);
            });
            var order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
            order.forEach(function (nm, i) { if (by[nm]) out[i] = by[nm].replace('#', ''); });
        } catch (_) { /* dùng bảng màu mặc định */ }
        return out;
    }
    function colorOf(el, theme) {
        if (!el) return null;
        var rgb = el.getAttribute('rgb'), th = el.getAttribute('theme'), ix = el.getAttribute('indexed'), c = null;
        if (rgb) c = rgb.slice(-6);
        else if (th !== null && th !== '') c = theme[+th] || null;
        else if (ix !== null && ix !== '') c = INDEXED[+ix] || null;
        if (!c) return null;
        var tint = parseFloat(el.getAttribute('tint') || '0');
        return '#' + (tint ? applyTint(c, tint) : c);
    }

    // ================================================================ STYLES (font, nền, viền, căn lề, mã định dạng số)
    var BORDER_CSS = { thin: '1px solid', medium: '2px solid', thick: '3px solid', dashed: '1px dashed', dotted: '1px dotted', hair: '1px dotted', double: '3px double', mediumDashed: '2px dashed', dashDot: '1px dashed', dashDotDot: '1px dashed', mediumDashDot: '2px dashed', mediumDashDotDot: '2px dashed', slantDashDot: '2px dashed' };
    function parseStyles(text, theme) {
        var st = { numFmts: {}, fonts: [], fills: [], borders: [], xfs: [], dxfs: [] };
        if (!text) { st.xfs.push({ numFmtId: 0, fontId: 0, fillId: 0, borderId: 0 }); return st; }
        var root = parseXml(text).documentElement;
        kids(kid(root, 'numFmts'), 'numFmt').forEach(function (n) { st.numFmts[n.getAttribute('numFmtId')] = n.getAttribute('formatCode'); });
        kids(kid(root, 'fonts'), 'font').forEach(function (f) {
            function flag(nm) { var e = kid(f, nm); return !!e && e.getAttribute('val') !== '0' && e.getAttribute('val') !== 'false'; }
            var u = kid(f, 'u'), sz = kid(f, 'sz'), nm = kid(f, 'name');
            st.fonts.push({ b: flag('b'), i: flag('i'), strike: flag('strike'), u: !!u && u.getAttribute('val') !== 'none', sz: sz ? parseFloat(sz.getAttribute('val')) : 11, name: nm ? nm.getAttribute('val') : '', color: colorOf(kid(f, 'color'), theme) });
        });
        kids(kid(root, 'fills'), 'fill').forEach(function (f) {
            var p = kid(f, 'patternFill'), g = kid(f, 'gradientFill'), bg = null;
            if (p && p.getAttribute('patternType') === 'solid') bg = colorOf(kid(p, 'fgColor'), theme);
            else if (p && p.getAttribute('patternType') && p.getAttribute('patternType') !== 'none' && p.getAttribute('patternType') !== 'gray125') bg = colorOf(kid(p, 'fgColor'), theme);
            else if (g) { var stp = kid(g, 'stop'); bg = stp ? colorOf(kid(stp, 'color'), theme) : null; }
            st.fills.push({ bg: bg });
        });
        kids(kid(root, 'borders'), 'border').forEach(function (b) {
            var o = {};
            [['l', 'left', 'start'], ['r', 'right', 'end'], ['t', 'top'], ['b', 'bottom']].forEach(function (d) {
                var e = kid(b, d[1]) || (d[2] && kid(b, d[2]));
                if (e && e.getAttribute('style')) o[d[0]] = { style: e.getAttribute('style'), color: colorOf(kid(e, 'color'), theme) || '#000000' };
            });
            st.borders.push(o);
        });
        kids(kid(root, 'cellXfs'), 'xf').forEach(function (x) {
            var a = kid(x, 'alignment');
            st.xfs.push({
                numFmtId: +x.getAttribute('numFmtId') || 0, fontId: +x.getAttribute('fontId') || 0, fillId: +x.getAttribute('fillId') || 0, borderId: +x.getAttribute('borderId') || 0,
                h: a ? a.getAttribute('horizontal') : null, v: a ? a.getAttribute('vertical') : null, wrap: !!a && (a.getAttribute('wrapText') === '1' || a.getAttribute('wrapText') === 'true'), indent: a ? (+a.getAttribute('indent') || 0) : 0
            });
        });
        kids(kid(root, 'dxfs'), 'dxf').forEach(function (d) {
            var font = kid(d, 'font'), pf = kid(kid(d, 'fill'), 'patternFill'), css = {};
            function on(nm) { var e = kid(font, nm); return !!e && e.getAttribute('val') !== '0' && e.getAttribute('val') !== 'false'; }
            var col = colorOf(kid(font, 'color'), theme), deco = [on('u') ? 'underline' : '', on('strike') ? 'line-through' : ''].join(' ').trim();
            if (col) css.color = col;
            if (on('b')) css['font-weight'] = '700';
            if (on('i')) css['font-style'] = 'italic';
            if (deco) css['text-decoration'] = deco;
            // trong dxf, màu nền tô đặc nằm ở bgColor (khác với style thường dùng fgColor)
            st.dxfs.push({ css: css, bg: pf && pf.getAttribute('patternType') !== 'none' ? colorOf(kid(pf, 'bgColor'), theme) || colorOf(kid(pf, 'fgColor'), theme) : null });
        });
        if (!st.xfs.length) st.xfs.push({ numFmtId: 0, fontId: 0, fillId: 0, borderId: 0 });
        return st;
    }

    // ================================================================ ĐỊNH DẠNG SỐ / NGÀY (như Excel)
    var BUILTIN = {
        0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??',
        14: 'dd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'dd/mm/yyyy h:mm',
        37: '#,##0_);(#,##0)', 38: '#,##0_);(#,##0)', 39: '#,##0.00_);(#,##0.00)', 40: '#,##0.00_);(#,##0.00)',
        41: '#,##0_);(#,##0);"-"_)', 42: '#,##0_);(#,##0);"-"_)', 43: '#,##0.00_);(#,##0.00);"-"??_)', 44: '#,##0.00_);(#,##0.00);"-"??_)',
        45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@'
    };
    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    function splitSections(code) {
        var out = [], cur = '', q = false;
        for (var i = 0; i < code.length; i++) {
            var ch = code.charAt(i);
            if (ch === '\\' && i + 1 < code.length) { cur += ch + code.charAt(++i); }
            else if (ch === '"') { q = !q; cur += ch; }
            else if (ch === ';' && !q) { out.push(cur); cur = ''; }
            else cur += ch;
        }
        out.push(cur);
        return out;
    }
    function stripMeta(sec) {       // bỏ [Red], [Color1], điều kiện [>100], giữ [$₫-42A] → ₫ và [h] [m] [s]
        return sec.replace(/\[([^\]]*)\]/g, function (all, inner) {
            if (/^(h+|m+|s+)$/i.test(inner)) return all;
            if (inner.charAt(0) === '$') { var m = inner.slice(1).split('-')[0]; return m ? '"' + m + '"' : ''; }
            return '';
        });
    }
    function isDateSection(sec) {
        var c = sec.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/_./g, '').replace(/\*./g, '');
        if (/\[(h+|m+|s+)\]/i.test(c)) return true;
        c = c.replace(/\[[^\]]*\]/g, '');
        if (/[eE][+-]/.test(c) && /[0#?]/.test(c)) return false;
        return /[ymdhs]/i.test(c.replace(/AM\/PM|A\/P/ig, ''));
    }
    function fmtGeneral(v) {
        if (!isFinite(v)) return String(v);
        if (v === 0) return '0';
        var a = Math.abs(v);
        if (a >= 1e11 || a < 1e-4) {
            var ex = v.toExponential(5).split('e'), mant = ex[0].replace(/\.?0+$/, ''), e = parseInt(ex[1], 10);
            return mant + 'E' + (e < 0 ? '-' : '+') + (Math.abs(e) < 10 ? '0' : '') + Math.abs(e);
        }
        var intDigits = a < 1 ? 1 : Math.floor(Math.log10(a)) + 1;      // Excel: tối đa 11 ký tự (kể cả dấu chấm, không kể dấu trừ)
        return String(Number(v.toFixed(Math.max(0, 10 - intDigits))));
    }
    function roundTo(x, dec) {
        if (x >= 1e15) return x.toFixed(dec);
        var p = Number(x.toPrecision(15) + 'e' + dec), r = Math.round(p);
        return Number(r + 'e-' + dec).toFixed(dec);
    }
    function groupInt(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

    function serialParts(n, d1904) {
        var days = Math.floor(n), ms = Math.round((n - days) * 86400000);
        if (ms >= 86400000) { days += 1; ms -= 86400000; }
        var y, m, d, wd;
        if (!d1904 && days === 60) { y = 1900; m = 2; d = 29; wd = 4; }
        else {
            var t = d1904 ? Date.UTC(1904, 0, 1) + days * 86400000 : (days < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30)) + days * 86400000, dt = new Date(t);
            y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate(); wd = dt.getUTCDay();
        }
        return { y: y, m: m, d: d, wd: wd, hh: Math.floor(ms / 3600000), mi: Math.floor(ms / 60000) % 60, ss: Math.floor(ms / 1000) % 60, ms: ms % 1000, total: n };
    }
    function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
    function fmtDate(v, sec, d1904) {
        if (v < 0 || v > 2958465.99999) return '#'.repeat(10);
        var re = /\[(h+|m+|s+)\]|yyyy|yy|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|AM\/PM|A\/P|\.0+|"[^"]*"|\\.|_.|\*.|\[[^\]]*\]|./gi, toks = [], m, ampm = /AM\/PM|A\/P/i.test(sec);
        while ((m = re.exec(sec))) toks.push(m[0]);
        var low = toks.map(function (t) { return t.toLowerCase(); });
        function kindIdx(i, dir) { for (var j = i + dir; j >= 0 && j < low.length; j += dir) { var t = low[j]; if (/^(h+|\[h+\])$/.test(t)) return 'h'; if (/^(s+|\[s+\])$/.test(t)) return 's'; if (/^(y+|d+|mmm+)$/.test(t)) return 'd'; } return ''; }
        var frac = /s\.(0+)/i.exec(sec), unit = 86400 * Math.pow(10, frac ? Math.min(frac[1].length, 3) : 0);
        v = Math.round(v * unit) / unit;      // Excel làm tròn giây (59,96s → 01:00) chứ không cắt bỏ
        var p = serialParts(v, d1904), out = '';
        for (var i = 0; i < toks.length; i++) {
            var t = toks[i], l = low[i];
            if (l.charAt(0) === '[' && /^\[(h+|m+|s+)\]$/.test(l)) {
                var u = l.charAt(1), secs = Math.floor(v * 86400 + 1e-6), tot = u === 'h' ? Math.floor(secs / 3600) : u === 'm' ? Math.floor(secs / 60) : secs;
                out += pad(tot, l.length - 2); continue;
            }
            if (l.charAt(0) === '[') continue;
            if (l.charAt(0) === '"') { out += t.slice(1, -1); continue; }
            if (l.charAt(0) === '\\') { out += t.charAt(1); continue; }
            if (l.charAt(0) === '_') { out += ' '; continue; }
            if (l.charAt(0) === '*') continue;
            if (l === 'yyyy') out += pad(p.y, 4);
            else if (l === 'yy') out += pad(p.y % 100, 2);
            else if (l === 'mmmmm') out += MONTHS[p.m - 1].charAt(0);
            else if (l === 'mmmm') out += MONTHS[p.m - 1];
            else if (l === 'mmm') out += MONTHS[p.m - 1].slice(0, 3);
            else if (l === 'mm' || l === 'm') {
                var isMin = kindIdx(i, -1) === 'h' || kindIdx(i, 1) === 's';
                var val = isMin ? p.mi : p.m; out += l === 'mm' ? pad(val, 2) : String(val);
            }
            else if (l === 'dddd') out += DAYS[p.wd];
            else if (l === 'ddd') out += DAYS[p.wd].slice(0, 3);
            else if (l === 'dd') out += pad(p.d, 2);
            else if (l === 'd') out += p.d;
            else if (l === 'hh' || l === 'h') { var hv = ampm ? ((p.hh % 12) || 12) : p.hh; out += l === 'hh' ? pad(hv, 2) : String(hv); }
            else if (l === 'ss') out += pad(p.ss, 2);
            else if (l === 's') out += p.ss;
            else if (l === 'am/pm') out += p.hh < 12 ? 'AM' : 'PM';
            else if (l === 'a/p') out += p.hh < 12 ? 'A' : 'P';
            else if (l.charAt(0) === '.' && l.length > 1) out += '.' + pad(p.ms, 3).slice(0, l.length - 1).padEnd(l.length - 1, '0');
            else out += t;
        }
        return out;
    }
    function fmtFraction(x, sec) {
        var m = sec.match(/^(.*?)([#0?]*)\s*([#0?]+)\/(\d+|[#0?]+)(.*)$/);
        if (!m) return null;
        var den = /^\d+$/.test(m[4]) ? +m[4] : Math.pow(10, m[4].length) - 1, whole = Math.floor(x), frac = x - whole, best = [0, 1], err = frac;
        if (/^\d+$/.test(m[4])) best = [Math.round(frac * den), den];
        else for (var d = 1; d <= den; d++) { var n = Math.round(frac * d), e = Math.abs(frac - n / d); if (e < err - 1e-12) { err = e; best = [n, d]; } }
        var hasWhole = /[#0?]/.test(m[2]);
        if (!hasWhole) best[0] += whole * best[1];
        var core = best[0] === 0 ? (hasWhole ? String(whole) : '0') : (hasWhole && whole > 0 ? whole + ' ' : '') + best[0] + '/' + best[1];
        if (best[0] === 0 && hasWhole && /\?/.test(m[3])) core = whole + ' ' + ' '.repeat(String(best[1]).length * 2 + 1);
        return literals(m[1]) + core + literals(m[5]);
    }
    function literals(s) {
        var out = '';
        for (var i = 0; i < s.length; i++) {
            var c = s.charAt(i);
            if (c === '"') { var j = s.indexOf('"', i + 1); if (j < 0) j = s.length; out += s.slice(i + 1, j); i = j; }
            else if (c === '\\') { out += s.charAt(++i); }
            else if (c === '_') { i++; out += ' '; }
            else if (c === '*') { i++; }
            else out += c;
        }
        return out;
    }
    // Định dạng số 1 section (giá trị tuyệt đối). neg: có thêm dấu '-' phía trước không.
    function fmtNumber(abs, sec, neg) {
        if (/\/(\d+|[#?0]+)/.test(sec.replace(/"[^"]*"/g, '')) && /[?#0]\s*[?#0]*\/[#?0\d]/.test(sec.replace(/"[^"]*"/g, ''))) {
            var fr = fmtFraction(abs, sec); if (fr !== null) return (neg ? '-' : '') + fr;
        }
        var toks = [], i = 0, runs = [], pct = 0;
        while (i < sec.length) {
            var c = sec.charAt(i);
            if (c === '"') { var j = sec.indexOf('"', i + 1); if (j < 0) j = sec.length; toks.push({ lit: sec.slice(i + 1, j) }); i = j + 1; }
            else if (c === '\\') { toks.push({ lit: sec.charAt(i + 1) }); i += 2; }
            else if (c === '_') { toks.push({ lit: ' ' }); i += 2; }
            else if (c === '*') { i += 2; }
            else if (c === '%') { pct++; toks.push({ lit: '%' }); i++; }
            else if (/[0#?.,]/.test(c) || ((c === 'E' || c === 'e') && /[+-]/.test(sec.charAt(i + 1)) && /[0#]/.test(sec.charAt(i + 2)) && runs.length)) {
                var run = '';
                if (c === 'E' || c === 'e') { run = c + sec.charAt(i + 1); i += 2; while (/[0#]/.test(sec.charAt(i))) run += sec.charAt(i++); runs[runs.length - 1].exp = run; continue; }
                while (i < sec.length && /[0#?.,]/.test(sec.charAt(i))) run += sec.charAt(i++);
                var tk = { run: run }; runs.push(tk); toks.push(tk);
            }
            else { toks.push({ lit: c }); i++; }
        }
        if (!runs.length) return (neg ? '-' : '') + toks.map(function (t) { return t.lit || ''; }).join('');
        var x = abs * Math.pow(100, pct), outStr = {};
        if (runs.length > 1 && !runs.some(function (r) { return r.run.indexOf('.') >= 0; })) {      // vd 000-000-0000: điền chữ số từ phải sang trái
            var total = runs.reduce(function (n, r) { return n + r.run.replace(/,/g, '').length; }, 0), minD = runs.reduce(function (n, r) { return n + (r.run.match(/0/g) || []).length; }, 0);
            var ds = roundTo(x, 0); if (ds.length < minD) ds = pad(ds, minD);
            for (var k = runs.length - 1; k >= 0; k--) { var w = runs[k].run.replace(/,/g, '').length; var take = k === 0 ? ds : ds.slice(-w); ds = k === 0 ? '' : ds.slice(0, ds.length - take.length); runs[k].out = take.length < w && k > 0 ? pad(take, w) : take; }
            return (neg ? '-' : '') + toks.map(function (t) { return t.run ? t.out : t.lit; }).join('');
        }
        var r0 = runs[0], R = r0.run, trail = (R.match(/,+$/) || [''])[0].length;
        if (trail) { R = R.replace(/,+$/, ''); x /= Math.pow(1000, trail); }
        var dot = R.indexOf('.'), intPat = (dot < 0 ? R : R.slice(0, dot)), decPat = dot < 0 ? '' : R.slice(dot + 1).replace(/,/g, ''), thousands = /,/.test(intPat);
        intPat = intPat.replace(/,/g, '');
        var s, minInt = (intPat.match(/0/g) || []).length, body;
        if (r0.exp) {
            var dec = decPat.length, e = 0, mant = x;
            if (x !== 0) { e = Math.floor(Math.log10(x)); mant = x / Math.pow(10, e); if (Number(roundTo(mant, dec)) >= 10) { mant /= 10; e++; } }
            var ed = r0.exp.length - 2;
            body = roundTo(mant, dec) + 'E' + (e < 0 ? '-' : (r0.exp.charAt(1) === '+' ? '+' : '')) + pad(Math.abs(e), ed);
        } else {
            s = roundTo(x, decPat.length); var parts = s.split('.'), ip = parts[0], dp = parts[1] || '';
            if (ip === '0' && minInt === 0) ip = '';
            if (ip.length < minInt) ip = pad(ip, minInt);
            if (thousands) ip = groupInt(ip);
            var dd = '';
            if (decPat) {
                var chars = dp.split('');
                for (var q = decPat.length - 1; q >= 0; q--) { if (chars[q] === '0' && decPat.charAt(q) !== '0') chars[q] = decPat.charAt(q) === '?' ? ' ' : null; else break; }
                dd = chars.filter(function (ch) { return ch !== null; }).join('');
            }
            body = ip + (decPat ? '.' + dd : '');
            if (decPat && /^[\s]*$/.test(dd) && !/0/.test(decPat) && ip === '') body = '';
        }
        return (neg ? '-' : '') + toks.map(function (t) { return t.run ? (t === r0 ? body : '') : t.lit; }).join('');
    }
    var COND = /\[(<=|>=|<>|=|<|>)\s*(-?\d+(?:\.\d+)?)\]/;
    function compare(v, op, x) { return op === '<' ? v < x : op === '<=' ? v <= x : op === '>' ? v > x : op === '>=' ? v >= x : op === '=' ? v === x : v !== x; }
    // Chọn section của mã định dạng cho giá trị v → { raw, neg } (neg: có thêm dấu '-' không)
    function pickSection(v, code) {
        var raw = splitSections(code), conds = raw.slice(0, 3).map(function (s) { return COND.exec(s); });
        if (conds.some(Boolean)) {
            for (var i = 0; i < conds.length; i++) {
                var c = conds[i];
                if (c && compare(v, c[1], +c[2])) return { raw: raw[i], neg: v < 0 && !(c[1].charAt(0) === '<' && c[1] !== '<>' && +c[2] <= 0) };
            }
            for (var j = 0; j < conds.length; j++) if (!conds[j]) return { raw: raw[j], neg: v < 0 };
            return { raw: 'General', neg: v < 0 };
        }
        if (v < 0 && raw.length > 1) return { raw: raw[1], neg: false };
        return { raw: v === 0 && raw.length > 2 ? raw[2] : raw[0], neg: v < 0 };
    }
    function formatNumber(v, code, d1904) {
        if (code === undefined || code === null || code === '' || code === 'General') return fmtGeneral(v);
        var pk = pickSection(v, code), sec = stripMeta(pk.raw), neg = pk.neg;
        var gen = /^((?:"[^"]*"|\\.|[^"\\])*?)general(.*)$/i.exec(sec);       // General" kg"
        if (gen) return (neg ? '-' : '') + literals(gen[1]) + fmtGeneral(Math.abs(v)) + literals(gen[2]);
        if (isDateSection(sec)) return fmtDate(v, sec, d1904);
        if (sec.trim() === '@') return fmtGeneral(v);
        return fmtNumber(Math.abs(v), sec, neg);
    }
    var FMT_COLORS = { black: '#000000', blue: '#0000ff', cyan: '#00ffff', green: '#00ff00', magenta: '#ff00ff', red: '#ff0000', white: '#ffffff', yellow: '#ffff00' };
    function formatColor(v, code) {       // [Red], [Color10]… của section đang dùng → '#rrggbb' hoặc null
        if (!code || code.indexOf('[') < 0) return null;
        var m = /\[(black|blue|cyan|green|magenta|red|white|yellow|color\s*(\d+))\]/i.exec(pickSection(v, code).raw);
        if (!m) return null;
        if (!m[2]) return FMT_COLORS[m[1].toLowerCase()];
        return +m[2] >= 1 && +m[2] <= 56 ? '#' + INDEXED[+m[2] + 7] : null;
    }
    function formatText(s, code) {
        if (!code || code === 'General' || code === '@') return s;
        var secs = splitSections(code).map(stripMeta), t = secs.length >= 4 ? secs[3] : (secs.length === 1 && secs[0].indexOf('@') >= 0 ? secs[0] : null);
        if (!t || t.indexOf('@') < 0) return s;
        return t.split('@').map(literals).join(s);
    }

    // ================================================================ WORKBOOK / SHEET
    function colIndex(letters) { var n = 0; for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64); return n; }
    function colName(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
    function parseRef(ref) { var m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref || ''); return m ? { c: colIndex(m[1].toUpperCase()), r: +m[2] } : null; }

    async function load(buf) {
        var z = openZip(buf), rootRels = parseRels(await z.text('_rels/.rels')), wbPath = 'xl/workbook.xml';
        Object.keys(rootRels).forEach(function (k) { if (/officeDocument$/.test(rootRels[k].type)) wbPath = resolvePath('', rootRels[k].target); });
        var wbText = await z.text(wbPath);
        if (!wbText) throw fail('Không tìm thấy xl/workbook.xml — đây không phải file Excel .xlsx.', 'NO_WORKBOOK');
        var wbDir = wbPath.indexOf('/') >= 0 ? wbPath.slice(0, wbPath.lastIndexOf('/') + 1) : '', wb = parseXml(wbText).documentElement;
        var rels = parseRels(await z.text(wbDir + '_rels/' + wbPath.split('/').pop() + '.rels')), pathOfType = function (re) { var f = null; Object.keys(rels).forEach(function (k) { if (re.test(rels[k].type)) f = resolvePath(wbDir, rels[k].target); }); return f; };
        var pr = kid(wb, 'workbookPr'), date1904 = !!pr && (pr.getAttribute('date1904') === '1' || pr.getAttribute('date1904') === 'true');
        var theme = parseTheme(await z.text(pathOfType(/\/theme$/) || 'xl/theme/theme1.xml'));
        var styles = parseStyles(await z.text(pathOfType(/\/styles$/) || 'xl/styles.xml'), theme);
        var shared = [], sharedRich = [], ssPath = pathOfType(/\/sharedStrings$/) || 'xl/sharedStrings.xml', ssText = await z.text(ssPath);
        if (ssText) kids(parseXml(ssText).documentElement, 'si').forEach(function (si) { shared.push(richText(si)); sharedRich.push(richRuns(si, theme)); });
        var sheets = [];
        kids(kid(wb, 'sheets'), 'sheet').forEach(function (s) {
            var rel = rels[relId(s)];
            if (rel) sheets.push({ name: s.getAttribute('name') || 'Sheet', path: resolvePath(wbDir, rel.target), state: s.getAttribute('state') || 'visible' });
        });
        sheets = sheets.filter(function (s) { return s.state === 'visible' && z.has(s.path); });
        if (!sheets.length) throw fail('File Excel không có sheet nào để hiển thị.', 'NO_SHEET');
        var cache = {};
        var dataCache = {}, definedNames = {};
        kids(kid(wb, 'definedNames'), 'definedName').forEach(function (d) { var n = String(d.getAttribute('name') || ''); if (n && n.indexOf('_xlnm') !== 0) definedNames[n.toUpperCase()] = d.textContent; });
        async function sheetData(j) { return dataCache[j] || (dataCache[j] = parseSheet(parseXml(await z.text(sheets[j].path)), shared, sheets[j].name, sharedRich, theme)); }
        async function refValues(ref, current) {      // "'Doanh thu'!$B$2:$B$5" → mảng giá trị (dùng khi biểu đồ không lưu sẵn số liệu)
            var m = /^(?:(?:'((?:[^']|'')+)'|([^'!]+))!)?(\$?[A-Za-z]+\$?\d+)(?::(\$?[A-Za-z]+\$?\d+))?$/.exec(String(ref).trim());
            if (!m) return [];
            var name = m[1] ? m[1].replace(/''/g, "'") : m[2], j = current;
            if (name) sheets.forEach(function (s, k) { if (s.name === name) j = k; });
            var data = await sheetData(j);
            var a = parseRef(m[3]), b = parseRef(m[4] || m[3]), out = [];
            for (var r = a.r; r <= b.r && out.length < 5000; r++) for (var c = a.c; c <= b.c && out.length < 5000; c++) { var cell = (data.rows[r] || [])[c]; out.push(cell && cell.k !== null ? cell.v : ''); }
            return out;
        }
        async function buildSheet(i) {
            var sh = parseSheet(parseXml(await z.text(sheets[i].path)), shared, sheets[i].name, sharedRich, theme, maxDigitWidth(styles.fonts[0]), definedNames);
            sh.others = {};
            var wanted = Object.keys(sh.needs);
            for (var w = 0; w < wanted.length; w++) for (var k = 0; k < sheets.length; k++) if (sheets[k].name.toLowerCase() === wanted[w] && k !== i) sh.others[wanted[w]] = await sheetData(k);
            if (sh.drawRid) { try { sh.drawing = await loadDrawing(z, sheets[i].path, sh.drawRid, theme, function (ref) { return refValues(ref, i); }); } catch (e) { sh.drawing = null; sh.drawErr = e.message; } }
            return sh;
        }
        var book = {
            sheetNames: sheets.map(function (s) { return s.name; }), styles: styles, theme: theme, date1904: date1904,
            sheet: async function (i) { return cache[i] || (cache[i] = buildSheet(i)); },
            display: function (cell) { return cellDisplay(cell, styles, date1904); },
            color: function (cell) { return cell && cell.k === 'n' ? formatColor(cell.v, numFmtCode(styles, styles.xfs[cell.s || 0] || styles.xfs[0])) : null; },
            condStyle: function (sheet, r, c) { return condStyle(sheet, styles, theme, r, c, (sheet.rows[r] || [])[c]); }
        };
        return book;
    }
    function numFmtCode(styles, xf) { var id = xf.numFmtId; return styles.numFmts[id] !== undefined ? styles.numFmts[id] : (BUILTIN[id] !== undefined ? BUILTIN[id] : 'General'); }
    var dateCache = {};
    function isDateCode(code) { if (dateCache[code] === undefined) dateCache[code] = splitSections(code).some(function (s) { return isDateSection(stripMeta(s)); }); return dateCache[code]; }
    function cellDisplay(cell, styles, d1904) {
        if (!cell || cell.k === null || cell.k === undefined) return '';
        if (cell.k === 'b') return cell.v ? 'TRUE' : 'FALSE';
        if (cell.k === 'e') return String(cell.v);
        var xf = styles.xfs[cell.s || 0] || styles.xfs[0], code = numFmtCode(styles, xf);
        if (cell.k === 's') return formatText(String(cell.v), code);
        try { return formatNumber(cell.v, code, d1904); } catch (_) { return fmtGeneral(cell.v); }
    }
    // Bề rộng chữ số lớn nhất (px) của phông mặc định: Excel dùng nó để đổi "độ rộng cột" ra pixel (Calibri 11 = 7, Times New Roman 14 = 9)
    function maxDigitWidth(font) {
        var name = String((font && font.name) || '').toLowerCase(), sz = (font && font.sz) || 11;
        var em = /times/.test(name) ? 0.5 : /arial|helvetica|liberation sans/.test(name) ? 0.556 : /verdana|tahoma/.test(name) ? (/verdana/.test(name) ? 0.636 : 0.546) : 0.507;
        return Math.max(5, Math.round(sz * 96 / 72 * em));
    }
    function parseSheet(doc, shared, name, sharedRich, theme, mdw, names) {
        mdw = mdw || 7;
        function baseColPx(chars) { return Math.ceil((chars * mdw + 5) / 8) * 8; }
        var ws = doc.documentElement, out = { name: name, rows: [], rowPx: {}, rowHidden: {}, rowCustom: {}, cols: {}, merges: [], maxR: 0, maxC: 0, defRowPx: 20, defColPx: baseColPx(8), hasDrawing: false, hasCondFmt: false, condRules: [], names: names || {}, needs: {}, freeze: null };
        var fp = kid(ws, 'sheetFormatPr');
        if (fp) {
            if (fp.getAttribute('defaultRowHeight')) out.defRowPx = Math.round(parseFloat(fp.getAttribute('defaultRowHeight')) * 96 / 72 * 100) / 100;
            if (fp.getAttribute('defaultColWidth')) out.defColPx = Math.round(parseFloat(fp.getAttribute('defaultColWidth')) * mdw);
            else if (fp.getAttribute('baseColWidth')) out.defColPx = baseColPx(parseFloat(fp.getAttribute('baseColWidth')));
        }
        kids(kid(ws, 'cols'), 'col').forEach(function (c) {
            var min = +c.getAttribute('min'), max = Math.min(+c.getAttribute('max'), 16384), w = c.getAttribute('width'), hid = c.getAttribute('hidden') === '1' || c.getAttribute('hidden') === 'true';
            if (!(min >= 1)) return;
            if (max - min > 2000) max = min + 2000;      // cột định nghĩa cả dải 1..16384: chỉ ghi nhận phần đầu, các cột còn lại dùng độ rộng mặc định
            for (var k = min; k <= max; k++) out.cols[k] = { px: w ? Math.round(parseFloat(w) * mdw) : null, hidden: hid };
        });
        var sd = kid(ws, 'sheetData'), runR = 0;
        kids(sd, 'row').forEach(function (row) {
            var r = +row.getAttribute('r') || (runR + 1); runR = r;
            var ht = row.getAttribute('ht'), hid = row.getAttribute('hidden') === '1' || row.getAttribute('hidden') === 'true';
            if (ht) { out.rowPx[r] = Math.round(parseFloat(ht) * 96 / 72 * 100) / 100; if (row.getAttribute('customHeight') === '1' || row.getAttribute('customHeight') === 'true') out.rowCustom[r] = true; }
            if (hid) out.rowHidden[r] = true;
            var arr = out.rows[r] || (out.rows[r] = []), runC = 0;
            kids(row, 'c').forEach(function (c) {
                var ref = parseRef(c.getAttribute('r')), col = ref ? ref.c : runC + 1; runC = col;
                var t = c.getAttribute('t') || 'n', s = +c.getAttribute('s') || 0, vEl = kid(c, 'v'), fEl = kid(c, 'f'), v = vEl ? vEl.textContent : null, k = null, val = null, rich = null;
                if (t === 'inlineStr') { var is = kid(c, 'is'); if (is) { k = 's'; val = richText(is); rich = richRuns(is, theme); } }
                else if (v !== null && v !== '') {
                    if (t === 's') { k = 's'; val = shared[+v]; if (val === undefined) val = ''; rich = (sharedRich && sharedRich[+v]) || null; }
                    else if (t === 'str' || t === 'd') { k = 's'; val = v; }
                    else if (t === 'b') { k = 'b'; val = v === '1' || v === 'true'; }
                    else if (t === 'e') { k = 'e'; val = v; }
                    else { var num = Number(v); if (isNaN(num)) { k = 's'; val = v; } else { k = 'n'; val = num; } }
                }
                var f = fEl ? fEl.textContent : null;
                if (k === null && !s && !f) return;
                arr[col] = { k: k, v: val, f: f || null, s: s, rich: rich, maxSz: rich ? Math.max.apply(null, rich.map(function (x) { return x.sz || 0; })) : 0 };
                if (k !== null && col > out.maxC) out.maxC = col;
                if (k !== null && r > out.maxR) out.maxR = r;
            });
        });
        kids(kid(ws, 'mergeCells'), 'mergeCell').forEach(function (m) {
            var p = (m.getAttribute('ref') || '').split(':'), a = parseRef(p[0]), b = parseRef(p[1] || p[0]);
            if (a && b && (b.r > a.r || b.c > a.c)) { out.merges.push({ r1: a.r, c1: a.c, r2: b.r, c2: Math.min(b.c, 16384) }); if (b.c > out.maxC && b.c < 200) out.maxC = b.c; if (b.r > out.maxR) out.maxR = Math.min(b.r, a.r + 5000); }
        });
        var drEl = kid(ws, 'drawing'); out.drawRid = drEl ? relId(drEl) : '';
        out.hasDrawing = !!drEl || !!kid(ws, 'legacyDrawing');
        parseCondFmt(ws, out);
        var sv = kid(kid(ws, 'sheetViews'), 'sheetView'), pane = sv && kid(sv, 'pane');
        if (pane && /frozen/.test(pane.getAttribute('state') || '')) out.freeze = { x: +pane.getAttribute('xSplit') || 0, y: +pane.getAttribute('ySplit') || 0 };
        return out;
    }

    // ================================================================ CÔNG THỨC (dùng cho định dạng có điều kiện)
    //   Tính được phép toán, so sánh, ô / vùng trong cùng sheet và các hàm thường gặp. Gặp thứ chưa hiểu → compileFormula trả null.
    var ERR = { formulaError: true };
    function num1(v) { if (v === null) return 0; if (typeof v === 'boolean') return v ? 1 : 0; var n = typeof v === 'number' ? v : (String(v).trim() === '' ? NaN : Number(v)); if (isNaN(n)) throw ERR; return n; }
    function str1(v) { return v === null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v); }
    function bool1(v) { if (typeof v === 'string') { if (/^true$/i.test(v)) return true; if (/^false$/i.test(v)) return false; throw ERR; } return !!v; }
    function order(a, b) {      // Excel: số < chữ < TRUE/FALSE; chữ không phân biệt hoa thường
        if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
        if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
        var rank = function (v) { return typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2; };
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        if (typeof a === 'string') { a = a.toLowerCase(); b = b.toLowerCase(); }
        return a < b ? -1 : a > b ? 1 : 0;
    }
    function wildcard(q) { return String(q).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/~?[*?]/g, function (m) { return m.length > 1 ? '\\' + m.charAt(1) : m === '*' ? '.*' : '.'; }); }
    function criteria(c) {
        var m = typeof c === 'string' ? /^(<=|>=|<>|=|<|>)?([\s\S]*)$/.exec(c) : [null, '=', c], op = m[1] || '=', x = m[2];
        if (typeof x === 'string' && x !== '' && !isNaN(Number(x))) x = Number(x);
        var re = typeof x === 'string' ? new RegExp('^' + wildcard(x) + '$', 'i') : null;
        return function (v) {
            var eq = re ? (v === null ? x === '' : typeof v === 'string' && re.test(v)) : v === x;
            if (op === '=') return eq;
            if (op === '<>') return !eq;
            if (v === null || typeof v !== typeof x) return false;
            return compare(order(v, x), op, 0);
        };
    }
    function flat(args) { var out = []; args.forEach(function (a) { if (a && a.range) a.each(function (v) { if (typeof v === 'number') out.push(v); }); else out.push(num1(a)); }); return out; }
    function sum(a) { return a.reduce(function (x, y) { return x + y; }, 0); }
    // pairs: [vùng, điều kiện, …]; values: vùng lấy số
    function condAgg(pairs, values) {
        var tests = [], out = { sum: 0, n: 0, hit: 0, max: 0, min: 0 }, seen = false;
        for (var k = 0; k + 1 < pairs.length; k += 2) { if (!pairs[k] || !pairs[k].range) throw ERR; tests.push({ g: pairs[k], f: criteria(pairs[k + 1]) }); }
        tests[0].g.each(function (_, i, j) {
            if (!tests.every(function (t) { return t.f(t.g.get(i, j)); })) return;
            out.hit++;
            var v = values.get(i, j);
            if (typeof v !== 'number') return;
            out.sum += v; out.n++; out.max = seen ? Math.max(out.max, v) : v; out.min = seen ? Math.min(out.min, v) : v; seen = true;
        });
        return out;
    }
    function lookup(q, n, get, mode) {      // 0: khớp đúng; 1: lớn nhất <= q; -1: nhỏ nhất >= q
        var found = -1, re = mode === 0 && typeof q === 'string' ? new RegExp('^' + wildcard(q) + '$', 'i') : null;
        for (var k = 0; k < Math.min(n, 100000); k++) {
            var v = get(k);
            if (v === null || typeof v !== typeof q) continue;
            if (mode === 0) { if (re ? re.test(v) : v === q) return k; }
            else if (mode * order(v, q) <= 0) found = k; else break;
        }
        if (found < 0) throw ERR;
        return found;
    }
    function serialToday() { var d = new Date(); return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000); }
    var FUNCS = {
        AND: function (a) { return a.every(function (x) { return bool1(x); }); }, OR: function (a) { return a.some(function (x) { return bool1(x); }); }, NOT: function (a) { return !bool1(a[0]); },
        TRUE: function () { return true; }, FALSE: function () { return false; },
        ABS: function (a) { return Math.abs(num1(a[0])); }, INT: function (a) { return Math.floor(num1(a[0])); },
        ROUND: function (a) { var p = Math.pow(10, num1(a[1])), n = num1(a[0]); return (n < 0 ? -1 : 1) * Math.round(Math.abs(n) * p) / p; },
        MOD: function (a) { var n = num1(a[0]), d = num1(a[1]); if (!d) throw ERR; return n - d * Math.floor(n / d); },
        ISEVEN: function (a) { return Math.floor(Math.abs(num1(a[0]))) % 2 === 0; }, ISODD: function (a) { return Math.floor(Math.abs(num1(a[0]))) % 2 === 1; },
        LEN: function (a) { return str1(a[0]).length; }, UPPER: function (a) { return str1(a[0]).toUpperCase(); }, LOWER: function (a) { return str1(a[0]).toLowerCase(); }, TRIM: function (a) { return str1(a[0]).trim().replace(/ +/g, ' '); },
        LEFT: function (a) { return str1(a[0]).slice(0, a.length > 1 ? num1(a[1]) : 1); }, RIGHT: function (a) { var t = str1(a[0]), n = a.length > 1 ? num1(a[1]) : 1; return n ? t.slice(-n) : ''; },
        MID: function (a) { return str1(a[0]).substr(num1(a[1]) - 1, num1(a[2])); },
        SEARCH: function (a) { var from = a.length > 2 ? num1(a[2]) - 1 : 0, m = new RegExp(wildcard(str1(a[0])), 'i').exec(str1(a[1]).slice(from)); if (!m) throw ERR; return m.index + from + 1; },
        FIND: function (a) { var i = str1(a[1]).indexOf(str1(a[0]), a.length > 2 ? num1(a[2]) - 1 : 0); if (i < 0) throw ERR; return i + 1; },
        SUM: function (a) { return sum(flat(a)); }, AVERAGE: function (a) { var n = flat(a); if (!n.length) throw ERR; return sum(n) / n.length; },
        MIN: function (a) { var n = flat(a); return n.length ? Math.min.apply(null, n) : 0; }, MAX: function (a) { var n = flat(a); return n.length ? Math.max.apply(null, n) : 0; },
        COUNT: function (a) { var k = 0; a.forEach(function (x) { if (x && x.range) x.each(function (v) { if (typeof v === 'number') k++; }); else if (typeof x === 'number') k++; }); return k; },
        COUNTA: function (a) { var k = 0; a.forEach(function (x) { if (x && x.range) x.each(function (v) { if (v !== null) k++; }); else if (x !== null) k++; }); return k; },
        COUNTIF: function (a) { if (!a[0] || !a[0].range) throw ERR; var f = criteria(a[1]), k = 0, seen = 0; a[0].each(function (v) { seen++; if (f(v)) k++; }); if (f(null)) k += a[0].size - seen; return k; },
        TODAY: function () { return serialToday(); }, NOW: function () { var d = new Date(); return serialToday() + (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400; },
        DATE: function (a) { return Math.round((Date.UTC(num1(a[0]), num1(a[1]) - 1, num1(a[2])) - Date.UTC(1899, 11, 30)) / 86400000); },
        YEAR: function (a) { return serialParts(num1(a[0]), false).y; }, MONTH: function (a) { return serialParts(num1(a[0]), false).m; }, DAY: function (a) { return serialParts(num1(a[0]), false).d; },
        ROUNDUP: function (a) { var p = Math.pow(10, num1(a[1])), n = num1(a[0]); return (n < 0 ? -1 : 1) * Math.ceil(Math.abs(n) * p - 1e-9) / p; },
        ROUNDDOWN: function (a) { var p = Math.pow(10, num1(a[1])), n = num1(a[0]); return (n < 0 ? -1 : 1) * Math.floor(Math.abs(n) * p + 1e-9) / p; },
        SUMIF: function (a) { return condAgg([a[0], a[1]], a[2] || a[0]).sum; },
        AVERAGEIF: function (a) { var x = condAgg([a[0], a[1]], a[2] || a[0]); if (!x.n) throw ERR; return x.sum / x.n; },
        SUMIFS: function (a) { return condAgg(a.slice(1), a[0]).sum; }, COUNTIFS: function (a) { return condAgg(a, a[0]).hit; },
        AVERAGEIFS: function (a) { var x = condAgg(a.slice(1), a[0]); if (!x.n) throw ERR; return x.sum / x.n; },
        MAXIFS: function (a) { return condAgg(a.slice(1), a[0]).max; }, MINIFS: function (a) { return condAgg(a.slice(1), a[0]).min; },
        INDEX: function (a) { var g = a[0], i = num1(a[1]), j = a.length > 2 ? num1(a[2]) : 1; if (g.rows === 1 && a.length === 2) { j = i; i = 1; } if (i < 1 || j < 1 || i > g.rows || j > g.cols) throw ERR; return g.get(i - 1, j - 1); },
        MATCH: function (a) { var g = a[1], n = g.cols === 1 ? g.rows : g.cols; return lookup(a[0], n, function (k) { return g.cols === 1 ? g.get(k, 0) : g.get(0, k); }, a.length > 2 ? num1(a[2]) : 1) + 1; },
        VLOOKUP: function (a) { var g = a[1], col = num1(a[2]); if (col < 1 || col > g.cols) throw ERR; return g.get(lookup(a[0], g.rows, function (k) { return g.get(k, 0); }, a.length > 3 && !bool1(a[3]) ? 0 : 1), col - 1); },
        HLOOKUP: function (a) { var g = a[1], row = num1(a[2]); if (row < 1 || row > g.rows) throw ERR; return g.get(row - 1, lookup(a[0], g.cols, function (k) { return g.get(0, k); }, a.length > 3 && !bool1(a[3]) ? 0 : 1)); },
        WEEKDAY: function (a) { var d = (Math.floor(num1(a[0])) + 6) % 7, t = a.length > 1 ? num1(a[1]) : 1; return t === 2 ? (d + 6) % 7 + 1 : t === 3 ? (d + 6) % 7 : d + 1; }
    };
    function compileFormula(src, names, depth) {
        var re = /\s*(?:("(?:[^"]|"")*")|((?:(?:'(?:[^']|'')+'|[A-Za-z_\u00c0-\u1ef9][\w.\u00c0-\u1ef9]*)!)?(?:\$?[A-Za-z]{1,3}\$?\d+(?![\w(!])|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}(?![\w(!])))|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([A-Za-z_\u00c0-\u1ef9][\w.\u00c0-\u1ef9]*)|(<=|>=|<>|[-+*\/^&=<>(),:%]))/y, toks = [], m, pos = 0;
        src = String(src || '').replace(/^=/, '').trim();
        while (pos < src.length) { re.lastIndex = pos; if (!(m = re.exec(src))) return null; toks.push(m[1] ? { s: m[1].slice(1, -1).replace(/""/g, '"') } : m[2] ? { ref: m[2] } : m[3] ? { n: +m[3] } : m[4] ? { id: m[4].toUpperCase() } : { op: m[5] }); pos = re.lastIndex; }
        var i = 0, bad = false;
        function peek(op) { return toks[i] && toks[i].op === op; }
        function eat(op) { if (peek(op)) { i++; return true; } bad = true; return false; }
        function ref(t) {
            var bang = t.lastIndexOf('!'), sheet = bang < 0 ? null : t.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase(), a = t.slice(bang + 1);
            var x = /^(\$?)([A-Za-z]+)(\$?)(\d+)$/.exec(a);
            return x ? { sheet: sheet, c: colIndex(x[2].toUpperCase()), r: +x[4], ac: !!x[1], ar: !!x[3] } : null;
        }
        function area(a, b) {      // vùng ô a:b (b thuộc cùng sheet với a)
            return function (env) {
                var p = at(a, env), q = at(b, env), r1 = Math.min(p.r, q.r), r2 = Math.max(p.r, q.r), c1 = Math.min(p.c, q.c), c2 = Math.max(p.c, q.c), rows = env.rowsOf(a.sheet);
                return {
                    range: true, rows: r2 - r1 + 1, cols: c2 - c1 + 1, size: (r2 - r1 + 1) * (c2 - c1 + 1),
                    get: function (i, j) { return env.value(r1 + i, c1 + j, a.sheet); },
                    each: function (fn) { for (var r = r1; r <= Math.min(r2, rows.length - 1); r++) { var row = rows[r]; if (row) for (var c = c1; c <= Math.min(c2, row.length - 1); c++) if (row[c]) fn(env.value(r, c, a.sheet), r - r1, c - c1); } }
                };
            };
        }
        function at(p, env) { return { r: p.ar ? p.r : p.r + env.dr, c: p.ac ? p.c : p.c + env.dc }; }
        function binary(next, ops, apply) {
            return function () { var a = next(); while (toks[i] && ops.indexOf(toks[i].op) >= 0) { a = apply(toks[i++].op, a, next()); } return a; };
        }
        function primary() {
            var t = toks[i++];
            if (!t) { bad = true; return null; }
            if (t.n !== undefined) return function () { return t.n; };
            if (t.s !== undefined) return function () { return t.s; };
            if (t.op === '(') { var e = expr(); eat(')'); return e; }
            if (t.op === '-') { var u = primary(); return function (env) { return -num1(u(env)); }; }
            if (t.op === '+') return primary();
            if (t.ref && !ref(t.ref)) {      // cả cột: $A:$A
                var w = t.ref.slice(t.ref.lastIndexOf('!') + 1).split(':'), head = ref(t.ref.slice(0, t.ref.lastIndexOf('!') + 1) + w[0] + '$1');
                return area(head, { c: colIndex(w[1].replace('$', '').toUpperCase()), r: 1048576, ac: w[1].charAt(0) === '$', ar: true, sheet: head.sheet });
            }
            if (t.ref) {
                var a = ref(t.ref);
                if (peek(':') && toks[i + 1] && toks[i + 1].ref) {
                    var b = ref(toks[i + 1].ref); i += 2;
                    if (!b) { bad = true; return null; }
                    return area(a, b);
                }
                return function (env) { var p = at(a, env); return env.value(p.r, p.c, a.sheet); };
            }
            if (t.id) {
                if (!peek('(')) {
                    if (t.id === 'TRUE' || t.id === 'FALSE') return function () { return t.id === 'TRUE'; };
                    var def = names && names[t.id], named = def !== undefined && (depth || 0) < 5 ? compileFormula(def, names, (depth || 0) + 1) : null;      // tên vùng
                    if (!named) bad = true;
                    return named;
                }
                i++;
                var args = [];
                if (!peek(')')) { do { args.push(expr()); } while (peek(',') && ++i); }
                eat(')');
                if (bad) return null;
                var name = t.id.replace(/^_XLFN\./, '');
                if (name === 'IF') return function (env) { return bool1(args[0](env)) ? (args[1] ? args[1](env) : true) : (args[2] ? args[2](env) : false); };
                if (name === 'IFERROR') return function (env) { try { return args[0](env); } catch (_) { return args[1](env); } };
                if (name === 'ISERROR') return function (env) { try { args[0](env); return false; } catch (_) { return true; } };
                if (name === 'ISBLANK') return function (env) { return args[0](env) === null; };
                if (name === 'ISNUMBER' || name === 'ISTEXT') return function (env) { try { return typeof args[0](env) === (name === 'ISNUMBER' ? 'number' : 'string'); } catch (_) { return false; } };
                if (name === 'ROW' || name === 'COLUMN') {
                    var first = toks[i - 2] && toks[i - 2].ref && args.length === 1 ? ref(toks[i - 2].ref) : null;
                    if (args.length && !first) { bad = true; return null; }
                    return function (env) { var p = first ? at(first, env) : { r: env.r, c: env.c }; return name === 'ROW' ? p.r : p.c; };
                }
                var fn = FUNCS[name];
                if (!fn) { bad = true; return null; }
                return function (env) { return fn(args.map(function (x) { return x(env); })); };
            }
            bad = true; return null;
        }
        function postfix() { var a = primary(); while (peek('%')) { i++; a = (function (x) { return function (env) { return num1(x(env)) / 100; }; })(a); } return a; }
        var power = binary(postfix, ['^'], function (o, a, b) { return function (env) { return Math.pow(num1(a(env)), num1(b(env))); }; });
        var term = binary(power, ['*', '/'], function (o, a, b) { return function (env) { var x = num1(a(env)), y = num1(b(env)); if (o === '/' && !y) throw ERR; return o === '*' ? x * y : x / y; }; });
        var additive = binary(term, ['+', '-'], function (o, a, b) { return function (env) { var x = num1(a(env)), y = num1(b(env)); return o === '+' ? x + y : x - y; }; });
        var concat = binary(additive, ['&'], function (o, a, b) { return function (env) { return str1(a(env)) + str1(b(env)); }; });
        var expr = binary(concat, ['=', '<>', '<', '<=', '>', '>='], function (o, a, b) { return function (env) { return compare(order(a(env), b(env)), o, 0); }; });
        var out = expr();
        return bad || i < toks.length ? null : out;
    }
    function formulaEnv(sheet, rule, r, c) {
        function rowsOf(name) {
            if (!name || name === String(sheet.name).toLowerCase()) return sheet.rows;
            var other = sheet.others && sheet.others[name];
            if (!other) throw ERR;
            return other.rows;
        }
        return {
            rowsOf: rowsOf, r: r, c: c, dr: r - rule.base.r, dc: c - rule.base.c,
            value: function (rr, cc, name) { var cell = (rowsOf(name)[rr] || [])[cc]; if (!cell || cell.k === null) return null; if (cell.k === 'e') throw ERR; return cell.v; }
        };
    }
    function formulaMatch(sheet, rule, r, c) {
        var env = formulaEnv(sheet, rule, r, c);
        try { var v = rule.fn(env); return typeof v === 'number' ? v !== 0 : v === true; } catch (_) { return false; }
    }

    // ================================================================ ĐỊNH DẠNG CÓ ĐIỀU KIỆN
    //   Vẽ được: so sánh, công thức, chứa/bắt đầu/kết thúc chữ, ô trống, lỗi, trùng/duy nhất, top/bottom, trên/dưới trung bình, thang màu, thanh dữ liệu, bộ biểu tượng.
    //   Chưa vẽ được: mốc thời gian, công thức dùng hàm lạ / tham chiếu sheet khác → hiện ghi chú ở thanh dưới.
    function constOf(f) {
        f = String(f == null ? '' : f).trim();
        if (/^"(?:[^"]|"")*"$/.test(f)) return f.slice(1, -1).replace(/""/g, '"');
        return f !== '' && !isNaN(Number(f)) ? Number(f) : undefined;
    }
    function parseCondFmt(ws, out) {
        kids(ws, 'conditionalFormatting').forEach(function (cf) {
            var ranges = (cf.getAttribute('sqref') || '').split(/\s+/).map(function (ref) {
                var p = ref.split(':'), a = parseRef(p[0]), b = parseRef(p[1] || p[0]);
                return a && b ? { r1: a.r, c1: a.c, r2: b.r, c2: b.c } : null;
            });
            if (!ranges.length || ranges.some(function (x) { return !x; })) { out.hasCondFmt = true; return; }   // cả cột / cả dòng: chưa hỗ trợ
            kids(cf, 'cfRule').forEach(function (n) {
                var type = n.getAttribute('type'), dxf = n.getAttribute('dxfId'), icons = kid(n, 'iconSet'), scale = kid(n, 'colorScale') || kid(n, 'dataBar') || icons;
                var rule = {
                    ranges: ranges, type: type, op: n.getAttribute('operator'), priority: +n.getAttribute('priority') || 0, stop: n.getAttribute('stopIfTrue') === '1',
                    dxf: dxf === null ? null : +dxf, text: n.getAttribute('text') || '', rank: +n.getAttribute('rank') || 10, percent: n.getAttribute('percent') === '1', bottom: n.getAttribute('bottom') === '1',
                    above: n.getAttribute('aboveAverage') !== '0', equal: n.getAttribute('equalAverage') === '1', stdDev: +n.getAttribute('stdDev') || 0,
                    args: kids(n, 'formula').map(function (f) { return constOf(f.textContent); }),
                    cfvo: kids(scale, 'cfvo').map(function (v) { return { type: v.getAttribute('type'), val: constOf(v.getAttribute('val')), gt: v.getAttribute('gte') === '0' }; }),
                    colors: kids(scale, 'color'),
                    icons: icons ? { set: icons.getAttribute('iconSet') || '3TrafficLights1', reverse: icons.getAttribute('reverse') === '1', hide: icons.getAttribute('showValue') === '0' } : null,
                    base: { r: Math.min.apply(null, ranges.map(function (g) { return g.r1; })), c: Math.min.apply(null, ranges.map(function (g) { return g.c1; })) }
                };
                var formulas = kids(n, 'formula').map(function (f) { return f.textContent; });
                if (type === 'expression') rule.fn = compileFormula(formulas[0], out.names);
                else if (type === 'cellIs') {      // so sánh với ô khác / công thức
                    var fns = formulas.map(function (f) { return compileFormula(f, out.names); });
                    if (fns.length && fns.every(Boolean)) rule.fns = fns;
                }
                var ok = /^(containsText|notContainsText|beginsWith|endsWith|containsBlanks|notContainsBlanks|containsErrors|notContainsErrors|duplicateValues|uniqueValues|top10|aboveAverage)$/.test(type)
                    || (type === 'cellIs' && !!rule.fns) || (type === 'expression' && !!rule.fn)
                    || ((type === 'colorScale' || type === 'dataBar' || type === 'iconSet') && rule.cfvo.length > 1 && rule.cfvo.every(function (v) { return v.type === 'min' || v.type === 'max' || typeof v.val === 'number'; }));
                formulas.forEach(function (f) {      // sheet được công thức (hoặc tên vùng) nhắc tới → cần nạp trước khi vẽ
                    var texts = [f].concat(Object.keys(out.names).filter(function (k) { return f.toUpperCase().indexOf(k) >= 0; }).map(function (k) { return out.names[k]; }));
                    texts.forEach(function (x) { String(x).replace(/'((?:[^']|'')+)'!|([A-Za-z_\u00c0-\u1ef9][\w.\u00c0-\u1ef9]*)!/g, function (all, q, u) { out.needs[(q ? q.replace(/''/g, "'") : u).toLowerCase()] = true; return all; }); });
                });
                if (ok) out.condRules.push(rule); else out.hasCondFmt = true;
            });
        });
        out.condRules.sort(function (a, b) { return a.priority - b.priority; });
    }
    function inRanges(rule, r, c) { return rule.ranges.some(function (g) { return r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2; }); }
    function condStats(sheet, rule) {
        if (rule.stats) return rule.stats;
        var nums = [], count = {};
        sheet.rows.forEach(function (row, r) {
            if (row) row.forEach(function (cell, c) {
                if (!cell || cell.k === null || !inRanges(rule, r, c)) return;
                if (cell.k === 'n') nums.push(cell.v);
                var key = cell.k + ':' + String(cell.v).toLowerCase(); count[key] = (count[key] || 0) + 1;
            });
        });
        nums.sort(function (a, b) { return a - b; });
        var n = nums.length, mean = n ? nums.reduce(function (a, b) { return a + b; }, 0) / n : 0;
        var sd = n ? Math.sqrt(nums.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / n) : 0;
        return rule.stats = { nums: nums, count: count, mean: mean, sd: sd };
    }
    function condMatch(sheet, rule, cell, r, c) {
        if (rule.type === 'expression') return formulaMatch(sheet, rule, r, c);
        var blank = !cell || cell.k === null || cell.v === '', v = blank ? null : cell.v, k = blank ? null : cell.k, text = blank ? '' : String(v).toLowerCase(), q = rule.text.toLowerCase();
        switch (rule.type) {
            case 'containsBlanks': return blank || text.trim() === '';
            case 'notContainsBlanks': return !blank && text.trim() !== '';
            case 'containsErrors': return k === 'e';
            case 'notContainsErrors': return k !== 'e';
            case 'containsText': return !blank && text.indexOf(q) >= 0;
            case 'notContainsText': return text.indexOf(q) < 0;
            case 'beginsWith': return !blank && text.indexOf(q) === 0;
            case 'endsWith': return !blank && text.slice(-q.length) === q;
        }
        if (rule.type === 'cellIs') {
            var a = rule.args[0], b = rule.args[1], op = rule.op;
            if (a === undefined || (rule.fns.length > 1 && b === undefined)) {
                var env = formulaEnv(sheet, rule, r, c);
                try { a = rule.fns[0](env); b = rule.fns[1] ? rule.fns[1](env) : undefined; } catch (_) { return false; }
                if (a === null) a = 0;
            }
            if (k === 'e') return false;
            var x = blank ? (typeof a === 'number' ? 0 : '') : v;      // Excel coi ô trống là 0
            if (typeof x !== typeof a) return op === 'notEqual';
            if (typeof x === 'string') { x = x.toLowerCase(); a = a.toLowerCase(); if (typeof b === 'string') b = b.toLowerCase(); }
            if (op === 'between' || op === 'notBetween') { var inside = x >= (a < b ? a : b) && x <= (a < b ? b : a); return op === 'between' ? inside : !inside; }
            return compare(x, { lessThan: '<', lessThanOrEqual: '<=', greaterThan: '>', greaterThanOrEqual: '>=', equal: '=', notEqual: '<>' }[op] || '=', a);
        }
        if (blank) return false;
        var st = condStats(sheet, rule);
        if (rule.type === 'duplicateValues') return st.count[k + ':' + text] > 1;
        if (rule.type === 'uniqueValues') return st.count[k + ':' + text] === 1;
        if (k !== 'n' || !st.nums.length) return false;
        if (rule.type === 'top10') {
            var n = st.nums.length, take = Math.max(1, Math.min(n, rule.percent ? Math.floor(n * rule.rank / 100) : rule.rank));
            return rule.bottom ? v <= st.nums[take - 1] : v >= st.nums[n - take];
        }
        var lim = st.mean + (rule.above ? 1 : -1) * rule.stdDev * st.sd;      // aboveAverage
        return rule.equal && v === lim ? true : rule.above ? v > lim : v < lim;
    }
    function cfvoValue(p, nums) {
        var n = nums.length, lo = nums[0], hi = nums[n - 1];
        if (p.type === 'min') return lo;
        if (p.type === 'max') return hi;
        if (p.type === 'percent') return lo + (hi - lo) * p.val / 100;
        if (p.type === 'percentile') { var i = (n - 1) * p.val / 100, a = Math.floor(i); return nums[a] + ((nums[a + 1] === undefined ? nums[a] : nums[a + 1]) - nums[a]) * (i - a); }
        return p.val;
    }
    var RED = '#d9534f', AMBER = '#f0ad4e', GREEN = '#43a047', GRAY = '#7f7f7f';
    function iconFor(rule, nums, v) {
        var set = rule.icons.set, n = +set.charAt(0) || 3, idx = 0;
        for (var i = 1; i < rule.cfvo.length; i++) { var t = cfvoValue(rule.cfvo[i], nums); if (rule.cfvo[i].gt ? v > t : v >= t) idx = i; }
        if (rule.icons.reverse) idx = n - 1 - idx;
        var glyph, color = (n === 3 ? [RED, AMBER, GREEN] : n === 4 ? [RED, '#f0894e', AMBER, GREEN] : [RED, '#f0894e', AMBER, '#8bc34a', GREEN])[idx];
        if (/Arrows/.test(set)) glyph = (n === 3 ? ['▼', '►', '▲'] : n === 4 ? ['▼', '↘', '↗', '▲'] : ['▼', '↘', '►', '↗', '▲'])[idx];
        else if (/Triangles/.test(set)) glyph = ['▼', '▬', '▲'][idx];
        else if (/Flags/.test(set)) glyph = '⚑';
        else if (/Symbols/.test(set)) glyph = ['✖', '!', '✔'][idx];
        else if (/Signs/.test(set)) glyph = ['◆', '▲', '●'][idx];
        else if (/Rating|Quarters|Boxes/.test(set)) { glyph = (n === 4 ? ['◔', '◑', '◕', '●'] : ['○', '◔', '◑', '◕', '●'])[idx]; color = '#3b6ea5'; }
        else { glyph = '●'; if (/RedToBlack/.test(set)) color = ['#222222', GRAY, '#f4a6a6', RED][idx]; }
        if (/Gray/.test(set)) color = GRAY;
        return { glyph: glyph, color: color, hide: rule.icons.hide };
    }
    // → { css, bg, icon } cho ô (r, c)
    function condStyle(sheet, styles, theme, r, c, cell) {
        var css = {}, bg = null, icon = null;
        for (var i = 0; i < sheet.condRules.length; i++) {
            var rule = sheet.condRules[i];
            if (!inRanges(rule, r, c)) continue;
            if (rule.type === 'iconSet') {
                if (cell && cell.k === 'n' && !icon) icon = iconFor(rule, condStats(sheet, rule).nums, cell.v);
                continue;
            }
            if (rule.type === 'colorScale' || rule.type === 'dataBar') {
                if (!cell || cell.k !== 'n' || bg) continue;
                var nums = condStats(sheet, rule).nums, pts = rule.cfvo.map(function (p) { return cfvoValue(p, nums); }), v = cell.v;
                if (rule.type === 'dataBar') {
                    var span = pts[1] - pts[0], w = span ? Math.max(0, Math.min(1, (v - pts[0]) / span)) : 1, col = colorOf(rule.colors[0], theme) || '#638ec6', pc = Math.round(10 + w * 80);
                    bg = 'linear-gradient(90deg,' + col + ' ' + pc + '%,transparent ' + pc + '%)';
                } else {
                    var k = 0; while (k < pts.length - 2 && v > pts[k + 1]) k++;
                    var t = pts[k + 1] === pts[k] ? 0 : Math.max(0, Math.min(1, (v - pts[k]) / (pts[k + 1] - pts[k])));
                    var c1 = hexToRgb((colorOf(rule.colors[k], theme) || '#ffffff').slice(1)), c2 = hexToRgb((colorOf(rule.colors[k + 1], theme) || '#ffffff').slice(1));
                    bg = '#' + rgbToHex(c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t, c1[2] + (c2[2] - c1[2]) * t);
                }
                continue;
            }
            if (!condMatch(sheet, rule, cell, r, c)) continue;
            var d = rule.dxf === null ? null : styles.dxfs[rule.dxf];
            if (d) {      // quy tắc ưu tiên cao hơn được giữ, quy tắc sau chỉ bổ sung thuộc tính còn trống
                Object.keys(d.css).forEach(function (p) { if (!(p in css)) css[p] = d.css[p]; });
                if (!bg && d.bg) bg = d.bg;
            }
            if (rule.stop) break;
        }
        return { css: Object.keys(css).map(function (p) { return p + ':' + css[p] + ';'; }).join(''), bg: bg, icon: icon };
    }

    // ================================================================ HÌNH VẼ TRONG SHEET (xl/drawings/drawingN.xml): ảnh, hình khối (oval, chữ nhật…), đường nối + mũi tên, hộp chữ
    //   Mỗi hình có "neo" (từ ô nào đến ô nào) → quy ra pixel theo độ rộng cột / chiều cao dòng của sheet → vẽ thành 1 lớp SVG phủ lên bảng, cuộn cùng bảng.
    var THEME_IDX = { lt1: 0, bg1: 0, dk1: 1, tx1: 1, lt2: 2, bg2: 2, dk2: 3, tx2: 3, accent1: 4, accent2: 5, accent3: 6, accent4: 7, accent5: 8, accent6: 9, hlink: 10, folHlink: 11 };
    var PRESET_RGB = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', lime: '00FF00', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500', purple: '800080', cyan: '00FFFF', magenta: 'FF00FF', pink: 'FFC0CB', brown: 'A52A2A', navy: '000080' };
    var IMG_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
    var LN_PX = [0, 0.67, 1.33, 2];          // độ dày đường theo lnRef idx (theme Office: 0.5 / 1 / 1.5 pt)
    function toHsl(hex) {
        var c = hexToRgb(hex), r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), h = 0, s = 0, l = (mx + mn) / 2;
        if (mx !== mn) { var d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
        return [h, s, l];
    }
    function fromHsl(h, s, l) {
        if (s === 0) return rgbToHex(l * 255, l * 255, l * 255);
        function hue(p, q, t) { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }
        var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
        return rgbToHex(hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255);
    }
    function drawColor(ce, theme) {          // <a:schemeClr val="accent1"><a:lumMod …/></a:schemeClr> → { c:'#4472c4', a:1 }
        if (!ce) return null;
        var n = ce.localName, hex = null, v = ce.getAttribute('val');
        if (n === 'srgbClr') hex = v;
        else if (n === 'schemeClr') hex = THEME_IDX[v] !== undefined ? theme[THEME_IDX[v]] : null;
        else if (n === 'sysClr') hex = ce.getAttribute('lastClr') || (v === 'window' ? 'FFFFFF' : '000000');
        else if (n === 'prstClr') hex = PRESET_RGB[v] || '000000';
        else if (n === 'scrgbClr') hex = rgbToHex(+ce.getAttribute('r') / 1000, +ce.getAttribute('g') / 1000, +ce.getAttribute('b') / 1000) ;
        if (!hex || !/^[0-9a-fA-F]{6}$/.test(String(hex).replace('#', ''))) return null;
        hex = String(hex).replace('#', '').toUpperCase();
        var alpha = 1;
        for (var t = ce.firstChild; t; t = t.nextSibling) {
            if (t.nodeType !== 1) continue;
            var x = (+t.getAttribute('val')) / 100000, k = t.localName;
            if (k === 'lumMod') { var a = toHsl(hex); hex = fromHsl(a[0], a[1], Math.min(1, a[2] * x)); }
            else if (k === 'lumOff') { var b = toHsl(hex); hex = fromHsl(b[0], b[1], Math.max(0, Math.min(1, b[2] + x))); }
            else if (k === 'tint') { var c1 = hexToRgb(hex); hex = rgbToHex(c1[0] * x + 255 * (1 - x), c1[1] * x + 255 * (1 - x), c1[2] * x + 255 * (1 - x)); }
            else if (k === 'shade') { var c2 = hexToRgb(hex); hex = rgbToHex(c2[0] * x, c2[1] * x, c2[2] * x); }
            else if (k === 'alpha') alpha = x;
        }
        return { c: '#' + hex, a: alpha };
    }
    function firstEl(el) { for (var n = el && el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) return n; return null; }
    function paintOf(holder, theme) {        // undefined = không nói gì · null = noFill · {c,a}
        if (!holder) return undefined;
        for (var n = holder.firstChild; n; n = n.nextSibling) {
            if (n.nodeType !== 1) continue;
            if (n.localName === 'noFill') return null;
            if (n.localName === 'solidFill') return drawColor(firstEl(n), theme) || undefined;
            if (n.localName === 'gradFill') { var gs = kid(kid(n, 'gsLst'), 'gs'); return (gs && drawColor(firstEl(gs), theme)) || undefined; }
            if (n.localName === 'pattFill') return drawColor(firstEl(kid(n, 'fgClr')), theme) || undefined;
        }
        return undefined;
    }
    function unwrapMc(el) {                   // <mc:AlternateContent><mc:Choice>…</mc:Choice></mc:AlternateContent> → phần tử bên trong
        while (el && el.localName === 'AlternateContent') {
            var ch = kid(el, 'Choice'), inner = ch && firstEl(ch);
            if (!inner || !SHAPE_TAGS[inner.localName]) { var fb = kid(el, 'Fallback'); if (fb && firstEl(fb)) inner = firstEl(fb); }      // nét viết tay (ink) / contentPart: Excel lưu sẵn ảnh có màu ở Fallback
            el = inner;
        }
        return el;
    }
    var SHAPE_TAGS = { sp: 1, cxnSp: 1, pic: 1, grpSp: 1, graphicFrame: 1 };
    function parseXfrm(x) {
        if (!x) return null;
        var off = kid(x, 'off'), ext = kid(x, 'ext'), co = kid(x, 'chOff'), ce = kid(x, 'chExt');
        return {
            x: off ? +off.getAttribute('x') || 0 : 0, y: off ? +off.getAttribute('y') || 0 : 0, cx: ext ? +ext.getAttribute('cx') || 0 : 0, cy: ext ? +ext.getAttribute('cy') || 0 : 0,
            chx: co ? +co.getAttribute('x') || 0 : 0, chy: co ? +co.getAttribute('y') || 0 : 0, chcx: ce ? +ce.getAttribute('cx') || 0 : 0, chcy: ce ? +ce.getAttribute('cy') || 0 : 0,
            rot: (+x.getAttribute('rot') || 0) / 60000, flipH: x.getAttribute('flipH') === '1' || x.getAttribute('flipH') === 'true', flipV: x.getAttribute('flipV') === '1' || x.getAttribute('flipV') === 'true'
        };
    }
    function parseEnd(e) { var t = e && e.getAttribute('type'); return t && t !== 'none' ? { type: t, w: e.getAttribute('w') || 'med' } : null; }
    var NS_M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
    function mathRuns(node, out, pos, fontRefColor, theme) {      // công thức Office Math (a14:m) → các đoạn chữ; chỉ số dưới / trên được đánh dấu pos
        for (var n = node.firstChild; n; n = n.nextSibling) {
            if (n.nodeType !== 1 || n.localName === 'rPr' || n.localName === 'ctrlPr') continue;
            if (n.namespaceURI === NS_M && n.localName === 'r') {
                var t = kid(n, 't'), rp = n.getElementsByTagNameNS('*', 'rPr')[0], col = rp ? paintOf(rp, theme) : null, lat = rp && kid(rp, 'latin');
                out.push({ t: t ? t.textContent : '', sz: rp && rp.getAttribute('sz') ? +rp.getAttribute('sz') / 100 : 0, b: false, i: !!rp && rp.getAttribute('i') === '1', u: false, c: col ? col.c : fontRefColor, f: lat ? lat.getAttribute('typeface') : null, pos: pos });
            } else if (n.localName === 'sSub') { mathRuns(kid(n, 'e') || n, out, pos, fontRefColor, theme); mathRuns(kid(n, 'sub') || n, out, 'sub', fontRefColor, theme); }
            else if (n.localName === 'sSup') { mathRuns(kid(n, 'e') || n, out, pos, fontRefColor, theme); mathRuns(kid(n, 'sup') || n, out, 'sup', fontRefColor, theme); }
            else mathRuns(n, out, pos, fontRefColor, theme);
        }
    }
    function parseText(tx, style, theme) {
        if (!tx) return null;
        var bp = kid(tx, 'bodyPr'), fontRefColor = null;
        if (style) { var fr = kid(style, 'fontRef'); fontRefColor = fr ? drawColor(firstEl(fr), theme) : null; }
        var paras = [], any = false;
        kids(tx, 'p').forEach(function (p) {
            var pp = kid(p, 'pPr'), runs = [], endSz = kid(p, 'endParaRPr');
            for (var n = p.firstChild; n; n = n.nextSibling) {
                if (n.nodeType !== 1) continue;
                if (n.localName === 'br') { runs.push({ br: true }); continue; }
                if (n.localName === 'm') { var mr = []; mathRuns(n, mr, '', fontRefColor ? fontRefColor.c : null, theme); mr.forEach(function (x) { runs.push(x); if (x.t) any = true; }); continue; }
                if (n.localName !== 'r' && n.localName !== 'fld') continue;
                var rp = kid(n, 'rPr'), t = kid(n, 't'), txt = t ? t.textContent : '';
                var col = paintOf(rp, theme), lat = rp && kid(rp, 'latin');
                runs.push({ t: txt, sz: rp && rp.getAttribute('sz') ? +rp.getAttribute('sz') / 100 : 0, b: !!rp && (rp.getAttribute('b') === '1' || rp.getAttribute('b') === 'true'), i: !!rp && (rp.getAttribute('i') === '1' || rp.getAttribute('i') === 'true'), u: !!rp && !!rp.getAttribute('u') && rp.getAttribute('u') !== 'none', c: col ? col.c : (fontRefColor ? fontRefColor.c : null), f: lat && lat.getAttribute('typeface') && lat.getAttribute('typeface').charAt(0) !== '+' ? lat.getAttribute('typeface') : null });
                if (txt) any = true;
            }
            paras.push({ algn: pp ? pp.getAttribute('algn') || 'l' : 'l', runs: runs, endSz: endSz && endSz.getAttribute('sz') ? +endSz.getAttribute('sz') / 100 : 0 });
        });
        if (!any) return null;
        function ins(a, d) { var v = bp && bp.getAttribute(a); return v !== null && v !== undefined && v !== '' ? +v / 9525 : d; }
        return { paras: paras, anchor: (bp && bp.getAttribute('anchor')) || 't', l: ins('lIns', 9.6), t: ins('tIns', 4.8), r: ins('rIns', 9.6), b: ins('bIns', 4.8), wrap: !(bp && bp.getAttribute('wrap') === 'none') };
    }
    function parseShape(el, theme, rels, dir) {
        var tag = el.localName, spPr = kid(el, 'spPr') || kid(el, 'grpSpPr'), xf = parseXfrm(spPr && kid(spPr, 'xfrm') || (tag === 'graphicFrame' ? kid(el, 'xfrm') : null));
        var nv = firstEl(el), cNv = nv && kid(nv, 'cNvPr'), style = kid(el, 'style');
        var sh = { kind: tag, name: cNv ? cNv.getAttribute('name') || '' : '', xf: xf, geom: 'rect', fill: null, line: null, text: null, img: null, children: [], hidden: !!cNv && (cNv.getAttribute('hidden') === '1' || cNv.getAttribute('hidden') === 'true'), rels: rels };
        if (tag === 'grpSp') { for (var n = el.firstChild; n; n = n.nextSibling) { var inner = n.nodeType === 1 ? unwrapMc(n) : null; if (inner && SHAPE_TAGS[inner.localName]) { var c = parseShape(inner, theme, rels, dir); if (c) sh.children.push(c); } } return sh; }
        if (tag === 'graphicFrame') { var cr0 = el.getElementsByTagNameNS('*', 'chart')[0]; if (cr0) sh.chartRid = relId(cr0); sh.chart = /chart/.test((kid(kid(el, 'graphic'), 'graphicData') || { getAttribute: function () { return ''; } }).getAttribute('uri') || ''); return sh; }
        var pg = spPr && kid(spPr, 'prstGeom'); sh.geom = pg ? pg.getAttribute('prst') || 'rect' : (spPr && kid(spPr, 'custGeom') ? 'rect' : 'rect');
        var av = pg && kid(pg, 'avLst'), gd = av && kid(av, 'gd'); if (gd) { var m = /val\s+(-?\d+)/.exec(gd.getAttribute('fmla') || ''); if (m) sh.adj = +m[1]; }
        // nền
        var fl = paintOf(spPr, theme);
        if (fl === undefined && style && tag === 'sp') { var fr = kid(style, 'fillRef'); if (fr && +fr.getAttribute('idx') > 0) fl = drawColor(firstEl(fr), theme) || null; else fl = null; }
        sh.fill = fl || null;
        // viền
        var ln = spPr && kid(spPr, 'ln'), lp = paintOf(ln, theme), lr = style && kid(style, 'lnRef'), lidx = lr ? +lr.getAttribute('idx') || 0 : 0;
        if (lp === undefined) lp = lidx > 0 ? (drawColor(firstEl(lr), theme) || null) : null;
        if (lp) {
            var w = ln && ln.getAttribute('w') ? +ln.getAttribute('w') / 9525 : (LN_PX[lidx] || 1), pd = ln && kid(ln, 'prstDash');
            sh.line = { c: lp.c, a: lp.a, w: Math.max(1, w), dash: pd ? pd.getAttribute('val') : 'solid', head: parseEnd(ln && kid(ln, 'headEnd')), tail: parseEnd(ln && kid(ln, 'tailEnd')) };
        }
        var er = style && kid(style, 'effectRef'); if (er && +er.getAttribute('idx') >= 3) sh.shadow = true;
        if (tag === 'pic') {
            var blip = el.getElementsByTagNameNS('*', 'blip')[0], rid = blip && (blip.getAttributeNS(NS_R, 'embed') || blip.getAttribute('r:embed')), rel = rid && rels[rid], sr = el.getElementsByTagNameNS('*', 'srcRect')[0];
            if (rel) {
                var path = resolvePath(dir, rel.target);
                sh.img = { path: path, mime: IMG_MIME[path.split('.').pop().toLowerCase()] || '', data: null, crop: sr ? { l: (+sr.getAttribute('l') || 0) / 100000, t: (+sr.getAttribute('t') || 0) / 100000, r: (+sr.getAttribute('r') || 0) / 100000, b: (+sr.getAttribute('b') || 0) / 100000 } : null };
            }
            return sh;
        }
        sh.text = parseText(kid(el, 'txBody'), style, theme);
        return sh;
    }
    // ================================================================ BIỂU ĐỒ (xl/charts/chartN.xml): cột, thanh, đường, vùng, tròn, vành khuyên, XY
    function valOfKid(el, name, d) { var k = kid(el, name); return k && k.getAttribute('val') !== null ? k.getAttribute('val') : d; }
    function cachePoints(cache) {
        var out = [], cnt = +valOfKid(cache, 'ptCount', 0);
        kids(cache, 'pt').forEach(function (p) { var v = kid(p, 'v'); out[+p.getAttribute('idx')] = v ? v.textContent : ''; });
        out.length = Math.min(Math.max(out.length, cnt), 5000);
        return out;
    }
    async function seriesData(el, resolve) {      // <c:cat> / <c:val> / <c:tx>: ưu tiên số liệu lưu sẵn, không có thì đọc từ ô
        if (!el) return [];
        var ref = kid(el, 'numRef') || kid(el, 'strRef') || kid(el, 'multiLvlStrRef');
        if (ref) {
            var cache = kid(ref, 'numCache') || kid(ref, 'strCache'), f = kid(ref, 'f');
            if (cache) return cachePoints(cache);
            var multi = kid(ref, 'multiLvlStrCache'); if (multi) return cachePoints(kid(multi, 'lvl'));
            return f ? await resolve(f.textContent) : [];
        }
        var lit = kid(el, 'numLit') || kid(el, 'strLit'); if (lit) return cachePoints(lit);
        var v = kid(el, 'v'); return v ? [v.textContent] : [];
    }
    function richPlain(el) { return el ? Array.prototype.map.call(el.getElementsByTagNameNS('*', 'p'), function (p) { return Array.prototype.map.call(p.getElementsByTagNameNS('*', 't'), function (t) { return t.textContent; }).join(''); }).join(' ').trim() : ''; }
    async function parseChart(text, theme, resolve) {
        var root = parseXml(text).documentElement, chart = kid(root, 'chart'), area = kid(chart, 'plotArea');
        if (kid(root, 'chartData')) return parseChartEx(root, theme, resolve);
        if (!area) return null;
        var out = { groups: [], title: '', legend: null, axes: {} }, count = 0, unsupported = false;
        for (var g = area.firstElementChild; g; g = g.nextElementSibling) {
            if (/Ax$/.test(g.localName)) {
                var sc = kid(g, 'scaling'), mn = valOfKid(sc, 'min', null), mx = valOfKid(sc, 'max', null), fmt = kid(g, 'numFmt');
                out.axes[valOfKid(g, 'axId', '')] = { min: mn === null ? null : +mn, max: mx === null ? null : +mx, fmt: fmt ? fmt.getAttribute('formatCode') : '', title: richPlain(kid(g, 'title')), hidden: valOfKid(g, 'delete', '0') === '1' };
                continue;
            }
            if (!/Chart$/.test(g.localName)) continue;
            var type = g.localName.replace(/(3D)?Chart$/, '');
            if (!/^(bar|line|area|pie|doughnut|scatter|radar|bubble|stock|surface)$/.test(type)) { unsupported = true; continue; }
            var grp = { type: type, horizontal: valOfKid(g, 'barDir', 'col') === 'bar', grouping: valOfKid(g, 'grouping', 'clustered'), axIds: kids(g, 'axId').map(function (a) { return a.getAttribute('val'); }), hole: +valOfKid(g, 'holeSize', 50) / 100, scatterStyle: valOfKid(g, 'scatterStyle', 'marker'), filled: valOfKid(g, 'radarStyle', '') === 'filled', vary: valOfKid(g, 'varyColors', '0') === '1', series: [] };
            var sers = kids(g, 'ser');
            for (var i = 0; i < sers.length; i++) {
                var se = sers[i], sp = kid(se, 'spPr'), ln = kid(sp, 'ln'), fill = paintOf(sp, theme), line = paintOf(ln, theme), base = '#' + theme[4 + count % 6];
                var colored = (type === 'line' || type === 'scatter') ? line || fill : fill || line;
                var dl = kid(se, 'dLbls') || kid(g, 'dLbls'), pts = {};
                kids(se, 'dPt').forEach(function (d) { var c = paintOf(kid(d, 'spPr'), theme); if (c) pts[+valOfKid(d, 'idx', 0)] = c.c; });
                grp.series.push({
                    name: (await seriesData(kid(se, 'tx'), resolve)).join(' ') || 'Series' + (count + 1),
                    cats: await seriesData(kid(se, 'cat') || kid(se, 'xVal'), resolve),
                    vals: (await seriesData(kid(se, 'val') || kid(se, 'yVal'), resolve)).map(function (v) { return v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v); }),
                    color: type === 'stock' ? '#404040' : colored ? colored.c : base, noLine: line === null, points: pts,
                    sizes: type === 'bubble' ? (await seriesData(kid(se, 'bubbleSize'), resolve)).map(Number) : null,
                    labels: !!dl && (valOfKid(dl, 'showVal', '0') === '1' ? 'val' : valOfKid(dl, 'showPercent', '0') === '1' ? 'pct' : '')
                });
                count++;
            }
            if (grp.series.length) out.groups.push(grp);
        }
        if (unsupported || !out.groups.length) return null;
        var t = kid(chart, 'title');
        out.title = richPlain(t);
        if (!out.title && t && count === 1) out.title = out.groups[0].series[0].name;
        var lg = kid(chart, 'legend'); out.legend = lg ? valOfKid(lg, 'legendPos', 'r') : null;
        if (out.groups[0].type === 'surface') out.legend = null;      // chú giải theo khoảng giá trị, vẽ riêng
        out.colors = [4, 5, 6, 7, 8, 9].map(function (k) { return '#' + theme[k]; });
        return out;
    }
    // biểu đồ kiểu mới (cx:chart): chỉ vẽ waterfall và treemap
    async function parseChartEx(root, theme, resolve) {
        var chart = kid(root, 'chart'), region = kid(kid(chart, 'plotArea'), 'plotAreaRegion'), se = region && kid(region, 'series');
        var kind = se && se.getAttribute('layoutId');
        if (kind !== 'waterfall' && kind !== 'treemap') return null;
        var id = valOfKid(se, 'dataId', '0'), data = kids(kid(root, 'chartData'), 'data').filter(function (d) { return d.getAttribute('id') === id; })[0];
        async function levels(dim) {
            if (!dim) return [];
            var lv = kids(dim, 'lvl'), f = kid(dim, 'f');
            if (!lv.length) return f ? [await resolve(f.textContent)] : [];
            return lv.map(function (l) { var a = []; kids(l, 'pt').forEach(function (p) { a[+p.getAttribute('idx')] = p.textContent; }); return a; });
        }
        var cats = await levels(kid(data, 'strDim')), vals = (await levels(kid(data, 'numDim')))[0] || [];
        var subs = kid(kid(se, 'layoutPr'), 'subtotals'), title = kid(chart, 'title');
        return {
            cx: kind, cats: cats, vals: Array.from(vals, function (v) { return Number(v) || 0; }),
            totals: subs ? kids(subs, 'idx').map(function (i) { return +i.getAttribute('val'); }) : [],
            title: title ? Array.prototype.map.call(title.getElementsByTagNameNS('*', 't'), function (t) { return t.textContent; }).join('') || Array.prototype.map.call(title.getElementsByTagNameNS('*', 'v'), function (t) { return t.textContent; }).join('') : '',
            colors: [4, 5, 6, 7, 8, 9].map(function (k) { return '#' + theme[k]; })
        };
    }
    function niceScale(lo, hi, ax) {
        if (ax && ax.min !== null) lo = ax.min;
        if (ax && ax.max !== null) hi = ax.max;
        if (!(hi > lo)) hi = lo + 1;
        var raw = (hi - lo) / 5, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 5, 10].map(function (k) { return k * mag; }).filter(function (v) { return v >= raw * 0.999; })[0];
        var min = ax && ax.min !== null ? ax.min : Math.floor(lo / step) * step, max = ax && ax.max !== null ? ax.max : Math.ceil(hi / step - 1e-9) * step, ticks = [];
        for (var v = min; v <= max + step * 1e-6 && ticks.length < 50; v += step) ticks.push(Number(v.toPrecision(12)));
        return { min: min, max: max, ticks: ticks };
    }
    function chartSvg(ch, w, h) {
        function txt(x, y, s, anchor, size, extra) { return '<text x="' + f1(x) + '" y="' + f1(y) + '" text-anchor="' + (anchor || 'middle') + '" font-size="' + (size || 11) + '" fill="#404040"' + (extra || '') + '>' + esc(String(s === undefined || s === null ? '' : s).slice(0, 60)) + '</text>'; }
        function rect(x, y, rw, rh, fill) { return '<rect x="' + f1(x) + '" y="' + f1(y) + '" width="' + f1(Math.max(0, rw)) + '" height="' + f1(Math.max(0, rh)) + '" fill="' + fill + '"/>'; }
        var s = '<rect x="0" y="0" width="' + f1(w) + '" height="' + f1(h) + '" fill="#fff" stroke="#d9d9d9"/>';
        function inText(x, y, t, color, anchor) { return '<text x="' + f1(x) + '" y="' + f1(y) + '" font-size="11" text-anchor="' + (anchor || 'middle') + '" fill="' + color + '">' + esc(String(t)) + '</text>'; }
        if (ch.cx) {
            var top = 10, names = ch.cats[0] || [];
            if (ch.title) { s += txt(w / 2, 22, ch.title, 'middle', 14, ' font-weight="bold"'); top = 34; }
            if (ch.cx === 'waterfall') {
                var sum = 0, bars = ch.vals.map(function (v, i) {
                    if (ch.totals.indexOf(i) >= 0) { sum = v; return { a: 0, b: v, v: v, c: ch.colors[2] }; }
                    var a = sum; sum += v; return { a: a, b: sum, v: v, c: ch.colors[v >= 0 ? 0 : 1] };
                });
                var ends = [0]; bars.forEach(function (b) { ends.push(b.a, b.b); });
                var ws = niceScale(Math.min.apply(null, ends), Math.max.apply(null, ends), null), bot = h - 26, step = (w - 54) / Math.max(1, bars.length);
                var yy = function (v) { return bot - (v - ws.min) / (ws.max - ws.min) * (bot - top - 8); };
                ws.ticks.forEach(function (v) { s += '<path d="M44,' + f1(yy(v)) + 'H' + f1(w - 10) + '" stroke="#e0e0e0"/>' + txt(40, yy(v) + 4, fmtGeneral(v), 'end'); });
                bars.forEach(function (b, i) {
                    var x = 44 + step * i + step * 0.2;
                    s += rect(x, yy(Math.max(b.a, b.b)), step * 0.6, Math.abs(yy(b.a) - yy(b.b)), b.c) + txt(x + step * 0.3, yy(Math.max(b.a, b.b)) - 3, fmtGeneral(b.v)) + txt(x + step * 0.3, h - 10, names[i] === undefined ? i + 1 : names[i]);
                });
                return s;
            }
            var upper = ch.cats.length > 1 ? ch.cats[ch.cats.length - 1] : names, keys = [];
            var items = ch.vals.map(function (v, i) { var g = upper[i] === undefined ? i : upper[i]; if (keys.indexOf(g) < 0) keys.push(g); return { v: Math.max(0, v), name: names[i] === undefined ? i + 1 : names[i], g: keys.indexOf(g) }; }).filter(function (it) { return it.v > 0; });
            items.sort(function (a, b) { return a.g - b.g || b.v - a.v; });
            var tile = function (list, x, y, rw, rh) {      // chia đôi theo tổng giá trị
                if (!list.length) return;
                if (list.length === 1) {
                    var it = list[0]; s += '<rect x="' + f1(x) + '" y="' + f1(y) + '" width="' + f1(rw) + '" height="' + f1(rh) + '" fill="' + ch.colors[it.g % 6] + '" stroke="#fff"/>';
                    if (rw > String(it.name).length * 6 + 6 && rh > 16) s += inText(x + 4, y + 13, it.name, '#fff', 'start');
                    return;
                }
                var total = list.reduce(function (a, b) { return a + b.v; }, 0), acc = 0, k = 0;
                while (k < list.length - 1 && acc + list[k].v / 2 < total / 2) acc += list[k++].v;
                if (!k) acc = list[k++].v;
                var r = acc / total;
                if (rw >= rh) { tile(list.slice(0, k), x, y, rw * r, rh); tile(list.slice(k), x + rw * r, y, rw * (1 - r), rh); }
                else { tile(list.slice(0, k), x, y, rw, rh * r); tile(list.slice(k), x, y + rh * r, rw, rh * (1 - r)); }
            };
            tile(items, 10, top, w - 20, h - top - 10);
            return s;
        }
        var pie = ch.groups[0].type === 'pie' || ch.groups[0].type === 'doughnut', first = ch.groups[0].series[0];
        var cats = []; ch.groups.forEach(function (g) { g.series.forEach(function (se) { for (var i = 0; i < Math.max(se.vals.length, se.cats.length); i++) if (cats[i] === undefined) cats[i] = se.cats[i] !== undefined ? se.cats[i] : i + 1; }); });
        var x0 = 10, y0 = 10, x1 = w - 10, y1 = h - 10;
        if (ch.title) { s += txt(w / 2, 22, ch.title, 'middle', 14, ' font-weight="bold"'); y0 = 34; }
        if (ch.legend && !ch.groups.some(function (g) { return g.type === 'stock'; })) {
            var items = [];
            if (pie) cats.forEach(function (c, i) { items.push([c, first.points[i] || ch.colors[i % 6]]); });
            else ch.groups.forEach(function (g) { g.series.forEach(function (se) { items.push([se.name, se.color]); }); });
            if (ch.legend === 'r' || ch.legend === 'l' || ch.legend === 'tr') {
                var lw = Math.min(w * 0.3, 22 + Math.max.apply(null, items.map(function (it) { return String(it[0]).length * 6.2; }))), lx = ch.legend === 'l' ? x0 : x1 - lw, ly = Math.max(y0, (h - items.length * 16) / 2);
                items.slice(0, Math.floor((y1 - ly) / 16)).forEach(function (it, i) { s += rect(lx, ly + i * 16 + 3, 9, 9, it[1]) + txt(lx + 13, ly + i * 16 + 11, it[0], 'start'); });
                if (ch.legend === 'l') x0 += lw + 6; else x1 -= lw + 6;
            } else {
                var widths = items.map(function (it) { return 24 + String(it[0]).length * 6.2; }), total = widths.reduce(function (a, b) { return a + b; }, 0), cx = Math.max(x0, (w - total) / 2), yy = ch.legend === 't' ? y0 : y1 - 12;
                items.forEach(function (it, i) { s += rect(cx, yy + 1, 9, 9, it[1]) + txt(cx + 13, yy + 9, it[0], 'start'); cx += widths[i]; });
                if (ch.legend === 't') y0 += 18; else y1 -= 18;
            }
        }
        if (pie) {
            var rings = ch.groups[0].series, R = Math.max(5, Math.min(x1 - x0, y1 - y0) / 2), ox = (x0 + x1) / 2, oy = (y0 + y1) / 2, inner = ch.groups[0].type === 'doughnut' ? R * ch.groups[0].hole : 0, band = (R - inner) / (inner ? rings.length : 1);
            (inner ? rings : rings.slice(0, 1)).forEach(function (se, k) {
                var tot = se.vals.reduce(function (a, v) { return a + Math.abs(v || 0); }, 0), a0 = -Math.PI / 2, ro = inner ? inner + band * (k + 1) : R, ri = inner ? inner + band * k : 0;
                if (!tot) return;
                se.vals.forEach(function (v, i) {
                    var part = Math.abs(v || 0) / tot; if (!part) return;
                    var a1 = a0 + Math.min(part, 0.99999) * 2 * Math.PI, big = part > 0.5 ? 1 : 0, col = se.points[i] || ch.colors[i % 6];
                    function pt(r, a) { return f1(ox + r * Math.cos(a)) + ',' + f1(oy + r * Math.sin(a)); }
                    s += '<path d="M' + pt(ro, a0) + ' A' + f1(ro) + ',' + f1(ro) + ' 0 ' + big + ' 1 ' + pt(ro, a1) + (ri ? ' L' + pt(ri, a1) + ' A' + f1(ri) + ',' + f1(ri) + ' 0 ' + big + ' 0 ' + pt(ri, a0) : ' L' + f1(ox) + ',' + f1(oy)) + ' Z" fill="' + col + '" stroke="#fff"/>';
                    if (se.labels) { var mid = (a0 + a1) / 2, lr = ri ? (ro + ri) / 2 : ro * 0.65; s += txt(ox + lr * Math.cos(mid), oy + lr * Math.sin(mid) + 4, se.labels === 'pct' ? Math.round(part * 100) + '%' : fmtGeneral(v)); }
                    a0 = a1;
                });
            });
            return s;
        }
        if (ch.groups[0].type === 'surface') {      // nhìn từ trên xuống: ngang = nhóm, dọc = dãy, màu = khoảng giá trị
            var rowsS = ch.groups[0].series, flat = [];
            rowsS.forEach(function (se) { se.vals.forEach(function (v) { if (v !== null) flat.push(v); }); });
            var zs = niceScale(Math.min.apply(null, flat.concat(0)), Math.max.apply(null, flat.concat(1)), null), nb = Math.max(1, zs.ticks.length - 1);
            var gx = x0 + 60, gy = y0, gw = (x1 - gx - 80) / Math.max(1, cats.length), gh = (y1 - gy - 20) / Math.max(1, rowsS.length);
            var band = function (k) { return ch.colors[k % 6]; };
            rowsS.forEach(function (se, j) {
                var y = y1 - 20 - gh * (j + 1);
                s += txt(gx - 6, y + gh / 2 + 4, se.name, 'end');
                cats.forEach(function (_, i) {
                    var v = se.vals[i]; if (v === null || v === undefined) return;
                    var k = Math.min(nb - 1, Math.max(0, Math.floor((v - zs.min) / (zs.max - zs.min) * nb)));
                    s += rect(gx + gw * i, y, gw, gh, band(k)) + inText(gx + gw * (i + 0.5), y + gh / 2 + 4, fmtGeneral(v), '#fff');
                });
            });
            cats.forEach(function (c, i) { s += txt(gx + gw * (i + 0.5), y1 - 4, c); });
            for (var k = 0; k < nb; k++) s += rect(x1 - 70, gy + k * 16, 10, 10, band(k)) + txt(x1 - 56, gy + k * 16 + 9, fmtGeneral(zs.ticks[k]) + '–' + fmtGeneral(zs.ticks[k + 1]), 'start', 10);
            return s;
        }
        if (ch.groups[0].type === 'radar') {
            var nr = cats.length || 1, all = [];
            ch.groups[0].series.forEach(function (se) { se.vals.forEach(function (v) { if (v !== null) all.push(v); }); });
            var rs = niceScale(Math.min.apply(null, all.concat(0)), Math.max.apply(null, all.concat(1)), ch.axes[ch.groups[0].axIds[1]]);
            var rx = (x0 + x1) / 2, ry = (y0 + y1) / 2, RR = Math.max(5, Math.min(x1 - x0, y1 - y0) / 2 - 16);
            var at = function (i, v) { var a = -Math.PI / 2 + i * 2 * Math.PI / nr, d = RR * (Math.max(rs.min, Math.min(rs.max, v)) - rs.min) / (rs.max - rs.min); return [rx + d * Math.cos(a), ry + d * Math.sin(a), a]; };
            var poly = function (p) { return p.map(function (q) { return f1(q[0]) + ',' + f1(q[1]); }).join(' '); };
            rs.ticks.slice(1).forEach(function (v) { s += '<polygon points="' + poly(cats.map(function (_, i) { return at(i, v); })) + '" fill="none" stroke="#e0e0e0"/>'; });
            cats.forEach(function (c, i) { var e = at(i, rs.max), cos = Math.cos(e[2]); s += '<path d="M' + f1(rx) + ',' + f1(ry) + 'L' + f1(e[0]) + ',' + f1(e[1]) + '" stroke="#e0e0e0"/>' + txt(e[0] + cos * 8, e[1] + Math.sin(e[2]) * 10 + 4, c, Math.abs(cos) < 0.3 ? 'middle' : cos > 0 ? 'start' : 'end'); });
            rs.ticks.forEach(function (v) { s += txt(rx - 4, at(0, v)[1] + 4, fmtGeneral(v), 'end', 9); });
            ch.groups[0].series.forEach(function (se) {
                s += '<polygon points="' + poly(cats.map(function (_, i) { return at(i, se.vals[i] || 0); })) + '" fill="' + (ch.groups[0].filled ? se.color : 'none') + '" fill-opacity="0.45" stroke="' + se.color + '" stroke-width="2"/>';
            });
            return s;
        }
        var scatter = ch.groups[0].type === 'scatter' || ch.groups[0].type === 'bubble', horiz = ch.groups[0].type === 'bar' && ch.groups[0].horizontal, n = cats.length || 1;
        // mỗi cặp trục một thang đo (biểu đồ kết hợp: trục phụ bên phải)
        var scales = [], keys = [];
        ch.groups.forEach(function (g) {
            var key = g.axIds.join(','), k = keys.indexOf(key);
            if (k < 0) { k = keys.push(key) - 1; var ax = g.axIds.map(function (id) { return ch.axes[id]; }).filter(Boolean); scales.push({ lo: Infinity, hi: -Infinity, ax: ax[1] || null, xax: ax[0] || null, pct: g.grouping === 'percentStacked' }); }
            g.scale = scales[k]; g.secondary = k > 0;
            var stacked = /stacked/i.test(g.grouping), pos = [], neg = [];
            g.series.forEach(function (se) {
                se.vals.forEach(function (v, i) {
                    if (v === null) return;
                    if (stacked) { if (v >= 0) v = pos[i] = (pos[i] || 0) + v; else v = neg[i] = (neg[i] || 0) + v; }
                    g.scale.lo = Math.min(g.scale.lo, v); g.scale.hi = Math.max(g.scale.hi, v);
                });
            });
        });
        scales.forEach(function (sc) {
            if (sc.lo === Infinity) { sc.lo = 0; sc.hi = 1; }
            if (sc.pct) { sc.s = { min: sc.lo < 0 ? -1 : 0, max: 1, ticks: sc.lo < 0 ? [-1, -0.5, 0, 0.5, 1] : [0, 0.2, 0.4, 0.6, 0.8, 1] }; return; }
            var free = scatter || ch.groups.some(function (g) { return g.type === 'stock' && g.scale === sc; });
            sc.s = niceScale(free ? sc.lo : Math.min(0, sc.lo), free ? sc.hi : Math.max(0, sc.hi), sc.ax);
        });
        function label(sc, v) { return sc.pct ? Math.round(v * 100) + '%' : formatNumber(v, (sc.ax && sc.ax.fmt) || 'General'); }
        var lab = scales.map(function (sc) { return Math.max.apply(null, sc.s.ticks.map(function (v) { return label(sc, v).length; })) * 6.2 + 6; });
        var main = scales[0], xs = null;
        if (scatter) {
            var xv = []; ch.groups.forEach(function (g) { g.series.forEach(function (se) { se.x = se.vals.map(function (_, i) { var x = Number(se.cats[i]); return se.cats.length && !isNaN(x) ? x : i + 1; }); xv = xv.concat(se.x); }); });
            xs = niceScale(Math.min.apply(null, xv), Math.max.apply(null, xv), main.xax);
        }
        if (main.xax && main.xax.title) { s += txt((x0 + x1) / 2, y1 - 1, main.xax.title); y1 -= 16; }
        if (main.ax && main.ax.title) { s += txt(0, 0, main.ax.title, 'middle', 11, ' transform="translate(' + f1(x0 + 8) + ',' + f1((y0 + y1) / 2) + ') rotate(-90)"'); x0 += 16; }
        var catW = horiz ? Math.min(w * 0.3, Math.max.apply(null, cats.map(function (c) { return String(c).length; }).concat(1)) * 6.2 + 6) : 0;
        var L = x0 + (horiz ? catW : lab[0]), Rr = x1 - (scales.length > 1 ? lab[1] : 4), T = y0 + 4, B = y1 - 16;
        function pos(sc, v) { var f = (Math.max(sc.s.min, Math.min(sc.s.max, v)) - sc.s.min) / (sc.s.max - sc.s.min); return horiz ? L + f * (Rr - L) : B - f * (B - T); }
        scales.forEach(function (sc, k) {
            if (k > 1) return;
            sc.s.ticks.forEach(function (v) {
                var p = pos(sc, v);
                if (horiz) s += '<path d="M' + f1(p) + ',' + f1(T) + 'V' + f1(B) + '" stroke="#e5e5e5"/>' + txt(p, B + 13, label(sc, v));
                else s += (k ? '' : '<path d="M' + f1(L) + ',' + f1(p) + 'H' + f1(Rr) + '" stroke="#e5e5e5"/>') + txt(k ? Rr + 4 : L - 4, p + 4, label(sc, v), k ? 'start' : 'end');
            });
        });
        var slot = (horiz ? B - T : Rr - L) / n;
        if (xs) xs.ticks.forEach(function (v) { s += txt(L + (v - xs.min) / (xs.max - xs.min) * (Rr - L), B + 13, fmtGeneral(v)); });
        else {
            var every = Math.max(1, Math.ceil((horiz ? 14 : 44) / slot));
            cats.forEach(function (c, i) { if (i % every) return; if (horiz) s += txt(L - 4, B - slot * (i + 0.5) + 4, c, 'end'); else s += txt(L + slot * (i + 0.5), B + 13, String(c).slice(0, Math.max(3, Math.floor(slot * every / 6)))); });
        }
        ch.groups.forEach(function (g) {
            var sc = g.scale, stacked = /stacked/i.test(g.grouping), pos0 = [], neg0 = [], totals = [];
            if (sc.pct) g.series.forEach(function (se) { se.vals.forEach(function (v, i) { totals[i] = (totals[i] || 0) + Math.abs(v || 0); }); });
            if (g.type === 'stock') {      // 3 dãy: cao-thấp-đóng; 4 dãy: mở-cao-thấp-đóng
                var ohlc = g.series.length >= 4, hiS = g.series[ohlc ? 1 : 0], loS = g.series[ohlc ? 2 : 1], closeS = g.series[ohlc ? 3 : 2];
                cats.forEach(function (_, i) {
                    if (!hiS || !loS || hiS.vals[i] === null || loS.vals[i] === null) return;
                    var xx = L + slot * (i + 0.5), half = Math.min(8, slot * 0.25);
                    s += '<path d="M' + f1(xx) + ',' + f1(pos(sc, hiS.vals[i])) + 'V' + f1(pos(sc, loS.vals[i])) + '" stroke="#404040"/>';
                    if (ohlc) { var o = g.series[0].vals[i], c = closeS.vals[i]; s += '<rect x="' + f1(xx - half) + '" y="' + f1(pos(sc, Math.max(o, c))) + '" width="' + f1(half * 2) + '" height="' + f1(Math.max(1, Math.abs(pos(sc, o) - pos(sc, c)))) + '" fill="' + (c >= o ? '#fff' : '#404040') + '" stroke="#404040"/>'; }
                    else if (closeS) s += '<path d="M' + f1(xx) + ',' + f1(pos(sc, closeS.vals[i])) + 'h' + f1(half) + '" stroke="#404040" stroke-width="2"/>';
                });
                return;
            }
            var biggest = 0;
            g.series.forEach(function (se) { (se.sizes || []).forEach(function (z) { biggest = Math.max(biggest, Math.abs(z) || 0); }); });
            g.series.forEach(function (se, k) {
                var pts = se.vals.map(function (v, i) {
                    if (v === null) return null;
                    var val = sc.pct ? (totals[i] ? v / totals[i] : 0) : v, from = 0, to = val;
                    if (stacked) { var acc = val >= 0 ? pos0 : neg0; from = acc[i] || 0; to = from + val; acc[i] = to; }
                    var cx = xs ? L + (se.x[i] - xs.min) / (xs.max - xs.min) * (Rr - L) : L + slot * (i + 0.5);
                    return { i: i, v: v, x: cx, y: pos(sc, to), a: pos(sc, from), b: pos(sc, to) };
                });
                if (g.type === 'bar') {
                    var bw = slot * 0.7 / (stacked ? 1 : g.series.length);
                    pts.forEach(function (p) {
                        if (!p) return;
                        var off = slot * 0.15 + (stacked ? 0 : bw * k), col = se.points[p.i] || se.color;
                        if (horiz) { var yy = B - slot * p.i - off - bw; s += rect(Math.min(p.a, p.b), yy, Math.abs(p.b - p.a), bw, col); if (se.labels) s += txt(Math.max(p.a, p.b) + 3, yy + bw / 2 + 4, fmtGeneral(p.v), 'start'); }
                        else { var xx = L + slot * p.i + off; s += rect(xx, Math.min(p.a, p.b), bw, Math.abs(p.b - p.a), col); if (se.labels) s += txt(xx + bw / 2, Math.min(p.a, p.b) - 3, fmtGeneral(p.v)); }
                    });
                    return;
                }
                var good = pts.filter(Boolean); if (!good.length) return;
                if (g.type === 'bubble') {      // diện tích bong bóng tỉ lệ với giá trị
                    good.forEach(function (p) { var r = biggest ? Math.sqrt(Math.abs(se.sizes[p.i] || 0) / biggest) * Math.min(Rr - L, B - T) / 8 : 4; s += '<circle cx="' + f1(p.x) + '" cy="' + f1(p.y) + '" r="' + f1(r) + '" fill="' + se.color + '" fill-opacity="0.75"/>'; });
                    return;
                }
                var path = good.map(function (p, j) { return (j ? 'L' : 'M') + f1(p.x) + ',' + f1(p.y); }).join(' ');
                if (g.type === 'area') s += '<path d="' + path + ' ' + good.slice().reverse().map(function (p) { return 'L' + f1(p.x) + ',' + f1(p.a); }).join(' ') + ' Z" fill="' + se.color + '" fill-opacity="0.75"/>';
                else {
                    if (!se.noLine) s += '<path d="' + path + '" fill="none" stroke="' + se.color + '" stroke-width="2"/>';
                    if (scatter || se.noLine) good.forEach(function (p) { s += '<circle cx="' + f1(p.x) + '" cy="' + f1(p.y) + '" r="3" fill="' + se.color + '"/>'; });
                }
                if (se.labels) good.forEach(function (p) { s += txt(p.x, p.y - 6, fmtGeneral(p.v)); });
            });
        });
        return s + '<path d="M' + f1(L) + ',' + f1(horiz ? T : pos(main, Math.max(main.s.min, 0))) + (horiz ? 'V' + f1(B) : 'H' + f1(Rr)) + '" stroke="#a6a6a6" fill="none"/>';
    }

    async function loadDrawing(z, sheetPath, rid, theme, resolve) {
        var sDir = sheetPath.indexOf('/') >= 0 ? sheetPath.slice(0, sheetPath.lastIndexOf('/') + 1) : '', sRels = parseRels(await z.text(sDir + '_rels/' + sheetPath.split('/').pop() + '.rels'));
        var rel = sRels[rid]; if (!rel) return null;
        var dPath = resolvePath(sDir, rel.target), dText = await z.text(dPath); if (!dText) return null;
        var dDir = dPath.slice(0, dPath.lastIndexOf('/') + 1), dRels = parseRels(await z.text(dDir + '_rels/' + dPath.split('/').pop() + '.rels'));
        var root = parseXml(dText).documentElement, items = [], maxRow = 0, maxCol = 0, hasChart = false, badPics = 0;
        function pt(el) { return el ? { col: +(kid(el, 'col') || { textContent: 0 }).textContent, co: +(kid(el, 'colOff') || { textContent: 0 }).textContent, row: +(kid(el, 'row') || { textContent: 0 }).textContent, ro: +(kid(el, 'rowOff') || { textContent: 0 }).textContent } : null; }
        for (var a = root.firstChild; a; a = a.nextSibling) {
            if (a.nodeType !== 1 || !/Anchor$/.test(a.localName)) continue;
            var content = null;
            for (var n = a.firstChild; n; n = n.nextSibling) { var u = n.nodeType === 1 ? unwrapMc(n) : null; if (u && SHAPE_TAGS[u.localName]) { content = u; break; } }
            if (!content) continue;
            var sh = parseShape(content, theme, dRels, dDir); if (!sh || sh.hidden) continue;
            var ext = kid(a, 'ext'), pos = kid(a, 'pos');
            var anc = { type: a.localName, from: pt(kid(a, 'from')), to: pt(kid(a, 'to')), cx: ext ? +ext.getAttribute('cx') || 0 : 0, cy: ext ? +ext.getAttribute('cy') || 0 : 0, px: pos ? +pos.getAttribute('x') || 0 : 0, py: pos ? +pos.getAttribute('y') || 0 : 0 };
            sh.anchor = anc; items.push(sh);
            if (anc.from) { maxRow = Math.max(maxRow, anc.from.row + 1); maxCol = Math.max(maxCol, anc.from.col + 1); }
            if (anc.to) { maxRow = Math.max(maxRow, anc.to.row + 1); maxCol = Math.max(maxCol, anc.to.col + 1); }
        }
        async function fill(list) {
            for (var i = 0; i < list.length; i++) {
                var s = list[i];
                if (s.chart) {
                    try {
                        var crel = s.chartRid && s.rels && s.rels[s.chartRid], ctext = crel && await z.text(resolvePath(dDir, crel.target));
                        s.chartData = ctext ? await parseChart(ctext, theme, resolve) : null;
                    } catch (_) { s.chartData = null; }
                    if (!s.chartData) hasChart = true;      // loại chưa vẽ được → giữ ô ghi chú
                }
                if (s.img) { try { s.img.data = await z.read(s.img.path); } catch (_) { s.img.data = null; } if (!s.img.data || !s.img.mime) { badPics++; s.img.data = null; } }
                if (s.children.length) await fill(s.children);
            }
        }
        await fill(items);
        return { items: items, maxRow: maxRow, maxCol: maxCol, hasChart: hasChart, badPics: badPics };
    }

    // ---- bố trí + vẽ SVG
    function layoutItems(items, geo) {         // → danh sách phẳng [{ sh, x, y, w, h }] (px, gốc = góc trên-trái ô A1)
        var out = [];
        function box(sh) {
            var a = sh.anchor, E = 9525;
            if (a.type === 'twoCellAnchor' && a.from && a.to) { var x1 = geo.colX(a.from.col) + a.from.co / E, y1 = geo.rowY(a.from.row) + a.from.ro / E, x2 = geo.colX(a.to.col) + a.to.co / E, y2 = geo.rowY(a.to.row) + a.to.ro / E; return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }; }
            if (a.type === 'oneCellAnchor' && a.from) return { x: geo.colX(a.from.col) + a.from.co / E, y: geo.rowY(a.from.row) + a.from.ro / E, w: a.cx / E, h: a.cy / E };
            if (a.type === 'absoluteAnchor') return { x: a.px / E, y: a.py / E, w: a.cx / E, h: a.cy / E };
            return { x: sh.xf ? sh.xf.x / E : 0, y: sh.xf ? sh.xf.y / E : 0, w: sh.xf ? sh.xf.cx / E : 0, h: sh.xf ? sh.xf.cy / E : 0 };
        }
        function walk(sh, b, parent) {
            if (sh.kind === 'grpSp') {
                var x = sh.xf || {}, sx = x.chcx ? b.w / (x.chcx / 9525) : 1, sy = x.chcy ? b.h / (x.chcy / 9525) : 1;
                sh.children.forEach(function (c) {
                    if (!c.xf) return;
                    walk(c, { x: b.x + (c.xf.x - (x.chx || 0)) / 9525 * sx, y: b.y + (c.xf.y - (x.chy || 0)) / 9525 * sy, w: c.xf.cx / 9525 * sx, h: c.xf.cy / 9525 * sy }, sh);
                });
                return;
            }
            out.push({ sh: sh, x: b.x, y: b.y, w: b.w, h: b.h });
        }
        items.forEach(function (sh) { walk(sh, box(sh), null); });
        return out;
    }
    var SVGNS = 'http://www.w3.org/2000/svg';
    function f1(n) { return Math.round(n * 100) / 100; }
    function drawingSvg(laid, imgUrl, measure, defFont) {
        var defs = {}, body = '', maxX = 0, maxY = 0, uid = 'xd' + (++UID);
        function marker(end, color, lw, which) {
            var id = uid + 'm' + which + end.type + color.replace('#', '') + end.w;
            if (defs[id]) return id;
            var size = Math.max(8, lw * 3.5) * (end.w === 'sm' ? 0.7 : end.w === 'lg' ? 1.5 : 1), shape, ref = 10;
            if (end.type === 'arrow') shape = '<path d="M1,1 L10,5 L1,9" fill="none" stroke="' + color + '" stroke-width="1.4" stroke-linejoin="round"/>';
            else if (end.type === 'stealth') shape = '<path d="M0,0 L10,5 L0,10 L3,5 z" fill="' + color + '"/>';
            else if (end.type === 'diamond') { shape = '<path d="M0,5 L5,0 L10,5 L5,10 z" fill="' + color + '"/>'; ref = 5; }
            else if (end.type === 'oval') { shape = '<circle cx="5" cy="5" r="4.5" fill="' + color + '"/>'; ref = 5; }
            else shape = '<path d="M0,0 L10,5 L0,10 z" fill="' + color + '"/>';
            defs[id] = '<marker id="' + id + '" viewBox="0 0 10 10" refX="' + ref + '" refY="5" markerUnits="userSpaceOnUse" markerWidth="' + f1(size) + '" markerHeight="' + f1(size) + '" orient="auto-start-reverse" overflow="visible">' + shape + '</marker>';
            return id;
        }
        function strokeAttrs(ln) {
            if (!ln) return ' stroke="none"';
            var d = { dash: '4 3', sysDash: '3 1', dot: '1 2', sysDot: '1 1', lgDash: '8 3', dashDot: '4 3 1 3', lgDashDot: '8 3 1 3', lgDashDotDot: '8 3 1 3 1 3', sysDashDot: '3 1 1 1', sysDashDotDot: '3 1 1 1 1 1' }[ln.dash];
            return ' stroke="' + ln.c + '" stroke-width="' + f1(ln.w) + '"' + (ln.a < 1 ? ' stroke-opacity="' + ln.a + '"' : '') + (d ? ' stroke-dasharray="' + d.split(' ').map(function (v) { return f1(v * Math.max(1, ln.w)); }).join(' ') + '"' : '');
        }
        function textSvg(sh, w, h, inset) {
            var t = sh.text; if (!t) return '';
            var L = t.l + inset.x, R = t.r + inset.x, T = t.t + inset.y, B = t.b + inset.y, avail = Math.max(10, w - L - R), lines = [], total = 0;
            t.paras.forEach(function (p) {
                var toks = [];
                p.runs.forEach(function (r) {
                    if (r.br) { toks.push({ br: true }); return; }
                    String(r.t).split(/(\s+)/).forEach(function (piece) { if (piece !== '') toks.push({ t: piece, r: r }); });
                });
                var cur = { toks: [], w: 0, sz: 0 }, plines = [cur];
                function fontOf(r) { var sz = (r.sz || p.endSz || 11); return { sz: sz, css: (r.i ? 'italic ' : '') + (r.b ? 'bold ' : '') + f1(sz * 96 / 72) + 'px ' + (r.f ? '"' + r.f.replace(/"/g, '') + '",' : '') + '"' + defFont + '",Arial,sans-serif' }; }
                toks.forEach(function (k) {
                    if (k.br) { cur = { toks: [], w: 0, sz: cur.sz }; plines.push(cur); return; }
                    var fo = fontOf(k.r), wd = measure(k.t, fo.css), ws = /^\s+$/.test(k.t);
                    if (t.wrap && !ws && cur.w + wd > avail && cur.toks.length) { cur = { toks: [], w: 0, sz: 0 }; plines.push(cur); }
                    if (ws && !cur.toks.length && plines.length > 1 && t.wrap) return;
                    cur.toks.push({ t: k.t, r: k.r, css: fo.css, sz: fo.sz }); cur.w += wd; cur.sz = Math.max(cur.sz, fo.sz);
                });
                plines.forEach(function (ln) { ln.px = (ln.sz || p.endSz || 11) * 96 / 72; ln.algn = p.algn; lines.push(ln); total += ln.px * 1.22; });
            });
            var y0 = t.anchor === 'ctr' ? (h - total) / 2 : t.anchor === 'b' ? h - B - total : T, s = '', y = y0;
            lines.forEach(function (ln) {
                var lh = ln.px * 1.22, base = y + ln.px * 1.0, x, anchor;
                if (ln.algn === 'ctr') { x = L + avail / 2; anchor = 'middle'; } else if (ln.algn === 'r') { x = w - R; anchor = 'end'; } else { x = L; anchor = 'start'; }
                if (ln.toks.length) {
                    s += '<text x="' + f1(x) + '" y="' + f1(base) + '" text-anchor="' + anchor + '" xml:space="preserve">';
                    ln.toks.forEach(function (k) {
                        var fam = k.css.replace(/^(italic )?(bold )?[\d.]+px /, '');
                        s += '<tspan font-size="' + f1(k.sz * 96 / 72 * (k.r.pos ? 0.72 : 1)) + '"' + (k.r.pos ? ' baseline-shift="' + (k.r.pos === 'sub' ? 'sub' : 'super') + '"' : '') + (k.r.b ? ' font-weight="bold"' : '') + (k.r.i ? ' font-style="italic"' : '') + (k.r.u ? ' text-decoration="underline"' : '') + ' font-family="' + esc(fam) + '" fill="' + (k.r.c || '#000') + '">' + esc(k.t) + '</tspan>';
                    });
                    s += '</text>';
                }
                y += lh;
            });
            return s;
        }
        laid.forEach(function (it) {
            var sh = it.sh, x = it.x, y = it.y, w = it.w, h = it.h, xf = sh.xf || {}, rot = xf.rot || 0, g = '', geom = sh.geom;
            maxX = Math.max(maxX, x + w); maxY = Math.max(maxY, y + h);
            var cx = x + w / 2, cy = y + h / 2, uw = w, uh = h;
            if (rot) { var q = ((Math.round(rot / 90) % 4) + 4) % 4; if (Math.abs(rot - Math.round(rot / 90) * 90) < 1 && q % 2 === 1) { uw = h; uh = w; } }
            var tf = 'translate(' + f1(cx - uw / 2) + ',' + f1(cy - uh / 2) + ')' + (rot ? ' rotate(' + f1(rot) + ',' + f1(uw / 2) + ',' + f1(uh / 2) + ')' : '');
            w = uw; h = uh;
            if (sh.kind === 'graphicFrame' && sh.chartData) {
                g = chartSvg(sh.chartData, w, h);
            } else if (sh.kind === 'graphicFrame') {
                g = '<rect x="0" y="0" width="' + f1(w) + '" height="' + f1(h) + '" fill="#f8f9fa" stroke="#9aa0a6" stroke-dasharray="4 3"/><text x="' + f1(w / 2) + '" y="' + f1(h / 2) + '" text-anchor="middle" font-size="12" fill="#5f6368">' + (sh.chart ? 'Biểu đồ — bấm Tải để xem đầy đủ bằng Excel' : 'Đối tượng nhúng') + '</text>';
            } else if (sh.kind === 'pic') {
                var im = sh.img;
                if (im && im.data && imgUrl(im)) {
                    var cr = im.crop || { l: 0, t: 0, r: 0, b: 0 }, fw = w / Math.max(0.01, 1 - cr.l - cr.r), fh = h / Math.max(0.01, 1 - cr.t - cr.b);
                    g = '<svg x="0" y="0" width="' + f1(w) + '" height="' + f1(h) + '" overflow="hidden"><image href="' + imgUrl(im) + '" x="' + f1(-cr.l * fw) + '" y="' + f1(-cr.t * fh) + '" width="' + f1(fw) + '" height="' + f1(fh) + '" preserveAspectRatio="none"/></svg>';
                    if (sh.line) g += '<rect x="0" y="0" width="' + f1(w) + '" height="' + f1(h) + '" fill="none"' + strokeAttrs(sh.line) + '/>';
                } else g = '<rect x="0" y="0" width="' + f1(w) + '" height="' + f1(h) + '" fill="#f1f3f4" stroke="#9aa0a6" stroke-dasharray="4 3"/><text x="' + f1(w / 2) + '" y="' + f1(h / 2) + '" text-anchor="middle" font-size="12" fill="#5f6368">Ảnh định dạng chưa xem được trên web (EMF/WMF…)</text>';
            } else {
                var fill = sh.fill ? ' fill="' + sh.fill.c + '"' + (sh.fill.a < 1 ? ' fill-opacity="' + sh.fill.a + '"' : '') : ' fill="none"', st = strokeAttrs(sh.line), inset = { x: 0, y: 0 };
                var isLine = sh.kind === 'cxnSp' || /^(line|straightConnector1)$/.test(geom), isBent = /^bentConnector/.test(geom), isCurve = /^curvedConnector/.test(geom);
                if (isLine || isBent || isCurve) {
                    var x1 = xf.flipH ? w : 0, x2 = xf.flipH ? 0 : w, y1 = xf.flipV ? h : 0, y2 = xf.flipV ? 0 : h, mk = '';
                    if (sh.line && sh.line.head) mk += ' marker-start="url(#' + marker(sh.line.head, sh.line.c, sh.line.w, 'h') + ')"';
                    if (sh.line && sh.line.tail) mk += ' marker-end="url(#' + marker(sh.line.tail, sh.line.c, sh.line.w, 't') + ')"';
                    if (isBent) { var ad = (sh.adj !== undefined ? sh.adj : 50000) / 100000, xm = x1 + (x2 - x1) * ad; g = '<path d="M' + f1(x1) + ',' + f1(y1) + ' L' + f1(xm) + ',' + f1(y1) + ' L' + f1(xm) + ',' + f1(y2) + ' L' + f1(x2) + ',' + f1(y2) + '" fill="none"' + st + mk + '/>'; }
                    else if (isCurve) g = '<path d="M' + f1(x1) + ',' + f1(y1) + ' C' + f1((x1 + x2) / 2) + ',' + f1(y1) + ' ' + f1((x1 + x2) / 2) + ',' + f1(y2) + ' ' + f1(x2) + ',' + f1(y2) + '" fill="none"' + st + mk + '/>';
                    else g = '<line x1="' + f1(x1) + '" y1="' + f1(y1) + '" x2="' + f1(x2) + '" y2="' + f1(y2) + '"' + st + mk + ' stroke-linecap="round"/>';
                } else if (geom === 'ellipse') {
                    g = '<ellipse cx="' + f1(w / 2) + '" cy="' + f1(h / 2) + '" rx="' + f1(w / 2) + '" ry="' + f1(h / 2) + '"' + fill + st + '/>'; inset = { x: w * 0.1464, y: h * 0.1464 };
                } else if (geom === 'roundRect') {
                    var rr = Math.min(w, h) * ((sh.adj !== undefined ? sh.adj : 16667) / 100000);
                    g = '<rect x="0" y="0" width="' + f1(w) + '" height="' + f1(h) + '" rx="' + f1(rr) + '"' + fill + st + '/>';
                } else if (geom === 'triangle') g = '<path d="M' + f1(w / 2) + ',0 L' + f1(w) + ',' + f1(h) + ' L0,' + f1(h) + ' z"' + fill + st + '/>';
                else if (geom === 'diamond') g = '<path d="M' + f1(w / 2) + ',0 L' + f1(w) + ',' + f1(h / 2) + ' L' + f1(w / 2) + ',' + f1(h) + ' L0,' + f1(h / 2) + ' z"' + fill + st + '/>';
                else if (geom === 'rightArrow') g = '<path d="M0,' + f1(h * 0.25) + ' L' + f1(w * 0.6) + ',' + f1(h * 0.25) + ' L' + f1(w * 0.6) + ',0 L' + f1(w) + ',' + f1(h / 2) + ' L' + f1(w * 0.6) + ',' + f1(h) + ' L' + f1(w * 0.6) + ',' + f1(h * 0.75) + ' L0,' + f1(h * 0.75) + ' z"' + fill + st + '/>';
                else g = '<rect x="0" y="0" width="' + f1(w) + '" height="' + f1(h) + '"' + fill + st + '/>';
                if (sh.shadow && sh.fill) g = '<g filter="url(#' + uid + 'sh)">' + g + '</g>';
                g += textSvg(sh, w, h, inset);
            }
            body += '<g transform="' + tf + '">' + g + '</g>';
        });
        var dstr = Object.keys(defs).map(function (k) { return defs[k]; }).join('');
        dstr += '<filter id="' + uid + 'sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.5" stdDeviation="2" flood-color="#000" flood-opacity="0.45"/></filter>';
        return { svg: '<svg class="xv-draw" xmlns="' + SVGNS + '" width="' + Math.ceil(maxX + 2) + '" height="' + Math.ceil(maxY + 2) + '" style="font-family:\'' + defFont.replace(/['"]/g, '') + '\',Arial,sans-serif"><defs>' + dstr + '</defs>' + body + '</svg>', w: maxX, h: maxY };
    }

    // ================================================================ GIAO DIỆN
    var CSS_DONE = false, UID = 0;
    function injectCss() {
        if (CSS_DONE || typeof document === 'undefined') return; CSS_DONE = true;
        var st = document.createElement('style'); st.id = 'xv-css';
        st.textContent = [
            '.xv{display:flex;flex-direction:column;background:#fff;border:1px solid #dadce0;border-radius:8px;overflow:hidden;text-align:left;font:13px/1.3 Arial,"Helvetica Neue",sans-serif;color:#202124;outline:none}',
            '.xv-bar{display:flex;align-items:center;gap:0;border-bottom:1px solid #dadce0;background:#fff;height:28px;flex:none}',
            '.xv-name{width:76px;flex:none;padding:0 8px;font-size:12px;color:#202124;border-right:1px solid #dadce0;height:100%;display:flex;align-items:center}',
            '.xv-fx{flex:none;padding:0 10px;color:#80868b;font:italic 13px Georgia,serif;border-right:1px solid #dadce0;height:100%;display:flex;align-items:center}',
            '.xv-formula{flex:1;min-width:0;padding:0 10px;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.xv-scroll{flex:1;min-height:120px;overflow:auto;position:relative;background:#fff}',
            '.xv-t{border-collapse:separate;border-spacing:0;table-layout:fixed;font-size:10pt}',
            '.xv-t th{position:sticky;top:0;z-index:3;background:#f8f9fa;color:#5f6368;font-weight:400;font-size:11px;text-align:center;height:21px;padding:0;border-right:1px solid #c0c0c0;border-bottom:1px solid #c0c0c0;user-select:none;overflow:hidden}',
            '.xv-t th.xv-rh{position:sticky;left:0;top:auto;z-index:2;width:46px;min-width:46px;height:auto;border-bottom:1px solid #c0c0c0}',
            '.xv-t th.xv-corner{left:0;z-index:4;width:46px}',
            '.xv-t th.xv-hl{background:#d3e3fd;color:#041e49}',
            '.xv-t td{padding:0 3px;border-right:1px solid #e2e3e3;border-bottom:1px solid #e2e3e3;white-space:nowrap;overflow:hidden;vertical-align:bottom;background:#fff;scroll-margin:26px 0 0 50px}',
            '.xv-t td.xv-n{text-align:right}.xv-t td.xv-c{text-align:center}',
            '.xv-t td.xv-sel{outline:2px solid #1a73e8;outline-offset:-2px;position:relative;z-index:1}',
            '.xv-draw{position:absolute;left:0;top:0;z-index:1;pointer-events:none;overflow:visible}',
            '.xv-zoom{position:relative;width:max-content}',
            '.xv-zb{margin-left:auto;flex:none;align-self:center;display:flex;gap:2px;padding:0 6px}',
            '.xv-zb button{border:1px solid #dadce0;background:#fff;border-radius:6px;min-width:28px;height:24px;font:13px Arial,sans-serif;color:#3c4043;cursor:pointer;padding:0 6px}',
            '.xv-zb button:hover{background:#eceff1}',
            '.xv-more{display:block;margin:10px auto;padding:7px 14px;border:1px solid #dadce0;border-radius:16px;background:#fff;color:#1a73e8;font:13px Arial,sans-serif;cursor:pointer}',
            '.xv-tabs{display:flex;align-items:stretch;gap:2px;border-top:1px solid #dadce0;background:#f8f9fa;flex:none;min-height:34px;overflow-x:auto}',
            '.xv-tab{flex:none;border:0;background:transparent;padding:0 16px;font:500 13px Arial,sans-serif;color:#5f6368;cursor:pointer;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-bottom:3px solid transparent}',
            '.xv-tab:hover{background:#eceff1}',
            '.xv-tab.on{background:#e6f4ea;color:#137333;border-bottom-color:#188038}',
            '.xv-info{flex:none;align-self:center;padding:0 12px;font-size:11px;color:#80868b;white-space:nowrap}',
            '.xv-note{padding:6px 12px;background:#fef7e0;border-top:1px solid #f9e8a8;color:#7a5b00;font-size:12px;flex:none}'
        ].join('\n');
        document.head.appendChild(st);
    }
    function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

    async function render(host, buf, opts) {
        opts = opts || {};
        injectCss();
        var book = await load(buf), uid = 'xv' + (++UID), styles = book.styles, ruleEl = document.createElement('style'), classes = {}, ruleText = '';
        host.innerHTML = '';
        var rootEl = document.createElement('div'); rootEl.className = 'xv'; rootEl.tabIndex = 0; rootEl.style.height = opts.height || 'calc(100vh - 210px)';
        rootEl.innerHTML = '<div class="xv-bar"><div class="xv-name">A1</div><div class="xv-fx">fx</div><div class="xv-formula"></div></div><div class="xv-scroll"></div><div class="xv-note" hidden></div><div class="xv-tabs"></div>';
        host.appendChild(rootEl); host.appendChild(ruleEl);
        var elName = rootEl.querySelector('.xv-name'), elFormula = rootEl.querySelector('.xv-formula'), elScroll = rootEl.querySelector('.xv-scroll'), elNote = rootEl.querySelector('.xv-note'), elTabs = rootEl.querySelector('.xv-tabs');
        var cv = document.createElement('canvas').getContext('2d'), cur = { zoom: 100, urls: [], idx: -1, sheet: null, shown: 0, last: 0, colPx: [], hidCol: [], maxC: 0, merges: null, covered: null, sel: null, tbody: null };

        function fontCss(xf) {
            var f = styles.fonts[xf.fontId] || styles.fonts[0] || { sz: 11, name: 'Calibri' };
            return (f.i ? 'italic ' : '') + (f.b ? 'bold ' : '') + Math.round((f.sz || 11) * 96 / 72 * 10) / 10 + 'px ' + (f.name ? '"' + f.name + '",' : '') + 'Arial,sans-serif';
        }
        function xfClass(s) {
            if (classes[s] !== undefined) return classes[s];
            var xf = styles.xfs[s] || styles.xfs[0], f = styles.fonts[xf.fontId] || {}, fl = styles.fills[xf.fillId] || {}, b = styles.borders[xf.borderId] || {}, css = '', base = styles.fonts[0] || {};
            if (f.b) css += 'font-weight:700;'; if (f.i) css += 'font-style:italic;';
            if (f.u || f.strike) css += 'text-decoration:' + (f.u ? 'underline ' : '') + (f.strike ? 'line-through' : '') + ';';
            if (f.sz && f.sz !== base.sz) css += 'font-size:' + f.sz + 'pt;';
            if (f.name && f.name !== base.name) css += 'font-family:"' + f.name.replace(/"/g, '') + '",Arial,sans-serif;';
            if (f.color) css += 'color:' + f.color + ';';
            if (fl.bg) css += 'background:' + fl.bg + ';';
            [['l', 'left'], ['r', 'right'], ['t', 'top'], ['b', 'bottom']].forEach(function (d) { if (b[d[0]]) css += 'border-' + d[1] + ':' + (BORDER_CSS[b[d[0]].style] || '1px solid') + ' ' + b[d[0]].color + ';'; });
            if (xf.h && xf.h !== 'general') css += 'text-align:' + (xf.h === 'centerContinuous' ? 'center' : xf.h === 'fill' || xf.h === 'distributed' ? 'left' : xf.h) + ';';
            if (xf.v) css += 'vertical-align:' + (xf.v === 'center' ? 'middle' : xf.v === 'justify' ? 'top' : xf.v) + ';';
            if (xf.wrap) css += 'white-space:pre-wrap;word-break:break-word;';
            if (xf.indent) css += 'padding-' + (xf.h === 'right' ? 'right' : 'left') + ':' + (3 + xf.indent * 9) + 'px;';
            var cls = '';      // quy tắc 'td.lớp' có độ ưu tiên cao hơn font mặc định của bảng → cỡ chữ / phông riêng từng ô mới có tác dụng
            if (css) { cls = uid + 's' + s; ruleText += '.' + uid + ' .xv-t td.' + cls + '{' + css + '}\n'; ruleEl.textContent = ruleText; }
            classes[s] = cls; return cls;
        }
        var defFont = (styles.fonts[0] && styles.fonts[0].name) || 'Calibri', defSz = (styles.fonts[0] && styles.fonts[0].sz) || 11;
        rootEl.classList.add(uid);
        ruleText += '.' + uid + ' .xv-t td,.' + uid + ' .xv-t{font-family:"' + defFont.replace(/"/g, '') + '",Arial,sans-serif;font-size:' + defSz + 'pt}\n'; ruleEl.textContent = ruleText;

        function colWidth(c) { var d = cur.sheet.cols[c]; return d && d.px != null ? d.px : cur.sheet.defColPx; }
        function colHidden(c) { var d = cur.sheet.cols[c]; return !!(d && d.hidden); }
        function visSpan(c1, c2) { var n = 0; for (var c = c1; c <= c2; c++) if (!colHidden(c)) n++; return n || 1; }

        // chiều cao dòng: dòng có "ht" thì theo đó; không có thì tự giãn theo cỡ chữ lớn nhất trong dòng như Excel (11pt → 15pt, 14pt → 18pt, 16pt → 21pt)
        function rowH(r) {
            var sh = cur.sheet; if (sh.rowPx[r]) return sh.rowPx[r];
            var row = sh.rows[r], m = 0, h = sh.defRowPx;
            if (row) row.forEach(function (cell) { if (cell && cell.k !== null) { var f = styles.fonts[(styles.xfs[cell.s] || styles.xfs[0]).fontId]; if (f && f.sz > m) m = f.sz; if (cell.maxSz > m) m = cell.maxSz; } });
            return m ? Math.max(h, Math.round(m * 1.3636 * 96 / 72 * 100) / 100) : h;
        }
        function richHtml(runs) {
            return runs.map(function (r) {
                var css = (r.c ? 'color:' + r.c + ';' : '') + (r.b ? 'font-weight:700;' : '') + (r.i ? 'font-style:italic;' : '') + ((r.u || r.strike) ? 'text-decoration:' + (r.u ? 'underline ' : '') + (r.strike ? 'line-through' : '') + ';' : '') + (r.sz ? 'font-size:' + r.sz + 'pt;' : '') + (r.f ? 'font-family:"' + r.f.replace(/"/g, '') + '",Arial,sans-serif;' : '');
                return css ? '<span style="' + css + '">' + esc(r.t) + '</span>' : esc(r.t);
            }).join('');
        }
        function richWidth(runs, xf) {
            var w = 0; runs.forEach(function (r) { var f = fontCss(xf); cv.font = (r.i ? 'italic ' : '') + (r.b ? 'bold ' : '') + (r.sz ? Math.round(r.sz * 96 / 72 * 10) / 10 + 'px ' : f.replace(/^(italic )?(bold )?/, '')) + (r.sz ? (r.f ? '"' + r.f + '",' : '') + 'Arial,sans-serif' : ''); w += cv.measureText(r.t).width; }); return w;
        }
        function chunkHtml(from, to) {
            var sh = cur.sheet, html = '', r, c;
            for (r = from; r <= to; r++) {
                if (sh.rowHidden[r]) continue;
                var row = sh.rows[r] || [], h = rowH(r), skipUntil = 0;
                html += '<tr' + (sh.rowCustom[r] ? ' style="height:' + h + 'px"' : ' style="height:' + h + 'px"') + '><th class="xv-rh" data-rh="' + r + '">' + r + '</th>';
                for (c = 1; c <= cur.maxC; c++) {
                    if (colHidden(c) || c < skipUntil) continue;
                    var key = r * 20000 + c;
                    if (cur.covered.has(key)) continue;
                    var cell = row[c], mg = cur.merges.get(key), cls = '', txt = '', xf = null;
                    if (cell) { xf = styles.xfs[cell.s] || styles.xfs[0]; cls = xfClass(cell.s); txt = book.display(cell); }
                    var attrs = '', span = 1;
                    if (mg) {
                        var cs = visSpan(c, mg.c2); attrs += (cs > 1 ? ' colspan="' + cs + '"' : '') + (mg.r2 > mg.r1 ? ' rowspan="' + (mg.r2 - mg.r1 + 1) + '"' : '');
                    } else if (cell && cell.k === 's' && txt && !(xf && xf.wrap) && (!xf || !xf.h || xf.h === 'general' || xf.h === 'left')) {          // chữ dài tràn sang các ô trống bên phải
                        var avail = colWidth(c), est = txt.length * 7 + 8;
                        if (est > avail) {
                            var need = (cell.rich ? richWidth(cell.rich, xf) : (cv.font = fontCss(xf), cv.measureText(txt).width)) + 8, c2 = c + 1;
                            while (avail < need && c2 <= cur.maxC) {
                                if (cur.covered.has(r * 20000 + c2) || cur.merges.has(r * 20000 + c2) || (row[c2] && row[c2].k !== null)) break;
                                if (!colHidden(c2)) { avail += colWidth(c2); span++; } c2++;
                            }
                            if (span > 1) { attrs += ' colspan="' + span + '"'; skipUntil = c2; }
                        }
                    }
                    var al = cls ? ' ' + cls : '';
                    if (cell && cell.k !== null && !(xf && xf.h && xf.h !== 'general')) al += cell.k === 'n' ? ' xv-n' : (cell.k === 'b' || cell.k === 'e') ? ' xv-c' : '';
                    var inner = cell && cell.rich && cell.k === 's' ? richHtml(cell.rich) : esc(txt), fc = book.color(cell);
                    if (fc) inner = '<span style="color:' + fc + '">' + inner + '</span>';
                    if (sh.condRules.length) {
                        var cf = book.condStyle(sh, r, c), st = cf.css + (cf.bg ? 'background:' + cf.bg + ';' : '');
                        if (st) attrs += ' style="' + esc(st) + '"';
                        if (cf.css.indexOf('color:') >= 0 && fc) inner = esc(txt);      // màu của quy tắc điều kiện thắng màu [Red]
                        if (cf.icon) inner = '<span style="float:left;color:' + cf.icon.color + '">' + cf.icon.glyph + '</span>' + (cf.icon.hide ? '' : inner);
                    }
                    html += '<td data-r="' + r + '" data-c="' + c + '"' + (al ? ' class="' + al.trim() + '"' : '') + attrs + '>' + inner + '</td>';
                }
                html += '</tr>';
            }
            return html;
        }
        function nextEnd(from, count) {         // không cắt giữa ô gộp nhiều dòng
            var end = Math.min(from + count - 1, cur.totalR);
            cur.sheet.merges.forEach(function (m) { if (m.r1 <= end && m.r2 > end && m.r1 >= from) end = Math.min(m.r2, cur.totalR); });
            return end;
        }
        function selectCell(td) {
            if (!td) return;
            if (cur.sel) { cur.sel.classList.remove('xv-sel'); }
            clearHl(); cur.sel = td; td.classList.add('xv-sel');
            var r = +td.dataset.r, c = +td.dataset.c, cell = (cur.sheet.rows[r] || [])[c];
            elName.textContent = colName(c) + r;
            var shown = '';
            if (cell) {
                if (cell.f) shown = '=' + cell.f;
                else if (cell.k === 'n') { var xf = styles.xfs[cell.s] || styles.xfs[0]; shown = isDateCode(numFmtCode(styles, xf)) ? book.display(cell) : fmtGeneral(cell.v); }
                else shown = cell.k === null ? '' : book.display({ k: cell.k, v: cell.v, s: 0 });
            }
            elFormula.textContent = shown; elFormula.title = shown;
            var hc = elScroll.querySelector('th[data-ch="' + c + '"]'), hr = elScroll.querySelector('th[data-rh="' + r + '"]');
            if (hc) hc.classList.add('xv-hl'); if (hr) hr.classList.add('xv-hl');
        }
        function clearHl() { Array.prototype.forEach.call(elScroll.querySelectorAll('th.xv-hl'), function (t) { t.classList.remove('xv-hl'); }); }
        function cellAt(r, c) { return elScroll.querySelector('td[data-r="' + r + '"][data-c="' + c + '"]'); }

        async function showSheet(i) {
            var sh = await book.sheet(i);
            cur.idx = i; cur.sheet = sh; cur.sel = null;
            var dr = sh.drawing || { maxRow: 0, maxCol: 0 };
            cur.maxC = Math.min(Math.max(sh.maxC, 26, dr.maxCol), 1000); cur.totalR = Math.max(sh.maxR, 40, Math.min(dr.maxRow, sh.maxR + 3000));
            cur.merges = new Map(); cur.covered = new Set();
            sh.merges.forEach(function (m) {
                cur.merges.set(m.r1 * 20000 + m.c1, m);
                var rr = Math.min(m.r2, m.r1 + 5000);
                for (var r = m.r1; r <= rr; r++) for (var c = m.c1; c <= Math.min(m.c2, cur.maxC); c++) if (r !== m.r1 || c !== m.c1) cur.covered.add(r * 20000 + c);
            });
            var head = '<th class="xv-corner"></th>', cols = '<col style="width:46px">', total = 46, c;
            for (c = 1; c <= cur.maxC; c++) { if (colHidden(c)) continue; var w = colWidth(c); total += w; cols += '<col style="width:' + w + 'px">'; head += '<th data-ch="' + c + '">' + colName(c) + '</th>'; }
            var end = nextEnd(1, 300);
            elScroll.innerHTML = '<div class="xv-zoom"><table class="xv-t" style="width:' + total + 'px"><colgroup>' + cols + '</colgroup><thead><tr>' + head + '</tr></thead><tbody>' + chunkHtml(1, end) + '</tbody></table></div>';
            cur.tbody = elScroll.querySelector('tbody'); cur.last = end;
            drawOverlay(); applyZoom();
            if (end < cur.totalR) addMore();
            var first = cellAt(1, 1) || elScroll.querySelector('td'); if (first) selectCell(first);
            elScroll.scrollTop = 0; elScroll.scrollLeft = 0;
            Array.prototype.forEach.call(elTabs.querySelectorAll('.xv-tab'), function (b, k) { b.classList.toggle('on', k === i); });
            var info = elTabs.querySelector('.xv-info'); if (info) info.textContent = sh.maxR + ' dòng × ' + sh.maxC + ' cột (' + colName(Math.max(sh.maxC, 1)) + ')';
            var notes = []; if (sh.hasDrawing && !sh.drawing) notes.push('hình vẽ / biểu đồ'); else if (sh.drawing && sh.drawing.hasChart) notes.push('biểu đồ'); if (sh.hasCondFmt) notes.push('một số định dạng có điều kiện');
            elNote.hidden = !notes.length; elNote.textContent = notes.length ? 'Sheet này có ' + notes.join(' và ') + ' — chưa hiển thị đầy đủ ở chế độ xem nhanh; bấm Tải để mở bằng Excel.' : '';
        }
        // ---- lớp hình vẽ (ảnh, hình khối, đường nối) phủ lên bảng
        function revokeUrls() { cur.urls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (_) { } }); cur.urls = []; }
        function drawOverlay() {
            revokeUrls();
            var d = cur.sheet.drawing; if (!d || !d.items.length) return;
            var cx = [0], ry = [0];
            function colX(c0) { for (var c = cx.length; c <= c0; c++) cx[c] = cx[c - 1] + (colHidden(c) ? 0 : colWidth(c)); return cx[c0]; }
            function rowY(r0) { for (var r = ry.length; r <= r0; r++) ry[r] = ry[r - 1] + (cur.sheet.rowHidden[r] ? 0 : rowH(r)); return ry[r0]; }
            var urlOf = new Map();
            function imgUrl(im) { if (!urlOf.has(im)) { var u = URL.createObjectURL(new Blob([im.data], { type: im.mime })); cur.urls.push(u); urlOf.set(im, u); } return urlOf.get(im); }
            var laid = layoutItems(d.items, { colX: colX, rowY: rowY }), r = drawingSvg(laid, imgUrl, function (t, font) { cv.font = font; return cv.measureText(t).width; }, defFont);
            var tb = elScroll.querySelector('table'), corner = tb && tb.querySelector('th.xv-corner'), host = document.createElement('div');
            host.innerHTML = r.svg; var svg = host.firstChild;
            svg.style.left = (corner ? corner.offsetWidth : 46) + 'px'; svg.style.top = (tb && tb.tHead ? tb.tHead.offsetHeight : 21) + 'px';
            elScroll.querySelector('.xv-zoom').appendChild(svg);
        }
        function addMore() {
            var old = elScroll.querySelector('.xv-more'); if (old) old.remove();
            var b = document.createElement('button'); b.type = 'button'; b.className = 'xv-more';
            b.textContent = 'Hiện thêm dòng (đã hiện ' + cur.last + ' / ' + cur.totalR + ')';
            b.onclick = function () {
                var end = nextEnd(cur.last + 1, 400); cur.tbody.insertAdjacentHTML('beforeend', chunkHtml(cur.last + 1, end)); cur.last = end;
                if (end >= cur.totalR) b.remove(); else b.textContent = 'Hiện thêm dòng (đã hiện ' + cur.last + ' / ' + cur.totalR + ')';
            };
            elScroll.querySelector('.xv-zoom').appendChild(b);
        }
        // ---- phóng to / thu nhỏ (nút − + ở thanh dưới, hoặc Ctrl + lăn chuột / chụm hai ngón)
        function applyZoom() { var w = elScroll.querySelector('.xv-zoom'); if (w) w.style.zoom = cur.zoom / 100; elZoomTxt.textContent = cur.zoom + '%'; }
        function setZoom(z) { z = Math.max(30, Math.min(300, Math.round(z / 5) * 5)); if (z === cur.zoom) return; var cx = elScroll.scrollLeft + elScroll.clientWidth / 2, cy = elScroll.scrollTop + elScroll.clientHeight / 2, k = z / cur.zoom; cur.zoom = z; applyZoom(); elScroll.scrollLeft = cx * k - elScroll.clientWidth / 2; elScroll.scrollTop = cy * k - elScroll.clientHeight / 2; try { localStorage.setItem('xvZoom', String(z)); } catch (_) { } }
        // tab sheet
        book.sheetNames.forEach(function (nm, i) {
            var b = document.createElement('button'); b.type = 'button'; b.className = 'xv-tab'; b.textContent = nm; b.title = nm;
            b.onclick = function () { showSheet(i).catch(function (e) { elScroll.innerHTML = '<div style="padding:16px;color:#b91c1c">' + esc(e.message) + '</div>'; }); };
            elTabs.appendChild(b);
        });
        var info = document.createElement('span'); info.className = 'xv-info'; elTabs.appendChild(info);
        var zb = document.createElement('span'); zb.className = 'xv-zb'; zb.innerHTML = '<button type="button" title="Thu nhỏ">−</button><button type="button" class="xv-zt" title="Về 100%">100%</button><button type="button" title="Phóng to">+</button>';
        elTabs.insertBefore(zb, info);
        var elZoomTxt = zb.querySelector('.xv-zt'), zbs = zb.querySelectorAll('button');
        try { var z0 = +localStorage.getItem('xvZoom'); if (z0 >= 30 && z0 <= 300) cur.zoom = z0; } catch (_) { }
        zbs[0].onclick = function () { setZoom(cur.zoom - 10); }; zbs[2].onclick = function () { setZoom(cur.zoom + 10); }; zbs[1].onclick = function () { setZoom(100); };
        elScroll.addEventListener('wheel', function (e) { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); setZoom(cur.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });

        elScroll.addEventListener('click', function (e) { var td = e.target.closest && e.target.closest('td[data-r]'); if (td) { selectCell(td); rootEl.focus({ preventScroll: true }); } });
        rootEl.addEventListener('keydown', function (e) {
            if (!cur.sel || e.altKey) return;
            var r = +cur.sel.dataset.r, c = +cur.sel.dataset.c, dr = 0, dc = 0, k = e.key;
            if ((e.ctrlKey || e.metaKey) && (k === 'c' || k === 'C')) { var t = cur.sel.textContent; if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).catch(function () { }); return; }
            if (e.ctrlKey || e.metaKey) return;
            if (k === 'ArrowUp') dr = -1; else if (k === 'ArrowDown' || k === 'Enter') dr = 1; else if (k === 'ArrowLeft') dc = -1; else if (k === 'ArrowRight' || (k === 'Tab' && !e.shiftKey)) dc = 1; else if (k === 'Tab') dc = -1; else return;
            e.preventDefault(); e.stopPropagation();           // không để phím ← → chuyển sang file khác ở trang cha
            var nr = r, nc = c, el = null, tries = 0;
            while (tries++ < 60) { nr += dr; nc += dc; if (nr < 1 || nc < 1 || nc > cur.maxC) break; if (nr > cur.last) break; el = cellAt(nr, nc); if (el) break; }
            if (el) { selectCell(el); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
        });
        await showSheet(0);
        var tab0 = elTabs.querySelector('.xv-tab'); if (tab0) tab0.classList.add('on');
        return { workbook: book, destroy: function () { revokeUrls(); rootEl.remove(); ruleEl.remove(); } };
    }

    var api = { canView: canView, render: render, load: load, formatNumber: formatNumber, formatColor: formatColor, openZip: openZip, VIEW_EXTS: VIEW_EXTS };
    root.XlsxView = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
