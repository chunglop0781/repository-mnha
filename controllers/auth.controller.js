// controllers/auth.controller.js — đăng nhập / đăng ký (OTP) dùng CHUNG collection users & otps
// với dự án Luyện thi CNTT UTC → tài khoản tạo ở web nào cũng dùng được ở web kia.
// Tài khoản mới có đúng dạng dự án cũ yêu cầu (role 'client', status 'pending', userKey null);
// repository-mnha KHÔNG kiểm tra/đọc trạng thái duyệt.
'use strict';
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const User = require('../models/User');
const OTP = require('../models/OTP');
const { OTP_TTL_MS } = OTP;
const mail = require('../services/mailService');
const loginThrottle = require('../services/loginThrottleService');

// ★ BẢO MẬT: chỉ bật dev khi NODE_ENV === 'development'. Trước đây `!== 'production'`: thiếu NODE_ENV là
//   mã OTP bị hiện ngay trên trang xác minh (debugOtp) → ai cũng đăng ký/xác minh được email của người khác.
const IS_DEV = process.env.NODE_ENV === 'development';
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing-only', 10); // chống dò email bằng thời gian phản hồi
const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const lockMessage = (sec) => `Bạn đã nhập sai 5/5 lần. Thiết bị này bị tạm khoá, vui lòng thử lại sau ${sec} giây.`;
const RESEND_COOLDOWN_MS = 60 * 1000, MAX_ATTEMPTS = 5;
const norm = (e) => String(e || '').trim().toLowerCase();
const genOTP = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
// Đăng nhập ngay tại trang video chia sẻ (/v?...): chỉ cho quay lại đúng trang xem video, không cho chuyển hướng tuỳ ý.
const safeNext = (n) => (typeof n === 'string' && n.length < 700 && /^\/v\?[A-Za-z0-9_\-%=&.~+]*$/.test(n) ? n : '');
const saveSession = (req) => new Promise((ok) => (req.session ? req.session.save(() => ok()) : ok()));
// pwv = mốc đổi mật khẩu lúc đăng nhập; middleware/auth.js so lại để đăng xuất các phiên cũ sau khi đổi mật khẩu.
const sessionUser = (u) => ({ _id: String(u._id), name: u.name, email: u.email, pwv: u.passwordChangedAt ? new Date(u.passwordChangedAt).getTime() : 0 });
const passwordError = (password, confirm) => {
    if (password.length < 8) return 'Mật khẩu mới phải có ít nhất 8 ký tự.';
    if (Buffer.byteLength(password) > 72) return 'Mật khẩu mới quá dài (tối đa 72 byte).';   // bcrypt bỏ phần sau byte 72
    if (password !== confirm) return 'Mật khẩu xác nhận không khớp.';
    return '';
};
async function setPassword(userId, password) {
    const changedAt = new Date();
    await User.updateOne({ _id: userId }, { $set: { password: await bcrypt.hash(password, 12), passwordChangedAt: changedAt, resetPasswordToken: null, resetPasswordExpires: null } });
    return changedAt;
}
const isDataNode = () => String(process.env.DATA_NODE || '').toLowerCase() === 'on';
const isDefaultAdmin = (u) => !!u && u.role === 'admin' && !u.userKey;
const dataNodeOnly = (req, res) => res.status(403).render('error', {
    title: 'Web dữ liệu', message: 'Đây là web dữ liệu: chỉ quản trị viên mặc định (role=admin, userKey=null) được đăng nhập. Không đăng ký tài khoản mới ở web này.',
    statusCode: 403, user: req.user || null
});

