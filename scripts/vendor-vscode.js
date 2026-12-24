// Tải theme + grammar CHÍNH THỨC của VS Code và engine tô màu về public/vendor/vscode/.
//   node scripts/vendor-vscode.js
// Thêm ngôn ngữ mới: tìm grammar trong github.com/microsoft/vscode/tree/main/extensions, thêm vào GRAMMARS
// (và ngôn ngữ / đuôi file vào public/js/vsTextmate.js), rồi chạy lại.
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '../public/vendor/vscode');
const EXT = 'https://raw.githubusercontent.com/microsoft/vscode/main/extensions/';
const NPM = 'https://cdn.jsdelivr.net/npm/';
const GRAMMARS = {
    'source.java': 'java/syntaxes/java', 'source.python': 'python/syntaxes/MagicPython',
    'source.cpp': 'cpp/syntaxes/cpp', 'source.c': 'cpp/syntaxes/c', 'source.cpp.embedded.macro': 'cpp/syntaxes/cpp.embedded.macro',
    'source.sql': 'sql/syntaxes/sql', 'source.r': 'r/syntaxes/r', 'text.html.basic': 'html/syntaxes/html',
    'source.css': 'css/syntaxes/css', 'source.js': 'javascript/syntaxes/JavaScript', 'source.json': 'json/syntaxes/JSON',
    'text.xml': 'xml/syntaxes/xml'
};
const THEMES = ['dark_vs', 'dark_plus', 'dark_modern', '2026-dark'];   // cái sau đè cái trước
// Theme trên nhánh main đang cho từ khoá màu đỏ cam / tím; ảnh chụp VS Code của chủ repo là màu xanh → theo ảnh.
const BLUE = '#569cd6';

async function get(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status + ' ' + url);
    return Buffer.from(await r.arrayBuffer());
}
(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const save = (name, data) => fs.writeFileSync(path.join(OUT, name), data);
    save('textmate.js', await get(NPM + 'vscode-textmate@9.4.1/release/main.js'));
    save('oniguruma.js', await get(NPM + 'vscode-oniguruma@2.0.1/release/main.js'));
    save('onig.wasm', await get(NPM + 'vscode-oniguruma@2.0.1/release/onig.wasm'));
    for (const [scope, p] of Object.entries(GRAMMARS)) save(scope + '.json', await get(EXT + p + '.tmLanguage.json'));
    const rules = [{ settings: { foreground: '#bbbebf', background: '#121314' } }];
    for (const t of THEMES) {
        const json = new Function('return (' + (await get(EXT + 'theme-defaults/themes/' + t + '.json')).toString('utf8') + ')')();
        for (const r of json.tokenColors || []) {
            const c = String(r.settings.foreground || '').toLowerCase();
            const scopes = [].concat(r.scope);
            const isKeyword = c === '#c586c0' || (c === '#ff7b72' && scopes.some((s) => /^(keyword|storage)/.test(s)));
            rules.push(isKeyword ? { scope: r.scope, settings: { ...r.settings, foreground: BLUE } } : r);
        }
    }
    save('theme.json', JSON.stringify({ settings: rules }));
    save('NOTICE.txt', 'Grammar, theme: microsoft/vscode (MIT). vscode-textmate, vscode-oniguruma: Microsoft (MIT).\n');
    console.log('Đã tải xong vào ' + OUT);
})().catch((e) => { console.error(e.message); process.exit(1); });
