// test/password-reset.js — quên mật khẩu + đổi mật khẩu qua HTTP thật (tài khoản ở GitHub giả, không gửi mail)
process.env.SESSION_ENC_KEY = 'k'.repeat(40);
process.env.NODE_ENV = 'test';
const assert = require('assert');
const path = require('path');
const Module = require('module');
const files = new Map();
const gh = {
    readJsonFile: async (p) => (files.has(p) ? JSON.parse(files.get(p)) : null),
    writeJsonFile: async (p, d) => { files.set(p, JSON.stringify(d)); },
    updateJsonFile: async (p, fn) => { files.set(p, JSON.stringify(await fn(JSON.parse(files.get(p))))); }
};
require('../data-rieng/store').setDb(require('../data-rieng/db').createDb({ gh, dir: 'd', cacheMs: 0 }));
require('../data-rieng/hook').install({ stubMongo: true });
const sent = [];
const orig = Module._load;
Module._load = function (r, ...a) {
    return /mailService$/.test(r) ? { sendOTP: async () => {}, sendResetOTP: async (to, code) => sent.push({ to, code }) } : orig.call(this, r, ...a);
};
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const User = require('../models/User');
const { attachUser } = require('../middleware/auth');

const app = express();
app.set('view engine', 'pug'); app.set('views', path.join(__dirname, '..', 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(session({ name: 'mnha.sid', secret: 's', resave: false, saveUninitialized: false }));
app.use(attachUser);
app.use((req, res, next) => { res.locals.user = req.user || null; next(); });
app.use('/auth', require('../routes/auth'));

let base;
function client() {
    let cookie = '';
    return async (url, body) => {
        const r = await fetch(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie }, body: body ? new URLSearchParams(body) : undefined });
        const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
        return { status: r.status, to: r.headers.get('location') || '', text: await r.text() };
    };
}
const email = 'an@mail.com';
const login = (c, password) => c('/auth/login', { email, password });

(async () => {
    const server = app.listen(0); base = 'http://127.0.0.1:' + server.address().port;
    try {
        await User.create({ name: 'An', email, password: await bcrypt.hash('matkhau-cu', 4) });
        const a = client(), b = client(), g = client();
        assert((await g('/auth/login')).text.includes('/auth/forgot-password'));

        // đổi mật khẩu
        assert.strictEqual((await g('/auth/change-password')).to, '/auth/login');
        await login(a, 'matkhau-cu'); await login(b, 'matkhau-cu');
        assert((await a('/auth/change-password')).text.includes('Mật khẩu hiện tại'));
        const form = { currentPassword: 'matkhau-cu', password: 'matkhau-moi1', confirmPassword: 'matkhau-moi1' };
        assert((await a('/auth/change-password', { ...form, currentPassword: 'sai' })).text.includes('không đúng'));
        assert((await a('/auth/change-password', { ...form, confirmPassword: 'khac-nhau' })).text.includes('không khớp'));
        assert.strictEqual((await a('/auth/change-password', form)).to, '/auth/change-password?done=1');
        assert.strictEqual((await a('/auth/change-password')).status, 200);           // máy đổi vẫn đăng nhập
        assert.strictEqual((await b('/auth/change-password')).to, '/auth/login');     // máy khác bị đăng xuất
        assert.strictEqual((await b('/auth/login')).status, 200);                     // không chuyển vòng
        assert.strictEqual((await login(client(), 'matkhau-cu')).status, 401);
        console.log('✓ đổi mật khẩu; phiên khác bị đăng xuất');

        // quên mật khẩu
        assert.strictEqual((await g('/auth/forgot-password', { email: 'khong@co.vn' })).to, '/auth/reset-password');
        assert.strictEqual(sent.length, 0);
        assert.strictEqual((await g('/auth/forgot-password', { email })).to, '/auth/reset-password');
        assert.strictEqual(sent.length, 1);
        await g('/auth/forgot-password', { email }); assert.strictEqual(sent.length, 1);   // chờ 1 phút
        assert((await g('/auth/reset-password')).text.includes('Đặt lại mật khẩu'));
        const code = sent[0].code, wrong = code === '000000' ? '111111' : '000000';
        const reset = { email, code, password: 'matkhau-moi2', confirmPassword: 'matkhau-moi2' };
        assert((await g('/auth/reset-password', { ...reset, code: wrong })).text.includes('Mã không đúng'));
        assert.strictEqual((await g('/auth/reset-password', reset)).to, '/auth/login?reset=1&email=' + encodeURIComponent(email));
        assert.strictEqual((await g('/auth/reset-password', reset)).status, 400);     // mã dùng 1 lần
        assert.strictEqual((await a('/auth/change-password')).to, '/auth/login');     // phiên cũ hết hiệu lực
        assert.strictEqual((await login(client(), 'matkhau-moi2')).to, '/');
        console.log('✓ quên mật khẩu: OTP dùng 1 lần, không báo email có tồn tại');

        // sai 5 lần → mã đúng cũng bị từ chối
        await g('/auth/forgot-password', { email });
        const c2 = sent[1].code, w2 = c2 === '000000' ? '111111' : '000000';
        for (let i = 0; i < 5; i++) await g('/auth/reset-password', { ...reset, code: w2 });
        assert.strictEqual((await g('/auth/reset-password', { ...reset, code: c2 })).status, 400);
        console.log('✓ sai 5 lần thì khoá mã');
    } finally { server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