exports.showLogin = (req, res) => {
    if (req.session && req.session.user) return res.redirect('/');
    res.render('auth/login', {
        title: 'Đăng nhập', error: null, email: req.query.email || '',
        info: req.query.reset ? 'Đã đặt lại mật khẩu, hãy đăng nhập bằng mật khẩu mới.' : req.query.registered ? 'Đăng ký thành công, hãy đăng nhập.' : (isDataNode() ? 'Web dữ liệu: chỉ quản trị viên mặc định được đăng nhập.' : null),
        dataNode: isDataNode(), next: safeNext(req.query.next)
    });
};
exports.login = async (req, res) => {
    const email = norm(req.body.email), password = String(req.body.password || '');
    const nxt = safeNext(req.body.next);
    const fail = (msg, code = 401) => res.status(code).render('auth/login', { title: 'Đăng nhập', error: msg, email, info: null, dataNode: isDataNode(), next: nxt });
    try {
        // ★ Giới hạn 5 lần sai / (email + IP + thiết bị), khoá 1 phút — lưu ở Mongo
        const device = loginThrottle.identify(req, email);
        const gate = await loginThrottle.check(device);
        if (gate.locked) { res.set('Retry-After', String(gate.seconds)); return fail(lockMessage(gate.seconds), 429); }
        const user = email ? await User.findOne({ email }).select('+password') : null;
        const ok = (await bcrypt.compare(password, user ? user.password : DUMMY_HASH)) && !!user;
        if (!user || !ok) {
            const f = await loginThrottle.recordFailure(device, { userId: user ? user._id : null });
            if (f.locked) { res.set('Retry-After', String(f.seconds)); return fail(lockMessage(f.seconds), 429); }
            return fail(`Email hoặc mật khẩu không đúng. Bạn còn ${f.remaining} lần thử.`);
        }
        await loginThrottle.clear(device);
        if (user.status === 'disabled') return fail('Tài khoản đã bị vô hiệu hoá.', 403);
        // Web dữ liệu: CHỈ admin mặc định (role=admin, userKey=null). Admin tổ chức / student / client bị từ chối.
        if (isDataNode() && !isDefaultAdmin(user)) {
            return fail('Web dữ liệu chỉ cho phép quản trị viên mặc định đăng nhập (role=admin, userKey=null).', 403);
        }
        // ★ Chống SESSION FIXATION: cấp session id MỚI khi đăng nhập (giữ returnTo).
        const returnTo = req.session.returnTo;
        await new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
        if (returnTo) req.session.returnTo = returnTo;
        req.session.user = sessionUser(user);
        // Lần đăng nhập đầu của admin mặc định: tự tạo khoá kết nối + ghi v-s/index.json (mã hoá).
        if (isDataNode() && isDefaultAdmin(user)) {
            try { await require('../connect/vercel').onAdminLogin(req, user); }
            catch (e) { console.warn('[login] không đăng ký web dữ liệu:', e.message); }
        }
        const back = nxt || req.session.returnTo; delete req.session.returnTo;
        await saveSession(req);
        res.redirect(back && back.startsWith('/') ? back : '/');
    } catch (e) { console.error('[login]', e); fail('Có lỗi xảy ra, thử lại sau.', 500); }
};
exports.logout = (req, res) => { const nxt = safeNext((req.body || {}).next); req.session.destroy(() => { res.clearCookie('mnha.sid'); res.redirect(nxt || '/auth/login'); }); };

exports.showRegister = (req, res) => {
    if (isDataNode()) return dataNodeOnly(req, res);
    res.render('auth/register', { title: 'Đăng ký', error: null, name: '', email: '' });
};
exports.register = async (req, res) => {
    if (isDataNode()) return dataNodeOnly(req, res);
    const name = String(req.body.name || '').trim(), email = norm(req.body.email);
    const { password = '', confirmPassword = '' } = req.body;
    const fail = (msg, code = 400) => res.status(code).render('auth/register', { title: 'Đăng ký', error: msg, name, email });
    try {
        if (!name || !email || !password) return fail('Vui lòng nhập đầy đủ thông tin.');
        if (name.length > 100) return fail('Tên quá dài.');
        if (password !== confirmPassword) return fail('Mật khẩu xác nhận không khớp.');
        if (password.length < 8) return fail('Mật khẩu phải có ít nhất 8 ký tự.');
        if (await User.findOne({ email })) return fail('Email này đã được sử dụng (có thể từ web Luyện thi).', 409);
        const old = await OTP.findOne({ email, type: 'register' });
        if (old && Date.now() - old.updatedAt.getTime() < RESEND_COOLDOWN_MS) return fail('Vui lòng chờ một phút trước khi yêu cầu mã mới.', 429);
        await OTP.deleteMany({ email, type: 'register' });
        const code = genOTP();
        await OTP.create({ email, code, type: 'register', expiresAt: new Date(Date.now() + OTP_TTL_MS), payload: { name, email, passwordHash: await bcrypt.hash(password, 12) } });
        try { await mail.sendOTP(email, code); }
        catch (e) { if (!IS_DEV) { await OTP.deleteMany({ email, type: 'register' }); return fail('Không gửi được email OTP: ' + e.message, 500); } console.warn('[register] không gửi được mail (dev):', e.message); }
        req.session.pendingEmail = email; await saveSession(req);
        res.redirect('/auth/verify-otp');
    } catch (e) { console.error('[register]', e); fail('Có lỗi xảy ra khi đăng ký.', 500); }
};

