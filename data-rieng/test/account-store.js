// node -r ./test/_stubs.js data-rieng/test/account-store.js — kiểm tra backend tài khoản riêng bằng GitHub giả (không cần mạng / MongoDB)
process.env.SESSION_ENC_KEY = 'k'.repeat(40);
process.env.NODE_ENV = 'test';
const assert = require('assert');
const path = require('path');
const files = new Map(); let commits = 0;
const gh = {
    readJsonFile: async (p) => (files.has(p) ? JSON.parse(files.get(p)) : null),
    writeJsonFile: async (p, d) => { commits++; files.set(p, JSON.stringify(d)); },
    updateJsonFile: async (p, fn) => { if (!files.has(p)) throw new Error('404'); commits++; files.set(p, JSON.stringify(await fn(JSON.parse(files.get(p))))); }
};
require('../store').setDb(require('../db').createDb({ gh, dir: 'data-rieng', cacheMs: 0 }));
const User = require('../models/User'), OTP = require('../models/OTP'), LA = require('../models/LoginAttempt');
const throttle = (() => { // loginThrottleService thật, trỏ vào LoginAttempt giả
    const Module = require('module'), orig = Module._load;
    Module._load = function (r, ...a) { return /models\/LoginAttempt$/.test(r) ? LA : orig.call(this, r, ...a); };
    const t = require(path.join(__dirname, '..', '..', 'services', 'loginThrottleService')); Module._load = orig; return t;
})();

