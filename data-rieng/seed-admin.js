// data-rieng/seed-admin.js — tạo / đặt lại mật khẩu cho admin chính CỐ ĐỊNH (hunganh.okokok.0@gmail.com).
//   ADMIN_PASSWORD='mật-khẩu-≥8-ký-tự' node data-rieng/seed-admin.js      (hoặc truyền làm đối số thứ nhất)
// Mật khẩu được băm bcrypt (cost 12, một chiều) rồi mới ghi lên repo tài khoản; không in / không lưu bản rõ.
'use strict';
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
(async () => {
    const hook = require('./hook'), cfg = require('./config');
    if (!hook.installIfEnabled()) { console.error('❌ Chưa đặt ACCOUNT_REPO trong .env'); process.exit(1); }
    const pw = process.argv[2] || process.env.ADMIN_PASSWORD || '';
    if (pw.length < 8) { console.error('❌ Mật khẩu phải ≥ 8 ký tự (ADMIN_PASSWORD hoặc đối số thứ nhất).'); process.exit(1); }
    const hash = await require('bcrypt').hash(pw, 12);
    const r = await require('./models/User').upsertAdmin({ passwordHash: hash, name: process.env.ADMIN_NAME || 'Admin' });
    console.log(`✅ Admin chính ${cfg.ADMIN_EMAIL}: ${r.created ? 'đã tạo' : 'đã đặt lại mật khẩu'} (id ${r._id}).`);
})().catch((e) => { console.error('❌', e.message); process.exit(1); });