exports.showVerify = async (req, res) => {
    if (isDataNode()) return dataNodeOnly(req, res);
    const email = (req.session && req.session.pendingEmail) || norm(req.query.email);
    if (!email) return res.redirect('/auth/register');
    const o = IS_DEV ? await OTP.findOne({ email, type: 'register' }) : null;
    res.render('auth/verify-otp', { title: 'Xác minh OTP', email, error: null, debugOtp: o ? o.code : null });
};
exports.verify = async (req, res) => {
    if (isDataNode()) return dataNodeOnly(req, res);
    const email = norm(req.body.email || (req.session && req.session.pendingEmail));
    const code = String(req.body.code || '').replace(/\D/g, '').slice(0, 6);
    const fail = (msg, c = 400) => res.status(c).render('auth/verify-otp', { title: 'Xác minh OTP', email, error: msg, debugOtp: null });
    try {
        const doc = await OTP.findOne({ email, type: 'register' });
        if (!doc) return fail('Mã đã hết hạn hoặc không tồn tại. Hãy đăng ký lại.');
        if (code.length !== 6) return fail('Vui lòng nhập đủ 6 chữ số OTP.');
        if (doc.attempts >= MAX_ATTEMPTS) { await OTP.deleteOne({ _id: doc._id }); return fail('Nhập sai quá nhiều lần. Hãy đăng ký lại.', 429); }
        // ★ Tăng bộ đếm NGUYÊN TỬ trước khi so sánh (đọc → +1 → save cho phép thử song song vượt 5 lần)
        const bumped = await OTP.findOneAndUpdate({ _id: doc._id }, { $inc: { attempts: 1 } }, { new: true });
        if (!bumped || bumped.attempts > MAX_ATTEMPTS) { await OTP.deleteOne({ _id: doc._id }); return fail('Nhập sai quá nhiều lần. Hãy đăng ký lại.', 429); }
        if (!safeEqual(doc.code, code)) return fail(`Mã không đúng (còn ${Math.max(0, MAX_ATTEMPTS - bumped.attempts)} lần thử).`);
        const p = doc.payload || {};
        if (!(await User.findOne({ email }))) {
            await User.create({ name: p.name, email, password: p.passwordHash, role: 'client', status: 'pending', userKey: null, connectedUserKeys: [] });
        }
        await OTP.deleteOne({ _id: doc._id });
        if (req.session) delete req.session.pendingEmail;
        await saveSession(req);
        res.redirect('/auth/login?registered=1&email=' + encodeURIComponent(email));
    } catch (e) { console.error('[verify]', e); fail('Có lỗi xảy ra.', 500); }
};

// ===== Quên mật khẩu: gửi OTP tới email → nhập OTP + mật khẩu mới =====
const forgotView = (res, o = {}, code = 200) => res.status(code).render('auth/forgot-password', { title: 'Quên mật khẩu', error: null, email: '', ...o });
const resetView = (res, o = {}, code = 200) => res.status(code).render('auth/reset-password', { title: 'Đặt lại mật khẩu', error: null, email: '', debugOtp: null, ...o });
// Web dữ liệu chỉ cho admin mặc định đăng nhập nên cũng chỉ admin mặc định được đặt lại mật khẩu ở đó.
const canReset = (u) => !!u && !u.deletedForever && u.status !== 'disabled' && (!isDataNode() || isDefaultAdmin(u));

