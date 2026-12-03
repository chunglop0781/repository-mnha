// data-rieng/models/OTP.js — thay models/OTP.js: otps.json trong repo tài khoản. Mã OTP được MÃ HOÁ (AES-256-GCM, SESSION_ENC_KEY)
// trước khi lưu nên file không chứa mã rõ; hết hạn do code tự lọc/dọn (thay cho TTL index của Mongo).
'use strict';
const { getDb, Query, newId, dt } = require('../store');
const sc = require('../../services/sessionCrypto');

const OTP_TTL_MINUTES = 10, OTP_TTL_MS = OTP_TTL_MINUTES * 60 * 1000;
const alive = (o) => new Date(o.expiresAt).getTime() > Date.now();
const match = (o, f) => (f.email == null || o.email === String(f.email).trim().toLowerCase()) && (f.type == null || o.type === f.type) && (f._id == null || o._id === String(f._id));
function toDoc(o) {
    let code = '';
    try { code = sc.decrypt(o.codeEnc, 'otp|' + o._id).c; } catch (_) { /* sai khoá → mã không khớp */ }
    return { _id: o._id, email: o.email, type: o.type, code, attempts: o.attempts || 0, payload: o.payload || null, expiresAt: dt(o.expiresAt), createdAt: dt(o.createdAt), updatedAt: dt(o.updatedAt) };
}
const sweep = (d) => { for (const [id, o] of Object.entries(d.otps)) if (!alive(o)) delete d.otps[id]; };

const OTP = {
    findOne(f = {}) {
        return new Query(async () => {
            const list = Object.values((await getDb().read('otps', { fresh: true })).otps).filter((o) => alive(o) && match(o, f));
            list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
            return list[0] ? toDoc(list[0]) : null;
        });
    },
    async create(data) {
        const id = newId(), now = new Date().toISOString();
        const rec = {
            _id: id, email: String(data.email).trim().toLowerCase(), type: data.type, attempts: 0,
            codeEnc: sc.encrypt({ c: String(data.code) }, 'otp|' + id), payload: data.payload || null,
            expiresAt: new Date(data.expiresAt || Date.now() + OTP_TTL_MS).toISOString(), createdAt: now, updatedAt: now
        };
        await getDb().mutate('otps', (d) => { sweep(d); d.otps[id] = rec; }, 'tạo OTP');
        return toDoc(rec);
    },
    async deleteMany(f = {}) {
        const has = Object.values((await getDb().read('otps', { fresh: true })).otps).some((o) => match(o, f));
        if (!has) return { deletedCount: 0 };               // không có gì để xoá → khỏi tạo commit
        const n = await getDb().mutate('otps', (d) => { let c = 0; sweep(d); for (const [id, o] of Object.entries(d.otps)) if (match(o, f)) { delete d.otps[id]; c++; } return c; }, 'xoá OTP');
        return { deletedCount: n };
    },
    async deleteOne(f = {}) {
        const hit = Object.values((await getDb().read('otps', { fresh: true })).otps).find((o) => match(o, f));
        if (!hit) return { deletedCount: 0 };
        await getDb().mutate('otps', (d) => { sweep(d); delete d.otps[hit._id]; }, 'xoá OTP');
        return { deletedCount: 1 };
    },
    /** Chỉ hỗ trợ { $inc: { attempts: n } } — đúng phần auth.controller dùng (tăng NGUYÊN TỬ trong 1 lần ghi). */
    findOneAndUpdate(f = {}, update = {}) {
        return new Query(async () => {
            const inc = (update.$inc && Number(update.$inc.attempts)) || 0;
            let out = null;
            await getDb().mutate('otps', (d) => {
                sweep(d);
                const o = Object.values(d.otps).find((x) => match(x, f));
                out = null;
                if (o) { o.attempts = (o.attempts || 0) + inc; o.updatedAt = new Date().toISOString(); out = toDoc(o); }
            }, 'cập nhật OTP');
            return out;
        });
    },
    async ensureTTLIndex() { /* không cần — hết hạn tự lọc */ }
};

module.exports = OTP;
module.exports.OTP_TTL_MS = OTP_TTL_MS;
module.exports.OTP_TTL_MINUTES = OTP_TTL_MINUTES;
