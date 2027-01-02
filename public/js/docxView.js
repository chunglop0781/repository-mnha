// public/js/docxView.js — XEM file Word (.docx .docm .dotx .dotm) + TẢI PDF ngay trong trình duyệt. FILE NÀY ĐƯỢC SINH TỰ ĐỘNG — đừng sửa tay.
//   Nguồn: scripts/docxView.template.js (khung + giao diện) + services/word/{xml,omml,wmf,docxToHtml}.js (bộ chuyển docx → HTML dùng chung với máy chủ).
//   Dựng lại sau khi sửa nguồn:  node scripts/build-docx-view.js
//
//   Dữ liệu KHÔNG rời trình duyệt: file đã giải mã ở máy người xem (mnhaFiles.js) rồi mới tới đây (đọc zip bằng JSZip).
//   Tài liệu xem / in nằm trong iframe blob: có thẻ CSP chặn mọi script nên không chạy được mã trong file Word.
//   API:  DocxView.canView(tên)                          → true với .docx .docm .dotx .dotm (.doc / .rtf / .odt đời cũ KHÔNG đọc được → chỉ Tải)
//         DocxView.render(phầnTử, ArrayBuffer, { height, name, base, onError }) → Promise<{ destroy(), printPdf(), result }>
//         DocxView.printPdf(ArrayBuffer|result, tên.docx, { base }) → Promise   mở hộp thoại In của trình duyệt (chọn "Lưu dưới dạng PDF"):
//              khổ giấy + lề đúng như file Word, chân trang "repository-mnha" ở mỗi trang.
//         DocxView.FOOTER_TEXT                            chữ chân trang
(function (root) {
    'use strict';
    var FOOTER_TEXT = 'repository-mnha';
    var ENC = new TextEncoder(), DEC = new TextDecoder('utf-8');

    // ---------------------------------------------------------------- Buffer tối giản cho các module Node của máy chủ
    function b64(u8) { var s = '', i = 0, n = u8.length; for (; i < n; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(n, i + 0x8000))); return btoa(s); }
    class MBuf extends Uint8Array {
        readUInt8(o) { return this[o]; }
        readUInt16LE(o) { return this[o] | (this[o + 1] << 8); }
        readInt16LE(o) { var v = this[o] | (this[o + 1] << 8); return v & 0x8000 ? v - 0x10000 : v; }
        readUInt32LE(o) { return (this[o] | (this[o + 1] << 8) | (this[o + 2] << 16)) + this[o + 3] * 0x1000000; }
        readInt32LE(o) { return this[o] | (this[o + 1] << 8) | (this[o + 2] << 16) | (this[o + 3] << 24); }
        toString(enc, s, e) {
            var v = this.subarray(s || 0, e == null ? this.length : e), t = String(enc || 'utf8').toLowerCase(), out = '', i;
            if (t === 'base64') return b64(v);
            if (t === 'latin1' || t === 'binary' || t === 'ascii') { for (i = 0; i < v.length; i++) out += String.fromCharCode(v[i]); return out; }
            if (t === 'hex') { for (i = 0; i < v.length; i++) out += (v[i] < 16 ? '0' : '') + v[i].toString(16); return out; }
            return DEC.decode(v);
        }
    }
    var BufferShim = {
        from: function (s) { var u = ENC.encode(String(s)); return new MBuf(u.buffer, u.byteOffset, u.length); },
        byteLength: function (s) { return ENC.encode(String(s)).length; },
        isBuffer: function (x) { return x instanceof MBuf; }
    };

    // ---------------------------------------------------------------- các module của máy chủ, gói nguyên văn
    var DEFS = {
        "xml": function (module, exports, require, Buffer) {
// services/word/xml.js — XML parser nhỏ (không phụ thuộc thư viện) dùng để đọc DOCX.
// Chỉ cần đúng cho các file XML do Word sinh ra: thẻ lồng nhau, thuộc tính, text, CDATA, comment.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
function decodeEntities(s) {
    return String(s == null ? '' : s).replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]+);/g, (m, key) => {
        if (key[0] === '#') {
            const code = key[1] === 'x' || key[1] === 'X' ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
            if (!Number.isFinite(code) || code <= 0 || code > 0x10FFFF) return m;
            try { return String.fromCodePoint(code); } catch (_) { return m; }
        }
        const v = ENTITIES[key];
        return v == null ? m : v;
    });
}
function escapeText(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeAttr(s) {
    return escapeText(s).replace(/"/g, '&quot;');
}
function local(name) {
    const n = String(name || '');
    const i = n.indexOf(':');
    return i >= 0 ? n.slice(i + 1) : n;
}

const ATTR_RE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
function parseAttrs(s) {
    const out = {};
    if (!s) return out;
    ATTR_RE.lastIndex = 0;
    let m;
    while ((m = ATTR_RE.exec(s))) out[m[1]] = decodeEntities(m[2] != null ? m[2] : m[3] != null ? m[3] : m[4]);
    return out;
}

// Thẻ mở: tên + phần thuộc tính + "/" (tự đóng). Chấp nhận khoảng trắng trước ">".
const TAG_RE = /<\s*(\/?)\s*([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))*)\s*(\/?)\s*>/g;

/**
 * parseXml(xml) → cây { name, attrs, children } (text là { text: '...' }).
 * Bỏ qua comment/khai báo; giữ CDATA thành text.
 */
function parseXml(xml) {
    const root = { name: '#root', attrs: {}, children: [] };
    const stack = [root];
    const src = String(xml == null ? '' : xml);
    let last = 0, m;
    TAG_RE.lastIndex = 0;
    const addText = (raw, cdata) => {
        if (!raw) return;
        const text = cdata ? String(raw) : decodeEntities(raw);
        if (!text) return;
        stack[stack.length - 1].children.push({ text });
    };
    while ((m = TAG_RE.exec(src))) {
        const between = src.slice(last, m.index);
        if (between) addText(between, false);
        last = TAG_RE.lastIndex;
        const closing = m[1] === '/', name = m[2], selfClose = m[4] === '/';
        if (closing) {
            for (let i = stack.length - 1; i > 0; i--) {
                if (stack[i].name === name) { stack.length = i; break; }
            }
            continue;
        }
        const node = { name, attrs: parseAttrs(m[3]), children: [] };
        stack[stack.length - 1].children.push(node);
        if (!selfClose) stack.push(node);
    }
    if (last < src.length) addText(src.slice(last), false);
    return root;
}

/** Ghép text của mọi node con (giữ thứ tự). */
function textOf(node) {
    if (!node) return '';
    let out = '';
    for (const c of node.children || []) {
        if (c.text != null) out += c.text;
        else if (local(c.name) === 'tab') out += '\t';
        else if (local(c.name) === 'br') out += '\n';
        else out += textOf(c);
    }
    return out;
}

module.exports = { decodeEntities, escapeText, escapeAttr, local, parseAttrs, parseXml, textOf };

        },
        "omml": function (module, exports, require, Buffer) {
// services/word/omml.js — công thức Word (OMML: m:oMath / m:oMathPara) ⇄ MathML.
//
//   ommlToMathml(xmlNode)  → chuỗi HTML "<math>…</math>" (xmlNode là m:oMath hoặc m:oMathPara đã parse bằng xml.js)
//   mathmlToOmml(htmlNode) → { xml } "<m:oMath>…</m:oMath>" (hoặc m:oMathPara khi display="block")
//                            (htmlNode là nút <math> do htmlSanitize.parseHtml tạo ra)
//
// Vì sao cần: trước đây công thức chỉ được lấy phần chữ nên "R^4", "x₁", ma trận, phân số… bị dẹt thành "R4", "x1".
// Hai chiều đều giữ: chỉ số trên/dưới, phân số, căn, ngoặc, ma trận, dấu trên đầu (vector), tổng/tích/tích phân, giới hạn, hàm.
// Chỉ dùng các thẻ MathML nằm trong danh sách cho phép của htmlSanitize (math, mrow, mi, mn, mo, mtext, msub, msup, …).

const { local, escapeText, escapeAttr } = require('./xml');

const MAX_DEPTH = 60;

// ---------------------------------------------------------------- tiện ích XML (OMML)
const els = (n) => ((n && n.children) || []).filter((c) => c && c.text == null && c.name);
const ln = (n) => local(n.name);
const kid = (n, name) => els(n).find((c) => ln(c) === name) || null;
const kids = (n, name) => els(n).filter((c) => ln(c) === name);
function attr(n, name) {
    if (!n || !n.attrs) return undefined;
    if (Object.prototype.hasOwnProperty.call(n.attrs, name)) return n.attrs[name];
    for (const k of Object.keys(n.attrs)) if (local(k) === name) return n.attrs[k];
    return undefined;
}
const valOf = (n) => (n ? attr(n, 'val') : undefined);
const onOf = (n) => !!n && !/^(0|false|off)$/i.test(String(valOf(n) == null ? '1' : valOf(n)));
function textOfNode(n) {
    let s = '';
    for (const c of (n && n.children) || []) s += c.text != null ? c.text : textOfNode(c);
    return s;
}

// ---------------------------------------------------------------- ký tự đặc biệt
const COMBINING_TO_SPACING = {
    '\u0300': '`', '\u0301': '\u00b4', '\u0302': '^', '\u0303': '~', '\u0304': '\u00af', '\u0305': '\u00af', '\u0306': '\u02d8',
    '\u0307': '\u02d9', '\u0308': '\u00a8', '\u030a': '\u02da', '\u030c': '\u02c7', '\u20d6': '\u2190', '\u20d7': '\u2192',
    '\u20e1': '\u2194', '\u20db': '\u20db'
};
const SPACING_TO_COMBINING = {};
for (const k of Object.keys(COMBINING_TO_SPACING)) SPACING_TO_COMBINING[COMBINING_TO_SPACING[k]] = k;
SPACING_TO_COMBINING['\u2192'] = '\u20d7'; SPACING_TO_COMBINING['\u2190'] = '\u20d6'; SPACING_TO_COMBINING['\u00af'] = '\u0304';

const NARY = new Set(['\u2211', '\u220f', '\u2210', '\u222b', '\u222c', '\u222d', '\u222e', '\u222f', '\u2230', '\u22c3', '\u22c2', '\u22c0', '\u22c1', '\u2a01', '\u2a02', '\u2a00']);
const OPEN = { '(': ')', '[': ']', '{': '}', '|': '|', '\u2016': '\u2016', '\u27e8': '\u27e9', '\u2308': '\u2309', '\u230a': '\u230b', '\u27ea': '\u27eb', '\u2329': '\u232a' };
const CLOSE = new Set(Object.values(OPEN));
const FUNC_APPLY = '\u2061';

const VARIANT_OF_STY = { p: 'normal', b: 'bold', i: 'italic', bi: 'bold-italic' };
const VARIANT_OF_SCR = { 'double-struck': 'double-struck', script: 'script', fraktur: 'fraktur', 'sans-serif': 'sans-serif', monospace: 'monospace' };

const isLetter = (ch) => /\p{L}/u.test(ch);
const isDigit = (ch) => /[0-9]/.test(ch);

// ================================================================ OMML → MathML
function runToMathml(r) {
    // m:r (hoặc w:r nằm trong công thức): gom chữ trong m:t / w:t
    let text = '';
    for (const c of els(r)) { const l = ln(c); if (l === 't') text += textOfNode(c); }
    if (!text) return '';
    const mPr = kid(r, 'rPr');
    const sty = mPr ? valOf(kid(mPr, 'sty')) : undefined;
    const scr = mPr ? valOf(kid(mPr, 'scr')) : undefined;
    const nor = !!mPr && onOf(kid(mPr, 'nor')) && kid(mPr, 'nor') !== null;
    const lit = !!mPr && kid(mPr, 'lit') !== null && onOf(kid(mPr, 'lit'));
    const variant = (scr && VARIANT_OF_SCR[scr]) || (sty && VARIANT_OF_STY[sty]) || null;
    if (nor || lit) return `<mtext>${escapeText(text.replace(/ /g, '\u00a0'))}</mtext>`;
    const va = variant ? ` mathvariant="${variant}"` : '';
    const out = [];
    const chars = Array.from(text);
    for (let i = 0; i < chars.length;) {
        const ch = chars[i];
        if (/\s/.test(ch)) { i++; continue; }                 // Word tự giãn cách trong công thức
        if (isDigit(ch)) {
            let j = i + 1;
            while (j < chars.length && (isDigit(chars[j]) || ((chars[j] === '.' || chars[j] === ',') && j + 1 < chars.length && isDigit(chars[j + 1])))) j++;
            out.push(`<mn${va}>${escapeText(chars.slice(i, j).join(''))}</mn>`);
            i = j;
        } else if (isLetter(ch)) {
            if (variant === 'normal') {                         // chữ đứng (sin, det, …) → gom cả từ
                let j = i + 1;
                while (j < chars.length && isLetter(chars[j])) j++;
                out.push(`<mi${va}>${escapeText(chars.slice(i, j).join(''))}</mi>`);
                i = j;
            } else { out.push(`<mi${va}>${escapeText(ch)}</mi>`); i++; }
        } else { out.push(`<mo>${escapeText(ch)}</mo>`); i++; }
    }
    return out.join('');
}

function mrow(s) { return `<mrow>${s}</mrow>`; }

function oArgs(n, depth) {
    let out = '';
    for (const c of els(n)) {
        if (/Pr$/.test(ln(c))) continue;                        // sSubPr, dPr, ctrlPr, … (thuộc tính)
        out += oNode(c, depth + 1);
    }
    return out;
}
const oArg = (n, name, depth) => { const c = n && kid(n, name); return c ? mrow(oArgs(c, depth)) : '<mrow></mrow>'; };

function chrOf(pr, name, dflt) {
    const c = pr && kid(pr, name);
    if (!c) return dflt;
    const v = valOf(c);
    return v == null ? dflt : v;                                // val="" = không có ký tự
}
function accentChar(ch) { return COMBINING_TO_SPACING[ch] || ch; }

function oNode(n, depth) {
    if (depth > MAX_DEPTH) return '';
    const l = ln(n);
    switch (l) {
        case 'r': return runToMathml(n);
        case 't': return `<mtext>${escapeText(textOfNode(n))}</mtext>`;
        case 'e': case 'num': case 'den': case 'sub': case 'sup': case 'lim': case 'deg': case 'fName': return mrow(oArgs(n, depth));
        case 'sSub': return `<msub>${oArg(n, 'e', depth)}${oArg(n, 'sub', depth)}</msub>`;
        case 'sSup': return `<msup>${oArg(n, 'e', depth)}${oArg(n, 'sup', depth)}</msup>`;
        case 'sSubSup': return `<msubsup>${oArg(n, 'e', depth)}${oArg(n, 'sub', depth)}${oArg(n, 'sup', depth)}</msubsup>`;
        case 'sPre': return `<mmultiscripts>${oArg(n, 'e', depth)}<mprescripts></mprescripts>${oArg(n, 'sub', depth)}${oArg(n, 'sup', depth)}</mmultiscripts>`;
        case 'f': {
            const type = valOf(kid(kid(n, 'fPr') || { children: [] }, 'type')) || 'bar';
            const num = oArg(n, 'num', depth), den = oArg(n, 'den', depth);
            if (type === 'lin' || type === 'skw') return mrow(`${num}<mo>/</mo>${den}`);
            return `<mfrac${type === 'noBin' ? ' linethickness="0"' : ''}>${num}${den}</mfrac>`;
        }
        case 'd': {
            const pr = kid(n, 'dPr');
            const beg = chrOf(pr, 'begChr', '('), end = chrOf(pr, 'endChr', ')'), sep = chrOf(pr, 'sepChr', '|');
            const parts = kids(n, 'e').map((e) => mrow(oArgs(e, depth)));
            let body = '';
            parts.forEach((p, i) => { if (i && sep) body += `<mo separator="true">${escapeText(sep)}</mo>`; body += p; });
            return mrow((beg ? `<mo fence="true" stretchy="true">${escapeText(beg)}</mo>` : '') + body + (end ? `<mo fence="true" stretchy="true">${escapeText(end)}</mo>` : ''));
        }
        case 'm': {
            const rows = kids(n, 'mr').map((mr) => `<mtr>${kids(mr, 'e').map((e) => `<mtd>${mrow(oArgs(e, depth))}</mtd>`).join('')}</mtr>`);
            return `<mtable>${rows.join('')}</mtable>`;
        }
        case 'eqArr': return `<mtable>${kids(n, 'e').map((e) => `<mtr><mtd>${mrow(oArgs(e, depth))}</mtd></mtr>`).join('')}</mtable>`;
        case 'acc': {
            const ch = accentChar(chrOf(kid(n, 'accPr'), 'chr', '\u0302'));
            return `<mover accent="true">${oArg(n, 'e', depth)}<mo>${escapeText(ch)}</mo></mover>`;
        }
        case 'bar': {
            const top = valOf(kid(kid(n, 'barPr') || { children: [] }, 'pos')) === 'top';
            return top ? `<mover accent="true">${oArg(n, 'e', depth)}<mo>\u00af</mo></mover>` : `<munder>${oArg(n, 'e', depth)}<mo>\u005f</mo></munder>`;
        }
        case 'groupChr': {
            const pr = kid(n, 'groupChrPr');
            const ch = chrOf(pr, 'chr', '\u23df');
            const top = valOf(kid(pr || { children: [] }, 'pos')) === 'top';
            return top ? `<mover>${oArg(n, 'e', depth)}<mo>${escapeText(ch)}</mo></mover>` : `<munder>${oArg(n, 'e', depth)}<mo>${escapeText(ch)}</mo></munder>`;
        }
        case 'rad': {
            const rp = kid(n, 'radPr');
            const hide = !!rp && !!kid(rp, 'degHide') && onOf(kid(rp, 'degHide'));
            const deg = kid(n, 'deg');
            if (hide || !deg || (!els(deg).length && !textOfNode(deg).trim())) return `<msqrt>${oArg(n, 'e', depth)}</msqrt>`;
            return `<mroot>${oArg(n, 'e', depth)}${oArg(n, 'deg', depth)}</mroot>`;
        }
        case 'nary': {
            const pr = kid(n, 'naryPr');
            const ch = chrOf(pr, 'chr', '\u222b');
            const under = valOf(kid(pr || { children: [] }, 'limLoc')) === 'undOvr';
            const subHide = !!pr && !!kid(pr, 'subHide') && onOf(kid(pr, 'subHide'));
            const supHide = !!pr && !!kid(pr, 'supHide') && onOf(kid(pr, 'supHide'));
            const op = `<mo largeop="true">${escapeText(ch)}</mo>`;
            const sub = oArg(n, 'sub', depth), sup = oArg(n, 'sup', depth);
            let head;
            if (subHide && supHide) head = op;
            else if (under) head = subHide ? `<mover>${op}${sup}</mover>` : supHide ? `<munder>${op}${sub}</munder>` : `<munderover>${op}${sub}${sup}</munderover>`;
            else head = subHide ? `<msup>${op}${sup}</msup>` : supHide ? `<msub>${op}${sub}</msub>` : `<msubsup>${op}${sub}${sup}</msubsup>`;
            return mrow(head + oArg(n, 'e', depth));
        }
        case 'func': return mrow(`${oArg(n, 'fName', depth)}<mo>${FUNC_APPLY}</mo>${oArg(n, 'e', depth)}`);
        case 'limLow': return `<munder>${oArg(n, 'e', depth)}${oArg(n, 'lim', depth)}</munder>`;
        case 'limUpp': return `<mover>${oArg(n, 'e', depth)}${oArg(n, 'lim', depth)}</mover>`;
        case 'box': case 'borderBox': case 'phant': case 'oMath': return mrow(oArgs(n, depth));
        default: return oArgs(n, depth);
    }
}

/** m:oMath / m:oMathPara → chuỗi MathML. oMathPara (công thức riêng một dòng) → display="block". */
function ommlToMathml(node) {
    if (!node) return '';
    if (ln(node) === 'oMathPara') {
        const maths = kids(node, 'oMath');
        return maths.map((m) => `<math display="block">${oArgs(m, 0)}</math>`).join('');
    }
    const inner = oArgs(node, 0);
    return inner ? `<math>${inner}</math>` : '';
}

// ================================================================ MathML → OMML
const MFONT = '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>';
const hEls = (n) => ((n && n.children) || []).filter((c) => c && c.text == null && c.tag);
const hText = (n) => { let s = ''; for (const c of (n && n.children) || []) s += c.text != null ? c.text : hText(c); return s; };
const a = (n, k) => (n && n.attrs && n.attrs[k] != null ? String(n.attrs[k]) : '');

function mrun(text, { sty, nor, scr } = {}) {
    if (text === '') return '';
    let pr = '';
    if (nor) pr = '<m:rPr><m:nor/></m:rPr>';
    else if (sty || scr) pr = `<m:rPr>${scr ? `<m:scr m:val="${escapeAttr(scr)}"/>` : ''}${sty ? `<m:sty m:val="${escapeAttr(sty)}"/>` : ''}</m:rPr>`;
    return `<m:r>${pr}${MFONT}<m:t xml:space="preserve">${escapeText(text)}</m:t></m:r>`;
}
const STY_OF_VARIANT = { normal: 'p', bold: 'b', italic: 'i', 'bold-italic': 'bi' };
function tokenOmml(n) {
    const t = n.tag, raw = hText(n);
    const v = a(n, 'mathvariant');
    const opt = {};
    if (STY_OF_VARIANT[v]) opt.sty = STY_OF_VARIANT[v];
    else if (VARIANT_OF_SCR[v]) opt.scr = v;
    if (t === 'mtext') return mrun(raw.replace(/\u00a0/g, ' '), { nor: true });
    if (t === 'mo' && raw === FUNC_APPLY) return '';
    if (t === 'mspace') return mrun(' ', { nor: true });
    if (t === 'mi' && !opt.sty && raw.length > 1 && /^\p{L}+$/u.test(raw)) opt.sty = 'p';   // tên hàm nhiều chữ → chữ đứng
    return mrun(raw.replace(/\s+/g, ''), opt);
}

function mArgsOmml(nodes, depth) {
    let out = '';
    for (const c of nodes || []) {
        if (c.text != null) continue;                          // chữ rời trong <math>: bỏ (khoảng trắng)
        out += mNode(c, depth + 1);
    }
    return out;
}
function mE(nodes, depth) { return `<m:e>${mArgsOmml(nodes, depth)}</m:e>`; }
const mOf = (tag, node, depth) => (node ? `<m:${tag}>${mArgsOmml(node.tag === 'mrow' ? node.children : [node], depth)}</m:${tag}>` : `<m:${tag}/>`);

function isNaryBase(n) {
    return n && n.tag === 'mo' && NARY.has(hText(n).trim());
}
function naryHead(n) {
    // msubsup/msub/msup/munderover/munder/mover có đáy là toán tử lớn (∑ ∫ …)
    if (!n || !hEls(n).length) return null;
    const c = hEls(n);
    if (!['msubsup', 'msub', 'msup', 'munderover', 'munder', 'mover'].includes(n.tag) || !isNaryBase(c[0])) return null;
    const under = n.tag.startsWith('munder') || n.tag === 'mover';
    let sub = null, sup = null;
    if (n.tag === 'msubsup' || n.tag === 'munderover') { sub = c[1]; sup = c[2]; }
    else if (n.tag === 'msub' || n.tag === 'munder') sub = c[1];
    else sup = c[1];
    return { chr: hText(c[0]).trim(), under, sub, sup };
}
function naryOmml(h, body, depth) {
    const pr = `<m:naryPr><m:chr m:val="${escapeAttr(h.chr)}"/><m:limLoc m:val="${h.under ? 'undOvr' : 'subSup'}"/>${h.sub ? '' : '<m:subHide m:val="1"/>'}${h.sup ? '' : '<m:supHide m:val="1"/>'}</m:naryPr>`;
    return `<m:nary>${pr}${mOf('sub', h.sub, depth)}${mOf('sup', h.sup, depth)}<m:e>${mArgsOmml(body, depth)}</m:e></m:nary>`;
}

function fencedOmml(n, depth) {
    // mrow bắt đầu bằng ngoặc mở và kết thúc bằng ngoặc đóng → m:d
    const c = hEls(n);
    if (c.length < 2) return null;
    const f = c[0], l = c[c.length - 1];
    if (f.tag !== 'mo' || l.tag !== 'mo') return null;
    const beg = hText(f).trim(), end = hText(l).trim();
    if (!OPEN[beg] && !(a(f, 'fence') === 'true' && beg.length === 1)) return null;
    if (!CLOSE.has(end) && !(a(l, 'fence') === 'true' && end.length === 1)) return null;
    if (OPEN[beg] && OPEN[beg] !== end && a(f, 'fence') !== 'true') return null;
    const mid = c.slice(1, -1);
    const groups = [[]];
    let sepChr = '';
    for (const x of mid) {
        if (x.tag === 'mo' && a(x, 'separator') === 'true') { sepChr = sepChr || hText(x).trim(); groups.push([]); }
        else groups[groups.length - 1].push(x);
    }
    const pr = `<m:dPr>${beg === '(' ? '' : `<m:begChr m:val="${escapeAttr(beg)}"/>`}${groups.length > 1 && sepChr && sepChr !== '|' ? `<m:sepChr m:val="${escapeAttr(sepChr)}"/>` : ''}${end === ')' ? '' : `<m:endChr m:val="${escapeAttr(end)}"/>`}</m:dPr>`;
    return `<m:d>${pr}${groups.map((g) => `<m:e>${mArgsOmml(g, depth)}</m:e>`).join('')}</m:d>`;
}

function mNode(n, depth) {
    if (depth > MAX_DEPTH) return '';
    const c = hEls(n);
    switch (n.tag) {
        case 'mi': case 'mn': case 'mo': case 'mtext': case 'mspace': return tokenOmml(n);
        case 'mrow': {
            const d = fencedOmml(n, depth);
            if (d) return d;
            if (c.length && naryHead(c[0])) return naryOmml(naryHead(c[0]), c.slice(1), depth);
            return mArgsOmml(c, depth);
        }
        case 'msub': { const h = naryHead(n); if (h) return naryOmml(h, [], depth); return `<m:sSub><m:e>${mArgsOmml(c[0] ? [c[0]] : [], depth)}</m:e>${mOf('sub', c[1], depth)}</m:sSub>`; }
        case 'msup': { const h = naryHead(n); if (h) return naryOmml(h, [], depth); return `<m:sSup><m:e>${mArgsOmml(c[0] ? [c[0]] : [], depth)}</m:e>${mOf('sup', c[1], depth)}</m:sSup>`; }
        case 'msubsup': { const h = naryHead(n); if (h) return naryOmml(h, [], depth); return `<m:sSubSup><m:e>${mArgsOmml(c[0] ? [c[0]] : [], depth)}</m:e>${mOf('sub', c[1], depth)}${mOf('sup', c[2], depth)}</m:sSubSup>`; }
        case 'mmultiscripts': {
            const pi = c.findIndex((x) => x.tag === 'mprescripts');
            const pre = pi >= 0 ? c.slice(pi + 1) : [];
            const post = pi >= 0 ? c.slice(1, pi) : c.slice(1);
            if (pre.length && !post.length) return `<m:sPre><m:sub>${mArgsOmml(pre[0] ? [pre[0]] : [], depth)}</m:sub><m:sup>${mArgsOmml(pre[1] ? [pre[1]] : [], depth)}</m:sup><m:e>${mArgsOmml(c[0] ? [c[0]] : [], depth)}</m:e></m:sPre>`;
            return `<m:sSubSup><m:e>${mArgsOmml(c[0] ? [c[0]] : [], depth)}</m:e>${mOf('sub', post[0], depth)}${mOf('sup', post[1], depth)}</m:sSubSup>`;
        }
        case 'mfrac': {
            const nb = a(n, 'linethickness') === '0';
            return `<m:f>${nb ? '<m:fPr><m:type m:val="noBin"/></m:fPr>' : ''}${mOf('num', c[0], depth)}${mOf('den', c[1], depth)}</m:f>`;
        }
        case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${mArgsOmml(c, depth)}</m:e></m:rad>`;
        case 'mroot': return `<m:rad>${mOf('deg', c[1], depth)}<m:e>${mArgsOmml(c[0] ? [c[0]] : [], depth)}</m:e></m:rad>`;
        case 'munderover': {
            const h = naryHead(n); if (h) return naryOmml(h, [], depth);
            return `<m:limUpp><m:e><m:limLow><m:e>${mArgsOmml(c[0] ? [c[0]] : [], depth)}</m:e>${mOf('lim', c[1], depth)}</m:limLow></m:e>${mOf('lim', c[2], depth)}</m:limUpp>`;
        }
        case 'munder': { const h = naryHead(n); if (h) return naryOmml(h, [], depth); return `<m:limLow><m:e>${mArgsOmml(c[0] ? [c[0]] : [], depth)}</m:e>${mOf('lim', c[1], depth)}</m:limLow>`; }
        case 'mover': {
            const h = naryHead(n); if (h) return naryOmml(h, [], depth);
            const ac = c[1] && c[1].tag === 'mo' ? hText(c[1]).trim() : '';
            if (a(n, 'accent') === 'true' && ac) {
                const chr = SPACING_TO_COMBINING[ac] || ac;
                return `<m:acc><m:accPr><m:chr m:val="${escapeAttr(chr)}"/></m:accPr><m:e>${mArgsOmml(c[0] ? [c[0]] : [], depth)}</m:e></m:acc>`;
            }
            return `<m:limUpp><m:e>${mArgsOmml(c[0] ? [c[0]] : [], depth)}</m:e>${mOf('lim', c[1], depth)}</m:limUpp>`;
        }
        case 'mtable': {
            const rows = c.filter((x) => x.tag === 'mtr');
            const cellsOf = (tr) => hEls(tr).filter((x) => x.tag === 'mtd');
            if (rows.length && rows.every((r) => cellsOf(r).length === 1)) {
                return `<m:eqArr>${rows.map((r) => `<m:e>${mArgsOmml(hEls(cellsOf(r)[0]), depth)}</m:e>`).join('')}</m:eqArr>`;
            }
            const cols = Math.max(1, ...rows.map((r) => cellsOf(r).length));
            return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${cols}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs></m:mPr>` +
                rows.map((r) => `<m:mr>${cellsOf(r).map((td) => `<m:e>${mArgsOmml(hEls(td), depth)}</m:e>`).join('')}</m:mr>`).join('') + '</m:m>';
        }
        case 'mtr': case 'mtd': case 'mstyle': case 'mpadded': case 'semantics': case 'math': return mArgsOmml(c, depth);
        default: return mArgsOmml(c, depth);
    }
}