exports.showForgot = (req, res) => forgotView(res, { email: norm(req.query.email) });
exports.forgot = async (req, res) => {
    const email = norm(req.body.email);
    try {
        if (!email) return forgotView(res, { error: 'Vui lòng nhập email.' }, 400);
        const user = await User.findOne({ email });
        // Email không tồn tại vẫn chuyển sang trang nhập mã như bình thường (không báo email nào có thật).
        if (canReset(user)) {
            const old = await OTP.findOne({ email, type: 'reset' });
            // Gửi cách nhau ≥ 1 phút. Mã đã bị nhập sai 5 lần thì giữ đến khi hết hạn, không cấp mã mới để dò tiếp.
            const wait = old && (old.attempts >= MAX_ATTEMPTS || Date.now() - old.updatedAt.getTime() < RESEND_COOLDOWN_MS);
            if (!wait) {
                await OTP.deleteMany({ email, type: 'reset' });
                const code = genOTP();
                await OTP.create({ email, code, type: 'reset', expiresAt: new Date(Date.now() + OTP_TTL_MS) });
                try { await mail.sendResetOTP(email, code); }
                catch (e) {
                    console.error('[forgot] không gửi được mail:', e.message);
                    if (!IS_DEV) { await OTP.deleteMany({ email, type: 'reset' }); return forgotView(res, { email, error: 'Không gửi được email, vui lòng thử lại sau.' }, 500); }
                }
            }
        }
        req.session.resetEmail = email; await saveSession(req);
        res.redirect('/auth/reset-password');
    } catch (e) { console.error('[forgot]', e); forgotView(res, { email, error: 'Có lỗi xảy ra, thử lại sau.' }, 500); }
};
exports.showReset = async (req, res) => {
    const email = req.session && req.session.resetEmail;
    if (!email) return res.redirect('/auth/forgot-password');
    try {
        const o = IS_DEV ? await OTP.findOne({ email, type: 'reset' }) : null;
        resetView(res, { email, debugOtp: o ? o.code : null });
    } catch (e) { console.error('[reset]', e); resetView(res, { email }); }
};
exports.reset = async (req, res) => {
    const email = norm(req.body.email || (req.session && req.session.resetEmail));
    const code = String(req.body.code || '').replace(/\D/g, '').slice(0, 6);
    const password = String(req.body.password || ''), confirm = String(req.body.confirmPassword || '');
    const fail = (msg, c = 400) => resetView(res, { email, error: msg }, c);
    const badCode = 'Mã không đúng hoặc đã hết hạn. Nếu nhập sai 5 lần, hãy chờ 10 phút rồi lấy mã mới.';
    try {
        if (code.length !== 6) return fail('Vui lòng nhập đủ 6 chữ số OTP.');
        const invalid = passwordError(password, confirm);
        if (invalid) return fail(invalid);
        const doc = await OTP.findOne({ email, type: 'reset' });
        if (!doc || doc.attempts >= MAX_ATTEMPTS) return fail(badCode);
        const bumped = await OTP.findOneAndUpdate({ _id: doc._id }, { $inc: { attempts: 1 } }, { new: true });   // tăng nguyên tử trước khi so
        if (!bumped || bumped.attempts > MAX_ATTEMPTS || !safeEqual(doc.code, code)) return fail(badCode);
        const user = await User.findOne({ email });
        if (!canReset(user)) return fail(badCode);
        await setPassword(user._id, password);
        await OTP.deleteMany({ email, type: 'reset' });
        await loginThrottle.clear(loginThrottle.identify(req, email));
        if (req.session) { delete req.session.resetEmail; delete req.session.user; }
        await saveSession(req);
        res.redirect('/auth/login?reset=1&email=' + encodeURIComponent(email));
    } catch (e) { console.error('[reset]', e); fail('Có lỗi xảy ra.', 500); }
};

// ===== Đổi mật khẩu khi đã đăng nhập =====
const changeView = (res, o = {}, code = 200) => res.status(code).render('auth/change-password', { title: 'Đổi mật khẩu', error: null, info: null, ...o });
exports.showChange = (req, res) => {
    if (!req.user) { req.session.returnTo = '/auth/change-password'; return res.redirect('/auth/login'); }
    changeView(res, { info: req.query.done ? 'Đã đổi mật khẩu. Các thiết bị khác sẽ phải đăng nhập lại.' : null });
};
exports.change = async (req, res) => {
    if (!req.user) return res.redirect('/auth/login');
    const current = String(req.body.currentPassword || '');
    const password = String(req.body.password || ''), confirm = String(req.body.confirmPassword || '');
    const fail = (msg, c = 400) => changeView(res, { error: msg }, c);
    try {
        const user = await User.findById(req.user._id).select('+password');
        if (!user) return res.redirect('/auth/login');
        // Cùng bộ đếm 5 lần sai như trang đăng nhập.
        const device = loginThrottle.identify(req, user.email);
        const gate = await loginThrottle.check(device);
        if (gate.locked) return fail(lockMessage(gate.seconds), 429);
        if (!(await bcrypt.compare(current, user.password))) {
            const f = await loginThrottle.recordFailure(device, { userId: user._id });
            return f.locked ? fail(lockMessage(f.seconds), 429) : fail(`Mật khẩu hiện tại không đúng. Bạn còn ${f.remaining} lần thử.`);
        }
        await loginThrottle.clear(device);
        const invalid = passwordError(password, confirm);
        if (invalid) return fail(invalid);
        if (password === current) return fail('Mật khẩu mới phải khác mật khẩu hiện tại.');
        const passwordChangedAt = await setPassword(user._id, password);
        await OTP.deleteMany({ email: user.email, type: 'reset' });
        await new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
        req.session.user = sessionUser({ _id: user._id, name: user.name, email: user.email, passwordChangedAt });
        await saveSession(req);
        res.redirect('/auth/change-password?done=1');
    } catch (e) { console.error('[change-password]', e); fail('Có lỗi xảy ra, thử lại sau.', 500); }
};
