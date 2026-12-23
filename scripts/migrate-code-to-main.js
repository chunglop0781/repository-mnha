// scripts/migrate-code-to-main.js
// Chuyển code người dùng đã lưu (.java .py .sql .r .rmd .net và .asm .inc của emu8086) từ repo phụ (repository-mnha-database-1, -2…) về repo CHÍNH.
// File chữ luôn ở repo chính (services/githubPool.js → isText); script này dọn các file lưu từ trước khi có quy tắc đó.
//   Xem trước (mặc định, KHÔNG sửa gì):  node scripts/migrate-code-to-main.js
//   Chạy thật:                            node scripts/migrate-code-to-main.js --yes
//   --ext=java,py,sql,asm,inc,r,rmd,net  (mặc định)  ·  vd --ext=java,py,sql,asm,inc,txt,cpp để chuyển thêm đuôi khác (chỉ đuôi thuộc "file chữ")
//   --all : chuyển MỌI file chữ (cpp, html, css, js…) đang ở repo phụ
// An toàn: chép sang repo chính trước, thành công mới xoá bản ở repo phụ; chạy lại nhiều lần không sao.
require('dotenv').config();
const gh = require('../services/githubService');
const { migrate, DEFAULT_EXTS } = require('../services/githubMigrateCode');

const argv = process.argv.slice(2);
const val = (n) => { const a = argv.find((x) => x.startsWith('--' + n + '=')); return a ? a.slice(n.length + 3) : null; };
const apply = argv.includes('--yes');
const all = argv.includes('--all');
const exts = (val('ext') || DEFAULT_EXTS.join(',')).split(',').map((s) => s.trim()).filter(Boolean);

(async () => {
    if (!gh.isConfigured || !gh.pool || !gh.pool.enabled()) throw new Error('Chưa cấu hình GitHub hoặc GITHUB_REPO_POOL=off — không có repo phụ để chuyển.');
    console.log(apply ? `CHẠY THẬT — chuyển ${all ? 'mọi file chữ' : 'đuôi: ' + exts.join(', ')}` : `XEM TRƯỚC (thêm --yes để chạy thật) — ${all ? 'mọi file chữ' : 'đuôi: ' + exts.join(', ')}`);
    const r = await migrate(gh.pool, { exts, all, apply, log: (m) => console.log(m) });
    if (r.truncated) console.warn('⚠ Cây repo bị GitHub cắt bớt (repo quá lớn) — có thể còn sót file, chạy lại sau.');
    if (!apply) r.moved.forEach((m) => console.log(`  sẽ chuyển: ${m.path}  (từ ${m.from}${m.alreadyInMain ? ', repo chính đã có bản → chỉ xoá bản phụ' : ''})`));
    console.log(`\nQuét ${r.scanned} file · ${apply ? 'đã chuyển' : 'sẽ chuyển'} ${r.moved.length} · bỏ qua ${r.skipped.length} · lỗi ${r.errors.length}`);
    r.skipped.forEach((s) => console.log('  bỏ qua:', s.path, '-', s.reason));
    r.errors.forEach((e) => console.error('  LỖI:', e.path, '-', e.error));
    process.exit(r.errors.length ? 1 : 0);
})().catch((e) => { console.error('❌', e.message); process.exit(1); });
