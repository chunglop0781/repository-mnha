// data-rieng/hook.js — bật chế độ "backend tài khoản riêng" mà KHÔNG sửa file cũ:
//   • require('./models/User|OTP|LoginAttempt') của code cũ → bản ghi vào repo tài khoản (data-rieng/models/*)
//   • MONGODB_URI (nếu có) CHỈ dùng cho SỐ LIỆU mức sử dụng: đếm cứ cộng vào MongoDB, hết ngày code cũ tự chốt đẩy sang GitHub (services/connect/usage.js, không đổi).
//     TÀI KHOẢN thì không đụng MongoDB. Không đặt MONGODB_URI → dùng mongoose giả và tắt lưu mức sử dụng (chỉ còn kiểm tra kết nối).
// Chỉ chạy khi có ACCOUNT_REPO. Không có → không đụng gì, repo chạy y như cũ.
'use strict';
const Module = require('module');
const path = require('path');
const cfg = require('./config');

const ROOT = path.resolve(__dirname, '..');
// require TĨNH (không ghép chuỗi đường dẫn) để Vercel biết đóng gói data-rieng/models/* vào bản deploy
const MODELS = {
    [path.join(ROOT, 'models', 'User.js')]: () => require('./models/User'),
    [path.join(ROOT, 'models', 'OTP.js')]: () => require('./models/OTP'),
    [path.join(ROOT, 'models', 'LoginAttempt.js')]: () => require('./models/LoginAttempt')
};

const mongooseStub = {
    connect: async () => mongooseStub, disconnect: async () => {}, set() {}, models: {},
    connection: { readyState: 0, collection() { throw new Error('data-rieng: không dùng MongoDB'); } }
};

let installed = false;
function install({ stubMongo = false, prefix = null } = {}) {
    if (installed) return;
    installed = true;
    // ⛔ CẤM SỬA sai: web RIÊNG (có ACCOUNT_REPO) lưu code/file ở data-rieng/<uid>/…; web CHÍNH (không ACCOUNT_REPO) không vào đây → lưu ở GỐC. Hai bộ dữ liệu tách biệt, xem data-rieng/README.md "HAI WEB".
    if (prefix) require('./prefix').install(prefix);     // PHẢI trước khi config/github tạo Octokit
    const orig = Module._load;
    Module._load = function (request, parent, isMain) {
        if (stubMongo && request === 'mongoose') return mongooseStub;
        if (request.startsWith('.') && request.includes('models/') && parent) {
            let file; try { file = Module._resolveFilename(request, parent, isMain); } catch (_) { file = null; }
            if (file && MODELS[file]) return MODELS[file]();
        }
        return orig.apply(this, arguments);
    };
    if (!stubMongo) return;      // có MongoDB thật → usage.js chạy nguyên như cũ
    // Không có MongoDB: tắt lưu mức sử dụng (bộ đếm không ghi, cron chốt ngày không làm gì). Các hàm ĐỌC (xem số cũ ở /connect) giữ nguyên.
    const usage = require('../services/connect/usage');
    const noop = () => {};
    Object.assign(usage, {
        note: noop, noteOrigin: noop, noteCloud: noop, schedule: noop,
        flush: async () => ({ skipped: true, disabled: true }),
        archive: async () => ({ ok: true, disabled: true }),
        hasEndedDays: async () => false,
        middleware: () => (req, res, next) => next(),
        archiveHandler: (req, res) => res.json({ ok: true, disabled: true })
    });
}

/** Trả cấu hình đang bật (hoặc null nếu chưa đặt ACCOUNT_REPO). */
const isNode = () => String(process.env.DATA_NODE || '').toLowerCase() === 'on';

/** WEB DỮ LIỆU (DATA_NODE=on): phục vụ cả web chính lẫn web riêng → tiền tố data-rieng/ chỉ áp theo từng request (phiếu rg=1 do web riêng ký), KHÔNG toàn cục. */
function installNodeScoped() {
    const dOwner = cfg.clean(process.env.GITHUB_OWNER), dRepo = cfg.clean(process.env.GITHUB_REPO);
    if (!dOwner || !dRepo) return false;
    const dir = String(cfg.clean(process.env.ACCOUNT_DIR) || 'data-rieng').replace(/^\/+|\/+$/g, '');
    require('./prefix').install({ owner: dOwner, repo: dRepo, dir, scoped: true });
    console.log(`🗂️  data-rieng: web dữ liệu — phiếu của web riêng (rg=1) ghi vào ${dOwner}/${dRepo}(-N)/${dir}/<user_id>/…, phiếu của web chính ghi ở gốc`);
    return true;
}

function installIfEnabled() {
    if (isNode()) installNodeScoped();           // trước mọi Octokit; web dữ liệu không bao giờ bật tiền tố toàn cục
    let c;
    try { c = cfg.load(); }
    catch (e) {                                   // cấu hình sai: KHÔNG làm sập cả hàm — báo rõ trong log, các thao tác tài khoản sẽ báo lỗi này
        if (!cfg.clean(process.env.ACCOUNT_REPO || process.env.ACCOUNT_REPO_URL)) return null;
        console.error('❌ data-rieng: ' + e.message);
        c = { owner: '?', repo: '?', branch: '?', dir: '?', bad: true };
    }
    if (!c) return null;
    const stubMongo = !process.env.MONGODB_URI;
    if (stubMongo) process.env.MONGODB_URI = 'data-rieng://github-account-store';   // server.js đòi biến này; giá trị giả không được dùng để nối
    // Code + tài liệu + file của người dùng nằm ở repo DỮ LIỆU (GITHUB_REPO + <repo>-1, -2…) dưới <dir>/<user_id>/… (vd data-rieng/<user_id>/codes/cpp).
    // Sổ web kết nối, v-s/*, usage/*, github/repos/… vẫn ở GỐC repo dữ liệu (dùng chung với các web kết nối khác). Tài khoản (users.json…) ở repo ACCOUNT_REPO.
    // Tắt: ACCOUNT_DATA_SPLIT=off (file người dùng ở gốc repo như trước).
    const dOwner = cfg.clean(process.env.GITHUB_OWNER), dRepo = cfg.clean(process.env.GITHUB_REPO);
    const split = !c.bad && !!dOwner && !!dRepo && cfg.clean(process.env.ACCOUNT_DATA_SPLIT).toLowerCase() !== 'off';
    install({ stubMongo, prefix: split && !isNode() ? { owner: dOwner, repo: dRepo, dir: c.dir } : null });   // web dữ liệu đã cài bản theo phạm vi ở trên
    console.log(`🗂️  data-rieng: tài khoản ở GitHub ${c.owner}/${c.repo}@${c.branch}/${c.dir}/ (bcrypt một chiều; admin chính ${cfg.ADMIN_EMAIL}); code/file người dùng: ` + (split && !isNode() ? `${dOwner}/${dRepo}(-N)/${c.dir}/<user_id>/…` : 'ở gốc repo dữ liệu (không tiền tố)') + '; số liệu mức sử dụng: ' + (stubMongo ? 'TẮT (không có MONGODB_URI)' : 'lưu MongoDB rồi tự chốt sang GitHub'));
    return { ...c, mongoForUsage: !stubMongo, dataSplit: split };
}

module.exports = { install, installIfEnabled, mongooseStub };
