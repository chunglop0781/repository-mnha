// data-rieng/models/User.js — thay models/User.js (mongoose) bằng users.json trong repo tài khoản.
// Mật khẩu chỉ lưu dạng băm MỘT CHIỀU (bcrypt do controller tạo, không bao giờ giải ngược được).
// Admin quản lý chính CỐ ĐỊNH = hunganh.okokok.0@gmail.com (role=admin, status=approved, userKey=null);
// mọi tài khoản khác không thể giữ role admin → quyền tải lên / trang /connect giữ nguyên quy tắc cũ.
'use strict';
const { getDb, Query, newId, dt } = require('../store');
const { ADMIN_EMAIL } = require('../config');

const norm = (e) => String(e || '').trim().toLowerCase();
const isAdminEmail = (e) => norm(e) === ADMIN_EMAIL;

/** Áp quy tắc admin cố định lên 1 bản ghi (trả bản sao). */
function enforce(rec) {
    const r = { ...rec };
    if (isAdminEmail(r.email)) { r.role = 'admin'; r.status = 'approved'; r.userKey = null; r.connectedUserKeys = []; }
    else if (r.role === 'admin') { r.role = 'client'; r.userKey = r.userKey || null; }
    return r;
}
function toDoc(rec, pw) {
    const r = enforce(rec);
    const d = { ...r, _id: r._id, createdAt: dt(r.createdAt), updatedAt: dt(r.updatedAt), lastLoginAt: dt(r.lastLoginAt), approvedAt: dt(r.approvedAt), resetPasswordExpires: dt(r.resetPasswordExpires) };
    if (!pw) delete d.password;
    return d;
}
const find = async (pred) => Object.values((await getDb().read('users')).users).find(pred) || null;

const User = {
    findOne(filter = {}) {
        return new Query(async ({ pw }) => {
            const email = filter.email != null ? norm(filter.email) : null;
            const rec = await find((u) => (email == null || u.email === email) && (filter._id == null || u._id === String(filter._id)));
            return rec ? toDoc(rec, pw) : null;
        });
    },
    findById(id) {
        return new Query(async ({ pw }) => {
            if (!id) return null;
            const rec = await find((u) => u._id === String(id));
            return rec ? toDoc(rec, pw) : null;
        });
    },
    async create(data) {
        const email = norm(data.email), name = String(data.name || '').trim();
        if (!name || !email || !data.password) throw new Error('User validation failed: name, email, password là bắt buộc');
        const now = new Date().toISOString(), id = newId();
        const rec = enforce({
            _id: id, name: name.slice(0, 100), email, password: data.password,
            role: data.role || 'client', status: data.status || 'pending', userKey: null, connectedUserKeys: [],
            avatar: null, resetPasswordToken: null, resetPasswordExpires: null, lastLoginAt: null, approvedAt: null, approvedBy: null,
            canEditLayout: false, createdAt: now, updatedAt: now
        });
        if (rec.role === 'admin') { rec.approvedAt = now; }
        await getDb().mutate('users', (d) => {
            if (Object.values(d.users).some((u) => u.email === email)) { const e = new Error('E11000 duplicate key: email'); e.code = 11000; throw e; }
            d.users[id] = rec;
        }, 'tạo tài khoản');
        return toDoc(rec, false);
    },
    /** Chỉ hỗ trợ { $set: {...} } theo _id — đúng phần đổi / đặt lại mật khẩu dùng. */
    async updateOne(filter = {}, update = {}) {
        const set = {};
        for (const [k, v] of Object.entries(update.$set || {})) set[k] = v instanceof Date ? v.toISOString() : v;
        return getDb().mutate('users', (d) => {
            const rec = d.users[String(filter._id)];
            if (rec) Object.assign(rec, set, { updatedAt: new Date().toISOString() });
            return { matchedCount: rec ? 1 : 0, modifiedCount: rec ? 1 : 0 };
        }, 'cập nhật tài khoản');
    },
    /** Dùng cho scripts/seed-admin: tạo admin cố định hoặc đặt lại mật khẩu băm. */
    async upsertAdmin({ passwordHash, name }) {
        const now = new Date().toISOString();
        return getDb().mutate('users', (d) => {
            let rec = Object.values(d.users).find((u) => u.email === ADMIN_EMAIL), created = false;
            if (!rec) { created = true; const id = newId(); rec = d.users[id] = { _id: id, email: ADMIN_EMAIL, createdAt: now, avatar: null, resetPasswordToken: null, resetPasswordExpires: null, lastLoginAt: null, approvedBy: null, canEditLayout: false }; }
            Object.assign(rec, { name: name || rec.name || 'Admin', password: passwordHash, role: 'admin', status: 'approved', userKey: null, connectedUserKeys: [], approvedAt: rec.approvedAt || now, updatedAt: now });
            return { _id: rec._id, created };
        }, 'cố định admin chính');
    }
};

module.exports = User;
module.exports.ADMIN_EMAIL = ADMIN_EMAIL;
module.exports._enforce = enforce;
