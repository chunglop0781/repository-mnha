// Chạy vsTextmate.js với grammar/theme đã tải, so màu với ảnh chụp VS Code.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '../public/vendor/vscode');
const load = (f) => { const m = { exports: {} }; new Function('module', 'exports', fs.readFileSync(path.join(dir, f), 'utf8'))(m, m.exports); return m.exports; };
const win = { vscodetextmate: load('textmate.js'), onig: load('oniguruma.js'), dispatchEvent() {} };
const doc = { createElement: () => ({}), head: { appendChild: (s) => setImmediate(s.onload) } };
const fetchFile = async (u) => {
    const b = fs.readFileSync(path.join(dir, path.basename(u)));
    return { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
};
new Function('window', 'document', 'fetch', 'Event', fs.readFileSync(path.join(__dirname, '../public/js/vsTextmate.js'), 'utf8'))(win, doc, fetchFile, class {});
const render = async (code, lang, file) => {
    for (let i = 0; i < 200; i++) { const h = win.VsTextmate.render(code, lang, file); if (h !== null) return h; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error('không nạp được ' + lang);
};
const has = (h, color, text) => assert(h.includes(`<span style="color:${color}">${text}`) || h.includes(`<span style="color:${color.toUpperCase()}">${text}`), `${color} ${text}`);
(async () => {
    const j = await render('class A { public void setMa(String maMoi){ return; } }', 'java');
    has(j, '#569CD6', 'public'); has(j, '#4EC9B0', 'void'); has(j, '#D2A8FF', 'setMa'); has(j, '#FFA657', 'maMoi'); has(j, '#569CD6', 'return');
    const p = await render('def __init__(self):\n    for x in y: print("a")', 'python');
    has(p, '#DCDCAA', '__init__'); has(p, '#569CD6', 'for'); has(p, '#DCDCAA', 'print'); has(p, '#A5D6FF', '"');
    for (const [lang, code] of [['cpp', '#include <a>\nint main(){}'], ['sql', 'SELECT 1;'], ['r', 'x <- 1'], ['html', '<p class="a">x</p>']]) {
        const plain = (await render(code, lang)).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
        assert.strictEqual(plain, code);
    }
    await render('a{color:red}', 'html', 'style.css');
    assert.strictEqual(win.VsTextmate.render('abc', 'java', 'input.txt'), null);
    console.log('OK');
})().catch((e) => { console.error(e); process.exit(1); });