(async () => {
    // 1. tài khoản: tạo / tìm / mật khẩu chỉ ở select('+password')
    const u = await User.create({ name: 'An', email: ' An@Mail.com ', password: '$2b$12$hash', role: 'client', status: 'pending', userKey: null });
    assert(/^[0-9a-f]{24}$/.test(u._id) && u.email === 'an@mail.com' && u.password === undefined);
    assert.strictEqual((await User.findOne({ email: 'AN@mail.com' }))._id, u._id);
    assert.strictEqual((await User.findOne({ email: 'an@mail.com' }).select('+password')).password, '$2b$12$hash');
    assert.strictEqual((await User.findById(u._id).lean()).password, undefined);
    assert.strictEqual(await User.findOne({ email: 'khong@co.vn' }), null);
    await assert.rejects(User.create({ name: 'x', email: 'an@mail.com', password: 'h' }), (e) => e.code === 11000);
    console.log('✓ tạo/tìm user, mật khẩu chỉ trả khi select(+password), email trùng bị chặn');

    // 2. quyền upload giữ nguyên quy tắc: client/pending không tải file; admin có
    const up = require('../../middleware/uploadAuth');
    assert.strictEqual(up.canUploadFiles(await User.findById(u._id)), false);
    // 3. admin cố định
    const a = await User.create({ name: 'Hùng Anh', email: 'Hunganh.okokok.0@gmail.com', password: '$2b$12$h2', role: 'client', status: 'pending', userKey: null });
    assert(a.role === 'admin' && a.status === 'approved' && a.userKey === null && up.isDefaultAdmin(a) && up.canUploadFiles(a));
    const fake = await User.create({ name: 'Giả', email: 'fake@x.vn', password: 'h', role: 'admin' });
    assert.strictEqual(fake.role, 'client'); assert(!up.isDefaultAdmin(fake));
    console.log('✓ chỉ hunganh.okokok.0@gmail.com là admin mặc định; email khác xin role admin → client; quyền upload như cũ');
    const r = await User.upsertAdmin({ passwordHash: '$2b$12$new' });
    assert.strictEqual(r.created, false); assert.strictEqual((await User.findOne({ email: a.email }).select('+password')).password, '$2b$12$new');
    assert(!files.get('data-rieng/users.json').includes('mật khẩu'));
    console.log('✓ seed admin: đặt lại băm, không tạo bản trùng');

    // 4. OTP: mã không nằm rõ trong file, đếm lần thử nguyên tử, cooldown dùng updatedAt, hết hạn tự mất
    await OTP.create({ email: 'an@mail.com', code: '123456', type: 'register', expiresAt: new Date(Date.now() + OTP.OTP_TTL_MS), payload: { name: 'An', passwordHash: 'x' } });
    assert(!files.get('data-rieng/otps.json').includes('123456'));
    const o = await OTP.findOne({ email: 'an@mail.com', type: 'register' });
    assert(o.code === '123456' && o.updatedAt instanceof Date && o.payload.name === 'An');
    const b = await OTP.findOneAndUpdate({ _id: o._id }, { $inc: { attempts: 1 } }, { new: true }); assert.strictEqual(b.attempts, 1);
    await OTP.deleteMany({ email: 'an@mail.com', type: 'register' }); assert.strictEqual(await OTP.findOne({ email: 'an@mail.com', type: 'register' }), null);
    let n = commits; await OTP.deleteMany({ email: 'an@mail.com', type: 'register' }); assert.strictEqual(commits, n);
    await OTP.create({ email: 'z@z.vn', code: '000000', type: 'register', expiresAt: new Date(Date.now() - 1000) });
    assert.strictEqual(await OTP.findOne({ email: 'z@z.vn', type: 'register' }), null);
    console.log('✓ OTP: mã mã hoá, tăng lần thử, xoá, hết hạn; xoá khi không có gì → không commit');

    // 5. khoá đăng nhập sai: dùng loginThrottleService THẬT của repo
    const dev = throttle.identify({ headers: { 'user-agent': 'Mozilla/5.0 Chrome/126 Windows NT 10' }, ip: '1.2.3.4' }, 'an@mail.com');
    assert.strictEqual((await throttle.check(dev)).locked, false);
    for (let i = 1; i <= 4; i++) { const f = await throttle.recordFailure(dev, { userId: u._id }); assert(!f.locked && f.remaining === 5 - i); }
    const f5 = await throttle.recordFailure(dev, { userId: u._id }); assert(f5.locked && f5.seconds === 60);
    const g = await throttle.check(dev); assert(g.locked && g.seconds >= 59 && g.seconds <= 60);
    await throttle.clear(dev); assert.strictEqual((await throttle.check(dev)).locked, false);
    n = commits; await throttle.clear(dev); assert.strictEqual(commits, n);
    console.log('✓ sai 5/5 → khoá 60s, đăng nhập đúng xoá bộ đếm, xoá khi trống không commit');

    // 6. commit message / file không lộ email
    assert(!JSON.stringify([...files.keys()]).includes('@'));
    // 7. hook: models cũ → bản mới, mongoose giả
    delete process.env.MONGODB_URI; process.env.ACCOUNT_REPO = 'https://github.com/hunganhcodeserver/repository-mnha-account';
    const hook = require('../hook'); const c = hook.installIfEnabled();
    assert(c.owner === 'hunganhcodeserver' && c.repo === 'repository-mnha-account' && c.dir === 'data-rieng');
    assert.strictEqual(require('../../models/User'), User); assert.strictEqual(require('../../models/OTP'), OTP); assert.strictEqual(require('../../models/LoginAttempt'), LA);
    assert.strictEqual(require('mongoose').connection.readyState, 0);
    assert.strictEqual(c.mongoForUsage, false);      // test chạy không có MONGODB_URI → mongoose giả, tắt lưu mức sử dụng
    const usage = require('../../services/connect/usage'); assert.deepStrictEqual(await usage.flush(), { skipped: true, disabled: true });
    console.log('✓ hook: models/* → repo tài khoản; không có MONGODB_URI → mongoose giả + tắt mức sử dụng (có MONGODB_URI thì usage chạy như cũ)');
    assert.deepStrictEqual(require('../config').parseRepo('hunganhcodeserver/repository-mnha-account'), { owner: 'hunganhcodeserver', repo: 'repository-mnha-account' });
    // 7b. giá trị dán có ngoặc kép / khoảng trắng vẫn nhận; sai hẳn thì báo lỗi rõ chứ không làm sập
    const cf = require('../config');
    assert.deepStrictEqual(cf.parseRepo('"https://github.com/hunganhcodeserver/repository-mnha-account"'), { owner: 'hunganhcodeserver', repo: 'repository-mnha-account' });
    assert.deepStrictEqual(cf.parseRepo(" 'hunganhcodeserver/repository-mnha-account.git/' "), { owner: 'hunganhcodeserver', repo: 'repository-mnha-account' });
    assert.strictEqual(cf.load({ ACCOUNT_REPO: '"https://github.com/a/b"', ACCOUNT_GITHUB_TOKEN: ' "tok" ' }).token, 'tok');
    assert.throws(() => cf.load({ ACCOUNT_REPO: 'khong-hop-le' }), /không hợp lệ/);
    // models nạp bằng require tĩnh (Vercel cần thấy để đóng gói)
    const hs = require('fs').readFileSync(path.join(__dirname, '..', 'hook.js'), 'utf8');
    for (const m of ['User', 'OTP', 'LoginAttempt']) assert(hs.includes(`require('./models/${m}')`), 'hook thiếu require tĩnh ' + m);
    console.log('✓ ngoặc kép/khoảng trắng trong env được bỏ; models nạp bằng require tĩnh');
    // 8. server.js phải nạp hook TRƯỚC khi require mongoose → ACCOUNT_REPO có tác dụng với mọi entry (npm start, Vercel api/index.js)
    const src = require('fs').readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
    const iHook = src.indexOf("require('./data-rieng/hook').installIfEnabled()"), iMongo = src.indexOf("require('mongoose')");
    assert(iHook > 0 && iMongo > iHook, 'server.js chưa nạp data-rieng/hook trước mongoose');
    console.log('✓ server.js nạp hook trước mongoose → mọi cách chạy đều đọc ACCOUNT_REPO');
    console.log('\nTất cả đạt');
})().catch((e) => { console.error('✘', e); process.exit(1); });
