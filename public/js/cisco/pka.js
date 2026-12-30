/* Giải mã .pkt/.pka của Packet Tracer ngay trên trình duyệt (định dạng dịch ngược, tham khảo mircodz/pka2xml).
   Lớp: xáo byte -> Twofish-EAX -> XOR -> zlib (4 byte đầu = độ dài). */
(function (root) {
    'use strict';
    // ---- Twofish (chỉ cần chiều mã hoá vì EAX dùng CTR + CMAC), khoá 128 bit ----
    function nibbles(s) { return s.split('').map(function (c) { return parseInt(c, 16); }); }
    var T = [['817d6f320b59eca4', 'ecb81235f4a6709d', 'ba5e6d90c8f32471', 'd7f4126e9b3085ca'],
             ['28bdf76e31940ac5', '1e2b4c376da5f908', '4c75169a0ed82b3f', 'b951c3de647f208a']];
    var Q = T.map(function (rows) {
        var t = rows.map(nibbles), q = new Uint8Array(256);
        for (var x = 0; x < 256; x++) {
            var a = x >> 4, b = x & 15, i, a1, b1;
            for (i = 0; i < 2; i++) {
                a1 = a ^ b; b1 = (a ^ ((b >> 1) | (b << 3)) ^ (a << 3)) & 15;
                a = t[i * 2][a1]; b = t[i * 2 + 1][b1];
            }
            q[x] = (b << 4) | a;
        }
        return q;
    });
    function mul(a, b, poly) { var r = 0; while (b) { if (b & 1) r ^= a; a <<= 1; if (a & 256) a ^= poly; b >>= 1; } return r; }
    var MDS = [[1, 239, 91, 91], [91, 239, 239, 1], [239, 91, 1, 239], [239, 1, 239, 91]];
    var RS = [[1, 164, 85, 135, 90, 88, 219, 158], [164, 86, 130, 243, 30, 198, 104, 229], [2, 161, 252, 193, 71, 174, 61, 25], [164, 85, 135, 90, 88, 219, 158, 3]];
    var ORDER = [[1, 0, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1]];
    function h(x, L0, L1) {
        var y = [0, 0, 0, 0], i, j, z = 0;
        for (i = 0; i < 4; i++) { var o = ORDER[i]; y[i] = Q[o[0]][Q[o[1]][Q[o[2]][x[i]] ^ L1[i]] ^ L0[i]]; }
        for (i = 0; i < 4; i++) { var v = 0; for (j = 0; j < 4; j++) v ^= mul(MDS[i][j], y[j], 0x169); z |= v << (8 * i); }
        return z >>> 0;
    }
    function rol(x, n) { return ((x << n) | (x >>> (32 - n))) >>> 0; }
    function twofish(key) {
        var Me = [key.subarray(0, 4), key.subarray(8, 12)], Mo = [key.subarray(4, 8), key.subarray(12, 16)];
        var S = [0, 1].map(function (i) {
            return RS.map(function (row) { var v = 0; for (var j = 0; j < 8; j++) v ^= mul(row[j], key[i * 8 + j], 0x14d); return v; });
        });
        var K = [], i;
        for (i = 0; i < 20; i++) {
            var A = h([2 * i, 2 * i, 2 * i, 2 * i], Me[0], Me[1]), n = 2 * i + 1, B = rol(h([n, n, n, n], Mo[0], Mo[1]), 8);
            K.push((A + B) >>> 0, rol((A + 2 * B) >>> 0, 9));
        }
        var tab = [0, 1, 2, 3].map(function (p) {
            var t = new Uint32Array(256);
            for (var b = 0; b < 256; b++) {
                var o = ORDER[p], y = Q[o[0]][Q[o[1]][Q[o[2]][b] ^ S[0][p]] ^ S[1][p]], z = 0;
                for (var r = 0; r < 4; r++) z |= mul(MDS[r][p], y, 0x169) << (8 * r);
                t[b] = z >>> 0;
            }
            return t;
        });
        function g(x) { return (tab[0][x & 255] ^ tab[1][(x >>> 8) & 255] ^ tab[2][(x >>> 16) & 255] ^ tab[3][x >>> 24]) >>> 0; }
        // Mã hoá tại chỗ 4 từ 32 bit (little-endian): không cấp phát bộ nhớ cho mỗi khối
        var t0 = tab[0], t1 = tab[1], t2 = tab[2], t3 = tab[3], W = Int32Array.from(K);
        return function (x) {
            var a = x[0] ^ W[0], b = x[1] ^ W[1], c = x[2] ^ W[2], d = x[3] ^ W[3], u, v, nc, nd;
            for (var r = 8; r < 40; r += 2) {
                u = t0[a & 255] ^ t1[(a >>> 8) & 255] ^ t2[(a >>> 16) & 255] ^ t3[a >>> 24];
                v = t0[b >>> 24] ^ t1[b & 255] ^ t2[(b >>> 8) & 255] ^ t3[(b >>> 16) & 255];
                nc = c ^ (u + v + W[r]); nc = (nc >>> 1) | (nc << 31);
                nd = ((d << 1) | (d >>> 31)) ^ (u + (v << 1) + W[r + 1]);
                c = a; d = b; a = nc; b = nd;
            }
            x[0] = c ^ W[4]; x[1] = d ^ W[5]; x[2] = a ^ W[6]; x[3] = b ^ W[7];
        };
    }
    // ---- EAX ----
    function words(b) { var d = new DataView(b.buffer, b.byteOffset, 16); return Int32Array.of(d.getInt32(0, true), d.getInt32(4, true), d.getInt32(8, true), d.getInt32(12, true)); }
    function bytes(w) { var b = new Uint8Array(16), d = new DataView(b.buffer); for (var i = 0; i < 4; i++) d.setInt32(4 * i, w[i], true); return b; }
    function dbl(x) { var r = new Uint8Array(16); for (var i = 0; i < 16; i++) r[i] = (x[i] << 1) | (i < 15 ? x[i + 1] >> 7 : 0); if (x[0] & 128) r[15] ^= 0x87; return r; }
    function omac(E, tag, data) {
        var z = new Int32Array(4); E(z);
        var k = dbl(bytes(z)), full = data.length % 16 === 0;
        if (!full) k = dbl(k);
        var m = new Uint8Array(16 + Math.ceil(data.length / 16) * 16);
        m[15] = tag; m.set(data, 16);
        if (!full) m[16 + data.length] = 128;
        for (var j = 0; j < 16; j++) m[m.length - 16 + j] ^= k[j];
        var d = new DataView(m.buffer), x = new Int32Array(4);
        for (var p = 0; p < m.length; p += 16) {
            x[0] ^= d.getInt32(p, true); x[1] ^= d.getInt32(p + 4, true); x[2] ^= d.getInt32(p + 8, true); x[3] ^= d.getInt32(p + 12, true);
            E(x);
        }
        return bytes(x);
    }
    function eaxDecrypt(E, iv, data) {
        if (data.length < 16) throw new Error('File quá ngắn');
        var body = data.subarray(0, data.length - 16), tag = data.subarray(data.length - 16);
        var N = omac(E, 0, iv), H = omac(E, 1, new Uint8Array(0)), C = omac(E, 2, body);
        for (var i = 0; i < 16; i++) if ((N[i] ^ H[i] ^ C[i]) !== tag[i]) throw new Error('Không giải mã được: file hỏng hoặc phiên bản Packet Tracer chưa hỗ trợ');
        var ctr = N.slice(), out = new Uint8Array(body.length), ks = new Int32Array(4), kb = new Uint8Array(ks.buffer), le = new Uint8Array(Int32Array.of(1).buffer)[0] === 1;
        for (var p = 0; p < body.length; p += 16) {
            ks.set(words(ctr)); E(ks);
            if (!le) kb.set(bytes(ks.slice()));
            for (var j = 0, end = Math.min(16, body.length - p); j < end; j++) out[p + j] = body[p + j] ^ kb[j];
            for (var c = 15; c >= 0; c--) { ctr[c]++; if (ctr[c]) break; }
        }
        return out;
    }
    async function inflate(buf) {
        var stream = new Blob([buf.subarray(4)]).stream().pipeThrough(new DecompressionStream('deflate'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    async function decode(input) { return new TextDecoder().decode(await decodeRaw(input)); }
    // Chiều ngược lại: XML (byte) -> file Packet Tracer mà PT 5.3.3 trở lên mở được
    function eaxEncrypt(E, iv, data) {
        var N = omac(E, 0, iv), H = omac(E, 1, new Uint8Array(0));
        var ctr = N.slice(), out = new Uint8Array(data.length + 16), ks = new Int32Array(4);
        for (var p = 0; p < data.length; p += 16) {
            ks.set(words(ctr)); E(ks);
            var kb = bytes(ks);
            for (var j = 0, end = Math.min(16, data.length - p); j < end; j++) out[p + j] = data[p + j] ^ kb[j];
            for (var c = 15; c >= 0; c--) { ctr[c]++; if (ctr[c]) break; }
        }
        var C = omac(E, 2, out.subarray(0, data.length));
        for (var i = 0; i < 16; i++) out[data.length + i] = N[i] ^ H[i] ^ C[i];
        return out;
    }
    async function encode(xml) {
        var z = new Uint8Array(await new Response(new Blob([xml]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
        var b = new Uint8Array(4 + z.length), i;
        new DataView(b.buffer).setUint32(0, xml.length);
        b.set(z, 4);
        for (i = 0; i < b.length; i++) b[i] ^= b.length - i;
        var a = eaxEncrypt(twofish(new Uint8Array(16).fill(137)), new Uint8Array(16).fill(16), b), n = a.length, out = new Uint8Array(n);
        for (i = 0; i < n; i++) out[n - 1 - i] = a[i] ^ (n - i * n);
        return out;
    }
    async function decodeRaw(input) {
        var n = input.length, a = new Uint8Array(n), i;
        if (n < 32) throw new Error('File quá ngắn');
        // Định dạng đời cũ (vd Packet Tracer 5.3): chỉ XOR rồi zlib; nhận ra nhờ đầu zlib 0x78 ở byte thứ 5
        var cmf = (input[4] ^ (n - 4)) & 255, flg = (input[5] ^ (n - 5)) & 255;
        if (cmf === 0x78 && (cmf * 256 + flg) % 31 === 0) {
            var old = new Uint8Array(n);
            for (i = 0; i < n; i++) old[i] = input[i] ^ (n - i);
            // Trùng ngẫu nhiên đầu zlib (hiếm) thì giải theo kiểu mới
            try { return await inflate(old); } catch (e) { }
        }
        for (i = 0; i < n; i++) a[i] = input[n - 1 - i] ^ (n - i * n);
        var b = eaxDecrypt(twofish(new Uint8Array(16).fill(137)), new Uint8Array(16).fill(16), a);
        for (i = 0; i < b.length; i++) b[i] ^= b.length - i;
        return inflate(b);
    }
    /* Chỉ giữ phần cần xem. File .pka có 3 sơ đồ theo thứ tự: [0] bài đang làm, [1] ban đầu, [2] ĐÁP ÁN.
       Luôn lấy sơ đồ đầu tiên; đáp án không được rời khỏi hàm này. File .pkt chỉ có 1 sơ đồ. */
    function between(s, open, close, from) {
        var a = s.indexOf(open, from || 0), b = a < 0 ? -1 : s.indexOf(close, a);
        return b < 0 ? '' : s.slice(a, b + close.length);
    }
    function extract(xml) {
        var net = between(xml, '<PACKETTRACER5>', '</PACKETTRACER5>');
        if (!net) throw new Error('Không tìm thấy sơ đồ mạng trong file');
        // Ghi chú trên sơ đồ nằm trong PHYSICALWORKSPACE: giữ lại trước khi cắt
        var notes = (net.match(/<NOTE uuid[\s\S]*?<\/NOTE>/g) || []).join('');
        // Bỏ kho ảnh/bản đồ vật lý (không hiển thị) để trình đọc XML chạy nhanh
        ['PIXMAPBANK', 'MOVIEBANK', 'PHYSICALWORKSPACE', 'GEOVIEW_GRAPHICSITEMS', 'CLUSTERS'].forEach(function (t) {
            var part;
            while ((part = between(net, '<' + t + '>', '</' + t + '>'))) net = net.replace(part, function () { return ''; });
        });
        var last = xml.lastIndexOf('</PACKETTRACER5>');
        var act = xml.indexOf('<ACTIVITY ', last);
        var ins = act < 0 ? '' : between(xml, '<INSTRUCTIONS', '</INSTRUCTIONS>', act);
        return ('<VIEW>' + net + '<LOGICALNOTES>' + notes + '</LOGICALNOTES>' + ins + '</VIEW>')
            .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
            .replace(/&#(x0*[0-8bcef]|x0*1[0-9a-f]|0*([0-8]|1[124-9]|2\d|3[01]));/gi, '');
    }
    /* Đề bài là HTML xuất từ Word: dấu đầu dòng là ký tự của font Symbol/Wingdings (·, ü, §, Ø...),
       hiện bằng font thường sẽ ra chữ lạ -> đổi sang ký hiệu Unicode tương ứng. */
    var SYMBOL = { wingdings: { 'ü': '✓', 'þ': '☑', '§': '▪', 'Ø': '➢', 'v': '❖', 'q': '❑', 'l': '●', 'n': '■', 'à': '→' }, symbol: { '·': '•', '®': '→', 'Þ': '⇒' } };
    function fixGlyphs(text, font) {
        var map = /wingdings/i.test(font) ? SYMBOL.wingdings : /symbol/i.test(font) ? SYMBOL.symbol : null;
        text = text.replace(/[\uf000-\uf0ff]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xf000); });
        if (map) return text.replace(/\S/g, function (c) { return map[c] || c; });
        // Mất thông tin font: chỉ đổi khi ký tự đứng làm dấu đầu dòng (đầu đoạn, theo sau là khoảng trắng)
        return text.replace(/^(\s*)([ü§Ø·])(?=\s|$)/, function (m, a, c) { return a + { 'ü': '✓', '§': '▪', 'Ø': '➢', '·': '•' }[c]; });
    }
    // Giữ định dạng (đoạn, danh sách, đậm, lề) nhưng bỏ script và mọi thuộc tính khác
    function instructions(pages) {
        var ok = /^(P|BR|UL|OL|LI|B|STRONG|I|EM|U|H[1-6]|TABLE|TBODY|THEAD|TR|TD|TH|DIV|SPAN|SUP|SUB|PRE)$/, out = document.createElement('div');
        out.className = 'pka-doc';
        function copy(from, to, font) {
            Array.from(from.childNodes).forEach(function (n) {
                if (n.nodeType === 3) return to.append(fixGlyphs(n.textContent, font));
                if (n.nodeType !== 1 || /^(STYLE|SCRIPT|TITLE|HEAD|XML)$/.test(n.tagName)) return;
                var f = (n.getAttribute('style') || '').match(/font-family\s*:\s*([^;]+)/i), t = to;
                if (ok.test(n.tagName)) {
                    t = document.createElement(n.tagName);
                    var st = n.style;
                    ['marginLeft', 'textIndent', 'paddingLeft', 'textAlign', 'fontWeight', 'fontStyle', 'textDecoration'].forEach(function (k) { if (st && st[k]) t.style[k] = st[k]; });
                    to.append(t);
                } else if (n.tagName === 'IMG' && /^data:image\//.test(n.getAttribute('src') || '')) {
                    t = document.createElement('img'); t.src = n.getAttribute('src'); to.append(t);
                }
                copy(n, t, f ? f[1] : n.getAttribute('face') || font);
            });
        }
        pages.forEach(function (p) {
            if (/<[a-z!\/]/i.test(p)) return copy(new DOMParser().parseFromString(p, 'text/html').body, out, '');
            p.split('\n').forEach(function (line) { var d = document.createElement('div'); d.style.whiteSpace = 'pre-wrap'; d.textContent = fixGlyphs(line, '') || ' '; out.append(d); });
        });
        return out;
    }
    /* Packet Tracer 7.0 trở về trước không có SAVE_REF_ID: đầu dây ghi bằng SỐ THỨ TỰ thiết bị.
       Đổi tạm sang mã như bản mới; trả hàm khôi phục đúng định dạng cũ (dùng khi xuất file). */
    function normalizeRefs(netEl) {
        var kid = function (e, n) { return e && Array.prototype.find.call(e.children, function (c) { return c.tagName === n; }); };
        var all = function (e, n) { return e ? Array.prototype.filter.call(e.children, function (c) { return c.tagName === n; }) : []; };
        var net = kid(netEl, 'NETWORK'), devs = function () { return all(kid(net, 'DEVICES'), 'DEVICE'); }, added = [];
        var ends = function (f) { all(kid(net, 'LINKS'), 'LINK').forEach(function (l) { var c = kid(l, 'CABLE'); ['FROM', 'TO', 'DCEDEV'].forEach(function (t) { var e = kid(c, t); if (e) f(e, e.textContent.trim()); }); }); };
        devs().forEach(function (d, i) {
            var e = kid(d, 'ENGINE');
            if (!e || kid(e, 'SAVE_REF_ID')) return;
            var r = netEl.ownerDocument.createElement('SAVE_REF_ID'); r.textContent = 'save-ref-id:idx' + i; e.appendChild(r); added.push(r);
        });
        if (!added.length) return function () {};
        ends(function (e, v) { if (/^\d+$/.test(v)) e.textContent = 'save-ref-id:idx' + v; });
        return function () {
            var at = {};
            devs().forEach(function (d, i) { var r = kid(kid(d, 'ENGINE'), 'SAVE_REF_ID'); if (r) at[r.textContent.trim()] = i; });
            ends(function (e, v) { if (v in at) e.textContent = at[v]; });
            devs().forEach(function (d) { var e = kid(d, 'ENGINE'), r = kid(e, 'SAVE_REF_ID'); if (r) e.removeChild(r); });
        };
    }
    root.PKA = { normalizeRefs: normalizeRefs, decode: decode, decodeRaw: decodeRaw, encode: encode, extract: extract, instructions: instructions, fixGlyphs: fixGlyphs, _twofish: twofish };
    // Khi được nạp làm Web Worker: giải mã ngoài luồng giao diện nên trang không bị đứng
    if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
        root.onmessage = function (e) {
            decode(new Uint8Array(e.data)).then(extract).then(
                function (view) { root.postMessage({ view: view }); },
                function (err) { root.postMessage({ error: err.message }); });
        };
    }
})(typeof self !== 'undefined' ? self : globalThis);