/** <math> (nút từ htmlSanitize.parseHtml) → { xml } gồm m:oMath (hoặc m:oMathPara khi display="block"). */
function mathmlToOmml(node) {
    const inner = mArgsOmml(hEls(node), 0);
    const body = `<m:oMath>${inner}</m:oMath>`;
    return { xml: a(node, 'display') === 'block' ? `<m:oMathPara>${body}</m:oMathPara>` : body };
}

module.exports = { ommlToMathml, mathmlToOmml };

        },
        "wmf": function (module, exports, require, Buffer) {
// services/word/wmf.js — chuyển ảnh Windows Metafile (.wmf) → SVG, không dùng thư viện ngoài.
//
//  Vì sao cần: công thức viết bằng MathType / Equation Editor trong Word được lưu dưới dạng
//  "đối tượng OLE + ảnh xem trước .wmf". Trình duyệt không hiển thị được .wmf nên trước đây mọi công thức
//  dạng này biến mất khi tải file Word lên. WMF của MathType chỉ gồm chữ (Times New Roman / Symbol) và vài
//  nét kẻ → dựng lại thành SVG là đủ để hiển thị đúng và rõ ở mọi độ phóng.
//
//  Hỗ trợ: chữ (TextOut / ExtTextOut kèm khoảng cách từng ký tự), phông + đậm/nghiêng/gạch chân, màu chữ,
//  bảng mã Symbol → Unicode, đoạn thẳng, polyline, polygon, hình chữ nhật, elip, cung tròn, bút/cọ, SaveDC/RestoreDC.
//  Không hỗ trợ ảnh bitmap nhúng trong WMF (bỏ qua, không lỗi).
//  SVG đầu ra mang thuộc tính data-wmf (WMF gốc dạng base64) để khi xuất lại .docx có thể nhúng nguyên bản WMF.

const MAX_RECORDS = 40000;
const MAX_SVG_BYTES = 400 * 1024;

// Bảng mã phông Symbol (Adobe Symbol) → Unicode
const SYMBOL = (() => {
    const m = {};
    const set = (from, str) => { Array.from(str).forEach((ch, i) => { m[from + i] = ch; }); };
    set(0x20, ' !∀#∃%&∋()∗+,−./0123456789:;<=>?');
    set(0x40, '≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾');
    set(0x61, 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼');
    set(0xa0, '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…|―↵');
    set(0xc0, 'ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊⟨®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪');
    set(0xf1, '⟩∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭');
    return m;
})();

// Windows-1252: các mã 0x80–0x9F khác với Latin-1
const CP1252 = {
    0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š',
    0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—',
    0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ'
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n) => Math.round(n * 100) / 100;
const rgb = (b, o) => '#' + [b[o], b[o + 1], b[o + 2]].map((v) => (v < 16 ? '0' : '') + v.toString(16)).join('');

function decodeText(bytes, face, charset) {
    const symbolic = /symbol/i.test(face) && !/^mt\s*symbol/i.test(face) || charset === 2 && /^symbol$/i.test(face);
    let out = '';
    for (const c of bytes) {
        if (symbolic) out += SYMBOL[c] != null ? SYMBOL[c] : String.fromCharCode(c);
        else out += CP1252[c] != null ? CP1252[c] : String.fromCharCode(c);
    }
    return out;
}

function fontFamily(face) {
    const f = String(face || '').replace(/['"<>&\\]/g, '').trim();
    if (!f || /^(symbol|mt\s*extra|mt\s*symbol|mt\s*italic)/i.test(f)) return "'Times New Roman','Liberation Serif','Cambria Math','STIX Two Math',Times,serif";
    if (/times/i.test(f)) return "'Times New Roman','Liberation Serif',Times,serif";
    if (/arial|helvetica|calibri|tahoma|verdana/i.test(f)) return `'${f}','Liberation Sans',Arial,sans-serif`;
    if (/courier|consolas|mono/i.test(f)) return `'${f}','Liberation Mono','Courier New',monospace`;
    return `'${f}','Times New Roman','Liberation Serif',serif`;
}

/**
 * wmfToSvg(buf) → chuỗi SVG, hoặc null nếu không đọc được.
 * @param {Buffer} buf  nội dung file .wmf
 * @param {{embedSource?:boolean}} [opt]
 */
function wmfToSvg(buf, opt = {}) {
    try { return convert(buf, opt); } catch (_) { return null; }
}

function convert(buf, opt) {
    if (!buf || buf.length < 30) return null;
    const s16 = (o) => buf.readInt16LE(o);
    const u16 = (o) => buf.readUInt16LE(o);
    let off = 0, bbox = null, inch = 1440;
    if (buf.readUInt32LE(0) === 0x9ac6cdd7) {
        bbox = { l: s16(6), t: s16(8), r: s16(10), b: s16(12) };
        inch = u16(14) || 1440;
        off = 22;
    }
    const headerSize = u16(off + 2);
    if (u16(off) > 2 || headerSize < 9) return null;      // không phải WMF
    off += headerSize * 2;

    const win = { ox: 0, oy: 0, ex: 0, ey: 0, has: false };
    const objs = [];
    const addObj = (o) => { let i = objs.findIndex((x) => x == null); if (i < 0) i = objs.length; objs[i] = o; };
    let st = {
        font: null, pen: { style: 0, w: 1, color: '#000000' }, brush: { style: 1, color: '#000000' },
        color: '#000000', align: 0, fill: 'nonzero'
    };
    const stack = [];
    const cp = { x: 0, y: 0 };
    const out = [];
    let n = 0;

    const stroke = () => (st.pen.style === 5 ? 'stroke="none"' : `stroke="${st.pen.color}" stroke-width="${r2(Math.max(st.pen.w, 1))}" stroke-linecap="round" stroke-linejoin="round"`);
    const fill = () => (st.brush.style === 1 ? 'fill="none"' : `fill="${st.brush.color}" fill-rule="${st.fill}"`);
    const pt = (x, y) => r2(x) + ',' + r2(y);

    const drawText = (txtBytes, x, y, dx) => {
        const f = st.font || { h: -200, wt: 400, it: 0, ul: 0, face: 'Times New Roman', cs: 0 };
        const size = f.h < 0 ? -f.h : (f.h || 200) * 0.85;
        const text = decodeText(txtBytes, f.face, f.cs);
        if (!text.length) return 0;
        let a = st.align;
        if (a & 1) { x = cp.x; y = cp.y; }                    // TA_UPDATECP: vẽ tại vị trí hiện tại
        const vert = a & 24;
        if (vert === 0) y += size * 0.86;                     // TA_TOP → quy về đường cơ sở
        else if (vert === 8) y -= size * 0.22;                // TA_BOTTOM
        const chars = Array.from(text);
        let xs = '';
        let adv = 0;
        const hasDx = dx && dx.length >= txtBytes.length;
        if (hasDx) {
            const pos = []; let cx = x;
            for (let i = 0; i < chars.length; i++) { pos.push(r2(cx)); cx += dx[i] || 0; }
            adv = cx - x;
            xs = pos.join(' ');
        } else {
            adv = chars.length * size * 0.5;
            xs = r2(x);
        }
        let anchor = '';
        if (!hasDx) { const h = a & 6; if (h === 6) anchor = ' text-anchor="middle"'; else if (h === 2) anchor = ' text-anchor="end"'; }
        const attrs = [
            `x="${xs}"`, `y="${r2(y)}"`, `font-family="${esc(fontFamily(f.face))}"`, `font-size="${r2(size)}"`,
            `fill="${st.color}"`
        ];
        if (f.it) attrs.push('font-style="italic"');
        if (f.wt >= 600) attrs.push('font-weight="bold"');
        if (f.ul) attrs.push('text-decoration="underline"');
        out.push(`<text ${attrs.join(' ')}${anchor} xml:space="preserve">${esc(chars.join(''))}</text>`);
        if (a & 1) cp.x += adv;
        return adv;
    };

    const arcPath = (box, sx, sy, ex, ey) => {
        const cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2;
        const rx = Math.abs(box.r - box.l) / 2, ry = Math.abs(box.b - box.t) / 2;
        if (!rx || !ry) return '';
        const onEllipse = (px, py) => {
            const a = Math.atan2((py - cy) / ry, (px - cx) / rx);
            return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a), a };
        };
        const A = onEllipse(sx, sy), B = onEllipse(ex, ey);
        let ccw = A.a - B.a; while (ccw < 0) ccw += Math.PI * 2;
        return `M${pt(A.x, A.y)}A${r2(rx)},${r2(ry)} 0 ${ccw > Math.PI ? 1 : 0} 0 ${pt(B.x, B.y)}`;
    };

    while (off + 6 <= buf.length && n++ < MAX_RECORDS) {
        const size = buf.readUInt32LE(off), fn = u16(off + 4);
        if (size < 3) break;
        const p = off + 6;                                   // đầu tham số
        const end = off + size * 2;
        if (end > buf.length) break;
        switch (fn) {
            case 0x0000: off = buf.length; continue;         // META_EOF
            case 0x020b: win.oy = s16(p); win.ox = s16(p + 2); break;                       // SetWindowOrg
            case 0x020c: win.ey = s16(p); win.ex = s16(p + 2); win.has = true; break;        // SetWindowExt
            case 0x0209: st.color = rgb(buf, p); break;                                      // SetTextColor
            case 0x012e: st.align = u16(p); break;                                           // SetTextAlign
            case 0x0106: st.fill = u16(p) === 2 ? 'nonzero' : 'evenodd'; break;              // SetPolyFillMode
            case 0x001e: stack.push({ ...st }); break;                                       // SaveDC
            case 0x0127: { const k = s16(p); let c = k < 0 ? -k : 1; while (c-- > 0 && stack.length) st = stack.pop(); break; }
            case 0x02fb: {                                                                   // CreateFontIndirect
                let q = p + 18, e = q;
                while (e < end && buf[e] !== 0) e++;
                addObj({
                    t: 'font', h: s16(p), wt: s16(p + 8), it: buf[p + 10], ul: buf[p + 11], cs: buf[p + 13],
                    face: buf.toString('latin1', q, e)
                });
                break;
            }
            case 0x02fa: addObj({ t: 'pen', style: u16(p) & 0xf, w: Math.abs(s16(p + 2)), color: rgb(buf, p + 6) }); break;
            case 0x02fc: addObj({ t: 'brush', style: u16(p), color: rgb(buf, p + 2) }); break;
            case 0x02fd: case 0x00f7: case 0x01f9: addObj({ t: 'other' }); break;            // palette / region / pattern brush
            case 0x012d: {                                                                   // SelectObject
                const o = objs[u16(p)];
                if (o && o.t === 'font') st.font = o;
                else if (o && o.t === 'pen') st.pen = o;
                else if (o && o.t === 'brush') st.brush = o;
                break;
            }
            case 0x01f0: { const i = u16(p); if (i < objs.length) objs[i] = null; break; }   // DeleteObject
            case 0x0214: cp.y = s16(p); cp.x = s16(p + 2); break;                            // MoveTo
            case 0x0213: {                                                                   // LineTo
                const y = s16(p), x = s16(p + 2);
                if (st.pen.style !== 5) out.push(`<line x1="${r2(cp.x)}" y1="${r2(cp.y)}" x2="${r2(x)}" y2="${r2(y)}" ${stroke()}/>`);
                cp.x = x; cp.y = y; break;
            }
            case 0x0325: case 0x0324: {                                                      // Polyline / Polygon
                const c = s16(p); const pts = [];
                for (let i = 0; i < c && p + 2 + i * 4 + 4 <= end; i++) pts.push(pt(s16(p + 2 + i * 4), s16(p + 4 + i * 4)));
                if (pts.length > 1) out.push(fn === 0x0325
                    ? `<polyline points="${pts.join(' ')}" fill="none" ${stroke()}/>`
                    : `<polygon points="${pts.join(' ')}" ${fill()} ${stroke()}/>`);
                break;
            }
            case 0x0538: {                                                                   // PolyPolygon
                const np = s16(p); let q = p + 2 + np * 2, d = '';
                for (let k = 0; k < np; k++) {
                    const c = u16(p + 2 + k * 2);
                    for (let i = 0; i < c && q + 4 <= end; i++, q += 4) d += (i ? 'L' : 'M') + pt(s16(q), s16(q + 2));
                    d += 'Z';
                }
                if (d) out.push(`<path d="${d}" ${fill()} ${stroke()}/>`);
                break;
            }
            case 0x041b: case 0x0418: {                                                      // Rectangle / Ellipse
                const b = s16(p), r = s16(p + 2), t = s16(p + 4), l = s16(p + 6);
                out.push(fn === 0x041b
                    ? `<rect x="${r2(Math.min(l, r))}" y="${r2(Math.min(t, b))}" width="${r2(Math.abs(r - l))}" height="${r2(Math.abs(b - t))}" ${fill()} ${stroke()}/>`
                    : `<ellipse cx="${r2((l + r) / 2)}" cy="${r2((t + b) / 2)}" rx="${r2(Math.abs(r - l) / 2)}" ry="${r2(Math.abs(b - t) / 2)}" ${fill()} ${stroke()}/>`);
                break;
            }
            case 0x0817: {                                                                   // Arc
                const d = arcPath({ l: s16(p + 14), t: s16(p + 12), r: s16(p + 10), b: s16(p + 8) }, s16(p + 6), s16(p + 4), s16(p + 2), s16(p));
                if (d) out.push(`<path d="${d}" fill="none" ${stroke()}/>`);
                break;
            }
            case 0x0521: {                                                                   // TextOut
                const len = u16(p), padded = len + (len & 1);
                const y = s16(p + 2 + padded), x = s16(p + 4 + padded);
                drawText(buf.subarray(p + 2, p + 2 + len), x, y, null);
                break;
            }
            case 0x0a32: {                                                                   // ExtTextOut
                const y = s16(p), x = s16(p + 2), len = u16(p + 4), opts = u16(p + 6);
                let q = p + 8;
                if (opts & 0x6) q += 8;
                const txt = buf.subarray(q, q + len);
                q += len + (len & 1);
                let dx = null;
                if (q + len * 2 <= end) { dx = []; for (let i = 0; i < len; i++) dx.push(s16(q + i * 2)); }
                drawText(txt, x, y, dx);
                break;
            }
            default: break;                                                                  // Escape, SetBkMode, SetROP2, v.v. → bỏ qua
        }
        off = end;
    }

    if (!out.length) return null;
    let vx = win.ox, vy = win.oy, vw = win.ex, vh = win.ey;
    if (!win.has || !vw || !vh) {
        if (!bbox) return null;
        vx = bbox.l; vy = bbox.t; vw = bbox.r - bbox.l; vh = bbox.b - bbox.t;
    }
    if (vw < 0) { vx += vw; vw = -vw; }
    if (vh < 0) { vy += vh; vh = -vh; }
    if (!(vw > 0 && vh > 0)) return null;
    // kích thước tự nhiên (px CSS, 96dpi); nếu không có khung "placeable" thì quy ước 1 đơn vị = 1/inch
    const bw = bbox ? bbox.r - bbox.l : vw, bh = bbox ? bbox.b - bbox.t : vh;
    const wPx = Math.max(4, r2(Math.abs(bw) / inch * 96)), hPx = Math.max(4, r2(Math.abs(bh) / inch * 96));
    const src = opt.embedSource === false || buf.length > 96 * 1024 ? '' : ` data-wmf="${buf.toString('base64')}"`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r2(vx)} ${r2(vy)} ${r2(vw)} ${r2(vh)}" width="${wPx}" height="${hPx}" preserveAspectRatio="none"${src}>${out.join('')}</svg>`;
    return Buffer.byteLength(svg) > MAX_SVG_BYTES ? null : svg;
}

module.exports = { wmfToSvg, SYMBOL };

        },
        "docxToHtml": function (module, exports, require, Buffer) {
// services/word/docxToHtml.js — chuyển .docx (Word) → HTML sạch để soạn/xem như bản Word.
//
//  Hỗ trợ: đoạn văn + Heading/Title, chữ đậm/nghiêng/gạch chân/gạch ngang, màu chữ, tô nền,
//  phông + cỡ chữ, căn lề, thụt dòng, danh sách (bullet/số), bảng (gộp cột cơ bản), ảnh nhúng,
//  liên kết ngoài, công thức MathType (.wmf → SVG), hộp văn bản/đường nối/nét ink đặt tự do, ngắt trang, khổ giấy + lề. Không hỗ trợ: SmartArt, chart, macro, text box phức tạp…
//  Không dùng thư viện ngoài — tự đọc ZIP + XML của OOXML.

const { readZip } = require('./zip');
const { parseXml, local, escapeText, escapeAttr } = require('./xml');
const { ommlToMathml } = require('./omml');
const { wmfToSvg } = require('./wmf');

const { LANGS } = require('../../config/codeConfig');
const EMU_PER_PX = 9525;          // 1 px CSS = 9525 EMU
const TWIPS_PER_PX = 15;          // 1 px CSS = 15 twips (96dpi)
const MAX_HTML_BYTES = (LANGS.word && LANGS.word.maxHtmlBytes) || 40 * 1024 * 1024;

function elementChildren(n) { return ((n && n.children) || []).filter((c) => c && c.text == null && c.name); }
function kids(n, ln) { return elementChildren(n).filter((c) => local(c.name) === ln); }
function child(n, ln) { return kids(n, ln)[0] || null; }
function descendants(n, ln, out = []) {
    for (const c of elementChildren(n)) {
        if (local(c.name) === ln) out.push(c);
        descendants(c, ln, out);
    }
    return out;
}
function firstDesc(n, ln) { return descendants(n, ln, [])[0] || null; }
function attr(n, ln) {
    if (!n || !n.attrs) return undefined;
    if (Object.prototype.hasOwnProperty.call(n.attrs, ln)) return n.attrs[ln];
    for (const k of Object.keys(n.attrs)) if (local(k) === ln) return n.attrs[k];
    return undefined;
}
const valOf = (n) => (n ? attr(n, 'val') : undefined);
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const truthy = (v) => (v == null ? true : !/^(0|false|off|none|nil)$/i.test(String(v)));
const hex = (v) => {
    const s = String(v || '').replace(/^#/, '');
    return /^[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : (/^[0-9a-fA-F]{3}$/.test(s) ? s.split('').map((c) => c + c).join('').toUpperCase() : null);
};
const px = (tw) => Math.max(0, Math.round(num(tw) / TWIPS_PER_PX));

// ---------------------------------------------------------------- thuộc tính run / paragraph
let THEME_FONTS = {};      // { major, minor } đọc từ word/theme/theme1.xml của file đang chuyển
function readThemeFonts(zip) {
    const out = {};
    try {
        const root = parseXml(zip.text('word/theme/theme1.xml') || '');
        for (const k of ['major', 'minor']) {
            const f = firstDesc(root, k + 'Font'), latin = f && child(f, 'latin'), name = latin && attr(latin, 'typeface');
            if (name) out[k] = name;
        }
    } catch (_) { /* không có theme */ }
    return out;
}
function parseRunProps(rPr) {
    const p = {};
    if (!rPr) return p;
    const b = child(rPr, 'b');
    if (b && truthy(valOf(b))) p.bold = true;
    const i = child(rPr, 'i');
    if (i && truthy(valOf(i))) p.italic = true;
    const u = child(rPr, 'u');
    if (u && !/^(none|0|false)$/i.test(String(valOf(u) || 'single'))) p.underline = true;
    const st = child(rPr, 'strike');
    if (st && truthy(valOf(st))) p.strike = true;
    const dst = child(rPr, 'dstrike');
    if (dst && truthy(valOf(dst))) p.strike = true;
    const color = child(rPr, 'color');
    if (color) { const c = hex(valOf(color)); if (c) p.color = c; }
    const sz = child(rPr, 'sz') || child(rPr, 'szCs');
    if (sz) { const n = num(valOf(sz)); if (n > 0) p.sizePt = n / 2; }
    const fonts = child(rPr, 'rFonts');
    if (fonts) {
        // asciiTheme="minorHAnsi" / "majorHAnsi" (mặc định của Word) được ưu tiên hơn tên phông ghi trực tiếp
        const th = String(attr(fonts, 'asciiTheme') || attr(fonts, 'hAnsiTheme') || '');
        p.font = THEME_FONTS[th.slice(0, 5)] || attr(fonts, 'ascii') || attr(fonts, 'hAnsi') || attr(fonts, 'cs') || attr(fonts, 'eastAsia') || undefined;
    }
    const vanish = child(rPr, 'vanish'); if (vanish) p.vanish = truthy(valOf(vanish));
    const hl = child(rPr, 'highlight');
    if (hl) { const v = String(valOf(hl) || ''); if (v && !/^none$/i.test(v)) p.highlight = v; }
    const shd = child(rPr, 'shd');
    if (shd) { const c = hex(attr(shd, 'fill')); if (c && c !== 'FFFFFF') p.fill = c; }
    const va = child(rPr, 'vertAlign');
    if (va) { const v = String(valOf(va) || ''); if (v === 'superscript' || v === 'subscript') p.vertAlign = v; }
    const pos = child(rPr, 'position'); if (pos) { const n = num(valOf(pos)); if (n) p.position = n / 2; }
    const caps = child(rPr, 'caps'); if (caps && truthy(valOf(caps))) p.caps = true;
    const smallCaps = child(rPr, 'smallCaps'); if (smallCaps && truthy(valOf(smallCaps))) p.smallCaps = true;
    return p;
}

function parseParaProps(pPr) {
    const p = {};
    if (!pPr) return p;
    const ps = child(pPr, 'pStyle'); if (ps) p.styleId = valOf(ps);
    const jc = child(pPr, 'jc'); if (jc) p.align = String(valOf(jc) || '');
    const outline = child(pPr, 'outlineLvl'); if (outline) p.outlineLvl = num(valOf(outline), 9);
    const numPr = child(pPr, 'numPr');
    if (numPr) {
        const ilvl = child(numPr, 'ilvl'), numId = child(numPr, 'numId');
        if (numId) { p.numId = String(valOf(numId) || ''); p.ilvl = num(ilvl ? valOf(ilvl) : 0, 0); }
    }
    const ind = child(pPr, 'ind');
    if (ind) {
        const left = attr(ind, 'left') != null ? attr(ind, 'left') : attr(ind, 'start');
        if (left != null) p.indLeftTw = num(left);
        const right = attr(ind, 'right') != null ? attr(ind, 'right') : attr(ind, 'end');
        if (right != null) p.indRightTw = num(right);
        if (attr(ind, 'firstLine') != null) p.firstLineTw = num(attr(ind, 'firstLine'));
        if (attr(ind, 'hanging') != null) p.hangingTw = num(attr(ind, 'hanging'));
    }
    const spacing = child(pPr, 'spacing');
    if (spacing) {
        const after = attr(spacing, 'after'); if (after != null) p.afterTw = num(after);
        const before = attr(spacing, 'before'); if (before != null) p.beforeTw = num(before);
        const line = attr(spacing, 'line'); if (line != null) p.line = num(line);
        const rule = attr(spacing, 'lineRule'); if (rule != null) p.lineRule = String(rule);
    }
    const pbb = child(pPr, 'pageBreakBefore'); if (pbb && truthy(valOf(pbb))) p.pageBreakBefore = true;   // "Ngắt trang trước đoạn"
    const mark = child(pPr, 'rPr'); if (mark) p.markRun = parseRunProps(mark);    // định dạng dấu ¶: quyết định cỡ chữ của số/bullet và chiều cao dòng trống
    const ctxSp = child(pPr, 'contextualSpacing'); if (ctxSp) p.contextual = truthy(valOf(ctxSp));
    const shd = child(pPr, 'shd');
    if (shd) { const c = hex(attr(shd, 'fill')); if (c && c !== 'FFFFFF') p.fill = c; }
    const pBdr = child(pPr, 'pBdr');
    if (pBdr) p.hasBorder = true;
    const tr = rightTab(pPr); if (tr) p.tabR = tr;
    const tabs = kids(child(pPr, 'tabs'), 'tab').map((t) => ({ pos: num(attr(t, 'pos')), val: String(attr(t, 'val') || 'left'), leader: String(attr(t, 'leader') || 'none') }));
    if (tabs.length) p.tabs = tabs;
    return p;
}

// ---------------------------------------------------------------- styles / numbering / relationships
/** Tab căn PHẢI (mục lục…): { leader } — null nếu đoạn/style không khai báo. */
function rightTab(pPr) {
    const t = kids(child(pPr, 'tabs'), 'tab').find((x) => /^(right|end)$/.test(String(attr(x, 'val'))));
    return t ? { leader: String(attr(t, 'leader') || 'none') } : null;
}
/** Cắt HTML inline tại dấu \u0002, đóng/mở lại thẻ đang mở để hai nửa đều hợp lệ. */
function splitAtMark(html) {
    const i = html.lastIndexOf('\u0002'), a = html.slice(0, i), open = [];
    a.replace(/<(\/?)([a-zA-Z][\w-]*)[^>]*?(\/?)>/g, (m, end, tag, self) => {
        if (end) open.pop(); else if (!self && !/^(br|hr|img)$/i.test(tag)) open.push([m, tag]);
        return m;
    });
    return [a + open.slice().reverse().map((o) => '</' + o[1] + '>').join(''), open.map((o) => o[0]).join('') + html.slice(i + 1)];
}

function readStyles(zip) {
    const root = parseXml(zip.text('word/styles.xml') || '');
    const def = { run: {}, para: {} };
    const docDefaults = firstDesc(root, 'docDefaults');
    if (docDefaults) {
        const rDefault = firstDesc(docDefaults, 'rPrDefault');
        const pDefault = firstDesc(docDefaults, 'pPrDefault');
        if (rDefault) def.run = parseRunProps(firstDesc(rDefault, 'rPr'));
        if (pDefault) def.para = parseParaProps(firstDesc(pDefault, 'pPr'));
    }
    const styles = new Map();
    let defaultParaId = null;
    for (const st of descendants(root, 'style')) {
        const id = attr(st, 'styleId');
        if (!id) continue;
        styles.set(id, {
            id, type: attr(st, 'type') || 'paragraph', name: valOf(child(st, 'name')) || id,
            basedOn: valOf(child(st, 'basedOn')) || null,
            run: parseRunProps(child(st, 'rPr')), para: parseParaProps(child(st, 'pPr')), node: st
        });
        if ((attr(st, 'default') === '1' || attr(st, 'default') === 'true') && (attr(st, 'type') || 'paragraph') === 'paragraph') defaultParaId = id;
    }
    const cache = new Map();
    function resolve(id) {
        if (!id || !styles.has(id)) return { id: null, name: '', type: 'paragraph', run: {}, para: {} };
        if (cache.has(id)) return cache.get(id);
        const own = styles.get(id);
        const base = own.basedOn ? resolve(own.basedOn) : { run: {}, para: {} };
        const out = {
            id, name: own.name, type: own.type,
            run: { ...base.run, ...own.run }, para: { ...base.para, ...own.para }
        };
        if (base.para.tabs && own.para.tabs) out.para.tabs = base.para.tabs.concat(own.para.tabs);      // tab cộng dồn theo style
        cache.set(id, out);
        return out;
    }
    return { resolve, defaults: def, defaultParaId, styles };
}

function readNumbering(zip) {
    const xml = zip.text('word/numbering.xml');
    if (!xml) return { fmt: () => 'decimal', levels: () => [], level: () => ({ fmt: 'decimal', text: '', start: 1 }) };
    const root = parseXml(xml);
    const abstracts = new Map();
    for (const a of descendants(root, 'abstractNum')) {
        const id = attr(a, 'abstractNumId');
        const levels = [];
        for (const lvl of kids(a, 'lvl')) {
            const il = num(attr(lvl, 'ilvl'), 0);
            const fmt = valOf(child(lvl, 'numFmt')) || 'decimal';
            const text = valOf(child(lvl, 'lvlText')) || '';
            const start = num(valOf(child(lvl, 'start')), 1);
            const lpPr = child(lvl, 'pPr'), lind = lpPr ? child(lpPr, 'ind') : null;
            const lrf = child(child(lvl, 'rPr') || lvl, 'rFonts');
            const lleft = lind ? (attr(lind, 'left') != null ? attr(lind, 'left') : attr(lind, 'start')) : null;
            levels[il] = {
                fmt, text, start,
                isLgl: !!child(lvl, 'isLgl'),
                leftTw: lleft != null ? num(lleft) : null,
                hangingTw: lind && attr(lind, 'hanging') != null ? num(attr(lind, 'hanging')) : null,
                font: lrf ? (attr(lrf, 'ascii') || attr(lrf, 'hAnsi') || '') : ''
            };
        }
        abstracts.set(String(id), levels);
    }
    const nums = new Map(), overrides = new Map();
    for (const n of descendants(root, 'num')) {
        const id = attr(n, 'numId');
        const aid = valOf(child(n, 'abstractNumId'));
        if (id == null) continue;
        const levels = (abstracts.get(String(aid)) || []).slice();
        const restart = {};
        for (const o of kids(n, 'lvlOverride')) {
            const so = child(o, 'startOverride');
            if (so) restart[num(attr(o, 'ilvl'), 0)] = num(valOf(so), 1);
        }
        nums.set(String(id), levels);
        overrides.set(String(id), { abs: 'a' + aid, restart });
    }
    return {
        fmt: (numId, ilvl = 0) => {
            const levels = nums.get(String(numId));
            return (levels && levels[ilvl] && levels[ilvl].fmt) || 'decimal';
        },
        levels: (numId) => nums.get(String(numId)) || [],
        info: (numId) => overrides.get(String(numId)) || null,
        level: (numId, ilvl = 0) => { const l = nums.get(String(numId)); return (l && l[ilvl]) || { fmt: 'decimal', text: '', start: 1 }; }
    };
}

function readRels(zip, part) {
    const root = parseXml(zip.text(part ? 'word/_rels/' + part + '.rels' : 'word/_rels/document.xml.rels') || '');
    const map = new Map();
    for (const r of descendants(root, 'Relationship')) {
        const id = attr(r, 'Id'); if (!id) continue;
        map.set(id, { target: attr(r, 'Target') || '', mode: attr(r, 'TargetMode') || '', type: attr(r, 'Type') || '' });
    }
    return map;
}

function normalizePart(p) {
    const out = [];
    for (const s of String(p || '').replace(/\\/g, '/').split('/')) {
        if (!s || s === '.') continue;
        if (s === '..') out.pop(); else out.push(s);
    }
    return out.join('/');
}
function relTargetPath(rel) {
    if (!rel || !rel.target) return null;
    if (/^[a-z]+:/i.test(rel.target)) return null;
    return normalizePart(rel.target.startsWith('/') ? rel.target.slice(1) : 'word/' + rel.target);
}

// ---------------------------------------------------------------- ảnh
const IMAGE_MIME = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    bmp: 'image/bmp', webp: 'image/webp'
};
const LEN_PX = { pt: 96 / 72, px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pc: 16 };
function cssLenPx(v) {
    const m = /^\s*(-?[\d.]+)\s*(pt|px|in|cm|mm|pc)?\s*$/i.exec(String(v || ''));
    return m ? Number(m[1]) * LEN_PX[(m[2] || 'px').toLowerCase()] : 0;
}
function styleMap(str) {
    const o = {};
    for (const part of String(str || '').split(';')) { const i = part.indexOf(':'); if (i > 0) o[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim(); }
    return o;
}
const textOf = (n) => ((n && n.children) || []).map((x) => x.text || '').join('');
const toB64Svg = (svg) => 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64');

/** Kích thước ảnh (px): DrawingML extent → VML style (đối tượng OLE/MathType) → dxaOrig/dyaOrig. */
function imageSize(xmlNode) {
    const extent = firstDesc(xmlNode, 'extent') || firstDesc(xmlNode, 'ext');
    if (extent && num(attr(extent, 'cx')) > 0) return { w: num(attr(extent, 'cx')) / EMU_PER_PX, h: num(attr(extent, 'cy')) / EMU_PER_PX };
    const shape = firstDesc(xmlNode, 'shape');
    if (shape) {
        const st = styleMap(attr(shape, 'style'));
        const w = cssLenPx(st.width), h = cssLenPx(st.height);
        if (w > 0) return { w, h };
    }
    const dx = num(attr(xmlNode, 'dxaOrig')), dy = num(attr(xmlNode, 'dyaOrig'));
    if (dx > 0) return { w: dx / TWIPS_PER_PX, h: dy / TWIPS_PER_PX };
    return { w: 0, h: 0 };
}

function imageSrc(xmlNode, ctx) {
    let rid = null;
    const blip = firstDesc(xmlNode, 'blip');
    if (blip) rid = attr(blip, 'embed') || attr(blip, 'link') || null;
    if (!rid) {
        const imagedata = firstDesc(xmlNode, 'imagedata');
        if (imagedata) rid = attr(imagedata, 'id') || null;
    }
    if (!rid) return null;
    const part = relTargetPath(ctx.rels.get(String(rid)));
    if (!part) return null;
    let cached = ctx.images.get(part);
    if (cached === undefined) {
        const buf = ctx.zip.get(part);
        const ext = String(part).split('.').pop().toLowerCase();
        cached = null;
        if (buf && buf.length <= 6 * 1024 * 1024) {
            if (IMAGE_MIME[ext]) cached = `data:${IMAGE_MIME[ext]};base64,${buf.toString('base64')}`;
            else if (ext === 'wmf') { const svg = wmfToSvg(buf); if (svg) cached = toB64Svg(svg); }   // công thức MathType, hình vẽ cũ
        }
        ctx.images.set(part, cached);
    }
    return cached;
}

function imageFrom(xmlNode, ctx) {
    const src = imageSrc(xmlNode, ctx);
    if (!src) return null;
    const { w: cw, h: ch } = imageSize(xmlNode);
    const w = cw > 0 ? Math.max(4, Math.round(cw)) : 480;
    const h = ch > 0 ? Math.max(4, Math.round(ch)) : 0;
    // mô tả ảnh (nếu Word có) → alt; khi tách ảnh sẽ thành phần tên file anh-001-<mô-tả>
    const docPr = firstDesc(xmlNode, 'docPr');
    const alt = docPr ? String(attr(docPr, 'descr') || '').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    return `<img src="${src}" alt="${escapeAttr(alt)}" style="width:${w}px${h ? ';height:' + h + 'px' : ''};max-width:100%;height:auto">`;
}

// ---------------------------------------------------------------- render
// Phông cũ của Việt Nam (.VnTime, VNI-Times, .VnArial...) và phông Word không có trên máy xem → thêm phương án thay thế cùng kiểu để chữ không rơi về phông sans mặc định
const FONT_FALLBACK = [
    [/^\.?vn(time|bookman|century|centurys|palatin)|^vni-(times|book|century|palatino|garamond)|times|georgia|garamond|cambria|palatino|bookman|century|minion|serif$/i, '"Times New Roman", Times, "Liberation Serif", serif'],
    [/^\.?vn(arial|helvet|avant|sans)|^vni-(helve|avant)|arial|helvetica|calibri|aptos|segoe|tahoma|verdana|trebuchet|roboto/i, 'Arial, "Liberation Sans", Helvetica, sans-serif'],
    [/courier|consolas|mono|lucida console/i, '"Courier New", Consolas, monospace']
];
function cssFont(f) {
    const name = String(f || '').replace(/['"\\;{}<>]/g, '').trim();
    if (!name) return '';
    const hit = FONT_FALLBACK.find((x) => x[0].test(name));
    return hit ? `'${name}',${hit[1]}`.replace(/"/g, "'") : `'${name}'`;
}
function preserveSpaces(s) {
    let t = escapeText(s);
    t = t.replace(/ {2,}/g, (m) => '\u00a0'.repeat(m.length));
    t = t.replace(/^ /, '\u00a0').replace(/ $/, '\u00a0');
    return t;
}
const HIGHLIGHT = {
    yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff',
    red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080',
    darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000'
};

function wrapRun(inner, p) {
    if (!inner) return '';
    let html = inner;
    if (p.caps) html = html.replace(/(>|^)([^<]*)(?=<|$)/g, (m, a, b) => a + b.toLocaleUpperCase('vi'));
    if (p.smallCaps) html = `<span style="font-variant:small-caps">${html}</span>`;
    const st = [];
    if (p.font) st.push('font-family:' + cssFont(p.font));
    if (p.sizePt) st.push('font-size:' + Math.round(p.sizePt * 100) / 100 + 'pt');
    if (p.color) st.push('color:#' + p.color);
    if (p.position) st.push('vertical-align:' + Math.round(p.position * 100) / 100 + 'pt');
    if (p.highlight) st.push('background-color:' + (HIGHLIGHT[p.highlight] || p.highlight));
    else if (p.fill) st.push('background-color:#' + p.fill);
    if (st.length) html = `<span style="${escapeAttr(st.join(';'))}">${html}</span>`;
    if (p.bold) html = `<strong>${html}</strong>`;
    if (p.italic) html = `<em>${html}</em>`;
    if (p.underline) html = `<u>${html}</u>`;
    if (p.strike) html = `<s>${html}</s>`;
    if (p.vertAlign === 'superscript') html = `<sup>${html}</sup>`;
    if (p.vertAlign === 'subscript') html = `<sub>${html}</sub>`;
    return html;
}

// ---------------------------------------------------------------- hình đặt tự do (hộp văn bản, đường nối, ink)
const SCHEME = { tx1: '000000', dk1: '000000', bg1: 'FFFFFF', lt1: 'FFFFFF', tx2: '44546A', bg2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47' };
function colorOf(n) {
    if (!n) return null;
    const c = firstDesc(n, 'srgbClr') || firstDesc(n, 'scrgbClr') || firstDesc(n, 'schemeClr') || firstDesc(n, 'sysClr');
    if (!c) return null;
    const ln = local(c.name);
    if (ln === 'srgbClr') return hex(attr(c, 'val'));
    if (ln === 'scrgbClr') return [attr(c, 'r'), attr(c, 'g'), attr(c, 'b')].map((v) => ('0' + Math.max(0, Math.min(255, Math.round(num(v) / 100000 * 255))).toString(16)).slice(-2)).join('').toUpperCase();
    if (ln === 'sysClr') return hex(attr(c, 'lastClr')) || '000000';
    return SCHEME[attr(c, 'val')] || '000000';
}
const emuPx = (v) => Math.round(num(v) / EMU_PER_PX * 10) / 10;

/** Vị trí neo của hình (wp:anchor). float=true khi có thể đặt tuyệt đối theo đoạn văn (không bọc chữ). */
function anchorInfo(node, ctx) {
    const a = firstDesc(node, 'anchor');
    if (!a) return null;
    const ext = child(a, 'extent');
    const info = { w: ext ? emuPx(attr(ext, 'cx')) : 0, h: ext ? emuPx(attr(ext, 'cy')) : 0, float: false };
    const ph = child(a, 'positionH'), pv = child(a, 'positionV');
    const hOff = ph && child(ph, 'posOffset'), vOff = pv && child(pv, 'posOffset');
    const hRel = (ph && attr(ph, 'relativeFrom')) || 'column', vRel = (pv && attr(pv, 'relativeFrom')) || 'paragraph';
    if (!child(a, 'wrapNone') || !hOff || !vOff || !(vRel === 'paragraph' || vRel === 'line')) return info;
    let left = emuPx(textOf(hOff));
    if (hRel === 'page') left -= (ctx.page && ctx.page.marginsPx.left) || 0;
    else if (!/^(column|margin|leftMargin|insideMargin|character)$/.test(hRel)) return info;
    info.left = left; info.top = emuPx(textOf(vOff));
    info.z = attr(a, 'behindDoc') === '1' ? -1 : 1;
    info.float = info.w > 0 && info.h > 0;
    return info;
}
function floatDiv(info, inner, box, extraStyle, pad) {
    const st = ['position:absolute', `left:${Math.round((info.left - (pad || 0)) * 10) / 10}px`, `top:${Math.round((info.top - (pad || 0)) * 10) / 10}px`, `z-index:${info.z}`];
    if (box) st.push(`width:${Math.round(info.w)}px`, `min-height:${Math.round(info.h)}px`);
    if (extraStyle) st.push(extraStyle);
    return `<div class="word-float" style="${escapeAttr(st.join(';'))}">${inner}</div>`;
}

/** Hình khối/đường nối (wps:wsp không chứa chữ) → SVG. */
function shapeSvg(wsp, w, h) {
    const spPr = child(wsp, 'spPr');
    if (!spPr) return null;
    const geom = child(spPr, 'prstGeom');
    const prst = geom ? attr(geom, 'prst') : '';
    if (!prst) return null;
    const xfrm = child(spPr, 'xfrm');
    const flipH = xfrm && attr(xfrm, 'flipH') === '1', flipV = xfrm && attr(xfrm, 'flipV') === '1';
    const ln = child(spPr, 'ln'), styleEl = child(wsp, 'style');
    let color = null, lw = 1, drawn = true;
    if (ln && child(ln, 'noFill')) drawn = false;
    else {
        if (ln) { const sf = child(ln, 'solidFill'); color = sf ? colorOf(sf) : null; if (attr(ln, 'w') != null) lw = Math.max(0.75, emuPx(attr(ln, 'w'))); }
        if (!color) { const ref = styleEl && firstDesc(styleEl, 'lnRef'); color = (ref && colorOf(ref)) || '000000'; }
    }
    const sfill = child(spPr, 'solidFill'), fillC = sfill ? colorOf(sfill) : null;
    const pad = 8, W = Math.max(w, 0.1), H = Math.max(h, 0.1);
    const adj = (() => { const g = geom && firstDesc(geom, 'gd'); const m = g && /(-?\d+)/.exec(String(attr(g, 'fmla') || '')); return m ? num(m[1]) / 100000 : 0.5; })();
    let d = '', shape = '';
    if (/^(line|straightConnector1)$/.test(prst)) d = `M0,0L${W},${H}`;
    else if (/^bentConnector2$/.test(prst)) d = `M0,0H${W}V${H}`;
    else if (/^bentConnector\d$/.test(prst)) { const x1 = W * adj; d = `M0,0H${x1}V${H}H${W}`; }
    else if (/^curvedConnector\d$/.test(prst)) d = `M0,0C${W * adj},0 ${W * adj},${H} ${W},${H}`;
    else if (prst === 'ellipse') shape = `<ellipse cx="${W / 2}" cy="${H / 2}" rx="${W / 2}" ry="${H / 2}"`;
    else if (prst === 'roundRect') shape = `<rect width="${W}" height="${H}" rx="${Math.min(W, H) * 0.16}"`;
    else if (/^(rect|flowChartProcess)$/.test(prst)) shape = `<rect width="${W}" height="${H}"`;
    else if (prst === 'rightArrow') shape = `<polygon points="0,${H * 0.25} ${W * 0.6},${H * 0.25} ${W * 0.6},0 ${W},${H / 2} ${W * 0.6},${H} ${W * 0.6},${H * 0.75} 0,${H * 0.75}"`;
    else return null;
    const head = ln && child(ln, 'headEnd'), tail = ln && child(ln, 'tailEnd');
    const hasArrow = (e) => e && attr(e, 'type') && attr(e, 'type') !== 'none';
    const col = '#' + (color || '000000');
    let defs = '', ends = '';
    const mk = (id, rev) => `<marker id="${id}" viewBox="0 0 10 10" refX="${rev ? 1 : 9}" refY="5" markerWidth="${4 + lw}" markerHeight="${4 + lw}" markerUnits="userSpaceOnUse" orient="auto"><path d="${rev ? 'M10,0L0,5L10,10Z' : 'M0,0L10,5L0,10Z'}" fill="${col}"/></marker>`;
    if (hasArrow(head)) { defs += mk('s', true); ends += ' marker-start="url(#s)"'; }
    if (hasArrow(tail)) { defs += mk('e', false); ends += ' marker-end="url(#e)"'; }
    const paint = `fill="${fillC && !d ? '#' + fillC : 'none'}" stroke="${drawn ? col : 'none'}" stroke-width="${lw}"`;
    const body = d ? `<path d="${d}" ${paint}${ends}/>` : `${shape} ${paint}/>`;
    const tr = `translate(${pad} ${pad})` + (flipH || flipV ? ` translate(${flipH ? W : 0} ${flipV ? H : 0}) scale(${flipH ? -1 : 1} ${flipV ? -1 : 1})` : '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W + pad * 2} ${H + pad * 2}" width="${W + pad * 2}" height="${H + pad * 2}">${defs ? '<defs>' + defs + '</defs>' : ''}<g transform="${tr}">${body}</g></svg>`;
    return { src: toB64Svg(svg), pad, w: W + pad * 2, h: H + pad * 2, rot: xfrm ? num(attr(xfrm, 'rot')) / 60000 : 0 };
}

/** Hình trong run: ảnh → <img>; hộp văn bản (w:txbxContent) → khối đặt tự do hoặc .word-textbox; đường nối/ink → SVG/ảnh.
 *  fb = nhánh Fallback của mc:AlternateContent (dùng khi nhánh chính là ink/đối tượng không dựng được). */
/** Đối tượng VML/OLE (MathType...) đặt tự do: <v:shape style="position:absolute;margin-left:…;margin-top:…"> — toạ độ tính từ lề cột chữ và đỉnh đoạn, y như Word. */
function vmlFloat(node, ctx) {
    const sh = firstDesc(node, 'shape');
    if (!sh) return null;
    const st = styleMap(attr(sh, 'style'));
    if (!/^absolute$/i.test(st.position || '')) return null;
    if (st['mso-position-horizontal'] && !/^(absolute|left)$/i.test(st['mso-position-horizontal'])) return null;   // căn giữa/phải theo trang: không đủ dữ liệu để đặt chính xác
    if (st['mso-position-vertical'] && !/^(absolute|inline)$/i.test(st['mso-position-vertical'])) return null;
    const vr = String(st['mso-position-vertical-relative'] || 'text').toLowerCase();
    if (vr === 'page') return null;
    const hr = String(st['mso-position-horizontal-relative'] || 'text').toLowerCase();
    let left = cssLenPx(st['margin-left'] != null ? st['margin-left'] : st.left);
    const top = cssLenPx(st['margin-top'] != null ? st['margin-top'] : st.top);
    if (hr === 'page' && ctx.page && ctx.page.marginsPx) left -= ctx.page.marginsPx.left;
    const w = cssLenPx(st.width), h = cssLenPx(st.height);
    const z = num(st['z-index'], 1) < 0 ? -1 : 1;
    return { float: true, left, top, w, h, z };
}

function drawingHtml(node, ctx, fb) {
    const boxes = [];
    (function find(n) {
        for (const c of elementChildren(n)) {
            if (local(c.name) === 'txbxContent') boxes.push(c);
            else find(c);
        }
    })(node);
    const info = anchorInfo(node, ctx);
    if (boxes.length) {
        const rendered = [];
        for (const b of boxes) {
            const sb = ctx.boxes, sf = ctx.floats; ctx.boxes = []; ctx.floats = [];
            const inner = renderBlocks(elementChildren(b), ctx);
            ctx.boxes = sb; ctx.floats = sf;
            if (inner) rendered.push(inner);
        }
        if (!rendered.length) return '';
        const wsp = firstDesc(node, 'wsp');
        if (info && info.float && rendered.length === 1 && wsp) {
            const spPr = child(wsp, 'spPr'), body = child(wsp, 'bodyPr'), ln = spPr && child(spPr, 'ln');
            const ins = (k, d) => emuPx(body && attr(body, k) != null ? attr(body, k) : d);
            const x = [];
            x.push(`padding:${ins('tIns', 45720)}px ${ins('rIns', 91440)}px ${ins('bIns', 45720)}px ${ins('lIns', 91440)}px`);
            const sf = spPr && child(spPr, 'solidFill'); if (sf && colorOf(sf)) x.push('background-color:#' + colorOf(sf));
            if (ln && !child(ln, 'noFill') && child(ln, 'solidFill')) x.push(`border:${Math.max(1, emuPx(attr(ln, 'w') || 9525))}px solid #${colorOf(child(ln, 'solidFill')) || '000000'}`);
            ctx.floats.push(floatDiv(info, rendered[0], true, x.join(';')));
        } else {
            for (const r of rendered) ctx.boxes.push('<div class="word-textbox">' + r + '</div>');
        }
        return '';
    }
    const wsp = firstDesc(node, 'wsp');
    if (wsp && !firstDesc(node, 'blip')) {
        const w = info ? info.w : imageSize(node).w, h = info ? info.h : imageSize(node).h;
        const sh = shapeSvg(wsp, w, h);
        if (!sh) return '';
        const img = `<img src="${sh.src}" alt="" style="width:${Math.round(sh.w)}px;height:${Math.round(sh.h)}px;max-width:none">`;
        if (info && info.float) {
            ctx.floats.push(floatDiv(info, img, false, sh.rot ? `transform:rotate(${Math.round(sh.rot * 10) / 10}deg)` : '', sh.pad));
            return '';
        }
        return img;
    }
    let img = imageFrom(node, ctx);
    if (!img && fb) img = imageFrom(fb, ctx);                 // ink (nét viết tay): Word kèm sẵn ảnh dự phòng
    if (!img) return '';
    if (info && info.float) { ctx.floats.push(floatDiv(info, img.replace(/;max-width:100%;height:auto/, ';max-width:none'), false, '')); return ''; }
    const vf = !info ? vmlFloat(node, ctx) : null;
    if (vf) {
        const sz = imageSize(node);
        ctx.floats.push(floatDiv(vf, img.replace(/;max-width:100%;height:auto/, `;max-width:none;height:${Math.round(sz.h) || 'auto'}${sz.h ? 'px' : ''}`), false, ''));
        return '';
    }
    return img;
}

// Wingdings/Symbol: mã PUA (F0xx) → ký tự Unicode thường gặp (mũi tên, tương đương…)
const WINGDINGS = { 0xe7: '←', 0xe8: '→', 0xe9: '↑', 0xea: '↓', 0xf0: '⇨', 0xf1: '⇦', 0xf3: '⇔', 0xfb: '✗', 0xfc: '✓', 0x6c: '●', 0x6e: '■', 0xa7: '▪', 0xd8: '➢', 0xfe: '☑', 0x71: '❑' };
function symChar(font, code) {
    const lo = code & 0xff;
    if (/wingdings/i.test(String(font || ''))) return WINGDINGS[lo] || (lo >= 0x20 && lo < 0x7f && code < 0x100 ? String.fromCharCode(code) : '•');
    if (/^symbol$/i.test(String(font || ''))) { const m = require('./wmf').SYMBOL[lo]; if (m) return m; }
    return String.fromCharCode(code);
}

const fieldKind = (instr) => { const m = /^\s*(PAGE|NUMPAGES)\b/i.exec(String(instr || '')); return m ? m[1].toLowerCase() : null; };
const fieldSpan = (kind, html) => `<span class="mn-f-${kind}">${html}</span>`;

function renderRun(run, ctx, baseProps) {
    const rPr = child(run, 'rPr');
    const rs = valOf(child(rPr || run, 'rStyle'));
    const charStyle = rs && ctx.styles.styles.has(rs) ? ctx.styles.resolve(rs).run : {};
    const props = { ...baseProps, ...charStyle, ...parseRunProps(rPr) };
    if (ctx.fidelity && props.vanish) return '';      // chữ ẩn: Word không hiện / không in
    const parts = [];
    for (const c of elementChildren(run)) {
        const ln = local(c.name);
        const fs = ctx.fields;   // chỉ có khi dựng đầu/chân trang ở chế độ Chuẩn Word
        if (fs && ln === 'fldChar') {
            const t = attr(c, 'fldCharType');
            if (t === 'begin') fs.push({ instr: '', done: false });
            else if (t === 'end') { const x = fs.pop(); const k = x && fieldKind(x.instr); if (k && !x.done) parts.push(fieldSpan(k, '1')); }
        } else if (fs && ln === 'instrText' && fs.length) fs[fs.length - 1].instr += c.children.map((x) => x.text || '').join('');
        else if (ln === 't') {
            const text = preserveSpaces(c.children.map((x) => x.text || '').join(''));
            const x = fs && fs[fs.length - 1], k = x && fieldKind(x.instr);
            if (k) { if (!x.done) parts.push(fieldSpan(k, text)); x.done = true; } else parts.push(text);
        }
        else if (ln === 'tab') parts.push('<span class="word-tab">\t</span>');
        else if (ln === 'br') parts.push(attr(c, 'type') === 'page' ? '<hr class="word-pagebreak">' : attr(c, 'type') === 'column' && ctx.inCols ? COLBREAK : '<br>');
        else if (ln === 'cr') parts.push('<br>');
        else if (ctx.notes && (ln === 'footnoteReference' || ln === 'endnoteReference')) {
            const kind = ln.slice(0, -'Reference'.length), no = ctx.notes.filter((x) => x.kind === kind).length + 1;
            const mark = kind === 'footnote' ? String(no) : roman(no);
            ctx.notes.push({ kind, id: String(attr(c, 'id')), mark });
            parts.push('<sup>' + mark + '</sup>');
        } else if (ctx.noteMark && (ln === 'footnoteRef' || ln === 'endnoteRef')) parts.push('<sup>' + ctx.noteMark + '</sup>');
        else if (ln === 'noBreakHyphen') parts.push('-');
        else if (ln === 'sym') {
            const code = parseInt(attr(c, 'char') || '', 16);
            if (Number.isFinite(code)) parts.push(escapeText(symChar(attr(c, 'font'), code)));
        } else if (ln === 'drawing' || ln === 'pict' || ln === 'object') {
            const img = drawingHtml(c, ctx); if (img) parts.push(img);
        } else if (ln === 'AlternateContent') {
            // Word ghi cùng một hình 2 lần: Choice (DrawingML) + Fallback (VML) → chỉ lấy một nhánh để khỏi nhân đôi;
            // nếu Choice không dựng được (vd. ink, SmartArt) thì dùng Fallback.
            const choice = elementChildren(c).find((x) => local(x.name) === 'Choice');
            const fallback = elementChildren(c).find((x) => local(x.name) === 'Fallback');
            const pick = choice || fallback;
            const before = parts.length + ctx.floats.length + ctx.boxes.length;
            const fbShape = fallback ? firstDesc(fallback, 'pict') || firstDesc(fallback, 'object') : null;
            if (pick) for (const d of elementChildren(pick)) {
                const l2 = local(d.name);
                if (l2 === 'drawing' || l2 === 'pict' || l2 === 'object') { const img = drawingHtml(d, ctx, choice ? fbShape : null); if (img) parts.push(img); }
            }
            if (choice && fallback && before === parts.length + ctx.floats.length + ctx.boxes.length) {
                for (const d of elementChildren(fallback)) {
                    const l2 = local(d.name);
                    if (l2 === 'drawing' || l2 === 'pict' || l2 === 'object') { const img = drawingHtml(d, ctx); if (img) parts.push(img); }
                }
            }
        }
    }
    return wrapRun(parts.join(''), props);
}

function renderInline(n, ctx, baseProps) {
    let out = '';
    for (const c of elementChildren(n)) {
        const ln = local(c.name);
        if (ln === 'r') out += renderRun(c, ctx, baseProps);
        else if (ln === 'hyperlink') {
            const rel = ctx.rels.get(String(attr(c, 'id') || ''));
            const href = rel && rel.target && /^(https?:|mailto:|tel:)/i.test(rel.target) ? rel.target : null;
            const inner = renderInline(c, ctx, baseProps);
            out += href ? `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner;
        } else if (ln === 'fldSimple' && ctx.fields && fieldKind(attr(c, 'instr'))) {
            out += fieldSpan(fieldKind(attr(c, 'instr')), renderInline(c, ctx, baseProps) || '1');
        } else if (ln === 'ins' || ln === 'smartTag' || ln === 'sdt' || ln === 'sdtContent' || ln === 'customXml' || ln === 'fldSimple' || ln === 'dir' || ln === 'bdo') {
            out += renderInline(c, ctx, baseProps);
        } else if (ln === 'del') {
            /* bỏ phần đã xoá (tracked changes) */
        } else if (ln === 'oMath' || ln === 'oMathPara') {
            out += ommlToMathml(c);            // công thức → MathML (giữ chỉ số trên/dưới, phân số, ma trận, vector…)
        }
    }
    return out;
}

function paragraphInfo(p, ctx) {
    const own = parseParaProps(child(p, 'pPr'));
    // Đoạn không ghi pStyle vẫn dùng style mặc định (Normal) của file — Word áp đúng như vậy (vd Normal: after=0, giãn dòng đơn)
    const styleId = own.styleId || ctx.styles.defaultParaId;
    const style = styleId ? ctx.styles.resolve(styleId) : { name: '', run: {}, para: {} };
    const para = { ...ctx.styles.defaults.para, ...(ctx.tblPara || {}), ...style.para, ...own };
    const run = { ...ctx.styles.defaults.run, ...(ctx.tblRun || {}), ...style.run };
    const name = String(style.name || '');
    const sid = String(own.styleId || '');
    const hm = /(?:heading|tieude|tiêu đề|tieu de)\s*([1-6])/i.exec(name + ' ' + sid);
    let tag = 'p', cls = '';
    if (hm) tag = 'h' + Math.min(6, Math.max(1, Number(hm[1])));
    else if (/^(title|tiêu đề|tieu de)$/i.test(name) || /^Title$/i.test(sid)) { tag = 'h1'; cls = 'word-title'; }
    else if (/^subtitle$/i.test(name) || /^Subtitle$/i.test(sid)) { tag = 'h2'; cls = 'word-subtitle'; }
    else if (/quote/i.test(name)) tag = 'blockquote';
    else if (/^(pre|mã|code)$/i.test(name) || /^HTMLPreformatted$/i.test(sid)) { tag = 'pre'; cls = 'word-pre'; }
    let level = para.outlineLvl;
    if (!hm && level != null && level >= 0 && level <= 5) tag = 'h' + (level + 1);
    // Danh sách khai báo trong STYLE (vd "List Bullet", "List Number") chứ không ở đoạn → vẫn là danh sách
    if (own.numId == null && !hm && tag === 'p' && style.para && style.para.numId != null && style.para.numId !== '0' && /list|bullet|number|danh sách|danh sach/i.test(name + ' ' + sid)) {
        own.numId = style.para.numId;
        own.ilvl = style.para.ilvl || 0;
    }
    return { own, para, run, tag, cls };
}

let FID_NOW = false;      // đặt bởi convertDocx: chế độ "Chuẩn Word"
/** Word: "đơn" = 1 × chiều cao dòng tự nhiên của phông (Times/Arial ≈ 1,15; Calibri ≈ 1,22) — CSS line-height:1 thấp hơn nên phải nhân hệ số. */
function naturalLh(font) {
    const f = String(font || '').toLowerCase();
    if (/calibri|carlito/.test(f)) return 1.22;
    if (/cambria/.test(f)) return 1.17;
    if (/aptos/.test(f)) return 1.2;
    if (/consolas|courier|mono/.test(f)) return 1.17;
    return 1.15;
}
function paraStyleAttr(info, forList, hasText) {
    const p = info.para, st = [];
    const align = String(p.align || '').toLowerCase();
    if (align === 'center') st.push('text-align:center');
    else if (align === 'right' || align === 'end') st.push('text-align:right');
    else if (align === 'both' || align === 'justify' || align === 'distribute') st.push('text-align:justify');
    const left = p.indLeftTw != null ? p.indLeftTw : null;
    if (!forList) {          // mục danh sách: thụt lề do <ul>/<ol>/<li> lo (theo numbering.xml), không áp lại ở đây
        if (left != null) st.push('margin-left:' + px(left) + 'px');
        if (p.firstLineTw != null) st.push('text-indent:' + px(p.firstLineTw) + 'px');
        else if (p.hangingTw != null) st.push('text-indent:-' + px(p.hangingTw) + 'px');
    }
    if (p.indRightTw != null) st.push('margin-right:' + px(p.indRightTw) + 'px');
    // cỡ chữ + phông của dấu ¶ (Word dùng cho số thứ tự / bullet và dòng trống)
    const mk = p.markRun || {};
    let fsz = mk.sizePt || (info.run && info.run.sizePt);
    // Chuẩn Word: đoạn CÓ chữ thì dấu ¶ cỡ to không được kéo giãn mọi dòng của đoạn
    if (FID_NOW && hasText && fsz) fsz = Math.min(fsz, (info.run && info.run.sizePt) || 12);   // 12pt = cỡ nền của khung
    if (fsz) st.push('font-size:' + Math.round(fsz * 100) / 100 + 'pt');
    const ffam = mk.font || (info.run && info.run.font);
    if (ffam) st.push('font-family:' + cssFont(ffam));
    if (p.fill) st.push('background-color:#' + p.fill);
    if (p.hasBorder) st.push('border-bottom:1px solid #cbd5e1');
    // Khoảng cách đoạn + giãn dòng đúng như Word (twips ÷ 20 = pt; trước đây chia 15 rồi ghi "pt" nên dày hơn ~33%, và bỏ qua "before" / "line")
    const tpt = (tw) => Math.max(0, Math.round(num(tw) / 20 * 100) / 100);
    // contextualSpacing (List Paragraph...): không cộng khoảng cách giữa các đoạn cùng style liền nhau
    if (p.beforeTw != null) st.push('margin-top:' + (forList && p.contextual ? 0 : tpt(p.beforeTw)) + 'pt');
    if (p.afterTw != null) st.push('margin-bottom:' + (forList && p.contextual ? 0 : tpt(p.afterTw)) + 'pt');
    if (p.line != null && p.line > 0) {
        const rule = String(p.lineRule || 'auto').toLowerCase();
        const k = p.line / 240 * (FID_NOW ? naturalLh(ffam) : 1);
        st.push('line-height:' + (rule === 'exact' || rule === 'atleast' ? tpt(p.line) + 'pt' : Math.round(k * 1000) / 1000));
    }
    return st.length ? ` style="${escapeAttr(st.join(';'))}"` : '';
}

const COLBREAK = '<span class="word-colbreak" style="display:block;break-after:column"></span>';
const LEADER = { dot: 'dotted', middleDot: 'dotted', hyphen: 'dashed', underscore: 'solid', heavy: 'solid' };
/**
 * Chuẩn Word: đặt chữ đúng điểm dừng tab bằng các khối có độ rộng tối thiểu (không cần script, đo được cả khi chia trang).
 * Trả '' nếu đoạn không có điểm dừng riêng hoặc không áp được (canh giữa / phải, nhiều dòng).
 */
function layoutTabs(inner, info, ctx, tabMark) {
    const p = info.para;
    if (!ctx.fidelity || !inner.includes(tabMark) || /<hr|<div/.test(inner)) return '';
    const m = ctx.page && ctx.page.marginsPx, textTw = m ? (ctx.page.widthPx - m.left - m.right) * TWIPS_PER_PX : 0;
    const own = info.own.tabs || [], style = p.tabs && p.tabs !== own ? p.tabs : [];
    const byPos = new Map();
    for (const t of style.concat(own)) { if (t.val === 'clear') byPos.delete(t.pos); else if (t.val !== 'bar') byPos.set(t.pos, t); }
    const stops = [...byPos.values()].sort((a, b) => a.pos - b.pos);
    if (!stops.length) return '';
    // chỉ một tab phải (mục lục, ô ký tên): để cách co giãn theo mép phải ở renderParagraph lo
    if (info.para.tabR && inner.split(tabMark).length === 2 && !inner.includes('<br>')) return '';
    // ngắt dòng thủ công: mỗi dòng tự tính tab từ đầu
    const lines = [];
    let rest0 = inner;
    while (rest0.includes('<br>')) { const [l, r] = splitAtMark(rest0.replace('<br>', '\u0002')); lines.push(l); rest0 = r; }
    lines.push(rest0);
    return lines.map((line, i) => layoutLine(line, stops, info, tabMark, i === 0 ? null : 0, ctx.inCols ? 0 : textTw)).join('<br>');
}
function layoutLine(inner, stops, info, tabMark, firstOverride, textTw) {
    const p = info.para;
    const segs = [];
    let rest = inner;
    while (rest.includes(tabMark) && segs.length < 40) {
        const [l, r] = splitAtMark(rest.replace(tabMark, '\u0002'));
        segs.push(l); rest = r;
    }
    segs.push(rest);
    const left = p.indLeftTw || 0, first = firstOverride != null ? firstOverride : p.firstLineTw != null ? p.firstLineTw : -(p.hangingTw || 0);
    let at = left + first;      // vị trí (twips, tính từ lề chữ) nơi đoạn hiện tại bắt đầu
    // Word cho tab phải vượt lề; khung xem cắt phần tràn nên kéo về đúng lề phải
    const inside = (pos) => (textTw ? Math.min(pos, textTw - (p.indRightTw || 0)) : pos);
    const out = [];
    const box = (html, widthTw, align) => `<span style="display:inline-block;vertical-align:baseline;text-indent:0;white-space:pre-wrap;min-width:${Math.max(0, Math.round(widthTw / TWIPS_PER_PX * 10) / 10)}px;text-align:${align || 'left'}">${html}</span>`;
    for (let i = 0; i < segs.length - 1; i++) {
        const stop = stops.find((t) => t.pos > at) || { pos: (Math.floor(at / 720) + 1) * 720, val: 'left', leader: 'none' };
        const leader = LEADER[stop.leader];
        // chữ + đường dẫn cùng nằm trong một khối rộng đúng tới điểm dừng → dấu chấm chỉ lấp phần còn trống
        const line = `<span${leader ? ' class="mn-leader"' : ''} style="flex:1;min-width:${leader ? '1em' : '0'}${leader ? ';margin:0 2px;border-bottom:1px ' + leader + ' currentColor' : ''}"></span>`;
        const fill = (html, widthTw) => `<span style="display:inline-flex;text-align:left;align-items:baseline;vertical-align:baseline;text-indent:0;white-space:pre-wrap;min-width:${Math.max(0, Math.floor(widthTw / TWIPS_PER_PX * 10) / 10)}px">${html}</span>`;
        if (/^(right|end|decimal)$/.test(stop.val)) {
            out.push(fill(`<span>${segs[i]}</span>${line}<span>${segs[i + 1]}</span>`, inside(stop.pos) - at));
            segs[i + 1] = '';
            at = stop.pos;
        } else if (stop.val === 'center') {
            // hai nửa bằng nhau → phần giữa nằm đúng tâm; gộp luôn phần canh phải kế tiếp
            const end = i + 2 < segs.length ? stops.find((t) => t.pos > stop.pos && /^(right|end)$/.test(t.val)) : null;
            const width = end ? inside(end.pos) - at : 2 * (stop.pos - at);
            const half = (html, align) => `<span style="flex:1 1 0;text-align:${align}">${html}</span>`;
            out.push(fill(half(segs[i], 'left') + `<span>${segs[i + 1]}</span>` + half(end ? segs[i + 2] : '', 'right'), width));
            segs[i + 1] = '';
            if (end) { segs[i + 2] = ''; i += 1; }
            at += width;
        } else {
            out.push(leader ? fill(`<span>${segs[i]}</span>${line}`, stop.pos - at) : box(segs[i], stop.pos - at));
            at = stop.pos;
        }
    }
    out.push(segs[segs.length - 1]);
    return out.join('');
}

function renderParagraph(p, ctx) {
    const info = paragraphInfo(p, ctx);
    if (info.own.numId != null && info.own.numId !== '0') return { list: true, info };
    let inner = renderInline(p, ctx, info.run);
    // Chuẩn Word: đẩy phần sau tab cuối sang mép phải, kèm dấu chấm / gạch dẫn (mục lục, ô ký tên…)
    const tabMark = '<span class="word-tab">\t</span>';
    let tabbed = false;
    const laid = layoutTabs(inner, info, ctx, tabMark);
    if (laid) { inner = laid; tabbed = true; }
    else if (ctx.fidelity && info.para.tabR && inner.includes(tabMark) && !inner.includes('word-pagebreak')) {
        const at = inner.lastIndexOf(tabMark);
        const [l, r] = splitAtMark(inner.slice(0, at) + '\u0002' + inner.slice(at + tabMark.length));
        const line = { dot: 'dotted', middleDot: 'dotted', hyphen: 'dashed', underscore: 'solid', heavy: 'solid' }[info.para.tabR.leader];
        inner = `<span style="display:flex;align-items:baseline"><span>${l}</span><span class="mn-leader" style="flex:1;min-width:1em;margin:0 2px${line ? ';border-bottom:1px ' + line + ' currentColor' : ''}"></span><span>${r}</span></span>`;
        tabbed = true;
    }
    // đoạn chỉ có ảnh: bỏ khoảng hở chân chữ dưới ảnh (Word không có) để không lệch ngắt trang
    if (ctx.fidelity && inner.includes('<img') && !inner.replace(/<[^>]*>/g, '').trim()) inner = inner.replace(/<img ([^>]*?)style="/g, '<img $1style="vertical-align:bottom;');
    const empty = !inner || !inner.replace(/<[^>]*>/g, '').replace(/&nbsp;|\u00a0/g, '').trim() && !/<(img|br|hr|math)\b/i.test(inner);
    const body = empty ? '<br>' : inner;
    const attrs = paraStyleAttr(info, false, !empty) + (info.cls ? ` class="${info.cls}"` : '');
    // <hr> không được nằm trong <p>/<span> (trình duyệt tự cắt đoạn) → đặt ngắt trang ở mức khối
    const PB = '<hr class="word-pagebreak">';
    const stripped = body.replace(/<hr class="word-pagebreak">/g, '\u0001');
    if (stripped !== body) {
        return { html: stripped.split('\u0001').map((seg, i, arr) => {
            const t = seg.replace(/<[^>]*>/g, '').replace(/&nbsp;|\u00a0/g, '').trim();
            const has = t || /<(img|br|math)\b/i.test(seg);
            return (has ? `<${info.tag}${attrs}>${seg}</${info.tag}>` : '') + (i < arr.length - 1 ? PB : '');
        }).join('') };
    }
    const sectEnd = ctx.sectBreaks && ctx.sectBreaks.has(child(child(p, 'pPr'), 'sectPr')) ? PB : '';
    if (sectEnd && empty && !tabbed) return { html: sectEnd };
    return { html: (info.own.pageBreakBefore ? PB : '') + `<${info.tag}${attrs}>${body}</${info.tag}>` + sectEnd };
}

/** Chế độ "Chuẩn Word" (ctx.fidelity): viền / lề ô / tô màu / căn dọc / độ rộng / gộp ô đúng như file Word (kể cả bảng lồng, style bảng). */
function borderCss(b) {
    if (!b) return null;
    const v = String(b.val || '').toLowerCase();
    if (!v || v === 'none' || v === 'nil') return 'none';
    const sz = Math.max(2, num(b.sz, 4));              // 1/8 pt
    const w = Math.max(1, Math.round(sz / 8 * 96 / 72 * 100) / 100);
    const col = b.color && b.color.toLowerCase() !== 'auto' ? (hex(b.color) ? '#' + hex(b.color) : '#000') : '#000';
    const kind = /double|triple/.test(v) ? 'double' : /dash/.test(v) ? 'dashed' : /dot/.test(v) ? 'dotted' : 'solid';
    return (kind === 'double' ? Math.max(3, Math.round(w * 3)) : w) + 'px ' + kind + ' ' + col;
}
function readBorders(node) {
    const out = {};
    if (!node) return out;
    for (const el of elementChildren(node)) {
        const ln = local(el.name);
        const key = ({ top: 'top', left: 'left', start: 'left', bottom: 'bottom', right: 'right', end: 'right', insideH: 'insideH', insideV: 'insideV' })[ln];
        if (key) out[key] = { val: attr(el, 'val'), sz: attr(el, 'sz'), color: attr(el, 'color') };
    }
    return out;
}
function readMar(node) {
    const out = {};
    if (!node) return out;
    for (const el of elementChildren(node)) {
        const ln = local(el.name);
        const key = ({ top: 'top', left: 'left', start: 'left', bottom: 'bottom', right: 'right', end: 'right' })[ln];
        if (key) out[key] = num(attr(el, 'w'));
    }
    return out;
}
/** style bảng (cả chuỗi basedOn) → { borders, mar, shd, run, para, cond:{firstRow:{...}} } */
function tableStyleInfo(ctx, id) {
    const chain = [];
    for (let cur = id, n = 0; cur && ctx.styles.styles.has(cur) && n < 8; n++) { const st = ctx.styles.styles.get(cur); chain.unshift(st); cur = st.basedOn; }
    const info = { borders: {}, mar: {}, shd: null, run: {}, para: {}, cond: {}, rowBand: 1, colBand: 1 };
    for (const st of chain) {
        const tblPr = child(st.node, 'tblPr');
        if (tblPr) {
            Object.assign(info.borders, readBorders(child(tblPr, 'tblBorders')));
            Object.assign(info.mar, readMar(child(tblPr, 'tblCellMar')));
            const rb = child(tblPr, 'tblStyleRowBandSize'); if (rb) info.rowBand = Math.max(1, num(valOf(rb), 1));
            const cb = child(tblPr, 'tblStyleColBandSize'); if (cb) info.colBand = Math.max(1, num(valOf(cb), 1));
        }
        const tcPr = child(st.node, 'tcPr');
        if (tcPr) { const sh = child(tcPr, 'shd'); const f = sh && hex(attr(sh, 'fill')); if (f) info.shd = f; }
        Object.assign(info.run, st.run); Object.assign(info.para, st.para);
        for (const sp of kids(st.node, 'tblStylePr')) {
            const t = attr(sp, 'type'); if (!t) continue;
            const c = info.cond[t] || (info.cond[t] = { borders: {}, shd: null, run: {}, para: {} });
            const tp = child(sp, 'tcPr');
            if (tp) { Object.assign(c.borders, readBorders(child(tp, 'tcBorders'))); const sh = child(tp, 'shd'); const f = sh && hex(attr(sh, 'fill')); if (f) c.shd = f; }
            Object.assign(c.run, parseRunProps(child(sp, 'rPr'))); Object.assign(c.para, parseParaProps(child(sp, 'pPr')));
        }
    }
    return info;
}
function renderTableFaithful(tbl, ctx) {
    const rows = kids(tbl, 'tr');
    if (!rows.length) return '';
    const tblPr = child(tbl, 'tblPr');
    const styleId = tblPr && valOf(child(tblPr, 'tblStyle'));
    const ts = tableStyleInfo(ctx, styleId);
    const look = tblPr && child(tblPr, 'tblLook');
    const lk = (n, bit, dflt) => { if (!look) return dflt; const v = attr(look, n); if (v != null) return truthy(v); const h = parseInt(attr(look, 'val') || '0', 16); return Number.isFinite(h) && attr(look, 'val') != null ? !!(h & bit) : dflt; };
    const useFirstRow = lk('firstRow', 0x20, false), useLastRow = lk('lastRow', 0x40, false), useFirstCol = lk('firstColumn', 0x80, false), useLastCol = lk('lastColumn', 0x100, false);
    const noHBand = look ? (attr(look, 'noHBand') != null ? truthy(attr(look, 'noHBand')) : !!(parseInt(attr(look, 'val') || '0', 16) & 0x200)) : false;
    const noVBand = look ? (attr(look, 'noVBand') != null ? truthy(attr(look, 'noVBand')) : !!(parseInt(attr(look, 'val') || '0', 16) & 0x400)) : false;
    const borders = { ...ts.borders, ...readBorders(tblPr && child(tblPr, 'tblBorders')) };
    const mar = { left: 108, right: 108, top: 0, bottom: 0, ...ts.mar, ...readMar(tblPr && child(tblPr, 'tblCellMar')) };
    // lưới cột + độ rộng bảng
    let grid = kids(child(tbl, 'tblGrid') || tbl, 'gridCol').map((g) => num(attr(g, 'w')));
    const spanOf = (tc) => { const tcPr = child(tc, 'tcPr'); return Math.max(1, num(valOf(tcPr && child(tcPr, 'gridSpan')), 1)); };
    let nCols = 0;
    for (const tr of rows) nCols = Math.max(nCols, kids(tr, 'tc').reduce((n, tc) => n + spanOf(tc), 0));
    if (grid.length < nCols || grid.some((w) => !(w > 0))) {      // thiếu lưới → lấy từ tcW của hàng đầy đủ nhất
        const full = rows.find((tr) => kids(tr, 'tc').reduce((n, tc) => n + spanOf(tc), 0) === nCols && kids(tr, 'tc').length === nCols);
        grid = full ? kids(full, 'tc').map((tc) => { const w = child(child(tc, 'tcPr') || tc, 'tcW'); return num(attr(w, 'w'), 1500); }) : Array.from({ length: nCols }, () => 1500);
    }
    // bảng rộng hơn chỗ chứa (vùng chữ của trang / ô cha) → thu các cột theo tỉ lệ cho vừa, như Word/LibreOffice
    const availTw = ctx.availTw != null ? ctx.availTw : (ctx.page && ctx.page.widthPx ? Math.max(1, (ctx.page.widthPx - ((ctx.page.marginsPx || {}).left || 96) - ((ctx.page.marginsPx || {}).right || 96)) * TWIPS_PER_PX) : null);
    let gridTotal = grid.reduce((a, v) => a + v, 0) || 1;
    if (availTw && gridTotal > availTw + 20) { const k = availTw / gridTotal; grid = grid.map((w) => w * k); gridTotal = availTw; }
    const tw = tblPr && child(tblPr, 'tblW');
    let widthCss = 'width:' + Math.round(gridTotal / TWIPS_PER_PX) + 'px';
    if (tw) {
        const t = String(attr(tw, 'type') || 'dxa').toLowerCase(), w = num(attr(tw, 'w'));
        if (t === 'pct' && w > 0) widthCss = 'width:' + (/%/.test(String(attr(tw, 'w'))) ? parseFloat(attr(tw, 'w')) : Math.round(w / 50 * 10) / 10) + '%';
    }
    const jc = tblPr && valOf(child(tblPr, 'jc'));
    const ind = tblPr && child(tblPr, 'tblInd');
    const place = /center/i.test(String(jc || '')) ? 'margin:0 auto' : /right|end/i.test(String(jc || '')) ? 'margin:0 0 0 auto' : 'margin:0' + (ind ? ' 0 0 ' + Math.round(num(attr(ind, 'w')) / TWIPS_PER_PX) + 'px' : '');
    const out = [`<table class="word-table wdf" style="border-collapse:collapse;table-layout:fixed;${widthCss};max-width:100%;${place};font-size:inherit"><colgroup>${grid.map((w) => `<col style="width:${Math.round(w / TWIPS_PER_PX * 100) / 100}px">`).join('')}</colgroup>`];
    // rowspan: đếm số hàng tiếp theo có vMerge=continue ở cùng cột lưới
    const cellInfo = rows.map((tr) => { let gi = 0; return kids(tr, 'tc').map((tc) => { const tcPr = child(tc, 'tcPr'); const vm = tcPr && child(tcPr, 'vMerge'); const o = { tc, tcPr, col: gi, span: spanOf(tc), vm: vm ? (/restart/i.test(String(valOf(vm) || '')) ? 'restart' : 'continue') : null }; gi += o.span; return o; }); });
    const lastRow = rows.length - 1;
    rows.forEach((tr, ri) => {
        const trPr = child(tr, 'trPr');
        const hdr = !!(trPr && child(trPr, 'tblHeader'));
        const rh = trPr && child(trPr, 'trHeight');
        const rowSt = [];
        if (rh) { const h = Math.round(num(attr(rh, 'val')) / TWIPS_PER_PX); if (h > 0) rowSt.push((/exact/i.test(String(attr(rh, 'hRule') || '')) ? 'height:' : 'height:') + h + 'px'); }
        if (trPr && child(trPr, 'cantSplit') || rows.length > 1) rowSt.push('break-inside:avoid');
        if (ri === 0 && rows.length > 2) rowSt.push('break-after:avoid');
        out.push(`<tr${rowSt.length ? ` style="${rowSt.join(';')}"` : ''}>`);
        for (const ci of cellInfo[ri]) {
            if (ci.vm === 'continue') continue;
            let rs = 1;
            if (ci.vm === 'restart') for (let k = ri + 1; k < rows.length; k++) { const nx = cellInfo[k].find((x) => x.col === ci.col); if (nx && nx.vm === 'continue') rs++; else break; }
            const lastCol = ci.col + ci.span >= nCols;
            // điều kiện style bảng áp lên ô này
            const conds = [];
            if (useFirstRow && ri === 0) conds.push('firstRow');
            if (useLastRow && ri === lastRow) conds.push('lastRow');
            if (useFirstCol && ci.col === 0) conds.push('firstCol');
            if (useLastCol && lastCol) conds.push('lastCol');
            if (!noHBand && !(useFirstRow && ri === 0) && !(useLastRow && ri === lastRow)) { const k = ri - (useFirstRow ? 1 : 0); conds.push(Math.floor(k / ts.rowBand) % 2 === 0 ? 'band1Horz' : 'band2Horz'); }
            if (!noVBand && !(useFirstCol && ci.col === 0) && !(useLastCol && lastCol)) { const k = ci.col - (useFirstCol ? 1 : 0); conds.push(Math.floor(k / ts.colBand) % 2 === 0 ? 'band1Vert' : 'band2Vert'); }
            const cs = conds.map((c) => ts.cond[c]).filter(Boolean);
            const tcPr = ci.tcPr;
            // viền: bảng → style → ô (ô ghi "none" thì THẮNG, vẽ bằng hidden để không bị ô bên cạnh đè)
            const own = readBorders(tcPr && child(tcPr, 'tcBorders'));
            const condB = Object.assign({}, ...cs.map((c) => c.borders));
            const edge = {
                top: ri === 0 ? borders.top : borders.insideH, bottom: ri + rs - 1 >= lastRow ? borders.bottom : borders.insideH,
                left: ci.col === 0 ? borders.left : borders.insideV, right: lastCol ? borders.right : borders.insideV
            };
            const st = ['box-sizing:border-box', 'min-width:0'];
            for (const side of ['top', 'right', 'bottom', 'left']) {
                let b = own[side] || condB[side] || edge[side];
                if (condB[side] && !own[side]) b = condB[side];
                const css = borderCss(b);
                if (css == null || css === 'none') st.push(`border-${side}:${own[side] ? 'hidden' : 'none'}`);
                else st.push(`border-${side}:${css}`);
            }
            const tcm = readMar(tcPr && child(tcPr, 'tcMar'));
            const m = { ...mar, ...tcm };
            st.push(`padding:${Math.round(m.top / TWIPS_PER_PX * 100) / 100}px ${Math.round(m.right / TWIPS_PER_PX * 100) / 100}px ${Math.round(m.bottom / TWIPS_PER_PX * 100) / 100}px ${Math.round(m.left / TWIPS_PER_PX * 100) / 100}px`);
            const va = tcPr && valOf(child(tcPr, 'vAlign'));
            st.push('vertical-align:' + (va === 'center' ? 'middle' : va === 'bottom' ? 'bottom' : 'top'));
            const fill = (tcPr && hex(attr(child(tcPr, 'shd') || {}, 'fill'))) || [...cs].reverse().map((c) => c.shd).find(Boolean) || ts.shd;
            if (fill && String(fill).toLowerCase() !== 'auto') st.push('background-color:#' + fill);
            if (tcPr && child(tcPr, 'noWrap')) st.push('white-space:nowrap');
            const prevRun = ctx.tblRun, prevPara = ctx.tblPara, prevAvail = ctx.availTw;
            ctx.availTw = Math.max(1, grid.slice(ci.col, ci.col + ci.span).reduce((x, v) => x + v, 0) - m.left - m.right);
            ctx.tblRun = Object.assign({}, ts.run, ...cs.map((c) => c.run));
            ctx.tblPara = Object.assign({}, ts.para, ...cs.map((c) => c.para));
            let inner = '';
            try { inner = renderBlocks(elementChildren(ci.tc), ctx); } finally { ctx.tblRun = prevRun; ctx.tblPara = prevPara; ctx.availTw = prevAvail; }
            out.push(`<${hdr ? 'th' : 'td'}${ci.span > 1 ? ` colspan="${ci.span}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''} style="${st.join(';')};font-weight:inherit;text-align:inherit">${inner || '<p style="margin:0"><br></p>'}</${hdr ? 'th' : 'td'}>`);
        }
        out.push('</tr>');
    });
    out.push('</table>');
    return out.join('');
}

function renderTable(tbl, ctx) {
    if (ctx.fidelity) return renderTableFaithful(tbl, ctx);
    const rows = kids(tbl, 'tr');
    let maxCols = 0;
    for (const tr of rows) maxCols = Math.max(maxCols, kids(tr, 'tc').reduce((n, tc) => n + Math.max(1, num(attr(child(tc, 'tcPr') ? child(child(tc, 'tcPr'), 'gridSpan') : null, 'val'), 1)), 0));
    // độ rộng cột theo w:tblGrid → bảng nhiều cột vẫn vừa khổ giấy, tỉ lệ cột giống Word
    const grid = kids(child(tbl, 'tblGrid') || tbl, 'gridCol').map((g) => num(attr(g, 'w')));
    const gridTotal = grid.reduce((a, v) => a + v, 0);
    const fixed = gridTotal > 0 && grid.length === maxCols;
    const out = [`<table class="word-table" style="border-collapse:collapse;width:100%;table-layout:${fixed ? 'fixed' : 'auto'}">`];
    for (const tr of rows) {
        let gi = 0;
        const trPr = child(tr, 'trPr');
        const isHeader = !!(trPr && child(trPr, 'tblHeader') && truthy(valOf(child(trPr, 'tblHeader'))));
        out.push('<tr>');
        for (const tc of kids(tr, 'tc')) {
            const tcPr = child(tc, 'tcPr');
            const span = Math.max(1, num(valOf(child(tcPr || tc, 'gridSpan')), 1));
            const vMerge = child(tcPr || tc, 'vMerge');
            const startCol = gi; gi += span;
            if (vMerge && /continue/i.test(String(valOf(vMerge) || ''))) continue;
            const tag = isHeader ? 'th' : 'td';
            const st = ['border:1px solid #94a3b8', 'padding:4px 7px', 'vertical-align:top'];
            if (fixed) { const w = grid.slice(startCol, startCol + span).reduce((a, v) => a + v, 0); st.push('width:' + Math.round(w / gridTotal * 1000) / 10 + '%', 'min-width:0'); }
            const fill = tcPr && hex(attr(child(tcPr, 'shd') || {}, 'fill'));
            if (fill) st.push('background-color:#' + fill);
            if (tag === 'th') st.push('font-weight:700', 'background-color:#f1f5f9');
            const inner = renderBlocks(elementChildren(tc), ctx);
            out.push(`<${tag}${span > 1 ? ` colspan="${span}"` : ''} style="${st.join(';')}">${inner || '<p><br></p>'}</${tag}>`);
        }
        out.push('</tr>');
    }
    out.push('</table>');
    return out.join('');
}

const LIST_CSS = { decimal: 'decimal', lowerLetter: 'lower-alpha', upperLetter: 'upper-alpha', lowerRoman: 'lower-roman', upperRoman: 'upper-roman', decimalZero: 'decimal-leading-zero' };
const LIST_PAREN = { decimal: 'wd-decimal-paren', lowerLetter: 'wd-alpha-paren', upperLetter: 'wd-upper-alpha-paren', lowerRoman: 'wd-roman-paren', upperRoman: 'wd-upper-roman-paren' };
// Ký tự bullet của Word nằm ở vùng riêng (Symbol / Wingdings, U+F0xx) → đổi sang kiểu có sẵn của CSS
const PUA_BULLET = { 0xF0B7: 'disc', 0xF0A7: 'square', 0xF0A8: 'square', 0xF076: 'square', 0xF06E: 'square', 0xF0D8: "'\u27a2\u00a0'", 0xF0FC: "'\u2713\u00a0'", 0xF0E0: "'\u2794\u00a0'", 0xF0B2: 'circle', 0xF06F: 'circle' };
/** Kiểu dấu đầu dòng đúng như lvlText của Word: "-" → gạch, "o" → vòng tròn, "§" → vuông, "•" → chấm... */
function bulletCss(L, lvl) {
    const ch = String(L.text || '').trim();
    if (!ch) return ['disc', 'circle', 'square'][lvl % 3];
    const cp = ch.codePointAt(0);
    if (cp >= 0xF000 && cp <= 0xF0FF) return PUA_BULLET[cp] || 'disc';
    if (ch === 'o' && /courier|mono/i.test(String(L.font || ''))) return 'circle';
    if (/^[\u2022\u00b7\u25cf]$/.test(ch)) return 'disc';
    if (/^[\u25cb\u25e6]$/.test(ch)) return 'circle';
    if (/^[\u00a7\u25aa\u25a0\u25fe]$/.test(ch)) return 'square';
    if (/['"\\;{}<>]/.test(ch) || ch.length > 3) return ['disc', 'circle', 'square'][lvl % 3];
    return "'" + ch + "\u00a0'";                          // "-" "+" "*" "–" "✓"... giữ nguyên ký tự gốc
}
/** Kiểu đánh số của mức danh sách: bullet / số / chữ / La Mã, kể cả dạng "a)" "1)" "i)". */
function listKind(ctx, numId, lvl) {
    const L = ctx.numbering.level(numId, lvl);
    if (/^bullet$/i.test(L.fmt)) return { tag: 'ul', css: bulletCss(L, lvl) };
    const paren = /\)\s*$/.test(String(L.text || '')) && LIST_PAREN[L.fmt];
    return { tag: 'ol', css: paren || LIST_CSS[L.fmt] || 'decimal' };
}
/** Lề trái (px) của mục danh sách: lề riêng của đoạn > lề của mức trong numbering.xml > lề của style (mặc định 36px = 0,375"). */
function listLeftPx(ctx, info, lvl) {
    const L = ctx.numbering.level(info.own.numId, lvl);
    if (info.own.indLeftTw != null) return px(info.own.indLeftTw);
    if (L.leftTw != null) return px(L.leftTw);
    if (info.para.indLeftTw != null) return px(info.para.indLeftTw);
    return 48;
}
/** Số thứ tự của mục kế tiếp (nối tiếp qua các đoạn xen giữa, đặt lại khi sang mức nông hơn). */
function nextListNumber(ctx, numId, lvl) {
    // Chuẩn Word: các num dùng chung abstractNum thì đếm nối tiếp; startOverride đặt lại số ở lần gặp đầu tiên.
    const info = ctx.fidelity && ctx.numbering.info ? ctx.numbering.info(numId) : null;
    const key = info ? info.abs : String(numId);
    const c = ctx.counters.get(key) || [];
    const start = ctx.numbering.level(numId, lvl).start;
    const seen = 'r' + numId + ':' + lvl;
    if (info && info.restart[lvl] != null && !ctx.counters.has(seen)) { c[lvl] = info.restart[lvl]; ctx.counters.set(seen, true); }
    else c[lvl] = c[lvl] == null ? start : c[lvl] + 1;
    c.length = lvl + 1;
    ctx.counters.set(key, c);
    return c[lvl];
}
function roman(n) {
    let out = '';
    for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { out += r; n -= v; }
    return out;
}
function formatCount(n, fmt) {
    const letter = () => String.fromCharCode(97 + (n - 1) % 26).repeat(Math.floor((n - 1) / 26) + 1);      // Word: z → aa, bb…
    if (fmt === 'lowerLetter') return letter();
    if (fmt === 'upperLetter') return letter().toUpperCase();
    if (fmt === 'lowerRoman') return roman(n);
    if (fmt === 'upperRoman') return roman(n).toUpperCase();
    if (fmt === 'decimalZero') return n < 10 ? '0' + n : String(n);
    return String(n);
}
/** Nhãn đúng theo lvlText ("Câu %1.", "Điều %1:", "%1.%2") — chỉ trả về khi CSS có sẵn không diễn tả được. */
function listLabel(ctx, numId, lvl) {
    const L = ctx.numbering.level(numId, lvl);
    if (!ctx.fidelity || /^(bullet|none)$/i.test(L.fmt) || !L.text) return '';
    if (new RegExp('^%' + (lvl + 1) + '[.)]$').test(L.text) && (L.text.endsWith('.') || LIST_PAREN[L.fmt])) return '';
    const info = ctx.numbering.info(numId), c = ctx.counters.get(info ? info.abs : String(numId)) || [];
    const label = L.text.replace(/%([1-9])/g, (all, d) => {
        const i = d - 1, P = ctx.numbering.level(numId, i);
        return formatCount(c[i] != null ? c[i] : P.start, L.isLgl ? 'decimal' : P.fmt);
    });
    return label.replace(/['"\\;{}<>&]/g, '').slice(0, 60);
}

function renderBlocks(nodes, ctx) {
    const out = [];
    let listOpen = null, listNumId = null, listBase = 0;
    const closeList = () => { if (listOpen) { out.push('</' + listOpen + '>'); listOpen = null; listNumId = null; } };
    // hình nổi (wrapNone) neo vào đoạn văn: khối cao 0 đặt ngay trước đoạn, toạ độ tính từ đỉnh đoạn → đúng vị trí như trong Word
    const flushFloats = () => { if (ctx.floats && ctx.floats.length) out.push('<div class="word-anchor">' + ctx.floats.splice(0).join('') + '</div>'); };
    for (const n of nodes) {
        const ln = local(n.name);
        if (ln === 'p') {
            const info = paragraphInfo(n, ctx);
            if (info.own.numId != null && info.own.numId !== '0') {
                const lvl = info.own.ilvl || 0;
                const kind = listKind(ctx, info.own.numId, lvl);
                const num0 = nextListNumber(ctx, info.own.numId, lvl);
                const leftPx = listLeftPx(ctx, info, lvl);
                if (listOpen !== kind.tag || listNumId !== info.own.numId) {
                    closeList(); listOpen = kind.tag; listNumId = info.own.numId; listBase = leftPx;
                    const css = lvl === 0 && kind.css !== 'decimal' && kind.css !== 'disc' ? `;list-style-type:${kind.css}` : '';
                    out.push(`<${kind.tag}${kind.tag === 'ol' && num0 > 1 ? ` start="${num0}"` : ''} style="margin:0;padding-left:${leftPx}px${css}">`);
                    listBase = leftPx;
                }
                let inner = renderInline(n, ctx, info.run);
                // tab trong mục danh sách: chữ bắt đầu ở lề trái của mục
                inner = layoutTabs(inner, { ...info, para: { ...info.para, indLeftTw: leftPx * TWIPS_PER_PX, firstLineTw: 0, tabR: null } }, ctx, '<span class="word-tab">\t</span>') || inner;
                const lst = [];
                if (leftPx !== listBase) lst.push(`margin-left:${leftPx - listBase}px`);
                const label = listLabel(ctx, info.own.numId, lvl);
                if (label) lst.push(`list-style-type:'${label}\u00a0'`);
                else if (lvl > 0 || kind.tag === 'ul') lst.push(`list-style-type:${kind.css}`);
                const pst = paraStyleAttr(info, true).replace(/^ style="|"$/g, '');
                if (pst) lst.push(pst);
                // hình nổi neo vào mục này: đặt khối neo (cao 0) NGAY ĐẦU <li> → toạ độ tính từ đỉnh mục, lùi về lề cột chữ (không bị lệch theo thụt lề danh sách)
                const anchor = ctx.floats && ctx.floats.length ? `<div class="word-anchor" style="margin-left:-${leftPx}px">${ctx.floats.splice(0).join('')}</div>` : '';
                const val = ctx.fidelity && kind.tag === 'ol' ? ` value="${num0}"` : '';
                out.push(`<li${val}${lst.length ? ` style="${lst.join(';')}"` : ''}>${anchor}${inner || '<br>'}</li>`);
                if (ctx.boxes && ctx.boxes.length) {
                    closeList();
                    out.push(ctx.boxes.splice(0).join(''));
                }
                continue;
            }
            closeList();
            const r = renderParagraph(n, ctx);
            flushFloats();
            if (r.html) out.push(r.html);
            if (ctx.boxes && ctx.boxes.length) out.push(ctx.boxes.splice(0).join(''));
        } else if (ln === 'tbl') { closeList(); out.push(renderTable(n, ctx)); }
        else if (ln === 'sdt') { closeList(); const c = firstDesc(n, 'sdtContent'); if (c) out.push(renderBlocks(elementChildren(c), ctx)); }
    }
    closeList();
    return out.join('');
}

// ---------------------------------------------------------------- khổ giấy
function pageSettings(body) {
    const sect = child(body, 'sectPr') || descendants(body, 'sectPr').pop();
    const pgSz = sect ? child(sect, 'pgSz') : null;
    const pgMar = sect ? child(sect, 'pgMar') : null;
    let wTw = num(pgSz ? attr(pgSz, 'w') : null, 11906);
    let hTw = num(pgSz ? attr(pgSz, 'h') : null, 16838);
    if (wTw < 1000 || hTw < 1000) { wTw = 11906; hTw = 16838; }
    const margins = {
        top: px(pgMar ? attr(pgMar, 'top') : 1440),
        right: px(pgMar ? attr(pgMar, 'right') : 1440),
        bottom: px(pgMar ? attr(pgMar, 'bottom') : 1440),
        left: px(pgMar ? attr(pgMar, 'left') : 1440)
    };
    const widthPx = Math.round(wTw / TWIPS_PER_PX), heightPx = Math.round(hTw / TWIPS_PER_PX);
    const isA4 = Math.abs(wTw - 11906) < 300 && Math.abs(hTw - 16838) < 300;
    const isA4L = Math.abs(wTw - 16838) < 300 && Math.abs(hTw - 11906) < 300;
    const isLetter = Math.abs(wTw - 12240) < 300 && Math.abs(hTw - 15840) < 300;
    const isLetterL = Math.abs(wTw - 15840) < 300 && Math.abs(hTw - 12240) < 300;
    const size = isA4 || isA4L ? 'A4' : isLetter || isLetterL ? 'Letter' : 'Custom';
    const orientation = widthPx > heightPx ? 'landscape' : 'portrait';
    const all = ['top', 'right', 'bottom', 'left'].map((k) => margins[k]);
    const close = (v) => all.every((x) => Math.abs(x - v) <= 6);
    const margin = close(96) ? 'normal' : close(48) ? 'narrow' : close(144) ? 'wide' : 'custom';
    // khoảng cách mép giấy → đầu trang / chân trang (Word mặc định 0,5 inch)
    const headerPx = px(pgMar && attr(pgMar, 'header') != null ? attr(pgMar, 'header') : 720);
    const footerPx = px(pgMar && attr(pgMar, 'footer') != null ? attr(pgMar, 'footer') : 720);
    return { size, orientation, margin, marginsPx: margins, widthPx, heightPx, headerPx, footerPx };
}

// ---------------------------------------------------------------- đầu trang / chân trang / watermark
/** Watermark của Word = hình chữ VML (v:textpath string="...") trong header, hoặc ảnh chìm. */
function findWatermark(root) {
    for (const sh of descendants(root, 'shape')) {
        const tp = firstDesc(sh, 'textpath');
        const str = tp && attr(tp, 'string');
        if (!str) continue;
        const st = styleMap(attr(sh, 'style'));
        const fill = String(attr(sh, 'fillcolor') || 'silver').replace(/\s.*$/, '');
        const op = firstDesc(sh, 'fill');
        const tst = styleMap(attr(tp, 'style'));
        return {
            text: str, color: hex(fill) ? '#' + hex(fill) : (fill.startsWith('#') ? fill : fill.replace(/[^a-z]/gi, '') || 'silver'),
            opacity: op && attr(op, 'opacity') ? Math.min(1, num(String(attr(op, 'opacity')).replace(/f$/, '')) > 1 ? num(attr(op, 'opacity')) / 65536 : num(String(attr(op, 'opacity')).replace(/^\./, '0.'), 0.5)) : 0.5,
            rotation: num(st.rotation, 0), font: String(tst['font-family'] || '').replace(/&quot;|["']/g, '') || 'Calibri',
            wPx: cssLenPx(st.width), hPx: cssLenPx(st.height)
        };
    }
    return null;
}
function renderPart(zip, ctx, partPath) {
    const xml = zip.text(partPath);
    if (!xml) return { html: '', watermark: null };
    const root = parseXml(xml);
    const base = partPath.replace(/^word\//, '');
    const pctx = { ...ctx, rels: readRels(zip, base), boxes: [], floats: [], counters: new Map(), sectBreaks: null, fields: ctx.fidelity ? [] : null };
    const holder = firstDesc(root, 'hdr') || firstDesc(root, 'ftr') || root;
    const html = renderBlocks(elementChildren(holder), pctx);
    return { html, watermark: findWatermark(root) };
}
function headerFooter(zip, body, ctx) {
    const sect = child(body, 'sectPr') || descendants(body, 'sectPr').pop();
    const out = { header: '', footer: '', watermark: null };
    if (!sect) return out;
    // Chuẩn Word: section không khai báo thì kế thừa section trước (Word làm vậy); "trang đầu khác" lấy theo section đầu.
    const sects = ctx.fidelity ? sectionList(body) : [sect];
    const pathOf = (ref) => { const rel = ref && ctx.rels.get(String(attr(ref, 'id'))); return rel ? relTargetPath(rel) : null; };
    const pick = (kind) => {
        let found = null;
        for (const s of sects) {
            const refs = kids(s, kind + 'Reference');
            found = refs.find((r) => attr(r, 'type') === 'default') || (ctx.fidelity ? null : refs[0]) || found;
        }
        return pathOf(found);
    };
    try {
        const h = pick('header'), f = pick('footer');
        if (h) { const r = renderPart(zip, ctx, h); out.header = r.html; out.watermark = r.watermark; }
        if (f) { const r = renderPart(zip, ctx, f); out.footer = r.html; if (!out.watermark) out.watermark = r.watermark; }
        const tp = ctx.fidelity && child(sects[0], 'titlePg');
        if (tp && !/^(0|false|off)$/i.test(String(attr(tp, 'val')))) {
            const first = (kind) => {
                const p = pathOf(kids(sects[0], kind + 'Reference').find((r) => attr(r, 'type') === 'first'));
                return p ? renderPart(zip, ctx, p).html : '';
            };
            out.first = { header: first('header'), footer: first('footer') };
        }
    } catch (_) { /* header/footer hỏng không được làm mất thân bài */ }
    return out;
}

/** Mọi sectPr theo thứ tự trong thân bài (cái cuối là sectPr của w:body). */
function sectionList(body) {
    const list = [];
    for (const p of descendants(body, 'p')) { const s = child(child(p, 'pPr'), 'sectPr'); if (s) list.push(s); }
    const last = child(body, 'sectPr'); if (last) list.push(last);
    return list;
}

function renderNotes(zip, ctx) {
    if (!ctx.notes || !ctx.notes.length) return '';
    const parts = {}, out = [];
    for (const note of ctx.notes.slice()) {
        const path = 'word/' + note.kind + 's.xml';
        if (!(note.kind in parts)) {
            const xml = zip.text(path);
            parts[note.kind] = xml ? { nodes: descendants(parseXml(xml), note.kind), rels: readRels(zip, note.kind + 's.xml') } : null;
        }
        const part = parts[note.kind], node = part && part.nodes.find((x) => String(attr(x, 'id')) === note.id);
        if (!node) continue;
        const nctx = { ...ctx, rels: part.rels, boxes: [], floats: [], counters: new Map(), notes: null, noteMark: note.mark, sectBreaks: null };
        out.push(renderBlocks(elementChildren(node), nctx));
    }
    return out.length ? '<hr style="width:33%;margin-left:0">' + out.join('') : '';
}

/** Chuẩn Word: mỗi section nhiều cột (w:cols) được bọc trong một khối chia cột. */
function renderBody(body, ctx) {
    const nodes = elementChildren(body);
    if (!ctx.fidelity) return renderBlocks(nodes, ctx);
    const groups = [];
    let cur = [];
    for (const n of nodes) {
        if (local(n.name) === 'sectPr') continue;
        cur.push(n);
        const s = local(n.name) === 'p' && child(child(n, 'pPr'), 'sectPr');
        if (s) { groups.push({ nodes: cur, sect: s }); cur = []; }
    }
    groups.push({ nodes: cur, sect: child(body, 'sectPr') });
    if (!groups.some((g) => num(attr(child(g.sect, 'cols'), 'num'), 1) > 1)) return renderBlocks(nodes, ctx);
    const PB = '<hr class="word-pagebreak">';
    return groups.map((g) => {
        const cols = child(g.sect, 'cols'), n = Math.min(12, num(attr(cols, 'num'), 1));
        if (n <= 1) return renderBlocks(g.nodes, ctx);
        ctx.inCols = true;
        let html = renderBlocks(g.nodes, ctx), tail = '';
        ctx.inCols = false;
        if (html.endsWith(PB)) { html = html.slice(0, -PB.length); tail = PB; }
        // cột rộng hẹp khác nhau: chỉ dựng đúng khi tài liệu có ngắt cột
        const widths = kids(cols, 'col'), parts = html.split(COLBREAK);
        if (!truthy(String(attr(cols, 'equalWidth') || '1')) && widths.length > 1 && parts.length === widths.length) {
            return '<div class="word-cols" style="display:flex;align-items:flex-start">' + parts.map((part, i) => `<div style="flex:none;min-width:0;width:${px(attr(widths[i], 'w'))}px;margin-right:${px(attr(widths[i], 'space'))}px">${part}</div>`).join('') + '</div>' + tail;
        }
        // không có ngắt cột: trình chia trang (docxView) tự đo và rót chữ vào các cột theo đúng bề rộng
        const uneven = !truthy(String(attr(cols, 'equalWidth') || '1')) && widths.length > 1 && parts.length === 1;
        const bal = uneven ? ` word-cols-bal" data-cols="${widths.map((w) => px(attr(w, 'w')) + ':' + px(attr(w, 'space'))).join(',')}` : '';
        const space = attr(cols, 'space'), rule = truthy(String(attr(cols, 'sep') || '0')) ? ';column-rule:1px solid #000' : '';
        return `<div class="word-cols${bal}" style="column-count:${n};column-gap:${px(space != null ? space : 720)}px${rule}">${html}</div>${tail}`;
    }).join('');
}

/** convertDocx(buffer) → { html, page, title, header, footer, watermark } */
function convertDocx(buf, opts) {
    FID_NOW = !!(opts && opts.fidelity);
    const zip = readZip(buf);
    const root = parseXml(zip.text('word/document.xml'));
    const body = firstDesc(root, 'body');
    if (!body) throw Object.assign(new Error('File Word không có nội dung (thiếu w:body).'), { status: 400 });
    const page = pageSettings(body);
    THEME_FONTS = readThemeFonts(zip);
    const ctx = {
        zip, rels: readRels(zip), styles: readStyles(zip), numbering: readNumbering(zip),
        notes: opts && opts.fidelity ? [] : null, images: new Map(), boxes: [], floats: [], counters: new Map(), page, fidelity: !!(opts && opts.fidelity)
    };
    if (ctx.fidelity) {   // ngắt trang cuối mỗi section, trừ khi section SAU là "continuous"
        const list = sectionList(body);
        ctx.sectBreaks = new Set(list.filter((s, i) => list[i + 1] && attr(child(list[i + 1], 'type'), 'val') !== 'continuous'));
    }
    const html = renderBody(body, ctx) + renderNotes(zip, ctx);
    let title = '';
    try {
        const core = parseXml(zip.text('docProps/core.xml') || '');
        const t = firstDesc(core, 'title');
        if (t) title = t.children.map((x) => x.text || '').join('').trim().slice(0, 200);
    } catch (_) { /* không có core.xml */ }
    if (Buffer.byteLength(html) > MAX_HTML_BYTES) {
        throw Object.assign(new Error('Tài liệu Word quá lớn sau khi chuyển sang HTML (tối đa ' + Math.round(MAX_HTML_BYTES / 1048576) + 'MB). Hãy bớt ảnh hoặc chia nhỏ tài liệu.'), { status: 413 });
    }
    const hf = headerFooter(zip, body, ctx);
    return { html, page, title, header: hf.header, footer: hf.footer, first: hf.first || null, watermark: hf.watermark, fidelity: !!(opts && opts.fidelity) };
}

module.exports = { convertDocx, pageSettings, parseRunProps, parseParaProps };

        }
    };
    var CACHE = {};
    function load(key) {
        if (CACHE[key]) return CACHE[key].exports;
        var m = CACHE[key] = { exports: {} };
        DEFS[key](m, m.exports, function (p) { return load(String(p).split('/').pop()); }, BufferShim);
        return m.exports;
    }
    // 'zip' và 'codeConfig' không có trên trình duyệt → thay bằng bản tối giản (zip đã giải nén sẵn bằng JSZip)
    CACHE.zip = { exports: { readZip: function (z) { return z; } } };
    CACHE.codeConfig = { exports: { LANGS: { word: { maxHtmlBytes: 40 * 1024 * 1024 } } } };

    var WORD_CSS = ".wd-content { position: relative; z-index: 0; font-family: Aptos, Calibri, Carlito, \"Segoe UI\", Arial, Helvetica, sans-serif; font-size: 16px; line-height: 1.5; color: #1f2937; overflow-wrap: break-word; word-break: break-word; } .wd-content p { margin: 0 0 10px; } .wd-content h1, .wd-content h2, .wd-content h3, .wd-content h4, .wd-content h5, .wd-content h6 { font-family: Calibri, Carlito, \"Segoe UI\", Arial, sans-serif; color: #1f3864; line-height: 1.25; margin: 18px 0 10px; font-weight: 700; } .wd-content h1 { font-size: 26px; } .wd-content h2 { font-size: 21px; } .wd-content h3 { font-size: 18px; } .wd-content h4 { font-size: 16px; } .wd-content h5 { font-size: 15px; } .wd-content h6 { font-size: 14px; } .wd-content strong, .wd-content b { font-weight: 700; } .wd-content em, .wd-content i { font-style: italic; } .wd-content u { text-decoration: underline; } .wd-content s, .wd-content strike, .wd-content del { text-decoration: line-through; } .wd-content ul, .wd-content ol { margin: 8px 0 10px; padding-left: 30px; } .wd-content ul { list-style: disc; } .wd-content ol { list-style: decimal; } .wd-content li { margin: 3px 0; } .wd-content li > ul, .wd-content li > ol { margin: 3px 0; } .wd-content table { border-collapse: collapse; width: 100%; margin: 12px 0; table-layout: auto; font-size: 14px; } .wd-content th, .wd-content td { border: 1px solid #9aa7b4; padding: 6px 8px; vertical-align: top; min-width: 40px; } .wd-content th { background: #f1f5f9; font-weight: 700; text-align: left; } .wd-content img { max-width: 100%; height: auto; } .wd-content a { color: #1d4ed8; text-decoration: underline; } .wd-content blockquote { margin: 10px 0; padding: 8px 14px; border-left: 4px solid #93c5fd; background: #f8fafc; color: #475569; } .wd-content pre { background: #f8fafc; border: 1px solid #e2e8f0; padding: 10px 12px; border-radius: 6px; font: 13px/1.45 Consolas, \"Courier New\", monospace; overflow: auto; white-space: pre-wrap; } .wd-content code { font-family: Consolas, \"Courier New\", monospace; font-size: .95em; } .wd-content hr { border: 0; border-top: 1px solid #cbd5e1; margin: 16px 0; } .wd-content hr.word-pagebreak { border: 0; border-top: 2px dashed #cbd5e1; margin: 26px 0; page-break-after: always; } .wd-content mark { background: #fff59d; color: inherit; } .wd-content sup { font-size: .75em; vertical-align: super; } .wd-content sub { font-size: .75em; vertical-align: sub; } .wd-content .word-title { font-size: 26px; font-weight: 700; color: #1f3864; margin: 0 0 6px; } .wd-content .word-subtitle { font-size: 16px; color: #595959; margin: 0 0 12px; } .wd-content .word-table { border-collapse: collapse; } .wd-content .word-pagebreak { border: 0; border-top: 2px dashed #cbd5e1; } .wd-content .word-comment { background: #fff2cc; color: #9a3412; border-bottom: 1px dotted #c2410c; border-radius: 2px; padding: 0 1px; cursor: help; } .wd-content .word-footnote { color: #1d4ed8; font-weight: 600; } .wd-content .word-toc { border: 1px solid #d7dee8; border-radius: 8px; background: #f8fafc; padding: 12px 16px; margin: 12px 0 18px; } .wd-content .word-toc p { margin: 3px 0; } .wd-content .word-citation { color: #475569; font-style: italic; } .wd-content .word-caption { color: #595959; font-size: 13.5px; font-style: italic; text-align: center; margin: 4px 0 12px; } .wd-content .word-header, .wd-content .word-footer { color: #64748b; font-size: 12.5px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 14px; } .wd-content .word-footer { border-bottom: 0; border-top: 1px solid #e2e8f0; padding-top: 4px; margin-top: 22px; margin-bottom: 0; text-align: center; } .wd-content .word-cover { text-align: center; padding: 70px 20px; } .wd-content .word-cover h1 { font-size: 34px; margin-bottom: 12px; } .wd-content .word-cover p { color: #64748b; font-size: 17px; } .wd-content .word-shape, .wd-shp-mini { box-sizing: border-box; display: flex; align-items: center; justify-content: center; min-width: 20px; min-height: 20px; padding: 6px 10px; border: 2px solid #475569; border-radius: 6px; background: #fff; color: #0f172a; font-size: 15px; line-height: 1.25; text-align: center; overflow: hidden; overflow-wrap: anywhere; vertical-align: middle; } .wd-content .word-shape:not([style*=\"position\"]) { display: inline-flex; width: 140px; height: 84px; } .wd-content .word-shape[style*=\"position\"] { position: absolute; } .wd-content .word-shape > div, .wd-content .word-shape > p { margin: 0; width: 100%; } .wd-content .word-shape[data-shape=\"rect\"] { border-radius: 0; } .wd-content .word-shape[data-shape=\"round\"], .wd-shp-mini[data-shape=\"round\"] { border-radius: 14px; } .wd-content .word-shape[data-shape=\"ellipse\"], .wd-shp-mini[data-shape=\"ellipse\"] { border-radius: 50%; } .wd-content .word-shape[data-shape=\"line\"] { padding: 0; min-height: 0; background: transparent; overflow: visible; border-radius: 0; border-left: 0; border-right: 0; border-bottom: 0; } .wd-content .word-shape[data-shape=\"triangle\"], .wd-shp-mini[data-shape=\"triangle\"] { clip-path: polygon(50% 0, 100% 100%, 0 100%); padding-top: 38%; border-radius: 0; } .wd-content .word-shape[data-shape=\"diamond\"], .wd-shp-mini[data-shape=\"diamond\"] { clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); border-radius: 0; } .wd-content .word-shape[data-shape=\"hexagon\"], .wd-shp-mini[data-shape=\"hexagon\"] { clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%); border-radius: 0; } .wd-content .word-shape[data-shape=\"arrow\"], .wd-shp-mini[data-shape=\"arrow\"] { clip-path: polygon(0 25%, 60% 25%, 60% 0, 100% 50%, 60% 100%, 60% 75%, 0 75%); border-radius: 0; padding-right: 22%; } .wd-content .word-shape[data-shape=\"star\"], .wd-shp-mini[data-shape=\"star\"] { clip-path: polygon(50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%); border-radius: 0; } .wd-content .word-shape[data-shape=\"plus\"], .wd-shp-mini[data-shape=\"plus\"] { clip-path: polygon(35% 0, 65% 0, 65% 35%, 100% 35%, 100% 65%, 65% 65%, 65% 100%, 35% 100%, 35% 65%, 0 65%, 0 35%, 35% 35%); border-radius: 0; } .wd-content .word-bookmark { display: inline-block; width: 0; height: 0; overflow: hidden; } .wd-content math { font-size: 1.12em; font-family: \"Cambria Math\", \"STIX Two Math\", \"Latin Modern Math\", \"Noto Sans Math\", serif; } .wd-content math[display=\"block\"] { display: block math; margin: 8px 0; text-align: center; } .wd-content math mtd { padding: 0 .55em; } .wd-content .word-textbox { border: 1px dashed #94a3b8; border-radius: 4px; padding: 6px 10px; margin: 8px 0; background: rgba(248, 250, 252, .6); } .wd-content .word-textbox p { margin: 0 0 6px; } @media print { .wd-content { font-size: 11pt; color: #000; } .wd-content h1, .wd-content h2, .wd-content h3 { color: #1f3864; } .wd-content a { color: #1d4ed8; } .wd-content hr.word-pagebreak { visibility: hidden; border: 0; margin: 0; page-break-after: always; } .wd-content .word-textbox { border: 0; background: transparent; padding: 0; } .wd-content .word-shape { -webkit-print-color-adjust: exact; print-color-adjust: exact; } } .wd-content .word-shape[data-shape=\"triangle\"], .wd-content .word-shape[data-shape=\"diamond\"], .wd-content .word-shape[data-shape=\"hexagon\"], .wd-content .word-shape[data-shape=\"arrow\"], .wd-content .word-shape[data-shape=\"star\"], .wd-content .word-shape[data-shape=\"plus\"] { border-width: 0 !important; } .wd-content .word-anchor { position: relative; height: 0; margin: 0; padding: 0; } .wd-content .word-float { position: absolute; box-sizing: border-box; margin: 0; line-height: 1.3; } .wd-content .word-float p { margin: 0; } .wd-content .word-float img { max-width: none; } .wd-content .word-tab { white-space: pre; tab-size: 48px; -moz-tab-size: 48px; } @counter-style wd-decimal-paren { system: extends decimal; suffix: \") \"; } @counter-style wd-alpha-paren { system: extends lower-alpha; suffix: \") \"; } @counter-style wd-upper-alpha-paren { system: extends upper-alpha; suffix: \") \"; } @counter-style wd-roman-paren { system: extends lower-roman; suffix: \") \"; } @counter-style wd-upper-roman-paren { system: extends upper-roman; suffix: \") \"; }";
    var EXTS = ['docx', 'docm', 'dotx', 'dotm'];
    function canView(name) { var e = String(name || '').split('.').pop().toLowerCase(); return EXTS.indexOf(e) >= 0; }

    function loadScript(src, globalName) {
        if (root[globalName]) return Promise.resolve();
        return new Promise(function (ok, bad) {
            var s = document.createElement('script'); s.src = src;
            s.onload = function () { root[globalName] ? ok() : bad(new Error('Nạp ' + src + ' xong nhưng thiếu ' + globalName + '.')); };
            s.onerror = function () { bad(new Error('Không nạp được ' + src + '.')); };
            document.head.appendChild(s);
        });
    }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

    /** ArrayBuffer (.docx) → { html, page, title } */
    function convert(ab, opts) {
        var base = (opts && opts.base) || '/js/';
        return loadScript(base + 'jszip.min.js', 'JSZip').then(function () { return root.JSZip.loadAsync(ab); }).then(function (z) {
            var map = new Map(), jobs = [];
            z.forEach(function (rel, f) {
                if (f.dir) return;
                jobs.push(f.async('uint8array').then(function (u) { map.set(String(rel).replace(/\\/g, '/').replace(/^\/+/, ''), new MBuf(u.buffer, u.byteOffset, u.length)); }));
            });
            return Promise.all(jobs).then(function () {
                if (!map.has('word/document.xml')) throw new Error('File không phải tài liệu Word (.docx) hợp lệ.');
                var clean = function (n) { return String(n || '').replace(/^\/+/, ''); };
                var zip = {
                    names: Array.from(map.keys()),
                    has: function (n) { return map.has(clean(n)); },
                    get: function (n) { return map.get(clean(n)) || null; },
                    text: function (n) { var b = map.get(clean(n)); return b ? b.toString('utf8') : null; }
                };
                return load('docxToHtml').convertDocx(zip, { fidelity: !!(opts && opts.fidelity) });
            });
        });
    }

    var CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";
    /** Dựng tài liệu HTML đầy đủ. mode 'view' = tờ giấy trên nền xám; 'print' = đúng khổ giấy + lề của Word, mỗi trang có chân trang. */
    function wmHtml(w, fixed, pw, ph, mt, mb) {
        if (!w || !w.text) return '';
        var fs = Math.max(40, Math.round((w.hPx || 150) * 0.9));
        var fam = /calibri|arial/i.test(w.font) ? 'Calibri,Carlito,Arial,sans-serif' : esc(w.font) + ',serif';
        if (fixed) {   // in: phần tử cố định lặp lại ở mọi trang
            return '<div class="mn-wm" style="position:fixed;left:50%;top:50%;transform:translate(-50%,-50%) rotate(' + (w.rotation || 0) + 'deg);font:700 ' + fs + 'px/1 ' + fam + ';color:' + esc(w.color) + ';opacity:' + w.opacity + ';white-space:nowrap;pointer-events:none;z-index:0">' + esc(w.text) + '</div>';
        }
        // xem: lát nền lặp theo chiều cao từng trang, chữ nằm giữa vùng chữ của trang
        var cy = mt + (ph - mt - mb) / 2;
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + pw + '" height="' + ph + '"><text x="' + pw / 2 + '" y="' + cy + '" text-anchor="middle" dominant-baseline="central" transform="rotate(' + (w.rotation || 0) + ' ' + pw / 2 + ' ' + cy + ')" font-family="' + fam.replace(/"/g, "'") + '" font-weight="700" font-size="' + fs + '"' + (w.wPx ? ' textLength="' + Math.round(w.wPx) + '" lengthAdjust="spacingAndGlyphs"' : '') + ' fill="' + esc(w.color) + '" fill-opacity="' + w.opacity + '">' + esc(w.text) + '</text></svg>';
        return '<div class="mn-wm" style="position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;z-index:0;background:url(\'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '\') 0 0/' + pw + 'px ' + ph + 'px repeat-y"></div>';
    }
    /** Bản "dòng chảy" cũ (một tờ dài liên tục) — chỉ dùng dự phòng khi dựng trang lỗi. mode 'flow' / 'flow-print'. */
    function buildFlow(res, o) {
        o = o || {};
        var hdr = res.header ? '<div class="mn-hdr">' + res.header + '</div>' : '';
        var ftr = res.footer ? '<div class="mn-ftr">' + res.footer + '</div>' : '';
        var p = res.page || {}, m = p.marginsPx || { top: 96, right: 96, bottom: 96, left: 96 };
        var w = p.widthPx || 794, h = p.heightPx || 1123;
        var title = esc(o.title || res.title || 'Tài liệu Word');
        var head = '<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + CSP + '"><title>' + title + '</title><style>' + WORD_CSS;
        if (o.mode === 'flow-print') {
            return head +
                '@page{size:' + w + 'px ' + h + 'px;margin:' + m.top + 'px ' + m.right + 'px ' + m.bottom + 'px ' + m.left + 'px;' +
                '@bottom-center{content:"' + FOOTER_TEXT + '";font:11px/1 system-ui,Arial,sans-serif;color:#64748b;vertical-align:middle}}' +
                'html,body{margin:0;padding:0;background:#fff}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
                '.wd-content{min-height:0;font-size:16px}' +
                '.mn-hdr,.mn-ftr{position:relative;z-index:1}.mn-hdr{margin-bottom:10px}.mn-ftr{margin-top:14px}' +
                '</style></head><body>' + wmHtml(res.watermark, true) + hdr + '<div class="wd-content">' + res.html + '</div>' + ftr + '</body></html>';
        }
        return head +
            'html,body{margin:0;background:#e2e8f0}body{padding:18px 10px 26px}' +
            '.mn-sheet{width:' + w + 'px;min-height:' + h + 'px;margin:0 auto;background:#fff;box-sizing:border-box;padding:' + m.top + 'px ' + m.right + 'px ' + m.bottom + 'px ' + m.left + 'px;box-shadow:0 12px 34px rgba(15,23,42,.18);border-radius:2px;position:relative}' +
            '.mn-sheet>.wd-content{min-height:' + Math.max(120, h - m.top - m.bottom) + 'px;font-size:16px}' +
            '.mn-foot{margin-top:26px;text-align:center;font:11px/1 system-ui,Arial,sans-serif;color:#94a3b8;letter-spacing:.02em}' +
            '.mn-sheet>.wd-content,.mn-hdr,.mn-ftr{position:relative;z-index:1}.mn-hdr{margin-bottom:10px}.mn-ftr{margin-top:14px}.mn-sheet{overflow:hidden}' +
            '</style></head><body><div class="mn-sheet">' + wmHtml(res.watermark, false, w, h, m.top, m.bottom) + hdr + '<div class="wd-content">' + res.html + '</div>' + ftr + '<div class="mn-foot">' + FOOTER_TEXT + '</div></div></body></html>';
    }

    // ================================================================ CHIA TRANG THẬT (như PDF / Word)
    // Cách làm: nội dung đặt trong 1 khối nhiều cột cao đúng bằng vùng chữ của trang (column-fill:auto) → trình duyệt tự ngắt
    // dòng/đoạn/hàng bảng ở cuối mỗi cột; mỗi cột = 1 trang. Mỗi tờ giấy chứa 1 bản sao khối đó, dịch ngang để chỉ lộ đúng cột của nó.
    // Đầu trang / chân trang / watermark được vẽ lại ở MỌI tờ. Dùng chung cho xem và in PDF (in ra đúng như đang xem).
    var GAP = 32;
    function pagesCss(w, h, m, mode) {
        var c = '*{box-sizing:border-box}html,body{margin:0}' +
            '.mn-page{position:relative;flex:none;width:' + w + 'px;height:' + h + 'px;background:#fff;overflow:hidden}' +
            '.mn-page>*{position:absolute}' +
            '.mn-page>.mn-ph,.mn-page>.mn-pf,.mn-page>.mn-clip,.mn-page>.mn-brand{z-index:1}' +
            '.mn-ph,.mn-pf{overflow:hidden}.mn-ph{margin:0}' +
            '.mn-brand{left:0;right:0;bottom:8px;text-align:center;font:11px/1 system-ui,Arial,sans-serif;color:#64748b;letter-spacing:.02em}' +
            '.wd-content.mn-mc hr.word-pagebreak{visibility:hidden;border:0;margin:0;height:0;break-after:column}' +
            '.wd-content.mn-mc{font-size:16px;min-height:0}.mn-ph.wd-content,.mn-pf.wd-content{font-size:16px;min-height:0}' +
            '*{-webkit-print-color-adjust:exact;print-color-adjust:exact}';
        if (mode === 'print') {
            return c + '@page{size:' + w + 'px ' + h + 'px;margin:0}body{background:#fff}#mn-pages{display:block}' +
                '.mn-page{height:' + (h - 1) + 'px;margin:0;box-shadow:none;break-after:page;page-break-after:always;break-inside:avoid}.mn-page:last-child{break-after:auto;page-break-after:auto}' +
                '@media print{.wd-content.mn-mc,.mn-ph.wd-content,.mn-pf.wd-content{font-size:16px;color:#1f2937}}';
        }
        return c + 'html,body{background:#e2e8f0}body{padding:18px 10px 26px}' +
            '#mn-pages{display:flex;flex-direction:column;align-items:center;gap:16px}' +
            '.mn-page{box-shadow:0 12px 34px rgba(15,23,42,.18);border-radius:2px}';
    }
    // Chế độ "Chuẩn Word": bỏ các giá trị trình soạn (lề đoạn 10px, giãn dòng 1,5, màu/cỡ tiêu đề) — mọi thứ lấy đúng từ file Word
    var FID_CSS = '.wd-content{line-height:normal}.wd-content p,.wd-content li{margin:0}.wd-content ul,.wd-content ol{margin:0}.wd-content li>ul,.wd-content li>ol{margin:0}' +
        '.wd-content h1,.wd-content h2,.wd-content h3,.wd-content h4,.wd-content h5,.wd-content h6{margin:0;font:inherit;font-weight:inherit;color:inherit;line-height:normal}' +
        '.wd-content table.wdf{margin:0;font-size:inherit}.wd-content table.wdf td,.wd-content table.wdf th{padding:0;border:0;min-width:0}.wd-content .word-title,.wd-content .word-subtitle{margin:0;color:inherit}' +
        '.wd-content.mn-mc td,.wd-content.mn-mc th{vertical-align:top}';
    function buildPaged(res, o) {
        var p = res.page || {}, m = p.marginsPx || { top: 96, right: 96, bottom: 96, left: 96 };
        var w = p.widthPx || 794, h = p.heightPx || 1123;
        var title = esc(o.title || res.title || 'Tài liệu Word');
        return '<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + CSP + '"><title>' + title + '</title><style>' + WORD_CSS + pagesCss(w, h, m, o.mode) +
            (res.fidelity ? FID_CSS : '') + '</style></head><body class="' + (o.mode === 'print' ? 'mn-p' : 'mn-v') + '"><div id="mn-pages"></div><div id="mn-src" class="wd-content" style="position:absolute;left:0;top:0;visibility:hidden">' + res.html + '</div></body></html>';
    }
    function measure(d, html, cw) {
        if (!html) return 0;
        var t = d.createElement('div'); t.className = 'wd-content'; t.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;width:' + cw + 'px;font-size:16px;min-height:0'; t.innerHTML = html;
        d.body.appendChild(t); var hh = t.offsetHeight; d.body.removeChild(t); return hh;
    }
    /** Chia nội dung của tài liệu d (đã dựng bằng buildDoc mode 'view'|'print') thành các tờ giấy. Trả { pages, destroy }. */
    // Cột rộng hẹp khác nhau: tìm chiều cao nhỏ nhất đủ chứa, rót lần lượt từng cột, cắt đoạn văn theo dòng.
    // Nội dung cao hơn một trang thì giữ cột đều (CSS) như cũ.
    function balanceCols(d, src, cw, maxH) {
        Array.prototype.forEach.call(src.querySelectorAll('.word-cols-bal'), function (box) {
            var spec = box.getAttribute('data-cols').split(',').map(function (x) { return x.split(':').map(parseFloat); });
            var holder = src.cloneNode(false); holder.removeAttribute('id');
            holder.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;width:' + cw + 'px';
            src.parentNode.appendChild(holder);
            function split(el, col, H) {      // cắt đoạn: phần vừa cột ở lại col, trả về phần còn lại
                var texts = [], total = 0, walker = d.createTreeWalker(el, 4), t;
                while ((t = walker.nextNode())) { texts.push([t, total]); total += t.length; }
                function at(k) { var i = texts.length - 1; while (i > 0 && texts[i][1] > k) i--; return [texts[i][0], k - texts[i][1]]; }
                var top = col.getBoundingClientRect().top, lo = 0, hi = total, r = d.createRange();
                while (lo < hi) {
                    var mid = (lo + hi + 1) >> 1, p = at(mid); r.setStart(el, 0); r.setEnd(p[0], p[1]);
                    if (r.getBoundingClientRect().bottom - top <= H + 0.5) lo = mid; else hi = mid - 1;
                }
                var all = el.textContent, cut = lo >= total ? total : all.lastIndexOf(' ', lo) + 1;
                if (cut <= 0 || cut >= total) return null;
                var q = at(cut), head = el.cloneNode(false); r.setStart(el, 0); r.setEnd(q[0], q[1]);
                head.appendChild(r.extractContents()); head.style.marginBottom = '0'; el.style.textIndent = '0';
                col.insertBefore(head, el);
                return el;
            }
            function fill(H) {
                holder.textContent = '';
                var wrap = d.createElement('div'); wrap.className = 'word-cols'; wrap.style.cssText = 'display:flex;align-items:flex-start';
                holder.appendChild(wrap);
                var queue = Array.prototype.map.call(box.childNodes, function (n) { return n.cloneNode(true); }), fits = true;
                spec.forEach(function (s, i) {
                    var col = d.createElement('div'), last = i === spec.length - 1;
                    col.style.cssText = 'display:flow-root;flex:none;min-width:0;width:' + s[0] + 'px;margin-right:' + (s[1] || 0) + 'px';
                    wrap.appendChild(col);
                    while (queue.length) {
                        var el = queue[0]; col.appendChild(el);
                        if (last || col.getBoundingClientRect().height <= H + 0.5) { queue.shift(); continue; }
                        var rest = el.nodeName === 'P' ? split(el, col, H) : null;
                        col.removeChild(el); if (rest) queue[0] = rest;
                        break;
                    }
                    if (col.getBoundingClientRect().height > H + 0.5) fits = false;
                });
                return fits && !queue.length ? wrap : null;
            }
            var lo = 0, hi = maxH;
            if (fill(hi)) {
                while (hi - lo > 2) { var m = (lo + hi) / 2; if (fill(m)) hi = m; else lo = m; }
                var done = fill(hi);
                if (done) box.parentNode.replaceChild(done, box);
            }
            holder.remove();
        });
    }

    function paginate(d, res, mode) {
        var p = res.page || {}, m = p.marginsPx || { top: 96, right: 96, bottom: 96, left: 96 };
        var W = p.widthPx || 794, H = p.heightPx || 1123;
        var cw = Math.max(120, W - m.left - m.right);
        var hdrD = p.headerPx != null ? p.headerPx : 48, ftrD = p.footerPx != null ? p.footerPx : 48;
        var src = d.getElementById('mn-src'), host = d.getElementById('mn-pages');
        if (!src || !host) throw new Error('Thiếu khung tài liệu để chia trang.');
        // bỏ ngắt trang ngay đầu tài liệu (Word không sinh trang trắng ở đầu)
        while (src.firstElementChild && src.firstElementChild.matches('hr.word-pagebreak')) src.removeChild(src.firstElementChild);
        // đầu/chân trang dài hơn lề → đẩy vùng chữ xuống / lên như Word
        var fp = res.first || null;
        var hh = Math.max(measure(d, res.header, cw), fp ? measure(d, fp.header, cw) : 0), fh = Math.max(measure(d, res.footer, cw), fp ? measure(d, fp.footer, cw) : 0);
        var top = hh ? Math.max(m.top, hdrD + hh + 4) : m.top, bot = fh ? Math.max(m.bottom, ftrD + fh + 4) : m.bottom;
        var bodyH = Math.max(160, H - top - bot);
        src.classList.add('mn-mc');
        src.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;width:' + cw + 'px;height:' + bodyH + 'px;column-width:' + cw + 'px;column-gap:' + GAP + 'px;column-fill:auto';
        balanceCols(d, src, cw, bodyH);
        var sw = src.scrollWidth, n = Math.round((sw - cw) / (cw + GAP)) + 1;
        if (!(n >= 1)) n = 1; if (n > 800) n = 800;
        var wmHtmlStr = wmHtml(res.watermark, false, W, H, m.top, m.bottom);
        var pages = [], clips = [], live = [];
        function populate(i) {
            if (live[i]) return; var c = src.cloneNode(true); c.removeAttribute('id');
            c.style.cssText += ';left:8px;display:block;visibility:visible;transform:translateX(' + (-i * (cw + GAP)) + 'px)';
            clips[i].appendChild(c); live[i] = true;
        }
        function unpopulate(i) { if (!live[i]) return; while (clips[i].firstChild) clips[i].removeChild(clips[i].firstChild); live[i] = false; }
        var frag = d.createDocumentFragment();
        for (var i = 0; i < n; i++) {
            var pg = d.createElement('div'); pg.className = 'mn-page'; pg.setAttribute('data-page', String(i + 1));
            var hf = i === 0 && fp ? fp : res;   // "trang đầu khác"
            pg.innerHTML = wmHtmlStr +
                (hf.header ? '<div class="mn-ph wd-content" style="left:' + m.left + 'px;top:' + hdrD + 'px;width:' + cw + 'px">' + hf.header + '</div>' : '') +
                '<div class="mn-clip" style="left:' + (m.left - 8) + 'px;top:' + top + 'px;width:' + (cw + 16) + 'px;height:' + (bodyH + 4) + 'px;overflow:hidden"></div>' +
                (hf.footer ? '<div class="mn-pf wd-content" style="left:' + m.left + 'px;bottom:' + ftrD + 'px;width:' + cw + 'px">' + hf.footer + '</div>' : '') +
                '<div class="mn-brand">' + FOOTER_TEXT + '</div>';
            [['.mn-f-page', i + 1], ['.mn-f-numpages', n]].forEach(function (f) { pg.querySelectorAll(f[0]).forEach(function (e) { e.textContent = String(f[1]); }); });
            clips[i] = pg.querySelector('.mn-clip'); pages.push(pg); frag.appendChild(pg);
        }
        host.appendChild(frag);
        src.style.display = 'none';   // bản đo chỉ để nhân bản
        var io = null;
        if (mode === 'print' || n <= 3) { for (var k = 0; k < n; k++) populate(k); }
        else {
            try {
                io = new IntersectionObserver(function (es) {
                    es.forEach(function (e) { var idx = pages.indexOf(e.target); if (idx < 0) return; if (e.isIntersecting) populate(idx); else if (n > 30) unpopulate(idx); });
                }, { root: d, rootMargin: '1600px 0px' });
                pages.forEach(function (pg) { io.observe(pg); });
                populate(0); populate(1);
            } catch (_) { for (var j = 0; j < n; j++) populate(j); }
        }
        return { pages: n, body: { top: top, bottom: bot, height: bodyH }, destroy: function () { if (io) io.disconnect(); } };
    }
    function buildDoc(res, o) {
        o = o || {};
        if (o.mode === 'flow' || o.mode === 'flow-print') return buildFlow(res, o);
        return buildPaged(res, o);
    }
    function blobUrl(html) { return URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })); }
    function baseName(n) { return String(n || 'tai-lieu').replace(/\.[^.]+$/, ''); }
    function toResult(x, opts) { return x && typeof x.html === 'string' ? Promise.resolve(x) : convert(x, { base: opts && opts.base, fidelity: opts && opts.fidelity != null ? !!opts.fidelity : getPref() }); }
    // Chế độ hiển thị nhớ theo trình duyệt: "Chuẩn Word" (mặc định) hay "Mặc định" (HTML gọn). Cả xem lẫn Tải PDF dùng cùng chế độ.
    var PREF_KEY = 'mnha.docx.fidelity';
    function getPref() { try { var v = root.localStorage.getItem(PREF_KEY); return v == null ? true : v === '1'; } catch (_) { return true; } }
    function setPref(f) { try { root.localStorage.setItem(PREF_KEY, f ? '1' : '0'); } catch (_) { } }

    /** Mở hộp thoại In của trình duyệt cho tài liệu (khổ giấy + lề đúng như Word, chân trang "repository-mnha"). Người dùng chọn "Lưu dưới dạng PDF". */
    function printPdf(src, name, opts) {
        return toResult(src, opts).then(function (res) {
            var ttl = baseName(name) || res.title;
            var urls = [blobUrl(buildDoc(res, { mode: 'print', title: ttl })), null];
            return new Promise(function (ok, bad) {
                var f = document.createElement('iframe'), done = false, fellBack = false;
                f.setAttribute('aria-hidden', 'true'); f.title = 'In ' + baseName(name);
                f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
                function cleanup() { if (done) return; done = true; setTimeout(function () { urls.forEach(function (u) { try { if (u) URL.revokeObjectURL(u); } catch (_) { } }); if (f.parentNode) f.parentNode.removeChild(f); }, 1000); }
                f.onload = function () {
                    var d = null;
                    try { d = f.contentDocument; if (!fellBack) paginate(d, res, 'print'); }
                    catch (e) {   // chia trang lỗi → in bản dòng chảy cũ
                        if (!fellBack) { fellBack = true; urls[1] = blobUrl(buildDoc(res, { mode: 'flow-print', title: ttl })); f.src = urls[1]; return; }
                    }
                    var ready = d && d.fonts && d.fonts.ready ? d.fonts.ready.catch(function () { }) : Promise.resolve();
                    ready.then(function () {
                        setTimeout(function () {
                            try {
                                var w = f.contentWindow; w.addEventListener('afterprint', cleanup); w.focus(); w.print(); ok(res);
                                setTimeout(cleanup, 10 * 60 * 1000);
                            } catch (e) { cleanup(); bad(e); }
                        }, 350);
                    });
                };
                f.src = urls[0]; document.body.appendChild(f);
            });
        });
    }

    /** Vẽ tài liệu vào host (iframe cuộn được, tự thu nhỏ vừa chiều ngang).
     *  opts.fidelity = true → chế độ "Chuẩn Word" (bảng, viền, lề, màu đúng như file Word); mặc định = dạng HTML gọn.
     *  Trả { setFidelity(bool), fidelity, printPdf(), destroy(), pages, result } — "Tải PDF" in đúng chế độ đang xem. */
    function render(host, ab, opts) {
        opts = opts || {};
        host.innerHTML = '';
        var msg = document.createElement('div'); msg.style.cssText = 'padding:16px;font-size:14px;color:#475569'; msg.textContent = 'Đang dựng tài liệu…'; host.appendChild(msg);
        var dead = false, frame = null, url = null, fid = opts.fidelity != null ? !!opts.fidelity : getPref(), resCache = {}, pager = null, cur = null, onResize = null, seq = 0;
        var bar = document.createElement('div'), bBtns = {};
        bar.className = 'mn-modebar'; bar.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:0 0 8px;font:13px system-ui,Arial,sans-serif;color:#475569';
        bar.appendChild(document.createTextNode('Hiển thị:'));
        [[false, 'Mặc định', 'Dạng HTML gọn, dễ đọc'], [true, 'Chuẩn Word', 'Bảng, viền, màu, căn lề đúng như file Word (cũng là bản dùng khi Tải PDF)']].forEach(function (d) {
            var b = document.createElement('button'); b.type = 'button'; b.textContent = d[1]; b.title = d[2]; b.setAttribute('data-mode', d[0] ? 'word' : 'default');
            b.style.cssText = 'padding:4px 12px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;color:#334155;cursor:pointer;font:inherit';
            b.onclick = function () { setPref(d[0]); if (api) api.setFidelity(d[0]); };
            bBtns[d[0] ? 'w' : 'd'] = b; bar.appendChild(b);
        });
        function paintBar() { ['d', 'w'].forEach(function (k) { var on = (k === 'w') === fid; bBtns[k].style.background = on ? '#1d4ed8' : '#fff'; bBtns[k].style.color = on ? '#fff' : '#334155'; bBtns[k].style.borderColor = on ? '#1d4ed8' : '#cbd5e1'; bBtns[k].setAttribute('aria-pressed', on ? 'true' : 'false'); }); }
        var api = null;
        function getRes(f) {
            var k = f ? 'w' : 'd';
            if (!resCache[k]) resCache[k] = convert(ab, { base: opts.base, fidelity: f });
            return resCache[k];
        }
        function draw(f) {
            var my = ++seq;
            msg.textContent = 'Đang dựng tài liệu…'; if (!bar.parentNode) host.insertBefore(bar, host.firstChild); paintBar(); if (!msg.parentNode) host.appendChild(msg);
            return getRes(f).then(function (res) {
                if (dead || my !== seq) return null;
                cur = res; fid = f; paintBar();
                var ttl = baseName(opts.name) || res.title, fellBack = false;
                if (frame) { try { frame.remove(); } catch (_) { } }
                if (url) { try { URL.revokeObjectURL(url); } catch (_) { } }
                pager = null;
                url = blobUrl(buildDoc(res, { mode: 'view', title: ttl }));
                frame = document.createElement('iframe');
                frame.setAttribute('sandbox', 'allow-same-origin'); frame.title = opts.name || res.title || 'Tài liệu Word';
                frame.style.cssText = 'width:100%;border:0;border-radius:8px;background:#e2e8f0;height:calc(' + (opts.height || 'calc(100vh - 220px)') + ' - 40px)';
                var pageW = (res.page && res.page.widthPx) || 794, fr = frame;
                function fit() {
                    try {
                        var d = fr.contentDocument; if (!d || !d.documentElement) return;
                        var z = Math.min(1, (fr.clientWidth - 20) / pageW); d.documentElement.style.zoom = z > 0 ? String(z) : '1';
                    } catch (_) { }
                }
                fr._fit = fit;
                fr.onload = function () {
                    if (!fellBack) {
                        try { pager = paginate(fr.contentDocument, res, 'view'); }
                        catch (e) {   // chia trang lỗi → bản dòng chảy cũ (một tờ dài)
                            fellBack = true; try { URL.revokeObjectURL(url); } catch (_) { } url = blobUrl(buildDoc(res, { mode: 'flow', title: ttl })); fr.src = url; return;
                        }
                    }
                    msg.remove(); fit();
                };
                fr.src = url; host.appendChild(fr);
                return res;
            });
        }
        return draw(fid).then(function (res) {
            if (dead) return null;
            onResize = function () { if (frame && frame._fit) frame._fit(); }; window.addEventListener('resize', onResize);
            api = {
                get result() { return cur; },
                get fidelity() { return fid; },
                get pages() { return pager ? pager.pages : 0; },
                setFidelity: function (f) { f = !!f; return f === fid ? Promise.resolve(cur) : draw(f); },
                printPdf: function () { return printPdf(cur, opts.name, { base: opts.base, fidelity: fid }); },
                destroy: function () { dead = true; if (onResize) window.removeEventListener('resize', onResize); try { if (url) URL.revokeObjectURL(url); } catch (_) { } host.innerHTML = ''; }
            };
            return api;
        }).catch(function (e) {
            msg.style.color = '#b91c1c'; msg.textContent = (e && e.message ? e.message : 'Không đọc được file Word.') + ' Bạn có thể bấm "Tải .docx" để mở bằng Word.';
            if (opts.onError) opts.onError(e);
            throw e;
        });
    }

    root.DocxView = { canView: canView, render: render, printPdf: printPdf, convert: convert, buildDoc: buildDoc, paginate: paginate, EXTS: EXTS, FOOTER_TEXT: FOOTER_TEXT };
})(typeof window !== 'undefined' ? window : this);
